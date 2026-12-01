// Find the lead's business in a results list: by CID when we have it
// (exact and stable), else by exact name (case, spacing and Unicode width
// ignored — no fuzzy matching, which would pick a namesake).

import type { Listing } from './parse.js';

export interface Target {
  cid?: string | null;
  name?: string | null;
}

export function normalizeName(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The organic listing that is the target, or null. */
export function findTarget(listings: Listing[], target: Target): Listing | null {
  const organic = listings.filter((l) => !l.sponsored);
  if (target.cid) {
    const byCid = organic.find((l) => l.cid === target.cid);
    if (byCid) return byCid;
    // A CID was given: never fall back to a name match, which could be a namesake branch.
    return null;
  }
  if (target.name) {
    const want = normalizeName(target.name);
    return organic.find((l) => normalizeName(l.name) === want) ?? null;
  }
  return null;
}
