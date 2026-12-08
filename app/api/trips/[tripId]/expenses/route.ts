import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  buildLedger,
  cleanText,
  ForbiddenError,
  formatMinor,
  requireOpenTrip,
  validateExpense,
} from '@/src/index';
import { getCurrentUser, validateAvatarUrl } from '@/server/auth';
import { getDb } from '@/server/db';
import {
  rowToDomainExpense,
  rowToDomainMember,
  rowToDomainTrip,
  type ExpenseRow,
} from '@/server/schema';
import {
  buildExpenseSplitsFromLedger,
  buildTripWorkspaceDTO,
  checkAndEmitBudgetAlert,
  currencyDecimals,
  emitTripLiveActivity,
  mapAuthError,
  parseExpenseContributions,
  requireRoomActiveMember,
  requireRoomAdmin,
} from '@/server/trip-service';

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const members = bundle.members.map(rowToDomainMember);
    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const decimals = currencyDecimals(bundle.trip.base_currency);
    const validation = validateExpense(body, decimals);
    if (!validation.ok) {
      throw new Error(validation.errors.join('. '));
    }
    const input = validation.value;

    if (input.overrideUserIds.length > 0) {
      requireRoomAdmin(bundle, user.id);
    }

    const memberIds = new Set(members.map((m) => m.userId));
    if (!memberIds.has(input.paidBy)) {
      throw new Error('Selected payer is not a member of this trip');
    }
    for (const pid of input.participantIds) {
      if (!memberIds.has(pid)) {
        throw new Error(`Participant "${pid}" is not a member of this trip`);
      }
    }

    // Optional multi-payer contributions extension (sum must equal amountMinor)
    const { contributions, paidBy: effectivePaidBy } = parseExpenseContributions({
      rawContributions: body.contributions,
      amountMinor: input.amountMinor,
      fallbackPaidBy: input.paidBy,
      memberIds,
      decimals,
    });

    const description = cleanText(body.description, 500);
    const receiptUrl =
      body.receiptUrl !== undefined && body.receiptUrl !== null && String(body.receiptUrl).trim() !== ''
        ? validateAvatarUrl(body.receiptUrl)
        : null;
    const stopId =
      typeof body.stopId === 'string' && bundle.stops.some((s) => s.id === body.stopId)
        ? body.stopId
        : null;
    const isRecurringOrFixed = Boolean(
      body.isRecurringOrFixed || input.splitMode === 'fixed_upfront',
    );

    const nowIso = new Date().toISOString();
    const expenseRow: ExpenseRow = {
      id: `exp-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      title: input.title,
      amount_minor: input.amountMinor,
      category: input.category,
      incurred_at: input.occurredAt.toISOString(),
      paid_by: effectivePaidBy,
      contributions,
      split_type: input.splitMode,
      participant_ids: input.participantIds,
      exact_shares: input.exactShares ?? null,
      admin_override_membership: input.overrideUserIds.length > 0,
      override_user_ids: input.overrideUserIds,
      description,
      receipt_url: receiptUrl,
      stop_id: stopId,
      is_recurring_or_fixed: isRecurringOrFixed,
      share_confirmations: {},
      version: 1,
      created_by: user.id,
      created_at: nowIso,
      updated_at: null,
    };

    const existingDomainExpenses = bundle.expenses.map(rowToDomainExpense);
    const candidateDomainExpenses = [
      ...existingDomainExpenses,
      rowToDomainExpense(expenseRow),
    ];

    buildLedger(candidateDomainExpenses, members);
    const splits = buildExpenseSplitsFromLedger(
      expenseRow,
      members,
      candidateDomainExpenses,
    );

    await db.createExpenseWithSplits(expenseRow, splits);
    const formattedAmt = formatMinor(input.amountMinor, bundle.trip.base_currency, decimals);
    await db.createExpenseAudit({
      id: `aud-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      expense_id: expenseRow.id,
      action: 'created',
      actor_user_id: user.id,
      actor_name: caller.display_name,
      summary: `${caller.display_name} added "${input.title}" (${formattedAmt})`,
      created_at: nowIso,
    });

    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'expense',
      title: 'New expense added',
      body: `${caller.display_name} added "${input.title}" (${formattedAmt})`,
      actorUserId: user.id,
      actorName: caller.display_name,
      realtimeKind: 'expense',
    });

    await checkAndEmitBudgetAlert({
      db,
      tripId,
      actorUserId: user.id,
      actorName: caller.display_name,
    });

    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(
      buildTripWorkspaceDTO(updatedBundle, user.id, userRooms),
      { status: 201 },
    );
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
