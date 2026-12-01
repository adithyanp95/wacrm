// Run one rank grid: one search per grid point, paced like a person, with
// the daily cap and the CAPTCHA cooldown enforced before every search.

import { gridPoints, summarizeGrid, type GridPoint, type GridSummary } from './grid.js';
import { findTarget, type Target } from './match.js';
import type { Listing } from './parse.js';
import { checkGate, loadState, pauseMs, recordBlock, recordSearch, saveState, DAILY_CAP } from './state.js';
import type { Device, SearchResult } from './browser.js';

export interface RunOptions {
  keyword: string;
  lat: number;
  lng: number;
  size: number;
  spacingKm: number;
  zoom: number;
  device: Device;
  target: Target;
  statePath: string;
  dailyCap?: number;
  /** Pause range between searches, seconds. */
  minPauseS?: number;
  maxPauseS?: number;
  log?: (line: string) => void;
}

export type CellStatus = 'ok' | 'blocked' | 'parse_error' | 'skipped';

export interface WorkerCell extends GridPoint {
  status: CellStatus;
  note?: string;
  /** Target's organic rank 1–20, or null when not in the top 20 (or not searched). */
  mapsRank: number | null;
  /** Top 3 organic ids (place id when known, else `cid:<cid>`), best first — same as compare-serper `mapsTop`. */
  mapsTop: string[];
  /** Sponsored listing names. */
  ads: string[];
  listings: Listing[];
  debug?: string[];
  searchedAt?: string;
}

export type RunStatus = 'ok' | 'partial' | 'blocked' | 'cooldown' | 'daily_cap';

export interface WorkerRun {
  keyword: string;
  zoom: number;
  provider: 'rank-worker';
  device: Device;
  status: RunStatus;
  note?: string;
  target: { cid: string | null; name: string | null; placeId: string | null };
  grid: { lat: number; lng: number; size: number; spacingKm: number };
  startedAt: string;
  finishedAt: string;
  durationS: number;
  searches: number;
  summary: GridSummary & { parseErrors: number; blocked: number; skipped: number };
  cells: WorkerCell[];
}

/** Something that can run one Maps search (the real browser, or a fake in tests). */
export interface Searcher {
  search(keyword: string, lat: number, lng: number, zoom: number): Promise<SearchResult>;
}

export function idOf(l: Listing): string {
  return l.placeId ?? (l.cid ? `cid:${l.cid}` : `name:${l.name}`);
}

export function cellFromResult(point: GridPoint, res: SearchResult, target: Target): WorkerCell {
  const organic = res.listings.filter((l) => !l.sponsored);
  const hit = res.status === 'ok' ? findTarget(res.listings, target) : null;
  return {
    ...point,
    status: res.status,
    note: res.note,
    mapsRank: hit?.rank ?? null,
    mapsTop: organic.slice(0, 3).map(idOf),
    ads: res.listings.filter((l) => l.sponsored).map((l) => l.name),
    listings: res.listings,
    debug: res.debug,
    searchedAt: new Date().toISOString(),
  };
}

export async function runGrid(
  opts: RunOptions,
  searcher: Searcher,
  deps: { now?: () => Date; sleep?: (ms: number) => Promise<void>; random?: () => number } = {},
): Promise<WorkerRun> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = opts.log ?? (() => undefined);
  const cap = opts.dailyCap ?? DAILY_CAP;
  const started = now();
  const points = gridPoints(opts.lat, opts.lng, opts.spacingKm, opts.size);
  const cells: WorkerCell[] = [];
  let status: RunStatus = 'ok';
  let note: string | undefined;
  let searches = 0;
  let state = await loadState(opts.statePath, started);

  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const gate = checkGate(state, now(), cap);
    if (!gate.ok) {
      status = searches === 0 ? gate.reason : 'partial';
      note = gate.message;
      log(`Stopping: ${gate.message}`);
      break;
    }
    if (i > 0) {
      const ms = pauseMs(deps.random, opts.minPauseS ?? 15, opts.maxPauseS ?? 45);
      log(`  pausing ${Math.round(ms / 1000)} s`);
      await sleep(ms);
    }
    state = recordSearch(state, now());
    await saveState(opts.statePath, state);
    searches += 1;

    let res: SearchResult;
    try {
      res = await searcher.search(opts.keyword, point.lat, point.lng, opts.zoom);
    } catch (err) {
      res = { status: 'parse_error', url: '', listings: [], note: `error: ${(err as Error).message.split('\n')[0]}` };
    }
    const cell = cellFromResult(point, res, opts.target);
    cells.push(cell);
    log(
      `[${point.row},${point.col}] ${cell.status}` +
        (cell.status === 'ok' ? ` rank=${cell.mapsRank ?? '20+'} organic=${cell.listings.filter((l) => !l.sponsored).length} ads=${cell.ads.length}` : '') +
        (cell.note ? ` (${cell.note})` : ''),
    );

    if (res.status === 'blocked') {
      state = recordBlock(state, now(), res.url, res.note ?? 'blocked');
      await saveState(opts.statePath, state);
      status = 'blocked';
      note = `Google showed a block page (${res.note}); cooldown until ${state.cooldownUntil}`;
      log(`BLOCKED — stopping. ${note}`);
      break;
    }
  }
  // Cells never searched (block, cap) are listed as skipped.
  for (const p of points.slice(cells.length)) {
    cells.push({ ...p, status: 'skipped', mapsRank: null, mapsTop: [], ads: [], listings: [] });
  }

  const finished = now();
  const searched = cells.filter((c) => c.status === 'ok');
  const firstHit = cells.flatMap((c) => c.listings).find((l) => (opts.target.cid ? l.cid === opts.target.cid : false));
  return {
    keyword: opts.keyword,
    zoom: opts.zoom,
    provider: 'rank-worker',
    device: opts.device,
    status: status === 'ok' && cells.some((c) => c.status !== 'ok') ? 'partial' : status,
    note,
    target: { cid: opts.target.cid ?? null, name: opts.target.name ?? null, placeId: firstHit?.placeId ?? null },
    grid: { lat: opts.lat, lng: opts.lng, size: opts.size, spacingKm: opts.spacingKm },
    startedAt: started.toISOString(),
    finishedAt: finished.toISOString(),
    durationS: Math.round((finished.getTime() - started.getTime()) / 1000),
    searches,
    summary: {
      ...summarizeGrid(searched.map((c) => ({ ...c, rank: c.mapsRank, top: c.mapsTop }))),
      parseErrors: cells.filter((c) => c.status === 'parse_error').length,
      blocked: cells.filter((c) => c.status === 'blocked').length,
      skipped: cells.filter((c) => c.status === 'skipped').length,
    },
    cells,
  };
}
