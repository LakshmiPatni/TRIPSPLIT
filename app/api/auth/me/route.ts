import { NextResponse } from 'next/server';
import {
  getCurrentUser,
  isDemoLoginEnabled,
  isGoogleOAuthConfigured,
  toPublicUser,
} from '@/server/auth';
import { getDb } from '@/server/db';

export async function GET() {
  const user = await getCurrentUser();
  const db = await getDb();
  const pendingClaims = user ? await db.listPendingClaimsForUser(user.email) : [];
  return NextResponse.json({
    user: user ? toPublicUser(user) : null,
    pendingClaims,
    storageMode: db.mode,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    allowDemoLogin: isDemoLoginEnabled(),
    googleOAuthEnabled: isGoogleOAuthConfigured(),
  });
}
