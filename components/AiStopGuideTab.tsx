'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  Compass,
  Lightbulb,
  Plus,
  Sparkles,
  Utensils,
} from 'lucide-react';
import type { SuggestionItem, SuggestionResponse, WorkspaceDTO } from './types';

interface AiStopGuideTabProps {
  workspace: WorkspaceDTO;
  onWorkspaceUpdate: (next: WorkspaceDTO) => void;
  onError: (message: string | null) => void;
}

const VIBE_TAGS = [
  'Local Street Food',
  'Must-Visit Sightseeing',
  'Budget Friendly',
  'Hidden Gems',
] as const;

export default function AiStopGuideTab({
  workspace,
  onWorkspaceUpdate,
  onError,
}: AiStopGuideTabProps) {
  const isClosed = workspace.trip.status === 'closed';
  const stops = workspace.stops;

  const defaultStop = stops[1] ?? stops[0] ?? null;

  const [selectedStopId, setSelectedStopId] = useState<string>(defaultStop?.id ?? '');
  const [customStopName, setCustomStopName] = useState<string>(defaultStop?.name ?? '');
  const [selectedVibes, setSelectedVibes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SuggestionResponse | null>(() => {
    if (!defaultStop) return null;
    const saved = workspace.savedSuggestions.find(
      (s) =>
        s.stopId === defaultStop.id ||
        s.stopName.toLowerCase() === defaultStop.name.toLowerCase(),
    );
    if (!saved) return null;
    if (workspace.aiConfigured && saved.source === 'curated') return null;
    return { source: saved.source, items: saved.items, notice: saved.notice };
  });
  const [addedKeys, setAddedKeys] = useState<Record<string, boolean>>({});
  const [addingKey, setAddingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedStopId && stops.length > 0) {
      setSelectedStopId(stops[0].id);
      setCustomStopName(stops[0].name);
    }
  }, [stops, selectedStopId]);

  const targetStop = stops.find((s) => s.id === selectedStopId) ?? null;

  function toggleVibe(vibe: string) {
    setSelectedVibes((prev) =>
      prev.includes(vibe) ? prev.filter((v) => v !== vibe) : [...prev, vibe],
    );
  }

  async function fetchGuide(nameToQuery: string) {
    if (!nameToQuery.trim()) return;
    onError(null);
    setLoading(true);
    setAddedKeys({});
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/suggestions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stopName: nameToQuery.trim(),
          stopId: targetStop?.id ?? null,
          vibes: selectedVibes,
        }),
      });
      const data = (await res.json()) as SuggestionResponse & { error?: string };
      if (!res.ok) {
        onError(data.error || 'Could not load stop guide');
        return;
      }
      setResult(data);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddToNotes(item: SuggestionItem, key: string) {
    if (!targetStop || isClosed) return;
    onError(null);
    setAddingKey(key);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/stops/${targetStop.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appendNote: `${item.title} (${item.kind.replace('_', ' ')}): ${item.detail}`,
          }),
        },
      );
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onError(data.error || 'Could not update stop notes');
        return;
      }
      onWorkspaceUpdate(data);
      setAddedKeys((prev) => ({ ...prev, [key]: true }));
    } finally {
      setAddingKey(null);
    }
  }

  const foodItems = result?.items.filter((i) => i.kind === 'food') ?? [];
  const placeItems = result?.items.filter((i) => i.kind === 'place') ?? [];
  const tipItems = result?.items.filter((i) => i.kind === 'travel_tip') ?? [];

  function renderSection(
    sectionTitle: string,
    icon: React.ReactNode,
    items: SuggestionItem[],
  ) {
    if (items.length === 0) return null;
    return (
      <section className="stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 7 }}>
          {icon}
          <h3 style={{ margin: 0, fontSize: '1.02rem' }}>{sectionTitle}</h3>
        </div>
        <div className="grid-3">
          {items.map((item, idx) => {
            const key = `${item.kind}-${item.title}-${idx}`;
            const isAdded = Boolean(addedKeys[key]);
            return (
              <div
                key={key}
                className="card stack"
                style={{ justifyContent: 'space-between' }}
              >
                <div className="stack" style={{ gap: 7 }}>
                  <strong style={{ fontSize: '1rem' }}>{item.title}</strong>
                  <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
                    {item.detail}
                  </p>
                </div>

                {targetStop && (
                  <button
                    type="button"
                    className={`btn btn-sm ${isAdded ? 'btn-accent' : ''}`}
                    disabled={isClosed || isAdded || addingKey === key}
                    onClick={() => handleAddToNotes(item, key)}
                    style={{ marginTop: 10, width: '100%' }}
                  >
                    {isAdded ? (
                      <>
                        <Check size={14} /> Saved to {targetStop.name} Notes
                      </>
                    ) : addingKey === key ? (
                      'Saving...'
                    ) : (
                      <>
                        <Plus size={14} /> Save to Stop Notes
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card stack" style={{ gap: 14 }}>
        <div className="between">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              AI Stop Food &amp; Activity Guide
            </h2>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.86rem' }}>
              Discovery only — never touches balances or splits. Uses{' '}
              <span className="mono">GEMINI_API_KEY</span> with automatic offline fallback.
            </p>
          </div>
          {result && (
            <span className={`badge ${result.source === 'ai' ? 'badge-open' : 'badge-warn'}`}>
              {result.source === 'ai' ? 'Gemini AI' : 'Curated Offline Guide'}
            </span>
          )}
        </div>

        <div className="grid-2" style={{ alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="guide-stop-select">Route Stop</label>
            <select
              id="guide-stop-select"
              className="select"
              value={selectedStopId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedStopId(id);
                const found = stops.find((s) => s.id === id);
                if (found) {
                  setCustomStopName(found.name);
                  const saved = workspace.savedSuggestions.find(
                    (s) =>
                      s.stopId === found.id ||
                      s.stopName.toLowerCase() === found.name.toLowerCase(),
                  );
                  setResult(
                    saved
                      ? { source: saved.source, items: saved.items, notice: saved.notice }
                      : null,
                  );
                }
              }}
            >
              {stops.length === 0 && <option value="">No stops on route yet</option>}
              {stops.map((s, idx) => (
                <option key={s.id} value={s.id}>
                  {idx + 1}. {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="guide-stop-query">Destination Name</label>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input
                id="guide-stop-query"
                className="input"
                placeholder={`e.g. ${stops[1]?.name ?? stops[0]?.name ?? workspace.trip.destination ?? 'Varanasi'}`}
                value={customStopName}
                onChange={(e) => setCustomStopName(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading || !customStopName.trim()}
                onClick={() => fetchGuide(customStopName)}
                style={{ whiteSpace: 'nowrap' }}
              >
                <Sparkles size={15} />
                {loading ? 'Loading...' : 'Get Guide'}
              </button>
            </div>
          </div>
        </div>

        {/* Optional Vibe Tags */}
        <div className="row" style={{ gap: 6 }}>
          <span className="soft" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
            Vibe tags (optional):
          </span>
          {VIBE_TAGS.map((vibe) => {
            const active = selectedVibes.includes(vibe);
            return (
              <button
                key={vibe}
                type="button"
                className={`btn btn-sm ${active ? 'btn-accent' : ''}`}
                onClick={() => toggleVibe(vibe)}
              >
                {vibe}
              </button>
            );
          })}
        </div>
      </div>

      {result?.notice && (
        <div className="alert alert-info">
          <span>{result.notice}</span>
        </div>
      )}

      {!result && (
        <div className="card-subtle">
          <div className="between">
            <span className="muted" style={{ fontSize: '0.9rem' }}>
              Select any stop along{' '}
              <strong>{workspace.trip.origin} → {workspace.trip.destination}</strong> and click{' '}
              <strong>Get Guide</strong>.
            </span>
            {customStopName && (
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => fetchGuide(customStopName)}
              >
                Explore {customStopName}
              </button>
            )}
          </div>
        </div>
      )}

      {result && (
        <div className="stack" style={{ gap: 18 }}>
          {renderSection(
            'What to Eat',
            <Utensils size={18} color="#ea580c" />,
            foodItems,
          )}
          {renderSection(
            'Things to Do',
            <Compass size={18} color="#059669" />,
            placeItems,
          )}
          {renderSection(
            'Local Travel Tips',
            <Lightbulb size={18} color="#4338ca" />,
            tipItems,
          )}
        </div>
      )}

      {targetStop && targetStop.notes && (
        <div className="card">
          <strong style={{ fontSize: '0.92rem' }}>
            Current Notes for {targetStop.name}
          </strong>
          <pre
            style={{
              margin: '8px 0 0',
              whiteSpace: 'pre-wrap',
              fontFamily: 'inherit',
              fontSize: '0.86rem',
              color: 'var(--text-muted)',
            }}
          >
            {targetStop.notes}
          </pre>
        </div>
      )}
    </div>
  );
}
