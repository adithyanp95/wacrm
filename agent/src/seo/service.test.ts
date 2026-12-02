import { describe, expect, it, vi } from 'vitest';
import type { AgentContext, Crm } from '../crm.js';
import { runTurn, withLinks, type TurnDeps } from '../turn.js';
import { buildSystemPrompt, parseDecision, seoSection, type SeoPrompt } from '../brain.js';
import { extractLinks, MemoryResearchStore, SeoResearcher, type StoredResearch, type TurnResearcher } from './service.js';
import type { DeepResearch, QuickLook } from './research.js';

const MAPS = 'https://maps.app.goo.gl/Kg7t6sD6c3gTnZ1g7';
const NOW = Date.parse('2026-12-01T06:00:00Z');

function context(over: Partial<AgentContext> = {}, text = `Ithanu ente shop ${MAPS}`): AgentContext {
  return {
    conversation: { id: 'c1', status: 'open', assigned_agent_id: null, ai_paused: false, ai_reply_count: 0, ai_reply_limit: 20, blocked_reason: null },
    contact: { id: 'k1', name: 'Ada', company: null, is_test: true },
    business_prompt: 'We do Local SEO.',
    model: 'gpt-test',
    latest_customer_message_id: 'wamid.9',
    lead: { fields: { business_type: 'spa' }, temperature: 'warm', stage: 'talking', outcome: null },
    messages: [{ role: 'user', sent_by: 'customer', content_type: 'text', content: text, at: '' }],
    ...over,
  };
}

const fakeQuick = (credits = 3): QuickLook =>
  ({
    depth: 'quick',
    at: '',
    input: {},
    business: { name: 'Lavish', address: 'Calicut', rating: 4.6, reviews: 58, photos: 10, website: 'x', hoursSet: true, category: 'Spa', area: null },
    match: { sure: true, how: 'cid match' },
    keyword: 'massage spa',
    position: 9,
    resultsCount: 20,
    top3: [],
    gaps: [],
    strengths: [],
    credits,
    placesUsd: 0.05,
    warnings: [],
    tookMs: 10,
  }) as unknown as QuickLook;

function researcher(over: Partial<ConstructorParameters<typeof SeoResearcher>[0]> = {}) {
  const runQuick = vi.fn(async () => fakeQuick());
  const runDeep = vi.fn(async () => ({ ...fakeQuick(54), depth: 'deep', keywords: [], competitors: [], website: null, grid: { spacingKm: 1.5, size: 3, zoom: 13 } }) as unknown as DeepResearch);
  let now = NOW;
  const r = new SeoResearcher({
    mode: 'test',
    placesKey: 'p',
    serperKey: 's',
    dailyCredits: 100,
    gridKm: 1.5,
    log: () => {},
    now: () => now,
    makeClients: () => ({ places: { tally: { estimateUsd: () => 0 } } as never, rank: { credits: 0, calls: 0, mapsSearch: vi.fn() } }),
    runQuick: runQuick as never,
    runDeep: runDeep as never,
    ...over,
  });
  return { r, runQuick, runDeep, later: (ms: number) => (now += ms) };
}

describe('extractLinks', () => {
  it('finds the latest Maps link and website, skipping social links and voice notes', () => {
    const msgs: AgentContext['messages'] = [
      { role: 'user', sent_by: 'customer', content_type: 'text', content: 'site: lavishspa.in, insta https://instagram.com/lavish', at: '' },
      { role: 'assistant', sent_by: 'agent', content_type: 'text', content: 'https://maps.app.goo.gl/ours', at: '' },
      { role: 'user', sent_by: 'customer', content_type: 'text', content: `ithaa ${MAPS}.`, at: '' },
      { role: 'user', sent_by: 'customer', content_type: 'audio', content: 'www.other.com', at: '' },
    ];
    expect(extractLinks(msgs)).toEqual({ mapsLink: MAPS, website: 'https://lavishspa.in/' });
    expect(extractLinks([{ role: 'user', sent_by: 'customer', content_type: 'text', content: 'no link here, ok.', at: '' }])).toEqual({ mapsLink: null, website: null });
  });

  it('skips platforms and email providers the lead only mentions (live test, 2026-12-02)', () => {
    const say = (content: string): AgentContext['messages'] => [{ role: 'user', sent_by: 'customer', content_type: 'text', content, at: '' }];
    expect(extractLinks(say('bookings ellam Booking.com vazhiyanu, 18% commission')).website).toBeNull();
    expect(extractLinks(say('mail me at anu.salon@gmail.com, we also sell on amazon.in')).website).toBeNull();
    expect(extractLinks(say('https://www.zomato.com/kochi/our-cafe and justdial.com')).website).toBeNull();
    expect(extractLinks(say('Booking.com il und, website mistyhills.in')).website).toBe('https://mistyhills.in/');
    // A platform saved earlier as the website isn't used for research.
    const { r } = researcher();
    const ctx = context({ lead: { fields: { website: 'https://booking.com/' }, temperature: 'warm', stage: 'talking', outcome: null } }, 'hi');
    expect(r.links(ctx)).toEqual({ mapsLink: null, website: null });
  });

  it('adds new links to the lead update only when the CRM lacks them', () => {
    expect(withLinks(null, { mapsLink: MAPS, website: null }, {})).toEqual({ fields: { maps_link: MAPS } });
    expect(withLinks({ stage: 'talking' }, { mapsLink: MAPS, website: null }, { maps_link: MAPS })).toEqual({ stage: 'talking' });
  });
});

describe('SeoResearcher', () => {
  it('is on only for test contacts in test mode', () => {
    const { r } = researcher();
    expect(r.enabledFor(context())).toBe(true);
    expect(r.enabledFor(context({ contact: { id: 'k2', name: null, company: null } }))).toBe(false);
    expect(researcher({ mode: 'on' }).r.enabledFor(context({ contact: { id: 'k2', name: null, company: null } }))).toBe(true);
  });

  it('runs a quick look once per link, then reuses it', async () => {
    const { r, runQuick } = researcher();
    expect(await r.promptFor(context())).toMatchObject({ linkKnown: true, canQuick: true, canDeep: true, done: null, brief: null });
    const first = await r.quick(context(), 'gpt-test');
    expect(first?.brief).toContain('they show around position 9 of 20');
    await r.quick(context(), 'gpt-test');
    expect(runQuick).toHaveBeenCalledTimes(1);
    expect(r.creditsToday()).toBe(3);
    expect(await r.promptFor(context())).toMatchObject({ done: 'quick', canQuick: false, canDeep: true });
    // A different link is a new business.
    const other = context({}, 'https://maps.app.goo.gl/AnotherShop1');
    expect((await r.promptFor(other)).canQuick).toBe(true);
  });

  it('has no research without a link', async () => {
    const { r } = researcher();
    const ctx = context({}, 'njan oru spa nadathunnu');
    expect(await r.promptFor(ctx)).toMatchObject({ linkKnown: false, canQuick: false, canDeep: false });
    expect(await r.quick(ctx, 'm')).toBeNull();
  });

  it('stops at the daily credit cap', async () => {
    const { r, runQuick } = researcher({ dailyCredits: 2 });
    expect((await r.promptFor(context())).canQuick).toBe(false);
    expect(await r.quick(context(), 'm')).toBeNull();
    expect(runQuick).not.toHaveBeenCalled();
  });

  it('runs deep research in the background, once', async () => {
    const { r, runDeep } = researcher({ dailyCredits: 500 });
    expect(r.startDeep(context(), 'm')).toBe(true);
    expect(r.startDeep(context(), 'm')).toBe(false);
    expect((await r.promptFor(context())).deepRunning).toBe(true);
    await r.idle();
    expect(runDeep).toHaveBeenCalledTimes(1);
    const p = await r.promptFor(context());
    expect(p).toMatchObject({ done: 'deep', canDeep: false, canQuick: false, deepRunning: false });
    expect(r.startDeep(context(), 'm')).toBe(true);
    await r.idle();
    expect(runDeep).toHaveBeenCalledTimes(1);
  });

  it('forgets results after their time', async () => {
    const store = new MemoryResearchStore();
    const { r, later } = researcher({ store });
    await r.quick(context(), 'm');
    later(8 * 86_400_000);
    expect((await r.promptFor(context())).canQuick).toBe(true);
  });
});

describe('prompt and decision', () => {
  const base: SeoPrompt = { linkKnown: true, brief: null, done: null, deepRunning: false, canQuick: true, canDeep: true };

  it('offers only the research the agent may ask for', () => {
    const s = seoSection(base);
    expect(s).toContain('"research":"quick"');
    expect(s).toContain('"research":"deep"');
    expect(s).not.toContain('send_report');
    expect(s).toMatch(/never call it an audit/i);
    const done = seoSection({ ...base, canQuick: false, canDeep: false, done: 'deep', canReport: true, brief: '- Profile: X' });
    expect(done).not.toContain('"research":"quick"');
    expect(done).toContain('"send_report":true');
    expect(done).toContain('Business on Google');
    expect(buildSystemPrompt({ businessPrompt: null, knowledge: [], contactName: null })).not.toContain('Google research');
  });

  it('parses research asks', () => {
    expect(parseDecision('{"action":"reply","messages":["Nokkatte"],"research":"quick"}')).toMatchObject({ research: 'quick' });
    expect(parseDecision('{"action":"reply","messages":["ok"],"research":"huge","send_report":"yes"}')).toEqual({ action: 'reply', messages: ['ok'], lead: null });
    expect(parseDecision('{"action":"reply","messages":["ok"],"send_report":true}')).toMatchObject({ sendReport: true });
  });
});

function fakeCrm(ctx: AgentContext) {
  return {
    getContext: vi.fn().mockResolvedValue(ctx),
    reply: vi.fn().mockResolvedValue(undefined),
    handoff: vi.fn().mockResolvedValue(undefined),
    typing: vi.fn().mockResolvedValue(undefined),
    knowledge: vi.fn().mockResolvedValue([]),
    updateLead: vi.fn().mockResolvedValue(['fields']),
    silentSweep: vi.fn(),
  } as unknown as Crm & Record<string, ReturnType<typeof vi.fn>>;
}

function fakeSeo(over: Partial<TurnResearcher> = {}): TurnResearcher & Record<string, ReturnType<typeof vi.fn>> {
  const prompt: SeoPrompt = { linkKnown: true, brief: null, done: null, deepRunning: false, canQuick: true, canDeep: true };
  return {
    enabledFor: vi.fn(() => true),
    links: vi.fn((ctx: AgentContext) => extractLinks(ctx.messages)),
    promptFor: vi
      .fn()
      .mockResolvedValueOnce(prompt)
      .mockResolvedValue({ ...prompt, brief: '- they show 9 of 20', done: 'quick', canQuick: false }),
    quick: vi.fn(async () => ({ depth: 'quick' }) as StoredResearch),
    startDeep: vi.fn(() => true),
    requestReport: vi.fn(async () => true),
    reviewCommand: vi.fn(async () => false),
    ...over,
  } as never;
}

function earlierLink(): AgentContext {
  const ctx = context();
  ctx.messages = [
    ...ctx.messages,
    { role: 'assistant', sent_by: 'agent', content_type: 'text', content: 'Kitti, thanks', at: '' },
    { role: 'user', sent_by: 'customer', content_type: 'text', content: 'Plan engane aanu?', at: '' },
  ];
  return ctx;
}

describe('runTurn with the researcher', () => {
  it('runs a quick look when the lead has just shared the link, even unasked', async () => {
    const crm = fakeCrm(context());
    const seo = fakeSeo({
      links: vi.fn((ctx: AgentContext) => (ctx.messages.some((m) => m.content.includes(MAPS)) ? { mapsLink: MAPS, website: null } : { mapsLink: null, website: null })),
    });
    const think = vi
      .fn()
      .mockResolvedValueOnce('{"action":"reply","messages":["Thanks, link kitti"]}')
      .mockResolvedValueOnce('{"action":"reply","messages":["Ningal ippo around 9th aanu"]}');
    await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo }, 'c1');
    expect(seo.quick).toHaveBeenCalledTimes(1);
    expect(crm.reply).toHaveBeenCalledWith('c1', ['Ningal ippo around 9th aanu'], 'wamid.9');

    // Later turns don't repeat it unasked.
    const crm2 = fakeCrm(earlierLink());
    const seo2 = fakeSeo({ links: seo.links });
    await runTurn({ crm: crm2, think: vi.fn().mockResolvedValue('{"action":"reply","messages":["ok"]}'), defaultModel: 'm', log: () => {}, seo: seo2 }, 'c1');
    expect(seo2.quick).not.toHaveBeenCalled();
  });

  it('asks for a research decision in the reply format when research is possible', async () => {
    const crm = fakeCrm(earlierLink());
    const think = vi.fn().mockResolvedValue('{"action":"reply","messages":["ok"]}');
    await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo: fakeSeo() }, 'c1');
    expect(think.mock.calls[0][0]).toContain('EVERY reply JSON must also have "research": null or "quick" or "deep"');
  });

  it('runs a quick look and replies again with the facts', async () => {
    const crm = fakeCrm(context());
    const seo = fakeSeo();
    const think = vi
      .fn()
      .mockResolvedValueOnce('{"action":"reply","messages":["Onnu nokkatte"],"research":"quick"}')
      .mockResolvedValueOnce('{"action":"reply","messages":["Massage spa search-il ningal ippo around 9th aanu"]}');
    const deps: TurnDeps = { crm, think, defaultModel: 'm', log: () => {}, seo };
    expect(await runTurn(deps, 'c1')).toBe('replied');
    expect(think).toHaveBeenCalledTimes(2);
    expect(think.mock.calls[1][0]).toContain('You asked for a quick look');
    expect(crm.reply).toHaveBeenCalledWith('c1', ['Massage spa search-il ningal ippo around 9th aanu'], 'wamid.9');
    expect(crm.updateLead).toHaveBeenCalledWith('c1', { fields: { maps_link: MAPS } });
  });

  it('sends the first reply when the quick look fails', async () => {
    const crm = fakeCrm(context());
    const seo = fakeSeo({ quick: vi.fn(async () => null) });
    const think = vi.fn().mockResolvedValueOnce('{"action":"reply","messages":["Onnu nokkatte"],"research":"quick"}');
    expect(await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo }, 'c1')).toBe('replied');
    expect(think).toHaveBeenCalledTimes(1);
    expect(crm.reply).toHaveBeenCalledWith('c1', ['Onnu nokkatte'], 'wamid.9');
  });

  it('queues deep research without delaying the reply', async () => {
    // The link came earlier in the chat, so no automatic quick look now.
    const crm = fakeCrm(earlierLink());
    const seo = fakeSeo();
    const think = vi.fn().mockResolvedValue('{"action":"reply","messages":["Area-il onnu check cheythu parayam"],"research":"deep"}');
    await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo }, 'c1');
    expect(seo.startDeep).toHaveBeenCalledTimes(1);
    expect(seo.quick).not.toHaveBeenCalled();
    expect(crm.reply).toHaveBeenCalledTimes(1);
  });

  it('ignores research asks the limits do not allow', async () => {
    const crm = fakeCrm(context());
    const blocked: SeoPrompt = { linkKnown: true, brief: null, done: null, deepRunning: false, canQuick: false, canDeep: false };
    const seo = fakeSeo({ promptFor: vi.fn().mockResolvedValue(blocked) });
    const think = vi.fn().mockResolvedValue('{"action":"reply","messages":["ok"],"research":"quick"}');
    await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo }, 'c1');
    expect(seo.quick).not.toHaveBeenCalled();
    expect(think).toHaveBeenCalledTimes(1);
  });

  it('leaves research out for contacts it is not on for', async () => {
    const crm = fakeCrm(context());
    const seo = fakeSeo({ enabledFor: vi.fn(() => false) });
    const think = vi.fn().mockResolvedValue('{"action":"reply","messages":["ok"]}');
    await runTurn({ crm, think, defaultModel: 'm', log: () => {}, seo }, 'c1');
    expect(think.mock.calls[0][0]).not.toContain('Google research');
    expect(crm.updateLead).not.toHaveBeenCalled();
  });
});
