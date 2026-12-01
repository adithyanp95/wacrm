// SEO Researcher: a small Google Places API (New) client.
//
// Google bills each request at the highest tier of any field in its
// field mask, so every call names exactly the fields it needs and is
// counted under its SKU. The grid searches ask for place ids only,
// which is the free "IDs Only" tier; details are fetched once per place.

const BASE = 'https://places.googleapis.com/v1';

export type CallKind = 'details' | 'search';
export type Tier = 'ids' | 'essentials' | 'pro' | 'enterprise' | 'atmosphere';

// Field → tier, from Google's "Place Data Fields (New)" table. Fields not
// listed here are treated as `atmosphere` (the dearest) so a new field
// is never under-counted.
const FIELD_TIER: Record<string, Tier> = {
  id: 'ids',
  name: 'ids',
  attributions: 'ids',
  photos: 'ids',
  addressComponents: 'essentials',
  adrFormatAddress: 'essentials',
  formattedAddress: 'essentials',
  location: 'essentials',
  plusCode: 'essentials',
  shortFormattedAddress: 'essentials',
  types: 'essentials',
  viewport: 'essentials',
  businessStatus: 'pro',
  displayName: 'pro',
  googleMapsUri: 'pro',
  primaryType: 'pro',
  primaryTypeDisplayName: 'pro',
  pureServiceAreaBusiness: 'pro',
  utcOffsetMinutes: 'pro',
  currentOpeningHours: 'enterprise',
  internationalPhoneNumber: 'enterprise',
  nationalPhoneNumber: 'enterprise',
  priceLevel: 'enterprise',
  rating: 'enterprise',
  regularOpeningHours: 'enterprise',
  userRatingCount: 'enterprise',
  websiteUri: 'enterprise',
  editorialSummary: 'atmosphere',
  reviews: 'atmosphere',
};

const ORDER: Tier[] = ['ids', 'essentials', 'pro', 'enterprise', 'atmosphere'];

/** Text Search has no Essentials tier: those fields bill as Pro. */
export function tierFor(kind: CallKind, fields: string[]): Tier {
  let top = 0;
  for (const f of fields) {
    const tier = FIELD_TIER[f.replace(/^places\./, '').split('.')[0]] ?? 'atmosphere';
    top = Math.max(top, ORDER.indexOf(tier));
  }
  const tier = ORDER[top];
  return kind === 'search' && tier === 'essentials' ? 'pro' : tier;
}

// List prices in USD per 1,000 calls (first volume band), as published
// for Places API (New) in 2025. Estimates only: Google also gives a free
// monthly allowance per SKU, so real bills start lower. Check the Cloud
// console before budgeting.
const USD_PER_1000: Record<CallKind, Record<Tier, number>> = {
  details: { ids: 0, essentials: 5, pro: 17, enterprise: 20, atmosphere: 25 },
  search: { ids: 0, essentials: 32, pro: 32, enterprise: 35, atmosphere: 40 },
};

/** Calls made, per SKU, and their estimated list cost. */
export class CostTally {
  readonly calls: Record<string, number> = {};

  add(kind: CallKind, tier: Tier): void {
    const sku = `${kind}:${tier}`;
    this.calls[sku] = (this.calls[sku] ?? 0) + 1;
  }

  estimateUsd(): number {
    let total = 0;
    for (const [sku, n] of Object.entries(this.calls)) {
      const [kind, tier] = sku.split(':') as [CallKind, Tier];
      total += (USD_PER_1000[kind][tier] / 1000) * n;
    }
    return Math.round(total * 10_000) / 10_000;
  }
}

/** The parts of a Place (New) the researcher reads. */
export interface Place {
  id: string;
  displayName?: { text: string };
  primaryType?: string;
  primaryTypeDisplayName?: { text: string };
  types?: string[];
  formattedAddress?: string;
  addressComponents?: { longText?: string; shortText?: string; types?: string[] }[];
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  websiteUri?: string;
  nationalPhoneNumber?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  businessStatus?: string;
  photos?: unknown[];
  reviews?: {
    rating?: number;
    relativePublishTimeDescription?: string;
    publishTime?: string;
    text?: { text: string };
  }[];
  editorialSummary?: { text: string };
  googleMapsUri?: string;
}

export interface PlacesClientOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  tally?: CostTally;
  /** Results language (default `en`) and region bias (default `IN`). */
  languageCode?: string;
  regionCode?: string;
}

export class PlacesError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'PlacesError';
  }
}

export interface SearchArgs {
  textQuery: string;
  fields: string[];
  /** Bias results around this point (a bias, not a hard limit). */
  near?: { lat: number; lng: number; radiusM: number };
  /** 1–20 (default 20). */
  pageSize?: number;
}

export class PlacesClient {
  readonly tally: CostTally;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: PlacesClientOptions) {
    this.tally = opts.tally ?? new CostTally();
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private async call<T>(kind: CallKind, fields: string[], url: string, init: RequestInit): Promise<T> {
    const res = await this.fetchImpl(url, {
      ...init,
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': this.opts.apiKey,
        'x-goog-fieldmask': fields.join(','),
      },
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 15_000),
    });
    // Google bills a request it answered, even an empty one.
    if (res.ok) this.tally.add(kind, tierFor(kind, fields));
    const body = (await res.json().catch(() => null)) as
      | (T & { error?: { message?: string; status?: string } })
      | null;
    if (!res.ok) {
      const msg = body?.error?.message ?? `HTTP ${res.status}`;
      throw new PlacesError(`Places API ${kind} failed: ${msg}`, res.status);
    }
    return body as T;
  }

  /** Text Search (New). Results come in Google's own order. */
  async search(args: SearchArgs): Promise<Place[]> {
    const fields = args.fields.map((f) => (f.startsWith('places.') ? f : `places.${f}`));
    const body: Record<string, unknown> = {
      textQuery: args.textQuery,
      pageSize: Math.min(Math.max(args.pageSize ?? 20, 1), 20),
      languageCode: this.opts.languageCode ?? 'en',
      regionCode: this.opts.regionCode ?? 'IN',
    };
    if (args.near) {
      body.locationBias = {
        circle: {
          center: { latitude: args.near.lat, longitude: args.near.lng },
          radius: Math.min(Math.max(args.near.radiusM, 1), 50_000),
        },
      };
    }
    const out = await this.call<{ places?: Place[] }>('search', fields, `${BASE}/places:searchText`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return out.places ?? [];
  }

  /** Place Details (New) for one place id. */
  async details(placeId: string, fields: string[]): Promise<Place> {
    if (!/^[A-Za-z0-9_-]+$/.test(placeId)) throw new PlacesError('Invalid place id', 400);
    const lang = encodeURIComponent(this.opts.languageCode ?? 'en');
    const region = encodeURIComponent(this.opts.regionCode ?? 'IN');
    return this.call<Place>(
      'details',
      fields,
      `${BASE}/places/${placeId}?languageCode=${lang}&regionCode=${region}`,
      { method: 'GET' },
    );
  }
}
