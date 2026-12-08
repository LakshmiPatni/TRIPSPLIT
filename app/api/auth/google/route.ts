import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  isGoogleOAuthConfigured,
  OAUTH_STATE_COOKIE,
  shouldUseSecureCookie,
  signOAuthStateToken,
} from '@/server/auth';

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/';
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  return '/';
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const nextPath = sanitizeNextPath(url.searchParams.get('next'));

  if (!isGoogleOAuthConfigured()) {
    const wantsJson = request.headers.get('accept')?.includes('application/json');
    if (wantsJson) {
      return NextResponse.json(
        {
          error:
            'Google Sign-In requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env. Use Email Sign Up / Log In below or configure OAuth credentials.',
        },
        { status: 503 },
      );
    }
    const redirectUrl = new URL(nextPath, url.origin);
    redirectUrl.searchParams.set('authError', 'google_not_configured');
    return NextResponse.redirect(redirectUrl);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID!.trim();
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI?.trim() || `${url.origin}/api/auth/google/callback`;

  const stateToken = signOAuthStateToken({
    nonce: randomBytes(16).toString('hex'),
    next: nextPath,
    exp: Date.now() + 10 * 60_000,
  });

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('prompt', 'select_account');
  authUrl.searchParams.set('state', stateToken);

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(OAUTH_STATE_COOKIE, stateToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(request),
    path: '/',
    maxAge: 600,
  });
  return response;
}
