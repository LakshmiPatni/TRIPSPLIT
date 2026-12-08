'use client';

import { useMemo } from 'react';
import {
  Calendar as CalendarIcon,
  Clock,
  Download,
  MapPin,
  Receipt,
  Sparkles,
} from 'lucide-react';
import TravelModeIcon from './TravelModeIcon';
import { downloadEventsIcs } from './UserCalendarDashboard';
import type { UserCalendarEvent, WorkspaceDTO } from './types';

interface CalendarScheduleTabProps {
  workspace: WorkspaceDTO;
  onAskTripMate?: (prompt: string, badge?: string) => void;
}

function toIstDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function formatTime(iso: string | null): string {
  if (!iso) return 'Flexible';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? 'Flexible'
    : d.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
      });
}

export default function CalendarScheduleTab({
  workspace,
  onAskTripMate,
}: CalendarScheduleTabProps) {
  const { trip, stops, segments, expenses } = workspace;

  // Single O(D + S + E) pre-indexed calendar structures instead of nested scans per day
  const schedule = useMemo(() => {
    const startMs = new Date(`${trip.startDate}T00:00:00Z`).getTime();
    const endMs = new Date(`${trip.endDate}T00:00:00Z`).getTime();
    const totalDays =
      !Number.isNaN(startMs) && !Number.isNaN(endMs)
        ? Math.max(1, Math.min(31, Math.round((endMs - startMs) / 86_400_000) + 1))
        : 1;

    const days = Array.from({ length: totalDays }, (_, idx) => {
      const d = new Date(startMs + idx * 86_400_000);
      return {
        dayNumber: idx + 1,
        dateKey: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('en-IN', {
          timeZone: 'UTC',
          weekday: 'long',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
      };
    });

    const dayNumByDate = new Map(days.map((d) => [d.dateKey, d.dayNumber] as const));
    const stopById = new Map(stops.map((s) => [s.id, s] as const));
    const stopsByDate = new Map<string, typeof stops>();
    const segmentsByDate = new Map<string, typeof segments>();
    const expensesByDate = new Map<string, typeof expenses>();
    const stopDateMap = new Map<string, string>();
    const icsEvents: UserCalendarEvent[] = [];

    stops.forEach((s, idx) => {
      const dateKey =
        toIstDate(s.plannedArrival) ||
        toIstDate(s.plannedDeparture) ||
        days[
          stops.length <= 1
            ? 0
            : Math.min(days.length - 1, Math.round((idx / (stops.length - 1)) * (days.length - 1)))
        ]?.dateKey ||
        trip.startDate;
      stopDateMap.set(s.id, dateKey);
      const list = stopsByDate.get(dateKey) ?? [];
      list.push(s);
      stopsByDate.set(dateKey, list);
      icsEvents.push({
        id: `trip-stop-${s.id}`,
        date: dateKey,
        tripId: trip.id,
        tripName: trip.name,
        tripStatus: trip.status,
        dayNumber: dayNumByDate.get(dateKey) ?? 1,
        kind: 'stop',
        title: s.name,
        subtitle: s.notes || 'Planned trip stop',
        timeLabel: formatTime(s.plannedArrival),
      });
    });

    for (const seg of segments) {
      const fromStop = stopById.get(seg.fromStopId);
      const dateKey =
        toIstDate(fromStop?.plannedDeparture ?? null) ||
        stopDateMap.get(seg.fromStopId) ||
        trip.startDate;
      const list = segmentsByDate.get(dateKey) ?? [];
      list.push(seg);
      segmentsByDate.set(dateKey, list);
      icsEvents.push({
        id: `trip-seg-${seg.id}`,
        date: dateKey,
        tripId: trip.id,
        tripName: trip.name,
        tripStatus: trip.status,
        dayNumber: dayNumByDate.get(dateKey) ?? 1,
        kind: seg.travelMode,
        title: `${seg.travelMode.toUpperCase()}: ${seg.fromStopName} → ${seg.toStopName}`,
        subtitle: seg.distanceKm ? `${seg.distanceKm} km` : 'Route transfer',
        timeLabel: formatTime(fromStop?.plannedDeparture ?? null),
      });
    }

    for (const e of expenses) {
      const dateKey = toIstDate(e.occurredAt);
      const list = expensesByDate.get(dateKey) ?? [];
      list.push(e);
      expensesByDate.set(dateKey, list);
    }

    return { days, stopById, stopsByDate, segmentsByDate, expensesByDate, icsEvents };
  }, [trip, stops, segments, expenses]);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <section className="card between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="row" style={{ gap: 10 }}>
          <CalendarIcon size={20} color="var(--primary)" />
          <div>
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>
              Day-by-Day Travel Calendar ({schedule.days.length} Days)
            </h2>
            <div className="muted" style={{ fontSize: '0.84rem' }}>
              {trip.startDate} to {trip.endDate} · Exact dates for flights, trains, cabs, stops, and expenses.
            </div>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => {
            const slug = trip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trip';
            downloadEventsIcs(`${slug}-calendar.ics`, schedule.icsEvents);
          }}
        >
          <Download size={14} /> Add Trip to Calendar (.ICS)
        </button>
      </section>

      <div className="stack" style={{ gap: 12 }}>
        {schedule.days.map((day) => {
          const dayStops = schedule.stopsByDate.get(day.dateKey) ?? [];
          const daySegments = schedule.segmentsByDate.get(day.dateKey) ?? [];
          const dayExpenses = schedule.expensesByDate.get(day.dateKey) ?? [];

          return (
            <section
              key={day.dateKey}
              className="card stack"
              style={{ gap: 10, borderLeft: '4px solid var(--primary)' }}
            >
              <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className="badge badge-primary" style={{ fontWeight: 800 }}>
                    Day {day.dayNumber}
                  </span>
                  <strong style={{ fontSize: '1rem' }}>{day.label}</strong>
                </div>

                <div className="row" style={{ gap: 6 }}>
                  {daySegments.length > 0 && (
                    <span className="badge badge-open">
                      {daySegments.length} Transit Leg{daySegments.length === 1 ? '' : 's'}
                    </span>
                  )}
                  {dayStops.length > 0 && (
                    <span className="badge badge-member">
                      {dayStops.length} Stop{dayStops.length === 1 ? '' : 's'}
                    </span>
                  )}
                  {onAskTripMate && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        onAskTripMate(
                          `Recommend activities, local dining, and realistic timings for Day ${day.dayNumber} (${day.label}) ${
                            dayStops.length > 0
                              ? `at ${dayStops.map((s) => s.name).join(', ')}`
                              : `along ${trip.origin} to ${trip.destination}`
                          }, matching all group preferences.`,
                          `Day ${day.dayNumber} Planner`,
                        )
                      }
                    >
                      <Sparkles size={13} color="var(--primary)" /> Plan Day {day.dayNumber} with AI
                    </button>
                  )}
                </div>
              </div>

              {daySegments.length === 0 && dayStops.length === 0 && dayExpenses.length === 0 ? (
                <div className="card-subtle muted" style={{ fontSize: '0.84rem' }}>
                  Open explore day at <strong>{trip.destination}</strong> — no fixed transit legs scheduled. Ask TripMate to suggest activities or add a stop!
                </div>
              ) : (
                <div className="stack" style={{ gap: 8 }}>
                  {daySegments.map((seg) => {
                    const fromStop = schedule.stopById.get(seg.fromStopId);
                    return (
                      <div
                        key={seg.id}
                        className="card-subtle between"
                        style={{
                          background: 'var(--lavender)',
                          borderColor: 'var(--primary-border)',
                          gap: 8,
                        }}
                      >
                        <div className="row" style={{ gap: 8 }}>
                          <TravelModeIcon mode={seg.travelMode} />
                          <div>
                            <strong style={{ fontSize: '0.88rem' }}>
                              {seg.travelMode.toUpperCase()}: {seg.fromStopName} → {seg.toStopName}
                            </strong>
                            <div className="muted" style={{ fontSize: '0.76rem' }}>
                              Departs {formatTime(fromStop?.plannedDeparture ?? null)}
                              {seg.distanceKm ? ` · ${seg.distanceKm} km` : ''}
                              {seg.travelMinutes ? ` · ~${Math.floor(seg.travelMinutes / 60)}h ${seg.travelMinutes % 60}m` : ''}
                            </div>
                          </div>
                        </div>
                        {seg.perPersonCostFormatted && (
                          <span className="badge badge-primary mono" style={{ fontSize: '0.74rem' }}>
                            ~{seg.perPersonCostFormatted}/pax
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {dayStops.map((stop) => (
                    <div key={stop.id} className="card-subtle row" style={{ gap: 10 }}>
                      <MapPin size={15} color="var(--accent)" />
                      <div style={{ flex: 1 }}>
                        <div className="between" style={{ gap: 8 }}>
                          <strong style={{ fontSize: '0.88rem' }}>{stop.name}</strong>
                          <span className="soft row" style={{ gap: 4, fontSize: '0.75rem' }}>
                            <Clock size={12} /> {formatTime(stop.plannedArrival)}
                            {stop.stayMinutes > 0 ? ` (${Math.round((stop.stayMinutes / 60) * 10) / 10}h)` : ''}
                          </span>
                        </div>
                        {stop.notes && (
                          <div className="muted" style={{ fontSize: '0.78rem', marginTop: 2 }}>
                            {stop.notes}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  {dayExpenses.length > 0 && (
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {dayExpenses.map((e) => (
                        <span key={e.id} className="badge" style={{ fontSize: '0.74rem', gap: 4 }}>
                          <Receipt size={11} /> {e.title}: <strong>{e.amountFormatted}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
