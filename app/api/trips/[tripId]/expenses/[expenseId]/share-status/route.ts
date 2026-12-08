import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText, ForbiddenError, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { rowToDomainTrip } from '@/server/schema';
import {
  buildTripWorkspaceDTO,
  emitTripLiveActivity,
  mapAuthError,
  requireRoomActiveMember,
} from '@/server/trip-service';

/**
 * Two-step share confirmation ONLY when the trip is OPEN ("ON and live"):
 * 1) Person X (debtor) marks share Paid (`action: 'mark_paid'`) -> notifies Person Y.
 * 2) Person Y (recipient) confirms Yes Received (`action: 'confirm_received'`) -> notifies Person X
 *    and marks the expense Done once all owing shares are confirmed!
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; expenseId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, expenseId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    action?: 'mark_paid' | 'confirm_received' | 'reject_payment';
    debtorUserId?: string;
    note?: string;
    expectedVersion?: number;
  };

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    // Strict rule: live share payment notifications & confirmation only while trip is OPEN & live
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const wsBefore = buildTripWorkspaceDTO(bundle, user.id, []);
    const expDto = wsBefore.expenses.find((e) => e.id === expenseId);
    const expRow = bundle.expenses.find((e) => e.id === expenseId);
    if (!expDto || !expRow) {
      throw new Error('Expense not found');
    }

    const debtorId = body.debtorUserId || user.id;
    const shareItem = expDto.shareConfirmations.find((s) => s.debtorUserId === debtorId);
    if (!shareItem) {
      throw new Error('No pending share found for this participant on this expense');
    }

    const nowIso = new Date().toISOString();
    const note = cleanText(body.note, 200);

    if (body.action === 'mark_paid') {
      if (user.id !== debtorId && caller.role !== 'admin') {
        throw new ForbiddenError('Only the person who owes this share (or Admin) can mark it Paid');
      }
      await db.updateExpenseShareConfirmation({
        tripId,
        expenseId,
        debtorUserId: debtorId,
        confirmation: {
          debtorUserId: debtorId,
          recipientUserId: shareItem.recipientUserId,
          amountMinor: shareItem.amountMinor,
          status: 'marked_paid',
          markedPaidAt: nowIso,
          confirmedAt: null,
          note,
        },
        expectedVersion: body.expectedVersion,
      });

      await db.createExpenseAudit({
        id: `aud-${randomUUID().slice(0, 8)}`,
        trip_id: tripId,
        expense_id: expenseId,
        action: 'share_marked_paid',
        actor_user_id: user.id,
        actor_name: caller.display_name,
        summary: `${shareItem.debtorName} marked ${shareItem.amountFormatted} Paid to ${shareItem.recipientName} for "${expDto.title}"`,
        created_at: nowIso,
      });

      await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'payment',
        title: `${shareItem.debtorName} paid ${shareItem.amountFormatted}`,
        body: `${shareItem.debtorName} marked their share for "${expDto.title}" as Paid. Tap "Yes, Received" to confirm!`,
        actorUserId: user.id,
        actorName: caller.display_name,
        targetUserId: shareItem.recipientUserId,
        realtimeKind: 'payment',
      });
    } else if (body.action === 'confirm_received') {
      if (user.id !== shareItem.recipientUserId && caller.role !== 'admin') {
        throw new ForbiddenError(
          `Only ${shareItem.recipientName} (or Admin) can confirm receipt of this share`,
        );
      }
      if (shareItem.status === 'unpaid') {
        throw new Error(`${shareItem.debtorName} has not marked this share as Paid yet`);
      }

      await db.updateExpenseShareConfirmation({
        tripId,
        expenseId,
        debtorUserId: debtorId,
        confirmation: {
          debtorUserId: debtorId,
          recipientUserId: shareItem.recipientUserId,
          amountMinor: shareItem.amountMinor,
          status: 'confirmed_received',
          markedPaidAt: shareItem.markedPaidAt ?? nowIso,
          confirmedAt: nowIso,
          note: note ?? shareItem.note ?? null,
        },
        expectedVersion: body.expectedVersion,
      });

      const afterBundle = (await db.getTripBundle(tripId))!;
      const afterDto = buildTripWorkspaceDTO(afterBundle, user.id, []);
      const updatedExp = afterDto.expenses.find((e) => e.id === expenseId);
      const isNowDone = Boolean(updatedExp?.isDone);

      await db.createExpenseAudit({
        id: `aud-${randomUUID().slice(0, 8)}`,
        trip_id: tripId,
        expense_id: expenseId,
        action: 'share_confirmed_received',
        actor_user_id: user.id,
        actor_name: caller.display_name,
        summary: `${shareItem.recipientName} confirmed receipt of ${shareItem.amountFormatted} from ${shareItem.debtorName}${
          isNowDone ? ` — "${expDto.title}" is now DONE!` : ''
        }`,
        created_at: nowIso,
      });

      await emitTripLiveActivity({
        db,
        trip: afterBundle.trip,
        kind: 'payment',
        title: isNowDone ? `Expense Done: ${expDto.title}` : 'Payment confirmed received',
        body: isNowDone
          ? `${shareItem.recipientName} confirmed ${shareItem.debtorName}'s ${shareItem.amountFormatted}. All shares confirmed — expense marked Done!`
          : `${shareItem.recipientName} confirmed receiving ${shareItem.amountFormatted} from ${shareItem.debtorName}.`,
        actorUserId: user.id,
        actorName: caller.display_name,
        targetUserId: isNowDone ? null : debtorId,
        realtimeKind: 'payment',
      });

      const userRooms = await db.listActiveTripsForUser(user.id);
      return NextResponse.json(buildTripWorkspaceDTO((await db.getTripBundle(tripId))!, user.id, userRooms));
    } else if (body.action === 'reject_payment') {
      if (user.id !== shareItem.recipientUserId && caller.role !== 'admin') {
        throw new ForbiddenError('Only the recipient can reset an unreceived payment');
      }
      await db.updateExpenseShareConfirmation({
        tripId,
        expenseId,
        debtorUserId: debtorId,
        confirmation: {
          debtorUserId: debtorId,
          recipientUserId: shareItem.recipientUserId,
          amountMinor: shareItem.amountMinor,
          status: 'unpaid',
          markedPaidAt: null,
          confirmedAt: null,
          note: note ?? 'Payment not yet received',
        },
        expectedVersion: body.expectedVersion,
      });
      await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'payment',
        title: 'Payment not confirmed yet',
        body: `${shareItem.recipientName} asked to re-check ${shareItem.amountFormatted} for "${expDto.title}".`,
        actorUserId: user.id,
        actorName: caller.display_name,
        targetUserId: debtorId,
        realtimeKind: 'payment',
      });
    } else {
      return NextResponse.json({ error: 'Invalid share status action' }, { status: 400 });
    }

    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
