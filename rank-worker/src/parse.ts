// Read the Google Maps results list. Uses only stable signals:
//   - the list itself is `div[role="feed"]`
//   - each listing is a `[role="article"]` holding an `a[href*="/maps/place/"]`
//     whose aria-label is the business name
//   - rating/reviews come from `[role="img"][aria-label*="stars"]`
//     ("4.6 stars 14 Reviews")
//   - ads carry a visible "Sponsored" label inside the article
// Generated class names (hfpxzc, Nv2PK…) are never used.
//
// `extractRaw` runs inside the browser (page.evaluate) and in tests on a
// saved fixture, so it must be self-contained: no imports, no closures.

import { cidFromHref, placeIdFromHref } from './cid.js';

export interface RawListing {
  name: string;
  href: string;
  /** aria-label of the rating element, e.g. "4.6 stars 14 Reviews". */
  ratingLabel: string | null;
  sponsored: boolean;
}

export interface RawPage {
  /** A `div[role="feed"]` results list was found. */
  hasFeed: boolean;
  listings: RawListing[];
  /** Google said "You've reached the end of the list." */
  endOfList: boolean;
  /** Google said it can't find anything for the search. */
  noResults: boolean;
}

export function extractRaw(root: ParentNode): RawPage {
  const feed = root.querySelector('div[role="feed"]');
  const listings: RawListing[] = [];
  const scope: ParentNode = feed ?? root;
  const articles = Array.from(scope.querySelectorAll('[role="article"]'));
  for (const article of articles) {
    // Desktop: a place link (carries CID + place id). Mobile web: only a
    // button with the name as aria-label (no CID without clicking it).
    const link = article.querySelector('a[href*="/maps/place/"]') ?? article.querySelector('[aria-label]:is(a, button)');
    if (!link) continue;
    const rawHref = link.getAttribute('href') ?? '';
    const href = rawHref.includes('/maps/place/') ? rawHref : '';
    const name = (link.getAttribute('aria-label') ?? link.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const rating = article.querySelector('[role="img"][aria-label*="star" i]');
    // Review count: in the rating label ("4.6 stars 14 Reviews"), or a
    // separate "14 reviews" label, or the visible "(14)" next to the stars.
    const reviewsEl = article.querySelector('[aria-label*="review" i]');
    const countText = /\(([0-9][0-9,.]*)\)/.exec((rating?.parentElement ?? rating)?.textContent ?? '')?.[1] ?? null;
    let ratingLabel = rating?.getAttribute('aria-label') ?? null;
    if (ratingLabel && !/review/i.test(ratingLabel)) {
      const extra = reviewsEl?.getAttribute('aria-label') ?? (countText ? `${countText} Reviews` : '');
      ratingLabel = `${ratingLabel} ${extra}`.trim();
    }
    let sponsored = false;
    for (const el of Array.from(article.querySelectorAll('span, div, h1, h2, h3'))) {
      if (el.childElementCount === 0 && /^\s*sponsored\s*$/i.test(el.textContent ?? '')) {
        sponsored = true;
        break;
      }
    }
    listings.push({ name, href, ratingLabel, sponsored });
  }
  const text = (feed ?? (root as Document).body ?? root).textContent ?? '';
  const allText = ((root as Document).body ?? root).textContent ?? '';
  return {
    hasFeed: !!feed,
    listings,
    endOfList: /reached the end of the list/i.test(text),
    noResults: /can't find|can.t find|no results found/i.test(allText) && listings.length === 0,
  };
}

export interface Listing {
  /** 1-based organic rank; null for sponsored listings. */
  rank: number | null;
  name: string;
  cid: string | null;
  placeId: string | null;
  href: string;
  rating: number | null;
  reviews: number | null;
  sponsored: boolean;
}

/** "4.6 stars 1,234 Reviews" → { rating: 4.6, reviews: 1234 }. */
export function parseRatingLabel(label: string | null): { rating: number | null; reviews: number | null } {
  if (!label) return { rating: null, reviews: null };
  const r = /([0-9]+(?:[.,][0-9])?)\s*star/i.exec(label);
  const v = /([0-9][0-9,.\s]*)\s*review/i.exec(label);
  const rating = r ? Number(r[1].replace(',', '.')) : null;
  const reviews = v ? Number(v[1].replace(/[^0-9]/g, '')) : null;
  return {
    rating: rating !== null && Number.isFinite(rating) ? rating : null,
    reviews: reviews !== null && Number.isFinite(reviews) ? reviews : null,
  };
}

/**
 * Turn raw listings into ranked ones: sponsored listings get rank null and
 * don't count; duplicates (same CID, e.g. an ad repeated organically) keep
 * their first organic position; at most `limit` organic listings.
 */
export function rankListings(raw: RawListing[], limit = 20): Listing[] {
  const out: Listing[] = [];
  const seen = new Set<string>();
  let rank = 0;
  for (const r of raw) {
    const cid = cidFromHref(r.href);
    const placeId = placeIdFromHref(r.href);
    const { rating, reviews } = parseRatingLabel(r.ratingLabel);
    const base = { name: r.name, cid, placeId, href: r.href, rating, reviews };
    if (r.sponsored) {
      out.push({ ...base, rank: null, sponsored: true });
      continue;
    }
    const key = cid ?? r.href;
    if (seen.has(key)) continue;
    if (rank >= limit) continue;
    seen.add(key);
    rank += 1;
    out.push({ ...base, rank, sponsored: false });
  }
  return out;
}

export function organic(listings: Listing[]): Listing[] {
  return listings.filter((l) => !l.sponsored);
}
