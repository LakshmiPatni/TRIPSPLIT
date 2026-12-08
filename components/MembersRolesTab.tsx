'use client';

import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Calendar,
  Check,
  Clock,
  Copy,
  Hash,
  Mail,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import GroupPollsChecklist from './GroupPollsChecklist';
import PreferenceSelector, { PREFERENCE_LABEL_MAP } from './PreferenceSelector';
import type { TravelPreference, WorkspaceDTO, WorkspaceMember } from './types';

interface MembersRolesTabProps {
  workspace: WorkspaceDTO;
  inviteToken: string | null;
  inviteUrl: string | null;
  rotatingInvite: boolean;
  onRotateInvite: () => Promise<void>;
  onWorkspaceUpdate: (next: WorkspaceDTO) => void;
  onNotify: (kind: 'error' | 'success', text: string) => void;
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function formatExactTimestamp(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function MembersRolesTab({
  workspace,
  inviteToken,
  inviteUrl,
  rotatingInvite,
  onRotateInvite,
  onWorkspaceUpdate,
  onNotify,
}: MembersRolesTabProps) {
  const isAdmin = workspace.currentUser.role === 'admin';
  const isClosed = workspace.trip.status === 'closed';
  const joinCode = workspace.trip.joinCode ?? null;

  const [leavingMember, setLeavingMember] = useState<WorkspaceMember | null>(null);
  const [leaveDateTime, setLeaveDateTime] = useState('');
  const [transferTarget, setTransferTarget] = useState<WorkspaceMember | null>(null);
  const [removeTarget, setRemoveTarget] = useState<WorkspaceMember | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const myMember = workspace.members.find((m) => m.userId === workspace.currentUser.userId);
  const [myPrefs, setMyPrefs] = useState<TravelPreference[]>(myMember?.preferences ?? []);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [togglingApproval, setTogglingApproval] = useState(false);

  async function handleSaveMyPreferences() {
    if (!myMember || isClosed) return;
    setSavingPrefs(true);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/members/${myMember.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'set_preferences', preferences: myPrefs }),
        },
      );
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onNotify('error', data.error || 'Could not save preferences.');
        return;
      }
      onWorkspaceUpdate(data);
      onNotify('success', 'Your travel preferences were saved for TripMate!');
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleToggleAdminApproval() {
    if (!isAdmin || isClosed) return;
    setTogglingApproval(true);
    try {
      const nextValue = !workspace.trip.requireAdminApproval;
      const res = await fetch(`/api/trips/${workspace.trip.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requireAdminApproval: nextValue,
          expectedTripVersion: workspace.trip.version,
        }),
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onNotify('error', data.error || 'Could not toggle Admin Approval Mode.');
        return;
      }
      onWorkspaceUpdate(data);
      onNotify(
        'success',
        nextValue
          ? 'Admin Approval Mode enabled for sensitive edits & deletions.'
          : 'Admin Approval Mode turned off.',
      );
    } finally {
      setTogglingApproval(false);
    }
  }

  // Add Guest / Invite by Email form state
  const [addMode, setAddMode] = useState<'guest' | 'invite'>('guest');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestJoinTiming, setGuestJoinTiming] = useState<'trip_start' | 'now'>('trip_start');
  const [addingMember, setAddingMember] = useState(false);

  async function copyText(text: string, key: string, message: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify('success', message);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onNotify('error', 'Clipboard permission blocked by browser');
    }
  }

  async function handleAddGuestOrInvite(e: React.FormEvent) {
    e.preventDefault();
    setAddingMember(true);
    try {
      const joinedAt =
        addMode === 'guest' && guestJoinTiming === 'now'
          ? new Date().toISOString()
          : undefined;
      const res = await fetch(`/api/trips/${workspace.trip.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: addMode,
          name: guestName,
          email: guestEmail || undefined,
          joinedAt,
        }),
      });
      const data = (await res.json()) as WorkspaceDTO & {
        error?: string;
        guestClaimCode?: string;
      };
      if (!res.ok) {
        onNotify('error', data.error || 'Could not add member');
        return;
      }
      onWorkspaceUpdate(data);
      setGuestName('');
      setGuestEmail('');
      onNotify(
        'success',
        addMode === 'guest'
          ? `Guest added! Share claim code ${data.guestClaimCode ?? ''} so they can claim their expenses later.`
          : `Invite recorded (status: Invited). Share the 6-digit room code or claim code.`,
      );
    } finally {
      setAddingMember(false);
    }
  }

  async function handleMarkLeft(member: WorkspaceMember, leftAtIso: string | null) {
    setBusyId(member.id);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/members/${member.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leftAt: leftAtIso,
            action: leftAtIso === null ? 'reactivate' : 'mark_left',
          }),
        },
      );
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onNotify('error', data.error || 'Could not update member status');
        return;
      }
      onWorkspaceUpdate(data);
      setLeavingMember(null);
      onNotify(
        'success',
        leftAtIso
          ? `${member.displayName} marked Left with exact exit timestamp.`
          : `${member.displayName} reactivated.`,
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleTransferOwnership(member: WorkspaceMember) {
    setBusyId(member.id);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/members/${member.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'transfer_ownership' }),
        },
      );
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onNotify('error', data.error || 'Could not transfer ownership');
        return;
      }
      onWorkspaceUpdate(data);
      setTransferTarget(null);
      onNotify('success', `Ownership transferred to ${member.displayName}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveMember(member: WorkspaceMember) {
    setBusyId(member.id);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/members/${member.id}`,
        { method: 'DELETE' },
      );
      const data = (await res.json()) as WorkspaceDTO & {
        error?: string;
        removalMode?: 'deleted' | 'deactivated_with_history';
      };
      if (!res.ok) {
        onNotify('error', data.error || 'Could not remove member');
        return;
      }
      onWorkspaceUpdate(data);
      setRemoveTarget(null);
      onNotify(
        'success',
        data.removalMode === 'deactivated_with_history'
          ? `${member.displayName}'s access was revoked (past expense ledger kept intact).`
          : `${member.displayName} removed from the trip.`,
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      {/* Travel Preferences Editor for Current Member */}
      {myMember && !isClosed && (
        <section className="card stack" style={{ gap: 10 }}>
          <div className="between" style={{ gap: 10, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.02rem' }}>
                My Travel Preferences (Collaborative TripMate Blend)
              </h3>
              <div className="muted" style={{ fontSize: '0.8rem' }}>
                Pick what you enjoy — TripMate combines all group members&apos; preferences automatically.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={savingPrefs}
              onClick={handleSaveMyPreferences}
            >
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
          <PreferenceSelector
            value={myPrefs}
            onChange={setMyPrefs}
            disabled={savingPrefs}
            label=""
          />
        </section>
      )}

      {/* Optional Admin Approval Mode Banner */}
      {(isAdmin || workspace.trip.requireAdminApproval) && (
        <section
          className="card"
          style={{
            borderColor: workspace.trip.requireAdminApproval
              ? 'rgba(234,88,12,0.35)'
              : 'var(--border)',
          }}
        >
          <div className="between" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div className="row" style={{ gap: 10 }}>
              <Shield size={18} color={workspace.trip.requireAdminApproval ? '#ea580c' : 'var(--primary)'} />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                  Admin Approval for Sensitive Changes
                  <span
                    className={`badge ${workspace.trip.requireAdminApproval ? 'badge-open' : ''}`}
                    style={{ marginLeft: 8, fontSize: '0.7rem' }}
                  >
                    {workspace.trip.requireAdminApproval ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: '0.8rem' }}>
                  When enabled, member expense edits/deletes and stop removals wait for Admin approval in Live Alerts before applying.
                </div>
              </div>
            </div>
            {isAdmin && !isClosed && (
              <button
                type="button"
                className={`btn btn-sm ${workspace.trip.requireAdminApproval ? 'btn-danger' : 'btn-primary'}`}
                disabled={togglingApproval}
                onClick={handleToggleAdminApproval}
              >
                {togglingApproval
                  ? 'Updating...'
                  : workspace.trip.requireAdminApproval
                    ? 'Disable Approval Mode'
                    : 'Enable Approval Mode'}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Shareable Invite Link & 6-Digit Join Code */}
      <section className="card">
        <div className="between" style={{ gap: 14, alignItems: 'flex-start' }}>
          <div className="stack" style={{ gap: 10, flex: 1 }}>
            <div className="row" style={{ gap: 7 }}>
              <Users size={18} color="var(--primary)" />
              <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Invite Friends to This Room</h2>
            </div>

            {joinCode && (
              <div className="row" style={{ gap: 10 }}>
                <div
                  className="card-subtle row"
                  style={{
                    padding: '6px 12px',
                    gap: 8,
                    borderColor: 'var(--primary-border)',
                  }}
                >
                  <Hash size={15} color="var(--primary)" />
                  <span className="muted" style={{ fontSize: '0.82rem' }}>
                    6-Digit Join Code:
                  </span>
                  <strong
                    className="mono"
                    style={{ fontSize: '1.12rem', letterSpacing: '0.16em', color: 'var(--primary)' }}
                  >
                    {joinCode}
                  </strong>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => copyText(joinCode, 'joincode', '6-digit join code copied!')}
                >
                  {copiedKey === 'joincode' ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === 'joincode' ? 'Copied Code' : 'Copy 6-Digit Code'}
                </button>
              </div>
            )}

            {inviteToken ? (
              <div className="stack" style={{ gap: 6 }}>
                <div className="row" style={{ gap: 6 }}>
                  <code
                    className="mono"
                    style={{
                      fontSize: '0.8rem',
                      background: 'var(--surface-alt)',
                      padding: '6px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      wordBreak: 'break-all',
                    }}
                  >
                    {inviteUrl}
                  </code>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      copyText(inviteUrl ?? inviteToken, 'link', 'Invite link copied!')
                    }
                  >
                    {copiedKey === 'link' ? <Check size={13} /> : <Copy size={13} />}
                    {copiedKey === 'link' ? 'Copied Link' : 'Copy Invite Link'}
                  </button>
                </div>
                <span className="soft" style={{ fontSize: '0.78rem' }}>
                  Friends can join the same room with either the unique link or the 6-digit code
                  above. Exact join timestamps are recorded automatically.
                </span>
              </div>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
                {isAdmin
                  ? 'Raw invite links are hashed for security. Click Rotate / Generate Invite to issue a fresh invite link alongside your 6-digit code.'
                  : 'Ask a room Admin for the 6-digit join code or unique invite link.'}
              </p>
            )}
          </div>

          {isAdmin && !isClosed && (
            <button
              type="button"
              className="btn btn-accent"
              disabled={rotatingInvite}
              onClick={onRotateInvite}
            >
              <RefreshCw size={15} />
              {rotatingInvite
                ? 'Generating...'
                : inviteToken || joinCode
                  ? 'Rotate Link & Code'
                  : 'Generate Link & Code'}
            </button>
          )}
        </div>
      </section>

      {/* Guest Participation & Invite by Email (Admin only) */}
      {isAdmin && !isClosed && (
        <section className="card stack" style={{ gap: 12 }}>
          <div className="between" style={{ gap: 10 }}>
            <div>
              <div className="row" style={{ gap: 7 }}>
                <UserPlus size={18} color="var(--accent)" />
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
                  Guest Participation &amp; Direct Email Invites
                </h3>
              </div>
              <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.84rem' }}>
                Add friends who haven&apos;t registered yet — track expenses against their
                temporary guest profile now, and let them claim it after registering.
              </p>
            </div>

            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className={`btn btn-sm ${addMode === 'guest' ? 'btn-primary' : ''}`}
                onClick={() => setAddMode('guest')}
              >
                Add Guest Profile
              </button>
              <button
                type="button"
                className={`btn btn-sm ${addMode === 'invite' ? 'btn-primary' : ''}`}
                onClick={() => setAddMode('invite')}
              >
                Invite by Email
              </button>
            </div>
          </div>

          <form onSubmit={handleAddGuestOrInvite} className="grid-3" style={{ gap: 10, alignItems: 'end' }}>
            <div className="field">
              <label htmlFor="guest-name">
                {addMode === 'guest' ? 'Guest Name *' : 'Friend Name'}
              </label>
              <input
                id="guest-name"
                className="input"
                placeholder="e.g. Vikram Rao"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                required={addMode === 'guest'}
              />
            </div>

            <div className="field">
              <label htmlFor="guest-email">
                {addMode === 'invite' ? 'Friend Email *' : 'Email (optional, for auto-claim)'}
              </label>
              <input
                id="guest-email"
                type="email"
                className="input"
                placeholder="vikram@example.com"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                required={addMode === 'invite'}
              />
            </div>

            <div className="row" style={{ gap: 8 }}>
              {addMode === 'guest' && (
                <select
                  aria-label="Guest expense eligibility start"
                  className="select"
                  value={guestJoinTiming}
                  onChange={(e) =>
                    setGuestJoinTiming(e.target.value as 'trip_start' | 'now')
                  }
                >
                  <option value="trip_start">Eligible from Trip Start</option>
                  <option value="now">Eligible from Now</option>
                </select>
              )}
              <button
                type="submit"
                className="btn btn-accent"
                disabled={addingMember}
                style={{ whiteSpace: 'nowrap' }}
              >
                <UserPlus size={15} />
                {addingMember
                  ? 'Saving...'
                  : addMode === 'guest'
                    ? 'Add Guest'
                    : 'Send Invite'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Member Directory */}
      <section className="card stack" style={{ gap: 12 }}>
        <div className="between">
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem' }}>
              Room Members ({workspace.members.length})
            </h3>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.84rem' }}>
              Member status: <strong>Invited</strong>, <strong>Active</strong>, or{' '}
              <strong>Left</strong>. Expenses split over{' '}
              <span className="mono">joined_at &lt;= incurred_at &lt; left_at</span>.
            </p>
          </div>
        </div>

        <div className="grid-2">
          {workspace.members.map((m) => {
            const status =
              m.status ?? (!m.isActive || m.leftAt !== null ? 'left' : 'active');
            const isLeft = status === 'left';
            const isInvited = status === 'invited';
            const isSelf = m.userId === workspace.currentUser.userId;

            return (
              <div
                key={m.id}
                className="card-subtle stack"
                style={{ gap: 10, justifyContent: 'space-between' }}
              >
                <div className="between" style={{ alignItems: 'flex-start', gap: 12 }}>
                  <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
                    {m.avatarUrl ? (
                      <img
                        src={m.avatarUrl}
                        alt={m.displayName}
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: '2px solid var(--border)',
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <div
                        className="avatar"
                        style={{
                          background: isLeft
                            ? '#94a3b8'
                            : isInvited
                              ? 'linear-gradient(135deg, #d97706, #f59e0b)'
                              : m.role === 'admin'
                                ? 'linear-gradient(135deg, #4338ca, #6366f1)'
                                : 'linear-gradient(135deg, #059669, #10b981)',
                        }}
                      >
                        {initialsFor(m.displayName)}
                      </div>
                    )}

                    <div className="stack" style={{ gap: 4 }}>
                      <div className="row" style={{ gap: 6 }}>
                        <strong>{m.displayName}</strong>
                        <span
                          className={`badge ${m.role === 'admin' ? 'badge-admin' : 'badge-member'}`}
                        >
                          {m.role === 'admin' && <Shield size={11} />}
                          {m.role === 'admin' ? 'Admin' : 'Member'}
                        </span>
                        <span
                          className={`badge ${
                            isInvited
                              ? 'badge-primary'
                              : isLeft
                                ? 'badge-closed'
                                : 'badge-open'
                          }`}
                        >
                          {isInvited ? 'Invited' : isLeft ? 'Left' : 'Active'}
                        </span>
                        {m.isGuest && (
                          <span className="badge badge-member">Guest Profile</span>
                        )}
                      </div>

                      {m.email && !m.email.endsWith('@guest.tripsplit.local') && (
                        <div className="soft" style={{ fontSize: '0.8rem' }}>
                          <Mail size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          {m.email}
                        </div>
                      )}

                      <div className="muted" style={{ fontSize: '0.78rem' }}>
                        <Calendar size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                        Joined: <strong>{formatExactTimestamp(m.joinedAt)}</strong>
                      </div>

                      {m.leftAt && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>
                          <Clock size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          Left / Exit: <strong>{formatExactTimestamp(m.leftAt)}</strong>
                        </div>
                      )}

                      {m.preferences && m.preferences.length > 0 && (
                        <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
                          {m.preferences.map((pref) => (
                            <span
                              key={pref}
                              className="badge"
                              style={{ fontSize: '0.68rem', padding: '1px 7px' }}
                            >
                              {PREFERENCE_LABEL_MAP[pref] ?? pref}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Guest Claim Code Display for Admin */}
                {isAdmin && isInvited && m.guestClaimCode && (
                  <div
                    className="row between"
                    style={{
                      padding: '6px 10px',
                      borderRadius: 10,
                      background: 'var(--surface)',
                      border: '1px dashed var(--primary-border)',
                      fontSize: '0.8rem',
                    }}
                  >
                    <span>
                      Claim Code:{' '}
                      <strong className="mono" style={{ color: 'var(--primary)' }}>
                        {m.guestClaimCode}
                      </strong>
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        copyText(
                          m.guestClaimCode!,
                          `claim-${m.id}`,
                          `Guest claim code for ${m.displayName} copied!`,
                        )
                      }
                    >
                      {copiedKey === `claim-${m.id}` ? <Check size={12} /> : <Copy size={12} />}
                      {copiedKey === `claim-${m.id}` ? 'Copied' : 'Copy Claim Code'}
                    </button>
                  </div>
                )}

                {/* Admin Member Management Actions */}
                {isAdmin && !isClosed && !isSelf && (
                  <div
                    className="row"
                    style={{
                      gap: 6,
                      paddingTop: 6,
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    {!isLeft && !isInvited && !m.isGuest && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busyId === m.id}
                          onClick={() => {
                            setLeavingMember(m);
                            setLeaveDateTime(`${workspace.trip.startDate}T18:00`);
                          }}
                        >
                          <UserMinus size={13} /> Mark Left
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ color: 'var(--primary)' }}
                          disabled={busyId === m.id}
                          onClick={() => setTransferTarget(m)}
                        >
                          <ArrowRightLeft size={13} /> Transfer Ownership
                        </button>
                      </>
                    )}

                    {isLeft && (
                      <button
                        type="button"
                        className="btn btn-sm btn-accent"
                        disabled={busyId === m.id}
                        onClick={() => handleMarkLeft(m, null)}
                      >
                        <UserCheck size={13} /> Reactivate
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      disabled={busyId === m.id}
                      onClick={() => setRemoveTarget(m)}
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Mark Left Modal/Strip */}
        {leavingMember && (
          <div className="alert alert-warn between">
            <div className="row" style={{ gap: 10 }}>
              <span>
                Mark <strong>{leavingMember.displayName}</strong> as Left from:
              </span>
              <input
                aria-label="Leave date and time"
                type="datetime-local"
                className="input"
                style={{ width: 'auto' }}
                value={leaveDateTime}
                onChange={(e) => setLeaveDateTime(e.target.value)}
              />
            </div>
            <div className="row">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setLeavingMember(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={busyId === leavingMember.id || !leaveDateTime}
                onClick={() =>
                  handleMarkLeft(leavingMember, new Date(leaveDateTime).toISOString())
                }
              >
                Confirm Exit Time
              </button>
            </div>
          </div>
        )}

        {/* Transfer Ownership Confirmation */}
        {transferTarget && (
          <div className="alert alert-info between">
            <span>
              Transfer room ownership &amp; Admin control to{' '}
              <strong>{transferTarget.displayName}</strong>? You will become a standard Member.
            </span>
            <div className="row">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setTransferTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={busyId === transferTarget.id}
                onClick={() => handleTransferOwnership(transferTarget)}
              >
                Confirm Ownership Transfer
              </button>
            </div>
          </div>
        )}

        {/* Remove Member Confirmation */}
        {removeTarget && (
          <div className="alert alert-error between">
            <span>
              Remove <strong>{removeTarget.displayName}</strong> from this room? (If they have
              existing expense history, their access is revoked cleanly while keeping past totals.)
            </span>
            <div className="row">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setRemoveTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={busyId === removeTarget.id}
                onClick={() => handleRemoveMember(removeTarget)}
              >
                Confirm Remove
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Visual Group Polls, Shared Checklist & Announcements */}
      <GroupPollsChecklist
        workspace={workspace}
        onWorkspaceUpdate={onWorkspaceUpdate}
        onNotify={onNotify}
      />
    </div>
  );
}
