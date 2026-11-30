import { CrmError, type Crm, type LeadUpdate } from './crm.js';
import {
  buildSystemPrompt,
  callOpenAi,
  knowledgeQuery,
  parseDecision,
  toChatTurns,
  type Decision,
} from './brain.js';
import { cleanVoiceScript, wantsVoice } from './voice.js';
import type { VoiceMode } from './config.js';

export interface TurnDeps {
  crm: Crm;
  /** Returns the raw model output for (system prompt, chat turns, model). */
  think: (system: string, turns: ReturnType<typeof toChatTurns>, model: string) => Promise<string>;
  defaultModel: string;
  log: (line: string, extra?: Record<string, unknown>) => void;
  /** Voice replies; absent or null when switched off. */
  voice?: {
    mode: VoiceMode;
    maxChars: number;
    /** Text → OGG/Opus bytes (ElevenLabs in production). */
    speak: (text: string) => Promise<Uint8Array>;
  } | null;
}

export type TurnOutcome =
  | 'skipped_blocked'
  | 'skipped_answered'
  | 'replied'
  | 'handed_off'
  | 'stale';

/**
 * One agent turn for one conversation: read → decide → act.
 * Logs ids and outcomes only — never message content.
 */
export async function runTurn(deps: TurnDeps, conversationId: string): Promise<TurnOutcome> {
  const { crm, log } = deps;
  const ctx = await crm.getContext(conversationId);

  const last = ctx.messages[ctx.messages.length - 1];
  const leadWaiting = !!last && last.role === 'user';

  if (ctx.conversation.blocked_reason === 'reply_limit' && leadWaiting) {
    // The lead wrote and the AI may not answer any more: put the thread
    // in front of the team instead of going silent.
    await crm.handoff(conversationId, 'Reached the AI reply limit for this conversation.');
    log('reply limit — handed off', { conversationId });
    return 'handed_off';
  }
  if (ctx.conversation.blocked_reason) {
    log('skip', { conversationId, reason: ctx.conversation.blocked_reason });
    return 'skipped_blocked';
  }
  if (!leadWaiting) {
    log('skip', { conversationId, reason: 'nothing new from the lead' });
    return 'skipped_answered';
  }

  await crm.typing(conversationId).catch(() => {});

  const knowledge = await crm.knowledge(knowledgeQuery(ctx.messages)).catch((err) => {
    log('knowledge search failed', { conversationId, error: String(err) });
    return [] as string[];
  });

  const voice = deps.voice && wantsVoice(ctx, deps.voice.mode) ? deps.voice : null;
  const system = buildSystemPrompt({
    businessPrompt: ctx.business_prompt,
    knowledge,
    contactName: ctx.contact?.name ?? null,
    lead: ctx.lead,
    voice: !!voice,
    voiceMaxChars: voice?.maxChars,
  });
  const model = ctx.model || deps.defaultModel;

  let decision: Decision;
  try {
    decision = parseDecision(await deps.think(system, toChatTurns(ctx.messages), model));
  } catch (err) {
    // The brain failed (timeout, quota, bad key). Don't leave the lead
    // hanging silently: put the thread in front of the team.
    log('brain failed — handing off', { conversationId, error: String(err) });
    await crm.handoff(conversationId, 'The AI could not reply (model error). Please follow up.');
    return 'handed_off';
  }

  if (decision.action === 'handoff') {
    if (decision.messages.length > 0) {
      await sendReply(deps, conversationId, decision.messages, ctx.latest_customer_message_id).catch(
        () => {},
      );
    }
    await crm.handoff(conversationId, decision.summary);
    log('handed off', { conversationId });
    await saveLead(deps, conversationId, {
      ...decision.lead,
      note: decision.summary ? `Handed to the team: ${decision.summary}` : undefined,
    });
    return 'handed_off';
  }

  let outcome: 'sent' | 'stale' | 'reply_limit' | 'failed' = 'failed';
  let spoke = false;
  if (voice) {
    outcome = await sendVoice(deps, voice, conversationId, decision.voiceScript, ctx.latest_customer_message_id);
    spoke = outcome === 'sent';
  }
  if (outcome === 'failed') {
    outcome = await sendReply(deps, conversationId, decision.messages, ctx.latest_customer_message_id);
  }
  if (outcome === 'reply_limit') {
    await crm.handoff(conversationId, 'Reached the AI reply limit for this conversation.');
    log('reply limit — handed off', { conversationId });
    await saveLead(deps, conversationId, decision.lead);
    return 'handed_off';
  }
  if (outcome === 'stale') {
    // The lead wrote again while we were thinking; that message's own
    // webhook has already scheduled a fresh turn that will see it (and
    // will report the lead details then).
    log('stale — newer message will be answered', { conversationId });
    return 'stale';
  }
  log('replied', spoke ? { conversationId, parts: 1, voice: true } : { conversationId, parts: decision.messages.length });
  await saveLead(deps, conversationId, decision.lead);
  return 'replied';
}

/**
 * Save what the agent learned to the CRM. Strictly best-effort: the
 * lead already has their reply, so a failed CRM update is only logged.
 */
async function saveLead(
  deps: TurnDeps,
  conversationId: string,
  update: LeadUpdate | null,
): Promise<void> {
  if (!update || Object.values(update).every((v) => v === undefined)) return;
  try {
    const applied = await deps.crm.updateLead(conversationId, update);
    deps.log('lead updated', { conversationId, applied });
  } catch (err) {
    deps.log('lead update failed', { conversationId, error: String(err) });
  }
}

async function sendReply(
  deps: TurnDeps,
  conversationId: string,
  parts: string[],
  inReplyTo: string | null,
): Promise<'sent' | 'stale' | 'reply_limit'> {
  try {
    await deps.crm.reply(conversationId, parts, inReplyTo);
    return 'sent';
  } catch (err) {
    if (err instanceof CrmError && err.reason === 'stale') return 'stale';
    if (err instanceof CrmError && err.reason === 'reply_limit') return 'reply_limit';
    throw err;
  }
}

/**
 * Speak the reply as one voice note. 'failed' (no script, TTS error,
 * WhatsApp refused) means: send the written messages instead, so the
 * lead is never left without an answer. Stale / reply limit are final.
 */
async function sendVoice(
  deps: TurnDeps,
  voice: NonNullable<TurnDeps['voice']>,
  conversationId: string,
  rawScript: string | null | undefined,
  inReplyTo: string | null,
): Promise<'sent' | 'stale' | 'reply_limit' | 'failed'> {
  const script = cleanVoiceScript(rawScript, voice.maxChars);
  if (!script) {
    deps.log('voice failed — sent text', { conversationId, error: 'no voice script' });
    return 'failed';
  }
  try {
    const audio = await voice.speak(script);
    await deps.crm.voiceReply(conversationId, { audio, transcript: script, inReplyTo });
    return 'sent';
  } catch (err) {
    if (err instanceof CrmError && err.reason === 'stale') return 'stale';
    if (err instanceof CrmError && err.reason === 'reply_limit') return 'reply_limit';
    deps.log('voice failed — sent text', { conversationId, error: String(err) });
    return 'failed';
  }
}

/** Production `think`: OpenAI with the configured key and timeout. */
export function openAiThinker(apiKey: string, timeoutMs: number, modelOverride: string | null) {
  return (system: string, turns: ReturnType<typeof toChatTurns>, model: string) =>
    callOpenAi({ apiKey, model: modelOverride ?? model, system, turns, timeoutMs });
}
