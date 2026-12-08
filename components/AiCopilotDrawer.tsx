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
  PanelRightClose,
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
  activeTab?: string;
  dockOpen?: boolean;
  onDockOpenChange?: (next: boolean) => void;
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
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(
        <div
          key={`h-${i}`}
          style={{
            fontWeight: 700,
            fontSize: level === 1 ? '0.98rem' : level === 2 ? '0.93rem' : '0.88rem',
            color: 'var(--primary)',
            marginTop: blocks.length > 0 ? 6 : 0,
            marginBottom: 2,
          }}
        >
          {renderInlineMarkdown(headingMatch[2])}
        </div>,
      );
      i += 1;
      continue;
    }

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
            margin: '3px 0',
            paddingLeft: 17,
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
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
            margin: '3px 0',
            paddingLeft: 19,
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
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
        gap: 6,
        fontSize: '0.88rem',
        lineHeight: 1.58,
        wordBreak: 'break-word',
      }}
    >
      {blocks}
    </div>
  );
}

function getTabQuickPrompts(activeTab: string, workspace: WorkspaceDTO): string[] {
  const dest = workspace.trip.destination || 'your destination';
  const nextStop = workspace.stops[1]?.name ?? workspace.stops[0]?.name ?? dest;
  switch (activeTab) {
    case 'calendar':
      return [
        `Plan Day 1 to Day ${workspace.overview.dayCount} timings cleanly`,
        'Check tight flight/train schedules & conflicts',
        `Recommend food & evening spots at ${nextStop}`,
      ];
    case 'route':
      return [
        'Best fares & route ideas for our transport modes',
        `Suggest scenic intermediate stops before ${dest}`,
        'Analyze our itinerary timing and suggest departure times',
      ];
    case 'expenses':
      return [
        `Can we make our ${dest} trip cheaper?`,
        'Add an expense of 900 for cafe chai and snacks',
        'How much did we spend on Day 1?',
      ];
    case 'settlement':
      return [
        'How much do I owe or receive and to whom?',
        `Can we cut remaining costs before closing ${workspace.trip.name}?`,
      ];
    default:
      return [
        'Best fares & route ideas for our transport modes',
        `Can we make our ${dest} trip cheaper?`,
        `Recommend food & places at ${nextStop} for all group preferences`,
        'How much do I owe or receive and to whom?',
      ];
  }
}

export default function AiCopilotDrawer({
  workspace,
  activeTab = 'overview',
  dockOpen = true,
  onDockOpenChange,
  autoTrigger = null,
  onWorkspaceUpdate,
  onNotify,
}: AiCopilotDrawerProps) {
  const [mobileModalOpen, setMobileModalOpen] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(false);
  const [insightsExpanded, setInsightsExpanded] = useState(false);
  const [activeBadge, setActiveBadge] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [proactive, setProactive] = useState<ProactiveInsight[]>([]);
  const [messages, setMessages] = useState<CopilotMsg[]>([
    {
      role: 'ai',
      text: `Hi **${workspace.currentUser.displayName}**! I'm live beside your workspace — switch tabs anytime and ask me for fares, Day 1..N plans, food/places, balances, or type a command like **"Add expense of 600 for lunch"**.`,
      source: 'TripMate Live Companion',
      toolsUsed: ['Trip tools', 'Finance tools', 'Group tools', 'Travel tools'],
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastTriggerIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncVp = () => setIsDesktopViewport(window.innerWidth >= 1180);
    syncVp();
    window.addEventListener('resize', syncVp);
    return () => window.removeEventListener('resize', syncVp);
  }, []);

  const quickPrompts = getTabQuickPrompts(activeTab, workspace);
  const isVisibleOnScreen = (isDesktopViewport && dockOpen) || mobileModalOpen;

  useEffect(() => {
    setMessages([
      {
        role: 'ai',
        text: `Hi **${workspace.currentUser.displayName}**! I'm live beside your workspace — switch tabs anytime and ask me for fares, Day 1..N plans, food/places, balances, or type a command like **"Add expense of 600 for lunch"**.`,
        source: 'TripMate Live Companion',
        toolsUsed: ['Trip tools', 'Finance tools', 'Group tools', 'Travel tools'],
      },
    ]);
    setActiveBadge(null);
  }, [workspace.trip.id, workspace.currentUser.displayName]);

  useEffect(() => {
    if (!isVisibleOnScreen) return;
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
  }, [isVisibleOnScreen, workspace.trip.id, workspace.trip.version]);

  useEffect(() => {
    if (!isVisibleOnScreen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isVisibleOnScreen, messages, loading]);

  useEffect(() => {
    if (!autoTrigger || lastTriggerIdRef.current === autoTrigger.id) return;
    lastTriggerIdRef.current = autoTrigger.id;
    if (isDesktopViewport) {
      onDockOpenChange?.(true);
    } else {
      setMobileModalOpen(true);
    }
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

  function renderCopilotPanelBody(isDockedMode: boolean) {
    return (
      <>
        {/* Header */}
        <div
          className="between"
          style={{
            padding: '12px 15px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--surface)',
            flexShrink: 0,
            gap: 8,
          }}
        >
          <div className="row" style={{ gap: 9 }}>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #594477, #f4a36b)',
                color: '#fff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Bot size={17} />
            </span>
            <div>
              <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                <strong style={{ fontSize: '0.96rem', lineHeight: 1.2 }}>TripMate Live</strong>
                {activeBadge && (
                  <span className="badge badge-open" style={{ fontSize: '0.64rem' }}>
                    {activeBadge}
                  </span>
                )}
              </div>
              <div className="soft" style={{ fontSize: '0.71rem', marginTop: 1 }}>
                Context: <strong style={{ textTransform: 'capitalize' }}>{activeTab}</strong> tab
              </div>
            </div>
          </div>

          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setInsightsExpanded((v) => !v)}
              style={{ fontSize: '0.72rem', padding: '4px 8px' }}
            >
              <Sparkles size={12} color={warnCount > 0 ? '#ea580c' : 'var(--primary)'} />
              <span>{proactive.length > 0 ? `${proactive.length} Alerts` : 'Prompts'}</span>
              {insightsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Hide TripMate Copilot"
              onClick={() => {
                if (isDockedMode) {
                  onDockOpenChange?.(false);
                } else {
                  setMobileModalOpen(false);
                }
              }}
            >
              {isDockedMode ? <PanelRightClose size={14} /> : <X size={15} />}
            </button>
          </div>
        </div>

        {/* Context-aware tab quick actions strip */}
        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-soft)',
            display: 'flex',
            gap: 6,
            overflowX: 'auto',
            flexShrink: 0,
            scrollbarWidth: 'thin',
          }}
        >
          {quickPrompts.map((p) => (
            <button
              key={p}
              type="button"
              className="btn btn-sm"
              style={{
                fontSize: '0.72rem',
                whiteSpace: 'nowrap',
                background: 'var(--surface)',
                padding: '4px 9px',
              }}
              disabled={loading}
              onClick={() => void askCopilot(p)}
            >
              {p}
            </button>
          ))}
        </div>

        {/* Collapsible Proactive Alerts */}
        {insightsExpanded && proactive.length > 0 && (
          <div
            style={{
              padding: '10px 14px',
              borderBottom: '1px solid var(--border)',
              background: 'var(--bg-soft)',
              maxHeight: 200,
              overflowY: 'auto',
              flexShrink: 0,
            }}
            className="stack"
          >
            {proactive.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => void askCopilot(card.suggestedPrompt)}
                style={{
                  textAlign: 'left',
                  padding: '7px 10px',
                  borderRadius: 10,
                  border:
                    card.severity === 'warn'
                      ? '1px solid rgba(234,88,12,0.4)'
                      : '1px solid var(--border)',
                  background: 'var(--surface)',
                  cursor: 'pointer',
                }}
              >
                <div className="row" style={{ gap: 5, fontSize: '0.74rem', fontWeight: 700 }}>
                  {card.severity === 'warn' ? (
                    <AlertTriangle size={12} color="#ea580c" />
                  ) : (
                    <Sparkles size={12} color="var(--primary)" />
                  )}
                  <span>{card.title}</span>
                </div>
                <div className="muted" style={{ fontSize: '0.71rem', marginTop: 2 }}>
                  {card.detail}
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Chat Transcript */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '14px 15px',
            background: 'var(--bg)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {messages.map((m, idx) => (
            <div
              key={idx}
              style={{
                alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: m.role === 'user' ? '85%' : '96%',
                background: m.role === 'user' ? 'var(--primary)' : 'var(--surface)',
                color: m.role === 'user' ? '#ffffff' : 'var(--text)',
                border: m.role === 'user' ? 'none' : '1px solid var(--border)',
                borderRadius: m.role === 'user' ? '15px 15px 4px 15px' : '15px 15px 15px 4px',
                padding: m.role === 'user' ? '9px 13px' : '12px 14px',
                boxShadow: m.role === 'user' ? 'none' : 'var(--shadow)',
              }}
            >
              {m.role === 'user' ? (
                <div style={{ fontSize: '0.88rem', lineHeight: 1.48, fontWeight: 500 }}>
                  {m.text}
                </div>
              ) : (
                <FormattedCopilotText text={m.text} />
              )}

              {m.toolsUsed && m.toolsUsed.length > 0 && (
                <div className="row" style={{ gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
                  {m.toolsUsed.map((tool) => (
                    <span
                      key={tool}
                      className="badge"
                      style={{ fontSize: '0.65rem', padding: '1px 6px' }}
                    >
                      <Wrench size={9} /> {tool}
                    </span>
                  ))}
                </div>
              )}

              {m.pendingAction && (
                <div
                  style={{
                    marginTop: 10,
                    padding: 10,
                    borderRadius: 10,
                    border: '1px solid var(--primary-border)',
                    background: 'var(--bg-soft)',
                  }}
                >
                  <div className="row" style={{ gap: 6, fontWeight: 700, fontSize: '0.8rem' }}>
                    <ShieldCheck size={14} color="var(--primary)" />
                    <span>{m.pendingAction.title}</span>
                  </div>
                  <ul
                    style={{
                      margin: '5px 0 8px 16px',
                      padding: 0,
                      fontSize: '0.76rem',
                      lineHeight: 1.45,
                    }}
                  >
                    {m.pendingAction.details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                  <div className="row" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={confirmingId === m.pendingAction.id}
                      onClick={() => void confirmPendingAction(m.pendingAction!, idx)}
                    >
                      <Check size={12} />
                      {confirmingId === m.pendingAction.id ? 'Applying...' : 'Confirm & Apply'}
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
                    marginTop: 7,
                    paddingTop: 5,
                    borderTop: '1px solid var(--border)',
                    fontSize: '0.67rem',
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
                      fontSize: '0.67rem',
                      fontWeight: 600,
                    }}
                  >
                    {copiedIdx === idx ? (
                      <>
                        <Check size={10} /> Copied
                      </>
                    ) : (
                      <>
                        <Copy size={10} /> Copy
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
                padding: '10px 14px',
                borderRadius: 12,
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                fontSize: '0.82rem',
              }}
              className="muted row"
            >
              <Sparkles size={13} color="var(--primary)" />
              <span>Working alongside your trip data...</span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Fixed Bottom Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askCopilot(question);
          }}
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <input
            className="input"
            style={{ flex: 1, fontSize: '0.84rem' }}
            placeholder="Ask TripMate or give a command..."
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={loading || !question.trim()}
            style={{ flexShrink: 0 }}
          >
            <Send size={14} />
          </button>
        </form>
      </>
    );
  }

  // Desktop docked inline companion panel + fallback floating drawer when hidden/mobile
  return (
    <>
      {isDesktopViewport && dockOpen ? (
        <aside className="copilot-dock-shell" aria-label="TripMate Live AI Companion">
          {renderCopilotPanelBody(true)}
        </aside>
      ) : (
        <motion.button
          type="button"
          className="copilot-fab"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.96 }}
          onClick={() => {
            if (isDesktopViewport) {
              onDockOpenChange?.(true);
            } else {
              setMobileModalOpen(true);
            }
          }}
        >
          <Sparkles size={17} />
          <span>TripMate Live</span>
        </motion.button>
      )}

      <AnimatePresence>
        {mobileModalOpen && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileModalOpen(false)}
          >
            <motion.div
              className="modal-card"
              style={{
                maxWidth: 740,
                width: '100%',
                height: 'min(90vh, 760px)',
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
              {renderCopilotPanelBody(false)}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
