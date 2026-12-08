import { NextResponse } from 'next/server';
import { ForbiddenError, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { rowToDomainTrip } from '@/server/schema';
import {
  buildTripWorkspaceDTO,
  mapAuthError,
  requireRoomActiveMember,
} from '@/server/trip-service';

export async function POST(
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
    const [bundle, userRooms] = await Promise.all([
      db.getTripBundle(tripId),
      db.listActiveTripsForUser(user.id),
    ]);
    if (!bundle) throw new ForbiddenError('Trip not found');

    requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    await db.toggleStopVote(tripId, stopId, user.id);
    const stop = bundle.stops.find((s) => s.id === stopId);
    if (stop) {
      const prevVotes = stop.votes ?? [];
      stop.votes = prevVotes.includes(user.id)
        ? prevVotes.filter((v) => v !== user.id)
        : [...prevVotes, user.id];
    }
    return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
