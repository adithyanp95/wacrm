// ============================================================
// SEO Researcher reports from the external AI agent (agent/).
//
// The agent researches how a lead's business shows on Google and keeps
// each result here (`seo_reports`). A deep report — a PDF plus a voice
// note — never goes straight to the lead: it is sent to the team's
// reviewer number first, who replies "OK 1234" or "NO 1234" on WhatsApp.
//
// Rules enforced HERE (not in the agent):
//   - the reviewer must be SEO_REVIEW_PHONE AND one of TEST_PHONE_NUMBERS
//   - only that reviewer's own chat can approve or discard a report
//   - sending to the lead obeys the same AI rules as any agent reply
//     (AI on, not paused, no human assigned, reply limit — one slot)
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'
import { ApiError } from '@/lib/api/v1/respond'
import { isUuid } from '@/lib/api/v1/pagination'
import { engineSendMedia, engineSendText } from '@/lib/flows/meta-send'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { MIRROR_BUCKET } from '@/lib/whatsapp/mirror-inbound-media'
import { buildMediaPath } from '@/lib/storage/upload-media'
import { configuredTestNumbers, isTestNumber } from '@/lib/inbox/test-reset'
import { findExistingContact } from '@/lib/contacts/dedupe'
import { normalizePhone } from '@/lib/whatsapp/phone-utils'
import { cleanUrl } from './agent-lead'
import {
  checkAgentMaySend,
  claimReplySlot,
  parseVoiceReplyBody,
  whatsappConfigOwner,
  type VoiceStorage,
} from './agent-bridge'

export const MAX_BRIEF = 6000
export const MAX_DATA_BYTES = 300_000
export const MAX_TEXT_BYTES = 20_000
export const MAX_PDF_BYTES = 5 * 1024 * 1024

export type SeoDepth = 'quick' | 'deep'
export type SeoStatus = 'ready' | 'in_review' | 'sent' | 'discarded' | 'failed'

export interface SeoReportInput {
  contact_id: string
  conversation_id: string | null
  depth: SeoDepth
  link: string
  business_name: string | null
  match_sure: boolean
  brief: string
  data: Record<string, unknown>
  report_text: Record<string, unknown> | null
  credits: number
  cost_usd: number
}

const byteLength = (v: unknown) => Buffer.byteLength(JSON.stringify(v ?? null), 'utf8')
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Validate a new report from the agent. */
export function parseSeoReportInput(body: unknown): SeoReportInput {
  if (!isObject(body)) throw new ApiError('bad_request', 'Body must be a JSON object', 400)
  const b = body
  if (typeof b.contact_id !== 'string' || !isUuid(b.contact_id)) {
    throw new ApiError('bad_request', "'contact_id' must be a contact id", 400)
  }
  if (b.conversation_id != null && (typeof b.conversation_id !== 'string' || !isUuid(b.conversation_id))) {
    throw new ApiError('bad_request', "'conversation_id' must be a conversation id", 400)
  }
  if (b.depth !== 'quick' && b.depth !== 'deep') {
    throw new ApiError('bad_request', "'depth' must be quick or deep", 400)
  }
  const link = cleanUrl(b.link)
  if (!link) throw new ApiError('bad_request', "'link' must be a web address", 400)
  if (typeof b.brief !== 'string' || !b.brief.trim() || b.brief.length > MAX_BRIEF) {
    throw new ApiError('bad_request', `'brief' is required (at most ${MAX_BRIEF} characters)`, 400)
  }
  const data = isObject(b.data) ? b.data : {}
  if (byteLength(data) > MAX_DATA_BYTES) throw new ApiError('bad_request', "'data' is too large", 400)
  const text = isObject(b.report_text) ? b.report_text : null
  if (text && byteLength(text) > MAX_TEXT_BYTES) throw new ApiError('bad_request', "'report_text' is too large", 400)
  const credits = Number(b.credits)
  const cost = Number(b.cost_usd)
  return {
    contact_id: b.contact_id,
    conversation_id: (b.conversation_id as string | undefined) ?? null,
    depth: b.depth,
    link,
    business_name: typeof b.business_name === 'string' ? b.business_name.trim().slice(0, 200) || null : null,
    match_sure: b.match_sure === true,
    brief: b.brief.trim(),
    data,
    report_text: text,
    credits: Number.isInteger(credits) && credits >= 0 && credits <= 10_000 ? credits : 0,
    cost_usd: Number.isFinite(cost) && cost >= 0 && cost <= 1000 ? Math.round(cost * 10_000) / 10_000 : 0,
  }
}

/** Save a research result. The contact (and chat) must belong to the account. */
export async function createSeoReport(
  db: SupabaseClient,
  accountId: string,
  input: SeoReportInput,
): Promise<{ id: string }> {
  const { data: contact } = await db
    .from('contacts')
    .select('id')
    .eq('id', input.contact_id)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!contact) throw new ApiError('not_found', 'Contact not found', 404)
  if (input.conversation_id) {
    const { data: conv } = await db
      .from('conversations')
      .select('id, contact_id')
      .eq('id', input.conversation_id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!conv || conv.contact_id !== input.contact_id) {
      throw new ApiError('not_found', 'Conversation not found for this contact', 404)
    }
  }
  const { data, error } = await db
    .from('seo_reports')
    .insert({ account_id: accountId, status: 'ready', ...input })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[agent-seo] insert failed:', error)
    throw new ApiError('internal', 'Failed to save the report', 500)
  }
  return { id: data.id as string }
}

const LIST_COLUMNS =
  'id, contact_id, conversation_id, depth, status, link, business_name, match_sure, brief, credits, cost_usd, review_code, error, created_at, reviewed_at, sent_at'

/**
 * Reports, newest first. With `contactId`, the full research and report
 * text are included (the agent rebuilds its memory from them).
 */
export async function listSeoReports(
  db: SupabaseClient,
  accountId: string,
  opts: { contactId?: string | null; status?: string | null; limit?: number },
): Promise<Record<string, unknown>[]> {
  let q = db
    .from('seo_reports')
    .select(opts.contactId ? `${LIST_COLUMNS}, data, report_text` : LIST_COLUMNS)
    .eq('account_id', accountId)
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(opts.limit ?? 20, 1), 50))
  if (opts.contactId) {
    if (!isUuid(opts.contactId)) throw new ApiError('bad_request', "'contact_id' must be a contact id", 400)
    q = q.eq('contact_id', opts.contactId)
  }
  if (opts.status) {
    if (!['ready', 'in_review', 'sent', 'discarded', 'failed'].includes(opts.status)) {
      throw new ApiError('bad_request', "'status' is not a report status", 400)
    }
    q = q.eq('status', opts.status)
  }
  const { data, error } = await q
  if (error) {
    console.error('[agent-seo] list failed:', error)
    throw new ApiError('internal', 'Failed to read reports', 500)
  }
  return (data ?? []) as unknown as Record<string, unknown>[]
}

// ── Review ──────────────────────────────────────────────────

/** The reviewer's phone (digits), only if it is also a configured test number. */
export function reviewerPhone(env: NodeJS.ProcessEnv = process.env, tests = configuredTestNumbers()): string | null {
  const raw = env.SEO_REVIEW_PHONE?.trim()
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  return digits && isTestNumber(digits, tests) ? digits : null
}

export interface ReviewFiles {
  pdf: Buffer
  voice: { audio: Buffer; transcript: string } | null
}

/** Validate the review body: the PDF and, optionally, the voice note. */
export function parseReviewBody(body: unknown): ReviewFiles {
  if (!isObject(body)) throw new ApiError('bad_request', 'Body must be a JSON object', 400)
  if (typeof body.pdf_base64 !== 'string' || !body.pdf_base64) {
    throw new ApiError('bad_request', "'pdf_base64' is required", 400)
  }
  const pdf = Buffer.from(body.pdf_base64, 'base64')
  if (pdf.length === 0 || pdf.length > MAX_PDF_BYTES) {
    throw new ApiError('bad_request', `The PDF must be 1 byte to ${MAX_PDF_BYTES} bytes`, 400)
  }
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ApiError('bad_request', 'That is not a PDF', 400)
  let voice: ReviewFiles['voice'] = null
  if (body.audio_base64 !== undefined) {
    const v = parseVoiceReplyBody({ audio_base64: body.audio_base64, transcript: body.voice_transcript })
    voice = { audio: v.audio, transcript: v.transcript }
  }
  return { pdf, voice }
}

export interface SeoSenders {
  storage?: VoiceStorage
  sendText?: typeof engineSendText
  sendMedia?: typeof engineSendMedia
  env?: NodeJS.ProcessEnv
  testNumbers?: Set<string>
  random?: () => number
  now?: () => number
}

interface ReportRow {
  id: string
  contact_id: string
  conversation_id: string | null
  depth: SeoDepth
  status: SeoStatus
  business_name: string | null
  match_sure: boolean
  report_text: { headline?: string } | null
  review_code: string | null
  pdf_path: string | null
  voice_path: string | null
}

async function loadReport(db: SupabaseClient, accountId: string, id: string): Promise<ReportRow> {
  const { data } = await db
    .from('seo_reports')
    .select('id, contact_id, conversation_id, depth, status, business_name, match_sure, report_text, review_code, pdf_path, voice_path')
    .eq('id', id)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!data) throw new ApiError('not_found', 'Report not found', 404)
  return data as ReportRow
}

/** The reviewer's contact and newest chat in this account. */
async function reviewerChat(db: SupabaseClient, accountId: string, phone: string) {
  const contact = await findExistingContact(db, accountId, phone)
  if (!contact) return null
  const { data: conv } = await db
    .from('conversations')
    .select('id')
    .eq('account_id', accountId)
    .eq('contact_id', contact.id as string)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return conv ? { contactId: contact.id as string, conversationId: conv.id as string } : null
}

const fileName = (name: string | null) =>
  `Google-check-${(name ?? 'business').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'business'}.pdf`

/**
 * Store the PDF (+ voice note) and send them to the reviewer with a
 * 4-digit code. If WhatsApp refuses (the reviewer hasn't messaged in 24
 * hours), the report still waits in review and can be approved from the
 * dashboard.
 */
export async function reviewSeoReport(
  db: SupabaseClient,
  args: { accountId: string; userId: string | null; reportId: string; files: ReviewFiles } & SeoSenders,
): Promise<{ status: 'in_review'; review_code: string; sent_to_reviewer: boolean; error?: string }> {
  const { accountId, reportId, files } = args
  const report = await loadReport(db, accountId, reportId)
  if (report.depth !== 'deep') throw new ApiError('bad_request', 'Only deep research has a report to review', 400)
  if (report.status !== 'ready' && report.status !== 'in_review') {
    throw new ApiError('conflict', `The report is already ${report.status}`, 409)
  }
  const phone = reviewerPhone(args.env, args.testNumbers ?? configuredTestNumbers())
  if (!phone) {
    throw new ApiError('conflict', 'SEO_REVIEW_PHONE is not set, or is not one of TEST_PHONE_NUMBERS', 409)
  }
  const reviewer = await reviewerChat(db, accountId, phone)

  const storage = args.storage ?? (supabaseAdmin().storage as unknown as VoiceStorage)
  const bucket = storage.from(MIRROR_BUCKET)
  const now = args.now?.() ?? Date.now()
  const pdfPath = buildMediaPath(accountId, 'seo-report.pdf', now, 'seo-reports')
  const up = await bucket.upload(pdfPath, files.pdf, { contentType: 'application/pdf', cacheControl: '3600', upsert: false })
  if (up.error) throw new ApiError('internal', 'Failed to store the PDF', 500)
  let voicePath: string | null = null
  if (files.voice) {
    voicePath = buildMediaPath(accountId, 'seo-voice.ogg', now, 'seo-reports')
    const v = await bucket.upload(voicePath, files.voice.audio, { contentType: 'audio/ogg', cacheControl: '3600', upsert: false })
    if (v.error) voicePath = null
  }

  // A code no other open review in this account is using.
  const random = args.random ?? Math.random
  let code = report.review_code
  for (let i = 0; !code && i < 20; i++) {
    const candidate = String(1000 + Math.floor(random() * 9000))
    const { data: clash } = await db
      .from('seo_reports')
      .select('id')
      .eq('account_id', accountId)
      .eq('status', 'in_review')
      .eq('review_code', candidate)
      .maybeSingle()
    if (!clash) code = candidate
  }
  if (!code) throw new ApiError('internal', 'Could not pick a review code', 500)

  const { error: upErr } = await db
    .from('seo_reports')
    .update({
      status: 'in_review',
      review_code: code,
      pdf_path: pdfPath,
      voice_path: voicePath,
      report_text: { ...(report.report_text ?? {}), voiceScript: files.voice?.transcript ?? null },
      error: null,
    })
    .eq('id', report.id)
    .eq('account_id', accountId)
  if (upErr) {
    console.error('[agent-seo] review update failed:', upErr)
    throw new ApiError('internal', 'Failed to update the report', 500)
  }

  if (!reviewer) {
    return { status: 'in_review', review_code: code, sent_to_reviewer: false, error: 'The reviewer has no chat with this WhatsApp number yet' }
  }

  const { data: lead } = await db
    .from('contacts')
    .select('name, phone')
    .eq('id', report.contact_id)
    .eq('account_id', accountId)
    .maybeSingle()
  const sendText = args.sendText ?? engineSendText
  const sendMedia = args.sendMedia ?? engineSendMedia
  const senderId = args.userId ?? (await whatsappConfigOwner(db, accountId))
  const base = { accountId, userId: senderId, conversationId: reviewer.conversationId, contactId: reviewer.contactId, aiGenerated: true }
  const summary = [
    `SEO report to review (code ${code})`,
    `Lead: ${lead?.name ?? 'no name'} (${lead?.phone ?? '?'})`,
    `Business: ${report.business_name ?? '?'}${report.match_sure ? '' : ' (match NOT sure, please check)'}`,
    report.report_text?.headline ? `Headline: ${report.report_text.headline}` : null,
    '',
    `Reply OK ${code} to send it to the lead, or NO ${code} to discard it.`,
  ]
    .filter((l) => l !== null)
    .join('\n')
  try {
    await sendText({ ...base, text: summary })
    await sendMedia({
      ...base,
      kind: 'document',
      link: bucket.getPublicUrl(pdfPath).data.publicUrl,
      filename: fileName(report.business_name),
      preview: '📄 SEO report',
    })
    if (voicePath && files.voice) {
      await sendMedia({
        ...base,
        kind: 'audio',
        voice: true,
        link: bucket.getPublicUrl(voicePath).data.publicUrl,
        contentText: files.voice.transcript,
        preview: '🎤 Voice note',
      })
    }
    return { status: 'in_review', review_code: code, sent_to_reviewer: true }
  } catch (err) {
    console.error('[agent-seo] review send failed:', err)
    return { status: 'in_review', review_code: code, sent_to_reviewer: false, error: 'WhatsApp did not deliver it to the reviewer (no message from them in the last 24 hours?)' }
  }
}

// ── Decide (the reviewer's "OK 1234" / "NO 1234") ───────────

/** "OK 1234" / "no 1234" → the decision, else null. */
export function parseReviewCommand(text: string): { approve: boolean; code: string } | null {
  const m = /^\s*(ok|yes|no)\s*[#:-]?\s*(\d{4})\s*[.!]?\s*$/i.exec(text)
  if (!m) return null
  return { approve: m[1].toLowerCase() !== 'no', code: m[2] }
}

export type DecideResult = 'sent' | 'discarded' | 'not_found' | 'refused'

/**
 * Apply the reviewer's decision. `fromConversationId` is the chat the
 * "OK 1234" came in: it must be the reviewer's own chat.
 */
export async function decideSeoReport(
  db: SupabaseClient,
  args: {
    accountId: string
    userId: string | null
    fromConversationId: string
    code: string
    approve: boolean
  } & SeoSenders,
): Promise<{ result: DecideResult; message: string }> {
  const { accountId, code } = args
  if (!/^\d{4}$/.test(code)) throw new ApiError('bad_request', "'code' must be 4 digits", 400)

  // Only the reviewer's own chat may decide.
  const phone = reviewerPhone(args.env, args.testNumbers ?? configuredTestNumbers())
  const { data: from } = await db
    .from('conversations')
    .select('id, contact_id, contacts!inner(phone)')
    .eq('id', args.fromConversationId)
    .eq('account_id', accountId)
    .maybeSingle()
  const fromPhone = (from as { contacts?: { phone?: string } } | null)?.contacts?.phone ?? null
  if (!phone || !from || !fromPhone || normalizePhone(fromPhone) !== normalizePhone(phone)) {
    throw new ApiError('forbidden', 'Only the SEO reviewer can approve reports', 403)
  }
  const sendText = args.sendText ?? engineSendText
  const senderId = args.userId ?? (await whatsappConfigOwner(db, accountId))
  const tell = async (message: string) => {
    await sendText({ accountId, userId: senderId, conversationId: from.id as string, contactId: from.contact_id as string, text: message, aiGenerated: true }).catch(
      (err) => console.warn('[agent-seo] reviewer reply failed:', err),
    )
    return message
  }

  const { data: row } = await db
    .from('seo_reports')
    .select('id, contact_id, conversation_id, business_name, pdf_path, voice_path, report_text')
    .eq('account_id', accountId)
    .eq('status', 'in_review')
    .eq('review_code', code)
    .maybeSingle()
  if (!row) return { result: 'not_found', message: await tell(`No report is waiting with code ${code}.`) }
  const out = await applyDecision(db, { ...args, senderId, report: row as DecisionRow, label: code })
  return { result: out.result, message: await tell(out.message) }
}

type DecisionRow = ReportRow & { report_text: { voiceScript?: string | null } | null }

/**
 * Approve (send to the lead under the AI reply rules) or discard one
 * report that is waiting in review. Returns what happened in words.
 */
async function applyDecision(
  db: SupabaseClient,
  args: { accountId: string; senderId: string; report: DecisionRow; approve: boolean; label: string } & SeoSenders,
): Promise<{ result: DecideResult; message: string }> {
  const { accountId, report, label } = args
  const sendMedia = args.sendMedia ?? engineSendMedia
  const nowIso = new Date(args.now?.() ?? Date.now()).toISOString()

  if (!args.approve) {
    await db.from('seo_reports').update({ status: 'discarded', reviewed_at: nowIso }).eq('id', report.id).eq('account_id', accountId)
    return { result: 'discarded', message: `Discarded report ${label}. Nothing was sent to the lead.` }
  }

  if (!report.conversation_id || !report.pdf_path) {
    return { result: 'refused', message: `Report ${label} has no lead chat or PDF, so it can't be sent.` }
  }
  let conv: Awaited<ReturnType<typeof checkAgentMaySend>>['conv']
  try {
    const checked = await checkAgentMaySend(db, accountId, report.conversation_id, null)
    conv = checked.conv
    await claimReplySlot(db, report.conversation_id, checked.config)
  } catch (err) {
    const why = err instanceof ApiError ? err.message.replace(/^[a-z_]+: /, '') : 'it could not be sent'
    return { result: 'refused', message: `Report ${label} was not sent: ${why}. Send it from the inbox if needed.` }
  }

  const storage = args.storage ?? (supabaseAdmin().storage as unknown as VoiceStorage)
  const bucket = storage.from(MIRROR_BUCKET)
  const base = { accountId, userId: args.senderId, conversationId: report.conversation_id, contactId: conv.contact_id, aiGenerated: true }
  try {
    await sendMedia({
      ...base,
      kind: 'document',
      link: bucket.getPublicUrl(report.pdf_path).data.publicUrl,
      filename: fileName(report.business_name),
      preview: '📄 Google check',
    })
    if (report.voice_path) {
      await sendMedia({
        ...base,
        kind: 'audio',
        voice: true,
        link: bucket.getPublicUrl(report.voice_path).data.publicUrl,
        contentText: report.report_text?.voiceScript ?? undefined,
        preview: '🎤 Voice note',
      })
    }
  } catch (err) {
    console.error('[agent-seo] lead send failed:', err)
    await db.from('seo_reports').update({ error: 'WhatsApp did not accept the report' }).eq('id', report.id).eq('account_id', accountId)
    return {
      result: 'refused',
      message: `WhatsApp did not deliver report ${label} to the lead (no message from them in the last 24 hours?). It is still waiting.`,
    }
  }
  await db.from('seo_reports').update({ status: 'sent', reviewed_at: nowIso, sent_at: nowIso, error: null }).eq('id', report.id).eq('account_id', accountId)
  return { result: 'sent', message: `Sent report ${label} to the lead.` }
}

/**
 * The team's Approve / Discard from the agent dashboard (behind its
 * login), for when the reviewer couldn't get the report on WhatsApp.
 */
export async function decideSeoReportById(
  db: SupabaseClient,
  args: { accountId: string; userId: string | null; reportId: string; approve: boolean } & SeoSenders,
): Promise<{ result: DecideResult; message: string }> {
  const { data: row } = await db
    .from('seo_reports')
    .select('id, contact_id, conversation_id, business_name, pdf_path, voice_path, report_text, review_code')
    .eq('id', args.reportId)
    .eq('account_id', args.accountId)
    .eq('status', 'in_review')
    .maybeSingle()
  if (!row) return { result: 'not_found', message: 'That report is not waiting for review.' }
  const report = row as DecisionRow
  const senderId = args.userId ?? (await whatsappConfigOwner(db, args.accountId))
  return applyDecision(db, { ...args, senderId, report, label: report.review_code ?? report.id.slice(0, 8) })
}
