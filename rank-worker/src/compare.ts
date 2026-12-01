// Compare a rank-worker grid with a compare-serper-*.json grid for the same
// points. Same definitions as agent/src/seo/compare.ts (same rank, within
// ±1 when both found it, found by one only, top-3 overlap in any order).

export interface SerperCell {
  row: number;
  col: number;
  lat: number;
  lng: number;
  mapsRank: number | null;
  mapsTop: string[];
}

export interface WorkerCellLike extends SerperCell {
  status: string;
}

export interface PairCell {
  row: number;
  col: number;
  lat: number;
  lng: number;
  status: string;
  workerRank: number | null;
  serperRank: number | null;
  workerTop: string[];
  serperTop: string[];
  top3Overlap: number;
}

export interface PairSummary {
  cells: number;
  /** Cells the worker searched successfully (only these are compared). */
  compared: number;
  sameRank: number;
  withinOne: number;
  /** Both say "not in the top 20". */
  bothMissing: number;
  foundByOneOnly: number;
  meanRankGap: number | null;
  meanTop3Overlap: number;
}

export function overlap(a: string[], b: string[]): number {
  const set = new Set(a);
  return b.filter((id) => set.has(id)).length;
}

export function pairCells(worker: WorkerCellLike[], serper: SerperCell[]): PairCell[] {
  return worker.map((w) => {
    const s = serper.find((c) => c.row === w.row && c.col === w.col);
    if (!s) throw new Error(`Serper file has no cell ${w.row},${w.col}`);
    if (Math.abs(s.lat - w.lat) > 1e-5 || Math.abs(s.lng - w.lng) > 1e-5) {
      throw new Error(`Cell ${w.row},${w.col} is at ${w.lat},${w.lng} in the worker run but ${s.lat},${s.lng} in the Serper file — not the same grid`);
    }
    const workerTop = w.mapsTop.slice(0, 3);
    const serperTop = s.mapsTop.slice(0, 3);
    return {
      row: w.row,
      col: w.col,
      lat: w.lat,
      lng: w.lng,
      status: w.status,
      workerRank: w.mapsRank,
      serperRank: s.mapsRank,
      workerTop,
      serperTop,
      top3Overlap: overlap(workerTop, serperTop),
    };
  });
}

export function summarizePairs(cells: PairCell[]): PairSummary {
  const ok = cells.filter((c) => c.status === 'ok');
  const both = ok.filter((c) => c.workerRank !== null && c.serperRank !== null);
  const gaps = both.map((c) => Math.abs(c.workerRank! - c.serperRank!));
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    cells: cells.length,
    compared: ok.length,
    sameRank: gaps.filter((g) => g === 0).length,
    withinOne: gaps.filter((g) => g <= 1).length,
    bothMissing: ok.filter((c) => c.workerRank === null && c.serperRank === null).length,
    foundByOneOnly: ok.filter((c) => (c.workerRank === null) !== (c.serperRank === null)).length,
    meanRankGap: gaps.length ? round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
    meanTop3Overlap: ok.length ? round(ok.reduce((a, c) => a + c.top3Overlap, 0) / ok.length) : 0,
  };
}
