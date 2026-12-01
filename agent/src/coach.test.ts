import { describe, expect, it } from 'vitest';
import { coach, coachSection, doubtOpen } from './coach.js';
import { buildSystemPrompt } from './brain.js';
import type { LeadProfile } from './crm.js';

const lead = (fields: LeadProfile['fields'], extra: Partial<LeadProfile> = {}): LeadProfile => ({
  fields,
  temperature: null,
  stage: null,
  outcome: null,
  ...extra,
});
const known = { business_type: 'Spa', location: 'Kakkanad' };
const off = null;

describe('stage coach', () => {
  it('starts at Opening when nothing is known', () => {
    const c = coach({ lead: null, research: off });
    expect(c.stage).toBe('opening');
    expect(c.missing).toContain('business type');
  });

  it('moves on only when the facts are there', () => {
    expect(coach({ lead: lead({ business_type: 'Spa' }), research: off }).stage).toBe('opening');
    expect(coach({ lead: lead(known), research: off }).stage).toBe('understand');
    expect(coach({ lead: lead({ ...known, goal: 'walk-ins' }), research: off }).stage).toBe('show_problem');
    const agreed = { ...known, goal: 'walk-ins', gap_agreed: 'yes: not in top 3' };
    expect(coach({ lead: lead(agreed), research: off }).stage).toBe('recommend');
    expect(coach({ lead: lead({ ...agreed, main_doubt: 'cost' }, { stage: 'price_shared' }), research: off }).stage).toBe('doubts');
    expect(coach({ lead: lead({ ...agreed, main_doubt: 'none (was: cost)' }, { stage: 'price_shared' }), research: off }).stage).toBe('commit');
    expect(coach({ lead: lead({}, { stage: 'ready' }), research: off }).stage).toBe('commit');
  });

  it('knows when the price came early, and goes back to building value', () => {
    const c = coach({ lead: lead(known, { stage: 'price_shared' }), research: off });
    expect(c.stage).toBe('understand');
    expect(c.notes.join(' ')).toContain('price is already shared');
  });

  it('never tells the bot to claim findings when research is off', () => {
    const c = coach({ lead: lead({ ...known, goal: 'calls' }), research: off });
    expect(c.nextStep).toContain('Never say you checked anything');
  });

  it('uses research when it is on', () => {
    const l = lead({ ...known, goal: 'calls' });
    expect(coach({ lead: l, research: { linkKnown: false, hasFacts: false, canQuick: false } }).nextStep).toContain('Google Maps link');
    expect(coach({ lead: l, research: { linkKnown: true, hasFacts: false, canQuick: true } }).nextStep).toContain('"research":"quick"');
    expect(coach({ lead: l, research: { linkKnown: true, hasFacts: true, canQuick: false } }).nextStep).toContain('Google facts');
    expect(coach({ lead: l, research: { linkKnown: true, hasFacts: false, canQuick: false } }).nextStep).toContain('Never say you checked');
  });

  it('reads answered doubts', () => {
    expect(doubtOpen('cost')).toBe(true);
    expect(doubtOpen('none (was: cost)')).toBe(false);
    expect(doubtOpen(undefined)).toBe(false);
  });

  it('marks the current stage on the path', () => {
    expect(coachSection(coach({ lead: lead(known), research: off }))).toContain('Opening → [Understand] → Show the problem');
  });
});

describe('closing intent in the prompt', () => {
  it('carries the goal, the next_step note, the bans and the coach', () => {
    const p = buildSystemPrompt({ businessPrompt: null, knowledge: [], contactName: null, lead: lead(known) });
    expect(p).toContain('Your goal is that the lead says yes to starting');
    expect(p).toContain('lead.fields.next_step');
    expect(p).toContain('Never ask permission to sell');
    expect(p).toContain('"gap_agreed"');
    expect(p).toContain('Stage now: Understand');
    expect(p).toContain('Never say you checked, saw or found anything');
  });
});
