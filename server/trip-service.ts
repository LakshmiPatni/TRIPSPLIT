import { randomUUID } from 'node:crypto';
import {
  buildLedger,
  EXPENSE_CATEGORIES,
  ForbiddenError,
  formatMinor,
  parseMoneyToMinor,
  requireActiveMember,
  requireAdmin,
  requireOpenTrip,
  simplifyDebts,
  sumMinor,
  TripClosedError,
} from '../src/index';
import type { ExpenseCategory, Minor } from '../src/domain/types';
import { isDemoLoginEnabled } from './auth';
import { DEMO_TRIP_ID } from './demo';
import { ConcurrencyConflictError, type TripListRecord, type TripSplitDatabase } from './db';
import { lookupKnownCityCoords } from './geocode';
import { listTripPresence, publishTripEvent } from './realtime';
import {
  analyzeScheduleAndSegments,
  getSegmentFareBasis,
  reconcileRouteSegments,
} from './route-segments';
import {
  resolveMemberStatus,
  rowToDomainExpense,
  rowToDomainMember,
  rowToDomainStop,
  rowToDomainTrip,
  type ExpenseRow,
  type ExpenseSplitRow,
  type RouteSegmentRow,
  type SettlementPaymentRow,
  type StopRow,
  type TripBundle,
  type TripMemberRow,
  type TripNotificationRow,
  type TripRow,
} from './schema';
import type { UserCalendarEvent } from '../components/types';

function toIstDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function formatIstTimeLabel(iso: string | null): string {
  if (!iso) return 'All Day';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'All Day';
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function dayNumForDate(startDate: string, targetDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const t = new Date(`${targetDate}T00:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(t)) return 1;
  return Math.max(1, Math.floor((t - s) / 86_400_000) + 1);
}

function addDaysDateStr(startDate: string, offsetDays: number): string {
  const base = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return startDate;
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().slice(0, 10);
}

/**
 * Generates chronological calendar events (Day 1..N, stops, and scheduled transport legs)
 * for a trip so both the user dashboard calendar and workspace calendar stay in sync.
 */
export function buildTripCalendarEvents(
  trip: Pick<TripRow, 'id' | 'name' | 'origin' | 'destination' | 'start_date' | 'end_date' | 'status' | 'base_currency'>,
  stops: StopRow[],
  segments: RouteSegmentRow[],
): UserCalendarEvent[] {
  const sortedStops = [...stops].sort((a, b) => a.position - b.position);
  const stopById = new Map(sortedStops.map((s) => [s.id, s] as const));
  const startMs = new Date(`${trip.start_date}T00:00:00Z`).getTime();
  const endMs = new Date(`${trip.end_date}T00:00:00Z`).getTime();
  const totalDays =
    !Number.isNaN(startMs) && !Number.isNaN(endMs)
      ? Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1)
      : 1;

  const events: UserCalendarEvent[] = [];
  const inferredDateByStopId = new Map<string, string>();

  sortedStops.forEach((s, idx) => {
    const arrDate = s.planned_arrival ? toIstDateKey(s.planned_arrival) : '';
    const depDate = s.planned_departure ? toIstDateKey(s.planned_departure) : '';
    const fallbackOffset =
      sortedStops.length <= 1
        ? 0
        : Math.round((idx / (sortedStops.length - 1)) * Math.max(0, totalDays - 1));
    const dateKey = arrDate || depDate || addDaysDateStr(trip.start_date, fallbackOffset);
    inferredDateByStopId.set(s.id, dateKey);

    const stayH =
      s.stay_minutes > 0
        ? `${Math.round((s.stay_minutes / 60) * 10) / 10}h stay`
        : 'Transit stop';
    events.push({
      id: `cal-stop-${s.id}`,
      date: dateKey,
      tripId: trip.id,
      tripName: trip.name,
      tripStatus: trip.status,
      dayNumber: dayNumForDate(trip.start_date, dateKey),
      kind: 'stop',
      title:
        idx === 0
          ? `Depart ${s.name}`
          : idx === sortedStops.length - 1
            ? `Arrive ${s.name}`
            : `Stop: ${s.name}`,
      subtitle: `${stayH}${s.notes ? ` · ${s.notes}` : ''}`,
      timeLabel: formatIstTimeLabel(s.planned_arrival ?? s.planned_departure),
    });
  });

  for (const seg of [...segments].sort((a, b) => a.position - b.position)) {
    const fromStop = stopById.get(seg.from_stop_id);
    const toStop = stopById.get(seg.to_stop_id);
    if (!fromStop || !toStop) continue;
    const depIso = fromStop.planned_departure ?? toStop.planned_arrival;
    const dateKey =
      (depIso ? toIstDateKey(depIso) : '') ||
      inferredDateByStopId.get(fromStop.id) ||
      trip.start_date;

    const modeTitle =
      seg.travel_mode === 'flight'
        ? 'Flight'
        : seg.travel_mode === 'train'
          ? 'Train'
          : seg.travel_mode === 'bus'
            ? 'Bus'
            : seg.travel_mode === 'bike/two-wheeler'
              ? 'Bike'
              : seg.travel_mode === 'walking'
                ? 'Walk'
                : 'Cab / Car';

    const distStr = seg.distance_km ? `${seg.distance_km} km` : 'Route leg';
    const timeStr = seg.travel_minutes
      ? `${Math.floor(seg.travel_minutes / 60)}h ${seg.travel_minutes % 60}m`
      : '';

    events.push({
      id: `cal-seg-${seg.id}`,
      date: dateKey,
      tripId: trip.id,
      tripName: trip.name,
      tripStatus: trip.status,
      dayNumber: dayNumForDate(trip.start_date, dateKey),
      kind: seg.travel_mode,
      title: `${modeTitle}: ${fromStop.name} → ${toStop.name}`,
      subtitle: [distStr, timeStr].filter(Boolean).join(' · '),
      timeLabel: formatIstTimeLabel(fromStop.planned_departure ?? toStop.planned_arrival),
    });
  }

  return events.sort(
    (a, b) => a.date.localeCompare(b.date) || a.timeLabel.localeCompare(b.timeLabel),
  );
}

/**
 * Shared validator for multi-payer expense contributions.
 */
export function parseExpenseContributions(params: {
  rawContributions: unknown;
  amountMinor: Minor;
  fallbackPaidBy: string;
  memberIds: Set<string>;
  decimals: number;
}): { contributions: Record<string, Minor> | null; paidBy: string } {
  const { rawContributions, amountMinor, fallbackPaidBy, memberIds, decimals } = params;
  if (!rawContributions || typeof rawContributions !== 'object') {
    return { contributions: null, paidBy: fallbackPaidBy };
  }
  const parsed: Record<string, Minor> = {};
  for (const [uid, rawVal] of Object.entries(rawContributions as Record<string, unknown>)) {
    if (!memberIds.has(uid)) {
      throw new Error(`Contributor "${uid}" is not a member of this trip`);
    }
    const m = parseMoneyToMinor(String(rawVal ?? '0'), decimals);
    if (m > 0) parsed[uid] = m;
  }
  if (Object.keys(parsed).length === 0) {
    return { contributions: null, paidBy: fallbackPaidBy };
  }
  if (sumMinor(Object.values(parsed)) !== amountMinor) {
    throw new Error('Multi-payer contributions must add up to the exact expense total');
  }
  const topContributor =
    Object.entries(parsed).sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallbackPaidBy;
  return { contributions: parsed, paidBy: topContributor };
}

function accumulateLedgerBalances(
  ledger: ReturnType<typeof buildLedger>,
  memberIds: string[],
  expenseRowById: Map<string, ExpenseRow>,
  settlementPayments: readonly SettlementPaymentRow[] = [],
) {
  const paidByMember: Record<string, Minor> = Object.fromEntries(memberIds.map((id) => [id, 0]));
  const consumedByMember: Record<string, Minor> = Object.fromEntries(memberIds.map((id) => [id, 0]));
  const netBalances: Record<string, Minor> = Object.fromEntries(memberIds.map((id) => [id, 0]));

  for (const entry of ledger) {
    const rawExp = expenseRowById.get(entry.expenseId);
    const contribs =
      rawExp?.contributions && Object.keys(rawExp.contributions).length > 0
        ? rawExp.contributions
        : { [entry.payerId]: entry.amountMinor };

    for (const [payerId, paidMinor] of Object.entries(contribs)) {
      paidByMember[payerId] = (paidByMember[payerId] ?? 0) + paidMinor;
      netBalances[payerId] = (netBalances[payerId] ?? 0) + paidMinor;
    }
    for (const [uid, share] of Object.entries(entry.shares)) {
      consumedByMember[uid] = (consumedByMember[uid] ?? 0) + share;
      netBalances[uid] = (netBalances[uid] ?? 0) - share;
    }
    if (rawExp?.share_confirmations) {
      for (const conf of Object.values(rawExp.share_confirmations)) {
        if (conf.status === 'confirmed_received' && conf.amountMinor > 0) {
          netBalances[conf.debtorUserId] =
            (netBalances[conf.debtorUserId] ?? 0) + conf.amountMinor;
          netBalances[conf.recipientUserId] =
            (netBalances[conf.recipientUserId] ?? 0) - conf.amountMinor;
        }
      }
    }
  }

  for (const sp of settlementPayments) {
    if (sp.status === 'confirmed_received' && sp.amount_minor > 0) {
      netBalances[sp.from_user_id] = (netBalances[sp.from_user_id] ?? 0) + sp.amount_minor;
      netBalances[sp.to_user_id] = (netBalances[sp.to_user_id] ?? 0) - sp.amount_minor;
    }
  }

  return { paidByMember, consumedByMember, netBalances };
}

/**
 * Only records persistent notifications & emits real-time SSE events when
 * the trip is OPEN ("ON and live"). Closed trips do not generate live alerts.
 */
export async function emitTripLiveActivity(params: {
  db: TripSplitDatabase;
  trip: Pick<TripRow, 'id' | 'status' | 'version'>;
  kind: TripNotificationRow['kind'];
  title: string;
  body: string;
  actorUserId: string;
  actorName: string;
  targetUserId?: string | null;
  realtimeKind?:
    | 'expense'
    | 'payment'
    | 'itinerary'
    | 'membership'
    | 'approval'
    | 'budget'
    | 'reminder'
    | 'trip';
}): Promise<TripNotificationRow | null> {
  if (params.trip.status !== 'open') return null;
  const createdAt = new Date().toISOString();
  const notification: TripNotificationRow = {
    id: `notif-${randomUUID().slice(0, 8)}`,
    trip_id: params.trip.id,
    kind: params.kind,
    title: params.title,
    body: params.body,
    actor_user_id: params.actorUserId,
    actor_name: params.actorName,
    target_user_id: params.targetUserId ?? null,
    read_by: [params.actorUserId],
    created_at: createdAt,
  };
  await params.db.createNotification(notification);
  publishTripEvent({
    id: `evt-${randomUUID().slice(0, 8)}`,
    tripId: params.trip.id,
    version: (params.trip.version ?? 1) + 1,
    kind: params.realtimeKind ?? params.kind,
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    summary: `${params.title}: ${params.body}`,
    createdAt,
  });
  return notification;
}

export async function checkAndEmitBudgetAlert(params: {
  db: TripSplitDatabase;
  tripId: string;
  actorUserId: string;
  actorName: string;
}): Promise<void> {
  const bundle = await params.db.getTripBundle(params.tripId);
  if (!bundle || bundle.trip.status !== 'open') return;
  const budgetMinor = bundle.trip.estimated_budget_minor ?? null;
  if (!budgetMinor || budgetMinor <= 0) return;

  const totalSpend = sumMinor(bundle.expenses.map((e) => e.amount_minor));
  const decimals = currencyDecimals(bundle.trip.base_currency);
  const ratio = totalSpend / budgetMinor;

  if (ratio >= 1) {
    const alreadySent = (bundle.notifications ?? []).some(
      (n) => n.kind === 'budget' && n.title === 'Budget limit reached',
    );
    if (!alreadySent) {
      await emitTripLiveActivity({
        db: params.db,
        trip: bundle.trip,
        kind: 'budget',
        title: 'Budget limit reached',
        body: `Group spend reached ${formatMinor(totalSpend, bundle.trip.base_currency, decimals)} (budget: ${formatMinor(budgetMinor, bundle.trip.base_currency, decimals)}).`,
        actorUserId: params.actorUserId,
        actorName: params.actorName,
        realtimeKind: 'budget',
      });
    }
  } else if (ratio >= 0.85) {
    const alreadyWarned = (bundle.notifications ?? []).some(
      (n) => n.kind === 'budget' && n.title === 'Approaching budget limit',
    );
    if (!alreadyWarned) {
      await emitTripLiveActivity({
        db: params.db,
        trip: bundle.trip,
        kind: 'budget',
        title: 'Approaching budget limit',
        body: `${Math.round(ratio * 100)}% of budget used (${formatMinor(totalSpend, bundle.trip.base_currency, decimals)} of ${formatMinor(budgetMinor, bundle.trip.base_currency, decimals)}).`,
        actorUserId: params.actorUserId,
        actorName: params.actorName,
        realtimeKind: 'budget',
      });
    }
  }
}

export function requireRoomActiveMember(bundle: TripBundle, userId: string): TripMemberRow {
  const domainMembers = bundle.members.map(rowToDomainMember);
  requireActiveMember(domainMembers, userId);
  const row = bundle.members.find((m) => m.user_id === userId);
  if (!row || !row.is_active || resolveMemberStatus(row) !== 'active' || row.is_guest) {
    throw new ForbiddenError('Only active trip members can access this trip');
  }
  return row;
}

export function requireRoomAdmin(bundle: TripBundle, userId: string): TripMemberRow {
  const row = requireRoomActiveMember(bundle, userId);
  if (row.role !== 'admin') {
    throw new ForbiddenError('Only a trip admin can perform this action');
  }
  return row;
}

export function currencyDecimals(currency: string): number {
  const zeroDecimal = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK']);
  return zeroDecimal.has(currency.toUpperCase()) ? 0 : 2;
}

export function buildExpenseSplitsFromLedger(
  expense: ExpenseRow,
  members: readonly ReturnType<typeof rowToDomainMember>[],
  allExpenses: readonly ReturnType<typeof rowToDomainExpense>[],
): ExpenseSplitRow[] {
  const ledger = buildLedger(allExpenses, members);
  const entry = ledger.find((l) => l.expenseId === expense.id);
  if (!entry) return [];

  return Object.entries(entry.shares).map(([userId, shareMinor]) => ({
    id: `split-${randomUUID().slice(0, 8)}`,
    expense_id: expense.id,
    trip_id: expense.trip_id,
    user_id: userId,
    share_minor: shareMinor,
    is_override: expense.override_user_ids.includes(userId),
  }));
}

export function buildTripWorkspaceDTO(
  bundle: TripBundle,
  viewerUserId: string,
  viewerRooms: TripListRecord[] = [],
) {
  const trip = rowToDomainTrip(bundle.trip);
  const members = bundle.members.map(rowToDomainMember);
  const memberRowById = new Map(bundle.members.map((m) => [m.id, m] as const));

  // Throws ForbiddenError if viewer is not an accepted active member; callers map to 403/404.
  const viewerRow = requireRoomActiveMember(bundle, viewerUserId);
  const viewerMember = rowToDomainMember(viewerRow);

  const hydratedStops = bundle.stops.map((s) => {
    if (s.latitude !== null && s.longitude !== null) return s;
    const coords = lookupKnownCityCoords(s.name);
    return coords ? { ...s, latitude: coords.latitude, longitude: coords.longitude } : s;
  });

  const stops = hydratedStops
    .map(rowToDomainStop)
    .sort((a, b) => a.position - b.position);

  const expenses = bundle.expenses
    .map(rowToDomainExpense)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

  const decimals = currencyDecimals(trip.baseCurrency);
  const memberIds = members.map((m) => m.userId);
  const memberById = new Map(members.map((m) => [m.userId, m] as const));
  const expenseRowById = new Map(bundle.expenses.map((e) => [e.id, e] as const));

  const ledger = buildLedger(expenses, members);
  const { paidByMember, consumedByMember, netBalances } = accumulateLedgerBalances(
    ledger,
    memberIds,
    expenseRowById,
    bundle.settlementPayments ?? [],
  );
  const transfers = simplifyDebts(netBalances);
  const owedToOthersByUser: Record<string, Minor> = Object.fromEntries(
    memberIds.map((id) => [id, 0]),
  );
  const owedByOthersByUser: Record<string, Minor> = Object.fromEntries(
    memberIds.map((id) => [id, 0]),
  );
  for (const t of transfers) {
    owedToOthersByUser[t.fromUserId] =
      (owedToOthersByUser[t.fromUserId] ?? 0) + t.amountMinor;
    owedByOthersByUser[t.toUserId] =
      (owedByOthersByUser[t.toUserId] ?? 0) + t.amountMinor;
  }

  const totalSpendMinor = sumMinor(expenses.map((e) => e.amountMinor));
  const activeMembersCount = members.filter((m) => m.leftAt === null).length || 1;
  const averagePerActiveMemberMinor = Math.round(totalSpendMinor / activeMembersCount);

  const categoryTotals: Record<ExpenseCategory, Minor> = {
    stay: 0,
    food: 0,
    transport: 0,
    activities: 0,
    shopping: 0,
    other: 0,
  };
  const dailyTotals = new Map<string, Minor>();

  for (const exp of expenses) {
    categoryTotals[exp.category] += exp.amountMinor;
    const dayKey = exp.occurredAt.toISOString().slice(0, 10);
    dailyTotals.set(dayKey, (dailyTotals.get(dayKey) ?? 0) + exp.amountMinor);
  }

  const categoryBreakdown = EXPENSE_CATEGORIES.map((category) => {
    const amountMinor = categoryTotals[category];
    const percentage =
      totalSpendMinor > 0 ? Math.round((amountMinor / totalSpendMinor) * 1000) / 10 : 0;
    return {
      category,
      amountMinor,
      formatted: formatMinor(amountMinor, trip.baseCurrency, decimals),
      percentage,
    };
  });

  const dayWiseTrend = [...dailyTotals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, amountMinor]) => ({
      date,
      amountMinor,
      formatted: formatMinor(amountMinor, trip.baseCurrency, decimals),
    }));

  // Day-wise expense & settlement breakup using the exact untouched domain engine
  const expensesByDay = new Map<string, typeof expenses>();
  for (const exp of expenses) {
    const dayKey = exp.occurredAt.toISOString().slice(0, 10);
    const list = expensesByDay.get(dayKey) ?? [];
    list.push(exp);
    expensesByDay.set(dayKey, list);
  }

  const tripStartMs = new Date(`${trip.startDate}T00:00:00Z`).getTime();
  const dayWiseBreakup = [...expensesByDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, dayExpenses]) => {
      const dayLedger = buildLedger(dayExpenses, members);
      const {
        paidByMember: dayPaid,
        consumedByMember: dayConsumed,
        netBalances: dayNetBalances,
      } = accumulateLedgerBalances(dayLedger, memberIds, expenseRowById);
      const dayTransfers = simplifyDebts(dayNetBalances);
      const dayTotalMinor = sumMinor(dayExpenses.map((e) => e.amountMinor));

      const dateMs = new Date(`${date}T00:00:00Z`).getTime();
      const dayNumber = Math.max(1, Math.floor((dateMs - tripStartMs) / 86_400_000) + 1);

      return {
        date,
        dayNumber,
        totalMinor: dayTotalMinor,
        totalFormatted: formatMinor(dayTotalMinor, trip.baseCurrency, decimals),
        expenseIds: dayExpenses.map((e) => e.id),
        memberBreakup: members.map((m) => {
          const p = dayPaid[m.userId] ?? 0;
          const c = dayConsumed[m.userId] ?? 0;
          const n = dayNetBalances[m.userId] ?? 0;
          return {
            userId: m.userId,
            displayName: m.displayName,
            paidMinor: p,
            consumedMinor: c,
            netMinor: n,
            paidFormatted: formatMinor(p, trip.baseCurrency, decimals),
            consumedFormatted: formatMinor(c, trip.baseCurrency, decimals),
            netFormatted: formatMinor(n, trip.baseCurrency, decimals),
          };
        }),
        transfers: dayTransfers.map((t) => ({
          ...t,
          fromName: memberById.get(t.fromUserId)?.displayName ?? t.fromUserId,
          toName: memberById.get(t.toUserId)?.displayName ?? t.toUserId,
          formatted: formatMinor(t.amountMinor, trip.baseCurrency, decimals),
        })),
      };
    });

  const ledgerByExpenseId = new Map(ledger.map((l) => [l.expenseId, l] as const));
  const stopRowById = new Map(hydratedStops.map((s) => [s.id, s] as const));
  const activeTravelerCount = Math.max(
    1,
    bundle.members.filter((m) => resolveMemberStatus(m) !== 'left' && !m.is_guest).length ||
      bundle.members.length,
  );

  const { segments: reconciledSegments } = reconcileRouteSegments({
    tripId: trip.id,
    stops: hydratedStops,
    existingSegments: bundle.segments ?? [],
    baseCurrency: trip.baseCurrency,
    decimals,
    travelerCount: activeTravelerCount,
  });
  const { conflicts, segmentAdviceById } = analyzeScheduleAndSegments(
    hydratedStops,
    reconciledSegments,
  );

  const stopNameById = new Map(stops.map((s) => [s.id, s.name] as const));
  const totalRouteDistanceKm = reconciledSegments.reduce(
    (acc, seg) => acc + (seg.distance_km ?? 0),
    0,
  );
  const totalRouteMinutes = reconciledSegments.reduce(
    (acc, seg) => acc + (seg.travel_minutes ?? 0),
    0,
  );
  const totalTransportCostMinor = reconciledSegments.reduce(
    (acc, seg) => acc + (seg.estimated_cost_minor ?? 0),
    0,
  );

  const startDayMs = new Date(`${trip.startDate}T00:00:00Z`).getTime();
  const endDayMs = new Date(`${trip.endDate}T00:00:00Z`).getTime();
  const dayCount =
    !Number.isNaN(startDayMs) && !Number.isNaN(endDayMs)
      ? Math.max(1, Math.round((endDayMs - startDayMs) / 86_400_000) + 1)
      : 1;

  const estimatedBudgetMinor = bundle.trip.estimated_budget_minor ?? null;
  const isOverBudget =
    estimatedBudgetMinor !== null && totalSpendMinor > estimatedBudgetMinor;
  const budgetRemainingMinor =
    estimatedBudgetMinor !== null ? estimatedBudgetMinor - totalSpendMinor : null;

  const nowMs = Date.now();
  const upcomingDomainStop =
    stops.find(
      (s) => s.plannedDeparture && s.plannedDeparture.getTime() >= nowMs,
    ) ??
    stops.find((s) => s.plannedArrival && s.plannedArrival.getTime() >= nowMs) ??
    stops[0] ??
    null;

  const activeParticipants = bundle.members.filter(
    (m) => resolveMemberStatus(m) === 'active' && !m.is_guest,
  ).length;
  const invitedParticipants = bundle.members.filter(
    (m) => resolveMemberStatus(m) === 'invited',
  ).length;
  const leftParticipants = bundle.members.filter(
    (m) => resolveMemberStatus(m) === 'left',
  ).length;

  const pendingSettlementTotalMinor = sumMinor(transfers.map((t) => t.amountMinor));

  const stopsMapped = stops.map((s) => {
    const raw = stopRowById.get(s.id);
    return {
      ...s,
      plannedArrival: s.plannedArrival ? s.plannedArrival.toISOString() : null,
      plannedDeparture: s.plannedDeparture ? s.plannedDeparture.toISOString() : null,
      proposedByUserId: raw?.proposed_by_user_id ?? null,
      proposedByName: raw?.proposed_by_name ?? null,
      editedByUserId: raw?.edited_by_user_id ?? null,
      editedByName: raw?.edited_by_name ?? null,
      updatedAt: raw?.updated_at ?? null,
      votes: raw?.votes ?? [],
    };
  });

  const upcomingStopDto = upcomingDomainStop
    ? stopsMapped.find((s) => s.id === upcomingDomainStop.id) ?? null
    : null;

  const uncoveredExclusions = ledger.reduce((acc, l) => acc + l.excluded.length, 0);
  const allStopsDated =
    stops.length >= 2 &&
    stops.every((s) => s.plannedArrival !== null || s.plannedDeparture !== null);

  const health = [
    {
      key: 'budget' as const,
      title: 'Budget',
      status:
        estimatedBudgetMinor === null
          ? ('neutral' as const)
          : isOverBudget
            ? ('warn' as const)
            : ('good' as const),
      badge:
        estimatedBudgetMinor === null
          ? 'Not set'
          : isOverBudget
            ? 'Over budget'
            : 'Within budget',
      detail:
        estimatedBudgetMinor === null
          ? 'Set an estimated budget in Trip Overview to track burn.'
          : isOverBudget
            ? `Exceeded by ${formatMinor(Math.abs(budgetRemainingMinor ?? 0), trip.baseCurrency, decimals)}`
            : `${formatMinor(budgetRemainingMinor ?? 0, trip.baseCurrency, decimals)} remaining of ${formatMinor(estimatedBudgetMinor, trip.baseCurrency, decimals)}`,
    },
    {
      key: 'expenses' as const,
      title: 'Expenses',
      status: expenses.length > 0 ? ('good' as const) : ('neutral' as const),
      badge:
        expenses.length > 0 ? 'All expenses accounted for' : 'No expenses yet',
      detail:
        expenses.length > 0
          ? `${expenses.length} expenses verified (${uncoveredExclusions} eligibility exclusions applied cleanly).`
          : 'Add your first group expense to start splitting.',
    },
    {
      key: 'itinerary' as const,
      title: 'Itinerary',
      status:
        stops.length >= 2 && allStopsDated && conflicts.length === 0
          ? ('good' as const)
          : ('warn' as const),
      badge:
        stops.length >= 2 && allStopsDated && conflicts.length === 0
          ? 'Planned'
          : 'Incomplete',
      detail:
        conflicts.length > 0
          ? `${conflicts.length} schedule or travel-time alert${conflicts.length === 1 ? '' : 's'} to review.`
          : stops.length < 2
            ? 'Add at least Origin and Destination stops.'
            : allStopsDated
              ? `${stops.length} stops & ${reconciledSegments.length} segments (${totalRouteDistanceKm} km).`
              : 'Set arrival/departure times for all stops.',
    },
    {
      key: 'settlement' as const,
      title: 'Settlement',
      status: transfers.length === 0 ? ('good' as const) : ('warn' as const),
      badge: transfers.length === 0 ? 'Settled' : 'Pending',
      detail:
        transfers.length === 0
          ? 'All member balances are net zero.'
          : `${transfers.length} transfer${transfers.length === 1 ? '' : 's'} totaling ${formatMinor(pendingSettlementTotalMinor, trip.baseCurrency, decimals)} pending.`,
    },
  ];

  const recentActivity = [
    ...expenses.slice(-4).map((e) => ({
      id: `act-exp-${e.id}`,
      kind: 'expense' as const,
      title: e.title,
      detail: `${memberById.get(e.paidBy)?.displayName ?? 'Member'} paid ${formatMinor(e.amountMinor, trip.baseCurrency, decimals)}`,
      timestamp: e.occurredAt.toISOString(),
    })),
    ...bundle.messages.slice(-4).map((m) => ({
      id: `act-msg-${m.id}`,
      kind: 'chat' as const,
      title: m.sender_name,
      detail: m.body,
      timestamp: m.created_at,
    })),
    ...bundle.memories.slice(0, 3).map((mem) => ({
      id: `act-mem-${mem.id}`,
      kind: 'memory' as const,
      title: `${mem.author_name} posted at ${mem.stop_name}`,
      detail: mem.caption,
      timestamp: mem.created_at,
    })),
    ...(bundle.itineraryVersions ?? []).slice(0, 2).map((v) => ({
      id: `act-ver-${v.id}`,
      kind: 'version' as const,
      title: `Saved Itinerary V${v.version_number}: ${v.label}`,
      detail: `By ${v.created_by_name} (${v.stops_snapshot.length} stops)`,
      timestamp: v.created_at,
    })),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 8);

  return {
    trip: {
      id: trip.id,
      name: trip.name,
      origin: trip.origin,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      baseCurrency: trip.baseCurrency,
      status: trip.status,
      joinCode: viewerMember.role === 'admin' ? (bundle.trip.join_code ?? null) : null,
      coverImageUrl: bundle.trip.cover_image_url ?? null,
      estimatedBudgetMinor,
      requireAdminApproval: Boolean(bundle.trip.require_admin_approval),
      version: bundle.trip.version ?? 1,
      createdAt: trip.createdAt.toISOString(),
    },
    isDemoTrip: trip.id === DEMO_TRIP_ID,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    allowDemoLogin: isDemoLoginEnabled(),
    decimals,
    currentUser: {
      userId: viewerUserId,
      role: viewerMember.role,
      displayName: viewerMember.displayName,
    },
    userRooms: viewerRooms.map((r) => ({
      id: r.trip.id,
      name: r.trip.name,
      origin: r.trip.origin,
      destination: r.trip.destination,
      startDate: r.trip.start_date,
      endDate: r.trip.end_date,
      baseCurrency: r.trip.base_currency,
      coverImageUrl: r.trip.cover_image_url ?? null,
      estimatedBudgetMinor: r.trip.estimated_budget_minor ?? null,
      status: r.trip.status,
      role: r.role,
      memberCount: r.memberCount,
      stopCount: r.stopCount,
    })),
    members: members.map((m) => {
      const row = memberRowById.get(m.id);
      const status = row ? resolveMemberStatus(row) : m.leftAt ? 'left' : 'active';
      const owedToOthers = owedToOthersByUser[m.userId] ?? 0;
      const owedByOthers = owedByOthersByUser[m.userId] ?? 0;
      return {
        id: m.id,
        tripId: m.tripId,
        userId: m.userId,
        displayName: m.displayName,
        email: row?.email ?? '',
        avatarUrl: row?.avatar_url ?? null,
        upiId: row?.upi_id ?? null,
        role: m.role,
        status,
        isGuest: Boolean(row?.is_guest),
        guestClaimCode:
          viewerMember.role === 'admin' && status === 'invited'
            ? (row?.guest_claim_code ?? null)
            : null,
        isActive: row ? row.is_active : m.leftAt === null,
        joinedAt: m.joinedAt.toISOString(),
        leftAt: m.leftAt ? m.leftAt.toISOString() : null,
        preferences: row?.preferences ?? [],
        paidMinor: paidByMember[m.userId] ?? 0,
        consumedMinor: consumedByMember[m.userId] ?? 0,
        netMinor: netBalances[m.userId] ?? 0,
        owedToOthersMinor: owedToOthers,
        owedByOthersMinor: owedByOthers,
        paidFormatted: formatMinor(paidByMember[m.userId] ?? 0, trip.baseCurrency, decimals),
        consumedFormatted: formatMinor(
          consumedByMember[m.userId] ?? 0,
          trip.baseCurrency,
          decimals,
        ),
        netFormatted: formatMinor(netBalances[m.userId] ?? 0, trip.baseCurrency, decimals),
        owedToOthersFormatted: formatMinor(owedToOthers, trip.baseCurrency, decimals),
        owedByOthersFormatted: formatMinor(owedByOthers, trip.baseCurrency, decimals),
      };
    }),
    stops: stopsMapped,
    segments: reconciledSegments.map((seg) => {
      const advice = segmentAdviceById[seg.id] ?? {
        status: 'ok' as const,
        message: null,
        suggestedDepartureIso: null,
        suggestedArrivalIso: null,
      };
      return {
        id: seg.id,
        tripId: seg.trip_id,
        fromStopId: seg.from_stop_id,
        toStopId: seg.to_stop_id,
        fromStopName: stopNameById.get(seg.from_stop_id) ?? seg.from_stop_id,
        toStopName: stopNameById.get(seg.to_stop_id) ?? seg.to_stop_id,
        position: seg.position,
        travelMode: seg.travel_mode,
        distanceKm: seg.distance_km,
        travelMinutes: seg.travel_minutes,
        estimatedCostMinor: seg.estimated_cost_minor,
        estimatedCostFormatted:
          seg.estimated_cost_minor !== null
            ? formatMinor(seg.estimated_cost_minor, trip.baseCurrency, decimals)
            : '',
        perPersonCostMinor:
          seg.estimated_cost_minor !== null
            ? Math.round(seg.estimated_cost_minor / activeTravelerCount)
            : null,
        perPersonCostFormatted:
          seg.estimated_cost_minor !== null
            ? formatMinor(
                Math.round(seg.estimated_cost_minor / activeTravelerCount),
                trip.baseCurrency,
                decimals,
              )
            : '',
        fareBasis: getSegmentFareBasis(seg.travel_mode),
        travelerCount: activeTravelerCount,
        notes: seg.notes ?? '',
        adviceStatus: advice.status,
        adviceMessage: advice.message,
        suggestedDepartureIso: advice.suggestedDepartureIso,
        suggestedArrivalIso: advice.suggestedArrivalIso,
      };
    }),
    scheduleConflicts: conflicts,
    itineraryVersions: (bundle.itineraryVersions ?? []).map((v) => {
      const sumCost = v.segments_snapshot.reduce(
        (acc, seg) => acc + (seg.estimated_cost_minor ?? 0),
        0,
      );
      const sumDist = v.segments_snapshot.reduce(
        (acc, seg) => acc + (seg.distance_km ?? 0),
        0,
      );
      return {
        id: v.id,
        versionNumber: v.version_number,
        label: v.label,
        createdByUserId: v.created_by_user_id,
        createdByName: v.created_by_name,
        createdAt: v.created_at,
        stopCount: v.stops_snapshot.length,
        totalDistanceKm: sumDist,
        estimatedCostFormatted: formatMinor(sumCost, trip.baseCurrency, decimals),
      };
    }),
    overview: {
      dayCount,
      estimatedBudgetMinor,
      estimatedBudgetFormatted:
        estimatedBudgetMinor !== null
          ? formatMinor(estimatedBudgetMinor, trip.baseCurrency, decimals)
          : null,
      budgetRemainingFormatted:
        budgetRemainingMinor !== null
          ? formatMinor(Math.abs(budgetRemainingMinor), trip.baseCurrency, decimals)
          : null,
      isOverBudget,
      activeParticipants,
      invitedParticipants,
      leftParticipants,
      upcomingStop: upcomingStopDto,
      nextActivity:
        upcomingStopDto?.notes ||
        (upcomingStopDto
          ? `Arrive at ${upcomingStopDto.name}`
          : 'Add your first destination stop'),
      pendingSettlementCount: transfers.length,
      pendingSettlementTotalMinor,
      pendingSettlementTotalFormatted: formatMinor(
        pendingSettlementTotalMinor,
        trip.baseCurrency,
        decimals,
      ),
      totalRouteDistanceKm,
      totalRouteMinutes,
      totalTransportCostMinor,
      totalTransportCostFormatted: formatMinor(
        totalTransportCostMinor,
        trip.baseCurrency,
        decimals,
      ),
      recentActivity,
      health,
    },
    expenses: expenses.map((e) => {
      const raw = expenseRowById.get(e.id);
      const entry = ledgerByExpenseId.get(e.id);
      const shares = entry?.shares ?? {};
      const formattedShares = Object.fromEntries(
        Object.entries(shares).map(([uid, minor]) => [
          uid,
          {
            minor,
            formatted: formatMinor(minor, trip.baseCurrency, decimals),
            displayName: memberById.get(uid)?.displayName ?? uid,
          },
        ]),
      );

      const contribs =
        raw?.contributions && Object.keys(raw.contributions).length > 0
          ? raw.contributions
          : null;
      const formattedContributions = contribs
        ? Object.entries(contribs)
            .filter(([, minor]) => minor > 0)
            .map(([uid, minor]) => ({
              userId: uid,
              displayName: memberById.get(uid)?.displayName ?? uid,
              amountMinor: minor,
              formatted: formatMinor(minor, trip.baseCurrency, decimals),
            }))
        : undefined;

      // Primary creditor (recipient for reimbursements)
      const recipientUserId = contribs
        ? Object.entries(contribs).sort((a, b) => b[1] - a[1])[0]?.[0] ?? e.paidBy
        : e.paidBy;
      const recipientName = memberById.get(recipientUserId)?.displayName ?? recipientUserId;

      const shareConfirmations = Object.entries(shares)
        .filter(([uid, shareMinor]) => {
          const paidOnThis = contribs ? (contribs[uid] ?? 0) : uid === e.paidBy ? e.amountMinor : 0;
          return shareMinor - paidOnThis > 0 && uid !== recipientUserId;
        })
        .map(([uid, shareMinor]) => {
          const paidOnThis = contribs ? (contribs[uid] ?? 0) : uid === e.paidBy ? e.amountMinor : 0;
          const owingMinor = Math.max(0, shareMinor - paidOnThis);
          const stored = raw?.share_confirmations?.[uid];
          return {
            debtorUserId: uid,
            debtorName: memberById.get(uid)?.displayName ?? uid,
            recipientUserId: stored?.recipientUserId ?? recipientUserId,
            recipientName:
              memberById.get(stored?.recipientUserId ?? recipientUserId)?.displayName ??
              recipientName,
            amountMinor: owingMinor,
            amountFormatted: formatMinor(owingMinor, trip.baseCurrency, decimals),
            status: stored?.status ?? ('unpaid' as const),
            markedPaidAt: stored?.markedPaidAt ?? null,
            confirmedAt: stored?.confirmedAt ?? null,
            note: stored?.note ?? null,
          };
        });

      const isDone =
        shareConfirmations.length > 0 &&
        shareConfirmations.every((s) => s.status === 'confirmed_received');

      return {
        id: e.id,
        tripId: e.tripId,
        title: e.title,
        amountMinor: e.amountMinor,
        amountFormatted: formatMinor(e.amountMinor, trip.baseCurrency, decimals),
        category: e.category,
        occurredAt: e.occurredAt.toISOString(),
        paidBy: e.paidBy,
        paidByName: memberById.get(e.paidBy)?.displayName ?? e.paidBy,
        contributions: contribs,
        formattedContributions,
        splitMode: e.splitMode,
        participantIds: e.participantIds,
        exactShares: e.exactShares,
        overrideUserIds: e.overrideUserIds,
        description: raw?.description ?? null,
        receiptUrl: raw?.receipt_url ?? null,
        stopId: raw?.stop_id ?? null,
        stopName: raw?.stop_id ? (stopNameById.get(raw.stop_id) ?? null) : null,
        isRecurringOrFixed: Boolean(raw?.is_recurring_or_fixed || e.splitMode === 'fixed_upfront'),
        shareConfirmations,
        isDone,
        version: raw?.version ?? 1,
        updatedAt: raw?.updated_at ?? null,
        createdBy: e.createdBy,
        shares,
        formattedShares,
        excluded: (entry?.excluded ?? []).map((ex) => ({
          ...ex,
          displayName: memberById.get(ex.userId)?.displayName ?? ex.userId,
        })),
      };
    }),
    expenseAuditLogs: (bundle.expenseAuditLogs ?? []).map((a) => ({
      id: a.id,
      expenseId: a.expense_id,
      action: a.action,
      actorUserId: a.actor_user_id,
      actorName: a.actor_name,
      summary: a.summary,
      createdAt: a.created_at,
    })),
    notifications:
      trip.status === 'open'
        ? (bundle.notifications ?? [])
            .filter((n) => !n.target_user_id || n.target_user_id === viewerUserId)
            .slice(0, 30)
            .map((n) => ({
              id: n.id,
              kind: n.kind,
              title: n.title,
              body: n.body,
              actorUserId: n.actor_user_id,
              actorName: n.actor_name,
              targetUserId: n.target_user_id ?? null,
              isRead: n.read_by.includes(viewerUserId),
              createdAt: n.created_at,
            }))
        : [],
    unreadNotificationCount:
      trip.status === 'open'
        ? (bundle.notifications ?? []).filter(
            (n) =>
              (!n.target_user_id || n.target_user_id === viewerUserId) &&
              !n.read_by.includes(viewerUserId),
          ).length
        : 0,
    pendingApprovals: (bundle.pendingApprovals ?? [])
      .filter((p) => p.status === 'pending')
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        targetId: p.target_id,
        title: p.title,
        summary: p.summary,
        requestedByUserId: p.requested_by_user_id,
        requestedByName: p.requested_by_name,
        status: p.status,
        createdAt: p.created_at,
      })),
    settlementPayments: (bundle.settlementPayments ?? []).map((sp) => ({
      id: sp.id,
      fromUserId: sp.from_user_id,
      fromName: memberById.get(sp.from_user_id)?.displayName ?? sp.from_user_id,
      toUserId: sp.to_user_id,
      toName: memberById.get(sp.to_user_id)?.displayName ?? sp.to_user_id,
      amountMinor: sp.amount_minor,
      amountFormatted: formatMinor(sp.amount_minor, trip.baseCurrency, decimals),
      status: sp.status,
      note: sp.note ?? null,
      markedPaidAt: sp.marked_paid_at,
      confirmedAt: sp.confirmed_at ?? null,
    })),
    activityFeed: [
      ...(bundle.expenseAuditLogs ?? []).map((a) => ({
        id: `feed-aud-${a.id}`,
        kind: (a.action.startsWith('share_') ? 'payment' : 'expense') as
          | 'expense'
          | 'payment',
        actorName: a.actor_name,
        description: a.summary,
        createdAt: a.created_at,
      })),
      ...(bundle.expenseAuditLogs ?? []).length === 0
        ? expenses.map((e) => ({
            id: `feed-exp-${e.id}`,
            kind: 'expense' as const,
            actorName: memberById.get(e.paidBy)?.displayName ?? 'Member',
            description: `${memberById.get(e.paidBy)?.displayName ?? 'Member'} added ${formatMinor(e.amountMinor, trip.baseCurrency, decimals)} for ${e.title}`,
            createdAt: expenseRowById.get(e.id)?.created_at ?? e.occurredAt.toISOString(),
          }))
        : [],
      ...stopsMapped
        .filter((s) => s.proposedByName)
        .map((s) => ({
          id: `feed-stop-${s.id}`,
          kind: 'itinerary' as const,
          actorName: s.editedByName ?? s.proposedByName ?? 'Member',
          description: s.editedByName
            ? `${s.editedByName} updated stop ${s.name}`
            : `${s.proposedByName} added ${s.name} as a stop`,
          createdAt: s.updatedAt ?? s.plannedArrival ?? trip.createdAt.toISOString(),
        })),
      ...members.map((m) => ({
        id: `feed-join-${m.id}`,
        kind: 'membership' as const,
        actorName: m.displayName,
        description: `${m.displayName} joined the trip`,
        createdAt: m.joinedAt.toISOString(),
      })),
      ...members
        .filter((m) => m.leftAt !== null)
        .map((m) => ({
          id: `feed-leave-${m.id}`,
          kind: 'membership' as const,
          actorName: m.displayName,
          description: `${m.displayName} left the trip`,
          createdAt: m.leftAt!.toISOString(),
        })),
      ...(bundle.settlementPayments ?? []).map((sp) => {
        const fromName = memberById.get(sp.from_user_id)?.displayName ?? 'Member';
        const toName = memberById.get(sp.to_user_id)?.displayName ?? 'Member';
        const amt = formatMinor(sp.amount_minor, trip.baseCurrency, decimals);
        return {
          id: `feed-sp-${sp.id}`,
          kind: 'payment' as const,
          actorName: sp.status === 'confirmed_received' ? toName : fromName,
          description:
            sp.status === 'confirmed_received'
              ? `${toName} confirmed receiving ${amt} settlement payment from ${fromName}`
              : `${fromName} marked ${amt} settlement payment to ${toName} as paid`,
          createdAt: sp.confirmed_at ?? sp.marked_paid_at,
        };
      }),
      ...(bundle.notifications ?? [])
        .filter((n) => n.kind === 'budget')
        .map((n) => ({
          id: `feed-notif-${n.id}`,
          kind: 'budget' as const,
          actorName: n.actor_name,
          description: `${n.title}: ${n.body}`,
          createdAt: n.created_at,
        })),
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 40),
    upcomingReminders:
      trip.status === 'open'
        ? [
            ...(upcomingStopDto
              ? [
                  {
                    id: `rem-stop-${upcomingStopDto.id}`,
                    stopId: upcomingStopDto.id,
                    title: `Upcoming Stop: ${upcomingStopDto.name}`,
                    detail:
                      upcomingStopDto.notes ||
                      `Scheduled stop #${upcomingStopDto.position + 1} on route`,
                    whenIso: upcomingStopDto.plannedArrival ?? upcomingStopDto.plannedDeparture,
                  },
                ]
              : []),
            ...conflicts.slice(0, 2).map((c, idx) => ({
              id: `rem-conf-${idx}-${c.stopId}`,
              stopId: c.stopId,
              title: 'Schedule Alert',
              detail: c.message,
              whenIso: null,
            })),
          ]
        : [],
    livePresence: trip.status === 'open' ? listTripPresence(trip.id) : [],
    savedSuggestions: bundle.stopSuggestions.map((ss) => ({
      id: ss.id,
      stopId: ss.stop_id,
      stopName: ss.stop_name,
      source: ss.source,
      notice: ss.notice,
      items: ss.items,
      createdAt: ss.created_at,
    })),
    memberLocations: bundle.memberLocations.map((loc) => ({
      id: loc.id,
      userId: loc.user_id,
      displayName: memberById.get(loc.user_id)?.displayName ?? loc.user_id,
      latitude: loc.latitude,
      longitude: loc.longitude,
      statusNote: loc.status_note,
      etaMinutes: loc.eta_minutes,
      targetStopId: loc.target_stop_id,
      updatedAt: loc.updated_at,
    })),
    memories: bundle.memories.map((mem) => ({
      id: mem.id,
      stopId: mem.stop_id,
      stopName: mem.stop_name,
      authorUserId: mem.author_user_id,
      authorName: mem.author_name,
      caption: mem.caption,
      imageUrl: mem.image_url,
      reactions: mem.reactions,
      createdAt: mem.created_at,
    })),
    messages: bundle.messages.map((msg) => ({
      id: msg.id,
      senderUserId: msg.sender_user_id,
      senderName: msg.sender_name,
      body: msg.body,
      kind: msg.kind,
      createdAt: msg.created_at,
    })),
    collab: bundle.collab ??
      (trip.id === DEMO_TRIP_ID
        ? {
            polls: [
              {
                id: 'demo-poll-dinner',
                question: 'Where should we go for dinner tonight in Udaipur?',
                category: 'Restaurant' as const,
                options: [
                  {
                    id: 'opt-rooftop',
                    label: 'Chokhi Courtyard Rooftop Thali',
                    subtitle: 'Live folk music · Sunset view',
                    imageUrl:
                      'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=800&q=80',
                    voterIds: [bundle.members[0]?.user_id ?? viewerUserId],
                  },
                  {
                    id: 'opt-lakeside',
                    label: 'Lake Pichola Lantern Bistro',
                    subtitle: 'Relaxed dinner · Waterfront seating',
                    imageUrl:
                      'https://images.unsplash.com/photo-1615836245337-f5b9b2303f10?auto=format&fit=crop&w=1200&q=80',
                    voterIds: bundle.members[1] ? [bundle.members[1].user_id] : [],
                  },
                ],
                createdByUserId: bundle.members[0]?.user_id ?? viewerUserId,
                createdAt: trip.createdAt.toISOString(),
              },
            ],
            checklist: [
              {
                id: 'demo-chk-1',
                text: 'Download offline maps & Jaipur train e-tickets',
                assignee: 'Everyone',
                done: true,
              },
              {
                id: 'demo-chk-2',
                text: 'Pack power banks & camera batteries',
                assignee: bundle.members[0]?.display_name ?? 'Aman Sharma',
                done: false,
              },
            ],
            announcements: [
              {
                id: 'demo-ann-1',
                authorName: bundle.members[0]?.display_name ?? 'Aman Sharma',
                text: 'Meet at Jaipur Heritage Haveli lobby 15 mins before sunrise departure!',
                createdAt: trip.createdAt.toISOString(),
              },
            ],
          }
        : { polls: [], checklist: [], announcements: [] }),
    dayWiseBreakup,
    settlement: {
      transfers: transfers.map((t) => ({
        ...t,
        fromName: memberById.get(t.fromUserId)?.displayName ?? t.fromUserId,
        toName: memberById.get(t.toUserId)?.displayName ?? t.toUserId,
        formatted: formatMinor(t.amountMinor, trip.baseCurrency, decimals),
      })),
    },
    analytics: {
      totalSpendMinor,
      totalSpendFormatted: formatMinor(totalSpendMinor, trip.baseCurrency, decimals),
      averagePerMemberMinor: averagePerActiveMemberMinor,
      averagePerMemberFormatted: formatMinor(
        averagePerActiveMemberMinor,
        trip.baseCurrency,
        decimals,
      ),
      expenseCount: expenses.length,
      categoryBreakdown,
      dayWiseTrend,
    },
  };
}

export function mapAuthError(err: unknown): { status: number; message: string } {
  if (err instanceof TripClosedError || err instanceof ConcurrencyConflictError) {
    return { status: 409, message: err.message };
  }
  if (err instanceof ForbiddenError) {
    return { status: 403, message: err.message };
  }
  if (err instanceof RangeError || err instanceof Error) {
    const msg = err.message || 'Invalid request';
    // Never leak internal Postgres/filesystem/stack details to clients.
    const looksInternal =
      /\b(ECONNREFUSED|ENOTFOUND|ETIMEDOUT|SQL|syntax error|relation|constraint|ENOENT|EACCES)\b/i.test(
        msg,
      ) || msg.includes('\n');
    if (looksInternal) {
      return { status: 500, message: 'Internal server error' };
    }
    return { status: 400, message: msg };
  }
  return { status: 500, message: 'Unexpected server error' };
}

export { requireActiveMember, requireAdmin, requireOpenTrip };
