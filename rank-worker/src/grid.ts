// COPIED VERBATIM from agent/src/seo/grid.ts — keep the two in step.
// (test/grid.test.ts fails if they drift apart.)

// SEO Researcher: local rank grid. Google Maps ranks differ street by
// street, so we search the same keyword from a square grid of points
// around the business's pin and record where it shows up at each one.

export interface GridPoint {
  /** 0 = north row, 0 = west column. */
  row: number;
  col: number;
  lat: number;
  lng: number;
}

const KM_PER_DEG_LAT = 111.32;

/**
 * `size`×`size` points centred on (lat, lng), `spacingKm` apart.
 * `size` must be odd so the business sits in the middle cell.
 */
export function gridPoints(lat: number, lng: number, spacingKm: number, size = 3): GridPoint[] {
  if (!Number.isInteger(size) || size < 1 || size % 2 === 0 || size > 9) {
    throw new Error('Grid size must be an odd number from 1 to 9');
  }
  if (!(spacingKm > 0) || spacingKm > 20) throw new Error('Grid spacing must be between 0 and 20 km');
  const half = (size - 1) / 2;
  const dLat = spacingKm / KM_PER_DEG_LAT;
  const dLng = spacingKm / (KM_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180));
  const points: GridPoint[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      points.push({
        row,
        col,
        lat: round6(lat + (half - row) * dLat),
        lng: round6(lng + (col - half) * dLng),
      });
    }
  }
  return points;
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** 1-based position of `placeId` in `ids`, or null when absent. */
export function rankOf(ids: string[], placeId: string): number | null {
  const i = ids.indexOf(placeId);
  return i === -1 ? null : i + 1;
}

/** Straight-line distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface GridCell extends GridPoint {
  /** Business position 1–20, or null when not in the results. */
  rank: number | null;
  /** First few place ids at this point, best first. */
  top: string[];
}

export interface GridSummary {
  /** Cells where the business appears at all. */
  found: number;
  /** Cells in positions 1–3 (the map pack). */
  inTop3: number;
  /** Average rank over cells where it appears (null when none). */
  averageRank: number | null;
  total: number;
}

export function summarizeGrid(cells: GridCell[]): GridSummary {
  const ranks = cells.map((c) => c.rank).filter((r): r is number => r !== null);
  return {
    found: ranks.length,
    inTop3: ranks.filter((r) => r <= 3).length,
    averageRank: ranks.length ? Math.round((ranks.reduce((a, b) => a + b, 0) / ranks.length) * 10) / 10 : null,
    total: cells.length,
  };
}

/**
 * Competitors across the grid: every place in a cell's top list other
 * than the business, scored by how often and how high it appears
 * (3 points for #1, 2 for #2, 1 for #3…). Best first.
 */
export function topCompetitors(cells: GridCell[], selfId: string, limit = 3): { id: string; score: number; cells: number }[] {
  const score = new Map<string, { score: number; cells: number }>();
  for (const cell of cells) {
    cell.top.forEach((id, i) => {
      if (id === selfId) return;
      const s = score.get(id) ?? { score: 0, cells: 0 };
      s.score += Math.max(cell.top.length - i, 1);
      s.cells += 1;
      score.set(id, s);
    });
  }
  return [...score.entries()]
    .map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => b.score - a.score || b.cells - a.cells || a.id.localeCompare(b.id))
    .slice(0, limit);
}
