import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  checkAgentMaySend: vi.fn(),
  claimReplySlot: vi.fn(),
  findExistingContact: vi.fn(),
}))

vi.mock('./agent-bridge', async (orig) => ({
  ...(await orig<typeof import('./agent-bridge')>()),
  checkAgentMaySend: h.checkAgentMaySend,
  claimReplySlot: h.claimReplySlot,
  whatsappConfigOwner: async () => 'owner-1',
}))
vi.mock('@/lib/contacts/dedupe', () => ({ findExistingContact: h.findExistingContact }))
vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: vi.fn(), engineSendMedia: vi.fn(), loadAccountMetaCredentials: vi.fn() }))

import {
  decideSeoReport,
  decideSeoReportById,
  parseReviewBody,
  parseReviewCommand,
  parseSeoReportInput,
  reviewSeoReport,
  reviewerPhone,
} from './agent-seo'
import { ApiError } from '@/lib/api/v1/respond'

const ACCT = 'acct-1'
const CONTACT = '11111111-1111-4111-8111-111111111111'
const CONV = '22222222-2222-4222-8222-222222222222'
const REVIEWER_CONV = '33333333-3333-4333-8333-333333333333'
const REVIEWER = '919000000009'
const env = { SEO_REVIEW_PHONE: `+${REVIEWER}` } as unknown as NodeJS.ProcessEnv
const tests = new Set([REVIEWER])
const PDF = Buffer.from('%PDF-1.3 fake')
const OGG = Buffer.from('OggS fake voice')

/** A Supabase stand-in: every query on a table returns `rows[table]`; updates are recorded. */
function fakeDb(rows: Record<string, unknown>) {
  const updates: { table: string; values: Record<string, unknown> }[] = []
  const inserts: { table: string; values: Record<string, unknown> }[] = []
  const from = (table: string) => {
    let op: 'select' | 'update' | 'insert' = 'select'
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'order', 'limit', 'in']) b[m] = () => b
    b.update = (values: Record<string, unknown>) => ((op = 'update'), updates.push({ table, values }), b)
    b.insert = (values: Record<string, unknown>) => ((op = 'insert'), inserts.push({ table, values }), b)
    const data = () => (op === 'update' ? null : op === 'insert' ? { id: 'new-report' } : rows[table] ?? null)
    b.maybeSingle = async () => ({ data: data(), error: null })
    b.single = async () => ({ data: data(), error: null })
    b.then = (resolve: (v: unknown) => void) => resolve({ data: data(), error: null })
    return b
  }
  return { db: { from } as never, updates, inserts }
}

function fakeStorage() {
  const uploads: string[] = []
  return {
    uploads,
    storage: {
      from: () => ({
        upload: async (path: string) => (uploads.push(path), { error: null }),
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${path}` } }),
        remove: async () => ({ error: null }),
      }),
    },
  }
}

beforeEach(() => {
  h.checkAgentMaySend.mockReset().mockResolvedValue({ conv: { contact_id: CONTACT }, config: {} })
  h.claimReplySlot.mockReset().mockResolvedValue(undefined)
  h.findExistingContact.mockReset().mockResolvedValue({ id: 'reviewer-contact' })
})

describe('parsing', () => {
  it('validates a new report', () => {
    const input = parseSeoReportInput({
      contact_id: CONTACT,
      conversation_id: CONV,
      depth: 'deep',
      link: 'https://maps.app.goo.gl/abc',
      brief: '- Profile: X',
      data: { position: 9 },
      report_text: { headline: 'H' },
      business_name: '  Lavish Spa ',
      match_sure: true,
      credits: 54,
      cost_usd: 0.0571,
    })
    expect(input).toMatchObject({ depth: 'deep', business_name: 'Lavish Spa', credits: 54, cost_usd: 0.0571, match_sure: true })
    expect(() => parseSeoReportInput({ ...input, depth: 'huge' })).toThrow(ApiError)
    expect(() => parseSeoReportInput({ ...input, link: 'javascript:alert(1)' })).toThrow(/web address/)
    expect(() => parseSeoReportInput({ ...input, data: { big: 'x'.repeat(400_000) } })).toThrow(/too large/)
  })

  it('reads the reviewer command', () => {
    expect(parseReviewCommand('OK 1234')).toEqual({ approve: true, code: '1234' })
    expect(parseReviewCommand(' no  4821. ')).toEqual({ approve: false, code: '4821' })
    expect(parseReviewCommand('ok 12345')).toBeNull()
    expect(parseReviewCommand('ok, send 1234 please')).toBeNull()
  })

  it('accepts the reviewer only if they are a test number', () => {
    expect(reviewerPhone(env, tests)).toBe(REVIEWER)
    expect(reviewerPhone(env, new Set(['911']))).toBeNull()
    expect(reviewerPhone({} as unknown as NodeJS.ProcessEnv, tests)).toBeNull()
  })

  it('needs a real PDF', () => {
    expect(parseReviewBody({ pdf_base64: PDF.toString('base64') }).voice).toBeNull()
    expect(() => parseReviewBody({ pdf_base64: Buffer.from('hello').toString('base64') })).toThrow(/not a PDF/)
    const both = parseReviewBody({ pdf_base64: PDF.toString('base64'), audio_base64: OGG.toString('base64'), voice_transcript: 'നമസ്കാരം' })
    expect(both.voice?.transcript).toBe('നമസ്കാരം')
  })
})

const deepRow = {
  id: 'rep-1',
  contact_id: CONTACT,
  conversation_id: CONV,
  depth: 'deep',
  status: 'ready',
  business_name: 'Lavish Spa',
  match_sure: false,
  report_text: { headline: 'You show around 9th' },
  review_code: null,
  pdf_path: null,
  voice_path: null,
}

describe('reviewSeoReport', () => {
  it('reuses the existing code and sends summary, PDF and voice note', async () => {
    const { db, updates } = fakeDb({
      seo_reports: { ...deepRow, review_code: '4821' },
      conversations: { id: REVIEWER_CONV },
      contacts: { name: 'Ada', phone: '919000000001' },
    })
    const { storage } = fakeStorage()
    const sendText = vi.fn().mockResolvedValue({ whatsapp_message_id: 'w1' })
    const sendMedia = vi.fn().mockResolvedValue({ whatsapp_message_id: 'w2' })
    const res = await reviewSeoReport(db, {
      accountId: ACCT,
      userId: null,
      reportId: 'rep-1',
      files: { pdf: PDF, voice: { audio: OGG, transcript: 'നമസ്കാരം' } },
      storage: storage as never,
      sendText,
      sendMedia,
      env,
      testNumbers: tests,
    })
    expect(res).toEqual({ status: 'in_review', review_code: '4821', sent_to_reviewer: true })
    expect(updates[0].values).toMatchObject({ status: 'in_review', review_code: '4821' })
    const summary = sendText.mock.calls[0][0]
    expect(summary.conversationId).toBe(REVIEWER_CONV)
    expect(summary.text).toContain('Reply OK 4821')
    expect(summary.text).toContain('match NOT sure')
    expect(sendMedia.mock.calls.map((c) => c[0].kind)).toEqual(['document', 'audio'])
    expect(sendMedia.mock.calls[0][0].filename).toBe('Google-check-Lavish-Spa.pdf')
  })

  it('refuses without a reviewer that is a test number', async () => {
    const { db } = fakeDb({ seo_reports: deepRow })
    const { storage } = fakeStorage()
    await expect(
      reviewSeoReport(db, { accountId: ACCT, userId: null, reportId: 'rep-1', files: { pdf: PDF, voice: null }, storage: storage as never, env, testNumbers: new Set() }),
    ).rejects.toThrow(/SEO_REVIEW_PHONE/)
  })
})

describe('decideSeoReport', () => {
  const inReview = { ...deepRow, status: 'in_review', review_code: '4821', pdf_path: 'a/report.pdf', voice_path: 'a/voice.ogg', report_text: { voiceScript: 'നമസ്കാരം' } }
  const fromReviewer = { id: REVIEWER_CONV, contact_id: 'reviewer-contact', contacts: { phone: REVIEWER } }
  const senders = () => ({
    sendText: vi.fn().mockResolvedValue({ whatsapp_message_id: 't' }),
    sendMedia: vi.fn().mockResolvedValue({ whatsapp_message_id: 'm' }),
    storage: fakeStorage().storage as never,
    env,
    testNumbers: tests,
  })

  it('only the reviewer may decide', async () => {
    const { db } = fakeDb({ conversations: { ...fromReviewer, contacts: { phone: '919000000001' } }, seo_reports: inReview })
    await expect(
      decideSeoReport(db, { accountId: ACCT, userId: null, fromConversationId: REVIEWER_CONV, code: '4821', approve: true, ...senders() }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('OK sends the PDF and voice note to the lead under the reply rules', async () => {
    const { db, updates } = fakeDb({ conversations: fromReviewer, seo_reports: inReview })
    const s = senders()
    const res = await decideSeoReport(db, { accountId: ACCT, userId: null, fromConversationId: REVIEWER_CONV, code: '4821', approve: true, ...s })
    expect(res.result).toBe('sent')
    expect(h.checkAgentMaySend).toHaveBeenCalledWith(db, ACCT, CONV, null)
    expect(h.claimReplySlot).toHaveBeenCalledTimes(1)
    expect(s.sendMedia.mock.calls.map((c) => [c[0].conversationId, c[0].kind])).toEqual([
      [CONV, 'document'],
      [CONV, 'audio'],
    ])
    expect(s.sendMedia.mock.calls[1][0].contentText).toBe('നമസ്കാരം')
    expect(updates.at(-1)?.values).toMatchObject({ status: 'sent' })
    expect(s.sendText.mock.calls[0][0]).toMatchObject({ conversationId: REVIEWER_CONV, text: 'Sent report 4821 to the lead.' })
  })

  it('NO discards it and nothing goes to the lead', async () => {
    const { db, updates } = fakeDb({ conversations: fromReviewer, seo_reports: inReview })
    const s = senders()
    const res = await decideSeoReport(db, { accountId: ACCT, userId: null, fromConversationId: REVIEWER_CONV, code: '4821', approve: false, ...s })
    expect(res.result).toBe('discarded')
    expect(s.sendMedia).not.toHaveBeenCalled()
    expect(updates[0].values).toMatchObject({ status: 'discarded' })
  })

  it('tells the reviewer when the lead chat is taken over', async () => {
    h.checkAgentMaySend.mockRejectedValue(new ApiError('conflict', 'assigned: A team member is assigned to this conversation', 409))
    const { db } = fakeDb({ conversations: fromReviewer, seo_reports: inReview })
    const s = senders()
    const res = await decideSeoReport(db, { accountId: ACCT, userId: null, fromConversationId: REVIEWER_CONV, code: '4821', approve: true, ...s })
    expect(res).toEqual({ result: 'refused', message: expect.stringContaining('A team member is assigned') })
    expect(s.sendMedia).not.toHaveBeenCalled()
  })

  it('says so when no report has that code', async () => {
    const { db } = fakeDb({ conversations: fromReviewer, seo_reports: null })
    const s = senders()
    const res = await decideSeoReport(db, { accountId: ACCT, userId: null, fromConversationId: REVIEWER_CONV, code: '9999', approve: true, ...s })
    expect(res.result).toBe('not_found')
  })
})

describe('decideSeoReportById (dashboard)', () => {
  const inReview = { ...deepRow, status: 'in_review', review_code: '4821', pdf_path: 'a/report.pdf', voice_path: null, report_text: null }

  it('approves a waiting report from the dashboard', async () => {
    const { db, updates } = fakeDb({ seo_reports: inReview })
    const sendMedia = vi.fn().mockResolvedValue({ whatsapp_message_id: 'm' })
    const res = await decideSeoReportById(db, { accountId: ACCT, userId: null, reportId: 'rep-1', approve: true, sendMedia, storage: fakeStorage().storage as never })
    expect(res).toEqual({ result: 'sent', message: 'Sent report 4821 to the lead.' })
    expect(sendMedia).toHaveBeenCalledTimes(1)
    expect(updates.at(-1)?.values).toMatchObject({ status: 'sent' })
  })

  it('says so when the report is not waiting', async () => {
    const { db } = fakeDb({ seo_reports: null })
    const res = await decideSeoReportById(db, { accountId: ACCT, userId: null, reportId: 'rep-1', approve: false })
    expect(res.result).toBe('not_found')
  })
})
