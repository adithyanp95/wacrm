import { describe, expect, it, vi } from 'vitest';
import { PlacesClient } from './places.js';
import { assess, cleanKeywords, deepResearch, fallbackKeywords, quickLook, type BusinessProfile } from './research.js';
import { findSelf, normName } from './rank.js';
import { agentBrief, spokenScript, templateReport, unknownNumbers, writeReport } from './findings.js';
import { renderReportPdf, pdfText, positionColour } from './pdf.js';
import type { MapsSerpItem } from './dataforseo.js';

const SELF = 'ChIJself';
const LINK =
  'https://www.google.com/maps/place/Smile+Dental/@10.01,76.34,17z/data=!4m6!3m5!1s0x0:0xff!8m2!3d10.0161!4d76.3425';
const NOW = Date.parse('2026-12-01T00:00:00Z');

const SELF_DETAILS = {
  id: SELF,
  displayName: { text: 'Smile Dental' },
  primaryTypeDisplayName: { text: 'Dentist' },
  types: ['dentist', 'point_of_interest'],
  addressComponents: [{ longText: 'Kakkanad', types: ['sublocality_level_1'] }],
  formattedAddress: 'Kakkanad, Kochi',
  location: { latitude: 10.0161, longitude: 76.3425 },
  rating: 4.2,
  userRatingCount: 12,
  photos: [{}, {}],
  regularOpeningHours: { weekdayDescriptions: ['Mon: 9-5'] },
  businessStatus: 'OPERATIONAL',
  reviews: [{ rating: 5, publishTime: '2026-04-01T00:00:00Z' }],
  googleMapsUri: 'https://maps.google.com/?cid=255',
};

function fakePlaces() {
  const fetchImpl = vi.fn(async (url: string) => {
    if (url.endsWith('places:searchText')) {
      return Response.json({ places: [{ id: SELF, googleMapsUri: 'https://maps.google.com/?cid=255' }] });
    }
    return Response.json(SELF_DETAILS);
  });
  return new PlacesClient({ apiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch });
}

const item = (rank: number, title: string, cid: string, extra: Partial<MapsSerpItem> = {}): MapsSerpItem => ({
  kind: 'organic',
  rank,
  title,
  placeId: null,
  cid,
  lat: 10.02,
  lng: 76.34,
  rating: 4.8,
  reviews: 180,
  category: 'Dentist',
  domain: null,
  ...extra,
});

/** At the business itself: 5th. Elsewhere: not listed. */
function fakeRank() {
  const src = {
    credits: 0,
    calls: 0,
    mapsSearch: vi.fn(async (args: { keyword: string; lat: number; lng: number }) => {
      src.credits += 3;
      src.calls += 1;
      const atShop = Math.abs(args.lat - 10.0161) < 1e-6 && Math.abs(args.lng - 76.3425) < 1e-6;
      const items = [
        item(1, 'Alpha Dental', '1'),
        item(2, 'Beta Clinic', '2', { rating: 4.5, reviews: 60 }),
        item(3, 'Gamma Dental', '3', { rating: 4.9, reviews: 300 }),
        item(4, 'Delta', '4'),
      ];
      if (atShop) items.push(item(5, 'Smile Dental', '255', { rating: 4.2, reviews: 12 }));
      return { items };
    }),
  };
  return src;
}

describe('rank matching', () => {
  it('matches by CID, then place id, then the same name nearby', () => {
    const items = [item(1, 'Other', '9'), item(2, 'Smile Dental', '255'), item(3, 'Smile  dental!', '7', { placeId: 'P' })];
    const self = { placeId: 'P', cid: '255', name: 'Smile Dental', lat: 10.02, lng: 76.34 };
    expect(findSelf(items, self)?.rank).toBe(2);
    expect(findSelf(items, { ...self, cid: null })?.rank).toBe(3);
    expect(findSelf(items, { ...self, cid: null, placeId: null })?.rank).toBe(2);
    // Same name 5 km away is a different shop.
    expect(findSelf([item(1, 'Smile Dental', '8', { lat: 10.07 })], { ...self, cid: null, placeId: null })).toBeNull();
    expect(normName('Lavish Wellness Spa & Salon')).toBe('lavish wellness spa salon');
  });
});

describe('keywords', () => {
  it('skips categories that say nothing and cleans picks', () => {
    expect(fallbackKeywords('Services', 'fridge repair')).toEqual(['fridge repair']);
    expect(fallbackKeywords('Massage spa', null)).toEqual(['massage spa']);
    expect(cleanKeywords(['Massage Spa!', 'massage spa', 7, 'x', 'ayurvedic massage', 'third'])).toEqual([
      'massage spa',
      'ayurvedic massage',
    ]);
  });
});

describe('quickLook', () => {
  it('finds the business, its position at its own spot and the gaps', async () => {
    const rank = fakeRank();
    const r = await quickLook({ mapsLink: LINK }, { places: fakePlaces(), rank, now: () => NOW });
    expect(r.match).toEqual({ sure: true, how: 'cid match' });
    expect(r.keyword).toBe('dentist');
    expect(r.position).toBe(5);
    expect(r.resultsCount).toBe(5);
    expect(r.top3.map((t) => t.name)).toEqual(['Alpha Dental', 'Beta Clinic', 'Gamma Dental']);
    expect(r.gaps.map((g) => g.key)).toEqual(['not_top3', 'fewer_reviews', 'lower_rating', 'no_website', 'few_photos']);
    expect(r.gaps[0].text).toContain('you show 5th');
    expect(r.credits).toBe(3);
    expect(rank.mapsSearch).toHaveBeenCalledTimes(1);
  });

  it('uses the keyword picker, falling back to the category when it fails', async () => {
    const picker = vi.fn().mockRejectedValue(new Error('down'));
    const r = await quickLook({ mapsLink: LINK }, { places: fakePlaces(), rank: fakeRank(), pickKeywords: picker, now: () => NOW });
    expect(r.keyword).toBe('dentist');
    expect(r.warnings[0]).toMatch(/Keyword picking failed/);
  });
});

describe('deepResearch', () => {
  it('runs the grid, reuses the centre search and ranks competitors', async () => {
    const rank = fakeRank();
    const r = await deepResearch(
      { mapsLink: LINK, keywords: ['dentist', 'dental clinic'] },
      { places: fakePlaces(), rank, now: () => NOW },
    );
    // 1 quick-look search + 8 more for keyword 1 + 9 for keyword 2.
    expect(rank.mapsSearch).toHaveBeenCalledTimes(18);
    expect(r.credits).toBe(54);
    expect(r.keywords[0].summary).toEqual({ found: 1, inTop3: 0, averageRank: 5, total: 9 });
    expect(r.keywords[0].cells[4].position).toBe(5);
    expect(r.competitors.map((c) => c.name)).toEqual(['Alpha Dental', 'Beta Clinic', 'Gamma Dental']);
    expect(r.competitors[0]).toMatchObject({ cellsInTop3: 18, keywords: ['dentist', 'dental clinic'] });
    expect(r.website).toBeNull();

    const brief = agentBrief(r);
    expect(brief).toContain('they show around position 5 of 5');
    expect(brief).toContain('in the first 3 at 0, listed at all at 1');
    expect(brief).not.toContain('NOT CONFIRMED');

    const text = templateReport(r);
    expect(text.headline).toBe('Smile Dental shows 5th for "dentist" near you');
    expect(text.nextSteps).toHaveLength(3);

    const pdf = await renderReportPdf(r, text, { brand: 'Cybersenda', now: new Date(NOW) });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('findings', () => {
  const business: BusinessProfile = {
    placeId: 'p', cid: '1', name: 'X', category: 'Spa', types: [], area: null, address: null, lat: 0, lng: 0,
    rating: 4.9, reviews: 400, photos: 10, website: 'https://x.in', phone: null, hoursSet: true, status: 'OPERATIONAL',
    mapsUri: null,
  };

  it('lists strengths when the business leads', () => {
    const r = assess({ business, keyword: 'spa', position: 1, resultsCount: 20, top3: [{ name: 'X', cid: '1', placeId: null, rating: 4.9, reviews: 400, category: null, domain: null, distanceKm: 0 }, { name: 'Y', cid: '2', placeId: null, rating: 4.5, reviews: 90, category: null, domain: null, distanceKm: 1 }] });
    expect(r.gaps).toEqual([]);
    expect(r.strengths).toHaveLength(3);
  });

  it('flags numbers the facts do not contain', () => {
    expect(unknownNumbers('You have 58 reviews and 40% more calls', new Set(['58']))).toEqual(['40']);
    expect(unknownNumbers('The first 3 places', new Set())).toEqual([]);
  });

  it('keeps model wording only when its numbers are real', async () => {
    const r = await quickLook({ mapsLink: LINK }, { places: fakePlaces(), rank: fakeRank(), now: () => NOW });
    const good = vi.fn().mockResolvedValue(
      JSON.stringify({
        headline: 'You show 5th near your clinic',
        findings: ['You have 12 reviews.', 'Gamma Dental has 300.'],
        next_steps: ['Ask for reviews', 'Add photos', 'Add a website'],
        voice_script_ml: 'നമസ്കാരം, ഞങ്ങൾ Google-ൽ നോക്കി.',
      }),
    );
    const ok = await writeReport(r, good);
    expect(ok.writtenBy).toBe('model');
    expect(ok.voiceScript).toContain('Google');

    const made_up = vi.fn().mockResolvedValue(
      JSON.stringify({ headline: 'You lose 70% of customers', findings: ['a', 'b'], next_steps: ['1', '2', '3'], voice_script_ml: 'hello' }),
    );
    const bad = await writeReport(r, made_up);
    expect(bad.writtenBy).toBe('template');
    expect(bad.voiceScript).toBeNull();
  });

  it('spells out digits in the Malayalam voice script', async () => {
    const llm = vi.fn().mockResolvedValue(JSON.stringify({ script: 'നിങ്ങൾ ഒമ്പതാമത് ആണ്' }));
    expect(await spokenScript('നിങ്ങൾ 9th ആണ്', llm)).toBe('നിങ്ങൾ ഒമ്പതാമത് ആണ്');
    expect(await spokenScript('നിങ്ങൾ മുന്നിലാണ്', llm)).toBe('നിങ്ങൾ മുന്നിലാണ്');
    expect(llm).toHaveBeenCalledTimes(1);
    const stillDigits = vi.fn().mockResolvedValue(JSON.stringify({ script: 'നിങ്ങൾ 9 ആണ്' }));
    expect(await spokenScript('നിങ്ങൾ 9th ആണ്', stillDigits)).toBeNull();
    expect(await spokenScript('hello 9', llm)).toBeNull();
    const korean = vi.fn().mockResolvedValue(JSON.stringify({ script: 'reviews, photos, കൂടാതെ hours' }));
    expect(await spokenScript('reviews, photos, 그리고 hours ശരിയാക്കാം', korean)).toBe('reviews, photos, കൂടാതെ hours');
  });

  it('warns the agent when the match is not sure', async () => {
    const r = await quickLook({ mapsLink: LINK }, { places: fakePlaces(), rank: fakeRank(), now: () => NOW });
    expect(agentBrief({ ...r, match: { sure: false, how: 'first search result (unverified)' } })).toMatch(/^NOT CONFIRMED/);
  });
});

describe('pdf helpers', () => {
  it('keeps text Helvetica can draw', () => {
    expect(pdfText('Lavish’s spa — ★ 4.6 മസാജ്')).toBe("Lavish's spa - * 4.6");
    expect([1, 3, 4, 10, 11, null].map(positionColour)).toEqual(['#1a7f37', '#1a7f37', '#bf8700', '#bf8700', '#cf222e', '#cf222e']);
  });
});
