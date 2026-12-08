'use client';

import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { BookOpen, Camera, Heart, MapPin, MessageCircle, Send, Share2, X } from 'lucide-react';
import { getDestinationPhoto } from './travel-photos';
import { compressImageToDataUrl } from './image-compress';
import type { WorkspaceDTO } from './types';

interface SocialTripTabProps {
  workspace: WorkspaceDTO;
  onWorkspaceUpdate: (next: WorkspaceDTO) => void;
  onNotify: (kind: 'error' | 'success', text: string) => void;
}

const REACTIONS = ['❤️', '🔥', '🙌', '📍'] as const;

const POSTCARD_GRADIENTS = [
  'var(--postcard-1)',
  'var(--postcard-2)',
  'var(--postcard-3)',
];

export default function SocialTripTab({
  workspace,
  onWorkspaceUpdate,
  onNotify,
}: SocialTripTabProps) {
  const [caption, setCaption] = useState('');
  const [stopId, setStopId] = useState(workspace.stops[0]?.id ?? '');
  const [imageUrl, setImageUrl] = useState('');
  const [postingMemory, setPostingMemory] = useState(false);

  const [chatText, setChatText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const socialReqSeqRef = useRef(0);
  const [recapOpen, setRecapOpen] = useState(false);

  async function handlePostMemory(e: React.FormEvent) {
    e.preventDefault();
    if (!caption.trim()) return;
    setPostingMemory(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caption,
          stopId: stopId || null,
          imageUrl: imageUrl.trim() || null,
        }),
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onNotify('error', data.error || 'Could not post memory');
        return;
      }
      onWorkspaceUpdate(data);
      setCaption('');
      setImageUrl('');
      onNotify('success', 'Memory shared to the trip feed!');
    } finally {
      setPostingMemory(false);
    }
  }

  async function handleToggleReaction(memoryId: string, emoji: string) {
    const prevWorkspace = workspace;
    const reqSeq = ++socialReqSeqRef.current;
    const uid = workspace.currentUser.userId;
    onWorkspaceUpdate({
      ...workspace,
      memories: workspace.memories.map((m) => {
        if (m.id !== memoryId) return m;
        const currList = m.reactions?.[emoji] ?? [];
        return {
          ...m,
          reactions: {
            ...(m.reactions ?? {}),
            [emoji]: currList.includes(uid)
              ? currList.filter((id) => id !== uid)
              : [...currList, uid],
          },
        };
      }),
    });
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/memories`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memoryId, emoji }),
      });
      if (!res.ok) {
        onWorkspaceUpdate(prevWorkspace);
        return;
      }
      const data = (await res.json()) as WorkspaceDTO;
      if (reqSeq === socialReqSeqRef.current) {
        onWorkspaceUpdate(data);
      }
    } catch {
      onWorkspaceUpdate(prevWorkspace);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, 350_000, 1280);
      setImageUrl(compressed);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Could not process selected photo.',
      );
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    const prevWorkspace = workspace;
    const reqSeq = ++socialReqSeqRef.current;
    setChatText('');
    onWorkspaceUpdate({
      ...workspace,
      messages: [
        ...workspace.messages,
        {
          id: `opt-msg-${reqSeq}`,
          senderUserId: workspace.currentUser.userId,
          senderName: workspace.currentUser.displayName,
          body: trimmed,
          kind: 'chat',
          createdAt: new Date().toISOString(),
        },
      ],
    });
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: trimmed }),
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onWorkspaceUpdate(prevWorkspace);
        setChatText(trimmed);
        onNotify('error', data.error || 'Could not send message');
        return;
      }
      if (reqSeq === socialReqSeqRef.current) {
        onWorkspaceUpdate(data);
      }
    } catch {
      onWorkspaceUpdate(prevWorkspace);
      setChatText(trimmed);
      onNotify('error', 'Network error while sending message.');
    } finally {
      setSendingChat(false);
    }
  }

  return (
    <div className="grid-2" style={{ alignItems: 'start' }}>
      {/* Instagram-style Memories Feed */}
      <section className="stack" style={{ gap: 14 }}>
        <div className="card stack" style={{ gap: 12 }}>
          <div className="between" style={{ gap: 10 }}>
            <div className="row" style={{ gap: 8 }}>
              <Camera size={19} color="var(--primary)" />
              <h2 style={{ margin: 0, fontSize: '1.14rem' }}>Polaroid Memories &amp; Trip Scrapbook</h2>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'var(--lavender)', color: 'var(--primary)', borderColor: 'var(--primary-border)' }}
              onClick={() => setRecapOpen(true)}
            >
              <BookOpen size={14} /> Trip Recap ({workspace.memories.length})
            </button>
          </div>

          <form onSubmit={handlePostMemory} className="stack" style={{ gap: 10 }}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="mem-stop">Tag Stop</label>
                <select
                  id="mem-stop"
                  className="select"
                  value={stopId}
                  onChange={(e) => setStopId(e.target.value)}
                >
                  {workspace.stops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="mem-photo">Photo URL or Upload (optional)</label>
                <input
                  id="mem-photo"
                  className="input"
                  placeholder="https://... or upload below"
                  value={imageUrl.startsWith('data:') ? 'Uploaded image ready' : imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="mem-caption">Caption / Moment</label>
              <textarea
                id="mem-caption"
                rows={2}
                className="textarea"
                placeholder="Share a moment, chai spot, or sunset memory..."
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                required
              />
            </div>

            <div className="between">
              <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                <Camera size={14} /> Upload Photo
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleFileUpload}
                />
              </label>

              <button type="submit" className="btn btn-primary" disabled={postingMemory}>
                {postingMemory ? 'Posting...' : 'Post Memory'}
              </button>
            </div>
          </form>
        </div>

        {workspace.memories.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              No memories posted yet. Share the first travel moment!
            </p>
          </div>
        ) : (
          workspace.memories.map((mem, idx) => (
            <motion.article
              key={mem.id}
              className="polaroid-card stack"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              style={{ gap: 10 }}
            >
              <div className="between">
                <div className="row" style={{ gap: 9 }}>
                  <div className="avatar" style={{ width: 32, height: 32, fontSize: '0.75rem' }}>
                    {mem.authorName
                      .split(/\s+/)
                      .map((p) => p[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div>
                    <strong style={{ fontSize: '0.92rem' }}>{mem.authorName}</strong>
                    <div className="soft" style={{ fontSize: '0.75rem' }}>
                      <MapPin size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                      {mem.stopName}
                    </div>
                  </div>
                </div>
                <span className="soft" style={{ fontSize: '0.75rem' }}>
                  {new Date(mem.createdAt).toLocaleDateString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    day: '2-digit',
                    month: 'short',
                  })}
                </span>
              </div>

              {mem.imageUrl ? (
                <div style={{ padding: 6, background: '#FAF8F3', borderRadius: 12, border: '1px solid var(--border)' }}>
                  <img
                    src={mem.imageUrl}
                    alt={mem.caption}
                    style={{
                      width: '100%',
                      maxHeight: 280,
                      objectFit: 'cover',
                      borderRadius: 9,
                      display: 'block',
                    }}
                  />
                </div>
              ) : (
                <div
                  style={{
                    background: POSTCARD_GRADIENTS[idx % POSTCARD_GRADIENTS.length],
                    borderRadius: 12,
                    padding: '20px 16px',
                    fontSize: '0.98rem',
                    fontWeight: 600,
                    color: 'var(--text)',
                    border: '1px solid var(--border)',
                  }}
                >
                  &ldquo;{mem.caption}&rdquo;
                </div>
              )}

              {mem.imageUrl && (
                <p style={{ margin: 0, fontSize: '0.9rem' }}>
                  <strong>{mem.authorName}</strong> {mem.caption}
                </p>
              )}

              <div className="row" style={{ gap: 6 }}>
                {REACTIONS.map((emoji) => {
                  const users = mem.reactions[emoji] ?? [];
                  const reacted = users.includes(workspace.currentUser.userId);
                  return (
                    <button
                      key={emoji}
                      type="button"
                      className={`btn btn-sm ${reacted ? 'btn-primary' : ''}`}
                      onClick={() => handleToggleReaction(mem.id, emoji)}
                    >
                      {emoji} {users.length > 0 ? users.length : ''}
                    </button>
                  );
                })}
                <span className="soft" style={{ fontSize: '0.76rem', marginLeft: 'auto' }}>
                  <Heart size={12} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                  {Object.values(mem.reactions).reduce((acc, a) => acc + a.length, 0)} reactions
                </span>
              </div>
            </motion.article>
          ))
        )}
      </section>

      {/* Group Chat Panel */}
      <section className="card stack" style={{ gap: 12 }}>
        <div className="between">
          <div className="row" style={{ gap: 8 }}>
            <MessageCircle size={18} color="#4338ca" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Room Group Chat</h2>
          </div>
          <span className="badge badge-open">{workspace.messages.length} messages</span>
        </div>

        <div
          className="card-subtle stack"
          style={{
            minHeight: 280,
            maxHeight: 420,
            overflowY: 'auto',
            gap: 10,
            padding: 12,
          }}
        >
          {workspace.messages.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
              Coordinate meetups, train timings, and food stops here.
            </p>
          ) : (
            workspace.messages.map((msg) => {
              const isMe = msg.senderUserId === workspace.currentUser.userId;
              return (
                <div
                  key={msg.id}
                  style={{
                    alignSelf: isMe ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    background: isMe ? 'var(--primary)' : 'var(--surface)',
                    color: isMe ? '#ffffff' : 'var(--text)',
                    border: isMe ? 'none' : '1px solid var(--border)',
                    borderRadius: 13,
                    padding: '9px 12px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      opacity: 0.78,
                      marginBottom: 2,
                    }}
                  >
                    {msg.senderName} •{' '}
                    {new Date(msg.createdAt).toLocaleTimeString('en-IN', {
                      timeZone: 'Asia/Kolkata',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                  <div style={{ fontSize: '0.88rem' }}>{msg.body}</div>
                </div>
              );
            })
          )}
        </div>

        <form onSubmit={handleSendMessage} className="row" style={{ flexWrap: 'nowrap' }}>
          <input
            aria-label="Send message to room"
            className="input"
            placeholder="Message your trip squad..."
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={sendingChat || !chatText.trim()}
          >
            <Send size={15} />
          </button>
        </form>
      </section>

      {/* Trip Recap Scrapbook Modal */}
      {recapOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setRecapOpen(false)}
        >
          <div
            className="modal-card stack"
            style={{ maxWidth: 640, maxHeight: '88vh', overflowY: 'auto', gap: 14 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="between">
              <div className="row" style={{ gap: 8 }}>
                <BookOpen size={19} color="var(--primary)" />
                <h3 style={{ margin: 0 }}>{workspace.trip.name} — Trip Recap</h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setRecapOpen(false)}>
                <X size={15} />
              </button>
            </div>

            <div style={{ position: 'relative', height: 150, borderRadius: 14, overflow: 'hidden' }}>
              <img
                src={getDestinationPhoto(workspace.trip.destination, workspace.trip.coverImageUrl)}
                alt={workspace.trip.name}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(180deg, transparent 25%, rgba(41,38,56,0.78) 100%)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  padding: 14,
                  color: '#fff',
                }}
              >
                <div style={{ fontWeight: 800, fontSize: '1.15rem' }}>
                  {workspace.trip.origin} → {workspace.trip.destination}
                </div>
                <div style={{ fontSize: '0.8rem', opacity: 0.9 }}>
                  {workspace.overview.dayCount} days • {workspace.stops.length} stops • {workspace.members.length} travellers • {workspace.memories.length} memories
                </div>
              </div>
            </div>

            <div className="grid-2" style={{ gap: 10 }}>
              {workspace.memories.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>Post photos or postcards to build your group scrapbook!</p>
              ) : (
                workspace.memories.slice(0, 6).map((m) => (
                  <div key={m.id} className="polaroid-card stack" style={{ gap: 6 }}>
                    {m.imageUrl && (
                      <img
                        src={m.imageUrl}
                        alt={m.caption}
                        style={{ width: '100%', height: 110, objectFit: 'cover', borderRadius: 8 }}
                      />
                    )}
                    <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>&ldquo;{m.caption}&rdquo;</div>
                    <div className="soft" style={{ fontSize: '0.72rem' }}>
                      {m.authorName} • {m.stopName}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="between">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const summary = `${workspace.trip.name} (${workspace.trip.origin} -> ${workspace.trip.destination}): ${workspace.stops.map((s) => s.name).join(' -> ')} | ${workspace.memories.length} shared memories!`;
                  void navigator.clipboard?.writeText(summary);
                  onNotify('success', 'Copied Trip Recap summary to share with friends!');
                }}
              >
                <Share2 size={14} /> Copy Recap to Share
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setRecapOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
