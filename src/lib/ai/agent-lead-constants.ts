// ============================================================
// Names the external AI agent uses in the CRM: its contact fields,
// interest and outcome tags, and the "AI Sales" pipeline.
//
// Pure constants with no imports, so both server code (agent-lead.ts)
// and client components (the AI Agents → Team view) can share them.
// ============================================================

export const LEAD_FIELDS = {
  business_type: 'Business type',
  location: 'Location',
  ads_before: 'Ads before?',
  goal: 'Main goal',
  budget: 'Monthly ad budget',
  plan: 'Interested plan',
  main_doubt: 'Main doubt',
  website: 'Website',
  maps_link: 'Google Maps link',
  gap_agreed: 'Gap agreed',
  next_step: 'AI next step',
  summary: 'AI summary',
} as const
export type LeadFieldKey = keyof typeof LEAD_FIELDS

export const TEMPERATURE_TAGS = {
  hot: { name: 'Hot', color: '#ef4444' },
  warm: { name: 'Warm', color: '#f59e0b' },
  cold: { name: 'Cold', color: '#3b82f6' },
} as const
export type Temperature = keyof typeof TEMPERATURE_TAGS

export const OUTCOME_TAGS = {
  lost: { name: 'Lost', color: '#6b7280' },
  not_a_fit: { name: 'Not a fit', color: '#a855f7' },
  silent: { name: 'Silent', color: '#94a3b8' },
} as const
/** Outcomes the agent may set from the chat. `silent` is set only by the
 *  timer (sweepSilentLeads); `won` only by the team (deal → Won). */
export type AgentOutcome = 'lost' | 'not_a_fit'

export const AI_PIPELINE_NAME = 'AI Sales'
export const AI_STAGES = [
  { key: 'new', name: 'New lead', color: '#94a3b8' },
  { key: 'talking', name: 'Talking', color: '#3b82f6' },
  { key: 'price_shared', name: 'Price shared', color: '#f59e0b' },
  { key: 'proof_shared', name: 'Proof shared', color: '#8b5cf6' },
  { key: 'ready', name: 'Ready to start', color: '#22c55e' },
] as const
export type StageKey = (typeof AI_STAGES)[number]['key']
