// ============================================================
// Overview data for the agent's own dashboard (agent/, served behind
// its login): the account's AI settings and counts derived from CRM
// data (messages, handoffs, the agent's tags and its AI Sales
// pipeline). Read-only, and always filtered to one account.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  AI_PIPELINE_NAME,
  AI_STAGES,
  OUTCOME_TAGS,
  TEMPERATURE_TAGS,
  type StageKey,
} from './agent-lead-constants'

/** The account's AI settings as the dashboard shows them (no keys). */
export interface TeamSettings {
  configured: boolean
  aiEnabled: boolean
  autoReplyEnabled: boolean
  replyLimit: number | null
  handoffAgentName: string | null
  provider: string | null
  /** Settings → AI model; the agent uses it unless OPENAI_MODEL overrides it. */
  model: string | null
  businessPrompt: string | null
  knowledgeDocs: number
  /** AI_AGENT_MODE=external: the agent service answers, not the built-in bot. */
  externalMode: boolean
}

/** Counts derived from CRM data. */
export interface TeamStats {
  customerMessages7d: number
  customerMessages30d: number
  voiceNotes30d: number
  voiceNotesTranscribed30d: number
  aiMessages7d: number
  aiMessages30d: number
  /** Voice notes the AI sent (voice replies) in the last 30 days. */
  aiVoiceNotes30d: number
  /** Chats the AI has handed to the team (all time). */
  handedOff: number
  /** Chats where the AI is paused right now. */
  pausedNow: number
  tags: { hot: number; warm: number; cold: number; silent: number; lost: number; notAFit: number }
  stages: Record<StageKey, number>
  deals: { open: number; won: number; lost: number }
}

export interface TeamOverview {
  settings: TeamSettings
  /** Null when the counts could not be loaded. */
  stats: TeamStats | null
}

const DAY_MS = 86_400_000
const DEAL_SCAN_LIMIT = 5000

interface CountResult {
  count: number | null
  error: { message: string } | null
}

async function countOf(query: PromiseLike<CountResult>): Promise<number> {
  const { count, error } = await query
  if (error) throw new Error(error.message)
  return count ?? 0
}

/** Messages in this account's conversations (messages have no
 *  account_id of their own). */
function messagesCount(db: SupabaseClient, accountId: string) {
  return db
    .from('messages')
    .select('id, conversations!inner(account_id)', { count: 'exact', head: true })
    .eq('conversations.account_id', accountId)
}

async function tagCounts(db: SupabaseClient, accountId: string) {
  const names = [
    ...Object.values(TEMPERATURE_TAGS).map((t) => t.name),
    ...Object.values(OUTCOME_TAGS).map((t) => t.name),
  ]
  const { data, error } = await db
    .from('tags')
    .select('id, name')
    .eq('account_id', accountId)
    .in('name', names)
  if (error) throw new Error(error.message)

  const idsByName = new Map<string, string[]>()
  for (const row of (data ?? []) as { id: string; name: string }[]) {
    idsByName.set(row.name, [...(idsByName.get(row.name) ?? []), row.id])
  }
  const contactsWith = async (name: string) => {
    const ids = idsByName.get(name)
    if (!ids?.length) return 0
    return countOf(
      db.from('contact_tags').select('contact_id', { count: 'exact', head: true }).in('tag_id', ids),
    )
  }
  const [hot, warm, cold, silent, lost, notAFit] = await Promise.all([
    contactsWith(TEMPERATURE_TAGS.hot.name),
    contactsWith(TEMPERATURE_TAGS.warm.name),
    contactsWith(TEMPERATURE_TAGS.cold.name),
    contactsWith(OUTCOME_TAGS.silent.name),
    contactsWith(OUTCOME_TAGS.lost.name),
    contactsWith(OUTCOME_TAGS.not_a_fit.name),
  ])
  return { hot, warm, cold, silent, lost, notAFit }
}

async function pipelineCounts(db: SupabaseClient, accountId: string) {
  const stages = Object.fromEntries(AI_STAGES.map((s) => [s.key, 0])) as Record<StageKey, number>
  const deals = { open: 0, won: 0, lost: 0 }

  const { data: pipes, error: pipeErr } = await db
    .from('pipelines')
    .select('id')
    .eq('account_id', accountId)
    .eq('name', AI_PIPELINE_NAME)
    .order('created_at', { ascending: true })
    .limit(1)
  if (pipeErr) throw new Error(pipeErr.message)
  const pipelineId = (pipes?.[0] as { id: string } | undefined)?.id
  if (!pipelineId) return { stages, deals }

  const [{ data: stageRows, error: stageErr }, { data: dealRows, error: dealErr }] = await Promise.all([
    db.from('pipeline_stages').select('id, name').eq('pipeline_id', pipelineId),
    db
      .from('deals')
      .select('stage_id, status')
      .eq('account_id', accountId)
      .eq('pipeline_id', pipelineId)
      .limit(DEAL_SCAN_LIMIT),
  ])
  if (stageErr) throw new Error(stageErr.message)
  if (dealErr) throw new Error(dealErr.message)

  const keyByStageId = new Map<string, StageKey>()
  for (const row of (stageRows ?? []) as { id: string; name: string }[]) {
    const stage = AI_STAGES.find((s) => s.name === row.name)
    if (stage) keyByStageId.set(row.id, stage.key)
  }
  for (const deal of (dealRows ?? []) as { stage_id: string; status: string }[]) {
    if (deal.status === 'won') deals.won++
    else if (deal.status === 'lost') deals.lost++
    else {
      deals.open++
      const key = keyByStageId.get(deal.stage_id)
      if (key) stages[key]++
    }
  }
  return { stages, deals }
}

/** Counts shown on the character cards. */
export async function loadTeamStats(
  db: SupabaseClient,
  accountId: string,
  now: Date = new Date(),
): Promise<TeamStats> {
  const since7 = new Date(now.getTime() - 7 * DAY_MS).toISOString()
  const since30 = new Date(now.getTime() - 30 * DAY_MS).toISOString()
  const fromLeads = () => messagesCount(db, accountId).eq('sender_type', 'customer')

  const [
    customerMessages7d,
    customerMessages30d,
    voiceNotes30d,
    voiceNotesTranscribed30d,
    aiMessages7d,
    aiMessages30d,
    aiVoiceNotes30d,
    handedOff,
    pausedNow,
    tags,
    pipeline,
  ] = await Promise.all([
    countOf(fromLeads().gte('created_at', since7)),
    countOf(fromLeads().gte('created_at', since30)),
    countOf(fromLeads().eq('content_type', 'audio').gte('created_at', since30)),
    countOf(
      fromLeads().eq('content_type', 'audio').not('content_text', 'is', null).gte('created_at', since30),
    ),
    countOf(messagesCount(db, accountId).eq('ai_generated', true).gte('created_at', since7)),
    countOf(messagesCount(db, accountId).eq('ai_generated', true).gte('created_at', since30)),
    countOf(
      messagesCount(db, accountId)
        .eq('ai_generated', true)
        .eq('content_type', 'audio')
        .gte('created_at', since30),
    ),
    countOf(
      db
        .from('conversations')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId)
        .not('ai_handoff_summary', 'is', null),
    ),
    countOf(
      db
        .from('conversations')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId)
        .eq('ai_autoreply_disabled', true),
    ),
    tagCounts(db, accountId),
    pipelineCounts(db, accountId),
  ])

  return {
    customerMessages7d,
    customerMessages30d,
    voiceNotes30d,
    voiceNotesTranscribed30d,
    aiMessages7d,
    aiMessages30d,
    aiVoiceNotes30d,
    handedOff,
    pausedNow,
    tags,
    stages: pipeline.stages,
    deals: pipeline.deals,
  }
}

/** The account's AI settings as the Team view shows them. Never
 *  returns the API keys. */
export async function loadTeamSettings(
  db: SupabaseClient,
  accountId: string,
  externalMode: boolean,
): Promise<TeamSettings> {
  const [{ data: config, error }, knowledgeDocs] = await Promise.all([
    db
      .from('ai_configs')
      .select(
        'provider, model, system_prompt, is_active, auto_reply_enabled, auto_reply_max_per_conversation, handoff_agent_id',
      )
      .eq('account_id', accountId)
      .maybeSingle(),
    countOf(
      db
        .from('ai_knowledge_documents')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId),
    ),
  ])
  if (error) throw new Error(error.message)

  const row = config as {
    provider: string | null
    model: string | null
    system_prompt: string | null
    is_active: boolean | null
    auto_reply_enabled: boolean | null
    auto_reply_max_per_conversation: number | null
    handoff_agent_id: string | null
  } | null

  let handoffAgentName: string | null = null
  if (row?.handoff_agent_id) {
    const { data: profile } = await db
      .from('profiles')
      .select('full_name, email')
      .eq('account_id', accountId)
      .eq('user_id', row.handoff_agent_id)
      .maybeSingle()
    const p = profile as { full_name: string | null; email: string | null } | null
    handoffAgentName = p?.full_name?.trim() || p?.email || 'A team member'
  }

  return {
    configured: !!row,
    aiEnabled: !!row?.is_active,
    autoReplyEnabled: !!row?.auto_reply_enabled,
    replyLimit: row?.auto_reply_max_per_conversation ?? null,
    handoffAgentName,
    provider: row?.provider ?? null,
    model: row?.model ?? null,
    businessPrompt: row?.system_prompt ?? null,
    knowledgeDocs,
    externalMode,
  }
}
