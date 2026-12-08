import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText } from '@/src/index';
import {
  hashPassword,
  issueSessionCookie,
  normalizePreferredCurrency,
  toPublicUser,
  validateAvatarUrl,
} from '@/server/auth';
import { getDb } from '@/server/db';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const name = cleanText(body.name, 80);
    const emailRaw = cleanText(body.email, 120);
    const password = typeof body.password === 'string' ? body.password : '';
    const preferredCurrency = normalizePreferredCurrency(body.preferredCurrency);
    const avatarUrl = validateAvatarUrl(body.avatarUrl);

    if (!name) {
      return NextResponse.json(
        { error: 'Display name is required (max 80 chars)' },
        { status: 400 },
      );
    }
    if (!emailRaw || !emailRaw.includes('@')) {
      return NextResponse.json(
        { error: 'A valid email address is required' },
        { status: 400 },
      );
    }
    const email = emailRaw.toLowerCase();

    const db = await getDb();
    const existing = await db.findUserByEmail(email);
    if (existing && !existing.is_guest) {
      return NextResponse.json(
        { error: 'An account with this email already exists. Please sign in instead.' },
        { status: 409 },
      );
    }

    const user = await db.upsertUser({
      id: existing ? existing.id : `usr-${randomUUID()}`,
      name,
      email,
      password_hash: password.trim().length > 0 ? hashPassword(password) : null,
      avatar_url: avatarUrl,
      preferred_currency: preferredCurrency,
      auth_provider: 'email',
      is_demo: false,
      is_guest: false,
      created_at: existing?.created_at ?? new Date().toISOString(),
    });

    const response = NextResponse.json({ user: toPublicUser(user) }, { status: 201 });
    await issueSessionCookie(response, user.id, request);
    return response;
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unable to register account';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
