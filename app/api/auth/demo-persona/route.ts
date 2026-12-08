import { NextResponse } from 'next/server';
import {
  isDemoLoginEnabled,
  issueSessionCookie,
  toPublicUser,
} from '@/server/auth';
import { getDb } from '@/server/db';
import { ensureDemoPersonaUser } from '@/server/demo';
import { buildTripWorkspaceDTO } from '@/server/trip-service';

export async function POST(request: Request) {
  if (!isDemoLoginEnabled()) {
    return NextResponse.json(
      { error: 'Demo persona login is disabled on this server' },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    userId?: unknown;
    tripId?: unknown;
  };
  if (typeof body.userId !== 'string' || !body.userId) {
    return NextResponse.json({ error: 'Valid demo persona is required' }, { status: 400 });
  }

  const db = await getDb();
  const user = await ensureDemoPersonaUser(db, body.userId);
  if (!user) {
    return NextResponse.json({ error: 'Unknown demo persona' }, { status: 400 });
  }

  let workspace: ReturnType<typeof buildTripWorkspaceDTO> | undefined;
  if (typeof body.tripId === 'string' && body.tripId.trim()) {
    try {
      const [bundle, userRooms] = await Promise.all([
        db.getTripBundle(body.tripId.trim()),
        db.listActiveTripsForUser(user.id),
      ]);
      if (bundle) {
        workspace = buildTripWorkspaceDTO(bundle, user.id, userRooms);
      }
    } catch {
      // Fall back to returning user only if viewer is not a member of that trip
    }
  }

  const response = NextResponse.json({
    user: toPublicUser(user),
    ...(workspace ? { workspace } : {}),
  });
  await issueSessionCookie(response, user.id, request);
  return response;
}
