'use client';

import { useRef, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  Printer,
  QrCode,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import type { ExpenseCategory } from '../src/domain/types';
import { describeMemberStatusSentence } from './travel-photos';
import UpiQrModal from './UpiQrModal';
import type { SettlementTransfer, WorkspaceDTO } from './types';

interface SettlementTabProps {
  workspace: WorkspaceDTO;
  onWorkspaceUpdate: (next: WorkspaceDTO) => void;
  onError: (message: string | null) => void;
  onNotify?: (kind: 'error' | 'success', text: string) => void;
}

const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  stay: '#4f46e5',
  food: '#0d9488',
  transport: '#0284c7',
  activities: '#8b5cf6',
  shopping: '#e11d48',
  other: '#64748b',
};

const CATEGORY_NAMES: Record<ExpenseCategory, string> = {
  stay: 'Stay',
  food: 'Food',
  transport: 'Transport',
  activities: 'Activities',
  shopping: 'Shopping',
  other: 'Other',
};

export default function SettlementTab({
  workspace,
  onWorkspaceUpdate,
  onError,
  onNotify,
}: SettlementTabProps) {
  const isClosed = workspace.trip.status === 'closed';
  const isAdmin = workspace.currentUser.role === 'admin';
  const [closing, setClosing] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const settlementReqSeqRef = useRef(0);
  const [selectedUserId, setSelectedUserId] = useState(workspace.currentUser.userId);
  const [upiModalTransfer, setUpiModalTransfer] = useState<SettlementTransfer | null>(null);

  const { analytics, settlement, members } = workspace;
  const memberByUserId = new Map(members.map((m) => [m.userId, m] as const));
  const focusedMember =
    memberByUserId.get(selectedUserId) ??
    memberByUserId.get(workspace.currentUser.userId) ??
    members[0];

  async function handleSettlementAction(
    key: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    if (busyKey === key) return;
    onError(null);
    setBusyKey(key);
    const prevWorkspace = workspace;
    const reqSeq = ++settlementReqSeqRef.current;
    const action = String(payload.action ?? '');
    const nowIso = new Date().toISOString();

    if (action === 'mark_paid') {
      const fromUserId = String(payload.fromUserId ?? workspace.currentUser.userId);
      const toUserId = String(payload.toUserId ?? '');
      const amountMinor = Number(payload.amountMinor ?? 0);
      const transfer = workspace.settlement.transfers.find(
        (t) => t.fromUserId === fromUserId && t.toUserId === toUserId,
      );
      const optimisticPayment = {
        id: `opt-sp-${reqSeq}`,
        fromUserId,
        fromName:
          transfer?.fromName ??
          memberByUserId.get(fromUserId)?.displayName ??
          workspace.currentUser.displayName,
        toUserId,
        toName: transfer?.toName ?? memberByUserId.get(toUserId)?.displayName ?? 'Member',
        amountMinor,
        amountFormatted:
          transfer?.formatted ?? `${workspace.trip.baseCurrency} ${(amountMinor / 100).toFixed(2)}`,
        status: 'marked_paid' as const,
        note: null,
        markedPaidAt: nowIso,
        confirmedAt: null,
      };
      onWorkspaceUpdate({
        ...workspace,
        settlementPayments: [optimisticPayment, ...(workspace.settlementPayments ?? [])],
      });
    } else if (action === 'confirm_received' || action === 'reject_payment') {
      const paymentId = String(payload.paymentId ?? '');
      const nextStatus =
        action === 'confirm_received' ? ('confirmed_received' as const) : ('rejected' as const);
      onWorkspaceUpdate({
        ...workspace,
        settlementPayments: (workspace.settlementPayments ?? []).map((p) =>
          p.id === paymentId
            ? {
                ...p,
                status: nextStatus,
                confirmedAt: nextStatus === 'confirmed_received' ? nowIso : null,
              }
            : p,
        ),
      });
    }

    onNotify?.('success', successMsg);

    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/settlements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onWorkspaceUpdate(prevWorkspace);
        onError(data.error || 'Could not update settlement payment');
        return;
      }
      if (reqSeq === settlementReqSeqRef.current) {
        onWorkspaceUpdate(data);
      }
    } catch {
      onWorkspaceUpdate(prevWorkspace);
      onError('Network error while saving settlement status — please try again.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCloseTrip() {
    onError(null);
    setClosing(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/close`, {
        method: 'POST',
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onError(data.error || 'Could not close trip');
        return;
      }
      onWorkspaceUpdate(data);
      setConfirmClose(false);
    } finally {
      setClosing(false);
    }
  }

  async function copySettlementSummary() {
    const lines = [
      `*${workspace.trip.name}* (${workspace.trip.origin} → ${workspace.trip.destination})`,
      `Dates: ${workspace.trip.startDate} to ${workspace.trip.endDate}`,
      `Total Group Spend: ${analytics.totalSpendFormatted} (${analytics.averagePerMemberFormatted}/member)`,
      '',
      '*Settlement Plan:*',
      ...(settlement.transfers.length === 0
        ? ['All balances are settled!']
        : settlement.transfers.map((t) => {
            const upi = memberByUserId.get(t.toUserId)?.upiId;
            return `• ${t.fromName} → ${t.toName}: *${t.formatted}*${upi ? ` (UPI: ${upi})` : ''}`;
          })),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      onNotify?.('success', 'Copied WhatsApp-ready settlement summary!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in some browsers
    }
  }

  function exportSettlementCsv() {
    const esc = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const rows: string[] = [];
    rows.push(['Section', 'Date', 'Title / Payer', 'Category / Recipient', 'Amount', 'Details'].map(esc).join(','));
    for (const e of workspace.expenses) {
      rows.push(
        ['Expense', e.occurredAt.slice(0, 10), e.title, e.category, e.amountFormatted, `Paid by ${e.paidByName} (${e.splitMode})`]
          .map(esc)
          .join(','),
      );
    }
    for (const m of members) {
      rows.push(
        ['Member Net', '', m.displayName, m.role, m.netFormatted, `Paid ${m.paidFormatted} | Share ${m.consumedFormatted}`]
          .map(esc)
          .join(','),
      );
    }
    for (const t of settlement.transfers) {
      rows.push(
        ['Settlement Transfer', '', t.fromName, t.toName, t.formatted, 'Minimum simplified transfer']
          .map(esc)
          .join(','),
      );
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = workspace.trip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tripsplit';
    a.href = url;
    a.download = `${slug}-settlement.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify?.('success', 'Exported trip ledger & settlement CSV!');
  }

  // Build SVG Donut segments
  const nonZeroCategories = analytics.categoryBreakdown.filter((c) => c.amountMinor > 0);
  const donutRadius = 56;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let cumulativeOffset = 0;

  // Paid vs Consumed max scale
  const maxMemberAmount = Math.max(
    1,
    ...members.map((m) => Math.max(m.paidMinor, m.consumedMinor)),
  );

  // Day-wise chart scale
  const maxDayMinor = Math.max(1, ...analytics.dayWiseTrend.map((d) => d.amountMinor));

  const awaitingSettlementConfirmations = (workspace.settlementPayments ?? []).filter(
    (p) => p.status === 'marked_paid',
  );
  const completedSettlementHistory = (workspace.settlementPayments ?? []).filter(
    (p) => p.status === 'confirmed_received',
  );

  return (
    <div className="stack" style={{ gap: 18 }}>
      {/* Current Financial Position Card for Every Trip Member */}
      {focusedMember && (
        <section className="card">
          <div className="between" style={{ marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
            <div className="row" style={{ gap: 8 }}>
              <Wallet size={19} color="var(--primary)" />
              <div>
                <h2 style={{ margin: 0, fontSize: '1.14rem' }}>
                  Current Financial Position — {focusedMember.displayName}
                </h2>
                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--primary)', marginTop: 2 }}>
                  {describeMemberStatusSentence(focusedMember, workspace.currentUser.userId)}
                </div>
              </div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <label htmlFor="fin-member-select" className="muted" style={{ fontSize: '0.8rem' }}>
                View Member:
              </label>
              <select
                id="fin-member-select"
                className="select"
                style={{ width: 'auto', minWidth: 165, padding: '6px 10px' }}
                value={focusedMember.userId}
                onChange={(e) => setSelectedUserId(e.target.value)}
              >
                {members.map((m) => (
                  <option key={m.id} value={m.userId}>
                    {m.displayName} {m.userId === workspace.currentUser.userId ? '(You)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-3" style={{ gap: 10 }}>
            <div className="card-subtle">
              <div className="muted" style={{ fontSize: '0.78rem' }}>Total Group Expenditure</div>
              <div className="mono" style={{ fontSize: '1.22rem', fontWeight: 800, marginTop: 3 }}>
                {analytics.totalSpendFormatted}
              </div>
              <div className="soft" style={{ fontSize: '0.74rem' }}>
                Avg {analytics.averagePerMemberFormatted} / active member
              </div>
            </div>

            <div className="card-subtle">
              <div className="muted" style={{ fontSize: '0.78rem' }}>Total Paid by Member</div>
              <div className="mono" style={{ fontSize: '1.22rem', fontWeight: 800, marginTop: 3, color: 'var(--accent)' }}>
                {focusedMember.paidFormatted}
              </div>
              <div className="soft" style={{ fontSize: '0.74rem' }}>Out-of-pocket contributions</div>
            </div>

            <div className="card-subtle">
              <div className="muted" style={{ fontSize: '0.78rem' }}>Actual Share Consumed</div>
              <div className="mono" style={{ fontSize: '1.22rem', fontWeight: 800, marginTop: 3 }}>
                {focusedMember.consumedFormatted}
              </div>
              <div className="soft" style={{ fontSize: '0.74rem' }}>Fair split across joined expenses</div>
            </div>

            <div className="card-subtle">
              <div className="muted" style={{ fontSize: '0.78rem' }}>Net Balance</div>
              <div
                className="mono"
                style={{
                  fontSize: '1.22rem',
                  fontWeight: 800,
                  marginTop: 3,
                  color:
                    focusedMember.netMinor > 0
                      ? '#0f766e'
                      : focusedMember.netMinor < 0
                        ? '#be123c'
                        : 'var(--text)',
                }}
              >
                {focusedMember.netMinor > 0 ? '+' : ''}
                {focusedMember.netFormatted}
              </div>
              <div className="soft" style={{ fontSize: '0.74rem' }}>
                {focusedMember.netMinor > 0
                  ? 'Creditor (receives back)'
                  : focusedMember.netMinor < 0
                    ? 'Debtor (owes balance)'
                    : 'All square'}
              </div>
            </div>

            <div className="card-subtle">
              <div className="muted" style={{ fontSize: '0.78rem' }}>Amount Owed to Others</div>
              <div className="mono" style={{ fontSize: '1.22rem', fontWeight: 800, marginTop: 3, color: '#be123c' }}>
                {focusedMember.owedToOthersFormatted}
              </div>
              <div className="soft" style={{ fontSize: '0.74rem' }}>Pending outgoing transfers</div>
            </div>

            <div className="card-subtle">
              <div className="muted" style={{ fontSize: '0.78rem' }}>Amount Others Owe Them</div>
              <div className="mono" style={{ fontSize: '1.22rem', fontWeight: 800, marginTop: 3, color: '#0f766e' }}>
                {focusedMember.owedByOthersFormatted}
              </div>
              <div className="soft" style={{ fontSize: '0.74rem' }}>Pending incoming transfers</div>
            </div>
          </div>
        </section>
      )}

      {/* Trip Status & Close Trip Banner */}
      <div
        className="card"
        style={{
          background: isClosed ? 'var(--banner-closed-bg)' : 'var(--banner-open-bg)',
          borderColor: isClosed ? 'var(--accent-border)' : 'var(--warning-border)',
        }}
      >
        <div className="between" style={{ gap: 14 }}>
          <div className="stack" style={{ gap: 4 }}>
            <div className="row" style={{ gap: 8 }}>
              {isClosed ? (
                <ShieldCheck size={20} color="#0f766e" />
              ) : (
                <Lock size={20} color="#b45309" />
              )}
              <h2 style={{ margin: 0, fontSize: '1.14rem' }}>
                {isClosed
                  ? 'Trip Closed — Finalized End-of-Trip Analysis & Settlement'
                  : 'Automated Settlement Engine (Deterministic & Real-Time)'}
              </h2>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
              {isClosed
                ? 'This trip is locked. No further route, member, or expense edits are allowed.'
                : 'Mark settlement transfers completed as members pay each other, or close the trip to lock all expenses.'}
            </p>
          </div>

          <div className="row">
            {!isClosed && isAdmin && !confirmClose && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setConfirmClose(true)}
              >
                <Lock size={15} /> Close Trip
              </button>
            )}

            {!isClosed && !isAdmin && (
              <span className="badge badge-member">Only Trip Admin can close the trip</span>
            )}
          </div>
        </div>

        {confirmClose && !isClosed && (
          <div className="alert alert-warn between" style={{ marginTop: 14 }}>
            <span>
              Confirm closing <strong>{workspace.trip.name}</strong>? Once closed, expenses,
              stops, and member statuses become read-only.
            </span>
            <div className="row">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setConfirmClose(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={closing}
                onClick={handleCloseTrip}
              >
                {closing ? 'Closing...' : 'Yes, Finalize & Close Trip'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Minimal Settlement Plan + Step 7-8 Interactive Mark Completed & Confirm */}
      <section className="card">
        <div className="between" style={{ marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem' }}>
              Minimal Settlement Plan (&ldquo;Who Pays Whom&rdquo;)
            </h3>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.82rem' }}>
              1. Sum contributions · 2. Sum shares · 3. Compute net balances · 4. Match debtors &amp; creditors in at most{' '}
              {Math.max(0, members.length - 1)} minimum transfers · 5. Mark completed &amp; recalculate.
            </p>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={copySettlementSummary}>
              {copied ? <CheckCircle2 size={14} color="#0f766e" /> : <Copy size={14} />}
              {copied ? 'Copied!' : 'Copy WhatsApp'}
            </button>
            <button type="button" className="btn btn-sm" onClick={exportSettlementCsv}>
              <Download size={14} /> Export CSV
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => typeof window !== 'undefined' && window.print()}
            >
              <Printer size={14} /> Print / PDF
            </button>
          </div>
        </div>

        {settlement.transfers.length === 0 ? (
          <div className="alert alert-success">
            <CheckCircle2 size={17} />
            <span>Every member is already settled — zero transfers needed.</span>
          </div>
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            {settlement.transfers.map((t, idx) => {
              const pendingForTransfer = awaitingSettlementConfirmations.find(
                (p) => p.fromUserId === t.fromUserId && p.toUserId === t.toUserId,
              );
              const isDebtorOrAdmin =
                workspace.currentUser.userId === t.fromUserId || isAdmin;
              const isCreditorOrAdmin =
                workspace.currentUser.userId === t.toUserId || isAdmin;

              return (
                <div
                  key={`${t.fromUserId}-${t.toUserId}-${idx}`}
                  className="card-subtle between"
                  style={{ gap: 10, flexWrap: 'wrap' }}
                >
                  <div className="stack" style={{ gap: 2 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <span className="badge badge-closed">{t.fromName}</span>
                      <ArrowRight size={15} color="var(--text-soft)" />
                      <span className="badge badge-open">{t.toName}</span>
                      <strong className="mono" style={{ fontSize: '1.05rem', marginLeft: 4 }}>
                        {t.formatted}
                      </strong>
                    </div>
                    <div className="muted" style={{ fontSize: '0.82rem' }}>
                      {t.fromUserId === workspace.currentUser.userId
                        ? `You owe ${t.toName} ${t.formatted}.`
                        : t.toUserId === workspace.currentUser.userId
                          ? `${t.fromName} owes you ${t.formatted}.`
                          : `${t.fromName} owes ${t.toName} ${t.formatted}.`}
                    </div>
                  </div>

                  {!isClosed && (
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      {pendingForTransfer ? (
                        isCreditorOrAdmin ? (
                          <>
                            <span className="badge badge-open">
                              Marked paid — confirm receipt:
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={busyKey === `conf-${pendingForTransfer.id}`}
                              onClick={() =>
                                void handleSettlementAction(
                                  `conf-${pendingForTransfer.id}`,
                                  {
                                    action: 'confirm_received',
                                    paymentId: pendingForTransfer.id,
                                  },
                                  `Confirmed ${pendingForTransfer.amountFormatted} received! Balances updated.`,
                                )
                              }
                            >
                              <Check size={14} /> Confirm Received
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busyKey === `rej-${pendingForTransfer.id}`}
                              onClick={() =>
                                void handleSettlementAction(
                                  `rej-${pendingForTransfer.id}`,
                                  {
                                    action: 'reject_payment',
                                    paymentId: pendingForTransfer.id,
                                  },
                                  'Returned transfer as unconfirmed.',
                                )
                              }
                            >
                              <X size={14} />
                            </button>
                          </>
                        ) : (
                          <span className="badge">
                            Awaiting {t.toName} confirmation...
                          </span>
                        )
                      ) : (
                        <>
                          {isDebtorOrAdmin && (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setUpiModalTransfer(t)}
                              >
                                <QrCode size={14} /> Pay via UPI / QR
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={busyKey === `pay-${t.fromUserId}-${t.toUserId}`}
                                onClick={() =>
                                  void handleSettlementAction(
                                    `pay-${t.fromUserId}-${t.toUserId}`,
                                    {
                                      action: 'mark_paid',
                                      fromUserId: t.fromUserId,
                                      toUserId: t.toUserId,
                                      amountMinor: t.amountMinor,
                                    },
                                    `Marked ${t.formatted} to ${t.toName} as paid! Notification sent.`,
                                  )
                                }
                              >
                                <CheckCircle2 size={14} /> Mark Completed
                              </button>
                            </>
                          )}
                          {isCreditorOrAdmin && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busyKey === `req-${t.fromUserId}-${t.toUserId}`}
                              onClick={() =>
                                void handleSettlementAction(
                                  `req-${t.fromUserId}-${t.toUserId}`,
                                  {
                                    action: 'request_payment',
                                    fromUserId: t.fromUserId,
                                    toUserId: t.toUserId,
                                    amountMinor: t.amountMinor,
                                  },
                                  `Payment reminder sent to ${t.fromName}.`,
                                )
                              }
                            >
                              <BellRing size={13} /> Request Payment
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {completedSettlementHistory.length > 0 && (
          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
            <strong style={{ fontSize: '0.84rem', display: 'block', marginBottom: 6 }}>
              Completed Settlement Transfers ({completedSettlementHistory.length})
            </strong>
            <div className="stack" style={{ gap: 6 }}>
              {completedSettlementHistory.map((sp) => (
                <div key={sp.id} className="row" style={{ gap: 8, fontSize: '0.82rem' }}>
                  <CheckCircle2 size={14} color="#0f766e" />
                  <span>
                    <strong>{sp.fromName}</strong> paid <strong>{sp.toName}</strong>{' '}
                    <span className="mono">{sp.amountFormatted}</span>
                  </span>
                  <span className="soft">
                    ({new Date(sp.confirmedAt ?? sp.markedPaidAt).toLocaleDateString()})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Always-Visible Category-Wise, Day-Wise & Individual Comparison */}
      <>
          {/* Summary KPIs */}
          <div className="grid-4">
            <div className="card">
              <div className="muted" style={{ fontSize: '0.82rem' }}>
                Total Group Spend
              </div>
              <div className="mono" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4 }}>
                {analytics.totalSpendFormatted}
              </div>
            </div>
            <div className="card">
              <div className="muted" style={{ fontSize: '0.82rem' }}>
                Average Per Active Member
              </div>
              <div className="mono" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4 }}>
                {analytics.averagePerMemberFormatted}
              </div>
            </div>
            <div className="card">
              <div className="muted" style={{ fontSize: '0.82rem' }}>
                Logged Expenses
              </div>
              <div className="mono" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4 }}>
                {analytics.expenseCount}
              </div>
            </div>
            <div className="card">
              <div className="muted" style={{ fontSize: '0.82rem' }}>
                Minimal Transfers
              </div>
              <div className="mono" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4 }}>
                {settlement.transfers.length}
              </div>
            </div>
          </div>

          <div className="grid-2">
            {/* Category Breakdown Chart */}
            <section className="card">
              <h3 style={{ margin: '0 0 14px 0', fontSize: '1.05rem' }}>
                Category Breakdown
              </h3>

              {nonZeroCategories.length === 0 ? (
                <p className="muted">No expenses to chart yet.</p>
              ) : (
                <div className="row" style={{ gap: 20, alignItems: 'center' }}>
                  <svg
                    width="148"
                    height="148"
                    viewBox="0 0 148 148"
                    aria-label="Category breakdown donut chart"
                    style={{ flexShrink: 0 }}
                  >
                    <circle
                      cx="74"
                      cy="74"
                      r={donutRadius}
                      fill="none"
                      stroke="var(--border)"
                      strokeWidth="22"
                    />
                    {nonZeroCategories.map((item) => {
                      const sliceLength =
                        (item.amountMinor / Math.max(1, analytics.totalSpendMinor)) *
                        donutCircumference;
                      const dashArray = `${sliceLength} ${donutCircumference - sliceLength}`;
                      const dashOffset = -cumulativeOffset;
                      cumulativeOffset += sliceLength;
                      return (
                        <circle
                          key={item.category}
                          cx="74"
                          cy="74"
                          r={donutRadius}
                          fill="none"
                          stroke={CATEGORY_COLORS[item.category]}
                          strokeWidth="22"
                          strokeDasharray={dashArray}
                          strokeDashoffset={dashOffset}
                          transform="rotate(-90 74 74)"
                        />
                      );
                    })}
                    <text
                      x="74"
                      y="70"
                      textAnchor="middle"
                      fontSize="11"
                      fill="var(--text-muted)"
                      fontWeight="600"
                    >
                      Categories
                    </text>
                    <text
                      x="74"
                      y="88"
                      textAnchor="middle"
                      fontSize="15"
                      fill="var(--text)"
                      fontWeight="700"
                    >
                      {nonZeroCategories.length}
                    </text>
                  </svg>

                  <div className="stack" style={{ flex: 1, minWidth: 190, gap: 8 }}>
                    {nonZeroCategories.map((item) => (
                      <div key={item.category} className="stack" style={{ gap: 3 }}>
                        <div className="between" style={{ fontSize: '0.84rem' }}>
                          <span className="row" style={{ gap: 6 }}>
                            <span
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: 3,
                                background: CATEGORY_COLORS[item.category],
                              }}
                            />
                            <strong>{CATEGORY_NAMES[item.category]}</strong>
                          </span>
                          <span className="mono">
                            {item.formatted} ({item.percentage}%)
                          </span>
                        </div>
                        <div
                          style={{
                            height: 6,
                            borderRadius: 99,
                            background: 'var(--border)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${item.percentage}%`,
                              height: '100%',
                              background: CATEGORY_COLORS[item.category],
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Day-Wise Spending Trend Chart */}
            <section className="card">
              <h3 style={{ margin: '0 0 14px 0', fontSize: '1.05rem' }}>
                Day-Wise Spending Trend
              </h3>
              {analytics.dayWiseTrend.length === 0 ? (
                <p className="muted">No daily spending data yet.</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <svg
                    viewBox={`0 0 ${Math.max(340, analytics.dayWiseTrend.length * 76)} 190`}
                    style={{ width: '100%', minWidth: 300, height: 190 }}
                    aria-label="Day-wise spending trend bar chart"
                  >
                    {[0.25, 0.5, 0.75, 1].map((ratio) => {
                      const y = 148 - ratio * 116;
                      return (
                        <line
                          key={ratio}
                          x1="10"
                          y1={y}
                          x2={Math.max(330, analytics.dayWiseTrend.length * 76 - 10)}
                          y2={y}
                          stroke="var(--border)"
                          strokeDasharray="3 3"
                        />
                      );
                    })}
                    {analytics.dayWiseTrend.map((d, idx) => {
                      const barHeight = Math.max(
                        6,
                        Math.round((d.amountMinor / maxDayMinor) * 116),
                      );
                      const x = 22 + idx * 72;
                      const y = 148 - barHeight;
                      return (
                        <g key={d.date}>
                          <rect
                            x={x}
                            y={y}
                            width="40"
                            height={barHeight}
                            rx="6"
                            fill="var(--primary)"
                          />
                          <text
                            x={x + 20}
                            y={y - 6}
                            textAnchor="middle"
                            fontSize="10"
                            fill="var(--text)"
                            fontWeight="600"
                          >
                            {d.formatted.replace(/^[A-Z]{3}\s/, '')}
                          </text>
                          <text
                            x={x + 20}
                            y="168"
                            textAnchor="middle"
                            fontSize="10"
                            fill="var(--text-muted)"
                          >
                            {d.date.slice(5)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </section>
          </div>

          {/* Paid vs. Consumed Comparison */}
          <section className="card">
            <div className="between" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
                Paid vs. Consumed Comparison (Per Person)
              </h3>
              <div className="row" style={{ fontSize: '0.8rem' }}>
                <span className="row" style={{ gap: 5 }}>
                  <span
                    style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--accent)' }}
                  />
                  Paid
                </span>
                <span className="row" style={{ gap: 5 }}>
                  <span
                    style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--primary)' }}
                  />
                  Consumed Share
                </span>
              </div>
            </div>

            <div className="stack" style={{ gap: 14 }}>
              {members.map((m) => {
                const paidPct = Math.round((m.paidMinor / maxMemberAmount) * 100);
                const consumedPct = Math.round((m.consumedMinor / maxMemberAmount) * 100);
                return (
                  <div key={m.id} className="card-subtle stack" style={{ gap: 6 }}>
                    <div className="between">
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{m.displayName}</strong>
                        <span
                          className={`badge ${m.role === 'admin' ? 'badge-admin' : 'badge-member'}`}
                        >
                          {m.role}
                        </span>
                      </div>
                      <span
                        className="mono"
                        style={{
                          fontWeight: 700,
                          color:
                            m.netMinor > 0
                              ? '#0f766e'
                              : m.netMinor < 0
                                ? '#be123c'
                                : 'var(--text)',
                        }}
                      >
                        Net: {m.netMinor > 0 ? '+' : ''}
                        {m.netFormatted}
                      </span>
                    </div>

                    <div className="stack" style={{ gap: 4 }}>
                      <div className="between" style={{ fontSize: '0.8rem' }}>
                        <span className="muted">Paid</span>
                        <span className="mono">{m.paidFormatted}</span>
                      </div>
                      <div
                        style={{
                          height: 8,
                          borderRadius: 99,
                          background: 'var(--border)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${paidPct}%`,
                            height: '100%',
                            background: 'var(--accent)',
                          }}
                        />
                      </div>

                      <div className="between" style={{ fontSize: '0.8rem', marginTop: 2 }}>
                        <span className="muted">Consumed Share</span>
                        <span className="mono">{m.consumedFormatted}</span>
                      </div>
                      <div
                        style={{
                          height: 8,
                          borderRadius: 99,
                          background: 'var(--border)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${consumedPct}%`,
                            height: '100%',
                            background: 'var(--primary)',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
      </>
      <UpiQrModal
        open={Boolean(upiModalTransfer)}
        tripName={workspace.trip.name}
        payerName={upiModalTransfer?.fromName ?? ''}
        recipientName={upiModalTransfer?.toName ?? ''}
        recipientUpiId={
          upiModalTransfer
            ? memberByUserId.get(upiModalTransfer.toUserId)?.upiId ?? null
            : null
        }
        amountMajor={
          upiModalTransfer
            ? upiModalTransfer.amountMinor / Math.pow(10, workspace.decimals)
            : 0
        }
        amountFormatted={upiModalTransfer?.formatted ?? ''}
        currency={workspace.trip.baseCurrency}
        busy={
          upiModalTransfer
            ? busyKey === `pay-${upiModalTransfer.fromUserId}-${upiModalTransfer.toUserId}`
            : false
        }
        onMarkCompleted={() => {
          if (!upiModalTransfer) return;
          void handleSettlementAction(
            `pay-${upiModalTransfer.fromUserId}-${upiModalTransfer.toUserId}`,
            {
              action: 'mark_paid',
              fromUserId: upiModalTransfer.fromUserId,
              toUserId: upiModalTransfer.toUserId,
              amountMinor: upiModalTransfer.amountMinor,
            },
            `Marked ${upiModalTransfer.formatted} to ${upiModalTransfer.toName} as paid! Notification sent.`,
          );
        }}
        onClose={() => setUpiModalTransfer(null)}
      />
    </div>
  );
}
