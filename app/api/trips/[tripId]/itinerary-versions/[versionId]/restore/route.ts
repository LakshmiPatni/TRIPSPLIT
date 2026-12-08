import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { ForbiddenError, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { reconcileRouteSegments } from '@/server/route-segments';
import { rowToDomainTrip } from '@/server/schema';
import {
  buildTripWorkspaceDTO,
  currencyDecimals,
  mapAuthError,
  requireRoomActiveMember,
} from '@/server/trip-service';

export async function POST(
  _request: Request,
  context: { params: Promise<{ tripId: string; versionId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId, versionId } = await context.params;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const version = bundle.itineraryVersions.find((v) => v.id === versionId);
    if (!version) {
      throw new Error('Saved itinerary version not found');
    }

    const { segments, syncedStops } = reconcileRouteSegments({
      tripId,
      stops: version.stops_snapshot,
      existingSegments: version.segments_snapshot,
      baseCurrency: bundle.trip.base_currency,
      decimals: currencyDecimals(bundle.trip.base_currency),
    });

    await db.replaceTripRoute(tripId, syncedStops, segments);
    await db.createMessage({
      id: `msg-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      sender_user_id: user.id,
      sender_name: 'TripSplit',
      body: `${caller.display_name} restored itinerary V${version.version_number}: "${version.label}".`,
      kind: 'system',
      created_at: new Date().toISOString(),
    });

    const updatedBundle = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(buildTripWorkspaceDTO(updatedBundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
