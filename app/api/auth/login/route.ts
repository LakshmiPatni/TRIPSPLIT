import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText } from '@/src/index';
import { isDemoLoginEnabled, issueSessionCookie, toPublicUser, verifyPassword } from '@/server/auth';
import { getDb } from '@/server/db';
import { DEMO_PERSONAS, seedRajasthanDemoTrip } from '@/server/demo';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const emailRaw = cleanText(body.email, 120);
    const nameRaw = cleanText(body.name, 80);
    const password = typeof body.password === 'string' ? body.password : '';
    const quick = Boolean(body.quick);

    if (!emailRaw || !emailRaw.includes('@')) {
      return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 });
    }
    const email = emailRaw.toLowerCase();

    const db = await getDb();
    let existing = await db.findUserByEmail(email);
    if (!existing && isDemoLoginEnabled() && DEMO_PERSONAS.some((p) => p.email === email)) {
      await seedRajasthanDemoTrip({ reset: false, database: db });
      existing = await db.findUserByEmail(email);
    }

    let user;
    if (existing) {
      if (!quick && existing.password_hash && !verifyPassword(password, existing.password_hash)) {
        return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
      }
      if (existing.is_demo && !quick && !existing.password_hash) {
        return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
      }
      user =
        nameRaw && quick && nameRaw !== existing.name && !existing.is_demo
          ? await db.upsertUser({ ...existing, name: nameRaw })
          : existing;
    } else {
      if (!quick) {
        return NextResponse.json(
          { error: 'No account found for this email. Switch to Sign Up or use Quick Login.' },
          { status: 401 },
        );
      }
      const displayName = nameRaw || email.split('@')[0];
      user = await db.upsertUser({
        id: `usr-${randomUUID()}`,
        name: displayName,
        email,
        password_hash: null,
        is_demo: false,
        created_at: new Date().toISOString(),
      });
    }

    const response = NextResponse.json({ user: toPublicUser(user) });
    await issueSessionCookie(response, user.id, request);
    return response;
  } catch {
    return NextResponse.json({ error: 'Unable to sign in' }, { status: 400 });
  }
}
