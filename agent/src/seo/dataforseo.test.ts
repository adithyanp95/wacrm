import { describe, expect, it, vi } from 'vitest';
import { DataForSeoClient, DataForSeoError, locationCoordinate, mapItems } from './dataforseo.js';
import { overlap, summarizeComparison, type CompareCell } from './compare.js';

describe('locationCoordinate', () => {
  it('formats lat,lng,zoom with at most 7 decimals', () => {
    expect(locationCoordinate(10.123456789, 76.1, 15)).toBe('10.1234568,76.1,15z');
  });
  it('rejects bad zoom', () => {
    expect(() => locationCoordinate(1, 1, 2)).toThrow();
    expect(() => locationCoordinate(1, 1, 22)).toThrow();
  });
});

describe('mapItems', () => {
  it('ranks organic and paid listings separately and skips other types', () => {
    const items = mapItems([
      { type: 'maps_paid_item', title: 'Ad Spa' },
      { type: 'maps_search', title: 'A', place_id: 'ChIJa', cid: '1', rating: { value: 4.5, votes_count: 10 } },
      { type: 'something_else', title: 'x' },
      { type: 'maps_search', title: 'B', place_id: 'ChIJb' },
    ]);
    expect(items.map((i) => [i.kind, i.rank, i.title])).toEqual([
      ['paid', 1, 'Ad Spa'],
      ['organic', 1, 'A'],
      ['organic', 2, 'B'],
    ]);
    expect(items[1]).toMatchObject({ placeId: 'ChIJa', cid: '1', rating: 4.5, reviews: 10 });
  });
});

const ok = (items: unknown[], cost = 0.002) =>
  Response.json({ status_code: 20000, status_message: 'Ok.', cost, tasks: [{ status_code: 20000, cost, result: [{ items }] }] });

describe('DataForSeoClient', () => {
  it('sends one live task with basic auth and tracks cost', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok([{ type: 'maps_search', title: 'A', place_id: 'ChIJa' }]));
    const c = new DataForSeoClient({ login: 'me', password: 'pw', fetchImpl });
    const r = await c.mapsSearch({ keyword: 'spa', lat: 11.27, lng: 75.78 });
    expect(r.items).toHaveLength(1);
    expect(c.spentUsd).toBe(0.002);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.dataforseo.com/v3/serp/google/maps/live/advanced');
    expect(init.headers.authorization).toBe(`Basic ${Buffer.from('me:pw').toString('base64')}`);
    expect(JSON.parse(init.body)).toEqual([
      { keyword: 'spa', location_coordinate: '11.27,75.78,15z', language_code: 'en', device: 'mobile', depth: 20 },
    ]);
  });

  it('throws on API-level and task-level errors', async () => {
    const bad = new DataForSeoClient({
      login: 'x',
      password: 'y',
      fetchImpl: vi.fn().mockResolvedValue(Response.json({ status_code: 40100, status_message: 'Not authorized' }, { status: 401 })),
    });
    await expect(bad.mapsSearch({ keyword: 'a', lat: 1, lng: 1 })).rejects.toBeInstanceOf(DataForSeoError);

    const taskErr = new DataForSeoClient({
      login: 'x',
      password: 'y',
      fetchImpl: vi.fn().mockResolvedValue(
        Response.json({ status_code: 20000, tasks: [{ status_code: 40501, status_message: 'Invalid Field', cost: 0 }] }),
      ),
    });
    await expect(taskErr.mapsSearch({ keyword: 'a', lat: 1, lng: 1 })).rejects.toThrow(/Invalid Field/);
  });
});

describe('summarizeComparison', () => {
  const cell = (p: number | null, m: number | null, o: number, ads: string[] = []): CompareCell => ({
    row: 0, col: 0, lat: 0, lng: 0, placesRank: p, mapsRank: m, placesTop: [], mapsTop: [], top3Overlap: o, ads,
  });

  it('counts agreement between the two sources', () => {
    expect(
      summarizeComparison([cell(1, 1, 3), cell(2, 3, 2, ['Ad']), cell(5, 9, 1), cell(null, 4, 0)]),
    ).toEqual({
      cells: 4,
      sameRank: 1,
      withinOne: 2,
      foundByOneOnly: 1,
      meanRankGap: 1.7,
      meanTop3Overlap: 1.5,
      cellsWithAds: 1,
    });
  });

  it('overlap ignores order', () => {
    expect(overlap(['a', 'b', 'c'], ['c', 'a', 'z'])).toBe(2);
  });
});
