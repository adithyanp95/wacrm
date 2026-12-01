// SEO Researcher: the words customers type into Google Maps to find a
// business like this one. Google's category is often too broad
// ("Services", "Moving service"), so one small model call phrases it the
// way people in Kerala actually search. No search volumes: Google gives
// none without an Ads account, so the report never claims any.

import type { KeywordPicker } from './research.js';

/** One JSON-mode model call: (system, user) → raw JSON text. */
export type Llm = (system: string, user: string) => Promise<string>;

const SYSTEM = `You pick Google Maps search keywords for a local business in Kerala, India.
Return the 2 searches a nearby customer is most likely to type to find a business like this, in English, lower case, 1 to 4 words each.
Rules:
- Name the service or product customers want ("massage spa", "packers and movers", "fridge repair"), not the business name.
- No place names and no "near me": the search is already run from the business's location.
- Prefer the business's main money-making service. The second keyword is a different common way to search for it.
Respond with ONLY a JSON object: {"keywords":["…","…"]}`;

export function llmKeywordPicker(llm: Llm): KeywordPicker {
  return async (args) => {
    const user = JSON.stringify({
      business_name: args.name,
      google_category: args.category,
      google_types: args.types.filter((t) => !['point_of_interest', 'establishment'].includes(t)),
      area: args.area,
      what_the_owner_said_they_do: args.businessType,
    });
    const raw = await llm(SYSTEM, user);
    const parsed = JSON.parse(raw) as { keywords?: unknown };
    return Array.isArray(parsed.keywords) ? (parsed.keywords as string[]) : [];
  };
}
