'use client';

import React, { useRef, useState } from 'react';
import {
  CheckSquare,
  Megaphone,
  Plus,
  Square,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import type { WorkspaceDTO } from './types';

interface GroupPollsChecklistProps {
  workspace: WorkspaceDTO;
  onWorkspaceUpdate: (next: WorkspaceDTO) => void;
  onNotify?: (kind: 'error' | 'success', text: string) => void;
}

export default function GroupPollsChecklist({
  workspace,
  onWorkspaceUpdate,
  onNotify,
}: GroupPollsChecklistProps) {
  const uid = workspace.currentUser.userId;
  const isClosed = workspace.trip.status === 'closed';
  const polls = workspace.collab?.polls ?? [];
  const checklist = workspace.collab?.checklist ?? [];
  const announcements = workspace.collab?.announcements ?? [];

  const [busy, setBusy] = useState(false);
  const collabReqSeqRef = useRef(0);
  const [newItemText, setNewItemText] = useState('');
  const [newPollQuestion, setNewPollQuestion] = useState('');
  const [newPollCategory, setNewPollCategory] = useState<'Restaurant' | 'Hotel' | 'Activity'>('Activity');
  const [newPollOptionA, setNewPollOptionA] = useState('');
  const [newPollOptionB, setNewPollOptionB] = useState('');
  const [newAnnouncement, setNewAnnouncement] = useState('');

  async function runCollabAction(payload: Record<string, unknown>): Promise<boolean> {
    if (isClosed) return false;
    const prevWorkspace = workspace;
    const reqSeq = ++collabReqSeqRef.current;
    const action = String(payload.action ?? '');
    const currCollab = workspace.collab ?? { polls: [], checklist: [], announcements: [] };
    let nextCollab = currCollab;

    if (action === 'vote_poll') {
      const pollId = String(payload.pollId ?? '');
      const optionId = String(payload.optionId ?? '');
      nextCollab = {
        ...currCollab,
        polls: currCollab.polls.map((poll) =>
          poll.id !== pollId
            ? poll
            : {
                ...poll,
                options: poll.options.map((opt) => {
                  const already = opt.voterIds.includes(uid);
                  if (opt.id !== optionId) {
                    return { ...opt, voterIds: opt.voterIds.filter((id) => id !== uid) };
                  }
                  return {
                    ...opt,
                    voterIds: already
                      ? opt.voterIds.filter((id) => id !== uid)
                      : [...opt.voterIds, uid],
                  };
                }),
              },
        ),
      };
    } else if (action === 'delete_poll') {
      const pollId = String(payload.pollId ?? '');
      nextCollab = {
        ...currCollab,
        polls: currCollab.polls.filter((p) => p.id !== pollId),
      };
    } else if (action === 'add_checklist') {
      const text = String(payload.text ?? '').trim();
      if (text) {
        nextCollab = {
          ...currCollab,
          checklist: [
            ...currCollab.checklist,
            {
              id: `opt-chk-${reqSeq}`,
              text,
              assignee: workspace.currentUser.displayName,
              done: false,
            },
          ],
        };
      }
    } else if (action === 'toggle_checklist') {
      const itemId = String(payload.itemId ?? '');
      nextCollab = {
        ...currCollab,
        checklist: currCollab.checklist.map((item) =>
          item.id === itemId ? { ...item, done: !item.done } : item,
        ),
      };
    } else if (action === 'delete_checklist') {
      const itemId = String(payload.itemId ?? '');
      nextCollab = {
        ...currCollab,
        checklist: currCollab.checklist.filter((item) => item.id !== itemId),
      };
    } else if (action === 'post_announcement') {
      const text = String(payload.text ?? '').trim();
      if (text) {
        nextCollab = {
          ...currCollab,
          announcements: [
            {
              id: `opt-ann-${reqSeq}`,
              authorName: workspace.currentUser.displayName,
              text,
              createdAt: new Date().toISOString(),
            },
            ...currCollab.announcements,
          ],
        };
      }
    } else if (action === 'delete_announcement') {
      const announcementId = String(payload.announcementId ?? '');
      nextCollab = {
        ...currCollab,
        announcements: currCollab.announcements.filter((a) => a.id !== announcementId),
      };
    }

    if (nextCollab !== currCollab) {
      onWorkspaceUpdate({ ...workspace, collab: nextCollab });
    } else {
      setBusy(true);
    }

    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/collab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onWorkspaceUpdate(prevWorkspace);
        onNotify?.('error', data.error || 'Could not update group poll/checklist');
        return false;
      }
      if (reqSeq === collabReqSeqRef.current) {
        onWorkspaceUpdate(data);
      }
      return true;
    } catch {
      onWorkspaceUpdate(prevWorkspace);
      onNotify?.('error', 'Network error — please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePoll(e: React.FormEvent) {
    e.preventDefault();
    if (!newPollQuestion.trim() || !newPollOptionA.trim() || !newPollOptionB.trim()) return;
    const question = newPollQuestion.trim();
    const optionA = newPollOptionA.trim();
    const optionB = newPollOptionB.trim();
    const category = newPollCategory;
    setNewPollQuestion('');
    setNewPollOptionA('');
    setNewPollOptionB('');
    const ok = await runCollabAction({
      action: 'create_poll',
      question,
      optionA,
      optionB,
      category,
    });
    if (!ok) {
      setNewPollQuestion(question);
      setNewPollOptionA(optionA);
      setNewPollOptionB(optionB);
    }
  }

  async function handleAddChecklist(e: React.FormEvent) {
    e.preventDefault();
    if (!newItemText.trim()) return;
    const text = newItemText.trim();
    setNewItemText('');
    const ok = await runCollabAction({
      action: 'add_checklist',
      text,
    });
    if (!ok) setNewItemText(text);
  }

  async function handlePostAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!newAnnouncement.trim()) return;
    const text = newAnnouncement.trim();
    setNewAnnouncement('');
    const ok = await runCollabAction({
      action: 'post_announcement',
      text,
    });
    if (!ok) setNewAnnouncement(text);
  }

  const destName = workspace.trip.destination || 'this trip';

  return (
    <div className="stack" style={{ gap: 16 }}>
      {/* Server-synced Visual Group Polls */}
      <section className="card stack" style={{ gap: 14 }}>
        <div className="between" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem' }}>
              Group Polls &amp; Live Voting
            </h3>
            <div className="muted" style={{ fontSize: '0.82rem' }}>
              Synced live across all {workspace.trip.name} members for stays, food, or activities.
            </div>
          </div>
          <span className="badge badge-primary">
            {polls.length} Active Poll{polls.length === 1 ? '' : 's'}
          </span>
        </div>

        {polls.length === 0 ? (
          <div className="card-subtle muted" style={{ fontSize: '0.85rem' }}>
            No polls yet for <strong>{workspace.trip.origin} → {destName}</strong>. Create one below so everyone can vote in real time.
          </div>
        ) : (
          polls.map((poll) => (
            <div key={poll.id} className="card-subtle stack" style={{ gap: 12 }}>
              <div className="between" style={{ gap: 8 }}>
                <strong style={{ fontSize: '0.96rem' }}>{poll.question}</strong>
                <div className="row" style={{ gap: 6 }}>
                  <span className="badge badge-open">{poll.category}</span>
                  {!isClosed && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      aria-label="Delete poll"
                      onClick={() => void runCollabAction({ action: 'delete_poll', pollId: poll.id })}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: 12,
                }}
              >
                {poll.options.map((opt) => {
                  const voted = opt.voterIds.includes(uid);
                  return (
                    <div
                      key={opt.id}
                      className="dest-photo-card stack"
                      style={{
                        gap: 0,
                        borderColor: voted ? 'var(--primary)' : 'var(--border)',
                      }}
                    >
                      <img
                        src={opt.imageUrl}
                        alt={opt.label}
                        style={{ width: '100%', height: 118, objectFit: 'cover', display: 'block' }}
                      />
                      <div style={{ padding: 11 }} className="stack">
                        <strong style={{ fontSize: '0.86rem' }}>{opt.label}</strong>
                        <span className="soft" style={{ fontSize: '0.75rem' }}>{opt.subtitle}</span>
                        <button
                          type="button"
                          disabled={isClosed || busy}
                          className={`btn btn-sm ${voted ? 'btn-primary' : ''}`}
                          onClick={() =>
                            void runCollabAction({
                              action: 'vote_poll',
                              pollId: poll.id,
                              optionId: opt.id,
                            })
                          }
                        >
                          <ThumbsUp size={13} />
                          <span>{voted ? 'Voted' : 'Vote'} ({opt.voterIds.length})</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}

        {!isClosed && (
          <form onSubmit={handleCreatePoll} className="card-subtle stack" style={{ gap: 8 }}>
            <strong style={{ fontSize: '0.84rem' }}>Create Visual Group Poll</strong>
            <div className="grid-3" style={{ gap: 8 }}>
              <input
                className="input"
                placeholder={`e.g. Where should we dine in ${destName}?`}
                value={newPollQuestion}
                onChange={(e) => setNewPollQuestion(e.target.value)}
              />
              <input
                className="input"
                placeholder="Option A"
                value={newPollOptionA}
                onChange={(e) => setNewPollOptionA(e.target.value)}
              />
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Option B"
                  value={newPollOptionB}
                  onChange={(e) => setNewPollOptionB(e.target.value)}
                />
                <select
                  className="select"
                  style={{ maxWidth: 115 }}
                  value={newPollCategory}
                  onChange={(e) =>
                    setNewPollCategory(e.target.value as 'Restaurant' | 'Hotel' | 'Activity')
                  }
                >
                  <option value="Activity">Activity</option>
                  <option value="Restaurant">Restaurant</option>
                  <option value="Hotel">Hotel</option>
                </select>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  <Plus size={14} />
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Shared Packing Checklist & Group Announcements */}
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="card stack" style={{ gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: '1.02rem' }}>Shared Packing &amp; Prep Checklist</h3>
          {checklist.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
              No checklist items yet. Add shared prep or packing tasks below for everyone on this trip.
            </p>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              {checklist.map((item) => (
                <div key={item.id} className="card-subtle between" style={{ padding: '8px 10px', gap: 8 }}>
                  <button
                    type="button"
                    disabled={isClosed || busy}
                    onClick={() =>
                      void runCollabAction({ action: 'toggle_checklist', itemId: item.id })
                    }
                    style={{
                      border: 'none',
                      background: 'none',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                      textAlign: 'left',
                      color: 'var(--text)',
                    }}
                  >
                    {item.done ? (
                      <CheckSquare size={16} color="var(--accent)" />
                    ) : (
                      <Square size={16} color="var(--text-soft)" />
                    )}
                    <span
                      style={{
                        textDecoration: item.done ? 'line-through' : 'none',
                        fontSize: '0.85rem',
                      }}
                    >
                      {item.text}
                    </span>
                  </button>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="soft" style={{ fontSize: '0.73rem' }}>{item.assignee}</span>
                    {!isClosed && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ padding: '2px 5px' }}
                        disabled={busy}
                        onClick={() =>
                          void runCollabAction({ action: 'delete_checklist', itemId: item.id })
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {!isClosed && (
            <form onSubmit={handleAddChecklist} className="row" style={{ gap: 6 }}>
              <input
                className="input"
                style={{ flex: 1, fontSize: '0.84rem', padding: '7px 10px' }}
                placeholder="Add shared item (e.g. Train tickets, power bank)..."
                value={newItemText}
                onChange={(e) => setNewItemText(e.target.value)}
              />
              <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>
                Add
              </button>
            </form>
          )}
        </section>

        <section className="card stack" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 7 }}>
            <Megaphone size={17} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: '1.02rem' }}>Group Announcements</h3>
          </div>
          {announcements.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
              No announcements yet. Post departure points, platform updates, or check-in reminders for all members.
            </p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {announcements.map((a) => (
                <div
                  key={a.id}
                  className="card-subtle between"
                  style={{
                    fontSize: '0.84rem',
                    background: 'var(--sunset-soft)',
                    borderColor: 'var(--warning-border)',
                    gap: 8,
                  }}
                >
                  <div>
                    <strong>{a.authorName}:</strong> {a.text}
                  </div>
                  {!isClosed && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ padding: '2px 5px' }}
                      disabled={busy}
                      onClick={() =>
                        void runCollabAction({
                          action: 'delete_announcement',
                          announcementId: a.id,
                        })
                      }
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!isClosed && (
            <form onSubmit={handlePostAnnouncement} className="row" style={{ gap: 6 }}>
              <input
                className="input"
                style={{ flex: 1, fontSize: '0.84rem', padding: '7px 10px' }}
                placeholder="Post live announcement for all members..."
                value={newAnnouncement}
                onChange={(e) => setNewAnnouncement(e.target.value)}
              />
              <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>
                Post
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
