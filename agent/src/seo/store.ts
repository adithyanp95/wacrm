// SEO Researcher: where results are kept between turns.
//
//   MemoryResearchStore — in the agent's memory (tests, or no CRM).
//   CrmResearchStore    — the CRM's seo_reports table, with a short
//                         in-memory cache so a busy chat doesn't read the
//                         CRM on every turn.

import type { NewSeoReport, SeoReportRow, SeoReportsApi } from '../crm.js';
import type { DeepResearch, QuickLook } from './research.js';
import type { ReportText } from './findings.js';

export type ReportStatus = SeoReportRow['status'];

export interface StoredResearch {
  /** The CRM's report id (absent in the memory store). */
  id?: string;
  depth: 'quick' | 'deep';
  /** When it finished (ms since epoch). */
  at: number;
  /** The link it was run for (maps link, else website). */
  link: string;
  brief: string;
  sure: boolean;
  credits: number;
  research: QuickLook | DeepResearch;
  /** Deep only: the wording for the PDF and the voice note. */
  text?: ReportText;
  status?: ReportStatus;
  conversationId?: string | null;
}

export type Latest = { quick?: StoredResearch; deep?: StoredResearch };

export interface ResearchStore {
  get(contactId: string): Promise<Latest | null>;
  /** Save a new result; returns it with its id. */
  put(contactId: string, r: StoredResearch): Promise<StoredResearch>;
  /** Remember a report's new status (after review / approval). */
  setStatus(contactId: string, id: string, status: ReportStatus): void;
}

/** Same address, however it was spelled. */
export function sameLink(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const norm = (s: string) => {
    try {
      return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).toString().replace(/\/$/, '');
    } catch {
      return s.trim();
    }
  };
  return norm(a) === norm(b);
}

/** Keeps the latest quick and deep result per contact, in memory (lost on restart). */
export class MemoryResearchStore implements ResearchStore {
  private readonly map = new Map<string, Latest>();
  private seq = 0;
  constructor(private readonly max = 1000) {}

  async get(contactId: string) {
    return this.map.get(contactId) ?? null;
  }

  async put(contactId: string, r: StoredResearch) {
    const saved = { ...r, id: r.id ?? `mem-${++this.seq}`, status: r.status ?? 'ready' };
    this.remember(contactId, saved);
    return saved;
  }

  setStatus(contactId: string, id: string, status: ReportStatus) {
    const entry = this.map.get(contactId);
    for (const r of [entry?.quick, entry?.deep]) if (r && r.id === id) r.status = status;
  }

  /** Put without assigning an id (the CRM store's cache). */
  remember(contactId: string, r: StoredResearch) {
    const entry = this.map.get(contactId) ?? {};
    entry[r.depth] = r;
    this.map.delete(contactId);
    this.map.set(contactId, entry);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

/** A CRM row back to a stored result. */
export function fromRow(row: SeoReportRow): StoredResearch | null {
  if (!row.data || typeof row.data !== 'object') return null;
  return {
    id: row.id,
    depth: row.depth,
    at: Date.parse(row.created_at),
    link: row.link,
    brief: row.brief,
    sure: row.match_sure,
    credits: row.credits,
    research: row.data as unknown as QuickLook | DeepResearch,
    text: (row.report_text as ReportText | null | undefined) ?? undefined,
    status: row.status,
    conversationId: row.conversation_id,
  };
}

const CACHE_MS = 5 * 60_000;

export class CrmResearchStore implements ResearchStore {
  private readonly cache = new MemoryResearchStore();
  private readonly loadedAt = new Map<string, number>();

  constructor(
    private readonly crm: SeoReportsApi,
    private readonly now: () => number = Date.now,
  ) {}

  async get(contactId: string): Promise<Latest | null> {
    const at = this.loadedAt.get(contactId);
    if (at !== undefined && this.now() - at < CACHE_MS) return this.cache.get(contactId);
    const rows = await this.crm.seoReports({ contactId, limit: 10 });
    const latest: Latest = {};
    for (const row of rows) {
      // Newest first: keep the first of each depth that still has its facts.
      if (latest[row.depth] || row.status === 'failed') continue;
      const r = fromRow(row);
      if (r) latest[row.depth] = r;
    }
    if (latest.quick) this.cache.remember(contactId, latest.quick);
    if (latest.deep) this.cache.remember(contactId, latest.deep);
    this.loadedAt.set(contactId, this.now());
    return latest.quick || latest.deep ? latest : null;
  }

  async put(contactId: string, r: StoredResearch): Promise<StoredResearch> {
    const b = r.research.business;
    const report: NewSeoReport = {
      contact_id: contactId,
      conversation_id: r.conversationId ?? null,
      depth: r.depth,
      link: r.link,
      business_name: b?.name ?? null,
      match_sure: r.sure,
      brief: r.brief,
      data: r.research,
      report_text: r.text ?? null,
      credits: r.credits,
      cost_usd: r.research.placesUsd ?? 0,
    };
    const { id } = await this.crm.createSeoReport(report);
    const saved = { ...r, id, status: 'ready' as const };
    this.cache.remember(contactId, saved);
    if (!this.loadedAt.has(contactId)) this.loadedAt.set(contactId, this.now());
    return saved;
  }

  setStatus(contactId: string, id: string, status: ReportStatus) {
    this.cache.setStatus(contactId, id, status);
  }
}
