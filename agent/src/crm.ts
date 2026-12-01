// Thin client for the CRM's /api/v1/agent bridge. The CRM enforces every
// rule (AI switches, pause, assignment, reply limit, stale replies); this
// client only reports what it said.

export type BlockedReason =
  | 'external_mode_off'
  | 'ai_off'
  | 'auto_reply_off'
  | 'assigned'
  | 'paused'
  | 'reply_limit';

export type Temperature = 'hot' | 'warm' | 'cold';
export type StageKey = 'new' | 'talking' | 'price_shared' | 'proof_shared' | 'ready';
export const LEAD_FIELD_KEYS = [
  'business_type',
  'location',
  'ads_before',
  'goal',
  'budget',
  'plan',
  'main_doubt',
  'website',
  'maps_link',
  'gap_agreed',
  'next_step',
  'summary',
] as const;
export type LeadFieldKey = (typeof LEAD_FIELD_KEYS)[number];

/** What the CRM already knows about a lead — the agent's memory. */
export interface LeadProfile {
  fields: Partial<Record<LeadFieldKey, string>>;
  temperature: Temperature | null;
  stage: StageKey | null;
  outcome: 'lost' | 'not_a_fit' | 'silent' | 'won' | null;
}

/** What the agent learned this turn. The CRM validates every part. */
export interface LeadUpdate {
  fields?: Partial<Record<LeadFieldKey, string>>;
  temperature?: Temperature;
  stage?: StageKey;
  outcome?: 'lost' | 'not_a_fit';
  outcome_reason?: string;
  note?: string;
  deal_value?: number;
}

export interface AgentContext {
  conversation: {
    id: string;
    status: string;
    assigned_agent_id: string | null;
    ai_paused: boolean;
    ai_reply_count: number;
    ai_reply_limit: number | null;
    blocked_reason: BlockedReason | null;
  };
  contact: {
    id: string;
    name: string | null;
    company: string | null;
    /** One of the owner's test numbers (absent on older CRMs). */
    is_test?: boolean;
  } | null;
  business_prompt: string | null;
  model: string | null;
  latest_customer_message_id: string | null;
  lead: LeadProfile | null;
  messages: {
    role: 'user' | 'assistant';
    sent_by: 'customer' | 'agent' | 'bot';
    content_type: string;
    content: string;
    at: string;
  }[];
}

export class CrmError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CrmError';
  }

  /** For a 409: the machine reason before the colon ("stale", "reply_limit", …). */
  get reason(): string | null {
    if (this.status !== 409) return null;
    return this.message.split(':')[0]?.trim() || null;
  }
}

export interface Crm {
  getContext(conversationId: string): Promise<AgentContext>;
  reply(conversationId: string, parts: string[], inReplyTo: string | null): Promise<void>;
  /** Send ONE voice note (OGG/Opus) with what it says. */
  voiceReply(
    conversationId: string,
    note: { audio: Uint8Array; transcript: string; inReplyTo: string | null },
  ): Promise<void>;
  handoff(conversationId: string, summary: string | null): Promise<void>;
  typing(conversationId: string): Promise<void>;
  knowledge(query: string): Promise<string[]>;
  updateLead(conversationId: string, update: LeadUpdate): Promise<string[]>;
  silentSweep(afterHours: number): Promise<{ checked: number; marked: number }>;
  overview(): Promise<CrmOverview>;
}

/** A row of the CRM's seo_reports (GET /seo-reports). */
export interface SeoReportRow {
  id: string;
  contact_id: string;
  conversation_id: string | null;
  depth: 'quick' | 'deep';
  status: 'ready' | 'in_review' | 'sent' | 'discarded' | 'failed';
  link: string;
  business_name: string | null;
  match_sure: boolean;
  brief: string;
  credits: number;
  cost_usd: number;
  review_code: string | null;
  created_at: string;
  /** Only when listed for one contact. */
  data?: Record<string, unknown>;
  report_text?: Record<string, unknown> | null;
}

export interface NewSeoReport {
  contact_id: string;
  conversation_id: string | null;
  depth: 'quick' | 'deep';
  link: string;
  business_name: string | null;
  match_sure: boolean;
  brief: string;
  data: unknown;
  report_text: unknown;
  credits: number;
  cost_usd: number;
}

/** The SEO Researcher's report storage, review and approval in the CRM. */
export interface SeoReportsApi {
  seoReports(q: { contactId?: string; status?: string; limit?: number }): Promise<SeoReportRow[]>;
  createSeoReport(report: NewSeoReport): Promise<{ id: string }>;
  /** Send a deep report (PDF + optional voice note) to the team reviewer. */
  reviewSeoReport(
    id: string,
    files: { pdf: Uint8Array; audio?: Uint8Array | null; transcript?: string | null },
  ): Promise<{ status: 'in_review'; review_code: string; sent_to_reviewer: boolean; error?: string }>;
  /** The reviewer's "OK 1234" / "NO 1234", from their own chat. */
  decideSeoReport(
    conversationId: string,
    code: string,
    approve: boolean,
  ): Promise<{ result: 'sent' | 'discarded' | 'not_found' | 'refused'; message: string }>;
  /** Approve / Discard from the dashboard, by report id. */
  decideSeoReportById(
    id: string,
    approve: boolean,
  ): Promise<{ result: 'sent' | 'discarded' | 'not_found' | 'refused'; message: string }>;
}

/** GET /overview: AI settings and CRM counts for the dashboard. */
export interface CrmOverview {
  settings: {
    configured: boolean;
    aiEnabled: boolean;
    autoReplyEnabled: boolean;
    replyLimit: number | null;
    handoffAgentName: string | null;
    provider: string | null;
    model: string | null;
    businessPrompt: string | null;
    knowledgeDocs: number;
    externalMode: boolean;
  };
  stats: {
    customerMessages7d: number;
    customerMessages30d: number;
    voiceNotes30d: number;
    voiceNotesTranscribed30d: number;
    aiMessages7d: number;
    aiMessages30d: number;
    /** Absent on CRMs from before voice replies. */
    aiVoiceNotes30d?: number;
    handedOff: number;
    pausedNow: number;
    tags: { hot: number; warm: number; cold: number; silent: number; lost: number; notAFit: number };
    stages: Record<StageKey, number>;
    deals: { open: number; won: number; lost: number };
  } | null;
}

const REQUEST_TIMEOUT_MS = 30_000;

export function createCrmClient(
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Crm & SeoReportsApi {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}/api/v1/agent${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new CrmError(0, 'network', `CRM unreachable: ${(err as Error).message}`);
    }
    const json = (await res.json().catch(() => null)) as
      | { data?: T; error?: { code?: string; message?: string } }
      | null;
    if (!res.ok) {
      throw new CrmError(
        res.status,
        json?.error?.code ?? 'unknown',
        json?.error?.message ?? `CRM returned HTTP ${res.status}`,
      );
    }
    return json?.data as T;
  }

  const conv = (id: string) => `/conversations/${encodeURIComponent(id)}`;

  return {
    getContext: (id) => call<AgentContext>('GET', conv(id)),
    reply: async (id, parts, inReplyTo) => {
      await call('POST', `${conv(id)}/reply`, { parts, in_reply_to: inReplyTo });
    },
    voiceReply: async (id, note) => {
      await call('POST', `${conv(id)}/voice-reply`, {
        audio_base64: Buffer.from(note.audio).toString('base64'),
        mime_type: 'audio/ogg',
        transcript: note.transcript,
        in_reply_to: note.inReplyTo,
      });
    },
    handoff: async (id, summary) => {
      await call('POST', `${conv(id)}/handoff`, summary ? { summary } : {});
    },
    typing: async (id) => {
      await call('POST', `${conv(id)}/typing`, {});
    },
    knowledge: async (query) => {
      const data = await call<{ excerpts: string[] }>(
        'GET',
        `/knowledge?q=${encodeURIComponent(query)}&k=5`,
      );
      return data?.excerpts ?? [];
    },
    updateLead: async (id, update) => {
      const data = await call<{ applied: string[] }>('POST', `${conv(id)}/lead`, update);
      return data?.applied ?? [];
    },
    silentSweep: (afterHours) =>
      call<{ checked: number; marked: number }>('POST', '/silent-sweep', { after_hours: afterHours }),
    overview: () => call<CrmOverview>('GET', '/overview'),
    seoReports: async (q) => {
      const params = new URLSearchParams();
      if (q.contactId) params.set('contact_id', q.contactId);
      if (q.status) params.set('status', q.status);
      if (q.limit) params.set('limit', String(q.limit));
      const data = await call<{ reports: SeoReportRow[] }>('GET', `/seo-reports?${params}`);
      return data?.reports ?? [];
    },
    createSeoReport: (report) => call<{ id: string }>('POST', '/seo-reports', report),
    reviewSeoReport: (id, files) =>
      call('POST', `/seo-reports/${encodeURIComponent(id)}/review`, {
        pdf_base64: Buffer.from(files.pdf).toString('base64'),
        ...(files.audio && files.transcript
          ? { audio_base64: Buffer.from(files.audio).toString('base64'), voice_transcript: files.transcript }
          : {}),
      }),
    decideSeoReport: (conversationId, code, approve) =>
      call('POST', '/seo-reports/decide', { conversation_id: conversationId, code, approve }),
    decideSeoReportById: (id, approve) =>
      call('POST', `/seo-reports/${encodeURIComponent(id)}/decide`, { approve }),
  };
}
