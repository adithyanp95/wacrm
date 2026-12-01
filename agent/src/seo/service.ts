// SEO Researcher, the agent-team member: decides whether research is
// allowed for a chat, runs it, keeps the results and hands the sales
// agent its "Business on Google" facts.
//
//   quick — runs inside the sales turn (seconds); the agent then replies
//           again with the facts.
//   deep  — runs in the background, one job at a time; the facts show up
//           in the agent's prompt from the next turn on.
//
// Limits: SEO_RESEARCH mode (test = test contacts only), one quick look
// per contact per 7 days, one deep research per 14 days, and a daily cap
// on Serper credits. Results live in a ResearchStore: the CRM's
// seo_reports in production (memory in tests).

import { CrmError, type AgentContext, type SeoReportsApi } from '../crm.js';
import type { SeoPrompt } from '../brain.js';
import { isMapsLink, normalizeWebsite } from './links.js';
import { PlacesClient } from './places.js';
import { SerperClient } from './serper.js';
import { deepResearch, quickLook, type DeepResearch, type QuickLook, type ResearchDeps, type ResearchInput } from './research.js';
import { llmKeywordPicker, type Llm } from './keywords.js';
import { agentBrief, writeReport } from './findings.js';
import { renderReportPdf } from './pdf.js';
import { MemoryResearchStore, sameLink, type ResearchStore, type StoredResearch } from './store.js';
import type { RankSource } from './rank.js';

export type SeoMode = 'test' | 'on';

/** One "Research a link" run from the dashboard. */
export interface ManualJob {
  id: string;
  link: string;
  depth: 'quick' | 'deep';
  status: 'running' | 'done' | 'failed';
  startedAt: string;
  business: string | null;
  sure: boolean | null;
  /** The facts, as the sales agent would read them. */
  brief: string | null;
  /** Deep only: the PDF's headline. */
  headline: string | null;
  credits: number;
  error: string | null;
  hasPdf?: boolean;
}

export type ManualError = 'bad_link' | 'credit_cap' | 'busy';

/** How many dashboard runs (and their PDFs) to keep in memory. */
const MANUAL_KEEP = 10;

export { MemoryResearchStore, CrmResearchStore, type StoredResearch, type ResearchStore } from './store.js';

const SOCIAL = /(^|\.)(wa\.me|whatsapp\.com|instagram\.com|facebook\.com|fb\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|linkedin\.com|t\.me)$/i;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const BARE_DOMAIN_RE = /\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|in|co\.in|org|net|biz|info|store|shop|online|site|co)\b(?:\/[^\s<>"']*)?/gi;

/** The latest Google Maps link and website the lead shared in the chat. */
export function extractLinks(messages: AgentContext['messages']): { mapsLink: string | null; website: string | null } {
  let mapsLink: string | null = null;
  let website: string | null = null;
  for (const m of messages) {
    if (m.role !== 'user' || m.content_type === 'audio') continue;
    const found = [...(m.content.match(URL_RE) ?? []), ...(m.content.match(BARE_DOMAIN_RE) ?? [])];
    for (const raw of found) {
      const url = raw.replace(/[),.!?]+$/, '');
      if (isMapsLink(url.startsWith('http') ? url : `https://${url}`)) {
        mapsLink = url.startsWith('http') ? url : `https://${url}`;
        continue;
      }
      const site = normalizeWebsite(url);
      if (!site) continue;
      const host = new URL(site).hostname;
      if (SOCIAL.test(host) || /(^|\.)google\.[a-z.]+$|goo\.gl$|share\.google$/i.test(host)) continue;
      website = site;
    }
  }
  return { mapsLink, website };
}

/** "OK 1234" / "no 1234" from the reviewer → the decision, else null. */
export function parseReviewCommand(text: string): { approve: boolean; code: string } | null {
  const m = /^\s*(ok|yes|no)\s*[#:-]?\s*(\d{4})\s*[.!]?\s*$/i.exec(text);
  if (!m) return null;
  return { approve: m[1].toLowerCase() !== 'no', code: m[2] };
}

/** What runTurn needs from the researcher (a fake in tests). */
export interface TurnResearcher {
  enabledFor(ctx: AgentContext): boolean;
  links(ctx: AgentContext): { mapsLink: string | null; website: string | null };
  promptFor(ctx: AgentContext): Promise<SeoPrompt>;
  quick(ctx: AgentContext, model: string): Promise<StoredResearch | null>;
  startDeep(ctx: AgentContext, model: string): boolean;
  /** Send the deep report to the reviewer (in the background); false when there is none to send. */
  requestReport(ctx: AgentContext): Promise<boolean>;
  /** Handle "OK 1234" / "NO 1234" from the reviewer's chat; false when it isn't one. */
  reviewCommand(ctx: AgentContext): Promise<boolean>;
}

export interface ResearcherOptions {
  mode: SeoMode;
  placesKey: string;
  serperKey: string;
  /** Most Serper credits to spend per day (quick = 3, deep ≈ 54). */
  dailyCredits: number;
  gridKm: number;
  /** OpenAI for keyword picking and report wording, per model; null = templates only. */
  llm?: ((model: string) => Llm) | null;
  pageSpeedKey?: string | null;
  store?: ResearchStore;
  /** The CRM's report review and approval; reports stay unsent without it. */
  reports?: Pick<SeoReportsApi, 'reviewSeoReport' | 'decideSeoReport'> | null;
  /** Text → OGG/Opus voice note (ElevenLabs); no voice note without it. */
  speak?: ((text: string) => Promise<Uint8Array>) | null;
  /** On the PDF: "Prepared by <brand> - <contact>". */
  brand?: string;
  contact?: string | null;
  /** Deep research finished for this chat (to follow up with the lead). */
  onDeepDone?: (conversationId: string) => void;
  log: (line: string, extra?: Record<string, unknown>) => void;
  now?: () => number;
  /** Test seams. */
  makeClients?: () => { places: PlacesClient; rank: RankSource };
  runQuick?: typeof quickLook;
  runDeep?: typeof deepResearch;
  renderPdf?: typeof renderReportPdf;
}

const DAY = 86_400_000;
const QUICK_FRESH_MS = 7 * DAY;
const DEEP_FRESH_MS = 14 * DAY;
const QUICK_CREDITS = 3;
const DEEP_CREDITS = 54;
const QUICK_TIMEOUT_MS = 25_000;

export class SeoResearcher implements TurnResearcher {
  private readonly store: ResearchStore;
  private readonly now: () => number;
  private readonly running = new Set<string>();
  private readonly reporting = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  private spent = { day: '', credits: 0 };

  constructor(private readonly opts: ResearcherOptions) {
    this.store = opts.store ?? new MemoryResearchStore();
    this.now = opts.now ?? Date.now;
  }

  get mode(): SeoMode {
    return this.opts.mode;
  }

  /** Serper credits spent today (India time). */
  creditsToday(): number {
    return this.spent.day === this.today() ? this.spent.credits : 0;
  }

  get deepRunning(): number {
    return this.running.size;
  }

  private today(): string {
    return new Date(this.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  }

  private spend(credits: number): void {
    const day = this.today();
    if (this.spent.day !== day) this.spent = { day, credits: 0 };
    this.spent.credits += credits;
  }

  private canSpend(credits: number): boolean {
    return this.creditsToday() + credits <= this.opts.dailyCredits;
  }

  enabledFor(ctx: AgentContext): boolean {
    if (!ctx.contact?.id) return false;
    return this.opts.mode === 'on' || ctx.contact.is_test === true;
  }

  /** Links shared in the chat win over what the CRM has saved. */
  links(ctx: AgentContext): { mapsLink: string | null; website: string | null } {
    const said = extractLinks(ctx.messages);
    const fields = ctx.lead?.fields ?? {};
    return {
      mapsLink: said.mapsLink ?? (fields.maps_link && isMapsLink(fields.maps_link) ? fields.maps_link : null),
      website: said.website ?? (fields.website ? normalizeWebsite(fields.website) : null),
    };
  }

  private linkKey(l: { mapsLink: string | null; website: string | null }): string | null {
    return l.mapsLink ?? l.website;
  }

  /** Stored results still fresh and for the same link. */
  private async fresh(ctx: AgentContext) {
    const link = this.linkKey(this.links(ctx));
    const saved = link ? await this.store.get(ctx.contact!.id) : null;
    const now = this.now();
    const ok = (r: StoredResearch | undefined, maxAge: number) =>
      r && sameLink(r.link, link) && now - r.at < maxAge ? r : undefined;
    return { link, quick: ok(saved?.quick, QUICK_FRESH_MS), deep: ok(saved?.deep, DEEP_FRESH_MS) };
  }

  async promptFor(ctx: AgentContext): Promise<SeoPrompt> {
    const { link, quick, deep } = await this.fresh(ctx);
    const latest = deep ?? quick ?? null;
    const deepRunning = this.running.has(ctx.contact!.id);
    return {
      linkKnown: !!link,
      brief: latest?.brief ?? null,
      done: deep ? 'deep' : quick ? 'quick' : null,
      deepRunning,
      canQuick: !!link && !quick && !deep && this.canSpend(QUICK_CREDITS),
      canDeep: !!link && !deep && !deepRunning && this.canSpend(DEEP_CREDITS),
      // Only a report not yet sent or waiting can be asked for.
      canReport: !!deep && !!this.opts.reports && (deep.status ?? 'ready') === 'ready',
    };
  }

  private clients(): { places: PlacesClient; rank: RankSource } {
    if (this.opts.makeClients) return this.opts.makeClients();
    return {
      places: new PlacesClient({ apiKey: this.opts.placesKey }),
      rank: new SerperClient({ apiKey: this.opts.serperKey }),
    };
  }

  private input(ctx: AgentContext): ResearchInput {
    const l = this.links(ctx);
    const f = ctx.lead?.fields ?? {};
    return { mapsLink: l.mapsLink, website: l.website, name: ctx.contact?.company ?? null, businessType: f.business_type ?? null };
  }

  private deps(model: string): ResearchDeps {
    const llm = this.opts.llm ? this.opts.llm(model) : null;
    return {
      ...this.clients(),
      pickKeywords: llm ? llmKeywordPicker(llm) : undefined,
      pageSpeedKey: this.opts.pageSpeedKey ?? null,
    };
  }

  /** Save a result; a CRM failure is logged and the result kept for this turn only. */
  private async save(contactId: string, r: StoredResearch, conversationId: string): Promise<StoredResearch> {
    try {
      return await this.store.put(contactId, r);
    } catch (err) {
      this.opts.log('seo save failed', { conversationId, error: String(err) });
      return r;
    }
  }

  /** The quick look for this chat: a fresh saved one, or a new one. Null when not allowed or it failed. */
  async quick(ctx: AgentContext, model: string): Promise<StoredResearch | null> {
    if (!this.enabledFor(ctx)) return null;
    const { link, quick, deep } = await this.fresh(ctx);
    if (!link) return null;
    if (deep ?? quick) return (deep ?? quick)!;
    if (!this.canSpend(QUICK_CREDITS)) {
      this.opts.log('seo: daily credit cap reached', { kind: 'quick' });
      return null;
    }
    const started = this.now();
    const deps = this.deps(model);
    let r: QuickLook;
    try {
      r = await withTimeout((this.opts.runQuick ?? quickLook)(this.input(ctx), deps), QUICK_TIMEOUT_MS);
    } catch (err) {
      this.spend(deps.rank.credits);
      this.opts.log('seo quick look failed', { conversationId: ctx.conversation.id, error: String(err) });
      return null;
    }
    this.spend(r.credits);
    const stored = await this.save(
      ctx.contact!.id,
      { depth: 'quick', at: this.now(), link, brief: agentBrief(r), sure: r.match.sure, credits: r.credits, research: r, conversationId: ctx.conversation.id },
      ctx.conversation.id,
    );
    this.opts.log('seo quick look', { conversationId: ctx.conversation.id, credits: r.credits, sure: r.match.sure, ms: this.now() - started });
    return stored;
  }

  /** Queue deep research; false when not allowed or already done or running. */
  startDeep(ctx: AgentContext, model: string): boolean {
    if (!this.enabledFor(ctx)) return false;
    const contactId = ctx.contact!.id;
    if (this.running.has(contactId) || !this.canSpend(DEEP_CREDITS)) return false;
    const link = this.linkKey(this.links(ctx));
    if (!link) return false;
    this.running.add(contactId);
    const input = this.input(ctx);
    const conversationId = ctx.conversation.id;
    this.queue = this.queue
      .then(async () => {
        const saved = await this.store.get(contactId).catch(() => null);
        if (saved?.deep && sameLink(saved.deep.link, link) && this.now() - saved.deep.at < DEEP_FRESH_MS) return;
        const started = this.now();
        const deps = this.deps(model);
        let r: DeepResearch;
        try {
          r = await (this.opts.runDeep ?? deepResearch)(input, deps, { spacingKm: this.opts.gridKm });
        } catch (err) {
          this.spend(deps.rank.credits);
          this.opts.log('seo deep research failed', { conversationId, error: String(err) });
          return;
        }
        this.spend(r.credits);
        const text = await writeReport(r, this.opts.llm ? this.opts.llm(model) : null);
        await this.save(
          contactId,
          { depth: 'deep', at: this.now(), link, brief: agentBrief(r), sure: r.match.sure, credits: r.credits, research: r, text, conversationId },
          conversationId,
        );
        this.opts.log('seo deep research', { conversationId, credits: r.credits, sure: r.match.sure, ms: this.now() - started });
        this.running.delete(contactId);
        this.opts.onDeepDone?.(conversationId);
      })
      .finally(() => this.running.delete(contactId));
    return true;
  }

  /**
   * Make the PDF (and voice note) for this chat's deep research and send
   * them to the team reviewer. Runs in the background; the lead only
   * gets them after the reviewer replies OK.
   */
  async requestReport(ctx: AgentContext): Promise<boolean> {
    const reports = this.opts.reports;
    if (!reports || !this.enabledFor(ctx)) return false;
    const { deep } = await this.fresh(ctx);
    if (!deep?.id || (deep.status ?? 'ready') !== 'ready' || this.reporting.has(deep.id)) return false;
    const contactId = ctx.contact!.id;
    const conversationId = ctx.conversation.id;
    const id = deep.id;
    this.reporting.add(id);
    void (async () => {
      try {
        const research = deep.research as DeepResearch;
        const text = deep.text ?? (await writeReport(research, null));
        const pdf = await (this.opts.renderPdf ?? renderReportPdf)(research, text, {
          brand: this.opts.brand ?? 'Cybersenda',
          contact: this.opts.contact ?? null,
        });
        let audio: Uint8Array | null = null;
        if (text.voiceScript && this.opts.speak) {
          audio = await this.opts.speak(text.voiceScript).catch((err) => {
            this.opts.log('seo report voice failed', { conversationId, error: String(err) });
            return null;
          });
        }
        const res = await reports.reviewSeoReport(id, { pdf, audio, transcript: audio ? text.voiceScript : null });
        this.store.setStatus(contactId, id, 'in_review');
        this.opts.log('seo report sent for review', { conversationId, toReviewer: res.sent_to_reviewer, voice: !!audio, ...(res.error ? { error: res.error } : {}) });
      } catch (err) {
        this.opts.log('seo report review failed', { conversationId, error: String(err) });
      } finally {
        this.reporting.delete(id);
      }
    })();
    return true;
  }

  /** The reviewer's "OK 1234" / "NO 1234". The CRM checks it is really the reviewer. */
  async reviewCommand(ctx: AgentContext): Promise<boolean> {
    const reports = this.opts.reports;
    const last = ctx.messages[ctx.messages.length - 1];
    if (!reports || !ctx.contact?.is_test || !last || last.role !== 'user' || last.content_type !== 'text') return false;
    const cmd = parseReviewCommand(last.content);
    if (!cmd) return false;
    try {
      const res = await reports.decideSeoReport(ctx.conversation.id, cmd.code, cmd.approve);
      this.opts.log('seo review decision', { conversationId: ctx.conversation.id, result: res.result });
      return true;
    } catch (err) {
      // Not the reviewer (403) → treat it as an ordinary message.
      if (err instanceof CrmError && err.status === 403) return false;
      this.opts.log('seo review decision failed', { conversationId: ctx.conversation.id, error: String(err) });
      return true;
    }
  }

  // ── Research from the dashboard ("Research a link") ─────────────
  // Not tied to a lead or saved in the CRM: kept in memory for the team
  // to read (and, for deep research, download the PDF). Counts toward
  // the daily credit cap like any research.

  private readonly manualJobs: ManualJob[] = [];
  private readonly manualPdfs = new Map<string, Buffer>();
  private manualSeq = 0;

  /** Start research on a link from the dashboard. */
  startManual(rawLink: string, depth: 'quick' | 'deep', model: string): { ok: true; id: string } | { ok: false; error: ManualError } {
    const raw = rawLink.trim().slice(0, 500);
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const input: ResearchInput = isMapsLink(withScheme)
      ? { mapsLink: withScheme }
      : normalizeWebsite(raw)
        ? { website: normalizeWebsite(raw) }
        : {};
    if (!input.mapsLink && !input.website) return { ok: false, error: 'bad_link' };
    if (!this.canSpend(depth === 'deep' ? DEEP_CREDITS : QUICK_CREDITS)) return { ok: false, error: 'credit_cap' };
    if (this.manualJobs.some((j) => j.status === 'running')) return { ok: false, error: 'busy' };

    const job: ManualJob = {
      id: `m${++this.manualSeq}`,
      link: input.mapsLink ?? input.website!,
      depth,
      status: 'running',
      startedAt: new Date(this.now()).toISOString(),
      business: null,
      sure: null,
      brief: null,
      headline: null,
      credits: 0,
      error: null,
    };
    this.manualJobs.unshift(job);
    for (const old of this.manualJobs.splice(MANUAL_KEEP)) this.manualPdfs.delete(old.id);

    const run = async () => {
      const deps = this.deps(model);
      try {
        const r =
          depth === 'deep'
            ? await (this.opts.runDeep ?? deepResearch)(input, deps, { spacingKm: this.opts.gridKm })
            : await withTimeout((this.opts.runQuick ?? quickLook)(input, deps), QUICK_TIMEOUT_MS);
        this.spend(r.credits);
        job.business = r.business.name;
        job.sure = r.match.sure;
        job.brief = agentBrief(r);
        job.credits = r.credits;
        if (r.depth === 'deep') {
          const text = await writeReport(r, this.opts.llm ? this.opts.llm(model) : null);
          job.headline = text.headline;
          const pdf = await (this.opts.renderPdf ?? renderReportPdf)(r, text, {
            brand: this.opts.brand ?? 'Cybersenda',
            contact: this.opts.contact ?? null,
          });
          this.manualPdfs.set(job.id, pdf);
        }
        job.status = 'done';
        this.opts.log(depth === 'deep' ? 'seo deep research' : 'seo quick look', { credits: r.credits, sure: r.match.sure, manual: true });
      } catch (err) {
        this.spend(deps.rank.credits);
        job.status = 'failed';
        job.error = err instanceof Error ? err.message.slice(0, 200) : 'Research failed';
        this.opts.log(depth === 'deep' ? 'seo deep research failed' : 'seo quick look failed', { error: String(err), manual: true });
      }
    };
    if (depth === 'deep') this.queue = this.queue.then(run);
    else void run();
    return { ok: true, id: job.id };
  }

  /** Dashboard research, newest first. */
  manualList(): ManualJob[] {
    return this.manualJobs.map((j) => ({ ...j, hasPdf: this.manualPdfs.has(j.id) }));
  }

  manualPdf(id: string): Buffer | null {
    return this.manualPdfs.get(id) ?? null;
  }

  /** Resolves when queued deep research has finished (tests, shutdown). */
  idle(): Promise<void> {
    return this.queue;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    t.unref?.();
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
