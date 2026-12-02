import { CrmError, type Crm, type LeadFieldKey, type LeadUpdate } from './crm.js';
import {
  buildSystemPrompt,
  callOpenAi,
  knowledgeQuery,
  parseDecision,
  toChatTurns,
  type Decision,
  type SeoPrompt,
} from './brain.js';
import { cleanVoiceScript, wantsVoice } from './voice.js';
import type { VoiceMode } from './config.js';
import type { TurnResearcher } from './seo/service.js';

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
  /** The SEO Researcher; absent or null when SEO_RESEARCH is off. */
  seo?: TurnResearcher | null;
}

export type TurnOutcome =
  | 'skipped_blocked'
  | 'skipped_answered'
  | 'replied'
  | 'handed_off'
  | 'closed'
  | 'stale'
  | 'review_command';

const FOLLOW_UP_WINDOW_MS = 23 * 3_600_000;

/** Media the AI can't look at, so a person must: photos and videos. */
const HANDOFF_MEDIA: Record<string, string> = { image: 'photo', video: 'video' };

/**
 * The kinds of media ("photo", "video") in the lead's messages since our
 * last reply, or [] when there are none.
 */
export function unansweredMedia(messages: { role: string; content_type: string }[]): string[] {
  const kinds = new Set<string>();
  for (let i = messages.length - 1; i >= 0 && messages[i].role === 'user'; i--) {
    const kind = HANDOFF_MEDIA[messages[i].content_type];
    if (kind) kinds.add(kind);
  }
  return [...kinds].reverse();
}

/** True when the lead's last message is recent enough to message them first. */
export function withinWindow(messages: { role: string; at: string }[], now: number): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== 'user') continue;
    const at = Date.parse(messages[i].at);
    return Number.isFinite(at) && now - at < FOLLOW_UP_WINDOW_MS;
  }
  return false;
}

/**
 * One agent turn for one conversation: read → decide → act.
 * Logs ids and outcomes only — never message content.
 */
export async function runTurn(
  deps: TurnDeps,
  conversationId: string,
  /** followUpAfter: deep research for this chat finished at this time (ms). */
  opts: { followUpAfter?: number } = {},
): Promise<TurnOutcome> {
  const { crm, log } = deps;
  const ctx = await crm.getContext(conversationId);

  const last = ctx.messages[ctx.messages.length - 1];
  const leadWaiting = !!last && last.role === 'user';

  // The team reviewer's "OK 1234" / "NO 1234" is a command, not a chat;
  // it works even while the AI is paused on the reviewer's own chat.
  if (leadWaiting && deps.seo && (await deps.seo.reviewCommand(ctx).catch(() => false))) {
    log('seo review command', { conversationId });
    return 'review_command';
  }

  // Deep research finished after we said we'd check: follow up on our
  // own, but only if our last message came before it finished (so we
  // haven't used it yet), the lead hasn't written since, and their last
  // message is under 23 hours old (WhatsApp's 24-hour window).
  const followUp =
    opts.followUpAfter !== undefined &&
    !leadWaiting &&
    !!last &&
    Date.parse(last.at) < opts.followUpAfter &&
    withinWindow(ctx.messages, Date.now());
  if (opts.followUpAfter !== undefined && !followUp && !leadWaiting) {
    log('skip', { conversationId, reason: 'no research follow-up needed' });
    return 'skipped_answered';
  }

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
  if (!leadWaiting && !followUp) {
    log('skip', { conversationId, reason: 'nothing new from the lead' });
    return 'skipped_answered';
  }

  // The lead sent a photo or video. The AI can't see it, so a person
  // takes over rather than the AI guessing (or going quiet).
  const media = leadWaiting ? unansweredMedia(ctx.messages) : [];
  if (media.length > 0) {
    const summary = `The lead sent a ${media.join(' and a ')}. Please check it and reply.`;
    await crm.handoff(conversationId, summary);
    log('media — handed off', { conversationId, media });
    await saveLead(deps, conversationId, { note: `Handed to the team: ${summary}` });
    return 'handed_off';
  }

  await crm.typing(conversationId).catch(() => {});

  const knowledge = await crm.knowledge(knowledgeQuery(ctx.messages)).catch((err) => {
    log('knowledge search failed', { conversationId, error: String(err) });
    return [] as string[];
  });

  const voice = deps.voice && wantsVoice(ctx, deps.voice.mode) ? deps.voice : null;
  const seo = deps.seo && deps.seo.enabledFor(ctx) ? deps.seo : null;
  const basePrompt = seo
    ? await seo.promptFor(ctx).catch((err) => {
        log('seo prompt failed', { conversationId, error: String(err) });
        return null;
      })
    : null;
  if (followUp && !basePrompt?.brief) {
    log('skip', { conversationId, reason: 'research follow-up without findings' });
    return 'skipped_answered';
  }
  const seoPrompt = basePrompt && followUp ? { ...basePrompt, followUp: true } : basePrompt;
  const promptFor = (seoArg: SeoPrompt | null) =>
    buildSystemPrompt({
      businessPrompt: ctx.business_prompt,
      knowledge,
      contactName: ctx.contact?.name ?? null,
      lead: ctx.lead,
      voice: !!voice,
      voiceMaxChars: voice?.maxChars,
      seo: seoArg,
    });
  const model = ctx.model || deps.defaultModel;
  const turns = toChatTurns(ctx.messages);

  let decision: Decision;
  try {
    decision = parseDecision(await deps.think(promptFor(seoPrompt), turns, model));
  } catch (err) {
    // The brain failed (timeout, quota, bad key). Don't leave the lead
    // hanging silently: put the thread in front of the team.
    log('brain failed — handing off', { conversationId, error: String(err) });
    await crm.handoff(conversationId, 'The AI could not reply (model error). Please follow up.');
    return 'handed_off';
  }

  if (seo && seoPrompt && decision.action === 'reply') {
    decision = await withResearch(deps, seo, seoPrompt, decision, ctx, model, (s) => deps.think(promptFor(s), turns, model));
  }
  if (seo) decision = { ...decision, lead: withLinks(decision.lead, seo.links(ctx), ctx.lead?.fields ?? {}) };

  if (decision.action === 'close') {
    // A clear no with nothing to say: record it, don't message them.
    log('closed quietly', { conversationId, outcome: decision.lead?.outcome });
    await saveLead(deps, conversationId, decision.lead);
    return 'closed';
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
 * Act on the agent's research asks. A quick look runs now and the brain
 * replies again with the facts (keeping the first reply if anything
 * fails); deep research is queued in the background.
 */
async function withResearch(
  deps: TurnDeps,
  seo: TurnResearcher,
  seoPrompt: SeoPrompt,
  first: Decision & { action: 'reply' },
  ctx: Awaited<ReturnType<Crm['getContext']>>,
  model: string,
  thinkAgain: (seo: SeoPrompt) => Promise<string>,
): Promise<Decision> {
  const conversationId = ctx.conversation.id;
  let decision: Decision = first;
  // The lead just shared their link: that is the cue for a quick look,
  // even if the model forgot to ask for one.
  const wantsQuick = first.research === 'quick' || sharedLinkNow(ctx, seo);
  if (wantsQuick && seoPrompt.canQuick) {
    const done = await seo.quick(ctx, model).catch(() => null);
    if (done) {
      try {
        const next = parseDecision(
          await thinkAgain({ ...(await seo.promptFor(ctx)), canQuick: false, justResearched: true }),
        );
        if (next.action === 'reply') decision = { ...next, lead: next.lead ?? first.lead };
      } catch (err) {
        deps.log('seo second reply failed — sent the first', { conversationId, error: String(err) });
      }
    }
  }
  if (decision.action === 'reply' && decision.research === 'deep') {
    const prompt = await seo.promptFor(ctx).catch(() => null);
    if (prompt?.canDeep && seo.startDeep(ctx, model)) deps.log('seo deep research queued', { conversationId });
  }
  if (decision.action === 'reply' && decision.sendReport && seoPrompt.canReport) {
    // Goes to the team reviewer first; the lead gets it after "OK 1234".
    if (await seo.requestReport(ctx).catch(() => false)) deps.log('seo report requested', { conversationId });
  }
  return decision;
}

/** True when the lead's latest messages (since our last reply) contain their Maps link or website. */
export function sharedLinkNow(ctx: Awaited<ReturnType<Crm['getContext']>>, seo: TurnResearcher): boolean {
  const lastAgent = ctx.messages.map((m) => m.role).lastIndexOf('assistant');
  const recent = ctx.messages.slice(lastAgent + 1);
  const now = seo.links({ ...ctx, messages: recent, lead: null });
  return !!(now.mapsLink || now.website);
}

/** Save links the lead shared into lead.fields when the CRM doesn't have them yet. */
export function withLinks(
  lead: LeadUpdate | null,
  links: { mapsLink: string | null; website: string | null },
  saved: Partial<Record<LeadFieldKey, string>>,
): LeadUpdate | null {
  const add: Partial<Record<LeadFieldKey, string>> = {};
  if (links.mapsLink && saved.maps_link !== links.mapsLink) add.maps_link = links.mapsLink;
  if (links.website && saved.website !== links.website) add.website = links.website;
  if (!Object.keys(add).length) return lead;
  return { ...(lead ?? {}), fields: { ...(lead?.fields ?? {}), ...add } };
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
