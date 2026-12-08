import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText, ForbiddenError, formatMinor, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { rowToDomainTrip, type SettlementPaymentRow } from '@/server/schema';
import {
  buildTripWorkspaceDTO,
  currencyDecimals,
  emitTripLiveActivity,
  mapAuthError,
  requireRoomActiveMember,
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
  const body = (await request.json().catch(() => ({}))) as {
    action?: 'request_payment' | 'mark_paid' | 'confirm_received' | 'reject_payment';
    paymentId?: string;
    fromUserId?: string;
    toUserId?: string;
    amountMinor?: number;
    note?: string;
  };

  try {
    const db = await getDb();
    const [bundle, userRooms] = await Promise.all([
      db.getTripBundle(tripId),
      db.listActiveTripsForUser(user.id),
    ]);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));
    const decimals = currencyDecimals(bundle.trip.base_currency);
    const nowIso = new Date().toISOString();

    if (body.action === 'request_payment') {
      const fromUserId = String(body.fromUserId ?? '');
      const toUserId = String(body.toUserId ?? caller.user_id);
      const amountMinor = Math.round(Number(body.amountMinor ?? 0));
      const debtor = bundle.members.find((m) => m.user_id === fromUserId);
      const creditor = bundle.members.find((m) => m.user_id === toUserId);
      if (!debtor || !creditor || amountMinor <= 0) {
        throw new Error('Invalid payment request details');
      }
      if (caller.user_id !== creditor.user_id && caller.role !== 'admin') {
        throw new ForbiddenError('Only the creditor or admin can send a payment reminder');
      }
      const formatted = formatMinor(amountMinor, bundle.trip.base_currency, decimals);
      const notif = await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'payment',
        title: 'Settlement payment requested',
        body: `${caller.display_name} requested ${formatted} settlement payment from ${debtor.display_name} -> ${creditor.display_name}.`,
        actorUserId: user.id,
        actorName: caller.display_name,
        targetUserId: debtor.user_id,
        realtimeKind: 'payment',
      });
      if (notif) bundle.notifications = [notif, ...bundle.notifications];
      return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms));
    }

    if (body.action === 'mark_paid') {
      const fromUserId = String(body.fromUserId ?? caller.user_id);
      const toUserId = String(body.toUserId ?? '');
      const amountMinor = Math.round(Number(body.amountMinor ?? 0));
      if (!fromUserId || !toUserId || fromUserId === toUserId || amountMinor <= 0) {
        throw new Error('Invalid settlement transfer details');
      }
      if (fromUserId !== caller.user_id && caller.role !== 'admin') {
        throw new ForbiddenError('Only the payer (or Admin) can mark this transfer paid');
      }
      const creditor = bundle.members.find((m) => m.user_id === toUserId);
      const debtor = bundle.members.find((m) => m.user_id === fromUserId);
      if (!creditor || !debtor) {
        throw new Error('Transfer member not found');
      }

      const existingPending = (bundle.settlementPayments ?? []).find(
        (p) =>
          p.from_user_id === fromUserId &&
          p.to_user_id === toUserId &&
          p.status === 'marked_paid',
      );
      if (existingPending) {
        throw new Error('This transfer is already awaiting payee confirmation.');
      }

      const row: SettlementPaymentRow = {
        id: `sp-${randomUUID().slice(0, 8)}`,
        trip_id: tripId,
        from_user_id: fromUserId,
        to_user_id: toUserId,
        amount_minor: amountMinor,
        status: 'marked_paid',
        note: cleanText(body.note, 200) || null,
        marked_paid_at: nowIso,
        confirmed_at: null,
        created_at: nowIso,
      };
      await db.upsertSettlementPayment(row);

      const formatted = formatMinor(amountMinor, bundle.trip.base_currency, decimals);
      const notif = await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'payment',
        title: 'Settlement payment marked completed',
        body: `${debtor.display_name} marked ${formatted} to ${creditor.display_name} as paid — please confirm receipt.`,
        actorUserId: user.id,
        actorName: caller.display_name,
        targetUserId: creditor.user_id,
        realtimeKind: 'payment',
      });

      bundle.settlementPayments = [row, ...(bundle.settlementPayments ?? [])];
      bundle.trip.version = (bundle.trip.version ?? 1) + 1;
      if (notif) bundle.notifications = [notif, ...bundle.notifications];
      return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms));
    }

    if (body.action === 'confirm_received' || body.action === 'reject_payment') {
      const payment = (bundle.settlementPayments ?? []).find(
        (p) => p.id === body.paymentId,
      );
      if (!payment) {
        throw new Error('Settlement payment record not found');
      }
      if (payment.to_user_id !== caller.user_id && caller.role !== 'admin') {
        throw new ForbiddenError('Only the receiving payee (or Admin) can confirm receipt');
      }
      if (payment.status !== 'marked_paid') {
        throw new Error('This settlement payment is not awaiting confirmation.');
      }

      const nextStatus =
        body.action === 'confirm_received' ? 'confirmed_received' : 'rejected';
      const updatedPayment: SettlementPaymentRow = {
        ...payment,
        status: nextStatus,
        confirmed_at: nextStatus === 'confirmed_received' ? nowIso : null,
      };
      await db.upsertSettlementPayment(updatedPayment);

      const debtor = bundle.members.find((m) => m.user_id === payment.from_user_id);
      const formatted = formatMinor(payment.amount_minor, bundle.trip.base_currency, decimals);
      const notif = await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'payment',
        title:
          nextStatus === 'confirmed_received'
            ? 'Settlement payment confirmed'
            : 'Settlement payment returned',
        body:
          nextStatus === 'confirmed_received'
            ? `${caller.display_name} confirmed receiving ${formatted} from ${debtor?.display_name ?? 'member'}! Balances recalculated.`
            : `${caller.display_name} noted ${formatted} from ${debtor?.display_name ?? 'member'} was not received yet.`,
        actorUserId: user.id,
        actorName: caller.display_name,
        targetUserId: payment.from_user_id,
        realtimeKind: 'payment',
      });

      bundle.settlementPayments = (bundle.settlementPayments ?? []).map((p) =>
        p.id === updatedPayment.id ? updatedPayment : p,
      );
      bundle.trip.version = (bundle.trip.version ?? 1) + 1;
      if (notif) bundle.notifications = [notif, ...bundle.notifications];
      return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms));
    }

    throw new Error('Unsupported settlement action');
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
