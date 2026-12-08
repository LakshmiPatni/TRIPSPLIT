import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { getDb } from './db';
import type { AuthProvider, UserRow } from './schema';

export const SESSION_COOKIE_NAME = 'tripsplit_session';
export const OAUTH_STATE_COOKIE = 'tripsplit_oauth_state';
export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'AUD', 'THB'] as const;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export function normalizePreferredCurrency(raw: unknown): string {
  if (typeof raw !== 'string') return 'INR';
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : 'INR';
}

export function validateAvatarUrl(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 320_000) {
    throw new Error('Profile picture must be under 300 KB');
  }
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/') ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return trimmed;
  }
  throw new Error('Profile picture must be an HTTPS image URL or PNG/JPEG/WebP upload');
}

export function validateUpiId(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (!/^[a-z0-9._-]{2,64}@[a-z0-9]{2,32}$/.test(trimmed)) {
    throw new Error('UPI ID must look like name@bank (e.g. aman@okicici)');
  }
  return trimmed;
}

export function generateSixDigitJoinCode(existingCodes: Set<string> = new Set()): string {
  for (let i = 0; i < 20; i++) {
    const code = String(randomInt(100000, 1000000));
    if (!existingCodes.has(code)) return code;
  }
  return String(randomInt(100000, 1000000));
}

export function generateGuestClaimCode(): string {
  return `G${randomBytes(3).toString('hex').toUpperCase()}`;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

export function signOAuthStateToken(payload: { nonce: string; next: string; exp: number }): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyOAuthStateToken(
  token: string | undefined,
): { nonce: string; next: string; exp: number } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      nonce?: unknown;
      next?: unknown;
      exp?: unknown;
    };
    if (
      typeof decoded.nonce !== 'string' ||
      typeof decoded.next !== 'string' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return { nonce: decoded.nonce, next: decoded.next, exp: decoded.exp };
  } catch {
    return null;
  }
}

interface SessionPayload {
  sid: string;
  userId: string;
  exp: number;
}

export function isDemoLoginEnabled(): boolean {
  const flag = process.env.ALLOW_DEMO_LOGIN?.trim().toLowerCase();
  return flag === 'true' || flag === '1';
}

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured) return configured;
  const seed = process.env.DATABASE_URL?.trim() || 'tripsplit-local-fallback-secret-v1';
  return createHash('sha256').update(seed).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export function signSessionToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as Partial<SessionPayload>;
    if (
      typeof decoded.sid !== 'string' ||
      !decoded.sid ||
      typeof decoded.userId !== 'string' ||
      !decoded.userId ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return { sid: decoded.sid, userId: decoded.userId, exp: decoded.exp };
  } catch {
    return null;
  }
}

export function shouldUseSecureCookie(request?: Request): boolean {
  if (!request) {
    return process.env.NODE_ENV === 'production';
  }
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  if (request.url.startsWith('https://')) {
    return true;
  }
  try {
    const host = new URL(request.url).hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') {
      return false;
    }
  } catch {
    // Fall through to NODE_ENV check
  }
  return process.env.NODE_ENV === 'production';
}

export async function issueSessionCookie(
  response: NextResponse,
  userId: string,
  request?: Request,
): Promise<void> {
  const now = Date.now();
  const exp = now + SESSION_TTL_MS;
  const sid = randomBytes(24).toString('base64url');

  const db = await getDb();
  await db.createSession({
    id: sid,
    user_id: userId,
    expires_at: new Date(exp).toISOString(),
    created_at: new Date(now).toISOString(),
  });

  const token = signSessionToken({ sid, userId, exp });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(request),
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function revokeSessionCookie(
  response: NextResponse,
  request?: Request,
): Promise<void> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const verified = verifySessionToken(raw);
  if (verified) {
    const db = await getDb();
    await db.deleteSession(verified.sid);
  }
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(request),
    path: '/',
    maxAge: 0,
  });
}

export async function getCurrentUser(): Promise<UserRow | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(raw);
  if (!payload) return null;

  const db = await getDb();
  const session = await db.findSessionById(payload.sid);
  if (!session || session.user_id !== payload.userId) {
    return null;
  }
  const user = await db.findUserById(session.user_id);
  if (!user || user.is_guest) return null;
  return user;
}

export function toPublicUser(user: UserRow): {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  upiId: string | null;
  preferredCurrency: string;
  authProvider: AuthProvider;
  isDemo: boolean;
} {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatar_url ?? null,
    upiId: user.upi_id ?? null,
    preferredCurrency: normalizePreferredCurrency(user.preferred_currency),
    authProvider: user.auth_provider ?? (user.is_demo ? 'demo' : 'email'),
    isDemo: user.is_demo,
  };
}
