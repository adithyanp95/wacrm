import { describe, expect, it } from 'vitest';
import { distanceKm, gridPoints, rankOf, summarizeGrid, topCompetitors, type GridCell } from './grid.js';

describe('gridPoints', () => {
  it('centres a 3×3 grid on the business, north row first', () => {
    const pts = gridPoints(10, 76, 1.5);
    expect(pts).toHaveLength(9);
    expect(pts[4]).toEqual({ row: 1, col: 1, lat: 10, lng: 76 });
    expect(pts[0].lat).toBeGreaterThan(10);
    expect(pts[0].lng).toBeLessThan(76);
    expect(pts[8].lat).toBeLessThan(10);
  });

  it('spaces points the requested distance apart', () => {
    const pts = gridPoints(10, 76, 2);
    expect(distanceKm(pts[4], pts[5])).toBeCloseTo(2, 1);
    expect(distanceKm(pts[4], pts[1])).toBeCloseTo(2, 1);
  });

  it('rejects bad sizes and spacing', () => {
    expect(() => gridPoints(10, 76, 1, 4)).toThrow();
    expect(() => gridPoints(10, 76, 0)).toThrow();
    expect(() => gridPoints(10, 76, 50)).toThrow();
  });
});

describe('ranks', () => {
  it('rankOf is 1-based or null', () => {
    expect(rankOf(['a', 'b', 'c'], 'b')).toBe(2);
    expect(rankOf(['a'], 'z')).toBeNull();
  });

  const cell = (rank: number | null, top: string[]): GridCell => ({ row: 0, col: 0, lat: 0, lng: 0, rank, top });

  it('summarizes the grid', () => {
    expect(summarizeGrid([cell(1, []), cell(5, []), cell(null, [])])).toEqual({
      found: 2,
      inTop3: 1,
      averageRank: 3,
      total: 3,
    });
    expect(summarizeGrid([cell(null, [])]).averageRank).toBeNull();
  });

  it('scores competitors by how often and how high they appear', () => {
    const cells = [cell(2, ['x', 'me', 'y']), cell(null, ['x', 'y', 'z']), cell(1, ['me', 'y', 'z'])];
    expect(topCompetitors(cells, 'me', 2)).toEqual([
      { id: 'x', score: 6, cells: 2 },
      { id: 'y', score: 5, cells: 3 },
    ]);
  });
});
