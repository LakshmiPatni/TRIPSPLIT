'use client';

import React, { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Clock,
  Compass,
  Edit3,
  GripVertical,
  History,
  LocateFixed,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  ThumbsUp,
  Trash2,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { TRAVEL_MODES, type TravelMode } from '../src/domain/types';
import { formatDurationMinutes, toDatetimeLocal } from './travel-photos';
import TravelModeIcon from './TravelModeIcon';
import type {
  SuggestionItem,
  SuggestionResponse,
  WorkspaceDTO,
  WorkspaceRouteSegment,
  WorkspaceStop,
} from './types';

const LiveRouteMap = dynamic(() => import('./LiveRouteMap'), {
  ssr: false,
  loading: () => (
    <div className="skeleton" style={{ height: 320, borderRadius: 14 }} />
  ),
});

interface RoutePlannerTabProps {
  workspace: WorkspaceDTO;
  onWorkspaceUpdate: (next: WorkspaceDTO) => void;
  onRouteTransportUpdated?: (summary: string) => void;
  onError: (message: string | null) => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Not set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function RoutePlannerTab({
  workspace,
  onWorkspaceUpdate,
  onRouteTransportUpdated,
  onError,
}: RoutePlannerTabProps) {
  const isAdmin = workspace.currentUser.role === 'admin';
  const isClosed = workspace.trip.status === 'closed';
  const stops = workspace.stops;
  const segments = workspace.segments ?? [];
  const versions = workspace.itineraryVersions ?? [];
  const conflicts = workspace.scheduleConflicts ?? [];

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStop, setEditingStop] = useState<WorkspaceStop | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const routeReqSeqRef = useRef(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Focused stop filter (null = All Stops full route overview)
  const [focusedStop, setFocusedStop] = useState<WorkspaceStop | null>(null);
  const [inlineAi, setInlineAi] = useState<SuggestionResponse | null>(null);
  const [loadingInlineAi, setLoadingInlineAi] = useState(false);
  const [savedInlineNote, setSavedInlineNote] = useState<Record<string, boolean>>({});

  const visibleLocations = focusedStop
    ? workspace.memberLocations.filter((loc) => loc.targetStopId === focusedStop.id)
    : workspace.memberLocations;

  // Itinerary version snapshot state
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionLabel, setVersionLabel] = useState('');
  const [savingVersion, setSavingVersion] = useState(false);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);

  // Segment custom cost editor modal
  const [editingSegment, setEditingSegment] = useState<WorkspaceRouteSegment | null>(null);
  const [segCostInput, setSegCostInput] = useState('');
  const [segModeInput, setSegModeInput] = useState<TravelMode>('car/cab');
  const [segNotesInput, setSegNotesInput] = useState('');
  const [savingSegment, setSavingSegment] = useState(false);

  // Live location sharing state
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [locStatusNote, setLocStatusNote] = useState('On the way — 10 mins away!');
  const [locEtaMinutes, setLocEtaMinutes] = useState('10');
  const [locTargetStopId, setLocTargetStopId] = useState(stops[1]?.id ?? stops[0]?.id ?? '');
  const defaultMapAnchor = stops.find((s) => s.latitude !== null && s.longitude !== null);
  const [locLat, setLocLat] = useState(
    String(defaultMapAnchor?.latitude ?? 20.5937),
  );
  const [locLng, setLocLng] = useState(
    String(defaultMapAnchor?.longitude ?? 78.9629),
  );
  const [sharingLoc, setSharingLoc] = useState(false);

  // Stop form state
  const [name, setName] = useState('');
  const [insertAt, setInsertAt] = useState<number>(stops.length);
  const [plannedArrival, setPlannedArrival] = useState('');
  const [plannedDeparture, setPlannedDeparture] = useState('');
  const [stayMinutes, setStayMinutes] = useState('120');
  const [notes, setNotes] = useState('');
  const [travelModeToNext, setTravelModeToNext] = useState<TravelMode>('car/cab');
  const [incomingTravelMode, setIncomingTravelMode] = useState<TravelMode>('car/cab');
  const [saving, setSaving] = useState(false);

  async function loadInlineAiForStop(stop: WorkspaceStop) {
    setFocusedStop(stop);
    setSavedInlineNote({});
    const cached = workspace.savedSuggestions.find(
      (s) =>
        s.stopId === stop.id ||
        s.stopName.toLowerCase() === stop.name.toLowerCase(),
    );
    if (cached) {
      setInlineAi({ source: cached.source, items: cached.items, notice: cached.notice });
      return;
    }
    setLoadingInlineAi(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/suggestions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stopName: stop.name, stopId: stop.id }),
      });
      if (res.ok) {
        const data = (await res.json()) as SuggestionResponse;
        setInlineAi(data);
      }
    } finally {
      setLoadingInlineAi(false);
    }
  }

  async function saveSuggestionToStop(stop: WorkspaceStop, item: SuggestionItem, key: string) {
    if (isClosed) return;
    const res = await fetch(`/api/trips/${workspace.trip.id}/stops/${stop.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appendNote: `${item.title} (${item.kind.replace('_', ' ')}): ${item.detail}`,
      }),
    });
    if (res.ok) {
      const next = (await res.json()) as WorkspaceDTO;
      onWorkspaceUpdate(next);
      setSavedInlineNote((prev) => ({ ...prev, [key]: true }));
    }
  }

  function handleUseBrowserGps() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onError('Browser GPS unavailable; adjust ETA & target stop below.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocLat(pos.coords.latitude.toFixed(5));
        setLocLng(pos.coords.longitude.toFixed(5));
      },
      () => {
        // Keep selected stop coordinates if browser GPS permission denied
      },
      { timeout: 4000 },
    );
  }

  async function handleShareLocation(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setSharingLoc(true);
    try {
      const targetStop = stops.find((s) => s.id === locTargetStopId);
      const latNum = Number(locLat) || targetStop?.latitude || 20.5937;
      const lngNum = Number(locLng) || targetStop?.longitude || 78.9629;

      const res = await fetch(`/api/trips/${workspace.trip.id}/location`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          latitude: latNum,
          longitude: lngNum,
          statusNote: locStatusNote,
          etaMinutes: locEtaMinutes === '' ? null : Number(locEtaMinutes),
          targetStopId: locTargetStopId || null,
        }),
      });
      const data = (await res.json()) as WorkspaceDTO & {
        error?: string;
        autoTurnedOff?: boolean;
      };
      if (!res.ok) {
        onError(data.error || 'Could not update live location');
        return;
      }
      onWorkspaceUpdate(data);
      setLocModalOpen(false);
    } finally {
      setSharingLoc(false);
    }
  }

  async function handleTurnOffLocation(allMet: boolean) {
    onError(null);
    setSharingLoc(true);
    try {
      const res = allMet
        ? await fetch(`/api/trips/${workspace.trip.id}/location`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ metUp: true }),
          })
        : await fetch(`/api/trips/${workspace.trip.id}/location?scope=me`, {
            method: 'DELETE',
          });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onError(data.error || 'Could not turn off live location');
        return;
      }
      onWorkspaceUpdate(data);
    } finally {
      setSharingLoc(false);
    }
  }

  function openAddModal(defaultInsertAt?: number) {
    setEditingStop(null);
    setName('');
    setInsertAt(defaultInsertAt ?? stops.length);
    setPlannedArrival(`${workspace.trip.startDate}T10:00`);
    setPlannedDeparture(`${workspace.trip.startDate}T14:00`);
    setStayMinutes('240');
    setNotes('');
    setTravelModeToNext('car/cab');
    setIncomingTravelMode('car/cab');
    setModalOpen(true);
  }

  function openEditModal(stop: WorkspaceStop) {
    setEditingStop(stop);
    setName(stop.name);
    setInsertAt(stop.position);
    setPlannedArrival(toDatetimeLocal(stop.plannedArrival));
    setPlannedDeparture(toDatetimeLocal(stop.plannedDeparture));
    setStayMinutes(String(stop.stayMinutes));
    setNotes(stop.notes);
    setTravelModeToNext(stop.travelModeToNext ?? 'car/cab');
    setModalOpen(true);
  }

  function recomputeMinutes(arr: string, dep: string) {
    if (!arr || !dep) return;
    const a = new Date(arr);
    const d = new Date(dep);
    if (!Number.isNaN(a.getTime()) && !Number.isNaN(d.getTime()) && d >= a) {
      setStayMinutes(String(Math.round((d.getTime() - a.getTime()) / 60000)));
    }
  }

  async function applyRouteResponse(res: Response, fallbackMsg: string): Promise<boolean> {
    const data = (await res.json()) as WorkspaceDTO & {
      error?: string;
      pendingApproval?: boolean;
      workspace?: WorkspaceDTO;
    };
    if (res.status === 409) {
      const latestRes = await fetch(`/api/trips/${workspace.trip.id}`, { cache: 'no-store' });
      if (latestRes.ok) {
        onWorkspaceUpdate((await latestRes.json()) as WorkspaceDTO);
      }
      onError(
        data.error ||
          'Another member edited the route just now. Loaded the latest itinerary — please retry.',
      );
      return false;
    }
    if (res.status === 202 && data.pendingApproval) {
      if (data.workspace) onWorkspaceUpdate(data.workspace);
      onError('Stop removal queued for Admin approval in Live Alerts.');
      return true;
    }
    if (!res.ok) {
      onError(data.error || fallbackMsg);
      return false;
    }
    onWorkspaceUpdate(data);
    return true;
  }

  async function handleSaveStop(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setSaving(true);
    try {
      const payload = {
        name,
        plannedArrival: plannedArrival ? new Date(plannedArrival).toISOString() : null,
        plannedDeparture: plannedDeparture ? new Date(plannedDeparture).toISOString() : null,
        stayMinutes: Number(stayMinutes || 0),
        notes,
        travelModeToNext,
        expectedTripVersion: workspace.trip.version,
        ...(editingStop ? {} : { insertAt, incomingTravelMode }),
      };

      const url = editingStop
        ? `/api/trips/${workspace.trip.id}/stops/${editingStop.id}`
        : `/api/trips/${workspace.trip.id}/stops`;
      const res = await fetch(url, {
        method: editingStop ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const ok = await applyRouteResponse(res, 'Could not save stop');
      if (!ok) return;
      setModalOpen(false);
      if (isAdmin && !isClosed) {
        onRouteTransportUpdated?.(
          editingStop
            ? `${name} (${travelModeToNext})`
            : `Added stop ${name} (${incomingTravelMode} / ${travelModeToNext})`,
        );
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleChangeSegmentMode(segment: WorkspaceRouteSegment, nextMode: TravelMode) {
    onError(null);
    const prevWorkspace = workspace;
    const reqSeq = ++routeReqSeqRef.current;
    onWorkspaceUpdate({
      ...workspace,
      segments: (workspace.segments ?? []).map((seg) =>
        seg.id === segment.id ? { ...seg, travelMode: nextMode } : seg,
      ),
    });
    if (isAdmin && !isClosed) {
      onRouteTransportUpdated?.(
        `${segment.fromStopName} -> ${segment.toStopName} (${nextMode})`,
      );
    }
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/segments/${segment.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            travelMode: nextMode,
            expectedTripVersion: prevWorkspace.trip.version,
          }),
        },
      );
      if (reqSeq === routeReqSeqRef.current) {
        const ok = await applyRouteResponse(res, 'Could not update segment transport mode');
        if (!ok && res.status !== 409) {
          onWorkspaceUpdate(prevWorkspace);
        }
      }
    } catch {
      onWorkspaceUpdate(prevWorkspace);
      onError('Network error while updating travel mode.');
    }
  }

  async function handleSaveSegmentDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSegment) return;
    onError(null);
    setSavingSegment(true);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/segments/${editingSegment.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            travelMode: segModeInput,
            estimatedCost: segCostInput,
            notes: segNotesInput,
            expectedTripVersion: workspace.trip.version,
          }),
        },
      );
      const ok = await applyRouteResponse(res, 'Could not update route segment');
      if (ok) {
        if (isAdmin && !isClosed) {
          onRouteTransportUpdated?.(
            `${editingSegment.fromStopName} -> ${editingSegment.toStopName} (${segModeInput})`,
          );
        }
        setEditingSegment(null);
      }
    } finally {
      setSavingSegment(false);
    }
  }

  async function handleApplySuggestedDeparture(segment: WorkspaceRouteSegment) {
    if (!segment.suggestedDepartureIso || isClosed) return;
    onError(null);
    setBusyId(segment.id);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/stops/${segment.fromStopId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            plannedDeparture: segment.suggestedDepartureIso,
            expectedTripVersion: workspace.trip.version,
          }),
        },
      );
      await applyRouteResponse(res, 'Could not apply suggested departure time');
    } finally {
      setBusyId(null);
    }
  }

  async function submitReorder(nextOrder: WorkspaceStop[]) {
    onError(null);
    const prevWorkspace = workspace;
    const reqSeq = ++routeReqSeqRef.current;
    onWorkspaceUpdate({
      ...workspace,
      stops: nextOrder.map((s, idx) => ({ ...s, position: idx })),
    });
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/stops/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderedStopIds: nextOrder.map((s) => s.id),
          expectedTripVersion: prevWorkspace.trip.version,
        }),
      });
      if (reqSeq === routeReqSeqRef.current) {
        const ok = await applyRouteResponse(res, 'Could not reorder stops');
        if (!ok && res.status !== 409) {
          onWorkspaceUpdate(prevWorkspace);
        }
      }
    } catch {
      onWorkspaceUpdate(prevWorkspace);
      onError('Network error while reordering stops.');
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= stops.length) return;
    const nextOrder = [...stops];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIndex, 0, moved);
    await submitReorder(nextOrder);
  }

  async function handleDropReorder(dropIdx: number) {
    if (dragIndex === null || dragIndex === dropIdx || isClosed) {
      setDragIndex(null);
      setDragOverIndex(null);
      return;
    }
    const nextOrder = [...stops];
    const [moved] = nextOrder.splice(dragIndex, 1);
    nextOrder.splice(dropIdx, 0, moved);
    setDragIndex(null);
    setDragOverIndex(null);
    await submitReorder(nextOrder);
  }

  async function handleVoteStop(stop: WorkspaceStop) {
    if (isClosed) return;
    const prevWorkspace = workspace;
    const reqSeq = ++routeReqSeqRef.current;
    const uid = workspace.currentUser.userId;
    onWorkspaceUpdate({
      ...workspace,
      stops: workspace.stops.map((s) => {
        if (s.id !== stop.id) return s;
        const currVotes = s.votes ?? [];
        const nextVotes = currVotes.includes(uid)
          ? currVotes.filter((v) => v !== uid)
          : [...currVotes, uid];
        return { ...s, votes: nextVotes, voteCount: nextVotes.length };
      }),
    });
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/stops/${stop.id}/vote`,
        { method: 'POST' },
      );
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onWorkspaceUpdate(prevWorkspace);
        onError(data.error || 'Could not vote on stop');
        return;
      }
      if (reqSeq === routeReqSeqRef.current) {
        onWorkspaceUpdate(data);
      }
    } catch {
      onWorkspaceUpdate(prevWorkspace);
      onError('Network error while updating stop vote.');
    }
  }

  async function handleSaveVersion(e: React.FormEvent) {
    e.preventDefault();
    if (isClosed) return;
    setSavingVersion(true);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/itinerary-versions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: versionLabel }),
      });
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onError(data.error || 'Could not save itinerary version');
        return;
      }
      onWorkspaceUpdate(data);
      setVersionLabel('');
      setVersionsOpen(true);
    } finally {
      setSavingVersion(false);
    }
  }

  async function handleRestoreVersion(versionId: string) {
    if (isClosed) return;
    setRestoringVersionId(versionId);
    try {
      const res = await fetch(
        `/api/trips/${workspace.trip.id}/itinerary-versions/${versionId}/restore`,
        { method: 'POST' },
      );
      const data = (await res.json()) as WorkspaceDTO & { error?: string };
      if (!res.ok) {
        onError(data.error || 'Could not restore version');
        return;
      }
      onWorkspaceUpdate(data);
    } finally {
      setRestoringVersionId(null);
    }
  }

  async function handleDelete(stop: WorkspaceStop) {
    onError(null);
    setBusyId(stop.id);
    try {
      const res = await fetch(`/api/trips/${workspace.trip.id}/stops/${stop.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedTripVersion: workspace.trip.version }),
      });
      await applyRouteResponse(res, 'Could not remove stop');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      {/* Live Interactive Map */}
      <LiveRouteMap
        stops={stops}
        memberLocations={visibleLocations}
        activeStopId={focusedStop?.id ?? null}
        onSelectStop={(s) => void loadInlineAiForStop(s)}
        onClearFocus={() => {
          setFocusedStop(null);
          setInlineAi(null);
        }}
      />

      {/* Live Location Sharing & Group ETA Strip */}
      <section className="card" style={{ padding: '14px 16px' }}>
        <div className="between" style={{ marginBottom: 10 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="live-dot" />
            <strong style={{ fontSize: '0.96rem' }}>
              Live Squad Location &amp; Arrival ETAs
            </strong>
            {focusedStop && (
              <span className="badge badge-primary">Stop: {focusedStop.name}</span>
            )}
          </div>
          <div className="row" style={{ gap: 8 }}>
            {focusedStop && workspace.memberLocations.length > visibleLocations.length && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setFocusedStop(null);
                  setInlineAi(null);
                }}
              >
                Show All Stops ({workspace.memberLocations.length})
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-accent"
              onClick={() => {
                if (focusedStop) {
                  setLocTargetStopId(focusedStop.id);
                  if (focusedStop.latitude !== null && focusedStop.longitude !== null) {
                    setLocLat(String(focusedStop.latitude));
                    setLocLng(String(focusedStop.longitude));
                  }
                }
                handleUseBrowserGps();
                setLocModalOpen(true);
              }}
            >
              <LocateFixed size={14} /> Share My Live Location / ETA
            </button>
            {workspace.memberLocations.some(
              (l) => l.userId === workspace.currentUser.userId,
            ) && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={sharingLoc}
                onClick={() => void handleTurnOffLocation(false)}
              >
                Turn Off My Location
              </button>
            )}
            {workspace.memberLocations.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={sharingLoc}
                onClick={() => void handleTurnOffLocation(true)}
              >
                Everyone Met · Clear All
              </button>
            )}
          </div>
        </div>

        {visibleLocations.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            {focusedStop
              ? `No live squad check-ins for ${focusedStop.name} right now.${
                  workspace.memberLocations.length > 0
                    ? ` (${workspace.memberLocations.length} check-in${
                        workspace.memberLocations.length === 1 ? '' : 's'
                      } active at other stops — click "All Stops" to view.)`
                    : ''
                }`
              : 'Live location is off (everyone has met, or nobody is en-route). Tap "Share My Live Location" when heading to a meetup — it turns off automatically once everyone arrives (ETA 0m)!'}
          </p>
        ) : (
          <div className="grid-3" style={{ gap: 10 }}>
            {visibleLocations.map((loc) => {
              const target = stops.find((s) => s.id === loc.targetStopId);
              return (
                <div key={loc.id} className="card-subtle stack" style={{ gap: 4, padding: 11 }}>
                  <div className="between">
                    <strong style={{ fontSize: '0.9rem' }}>{loc.displayName}</strong>
                    {loc.etaMinutes !== null && (
                      <span className="badge badge-open">
                        {loc.etaMinutes === 0
                          ? `Arrived${target ? ` • ${target.name}` : ''}`
                          : `${loc.etaMinutes} min away${target ? ` → ${target.name}` : ''}`}
                      </span>
                    )}
                  </div>
                  <div className="muted" style={{ fontSize: '0.81rem' }}>
                    {loc.statusNote}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Hand-in-hand Inline AI Stop Tips */}
      <AnimatePresence>
        {focusedStop && (loadingInlineAi || inlineAi) && (
          <motion.section
            className="card"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            style={{
              background: 'var(--ai-card-gradient)',
              borderColor: 'var(--primary-border)',
            }}
          >
            <div className="between" style={{ marginBottom: 10 }}>
              <div className="row" style={{ gap: 7 }}>
                <Sparkles size={17} color="var(--primary)" />
                <strong style={{ fontSize: '0.98rem' }}>
                  AI Concierge for {focusedStop.name}
                </strong>
                {inlineAi && (
                  <span
                    className={`badge ${
                      inlineAi.source === 'ai' ? 'badge-open' : 'badge-admin'
                    }`}
                  >
                    {inlineAi.source === 'ai' ? 'Gemini AI' : 'Offline Curated'}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setInlineAi(null);
                  setFocusedStop(null);
                }}
              >
                <X size={13} />
              </button>
            </div>

            {loadingInlineAi ? (
              <div className="muted" style={{ fontSize: '0.88rem' }}>
                Finding best local food &amp; places for {focusedStop.name}...
              </div>
            ) : inlineAi ? (
              <div className="grid-3" style={{ gap: 10 }}>
                {inlineAi.items.slice(0, 3).map((item, i) => {
                  const key = `${focusedStop.id}-${i}`;
                  const saved = Boolean(savedInlineNote[key]);
                  return (
                    <div
                      key={key}
                      className="card-surface stack"
                      style={{ justifyContent: 'space-between', gap: 6 }}
                    >
                      <div className="stack" style={{ gap: 4 }}>
                        <div className="row" style={{ gap: 5 }}>
                          {item.kind === 'food' ? (
                            <Utensils size={14} color="var(--primary)" />
                          ) : (
                            <Compass size={14} color="var(--accent)" />
                          )}
                          <strong style={{ fontSize: '0.88rem' }}>{item.title}</strong>
                        </div>
                        <span className="muted" style={{ fontSize: '0.81rem' }}>
                          {item.detail}
                        </span>
                      </div>
                      {!isClosed && (
                        <button
                          type="button"
                          className={`btn btn-sm ${saved ? 'btn-accent' : ''}`}
                          disabled={saved}
                          onClick={() => saveSuggestionToStop(focusedStop, item, key)}
                        >
                          {saved ? 'Saved to Notes ✓' : '+ Save to Stop Notes'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Schedule Overlap & Travel-Time Warnings */}
      {conflicts.length > 0 && (
        <section className="alert alert-warn stack" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 8 }}>
            <AlertTriangle size={17} />
            <strong>Schedule &amp; Travel-Time Diagnostics ({conflicts.length})</strong>
          </div>
          {conflicts.map((c, idx) => (
            <div key={`${c.stopId}-${idx}`} style={{ fontSize: '0.84rem' }}>
              • {c.message}
              {c.suggestedDepartureIso && (
                <span className="muted">
                  {' '}
                  — Suggested departure: <strong>{formatDateTime(c.suggestedDepartureIso)}</strong>
                </span>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Route Summary, Drag-Drop Tip & Saved Itinerary Versions */}
      <section className="card stack" style={{ gap: 12 }}>
        <div className="between" style={{ gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              Multi-Stop Route &amp; Segment Connections
            </h2>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.84rem' }}>
              Drag cards to reorder stops • {workspace.overview.totalRouteDistanceKm} km total •{' '}
              {formatDurationMinutes(workspace.overview.totalRouteMinutes, 'Pass-through')} travel • Est. Transport:{' '}
              <strong className="mono">{workspace.overview.totalTransportCostFormatted}</strong>
            </p>
          </div>

          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setVersionsOpen((v) => !v)}
            >
              <History size={14} /> Versions ({versions.length})
            </button>
            {!isClosed && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openAddModal(stops.length)}
              >
                <Plus size={16} /> Add Stop
              </button>
            )}
          </div>
        </div>

        {/* Itinerary Versions Bar */}
        {versionsOpen && (
          <div className="card-subtle stack" style={{ gap: 10 }}>
            {!isClosed && (
              <form onSubmit={handleSaveVersion} className="row" style={{ gap: 8 }}>
                <input
                  aria-label="Itinerary version label"
                  className="input"
                  style={{ flex: 1, minWidth: 200 }}
                  placeholder="Save current route snapshot (e.g. V2 — Scenic Train Loop)"
                  value={versionLabel}
                  onChange={(e) => setVersionLabel(e.target.value)}
                />
                <button type="submit" className="btn btn-sm btn-accent" disabled={savingVersion}>
                  <Save size={14} /> {savingVersion ? 'Saving...' : 'Save Version'}
                </button>
              </form>
            )}

            {versions.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
                No saved itinerary versions yet. Save snapshots before experimenting with stop
                order or transport modes!
              </p>
            ) : (
              <div className="stack" style={{ gap: 6 }}>
                {versions.map((v) => (
                  <div key={v.id} className="card-surface between" style={{ padding: '8px 12px' }}>
                    <div className="stack" style={{ gap: 2 }}>
                      <strong style={{ fontSize: '0.88rem' }}>
                        V{v.versionNumber} — {v.label}
                      </strong>
                      <span className="muted" style={{ fontSize: '0.78rem' }}>
                        Saved by {v.createdByName} • {v.stopCount} stops • {v.totalDistanceKm} km •
                        Est. {v.estimatedCostFormatted}
                      </span>
                    </div>
                    {!isClosed && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={restoringVersionId === v.id}
                        onClick={() => handleRestoreVersion(v.id)}
                      >
                        <RotateCcw size={13} />
                        {restoringVersionId === v.id ? 'Restoring...' : 'Restore'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {stops.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No stops added yet. Add your first stop to plan the route.
          </p>
        </div>
      ) : (
        <div className="stack" style={{ gap: 0 }}>
          {stops.map((stop, idx) => {
            const isLast = idx === stops.length - 1;
            const segment = !isLast
              ? segments.find(
                  (seg) =>
                    seg.fromStopId === stop.id && seg.toStopId === stops[idx + 1]?.id,
                ) ?? segments[idx]
              : undefined;
            const votes = stop.votes ?? [];
            const hasVoted = votes.includes(workspace.currentUser.userId);
            const isDragOver = dragOverIndex === idx && dragIndex !== idx;

            return (
              <React.Fragment key={stop.id}>
                <div
                  draggable={!isClosed}
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverIndex !== idx) setDragOverIndex(idx);
                  }}
                  onDragLeave={() => {
                    if (dragOverIndex === idx) setDragOverIndex(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleDropReorder(idx);
                  }}
                  className="card"
                  style={{
                    borderColor: isDragOver ? 'var(--primary)' : undefined,
                    boxShadow: isDragOver ? '0 0 0 2px var(--primary-soft)' : undefined,
                    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                  }}
                >
                  <div className="between" style={{ alignItems: 'flex-start', gap: 12 }}>
                    <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                      {!isClosed && (
                        <span
                          title="Drag to reorder stop"
                          style={{
                            cursor: 'grab',
                            color: 'var(--text-soft)',
                            paddingTop: 7,
                            display: 'inline-flex',
                          }}
                        >
                          <GripVertical size={17} />
                        </span>
                      )}

                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: '50%',
                          background:
                            idx === 0
                              ? 'var(--accent)'
                              : isLast
                                ? '#0284c7'
                                : 'var(--primary)',
                          color: '#fff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '0.88rem',
                          flexShrink: 0,
                        }}
                      >
                        {idx + 1}
                      </div>

                      <div className="stack" style={{ gap: 4 }}>
                        <div className="row" style={{ gap: 8 }}>
                          <strong style={{ fontSize: '1.05rem' }}>{stop.name}</strong>
                          {idx === 0 && <span className="badge badge-open">Origin</span>}
                          {isLast && stops.length > 1 && (
                            <span className="badge badge-primary">Final Stop</span>
                          )}
                          <span className="badge badge-member">
                            <Clock size={12} /> {formatDurationMinutes(stop.stayMinutes, 'Pass-through')}
                          </span>
                          <button
                            type="button"
                            className={`btn btn-sm ${hasVoted ? 'btn-primary' : ''}`}
                            style={{ padding: '2px 8px', fontSize: '0.75rem', borderRadius: 999 }}
                            disabled={isClosed || busyId === stop.id}
                            onClick={() => handleVoteStop(stop)}
                            title="Vote for this destination"
                          >
                            <ThumbsUp size={12} /> {votes.length}
                          </button>
                        </div>

                        <div className="muted" style={{ fontSize: '0.83rem' }}>
                          Arrival: <strong>{formatDateTime(stop.plannedArrival)}</strong> •
                          Departure: <strong>{formatDateTime(stop.plannedDeparture)}</strong>
                        </div>

                        {(stop.proposedByName || stop.editedByName) && (
                          <div className="soft" style={{ fontSize: '0.76rem' }}>
                            {stop.proposedByName && (
                              <span>Proposed by {stop.proposedByName}</span>
                            )}
                            {stop.proposedByName && stop.editedByName && ' • '}
                            {stop.editedByName && <span>Edited by {stop.editedByName}</span>}
                          </div>
                        )}

                        {stop.notes && (
                          <div
                            className="card-subtle"
                            style={{
                              marginTop: 4,
                              padding: '8px 10px',
                              fontSize: '0.86rem',
                              whiteSpace: 'pre-wrap',
                            }}
                          >
                            {stop.notes}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ color: 'var(--indigo)' }}
                        onClick={() => void loadInlineAiForStop(stop)}
                      >
                        <Sparkles size={13} /> AI Tips
                      </button>

                      {!isClosed && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            title="Move stop up"
                            disabled={idx === 0 || busyId === stop.id}
                            onClick={() => handleMove(idx, -1)}
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            title="Move stop down"
                            disabled={isLast || busyId === stop.id}
                            onClick={() => handleMove(idx, 1)}
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openEditModal(stop)}
                          >
                            <Edit3 size={14} /> Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ color: 'var(--danger)' }}
                            disabled={busyId === stop.id}
                            onClick={() => handleDelete(stop)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* First-class Route Segment Connector */}
                {!isLast && segment && (
                  <div className="route-connector stack" style={{ gap: 6 }}>
                    <div className="row" style={{ gap: 8, width: '100%', flexWrap: 'wrap' }}>
                      <TravelModeIcon mode={segment.travelMode} />
                      <span className="row" style={{ gap: 5, fontSize: '0.84rem', fontWeight: 700 }}>
                        {segment.fromStopName} <ArrowRight size={13} /> {segment.toStopName}
                      </span>

                      <select
                        aria-label={`Transport mode for ${segment.fromStopName} to ${segment.toStopName}`}
                        className="select"
                        style={{
                          width: 'auto',
                          minWidth: 150,
                          padding: '4px 8px',
                          fontSize: '0.82rem',
                        }}
                        value={segment.travelMode}
                        disabled={isClosed || busyId === segment.id}
                        onChange={(e) =>
                          handleChangeSegmentMode(segment, e.target.value as TravelMode)
                        }
                      >
                        {TRAVEL_MODES.map((mode) => (
                          <option key={mode} value={mode}>
                            {mode}
                          </option>
                        ))}
                      </select>

                      {segment.distanceKm !== null && (
                        <span className="badge badge-member">
                          {segment.distanceKm} km • {formatDurationMinutes(segment.travelMinutes, 'Pass-through')}
                        </span>
                      )}

                      {segment.estimatedCostMinor === null ? (
                        <span className="badge" style={{ gap: 4 }}>
                          <Wallet size={11} /> Custom fare pending
                        </span>
                      ) : segment.fareBasis === 'free' || segment.estimatedCostMinor === 0 ? (
                        <span className="badge badge-open" style={{ gap: 4 }}>
                          <Wallet size={11} /> Free (Walking)
                        </span>
                      ) : segment.fareBasis === 'per_vehicle' ? (
                        <span className="badge badge-primary mono" style={{ gap: 4 }}>
                          <Wallet size={11} /> ~{segment.estimatedCostFormatted}{' '}
                          {segment.travelMode === 'car/cab' ? 'cab' : 'bike'}
                          {segment.travelerCount > 1
                            ? ` · ~${segment.perPersonCostFormatted}/pax`
                            : ''}
                        </span>
                      ) : (
                        <span className="badge badge-primary mono" style={{ gap: 4 }}>
                          <Wallet size={11} /> ~{segment.perPersonCostFormatted}/pax
                          {segment.travelerCount > 1
                            ? ` · ${segment.estimatedCostFormatted} (${segment.travelerCount} pax)`
                            : ''}
                        </span>
                      )}

                      {segment.suggestedDepartureIso && (
                        <span className="soft" style={{ fontSize: '0.76rem' }}>
                          Suggest depart: <strong>{formatDateTime(segment.suggestedDepartureIso)}</strong>
                        </span>
                      )}

                      {!isClosed && (
                        <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              setEditingSegment(segment);
                              setSegModeInput(segment.travelMode);
                              setSegCostInput(
                                segment.estimatedCostMinor !== null
                                  ? String(
                                      segment.estimatedCostMinor /
                                        Math.pow(10, workspace.decimals),
                                    )
                                  : '',
                              );
                              setSegNotesInput(segment.notes);
                            }}
                          >
                            <Edit3 size={12} /> Segment Cost/Notes
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openAddModal(idx + 1)}
                          >
                            <Plus size={13} /> Insert Stop
                          </button>
                        </div>
                      )}
                    </div>

                    {segment.notes && (
                      <div className="muted" style={{ fontSize: '0.78rem' }}>
                        Segment note: {segment.notes}
                      </div>
                    )}

                    {segment.adviceStatus !== 'ok' && segment.adviceMessage && (
                      <div
                        className="alert alert-warn between"
                        style={{ padding: '6px 10px', fontSize: '0.8rem', width: '100%' }}
                      >
                        <span>
                          <AlertTriangle
                            size={13}
                            style={{ verticalAlign: 'middle', marginRight: 5 }}
                          />
                          {segment.adviceMessage}
                        </span>
                        {!isClosed && segment.suggestedDepartureIso && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={busyId === segment.id}
                            onClick={() => handleApplySuggestedDeparture(segment)}
                          >
                            Apply Suggested Depart
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Edit Route Segment Cost & Notes Modal */}
      {editingSegment && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 460 }}>
            <div className="between" style={{ marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>
                Edit Segment: {editingSegment.fromStopName} → {editingSegment.toStopName}
              </h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setEditingSegment(null)}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveSegmentDetails} className="stack">
              <div className="field">
                <label htmlFor="seg-mode">Transport Mode</label>
                <select
                  id="seg-mode"
                  className="select"
                  value={segModeInput}
                  onChange={(e) => setSegModeInput(e.target.value as TravelMode)}
                >
                  {TRAVEL_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="seg-cost">
                  Estimated Transport Cost ({workspace.trip.baseCurrency})
                </label>
                <input
                  id="seg-cost"
                  className="input mono"
                  placeholder="Leave blank for auto-estimate"
                  value={segCostInput}
                  onChange={(e) => setSegCostInput(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="seg-notes">Segment Instructions / Train or Flight Info</label>
                <textarea
                  id="seg-notes"
                  rows={2}
                  className="textarea"
                  value={segNotesInput}
                  onChange={(e) => setSegNotesInput(e.target.value)}
                />
              </div>
              <div className="between">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setEditingSegment(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingSegment}>
                  {savingSegment ? 'Saving...' : 'Save Segment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share Live Location Modal */}
      {locModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div className="between" style={{ marginBottom: 14 }}>
              <div className="row">
                <LocateFixed size={18} color="#059669" />
                <h3 style={{ margin: 0 }}>Share Live Location &amp; ETA</h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setLocModalOpen(false)}>
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleShareLocation} className="stack">
              <div className="field">
                <label htmlFor="loc-target">Heading Toward / At Stop</label>
                <select
                  id="loc-target"
                  className="select"
                  value={locTargetStopId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setLocTargetStopId(id);
                    const s = stops.find((st) => st.id === id);
                    if (s?.latitude && s?.longitude) {
                      setLocLat(String(s.latitude + 0.015));
                      setLocLng(String(s.longitude - 0.015));
                    }
                  }}
                >
                  {stops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="loc-eta">ETA (minutes away)</label>
                  <input
                    id="loc-eta"
                    type="number"
                    min={0}
                    max={1440}
                    className="input"
                    value={locEtaMinutes}
                    onChange={(e) => setLocEtaMinutes(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Quick Presets</label>
                  <div className="row" style={{ gap: 4 }}>
                    {[0, 5, 10, 20].map((m) => (
                      <button
                        key={m}
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setLocEtaMinutes(String(m));
                          setLocStatusNote(
                            m === 0
                              ? 'Reached the meetup point!'
                              : `${m} mins away — see you soon!`,
                          );
                        }}
                      >
                        {m === 0 ? 'Arrived' : `${m}m`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="field">
                <label htmlFor="loc-note">Status Note for Group</label>
                <input
                  id="loc-note"
                  className="input"
                  value={locStatusNote}
                  onChange={(e) => setLocStatusNote(e.target.value)}
                  required
                />
              </div>

              <div className="between">
                <button type="button" className="btn" onClick={() => setLocModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-accent" disabled={sharingLoc}>
                  {sharingLoc ? 'Sharing...' : 'Broadcast Live Pin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add/Edit Stop Modal */}
      {modalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="between" style={{ marginBottom: 14 }}>
              <div className="row">
                <MapPin size={18} color="var(--primary)" />
                <h3 style={{ margin: 0 }}>{editingStop ? 'Edit Stop' : 'Add / Insert Stop'}</h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveStop} className="stack">
              <div className="field">
                <label htmlFor="stop-name">Stop / City Name</label>
                <input
                  id="stop-name"
                  className="input"
                  placeholder="e.g. Jodhpur"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              {!editingStop && (
                <div className="field">
                  <label htmlFor="stop-insert">Insert Position</label>
                  <select
                    id="stop-insert"
                    className="select"
                    value={insertAt}
                    onChange={(e) => setInsertAt(Number(e.target.value))}
                  >
                    <option value={0}>At start (before {stops[0]?.name ?? 'first stop'})</option>
                    {stops.map((s, idx) => (
                      <option key={s.id} value={idx + 1}>
                        After {idx + 1}. {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="stop-arrival">Planned Arrival</label>
                  <input
                    id="stop-arrival"
                    type="datetime-local"
                    className="input"
                    value={plannedArrival}
                    onChange={(e) => {
                      setPlannedArrival(e.target.value);
                      recomputeMinutes(e.target.value, plannedDeparture);
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="stop-departure">Planned Departure</label>
                  <input
                    id="stop-departure"
                    type="datetime-local"
                    className="input"
                    value={plannedDeparture}
                    onChange={(e) => {
                      setPlannedDeparture(e.target.value);
                      recomputeMinutes(plannedArrival, e.target.value);
                    }}
                  />
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="stop-duration">Stay Duration (minutes)</label>
                  <input
                    id="stop-duration"
                    type="number"
                    min={0}
                    max={86400}
                    className="input"
                    value={stayMinutes}
                    onChange={(e) => setStayMinutes(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="stop-mode">
                    {!editingStop && insertAt > 0 && insertAt < stops.length
                      ? 'Outgoing Leg Mode (to next stop)'
                      : 'Next Segment Mode'}
                  </label>
                  <select
                    id="stop-mode"
                    className="select"
                    value={travelModeToNext}
                    onChange={(e) => setTravelModeToNext(e.target.value as TravelMode)}
                  >
                    {TRAVEL_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!editingStop && insertAt > 0 && (
                <div className="field">
                  <label htmlFor="stop-incoming-mode">
                    Incoming Leg Mode (from {stops[insertAt - 1]?.name})
                  </label>
                  <select
                    id="stop-incoming-mode"
                    className="select"
                    value={incomingTravelMode}
                    onChange={(e) => setIncomingTravelMode(e.target.value as TravelMode)}
                  >
                    {TRAVEL_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="field">
                <label htmlFor="stop-notes">Stop Notes</label>
                <textarea
                  id="stop-notes"
                  rows={3}
                  className="textarea"
                  placeholder="Check-in details, must-visit landmarks, train numbers..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <div className="between" style={{ marginTop: 6 }}>
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingStop ? 'Save Changes' : 'Add Stop & Get AI Tips'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
