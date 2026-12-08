import { NextResponse } from 'next/server';
import { ForbiddenError } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { touchTripPresence } from '@/server/realtime';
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
  const body = (await request.json().catch(() => ({}))) as {
    currentTab?: string;
    sinceVersion?: number;
  };

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    const currentVersion = bundle.trip.version ?? 1;

    // Live presence & notifications ONLY run when trip is OPEN ("ON and live")
    if (bundle.trip.status !== 'open') {
      return NextResponse.json({
        version: currentVersion,
        isLive: false,
        livePresence: [],
        changed: typeof body.sinceVersion === 'number' && body.sinceVersion !== currentVersion,
      });
    }

    const livePresence = touchTripPresence(tripId, {
      userId: user.id,
      displayName: caller.display_name,
      avatarUrl: user.avatar_url ?? null,
      currentTab: typeof body.currentTab === 'string' ? body.currentTab : 'overview',
    });

    const changed =
      typeof body.sinceVersion === 'number' && body.sinceVersion !== currentVersion;
    const workspace = changed
      ? buildTripWorkspaceDTO(bundle, user.id, await db.listActiveTripsForUser(user.id))
      : undefined;

    return NextResponse.json({
      version: currentVersion,
      isLive: true,
      livePresence,
      changed,
      workspace,
    });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}

export async function PATCH(
  _request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    requireRoomActiveMember(bundle, user.id);
    await db.markNotificationsRead(tripId, user.id);

    const updated = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(buildTripWorkspaceDTO(updated, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
