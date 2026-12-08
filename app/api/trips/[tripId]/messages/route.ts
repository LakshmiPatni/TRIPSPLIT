import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText, ForbiddenError } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { buildTripWorkspaceDTO, mapAuthError, requireRoomActiveMember } from '@/server/trip-service';

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { body?: unknown };
  const text = cleanText(body.body, 500);
  if (!text) {
    return NextResponse.json({ error: 'Message cannot be empty' }, { status: 400 });
  }

  try {
    const db = await getDb();
    const [bundle, userRooms] = await Promise.all([
      db.getTripBundle(tripId),
      db.listActiveTripsForUser(user.id),
    ]);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);

    const newMsg = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      sender_user_id: user.id,
      sender_name: caller.display_name,
      body: text,
      kind: 'chat' as const,
      created_at: new Date().toISOString(),
    };
    await db.createMessage(newMsg);
    bundle.messages = [...bundle.messages, newMsg];
    return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms), {
      status: 201,
    });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
