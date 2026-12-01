import { describe, expect, it } from 'vitest';
import { findTarget, normalizeName } from '../src/match.js';
import type { Listing } from '../src/parse.js';

const L = (rank: number | null, name: string, cid: string | null, sponsored = false): Listing => ({
  rank,
  name,
  cid,
  placeId: null,
  href: '',
  rating: null,
  reviews: null,
  sponsored,
});

const list = [
  L(null, 'Lavish Wellness Spa & Salon', '9572544303205532181', true),
  L(1, 'Reva Wellness Spa', '111'),
  L(2, 'Lavish  wellness spa & SALON', '222'),
  L(3, 'Lavish Wellness Spa & Salon', '9572544303205532181'),
];

describe('findTarget', () => {
  it('prefers CID and ignores the sponsored copy', () => {
    expect(findTarget(list, { cid: '9572544303205532181', name: 'whatever' })?.rank).toBe(3);
  });
  it('does not fall back to a name match when a CID was given', () => {
    expect(findTarget(list, { cid: '999', name: 'Reva Wellness Spa' })).toBeNull();
  });
  it('matches by exact (normalised) name without a CID — first organic hit', () => {
    expect(findTarget(list, { name: 'lavish wellness spa & salon' })?.rank).toBe(2);
  });
  it('does not fuzzy-match', () => {
    expect(findTarget(list, { name: 'Lavish Spa' })).toBeNull();
    expect(findTarget(list, {})).toBeNull();
  });
  it('normalises width, case and spaces only', () => {
    expect(normalizeName('  ＬＡＶＩＳＨ   Spa ')).toBe('lavish spa');
  });
});
