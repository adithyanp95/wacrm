// SEO Researcher: DataForSEO's Google Maps SERP API — a real Google Maps
// search run from an exact GPS point (what a phone at that spot would
// see, ads included). Used to check, and maybe replace, the Places API
// rank grid, which only biases results towards a point.

const LIVE_URL = 'https://api.dataforseo.com/v3/serp/google/maps/live/advanced';
const OK = 20000;

export interface MapsSerpItem {
  /** `organic` = a normal listing, `paid` = a "Sponsored" listing. */
  kind: 'organic' | 'paid';
  /** Position among items of the same kind, 1-based. */
  rank: number;
  title: string | null;
  /** Google place id — the same id the Places API uses. */
  placeId: string | null;
  cid: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  reviews: number | null;
  category: string | null;
  domain: string | null;
}

export interface MapsSerpResult {
  items: MapsSerpItem[];
  /** What DataForSEO billed for this call, in USD. */
  costUsd: number;
}

export class DataForSeoError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
  ) {
    super(message);
    this.name = 'DataForSeoError';
  }
}

interface RawItem {
  type?: string;
  title?: string;
  place_id?: string;
  cid?: string;
  latitude?: number;
  longitude?: number;
  rating?: { value?: number; votes_count?: number } | null;
  category?: string;
  domain?: string;
}

interface RawResponse {
  status_code?: number;
  status_message?: string;
  cost?: number;
  tasks?: {
    status_code?: number;
    status_message?: string;
    cost?: number;
    result?: { items?: RawItem[] | null }[] | null;
  }[];
}

/** Turn DataForSEO's items into ours, ranking organic and paid separately. */
export function mapItems(raw: RawItem[]): MapsSerpItem[] {
  let organic = 0;
  let paid = 0;
  const out: MapsSerpItem[] = [];
  for (const it of raw) {
    const kind = it.type === 'maps_search' ? 'organic' : it.type === 'maps_paid_item' ? 'paid' : null;
    if (!kind) continue;
    out.push({
      kind,
      rank: kind === 'organic' ? ++organic : ++paid,
      title: it.title ?? null,
      placeId: it.place_id ?? null,
      cid: it.cid ?? null,
      lat: typeof it.latitude === 'number' ? it.latitude : null,
      lng: typeof it.longitude === 'number' ? it.longitude : null,
      rating: it.rating?.value ?? null,
      reviews: it.rating?.votes_count ?? null,
      category: it.category ?? null,
      domain: it.domain ?? null,
    });
  }
  return out;
}

/** `10.0159,76.3419,15z` — at most 7 decimals, zoom 3–21. */
export function locationCoordinate(lat: number, lng: number, zoom: number): string {
  if (!Number.isInteger(zoom) || zoom < 3 || zoom > 21) throw new Error('Zoom must be a whole number from 3 to 21');
  const fmt = (n: number) => String(Math.round(n * 1e7) / 1e7);
  return `${fmt(lat)},${fmt(lng)},${zoom}z`;
}

export class DataForSeoClient {
  /** Total billed across calls, in USD. */
  spentUsd = 0;
  calls = 0;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly opts: { login: string; password: string; fetchImpl?: typeof fetch; timeoutMs?: number },
  ) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /** One live Google Maps search from an exact point. */
  async mapsSearch(args: {
    keyword: string;
    lat: number;
    lng: number;
    /** Map zoom the "phone" is at; 15 ≈ a neighbourhood. */
    zoom?: number;
    /** Results to fetch (≤100 is billed as one page). */
    depth?: number;
    device?: 'mobile' | 'desktop';
    languageCode?: string;
  }): Promise<MapsSerpResult> {
    const task = {
      keyword: args.keyword,
      location_coordinate: locationCoordinate(args.lat, args.lng, args.zoom ?? 15),
      language_code: args.languageCode ?? 'en',
      device: args.device ?? 'mobile',
      depth: Math.min(Math.max(args.depth ?? 20, 1), 100),
    };
    const auth = Buffer.from(`${this.opts.login}:${this.opts.password}`).toString('base64');
    const res = await this.fetchImpl(LIVE_URL, {
      method: 'POST',
      headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify([task]),
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 60_000),
    });
    const body = (await res.json().catch(() => null)) as RawResponse | null;
    if (!res.ok || !body) {
      throw new DataForSeoError(`DataForSEO HTTP ${res.status}: ${body?.status_message ?? 'no response'}`, body?.status_code ?? null);
    }
    if (body.status_code !== OK) {
      throw new DataForSeoError(`DataForSEO: ${body.status_message ?? 'error'}`, body.status_code ?? null);
    }
    const t = body.tasks?.[0];
    const cost = t?.cost ?? body.cost ?? 0;
    this.spentUsd = Math.round((this.spentUsd + cost) * 1e6) / 1e6;
    this.calls += 1;
    if (!t || t.status_code !== OK) {
      throw new DataForSeoError(`DataForSEO task: ${t?.status_message ?? 'missing'}`, t?.status_code ?? null);
    }
    return { items: mapItems(t.result?.[0]?.items ?? []), costUsd: cost };
  }
}
