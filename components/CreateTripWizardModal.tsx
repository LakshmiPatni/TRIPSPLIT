'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  MapPin,
  Plus,
  Sparkles,
  Train,
  Trash2,
  X,
} from 'lucide-react';
import { TRAVEL_MODES, type TravelMode } from '../src/domain/types';
import PreferenceSelector from './PreferenceSelector';
import { CURRENCY_OPTIONS, getDestinationPhoto } from './travel-photos';
import type { TravelPreference } from './types';

interface CreateTripWizardModalProps {
  open: boolean;
  defaultCurrency: string;
  initialDestination?: string;
  initialCoverUrl?: string;
  onClose: () => void;
  onCreated: (tripId: string) => void;
  onError: (msg: string) => void;
}

const WIZARD_STEPS = [
  '1. Where are we going?',
  '2. When are we travelling?',
  '3. Who is joining?',
  '4. Approximate budget',
  '5. Vibe & TripMate setup',
] as const;

export default function CreateTripWizardModal({
  open,
  defaultCurrency,
  initialDestination = '',
  initialCoverUrl = '',
  onClose,
  onCreated,
  onError,
}: CreateTripWizardModalProps) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState(initialDestination);
  const [coverUrl, setCoverUrl] = useState(initialCoverUrl);
  const [primaryMode, setPrimaryMode] = useState<TravelMode>('train');
  const [extraStops, setExtraStops] = useState<{ name: string; mode: TravelMode }[]>([]);
  const [stopDraft, setStopDraft] = useState('');
  const [stopModeDraft, setStopModeDraft] = useState<TravelMode>('car/cab');

  const [startDate, setStartDate] = useState('2026-12-15');
  const [endDate, setEndDate] = useState('2026-12-20');
  const [flexibleDates, setFlexibleDates] = useState(false);

  const [inviteEmails, setInviteEmails] = useState('');
  const [baseCurrency, setBaseCurrency] = useState(defaultCurrency || 'INR');
  const [estimatedBudget, setEstimatedBudget] = useState('');

  const [preferences, setPreferences] = useState<TravelPreference[]>([]);
  const [tripmateSuggestions, setTripmateSuggestions] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setBaseCurrency(defaultCurrency || 'INR');
    setName(initialDestination ? `${initialDestination} Getaway` : '');
    setOrigin('');
    setDestination(initialDestination);
    setCoverUrl(
      initialCoverUrl || (initialDestination ? getDestinationPhoto(initialDestination) : ''),
    );
    setPrimaryMode('train');
    setExtraStops([]);
    setStopDraft('');
    setStopModeDraft('car/cab');
    setInviteEmails('');
    setEstimatedBudget('');
    setPreferences([]);
    setTripmateSuggestions([]);
  }, [open, defaultCurrency, initialDestination, initialCoverUrl]);

  if (!open) return null;

  const previewCover = getDestinationPhoto(
    destination || origin || 'India',
    coverUrl.trim() || null,
  );

  function addExtraStop() {
    const clean = stopDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    setExtraStops((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.name.toLowerCase() === clean.toLowerCase()) return prev;
      return [...prev, { name: clean, mode: stopModeDraft }];
    });
    setStopDraft('');
  }

  function generateTripmateDraft() {
    const dest = destination.trim() || 'your destination';
    const picks: string[] = [];
    if (preferences.includes('historical')) picks.push(`Morning heritage & iconic landmark walk in ${dest}`);
    if (preferences.includes('nature')) picks.push(`Scenic riverside / viewpoint stroll in ${dest}`);
    if (preferences.includes('food')) picks.push(`Evening local street food & traditional dinner in ${dest}`);
    if (preferences.includes('shopping')) picks.push(`Afternoon local craft & bazaar walk in ${dest}`);
    if (preferences.includes('adventure')) picks.push(`Morning outdoor trail / local excursion near ${dest}`);
    if (preferences.includes('relaxation')) picks.push(`Golden-hour ghat / sunset unwind in ${dest}`);
    if (preferences.includes('nightlife')) picks.push(`Evening promenade & lively cafe crawl in ${dest}`);
    if (preferences.includes('budget_friendly')) picks.push(`Free walking circuit & budget local eateries in ${dest}`);
    if (picks.length === 0) {
      picks.push(`Scenic arrival & local tea stop in ${dest}`);
      picks.push(`Group sunset viewpoint & local dinner in ${dest}`);
    }
    setTripmateSuggestions(picks.slice(0, 4));
  }

  async function handleFinishCreate() {
    setCreating(true);
    try {
      const res = await fetch('/api/trips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim() || `${destination.trim() || 'Adventure'} Trip`,
          origin: origin.trim(),
          destination: destination.trim(),
          startDate,
          endDate,
          baseCurrency: baseCurrency.trim().toUpperCase(),
          estimatedBudget: estimatedBudget.trim() || undefined,
          coverImageUrl: coverUrl.trim() || getDestinationPhoto(destination || origin),
          initialTravelMode: primaryMode,
          destinationNotes:
            tripmateSuggestions.length > 0
              ? `TripMate Ideas: ${tripmateSuggestions.join(' | ')}`
              : undefined,
          preferences,
        }),
      });
      const data = (await res.json()) as {
        tripId?: string;
        inviteToken?: string;
        error?: string;
      };
      if (!res.ok || !data.tripId) {
        onError(data.error || 'Could not create trip');
        return;
      }

      const tripId = data.tripId;
      if (data.inviteToken && typeof window !== 'undefined') {
        window.localStorage.setItem(`tripsplit_invite_${tripId}`, data.inviteToken);
      }

      // Insert real city intermediate stops cleanly between Origin and Destination with spaced schedules & modes
      const startMs = new Date(`${startDate}T10:00:00`).getTime();
      const endMs = new Date(`${endDate}T10:00:00`).getTime();
      const totalSpanMs = Math.max(86_400_000, endMs - startMs);

      for (let i = 0; i < extraStops.length; i += 1) {
        const s = extraStops[i];
        const ratio = (i + 1) / (extraStops.length + 1);
        const arrDate = new Date(startMs + Math.round(totalSpanMs * ratio));
        const depDate = new Date(arrDate.getTime() + 6 * 3_600_000);
        await fetch(`/api/trips/${tripId}/stops`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: s.name,
            insertAt: i + 1,
            plannedArrival: Number.isNaN(arrDate.getTime()) ? undefined : arrDate.toISOString(),
            plannedDeparture: Number.isNaN(depDate.getTime()) ? undefined : depDate.toISOString(),
            stayMinutes: 360,
            notes: 'Planned stop along route',
            incomingTravelMode: i === 0 ? primaryMode : extraStops[i - 1].mode,
            travelModeToNext: s.mode,
          }),
        }).catch(() => {});
      }

      // Send optional friend invites
      const emails = inviteEmails
        .split(/[,\n]+/)
        .map((x) => x.trim())
        .filter((x) => x.includes('@'));
      for (const em of emails) {
        await fetch(`/api/trips/${tripId}/members`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'invite', email: em, displayName: em.split('@')[0] }),
        }).catch(() => {});
      }

      onCreated(tripId);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-card stack"
        style={{ maxWidth: 610, maxHeight: '90vh', overflowY: 'auto', gap: 16 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="between">
          <div>
            <span className="badge badge-primary" style={{ marginBottom: 4 }}>
              Step {step + 1} of 5
            </span>
            <h2 style={{ margin: 0, fontSize: '1.22rem' }}>{WIZARD_STEPS[step]}</h2>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Step Progress Bar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
          {WIZARD_STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx)}
              style={{
                height: 6,
                borderRadius: 99,
                border: 'none',
                cursor: 'pointer',
                background: idx <= step ? 'var(--primary)' : 'var(--border)',
              }}
              aria-label={label}
            />
          ))}
        </div>

        {step === 0 && (
          <div className="stack" style={{ gap: 12 }}>
            <div style={{ position: 'relative', height: 132, borderRadius: 14, overflow: 'hidden' }}>
              <img
                src={previewCover}
                alt="Destination preview"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(180deg, transparent 35%, rgba(41,38,56,0.68) 100%)',
                  display: 'flex',
                  alignItems: 'flex-end',
                  padding: 12,
                  color: '#fff',
                  fontWeight: 700,
                }}
              >
                {name || `${destination || 'Your Next Adventure'}`}
              </div>
            </div>

            <div className="field">
              <label htmlFor="wiz-name">Trip Name</label>
              <input
                id="wiz-name"
                className="input"
                placeholder="e.g. Winter in Rajasthan"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="wiz-origin">Starting From (Origin)</label>
                <input
                  id="wiz-origin"
                  className="input"
                  placeholder="e.g. Delhi"
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="wiz-dest">Main Destination</label>
                <input
                  id="wiz-dest"
                  className="input"
                  placeholder="e.g. Jaipur"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="wiz-primary-mode">
                <Train size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                Primary Transport Mode (from {origin || 'Origin'} onwards)
              </label>
              <select
                id="wiz-primary-mode"
                className="select"
                value={primaryMode}
                onChange={(e) => setPrimaryMode(e.target.value as TravelMode)}
              >
                {TRAVEL_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>Intermediate Stops &amp; Outbound Transport Mode (optional)</label>
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="input"
                  style={{ flex: 2 }}
                  placeholder="e.g. Ajmer, Pushkar..."
                  value={stopDraft}
                  onChange={(e) => setStopDraft(e.target.value)}
                />
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 115 }}
                  aria-label="Intermediate stop outbound mode"
                  value={stopModeDraft}
                  onChange={(e) => setStopModeDraft(e.target.value as TravelMode)}
                >
                  {TRAVEL_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-sm" onClick={addExtraStop}>
                  <Plus size={14} /> Add
                </button>
              </div>
              {extraStops.length > 0 && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                  {extraStops.map((s, i) => (
                    <span key={`${s.name}-${i}`} className="badge badge-open">
                      <MapPin size={11} /> {s.name} ({s.mode})
                      <button
                        type="button"
                        style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0 }}
                        onClick={() => setExtraStops((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <span className="soft" style={{ fontSize: '0.75rem' }}>
                TripMate AI automatically reviews your transport modes right after creation for best fares &amp; route ideas.
              </span>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="stack" style={{ gap: 12 }}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="wiz-start">Start Date</label>
                <input
                  id="wiz-start"
                  type="date"
                  className="input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="wiz-end">End Date</label>
                <input
                  id="wiz-end"
                  type="date"
                  className="input"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </div>
            <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: '0.88rem' }}>
              <input
                type="checkbox"
                checked={flexibleDates}
                onChange={(e) => setFlexibleDates(e.target.checked)}
              />
              <span>Our travel dates are flexible (+/- 2 days — group can adjust anytime)</span>
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="stack" style={{ gap: 12 }}>
            <div className="field">
              <label htmlFor="wiz-invites">
                Invite Friends by Email (optional, comma-separated — you also get a 6-digit code &amp; link)
              </label>
              <textarea
                id="wiz-invites"
                className="textarea"
                rows={3}
                placeholder="riya@example.com, karan@example.com"
                value={inviteEmails}
                onChange={(e) => setInviteEmails(e.target.value)}
              />
            </div>
            <div className="card-subtle" style={{ fontSize: '0.83rem' }}>
              Prefer adding someone without signing up right away? Once inside your room, you can add <strong>Guest Profiles</strong> or share the 6-digit join code anytime.
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="stack" style={{ gap: 12 }}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="wiz-curr">Trip Currency</label>
                <select
                  id="wiz-curr"
                  className="select"
                  value={baseCurrency}
                  onChange={(e) => setBaseCurrency(e.target.value)}
                >
                  {CURRENCY_OPTIONS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="wiz-budget">Approximate Group Budget ({baseCurrency})</label>
                <input
                  id="wiz-budget"
                  className="input mono"
                  placeholder="e.g. 25000"
                  value={estimatedBudget}
                  onChange={(e) => setEstimatedBudget(e.target.value)}
                />
              </div>
            </div>
            <div className="card-subtle" style={{ fontSize: '0.83rem' }}>
              TripSplit tracks spending quietly in the background and lets you know simply: <em>&ldquo;At this pace, you&apos;ll stay within your budget.&rdquo;</em>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="stack" style={{ gap: 14 }}>
            <PreferenceSelector
              value={preferences}
              onChange={setPreferences}
              label="What kind of adventure is the group excited for?"
            />

            <div
              className="card-subtle stack"
              style={{ gap: 8, background: 'var(--ai-card-gradient)', borderColor: 'var(--primary-border)' }}
            >
              <div className="between" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 6 }}>
                  <Sparkles size={16} color="var(--primary)" />
                  <strong style={{ fontSize: '0.88rem' }}>Optional TripMate Draft Ideas</strong>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ background: 'var(--surface)' }}
                  onClick={generateTripmateDraft}
                >
                  Generate Ideas
                </button>
              </div>
              {tripmateSuggestions.length > 0 && (
                <div className="stack" style={{ gap: 6 }}>
                  {tripmateSuggestions.map((idea, idx) => (
                    <div key={idx} className="row" style={{ gap: 6 }}>
                      <input
                        className="input"
                        style={{ fontSize: '0.82rem', padding: '6px 9px' }}
                        value={idea}
                        onChange={(e) =>
                          setTripmateSuggestions((prev) =>
                            prev.map((v, i) => (i === idx ? e.target.value : v)),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          setTripmateSuggestions((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="between" style={{ paddingTop: 4 }}>
          <button
            type="button"
            className="btn"
            onClick={() => (step === 0 ? onClose() : setStep((s) => s - 1))}
          >
            <ArrowLeft size={15} /> {step === 0 ? 'Cancel' : 'Back'}
          </button>

          {step < 4 ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={step === 0 && (!origin.trim() || !destination.trim())}
              onClick={() => setStep((s) => s + 1)}
            >
              Next <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={creating || !origin.trim() || !destination.trim()}
              onClick={handleFinishCreate}
            >
              <Check size={15} /> {creating ? 'Creating Adventure...' : 'Create Trip & Enter'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
