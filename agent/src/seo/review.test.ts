import { describe, expect, it, vi } from 'vitest';
import { CrmError, type AgentContext, type Crm, type SeoReportRow, type SeoReportsApi } from '../crm.js';
import { runTurn, withinWindow } from '../turn.js';
import type { SeoPrompt } from '../brain.js';
import { CrmResearchStore, MemoryResearchStore, sameLink } from './store.js';
import { parseReviewCommand, SeoResearcher, type TurnResearcher } from './service.js';
import type { DeepResearch } from './research.js';

const MAPS = 'https://maps.app.goo.gl/Kg7t6sD6c3gTnZ1g7';
const NOW = Date.parse('2026-12-01T06:00:00Z');
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

function context(messages: AgentContext['messages'], isTest = true): AgentContext {
  return {
    conversation: { id: 'c1', status: 'open', assigned_agent_id: null, ai_paused: false, ai_reply_count: 0, ai_reply_limit: 20, blocked_reason: null },
    contact: { id: 'k1', name: 'Ada', company: null, is_test: isTest },
    business_prompt: null,
    model: 'gpt-test',
    latest_customer_message_id: 'wamid.9',
    lead: null,
    messages,
  };
}
const user = (content: string, at = iso(60_000)) => ({ role: 'user' as const, sent_by: 'customer' as const, content_type: 'text', content, at });
const agent = (content: string, at = iso(30_000)) => ({ role: 'assistant' as const, sent_by: 'agent' as const, content_type: 'text', content, at });

const deep = {
  depth: 'deep',
  business: { name: 'Lavish' },
  placesUsd: 0.06,
  match: { sure: true },
  credits: 54,
} as unknown as DeepResearch;

function row(over: Partial<SeoReportRow>): SeoReportRow {
  return {
    id: 'r1', contact_id: 'k1', conversation_id: 'c1', depth: 'deep', status: 'ready', link: MAPS, business_name: 'Lavish',
    match_sure: true, brief: '- facts', credits: 54, cost_usd: 0.06, review_code: null, created_at: iso(3_600_000),
    data: deep as unknown as Record<string, unknown>, report_text: { headline: 'H', findings: [], nextSteps: [], voiceScript: 'നമസ്കാരം', writtenBy: 'model' },
    ...over,
  };
}

function fakeReportsApi(rows: SeoReportRow[] = []): SeoReportsApi & Record<string, ReturnType<typeof vi.fn>> {
  return {
    seoReports: vi.fn(async () => rows),
    createSeoReport: vi.fn(async () => ({ id: 'new-1' })),
    reviewSeoReport: vi.fn(async () => ({ status: 'in_review' as const, review_code: '4821', sent_to_reviewer: true })),
    decideSeoReport: vi.fn(async () => ({ result: 'sent' as const, message: 'Sent report 4821 to the lead.' })),
  };
}

describe('store', () => {
  it('compares links however they are spelled', () => {
    expect(sameLink('lavishspa.in', 'https://lavishspa.in/')).toBe(true);
    expect(sameLink(MAPS, 'https://maps.app.goo.gl/other')).toBe(false);
  });

  it('reads the newest result of each depth from the CRM, then caches', async () => {
    const api = fakeReportsApi([
      row({ id: 'd2', created_at: iso(1000) }),
      row({ id: 'q1', depth: 'quick' }),
      row({ id: 'd1', created_at: iso(9_000_000) }),
    ]);
    let now = NOW;
    const store = new CrmResearchStore(api, () => now);
    const got = await store.get('k1');
    expect([got?.deep?.id, got?.quick?.id]).toEqual(['d2', 'q1']);
    await store.get('k1');
    expect(api.seoReports).toHaveBeenCalledTimes(1);
    now += 6 * 60_000;
    await store.get('k1');
    expect(api.seoReports).toHaveBeenCalledTimes(2);
  });

  it('saves new results to the CRM', async () => {
    const api = fakeReportsApi();
    const store = new CrmResearchStore(api, () => NOW);
    const saved = await store.put('k1', { depth: 'deep', at: NOW, link: MAPS, brief: 'b', sure: true, credits: 54, research: deep, conversationId: 'c1' });
    expect(saved).toMatchObject({ id: 'new-1', status: 'ready' });
    expect(api.createSeoReport).toHaveBeenCalledWith(expect.objectContaining({ contact_id: 'k1', conversation_id: 'c1', depth: 'deep', business_name: 'Lavish', cost_usd: 0.06 }));
    store.setStatus('k1', 'new-1', 'in_review');
    expect((await store.get('k1'))?.deep?.status).toBe('in_review');
  });
});

describe('report review', () => {
  function researcher(api: SeoReportsApi, speak?: (t: string) => Promise<Uint8Array>) {
    const store = new MemoryResearchStore();
    const log = vi.fn();
    const r = new SeoResearcher({
      mode: 'test', placesKey: 'p', serperKey: 's', dailyCredits: 100, gridKm: 1.5, store, reports: api, log,
      speak: speak ?? null, now: () => NOW, renderPdf: vi.fn(async () => Buffer.from('%PDF-fake')) as never,
    });
    return { r, store, log };
  }

  it('sends the PDF and voice note to the reviewer once', async () => {
    const api = fakeReportsApi();
    const speak = vi.fn(async () => new Uint8Array([79, 103, 103, 83]));
    const { r, store, log } = researcher(api, speak);
    const saved = await store.put('k1', { depth: 'deep', at: NOW, link: MAPS, brief: 'b', sure: true, credits: 54, research: deep, text: { headline: 'H', findings: [], nextSteps: [], voiceScript: 'നമസ്കാരം', writtenBy: 'model' } });
    const ctx = context([user(`ithaa ${MAPS}`)]);
    expect((await r.promptFor(ctx)).canReport).toBe(true);
    expect(await r.requestReport(ctx)).toBe(true);
    expect(await r.requestReport(ctx)).toBe(false);
    await vi.waitFor(() => expect(api.reviewSeoReport).toHaveBeenCalledTimes(1));
    expect(api.reviewSeoReport).toHaveBeenCalledWith(saved.id, { pdf: expect.any(Buffer), audio: expect.any(Uint8Array), transcript: 'നമസ്കാരം' });
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('seo report sent for review', expect.objectContaining({ toReviewer: true, voice: true })));
    expect((await r.promptFor(ctx)).canReport).toBe(false);
  });

  it('has nothing to send without deep research', async () => {
    const { r } = researcher(fakeReportsApi());
    expect(await r.requestReport(context([user(`ithaa ${MAPS}`)]))).toBe(false);
  });

  it('passes OK / NO from a test number to the CRM', async () => {
    const api = fakeReportsApi();
    const { r } = researcher(api);
    expect(await r.reviewCommand(context([user('OK 4821')]))).toBe(true);
    expect(api.decideSeoReport).toHaveBeenCalledWith('c1', '4821', true);
    expect(await r.reviewCommand(context([user('no 4821')], false))).toBe(false);
    expect(await r.reviewCommand(context([user('ok thanks')]))).toBe(false);
    api.decideSeoReport.mockRejectedValueOnce(new CrmError(403, 'forbidden', 'Only the SEO reviewer can approve reports'));
    expect(await r.reviewCommand(context([user('OK 4821')]))).toBe(false);
    expect(parseReviewCommand('Ok-4821!')).toEqual({ approve: true, code: '4821' });
  });
});

function fakeCrm(ctx: AgentContext) {
  return {
    getContext: vi.fn().mockResolvedValue(ctx),
    reply: vi.fn().mockResolvedValue(undefined),
    handoff: vi.fn().mockResolvedValue(undefined),
    typing: vi.fn().mockResolvedValue(undefined),
    knowledge: vi.fn().mockResolvedValue([]),
    updateLead: vi.fn().mockResolvedValue([]),
    silentSweep: vi.fn(),
  } as unknown as Crm & Record<string, ReturnType<typeof vi.fn>>;
}

function fakeSeo(prompt: Partial<SeoPrompt> = {}, over: Partial<TurnResearcher> = {}) {
  const p: SeoPrompt = { linkKnown: true, brief: '- they show around position 9', done: 'deep', deepRunning: false, canQuick: false, canDeep: false, canReport: true, ...prompt };
  return {
    enabledFor: vi.fn(() => true),
    links: vi.fn(() => ({ mapsLink: MAPS, website: null })),
    promptFor: vi.fn(async () => p),
    quick: vi.fn(async () => null),
    startDeep: vi.fn(() => false),
    requestReport: vi.fn(async () => true),
    reviewCommand: vi.fn(async () => false),
    ...over,
  } as TurnResearcher & Record<string, ReturnType<typeof vi.fn>>;
}

describe('runTurn: reports, review and follow-up', () => {
  it('handles the reviewer command without a sales reply', async () => {
    const crm = fakeCrm(context([user('OK 4821')]));
    const think = vi.fn();
    const seo = fakeSeo({}, { reviewCommand: vi.fn(async () => true) });
    expect(await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo }, 'c1')).toBe('review_command');
    expect(think).not.toHaveBeenCalled();
    expect(crm.reply).not.toHaveBeenCalled();
  });

  it('sends the report for review when the agent asks for it', async () => {
    const crm = fakeCrm(context([user(`ithaa ${MAPS}`, iso(3_600_000)), agent('ok'), user('partner-nu kanikkan details ayakkamo?')]));
    const seo = fakeSeo();
    const think = vi.fn().mockResolvedValue('{"action":"reply","messages":["Report team check cheythu udane ayakkam"],"send_report":true}');
    await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo }, 'c1');
    expect(seo.requestReport).toHaveBeenCalledTimes(1);
    expect(think.mock.calls[0][0]).toContain('"send_report": true or false');

    const seo2 = fakeSeo({ canReport: false });
    await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo: seo2 }, 'c1');
    expect(seo2.requestReport).not.toHaveBeenCalled();
  });

  it('follows up on its own when deep research finishes after its last message', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    try {
      const msgs = [user('who is ahead of us?', iso(10 * 60_000)), agent('I will check and get back', iso(9 * 60_000))];
      const crm = fakeCrm(context(msgs));
      const seo = fakeSeo();
      const think = vi.fn().mockResolvedValue('{"action":"reply","messages":["Checked: Reva and Beauty Spot show first near you. Want to see why?"]}');
      expect(await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo }, 'c1', { followUpAfter: NOW - 60_000 })).toBe('replied');
      expect(think.mock.calls[0][0]).toContain('FOLLOW-UP');
      expect(crm.reply).toHaveBeenCalledTimes(1);

      // Already replied after the research finished → no follow-up.
      const crm2 = fakeCrm(context(msgs));
      expect(await runTurn({ crm: crm2, think, defaultModel: 'm', log: () => {}, seo }, 'c1', { followUpAfter: NOW - 20 * 60_000 })).toBe('skipped_answered');
      expect(crm2.reply).not.toHaveBeenCalled();

      // Lead's last message is a day old → outside WhatsApp's window.
      const old = [user('hi', iso(25 * 3_600_000)), agent('checking', iso(24 * 3_600_000))];
      const crm3 = fakeCrm(context(old));
      expect(await runTurn({ crm: crm3, think, defaultModel: 'm', log: () => {}, seo }, 'c1', { followUpAfter: NOW })).toBe('skipped_answered');
    } finally {
      vi.useRealTimers();
    }
  });

  it('knows the 24-hour window', () => {
    expect(withinWindow([user('a', iso(60_000)), agent('b')], NOW)).toBe(true);
    expect(withinWindow([user('a', iso(23.5 * 3_600_000))], NOW)).toBe(false);
    expect(withinWindow([agent('b')], NOW)).toBe(false);
  });
});
