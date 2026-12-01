import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { Activity } from '../activity.js';
import type { SeoReportRow } from '../crm.js';
import { createAgentServer, type ServerDeps } from '../server.js';
import { DashboardAuth } from './auth.js';
import { LIVE_CHARACTERS, type DashboardView, type SeoView } from './characters.js';
import { FormTokens } from './csrf.js';
import { HEAD_IDS } from './heads.js';
import { renderDashboard } from './page.js';
import { SeoResearcher } from '../seo/service.js';
import type { DeepResearch, QuickLook } from '../seo/research.js';

const LOGIN = { user: 'owner', password: 'correct horse battery' };
const AUTH = `Basic ${Buffer.from(`${LOGIN.user}:${LOGIN.password}`).toString('base64')}`;

describe('form tokens', () => {
  it('accepts its own fresh tokens only', () => {
    let now = 1_000_000;
    const t = new FormTokens(() => now);
    const token = t.issue();
    expect(t.check(token)).toBe(true);
    expect(t.check(token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')))).toBe(false);
    expect(new FormTokens(() => now).check(token)).toBe(false);
    expect(t.check(undefined)).toBe(false);
    now += 3 * 3_600_000;
    expect(t.check(token)).toBe(false);
  });
});

function seoView(over: Partial<SeoView> = {}): SeoView {
  return {
    mode: 'test',
    dailyCredits: 300,
    creditsToday: 57,
    deepRunning: 0,
    gridKm: 1.5,
    reports: [
      { id: '11111111-1111-4111-8111-111111111111', contact_id: 'k', conversation_id: 'c', depth: 'deep', status: 'in_review', link: 'https://maps.app.goo.gl/a', business_name: 'Lavish <Spa>', match_sure: false, brief: 'b', credits: 54, cost_usd: 0.06, review_code: '4821', created_at: new Date().toISOString() },
      { id: '22222222-2222-4222-8222-222222222222', contact_id: 'k', conversation_id: 'c', depth: 'quick', status: 'ready', link: 'https://x.in/', business_name: 'X', match_sure: true, brief: 'b', credits: 3, cost_usd: 0.05, review_code: null, created_at: new Date().toISOString() },
    ] as SeoReportRow[],
    manual: [
      { id: 'm1', link: 'https://maps.app.goo.gl/b', depth: 'deep', status: 'done', startedAt: new Date().toISOString(), business: 'Meera Spa', sure: true, brief: '- they show around position 1', headline: 'You lead', credits: 54, error: null, hasPdf: true },
    ],
    token: 'tok.en',
    notice: null,
    lastDecision: null,
    ...over,
  };
}

function view(seo: SeoView | null): DashboardView {
  return {
    config: { debounceMs: 1, maxWaitMs: 1, silentAfterHours: 72, silentCheckMinutes: 60, modelOverride: null, defaultModel: 'm' },
    overview: null,
    activity: new Activity(),
    pending: 0,
    seo,
  };
}

describe('dashboard: SEO Researcher', () => {
  it('has a character and a head', () => {
    expect(LIVE_CHARACTERS.some((c) => c.id === 'seo_researcher')).toBe(true);
    expect(HEAD_IDS).toContain('seo_researcher');
  });

  it('shows the research box, results and Approve/Discard only for reports in review', () => {
    const html = renderDashboard(view(seoView()), 'n');
    expect(html).toContain('action="/dashboard/seo/research"');
    expect(html).toContain('name="token" value="tok.en"');
    expect(html).toContain('Lavish &lt;Spa&gt;');
    expect(html).not.toContain('Lavish <Spa>');
    expect(html.match(/action="\/dashboard\/seo\/decide"/g)).toHaveLength(1);
    expect(html).toContain('code 4821');
    expect(html).toContain('/dashboard/seo/pdf?id=m1');
    expect(html).toContain('57 of 300');
  });

  it('shows the result of the last button press, escaped', () => {
    const html = renderDashboard(view(seoView({ notice: 'decided', lastDecision: 'Sent report 4821 <b>' })), 'n');
    expect(html).toContain('Sent report 4821 &lt;b&gt;');
    expect(renderDashboard(view(seoView({ notice: 'bad_link' })), 'n')).toContain('doesn’t look like a Google Maps link');
    expect(renderDashboard(view(seoView({ notice: 'made_up' })), 'n')).not.toContain('class="notice"');
  });

  it('says how to switch it on when off', () => {
    expect(renderDashboard(view(null), 'n')).toContain('Switched off. Set SEO_RESEARCH');
  });

  it('counts research in the activity list', () => {
    const a = new Activity();
    a.observe('seo quick look', { conversationId: 'abcdef123456', sure: false });
    a.observe('seo deep research', { credits: 54 });
    a.observe('seo report sent for review', { toReviewer: false });
    expect([a.count('seo_quick'), a.count('seo_deep'), a.count('seo_review')]).toEqual([1, 1, 1]);
    expect(a.recent(['seo_review'])[0].detail).toContain('reviewer not reachable');
  });
});

describe('dashboard: SEO routes', () => {
  async function withServer(seo: NonNullable<ServerDeps['dashboard']>['seo'], fn: (url: string, forms: FormTokens) => Promise<void>) {
    const forms = new FormTokens();
    const server = createAgentServer({
      webhookSecret: 's',
      onMessageReceived: () => {},
      health: () => ({}),
      log: () => {},
      dashboard: { auth: new DashboardAuth(LOGIN), forms, seo, render: async (nonce, notice) => `<html>${notice ?? ''}</html>` },
    });
    await new Promise<void>((r) => server.listen(0, r));
    const { port } = server.address() as AddressInfo;
    try {
      await fn(`http://127.0.0.1:${port}`, forms);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }
  const post = (url: string, body: Record<string, string>, headers: Record<string, string> = {}) =>
    fetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: { Authorization: AUTH, 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(body).toString(),
    });

  it('starts research from the form and redirects with a notice', async () => {
    const seo = { research: vi.fn(() => 'research_started'), decide: vi.fn(), pdf: vi.fn(() => null) };
    await withServer(seo, async (url, forms) => {
      const res = await post(`${url}/dashboard/seo/research`, { token: forms.issue(), link: 'lavishspa.in', depth: 'deep' });
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/dashboard?n=research_started#seo');
      expect(seo.research).toHaveBeenCalledWith('lavishspa.in', 'deep');
      const page = await fetch(`${url}/dashboard?n=research_started`, { headers: { Authorization: AUTH } });
      expect(await page.text()).toBe('<html>research_started</html>');
      expect(page.headers.get('content-security-policy')).toContain("form-action 'self'");
    });
  });

  it('refuses posts without the page token, from other sites, or without sign-in', async () => {
    const seo = { research: vi.fn(() => 'research_started'), decide: vi.fn(async () => 'decided'), pdf: vi.fn(() => null) };
    await withServer(seo, async (url, forms) => {
      const noToken = await post(`${url}/dashboard/seo/research`, { link: 'x.com' });
      expect(noToken.headers.get('location')).toBe('/dashboard?n=bad_token#seo');
      const crossSite = await post(`${url}/dashboard/seo/decide`, { token: forms.issue(), id: '11111111-1111-4111-8111-111111111111', approve: '1' }, { 'Sec-Fetch-Site': 'cross-site' });
      expect(crossSite.status).toBe(403);
      const anon = await fetch(`${url}/dashboard/seo/research`, { method: 'POST', body: 'link=x.com' });
      expect(anon.status).toBe(401);
      expect(seo.research).not.toHaveBeenCalled();
      expect(seo.decide).not.toHaveBeenCalled();
    });
  });

  it('approves a report by id', async () => {
    const seo = { research: vi.fn(), decide: vi.fn(async () => 'decided'), pdf: vi.fn(() => null) };
    await withServer(seo as never, async (url, forms) => {
      const res = await post(`${url}/dashboard/seo/decide`, { token: forms.issue(), id: '11111111-1111-4111-8111-111111111111', approve: '1' });
      expect(res.headers.get('location')).toBe('/dashboard?n=decided#seo');
      expect(seo.decide).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', true);
    });
  });

  it('serves a research PDF only when signed in', async () => {
    const seo = { research: vi.fn(), decide: vi.fn(), pdf: vi.fn((id: string) => (id === 'm1' ? Buffer.from('%PDF-x') : null)) };
    await withServer(seo as never, async (url) => {
      expect((await fetch(`${url}/dashboard/seo/pdf?id=m1`)).status).toBe(401);
      const ok = await fetch(`${url}/dashboard/seo/pdf?id=m1`, { headers: { Authorization: AUTH } });
      expect(ok.headers.get('content-type')).toBe('application/pdf');
      expect((await fetch(`${url}/dashboard/seo/pdf?id=../x`, { headers: { Authorization: AUTH } })).status).toBe(404);
    });
  });
});

describe('research a link (dashboard)', () => {
  function researcher() {
    const quick = {
      depth: 'quick', business: { name: 'Lavish', photos: 10 }, match: { sure: true }, credits: 3, placesUsd: 0,
      keyword: null, position: null, resultsCount: 0, top3: [], gaps: [], strengths: [], keywords: [], competitors: [], website: null, grid: { spacingKm: 1.5, size: 3, zoom: 13 },
    } as unknown as QuickLook;
    const deep = { ...quick, depth: 'deep', credits: 54 } as unknown as DeepResearch;
    return new SeoResearcher({
      mode: 'test', placesKey: 'p', serperKey: 's', dailyCredits: 60, gridKm: 1.5, log: () => {},
      makeClients: () => ({ places: { tally: { estimateUsd: () => 0 } } as never, rank: { credits: 0, calls: 0, mapsSearch: vi.fn() } }),
      runQuick: vi.fn(async () => quick) as never,
      runDeep: vi.fn(async () => deep) as never,
      renderPdf: vi.fn(async () => Buffer.from('%PDF-x')) as never,
    });
  }

  it('checks the link, runs it and keeps the PDF', async () => {
    const r = researcher();
    expect(r.startManual('not a link', 'quick', 'm')).toEqual({ ok: false, error: 'bad_link' });
    const started = r.startManual('https://maps.app.goo.gl/abc', 'deep', 'm');
    expect(started.ok).toBe(true);
    expect(r.startManual('lavishspa.in', 'quick', 'm')).toEqual({ ok: false, error: 'busy' });
    await r.idle();
    const [job] = r.manualList();
    expect(job).toMatchObject({ status: 'done', business: 'Lavish', hasPdf: true, credits: 54 });
    expect(r.manualPdf(job.id)?.toString()).toBe('%PDF-x');
    // 54 of 60 credits used: another deep run would pass the cap.
    expect(r.startManual('lavishspa.in', 'deep', 'm')).toEqual({ ok: false, error: 'credit_cap' });
  });
});
