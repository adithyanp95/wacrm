import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { Activity } from './activity.js';
import { loadConfig } from './config.js';
import type { CrmOverview } from './crm.js';
import { DashboardAuth, LOCK_MS, MAX_FAILURES, parseBasicAuth } from './dashboard/auth.js';
import { ALL_CHARACTERS, LIVE_CHARACTERS, type DashboardView } from './dashboard/characters.js';
import { HEAD_IDS, characterHead } from './dashboard/heads.js';
import { escapeHtml, renderDashboard } from './dashboard/page.js';
import { createAgentServer } from './server.js';

const LOGIN = { user: 'owner', password: 'correct horse battery' };
const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

const OVERVIEW: CrmOverview = {
  settings: {
    configured: true,
    aiEnabled: true,
    autoReplyEnabled: true,
    replyLimit: 20,
    handoffAgentName: 'Anu',
    provider: 'openai',
    model: 'gpt-5.4-mini',
    businessPrompt: 'Sell Meta Ads. <script>alert(1)</script>',
    knowledgeDocs: 4,
    externalMode: true,
  },
  stats: {
    customerMessages7d: 12,
    customerMessages30d: 40,
    voiceNotes30d: 3,
    voiceNotesTranscribed30d: 3,
    aiMessages7d: 9,
    aiMessages30d: 30,
    handedOff: 2,
    pausedNow: 1,
    tags: { hot: 1, warm: 2, cold: 3, silent: 4, lost: 0, notAFit: 0 },
    stages: { new: 0, talking: 3, price_shared: 1, proof_shared: 0, ready: 1 },
    deals: { open: 5, won: 1, lost: 1 },
  },
};

function view(overview: CrmOverview | null = OVERVIEW, activity = new Activity()): DashboardView {
  return {
    config: {
      debounceMs: 10_000,
      maxWaitMs: 30_000,
      silentAfterHours: 72,
      silentCheckMinutes: 60,
      modelOverride: null,
      defaultModel: 'gpt-5.4-mini',
    },
    overview,
    activity,
    pending: 0,
  };
}

describe('dashboard login', () => {
  it('reads user and password, allowing a colon in the password', () => {
    expect(parseBasicAuth(basic('owner', 'a:b'))).toEqual({ user: 'owner', password: 'a:b' });
    expect(parseBasicAuth(undefined)).toBeNull();
    expect(parseBasicAuth('Bearer x')).toBeNull();
  });

  it('accepts only the right username and password', () => {
    const auth = new DashboardAuth(LOGIN);
    expect(auth.check('1.1.1.1', basic(LOGIN.user, LOGIN.password))).toBe('ok');
    expect(auth.check('1.1.1.1', basic(LOGIN.user, 'wrong'))).toBe('denied');
    expect(auth.check('1.1.1.1', basic('someone', LOGIN.password))).toBe('denied');
    expect(auth.check('1.1.1.1', undefined)).toBe('denied');
  });

  it('locks an address out after repeated wrong passwords, then lets it try again', () => {
    let now = 0;
    const auth = new DashboardAuth(LOGIN, () => now);
    for (let i = 0; i < MAX_FAILURES; i++) auth.check('2.2.2.2', basic(LOGIN.user, 'nope'));
    expect(auth.check('2.2.2.2', basic(LOGIN.user, LOGIN.password))).toBe('locked');
    expect(auth.check('3.3.3.3', basic(LOGIN.user, LOGIN.password))).toBe('ok');
    now += LOCK_MS + 1;
    expect(auth.check('2.2.2.2', basic(LOGIN.user, LOGIN.password))).toBe('ok');
  });

  it('does not count the browser’s first visit without a password as a wrong try', () => {
    const auth = new DashboardAuth(LOGIN);
    for (let i = 0; i < MAX_FAILURES + 2; i++) auth.check('4.4.4.4', undefined);
    expect(auth.check('4.4.4.4', basic(LOGIN.user, LOGIN.password))).toBe('ok');
  });
});

describe('dashboard config', () => {
  const base = { WACRM_URL: 'https://crm.example.com', WACRM_API_KEY: 'k', WACRM_WEBHOOK_SECRET: 's', OPENAI_API_KEY: 'o' };

  it('is off unless both username and a long enough password are set', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadConfig(base).dashboard).toBeNull();
    expect(loadConfig({ ...base, DASHBOARD_USER: 'owner' }).dashboard).toBeNull();
    expect(loadConfig({ ...base, DASHBOARD_USER: 'owner', DASHBOARD_PASSWORD: 'short' }).dashboard).toBeNull();
    expect(
      loadConfig({ ...base, DASHBOARD_USER: ' owner ', DASHBOARD_PASSWORD: LOGIN.password }).dashboard,
    ).toEqual(LOGIN);
  });
});

describe('activity', () => {
  it('turns log lines into counts and recent events without message text', () => {
    const a = new Activity();
    a.observe('skip', { conversationId: 'conv-abcdef123456', reason: 'assigned' });
    a.observe('skip', { conversationId: 'conv-2', reason: 'assigned' });
    a.observe('replied', { conversationId: 'conv-3', parts: 2 });
    a.observe('brain failed — handing off', { conversationId: 'conv-4', error: 'HTTP 500' });
    a.observe('agent listening', { port: 1 });

    expect(a.count('skipped')).toBe(2);
    expect(a.count('replied')).toBe(1);
    expect(a.count('handed_off')).toBe(1);
    expect(a.count('brain_failed')).toBe(1);
    expect(a.skipReasonCounts()).toEqual([['A team member took over', 2]]);
    expect(a.recent(['skipped'])[0]).toMatchObject({ chat: 'conv-2', detail: 'A team member took over' });
    expect(a.recent(['skipped'])[1].chat).toBe('123456');
    expect(a.recent()[0].kind).toBe('handed_off');
    expect(JSON.stringify(a.recent())).not.toContain('HTTP 500');
  });

  it('keeps only the most recent events', () => {
    const a = new Activity();
    for (let i = 0; i < 250; i++) a.record('turn');
    expect(a.count('turn')).toBe(250);
    expect(a.recent(undefined, 1000)).toHaveLength(200);
  });
});

describe('dashboard page', () => {
  it('draws a head for every character', () => {
    for (const c of ALL_CHARACTERS) {
      expect(HEAD_IDS, c.id).toContain(c.id);
      expect(characterHead(c.id, c.name)).toMatch(/^<svg[^>]+viewBox="0 0 100 100"/);
    }
  });

  it('shows every character with its skill, and escapes the business prompt', () => {
    const html = renderDashboard(view(), 'NONCE');
    for (const c of ALL_CHARACTERS) {
      expect(html).toContain(`data-open="${c.id}"`);
      expect(html).toContain(`data-panel="${c.id}"`);
    }
    expect(html).toContain('<script nonce="NONCE">');
    expect(html).toContain('<style nonce="NONCE">');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain(escapeHtml('<script>alert(1)</script>'));
    expect(html).toContain('CRM connected');
    expect(html).toContain('Anu');
  });

  it('still renders without the CRM', () => {
    const html = renderDashboard(view(null), 'N');
    expect(html).toContain('CRM not reachable');
    for (const c of LIVE_CHARACTERS) expect(html).toContain(`data-panel="${c.id}"`);
  });

  it('warns when the CRM is not in external agent mode', () => {
    const html = renderDashboard(
      view({ ...OVERVIEW, settings: { ...OVERVIEW.settings, externalMode: false } }),
      'N',
    );
    expect(html).toContain('not in external agent mode');
  });

  it('has exactly one character that runs on an AI prompt', () => {
    expect(LIVE_CHARACTERS.filter((c) => c.runsOn === 'prompt').map((c) => c.id)).toEqual(['salesperson']);
  });
});

describe('dashboard route', () => {
  async function withServer(withDashboard: boolean, fn: (url: string) => Promise<void>) {
    const server = createAgentServer({
      webhookSecret: 'secret',
      onMessageReceived: () => {},
      health: () => ({}),
      log: () => {},
      dashboard: withDashboard
        ? { auth: new DashboardAuth(LOGIN), render: async (nonce) => `<html>${nonce}</html>` }
        : undefined,
    });
    await new Promise<void>((r) => server.listen(0, r));
    const { port } = server.address() as AddressInfo;
    try {
      await fn(`http://127.0.0.1:${port}`);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }

  it('is not there when no login is configured', async () => {
    await withServer(false, async (url) => {
      expect((await fetch(`${url}/dashboard`)).status).toBe(404);
    });
  });

  it('asks the browser for a username and password', async () => {
    await withServer(true, async (url) => {
      const res = await fetch(`${url}/dashboard`);
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toContain('Basic');
    });
  });

  it('serves the page with a strict security policy after sign-in', async () => {
    await withServer(true, async (url) => {
      const res = await fetch(`${url}/dashboard`, {
        headers: { Authorization: basic(LOGIN.user, LOGIN.password) },
      });
      expect(res.status).toBe(200);
      const nonce = (await res.text()).replace(/<\/?html>/g, '');
      expect(res.headers.get('content-security-policy')).toContain(`script-src 'nonce-${nonce}'`);
      expect(res.headers.get('cache-control')).toBe('no-store');
    });
  });

  it('locks out after too many wrong passwords', async () => {
    await withServer(true, async (url) => {
      const wrong = { headers: { Authorization: basic(LOGIN.user, 'wrong') } };
      for (let i = 0; i < MAX_FAILURES; i++) await fetch(`${url}/dashboard`, wrong);
      const res = await fetch(`${url}/dashboard`, {
        headers: { Authorization: basic(LOGIN.user, LOGIN.password) },
      });
      expect(res.status).toBe(429);
    });
  });
});
