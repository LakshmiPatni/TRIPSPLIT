import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText, ForbiddenError, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { rowToDomainTrip } from '@/server/schema';
import {
  buildTripWorkspaceDTO,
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
  const body = (await request.json().catch(() => ({}))) as { label?: unknown };

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const maxVer = bundle.itineraryVersions.reduce(
      (max, v) => Math.max(max, v.version_number),
      0,
    );
    const nextVersion = maxVer + 1;
    const label =
      cleanText(body.label, 120) ?? `Version ${nextVersion} (${bundle.stops.length} stops)`;

    await db.createItineraryVersion({
      id: `ver-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      version_number: nextVersion,
      label,
      created_by_user_id: user.id,
      created_by_name: caller.display_name,
      created_at: new Date().toISOString(),
      stops_snapshot: JSON.parse(JSON.stringify(bundle.stops)),
      segments_snapshot: JSON.parse(JSON.stringify(bundle.segments)),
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
