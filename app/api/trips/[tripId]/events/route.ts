import { NextResponse } from 'next/server';
import { ForbiddenError } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { subscribeTripEvents } from '@/server/realtime';
import { requireRoomActiveMember } from '@/server/trip-service';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;
  const db = await getDb();
  const bundle = await db.getTripBundle(tripId);
  if (!bundle) {
    return NextResponse.json({ error: 'Trip not found' }, { status: 404 });
  }

  try {
    requireRoomActiveMember(bundle, user.id);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    return NextResponse.json({ error: 'Access denied' }, { status: 403 });
  }

  // Real-time stream only operates while trip is OPEN ("ON and live")
  if (bundle.trip.status !== 'open') {
    return NextResponse.json(
      { error: 'Trip is closed; live updates are paused' },
      { status: 409 },
    );
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ kind: 'connected', tripId, version: bundle.trip.version ?? 1 })}\n\n`,
        ),
      );

      const unsubscribe = subscribeTripEvents(tripId, (event) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // Stream closed
        }
      });

      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          // Stream closed
        }
      }, 20_000);

      cleanup = () => {
        clearInterval(keepAlive);
        unsubscribe();
      };

      request.signal.addEventListener('abort', () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
