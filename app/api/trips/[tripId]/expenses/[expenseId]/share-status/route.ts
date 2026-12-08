import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText, ForbiddenError, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import {
  rowToDomainTrip,
  type ExpenseAuditRow,
  type ExpenseShareConfirmation,
} from '@/server/schema';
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
    const [bundle, userRooms] = await Promise.all([
      db.getTripBundle(tripId),
      db.listActiveTripsForUser(user.id),
    ]);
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
    let nextConfirmation: ExpenseShareConfirmation;
    let auditEntry: ExpenseAuditRow | null = null;
    let notifParams: {
      title: string;
      body: string;
      targetUserId: string | null;
    };

    if (body.action === 'mark_paid') {
      if (user.id !== debtorId && caller.role !== 'admin') {
        throw new ForbiddenError('Only the person who owes this share (or Admin) can mark it Paid');
      }
      nextConfirmation = {
        debtorUserId: debtorId,
        recipientUserId: shareItem.recipientUserId,
        amountMinor: shareItem.amountMinor,
        status: 'marked_paid',
        markedPaidAt: nowIso,
        confirmedAt: null,
        note,
      };
      auditEntry = {
        id: `aud-${randomUUID().slice(0, 8)}`,
        trip_id: tripId,
        expense_id: expenseId,
        action: 'share_marked_paid',
        actor_user_id: user.id,
        actor_name: caller.display_name,
        summary: `${shareItem.debtorName} marked ${shareItem.amountFormatted} Paid to ${shareItem.recipientName} for "${expDto.title}"`,
        created_at: nowIso,
      };
      notifParams = {
        title: `${shareItem.debtorName} paid ${shareItem.amountFormatted}`,
        body: `${shareItem.debtorName} marked their share for "${expDto.title}" as Paid. Tap "Yes, Received" to confirm!`,
        targetUserId: shareItem.recipientUserId,
      };
    } else if (body.action === 'confirm_received') {
      if (user.id !== shareItem.recipientUserId && caller.role !== 'admin') {
        throw new ForbiddenError(
          `Only ${shareItem.recipientName} (or Admin) can confirm receipt of this share`,
        );
      }
      if (shareItem.status === 'unpaid') {
        throw new Error(`${shareItem.debtorName} has not marked this share as Paid yet`);
      }

      nextConfirmation = {
        debtorUserId: debtorId,
        recipientUserId: shareItem.recipientUserId,
        amountMinor: shareItem.amountMinor,
        status: 'confirmed_received',
        markedPaidAt: shareItem.markedPaidAt ?? nowIso,
        confirmedAt: nowIso,
        note: note ?? shareItem.note ?? null,
      };
      const isNowDone =
        expDto.shareConfirmations.length > 0 &&
        expDto.shareConfirmations.every((s) =>
          s.debtorUserId === debtorId ? true : s.status === 'confirmed_received',
        );
      auditEntry = {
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
      };
      notifParams = {
        title: isNowDone ? `Expense Done: ${expDto.title}` : 'Payment confirmed received',
        body: isNowDone
          ? `${shareItem.recipientName} confirmed ${shareItem.debtorName}'s ${shareItem.amountFormatted}. All shares confirmed — expense marked Done!`
          : `${shareItem.recipientName} confirmed receiving ${shareItem.amountFormatted} from ${shareItem.debtorName}.`,
        targetUserId: isNowDone ? null : debtorId,
      };
    } else if (body.action === 'reject_payment') {
      if (user.id !== shareItem.recipientUserId && caller.role !== 'admin') {
        throw new ForbiddenError('Only the recipient can reset an unreceived payment');
      }
      nextConfirmation = {
        debtorUserId: debtorId,
        recipientUserId: shareItem.recipientUserId,
        amountMinor: shareItem.amountMinor,
        status: 'unpaid',
        markedPaidAt: null,
        confirmedAt: null,
        note: note ?? 'Payment not yet received',
      };
      notifParams = {
        title: 'Payment not confirmed yet',
        body: `${shareItem.recipientName} asked to re-check ${shareItem.amountFormatted} for "${expDto.title}".`,
        targetUserId: debtorId,
      };
    } else {
      return NextResponse.json({ error: 'Invalid share status action' }, { status: 400 });
    }

    await db.updateExpenseShareConfirmation({
      tripId,
      expenseId,
      debtorUserId: debtorId,
      confirmation: nextConfirmation,
      expectedVersion: body.expectedVersion,
    });

    const [, notif] = await Promise.all([
      auditEntry ? db.createExpenseAudit(auditEntry) : Promise.resolve(),
      emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'payment',
        title: notifParams.title,
        body: notifParams.body,
        actorUserId: user.id,
        actorName: caller.display_name,
        targetUserId: notifParams.targetUserId,
        realtimeKind: 'payment',
      }),
    ]);

    // Update in-memory bundle cleanly instead of running a second 15-table getTripBundle round-trip
    expRow.share_confirmations = {
      ...(expRow.share_confirmations ?? {}),
      [debtorId]: nextConfirmation,
    };
    expRow.version = (expRow.version ?? 1) + 1;
    expRow.updated_at = nowIso;
    bundle.trip.version = (bundle.trip.version ?? 1) + 1;
    if (auditEntry) bundle.expenseAuditLogs = [auditEntry, ...bundle.expenseAuditLogs];
    if (notif) bundle.notifications = [notif, ...bundle.notifications];

    return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
