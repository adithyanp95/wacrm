// SEO Researcher, phase 0: the Places probe. Given a Maps link or a
// website, find the business, read its profile, run a rank grid for a
// few keywords and list the competitors that beat it — so we can see
// what the Places API really gives before building the full researcher.

import {
  cidFromMapsUri,
  isMapsLink,
  normalizeWebsite,
  parseMapsUrl,
  resolveMapsLink,
  siteHost,
  type MapsLinkInfo,
} from './links.js';
import { distanceKm, gridPoints, rankOf, summarizeGrid, topCompetitors, type GridCell, type GridSummary } from './grid.js';
import type { Place, PlacesClient } from './places.js';

export interface ProbeInput {
  /** A Google Maps / Business Profile link (short or long). */
  mapsLink?: string;
  /** The business website. */
  website?: string;
  /** Business name, to help find a website's profile. */
  name?: string;
  /** Keywords to rank-check (default: two built from the category and area). */
  keywords?: string[];
  gridKm?: number;
  gridSize?: number;
  /** Radius of each grid search's location bias (default 1000 m). */
  radiusM?: number;
}

export interface ProbeCompetitor {
  id: string;
  name: string | null;
  category: string | null;
  rating: number | null;
  reviews: number | null;
  photos: number | null;
  website: string | null;
  mapsUri: string | null;
  distanceKm: number | null;
  /** Keywords where it is a top competitor. */
  keywords: string[];
}

export interface ProbeKeyword {
  keyword: string;
  cells: (Omit<GridCell, 'top'> & { top: { id: string; name: string | null }[] })[];
  summary: GridSummary;
}

export interface ProbeResult {
  input: ProbeInput;
  resolvedMapsUrl: string | null;
  link: MapsLinkInfo | null;
  /** How the place was picked, e.g. `place id in link`, `cid match`. */
  matchedBy: string;
  place: {
    id: string;
    name: string | null;
    category: string | null;
    types: string[];
    address: string | null;
    area: string | null;
    lat: number;
    lng: number;
    rating: number | null;
    reviews: number | null;
    /** Places returns at most 10 photo references, so 10 means "10 or more". */
    photos: number;
    website: string | null;
    phone: string | null;
    hours: string[];
    status: string | null;
    description: string | null;
    mapsUri: string | null;
    /** Up to 5 reviews Google picks (no author names kept). */
    latestReviews: { rating: number | null; when: string | null; text: string }[];
  };
  grid: { spacingKm: number; size: number; radiusM: number };
  keywords: ProbeKeyword[];
  competitors: ProbeCompetitor[];
  cost: { calls: Record<string, number>; estimateUsd: number };
  warnings: string[];
  tookMs: number;
}

const FIND_FIELDS = ['id', 'displayName', 'googleMapsUri', 'location', 'formattedAddress'];
const FIND_BY_SITE_FIELDS = [...FIND_FIELDS, 'websiteUri'];
export const DETAIL_FIELDS = [
  'id',
  'displayName',
  'primaryType',
  'primaryTypeDisplayName',
  'types',
  'formattedAddress',
  'addressComponents',
  'location',
  'rating',
  'userRatingCount',
  'websiteUri',
  'nationalPhoneNumber',
  'regularOpeningHours',
  'businessStatus',
  'photos',
  'reviews',
  'editorialSummary',
  'googleMapsUri',
];
const COMPETITOR_FIELDS = [
  'id',
  'displayName',
  'primaryTypeDisplayName',
  'location',
  'rating',
  'userRatingCount',
  'websiteUri',
  'googleMapsUri',
  'photos',
];
const NAME_FIELDS = ['id', 'displayName'];
/** How many of each cell's results count as "the map pack" for competitors. */
const PACK = 3;

export function areaOf(place: Place): string | null {
  const parts = place.addressComponents ?? [];
  for (const type of ['sublocality_level_1', 'sublocality', 'locality', 'administrative_area_level_3']) {
    // Google leaves `types` out on some address parts.
    const hit = parts.find((p) => (p.types ?? []).includes(type));
    // Skip junk like "P.O" that some Kerala addresses carry.
    if (hit?.longText && hit.longText.replace(/[^A-Za-z]/g, '').length >= 3) {
      return hit.longText;
    }
  }
  return null;
}

/** Default keywords: the category alone and the category in the area. */
export function defaultKeywords(place: Place): string[] {
  const type = place.primaryTypeDisplayName?.text?.toLowerCase() ?? place.primaryType?.replace(/_/g, ' ') ?? null;
  if (!type) return [];
  const area = areaOf(place);
  return area ? [type, `${type} in ${area}`] : [type];
}

function pick(places: Place[], link: MapsLinkInfo): { place: Place; how: string } | null {
  if (!places.length) return null;
  if (link.cid) {
    const byCid = places.find((p) => cidFromMapsUri(p.googleMapsUri) === link.cid);
    if (byCid) return { place: byCid, how: 'cid match' };
  }
  if (link.exactPin && link.lat !== null && link.lng !== null) {
    const pin = { lat: link.lat, lng: link.lng };
    const near = places
      .filter((p) => p.location)
      .map((p) => ({ p, d: distanceKm(pin, { lat: p.location!.latitude, lng: p.location!.longitude }) }))
      .sort((a, b) => a.d - b.d)[0];
    if (near && near.d <= 0.3) return { place: near.p, how: `nearest to the pin (${Math.round(near.d * 1000)} m)` };
  }
  return { place: places[0], how: 'first search result (unverified)' };
}

/** Run `fn` over `items` with at most `limit` running at once, keeping order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function findPlace(
  input: ProbeInput,
  client: PlacesClient,
  fetchImpl: typeof fetch | undefined,
  warnings: string[],
): Promise<{ placeId: string; how: string; resolved: string | null; link: MapsLinkInfo | null }> {
  if (input.mapsLink) {
    if (!isMapsLink(input.mapsLink)) throw new Error('That does not look like a Google Maps link');
    const resolved = await resolveMapsLink(input.mapsLink, { fetchImpl });
    const link = parseMapsUrl(resolved);
    if (link.placeId) return { placeId: link.placeId, how: 'place id in link', resolved, link };
    const name = link.name ?? input.name;
    if (!name) {
      throw new Error('The Maps link has no business name in it. Share the link from the business page, or pass --name.');
    }
    const near =
      link.lat !== null && link.lng !== null
        ? { lat: link.lat, lng: link.lng, radiusM: link.exactPin ? 500 : 5000 }
        : undefined;
    const found = pick(await client.search({ textQuery: name, fields: FIND_FIELDS, near, pageSize: 5 }), link);
    if (!found) throw new Error(`No Google Maps place found for "${name}"`);
    if (found.how.includes('unverified')) {
      warnings.push(
        near
          ? 'Could not confirm the place from the link; check the name and address below.'
          : 'The link has only a name (no map pin), so the first Google result was used; check the name and address below.',
      );
    }
    return { placeId: found.place.id, how: found.how, resolved, link };
  }

  if (input.website) {
    const site = normalizeWebsite(input.website);
    const host = siteHost(site);
    if (!site || !host) throw new Error('That does not look like a website address');
    const query = input.name ?? host.split('.')[0];
    const results = await client.search({ textQuery: query, fields: FIND_BY_SITE_FIELDS, pageSize: 10 });
    const bySite = results.find((p) => siteHost(p.websiteUri) === host);
    if (bySite) return { placeId: bySite.id, how: 'website match', resolved: null, link: null };
    if (!results.length) throw new Error(`No Google Maps place found for "${query}"`);
    warnings.push(
      `No profile links to ${host}; using the first result for "${query}". The business may have no profile, or its profile has no website.`,
    );
    return { placeId: results[0].id, how: 'first search result (unverified)', resolved: null, link: null };
  }

  throw new Error('Give a Maps link or a website');
}

/** Run the whole probe. Makes live Places API calls (billed). */
export async function runProbe(
  input: ProbeInput,
  client: PlacesClient,
  opts: { fetchImpl?: typeof fetch; now?: () => number; onProgress?: (msg: string) => void } = {},
): Promise<ProbeResult> {
  const now = opts.now ?? Date.now;
  const log = opts.onProgress ?? (() => {});
  const started = now();
  const warnings: string[] = [];
  const spacingKm = input.gridKm ?? 1.5;
  const size = input.gridSize ?? 3;
  const radiusM = input.radiusM ?? 1000;

  log('Finding the business…');
  const found = await findPlace(input, client, opts.fetchImpl, warnings);

  log('Reading its profile…');
  const p = await client.details(found.placeId, DETAIL_FIELDS);
  if (!p.location) throw new Error('Google returned no location for this place');
  const centre = { lat: p.location.latitude, lng: p.location.longitude };
  if (input.website && p.websiteUri && siteHost(p.websiteUri) !== siteHost(input.website)) {
    warnings.push(`The profile's website (${p.websiteUri}) differs from the one given (${input.website}).`);
  }

  const keywords = (input.keywords?.length ? input.keywords : defaultKeywords(p)).slice(0, 5);
  if (!keywords.length) warnings.push('No category on the profile and no keywords given, so no rank grid was run.');

  const points = gridPoints(centre.lat, centre.lng, spacingKm, size);
  const grids: { keyword: string; cells: GridCell[] }[] = [];
  for (const keyword of keywords) {
    log(`Rank grid for "${keyword}" (${points.length} searches)…`);
    const cells = await mapLimit(points, 4, async (pt) => {
      const results = await client.search({
        textQuery: keyword,
        fields: ['id'],
        near: { lat: pt.lat, lng: pt.lng, radiusM },
      });
      const ids = results.map((r) => r.id);
      return { ...pt, rank: rankOf(ids, p.id), top: ids.slice(0, PACK) };
    });
    grids.push({ keyword, cells });
  }

  // Competitors: the best of each keyword, merged; full details for them.
  const compKeywords = new Map<string, string[]>();
  for (const g of grids) {
    for (const c of topCompetitors(g.cells, p.id, 3)) {
      compKeywords.set(c.id, [...(compKeywords.get(c.id) ?? []), g.keyword]);
    }
  }
  const compIds = [...compKeywords.keys()].slice(0, 5);
  log(`Reading ${compIds.length} competitors…`);
  const compPlaces = await mapLimit(compIds, 4, (id) => client.details(id, COMPETITOR_FIELDS));
  const names = new Map<string, string | null>([[p.id, p.displayName?.text ?? null]]);
  for (const c of compPlaces) names.set(c.id, c.displayName?.text ?? null);

  // Names for the rest of the map-pack places, so cells can be checked by eye.
  const unnamed = [...new Set(grids.flatMap((g) => g.cells.flatMap((c) => c.top)))].filter((id) => !names.has(id));
  if (unnamed.length) {
    log(`Looking up ${unnamed.length} more names…`);
    const named = await mapLimit(unnamed, 4, (id) =>
      client.details(id, NAME_FIELDS).catch(() => ({ id }) as Place),
    );
    for (const n of named) names.set(n.id, n.displayName?.text ?? null);
  }

  const competitors: ProbeCompetitor[] = compPlaces.map((c) => ({
    id: c.id,
    name: c.displayName?.text ?? null,
    category: c.primaryTypeDisplayName?.text ?? null,
    rating: c.rating ?? null,
    reviews: c.userRatingCount ?? null,
    photos: c.photos?.length ?? null,
    website: c.websiteUri ?? null,
    mapsUri: c.googleMapsUri ?? null,
    distanceKm: c.location
      ? Math.round(distanceKm(centre, { lat: c.location.latitude, lng: c.location.longitude }) * 10) / 10
      : null,
    keywords: compKeywords.get(c.id) ?? [],
  }));

  return {
    input,
    resolvedMapsUrl: found.resolved,
    link: found.link,
    matchedBy: found.how,
    place: {
      id: p.id,
      name: p.displayName?.text ?? null,
      category: p.primaryTypeDisplayName?.text ?? p.primaryType ?? null,
      types: p.types ?? [],
      address: p.formattedAddress ?? null,
      area: areaOf(p),
      lat: centre.lat,
      lng: centre.lng,
      rating: p.rating ?? null,
      reviews: p.userRatingCount ?? null,
      photos: p.photos?.length ?? 0,
      website: p.websiteUri ?? null,
      phone: p.nationalPhoneNumber ?? null,
      hours: p.regularOpeningHours?.weekdayDescriptions ?? [],
      status: p.businessStatus ?? null,
      description: p.editorialSummary?.text ?? null,
      mapsUri: p.googleMapsUri ?? null,
      latestReviews: (p.reviews ?? []).map((r) => ({
        rating: r.rating ?? null,
        when: r.relativePublishTimeDescription ?? null,
        text: (r.text?.text ?? '').slice(0, 300),
      })),
    },
    grid: { spacingKm, size, radiusM },
    keywords: grids.map((g) => ({
      keyword: g.keyword,
      cells: g.cells.map((c) => ({ ...c, top: c.top.map((id) => ({ id, name: names.get(id) ?? null })) })),
      summary: summarizeGrid(g.cells),
    })),
    competitors,
    cost: { calls: { ...client.tally.calls }, estimateUsd: client.tally.estimateUsd() },
    warnings,
    tookMs: now() - started,
  };
}
