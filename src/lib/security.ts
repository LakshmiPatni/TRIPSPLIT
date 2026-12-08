import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Creates a 256-bit random invite token. It is URL-safe and not guessable.
 * Show this to the admin once and store only its hash.
 */
export function generateInviteToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Hashes a token for storage, so a database leak does not expose live invite links. */
export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Compares a candidate token against the stored hash in constant time. */
export function inviteTokenMatches(candidateToken: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashInviteToken(candidateToken), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return candidate.length === stored.length && timingSafeEqual(candidate, stored);
}
