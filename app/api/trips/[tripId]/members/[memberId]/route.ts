import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  buildLedger,
  ForbiddenError,
  requireOpenTrip,
} from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import {
  parseTravelPreferences,
  resolveMemberStatus,
  rowToDomainExpense,
  rowToDomainMember,
  rowToDomainTrip,
} from '@/server/schema';
import {
  buildTripWorkspaceDTO,
  emitTripLiveActivity,
  mapAuthError,
  requireRoomActiveMember,
  requireRoomAdmin,
} from '@/server/trip-service';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string; memberId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, memberId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    leftAt?: string | null;
    action?: 'transfer_ownership' | 'set_role' | 'mark_left' | 'reactivate' | 'set_preferences';
    role?: 'admin' | 'member';
    preferences?: unknown;
  };

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const activeCaller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const targetRow = bundle.members.find((m) => m.id === memberId);
    if (!targetRow) {
      throw new Error('Member not found on this trip');
    }

    // 0. Travel Preferences Update (Member themselves or Admin)
    if (body.action === 'set_preferences') {
      if (targetRow.user_id !== user.id && activeCaller.role !== 'admin') {
        throw new ForbiddenError('Only this member or a trip admin can update preferences');
      }
      const prefs = parseTravelPreferences(body.preferences);
      await db.updateMemberPreferences(tripId, memberId, prefs);
      const updatedBundle = (await db.getTripBundle(tripId))!;
      const userRooms = await db.listActiveTripsForUser(user.id);
      return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
    }

    const callerRow = requireRoomAdmin(bundle, user.id);

    // 1. Ownership Transfer
    if (body.action === 'transfer_ownership') {
      if (targetRow.id === callerRow.id) {
        throw new Error('You are already the room owner/admin');
      }
      if (
        targetRow.is_guest ||
        !targetRow.is_active ||
        targetRow.left_at !== null ||
        resolveMemberStatus(targetRow) !== 'active'
      ) {
        throw new Error('Ownership can only be transferred to an active registered member');
      }

      await db.transferTripOwnership({
        tripId,
        newAdminMemberId: targetRow.id,
        previousAdminMemberId: callerRow.id,
        newOwnerUserId: targetRow.user_id,
      });
      await db.createMessage({
        id: `msg-${randomUUID().slice(0, 8)}`,
        trip_id: tripId,
        sender_user_id: user.id,
        sender_name: 'TripSplit',
        body: `${user.name} transferred trip ownership & Admin role to ${targetRow.display_name}.`,
        kind: 'system',
        created_at: new Date().toISOString(),
      });

      const updatedBundle = (await db.getTripBundle(tripId))!;
      const userRooms = await db.listActiveTripsForUser(user.id);
      return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
    }

    // 2. Role Update (Admin / Member)
    if (body.action === 'set_role' || body.role === 'admin' || body.role === 'member') {
      const nextRole = body.role;
      if (nextRole !== 'admin' && nextRole !== 'member') {
        throw new Error('Role must be admin or member');
      }
      if (
        nextRole === 'admin' &&
        (targetRow.is_guest ||
          !targetRow.is_active ||
          targetRow.left_at !== null ||
          resolveMemberStatus(targetRow) !== 'active')
      ) {
        throw new Error('Only active registered members can be promoted to Admin');
      }
      if (nextRole === 'member' && targetRow.role === 'admin') {
        const otherActiveAdmins = bundle.members.filter(
          (m) =>
            m.id !== targetRow.id &&
            m.role === 'admin' &&
            !m.is_guest &&
            m.is_active &&
            m.left_at === null &&
            resolveMemberStatus(m) === 'active',
        );
        if (otherActiveAdmins.length === 0) {
          throw new Error('Trip must keep at least one active Admin');
        }
      }
      await db.updateMemberRole(tripId, memberId, nextRole);
      const updatedBundle = (await db.getTripBundle(tripId))!;
      const userRooms = await db.listActiveTripsForUser(user.id);
      return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
    }

    // 3. Mark Left / Reactivate with exact exit timestamp
    let nextLeftAt: string | null = null;
    let nextActive = true;
    let nextStatus: 'active' | 'left' = 'active';

    if (body.leftAt !== null && body.action !== 'reactivate') {
      const parsed = body.leftAt ? new Date(body.leftAt) : new Date();
      if (Number.isNaN(parsed.getTime())) {
        throw new Error('Leave date-time must be valid');
      }
      if (parsed.getTime() < new Date(targetRow.joined_at).getTime()) {
        throw new Error('Leave time cannot be earlier than the member join time');
      }
      if (targetRow.role === 'admin') {
        const otherActiveAdmins = bundle.members.filter(
          (m) =>
            m.id !== targetRow.id &&
            m.role === 'admin' &&
            !m.is_guest &&
            m.is_active &&
            m.left_at === null &&
            resolveMemberStatus(m) === 'active',
        );
        if (otherActiveAdmins.length === 0) {
          throw new Error('Cannot mark the only active admin as left');
        }
      }
      nextLeftAt = parsed.toISOString();
      nextActive = false;
      nextStatus = 'left';
    }

    const candidateMembers = bundle.members.map((m) =>
      rowToDomainMember(
        m.id === memberId
          ? { ...m, left_at: nextLeftAt, is_active: nextActive, status: nextStatus }
          : m,
      ),
    );
    const domainExpenses = bundle.expenses.map(rowToDomainExpense);
    buildLedger(domainExpenses, candidateMembers);

    await db.updateMemberStatus({
      tripId,
      memberId,
      status: nextStatus,
      leftAt: nextLeftAt,
      isActive: nextActive,
    });
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'membership',
      title: nextStatus === 'left' ? 'Member left the trip' : 'Member reactivated',
      body:
        nextStatus === 'left'
          ? `${targetRow.display_name} was marked Left.`
          : `${targetRow.display_name} was reactivated.`,
      actorUserId: user.id,
      actorName: callerRow.display_name,
      realtimeKind: 'membership',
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
  _request: Request,
  context: { params: Promise<{ tripId: string; memberId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, memberId } = await context.params;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const callerRow = requireRoomAdmin(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const targetRow = bundle.members.find((m) => m.id === memberId);
    if (!targetRow) {
      throw new Error('Member not found on this trip');
    }
    if (targetRow.id === callerRow.id) {
      throw new Error('Transfer ownership before removing yourself from the trip');
    }
    if (targetRow.role === 'admin') {
      const otherActiveAdmins = bundle.members.filter(
        (m) =>
          m.id !== targetRow.id &&
          m.role === 'admin' &&
          !m.is_guest &&
          m.is_active &&
          m.left_at === null &&
          resolveMemberStatus(m) === 'active',
      );
      if (otherActiveAdmins.length === 0) {
        throw new Error('Cannot remove the only active admin');
      }
    }

    const uid = targetRow.user_id;
    const hasExpenseHistory =
      bundle.expenses.some(
        (e) =>
          e.paid_by === uid ||
          e.participant_ids.includes(uid) ||
          e.override_user_ids.includes(uid),
      ) || bundle.expenseSplits.some((sp) => sp.user_id === uid);

    let removalMode: 'deleted' | 'deactivated_with_history' = 'deleted';
    if (!hasExpenseHistory) {
      await db.removeTripMember(tripId, memberId);
    } else {
      // Preserve accounting integrity while immediately revoking room access
      const exitTimeMs = Math.max(Date.now(), new Date(targetRow.joined_at).getTime());
      const exitIso = new Date(exitTimeMs).toISOString();
      const candidateMembers = bundle.members.map((m) =>
        rowToDomainMember(
          m.id === memberId
            ? { ...m, left_at: exitIso, is_active: false, status: 'left' }
            : m,
        ),
      );
      buildLedger(bundle.expenses.map(rowToDomainExpense), candidateMembers);
      await db.updateMemberStatus({
        tripId,
        memberId,
        status: 'left',
        leftAt: exitIso,
        isActive: false,
      });
      removalMode = 'deactivated_with_history';
    }

    await db.createMessage({
      id: `msg-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      sender_user_id: user.id,
      sender_name: 'TripSplit',
      body:
        removalMode === 'deleted'
          ? `${user.name} removed ${targetRow.display_name} from the trip.`
          : `${user.name} removed ${targetRow.display_name}'s room access (historical expense ledger preserved).`,
      kind: 'system',
      created_at: new Date().toISOString(),
    });
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'membership',
      title: 'Member removed',
      body: `${targetRow.display_name} was removed from the active trip.`,
      actorUserId: user.id,
      actorName: callerRow.display_name,
      realtimeKind: 'membership',
    });

    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json({
      ...buildTripWorkspaceDTO(updatedBundle, user.id, userRooms),
      removalMode,
    });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
