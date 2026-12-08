'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Archive,
  ArrowRight,
  Calendar,
  Compass,
  FolderHeart,
  KeyRound,
  LogOut,
  MapPin,
  Plus,
  Receipt,
  Search,
  Settings,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import AppShell, { type SearchableItem, type ShellSection } from './AppShell';
import ClientOnly from './ClientOnly';
import CreateTripWizardModal from './CreateTripWizardModal';
import ExploreDestinationsView from './ExploreDestinationsView';
import PreferenceSelector from './PreferenceSelector';
import ThemeToggle from './ThemeToggle';
import UserCalendarDashboard from './UserCalendarDashboard';
import { compressImageToDataUrl } from './image-compress';
import {
  CURRENCY_OPTIONS,
  EXPLORE_DESTINATIONS,
  getDestinationPhoto,
  HERO_AUTH_PHOTO,
} from './travel-photos';
import type {
  PendingInviteClaim,
  PublicUser,
  TravelPreference,
  TripSummary,
  UserCalendarEvent,
} from './types';

interface HomeClientProps {
  initialUser: PublicUser | null;
  initialTrips: TripSummary[];
  initialPendingClaims?: PendingInviteClaim[];
  initialCalendarEvents?: UserCalendarEvent[];
  storageMode: 'postgres' | 'local';
  aiConfigured: boolean;
  allowDemoLogin: boolean;
  googleOAuthEnabled?: boolean;
}

const AVATAR_PRESETS = [
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Aarav',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Riya',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Karan',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Neha',
];

const WELCOME_DEMO_PROFILES = [
  {
    id: 'demo-user-aman',
    name: 'Aman Sharma',
    email: 'aman@tripsplit.demo',
    password: 'demo1234',
    role: 'Admin • Day 1',
    summary: 'Trip organizer · Likes Historical places & Nature',
  },
  {
    id: 'demo-user-riya',
    name: 'Riya Verma',
    email: 'riya@tripsplit.demo',
    password: 'demo1234',
    role: 'Member • Day 1',
    summary: 'Joined Day 1 · Likes Shopping & Food',
  },
  {
    id: 'demo-user-karan',
    name: 'Karan Mehta',
    email: 'karan@tripsplit.demo',
    password: 'demo1234',
    role: 'Member • Day 1',
    summary: 'Joined Day 1 · Likes Adventure & Nightlife',
  },
  {
    id: 'demo-user-neha',
    name: 'Neha Kapoor',
    email: 'neha@tripsplit.demo',
    password: 'demo1234',
    role: 'Late Joiner • Day 4',
    summary: 'Joined Day 4 · Likes Relaxation & Budget-friendly',
  },
] as const;

function GoogleBadgeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function getTripLifecycle(trip: TripSummary, archivedIds: string[]): 'Upcoming' | 'Ongoing' | 'Completed' | 'Archived' {
  if (archivedIds.includes(trip.id)) return 'Archived';
  if (trip.status === 'closed') return 'Completed';
  const today = new Date().toISOString().slice(0, 10);
  if (trip.startDate > today) return 'Upcoming';
  return 'Ongoing';
}

function getCountdownLabel(startDate: string): string {
  const diffDays = Math.ceil(
    (new Date(`${startDate}T00:00:00`).getTime() - Date.now()) / 86_400_000,
  );
  if (diffDays > 1) return `Starts in ${diffDays} days`;
  if (diffDays === 1) return 'Starts tomorrow';
  if (diffDays === 0) return 'Starts today!';
  return 'Adventure in progress';
}

export default function HomeClient({
  initialUser,
  initialTrips,
  initialPendingClaims = [],
  initialCalendarEvents = [],
  storageMode,
  allowDemoLogin,
  googleOAuthEnabled = false,
}: HomeClientProps) {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(initialUser);
  const [trips, setTrips] = useState<TripSummary[]>(initialTrips);
  const [pendingClaims, setPendingClaims] = useState<PendingInviteClaim[]>(initialPendingClaims);
  const [calendarEvents, setCalendarEvents] = useState<UserCalendarEvent[]>(initialCalendarEvents);

  // Shell section & filters
  const [section, setSection] = useState<ShellSection>('home');
  const [tripsFilter, setTripsFilter] = useState<'All Trips' | 'Upcoming' | 'Ongoing' | 'Completed' | 'Archived'>('All Trips');
  const [tripsSearch, setTripsSearch] = useState('');
  const [archivedIds, setArchivedIds] = useState<string[]>([]);

  // Auth state
  const [authMode, setAuthMode] = useState<'signup' | 'signin'>('signup');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authCurrency, setAuthCurrency] = useState('INR');
  const [authLoading, setAuthLoading] = useState(false);

  // Settings / Profile state
  const [profileName, setProfileName] = useState(initialUser?.name ?? '');
  const [profileCurrency, setProfileCurrency] = useState(initialUser?.preferredCurrency ?? 'INR');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState(initialUser?.avatarUrl ?? '');
  const [profileUpiId, setProfileUpiId] = useState(initialUser?.upiId ?? '');
  const [profileLanguage, setProfileLanguage] = useState('English (India)');
  const [defaultPrefs, setDefaultPrefs] = useState<TravelPreference[]>(['historical', 'food']);
  const [aiPersonalization, setAiPersonalization] = useState(true);
  const [pushNotifications, setPushNotifications] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);

  // Create Wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardDest, setWizardDest] = useState('');
  const [wizardCover, setWizardCover] = useState('');

  // Join / Claim modal or inline state
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinTab, setJoinTab] = useState<'join' | 'claim'>('join');
  const [inviteCode, setInviteCode] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const [toast, setToast] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  function showToast(kind: 'error' | 'success', text: string) {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  }

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedArch = window.localStorage.getItem('tripsplit_archived_trips');
    if (savedArch) {
      try {
        setArchivedIds(JSON.parse(savedArch) as string[]);
      } catch {
        // ignore
      }
    }
    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get('authError');
    if (oauthErr) {
      showToast('error', decodeURIComponent(oauthErr));
    }
  }, []);

  async function refreshTripsAndClaims() {
    const res = await fetch('/api/trips');
    if (res.ok) {
      const data = (await res.json()) as {
        trips: TripSummary[];
        pendingClaims?: PendingInviteClaim[];
        calendarEvents?: UserCalendarEvent[];
      };
      setTrips(data.trips);
      setPendingClaims(data.pendingClaims ?? []);
      setCalendarEvents(data.calendarEvents ?? []);
    }
  }

  function handleGoogleClick() {
    if (!googleOAuthEnabled) {
      showToast(
        'error',
        'Set GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in .env to enable Google Sign-In, or use email below.',
      );
      return;
    }
    window.location.href = '/api/auth/google?next=/';
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setToast(null);
    setAuthLoading(true);
    try {
      const endpoint = authMode === 'signup' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        authMode === 'signup'
          ? {
              name: authName,
              email: authEmail,
              password: authPassword,
              preferredCurrency: authCurrency,
            }
          : { email: authEmail, password: authPassword, quick: false };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { user?: PublicUser; error?: string };
      if (!res.ok || !data.user) {
        showToast('error', data.error || 'Authentication failed');
        return;
      }
      setUser(data.user);
      setProfileName(data.user.name);
      setProfileCurrency(data.user.preferredCurrency ?? 'INR');
      setProfileAvatarUrl(data.user.avatarUrl ?? '');
      setProfileUpiId(data.user.upiId ?? '');
      showToast('success', `Welcome aboard, ${data.user.name}!`);
      await refreshTripsAndClaims();
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleProfileSave(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: profileName,
          preferredCurrency: profileCurrency,
          avatarUrl: profileAvatarUrl.trim() || null,
          upiId: profileUpiId.trim() || null,
        }),
      });
      const data = (await res.json()) as { user?: PublicUser; error?: string };
      if (!res.ok || !data.user) {
        showToast('error', data.error || 'Could not update profile');
        return;
      }
      setUser(data.user);
      showToast('success', 'Profile & preferences saved!');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, 220_000, 640);
      setProfileAvatarUrl(compressed);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Could not process profile photo.',
      );
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setTrips([]);
    setPendingClaims([]);
    setCalendarEvents([]);
    setSection('home');
    showToast('success', 'Signed out cleanly.');
  }

  async function handleJoinTrip(e: React.FormEvent) {
    e.preventDefault();
    setJoinLoading(true);
    try {
      const res = await fetch('/api/trips/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: inviteCode, preferences: defaultPrefs }),
      });
      const data = (await res.json()) as { tripId?: string; error?: string };
      if (!res.ok || !data.tripId) {
        showToast('error', data.error || 'Could not join travel room');
        return;
      }
      router.push(`/trips/${data.tripId}`);
    } finally {
      setJoinLoading(false);
    }
  }

  async function handleClaimGuestByCode(e: React.FormEvent) {
    e.preventDefault();
    setJoinLoading(true);
    try {
      const res = await fetch('/api/trips/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimCode }),
      });
      const data = (await res.json()) as { tripId?: string; error?: string };
      if (!res.ok || !data.tripId) {
        showToast('error', data.error || 'Could not claim guest profile');
        return;
      }
      router.push(`/trips/${data.tripId}`);
    } finally {
      setJoinLoading(false);
    }
  }

  async function handleAcceptPendingClaim(item: PendingInviteClaim) {
    setClaimingId(item.memberId);
    try {
      const res = await fetch('/api/trips/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tripId: item.tripId, memberId: item.memberId }),
      });
      const data = (await res.json()) as { tripId?: string; error?: string };
      if (!res.ok || !data.tripId) {
        showToast('error', data.error || 'Could not claim profile');
        return;
      }
      router.push(`/trips/${data.tripId}`);
    } finally {
      setClaimingId(null);
    }
  }

  function toggleArchiveTrip(tripId: string) {
    setArchivedIds((prev) => {
      const next = prev.includes(tripId)
        ? prev.filter((id) => id !== tripId)
        : [...prev, tripId];
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('tripsplit_archived_trips', JSON.stringify(next));
      }
      return next;
    });
  }

  const featuredTrip = useMemo(() => {
    const active = trips.filter((t) => !archivedIds.includes(t.id) && t.status === 'open');
    return active[0] ?? trips[0] ?? null;
  }, [trips, archivedIds]);

  const filteredTrips = useMemo(() => {
    const q = tripsSearch.trim().toLowerCase();
    return trips.filter((t) => {
      const lifecycle = getTripLifecycle(t, archivedIds);
      if (tripsFilter !== 'All Trips' && lifecycle !== tripsFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.origin.toLowerCase().includes(q) ||
        t.destination.toLowerCase().includes(q)
      );
    });
  }, [trips, tripsFilter, tripsSearch, archivedIds]);

  const globalSearchItems: SearchableItem[] = useMemo(
    () => [
      ...trips.map((t) => ({
        id: `search-trip-${t.id}`,
        label: t.name,
        sublabel: `${t.origin} → ${t.destination} (${t.startDate})`,
        kind: 'Trip' as const,
        onSelect: () => router.push(`/trips/${t.id}`),
      })),
      ...EXPLORE_DESTINATIONS.map((d) => ({
        id: `search-dest-${d.id}`,
        label: d.city,
        sublabel: `${d.region}, ${d.country} • ${d.category}`,
        kind: 'Destination' as const,
        onSelect: () => setSection('explore'),
      })),
    ],
    [trips, router],
  );

  // SCREEN 1 — Welcome & Authentication (Signed-out Experience)
  if (!user) {
    return (
      <ClientOnly
        fallback={
          <div className="container" style={{ paddingTop: 40 }}>
            <div className="skeleton" style={{ height: 460, borderRadius: 20 }} />
          </div>
        }
      >
        <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
          {toast && (
            <div className="toast-stack" role="status">
              <div className={`toast ${toast.kind === 'error' ? 'alert-error' : 'alert-success'}`}>
                <span>{toast.text}</span>
                <button type="button" className="btn btn-sm" onClick={() => setToast(null)}>
                  <X size={13} />
                </button>
              </div>
            </div>
          )}

          <header className="topbar">
            <div className="container topbar-inner">
              <Link href="/" className="brand">
                <span className="brand-mark">
                  <Compass size={19} />
                </span>
                <span>TripSplit</span>
              </Link>
              <div className="row" style={{ gap: 8 }}>
                <ThemeToggle />
                <Link href="/join" className="btn btn-sm">
                  <KeyRound size={14} /> Have an Invite?
                </Link>
                {allowDemoLogin && (
                  <Link href="/demo" className="btn btn-sm btn-primary">
                    <Sparkles size={14} /> Explore Live Demo
                  </Link>
                )}
              </div>
            </div>
          </header>

          <main className="container" style={{ paddingTop: 28, paddingBottom: 56 }}>
            <div
              className="card"
              style={{
                padding: 0,
                overflow: 'hidden',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))',
                borderRadius: 22,
              }}
            >
              {/* Large Scenic Travel Photography Panel */}
              <div style={{ position: 'relative', minHeight: 420 }}>
                <img
                  src={HERO_AUTH_PHOTO}
                  alt="Travelers exploring sunlit arches together"
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background:
                      'linear-gradient(180deg, rgba(41,38,56,0.16) 0%, rgba(41,38,56,0.82) 100%)',
                    padding: 32,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-end',
                    color: '#fff',
                  }}
                >
                  <span
                    className="badge"
                    style={{
                      alignSelf: 'flex-start',
                      marginBottom: 12,
                      background: 'rgba(255,255,255,0.2)',
                      color: '#fff',
                      backdropFilter: 'blur(8px)',
                    }}
                  >
                    Every journey. Every expense. One shared adventure.
                  </span>
                  <h1 style={{ margin: '0 0 10px', fontSize: '2.15rem', lineHeight: 1.12 }}>
                    Your next adventure starts together.
                  </h1>
                  <p style={{ margin: 0, opacity: 0.9, fontSize: '0.96rem', maxWidth: 460 }}>
                    Discover destinations together, build collaborative multi-stop routes, let TripMate match everyone&apos;s vibe, and keep group spending effortless.
                  </p>
                </div>
              </div>

              {/* Clean Auth Card */}
              <div style={{ padding: '32px 28px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16 }}>
                <div>
                  <h2 style={{ margin: '0 0 4px', fontSize: '1.35rem' }}>Welcome to TripSplit</h2>
                  <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
                    Sign in to plan trips with friends, or join a group using an invitation link.
                  </p>
                </div>

                <button
                  type="button"
                  className="btn"
                  style={{ width: '100%', justifyContent: 'center', padding: '11px 16px' }}
                  onClick={handleGoogleClick}
                >
                  <GoogleBadgeIcon />
                  <span>Continue with Google</span>
                </button>

                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${authMode === 'signup' ? 'btn-primary' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setAuthMode('signup')}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${authMode === 'signin' ? 'btn-primary' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setAuthMode('signin')}
                  >
                    Sign In with Email
                  </button>
                </div>

                <form onSubmit={handleAuthSubmit} className="stack" style={{ gap: 11 }}>
                  {authMode === 'signup' && (
                    <div className="grid-2" style={{ gap: 10 }}>
                      <div className="field">
                        <label htmlFor="auth-name">Your Name</label>
                        <input
                          id="auth-name"
                          className="input"
                          placeholder="e.g. Aarav"
                          value={authName}
                          onChange={(e) => setAuthName(e.target.value)}
                          required
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="auth-currency">Currency</label>
                        <select
                          id="auth-currency"
                          className="select"
                          value={authCurrency}
                          onChange={(e) => setAuthCurrency(e.target.value)}
                        >
                          {CURRENCY_OPTIONS.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="auth-email">Email</label>
                    <input
                      id="auth-email"
                      type="email"
                      className="input"
                      placeholder="you@example.com"
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="auth-password">Password</label>
                    <input
                      id="auth-password"
                      type="password"
                      className="input"
                      placeholder="••••••••"
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={authLoading}>
                    {authLoading
                      ? 'Please wait...'
                      : authMode === 'signup'
                        ? 'Create Account & Start Exploring'
                        : 'Sign In'}
                  </button>
                </form>

                <div className="card-subtle between" style={{ gap: 10 }}>
                  <span className="muted" style={{ fontSize: '0.82rem' }}>
                    Invited to a group trip already?
                  </span>
                  <Link href="/join" className="btn btn-sm">
                    Join with Link / Code →
                  </Link>
                </div>
              </div>
            </div>

            {/* Separate Demo Trip & Click-to-Autofill Demo Profiles Section */}
            {allowDemoLogin && (
              <section
                className="card stack"
                style={{
                  marginTop: 22,
                  gap: 16,
                  background: 'var(--ai-card-gradient)',
                  borderColor: 'var(--primary-border)',
                }}
              >
                <div className="between" style={{ gap: 14, flexWrap: 'wrap' }}>
                  <div className="row" style={{ gap: 12 }}>
                    <img
                      src={getDestinationPhoto('Jaipur')}
                      alt="Royal Rajasthan 6-Day Expedition"
                      style={{
                        width: 68,
                        height: 68,
                        borderRadius: 14,
                        objectFit: 'cover',
                        border: '2px solid var(--surface)',
                      }}
                    />
                    <div>
                      <div className="row" style={{ gap: 6, marginBottom: 3 }}>
                        <span className="badge badge-primary">Interactive Demo Trip</span>
                        <span className="badge badge-open">6 Days • 5 Stops • INR</span>
                      </div>
                      <h3 style={{ margin: 0, fontSize: '1.18rem' }}>
                        Royal Rajasthan 6-Day Expedition
                      </h3>
                      <div className="muted" style={{ fontSize: '0.84rem' }}>
                        Delhi → Jaipur → Ajmer → Pushkar → Udaipur · Click any demo traveller below to auto-fill their ID &amp; password above.
                      </div>
                    </div>
                  </div>
                  <Link href="/demo" className="btn btn-primary btn-sm">
                    <Sparkles size={14} /> Launch Full Demo Sandbox →
                  </Link>
                </div>

                <div className="grid-2" style={{ gap: 10 }}>
                  {WELCOME_DEMO_PROFILES.map((profile) => {
                    const selected =
                      authMode === 'signin' &&
                      authEmail.toLowerCase() === profile.email &&
                      authPassword === profile.password;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => {
                          setAuthMode('signin');
                          setAuthEmail(profile.email);
                          setAuthPassword(profile.password);
                          showToast(
                            'success',
                            `Auto-filled ${profile.name} (${profile.email} / ${profile.password}) — click Sign In!`,
                          );
                          if (typeof window !== 'undefined') {
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }
                        }}
                        className="card-surface"
                        style={{
                          textAlign: 'left',
                          cursor: 'pointer',
                          borderColor: selected ? 'var(--primary)' : 'var(--border)',
                          background: selected ? 'var(--primary-soft)' : 'var(--surface)',
                        }}
                      >
                        <div className="between" style={{ gap: 8 }}>
                          <strong style={{ fontSize: '0.95rem' }}>{profile.name}</strong>
                          <span className="badge badge-admin">{profile.role}</span>
                        </div>
                        <div className="muted" style={{ fontSize: '0.79rem', marginTop: 3 }}>
                          {profile.summary}
                        </div>
                        <div
                          className="row between"
                          style={{
                            marginTop: 8,
                            paddingTop: 7,
                            borderTop: '1px solid var(--border)',
                            fontSize: '0.77rem',
                          }}
                        >
                          <span className="mono">
                            ID: <strong>{profile.email}</strong> · Pass: <strong>{profile.password}</strong>
                          </span>
                          <span style={{ fontWeight: 700, color: 'var(--primary)' }}>
                            {selected ? 'Filled ✓' : 'Auto-fill →'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </main>
        </div>
      </ClientOnly>
    );
  }

  // Signed-in Desktop-First AppShell Experience
  return (
    <ClientOnly
      fallback={
        <div className="container" style={{ paddingTop: 28 }}>
          <div className="skeleton" style={{ height: 480, borderRadius: 18 }} />
        </div>
      }
    >
      <div>
        {toast && (
          <div className="toast-stack" role="status">
            <div className={`toast ${toast.kind === 'error' ? 'alert-error' : 'alert-success'}`}>
              <span>{toast.text}</span>
              <button type="button" className="btn btn-sm" onClick={() => setToast(null)}>
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        <AppShell
          activeSection={section}
          onSelectSection={setSection}
          user={user}
          searchItems={globalSearchItems}
          unreadAlertsCount={pendingClaims.length}
          onOpenNotifications={() => setSection('home')}
          onOpenCreateTrip={() => {
            setWizardDest('');
            setWizardCover('');
            setWizardOpen(true);
          }}
          contextAction={
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setJoinModalOpen(true)}
            >
              <KeyRound size={14} /> Join Trip
            </button>
          }
        >
          {/* SCREEN 2 — HOME DASHBOARD (Travel Journal First) */}
          {section === 'home' && (
            <div className="stack" style={{ gap: 22 }}>
              <div className="between" style={{ gap: 14, flexWrap: 'wrap' }}>
                <div>
                  <div className="muted" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                    Welcome back, {user.name.split(' ')[0]}
                  </div>
                  <h1 style={{ margin: '2px 0 0', fontSize: '1.85rem' }}>
                    Where are we going next?
                  </h1>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setJoinModalOpen(true)}
                  >
                    <KeyRound size={15} /> Join with Code
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setWizardDest('');
                      setWizardCover('');
                      setWizardOpen(true);
                    }}
                  >
                    <Plus size={15} /> Create a Trip
                  </button>
                </div>
              </div>

              {/* Featured Upcoming Adventure Card */}
              {featuredTrip ? (
                <div
                  className="card"
                  style={{
                    padding: 0,
                    overflow: 'hidden',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                  }}
                >
                  <div style={{ position: 'relative', minHeight: 245 }}>
                    <img
                      src={getDestinationPhoto(featuredTrip.destination, featuredTrip.coverImageUrl)}
                      alt={featuredTrip.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                    <span
                      className="badge"
                      style={{
                        position: 'absolute',
                        top: 14,
                        left: 14,
                        background: 'var(--mint)',
                        color: '#292638',
                      }}
                    >
                      {getCountdownLabel(featuredTrip.startDate)}
                    </span>
                  </div>

                  <div style={{ padding: 24, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14 }}>
                    <div className="stack" style={{ gap: 6 }}>
                      <div className="row" style={{ gap: 6 }}>
                        <span className="badge badge-primary">Featured Adventure</span>
                        <span className="badge badge-open">{featuredTrip.status === 'open' ? 'Active' : 'Completed'}</span>
                      </div>
                      <h2 style={{ margin: 0, fontSize: '1.48rem' }}>{featuredTrip.name}</h2>
                      <div className="muted" style={{ fontSize: '0.92rem' }}>
                        <MapPin size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                        {featuredTrip.origin} → {featuredTrip.destination} • {featuredTrip.startDate} to {featuredTrip.endDate}
                      </div>
                      <div className="row" style={{ gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
                        <span className="badge badge-member">
                          <Users size={12} /> {featuredTrip.memberCount} travellers
                        </span>
                        <span className="badge badge-member">
                          <Compass size={12} /> {featuredTrip.stopCount} planned stops
                        </span>
                        <span className="badge" style={{ background: 'var(--sunset-soft)', color: '#9c4c1b' }}>
                          {featuredTrip.estimatedBudgetMinor
                            ? 'Budget tracking effortlessly in background'
                            : 'Shared expenses organized automatically'}
                        </span>
                      </div>
                    </div>

                    <div className="between" style={{ gap: 10, flexWrap: 'wrap' }}>
                      <Link href={`/trips/${featuredTrip.id}`} className="btn btn-primary">
                        Open Trip Journal <ArrowRight size={15} />
                      </Link>
                      <div
                        style={{
                          padding: '8px 12px',
                          borderRadius: 12,
                          background: 'var(--lavender)',
                          color: 'var(--primary)',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                        }}
                      >
                        <Sparkles size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                        TripMate: Your {featuredTrip.destination} trip has curated spots waiting inside!
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className="card"
                  style={{ background: 'var(--ai-card-gradient)', padding: 28 }}
                >
                  <h2 style={{ margin: '0 0 6px' }}>Start your first shared travel journal</h2>
                  <p className="muted" style={{ margin: '0 0 16px', maxWidth: 560 }}>
                    Pick a destination, invite friends in seconds with a link or 6-digit code, and let TripSplit handle the shared itinerary and expenses quietly behind the scenes.
                  </p>
                  <div className="row" style={{ gap: 10 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setWizardOpen(true)}
                    >
                      <Plus size={15} /> Plan Your First Trip
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setSection('explore')}
                    >
                      <Compass size={15} /> Browse Destinations
                    </button>
                    {allowDemoLogin && (
                      <Link href="/demo" className="btn">
                        Try Interactive Rajasthan Trip →
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {/* Pending Invites / Guest Profiles */}
              {pendingClaims.length > 0 && (
                <section className="card stack" style={{ gap: 10, borderColor: 'var(--primary-border)' }}>
                  <div className="row" style={{ gap: 8 }}>
                    <UserCheck size={18} color="var(--primary)" />
                    <h3 style={{ margin: 0 }}>Invitations &amp; Guest Profiles Waiting for You</h3>
                  </div>
                  <div className="grid-2">
                    {pendingClaims.map((item) => (
                      <div key={item.memberId} className="card-subtle between" style={{ gap: 10 }}>
                        <div>
                          <strong>{item.tripName}</strong>
                          <div className="muted" style={{ fontSize: '0.8rem' }}>
                            {item.origin} → {item.destination} ({item.startDate})
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={claimingId === item.memberId}
                          onClick={() => void handleAcceptPendingClaim(item)}
                        >
                          {claimingId === item.memberId ? 'Joining...' : 'Join Trip →'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Live Travel Calendar (All Trips, Flights, Trains, Stops & Day 1..N) */}
              <UserCalendarDashboard events={calendarEvents} />

              {/* Recently Explored Destinations + Friendly Updates */}
              <div className="grid-2" style={{ alignItems: 'start' }}>
                <section className="card stack" style={{ gap: 12 }}>
                  <div className="between">
                    <h3 style={{ margin: 0 }}>Recently Explored Places</h3>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setSection('explore')}
                    >
                      Explore All →
                    </button>
                  </div>
                  <div className="grid-2" style={{ gap: 10 }}>
                    {EXPLORE_DESTINATIONS.slice(0, 4).map((dest) => (
                      <button
                        key={dest.id}
                        type="button"
                        className="dest-photo-card"
                        style={{ padding: 0, textAlign: 'left', cursor: 'pointer', border: '1px solid var(--border)' }}
                        onClick={() => setSection('explore')}
                      >
                        <div style={{ position: 'relative', height: 112 }}>
                          <img
                            src={dest.imageUrl}
                            alt={dest.city}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                          <div
                            style={{
                              position: 'absolute',
                              inset: 0,
                              background: 'linear-gradient(180deg, transparent 40%, rgba(41,38,56,0.75) 100%)',
                              display: 'flex',
                              alignItems: 'flex-end',
                              padding: 10,
                              color: '#fff',
                              fontWeight: 700,
                              fontSize: '0.9rem',
                            }}
                          >
                            {dest.city}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="card stack" style={{ gap: 12 }}>
                  <h3 style={{ margin: 0 }}>Trip Journal &amp; Reminders</h3>
                  <div className="card-subtle">
                    <strong style={{ fontSize: '0.86rem', display: 'block' }}>
                      Upcoming Trips ({trips.filter((t) => t.status === 'open').length})
                    </strong>
                    <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
                      {trips.length > 0
                        ? `Your shared rooms have ${trips.reduce((a, t) => a + t.stopCount, 0)} stops mapped across ${trips.length} trip(s).`
                        : 'Create or join a trip to start mapping stops and memories.'}
                    </div>
                  </div>
                  <div
                    className="card-subtle"
                    style={{ background: 'var(--lavender)', borderColor: 'var(--primary-border)' }}
                  >
                    <strong style={{ fontSize: '0.86rem', color: 'var(--primary)', display: 'block' }}>
                      <Sparkles size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                      TripMate Assistant Tip
                    </strong>
                    <div className="muted" style={{ fontSize: '0.81rem', marginTop: 2 }}>
                      Set everyone&apos;s travel preferences inside your trip so TripMate blends food, culture, adventure, and chill spots automatically.
                    </div>
                  </div>
                  <div
                    className="card-subtle"
                    style={{ background: 'var(--mint)', borderColor: 'var(--accent-border)' }}
                  >
                    <strong style={{ fontSize: '0.86rem', display: 'block' }}>
                      Simple Spending View
                    </strong>
                    <div className="muted" style={{ fontSize: '0.81rem', marginTop: 2 }}>
                      Open any trip to see plain sentences like <em>&ldquo;You owe Aarav ₹450&rdquo;</em> instead of messy spreadsheets.
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* SCREEN 3 — EXPLORE DESTINATIONS */}
          {section === 'explore' && (
            <ExploreDestinationsView
              trips={trips}
              onNotify={showToast}
              onStartTripToDestination={(city, photoUrl) => {
                setWizardDest(city);
                setWizardCover(photoUrl);
                setWizardOpen(true);
              }}
            />
          )}

          {/* SCREEN 4 — MY TRIPS */}
          {section === 'trips' && (
            <div className="stack" style={{ gap: 18 }}>
              <div className="between" style={{ gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: '1.6rem' }}>My Trips</h1>
                  <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.88rem' }}>
                    Every shared itinerary, map, expense journal, and memory scrapbook in one place.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setWizardOpen(true)}
                >
                  <Plus size={15} /> Create New Trip
                </button>
              </div>

              <div className="card row between" style={{ gap: 12, flexWrap: 'wrap', padding: 14 }}>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {(['All Trips', 'Upcoming', 'Ongoing', 'Completed', 'Archived'] as const).map(
                    (f) => (
                      <button
                        key={f}
                        type="button"
                        className={`btn btn-sm ${tripsFilter === f ? 'btn-primary' : ''}`}
                        style={{ borderRadius: 999 }}
                        onClick={() => setTripsFilter(f)}
                      >
                        {f}
                      </button>
                    ),
                  )}
                </div>
                <div style={{ position: 'relative', minWidth: 220 }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-soft)',
                    }}
                  />
                  <input
                    className="input"
                    style={{ paddingLeft: 30, paddingTop: 6, paddingBottom: 6, fontSize: '0.84rem' }}
                    placeholder="Filter my trips..."
                    value={tripsSearch}
                    onChange={(e) => setTripsSearch(e.target.value)}
                  />
                </div>
              </div>

              {filteredTrips.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', padding: 36 }}>
                  <p className="muted" style={{ margin: '0 0 12px' }}>
                    No trips in &ldquo;{tripsFilter}&rdquo; yet.
                  </p>
                  <button type="button" className="btn btn-primary" onClick={() => setWizardOpen(true)}>
                    <Plus size={15} /> Plan a New Trip
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
                    gap: 18,
                  }}
                >
                  {filteredTrips.map((t) => {
                    const lifecycle = getTripLifecycle(t, archivedIds);
                    const isArch = archivedIds.includes(t.id);
                    return (
                      <article key={t.id} className="dest-photo-card stack" style={{ gap: 0 }}>
                        <div style={{ position: 'relative', height: 168 }}>
                          <img
                            src={getDestinationPhoto(t.destination, t.coverImageUrl)}
                            alt={t.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                          <div
                            style={{
                              position: 'absolute',
                              inset: 0,
                              background: 'linear-gradient(180deg, transparent 35%, rgba(41,38,56,0.72) 100%)',
                            }}
                          />
                          <span
                            className={`badge ${
                              lifecycle === 'Completed'
                                ? 'badge-open'
                                : lifecycle === 'Archived'
                                  ? 'badge-member'
                                  : 'badge-primary'
                            }`}
                            style={{ position: 'absolute', top: 12, left: 12 }}
                          >
                            {lifecycle}
                          </span>
                          <div
                            style={{
                              position: 'absolute',
                              bottom: 12,
                              left: 14,
                              right: 14,
                              color: '#fff',
                            }}
                          >
                            <div style={{ fontWeight: 800, fontSize: '1.12rem' }}>{t.name}</div>
                            <div style={{ fontSize: '0.78rem', opacity: 0.9 }}>
                              {t.origin} → {t.destination}
                            </div>
                          </div>
                        </div>

                        <div style={{ padding: 15 }} className="stack">
                          <div className="between" style={{ fontSize: '0.82rem' }}>
                            <span className="muted">
                              <Calendar size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                              {t.startDate} to {t.endDate}
                            </span>
                            <span className="badge badge-member">
                              <Users size={11} /> {t.memberCount}
                            </span>
                          </div>
                          <div className="muted" style={{ fontSize: '0.8rem' }}>
                            {t.estimatedBudgetMinor
                              ? `Budget tracked in ${t.baseCurrency}`
                              : `Currency: ${t.baseCurrency}`}{' '}
                            • {t.stopCount} itinerary stops
                          </div>
                          <div className="row" style={{ gap: 8, marginTop: 4 }}>
                            <Link
                              href={`/trips/${t.id}`}
                              className="btn btn-primary btn-sm"
                              style={{ flex: 1 }}
                            >
                              Open Trip <ArrowRight size={14} />
                            </Link>
                            <button
                              type="button"
                              className="btn btn-sm"
                              title={isArch ? 'Unarchive trip' : 'Archive trip'}
                              onClick={() => toggleArchiveTrip(t.id)}
                            >
                              <Archive size={14} />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SIDEBAR SHORTCUT SECTIONS: Expenses / TripMate / Memories (Quick Launch into Trips) */}
          {(section === 'expenses' || section === 'tripmate' || section === 'memories') && (
            <div className="stack" style={{ gap: 18 }}>
              <section className="card" style={{ background: 'var(--ai-card-gradient)' }}>
                <div className="row" style={{ gap: 10 }}>
                  {section === 'expenses' && <Receipt size={22} color="var(--primary)" />}
                  {section === 'tripmate' && <Sparkles size={22} color="var(--primary)" />}
                  {section === 'memories' && <FolderHeart size={22} color="var(--primary)" />}
                  <div>
                    <h1 style={{ margin: 0, fontSize: '1.5rem' }}>
                      {section === 'expenses'
                        ? 'Shared Expenses & Settlements'
                        : section === 'tripmate'
                          ? 'TripMate AI Companion'
                          : 'Memories & Trip Scrapbooks'}
                    </h1>
                    <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.88rem' }}>
                      {section === 'expenses'
                        ? 'Select any trip below to log expenses, view simple plain-English balances, or settle up.'
                        : section === 'tripmate'
                          ? 'Open a trip workspace to chat with TripMate using your live stops, budget, and combined friend preferences.'
                          : 'Revisit Polaroid memories, captions, and travel journals from your adventures.'}
                    </p>
                  </div>
                </div>
              </section>

              {trips.length === 0 ? (
                <div className="card">
                  <p className="muted">No trips created yet. Plan your first trip to unlock this workspace!</p>
                  <button type="button" className="btn btn-primary" onClick={() => setWizardOpen(true)}>
                    Create a Trip
                  </button>
                </div>
              ) : (
                <div className="grid-2">
                  {trips.map((t) => {
                    const tabParam =
                      section === 'expenses'
                        ? '?tab=expenses'
                        : section === 'memories'
                          ? '?tab=social'
                          : '?tripmate=1';
                    return (
                      <div key={t.id} className="card between" style={{ gap: 12 }}>
                        <div>
                          <strong style={{ fontSize: '1.05rem' }}>{t.name}</strong>
                          <div className="muted" style={{ fontSize: '0.82rem' }}>
                            {t.origin} → {t.destination} • {t.startDate}
                          </div>
                        </div>
                        <Link href={`/trips/${t.id}${tabParam}`} className="btn btn-primary btn-sm">
                          Open {section === 'expenses' ? 'Expenses' : section === 'tripmate' ? 'TripMate' : 'Memories'} →
                        </Link>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SCREEN 15 — PROFILE & SETTINGS */}
          {section === 'settings' && (
            <div className="stack" style={{ gap: 18, maxWidth: 740 }}>
              <div className="between">
                <div>
                  <h1 style={{ margin: 0, fontSize: '1.55rem' }}>Profile &amp; Settings</h1>
                  <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.88rem' }}>
                    Keep your profile warm, choose your preferred currency &amp; language, and manage TripMate permissions.
                  </p>
                </div>
                <button type="button" className="btn btn-sm" onClick={handleLogout}>
                  <LogOut size={14} /> Sign Out
                </button>
              </div>

              <form onSubmit={handleProfileSave} className="card stack" style={{ gap: 16 }}>
                <div className="row" style={{ gap: 14 }}>
                  {profileAvatarUrl ? (
                    <img
                      src={profileAvatarUrl}
                      alt={profileName}
                      style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--primary-border)' }}
                    />
                  ) : (
                    <div className="avatar" style={{ width: 64, height: 64, fontSize: '1.3rem', background: 'var(--primary)' }}>
                      {profileName[0]?.toUpperCase() ?? 'T'}
                    </div>
                  )}
                  <div className="stack" style={{ gap: 6 }}>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {AVATAR_PRESETS.map((preset, idx) => (
                        <button
                          key={preset}
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setProfileAvatarUrl(preset)}
                        >
                          Preset {idx + 1}
                        </button>
                      ))}
                      <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                        Upload Photo
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={handleAvatarFileChange}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="set-name">Display Name</label>
                    <input
                      id="set-name"
                      className="input"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="set-curr">Preferred Currency</label>
                    <select
                      id="set-curr"
                      className="select"
                      value={profileCurrency}
                      onChange={(e) => setProfileCurrency(e.target.value)}
                    >
                      {CURRENCY_OPTIONS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="set-lang">Language</label>
                    <select
                      id="set-lang"
                      className="select"
                      value={profileLanguage}
                      onChange={(e) => setProfileLanguage(e.target.value)}
                    >
                      <option value="English (India)">English (India)</option>
                      <option value="English (US)">English (US)</option>
                      <option value="Hindi">Hindi</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="set-upi">UPI ID (for instant settlement QR)</label>
                    <input
                      id="set-upi"
                      className="input"
                      placeholder="e.g. yourname@okicici"
                      value={profileUpiId}
                      onChange={(e) => setProfileUpiId(e.target.value)}
                    />
                  </div>
                </div>

                <div className="card-subtle" style={{ fontSize: '0.82rem', padding: '9px 11px' }}>
                  Data Storage Mode: <strong className="mono">{storageMode}</strong> • Signed in as {user.email}
                </div>

                <PreferenceSelector
                  value={defaultPrefs}
                  onChange={setDefaultPrefs}
                  label="Default Travel Preferences (for new trips)"
                />

                <div className="card-subtle stack" style={{ gap: 10 }}>
                  <strong style={{ fontSize: '0.88rem' }}>Notifications &amp; Privacy</strong>
                  <label className="row" style={{ gap: 8, fontSize: '0.85rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={pushNotifications}
                      onChange={(e) => setPushNotifications(e.target.checked)}
                    />
                    <span>Receive live group updates when trips are active (expenses, stops, reminders)</span>
                  </label>
                  <label className="row" style={{ gap: 8, fontSize: '0.85rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={aiPersonalization}
                      onChange={(e) => setAiPersonalization(e.target.checked)}
                    />
                    <span>Allow TripMate to personalize activity ideas using my saved preferences (never touches money math)</span>
                  </label>
                </div>

                <div className="between">
                  <span className="soft" style={{ fontSize: '0.78rem' }}>
                    <Settings size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    Changes apply across your profile immediately.
                  </span>
                  <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                    {savingProfile ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </AppShell>

        {/* 5-Step Guided Trip Creation Wizard Modal */}
        <CreateTripWizardModal
          open={wizardOpen}
          defaultCurrency={user.preferredCurrency ?? 'INR'}
          initialDestination={wizardDest}
          initialCoverUrl={wizardCover}
          onClose={() => setWizardOpen(false)}
          onError={(msg) => showToast('error', msg)}
          onCreated={(tripId) => {
            setWizardOpen(false);
            router.push(`/trips/${tripId}?newTrip=1`);
          }}
        />

        {/* Join Trip / Claim Guest Modal */}
        {joinModalOpen && (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            onClick={() => setJoinModalOpen(false)}
          >
            <div className="modal-card stack" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
              <div className="between">
                <h3 style={{ margin: 0 }}>Join an Existing Trip</h3>
                <button type="button" className="btn btn-sm" onClick={() => setJoinModalOpen(false)}>
                  <X size={15} />
                </button>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${joinTab === 'join' ? 'btn-primary' : ''}`}
                  onClick={() => setJoinTab('join')}
                >
                  6-Digit Code / Invite Link
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${joinTab === 'claim' ? 'btn-primary' : ''}`}
                  onClick={() => setJoinTab('claim')}
                >
                  Claim Guest Profile
                </button>
              </div>

              {joinTab === 'join' ? (
                <form onSubmit={handleJoinTrip} className="stack">
                  <div className="field">
                    <label htmlFor="modal-invite-code">Invite Link, Token, or 6-Digit Code</label>
                    <input
                      id="modal-invite-code"
                      className="input mono"
                      placeholder="e.g. 847291"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={joinLoading}>
                    {joinLoading ? 'Joining...' : 'Join Travel Room →'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleClaimGuestByCode} className="stack">
                  <div className="field">
                    <label htmlFor="modal-claim-code">Guest Claim Code</label>
                    <input
                      id="modal-claim-code"
                      className="input mono"
                      placeholder="e.g. G4F9A2C"
                      value={claimCode}
                      onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={joinLoading}>
                    {joinLoading ? 'Claiming...' : 'Claim Profile & Join →'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </ClientOnly>
  );
}
