import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  buildLedger,
  ForbiddenError,
  parseMoneyToMinor,
  requireOpenTrip,
  sumMinor,
  validateExpense,
} from '@/src/index';
import type { Minor } from '@/src/domain/types';
import { getCurrentUser, validateAvatarUrl } from '@/server/auth';
import { getDb } from '@/server/db';
import { reconcileRouteSegments } from '@/server/route-segments';
import { rowToDomainExpense, rowToDomainMember, rowToDomainTrip, type ExpenseRow } from '@/server/schema';
import {
  buildExpenseSplitsFromLedger,
  buildTripWorkspaceDTO,
  currencyDecimals,
  emitTripLiveActivity,
  mapAuthError,
  requireRoomAdmin,
} from '@/server/trip-service';

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; approvalId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, approvalId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    decision?: 'approved' | 'rejected';
  };
  if (body.decision !== 'approved' && body.decision !== 'rejected') {
    return NextResponse.json({ error: 'Decision must be approved or rejected' }, { status: 400 });
  }

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const admin = requireRoomAdmin(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const resolved = await db.resolvePendingApproval({
      tripId,
      approvalId,
      status: body.decision,
      resolvedByName: admin.display_name,
    });

    if (body.decision === 'approved') {
      if (resolved.kind === 'expense_delete') {
        const exp = bundle.expenses.find((e) => e.id === resolved.target_id);
        if (exp) {
          await db.deleteExpense(tripId, exp.id);
          await db.createExpenseAudit({
            id: `aud-${randomUUID().slice(0, 8)}`,
            trip_id: tripId,
            expense_id: exp.id,
            action: 'deleted',
            actor_user_id: user.id,
            actor_name: admin.display_name,
            summary: `${admin.display_name} approved deleting "${exp.title}" (requested by ${resolved.requested_by_name})`,
            created_at: new Date().toISOString(),
          });
        }
      } else if (resolved.kind === 'expense_edit') {
        const existing = bundle.expenses.find((e) => e.id === resolved.target_id);
        if (existing) {
          const p = resolved.payload;
          const decimals = currencyDecimals(bundle.trip.base_currency);
          const candidate = {
            title: p.title !== undefined ? p.title : existing.title,
            amount:
              p.amount !== undefined
                ? p.amount
                : String(existing.amount_minor / Math.pow(10, decimals)),
            category: p.category !== undefined ? p.category : existing.category,
            occurredAt: p.occurredAt !== undefined ? p.occurredAt : existing.incurred_at,
            paidBy: p.paidBy !== undefined ? p.paidBy : existing.paid_by,
            splitMode: p.splitMode !== undefined ? p.splitMode : existing.split_type,
            participantIds:
              p.participantIds !== undefined ? p.participantIds : existing.participant_ids,
            exactShares: p.exactShares !== undefined ? p.exactShares : existing.exact_shares,
            overrideUserIds:
              p.overrideUserIds !== undefined ? p.overrideUserIds : existing.override_user_ids,
          };
          const validation = validateExpense(candidate, decimals);
          if (!validation.ok) throw new Error(validation.errors.join('. '));
          const input = validation.value;
          const members = bundle.members.map(rowToDomainMember);

          let contributions = existing.contributions ?? null;
          let paidBy = input.paidBy;
          if (p.contributions && typeof p.contributions === 'object') {
            const parsed: Record<string, Minor> = {};
            for (const [uid, val] of Object.entries(p.contributions as Record<string, unknown>)) {
              const m = parseMoneyToMinor(String(val ?? '0'), decimals);
              if (m > 0) parsed[uid] = m;
            }
            if (Object.keys(parsed).length > 0 && sumMinor(Object.values(parsed)) === input.amountMinor) {
              contributions = parsed;
              paidBy = Object.entries(parsed).sort((a, b) => b[1] - a[1])[0]?.[0] ?? input.paidBy;
            }
          }

          const updatedRow: ExpenseRow = {
            ...existing,
            title: input.title,
            amount_minor: input.amountMinor,
            category: input.category,
            incurred_at: input.occurredAt.toISOString(),
            paid_by: paidBy,
            contributions,
            split_type: input.splitMode,
            participant_ids: input.participantIds,
            exact_shares: input.exactShares ?? null,
            admin_override_membership: input.overrideUserIds.length > 0,
            override_user_ids: input.overrideUserIds,
            receipt_url: p.receiptUrl ? validateAvatarUrl(p.receiptUrl) : existing.receipt_url ?? null,
          };
          const candidateExpenses = bundle.expenses.map((e) =>
            rowToDomainExpense(e.id === existing.id ? updatedRow : e),
          );
          buildLedger(candidateExpenses, members);
          const splits = buildExpenseSplitsFromLedger(updatedRow, members, candidateExpenses);
          await db.updateExpenseWithSplitsOcc({ tripId, expense: updatedRow, splits });
          await db.createExpenseAudit({
            id: `aud-${randomUUID().slice(0, 8)}`,
            trip_id: tripId,
            expense_id: existing.id,
            action: 'edited',
            actor_user_id: user.id,
            actor_name: admin.display_name,
            summary: `${admin.display_name} approved edit to "${updatedRow.title}" (requested by ${resolved.requested_by_name})`,
            created_at: new Date().toISOString(),
          });
        }
      } else if (resolved.kind === 'stop_delete') {
        const remaining = bundle.stops
          .filter((s) => s.id !== resolved.target_id)
          .sort((a, b) => a.position - b.position)
          .map((s, idx) => ({ ...s, position: idx }));
        const { segments, syncedStops } = reconcileRouteSegments({
          tripId,
          stops: remaining,
          existingSegments: bundle.segments,
          baseCurrency: bundle.trip.base_currency,
        });
        await db.replaceTripRoute(tripId, syncedStops, segments);
      }
    }

    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'approval',
      title: `Request ${body.decision}`,
      body: `${admin.display_name} ${body.decision} "${resolved.title}"`,
      actorUserId: user.id,
      actorName: admin.display_name,
      targetUserId: resolved.requested_by_user_id,
      realtimeKind: 'approval',
    });

    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
