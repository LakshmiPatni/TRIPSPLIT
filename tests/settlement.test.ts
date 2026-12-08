import { describe, expect, it } from 'vitest';
import type { Expense, TripMember } from '../src/domain/types';
import { buildLedger, type LedgerEntry } from '../src/domain/ledger';
import { computeNetBalances } from '../src/domain/balances';
import { simplifyDebts } from '../src/domain/settlement';

const t0 = new Date('2026-12-07T00:00:00+05:30');

const members: TripMember[] = ['A', 'B', 'C'].map((userId) => ({
  id: `m-${userId}`,
  tripId: 'trip-1',
  userId,
  displayName: userId,
  role: userId === 'A' ? 'admin' : 'member',
  joinedAt: t0,
  leftAt: null,
}));

describe('payer included in the split', () => {
  it("payer's own share is not counted as owed to themselves", () => {
    const expenses: Expense[] = [{
      id: 'e1',
      tripId: 'trip-1',
      title: 'Dinner',
      amountMinor: 1000,
      category: 'food',
      occurredAt: t0,
      paidBy: 'A',
      splitMode: 'equal',
      participantIds: ['A', 'B'],
      overrideUserIds: [],
      createdBy: 'A',
    }];
    const ledger = buildLedger(expenses, members);
    const balances = computeNetBalances(ledger, ['A', 'B', 'C']);
    // A paid 1000 and owes 500 for their own share, so A's net is 500, not 1000.
    expect(balances).toEqual({ A: 500, B: -500, C: 0 });
  });
});

describe('rounding end to end', () => {
  it('balances stay exact on an odd amount with three people', () => {
    const expenses: Expense[] = [{
      id: 'e2',
      tripId: 'trip-1',
      title: 'Cab',
      amountMinor: 1000,
      category: 'transport',
      occurredAt: t0,
      paidBy: 'A',
      splitMode: 'equal',
      participantIds: ['A', 'B', 'C'],
      overrideUserIds: [],
      createdBy: 'A',
    }];
    const balances = computeNetBalances(buildLedger(expenses, members), ['A', 'B', 'C']);
    expect(balances).toEqual({ A: 666, B: -333, C: -333 });
    expect(Object.values(balances).reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe('simplifyDebts', () => {
  it('cancels a fully circular debt A -> B -> C -> A into zero transfers', () => {
    // A owes B 100, B owes C 100, C owes A 100, expressed as ledger entries.
    const ledger: LedgerEntry[] = [
      { expenseId: 'x1', payerId: 'B', amountMinor: 10000, shares: { A: 10000 }, excluded: [] },
      { expenseId: 'x2', payerId: 'C', amountMinor: 10000, shares: { B: 10000 }, excluded: [] },
      { expenseId: 'x3', payerId: 'A', amountMinor: 10000, shares: { C: 10000 }, excluded: [] },
    ];
    const balances = computeNetBalances(ledger, ['A', 'B', 'C']);
    expect(balances).toEqual({ A: 0, B: 0, C: 0 });
    expect(simplifyDebts(balances)).toEqual([]);
  });

  it('settles a partly circular, multi-party debt with at most n-1 transfers', () => {
    const transfers = simplifyDebts({ A: -10000, B: 5000, C: 5000 });
    expect(transfers).toEqual([
      { fromUserId: 'A', toUserId: 'B', amountMinor: 5000 },
      { fromUserId: 'A', toUserId: 'C', amountMinor: 5000 },
    ]);
    expect(transfers.length).toBeLessThanOrEqual(2);
  });

  it('matches the largest debtor with the largest creditor', () => {
    const transfers = simplifyDebts({ A: -3000, B: 5000, C: -2000 });
    expect(transfers).toEqual([
      { fromUserId: 'A', toUserId: 'B', amountMinor: 3000 },
      { fromUserId: 'C', toUserId: 'B', amountMinor: 2000 },
    ]);
  });

  it('is deterministic: the same balances always give the same transfers', () => {
    const a = simplifyDebts({ A: -4000, B: 1000, C: 3000 });
    const b = simplifyDebts({ C: 3000, A: -4000, B: 1000 });
    expect(a).toEqual(b);
  });
});
