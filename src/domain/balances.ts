import type { Minor } from './types';
import type { LedgerEntry } from './ledger';
import { sumMinor } from './money';

/**
 * Net balance per member.
 *   positive -> the group owes this person (they paid more than they consumed)
 *   negative -> this person owes the group
 *
 * Self-share handling: if the payer is also in the split, they get +amount and -ownShare.
 * The two cancel out, so the payer is never recorded as owing themselves.
 */
export function computeNetBalances(
  ledger: readonly LedgerEntry[],
  memberIds: readonly string[],
): Record<string, Minor> {
  const net = new Map<string, Minor>();
  for (const id of memberIds) {
    net.set(id, 0);
  }

  const apply = (userId: string, delta: Minor): void => {
    const current = net.get(userId);
    if (current === undefined) {
      throw new Error(`Ledger references unknown member "${userId}"`);
    }
    net.set(userId, current + delta);
  };

  for (const entry of ledger) {
    apply(entry.payerId, entry.amountMinor);
    for (const [userId, share] of Object.entries(entry.shares)) {
      apply(userId, -share);
    }
  }

  // Invariant: money is conserved, so every balance must sum to exactly zero.
  if (sumMinor([...net.values()]) !== 0) {
    throw new Error('Invariant violated: net balances must sum to zero');
  }
  return Object.fromEntries(net);
}
