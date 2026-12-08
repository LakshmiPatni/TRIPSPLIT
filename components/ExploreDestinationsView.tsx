'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Heart,
  MapPin,
  Plus,
  Search,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { PREFERENCE_LABEL_MAP } from './PreferenceSelector';
import {
  DESTINATION_CATEGORIES,
  EXPLORE_DESTINATIONS,
  type ExploreCategory,
  type ExploreDestinationItem,
} from './travel-photos';
import type { TripSummary } from './types';

interface ExploreDestinationsViewProps {
  trips: TripSummary[];
  onNotify: (kind: 'error' | 'success', text: string) => void;
  onStartTripToDestination: (city: string, photoUrl: string) => void;
}

export default function ExploreDestinationsView({
  trips,
  onNotify,
  onStartTripToDestination,
}: ExploreDestinationsViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ExploreCategory>('All');
  const [favorites, setFavorites] = useState<string[]>(['dest-jaipur', 'dest-udaipur']);
  const [addingDest, setAddingDest] = useState<ExploreDestinationItem | null>(null);
  const [targetTripId, setTargetTripId] = useState<string>(trips[0]?.id ?? '');
  const [addingStop, setAddingStop] = useState(false);
  const [tripmatePick, setTripmatePick] = useState<ExploreDestinationItem | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem('tripsplit_saved_destinations');
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as string[];
        if (Array.isArray(parsed)) setFavorites(parsed);
      } catch {
        // Ignore malformed localStorage
      }
    }
  }, []);

  useEffect(() => {
    if (!targetTripId && trips[0]?.id) {
      setTargetTripId(trips[0].id);
    }
  }, [trips, targetTripId]);

  function toggleFavorite(dest: ExploreDestinationItem) {
    setFavorites((prev) => {
      const next = prev.includes(dest.id)
        ? prev.filter((id) => id !== dest.id)
        : [...prev, dest.id];
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('tripsplit_saved_destinations', JSON.stringify(next));
      }
      onNotify(
        'success',
        next.includes(dest.id)
          ? `Saved ${dest.city} to your Wishlist.`
          : `Removed ${dest.city} from Wishlist.`,
      );
      return next;
    });
  }

  async function handleShareDestination(dest: ExploreDestinationItem) {
    const shareText = `Check out ${dest.city} (${dest.region}) for our next group adventure on TripSplit! Highlights: ${dest.highlights.join(', ')}`;
    try {
      await navigator.clipboard.writeText(shareText);
      onNotify('success', `Copied ${dest.city} inspiration card to share with friends!`);
    } catch {
      onNotify('success', `${dest.city} ready to share: ${dest.tagline}`);
    }
  }

  async function handleAddStopToTrip() {
    if (!addingDest || !targetTripId) return;
    setAddingStop(true);
    try {
      const res = await fetch(`/api/trips/${targetTripId}/stops`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: addingDest.city,
          stayMinutes: 360,
          notes: `${addingDest.tagline} — Highlights: ${addingDest.highlights.join(', ')}`,
          travelModeToNext: 'car/cab',
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        onNotify('error', data.error || `Could not add ${addingDest.city} to trip`);
        return;
      }
      onNotify('success', `Added ${addingDest.city} to your trip itinerary!`);
      setAddingDest(null);
    } finally {
      setAddingStop(false);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EXPLORE_DESTINATIONS.filter((dest) => {
      if (category !== 'All' && dest.category !== category) return false;
      if (!q) return true;
      return (
        dest.city.toLowerCase().includes(q) ||
        dest.region.toLowerCase().includes(q) ||
        dest.country.toLowerCase().includes(q) ||
        dest.tagline.toLowerCase().includes(q) ||
        dest.highlights.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [query, category]);

  return (
    <div className="stack" style={{ gap: 20 }}>
      {/* Discovery Hero + Search */}
      <section className="card" style={{ background: 'var(--grand-gradient)' }}>
        <div className="between" style={{ gap: 16, flexWrap: 'wrap' }}>
          <div style={{ maxWidth: 600 }}>
            <span className="badge badge-primary" style={{ marginBottom: 8 }}>
              Destination Discovery
            </span>
            <h1 style={{ margin: '0 0 6px', fontSize: '1.65rem' }}>
              Where shall the group wander next?
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: '0.92rem' }}>
              Save favourite spots, browse curated routes, or drop a destination straight into an existing TripSplit itinerary.
            </p>
          </div>
          <div style={{ minWidth: 280, flex: 1, maxWidth: 380 }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-soft)',
                }}
              />
              <input
                className="input"
                style={{ paddingLeft: 36, borderRadius: 999 }}
                placeholder="Search city, region, or attraction..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          {DESTINATION_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`btn btn-sm ${category === cat ? 'btn-primary' : ''}`}
              style={{ borderRadius: 999 }}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {/* Photographic Destination Grid */}
      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 36 }}>
          <p className="muted" style={{ margin: '0 0 12px' }}>
            No curated destinations match &ldquo;{query}&rdquo; right now. You can still plan any city anywhere in the world!
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onStartTripToDestination(query || 'Jaipur', EXPLORE_DESTINATIONS[0].imageUrl)}
          >
            <Plus size={15} /> Create Custom Trip to {query || 'New Destination'}
          </button>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
            gap: 18,
          }}
        >
          {filtered.map((dest) => {
            const isFav = favorites.includes(dest.id);
            return (
              <article key={dest.id} className="dest-photo-card stack" style={{ gap: 0 }}>
                <div style={{ position: 'relative', height: 196, overflow: 'hidden' }}>
                  <img
                    src={dest.imageUrl}
                    alt={`${dest.city}, ${dest.region}`}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background:
                        'linear-gradient(180deg, rgba(41,38,56,0.06) 35%, rgba(41,38,56,0.72) 100%)',
                    }}
                  />
                  <span
                    className="badge"
                    style={{
                      position: 'absolute',
                      top: 12,
                      left: 12,
                      background: 'rgba(255,255,255,0.92)',
                      color: '#292638',
                    }}
                  >
                    {dest.category}
                  </span>
                  <button
                    type="button"
                    aria-label={isFav ? 'Remove from saved' : 'Save destination'}
                    onClick={() => toggleFavorite(dest)}
                    style={{
                      position: 'absolute',
                      top: 10,
                      right: 10,
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'rgba(255,255,255,0.92)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Heart
                      size={16}
                      color={isFav ? '#c94a58' : '#292638'}
                      fill={isFav ? '#c94a58' : 'none'}
                    />
                  </button>
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 12,
                      left: 14,
                      right: 14,
                      color: '#ffffff',
                    }}
                  >
                    <div style={{ fontWeight: 800, fontSize: '1.18rem', lineHeight: 1.2 }}>
                      {dest.city}
                    </div>
                    <div style={{ fontSize: '0.78rem', opacity: 0.9 }}>
                      <MapPin size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                      {dest.region}, {dest.country}
                    </div>
                  </div>
                </div>

                <div style={{ padding: 15 }} className="stack">
                  <p style={{ margin: 0, fontWeight: 600, fontSize: '0.88rem' }}>{dest.tagline}</p>
                  <p className="muted" style={{ margin: 0, fontSize: '0.8rem' }}>
                    {dest.description}
                  </p>

                  <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
                    {dest.bestFor.map((pref) => (
                      <span
                        key={pref}
                        className="badge badge-primary"
                        style={{ fontSize: '0.69rem' }}
                      >
                        {PREFERENCE_LABEL_MAP[pref] ?? pref}
                      </span>
                    ))}
                  </div>

                  <div className="row" style={{ gap: 6, marginTop: 4 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => {
                        if (trips.length > 0) {
                          setAddingDest(dest);
                        } else {
                          onStartTripToDestination(dest.city, dest.imageUrl);
                        }
                      }}
                    >
                      <Plus size={13} /> {trips.length > 0 ? 'Add to Trip' : 'Plan Here'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ background: 'var(--lavender)', color: 'var(--primary)', borderColor: 'var(--primary-border)' }}
                      onClick={() => setTripmatePick(dest)}
                      title="Ask TripMate about this destination"
                    >
                      <Sparkles size={13} /> TripMate
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      title="Share with friends"
                      onClick={() => void handleShareDestination(dest)}
                    >
                      <Share2 size={13} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add Destination to Existing Trip Modal */}
      {addingDest && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setAddingDest(null)}
        >
          <div className="modal-card stack" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="between">
              <h3 style={{ margin: 0 }}>Add {addingDest.city} to a Trip</h3>
              <button type="button" className="btn btn-sm" onClick={() => setAddingDest(null)}>
                <X size={15} />
              </button>
            </div>
            <div className="field">
              <label htmlFor="explore-trip-select">Select existing travel room</label>
              <select
                id="explore-trip-select"
                className="select"
                value={targetTripId}
                onChange={(e) => setTargetTripId(e.target.value)}
              >
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.origin} → {t.destination})
                  </option>
                ))}
              </select>
            </div>
            <div className="between">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const dest = addingDest;
                  setAddingDest(null);
                  onStartTripToDestination(dest.city, dest.imageUrl);
                }}
              >
                Or Start New Trip Instead
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={addingStop || !targetTripId}
                onClick={handleAddStopToTrip}
              >
                <Check size={14} /> {addingStop ? 'Adding Stop...' : 'Add Stop'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick TripMate Destination Brief Modal */}
      {tripmatePick && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setTripmatePick(null)}
        >
          <div className="modal-card stack" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="between">
              <div className="row" style={{ gap: 8 }}>
                <Sparkles size={18} color="var(--primary)" />
                <h3 style={{ margin: 0 }}>TripMate Notes on {tripmatePick.city}</h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setTripmatePick(null)}>
                <X size={15} />
              </button>
            </div>
            <img
              src={tripmatePick.imageUrl}
              alt={tripmatePick.city}
              style={{ width: '100%', height: 150, objectFit: 'cover', borderRadius: 12 }}
            />
            <p style={{ margin: 0, fontSize: '0.9rem' }}>{tripmatePick.description}</p>
            <div className="card-subtle">
              <strong style={{ fontSize: '0.82rem', display: 'block', marginBottom: 4 }}>
                Can&apos;t-miss stops for the group:
              </strong>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {tripmatePick.highlights.map((h) => (
                  <span key={h} className="badge badge-open">{h}</span>
                ))}
              </div>
            </div>
            <div className="between">
              <button type="button" className="btn" onClick={() => setTripmatePick(null)}>
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const pick = tripmatePick;
                  setTripmatePick(null);
                  onStartTripToDestination(pick.city, pick.imageUrl);
                }}
              >
                Plan Group Trip to {tripmatePick.city} →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
