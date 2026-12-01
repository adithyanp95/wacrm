// SEO Researcher, phase 0: compare the Places API rank grid with a real
// Google Maps search (DataForSEO) at the same points, to decide whether
// Places alone is close enough for the reports.

export interface CompareCell {
  row: number;
  col: number;
  lat: number;
  lng: number;
  placesRank: number | null;
  mapsRank: number | null;
  /** Top 3 place ids from each source, best first. */
  placesTop: string[];
  mapsTop: string[];
  /** How many of the top 3 are the same businesses (any order). */
  top3Overlap: number;
  /** Sponsored listings Google Maps showed at this point. */
  ads: string[];
}

export interface CompareSummary {
  cells: number;
  /** Cells where both found the business at the same rank. */
  sameRank: number;
  /** Cells where the ranks differ by at most 1 (both found). */
  withinOne: number;
  /** Cells where only one source found it in the top 20. */
  foundByOneOnly: number;
  /** Mean |placesRank − mapsRank| over cells where both found it. */
  meanRankGap: number | null;
  /** Average top-3 overlap, 0–3. */
  meanTop3Overlap: number;
  /** Cells with at least one ad. */
  cellsWithAds: number;
}

export function overlap(a: string[], b: string[]): number {
  const set = new Set(a);
  return b.filter((id) => set.has(id)).length;
}

export function summarizeComparison(cells: CompareCell[]): CompareSummary {
  const both = cells.filter((c) => c.placesRank !== null && c.mapsRank !== null);
  const gaps = both.map((c) => Math.abs(c.placesRank! - c.mapsRank!));
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    cells: cells.length,
    sameRank: gaps.filter((g) => g === 0).length,
    withinOne: gaps.filter((g) => g <= 1).length,
    foundByOneOnly: cells.filter((c) => (c.placesRank === null) !== (c.mapsRank === null)).length,
    meanRankGap: gaps.length ? round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
    meanTop3Overlap: cells.length ? round(cells.reduce((a, c) => a + c.top3Overlap, 0) / cells.length) : 0,
    cellsWithAds: cells.filter((c) => c.ads.length > 0).length,
  };
}
