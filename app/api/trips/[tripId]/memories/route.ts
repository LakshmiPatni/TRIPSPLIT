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
  const body = (await request.json().catch(() => ({}))) as {
    caption?: unknown;
    stopId?: unknown;
    stopName?: unknown;
    imageUrl?: unknown;
  };

  const caption = cleanText(body.caption, 400);
  if (!caption) {
    return NextResponse.json({ error: 'Caption is required (max 400 chars)' }, { status: 400 });
  }

  const rawImage = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
  const safeImageUrl =
    rawImage &&
    (rawImage.startsWith('https://') ||
      rawImage.startsWith('http://') ||
      rawImage.startsWith('data:image/')) &&
    rawImage.length <= 450_000
      ? rawImage
      : null;

  try {
    const db = await getDb();
    const [bundle, userRooms] = await Promise.all([
      db.getTripBundle(tripId),
      db.listActiveTripsForUser(user.id),
    ]);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);

    const matchedStop =
      typeof body.stopId === 'string'
        ? bundle.stops.find((s) => s.id === body.stopId) ?? null
        : null;
    const stopName =
      matchedStop?.name ?? cleanText(body.stopName, 100) ?? bundle.trip.destination;

    const newMemory = {
      id: `mempost-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      stop_id: matchedStop?.id ?? null,
      stop_name: stopName,
      author_user_id: user.id,
      author_name: caller.display_name,
      caption,
      image_url: safeImageUrl,
      reactions: {},
      created_at: new Date().toISOString(),
    };
    await db.createMemory(newMemory);
    bundle.memories = [newMemory, ...bundle.memories];
    return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms), {
      status: 201,
    });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    memoryId?: unknown;
    emoji?: unknown;
  };

  const memoryId = typeof body.memoryId === 'string' ? body.memoryId : '';
  const emoji = typeof body.emoji === 'string' ? body.emoji : '';
  const allowedEmojis = new Set(['❤️', '🔥', '🙌', '📍']);
  if (!memoryId || !allowedEmojis.has(emoji)) {
    return NextResponse.json({ error: 'Valid memoryId and reaction emoji required' }, { status: 400 });
  }

  try {
    const db = await getDb();
    const [bundle, userRooms] = await Promise.all([
      db.getTripBundle(tripId),
      db.listActiveTripsForUser(user.id),
    ]);
    if (!bundle) throw new ForbiddenError('Trip not found');

    requireRoomActiveMember(bundle, user.id);

    await db.toggleMemoryReaction(tripId, memoryId, emoji, user.id);
    const mem = bundle.memories.find((m) => m.id === memoryId);
    if (mem) {
      const existing = mem.reactions?.[emoji] ?? [];
      mem.reactions = {
        ...(mem.reactions ?? {}),
        [emoji]: existing.includes(user.id)
          ? existing.filter((id) => id !== user.id)
          : [...existing, user.id],
      };
    }
    return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
