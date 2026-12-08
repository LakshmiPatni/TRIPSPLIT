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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string; expenseId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, expenseId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const existing = bundle.expenses.find((e) => e.id === expenseId);
    if (!existing) {
      throw new Error('Expense not found');
    }
    if (caller.role !== 'admin' && existing.created_by !== user.id) {
      throw new ForbiddenError(
        'Only a trip admin or the expense creator can edit this expense',
      );
    }

    const expectedVersion =
      typeof body.expectedVersion === 'number' ? body.expectedVersion : undefined;

    // Optional Admin Approval gate for sensitive changes when enabled
    if (bundle.trip.require_admin_approval && caller.role !== 'admin') {
      const approvalId = `apr-${randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      await db.createPendingApproval({
        id: approvalId,
        trip_id: tripId,
        kind: 'expense_edit',
        target_id: expenseId,
        title: `Edit Expense: ${existing.title}`,
        summary: `${caller.display_name} requested changes to "${existing.title}"`,
        payload: body,
        requested_by_user_id: user.id,
        requested_by_name: caller.display_name,
        status: 'pending',
        created_at: nowIso,
      });
      await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'approval',
        title: 'Admin approval requested',
        body: `${caller.display_name} requested to edit "${existing.title}"`,
        actorUserId: user.id,
        actorName: caller.display_name,
        realtimeKind: 'approval',
      });
      const updatedBundle = (await db.getTripBundle(tripId))!;
      const userRooms = await db.listActiveTripsForUser(user.id);
      return NextResponse.json(
        {
          ...buildTripWorkspaceDTO(updatedBundle, user.id, userRooms),
          pendingApproval: true,
        },
        { status: 202 },
      );
    }

    const members = bundle.members.map(rowToDomainMember);
    const decimals = currencyDecimals(bundle.trip.base_currency);
    const candidatePayload = {
      title: body.title !== undefined ? body.title : existing.title,
      amount:
        body.amount !== undefined
          ? body.amount
          : String(existing.amount_minor / Math.pow(10, decimals)),
      category: body.category !== undefined ? body.category : existing.category,
      occurredAt: body.occurredAt !== undefined ? body.occurredAt : existing.incurred_at,
      paidBy: body.paidBy !== undefined ? body.paidBy : existing.paid_by,
      splitMode: body.splitMode !== undefined ? body.splitMode : existing.split_type,
      participantIds:
        body.participantIds !== undefined ? body.participantIds : existing.participant_ids,
      exactShares:
        body.exactShares !== undefined ? body.exactShares : existing.exact_shares,
      overrideUserIds:
        body.overrideUserIds !== undefined ? body.overrideUserIds : existing.override_user_ids,
    };

    const validation = validateExpense(candidatePayload, decimals);
    if (!validation.ok) {
      throw new Error(validation.errors.join('. '));
    }
    const input = validation.value;
    if (input.overrideUserIds.length > 0) {
      requireRoomAdmin(bundle, user.id);
    }

    const memberIds = new Set(members.map((m) => m.userId));
    let contributions = existing.contributions ?? null;
    let effectivePaidBy = input.paidBy;
    if (body.contributions !== undefined) {
      const parsed = parseExpenseContributions({
        rawContributions: body.contributions,
        amountMinor: input.amountMinor,
        fallbackPaidBy: input.paidBy,
        memberIds,
        decimals,
      });
      contributions = parsed.contributions;
      effectivePaidBy = parsed.paidBy;
    }

    const updatedRow: ExpenseRow = {
      ...existing,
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
      description:
        body.description !== undefined
          ? cleanText(body.description, 500)
          : (existing.description ?? null),
      receipt_url:
        body.receiptUrl !== undefined
          ? body.receiptUrl
            ? validateAvatarUrl(body.receiptUrl)
            : null
          : (existing.receipt_url ?? null),
      stop_id:
        body.stopId !== undefined
          ? typeof body.stopId === 'string' && bundle.stops.some((s) => s.id === body.stopId)
            ? body.stopId
            : null
          : (existing.stop_id ?? null),
      is_recurring_or_fixed:
        body.isRecurringOrFixed !== undefined
          ? Boolean(body.isRecurringOrFixed || input.splitMode === 'fixed_upfront')
          : Boolean(existing.is_recurring_or_fixed || input.splitMode === 'fixed_upfront'),
      updated_at: new Date().toISOString(),
    };

    const candidateExpenses = bundle.expenses.map((e) =>
      rowToDomainExpense(e.id === expenseId ? updatedRow : e),
    );
    buildLedger(candidateExpenses, members);
    const splits = buildExpenseSplitsFromLedger(updatedRow, members, candidateExpenses);

    await db.updateExpenseWithSplitsOcc({
      tripId,
      expense: updatedRow,
      splits,
      expectedVersion,
    });

    const formattedAmt = formatMinor(input.amountMinor, bundle.trip.base_currency, decimals);
    const nowIso = new Date().toISOString();
    await db.createExpenseAudit({
      id: `aud-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      expense_id: expenseId,
      action: 'edited',
      actor_user_id: user.id,
      actor_name: caller.display_name,
      summary: `${caller.display_name} edited "${input.title}" (${formattedAmt})`,
      created_at: nowIso,
    });

    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'expense',
      title: 'Expense updated',
      body: `${caller.display_name} updated "${input.title}" (${formattedAmt})`,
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
    return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string; expenseId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, expenseId } = await context.params;
  const url = new URL(request.url);
  const verQuery = url.searchParams.get('expectedVersion');
  const expectedVersion = verQuery ? Number(verQuery) : undefined;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const expense = bundle.expenses.find((e) => e.id === expenseId);
    if (!expense) {
      throw new Error('Expense not found');
    }
    if (caller.role !== 'admin' && expense.created_by !== user.id) {
      throw new ForbiddenError(
        'Only a trip admin or the expense creator can delete this expense',
      );
    }

    if (bundle.trip.require_admin_approval && caller.role !== 'admin') {
      const nowIso = new Date().toISOString();
      await db.createPendingApproval({
        id: `apr-${randomUUID().slice(0, 8)}`,
        trip_id: tripId,
        kind: 'expense_delete',
        target_id: expenseId,
        title: `Delete Expense: ${expense.title}`,
        summary: `${caller.display_name} requested to delete "${expense.title}"`,
        payload: { expectedVersion },
        requested_by_user_id: user.id,
        requested_by_name: caller.display_name,
        status: 'pending',
        created_at: nowIso,
      });
      await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'approval',
        title: 'Admin approval requested',
        body: `${caller.display_name} requested to delete "${expense.title}"`,
        actorUserId: user.id,
        actorName: caller.display_name,
        realtimeKind: 'approval',
      });
      const updatedBundle = (await db.getTripBundle(tripId))!;
      const userRooms = await db.listActiveTripsForUser(user.id);
      return NextResponse.json(
        {
          ...buildTripWorkspaceDTO(updatedBundle, user.id, userRooms),
          pendingApproval: true,
        },
        { status: 202 },
      );
    }

    await db.deleteExpense(tripId, expenseId, expectedVersion);
    const nowIso = new Date().toISOString();
    await db.createExpenseAudit({
      id: `aud-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      expense_id: expenseId,
      action: 'deleted',
      actor_user_id: user.id,
      actor_name: caller.display_name,
      summary: `${caller.display_name} deleted "${expense.title}"`,
      created_at: nowIso,
    });

    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'expense',
      title: 'Expense removed',
      body: `${caller.display_name} removed "${expense.title}"`,
      actorUserId: user.id,
      actorName: caller.display_name,
      realtimeKind: 'expense',
    });

    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
