import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { resolveMemberStatus, rowToDomainTrip, type TripMemberRow } from '@/server/schema';
import { mapAuthError } from '@/server/trip-service';

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in first to claim a guest profile' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    claimCode?: unknown;
    tripId?: unknown;
    memberId?: unknown;
  };

  try {
    const db = await getDb();
    let matchedTripId = '';
    let targetMember: TripMemberRow | undefined;

    if (typeof body.claimCode === 'string' && body.claimCode.trim()) {
      const found = await db.findGuestByClaimCode(body.claimCode.trim());
      if (!found) {
        return NextResponse.json(
          { error: 'Invalid or already-claimed guest claim code.' },
          { status: 404 },
        );
      }
      matchedTripId = found.trip.id;
      targetMember = found.member;
    } else if (typeof body.tripId === 'string' && typeof body.memberId === 'string') {
      const bundle = await db.getTripBundle(body.tripId);
      const row = bundle?.members.find((m) => m.id === body.memberId);
      if (!bundle || !row || resolveMemberStatus(row) !== 'invited') {
        return NextResponse.json({ error: 'Pending invite or guest profile not found.' }, { status: 404 });
      }
      const expectedEmail = (row.invited_email ?? row.email ?? '').toLowerCase();
      if (!expectedEmail || expectedEmail !== user.email.toLowerCase()) {
        return NextResponse.json(
          { error: 'Only the invited email address can accept this invite without a claim code.' },
          { status: 403 },
        );
      }
      matchedTripId = bundle.trip.id;
      targetMember = row;
    } else {
      return NextResponse.json(
        { error: 'Provide a guest claim code or select an email-matched pending invite.' },
        { status: 400 },
      );
    }

    const bundle = await db.getTripBundle(matchedTripId);
    if (!bundle) {
      return NextResponse.json({ error: 'Trip not found' }, { status: 404 });
    }
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    // Prevent colliding if this user already holds a separate active membership on the same trip
    const existingSelf = bundle.members.find(
      (m) => m.user_id === user.id && m.id !== targetMember!.id && resolveMemberStatus(m) === 'active',
    );
    if (existingSelf) {
      return NextResponse.json(
        { error: `Your account is already an active member of "${bundle.trip.name}".` },
        { status: 409 },
      );
    }

    await db.claimGuestMember({
      tripId: matchedTripId,
      memberId: targetMember.id,
      guestUserId: targetMember.user_id,
      claimUser: user,
    });

    await db.createMessage({
      id: `msg-${randomUUID().slice(0, 8)}`,
      trip_id: matchedTripId,
      sender_user_id: user.id,
      sender_name: 'TripSplit',
      body: `${user.name} claimed guest profile "${targetMember.display_name}" and joined the trip!`,
      kind: 'system',
      created_at: new Date().toISOString(),
    });

    return NextResponse.json({ tripId: matchedTripId, claimed: true });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
