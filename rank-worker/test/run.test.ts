import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGrid, type Searcher } from '../src/run.js';
import { emptyState, loadState, recordSearch, saveState } from '../src/state.js';
import type { SearchResult } from '../src/browser.js';
import { pairCells, summarizePairs } from '../src/compare.js';

const listing = (rank: number, cid: string, placeId: string) => ({
  rank,
  name: `P${cid}`,
  cid,
  placeId,
  href: '',
  rating: null,
  reviews: null,
  sponsored: false,
});

function fakeSearcher(results: SearchResult[]): Searcher & { calls: number } {
  const s = {
    calls: 0,
    async search() {
      return results[s.calls++] ?? results[results.length - 1];
    },
  };
  return s;
}

const tmpState = () => join(mkdtempSync(join(tmpdir(), 'rw-')), 'state.json');

const base = (statePath: string) => ({
  keyword: 'massage spa',
  lat: 11.2682673,
  lng: 75.7786584,
  size: 3,
  spacingKm: 1.5,
  zoom: 13,
  device: 'desktop' as const,
  target: { cid: '42' },
  statePath,
});

const ok: SearchResult = { status: 'ok', url: 'u', listings: [listing(1, '7', 'A'), listing(2, '42', 'T'), listing(3, '8', 'B')] };

describe('runGrid (fake searcher: no browser, no network)', () => {
  it('searches every cell, pauses 15–45 s between searches and records the target rank', async () => {
    const statePath = tmpState();
    const pauses: number[] = [];
    const run = await runGrid(base(statePath), fakeSearcher([ok]), { sleep: async (ms) => void pauses.push(ms) });
    expect(run.status).toBe('ok');
    expect(run.searches).toBe(9);
    expect(run.cells.every((c) => c.mapsRank === 2)).toBe(true);
    expect(run.cells[0].mapsTop).toEqual(['A', 'T', 'B']);
    expect(run.target.placeId).toBe('T');
    expect(pauses.length).toBe(8);
    expect(pauses.every((ms) => ms >= 15_000 && ms <= 45_000)).toBe(true);
    expect((await loadState(statePath, new Date())).searches).toBe(9);
  });

  it('stops at the first block, skips the rest and sets a 6-hour cooldown', async () => {
    const statePath = tmpState();
    const t = new Date('2026-12-01T06:00:00Z');
    const blocked: SearchResult = { status: 'blocked', url: 'https://www.google.com/sorry/index', listings: [], note: 'sorry_page' };
    const searcher = fakeSearcher([ok, blocked, ok]);
    const run = await runGrid(base(statePath), searcher, { sleep: async () => {}, now: () => t });
    expect(run.status).toBe('blocked');
    expect(searcher.calls).toBe(2);
    expect(run.cells.map((c) => c.status)).toEqual(['ok', 'blocked', ...Array(7).fill('skipped')]);
    expect((await loadState(statePath, t)).cooldownUntil).toBe('2026-12-01T12:00:00.000Z');

    // A second run during the cooldown does not search at all.
    const again = fakeSearcher([ok]);
    const run2 = await runGrid(base(statePath), again, { sleep: async () => {}, now: () => t });
    expect(again.calls).toBe(0);
    expect(run2.status).toBe('cooldown');
  });

  it('stops at the daily cap', async () => {
    const statePath = tmpState();
    const now = new Date();
    let s = emptyState(now);
    for (let i = 0; i < 147; i++) s = recordSearch(s, now);
    await saveState(statePath, s);
    const searcher = fakeSearcher([ok]);
    const run = await runGrid(base(statePath), searcher, { sleep: async () => {} });
    expect(searcher.calls).toBe(3);
    expect(run.status).toBe('partial');
    expect(run.summary.skipped).toBe(6);
  });

  it('keeps going past a parse error and a thrown error', async () => {
    let n = 0;
    const searcher: Searcher = {
      async search() {
        n++;
        if (n === 2) return { status: 'parse_error', url: 'u', listings: [], note: 'no results list found' };
        if (n === 3) throw new Error('boom');
        return ok;
      },
    };
    const run = await runGrid(base(tmpState()), searcher, { sleep: async () => {} });
    expect(run.status).toBe('partial');
    expect(run.summary.parseErrors).toBe(2);
    expect(run.summary.found).toBe(7);
  });
});

describe('compare with Serper', () => {
  it('counts same rank, ±1, one-only and top-3 overlap', () => {
    const w = [
      { row: 0, col: 0, lat: 1, lng: 1, status: 'ok', mapsRank: 3, mapsTop: ['A', 'B', 'C'] },
      { row: 0, col: 1, lat: 1, lng: 2, status: 'ok', mapsRank: 5, mapsTop: ['A', 'X', 'Y'] },
      { row: 0, col: 2, lat: 1, lng: 3, status: 'ok', mapsRank: null, mapsTop: ['B'] },
      { row: 1, col: 0, lat: 2, lng: 1, status: 'parse_error', mapsRank: null, mapsTop: [] },
    ];
    const s = [
      { row: 0, col: 0, lat: 1, lng: 1, mapsRank: 3, mapsTop: ['C', 'B', 'A'] },
      { row: 0, col: 1, lat: 1, lng: 2, mapsRank: 6, mapsTop: ['A', 'B', 'C'] },
      { row: 0, col: 2, lat: 1, lng: 3, mapsRank: 9, mapsTop: ['B', 'C', 'D'] },
      { row: 1, col: 0, lat: 2, lng: 1, mapsRank: 4, mapsTop: [] },
    ];
    expect(summarizePairs(pairCells(w, s))).toEqual({
      cells: 4,
      compared: 3,
      sameRank: 1,
      withinOne: 2,
      bothMissing: 0,
      foundByOneOnly: 1,
      meanRankGap: 0.5,
      meanTop3Overlap: 1.7,
    });
  });

  it('refuses grids at different points', () => {
    expect(() =>
      pairCells(
        [{ row: 0, col: 0, lat: 1, lng: 1, status: 'ok', mapsRank: 1, mapsTop: [] }],
        [{ row: 0, col: 0, lat: 1.1, lng: 1, mapsRank: 1, mapsTop: [] }],
      ),
    ).toThrow(/not the same grid/);
  });
});
