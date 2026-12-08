import { describe, expect, it } from 'vitest';
import { computeShares, splitEqual, splitExact } from '../src/domain/split';

const sum = (shares: Record<string, number>) =>
  Object.values(shares).reduce((a, b) => a + b, 0);

describe('splitEqual', () => {
  it('handles odd amounts: shares always sum exactly to the total', () => {
    const shares = splitEqual(1000, ['a', 'b', 'c']);
    expect(shares).toEqual({ a: 334, b: 333, c: 333 });
    expect(sum(shares)).toBe(1000);
  });

  it('gives a single paisa to the first sorted participant', () => {
    expect(splitEqual(1, ['c', 'a', 'b'])).toEqual({ a: 1, b: 0, c: 0 });
  });

  it('is independent of input order', () => {
    expect(splitEqual(1000, ['c', 'a', 'b'])).toEqual(splitEqual(1000, ['a', 'b', 'c']));
  });

  it('rejects empty participant lists and duplicates', () => {
    expect(() => splitEqual(100, [])).toThrow();
    expect(() => splitEqual(100, ['a', 'a'])).toThrow();
  });
});

describe('subset and fixed upfront splits', () => {
  it('fixed upfront cost is split only among the listed people', () => {
    // Sample scenario: Jaipur hotel, Rs 9,000 = 900000 paise, shared by three.
    const shares = computeShares({
      totalMinor: 900000,
      mode: 'fixed_upfront',
      participantIds: ['aman', 'riya', 'karan'],
    });
    expect(shares).toEqual({ aman: 300000, karan: 300000, riya: 300000 });
  });
});

describe('splitExact', () => {
  it('accepts shares that sum to the total', () => {
    const shares = splitExact(1000, { a: 600, b: 400 }, ['a', 'b']);
    expect(shares).toEqual({ a: 600, b: 400 });
  });

  it('rejects shares that do not sum to the total', () => {
    expect(() => splitExact(1000, { a: 600, b: 300 }, ['a', 'b'])).toThrow(/add up/);
  });

  it('rejects shares for a different set of people', () => {
    expect(() => splitExact(1000, { a: 500, c: 500 }, ['a', 'b'])).toThrow();
  });

  it('rejects negative shares', () => {
    expect(() => splitExact(1000, { a: 1100, b: -100 }, ['a', 'b'])).toThrow();
  });
});
