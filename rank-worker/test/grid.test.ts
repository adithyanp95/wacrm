import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gridPoints } from '../src/grid.js';

describe('gridPoints', () => {
  it('matches the Lavish probe grid point for point (north row first)', () => {
    const pts = gridPoints(11.2682673, 75.7786584, 1.5, 3);
    expect(pts.map((p) => [p.row, p.col, p.lat, p.lng])).toEqual([
      [0, 0, 11.281742, 75.764919],
      [0, 1, 11.281742, 75.778658],
      [0, 2, 11.281742, 75.792398],
      [1, 0, 11.268267, 75.764919],
      [1, 1, 11.268267, 75.778658],
      [1, 2, 11.268267, 75.792398],
      [2, 0, 11.254793, 75.764919],
      [2, 1, 11.254793, 75.778658],
      [2, 2, 11.254793, 75.792398],
    ]);
  });

  it('rejects even sizes and silly spacing', () => {
    expect(() => gridPoints(11, 75, 1.5, 4)).toThrow();
    expect(() => gridPoints(11, 75, 0, 3)).toThrow();
  });

  const agentGrid = new URL('../../agent/src/seo/grid.ts', import.meta.url);
  it.skipIf(!existsSync(agentGrid))('is still a verbatim copy of agent/src/seo/grid.ts', () => {
    const ours = readFileSync(new URL('../src/grid.ts', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/^(\/\/.*\n){2}\n/, '');
    expect(ours).toBe(readFileSync(agentGrid, 'utf8').replace(/\r\n/g, '\n'));
  });
});
