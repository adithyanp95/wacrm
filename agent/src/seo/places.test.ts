import { describe, expect, it, vi } from 'vitest';
import { CostTally, PlacesClient, PlacesError, tierFor } from './places.js';

describe('tierFor', () => {
  it('bills at the highest field tier', () => {
    expect(tierFor('search', ['places.id'])).toBe('ids');
    expect(tierFor('search', ['places.id', 'places.displayName'])).toBe('pro');
    expect(tierFor('details', ['id', 'location'])).toBe('essentials');
    expect(tierFor('details', ['id', 'rating'])).toBe('enterprise');
    expect(tierFor('details', ['displayName', 'reviews'])).toBe('atmosphere');
  });

  it('bills essentials fields as Pro in Text Search', () => {
    expect(tierFor('search', ['places.location'])).toBe('pro');
  });

  it('treats unknown fields as the dearest tier', () => {
    expect(tierFor('details', ['someNewField'])).toBe('atmosphere');
  });
});

describe('CostTally', () => {
  it('counts calls per SKU and estimates cost', () => {
    const t = new CostTally();
    t.add('search', 'ids');
    t.add('search', 'ids');
    t.add('details', 'enterprise');
    expect(t.calls).toEqual({ 'search:ids': 2, 'details:enterprise': 1 });
    expect(t.estimateUsd()).toBe(0.02);
  });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('PlacesClient', () => {
  it('sends a Text Search with field mask and location bias', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ places: [{ id: 'a' }, { id: 'b' }] }));
    const client = new PlacesClient({ apiKey: 'k', fetchImpl });
    const out = await client.search({ textQuery: 'dentist', fields: ['id'], near: { lat: 10, lng: 76, radiusM: 900 } });
    expect(out.map((p) => p.id)).toEqual(['a', 'b']);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(init.headers).toMatchObject({ 'x-goog-api-key': 'k', 'x-goog-fieldmask': 'places.id' });
    expect(JSON.parse(init.body)).toEqual({
      textQuery: 'dentist',
      pageSize: 20,
      languageCode: 'en',
      regionCode: 'IN',
      locationBias: { circle: { center: { latitude: 10, longitude: 76 }, radius: 900 } },
    });
    expect(client.tally.calls).toEqual({ 'search:ids': 1 });
  });

  it('returns [] when Google finds nothing', async () => {
    const client = new PlacesClient({ apiKey: 'k', fetchImpl: vi.fn().mockResolvedValue(json({})) });
    await expect(client.search({ textQuery: 'x', fields: ['id'] })).resolves.toEqual([]);
  });

  it('fetches details and counts the SKU', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ id: 'ChIJx', rating: 4.5 }));
    const client = new PlacesClient({ apiKey: 'k', fetchImpl });
    await expect(client.details('ChIJx', ['id', 'rating'])).resolves.toMatchObject({ rating: 4.5 });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://places.googleapis.com/v1/places/ChIJx?languageCode=en&regionCode=IN');
    expect(client.tally.calls).toEqual({ 'details:enterprise': 1 });
  });

  it('refuses odd place ids without calling Google', async () => {
    const fetchImpl = vi.fn();
    const client = new PlacesClient({ apiKey: 'k', fetchImpl });
    await expect(client.details('../x', ['id'])).rejects.toBeInstanceOf(PlacesError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('surfaces Google error messages and does not count failed calls', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ error: { message: 'API key not valid' } }, 400));
    const client = new PlacesClient({ apiKey: 'bad', fetchImpl });
    await expect(client.search({ textQuery: 'x', fields: ['id'] })).rejects.toThrow(/API key not valid/);
    expect(client.tally.calls).toEqual({});
  });
});
