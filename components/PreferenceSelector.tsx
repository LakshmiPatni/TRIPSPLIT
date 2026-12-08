'use client';

import type { TravelPreference } from './types';

export const PREFERENCE_OPTIONS: { value: TravelPreference; label: string }[] = [
  { value: 'adventure', label: 'Adventure' },
  { value: 'nature', label: 'Nature' },
  { value: 'historical', label: 'Historical places' },
  { value: 'shopping', label: 'Shopping' },
  { value: 'food', label: 'Food' },
  { value: 'nightlife', label: 'Nightlife' },
  { value: 'relaxation', label: 'Relaxation' },
  { value: 'budget_friendly', label: 'Budget-friendly' },
];

export const PREFERENCE_LABEL_MAP: Record<TravelPreference, string> = Object.fromEntries(
  PREFERENCE_OPTIONS.map((o) => [o.value, o.label]),
) as Record<TravelPreference, string>;

interface PreferenceSelectorProps {
  value: TravelPreference[];
  onChange: (next: TravelPreference[]) => void;
  disabled?: boolean;
  label?: string;
}

export default function PreferenceSelector({
  value,
  onChange,
  disabled = false,
  label = 'Your Travel Preferences (optional — blended by TripMate AI)',
}: PreferenceSelectorProps) {
  function toggle(pref: TravelPreference) {
    if (disabled) return;
    if (value.includes(pref)) {
      onChange(value.filter((p) => p !== pref));
    } else {
      onChange([...value, pref]);
    }
  }

  return (
    <div className="field">
      <label>{label}</label>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {PREFERENCE_OPTIONS.map((opt) => {
          const active = value.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
              style={{ fontSize: '0.76rem', borderRadius: 999 }}
              onClick={() => toggle(opt.value)}
            >
              {active ? `✓ ${opt.label}` : opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
