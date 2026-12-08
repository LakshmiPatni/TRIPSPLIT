import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { inviteTokenMatches, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import {
  parseTravelPreferences,
  resolveMemberStatus,
  rowToDomainTrip,
  type TripMemberRow,
} from '@/server/schema';
import { emitTripLiveActivity, mapAuthError } from '@/server/trip-service';

function extractInviteCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const fromQuery = url.searchParams.get('token') || url.searchParams.get('code');
      if (fromQuery) return fromQuery.trim();
      const segments = url.pathname.split('/').filter(Boolean);
      return segments[segments.length - 1] ?? '';
    }
  } catch {
    // Not a URL; treat as raw code or token
  }
  return trimmed;
}

function isSixDigitJoinCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

function isValidLongInviteToken(token: string): boolean {
  return token.length >= 16 && token.length <= 256 && /^[A-Za-z0-9_-]+$/.test(token);
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in before joining a trip' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    code?: unknown;
    token?: unknown;
    preferences?: unknown;
  };
  const joinPreferences = parseTravelPreferences(body.preferences);
  const rawInput =
    typeof body.code === 'string'
      ? body.code
      : typeof body.token === 'string'
        ? body.token
        : '';
  const codeOrToken = extractInviteCode(rawInput);

  if (!codeOrToken || (!isSixDigitJoinCode(codeOrToken) && !isValidLongInviteToken(codeOrToken))) {
    return NextResponse.json(
      {
        error:
          'Enter a valid invite link, token, or 6-digit room join code from the trip admin.',
      },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const allTrips = await db.listAllTrips();
    const matchedTrip = allTrips.find((t) => {
      if (isSixDigitJoinCode(codeOrToken)) {
        if (t.join_code_hash && inviteTokenMatches(codeOrToken, t.join_code_hash)) {
          return true;
        }
        return t.join_code === codeOrToken;
      }
      return inviteTokenMatches(codeOrToken, t.invite_token_hash);
    });

    if (!matchedTrip) {
      return NextResponse.json(
        { error: 'Invalid or expired invite link or 6-digit join code.' },
        { status: 404 },
      );
    }

    const bundle = await db.getTripBundle(matchedTrip.id);
    if (!bundle) {
      return NextResponse.json({ error: 'Trip not found' }, { status: 404 });
    }

    const existing = bundle.members.find((m) => m.user_id === user.id);
    if (
      existing &&
      resolveMemberStatus(existing) === 'active' &&
      existing.is_active &&
      existing.left_at === null &&
      !existing.is_guest
    ) {
      return NextResponse.json({ tripId: matchedTrip.id, alreadyMember: true });
    }

    requireOpenTrip(rowToDomainTrip(matchedTrip));

    const nowIso = new Date().toISOString();

    // If Admin created a pending email-matched invite or guest profile for this email, claim it seamlessly!
    if (!existing) {
      const invitedMatch = bundle.members.find(
        (m) =>
          resolveMemberStatus(m) === 'invited' &&
          (m.invited_email ?? m.email ?? '').toLowerCase() === user.email.toLowerCase(),
      );
      if (invitedMatch) {
        await db.claimGuestMember({
          tripId: matchedTrip.id,
          memberId: invitedMatch.id,
          guestUserId: invitedMatch.user_id,
          claimUser: user,
        });
        await db.createMessage({
          id: `msg-${randomUUID().slice(0, 8)}`,
          trip_id: matchedTrip.id,
          sender_user_id: user.id,
          sender_name: 'TripSplit',
          body: `${user.name} accepted the invite and joined the trip!`,
          kind: 'system',
          created_at: nowIso,
        });
        await emitTripLiveActivity({
          db,
          trip: matchedTrip,
          kind: 'membership',
          title: 'Member joined the trip',
          body: `${user.name} claimed their profile and joined!`,
          actorUserId: user.id,
          actorName: user.name,
          realtimeKind: 'membership',
        });
        return NextResponse.json({
          tripId: matchedTrip.id,
          alreadyMember: false,
          claimedProfile: true,
        });
      }
    }

    // Upgrade invited -> active (record acceptance join time) or reactivate left -> active (preserve original joined_at)
    const wasInvited = existing ? resolveMemberStatus(existing) === 'invited' : false;
    const mergedPrefs =
      joinPreferences.length > 0 ? joinPreferences : existing?.preferences ?? [];
    const memberRow: TripMemberRow = existing
      ? {
          ...existing,
          display_name: user.name,
          status: 'active',
          is_guest: false,
          invited_email: user.email,
          guest_claim_code: null,
          joined_at: wasInvited ? nowIso : existing.joined_at,
          left_at: null,
          is_active: true,
          preferences: mergedPrefs,
        }
      : {
          id: `mem-${randomUUID().slice(0, 8)}`,
          trip_id: matchedTrip.id,
          user_id: user.id,
          display_name: user.name,
          role: 'member',
          status: 'active',
          is_guest: false,
          invited_email: user.email,
          joined_at: nowIso,
          left_at: null,
          is_active: true,
          preferences: mergedPrefs,
        };

    await db.upsertTripMember(memberRow);
    await emitTripLiveActivity({
      db,
      trip: matchedTrip,
      kind: 'membership',
      title: 'Member joined the trip',
      body: `${user.name} joined the travel room!`,
      actorUserId: user.id,
      actorName: user.name,
      realtimeKind: 'membership',
    });
    return NextResponse.json({
      tripId: matchedTrip.id,
      alreadyMember: Boolean(existing) && !wasInvited,
    });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
