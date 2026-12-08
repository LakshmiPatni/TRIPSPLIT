'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Compass, KeyRound, UserCheck } from 'lucide-react';
import ClientOnly from './ClientOnly';
import PreferenceSelector from './PreferenceSelector';
import ThemeToggle from './ThemeToggle';
import type { PendingInviteClaim, PublicUser, TravelPreference } from './types';

interface JoinClientProps {
  initialUser: PublicUser | null;
  initialToken: string;
  initialClaimCode?: string;
  initialPendingClaims?: PendingInviteClaim[];
  googleOAuthEnabled?: boolean;
}

export default function JoinClient({
  initialUser,
  initialToken,
  initialClaimCode = '',
  initialPendingClaims = [],
  googleOAuthEnabled = false,
}: JoinClientProps) {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(initialUser);
  const [authMode, setAuthMode] = useState<'signup' | 'signin'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState(initialToken);
  const [claimCode, setClaimCode] = useState(initialClaimCode);
  const [pendingClaims, setPendingClaims] = useState<PendingInviteClaim[]>(initialPendingClaims);
  const [joinPreferences, setJoinPreferences] = useState<TravelPreference[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ensureAuthenticated(): Promise<boolean> {
    if (user) return true;
    const endpoint = authMode === 'signup' ? '/api/auth/register' : '/api/auth/login';
    const payload =
      authMode === 'signup'
        ? { name, email, password }
        : { email, password, quick: false };

    const authRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const authData = (await authRes.json()) as { user?: PublicUser; error?: string };
    if (!authRes.ok || !authData.user) {
      setError(authData.error || 'Could not authenticate');
      return false;
    }
    setUser(authData.user);
    return true;
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const ok = await ensureAuthenticated();
      if (!ok) return;

      if (claimCode.trim()) {
        const claimRes = await fetch('/api/trips/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ claimCode: claimCode.trim() }),
        });
        const claimData = (await claimRes.json()) as { tripId?: string; error?: string };
        if (!claimRes.ok || !claimData.tripId) {
          setError(claimData.error || 'Unable to claim guest profile');
          return;
        }
        router.push(`/trips/${claimData.tripId}`);
        return;
      }

      const res = await fetch('/api/trips/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: token, preferences: joinPreferences }),
      });
      const data = (await res.json()) as { tripId?: string; error?: string };
      if (!res.ok || !data.tripId) {
        setError(data.error || 'Unable to join travel room');
        return;
      }
      router.push(`/trips/${data.tripId}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimItem(item: PendingInviteClaim) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/trips/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tripId: item.tripId, memberId: item.memberId }),
      });
      const data = (await res.json()) as { tripId?: string; error?: string };
      if (!res.ok || !data.tripId) {
        setError(data.error || 'Unable to claim profile');
        return;
      }
      setPendingClaims((prev) => prev.filter((p) => p.memberId !== item.memberId));
      router.push(`/trips/${data.tripId}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <ClientOnly
      fallback={
        <div className="container" style={{ maxWidth: 540, paddingTop: 40 }}>
          <div className="skeleton" style={{ height: 320, borderRadius: 16 }} />
        </div>
      }
    >
      <div className="container" style={{ maxWidth: 540, paddingTop: 40, paddingBottom: 48 }}>
        <div className="stack" style={{ gap: 16 }}>
          <div className="between">
            <Link href="/" className="row muted" style={{ fontSize: '0.9rem' }}>
              <ArrowLeft size={16} /> Back to TripSplit
            </Link>
            <ThemeToggle />
          </div>

          <div className="card">
            <div className="row" style={{ marginBottom: 12 }}>
              <span className="brand-mark">
                <Compass size={18} />
              </span>
              <div>
                <h1 style={{ margin: 0, fontSize: '1.25rem' }}>
                  Join Travel Room via Link or 6-Digit Code
                </h1>
                <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
                  Sign in with Google or email to join the shared trip or claim your guest expenses.
                </p>
              </div>
            </div>

            {error && (
              <div className="alert alert-error" style={{ marginBottom: 12 }}>
                <span>{error}</span>
              </div>
            )}

            {user && pendingClaims.length > 0 && (
              <div className="card-subtle stack" style={{ gap: 8, marginBottom: 14 }}>
                <strong style={{ fontSize: '0.9rem' }}>
                  Matching Guest / Invited Profiles Found:
                </strong>
                {pendingClaims.map((item) => (
                  <div key={item.memberId} className="between" style={{ gap: 8 }}>
                    <span style={{ fontSize: '0.84rem' }}>
                      <strong>{item.tripName}</strong> ({item.displayName})
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={loading}
                      onClick={() => handleClaimItem(item)}
                    >
                      <UserCheck size={13} /> Claim &amp; Enter
                    </button>
                  </div>
                ))}
              </div>
            )}

            {!user && (
              <div className="stack" style={{ gap: 10, marginBottom: 12 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ justifyContent: 'center', fontWeight: 700 }}
                  onClick={() => {
                    if (!googleOAuthEnabled) {
                      setError(
                        'Set GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in .env for Google OAuth, or use email below.',
                      );
                      return;
                    }
                    const nextTarget = initialToken
                      ? `/join/${encodeURIComponent(initialToken)}`
                      : '/join';
                    window.location.href = `/api/auth/google?next=${encodeURIComponent(nextTarget)}`;
                  }}
                >
                  Continue with Google
                </button>

                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${authMode === 'signup' ? 'btn-primary' : ''}`}
                    onClick={() => setAuthMode('signup')}
                  >
                    New User? Sign Up
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${authMode === 'signin' ? 'btn-primary' : ''}`}
                    onClick={() => setAuthMode('signin')}
                  >
                    Existing User? Log In
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleJoin} className="stack">
              {user ? (
                <div className="alert alert-info">
                  <span>
                    Joining as <strong>{user.name}</strong> ({user.email})
                  </span>
                </div>
              ) : (
                <>
                  {authMode === 'signup' && (
                    <div className="field">
                      <label htmlFor="join-name">Full Name</label>
                      <input
                        id="join-name"
                        className="input"
                        placeholder="e.g. Neha Kapoor"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                    </div>
                  )}
                  <div className="field">
                    <label htmlFor="join-email">Email</label>
                    <input
                      id="join-email"
                      type="email"
                      className="input"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="join-password">Password</label>
                    <input
                      id="join-password"
                      type="password"
                      className="input"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  </div>
                </>
              )}

              <PreferenceSelector
                value={joinPreferences}
                onChange={setJoinPreferences}
                disabled={loading}
              />

              <div className="field">
                <label htmlFor="join-token">Invite Link, Token, or 6-Digit Room Code</label>
                <input
                  id="join-token"
                  className="input mono"
                  placeholder="e.g. 847291 or invite token"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  required={!claimCode.trim()}
                />
              </div>

              <div className="field">
                <label htmlFor="join-claim">Guest Claim Code (optional, if claiming past guest expenses)</label>
                <input
                  id="join-claim"
                  className="input mono"
                  placeholder="e.g. G4F9A2C"
                  value={claimCode}
                  onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
                />
              </div>

              <button type="submit" className="btn btn-primary" disabled={loading}>
                <KeyRound size={16} />
                {loading
                  ? 'Joining Room...'
                  : claimCode.trim()
                    ? 'Claim Guest Profile & Enter'
                    : 'Join Travel Room'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </ClientOnly>
  );
}
