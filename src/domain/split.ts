import type { Minor, SplitMode } from './types';
import { assertNonNegativeMinor, sumMinor } from './money';

/** Maps userId to that person's share in minor units. */
export type ShareMap = Record<string, Minor>;

export interface SplitInput {
  totalMinor: Minor;
  mode: SplitMode;
  participantIds: readonly string[];
  /** Required for mode 'exact'. */
  exactShares?: Readonly<Record<string, Minor>>;
}

/**
 * Single entry point for computing who owes what.
 * Guarantees: shares sum exactly to totalMinor, and the result is independent of input order.
 */
export function computeShares(input: SplitInput): ShareMap {
  switch (input.mode) {
    case 'equal':
    case 'fixed_upfront':
      // Fixed upfront costs (hotel, cab, tickets) are split the same way as equal splits.
      return splitEqual(input.totalMinor, input.participantIds);
    case 'exact':
      return splitExact(input.totalMinor, input.exactShares ?? {}, input.participantIds);
  }
}

/**
 * Splits an amount equally. Any remainder paise are given one at a time to participants
 * in sorted userId order, so the result is deterministic and always sums to the total.
 *
 * Example: 1000 paise among [a, b, c] -> a: 334, b: 333, c: 333.
 */
export function splitEqual(totalMinor: Minor, participantIds: readonly string[]): ShareMap {
  assertNonNegativeMinor(totalMinor, 'total');
  const ids = normalizeParticipants(participantIds);

  const count = ids.length;
  // Using % (exact for integers) avoids float error from Math.floor(total / count).
  const remainder = totalMinor % count;
  const base = (totalMinor - remainder) / count;

  const shares: ShareMap = {};
  ids.forEach((userId, index) => {
    shares[userId] = base + (index < remainder ? 1 : 0);
  });
  return shares;
}

/** Validates that exact shares cover exactly the participants and sum to the total. */
export function splitExact(
  totalMinor: Minor,
  exactShares: Readonly<Record<string, Minor>>,
  participantIds: readonly string[],
): ShareMap {
  assertNonNegativeMinor(totalMinor, 'total');
  const ids = normalizeParticipants(participantIds);

  const shareIds = Object.keys(exactShares).sort();
  const matches =
    shareIds.length === ids.length && shareIds.every((userId, index) => userId === ids[index]);
  if (!matches) {
    throw new Error('Exact shares must be given for exactly the participants');
  }

  const shares: ShareMap = {};
  for (const userId of ids) {
    const value = exactShares[userId];
    assertNonNegativeMinor(value, `share for ${userId}`);
    shares[userId] = value;
  }

  const sum = sumMinor(Object.values(shares));
  if (sum !== totalMinor) {
    throw new Error(`Exact shares add up to ${sum}, but the expense total is ${totalMinor}`);
  }
  return shares;
}

/** Rejects empty and duplicate participant lists, then returns a sorted copy. */
function normalizeParticipants(participantIds: readonly string[]): string[] {
  if (participantIds.length === 0) {
    throw new Error('An expense needs at least one eligible participant');
  }
  const unique = new Set(participantIds);
  if (unique.size !== participantIds.length) {
    throw new Error('Duplicate participant in split');
  }
  return [...unique].sort();
}
