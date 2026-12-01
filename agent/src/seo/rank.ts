// SEO Researcher: where a business shows on real Google Maps. Positions
// and competitors come from a `RankSource` — today Serper (a real Google
// Maps search for a map position); the interface leaves room for another
// source later. The business is matched by CID first (the id Google Maps
// itself uses), then Places id, then the same name close to its pin.

import type { MapsSerpItem } from './dataforseo.js';
import { distanceKm } from './grid.js';

export interface RankSource {
  /** Credits used so far (Serper bills 3 per Maps search). */
  readonly credits: number;
  readonly calls: number;
  mapsSearch(args: { keyword: string; lat: number; lng: number; zoom?: number }): Promise<{ items: MapsSerpItem[] }>;
}

/** What we know about the business, to find it in a results list. */
export interface SelfIds {
  placeId: string | null;
  cid: string | null;
  name: string | null;
  lat: number | null;
  lng: number | null;
}

/** Lower-case letters and digits only, so "Lavish Wellness Spa & Salon" = "lavish wellness spa salon". */
export function normName(name: string | null | undefined): string {
  return (name ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Max distance for a name-only match. */
const NAME_MATCH_KM = 0.3;

/** The business's own listing among organic results, or null. */
export function findSelf(items: MapsSerpItem[], self: SelfIds): MapsSerpItem | null {
  const organic = items.filter((i) => i.kind === 'organic');
  if (self.cid) {
    const hit = organic.find((i) => i.cid === self.cid);
    if (hit) return hit;
  }
  if (self.placeId) {
    const hit = organic.find((i) => i.placeId === self.placeId);
    if (hit) return hit;
  }
  const name = normName(self.name);
  if (!name) return null;
  return (
    organic.find((i) => {
      if (normName(i.title) !== name) return false;
      if (self.lat === null || self.lng === null || i.lat === null || i.lng === null) return true;
      return distanceKm({ lat: self.lat, lng: self.lng }, { lat: i.lat, lng: i.lng }) <= NAME_MATCH_KM;
    }) ?? null
  );
}

/** A stable key for a listing: CID, else Places id, else its name. */
export function itemKey(i: MapsSerpItem): string {
  if (i.cid) return `cid:${i.cid}`;
  if (i.placeId) return `pid:${i.placeId}`;
  return `name:${normName(i.title)}`;
}
