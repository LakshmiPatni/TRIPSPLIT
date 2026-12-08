import { NextResponse } from 'next/server';
import { cleanText } from '@/src/index';
import {
  getCurrentUser,
  normalizePreferredCurrency,
  toPublicUser,
  validateAvatarUrl,
  validateUpiId,
} from '@/server/auth';
import { getDb } from '@/server/db';

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nextName =
      body.name !== undefined ? cleanText(body.name, 80) : user.name;
    if (!nextName) {
      return NextResponse.json(
        { error: 'Display name is required (max 80 chars)' },
        { status: 400 },
      );
    }

    const nextCurrency =
      body.preferredCurrency !== undefined
        ? normalizePreferredCurrency(body.preferredCurrency)
        : normalizePreferredCurrency(user.preferred_currency);

    const nextAvatar =
      body.avatarUrl !== undefined ? validateAvatarUrl(body.avatarUrl) : (user.avatar_url ?? null);

    const nextUpiId =
      body.upiId !== undefined ? validateUpiId(body.upiId) : (user.upi_id ?? null);

    const db = await getDb();
    const updated = await db.upsertUser({
      ...user,
      name: nextName,
      preferred_currency: nextCurrency,
      avatar_url: nextAvatar,
      upi_id: nextUpiId,
    });
    if (nextName !== user.name) {
      await db.syncMemberDisplayName(user.id, nextName);
    }

    return NextResponse.json({ user: toPublicUser(updated) });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unable to update profile';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
