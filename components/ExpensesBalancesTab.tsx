'use client';

import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  Filter,
  History,
  MapPin,
  Paperclip,
  Plus,
  Receipt,
  Repeat,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type SplitMode,
} from '../src/domain/types';
import { formatMinor, parseMoneyToMinor } from '../src/domain/money';
import { compressImageToDataUrl } from './image-compress';
import { formatLoggedDateTime, toDatetimeLocal } from './travel-photos';
import type {
  WorkspaceDTO,
  WorkspaceExpense,
  WorkspaceExpenseShareConfirmation,
  WorkspaceMember,
} from './types';

interface ExpensesBalancesTabProps {
  workspace: WorkspaceDTO;
  onWorkspaceUpdate: (next: WorkspaceDTO) => void;
  onError: (message: string | null) => void;
  onNotify?: (kind: 'error' | 'success', text: string) => void;
}

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  stay: 'Stay',
  food: 'Food',
  transport: 'Transport',
  activities: 'Activities',
  shopping: 'Shopping',
  other: 'Other',
};

function tripDayNumber(startDateIso: string, iso: string): number {
  const start = new Date(`${startDateIso}T00:00:00+05:30`).getTime();
  const target = new Date(iso).getTime();
  if (Number.isNaN(start) || Number.isNaN(target)) return 1;
  return Math.max(1, Math.floor((target - start) / 86_400_000) + 1);
}

function memberEligibilityReason(member: WorkspaceMember, occurredIso: string): string | null {
  const at = new Date(occurredIso);
  if (Number.isNaN(at.getTime())) return null;
  if (at.getTime() < new Date(member.joinedAt).getTime()) {
    return 'Joined after expense date';
  }
  if (member.leftAt && at.getTime() >= new Date(member.leftAt).getTime()) {
    return 'Left before expense date';
  }
  return null;
}

export default function ExpensesBalancesTab({
  workspace,
  onWorkspaceUpdate,
  onError,
  onNotify,
}: ExpensesBalancesTabProps) {
  const isClosed = workspace.trip.status === 'closed';
  const isAdmin = workspace.currentUser.role === 'admin';
  const currency = workspace.trip.baseCurrency;
  const decimals = workspace.decimals;
  const factor = Math.pow(10, decimals);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<WorkspaceExpense | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingShareKeys, setPendingShareKeys] = useState<Record<string, boolean>>({});
  const shareReqSeqRef = useRef(0);
  const [modalError, setModalError] = useState<string | null>(null);

  // Audit log & receipt preview modals
  const [auditExpenseId, setAuditExpenseId] = useState<string | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);

  // View toggle: Day-Wise Breakup vs Flat Feed + Filters
  const [viewMode, setViewMode] = useState<'daywise' | 'flat'>('daywise');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Quick-add / edit modal form state
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [occurredAt, setOccurredAt] = useState(`${workspace.trip.startDate}T12:00`);
  const [paidBy, setPaidBy] = useState(workspace.currentUser.userId);
  const [multiPayer, setMultiPayer] = useState(false);
  const [contribInputs, setContribInputs] = useState<Record<string, string>>({});
  const [splitMode, setSplitMode] = useState<SplitMode>('equal');
  const [participantIds, setParticipantIds] = useState<string[]>(
    workspace.members.map((m) => m.userId),
  );
  const [overrideUserIds, setOverrideUserIds] = useState<string[]>([]);
  const [exactInputs, setExactInputs] = useState<Record<string, string>>({});
  const [description, setDescription] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [billPasteText, setBillPasteText] = useState('');
  const [stopId, setStopId] = useState('');
  const [isRecurringOrFixed, setIsRecurringOrFixed] = useState(false);

  function parseSmartBillText(rawText: string) {
    const text = rawText.trim();
    if (!text) return;
    const amtMatch = /(?:₹|rs\.?|inr|\$|€|£)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i.exec(text);
    if (amtMatch) {
      setAmount(amtMatch[1].replace(/,/g, ''));
    }
    const lower = text.toLowerCase();
    if (/\b(hotel|resort|haveli|hostel|stay|room|airbnb|oyo)\b/.test(lower)) setCategory('stay');
    else if (/\b(cab|uber|ola|rapido|auto|train|irctc|bus|redbus|indigo|flight|fuel|petrol|toll)\b/.test(lower)) setCategory('transport');
    else if (/\b(dinner|lunch|breakfast|chai|cafe|swiggy|zomato|food|thali|restaurant|meal)\b/.test(lower)) setCategory('food');
    else if (/\b(ticket|fort|museum|boat|safari|park|entry|palace)\b/.test(lower)) setCategory('activities');
    else if (/\b(shop|market|bazaar|souvenir|mall)\b/.test(lower)) setCategory('shopping');

    const cleanedTitle = text
      .replace(/(?:paid|sent|debited|spent|upi|via|rs\.?|inr|₹|\$|€|£|\d+(?:,\d{3})*(?:\.\d{1,2})?)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 65);
    if (cleanedTitle.length >= 3) {
      setTitle(cleanedTitle.replace(/^(at|for|to|on)\s+/i, ''));
    }
  }

  function suggestEligibleForDate(isoDateTime: string): string[] {
    return workspace.members
      .filter((m) => !memberEligibilityReason(m, isoDateTime))
      .map((m) => m.userId);
  }

  function openAddModal() {
    setEditingExpense(null);
    setModalError(null);
    setTitle('');
    setAmount('');
    setCategory('food');
    const defaultDate = `${workspace.trip.startDate}T12:00`;
    setOccurredAt(defaultDate);
    setPaidBy(workspace.currentUser.userId);
    setMultiPayer(false);
    setContribInputs(Object.fromEntries(workspace.members.map((m) => [m.userId, '0'])));
    setSplitMode('equal');
    setParticipantIds(suggestEligibleForDate(defaultDate));
    setOverrideUserIds([]);
    setExactInputs(Object.fromEntries(workspace.members.map((m) => [m.userId, '0'])));
    setDescription('');
    setReceiptUrl('');
    setBillPasteText('');
    setStopId(workspace.stops[0]?.id ?? '');
    setIsRecurringOrFixed(false);
    setModalOpen(true);
  }

  function openEditModal(exp: WorkspaceExpense) {
    setEditingExpense(exp);
    setModalError(null);
    setTitle(exp.title);
    setAmount(String(exp.amountMinor / factor));
    setCategory(exp.category);
    setOccurredAt(toDatetimeLocal(exp.occurredAt));
    setPaidBy(exp.paidBy);
    const hasMulti = Boolean(exp.contributions && Object.keys(exp.contributions).length > 1);
    setMultiPayer(hasMulti);
    setContribInputs(
      Object.fromEntries(
        workspace.members.map((m) => [
          m.userId,
          exp.contributions?.[m.userId] !== undefined
            ? String(exp.contributions[m.userId] / factor)
            : m.userId === exp.paidBy && !hasMulti
              ? String(exp.amountMinor / factor)
              : '0',
        ]),
      ),
    );
    setSplitMode(exp.splitMode);
    setParticipantIds(exp.participantIds);
    setOverrideUserIds(exp.overrideUserIds);
    setExactInputs(
      Object.fromEntries(
        workspace.members.map((m) => [
          m.userId,
          exp.exactShares?.[m.userId] !== undefined
            ? String(exp.exactShares[m.userId] / factor)
            : '0',
        ]),
      ),
    );
    setDescription(exp.description ?? '');
    setReceiptUrl(exp.receiptUrl ?? '');
    setStopId(exp.stopId ?? '');
    setIsRecurringOrFixed(Boolean(exp.isRecurringOrFixed));
    setModalOpen(true);
  }

  async function handleReceiptUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, 260_000, 1280);
      setReceiptUrl(compressed);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Receipt image compression failed.',
      );
    }
  }

  const exactDiffText = useMemo(() => {
    if (splitMode !== 'exact') return null;
    try {
      const total = parseMoneyToMinor(amount || '0', decimals);
      let allocated = 0;
      for (const uid of participantIds) {
        allocated += parseMoneyToMinor(exactInputs[uid] || '0', decimals);
      }
      const diff = total - allocated;
      if (diff === 0) {
        return { ok: true, text: 'Exact shares match total.' };
      }
      return {
        ok: false,
        text: `Remaining to allocate: ${formatMinor(diff, currency, decimals)}`,
      };
    } catch {
      return { ok: false, text: `Enter valid amounts (up to ${decimals} decimal places).` };
    }
  }, [splitMode, amount, decimals, exactInputs, participantIds, currency]);

  const contribDiffText = useMemo(() => {
    if (!multiPayer) return null;
    try {
      const total = parseMoneyToMinor(amount || '0', decimals);
      let paidSum = 0;
      for (const m of workspace.members) {
        paidSum += parseMoneyToMinor(contribInputs[m.userId] || '0', decimals);
      }
      const diff = total - paidSum;
      if (diff === 0) {
        return { ok: true, text: 'Multi-payer contributions match total.' };
      }
      return {
        ok: false,
        text: `Contributions remaining: ${formatMinor(diff, currency, decimals)}`,
      };
    } catch {
      return { ok: false, text: 'Enter valid contribution amounts.' };
    }
  }, [multiPayer, amount, decimals, contribInputs, workspace.members, currency]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workspace.expenses.filter((exp) => {
      if (categoryFilter !== 'all' && exp.category !== categoryFilter) return false;
      if (
        q &&
        !exp.title.toLowerCase().includes(q) &&
        !exp.paidByName.toLowerCase().includes(q) &&
        !(exp.stopName ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [workspace.expenses, categoryFilter, searchQuery]);

  const expenseById = useMemo(
    () => new Map(filteredExpenses.map((e) => [e.id, e] as const)),
    [filteredExpenses],
  );

  function toggleParticipant(userId: string) {
    setParticipantIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
    if (participantIds.includes(userId)) {
      setOverrideUserIds((prev) => prev.filter((id) => id !== userId));
    }
  }

  function toggleOverride(userId: string) {
    setOverrideUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }

  async function refreshLatestOnConflict(conflictMessage: string) {
    onError(conflictMessage);
    const fresh = await fetch(`/api/trips/${workspace.trip.id}`);
    if (fresh.ok) {
      const dto = (await fresh.json()) as WorkspaceDTO;
      onWorkspaceUpdate(dto);
    }
  }

  async function handleSubmitExpense(e: React.FormEvent) {
    e.preventDefault();
    setModalError(null);
    onError(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        title,
        amount,
        category,
        occurredAt: new Date(occurredAt).toISOString(),
        paidBy,
        splitMode,
        participantIds,
        overrideUserIds,
        description: description.trim() || null,
        receiptUrl: receiptUrl.trim() || null,
        stopId: stopId || null,
        isRecurringOrFixed,
      };
      if (splitMode === 'exact') {
        payload.exactShares = Object.fromEntries(
          participantIds.map((uid) => [uid, exactInputs[uid] || '0']),
        );
      }
      if (multiPayer) {
        payload.contributions = Object.fromEntries(
          workspace.members.map((m) => [m.userId, contribInputs[m.userId] || '0']),
        );
      } else if (editingExpense) {
        payload.contributions = null;
      }
      if (editingExpense) {
        payload.expectedVersion = editingExpense.version;
      }

      const url = editingExpense
        ? `/api/trips/${workspace.trip.id}/expenses/${editingExpense.id}`
        : `/api/trips/${workspace.trip.id}/expenses`;
      const res = await fetch(url, {
        method: editingExpense ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as WorkspaceDTO & {
        error?: string;
        pendingApproval?: boolean;
      };
      if (res.status === 409) {
        setModalOpen(false);
        await refreshLatestOnConflict(data.error || 'Concurrent edit conflict detected.');
        return;
      }
      if (!res.ok) {
        setModalError(data.error || 'Could not save expense');
        return;
      }
      onWorkspaceUpdate(data);
      setModalOpen(false);
      if (data.pendingApproval) {
        onNotify?.('success', 'Edit submitted for Admin Approval!');
      } else {
        onNotify?.('success', editingExpense ? 'Expense updated!' : 'Expense recorded!');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteExpense(exp: WorkspaceExpense) {
    onError(null);
    setDeletingId(exp.id);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/expenses/${exp.id}?expectedVersion=${exp.version}`,
        { method: 'DELETE' },
      );
      const data = (await res.json()) as WorkspaceDTO & {
        error?: string;
        pendingApproval?: boolean;
      };
      if (res.status === 409) {
        await refreshLatestOnConflict(data.error || 'Conflict detected while deleting.');
        return;
      }
      if (!res.ok) {
        onError(data.error || 'Could not delete expense');
        return;
      }
      onWorkspaceUpdate(data);
      if (data.pendingApproval) {
        onNotify?.('success', 'Deletion submitted for Admin Approval.');
      }
    } finally {
      setDeletingId(null);
    }
  }

  async function handleShareStatusAction(
    exp: WorkspaceExpense,
    share: WorkspaceExpenseShareConfirmation,
    action: 'mark_paid' | 'confirm_received' | 'reject_payment',
  ) {
    const key = `${exp.id}:${share.debtorUserId}`;
    if (pendingShareKeys[key]) return;
    setPendingShareKeys((prev) => ({ ...prev, [key]: true }));
    onError(null);

    const prevWorkspace = workspace;
    const reqSeq = ++shareReqSeqRef.current;
    const nowIso = new Date().toISOString();
    const nextStatus: WorkspaceExpenseShareConfirmation['status'] =
      action === 'mark_paid'
        ? 'marked_paid'
        : action === 'confirm_received'
          ? 'confirmed_received'
          : 'unpaid';

    const optimisticExpenses = workspace.expenses.map((e) => {
      if (e.id !== exp.id) return e;
      const nextConfirmations = e.shareConfirmations.map((s) =>
        s.debtorUserId === share.debtorUserId
          ? {
              ...s,
              status: nextStatus,
              markedPaidAt:
                nextStatus === 'unpaid' ? null : (s.markedPaidAt ?? nowIso),
              confirmedAt: nextStatus === 'confirmed_received' ? nowIso : null,
            }
          : s,
      );
      return {
        ...e,
        version: e.version + 1,
        shareConfirmations: nextConfirmations,
        isDone:
          nextConfirmations.length > 0 &&
          nextConfirmations.every((s) => s.status === 'confirmed_received'),
      };
    });

    const optimisticExp = optimisticExpenses.find((e) => e.id === exp.id);
    onWorkspaceUpdate({ ...workspace, expenses: optimisticExpenses });

    if (action === 'mark_paid') {
      onNotify?.(
        'success',
        `Marked ${share.amountFormatted} Paid! ${share.recipientName} will be notified to confirm.`,
      );
    } else if (action === 'confirm_received') {
      onNotify?.(
        'success',
        optimisticExp?.isDone
          ? `Confirmed received! "${exp.title}" is now marked DONE ✓`
          : `Confirmed receipt from ${share.debtorName}!`,
      );
    }

    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/expenses/${exp.id}/share-status`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            debtorUserId: share.debtorUserId,
            expectedVersion: exp.version,
          }),
        },
      );
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (res.status === 409) {
        onWorkspaceUpdate(prevWorkspace);
        await refreshLatestOnConflict(data.error || 'Share changed concurrently — reloaded.');
        return;
      }
      if (!res.ok) {
        onWorkspaceUpdate(prevWorkspace);
        onError(data.error || 'Could not update share confirmation');
        return;
      }
      if (reqSeq === shareReqSeqRef.current) {
        onWorkspaceUpdate(data);
      }
    } catch {
      onWorkspaceUpdate(prevWorkspace);
      onError('Network error while updating payment status — please try again.');
    } finally {
      setPendingShareKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  const auditLogsForSelected = useMemo(() => {
    if (!auditExpenseId) return [];
    return (workspace.expenseAuditLogs ?? []).filter((a) => a.expenseId === auditExpenseId);
  }, [auditExpenseId, workspace.expenseAuditLogs]);

  function renderExpenseCard(exp: WorkspaceExpense) {
    const canModify =
      !isClosed && (isAdmin || exp.createdBy === workspace.currentUser.userId);
    const uid = workspace.currentUser.userId;

    return (
      <div
        key={exp.id}
        className="card-surface stack"
        style={{
          gap: 8,
          borderColor: exp.isDone ? 'var(--accent-border)' : undefined,
        }}
      >
        <div className="between" style={{ alignItems: 'flex-start', gap: 10 }}>
          <div className="stack" style={{ gap: 5 }}>
            <div className="row" style={{ gap: 7 }}>
              <Receipt size={15} color={exp.isDone ? 'var(--accent)' : 'var(--primary)'} />
              <strong style={{ fontSize: '0.97rem' }}>{exp.title}</strong>
              <span className="badge badge-member">{CATEGORY_LABELS[exp.category]}</span>
              <span
                className={`badge ${
                  exp.splitMode === 'fixed_upfront'
                    ? 'badge-primary'
                    : exp.splitMode === 'exact'
                      ? 'badge-admin'
                      : 'badge-open'
                }`}
              >
                {exp.splitMode === 'fixed_upfront'
                  ? 'Fixed Upfront'
                  : exp.splitMode === 'exact'
                    ? 'Exact Amounts'
                    : 'Equal'}
              </span>
              {exp.isRecurringOrFixed && (
                <span className="badge badge-primary" style={{ gap: 4 }}>
                  <Repeat size={11} /> Fixed/Recurring
                </span>
              )}
              {exp.stopName && (
                <span className="badge badge-member" style={{ gap: 4 }}>
                  <MapPin size={11} /> {exp.stopName}
                </span>
              )}
              {exp.isDone && (
                <span className="badge badge-open" style={{ gap: 4 }}>
                  <CheckCircle2 size={11} /> Done ✓
                </span>
              )}
            </div>

            <div className="muted" style={{ fontSize: '0.81rem' }}>
              {exp.formattedContributions && exp.formattedContributions.length > 1 ? (
                <span>
                  Paid by{' '}
                  <strong>
                    {exp.formattedContributions
                      .map((c) => `${c.displayName} (${c.formatted})`)
                      .join(' + ')}
                  </strong>
                </span>
              ) : (
                <span>
                  Paid by <strong>{exp.paidByName}</strong>
                </span>
              )}{' '}
              •{' '}
              {new Date(exp.occurredAt).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              • <span className="soft">v{exp.version}</span>
            </div>

            {exp.description && (
              <div className="muted" style={{ fontSize: '0.82rem' }}>
                {exp.description}
              </div>
            )}
          </div>

          <div className="row" style={{ gap: 6 }}>
            <strong className="mono" style={{ fontSize: '1.06rem', marginRight: 4 }}>
              {exp.amountFormatted}
            </strong>
            {exp.receiptUrl && (
              <button
                type="button"
                className="btn btn-sm"
                title="View Receipt"
                onClick={() => setReceiptPreviewUrl(exp.receiptUrl ?? null)}
              >
                <Paperclip size={13} /> Receipt
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              title="View Audit History"
              onClick={() => setAuditExpenseId(exp.id)}
            >
              <History size={13} />
            </button>
            {canModify && (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  title="Edit expense"
                  onClick={() => openEditModal(exp)}
                >
                  <Edit3 size={13} />
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ color: 'var(--danger)' }}
                  disabled={deletingId === exp.id}
                  onClick={() => handleDeleteExpense(exp)}
                  title="Delete expense"
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Share Pills */}
        <div className="row" style={{ gap: 6 }}>
          {Object.entries(exp.formattedShares).map(([shareUid, info]) => (
            <span key={shareUid} className="badge badge-member">
              {info.displayName}: <strong className="mono">{info.formatted}</strong>
              {exp.overrideUserIds.includes(shareUid) && (
                <span style={{ color: 'var(--indigo)', marginLeft: 4 }}>(Admin override)</span>
              )}
            </span>
          ))}
        </div>

        {/* Two-Step Live Share Confirmation: Person X says Paid -> Person Y confirms Yes Received -> Done */}
        {exp.shareConfirmations.length > 0 && (
          <div
            className="card-subtle stack"
            style={{ gap: 6, padding: '8px 10px' }}
          >
            <strong style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Share Payment Confirmation (Paid → Yes, Received → Done)
            </strong>
            {exp.shareConfirmations.map((s) => {
              const canMarkPaid = !isClosed && (uid === s.debtorUserId || isAdmin);
              const canConfirm = !isClosed && (uid === s.recipientUserId || isAdmin);

              return (
                <div
                  key={`${exp.id}-${s.debtorUserId}`}
                  className="between"
                  style={{ gap: 8, fontSize: '0.82rem' }}
                >
                  <span>
                    <strong>{s.debtorName}</strong> → <strong>{s.recipientName}</strong>:{' '}
                    <strong className="mono">{s.amountFormatted}</strong>
                  </span>

                  <div className="row" style={{ gap: 6 }}>
                    {s.status === 'confirmed_received' ? (
                      <span className="badge badge-open" style={{ gap: 4 }}>
                        <CheckCircle2 size={11} /> Received ✓
                      </span>
                    ) : s.status === 'marked_paid' ? (
                      <>
                        <span className="badge badge-primary" style={{ gap: 4 }}>
                          <Clock size={11} /> Marked Paid (awaiting {s.recipientName})
                        </span>
                        {canConfirm && (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm btn-accent"
                              disabled={Boolean(pendingShareKeys[`${exp.id}:${s.debtorUserId}`])}
                              onClick={() =>
                                handleShareStatusAction(exp, s, 'confirm_received')
                              }
                            >
                              Yes, Received ✓
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={Boolean(pendingShareKeys[`${exp.id}:${s.debtorUserId}`])}
                              onClick={() =>
                                handleShareStatusAction(exp, s, 'reject_payment')
                              }
                            >
                              Not Yet
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="badge badge-closed">Unpaid</span>
                        {canMarkPaid && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={Boolean(pendingShareKeys[`${exp.id}:${s.debtorUserId}`])}
                            onClick={() => handleShareStatusAction(exp, s, 'mark_paid')}
                          >
                            Mark as Paid
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {exp.excluded.length > 0 && (
          <div className="alert alert-warn" style={{ padding: '7px 10px' }}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: '0.79rem' }}>
              <strong>Auto-excluded:</strong>{' '}
              {exp.excluded
                .map(
                  (ex) =>
                    `${ex.displayName} (${
                      ex.reason === 'joined_after_expense'
                        ? 'joined after expense'
                        : ex.reason === 'left_before_expense'
                          ? 'left before expense'
                          : 'not a member'
                    })`,
                )
                .join(', ')}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      {/* Friendly 3-Metric Expense Snapshot */}
      {(() => {
        const me = workspace.members.find((m) => m.userId === workspace.currentUser.userId);
        const myBalanceText = !me
          ? workspace.analytics.totalSpendFormatted
          : me.owedToOthersMinor > 0
            ? `You owe ${me.owedToOthersFormatted}`
            : me.owedByOthersMinor > 0
              ? `Others owe you ${me.owedByOthersFormatted}`
              : 'You are completely settled';
        return (
          <div className="grid-3" style={{ gap: 12 }}>
            <div className="card-subtle">
              <div className="muted" style={{ fontSize: '0.8rem' }}>Total Trip Spending</div>
              <div className="mono" style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: 2 }}>
                {workspace.analytics.totalSpendFormatted}
              </div>
              <div className="soft" style={{ fontSize: '0.76rem' }}>
                Across {workspace.expenses.length} shared expense{workspace.expenses.length === 1 ? '' : 's'}
              </div>
            </div>
            <div className="card-subtle">
              <div className="muted" style={{ fontSize: '0.8rem' }}>My Share of Expenses</div>
              <div className="mono" style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: 2 }}>
                {me?.consumedFormatted ?? workspace.analytics.averagePerMemberFormatted}
              </div>
              <div className="soft" style={{ fontSize: '0.76rem' }}>
                You paid {me?.paidFormatted ?? '0'} out of pocket
              </div>
            </div>
            <div
              className="card-subtle"
              style={{
                background:
                  me && me.netMinor < 0
                    ? 'var(--sunset-soft)'
                    : 'var(--mint)',
                borderColor:
                  me && me.netMinor < 0
                    ? 'var(--warning-border)'
                    : 'var(--accent-border)',
              }}
            >
              <div className="muted" style={{ fontSize: '0.8rem' }}>My Balance</div>
              <div style={{ fontSize: '1.16rem', fontWeight: 800, marginTop: 4 }}>
                {myBalanceText}
              </div>
              <div className="soft" style={{ fontSize: '0.76rem' }}>
                {workspace.overview.estimatedBudgetFormatted
                  ? workspace.overview.isOverBudget
                    ? `Over budget by ${workspace.overview.budgetRemainingFormatted}`
                    : "At this pace, you're comfortably within budget."
                  : 'Split automatically in the background'}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Live Running Balances Strip */}
      <section className="stack" style={{ gap: 10 }}>
        <div className="between">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              Grand Total Running Balances
            </h2>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.86rem' }}>
              Updates live in real time across all connected members (trip version v
              {workspace.trip.version}).
            </p>
          </div>
          {!isClosed && (
            <button type="button" className="btn btn-primary" onClick={openAddModal}>
              <Plus size={16} /> Quick-Add Expense
            </button>
          )}
        </div>

        <div className="grid-4">
          {workspace.members.map((m) => {
            const positive = m.netMinor > 0;
            const negative = m.netMinor < 0;
            const absFormatted = formatMinor(Math.abs(m.netMinor), currency, decimals);
            const joinedDay = tripDayNumber(workspace.trip.startDate, m.joinedAt);
            const leftDay = m.leftAt ? tripDayNumber(workspace.trip.startDate, m.leftAt) : null;

            return (
              <motion.div
                key={m.id}
                whileHover={{ y: -2 }}
                className="card"
                style={{
                  borderColor: positive
                    ? 'var(--accent-border)'
                    : negative
                      ? 'var(--danger-border)'
                      : 'var(--border)',
                  background: positive
                    ? 'var(--accent-soft)'
                    : negative
                      ? 'var(--danger-soft)'
                      : 'var(--surface)',
                }}
              >
                <div className="between" style={{ marginBottom: 6 }}>
                  <strong>{m.displayName}</strong>
                  <span className={`badge ${m.role === 'admin' ? 'badge-admin' : 'badge-member'}`}>
                    {m.role}
                  </span>
                </div>

                <div
                  className="mono"
                  style={{
                    fontSize: '1.14rem',
                    fontWeight: 700,
                    color: positive
                      ? 'var(--accent)'
                      : negative
                        ? 'var(--danger)'
                        : 'var(--text-muted)',
                  }}
                >
                  {positive
                    ? `Gets back ${absFormatted}`
                    : negative
                      ? `Owes ${absFormatted}`
                      : 'Settled'}
                </div>

                <div className="row" style={{ gap: 5, marginTop: 8 }}>
                  <span className="badge badge-member">Joined Day {joinedDay}</span>
                  {leftDay !== null && (
                    <span className="badge badge-closed">Left Day {leftDay}</span>
                  )}
                </div>

                <div className="muted" style={{ fontSize: '0.77rem', marginTop: 8 }}>
                  Paid: <strong className="mono">{m.paidFormatted}</strong> • Share:{' '}
                  <strong className="mono">{m.consumedFormatted}</strong>
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Filter & View Switcher */}
      <div className="card" style={{ padding: '14px 16px' }}>
        <div className="between" style={{ gap: 12 }}>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'daywise' ? 'btn-primary' : ''}`}
              onClick={() => setViewMode('daywise')}
            >
              <CalendarDays size={14} /> Day-Wise Breakup ({workspace.dayWiseBreakup.length} days)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'flat' ? 'btn-primary' : ''}`}
              onClick={() => setViewMode('flat')}
            >
              <Filter size={14} /> All Expenses ({filteredExpenses.length})
            </button>
          </div>

          <div className="row" style={{ gap: 8 }}>
            <input
              aria-label="Filter expenses by title, payer, or stop"
              className="input"
              style={{ width: 215, padding: '6px 10px', fontSize: '0.84rem' }}
              placeholder="Search title, payer, stop..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <span className="muted" style={{ fontSize: '0.84rem' }}>
              Grand Total:{' '}
              <strong className="mono">{workspace.analytics.totalSpendFormatted}</strong>
            </span>
          </div>
        </div>

        <div className="row" style={{ gap: 6, marginTop: 10 }}>
          <button
            type="button"
            className={`btn btn-sm ${categoryFilter === 'all' ? 'btn-accent' : ''}`}
            onClick={() => setCategoryFilter('all')}
          >
            All
          </button>
          {EXPENSE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`btn btn-sm ${categoryFilter === cat ? 'btn-accent' : ''}`}
              onClick={() => setCategoryFilter(cat)}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {/* Day-Wise Expense & Settlement Breakup */}
      {workspace.expenses.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No expenses recorded yet. Click &ldquo;Quick-Add Expense&rdquo; to log Day 1.
          </p>
        </div>
      ) : viewMode === 'daywise' ? (
        <div className="stack" style={{ gap: 16 }}>
          {workspace.dayWiseBreakup.map((day) => {
            const visibleDayExpenses = day.expenseIds
              .map((id) => expenseById.get(id))
              .filter((e): e is WorkspaceExpense => Boolean(e));
            if (visibleDayExpenses.length === 0 && (categoryFilter !== 'all' || searchQuery)) {
              return null;
            }
            return (
              <motion.section
                key={day.date}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="card stack"
                style={{ gap: 12 }}
              >
                <div className="between">
                  <div className="row" style={{ gap: 8 }}>
                    <span className="badge badge-primary">Day {day.dayNumber}</span>
                    <strong style={{ fontSize: '1.05rem' }}>{day.date}</strong>
                    <span className="badge badge-member">
                      {day.expenseIds.length} expense{day.expenseIds.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="mono" style={{ fontWeight: 800, fontSize: '1.06rem' }}>
                    Day Spend: {day.totalFormatted}
                  </div>
                </div>

                <div className="stack" style={{ gap: 8 }}>
                  {visibleDayExpenses.map((exp) => renderExpenseCard(exp))}
                </div>

                <div className="card-subtle stack" style={{ gap: 8 }}>
                  <strong style={{ fontSize: '0.86rem', color: 'var(--indigo)' }}>
                    Day {day.dayNumber} Net Breakup (Who Pays Whom for {day.date})
                  </strong>
                  {day.transfers.length === 0 ? (
                    <span className="muted" style={{ fontSize: '0.83rem' }}>
                      Day {day.dayNumber} is completely balanced.
                    </span>
                  ) : (
                    <div className="row" style={{ gap: 8 }}>
                      {day.transfers.map((t, idx) => (
                        <div
                          key={idx}
                          className="card-surface row"
                          style={{ padding: '6px 10px', gap: 6 }}
                        >
                          <span className="badge badge-closed">{t.fromName}</span>
                          <ArrowRight size={13} />
                          <span className="badge badge-open">{t.toName}</span>
                          <strong className="mono" style={{ fontSize: '0.86rem' }}>
                            {t.formatted}
                          </strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.section>
            );
          })}

          <section
            className="card stack"
            style={{
              gap: 12,
              background: 'var(--grand-gradient)',
              borderColor: 'var(--accent-border)',
            }}
          >
            <div className="between">
              <div className="row" style={{ gap: 8 }}>
                <CheckCircle2 size={20} color="var(--accent)" />
                <h3 style={{ margin: 0, fontSize: '1.08rem' }}>
                  Grand Total Breakup (All {workspace.dayWiseBreakup.length} Days Combined)
                </h3>
              </div>
              <strong className="mono" style={{ fontSize: '1.14rem' }}>
                {workspace.analytics.totalSpendFormatted}
              </strong>
            </div>

            {workspace.settlement.transfers.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                All balances cancel out to zero — no final transfers needed!
              </p>
            ) : (
              <div className="grid-2" style={{ gap: 10 }}>
                {workspace.settlement.transfers.map((t, idx) => (
                  <div key={idx} className="card-surface between">
                    <div className="row" style={{ gap: 7 }}>
                      <span className="badge badge-closed">{t.fromName}</span>
                      <ArrowRight size={15} />
                      <span className="badge badge-open">{t.toName}</span>
                    </div>
                    <strong className="mono" style={{ fontSize: '1.02rem' }}>
                      {t.formatted}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {[...filteredExpenses].reverse().map((exp) => renderExpenseCard(exp))}
        </div>
      )}

      {/* Quick-Add / Edit Expense Modal */}
      {modalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="between" style={{ marginBottom: 14 }}>
              <div className="row">
                <Receipt size={18} color="var(--primary)" />
                <h3 style={{ margin: 0 }}>
                  {editingExpense
                    ? `Edit Expense (v${editingExpense.version})`
                    : 'Quick-Add Expense'}
                </h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </button>
            </div>

            {modalError && (
              <div className="alert alert-error" style={{ marginBottom: 12 }}>
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitExpense} className="stack">
              {!editingExpense && (
                <div
                  className="card-subtle stack"
                  style={{
                    gap: 6,
                    background: 'var(--lavender)',
                    borderColor: 'var(--primary-border)',
                    padding: '9px 11px',
                  }}
                >
                  <label htmlFor="exp-smart-paste" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--primary)' }}>
                    Smart Bill / UPI SMS Pre-Fill (Optional)
                  </label>
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      id="exp-smart-paste"
                      className="input"
                      style={{ flex: 1, fontSize: '0.82rem', background: 'var(--surface)' }}
                      placeholder="Paste SMS or note: e.g. Paid Rs 1,450 for Indigo flight tickets"
                      value={billPasteText}
                      onChange={(e) => {
                        setBillPasteText(e.target.value);
                        parseSmartBillText(e.target.value);
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => parseSmartBillText(billPasteText)}
                    >
                      Auto-Fill
                    </button>
                  </div>
                </div>
              )}

              <div className="field">
                <label htmlFor="exp-title">Expense Title</label>
                <input
                  id="exp-title"
                  className="input"
                  placeholder="e.g. Sightseeing Tickets, Hotel Stay, or Dinner"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="exp-amount">Amount ({currency})</label>
                  <input
                    id="exp-amount"
                    className="input mono"
                    placeholder={decimals > 0 ? 'e.g. 1500.00' : 'e.g. 1500'}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="exp-category">Category</label>
                  <select
                    id="exp-category"
                    className="select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="exp-date">Date &amp; Time</label>
                  <input
                    id="exp-date"
                    type="datetime-local"
                    className="input"
                    value={occurredAt}
                    onChange={(e) => {
                      setOccurredAt(e.target.value);
                      if (!editingExpense) {
                        setParticipantIds(suggestEligibleForDate(e.target.value));
                      }
                    }}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="exp-stop">Associated Trip Stop</label>
                  <select
                    id="exp-stop"
                    className="select"
                    value={stopId}
                    onChange={(e) => setStopId(e.target.value)}
                  >
                    <option value="">General / Between Stops</option>
                    {workspace.stops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Payer Mode: Single Payer vs Multiple Contributors */}
              <div className="card-subtle stack" style={{ gap: 8 }}>
                <div className="between">
                  <span className="muted" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    Who Paid?
                  </span>
                  <div className="row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${!multiPayer ? 'btn-primary' : ''}`}
                      onClick={() => setMultiPayer(false)}
                    >
                      Single Payer
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${multiPayer ? 'btn-primary' : ''}`}
                      onClick={() => setMultiPayer(true)}
                    >
                      Multiple Contributors
                    </button>
                  </div>
                </div>

                {!multiPayer ? (
                  <select
                    aria-label="Paid by"
                    className="select"
                    value={paidBy}
                    onChange={(e) => setPaidBy(e.target.value)}
                  >
                    {workspace.members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="stack" style={{ gap: 6 }}>
                    {workspace.members.map((m) => (
                      <div key={m.userId} className="between" style={{ gap: 8 }}>
                        <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                          {m.displayName}
                        </span>
                        <input
                          aria-label={`Contribution by ${m.displayName}`}
                          className="input mono"
                          style={{ width: 120, padding: '5px 8px' }}
                          value={contribInputs[m.userId] ?? '0'}
                          onChange={(e) =>
                            setContribInputs((prev) => ({
                              ...prev,
                              [m.userId]: e.target.value,
                            }))
                          }
                        />
                      </div>
                    ))}
                    {contribDiffText && (
                      <div className={`alert ${contribDiffText.ok ? 'alert-success' : 'alert-warn'}`}>
                        <span className="mono">{contribDiffText.text}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Optional Description + Receipt Attachment + Recurring/Fixed Indicator */}
              <div className="field">
                <label htmlFor="exp-desc">Optional Description / Notes</label>
                <textarea
                  id="exp-desc"
                  rows={2}
                  className="textarea"
                  placeholder="Bill breakdown, table number, booking ref..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="exp-receipt">Receipt Attachment (URL or Upload)</label>
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      id="exp-receipt"
                      className="input"
                      style={{ flex: 1 }}
                      placeholder="https://... or upload"
                      value={receiptUrl}
                      onChange={(e) => setReceiptUrl(e.target.value)}
                    />
                    <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                      Upload
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onChange={handleReceiptUpload}
                      />
                    </label>
                  </div>
                </div>
                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      cursor: 'pointer',
                      fontWeight: 600,
                      paddingTop: 18,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isRecurringOrFixed}
                      onChange={(e) => setIsRecurringOrFixed(e.target.checked)}
                    />
                    <Repeat size={14} /> Recurring / Fixed Expense
                  </label>
                </div>
              </div>

              {/* Split Mode 3-way toggle */}
              <div className="card-subtle stack" style={{ gap: 8 }}>
                <span className="muted" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Split Type
                </span>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${splitMode === 'equal' ? 'btn-primary' : ''}`}
                    onClick={() => setSplitMode('equal')}
                  >
                    Equal
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${splitMode === 'exact' ? 'btn-primary' : ''}`}
                    onClick={() => setSplitMode('exact')}
                  >
                    Exact Amounts
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${splitMode === 'fixed_upfront' ? 'btn-primary' : ''}`}
                    onClick={() => {
                      setSplitMode('fixed_upfront');
                      setIsRecurringOrFixed(true);
                    }}
                  >
                    Fixed Upfront
                  </button>
                </div>
              </div>

              {/* Participants + Auto-Suggested Eligibility + Admin Override */}
              <div className="stack" style={{ gap: 8 }}>
                <div className="between">
                  <label style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                    Participants &amp; Eligibility Window
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setParticipantIds(suggestEligibleForDate(occurredAt))}
                  >
                    Suggest Eligible
                  </button>
                </div>

                {workspace.members.map((m) => {
                  const checked = participantIds.includes(m.userId);
                  const reason = memberEligibilityReason(m, occurredAt);
                  const overridden = overrideUserIds.includes(m.userId);
                  return (
                    <div
                      key={m.userId}
                      className="card-subtle between"
                      style={{ padding: '9px 11px' }}
                    >
                      <div className="stack" style={{ gap: 3 }}>
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 8,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleParticipant(m.userId)}
                          />
                          {m.displayName}
                        </label>
                        {reason ? (
                          <span className="badge badge-warn" style={{ width: 'fit-content' }}>
                            {reason}
                          </span>
                        ) : (
                          <span className="badge badge-open" style={{ width: 'fit-content' }}>
                            Eligible on date
                          </span>
                        )}
                      </div>

                      <div className="row" style={{ gap: 8 }}>
                        {checked && reason && (
                          <label
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: '0.8rem',
                              color: isAdmin ? 'var(--indigo)' : 'var(--text-soft)',
                              cursor: isAdmin ? 'pointer' : 'not-allowed',
                            }}
                          >
                            <input
                              type="checkbox"
                              disabled={!isAdmin}
                              checked={overridden}
                              onChange={() => toggleOverride(m.userId)}
                            />
                            <ShieldAlert size={13} />
                            Admin Override
                          </label>
                        )}

                        {splitMode === 'exact' && checked && (
                          <input
                            aria-label={`Exact share for ${m.displayName}`}
                            className="input mono"
                            style={{ width: 120, padding: '5px 8px' }}
                            value={exactInputs[m.userId] ?? '0'}
                            onChange={(e) =>
                              setExactInputs((prev) => ({
                                ...prev,
                                [m.userId]: e.target.value,
                              }))
                            }
                          />
                        )}
                      </div>
                    </div>
                  );
                })}

                {exactDiffText && (
                  <div className={`alert ${exactDiffText.ok ? 'alert-success' : 'alert-warn'}`}>
                    <span className="mono">{exactDiffText.text}</span>
                  </div>
                )}
              </div>

              <div className="between" style={{ marginTop: 6 }}>
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving
                    ? 'Saving...'
                    : editingExpense
                      ? 'Save Changes'
                      : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Expense Audit History Modal */}
      {auditExpenseId && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Expense Audit History">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div className="between" style={{ marginBottom: 12 }}>
              <div className="row" style={{ gap: 8 }}>
                <History size={18} color="var(--primary)" />
                <h3 style={{ margin: 0 }}>Expense Audit History</h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setAuditExpenseId(null)}>
                <X size={15} />
              </button>
            </div>
            {auditLogsForSelected.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
                Original seeded or legacy expense — new edits, payments, and confirmations will
                be logged here.
              </p>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {auditLogsForSelected.map((a) => (
                  <div key={a.id} className="card-subtle stack" style={{ gap: 3, padding: 10 }}>
                    <div className="between">
                      <span className="badge badge-primary">{a.action}</span>
                      <span className="soft" style={{ fontSize: '0.75rem' }}>
                        {formatLoggedDateTime(a.createdAt, workspace.trip.startDate)}
                      </span>
                    </div>
                    <span style={{ fontSize: '0.85rem' }}>{a.summary}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Receipt Preview Modal */}
      {receiptPreviewUrl && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setReceiptPreviewUrl(null)}
        >
          <div
            className="modal-card stack"
            style={{ maxWidth: 520, gap: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="between">
              <h3 style={{ margin: 0 }}>Receipt Attachment</h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setReceiptPreviewUrl(null)}
              >
                <X size={15} />
              </button>
            </div>
            <img
              src={receiptPreviewUrl}
              alt="Expense receipt"
              style={{ width: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 12 }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
