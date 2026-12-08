import { describe, expect, it } from 'vitest';
import { formatMinor, parseMoneyToMinor, sumMinor } from '../src/domain/money';

describe('parseMoneyToMinor', () => {
  it('parses whole and fractional amounts into paise without float error', () => {
    expect(parseMoneyToMinor('2400')).toBe(240000);
    expect(parseMoneyToMinor('2400.5')).toBe(240050);
    expect(parseMoneyToMinor('12.34')).toBe(1234);
    expect(parseMoneyToMinor(' 0.10 ')).toBe(10);
  });

  it('rejects too many decimals, negatives, and garbage', () => {
    expect(() => parseMoneyToMinor('1.234')).toThrow();
    expect(() => parseMoneyToMinor('-5')).toThrow();
    expect(() => parseMoneyToMinor('abc')).toThrow();
  });
});

describe('sumMinor', () => {
  it('sums integers exactly', () => {
    expect(sumMinor([334, 333, 333])).toBe(1000);
  });

  it('rejects non-integers', () => {
    expect(() => sumMinor([1.5, 2])).toThrow();
  });
});

describe('formatMinor', () => {
  it('formats with Indian digit grouping', () => {
    expect(formatMinor(123456, 'INR')).toBe('INR 1,234.56');
    expect(formatMinor(-500, 'INR')).toBe('INR -5.00');
  });
});
