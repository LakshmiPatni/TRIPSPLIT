'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type { WorkspaceDTO } from './types';

export interface CopilotAutoTrigger {
  id: string;
  prompt: string;
  badge?: string;
}

interface AiCopilotDrawerProps {
  workspace: WorkspaceDTO;
  autoTrigger?: CopilotAutoTrigger | null;
  onWorkspaceUpdate?: (next: WorkspaceDTO) => void;
  onNotify?: (kind: 'error' | 'success', text: string) => void;
}

interface PendingCopilotAction {
  id: string;
  toolDomain: string;
  actionType: string;
  title: string;
  summary: string;
  details: string[];
  payload: Record<string, unknown>;
}

interface ProactiveInsight {
  id: string;
  domain: string;
  severity: 'info' | 'warn';
  title: string;
  detail: string;
  suggestedPrompt: string;
}

interface CopilotMsg {
  role: 'user' | 'ai';
  text: string;
  source?: string;
  toolsUsed?: string[];
  pendingAction?: PendingCopilotAction | null;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  // Match **bold**, `code`, or *italic* segments without consuming plain numbers/text
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${keyIdx++}`} style={{ fontWeight: 700, color: 'inherit' }}>
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`c-${keyIdx++}`}
          style={{
            fontSize: '0.84em',
            padding: '1px 5px',
            borderRadius: 5,
            background: 'var(--bg-soft)',
            border: '1px solid var(--border)',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          }}
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={`i-${keyIdx++}`}>{token.slice(1, -1)}</em>);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function FormattedCopilotText({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown headings (#, ##, ###)
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(
        <div
          key={`h-${i}`}
          style={{
            fontWeight: 700,
            fontSize: level === 1 ? '1.02rem' : level === 2 ? '0.96rem' : '0.91rem',
            color: 'var(--primary)',
            marginTop: blocks.length > 0 ? 8 : 0,
            marginBottom: 2,
          }}
        >
          {renderInlineMarkdown(headingMatch[2])}
        </div>,
      );
      i += 1;
      continue;
    }

    // Unordered bullet list (* , - , • )
    if (/^(\*|-|•)\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^(\*|-|•)\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^(\*|-|•)\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul
          key={`ul-${i}`}
          style={{
            margin: '4px 0',
            paddingLeft: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            listStyleType: 'disc',
          }}
        >
          {items.map((item, idx) => (
            <li key={idx} style={{ paddingLeft: 2 }}>
              {renderInlineMarkdown(item)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list (1. , 2. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol
          key={`ol-${i}`}
          style={{
            margin: '4px 0',
            paddingLeft: 20,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {items.map((item, idx) => (
            <li key={idx} style={{ paddingLeft: 2 }}>
              {renderInlineMarkdown(item)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Normal paragraph line(s)
    blocks.push(
      <p key={`p-${i}`} style={{ margin: 0 }}>
        {renderInlineMarkdown(trimmed)}
      </p>,
    );
    i += 1;
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        fontSize: '0.9rem',
        lineHeight: 1.62,
        wordBreak: 'break-word',
      }}
    >
      {blocks}
    </div>
  );
}

export default function AiCopilotDrawer({
  workspace,
  autoTrigger = null,
  onWorkspaceUpdate,
  onNotify,
}: AiCopilotDrawerProps) {
  const [open, setOpen] = useState(false);
  const [insightsExpanded, setInsightsExpanded] = useState(true);
  const [activeBadge, setActiveBadge] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [proactive, setProactive] = useState<ProactiveInsight[]>([]);
  const [messages, setMessages] = useState<CopilotMsg[]>([
    {
      role: 'ai',
      text: `Hi **${workspace.currentUser.displayName}**! I'm **TripMate** — connected directly to your Trip, Finance, Group Preference, and Travel tools. Ask me to optimize costs, compare best transport fares & route ideas, blend group preferences, or add an expense/stop using natural language.`,
      source: 'TripMate Orchestrator',
      toolsUsed: ['Trip tools', 'Finance tools', 'Group tools', 'Travel tools'],
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastTriggerIdRef = useRef<string | null>(null);

  const firstStop = workspace.stops[1]?.name ?? workspace.stops[0]?.name ?? workspace.trip.destination ?? 'your destination';
  const quickPrompts = [
    'Best fares & route ideas for our transport modes',
    `Can we make our ${workspace.trip.destination} trip cheaper?`,
    'How much do I owe or receive and to whom?',
    `Recommend food & places at ${firstStop} for all group preferences`,
    'Add an expense of 900 for cafe chai and snacks',
  ];

  useEffect(() => {
    setMessages([
      {
        role: 'ai',
        text: `Hi **${workspace.currentUser.displayName}**! I'm **TripMate** — connected directly to your Trip, Finance, Group Preference, and Travel tools. Ask me to optimize costs, compare best transport fares & route ideas, blend group preferences, or add an expense/stop using natural language.`,
        source: 'TripMate Orchestrator',
        toolsUsed: ['Trip tools', 'Finance tools', 'Group tools', 'Travel tools'],
      },
    ]);
    setActiveBadge(null);
  }, [workspace.trip.id, workspace.currentUser.displayName]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch(`/api/trips/${workspace.trip.id}/copilot`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { proactiveInsights?: ProactiveInsight[] } | null) => {
        if (!cancelled && data?.proactiveInsights) {
          setProactive(data.proactiveInsights);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, workspace.trip.id, workspace.trip.version]);

  useEffect(() => {
    setMessages([
      {
        role: 'ai',
        text: `Hi **${workspace.currentUser.displayName}**! I'm **TripMate** — connected directly to your Trip, Finance, Group Preference, and Travel tools. Ask me to optimize costs, compare best transport fares & route ideas, blend group preferences, or add an expense/stop using natural language.`,
        source: 'TripMate Orchestrator',
        toolsUsed: ['Trip tools', 'Finance tools', 'Group tools', 'Travel tools'],
      },
    ]);
    setActiveBadge(null);
  }, [workspace.trip.id, workspace.currentUser.displayName]);

  useEffect(() => {
    if (!open) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [open, messages, loading]);

  useEffect(() => {
    setMessages([
      {
        role: 'ai',
        text: `Hi **${workspace.currentUser.displayName}**! I'm **TripMate** — connected directly to your Trip, Finance, Group Preference, and Travel tools. Ask me to optimize costs, compare best transport fares & route ideas, blend group preferences, or add an expense/stop using natural language.`,
        source: 'TripMate Orchestrator',
        toolsUsed: ['Trip tools', 'Finance tools', 'Group tools', 'Travel tools'],
      },
    ]);
    setActiveBadge(null);
  }, [workspace.trip.id, workspace.currentUser.displayName]);

  useEffect(() => {
    if (!autoTrigger || lastTriggerIdRef.current === autoTrigger.id) return;
    lastTriggerIdRef.current = autoTrigger.id;
    setOpen(true);
    setInsightsExpanded(false);
    setActiveBadge(autoTrigger.badge ?? 'Fare & Route Ideas');
    void askCopilot(autoTrigger.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTrigger]);

  async function askCopilot(textToSend: string) {
    const clean = textToSend.trim();
    if (!clean || loading) return;
    setInsightsExpanded(false);
    setMessages((prev) => [...prev, { role: 'user', text: clean }]);
    setQuestion('');
    setLoading(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/copilot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: clean }),
      });
      const data = (await res.json()) as {
        answer?: string;
        source?: string;
        toolsUsed?: string[];
        pendingAction?: PendingCopilotAction | null;
        proactiveInsights?: ProactiveInsight[];
        error?: string;
      };
      if (data.proactiveInsights) setProactive(data.proactiveInsights);
      setMessages((prev) => [
        ...prev,
        {
          role: 'ai',
          text: data.answer || data.error || 'Could not compute response.',
          toolsUsed: data.toolsUsed,
          pendingAction: data.pendingAction ?? null,
          source:
            data.source === 'ai'
              ? 'Gemini AI + Verified Trip Tools'
              : data.source === 'tool_confirmation'
                ? 'Confirmation Gate (Auth & Validation)'
                : 'Verified Trip Tools',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function confirmPendingAction(action: PendingCopilotAction, msgIdx: number) {
    setConfirmingId(action.id);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/copilot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmAction: action }),
      });
      const data = (await res.json()) as {
        answer?: string;
        toolsUsed?: string[];
        workspace?: WorkspaceDTO;
        error?: string;
      };
      if (!res.ok) {
        onNotify?.('error', data.error || 'Could not execute TripMate action');
        return;
      }
      if (data.workspace && onWorkspaceUpdate) {
        onWorkspaceUpdate(data.workspace);
      }
      onNotify?.('success', data.answer || 'TripMate action executed!');
      setMessages((prev) => [
        ...prev.map((m, i) => (i === msgIdx ? { ...m, pendingAction: null } : m)),
        {
          role: 'ai',
          text: data.answer || 'Action applied cleanly!',
          source: 'Backend Executed',
          toolsUsed: data.toolsUsed ?? [action.toolDomain],
        },
      ]);
    } finally {
      setConfirmingId(null);
    }
  }

  function copyMessage(text: string, idx: number) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard
        .writeText(text)
        .then(() => {
          setCopiedIdx(idx);
          window.setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1500);
        })
        .catch(() => {});
    }
  }

  const warnCount = proactive.filter((p) => p.severity === 'warn').length;

  return (
    <>
      <motion.button
        type="button"
        className="copilot-fab"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.96 }}
        onClick={() => setOpen(true)}
      >
        <Sparkles size={17} />
        <span>Ask TripMate AI</span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
          >
            <motion.div
              className="modal-card"
              style={{
                maxWidth: 780,
                width: '100%',
                height: 'min(90vh, 780px)',
                maxHeight: '90vh',
                padding: 0,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
              initial={{ y: 32, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 32, opacity: 0, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Fixed Header */}
              <div
                className="between"
                style={{
                  padding: '14px 18px',
                  borderBottom: '1px solid var(--border)',
                  background: 'var(--surface)',
                  flexShrink: 0,
                }}
              >
                <div className="row" style={{ gap: 10 }}>
                  <span
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 11,
                      background: 'linear-gradient(135deg, #594477, #f4a36b)',
                      color: '#fff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Bot size={19} />
                  </span>
                  <div>
                    <div className="row" style={{ gap: 7, alignItems: 'center' }}>
                      <strong style={{ fontSize: '1.04rem', lineHeight: 1.2 }}>
                        TripMate AI Copilot
                      </strong>
                      {activeBadge && (
                        <span className="badge badge-open" style={{ fontSize: '0.67rem' }}>
                          {activeBadge}
                        </span>
                      )}
                    </div>
                    <div className="soft" style={{ fontSize: '0.75rem', marginTop: 2 }}>
                      Trip · Finance · Group Preferences · Travel Tools
                    </div>
                  </div>
                </div>

                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setInsightsExpanded((v) => !v)}
                    title={insightsExpanded ? 'Collapse insights & quick prompts' : 'Show insights & quick prompts'}
                    style={{ fontSize: '0.76rem' }}
                  >
                    <Sparkles size={13} color={warnCount > 0 ? '#ea580c' : 'var(--primary)'} />
                    <span>
                      {insightsExpanded
                        ? 'Hide Insights'
                        : `Insights${proactive.length > 0 ? ` (${proactive.length})` : ''} & Prompts`}
                    </span>
                    {insightsExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label="Close TripMate Copilot"
                    onClick={() => setOpen(false)}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              {/* Collapsible Insights & Quick Prompts Drawer */}
              {insightsExpanded && (
                <div
                  style={{
                    padding: '12px 18px',
                    borderBottom: '1px solid var(--border)',
                    background: 'var(--bg-soft)',
                    maxHeight: '36vh',
                    overflowY: 'auto',
                    flexShrink: 0,
                  }}
                  className="stack"
                >
                  {proactive.length > 0 && (
                    <div className="stack" style={{ gap: 6 }}>
                      <div
                        className="soft"
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                        }}
                      >
                        Proactive TripMate Insights
                      </div>
                      <div className="grid-2" style={{ gap: 8 }}>
                        {proactive.map((card) => (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => void askCopilot(card.suggestedPrompt)}
                            style={{
                              textAlign: 'left',
                              padding: '8px 11px',
                              borderRadius: 10,
                              border:
                                card.severity === 'warn'
                                  ? '1px solid rgba(234,88,12,0.4)'
                                  : '1px solid var(--border)',
                              background:
                                card.severity === 'warn'
                                  ? 'color-mix(in srgb, #f97316 8%, var(--surface))'
                                  : 'var(--surface)',
                              cursor: 'pointer',
                            }}
                          >
                            <div
                              className="row"
                              style={{ gap: 5, fontSize: '0.77rem', fontWeight: 700 }}
                            >
                              {card.severity === 'warn' ? (
                                <AlertTriangle size={13} color="#ea580c" />
                              ) : (
                                <Sparkles size={13} color="var(--primary)" />
                              )}
                              <span>{card.title}</span>
                            </div>
                            <div
                              className="muted"
                              style={{ fontSize: '0.74rem', marginTop: 3, lineHeight: 1.4 }}
                            >
                              {card.detail}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="stack" style={{ gap: 5 }}>
                    <div
                      className="soft"
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                      }}
                    >
                      Quick Prompts
                    </div>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {quickPrompts.map((p) => (
                        <button
                          key={p}
                          type="button"
                          className="btn btn-sm"
                          style={{ fontSize: '0.76rem', background: 'var(--surface)' }}
                          disabled={loading}
                          onClick={() => void askCopilot(p)}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Spacious Scrollable Chat Transcript (takes all remaining height) */}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  padding: '16px 20px',
                  background: 'var(--bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    style={{
                      alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: m.role === 'user' ? '82%' : '94%',
                      background: m.role === 'user' ? 'var(--primary)' : 'var(--surface)',
                      color: m.role === 'user' ? '#ffffff' : 'var(--text)',
                      border: m.role === 'user' ? 'none' : '1px solid var(--border)',
                      borderRadius: m.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                      padding: m.role === 'user' ? '10px 15px' : '14px 16px',
                      boxShadow: m.role === 'user' ? 'none' : 'var(--shadow)',
                    }}
                  >
                    {m.role === 'user' ? (
                      <div style={{ fontSize: '0.91rem', lineHeight: 1.5, fontWeight: 500 }}>
                        {m.text}
                      </div>
                    ) : (
                      <FormattedCopilotText text={m.text} />
                    )}

                    {m.toolsUsed && m.toolsUsed.length > 0 && (
                      <div className="row" style={{ gap: 5, marginTop: 10, flexWrap: 'wrap' }}>
                        {m.toolsUsed.map((tool) => (
                          <span
                            key={tool}
                            className="badge"
                            style={{ fontSize: '0.68rem', padding: '2px 7px' }}
                          >
                            <Wrench size={10} /> {tool}
                          </span>
                        ))}
                      </div>
                    )}

                    {m.pendingAction && (
                      <div
                        style={{
                          marginTop: 12,
                          padding: 12,
                          borderRadius: 12,
                          border: '1px solid var(--primary-border)',
                          background: 'var(--bg-soft)',
                        }}
                      >
                        <div className="row" style={{ gap: 6, fontWeight: 700, fontSize: '0.84rem' }}>
                          <ShieldCheck size={15} color="var(--primary)" />
                          <span>{m.pendingAction.title}</span>
                        </div>
                        <ul
                          style={{
                            margin: '6px 0 10px 18px',
                            padding: 0,
                            fontSize: '0.8rem',
                            lineHeight: 1.5,
                          }}
                        >
                          {m.pendingAction.details.map((d) => (
                            <li key={d}>{d}</li>
                          ))}
                        </ul>
                        <div className="row" style={{ gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={confirmingId === m.pendingAction.id}
                            onClick={() => void confirmPendingAction(m.pendingAction!, idx)}
                          >
                            <Check size={13} />
                            {confirmingId === m.pendingAction.id
                              ? 'Applying...'
                              : 'Confirm & Apply'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              setMessages((prev) =>
                                prev.map((msg, i) =>
                                  i === idx ? { ...msg, pendingAction: null } : msg,
                                ),
                              )
                            }
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {m.role === 'ai' && (
                      <div
                        className="between"
                        style={{
                          marginTop: 8,
                          paddingTop: 6,
                          borderTop: '1px solid var(--border)',
                          fontSize: '0.7rem',
                        }}
                      >
                        <span className="soft">{m.source || 'TripMate AI'}</span>
                        <button
                          type="button"
                          onClick={() => copyMessage(m.text, idx)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            padding: '2px 4px',
                            cursor: 'pointer',
                            color: 'var(--text-soft)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: '0.7rem',
                            fontWeight: 600,
                          }}
                        >
                          {copiedIdx === idx ? (
                            <>
                              <Check size={11} /> Copied
                            </>
                          ) : (
                            <>
                              <Copy size={11} /> Copy
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {loading && (
                  <div
                    style={{
                      alignSelf: 'flex-start',
                      padding: '12px 16px',
                      borderRadius: 14,
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      fontSize: '0.86rem',
                    }}
                    className="muted row"
                  >
                    <Sparkles size={14} color="var(--primary)" />
                    <span>Orchestrating TripMate tools &amp; verifying ledger...</span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Fixed Bottom Input Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void askCopilot(question);
                }}
                style={{
                  padding: '12px 18px',
                  borderTop: '1px solid var(--border)',
                  background: 'var(--surface)',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Ask anything or give a command (e.g. 'Add expense of 600 for lunch')..."
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={loading || !question.trim()}
                  style={{ flexShrink: 0 }}
                >
                  <Send size={15} />
                  <span>Send</span>
                </button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
