import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  ForbiddenError,
  requireOpenTrip,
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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string; stopId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, stopId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const sortedStops = [...bundle.stops].sort((a, b) => a.position - b.position);
    const targetIdx = sortedStops.findIndex((s) => s.id === stopId);
    if (targetIdx === -1) {
      throw new Error('Stop not found');
    }
    const target = sortedStops[targetIdx];

    const appendNote = typeof body.appendNote === 'string' ? body.appendNote.trim() : '';
    let nextNotes: unknown = body.notes !== undefined ? body.notes : target.notes;
    if (appendNote) {
      const base = typeof nextNotes === 'string' ? nextNotes.trim() : target.notes.trim();
      const combined = base ? `${base}\n• ${appendNote}` : `• ${appendNote}`;
      nextNotes = combined.length > 2000 ? combined.slice(0, 2000) : combined;
    }

    let nextLat = body.latitude !== undefined ? body.latitude : target.latitude;
    let nextLng = body.longitude !== undefined ? body.longitude : target.longitude;
    const nextNameInput = body.name !== undefined ? String(body.name) : target.name;
    if (
      body.name !== undefined &&
      nextNameInput.trim().toLowerCase() !== target.name.trim().toLowerCase() &&
      body.latitude === undefined &&
      body.longitude === undefined
    ) {
      const geo = await geocodeStopName(nextNameInput);
      if (geo) {
        nextLat = geo.latitude;
        nextLng = geo.longitude;
      }
    }

    const candidate = {
      name: nextNameInput,
      latitude: nextLat,
      longitude: nextLng,
      plannedArrival:
        body.plannedArrival !== undefined ? body.plannedArrival : target.planned_arrival,
      plannedDeparture:
        body.plannedDeparture !== undefined ? body.plannedDeparture : target.planned_departure,
      stayMinutes: body.stayMinutes !== undefined ? body.stayMinutes : target.stay_minutes,
      notes:
        typeof nextNotes === 'string' && nextNotes.trim() === ''
          ? undefined
          : nextNotes,
      travelModeToNext:
        body.travelModeToNext !== undefined
          ? body.travelModeToNext
          : target.leg_mode_to_next,
    };

    const validation = validateStop(candidate);
    if (!validation.ok) {
      throw new Error(validation.errors.join('. '));
    }

    const isLast = targetIdx === sortedStops.length - 1;
    const updatedStop: StopRow = {
      ...target,
      name: validation.value.name,
      latitude: validation.value.latitude,
      longitude: validation.value.longitude,
      planned_arrival: validation.value.plannedArrival
        ? validation.value.plannedArrival.toISOString()
        : null,
      planned_departure: validation.value.plannedDeparture
        ? validation.value.plannedDeparture.toISOString()
        : null,
      stay_minutes: validation.value.stayMinutes,
      notes: validation.value.notes,
      leg_mode_to_next: isLast
        ? null
        : (validation.value.travelModeToNext ?? target.leg_mode_to_next ?? 'car/cab'),
      edited_by_user_id: user.id,
      edited_by_name: caller.display_name,
      updated_at: new Date().toISOString(),
    };

    const nextStops = sortedStops.map((s) => (s.id === stopId ? updatedStop : s));
    const modeHintsByPair: Record<string, TravelMode> = {};
    if (!isLast && validation.value.travelModeToNext) {
      const nextStop = sortedStops[targetIdx + 1];
      if (nextStop) {
        modeHintsByPair[`${stopId}::${nextStop.id}`] = validation.value.travelModeToNext;
      }
    }

    const { segments, syncedStops } = reconcileRouteSegments({
      tripId,
      stops: nextStops,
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
      title: 'Stop updated',
      body: `${caller.display_name} updated "${updatedStop.name}".`,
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

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ tripId: string; stopId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, stopId } = await context.params;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const sorted = [...bundle.stops].sort((a, b) => a.position - b.position);
    const removedIdx = sorted.findIndex((s) => s.id === stopId);
    if (removedIdx === -1) {
      throw new Error('Stop not found');
    }
    const targetStop = sorted[removedIdx];

    if (bundle.trip.require_admin_approval && caller.role !== 'admin') {
      await db.createPendingApproval({
        id: `apr-${randomUUID().slice(0, 8)}`,
        trip_id: tripId,
        kind: 'stop_delete',
        target_id: stopId,
        title: `Delete Stop: ${targetStop.name}`,
        summary: `${caller.display_name} requested to remove stop "${targetStop.name}"`,
        payload: {},
        requested_by_user_id: user.id,
        requested_by_name: caller.display_name,
        status: 'pending',
        created_at: new Date().toISOString(),
      });
      await emitTripLiveActivity({
        db,
        trip: bundle.trip,
        kind: 'approval',
        title: 'Admin approval requested',
        body: `${caller.display_name} requested to remove stop "${targetStop.name}".`,
        actorUserId: user.id,
        actorName: caller.display_name,
        realtimeKind: 'approval',
      });
      const updatedBundle = (await db.getTripBundle(tripId))!;
      const userRooms = await db.listActiveTripsForUser(user.id);
      return NextResponse.json(
        { ...buildTripWorkspaceDTO(updatedBundle, user.id, userRooms), pendingApproval: true },
        { status: 202 },
      );
    }

    const prevStop = removedIdx > 0 ? sorted[removedIdx - 1] : null;
    const nextStop = removedIdx < sorted.length - 1 ? sorted[removedIdx + 1] : null;
    const modeHintsByPair: Record<string, TravelMode> = {};
    if (prevStop && nextStop) {
      const incomingSeg = bundle.segments.find(
        (seg) => seg.from_stop_id === prevStop.id && seg.to_stop_id === stopId,
      );
      modeHintsByPair[`${prevStop.id}::${nextStop.id}`] =
        incomingSeg?.travel_mode ?? prevStop.leg_mode_to_next ?? 'car/cab';
    }

    const remaining = sorted
      .filter((s) => s.id !== stopId)
      .map((s, idx) => ({ ...s, position: idx }));

    const { segments, syncedStops } = reconcileRouteSegments({
      tripId,
      stops: remaining,
      existingSegments: bundle.segments,
      baseCurrency: bundle.trip.base_currency,
      decimals: currencyDecimals(bundle.trip.base_currency),
      modeHintsByPair,
    });

    await db.replaceTripRoute(tripId, syncedStops, segments);
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'itinerary',
      title: 'Stop removed',
      body: `${caller.display_name} removed stop "${targetStop.name}".`,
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
