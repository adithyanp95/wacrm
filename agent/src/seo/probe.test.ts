import { describe, expect, it, vi } from 'vitest';
import { PlacesClient } from './places.js';
import { defaultKeywords, runProbe } from './probe.js';
import { renderProbeHtml } from './probe-html.js';

const SELF = 'ChIJself';
const LINK =
  'https://www.google.com/maps/place/Smile+Dental/@10.01,76.34,17z/data=!4m6!3m5!1s0x0:0xff!8m2!3d10.0161!4d76.3425';

const DETAILS: Record<string, unknown> = {
  [SELF]: {
    id: SELF,
    displayName: { text: 'Smile <Dental>' },
    primaryTypeDisplayName: { text: 'Dentist' },
    addressComponents: [{ longText: 'Kakkanad', shortText: 'Kakkanad', types: ['sublocality_level_1', 'sublocality'] }],
    location: { latitude: 10.0161, longitude: 76.3425 },
    rating: 4.2,
    userRatingCount: 12,
    photos: [{}, {}],
    reviews: [{ rating: 5, relativePublishTimeDescription: 'a week ago', text: { text: 'Great' } }],
    googleMapsUri: 'https://maps.google.com/?cid=255',
  },
  ChIJa: { id: 'ChIJa', displayName: { text: 'Alpha Dental' }, rating: 4.8, userRatingCount: 180, location: { latitude: 10.02, longitude: 76.34 } },
  ChIJb: { id: 'ChIJb', displayName: { text: 'Beta Clinic' }, rating: 4.5, userRatingCount: 60 },
};

function fakeGoogle() {
  return vi.fn(async (url: string, init: RequestInit) => {
    const mask = (init.headers as Record<string, string>)['x-goog-fieldmask'];
    if (url.endsWith('places:searchText')) {
      // The find step asks for names; grid searches ask for ids only.
      if (mask !== 'places.id') {
        return Response.json({
          places: [
            { id: 'ChIJother', googleMapsUri: 'https://maps.google.com/?cid=1' },
            { id: SELF, googleMapsUri: 'https://maps.google.com/?cid=255' },
          ],
        });
      }
      return Response.json({ places: [{ id: 'ChIJa' }, { id: SELF }, { id: 'ChIJb' }] });
    }
    const id = /places\/([^?]+)/.exec(url)![1];
    return Response.json(DETAILS[id] ?? { id });
  });
}

describe('runProbe', () => {
  it('finds the place by cid, runs the grid and ranks competitors', async () => {
    const fetchImpl = fakeGoogle();
    const client = new PlacesClient({ apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch });
    const r = await runProbe({ mapsLink: LINK, keywords: ['dentist'] }, client);

    expect(r.matchedBy).toBe('cid match');
    expect(r.place).toMatchObject({ id: SELF, rating: 4.2, reviews: 12, photos: 2, area: 'Kakkanad' });
    expect(r.keywords[0].summary).toEqual({ found: 9, inTop3: 9, averageRank: 2, total: 9 });
    expect(r.keywords[0].cells[0].top.map((t) => t.name)).toEqual(['Alpha Dental', 'Smile <Dental>', 'Beta Clinic']);
    expect(r.competitors.map((c) => c.name)).toEqual(['Alpha Dental', 'Beta Clinic']);
    expect(r.cost.calls['search:ids']).toBe(9);
    expect(r.warnings).toEqual([]);

    const html = renderProbeHtml(r);
    expect(html).toContain('Smile &lt;Dental&gt;');
    expect(html).not.toContain('Smile <Dental>');
  });

  it('builds default keywords from the category and area', () => {
    expect(defaultKeywords(DETAILS[SELF] as never)).toEqual(['dentist', 'dentist in Kakkanad']);
    expect(defaultKeywords({ id: 'x' })).toEqual([]);
  });

  it('refuses a link that is not Google Maps', async () => {
    const client = new PlacesClient({ apiKey: 'k', fetchImpl: vi.fn() });
    await expect(runProbe({ mapsLink: 'https://example.com' }, client)).rejects.toThrow(/Google Maps link/);
  });
});
