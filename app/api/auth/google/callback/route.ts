import { randomUUID, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  isGoogleOAuthConfigured,
  issueSessionCookie,
  OAUTH_STATE_COOKIE,
  shouldUseSecureCookie,
  verifyOAuthStateToken,
} from '@/server/auth';
import { getDb } from '@/server/db';

function clearStateCookie(res: NextResponse, request: Request) {
  res.cookies.set(OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(request),
    path: '/',
    maxAge: 0,
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const stateParam = url.searchParams.get('state') ?? '';
  const cookieStore = await cookies();
  const stateCookie = cookieStore.get(OAUTH_STATE_COOKIE)?.value ?? '';

  const redirectError = (codeKey: string, next = '/') => {
    const dest = new URL(next, url.origin);
    dest.searchParams.set('authError', codeKey);
    const res = NextResponse.redirect(dest);
    clearStateCookie(res, request);
    return res;
  };

  if (!isGoogleOAuthConfigured()) {
    return redirectError('google_not_configured');
  }

  const a = Buffer.from(stateParam);
  const b = Buffer.from(stateCookie);
  const stateVerified = verifyOAuthStateToken(stateParam);
  if (!stateVerified || a.length !== b.length || !timingSafeEqual(a, b) || !code) {
    return redirectError('google_oauth_failed');
  }

  try {
    const redirectUri =
      process.env.GOOGLE_REDIRECT_URI?.trim() || `${url.origin}/api/auth/google/callback`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
        client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      return redirectError('google_oauth_failed', stateVerified.next);
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return redirectError('google_oauth_failed', stateVerified.next);
    }

    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!profileRes.ok) {
      return redirectError('google_oauth_failed', stateVerified.next);
    }

    const profile = (await profileRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!profile.email || !profile.email_verified) {
      return redirectError('google_email_unverified', stateVerified.next);
    }

    const email = profile.email.toLowerCase();
    const displayName = (profile.name || email.split('@')[0]).slice(0, 80);
    const db = await getDb();
    const existing = await db.findUserByEmail(email);

    const user = await db.upsertUser({
      id: existing ? existing.id : `usr-${randomUUID()}`,
      name: existing?.name || displayName,
      email,
      password_hash: existing?.password_hash ?? null,
      avatar_url: existing?.avatar_url ?? profile.picture ?? null,
      preferred_currency: existing?.preferred_currency ?? 'INR',
      auth_provider: existing?.auth_provider === 'email' ? 'email' : 'google',
      is_demo: false,
      is_guest: false,
      created_at: existing?.created_at ?? new Date().toISOString(),
    });

    const dest = new URL(stateVerified.next || '/', url.origin);
    const response = NextResponse.redirect(dest);
    clearStateCookie(response, request);
    await issueSessionCookie(response, user.id, request);
    return response;
  } catch {
    return redirectError('google_oauth_failed', stateVerified.next);
  }
}
