import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText, ForbiddenError, requireOpenTrip } from '@/src/index';
import { generateGuestClaimCode, getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import {
  resolveMemberStatus,
  rowToDomainTrip,
  type TripMemberRow,
  type UserRow,
} from '@/server/schema';
import { buildTripWorkspaceDTO, mapAuthError, requireRoomAdmin } from '@/server/trip-service';

/**
 * Admin-only endpoint to add a Guest participant (no account required yet)
 * or invite a friend by email (creates an 'invited' entry).
 */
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
    mode?: 'guest' | 'invite';
    name?: unknown;
    email?: unknown;
    joinedAt?: unknown;
  };

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    requireRoomAdmin(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const mode = body.mode === 'invite' ? 'invite' : 'guest';
    const rawEmail = (cleanText(body.email, 120) ?? '').toLowerCase();
    if (mode === 'invite' && (!rawEmail || !rawEmail.includes('@'))) {
      return NextResponse.json(
        { error: 'A valid email address is required to send an invite' },
        { status: 400 },
      );
    }
    if (rawEmail && !rawEmail.includes('@')) {
      return NextResponse.json({ error: 'Enter a valid email address or leave it blank' }, { status: 400 });
    }

    const nameInput = cleanText(body.name, 80);
    if (mode === 'guest' && !nameInput) {
      return NextResponse.json({ error: 'Guest display name is required' }, { status: 400 });
    }

    // Check if an active or invited member already uses this email in this trip
    if (rawEmail) {
      const existingOnTrip = bundle.members.find(
        (m) =>
          (m.invited_email ?? m.email ?? '').toLowerCase() === rawEmail &&
          resolveMemberStatus(m) !== 'left',
      );
      if (existingOnTrip) {
        return NextResponse.json(
          { error: `${existingOnTrip.display_name} (${rawEmail}) is already active or invited on this trip.` },
          { status: 409 },
        );
      }
    }

    const existingRegisteredUser = rawEmail ? await db.findUserByEmail(rawEmail) : null;

    let joinedAtIso = new Date().toISOString();
    if (typeof body.joinedAt === 'string' && body.joinedAt.trim()) {
      const parsed = new Date(body.joinedAt);
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json({ error: 'Invalid join date-time' }, { status: 400 });
      }
      joinedAtIso = parsed.toISOString();
    } else if (mode === 'guest') {
      // Guests added to track day-1/on-trip expenses default cleanly to trip start if trip hasn't ended
      joinedAtIso = new Date(`${bundle.trip.start_date}T08:00:00+05:30`).toISOString();
    }

    const claimCode = generateGuestClaimCode();
    let targetUserId: string;
    let displayName: string;
    let isGuestProfile = false;

    if (mode === 'invite' && existingRegisteredUser && !existingRegisteredUser.is_guest) {
      // Check if they previously left this trip
      const prevRow = bundle.members.find((m) => m.user_id === existingRegisteredUser.id);
      if (prevRow && resolveMemberStatus(prevRow) === 'active') {
        return NextResponse.json(
          { error: `${existingRegisteredUser.name} is already an active member of this trip.` },
          { status: 409 },
        );
      }
      targetUserId = existingRegisteredUser.id;
      displayName = nameInput || existingRegisteredUser.name;
      isGuestProfile = false;
    } else {
      // Create temporary guest UserRow with internal synthetic email so real email stays free for signup!
      const guestShort = randomUUID().slice(0, 8);
      targetUserId = `guest-${guestShort}`;
      displayName = nameInput || (rawEmail ? rawEmail.split('@')[0] : 'Guest Friend');
      isGuestProfile = true;

      const guestUser: UserRow = {
        id: targetUserId,
        name: displayName,
        email: `${targetUserId}@guest.tripsplit.local`,
        password_hash: null,
        avatar_url: null,
        preferred_currency: bundle.trip.base_currency,
        auth_provider: 'guest',
        is_demo: false,
        is_guest: true,
        created_at: new Date().toISOString(),
      };
      await db.upsertUser(guestUser);
    }

    const memberRow: TripMemberRow = {
      id: `mem-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      user_id: targetUserId,
      display_name: displayName,
      role: 'member',
      status: 'invited',
      is_guest: isGuestProfile,
      invited_email: rawEmail || null,
      guest_claim_code: claimCode,
      joined_at: joinedAtIso,
      left_at: null,
      // Invited/guest profiles can have expenses tracked against them immediately; access still blocked until accepted/claimed
      is_active: true,
    };

    await db.upsertTripMember(memberRow);
    await db.createMessage({
      id: `msg-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      sender_user_id: user.id,
      sender_name: 'TripSplit',
      body: isGuestProfile
        ? `${user.name} added guest participant ${displayName}${rawEmail ? ` (${rawEmail})` : ''}. Claim code: ${claimCode}.`
        : `${user.name} invited ${displayName} (${rawEmail}) to the trip.`,
      kind: 'system',
      created_at: new Date().toISOString(),
    });

    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(
      {
        ...buildTripWorkspaceDTO(updatedBundle, user.id, userRooms),
        addedMemberId: memberRow.id,
        guestClaimCode: claimCode,
      },
      { status: 201 },
    );
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
