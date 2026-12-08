'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Compass,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import ClientOnly from './ClientOnly';
import ThemeToggle from './ThemeToggle';
import type { PublicUser } from './types';

interface DemoSandboxClientProps {
  allowDemoLogin: boolean;
  currentUser: PublicUser | null;
}

const DEMO_PERSONAS = [
  {
    id: 'demo-user-aman',
    name: 'Aman Sharma',
    role: 'Admin • Day 1',
    desc: 'Can close trip, mark members left, override late-joiner rules, rotate invites.',
  },
  {
    id: 'demo-user-riya',
    name: 'Riya Verma',
    role: 'Member • Day 1',
    desc: 'Can add stops, log expenses, post memories, share live ETA.',
  },
  {
    id: 'demo-user-karan',
    name: 'Karan Mehta',
    role: 'Member • Day 1',
    desc: 'Paid Day 1 highway cab and Day 4 Pushkar scooter rental.',
  },
  {
    id: 'demo-user-neha',
    name: 'Neha Kapoor',
    role: 'Late Joiner • Day 4',
    desc: 'Auto-excluded from Days 1–3 expenses; included from Day 4 onward.',
  },
];

export default function DemoSandboxClient({
  allowDemoLogin,
  currentUser,
}: DemoSandboxClientProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [personaBusy, setPersonaBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleLaunchDemo(reset: boolean) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset }),
      });
      const data = (await res.json()) as {
        tripId?: string;
        inviteToken?: string;
        error?: string;
      };
      if (!res.ok || !data.tripId) {
        setError(data.error || 'Could not start demo room');
        return;
      }
      if (data.inviteToken && typeof window !== 'undefined') {
        window.localStorage.setItem(`tripsplit_invite_${data.tripId}`, data.inviteToken);
      }
      router.push(`/trips/${data.tripId}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSwitchAndOpen(personaId: string) {
    setError(null);
    setPersonaBusy(personaId);
    try {
      // Ensure demo trip exists first
      await fetch('/api/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset: false }),
      });
      const res = await fetch('/api/auth/demo-persona', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: personaId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not switch persona');
        return;
      }
      router.push('/trips/demo-rajasthan-6day');
    } finally {
      setPersonaBusy(null);
    }
  }

  return (
    <ClientOnly
      fallback={
        <div className="container" style={{ maxWidth: 880, paddingTop: 32 }}>
          <div className="stack" style={{ gap: 18 }}>
            <div className="skeleton" style={{ height: 180, borderRadius: 16 }} />
            <div className="skeleton" style={{ height: 220, borderRadius: 16 }} />
          </div>
        </div>
      }
    >
      <div>
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="row" style={{ gap: 12 }}>
            <Link href="/" className="btn btn-sm">
              <ArrowLeft size={15} /> Back to Real User App
            </Link>
            <div className="brand">
              <span className="brand-mark">
                <Compass size={19} />
              </span>
              <span>TripSplit • Judge &amp; Evaluator Sandbox</span>
            </div>
          </div>

          <div className="row">
            <ThemeToggle />
            {currentUser && (
              <span className="badge badge-open">
                <UserCheck size={13} /> {currentUser.name}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="container" style={{ maxWidth: 880, paddingTop: 28, paddingBottom: 56 }}>
        <motion.div
          className="stack"
          style={{ gap: 20 }}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {!allowDemoLogin ? (
            <div className="card stack">
              <h1 style={{ margin: 0, fontSize: '1.3rem' }}>Demo Sandbox Disabled</h1>
              <p className="muted" style={{ margin: 0 }}>
                Set <code className="mono">ALLOW_DEMO_LOGIN=true</code> in <code className="mono">.env</code>{' '}
                to enable the one-click Rajasthan evaluator sandbox.
              </p>
              <Link href="/" className="btn btn-primary" style={{ width: 'fit-content' }}>
                Go to Login &amp; Rooms
              </Link>
            </div>
          ) : (
            <>
              <section
                className="card stack"
                style={{
                  background: 'var(--ai-card-gradient)',
                  borderColor: 'var(--primary-border)',
                  gap: 14,
                }}
              >
                <div className="row">
                  <span className="badge badge-primary">Pre-Seeded Evaluator Room</span>
                  <span className="badge badge-admin">Separate from Production Lobby</span>
                </div>
                <h1 style={{ margin: 0, fontSize: 'clamp(1.5rem, 3vw, 2rem)' }}>
                  Royal Rajasthan 6-Day Expedition
                </h1>
                <p className="muted" style={{ margin: 0 }}>
                  <strong>Delhi → Jaipur → Ajmer → Pushkar → Udaipur</strong> • Pre-seeded with
                  fixed INR 9,000 hotel, Day 2 dinner, Day 4 late joiner Neha, Day 4 scooter
                  rental, live squad locations/ETAs, memories, and room chat.
                </p>

                {error && <div className="alert alert-error">{error}</div>}

                <div className="row" style={{ gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={loading}
                    onClick={() => handleLaunchDemo(false)}
                  >
                    <Sparkles size={16} />
                    {loading ? 'Opening Rajasthan Room...' : 'Load Rajasthan 6-Day Demo Trip'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={loading}
                    onClick={() => handleLaunchDemo(true)}
                  >
                    <RotateCcw size={15} /> Reset Demo Data to Default
                  </button>
                </div>
              </section>

              <section className="card stack" style={{ gap: 12 }}>
                <div className="row" style={{ gap: 8 }}>
                  <ShieldCheck size={18} color="#4338ca" />
                  <h2 style={{ margin: 0, fontSize: '1.12rem' }}>
                    Enter Sandbox as a Specific Persona
                  </h2>
                </div>
                <div className="grid-2">
                  {DEMO_PERSONAS.map((p) => (
                    <div key={p.id} className="card-subtle stack" style={{ gap: 8 }}>
                      <div className="between">
                        <strong>{p.name}</strong>
                        <span className="badge badge-admin">{p.role}</span>
                      </div>
                      <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
                        {p.desc}
                      </p>
                      <button
                        type="button"
                        className="btn btn-sm btn-accent"
                        disabled={personaBusy === p.id}
                        onClick={() => handleSwitchAndOpen(p.id)}
                      >
                        {personaBusy === p.id ? 'Entering...' : `Open as ${p.name.split(' ')[0]}`}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </motion.div>
      </main>
      </div>
    </ClientOnly>
  );
}
