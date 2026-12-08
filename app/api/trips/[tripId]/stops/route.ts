import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  ForbiddenError,
  isOneOf,
  requireOpenTrip,
  TRAVEL_MODES,
  validateStop,
} from '@/src/index';
import type { TravelMode } from '@/src/domain/types';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { geocodeStopName } from '@/server/geocode';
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
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const normalizedBody = {
    ...body,
    notes:
      typeof body.notes === 'string' && body.notes.trim() === ''
        ? undefined
        : body.notes,
  };
  const validation = validateStop(normalizedBody);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.errors.join('. ') }, { status: 400 });
  }

  const insertAtRaw = typeof body.insertAt === 'number' ? body.insertAt : undefined;
  const incomingMode = isOneOf(TRAVEL_MODES, body.incomingTravelMode)
    ? body.incomingTravelMode
    : null;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const existingStops = [...bundle.stops].sort((a, b) => a.position - b.position);
    const insertIndex =
      insertAtRaw !== undefined && Number.isInteger(insertAtRaw)
        ? Math.max(0, Math.min(insertAtRaw, existingStops.length))
        : existingStops.length;

    const prevNeighborCheck = insertIndex > 0 ? existingStops[insertIndex - 1] : null;
    const nextNeighborCheck =
      insertIndex < existingStops.length ? existingStops[insertIndex] : null;
    const normalizedNewName = validation.value.name.trim().toLowerCase();
    if (
      (prevNeighborCheck && prevNeighborCheck.name.trim().toLowerCase() === normalizedNewName) ||
      (nextNeighborCheck && nextNeighborCheck.name.trim().toLowerCase() === normalizedNewName)
    ) {
      return NextResponse.json(
        {
          error: `"${validation.value.name}" is already placed right here in your route — edit it instead or choose a distinct consecutive stop.`,
        },
        { status: 400 },
      );
    }

    const geo =
      validation.value.latitude !== null && validation.value.longitude !== null
        ? {
            latitude: validation.value.latitude,
            longitude: validation.value.longitude,
          }
        : await geocodeStopName(validation.value.name);

    const nowIso = new Date().toISOString();
    const newStop: StopRow = {
      id: `stop-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      position: insertIndex,
      name: validation.value.name,
      latitude: geo?.latitude ?? null,
      longitude: geo?.longitude ?? null,
      planned_arrival: validation.value.plannedArrival
        ? validation.value.plannedArrival.toISOString()
        : null,
      planned_departure: validation.value.plannedDeparture
        ? validation.value.plannedDeparture.toISOString()
        : null,
      stay_minutes: validation.value.stayMinutes,
      notes: validation.value.notes,
      leg_mode_to_next: validation.value.travelModeToNext,
      proposed_by_user_id: user.id,
      proposed_by_name: caller.display_name,
      edited_by_user_id: user.id,
      edited_by_name: caller.display_name,
      updated_at: nowIso,
      votes: [user.id],
    };

    const prevNeighbor = insertIndex > 0 ? existingStops[insertIndex - 1] : null;
    const nextNeighbor =
      insertIndex < existingStops.length ? existingStops[insertIndex] : null;

    // Build mode hints for the newly introduced route segments around insertIndex
    const modeHintsByPair: Record<string, TravelMode> = {};
    if (prevNeighbor) {
      const brokenSegment =
        nextNeighbor
          ? bundle.segments.find(
              (seg) =>
                seg.from_stop_id === prevNeighbor.id && seg.to_stop_id === nextNeighbor.id,
            )
          : null;
      modeHintsByPair[`${prevNeighbor.id}::${newStop.id}`] =
        incomingMode ?? brokenSegment?.travel_mode ?? prevNeighbor.leg_mode_to_next ?? 'car/cab';
    }
    if (nextNeighbor) {
      modeHintsByPair[`${newStop.id}::${nextNeighbor.id}`] =
        validation.value.travelModeToNext ?? 'car/cab';
    }

    const updatedStops = [...existingStops];
    updatedStops.splice(insertIndex, 0, newStop);
    const reindexed = updatedStops.map((s, idx) => ({ ...s, position: idx }));

    const { segments, syncedStops } = reconcileRouteSegments({
      tripId,
      stops: reindexed,
      existingSegments: bundle.segments,
      baseCurrency: bundle.trip.base_currency,
      decimals: currencyDecimals(bundle.trip.base_currency),
      modeHintsByPair,
    });

    const expectedTripVersion =
      typeof body.expectedTripVersion === 'number' ? body.expectedTripVersion : undefined;
    await db.replaceTripRoute(tripId, syncedStops, segments, expectedTripVersion);
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'itinerary',
      title: 'Stop added to itinerary',
      body: `${caller.display_name} added stop "${newStop.name}".`,
      actorUserId: user.id,
      actorName: caller.display_name,
      realtimeKind: 'itinerary',
    });
    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(
      buildTripWorkspaceDTO(updatedBundle, user.id, userRooms),
      { status: 201 },
    );
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
