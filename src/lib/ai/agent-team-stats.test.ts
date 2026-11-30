import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadTeamSettings, loadTeamStats } from './agent-team-stats'

/** One recorded query: its table and every filter call. */
interface Query {
  table: string
  calls: [string, ...unknown[]][]
  head: boolean
}

type Resolve = (q: Query) => { data?: unknown; count?: number; error?: { message: string } }

/** Chainable stand-in for the Supabase query builder. */
function fakeDb(resolve: Resolve) {
  const queries: Query[] = []
  const db = {
    from(table: string) {
      const q: Query = { table, calls: [], head: false }
      queries.push(q)
      const builder: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'in', 'gte', 'not', 'order', 'limit', 'maybeSingle']) {
        builder[m] = (...args: unknown[]) => {
          q.calls.push([m, ...args])
          if (m === 'select' && (args[1] as { head?: boolean } | undefined)?.head) q.head = true
          return builder
        }
      }
      builder.then = (onOk: (v: unknown) => unknown, onErr?: (e: unknown) => unknown) => {
        const r = resolve(q)
        return Promise.resolve({ data: r.data ?? null, count: r.count ?? null, error: r.error ?? null }).then(
          onOk,
          onErr,
        )
      }
      return builder
    },
  }
  return { db: db as unknown as SupabaseClient, queries }
}

const has = (q: Query, ...call: unknown[]) =>
  q.calls.some((c) => c.length === call.length && c.every((v, i) => v === call[i]))

const ACCOUNT = 'acct-1'
const NOW = new Date('2026-11-28T00:00:00Z')

describe('loadTeamStats', () => {
  it('counts messages, handoffs, tags and pipeline deals for the account', async () => {
    const { db, queries } = fakeDb((q) => {
      if (q.table === 'messages') {
        const audio = has(q, 'eq', 'content_type', 'audio')
        const transcribed = has(q, 'not', 'content_text', 'is', null)
        const ai = has(q, 'eq', 'ai_generated', true)
        const week = q.calls.some((c) => c[0] === 'gte' && c[2] === '2026-11-21T00:00:00.000Z')
        if (ai && audio) return { count: 6 }
        if (ai) return { count: week ? 4 : 20 }
        if (transcribed) return { count: 2 }
        if (audio) return { count: 3 }
        return { count: week ? 9 : 40 }
      }
      if (q.table === 'conversations') {
        return { count: has(q, 'eq', 'ai_autoreply_disabled', true) ? 1 : 5 }
      }
      if (q.table === 'tags') {
        return {
          data: [
            { id: 't-hot', name: 'Hot' },
            { id: 't-hot-dupe', name: 'Hot' },
            { id: 't-silent', name: 'Silent' },
          ],
        }
      }
      if (q.table === 'contact_tags') {
        const ids = q.calls.find((c) => c[0] === 'in')?.[2] as string[]
        return { count: ids.includes('t-hot') ? 7 : 2 }
      }
      if (q.table === 'pipelines') return { data: [{ id: 'p-1' }] }
      if (q.table === 'pipeline_stages') {
        return {
          data: [
            { id: 's-talk', name: 'Talking' },
            { id: 's-price', name: 'Price shared' },
            { id: 's-other', name: 'Team stage' },
          ],
        }
      }
      if (q.table === 'deals') {
        return {
          data: [
            { stage_id: 's-talk', status: 'open' },
            { stage_id: 's-talk', status: 'open' },
            { stage_id: 's-price', status: 'open' },
            { stage_id: 's-other', status: 'open' },
            { stage_id: 's-price', status: 'won' },
            { stage_id: 's-talk', status: 'lost' },
          ],
        }
      }
      throw new Error(`unexpected table ${q.table}`)
    })

    const stats = await loadTeamStats(db, ACCOUNT, NOW)

    expect(stats).toMatchObject({
      customerMessages7d: 9,
      customerMessages30d: 40,
      voiceNotes30d: 3,
      voiceNotesTranscribed30d: 2,
      aiMessages7d: 4,
      aiMessages30d: 20,
      aiVoiceNotes30d: 6,
      handedOff: 5,
      pausedNow: 1,
      tags: { hot: 7, warm: 0, cold: 0, silent: 2, lost: 0, notAFit: 0 },
      stages: { new: 0, talking: 2, price_shared: 1, proof_shared: 0, ready: 0 },
      deals: { open: 4, won: 1, lost: 1 },
    })

    // Messages have no account_id: they are scoped through the chat.
    for (const q of queries.filter((x) => x.table === 'messages')) {
      expect(has(q, 'eq', 'conversations.account_id', ACCOUNT)).toBe(true)
      expect(q.head).toBe(true)
    }
    for (const table of ['conversations', 'tags', 'pipelines', 'deals']) {
      for (const q of queries.filter((x) => x.table === table)) {
        expect(has(q, 'eq', 'account_id', ACCOUNT), table).toBe(true)
      }
    }
  })

  it('returns zero pipeline counts when the AI Sales pipeline does not exist yet', async () => {
    const { db } = fakeDb((q) => {
      if (q.table === 'tags' || q.table === 'pipelines') return { data: [] }
      return { count: 0 }
    })
    const stats = await loadTeamStats(db, ACCOUNT, NOW)
    expect(stats.deals).toEqual({ open: 0, won: 0, lost: 0 })
    expect(stats.stages.talking).toBe(0)
  })

  it('fails loudly when a query errors', async () => {
    const { db } = fakeDb((q) => (q.table === 'conversations' ? { error: { message: 'boom' } } : { data: [], count: 0 }))
    await expect(loadTeamStats(db, ACCOUNT, NOW)).rejects.toThrow('boom')
  })
})

describe('loadTeamSettings', () => {
  it('shapes the AI config without keys and names the handoff person', async () => {
    const { db, queries } = fakeDb((q) => {
      if (q.table === 'ai_configs') {
        return {
          data: {
            provider: 'openai',
            model: 'gpt-5.4-mini',
            system_prompt: 'You sell Meta Ads.',
            is_active: true,
            auto_reply_enabled: true,
            auto_reply_max_per_conversation: 20,
            handoff_agent_id: 'user-9',
          },
        }
      }
      if (q.table === 'ai_knowledge_documents') return { count: 3 }
      if (q.table === 'profiles') return { data: { full_name: 'Anu', email: 'anu@example.com' } }
      throw new Error(`unexpected table ${q.table}`)
    })

    const settings = await loadTeamSettings(db, ACCOUNT, true)

    expect(settings).toEqual({
      configured: true,
      aiEnabled: true,
      autoReplyEnabled: true,
      replyLimit: 20,
      handoffAgentName: 'Anu',
      provider: 'openai',
      model: 'gpt-5.4-mini',
      businessPrompt: 'You sell Meta Ads.',
      knowledgeDocs: 3,
      externalMode: true,
    })
    const select = queries.find((q) => q.table === 'ai_configs')!.calls.find((c) => c[0] === 'select')![1] as string
    expect(select).not.toContain('api_key')
  })

  it('reports an unconfigured account', async () => {
    const { db } = fakeDb((q) => (q.table === 'ai_configs' ? { data: null } : { count: 0 }))
    const settings = await loadTeamSettings(db, ACCOUNT, false)
    expect(settings.configured).toBe(false)
    expect(settings.aiEnabled).toBe(false)
    expect(settings.handoffAgentName).toBeNull()
  })
})
