import { describe, expect, it, vi } from 'vitest';
import { mapSerperPlaces, SerperClient, SerperError, serperLl } from './serper.js';

describe('serper', () => {
  it('formats the map position', () => {
    expect(serperLl(11.320395812, 75.7574911, 13)).toBe('@11.3203958,75.7574911,13z');
    expect(() => serperLl(1, 1, 30)).toThrow();
  });

  it('maps places in order', () => {
    const items = mapSerperPlaces([
      { title: 'A', placeId: 'ChIJa', cid: '1', rating: 4.9, ratingCount: 153, type: 'Mover', website: 'https://www.a.com/x' },
      { title: 'B' },
    ]);
    expect(items[0]).toEqual({
      kind: 'organic', rank: 1, title: 'A', placeId: 'ChIJa', cid: '1', lat: null, lng: null,
      rating: 4.9, reviews: 153, category: 'Mover', domain: 'a.com',
    });
    expect(items[1]).toMatchObject({ rank: 2, title: 'B', placeId: null, domain: null });
  });

  it('sends the search and counts credits', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ places: [{ title: 'A' }], credits: 3 }));
    const c = new SerperClient({ apiKey: 'k', fetchImpl });
    const r = await c.mapsSearch({ keyword: 'packers and movers', lat: 11.32, lng: 75.75 });
    expect(r.items).toHaveLength(1);
    expect(c.credits).toBe(3);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://google.serper.dev/maps');
    expect(init.headers['x-api-key']).toBe('k');
    expect(JSON.parse(init.body)).toEqual({ q: 'packers and movers', ll: '@11.32,75.75,13z', gl: 'in', hl: 'en' });
  });

  it('throws on HTTP errors', async () => {
    const c = new SerperClient({
      apiKey: 'bad',
      fetchImpl: vi.fn().mockResolvedValue(Response.json({ message: 'Unauthorized.' }, { status: 403 })),
    });
    await expect(c.mapsSearch({ keyword: 'x', lat: 1, lng: 1 })).rejects.toBeInstanceOf(SerperError);
  });
});
