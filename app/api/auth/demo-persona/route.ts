import { NextResponse } from 'next/server';
import {
  isDemoLoginEnabled,
  issueSessionCookie,
  toPublicUser,
} from '@/server/auth';
import { getDb } from '@/server/db';
import { ensureDemoPersonaUser } from '@/server/demo';

export async function POST(request: Request) {
  if (!isDemoLoginEnabled()) {
    return NextResponse.json(
      { error: 'Demo persona login is disabled on this server' },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as { userId?: unknown };
  if (typeof body.userId !== 'string' || !body.userId) {
    return NextResponse.json({ error: 'Valid demo persona is required' }, { status: 400 });
  }

  const db = await getDb();
  const user = await ensureDemoPersonaUser(db, body.userId);
  if (!user) {
    return NextResponse.json({ error: 'Unknown demo persona' }, { status: 400 });
  }

  const response = NextResponse.json({ user: toPublicUser(user) });
  await issueSessionCookie(response, user.id, request);
  return response;
}
