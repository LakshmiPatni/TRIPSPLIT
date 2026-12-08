import { NextResponse } from 'next/server';
import { ForbiddenError, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { reconcileRouteSegments } from '@/server/route-segments';
import { rowToDomainTrip, type StopRow } from '@/server/schema';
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
    orderedStopIds?: string[];
    expectedTripVersion?: number;
  };
  if (!Array.isArray(body.orderedStopIds) || body.orderedStopIds.length === 0) {
    return NextResponse.json({ error: 'orderedStopIds array is required' }, { status: 400 });
  }

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const stopById = new Map(bundle.stops.map((s) => [s.id, s] as const));

    if (
      body.orderedStopIds.length !== bundle.stops.length ||
      new Set(body.orderedStopIds).size !== bundle.stops.length ||
      !body.orderedStopIds.every((id) => stopById.has(id))
    ) {
      throw new Error('orderedStopIds must match all stops on this trip');
    }

    const nowIso = new Date().toISOString();
    const reordered: StopRow[] = body.orderedStopIds.map((id, idx) => {
      const prev = stopById.get(id)!;
      return {
        ...prev,
        position: idx,
        edited_by_user_id: prev.position !== idx ? user.id : prev.edited_by_user_id,
        edited_by_name: prev.position !== idx ? caller.display_name : prev.edited_by_name,
        updated_at: prev.position !== idx ? nowIso : prev.updated_at,
      };
    });

    const { segments, syncedStops } = reconcileRouteSegments({
      tripId,
      stops: reordered,
      existingSegments: bundle.segments,
      baseCurrency: bundle.trip.base_currency,
      decimals: currencyDecimals(bundle.trip.base_currency),
    });

    await db.replaceTripRoute(tripId, syncedStops, segments, body.expectedTripVersion);
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'itinerary',
      title: 'Itinerary reordered',
      body: `${caller.display_name} updated stop order & route segments.`,
      actorUserId: user.id,
      actorName: caller.display_name,
      realtimeKind: 'itinerary',
    });
    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
