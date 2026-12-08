'use client';

import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Compass,
  Edit3,
  Image as ImageIcon,
  MapPin,
  Receipt,
  Scale,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { compressImageToDataUrl } from './image-compress';
import { formatLoggedDateTime, getDestinationPhoto } from './travel-photos';
import { formatMinor } from '../src/domain/money';
import type { WorkspaceDTO } from './types';

interface OverviewHealthTabProps {
  workspace: WorkspaceDTO;
  onWorkspaceUpdate: (next: WorkspaceDTO) => void;
  onNavigateTab: (tab: 'calendar' | 'expenses' | 'route' | 'social' | 'guide' | 'members' | 'settlement') => void;
  onNotify: (kind: 'error' | 'success', text: string) => void;
}

const COVER_PRESETS = [
  'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=1200&q=80',
];

function formatDurationMinutes(minutes: number): string {
  if (!minutes) return '0m';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export default function OverviewHealthTab({
  workspace,
  onWorkspaceUpdate,
  onNavigateTab,
  onNotify,
}: OverviewHealthTabProps) {
  const isAdmin = workspace.currentUser.role === 'admin';
  const isClosed = workspace.trip.status === 'closed';
  const { overview, trip, analytics, settlement } = workspace;

  const [editOpen, setEditOpen] = useState(false);
  const [nameInput, setNameInput] = useState(trip.name);
  const [budgetInput, setBudgetInput] = useState(
    overview.estimatedBudgetMinor !== null
      ? String(overview.estimatedBudgetMinor / Math.pow(10, workspace.decimals))
      : '',
  );
  const [coverInput, setCoverInput] = useState(trip.coverImageUrl ?? '');
  const [saving, setSaving] = useState(false);

  const budgetRatio =
    overview.estimatedBudgetMinor && overview.estimatedBudgetMinor > 0
      ? Math.min(100, Math.round((analytics.totalSpendMinor / overview.estimatedBudgetMinor) * 100))
      : 0;

  // Compute daily burn rate & remaining daily runway
  const startDayMs = new Date(`${trip.startDate}T00:00:00Z`).getTime();
  const todayUtcMs = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime();
  const elapsedDays = Number.isNaN(startDayMs)
    ? 1
    : Math.max(1, Math.min(overview.dayCount, Math.floor((todayUtcMs - startDayMs) / 86_400_000) + 1));
  const remainingDays = Math.max(1, overview.dayCount - elapsedDays + 1);
  const dailySpendMinor = Math.round(analytics.totalSpendMinor / elapsedDays);
  const dailySpendFormatted = formatMinor(dailySpendMinor, trip.baseCurrency, workspace.decimals);
  const runwayMinor =
    overview.estimatedBudgetMinor !== null
      ? Math.max(0, Math.round((overview.estimatedBudgetMinor - analytics.totalSpendMinor) / remainingDays))
      : null;
  const runwayFormatted =
    runwayMinor !== null ? formatMinor(runwayMinor, trip.baseCurrency, workspace.decimals) : null;

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, 260_000, 1280);
      setCoverInput(compressed);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Cover photo compression failed.',
      );
    }
  }

  async function handleSaveDetails(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/trips/${trip.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: nameInput,
          estimatedBudget: budgetInput,
          coverImageUrl: coverInput.trim() || null,
        }),
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onNotify('error', data.error || 'Could not update trip details');
        return;
      }
      onWorkspaceUpdate(data);
      setEditOpen(false);
      onNotify('success', 'Trip cover & budget updated.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      {/* Trip Cover Hero Banner */}
      <section
        className="card"
        style={{
          position: 'relative',
          overflow: 'hidden',
          padding: 0,
          border: '1px solid var(--border)',
        }}
      >
        <div
          style={{
            minHeight: 205,
            padding: '24px 24px 20px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            color: '#ffffff',
            background: `linear-gradient(135deg, rgba(41, 38, 56, 0.78), rgba(89, 68, 119, 0.52)), url("${getDestinationPhoto(trip.destination, trip.coverImageUrl)}") center/cover no-repeat`,
          }}
        >
          <div className="between" style={{ alignItems: 'flex-start', gap: 12 }}>
            <div className="row" style={{ gap: 8 }}>
              <span
                className="badge"
                style={{
                  background: isClosed ? 'rgba(239,68,68,0.28)' : 'rgba(16,185,129,0.28)',
                  color: '#ffffff',
                }}
              >
                Status: {isClosed ? 'Closed' : 'Open'}
              </span>
              <span
                className="badge"
                style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff' }}
              >
                <Calendar size={12} /> {trip.startDate} → {trip.endDate} ({overview.dayCount} Day
                {overview.dayCount === 1 ? '' : 's'})
              </span>
            </div>

            {isAdmin && !isClosed && (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  background: 'rgba(15,23,42,0.65)',
                  color: '#ffffff',
                  borderColor: 'rgba(255,255,255,0.25)',
                }}
                onClick={() => {
                  setNameInput(trip.name);
                  setBudgetInput(
                    overview.estimatedBudgetMinor !== null
                      ? String(overview.estimatedBudgetMinor / Math.pow(10, workspace.decimals))
                      : '',
                  );
                  setCoverInput(trip.coverImageUrl ?? '');
                  setEditOpen(true);
                }}
              >
                <Edit3 size={13} /> Edit Cover &amp; Budget
              </button>
            )}
          </div>

          <div className="stack" style={{ gap: 6, marginTop: 18 }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(1.45rem, 2.8vw, 2rem)' }}>{trip.name}</h1>
            <div className="row" style={{ gap: 12, opacity: 0.92, fontSize: '0.94rem' }}>
              <span className="row" style={{ gap: 5 }}>
                <MapPin size={15} /> {trip.origin} → {trip.destination}
              </span>
              <span>•</span>
              <span className="row" style={{ gap: 5 }}>
                <Users size={15} /> {overview.activeParticipants} active participant
                {overview.activeParticipants === 1 ? '' : 's'}
                {overview.invitedParticipants > 0 && ` (+${overview.invitedParticipants} invited)`}
              </span>
              <span>•</span>
              <span className="mono">{trip.baseCurrency}</span>
              <div className="row" style={{ gap: 4, marginLeft: 'auto' }}>
                {workspace.members.slice(0, 6).map((m) => (
                  <span
                    key={m.id}
                    title={m.displayName}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: '50%',
                      background: 'rgba(255,255,255,0.22)',
                      border: '1.5px solid rgba(255,255,255,0.7)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      color: '#fff',
                    }}
                  >
                    {m.displayName[0]?.toUpperCase() ?? 'T'}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Conversational Budget Pace & TripMate Recommendation */}
      <div className="grid-2" style={{ gap: 12 }}>
        <div
          className="card-subtle row"
          style={{
            gap: 10,
            background: overview.isOverBudget ? 'var(--sunset-soft)' : 'var(--mint)',
            borderColor: overview.isOverBudget ? 'var(--warning-border)' : 'var(--accent-border)',
          }}
        >
          <Sparkles size={17} color="var(--primary)" />
          <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>
            {overview.estimatedBudgetMinor === null
              ? `Daily average: ${dailySpendFormatted}/day across ${overview.dayCount} trip days.`
              : overview.isOverBudget
                ? `Passed budget by ${overview.budgetRemainingFormatted} (${dailySpendFormatted}/day pace).`
                : `Pace: ${dailySpendFormatted}/day · ${runwayFormatted}/day left for remaining ${remainingDays} day(s).`}
          </div>
        </div>
        <div
          className="card-subtle row between"
          style={{
            gap: 10,
            background: 'var(--lavender)',
            borderColor: 'var(--primary-border)',
          }}
        >
          <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--primary)' }}>
            {overview.upcomingStop
              ? `TripMate: Your stop at ${overview.upcomingStop.name} awaits — explore local gems & food.`
              : `TripMate: Add your next stop to unlock tailored group suggestions.`}
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ background: 'var(--surface)' }}
            onClick={() => onNavigateTab('calendar')}
          >
            Day Calendar →
          </button>
        </div>
      </div>

      {/* Core Snapshot Metrics */}
      <div className="grid-3">
        <div className="card stack" style={{ gap: 6 }}>
          <div className="between">
            <span className="muted" style={{ fontSize: '0.84rem' }}>
              Budget vs. Actual Spend
            </span>
            <Wallet size={16} color="var(--primary)" />
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>
            {analytics.totalSpendFormatted}
            <span className="muted" style={{ fontSize: '0.82rem', fontWeight: 500 }}>
              {' '}
              / {overview.estimatedBudgetFormatted ?? 'No budget set'}
            </span>
          </div>
          {overview.estimatedBudgetMinor !== null && (
            <>
              <div
                style={{
                  height: 7,
                  borderRadius: 99,
                  background: 'var(--surface-alt)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${budgetRatio}%`,
                    height: '100%',
                    background: overview.isOverBudget ? 'var(--danger)' : 'var(--accent)',
                  }}
                />
              </div>
              <span
                style={{
                  fontSize: '0.78rem',
                  color: overview.isOverBudget ? 'var(--danger)' : 'var(--accent)',
                  fontWeight: 600,
                }}
              >
                {overview.isOverBudget
                  ? `Over budget by ${overview.budgetRemainingFormatted}`
                  : `${overview.budgetRemainingFormatted} remaining`}
              </span>
            </>
          )}
        </div>

        <div className="card stack" style={{ gap: 6, justifyContent: 'space-between' }}>
          <div className="stack" style={{ gap: 4 }}>
            <div className="between">
              <span className="muted" style={{ fontSize: '0.84rem' }}>
                Upcoming Stop &amp; Next Activity
              </span>
              <Compass size={16} color="var(--accent)" />
            </div>
            <strong style={{ fontSize: '1.1rem' }}>
              {overview.upcomingStop ? overview.upcomingStop.name : 'No stops added'}
            </strong>
            <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
              {overview.nextActivity.slice(0, 95)}
              {overview.nextActivity.length > 95 ? '…' : ''}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => onNavigateTab('route')}
          >
            Open Route &amp; Segments <ArrowRight size={13} />
          </button>
        </div>

        <div className="card stack" style={{ gap: 6, justifyContent: 'space-between' }}>
          <div className="stack" style={{ gap: 4 }}>
            <div className="between">
              <span className="muted" style={{ fontSize: '0.84rem' }}>
                Pending Settlements
              </span>
              <Scale size={16} color="var(--indigo)" />
            </div>
            <strong style={{ fontSize: '1.35rem' }}>
              {overview.pendingSettlementCount === 0
                ? 'All Settled'
                : overview.pendingSettlementTotalFormatted}
            </strong>
            <span className="muted" style={{ fontSize: '0.8rem' }}>
              {overview.pendingSettlementCount === 0
                ? 'Zero net transfers pending'
                : `${overview.pendingSettlementCount} transfer${
                    overview.pendingSettlementCount === 1 ? '' : 's'
                  } across route (${overview.totalRouteDistanceKm} km • ${formatDurationMinutes(
                    overview.totalRouteMinutes,
                  )} travel)`}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => onNavigateTab('settlement')}
          >
            View Settlement Plan <ArrowRight size={13} />
          </button>
        </div>
      </div>

      {/* Trip Health Indicator Table */}
      <section className="card stack" style={{ gap: 12 }}>
        <div className="between">
          <div className="row" style={{ gap: 8 }}>
            <Activity size={18} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Trip Health Indicator</h2>
          </div>
          <span className="soft" style={{ fontSize: '0.8rem' }}>
            Real-time health across budget, expenses, itinerary &amp; settlement
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Indicator</th>
                <th>Meaning / Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {overview.health.map((item) => (
                <tr key={item.key}>
                  <td>
                    <strong>{item.title}</strong>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        item.status === 'good'
                          ? 'badge-open'
                          : item.status === 'warn'
                            ? 'badge-closed'
                            : 'badge-member'
                      }`}
                      style={{ gap: 5 }}
                    >
                      {item.status === 'good' ? (
                        <CheckCircle2 size={12} />
                      ) : item.status === 'warn' ? (
                        <AlertTriangle size={12} />
                      ) : null}
                      {item.badge}
                    </span>
                  </td>
                  <td className="muted" style={{ fontSize: '0.86rem' }}>
                    {item.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pending Settlements Preview & Recent Group Activity */}
      <div className="grid-2">
        <section className="card stack" style={{ gap: 10 }}>
          <div className="between">
            <h3 style={{ margin: 0, fontSize: '1.02rem' }}>Pending Settlements</h3>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onNavigateTab('settlement')}
            >
              Details
            </button>
          </div>
          {settlement.transfers.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
              Everything is balanced — no transfers needed right now.
            </p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {settlement.transfers.slice(0, 4).map((t, i) => (
                <div
                  key={`${t.fromUserId}-${t.toUserId}-${i}`}
                  className="card-subtle between"
                  style={{ padding: '8px 12px' }}
                >
                  <span style={{ fontSize: '0.88rem' }}>
                    <strong>{t.fromName}</strong> → <strong>{t.toName}</strong>
                  </span>
                  <strong className="mono" style={{ color: 'var(--primary)' }}>
                    {t.formatted}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card stack" style={{ gap: 10 }}>
          <div className="between">
            <h3 style={{ margin: 0, fontSize: '1.02rem' }}>Recent Group Activity</h3>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onNavigateTab('social')}
            >
              Chat &amp; Feed
            </button>
          </div>
          {overview.recentActivity.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
              No activity yet — log an expense, add a stop, or post in group chat!
            </p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {overview.recentActivity.map((act) => (
                <div
                  key={act.id}
                  className="card-subtle row between"
                  style={{ padding: '8px 12px', gap: 10 }}
                >
                  <div className="row" style={{ gap: 8, minWidth: 0 }}>
                    {act.kind === 'expense' ? (
                      <Receipt size={14} color="var(--primary)" />
                    ) : act.kind === 'memory' ? (
                      <ImageIcon size={14} color="var(--accent)" />
                    ) : (
                      <Compass size={14} color="var(--indigo)" />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.85rem', fontWeight: 700 }}>{act.title}</div>
                      <div
                        className="muted"
                        style={{
                          fontSize: '0.78rem',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {act.detail}
                      </div>
                    </div>
                  </div>
                  <span className="soft" style={{ fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                    {formatLoggedDateTime(act.timestamp, trip.startDate)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Edit Cover Image & Estimated Budget Modal */}
      {editOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit Trip Overview">
          <div className="modal-card" style={{ maxWidth: 490 }}>
            <div className="between" style={{ marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: '1.14rem' }}>Edit Trip Name, Cover &amp; Budget</h2>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setEditOpen(false)}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveDetails} className="stack">
              <div className="field">
                <label htmlFor="overview-name">Trip Name</label>
                <input
                  id="overview-name"
                  className="input"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="overview-budget">
                  Total Estimated Budget ({trip.baseCurrency})
                </label>
                <input
                  id="overview-budget"
                  className="input mono"
                  placeholder="e.g. 30000"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="overview-cover">Cover Image URL or Preset / Upload</label>
                <input
                  id="overview-cover"
                  className="input"
                  placeholder="https://... or pick preset below"
                  value={coverInput}
                  onChange={(e) => setCoverInput(e.target.value)}
                />
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  {COVER_PRESETS.map((preset, i) => (
                    <button
                      key={preset}
                      type="button"
                      className="btn btn-sm"
                      style={{
                        padding: 2,
                        borderColor: coverInput === preset ? 'var(--primary)' : 'var(--border)',
                      }}
                      onClick={() => setCoverInput(preset)}
                    >
                      <img
                        src={preset}
                        alt={`Cover preset ${i + 1}`}
                        style={{ width: 42, height: 26, borderRadius: 6, objectFit: 'cover' }}
                      />
                    </button>
                  ))}
                  <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                    Upload Photo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      style={{ display: 'none' }}
                      onChange={handleCoverUpload}
                    />
                  </label>
                  {coverInput && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setCoverInput('')}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="between" style={{ marginTop: 6 }}>
                <button type="button" className="btn" onClick={() => setEditOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
