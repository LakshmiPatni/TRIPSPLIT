'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Compass, Sparkles, Utensils, X } from 'lucide-react';
import type { SuggestionResponse, WorkspaceDTO, WorkspaceStop } from './types';

interface StopStoriesBarProps {
  workspace: WorkspaceDTO;
}

export default function StopStoriesBar({ workspace }: StopStoriesBarProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [guide, setGuide] = useState<SuggestionResponse | null>(null);
  const [loadingGuide, setLoadingGuide] = useState(false);

  const stops = workspace.stops;
  if (stops.length === 0) return null;

  const activeStop: WorkspaceStop | null =
    activeIndex !== null ? stops[activeIndex] ?? null : null;

  async function openStory(idx: number) {
    const stop = stops[idx];
    if (!stop) return;
    setActiveIndex(idx);

    const cached = workspace.savedSuggestions.find(
      (s) =>
        s.stopId === stop.id ||
        s.stopName.toLowerCase() === stop.name.toLowerCase(),
    );
    if (cached) {
      setGuide({ source: cached.source, items: cached.items, notice: cached.notice });
      return;
    }

    setGuide(null);
    setLoadingGuide(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/suggestions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stopName: stop.name, stopId: stop.id }),
      });
      if (res.ok) {
        const data = (await res.json()) as SuggestionResponse;
        setGuide(data);
      }
    } finally {
      setLoadingGuide(false);
    }
  }

  const stopMemories = activeStop
    ? workspace.memories.filter(
        (m) =>
          m.stopId === activeStop.id ||
          m.stopName.toLowerCase() === activeStop.name.toLowerCase(),
      )
    : [];

  return (
    <>
      <div className="stories-bar" aria-label="Trip Stop Stories">
        {stops.map((stop, idx) => (
          <button
            key={stop.id}
            type="button"
            className="story-item"
            onClick={() => openStory(idx)}
          >
            <span className="story-ring">
              <span className="story-ring-inner">
                {stop.name.slice(0, 2).toUpperCase()}
              </span>
            </span>
            <span
              style={{
                fontSize: '0.75rem',
                fontWeight: 700,
                color: 'var(--text)',
                maxWidth: 74,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {idx + 1}. {stop.name}
            </span>
          </button>
        ))}
      </div>

      <AnimatePresence>
        {activeStop && activeIndex !== null && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActiveIndex(null)}
          >
            <motion.div
              className="modal-card"
              style={{
                maxWidth: 460,
                background:
                  'linear-gradient(160deg, #0f172a 0%, #1e1b4b 55%, #431407 100%)',
                color: '#ffffff',
                border: '1px solid rgba(255,255,255,0.16)',
              }}
              initial={{ scale: 0.92, y: 24, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.92, y: 24, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Story Progress Bars */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))`,
                  gap: 5,
                  marginBottom: 14,
                }}
              >
                {stops.map((s, i) => (
                  <div
                    key={s.id}
                    style={{
                      height: 3,
                      borderRadius: 99,
                      background:
                        i <= activeIndex ? '#ffffff' : 'rgba(255,255,255,0.25)',
                    }}
                  />
                ))}
              </div>

              <div className="between" style={{ marginBottom: 14 }}>
                <div>
                  <div style={{ fontSize: '0.76rem', opacity: 0.78, fontWeight: 600 }}>
                    STOP {activeIndex + 1} OF {stops.length}
                  </div>
                  <h3 style={{ margin: 0, fontSize: '1.35rem' }}>{activeStop.name}</h3>
                </div>

                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={activeIndex === 0}
                    onClick={() => openStory(activeIndex - 1)}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={activeIndex === stops.length - 1}
                    onClick={() => openStory(activeIndex + 1)}
                  >
                    <ChevronRight size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setActiveIndex(null)}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              <div className="stack" style={{ gap: 12 }}>
                {activeStop.notes && (
                  <div
                    style={{
                      background: 'rgba(255,255,255,0.1)',
                      borderRadius: 12,
                      padding: 12,
                      fontSize: '0.88rem',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {activeStop.notes}
                  </div>
                )}

                <div
                  style={{
                    background: 'rgba(255,255,255,0.08)',
                    borderRadius: 12,
                    padding: 12,
                  }}
                >
                  <div className="row" style={{ gap: 6, marginBottom: 8 }}>
                    <Sparkles size={15} color="#fb923c" />
                    <strong style={{ fontSize: '0.9rem' }}>
                      AI Highlights for {activeStop.name}
                    </strong>
                  </div>
                  {loadingGuide ? (
                    <div style={{ fontSize: '0.84rem', opacity: 0.8 }}>
                      Discovering local food &amp; sights...
                    </div>
                  ) : guide ? (
                    <div className="stack" style={{ gap: 8 }}>
                      {guide.items.slice(0, 4).map((item, idx) => (
                        <div key={idx} className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
                          {item.kind === 'food' ? (
                            <Utensils size={14} color="#fb923c" style={{ marginTop: 3 }} />
                          ) : (
                            <Compass size={14} color="#34d399" style={{ marginTop: 3 }} />
                          )}
                          <div style={{ fontSize: '0.84rem' }}>
                            <strong>{item.title}:</strong>{' '}
                            <span style={{ opacity: 0.85 }}>{item.detail}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                {stopMemories.length > 0 && (
                  <div className="stack" style={{ gap: 8 }}>
                    <strong style={{ fontSize: '0.88rem' }}>Squad Memories Here</strong>
                    {stopMemories.map((mem) => (
                      <div
                        key={mem.id}
                        style={{
                          background: 'rgba(255,255,255,0.12)',
                          borderRadius: 12,
                          padding: 10,
                          fontSize: '0.84rem',
                        }}
                      >
                        <strong>{mem.authorName}:</strong> {mem.caption}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
