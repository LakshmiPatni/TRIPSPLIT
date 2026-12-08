import type { Expense, Minor, TripMember } from './types';
import { computeShares, type ShareMap } from './split';
import { resolveParticipants, type ExclusionReason } from './eligibility';

export interface LedgerEntry {
  expenseId: string;
  payerId: string;
  amountMinor: Minor;
  /** Only eligible people appear here. Excluded people owe nothing for this expense. */
  shares: ShareMap;
  excluded: { userId: string; reason: ExclusionReason }[];
}

/**
 * Converts expenses into ledger entries, applying eligibility and split rules.
 * Pure function: same inputs always produce the same output.
 */
export function buildLedger(
  expenses: readonly Expense[],
  members: readonly TripMember[],
): LedgerEntry[] {
  return expenses.map((expense) => {
    const { eligibleIds, excluded } = resolveParticipants({
      expenseAt: expense.occurredAt,
      participantIds: expense.participantIds,
      members,
      overrideUserIds: expense.overrideUserIds,
    });

    // Exact amounts must match the exact people. Silently dropping someone would break the total.
    if (expense.splitMode === 'exact' && excluded.length > 0) {
      const names = excluded.map((e) => e.userId).join(', ');
      throw new Error(
        `Expense "${expense.title}" has exact shares for people not eligible on that date: ${names}. ` +
          'Remove them or have an admin add an override.',
      );
    }

    const shares = computeShares({
      totalMinor: expense.amountMinor,
      mode: expense.splitMode,
      participantIds: eligibleIds,
      exactShares: expense.exactShares,
    });

    return {
      expenseId: expense.id,
      payerId: expense.paidBy,
      amountMinor: expense.amountMinor,
      shares,
      excluded,
    };
  });
}
