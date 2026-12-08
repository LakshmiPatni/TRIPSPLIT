import { NextResponse } from 'next/server';
import {
  isDemoLoginEnabled,
  issueSessionCookie,
  toPublicUser,
} from '@/server/auth';
import { getDb } from '@/server/db';
import { DEMO_PERSONAS, seedRajasthanDemoTrip } from '@/server/demo';

export async function POST(request: Request) {
  if (!isDemoLoginEnabled()) {
    return NextResponse.json(
      { error: 'Demo login is disabled. Set ALLOW_DEMO_LOGIN=true to enable.' },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as { reset?: unknown };
  const db = await getDb();
  const seeded = await seedRajasthanDemoTrip({
    reset: Boolean(body.reset),
    database: db,
  });
  const aman = await db.findUserById(DEMO_PERSONAS[0].id);
  if (!aman) {
    return NextResponse.json({ error: 'Failed to load demo admin user' }, { status: 500 });
  }

  const response = NextResponse.json({
    ...seeded,
    user: toPublicUser(aman),
  });
  await issueSessionCookie(response, aman.id, request);
  return response;
}
