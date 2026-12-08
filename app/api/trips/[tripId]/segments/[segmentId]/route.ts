import { NextResponse } from 'next/server';
import {
  cleanText,
  ForbiddenError,
  isOneOf,
  parseMoneyToMinor,
  requireOpenTrip,
  TRAVEL_MODES,
} from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { estimateSegmentMetrics } from '@/server/route-segments';
import { rowToDomainTrip } from '@/server/schema';
import {
  buildTripWorkspaceDTO,
  currencyDecimals,
  emitTripLiveActivity,
  mapAuthError,
  requireRoomActiveMember,
} from '@/server/trip-service';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string; segmentId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, segmentId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    travelMode?: unknown;
    estimatedCost?: unknown;
    notes?: unknown;
  };

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const existing = bundle.segments.find((s) => s.id === segmentId);
    if (!existing) {
      throw new Error('Route segment not found');
    }

    const fromStop = bundle.stops.find((s) => s.id === existing.from_stop_id);
    const toStop = bundle.stops.find((s) => s.id === existing.to_stop_id);
    if (!fromStop || !toStop) {
      throw new Error('Segment endpoints not found');
    }

    let nextMode = existing.travel_mode;
    if (body.travelMode !== undefined) {
      if (!isOneOf(TRAVEL_MODES, body.travelMode)) {
        throw new Error(`Travel mode must be one of: ${TRAVEL_MODES.join(', ')}`);
      }
      nextMode = body.travelMode;
    }

    const decimals = currencyDecimals(bundle.trip.base_currency);
    const activeTravelers = Math.max(
      1,
      bundle.members.filter((m) => m.status !== 'left' && !m.is_guest).length ||
        bundle.members.length,
    );
    const metrics = estimateSegmentMetrics(
      fromStop,
      toStop,
      nextMode,
      bundle.trip.base_currency,
      decimals,
      activeTravelers,
    );

    const modeChanged = body.travelMode !== undefined && body.travelMode !== existing.travel_mode;
    let isCustomCost = Boolean(existing.is_custom_cost && !modeChanged);
    let nextCostMinor = modeChanged
      ? metrics.estimatedCostMinor
      : existing.estimated_cost_minor ?? metrics.estimatedCostMinor;

    if (body.estimatedCost !== undefined) {
      if (body.estimatedCost === null || String(body.estimatedCost).trim() === '') {
        nextCostMinor = metrics.estimatedCostMinor;
        isCustomCost = false;
      } else {
        nextCostMinor = parseMoneyToMinor(String(body.estimatedCost), decimals);
        isCustomCost = true;
      }
    }

    const nextNotes =
      body.notes !== undefined ? (cleanText(body.notes, 500) ?? '') : (existing.notes ?? '');

    await db.updateRouteSegment({
      ...existing,
      travel_mode: nextMode,
      distance_km: metrics.distanceKm,
      travel_minutes: metrics.travelMinutes,
      estimated_cost_minor: nextCostMinor,
      is_custom_cost: isCustomCost,
      notes: nextNotes,
    });
    await db.bumpTripVersion(tripId);
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'itinerary',
      title: 'Route transport updated',
      body: `${caller.display_name} set ${fromStop.name} → ${toStop.name} to ${nextMode}.`,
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
