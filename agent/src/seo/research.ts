// SEO Researcher: what the lead's business looks like on Google, at two
// depths the sales agent picks by how engaged the lead is.
//
//   quickLook    — profile details (Places) + ONE real Google Maps search
//                  at the business's own spot (Serper). Seconds; 3 credits.
//   deepResearch — the quick look plus a 3×3 grid of Maps searches for
//                  two keywords, the competitors that keep beating them,
//                  and a homepage check. ~1–2 minutes; ~51 credits.
//
// Everything here is facts with numbers. Wording for the lead is done
// elsewhere (findings.ts), and only from these facts.

import { DETAIL_FIELDS, areaOf, findPlace } from './probe.js';
import { cidFromMapsUri, normalizeWebsite } from './links.js';
import { distanceKm, gridPoints, summarizeGrid, topCompetitors, type GridSummary } from './grid.js';
import { findSelf, itemKey, type RankSource, type SelfIds } from './rank.js';
import { checkWebsite, type WebsiteCheck } from './website.js';
import type { MapsSerpItem } from './dataforseo.js';
import type { Place, PlacesClient } from './places.js';

export interface ResearchInput {
  mapsLink?: string | null;
  website?: string | null;
  /** Business name, helps find a website's profile. */
  name?: string | null;
  /** What the lead said their business is ("ayurvedic spa"), a keyword hint. */
  businessType?: string | null;
  /** Use these keywords instead of picking them. */
  keywords?: string[];
}

export interface BusinessProfile {
  placeId: string;
  cid: string | null;
  name: string | null;
  category: string | null;
  types: string[];
  area: string | null;
  address: string | null;
  lat: number;
  lng: number;
  rating: number | null;
  reviews: number | null;
  /** Places returns at most 10 photos, so 10 means "10 or more". */
  photos: number;
  website: string | null;
  phone: string | null;
  hoursSet: boolean;
  status: string | null;
  mapsUri: string | null;
}

export interface Listing {
  name: string | null;
  cid: string | null;
  placeId: string | null;
  rating: number | null;
  reviews: number | null;
  category: string | null;
  domain: string | null;
  /** From the business, when both have coordinates. */
  distanceKm: number | null;
}

export type GapKey =
  | 'not_found'
  | 'not_top3'
  | 'fewer_reviews'
  | 'lower_rating'
  | 'no_website'
  | 'no_hours'
  | 'few_photos'
  | 'not_operational'
  | 'site_not_mobile'
  | 'site_down'
  | 'site_no_phone';

export interface Gap {
  key: GapKey;
  /** One plain English sentence with the numbers. */
  text: string;
}

export interface QuickLook {
  depth: 'quick';
  at: string;
  input: ResearchInput;
  business: BusinessProfile;
  /** `sure` only when the place was matched by its link's place id, CID or map pin (or website). */
  match: { sure: boolean; how: string };
  keyword: string | null;
  /** 1-based position at the business's own spot; null = not in the results. */
  position: number | null;
  /** How many places that search listed. */
  resultsCount: number;
  top3: Listing[];
  gaps: Gap[];
  strengths: string[];
  credits: number;
  placesUsd: number;
  warnings: string[];
  tookMs: number;
}

export interface GridCellResult {
  row: number;
  col: number;
  lat: number;
  lng: number;
  position: number | null;
  top: { name: string | null; key: string }[];
}

export interface KeywordGrid {
  keyword: string;
  cells: GridCellResult[];
  summary: GridSummary;
}

export interface DeepResearch extends Omit<QuickLook, 'depth'> {
  depth: 'deep';
  keywords: KeywordGrid[];
  /** Places that most often show above them across the grid, best first. */
  competitors: (Listing & { cellsInTop3: number; keywords: string[] })[];
  website: WebsiteCheck | null;
  grid: { spacingKm: number; size: number; zoom: number };
}

export type KeywordPicker = (args: {
  name: string | null;
  category: string | null;
  types: string[];
  area: string | null;
  businessType: string | null;
}) => Promise<string[]>;

export interface ResearchDeps {
  places: PlacesClient;
  rank: RankSource;
  /** Picks keywords the way customers search; falls back to the category. */
  pickKeywords?: KeywordPicker;
  fetchImpl?: typeof fetch;
  now?: () => number;
  onProgress?: (msg: string) => void;
  /** Google key with PageSpeed Insights enabled (deep only; optional). */
  pageSpeedKey?: string | null;
}

const ZOOM = 13;
const GENERIC = new Set(['services', 'service', 'store', 'establishment', 'point of interest', 'business', 'shop']);

/** The category as a keyword, unless it says nothing ("Services"). */
export function fallbackKeywords(category: string | null, businessType: string | null): string[] {
  const cat = category?.toLowerCase().replace(/_/g, ' ').trim() ?? '';
  const out: string[] = [];
  if (cat && !GENERIC.has(cat)) out.push(cat);
  const hint = businessType?.toLowerCase().trim();
  if (hint && hint.length <= 40 && !out.includes(hint)) out.push(hint);
  return out.slice(0, 2);
}

/** Clean picked keywords: lower-case, short, unique, at most 2. */
export function cleanKeywords(list: unknown[]): string[] {
  const out: string[] = [];
  for (const k of list) {
    if (typeof k !== 'string') continue;
    const v = k.toLowerCase().replace(/[^\p{L}\p{N}&' -]+/gu, ' ').replace(/\s+/g, ' ').trim();
    if (v.length >= 3 && v.length <= 40 && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 2);
}

function profileOf(p: Place): BusinessProfile {
  return {
    placeId: p.id,
    cid: cidFromMapsUri(p.googleMapsUri),
    name: p.displayName?.text ?? null,
    category: p.primaryTypeDisplayName?.text ?? p.primaryType?.replace(/_/g, ' ') ?? null,
    types: p.types ?? [],
    area: areaOf(p),
    address: p.formattedAddress ?? null,
    lat: p.location!.latitude,
    lng: p.location!.longitude,
    rating: p.rating ?? null,
    reviews: p.userRatingCount ?? null,
    photos: p.photos?.length ?? 0,
    website: p.websiteUri ?? null,
    phone: p.nationalPhoneNumber ?? null,
    hoursSet: (p.regularOpeningHours?.weekdayDescriptions?.length ?? 0) > 0,
    status: p.businessStatus ?? null,
    mapsUri: p.googleMapsUri ?? null,
  };
}

function listingOf(i: MapsSerpItem, from: { lat: number; lng: number }): Listing {
  return {
    name: i.title,
    cid: i.cid,
    placeId: i.placeId,
    rating: i.rating,
    reviews: i.reviews,
    category: i.category,
    domain: i.domain,
    distanceKm:
      i.lat !== null && i.lng !== null ? Math.round(distanceKm(from, { lat: i.lat, lng: i.lng }) * 10) / 10 : null,
  };
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/** Gaps and strengths from the profile and the search at its spot. */
export function assess(args: {
  business: BusinessProfile;
  keyword: string | null;
  position: number | null;
  resultsCount: number;
  top3: Listing[];
  website?: WebsiteCheck | null;
}): { gaps: Gap[]; strengths: string[] } {
  const { business: b, keyword, position, top3 } = args;
  const gaps: Gap[] = [];
  const strengths: string[] = [];
  const others = top3.filter((t) => t.cid !== b.cid || !b.cid);
  const names = others.map((t) => t.name ?? 'another place').join(', ');
  const rivalsLabel = position !== null && position <= 3 ? 'the other places in the first 3 have' : 'the places shown first have';

  if (keyword) {
    if (position === null) {
      gaps.push({
        key: 'not_found',
        text: `When people near you search "${keyword}" on Google Maps, you are not in the first ${args.resultsCount} places. ${names ? `The first 3 are ${names}.` : ''}`.trim(),
      });
    } else if (position > 3) {
      gaps.push({
        key: 'not_top3',
        text: `When people near you search "${keyword}" on Google Maps, you show ${ordinal(position)}. The first 3 are ${names}.`,
      });
    } else {
      strengths.push(`You show ${ordinal(position)} when people right near you search "${keyword}" on Google Maps.`);
    }
  }

  const rivalReviews = others.map((t) => t.reviews).filter((n): n is number => typeof n === 'number');
  if (b.reviews !== null && rivalReviews.length) {
    const most = Math.max(...rivalReviews);
    if (most >= 2 * Math.max(b.reviews, 1) && most - b.reviews >= 20) {
      gaps.push({
        key: 'fewer_reviews',
        text: `You have ${b.reviews} Google reviews; ${rivalsLabel} ${rivalReviews.join(', ')}.`,
      });
    } else if (b.reviews >= most) {
      strengths.push(`You have more Google reviews (${b.reviews}) than the places shown first.`);
    }
  }
  const rivalRatings = others.map((t) => t.rating).filter((n): n is number => typeof n === 'number');
  if (b.rating !== null && rivalRatings.length) {
    if (b.rating < Math.min(...rivalRatings) - 0.2) {
      gaps.push({ key: 'lower_rating', text: `Your rating is ${b.rating}; ${rivalsLabel} ${rivalRatings.join(', ')}.` });
    } else if (b.rating >= Math.max(...rivalRatings)) {
      strengths.push(`Your rating (${b.rating}) is as good as or better than the places shown first.`);
    }
  }
  if (b.status && b.status !== 'OPERATIONAL') {
    gaps.push({ key: 'not_operational', text: `Google shows your business as ${b.status.toLowerCase().replace(/_/g, ' ')}.` });
  }
  if (!b.website) gaps.push({ key: 'no_website', text: 'Your Google profile has no website.' });
  if (!b.hoursSet) gaps.push({ key: 'no_hours', text: 'Your Google profile has no opening hours.' });
  if (b.photos < 10) gaps.push({ key: 'few_photos', text: `Your Google profile has only ${b.photos} photos.` });
  // No review-age check: Places returns its "most relevant" reviews, not the newest,
  // so their dates say nothing about how recent the latest review is.

  const w = args.website;
  if (w) {
    if (!w.reachable) gaps.push({ key: 'site_down', text: 'Your website did not open when we checked it.' });
    else {
      if (!w.mobileViewport) gaps.push({ key: 'site_not_mobile', text: 'Your website is not set up for phones.' });
      if (w.phoneOnPage === false) gaps.push({ key: 'site_no_phone', text: 'Your phone number is not on your website’s home page.' });
      if (w.mobileViewport && w.https) strengths.push('Your website opens securely and is set up for phones.');
    }
  }
  return { gaps, strengths };
}

/** Find the business and read its Google profile. */
async function locate(input: ResearchInput, deps: ResearchDeps, warnings: string[]) {
  const found = await findPlace(
    { mapsLink: input.mapsLink ?? undefined, website: input.website ?? undefined, name: input.name ?? undefined },
    deps.places,
    deps.fetchImpl,
    warnings,
  );
  const p = await deps.places.details(found.placeId, DETAIL_FIELDS);
  if (!p.location) throw new Error('Google returned no location for this business');
  const business = profileOf(p);
  // A short-link's own CID beats the one Places reports, should they differ.
  if (!business.cid && found.link?.cid) business.cid = found.link.cid;
  return { business, how: found.how };
}

async function keywordsFor(input: ResearchInput, b: BusinessProfile, deps: ResearchDeps, warnings: string[]) {
  if (input.keywords?.length) return cleanKeywords(input.keywords);
  if (deps.pickKeywords) {
    try {
      const picked = cleanKeywords(
        await deps.pickKeywords({
          name: b.name,
          category: b.category,
          types: b.types,
          area: b.area,
          businessType: input.businessType ?? null,
        }),
      );
      if (picked.length) return picked;
    } catch (err) {
      warnings.push(`Keyword picking failed, used the category: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const fb = fallbackKeywords(b.category, input.businessType ?? null);
  if (!fb.length) warnings.push('The Google category is too general to search, and no keywords were given.');
  return fb;
}

const selfOf = (b: BusinessProfile): SelfIds => ({ placeId: b.placeId, cid: b.cid, name: b.name, lat: b.lat, lng: b.lng });

/** Profile + one Maps search at the business's spot. Live calls (billed). */
export async function quickLook(input: ResearchInput, deps: ResearchDeps): Promise<QuickLook> {
  const r = await quickInner(input, deps);
  return r.result;
}

async function quickInner(input: ResearchInput, deps: ResearchDeps) {
  const now = deps.now ?? Date.now;
  const log = deps.onProgress ?? (() => {});
  const started = now();
  const warnings: string[] = [];

  log('Finding the business on Google…');
  const located = await locate(input, deps, warnings);
  const business = located.business;
  let how = located.how;
  let sure = !how.includes('unverified');

  const keywords = await keywordsFor(input, business, deps, warnings);
  const keyword = keywords[0] ?? null;
  let position: number | null = null;
  let resultsCount = 0;
  let items: MapsSerpItem[] = [];
  if (keyword) {
    log(`Searching Google Maps for "${keyword}" at the business…`);
    items = (await deps.rank.mapsSearch({ keyword, lat: business.lat, lng: business.lng, zoom: ZOOM })).items;
    const organic = items.filter((i) => i.kind === 'organic');
    resultsCount = organic.length;
    const self = findSelf(organic, selfOf(business));
    position = self ? self.rank : null;
    // Google Maps listing the same CID confirms an otherwise unsure match.
    if (!sure && self && business.cid && self.cid === business.cid) {
      sure = true;
      how = `${how}, confirmed by its Google Maps id`;
    }
  }
  const centre = { lat: business.lat, lng: business.lng };
  const top3 = items
    .filter((i) => i.kind === 'organic')
    .slice(0, 3)
    .map((i) => listingOf(i, centre));
  const { gaps, strengths } = assess({ business, keyword, position, resultsCount, top3 });

  const result: QuickLook = {
    depth: 'quick',
    at: new Date(now()).toISOString(),
    input,
    business,
    match: { sure, how },
    keyword,
    position,
    resultsCount,
    top3,
    gaps,
    strengths,
    credits: deps.rank.credits,
    placesUsd: deps.places.tally.estimateUsd(),
    warnings,
    tookMs: now() - started,
  };
  return { result, keywords, centreItems: items };
}

/** Run `fn` over `items`, at most `limit` at once, keeping order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** The quick look plus a rank grid, competitors and a website check. Live calls (billed). */
export async function deepResearch(
  input: ResearchInput,
  deps: ResearchDeps,
  opts: { spacingKm?: number; size?: number } = {},
): Promise<DeepResearch> {
  const now = deps.now ?? Date.now;
  const log = deps.onProgress ?? (() => {});
  const started = now();
  const spacingKm = opts.spacingKm ?? 1.5;
  const size = opts.size ?? 3;

  const { result: quick, keywords, centreItems } = await quickInner(input, deps);
  const b = quick.business;
  const self = selfOf(b);
  const centre = { lat: b.lat, lng: b.lng };
  const listings = new Map<string, Listing>();
  const remember = (items: MapsSerpItem[]) => {
    for (const i of items) if (i.kind === 'organic' && !listings.has(itemKey(i))) listings.set(itemKey(i), listingOf(i, centre));
  };
  remember(centreItems);

  const grids: KeywordGrid[] = [];
  const points = gridPoints(b.lat, b.lng, spacingKm, size);
  const mid = (size - 1) / 2;
  for (const keyword of keywords) {
    log(`Searching "${keyword}" from ${points.length} spots around the business…`);
    const cells = await mapLimit(points, 3, async (pt): Promise<GridCellResult> => {
      // The quick look already searched the first keyword at the centre.
      const reuse = keyword === quick.keyword && pt.row === mid && pt.col === mid;
      const items = reuse
        ? centreItems
        : (await deps.rank.mapsSearch({ keyword, lat: pt.lat, lng: pt.lng, zoom: ZOOM })).items;
      remember(items);
      const organic = items.filter((i) => i.kind === 'organic');
      const me = findSelf(organic, self);
      return {
        ...pt,
        position: me ? me.rank : null,
        top: organic.slice(0, 3).map((i) => ({ name: i.title, key: i === me ? 'self' : itemKey(i) })),
      };
    });
    grids.push({
      keyword,
      cells,
      summary: summarizeGrid(cells.map((c) => ({ ...c, rank: c.position, top: c.top.map((t) => t.key) }))),
    });
  }

  // Competitors: who keeps showing in the top 3 across all spots and keywords.
  const kwOf = new Map<string, Set<string>>();
  const allCells = grids.flatMap((g) =>
    g.cells.map((c) => {
      for (const t of c.top) if (t.key !== 'self') kwOf.set(t.key, (kwOf.get(t.key) ?? new Set()).add(g.keyword));
      return { ...c, rank: c.position, top: c.top.map((t) => t.key) };
    }),
  );
  const competitors = topCompetitors(allCells, 'self', 3).map((c) => ({
    ...(listings.get(c.id) ?? { name: null, cid: null, placeId: null, rating: null, reviews: null, category: null, domain: null, distanceKm: null }),
    cellsInTop3: c.cells,
    keywords: [...(kwOf.get(c.id) ?? [])],
  }));

  let website: WebsiteCheck | null = null;
  const site = normalizeWebsite(input.website ?? '') ?? (b.website ? normalizeWebsite(b.website) : null);
  if (site) {
    log('Checking the website…');
    website = await checkWebsite(site, { phone: b.phone, fetchImpl: deps.fetchImpl, pageSpeedKey: deps.pageSpeedKey });
  }

  const { gaps, strengths } = assess({
    business: b,
    keyword: quick.keyword,
    position: quick.position,
    resultsCount: quick.resultsCount,
    top3: quick.top3,
    website,
  });

  return {
    ...quick,
    depth: 'deep',
    gaps,
    strengths,
    keywords: grids,
    competitors,
    website,
    grid: { spacingKm, size, zoom: ZOOM },
    credits: deps.rank.credits,
    placesUsd: deps.places.tally.estimateUsd(),
    tookMs: now() - started,
  };
}
