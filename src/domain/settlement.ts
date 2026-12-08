import type { Minor } from './types';
import { assertMinor, sumMinor } from './money';

export interface Transfer {
  fromUserId: string;
  toUserId: string;
  amountMinor: Minor;
}

interface Party {
  userId: string;
  amount: Minor;
}

/**
 * Greedy debt simplification.
 *
 * Repeatedly matches the largest creditor with the largest debtor. Each transfer settles
 * at least one party completely, so the result uses at most (n - 1) transfers for n people
 * with non-zero balances. Circular debts cancel out automatically because only net
 * balances are used.
 *
 * Note: finding the absolute minimum number of transfers is NP-hard in general. Greedy is the
 * standard practical approach and is deterministic, which is what the spec requires.
 */
export function simplifyDebts(balances: Readonly<Record<string, Minor>>): Transfer[] {
  const creditors: Party[] = [];
  const debtors: Party[] = [];

  for (const userId of Object.keys(balances).sort(compareIds)) {
    const balance = balances[userId];
    assertMinor(balance, `balance for ${userId}`);
    if (balance > 0) {
      creditors.push({ userId, amount: balance });
    } else if (balance < 0) {
      debtors.push({ userId, amount: -balance });
    }
  }

  // Largest first. Ties are broken by userId so the output never changes between runs.
  const byAmountThenId = (a: Party, b: Party): number =>
    b.amount - a.amount || compareIds(a.userId, b.userId);
  creditors.sort(byAmountThenId);
  debtors.sort(byAmountThenId);

  // Sanity check: owed and owing must match exactly.
  if (sumMinor(creditors.map((c) => c.amount)) !== sumMinor(debtors.map((d) => d.amount))) {
    throw new Error('Invariant violated: creditors and debtors do not balance');
  }

  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < creditors.length && j < debtors.length) {
    const creditor = creditors[i];
    const debtor = debtors[j];
    const amount = Math.min(creditor.amount, debtor.amount);

    transfers.push({
      fromUserId: debtor.userId,
      toUserId: creditor.userId,
      amountMinor: amount,
    });

    creditor.amount -= amount;
    debtor.amount -= amount;
    if (creditor.amount === 0) i += 1;
    if (debtor.amount === 0) j += 1;
  }
  return transfers;
}

/** Plain code-point comparison. Avoids locale-dependent sort order. */
function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
