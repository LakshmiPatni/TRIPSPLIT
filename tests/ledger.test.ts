import { describe, expect, it } from 'vitest';
import type { Expense, TripMember } from '../src/domain/types';
import { buildLedger } from '../src/domain/ledger';
import { computeNetBalances } from '../src/domain/balances';

// Day 1 = Dec 7 2026, Day 2 = Dec 8, and so on. All times are IST (+05:30).
const day = (n: number, hour = 12) =>
  new Date(`2026-12-${String(6 + n).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00+05:30`);

const member = (userId: string, joinedAt: Date, leftAt: Date | null = null, role: 'admin' | 'member' = 'member'): TripMember => ({
  id: `m-${userId}`,
  tripId: 'trip-1',
  userId,
  displayName: userId,
  role,
  joinedAt,
  leftAt,
});

const expense = (overrides: Partial<Expense> & Pick<Expense, 'id' | 'paidBy' | 'participantIds' | 'amountMinor' | 'occurredAt'>): Expense => ({
  tripId: 'trip-1',
  title: 'Test expense',
  category: 'food',
  splitMode: 'equal',
  overrideUserIds: [],
  createdBy: 'aman',
  ...overrides,
});

const start = day(1, 0);

describe('late joiner rule', () => {
  const members = [
    member('aman', start, null, 'admin'),
    member('riya', start),
    member('karan', start),
    member('neha', day(4, 0)), // joins on Day 4
  ];

  it('does not charge a late joiner for an earlier expense', () => {
    const ledger = buildLedger(
      [expense({
        id: 'e1',
        paidBy: 'aman',
        participantIds: ['aman', 'riya', 'karan', 'neha'],
        amountMinor: 100000,
        occurredAt: day(2),
      })],
      members,
    );
    expect(ledger[0].shares).not.toHaveProperty('neha');
    expect(ledger[0].excluded).toEqual([{ userId: 'neha', reason: 'joined_after_expense' }]);
    // 100000 paise among 3 people: aman 33334, karan 33333, riya 33333.
    expect(ledger[0].shares).toEqual({ aman: 33334, karan: 33333, riya: 33333 });
  });

  it('charges a late joiner when an admin explicitly overrides the rule', () => {
    const ledger = buildLedger(
      [expense({
        id: 'e1',
        paidBy: 'aman',
        participantIds: ['aman', 'riya', 'karan', 'neha'],
        amountMinor: 100000,
        occurredAt: day(2),
        overrideUserIds: ['neha'],
      })],
      members,
    );
    expect(ledger[0].shares).toEqual({ aman: 25000, karan: 25000, neha: 25000, riya: 25000 });
    expect(ledger[0].excluded).toEqual([]);
  });

  it('charges a late joiner for expenses on or after their join time', () => {
    const ledger = buildLedger(
      [expense({
        id: 'e2',
        paidBy: 'karan',
        participantIds: ['aman', 'riya', 'karan', 'neha'],
        amountMinor: 120000,
        occurredAt: day(4, 14),
      })],
      members,
    );
    expect(ledger[0].shares).toEqual({ aman: 30000, karan: 30000, neha: 30000, riya: 30000 });
  });
});

describe('early leaver rule', () => {
  it('does not charge someone who left before the expense', () => {
    const members = [
      member('aman', start, null, 'admin'),
      member('rohit', start, day(3, 0)), // left at the start of Day 3
    ];
    const ledger = buildLedger(
      [expense({
        id: 'e3',
        paidBy: 'aman',
        participantIds: ['aman', 'rohit'],
        amountMinor: 60000,
        occurredAt: day(4),
      })],
      members,
    );
    expect(ledger[0].excluded).toEqual([{ userId: 'rohit', reason: 'left_before_expense' }]);

    const balances = computeNetBalances(ledger, ['aman', 'rohit']);
    // Aman paid alone for himself, so his net is zero and Rohit owes nothing.
    expect(balances).toEqual({ aman: 0, rohit: 0 });
  });

  it('still charges the leaver for expenses that happened before they left', () => {
    const members = [
      member('aman', start, null, 'admin'),
      member('rohit', start, day(3, 0)),
    ];
    const ledger = buildLedger(
      [expense({
        id: 'e4',
        paidBy: 'aman',
        participantIds: ['aman', 'rohit'],
        amountMinor: 60000,
        occurredAt: day(2),
      })],
      members,
    );
    expect(computeNetBalances(ledger, ['aman', 'rohit'])).toEqual({ aman: 30000, rohit: -30000 });
  });
});

describe('exact splits with eligibility', () => {
  it('refuses an exact split that names an ineligible person', () => {
    const members = [member('aman', start, null, 'admin'), member('neha', day(4, 0))];
    expect(() =>
      buildLedger(
        [expense({
          id: 'e5',
          paidBy: 'aman',
          participantIds: ['aman', 'neha'],
          amountMinor: 1000,
          occurredAt: day(2),
          splitMode: 'exact',
          exactShares: { aman: 500, neha: 500 },
        })],
        members,
      ),
    ).toThrow(/not eligible/);
  });
});
