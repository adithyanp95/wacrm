// SEO Researcher: turns research facts into words.
//
//   agentBrief  — the "Business on Google" block the sales agent reads in
//                 its prompt (facts + talking points, never sent as is).
//   writeReport — headline, findings and next steps for the PDF, plus a
//                 short Malayalam voice-note script. A model writes the
//                 words; every number must come from the facts, or the
//                 template wording is used instead.

import type { DeepResearch, GapKey, Listing, QuickLook } from './research.js';
import type { Llm } from './keywords.js';

export type Research = QuickLook | DeepResearch;

const fmtListing = (l: Listing) =>
  [
    l.name ?? 'unnamed place',
    l.rating !== null ? `${l.rating}★` : null,
    l.reviews !== null ? `${l.reviews} reviews` : null,
    l.distanceKm !== null ? `${l.distanceKm} km away` : null,
  ]
    .filter(Boolean)
    .join(', ');

/** The block the sales agent reads. Plain facts; the agent picks 1–2 per turn. */
export function agentBrief(r: Research): string {
  const b = r.business;
  const lines: string[] = [];
  if (!r.match.sure) {
    lines.push(
      `NOT CONFIRMED: we are not sure this is the lead's business. Before using any fact below, ask them to confirm it is "${b.name}" at ${b.address ?? 'this address'}.`,
    );
  }
  lines.push(
    `- Profile: ${b.name ?? '?'} (${b.category ?? 'no category'}${b.area ? `, ${b.area}` : ''}); rating ${b.rating ?? 'none'} from ${b.reviews ?? 0} reviews; ${b.photos >= 10 ? '10+' : b.photos} photos; website ${b.website ? 'yes' : 'no'}; opening hours ${b.hoursSet ? 'yes' : 'no'}.`,
  );
  if (r.keyword) {
    lines.push(
      r.position === null
        ? `- Searching "${r.keyword}" on Google Maps at their own shop: they are NOT in the first ${r.resultsCount} places.`
        : `- Searching "${r.keyword}" on Google Maps at their own shop: they show around position ${r.position} of ${r.resultsCount} (it moves a little during the day, so always say "around").`,
    );
    if (r.top3.length) lines.push(`- Shown first there: ${r.top3.map(fmtListing).join(' | ')}`);
  }
  if (r.depth === 'deep') {
    for (const g of r.keywords) {
      const s = g.summary;
      lines.push(
        `- "${g.keyword}" from ${s.total} spots up to ${r.grid.spacingKm} km around them: in the first 3 at ${s.inTop3}, listed at all at ${s.found}${s.averageRank !== null ? `, average position ${s.averageRank}` : ''}.`,
      );
    }
    if (r.competitors.length) {
      lines.push(`- Others most often in the first 3 around them: ${r.competitors.map((c) => `${fmtListing(c)} (first 3 at ${c.cellsInTop3} spots)`).join(' | ')}`);
    }
    if (r.website) {
      const w = r.website;
      lines.push(
        w.reachable
          ? `- Website: opens${w.https ? ' securely' : ' without https'}; phone-friendly ${w.mobileViewport ? 'yes' : 'no'}; phone number on home page ${w.phoneOnPage === null ? 'unknown' : w.phoneOnPage ? 'yes' : 'no'}${w.mobileSpeed !== null ? `; phone speed score ${w.mobileSpeed}/100` : ''}.`
          : '- Website: did not open when checked.',
      );
    }
  }
  if (r.gaps.length) lines.push(`- Gaps: ${r.gaps.map((g) => g.text).join(' ')}`);
  if (r.strengths.length) lines.push(`- Strengths: ${r.strengths.join(' ')}`);
  lines.push(
    '- How to use: mention at most 1–2 of these per message, as an observation or question tied to what the lead wants. Use only these numbers. Never call it an audit or report unless the lead asks.',
  );
  return lines.join('\n');
}

export interface ReportText {
  headline: string;
  findings: string[];
  nextSteps: string[];
  /** Malayalam script for the voice note; null when no model was available. */
  voiceScript: string | null;
  writtenBy: 'model' | 'template';
}

const STEP: Record<GapKey, string> = {
  not_found: 'Build up your Google profile so you start showing when people nearby search.',
  not_top3: 'Work on your Google profile and local reviews to move into the first 3.',
  fewer_reviews: 'Ask every happy customer for a Google review, a few every week.',
  lower_rating: 'Reply to every review and fix what the low ratings complain about.',
  no_website: 'Add a simple website to your Google profile.',
  no_hours: 'Add your opening hours to your Google profile.',
  few_photos: 'Add fresh photos of your place, team and work every month.',
  not_operational: 'Make sure Google shows your business as open.',
  site_not_mobile: 'Make your website easy to use on a phone.',
  site_down: 'Get your website working again; Google sends people there.',
  site_no_phone: 'Put your phone number on your website’s home page.',
};

/** The words, written without a model. */
export function templateReport(r: Research): ReportText {
  const b = r.business;
  const headline =
    r.keyword === null
      ? `${b.name ?? 'Your business'} on Google`
      : r.position === null
        ? `People near you searching "${r.keyword}" don't see ${b.name ?? 'you'} yet`
        : r.position <= 3
          ? `${b.name ?? 'You'} shows in the first 3 for "${r.keyword}" near you`
          : `${b.name ?? 'You'} shows ${r.position}th for "${r.keyword}" near you`;
  const findings = [...r.gaps.map((g) => g.text), ...r.strengths].slice(0, 4);
  // Strong profiles still get 3 steps: where they are not first yet, then upkeep.
  const missing = r.depth === 'deep' ? r.keywords.reduce((n, g) => n + g.summary.total - g.summary.inTop3, 0) : 0;
  const has = (k: GapKey) => r.gaps.some((g) => g.key === k);
  const extra = [
    missing > 0 && !has('not_top3') && !has('not_found') ? 'Reach the first 3 in the nearby spots where you are not there yet.' : null,
    has('fewer_reviews') ? null : 'Keep new Google reviews coming in every week.',
    'Post fresh photos and updates on your Google profile every month.',
  ].filter((x): x is string => x !== null);
  const nextSteps = [...new Set([...r.gaps.map((g) => STEP[g.key]), ...extra])].slice(0, 3);
  return { headline, findings, nextSteps, voiceScript: null, writtenBy: 'template' };
}

/** Numbers in `text` that are not in `allowed` (small counts like 3 are always fine). */
export function unknownNumbers(text: string, allowed: Set<string>): string[] {
  return (text.match(/\d+(?:\.\d+)?/g) ?? []).filter((n) => !allowed.has(n) && !(Number(n) <= 10 && Number.isInteger(Number(n))));
}

/** Who is above them at their own shop, spelled out so the model can't miscount. */
function shopSearchFacts(r: Research) {
  const isSelf = (l: Listing) => !!r.business.cid && l.cid === r.business.cid;
  const others = r.top3.filter((l) => !isSelf(l));
  const pos = r.position;
  return {
    keyword: r.keyword,
    their_position: pos ?? `not in the first ${r.resultsCount}`,
    // top3[i] is position i + 1.
    places_above_them: (pos === null ? r.top3 : r.top3.slice(0, Math.min(pos - 1, 3))).filter((l) => !isSelf(l)).map(fmtListing),
    places_below_them_in_first_3: pos !== null && pos <= 3 ? r.top3.slice(pos).map(fmtListing) : [],
    number_of_places_above_them: pos === null ? `more than ${r.resultsCount}` : pos - 1,
    other_places_in_first_3: others.map(fmtListing),
  };
}

/** The facts the model may use (kept small; no review text, no phone). */
export function reportFacts(r: Research) {
  const b = r.business;
  return {
    business: { name: b.name, category: b.category, area: b.area, rating: b.rating, reviews: b.reviews, photos: b.photos >= 10 ? '10 or more' : b.photos, has_website: !!b.website, has_hours: b.hoursSet },
    search_at_their_shop: r.keyword ? shopSearchFacts(r) : null,
    around_them:
      r.depth === 'deep'
        ? r.keywords.map((g) => ({ keyword: g.keyword, spots: g.summary.total, in_first_3: g.summary.inTop3, listed: g.summary.found, average_position: g.summary.averageRank }))
        : null,
    shown_above_them_most: r.depth === 'deep' ? r.competitors.map(fmtListing) : null,
    gaps: r.gaps.map((g) => g.text),
    strengths: r.strengths,
  };
}

const SYSTEM = `You write a short, friendly Google visibility summary for a small business owner in Kerala, from facts we checked on Google. The owner is not technical.
Rules:
- Plain words. Never use jargon like SEO, SERP, local pack, ranking factors, grid, CTR, schema.
- Use ONLY the numbers in the facts. Never invent numbers, percentages or promises.
- Be honest and encouraging: say what is good, then what holds them back.
- Never say other places show above, before or in front of them unless their position is worse than those places. If their position is 1, nobody is above them.
- Next steps must fit the facts: never suggest adding something they already have (hours, website, photos).
- "headline": one sentence, max 90 characters.
- "findings": 3 or 4 sentences, each one fact and why it matters to getting customers.
- "next_steps": exactly 3 simple actions, each under 90 characters.
- "voice_script_ml": what a friendly team member would SAY in a 20–35 second WhatsApp voice note about the 2 most important findings, in Malayalam SCRIPT (മലയാളം), at most 450 characters. Respectful forms only (ningal forms). Keep common English words people say in Kerala (Google, Maps, reviews, website, photos) as they are said. Write every number as spoken Malayalam words, never digits (4.6 → നാല് പോയിന്റ് ആറ്, 58 → അമ്പത്തിയെട്ട്, 9th → ഒമ്പതാമത്). No links, emojis or lists. End by saying, in Malayalam, that the details are in the PDF.
Respond with ONLY a JSON object: {"headline":"…","findings":["…"],"next_steps":["…","…","…"],"voice_script_ml":"…"}`;

const SPOKEN_NUMBERS = `You fix a Malayalam WhatsApp voice-note script for a text-to-speech voice.
- Rewrite every number written in digits (like 4.6, 58, 9th, 3) as spoken Malayalam words (4.6 → നാല് പോയിന്റ് ആറ്, 58 → അമ്പത്തിയെട്ട്, 9th → ഒമ്പതാമത്).
- Replace any word that is not Malayalam or English with the right Malayalam word.
Change nothing else.
Respond with ONLY a JSON object: {"script":"…"}`;

const MALAYALAM = /[ഀ-ൿ]/;
/** Anything outside Malayalam, ASCII and common punctuation (e.g. a stray Korean word). */
const FOREIGN = /[^ഀ-ൿ‌‍\x20-\x7E\s‘’“”–—…₹]/u;
const speakable = (s: string) => MALAYALAM.test(s) && !/\d/.test(s) && !FOREIGN.test(s);

/** The voice script with digits spelled out and stray scripts fixed; null if it can't be. */
export async function spokenScript(script: string, llm: Llm): Promise<string | null> {
  if (!MALAYALAM.test(script)) return null;
  if (speakable(script)) return script;
  const out = JSON.parse(await llm(SPOKEN_NUMBERS, script)) as { script?: unknown };
  const fixed = typeof out.script === 'string' ? out.script.trim().slice(0, 600) : '';
  return fixed && speakable(fixed) ? fixed : null;
}

/** Model-written words, checked against the facts; template wording on any problem. */
export async function writeReport(r: Research, llm?: Llm | null): Promise<ReportText> {
  const fallback = templateReport(r);
  if (!llm) return fallback;
  const facts = reportFacts(r);
  const allowed = new Set(JSON.stringify(facts).match(/\d+(?:\.\d+)?/g) ?? []);
  try {
    const out = JSON.parse(await llm(SYSTEM, JSON.stringify(facts))) as {
      headline?: unknown;
      findings?: unknown;
      next_steps?: unknown;
      voice_script_ml?: unknown;
    };
    const strs = (v: unknown, max: number) =>
      Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim()).slice(0, max) : [];
    const findings = strs(out.findings, 4);
    const nextSteps = strs(out.next_steps, 3);
    const headline = typeof out.headline === 'string' ? out.headline.trim().slice(0, 120) : '';
    const okText = [headline, ...findings, ...nextSteps].every((t) => unknownNumbers(t, allowed).length === 0);
    const voice = typeof out.voice_script_ml === 'string' ? out.voice_script_ml.trim().slice(0, 600) : '';
    return {
      headline: okText && headline ? headline : fallback.headline,
      findings: okText && findings.length >= 2 ? findings : fallback.findings,
      nextSteps: okText && nextSteps.length === 3 ? nextSteps : fallback.nextSteps,
      voiceScript: voice ? await spokenScript(voice, llm).catch(() => null) : null,
      writtenBy: okText ? 'model' : 'template',
    };
  } catch {
    return fallback;
  }
}
