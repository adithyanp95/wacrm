// SEO Researcher: Serper.dev's Google Maps search — a real Google Maps
// search for a map position (`@lat,lng,zoom`). Serper lists only the
// places inside that map view, so the zoom decides how wide the search
// is. It does not mark sponsored listings. Each search costs 3 credits.

import type { MapsSerpItem } from './dataforseo.js';

const MAPS_URL = 'https://google.serper.dev/maps';

export class SerperError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'SerperError';
  }
}

interface RawPlace {
  position?: number;
  title?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  ratingCount?: number;
  type?: string;
  website?: string;
  cid?: string;
  placeId?: string;
}

function domainOf(website: string | undefined): string | null {
  if (!website) return null;
  try {
    return new URL(website).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Serper's places as our items, in Serper's order. */
export function mapSerperPlaces(raw: RawPlace[]): MapsSerpItem[] {
  return raw.map((p, i) => ({
    kind: 'organic',
    rank: i + 1,
    title: p.title ?? null,
    placeId: p.placeId ?? null,
    cid: p.cid ?? null,
    lat: typeof p.latitude === 'number' ? p.latitude : null,
    lng: typeof p.longitude === 'number' ? p.longitude : null,
    rating: p.rating ?? null,
    reviews: p.ratingCount ?? null,
    category: p.type ?? null,
    domain: domainOf(p.website),
  }));
}

/** `@11.32,75.75,13z` */
export function serperLl(lat: number, lng: number, zoom: number): string {
  if (!Number.isInteger(zoom) || zoom < 3 || zoom > 21) throw new Error('Zoom must be a whole number from 3 to 21');
  const fmt = (n: number) => String(Math.round(n * 1e7) / 1e7);
  return `@${fmt(lat)},${fmt(lng)},${zoom}z`;
}

export class SerperClient {
  credits = 0;
  calls = 0;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: { apiKey: string; fetchImpl?: typeof fetch; timeoutMs?: number }) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async mapsSearch(args: {
    keyword: string;
    lat: number;
    lng: number;
    zoom?: number;
    /** Country (default `in`) and language (default `en`). */
    gl?: string;
    hl?: string;
  }): Promise<{ items: MapsSerpItem[]; credits: number }> {
    const res = await this.fetchImpl(MAPS_URL, {
      method: 'POST',
      headers: { 'x-api-key': this.opts.apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        q: args.keyword,
        ll: serperLl(args.lat, args.lng, args.zoom ?? 13),
        gl: args.gl ?? 'in',
        hl: args.hl ?? 'en',
      }),
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 30_000),
    });
    const body = (await res.json().catch(() => null)) as { places?: RawPlace[]; credits?: number; message?: string } | null;
    if (!res.ok || !body) throw new SerperError(`Serper HTTP ${res.status}: ${body?.message ?? 'no response'}`, res.status);
    const credits = typeof body.credits === 'number' ? body.credits : 0;
    this.credits += credits;
    this.calls += 1;
    return { items: mapSerperPlaces(body.places ?? []), credits };
  }
}
