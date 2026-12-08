'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Bike,
  Bus,
  Calendar as CalendarIcon,
  Car,
  ChevronLeft,
  ChevronRight,
  Download,
  Footprints,
  MapPin,
  Plane,
  Train,
} from 'lucide-react';
import type { UserCalendarEvent } from './types';

interface UserCalendarDashboardProps {
  events: UserCalendarEvent[];
}

function EventIcon({ kind }: { kind: UserCalendarEvent['kind'] }) {
  switch (kind) {
    case 'flight':
      return <Plane size={14} color="#0284c7" />;
    case 'train':
      return <Train size={14} color="#4338ca" />;
    case 'bus':
      return <Bus size={14} color="var(--primary)" />;
    case 'car/cab':
      return <Car size={14} color="var(--primary)" />;
    case 'bike/two-wheeler':
      return <Bike size={14} color="#059669" />;
    case 'walking':
      return <Footprints size={14} color="#64748b" />;
    default:
      return <MapPin size={14} color="var(--accent)" />;
  }
}

export function downloadEventsIcs(filename: string, items: UserCalendarEvent[]) {
  if (items.length === 0) return;
  const esc = (s: string) => s.replace(/[,;\\]/g, '\\$&').replace(/\n/g, '\\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TripSplit//Travel Calendar//EN',
  ];
  for (const ev of items) {
    const dt = ev.date.replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${ev.id}@tripsplit`,
      `DTSTART;VALUE=DATE:${dt}`,
      `SUMMARY:${esc(`[Day ${ev.dayNumber} · ${ev.tripName}] ${ev.title}`)}`,
      `DESCRIPTION:${esc(`${ev.subtitle} (${ev.timeLabel})`)}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function UserCalendarDashboard({ events }: UserCalendarDashboardProps) {
  const initialFocusDate = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const upcoming = events.find((e) => e.date >= todayStr);
    return upcoming?.date ?? events[0]?.date ?? todayStr;
  }, [events]);

  const [selectedDate, setSelectedDate] = useState(initialFocusDate);
  const [viewMonth, setViewMonth] = useState(() => initialFocusDate.slice(0, 7)); // YYYY-MM

  const eventsByDate = useMemo(() => {
    const map = new Map<string, UserCalendarEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.date) ?? [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [events]);

  const [yearNum, monthNum] = viewMonth.split('-').map(Number);
  const firstDayOfMonth = new Date(Date.UTC(yearNum, monthNum - 1, 1));
  const startWeekday = firstDayOfMonth.getUTCDay(); // 0=Sun
  const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const monthLabel = firstDayOfMonth.toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  function shiftMonth(delta: number) {
    const d = new Date(Date.UTC(yearNum, monthNum - 1 + delta, 1));
    setViewMonth(d.toISOString().slice(0, 7));
  }

  const dayEvents = eventsByDate.get(selectedDate) ?? [];
  const selectedLabel = new Date(`${selectedDate}T00:00:00Z`).toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <section className="card stack" style={{ gap: 14 }}>
      <div className="between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <CalendarIcon size={18} color="var(--primary)" />
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem' }}>Live Travel Calendar</h3>
            <div className="muted" style={{ fontSize: '0.8rem' }}>
              Flights, trains, route stops, and Day 1..N schedules across all your trips.
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {events.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => downloadEventsIcs('tripsplit-schedule.ics', events)}
            >
              <Download size={13} /> Export .ICS
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={() => shiftMonth(-1)}>
            <ChevronLeft size={14} />
          </button>
          <strong style={{ minWidth: 124, textAlign: 'center', fontSize: '0.86rem' }}>
            {monthLabel}
          </strong>
          <button type="button" className="btn btn-sm" onClick={() => shiftMonth(1)}>
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: 'start', gap: 16 }}>
        {/* Interactive Month Grid */}
        <div className="card-subtle" style={{ padding: 12 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
              gap: 4,
              marginBottom: 6,
              textAlign: 'center',
              fontSize: '0.7rem',
              fontWeight: 700,
              color: 'var(--text-soft)',
            }}
          >
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
              gap: 4,
            }}
          >
            {Array.from({ length: startWeekday }).map((_, idx) => (
              <div key={`pad-${idx}`} style={{ height: 42 }} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dateKey = `${viewMonth}-${String(day).padStart(2, '0')}`;
              const items = eventsByDate.get(dateKey) ?? [];
              const isSelected = selectedDate === dateKey;
              const dayBadge = items[0]?.dayNumber;

              return (
                <button
                  key={dateKey}
                  type="button"
                  onClick={() => setSelectedDate(dateKey)}
                  style={{
                    height: 44,
                    borderRadius: 10,
                    border: isSelected
                      ? '2px solid var(--primary)'
                      : items.length > 0
                        ? '1px solid var(--primary-border)'
                        : '1px solid transparent',
                    background: isSelected
                      ? 'var(--primary)'
                      : items.length > 0
                        ? 'var(--lavender)'
                        : 'var(--surface)',
                    color: isSelected ? '#ffffff' : 'var(--text)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 1,
                    cursor: 'pointer',
                    padding: 2,
                  }}
                >
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, lineHeight: 1 }}>{day}</span>
                  {items.length > 0 && (
                    <span
                      style={{
                        fontSize: '0.6rem',
                        fontWeight: 700,
                        opacity: isSelected ? 0.95 : 0.85,
                        color: isSelected ? '#ffffff' : 'var(--primary)',
                        lineHeight: 1,
                      }}
                    >
                      D{dayBadge} · {items.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day Agenda */}
        <div className="stack" style={{ gap: 10 }}>
          <div className="between">
            <strong style={{ fontSize: '0.92rem' }}>{selectedLabel}</strong>
            {dayEvents.length > 0 && (
              <span className="badge badge-primary">
                {dayEvents.length} Scheduled Event{dayEvents.length === 1 ? '' : 's'}
              </span>
            )}
          </div>

          {dayEvents.length === 0 ? (
            <div className="card-subtle muted" style={{ fontSize: '0.84rem' }}>
              No flights, transport legs, or stops scheduled for this date. Click a highlighted date (e.g.,{' '}
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '1px 6px', fontSize: '0.76rem' }}
                onClick={() => {
                  if (events[0]) {
                    setSelectedDate(events[0].date);
                    setViewMonth(events[0].date.slice(0, 7));
                  }
                }}
              >
                Jump to Next Trip Day
              </button>
              ) or create a new trip.
            </div>
          ) : (
            <div className="stack" style={{ gap: 8, maxHeight: 290, overflowY: 'auto' }}>
              {dayEvents.map((ev) => (
                <div key={ev.id} className="card-subtle between" style={{ gap: 10 }}>
                  <div className="stack" style={{ gap: 3 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <EventIcon kind={ev.kind} />
                      <span className="badge badge-open" style={{ fontSize: '0.67rem' }}>
                        Day {ev.dayNumber}
                      </span>
                      <strong style={{ fontSize: '0.85rem' }}>{ev.title}</strong>
                    </div>
                    <div className="muted" style={{ fontSize: '0.76rem' }}>
                      {ev.tripName} · {ev.timeLabel}
                      {ev.subtitle ? ` · ${ev.subtitle}` : ''}
                    </div>
                  </div>
                  <Link
                    href={`/trips/${ev.tripId}?tab=calendar`}
                    className="btn btn-sm"
                    style={{ textDecoration: 'none', flexShrink: 0 }}
                  >
                    Open →
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
