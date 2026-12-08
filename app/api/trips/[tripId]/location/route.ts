import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText, ForbiddenError } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import {
  buildTripWorkspaceDTO,
  emitTripLiveActivity,
  mapAuthError,
  requireRoomActiveMember,
} from '@/server/trip-service';

function approxDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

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
    latitude?: unknown;
    longitude?: unknown;
    statusNote?: unknown;
    etaMinutes?: unknown;
    targetStopId?: unknown;
    metUp?: unknown;
  };

  if (body.metUp === true) {
    try {
      const db = await getDb();
      const bundle = await db.getTripBundle(tripId);
      if (!bundle) throw new ForbiddenError('Trip not found');
      const caller = requireRoomActiveMember(bundle, user.id);
      await db.deleteMemberLocations(tripId);
      await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'itinerary',
        title: 'Group meetup completed',
        body: `${caller.display_name} marked the meetup complete — live location sharing turned off.`,
        actorUserId: user.id,
        actorName: caller.display_name,
        realtimeKind: 'trip',
      });
      const updated = (await db.getTripBundle(tripId))!;
      const userRooms = await db.listActiveTripsForUser(user.id);
      return NextResponse.json({
        ...buildTripWorkspaceDTO(updated, user.id, userRooms),
        autoTurnedOff: true,
      });
    } catch (error) {
      const mapped = mapAuthError(error);
      return NextResponse.json({ error: mapped.message }, { status: mapped.status });
    }
  }

  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return NextResponse.json({ error: 'Valid latitude and longitude are required' }, { status: 400 });
  }

  const statusNote = cleanText(body.statusNote, 180) ?? 'Sharing live location';
  const etaRaw =
    body.etaMinutes === null || body.etaMinutes === undefined || body.etaMinutes === ''
      ? null
      : Number(body.etaMinutes);
  const etaMinutes =
    etaRaw !== null && Number.isInteger(etaRaw) && etaRaw >= 0 && etaRaw <= 1440
      ? etaRaw
      : null;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);

    const targetStopId =
      typeof body.targetStopId === 'string' &&
      bundle.stops.some((s) => s.id === body.targetStopId)
        ? body.targetStopId
        : null;

    await db.upsertMemberLocation({
      id: `loc-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      user_id: user.id,
      latitude,
      longitude,
      status_note: statusNote,
      eta_minutes: etaMinutes,
      target_stop_id: targetStopId,
      updated_at: new Date().toISOString(),
    });

    let autoTurnedOff = false;
    const latest = (await db.getTripBundle(tripId))!;

    // Auto turn off live location once people meet:
    // 1) 2+ members checked into the same stop and ALL have eta_minutes === 0
    // 2) Or caller arrived (etaMinutes === 0) within 150m of another arrived member (eta_minutes === 0)
    if (etaMinutes === 0) {
      const groupLocs = targetStopId
        ? latest.memberLocations.filter((l) => l.target_stop_id === targetStopId)
        : latest.memberLocations;

      const allAtStopArrived =
        groupLocs.length >= 2 && groupLocs.every((l) => l.eta_minutes === 0);

      const nearbyArrivedUsers = latest.memberLocations
        .filter(
          (l) =>
            l.user_id !== user.id &&
            l.eta_minutes === 0 &&
            approxDistanceKm(latitude, longitude, l.latitude, l.longitude) <= 0.15,
        )
        .map((l) => l.user_id);

      const metUserIds = allAtStopArrived
        ? groupLocs.map((l) => l.user_id)
        : nearbyArrivedUsers.length > 0
          ? [user.id, ...nearbyArrivedUsers]
          : [];

      if (metUserIds.length >= 2) {
        await db.deleteMemberLocations(tripId, metUserIds);
        autoTurnedOff = true;
        const stopName = targetStopId
          ? latest.stops.find((s) => s.id === targetStopId)?.name
          : null;
        await emitTripLiveActivity({
          db,
          trip: latest.trip,
          kind: 'itinerary',
          title: 'Everyone met up!',
          body: `${caller.display_name} & group met${stopName ? ` at ${stopName}` : ''} — live location turned off automatically.`,
          actorUserId: user.id,
          actorName: caller.display_name,
          realtimeKind: 'trip',
        });
      }
    }

    const updated = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json({
      ...buildTripWorkspaceDTO(updated, user.id, userRooms),
      autoTurnedOff,
    });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  const { tripId } = await context.params;
  const url = new URL(request.url);
  const scope = url.searchParams.get('scope') ?? 'me';

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');
    requireRoomActiveMember(bundle, user.id);

    await db.deleteMemberLocations(tripId, scope === 'all' ? undefined : [user.id]);

    const updated = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(buildTripWorkspaceDTO(updated, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
