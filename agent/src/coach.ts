/**
 * The Stage coach: plain code, no AI. Before every reply it works out
 * where the lead is in the sale from what the CRM already knows, and
 * hands the Salesperson that stage's goal, what is still missing and the
 * one next step. The Salesperson still decides what to say.
 *
 * Moving on is based on facts, not feelings: business + area known,
 * goal known, the lead agreed there is a gap ("gap_agreed", reported by
 * the Salesperson), price shared, doubts answered, yes.
 */

import type { LeadProfile } from './crm.js';

export type CoachStage = 'opening' | 'understand' | 'show_problem' | 'recommend' | 'doubts' | 'commit';

export const COACH_STAGES: { key: CoachStage; name: string; goal: string }[] = [
  { key: 'opening', name: 'Opening', goal: 'Start the talk and learn what business they run and where.' },
  {
    key: 'understand',
    name: 'Understand',
    goal: 'Learn how customers find them today and what they want more of (calls, walk-ins, WhatsApp inquiries).',
  },
  {
    key: 'show_problem',
    name: 'Show the problem',
    goal: 'Help them see their own gap on Google: where they show up near their shop and who is ahead of them, until they agree it is a problem.',
  },
  {
    key: 'recommend',
    name: 'Recommend',
    goal: 'Recommend ONE plan that fixes their gap, with its price and honest timelines, tied to what they want.',
  },
  {
    key: 'doubts',
    name: 'Doubts',
    goal: 'Find the real reason behind their doubt, answer it honestly with facts, then ask for the yes again.',
  },
  { key: 'commit', name: 'Commit', goal: 'Ask clearly for the yes to start. When they agree, hand off to the team for the call and payment.' },
];

export interface CoachInput {
  lead: LeadProfile | null;
  /** Google research for this lead; null when it is off for them. */
  research: { linkKnown: boolean; hasFacts: boolean; canQuick: boolean } | null;
}

export interface Coaching {
  stage: CoachStage;
  name: string;
  goal: string;
  missing: string[];
  nextStep: string;
  notes: string[];
}

const PRICE_SHARED = new Set(['price_shared', 'proof_shared', 'ready']);

/** A doubt the Salesperson marked as answered ("none", "none (was: cost)"). */
export function doubtOpen(value: string | undefined): boolean {
  return !!value?.trim() && !/^(none|resolved|answered)\b/i.test(value.trim());
}

function showProblemStep(research: CoachInput['research']): string {
  if (!research || (research.linkKnown && !research.hasFacts && !research.canQuick)) {
    return 'Ask where their customers go when someone nearby searches Google for what they sell, and whether they show up there. Let them notice the gap themselves. Ask for their Google Maps link (if not shared yet) so the team can check. Never say you checked anything.';
  }
  if (!research.linkKnown) {
    return 'Ask for their Google Maps link (or website), tied to their goal, so you can see where they show up near their shop.';
  }
  if (!research.hasFacts) return 'Their link is known: add "research":"quick" now so you have real facts to show.';
  return 'Share the 1 or 2 Google facts that matter most for their goal (who shows before them, roughly where they are), then ask if they see why those customers go to the other shop.';
}

/** Where the lead is in the sale and what to do next. */
export function coach({ lead, research }: CoachInput): Coaching {
  const f = lead?.fields ?? {};
  const priceShared = !!lead?.stage && PRICE_SHARED.has(lead.stage);
  const missing: string[] = [];
  if (!f.business_type) missing.push('business type');
  if (!f.location) missing.push('area');
  if (!f.goal) missing.push('their goal (more calls, walk-ins or inquiries)');
  if (!f.gap_agreed) missing.push('the lead agreeing they have a gap on Google');
  if (!priceShared) missing.push('price');

  let stage: CoachStage;
  let nextStep: string;
  if (lead?.stage === 'ready') {
    stage = 'commit';
    nextStep = 'They already said yes. Hand off to the team now with a clear summary (plan, business, gap).';
  } else if (!f.business_type || !f.location) {
    stage = 'opening';
    nextStep = `Ask what ${!f.business_type ? 'business they run' : 'business it is'}${!f.location ? ' and where it is' : ''}, in one simple question.`;
  } else if (!f.goal) {
    stage = 'understand';
    nextStep = 'Ask how customers find them today, or what they want more of. One question.';
  } else if (!f.gap_agreed) {
    stage = 'show_problem';
    nextStep = showProblemStep(research);
  } else if (!priceShared) {
    stage = 'recommend';
    nextStep = 'Recommend the one plan that fits their gap, say its price in one line, then a trial close such as "does this make sense for your shop?"';
  } else if (doubtOpen(f.main_doubt)) {
    stage = 'doubts';
    nextStep = `Their doubt: "${f.main_doubt}". If you don't know the real reason behind it yet, ask. Otherwise answer it in one or two lines, then ask for the yes.`;
  } else {
    stage = 'commit';
    nextStep = 'Ask for the yes directly or with a choice ("shall we start this week?"). If they agree, hand off to the team for the call and payment.';
  }

  const notes: string[] = [];
  const at = COACH_STAGES.findIndex((s) => s.key === stage);
  const recommendAt = COACH_STAGES.findIndex((s) => s.key === 'recommend');
  if (priceShared && at < recommendAt) {
    notes.push('The price is already shared, but earlier steps were skipped. Don\'t repeat the price unless asked; build the value first.');
  }
  if (lead?.outcome === 'lost' || lead?.outcome === 'not_a_fit') {
    notes.push(`They said no earlier (${lead.outcome === 'lost' ? 'Lost' : 'Not a fit'}). If they are back, continue from here; don't push.`);
  }
  if (lead?.outcome === 'silent') notes.push('They went quiet earlier. Pick up naturally; don\'t mention the silence.');

  const meta = COACH_STAGES[at];
  return { stage, name: meta.name, goal: meta.goal, missing, nextStep, notes };
}

/** The coach's block in the Salesperson's system prompt. */
export function coachSection(c: Coaching): string {
  const order = COACH_STAGES.map((s) => (s.key === c.stage ? `[${s.name}]` : s.name)).join(' → ');
  const lines = [
    `Stage coach (worked out from what we know; follow it unless the lead clearly moved on in their latest message):`,
    `- Path: ${order}`,
    `- Stage now: ${c.name}. Goal: ${c.goal}`,
    `- Still missing: ${c.missing.length ? c.missing.join(', ') : 'nothing'}`,
    `- Next step: ${c.nextStep}`,
    ...c.notes.map((n) => `- Note: ${n}`),
    `- If the lead asks something else (price, guarantee, how long), answer honestly in one line, then come back to this next step.`,
  ];
  return lines.join('\n');
}
