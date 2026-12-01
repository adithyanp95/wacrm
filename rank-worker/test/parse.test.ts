import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { extractRaw, parseRatingLabel, rankListings, type RawListing } from '../src/parse.js';
import { blockReason, isConsentPage, mapsSearchUrl } from '../src/detect.js';

const fixture = (name: string) =>
  parseHTML(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')).document as unknown as ParentNode;

describe('desktop results fixture (captured 2026-12-01, "massage spa", Kozhikode centre)', () => {
  const raw = extractRaw(fixture('desktop-feed.html'));
  const listings = rankListings(raw.listings);

  it('finds the feed and every listing', () => {
    expect(raw.hasFeed).toBe(true);
    expect(raw.listings.length).toBe(7);
  });

  it('marks the two Sponsored listings and keeps them out of the ranking', () => {
    const ads = listings.filter((l) => l.sponsored);
    expect(ads.map((l) => l.name)).toEqual(['Triphala spa', 'Yooma Wellness Spa']);
    expect(ads.every((l) => l.rank === null)).toBe(true);
    const organic = listings.filter((l) => !l.sponsored);
    expect(organic.map((l) => l.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(organic[0].name).toBe('Top Ten Massage Center And Spa');
  });

  it('reads CID, place id, rating and reviews', () => {
    const top = listings.find((l) => l.rank === 1)!;
    expect(top.cid).toBe('6714819399879728729');
    expect(top.placeId).toBe('ChIJPRzioVpbpjsRWZ675KrUL10');
    expect(top.rating).toBe(5);
    expect(top.reviews).toBe(2);
    expect(listings.find((l) => l.rank === 2)).toMatchObject({ name: 'Ayurvitha Wellness SPA', rating: 4.6, reviews: 14 });
    expect(listings.filter((l) => !l.sponsored).every((l) => l.cid && /^\d+$/.test(l.cid))).toBe(true);
  });
});

describe('mobile results fixture', () => {
  it('reads names but has no CIDs (buttons, not place links)', () => {
    const raw = extractRaw(fixture('mobile-articles.html'));
    const listings = rankListings(raw.listings);
    expect(raw.listings.length).toBe(5);
    expect(listings.filter((l) => l.sponsored).map((l) => l.name)).toEqual(['Triphala spa', 'Yooma Wellness Spa']);
    expect(listings.filter((l) => !l.sponsored).every((l) => l.cid === null)).toBe(true);
  });
});

describe('rankListings', () => {
  const href = (cid: number) => `https://www.google.com/maps/place/x/data=!1s0x1:0x${cid.toString(16)}!8m2`;
  const r = (name: string, cid: number, sponsored = false): RawListing => ({ name, href: href(cid), ratingLabel: null, sponsored });

  it('caps at 20 organic and drops organic duplicates', () => {
    const raw = [r('ad', 1, true), r('a', 1), r('a again', 1), ...Array.from({ length: 25 }, (_, i) => r(`p${i}`, 100 + i))];
    const organic = rankListings(raw).filter((l) => !l.sponsored);
    expect(organic.length).toBe(20);
    expect(organic[0]).toMatchObject({ name: 'a', rank: 1, cid: '1' });
    expect(organic[1].name).toBe('p0');
    expect(organic[19].rank).toBe(20);
  });
});

describe('parseRatingLabel', () => {
  it('reads Google aria labels', () => {
    expect(parseRatingLabel('4.6 stars 14 Reviews')).toEqual({ rating: 4.6, reviews: 14 });
    expect(parseRatingLabel('4.2 stars 1,234 Reviews')).toEqual({ rating: 4.2, reviews: 1234 });
    expect(parseRatingLabel(null)).toEqual({ rating: null, reviews: null });
    expect(parseRatingLabel('No reviews')).toEqual({ rating: null, reviews: null });
  });
});

describe('block and consent detection', () => {
  it('spots /sorry/, reCAPTCHA frames and unusual-traffic text', () => {
    expect(blockReason({ url: 'https://www.google.com/sorry/index?continue=x', text: '', frameUrls: [] })).toBe('sorry_page');
    expect(
      blockReason({ url: 'https://www.google.com/maps/search/x', text: '', frameUrls: ['https://www.google.com/recaptcha/api2/anchor?k=1'] }),
    ).toBe('recaptcha_frame');
    expect(
      blockReason({ url: 'https://www.google.com/maps', text: 'Our systems have detected unusual traffic from your computer network.', frameUrls: [] }),
    ).toBe('unusual_traffic_text');
    expect(blockReason({ url: 'https://www.google.com/maps/search/spa', text: 'Results Sponsored Triphala spa', frameUrls: ['about:blank'] })).toBeNull();
  });

  it('spots the consent host', () => {
    expect(isConsentPage('https://consent.google.com/ml?continue=x')).toBe(true);
    expect(isConsentPage('https://www.google.com/maps')).toBe(false);
  });

  it('builds the search URL', () => {
    expect(mapsSearchUrl('massage spa', 11.268267, 75.778658, 13)).toBe(
      'https://www.google.com/maps/search/massage%20spa/@11.268267,75.778658,13z?hl=en&gl=in',
    );
  });
});
