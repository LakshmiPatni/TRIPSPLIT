'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  Camera,
  Check,
  Compass,
  Copy,
  DoorOpen,
  Lock,
  MapPin,
  Radio,
  Receipt,
  Scale,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import AiCopilotDrawer, { type CopilotAutoTrigger } from './AiCopilotDrawer';
import AiStopGuideTab from './AiStopGuideTab';
import CalendarScheduleTab from './CalendarScheduleTab';
import ClientOnly from './ClientOnly';
import ExpensesBalancesTab from './ExpensesBalancesTab';
import MembersRolesTab from './MembersRolesTab';
import OverviewHealthTab from './OverviewHealthTab';
import RoutePlannerTab from './RoutePlannerTab';
import SettlementTab from './SettlementTab';
import SocialTripTab from './SocialTripTab';
import StopStoriesBar from './StopStoriesBar';
import ThemeToggle from './ThemeToggle';
import { formatLoggedDateTime } from './travel-photos';
import type { WorkspaceDTO } from './types';

interface TripWorkspaceClientProps {
  initialWorkspace: WorkspaceDTO;
}

type TabKey = 'overview' | 'calendar' | 'expenses' | 'route' | 'social' | 'guide' | 'members' | 'settlement';

const DEMO_PERSONAS = [
  { id: 'demo-user-aman', label: 'Aman' },
  { id: 'demo-user-riya', label: 'Riya' },
  { id: 'demo-user-karan', label: 'Karan' },
  { id: 'demo-user-neha', label: 'Neha' },
];

export default function TripWorkspaceClient({ initialWorkspace }: TripWorkspaceClientProps) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<WorkspaceDTO>(initialWorkspace);
  const [activeTab, setActiveTab] = useState<TabKey>(
    initialWorkspace.trip.status === 'closed' ? 'settlement' : 'overview',
  );

  // Invite link state (held in localStorage/state because server stores only SHA-256 hash)
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [rotatingInvite, setRotatingInvite] = useState(false);
  const [copiedHeader, setCopiedHeader] = useState(false);

  // Close trip modal in header
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closingTrip, setClosingTrip] = useState(false);

  // Live notifications & pending approvals modal (strictly active only when trip is open)
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifTab, setNotifTab] = useState<'notifications' | 'activity'>('notifications');
  const [markingRead, setMarkingRead] = useState(false);
  const [resolvingApprovalId, setResolvingApprovalId] = useState<string | null>(null);
  const [copilotTrigger, setCopilotTrigger] = useState<CopilotAutoTrigger | null>(null);
  const [copilotDockOpen, setCopilotDockOpen] = useState(true);
  const newTripTriggeredRef = useRef<string | null>(null);

  // Persona switcher & toast
  const [switchingPersona, setSwitchingPersona] = useState(false);
  const [toast, setToast] = useState<{ kind: 'error' | 'success'; text: string } | null>(
    null,
  );

  const isAdmin = workspace.currentUser.role === 'admin';
  const isClosed = workspace.trip.status === 'closed';
  const versionRef = useRef(workspace.trip.version);
  const activeTabRef = useRef(activeTab);
  const currentUserIdRef = useRef(workspace.currentUser.userId);

  useEffect(() => {
    versionRef.current = workspace.trip.version;
  }, [workspace.trip.version]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    currentUserIdRef.current = workspace.currentUser.userId;
  }, [workspace.currentUser.userId]);

  function notify(kind: 'error' | 'success', text: string) {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }

  function handleError(message: string | null) {
    if (message) notify('error', message);
  }

  useEffect(() => {
    setWorkspace(initialWorkspace);
    if (typeof window !== 'undefined') {
      const qTab = new URLSearchParams(window.location.search).get('tab');
      if (
        qTab === 'overview' ||
        qTab === 'calendar' ||
        qTab === 'expenses' ||
        qTab === 'route' ||
        qTab === 'social' ||
        qTab === 'guide' ||
        qTab === 'members' ||
        qTab === 'settlement'
      ) {
        setActiveTab(qTab);
        return;
      }
    }
    if (initialWorkspace.trip.status === 'closed') {
      setActiveTab('settlement');
    }
  }, [initialWorkspace]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem(`tripsplit_invite_${workspace.trip.id}`);
    setInviteToken(saved ?? null);
  }, [workspace.trip.id]);

  // Jump in automatically with Best Fares & Route Ideas when an Admin creates a new trip
  useEffect(() => {
    if (typeof window === 'undefined' || !isAdmin || isClosed) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('newTrip') !== '1') return;
    if (newTripTriggeredRef.current === workspace.trip.id) return;
    newTripTriggeredRef.current = workspace.trip.id;

    params.delete('newTrip');
    const qs = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${qs ? `?${qs}` : ''}`,
    );

    const routeChain = workspace.stops.map((s) => s.name).join(' -> ');
    const modesText =
      workspace.segments.length > 0
        ? workspace.segments
            .map((s) => `${s.fromStopName} -> ${s.toStopName} (${s.travelMode})`)
            .join(', ')
        : workspace.stops
            .map((s) => s.travelModeToNext)
            .filter(Boolean)
            .join(', ') || 'selected transport';

    setCopilotTrigger({
      id: `new-trip-${workspace.trip.id}`,
      badge: 'New Trip Route & Fare Advisor',
      prompt: `We just created our trip (${routeChain}) using ${modesText}. Compare best fares across Train, Bus, Cab & Flight and suggest the best route ideas and stops along the way.`,
    });
  }, [workspace.trip.id, workspace.stops, workspace.segments, isAdmin, isClosed]);

  // Real-time SSE + 5s /sync heartbeat — strictly disabled when trip is closed
  useEffect(() => {
    if (isClosed) {
      setNotifOpen(false);
      return;
    }

    let cancelled = false;
    let refreshing = false;

    async function refreshWorkspace() {
      if (cancelled || refreshing) return;
      refreshing = true;
      try {
        const res = await fetch(`/api/trips/${workspace.trip.id}`, { cache: 'no-store' });
        if (res.ok && !cancelled) {
          const fresh = (await res.json()) as WorkspaceDTO;
          setWorkspace(fresh);
        }
      } catch {
        // Ignore transient offline errors
      } finally {
        refreshing = false;
      }
    }

    async function sendHeartbeat() {
      if (cancelled) return;
      try {
        const res = await fetch(`/api/trips/${workspace.trip.id}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentTab: activeTabRef.current,
            sinceVersion: versionRef.current,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (data.changed && data.workspace) {
          setWorkspace(data.workspace as WorkspaceDTO);
        } else if (Array.isArray(data.livePresence)) {
          setWorkspace((curr) => ({
            ...curr,
            livePresence: data.livePresence,
          }));
        }
      } catch {
        // Ignore transient offline errors
      }
    }

    void sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 5000);

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource(`/api/trips/${workspace.trip.id}/events`);
      es.onmessage = (event) => {
        if (cancelled || !event.data) return;
        try {
          const evt = JSON.parse(event.data) as {
            kind?: string;
            summary?: string;
            actorUserId?: string | null;
          };
          if (evt.kind === 'heartbeat' || evt.kind === 'connected') return;
          if (evt.actorUserId === currentUserIdRef.current) return;
          if (evt.summary) {
            notify('success', evt.summary);
          }
          void refreshWorkspace();
        } catch {
          // Ignore malformed SSE frame
        }
      };
    }

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (es) es.close();
    };
  }, [workspace.trip.id, isClosed]);

  async function handleMarkNotificationsRead() {
    if (isClosed) return;
    setWorkspace((curr) => ({
      ...curr,
      notifications: curr.notifications.map((n) => ({ ...n, isRead: true })),
    }));
    setMarkingRead(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/sync`, {
        method: 'PATCH',
      });
      if (res.ok) {
        const updated = (await res.json()) as WorkspaceDTO;
        setWorkspace(updated);
      }
    } finally {
      setMarkingRead(false);
    }
  }

  async function handleResolveApproval(
    approvalId: string,
    decision: 'approved' | 'rejected',
  ) {
    setResolvingApprovalId(approvalId);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/approvals/${approvalId}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        notify('error', data?.error ?? 'Could not resolve approval request.');
        return;
      }
      setWorkspace(data as WorkspaceDTO);
      notify(
        'success',
        decision === 'approved'
          ? 'Change approved and applied live.'
          : 'Change request rejected.',
      );
    } finally {
      setResolvingApprovalId(null);
    }
  }

  const inviteUrl =
    inviteToken && typeof window !== 'undefined'
      ? `${window.location.origin}/join/${encodeURIComponent(inviteToken)}`
      : inviteToken
        ? `/join/${encodeURIComponent(inviteToken)}`
        : null;

  async function handleRotateInvite() {
    setRotatingInvite(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/invite/rotate`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        inviteToken?: string;
        joinCode?: string;
        error?: string;
      };
      if (!res.ok || !data.inviteToken) {
        notify('error', data.error || 'Could not generate invite link');
        return;
      }
      setInviteToken(data.inviteToken);
      if (data.joinCode) {
        setWorkspace((prev) => ({
          ...prev,
          trip: { ...prev.trip, joinCode: data.joinCode },
        }));
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          `tripsplit_invite_${workspace.trip.id}`,
          data.inviteToken,
        );
      }
      notify(
        'success',
        `Generated fresh invite link & 6-digit code (${data.joinCode ?? ''}).`,
      );
    } finally {
      setRotatingInvite(false);
    }
  }

  async function handleHeaderCopyInvite() {
    if (!inviteUrl && isAdmin && !isClosed) {
      await handleRotateInvite();
      return;
    }
    if (!inviteUrl) {
      setActiveTab('members');
      notify('error', 'Ask an Admin to generate an invite link in Members & Roles.');
      return;
    }
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedHeader(true);
      notify('success', 'Invite link copied to clipboard!');
      setTimeout(() => setCopiedHeader(false), 1800);
    } catch {
      setActiveTab('members');
    }
  }

  async function handleCloseTripFromHeader() {
    setClosingTrip(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/close`, {
        method: 'POST',
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        notify('error', data.error || 'Could not close trip');
        return;
      }
      setWorkspace(data);
      setConfirmCloseOpen(false);
      setActiveTab('settlement');
      notify('success', 'Trip closed! End-of-trip analysis & settlement finalized.');
    } finally {
      setClosingTrip(false);
    }
  }

  async function handleSwitchPersona(userId: string) {
    setSwitchingPersona(true);
    try {
      const res = await fetch('/api/auth/demo-persona', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, tripId: workspace.trip.id }),
      });
      if (!res.ok) {
        notify('error', 'Could not switch demo persona');
        return;
      }
      const data = (await res.json()) as { workspace?: WorkspaceDTO };
      if (data.workspace) {
        setWorkspace(data.workspace);
        notify('success', `Switched to ${data.workspace.currentUser.displayName}.`);
        return;
      }
      const wsRes = await fetch(`/api/trips/${workspace.trip.id}`);
      if (!wsRes.ok) {
        router.refresh();
        return;
      }
      const wsData = (await wsRes.json()) as WorkspaceDTO;
      setWorkspace(wsData);
      notify('success', `Switched to ${wsData.currentUser.displayName}.`);
    } finally {
      setSwitchingPersona(false);
    }
  }

  const showPersonaSwitcher =
    Boolean(workspace.allowDemoLogin) &&
    (workspace.isDemoTrip ||
      DEMO_PERSONAS.some((p) => p.id === workspace.currentUser.userId));

  return (
    <ClientOnly
      fallback={
        <div className="container" style={{ paddingTop: 28, paddingBottom: 48 }}>
          <div className="stack" style={{ gap: 16 }}>
            <div className="skeleton" style={{ height: 68, borderRadius: 14 }} />
            <div className="skeleton" style={{ height: 48, borderRadius: 12 }} />
            <div className="skeleton" style={{ height: 240, borderRadius: 16 }} />
          </div>
        </div>
      }
    >
      <div>
      {toast && (
        <div className="toast-stack" role="status">
          <div className={`toast ${toast.kind === 'error' ? 'alert-error' : 'alert-success'}`}>
            <span>{toast.text}</span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '2px 6px' }}
              onClick={() => setToast(null)}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Top Trip Header */}
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="row" style={{ gap: 12 }}>
            <Link href="/rooms" className="btn btn-sm">
              <ArrowLeft size={15} /> Lobby
            </Link>
            <div>
              <div className="row" style={{ gap: 7 }}>
                <strong style={{ fontSize: '1.06rem' }}>{workspace.trip.name}</strong>
                <span className={`badge ${isClosed ? 'badge-closed' : 'badge-open'}`}>
                  {isClosed ? 'Closed' : 'Open'}
                </span>
                <span className={`badge ${isAdmin ? 'badge-admin' : 'badge-member'}`} style={{ gap: 5 }}>
                  {(() => {
                    const me = workspace.members.find(
                      (m) => m.userId === workspace.currentUser.userId,
                    );
                    return me?.avatarUrl ? (
                      <img
                        src={me.avatarUrl}
                        alt={workspace.currentUser.displayName}
                        style={{ width: 16, height: 16, borderRadius: '50%', objectFit: 'cover' }}
                      />
                    ) : null;
                  })()}
                  {workspace.currentUser.displayName} ({workspace.currentUser.role})
                </span>
              </div>
              <div className="muted" style={{ fontSize: '0.8rem' }}>
                {workspace.trip.origin} → {workspace.trip.destination} •{' '}
                {workspace.trip.startDate} to {workspace.trip.endDate} •{' '}
                <span className="mono">{workspace.trip.baseCurrency}</span>
              </div>
            </div>
          </div>

          <div className="row" style={{ gap: 8 }}>
            <ThemeToggle />
            {!isClosed && (
              <>
                <span
                  className="badge"
                  title={
                    workspace.livePresence.length > 0
                      ? `Online now: ${workspace.livePresence.map((p) => p.displayName).join(', ')}`
                      : 'Live trip sync active'
                  }
                  style={{
                    gap: 5,
                    background: 'color-mix(in srgb, #10b981 14%, transparent)',
                    color: '#047857',
                    borderColor: 'color-mix(in srgb, #10b981 35%, transparent)',
                  }}
                >
                  <Radio size={12} />
                  {workspace.livePresence.length > 0
                    ? `${workspace.livePresence.length} Live`
                    : 'Live'}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label="Live trip alerts"
                  onClick={() => setNotifOpen(true)}
                  style={{ position: 'relative' }}
                >
                  <Bell size={14} />
                  <span>Alerts</span>
                  {(workspace.unreadNotificationCount > 0 ||
                    workspace.pendingApprovals.length > 0) && (
                    <span
                      style={{
                        background:
                          workspace.pendingApprovals.length > 0 ? '#ea580c' : 'var(--primary)',
                        color: '#fff',
                        borderRadius: 999,
                        padding: '0 6px',
                        fontSize: '0.7rem',
                        fontWeight: 800,
                      }}
                    >
                      {workspace.unreadNotificationCount + workspace.pendingApprovals.length}
                    </span>
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              className={`btn btn-sm ${copilotDockOpen ? 'btn-primary' : ''}`}
              onClick={() => setCopilotDockOpen((v) => !v)}
              title="Toggle live TripMate AI side-by-side companion"
            >
              <Sparkles size={14} /> AI Companion
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleHeaderCopyInvite}
              disabled={rotatingInvite}
            >
              {copiedHeader ? <Check size={14} color="var(--accent)" /> : <Copy size={14} />}
              {copiedHeader
                ? 'Copied Link'
                : inviteToken
                  ? 'Invite Link & Code'
                  : isAdmin && !isClosed
                    ? 'Generate Invite'
                    : 'Invite Info'}
            </button>

            {isAdmin && !isClosed && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setConfirmCloseOpen(true)}
              >
                <Lock size={14} /> Close Trip
              </button>
            )}

            {workspace.userRooms.length > 0 && (
              <div className="row" style={{ gap: 5 }}>
                <DoorOpen size={15} color="var(--primary)" />
                <select
                  aria-label="Switch travel room"
                  className="select"
                  style={{
                    width: 'auto',
                    minWidth: 165,
                    padding: '5px 8px',
                    fontSize: '0.82rem',
                  }}
                  value={workspace.trip.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (nextId === '__lobby__') {
                      router.push('/rooms');
                    } else if (nextId && nextId !== workspace.trip.id) {
                      router.push(`/trips/${nextId}`);
                    }
                  }}
                >
                  {workspace.userRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.role})
                    </option>
                  ))}
                  <option value="__lobby__">+ Rooms Lobby...</option>
                </select>
              </div>
            )}

            {showPersonaSwitcher && (
              <div className="row" style={{ gap: 4 }}>
                {DEMO_PERSONAS.map((p) => {
                  const active = workspace.currentUser.userId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`btn btn-sm ${active ? 'btn-accent' : ''}`}
                      disabled={switchingPersona}
                      onClick={() => handleSwitchPersona(p.id)}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="container workspace-wide workspace-main">
        <div className={`workspace-dock-layout ${copilotDockOpen ? 'dock-open' : ''}`}>
        <div className="stack" style={{ gap: 16 }}>
          {/* Instagram-style Stop Stories Ring Bar */}
          <StopStoriesBar workspace={workspace} />

          {/* Desktop Top Tabs */}
          <nav className="tabs-desktop" aria-label="Trip Workspace Tabs">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              <Compass size={16} /> Overview
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'calendar' ? 'active' : ''}`}
              onClick={() => setActiveTab('calendar')}
            >
              <CalendarDays size={16} /> Calendar
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'route' ? 'active' : ''}`}
              onClick={() => setActiveTab('route')}
            >
              <MapPin size={16} /> Itinerary &amp; Map ({workspace.stops.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'expenses' ? 'active' : ''}`}
              onClick={() => setActiveTab('expenses')}
            >
              <Receipt size={16} /> Expenses ({workspace.expenses.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'settlement' ? 'active' : ''}`}
              onClick={() => setActiveTab('settlement')}
            >
              <Scale size={16} /> Balances &amp; Settle
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'members' ? 'active' : ''}`}
              onClick={() => setActiveTab('members')}
            >
              <Users size={16} /> Group &amp; Polls ({workspace.members.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'social' ? 'active' : ''}`}
              onClick={() => setActiveTab('social')}
            >
              <Camera size={16} /> Memories ({workspace.memories.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'guide' ? 'active' : ''}`}
              onClick={() => setActiveTab('guide')}
            >
              <Sparkles size={16} /> Explore &amp; AI Guide
            </button>
          </nav>

          {/* Animated Tab Content */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
            >
              {activeTab === 'overview' && (
                <OverviewHealthTab
                  workspace={workspace}
                  onWorkspaceUpdate={setWorkspace}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                  onNotify={notify}
                />
              )}
              {activeTab === 'calendar' && (
                <CalendarScheduleTab
                  workspace={workspace}
                  onAskTripMate={(prompt, badge) =>
                    setCopilotTrigger({
                      id: `cal-${Date.now()}`,
                      badge: badge ?? 'Day Schedule',
                      prompt,
                    })
                  }
                />
              )}
              {activeTab === 'expenses' && (
                <ExpensesBalancesTab
                  workspace={workspace}
                  onWorkspaceUpdate={setWorkspace}
                  onError={handleError}
                  onNotify={notify}
                />
              )}
              {activeTab === 'route' && (
                <RoutePlannerTab
                  workspace={workspace}
                  onWorkspaceUpdate={setWorkspace}
                  onRouteTransportUpdated={(summary) => {
                    setCopilotTrigger({
                      id: `mode-${Date.now()}`,
                      badge: 'Best Fares & Route Ideas',
                      prompt: `Our transport modes now include ${summary}. Give best fare comparisons across transport modes, booking tips, and best route ideas for our itinerary.`,
                    });
                  }}
                  onError={handleError}
                />
              )}
              {activeTab === 'social' && (
                <SocialTripTab
                  workspace={workspace}
                  onWorkspaceUpdate={setWorkspace}
                  onNotify={notify}
                />
              )}
              {activeTab === 'guide' && (
                <AiStopGuideTab
                  workspace={workspace}
                  onWorkspaceUpdate={setWorkspace}
                  onError={handleError}
                />
              )}
              {activeTab === 'members' && (
                <MembersRolesTab
                  workspace={workspace}
                  inviteToken={inviteToken}
                  inviteUrl={inviteUrl}
                  rotatingInvite={rotatingInvite}
                  onRotateInvite={handleRotateInvite}
                  onWorkspaceUpdate={setWorkspace}
                  onNotify={notify}
                />
              )}
              {activeTab === 'settlement' && (
                <SettlementTab
                  workspace={workspace}
                  onWorkspaceUpdate={(next) => {
                    setWorkspace(next);
                    if (next.trip.status === 'closed') {
                      notify('success', 'Trip closed! Settlement plan finalized.');
                    }
                  }}
                  onError={handleError}
                  onNotify={notify}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Live Docked / Responsive TripMate AI Companion */}
        <AiCopilotDrawer
          workspace={workspace}
          activeTab={activeTab}
          dockOpen={copilotDockOpen}
          onDockOpenChange={setCopilotDockOpen}
          autoTrigger={copilotTrigger}
          onWorkspaceUpdate={setWorkspace}
          onNotify={notify}
        />
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="tabs-mobile-bottom" aria-label="Mobile Workspace Navigation">
        <button
          type="button"
          className={`tab-mobile-btn ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          <Compass size={16} />
          <span>Home</span>
        </button>
        <button
          type="button"
          className={`tab-mobile-btn ${activeTab === 'calendar' ? 'active' : ''}`}
          onClick={() => setActiveTab('calendar')}
        >
          <CalendarDays size={16} />
          <span>Cal</span>
        </button>
        <button
          type="button"
          className={`tab-mobile-btn ${activeTab === 'expenses' ? 'active' : ''}`}
          onClick={() => setActiveTab('expenses')}
        >
          <Receipt size={17} />
          <span>Days</span>
        </button>
        <button
          type="button"
          className={`tab-mobile-btn ${activeTab === 'route' ? 'active' : ''}`}
          onClick={() => setActiveTab('route')}
        >
          <MapPin size={17} />
          <span>Map</span>
        </button>
        <button
          type="button"
          className={`tab-mobile-btn ${activeTab === 'social' ? 'active' : ''}`}
          onClick={() => setActiveTab('social')}
        >
          <Camera size={17} />
          <span>Feed</span>
        </button>
        <button
          type="button"
          className={`tab-mobile-btn ${activeTab === 'guide' ? 'active' : ''}`}
          onClick={() => setActiveTab('guide')}
        >
          <Sparkles size={17} />
          <span>AI</span>
        </button>
        <button
          type="button"
          className={`tab-mobile-btn ${activeTab === 'members' ? 'active' : ''}`}
          onClick={() => setActiveTab('members')}
        >
          <Users size={17} />
          <span>Team</span>
        </button>
        <button
          type="button"
          className={`tab-mobile-btn ${activeTab === 'settlement' ? 'active' : ''}`}
          onClick={() => setActiveTab('settlement')}
        >
          <Scale size={17} />
          <span>Settle</span>
        </button>
      </nav>

      {/* Mobile Floating TripMate Trigger handled inside AiCopilotDrawer */}

      {/* Central Notification & Activity Centre (ONLY when trip is OPEN/live) */}
      {notifOpen && !isClosed && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setNotifOpen(false)}
        >
          <div
            className="modal-card"
            style={{ maxWidth: 600, maxHeight: '85vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="between" style={{ marginBottom: 10 }}>
              <div className="row">
                <Bell size={18} color="var(--primary)" />
                <h3 style={{ margin: 0 }}>Notification &amp; Activity Centre</h3>
              </div>
              <div className="row" style={{ gap: 8 }}>
                {workspace.unreadNotificationCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={markingRead}
                    onClick={handleMarkNotificationsRead}
                  >
                    {markingRead ? 'Marking...' : 'Mark All Read'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setNotifOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="row" style={{ gap: 6, marginBottom: 12 }}>
              <button
                type="button"
                className={`btn btn-sm ${notifTab === 'notifications' ? 'btn-primary' : ''}`}
                onClick={() => setNotifTab('notifications')}
              >
                Notifications ({workspace.notifications.length} · {workspace.unreadNotificationCount} unread)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${notifTab === 'activity' ? 'btn-primary' : ''}`}
                onClick={() => setNotifTab('activity')}
              >
                Activity Log ({workspace.activityFeed.length})
              </button>
            </div>

            {workspace.upcomingReminders.length > 0 && notifTab === 'notifications' && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: '1px solid var(--primary-border)',
                  background: 'color-mix(in srgb, var(--primary) 8%, transparent)',
                  marginBottom: 12,
                }}
              >
                <strong style={{ fontSize: '0.8rem', display: 'block', marginBottom: 4 }}>
                  Upcoming Reminders &amp; Alerts
                </strong>
                {workspace.upcomingReminders.map((rem) => (
                  <div key={rem.id} style={{ fontSize: '0.78rem', marginTop: 3 }}>
                    <strong>{rem.title}:</strong> <span className="muted">{rem.detail}</span>
                  </div>
                ))}
              </div>
            )}

            {workspace.livePresence.length > 0 && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-soft)',
                  border: '1px solid var(--border)',
                  marginBottom: 12,
                  fontSize: '0.82rem',
                }}
              >
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <Radio size={13} color="#10b981" />
                  <strong>Online now:</strong>
                  {workspace.livePresence.map((p) => (
                    <span key={p.userId} className="badge badge-open">
                      {p.displayName} ({p.currentTab})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {workspace.pendingApprovals.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div className="row" style={{ gap: 6, marginBottom: 8 }}>
                  <ShieldCheck size={15} color="#ea580c" />
                  <strong style={{ fontSize: '0.88rem' }}>
                    Pending Admin Approvals ({workspace.pendingApprovals.length})
                  </strong>
                </div>
                <div className="stack" style={{ gap: 8 }}>
                  {workspace.pendingApprovals.map((app) => (
                    <div
                      key={app.id}
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        border: '1px solid rgba(234,88,12,0.35)',
                        background: 'color-mix(in srgb, #f97316 8%, transparent)',
                      }}
                    >
                      <div className="between" style={{ gap: 8 }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                            {app.summary}
                          </div>
                          <div className="muted" style={{ fontSize: '0.75rem' }}>
                            Requested by {app.requestedByName} •{' '}
                            {new Date(app.createdAt).toLocaleString()}
                          </div>
                        </div>
                        {isAdmin ? (
                          <div className="row" style={{ gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={resolvingApprovalId === app.id}
                              onClick={() => handleResolveApproval(app.id, 'approved')}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={resolvingApprovalId === app.id}
                              onClick={() => handleResolveApproval(app.id, 'rejected')}
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="badge">Awaiting Admin</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {notifTab === 'notifications' ? (
              <div>
                <strong style={{ fontSize: '0.88rem', display: 'block', marginBottom: 8 }}>
                  Live Notifications ({workspace.notifications.length})
                </strong>
                {workspace.notifications.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
                    No live notifications yet. Alerts trigger automatically for expenses, member joins/leaves, route updates, settlement requests/confirmations, and budget thresholds.
                  </p>
                ) : (
                  <div className="stack" style={{ gap: 8 }}>
                    {workspace.notifications.map((n) => (
                      <div
                        key={n.id}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          border: '1px solid var(--border)',
                          background: n.isRead
                            ? 'var(--bg-soft)'
                            : 'color-mix(in srgb, var(--primary) 10%, transparent)',
                        }}
                      >
                        <div className="between" style={{ gap: 8 }}>
                          <div style={{ fontSize: '0.84rem' }}>
                            <strong style={{ fontWeight: n.isRead ? 600 : 800 }}>
                              {n.title}
                            </strong>
                            {n.body ? (
                              <span className="muted" style={{ marginLeft: 6 }}>
                                {n.body}
                              </span>
                            ) : null}
                          </div>
                          <div className="row" style={{ gap: 4 }}>
                            <span className="badge" style={{ fontSize: '0.66rem' }}>
                              {n.kind}
                            </span>
                            {!n.isRead && (
                              <span className="badge badge-open" style={{ fontSize: '0.68rem' }}>
                                Unread
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="muted" style={{ fontSize: '0.73rem', marginTop: 3 }}>
                          {n.actorName ? `${n.actorName} • ` : ''}
                          {formatLoggedDateTime(n.createdAt, workspace.trip.startDate)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div>
                <strong style={{ fontSize: '0.88rem', display: 'block', marginBottom: 8 }}>
                  Chronological Group Activity Log ({workspace.activityFeed.length})
                </strong>
                {workspace.activityFeed.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
                    No recorded trip actions yet.
                  </p>
                ) : (
                  <div className="stack" style={{ gap: 8 }}>
                    {workspace.activityFeed.map((act) => (
                      <div
                        key={act.id}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 10,
                          border: '1px solid var(--border)',
                          background: 'var(--bg-soft)',
                          fontSize: '0.82rem',
                        }}
                      >
                        <span
                          className="mono muted"
                          style={{ fontSize: '0.74rem', marginRight: 8, fontWeight: 600 }}
                        >
                          {formatLoggedDateTime(act.createdAt, workspace.trip.startDate)}
                        </span>
                        <span>— {act.description}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Close Trip Confirmation Modal */}
      {confirmCloseOpen && !isClosed && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 460 }}>
            <div className="between" style={{ marginBottom: 10 }}>
              <div className="row">
                <Lock size={18} color="#ea580c" />
                <h3 style={{ margin: 0 }}>Close Trip &amp; Finalize Settlement?</h3>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setConfirmCloseOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            <p className="muted" style={{ margin: '0 0 16px 0', fontSize: '0.9rem' }}>
              Closing <strong>{workspace.trip.name}</strong> locks all stops, members, and
              expenses and opens the finalized End-of-Trip Analysis &amp; Minimal Settlement Plan.
            </p>
            <div className="between">
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmCloseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={closingTrip}
                onClick={handleCloseTripFromHeader}
              >
                {closingTrip ? 'Closing Trip...' : 'Confirm & Close Trip'}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </ClientOnly>
  );
}
