import { NextResponse } from 'next/server';
import {
  ForbiddenError,
  generateInviteToken,
  hashInviteToken,
  requireOpenTrip,
} from '@/src/index';
import { generateSixDigitJoinCode, getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { rowToDomainTrip } from '@/server/schema';
import { mapAuthError, requireRoomAdmin } from '@/server/trip-service';

export async function POST(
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

    requireRoomAdmin(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const existingTrips = await db.listAllTrips();
    const usedCodes = new Set(
      existingTrips.map((t) => t.join_code).filter((c): c is string => Boolean(c)),
    );
    const inviteToken = generateInviteToken();
    const joinCode = generateSixDigitJoinCode(usedCodes);

    await db.updateInviteCodes(
      tripId,
      hashInviteToken(inviteToken),
      joinCode,
      hashInviteToken(joinCode),
    );

    return NextResponse.json({ inviteToken, joinCode });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
