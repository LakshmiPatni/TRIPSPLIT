import type { Minor } from './types';

/** Throws unless value is a safe integer (no fractions, no overflow). */
export function assertMinor(value: number, label = 'amount'): asserts value is Minor {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be an integer number of minor units`);
  }
}

export function assertNonNegativeMinor(value: number, label = 'amount'): void {
  assertMinor(value, label);
  if (value < 0) {
    throw new RangeError(`${label} must not be negative`);
  }
}

/** Adds minor-unit values and throws if the running total stops being a safe integer. */
export function sumMinor(values: readonly Minor[]): Minor {
  let total = 0;
  for (const value of values) {
    assertMinor(value, 'summed value');
    total += value;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError('Sum exceeds safe integer range');
    }
  }
  return total;
}

/**
 * Parses a user-typed decimal string such as "2400" or "2400.5" into minor units.
 * Parsing is done on strings, so no floating-point rounding can occur.
 */
export function parseMoneyToMinor(input: string, decimals = 2): Minor {
  const trimmed = input.trim();
  const pattern = new RegExp(`^(\\d+)(?:\\.(\\d{1,${decimals}}))?$`);
  const match = pattern.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid amount "${input}". Use up to ${decimals} decimal places.`);
  }
  const whole = match[1];
  const fraction = (match[2] ?? '').padEnd(decimals, '0');
  const minor = Number(whole + fraction);
  assertNonNegativeMinor(minor);
  return minor;
}

/** Formats minor units for display, e.g. 123456 with INR -> "INR 1,234.56". */
export function formatMinor(amount: Minor, currency: string, decimals = 2): string {
  assertMinor(amount);
  const sign = amount < 0 ? '-' : '';
  const absolute = Math.abs(amount);
  const divisor = 10 ** decimals;
  const whole = Math.floor(absolute / divisor);
  const fraction = String(absolute % divisor).padStart(decimals, '0');
  const wholeText = whole.toLocaleString('en-IN');
  return decimals > 0
    ? `${currency} ${sign}${wholeText}.${fraction}`
    : `${currency} ${sign}${wholeText}`;
}
