import { EventEmitter } from 'node:events';

export interface RealtimeTripEvent {
  id: string;
  tripId: string;
  version: number;
  kind:
    | 'expense'
    | 'payment'
    | 'itinerary'
    | 'membership'
    | 'approval'
    | 'budget'
    | 'reminder'
    | 'presence'
    | 'trip';
  actorUserId: string;
  actorName: string;
  summary: string;
  createdAt: string;
}

export interface LivePresenceEntry {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  currentTab: string;
  lastSeenAt: string;
}

interface RealtimeGlobal {
  __tripsplitBus?: EventEmitter;
  __tripsplitPresence?: Map<string, Map<string, LivePresenceEntry>>;
}

const g = globalThis as unknown as RealtimeGlobal;
const PRESENCE_TTL_MS = 35_000;

function getBus(): EventEmitter {
  if (!g.__tripsplitBus) {
    g.__tripsplitBus = new EventEmitter();
    g.__tripsplitBus.setMaxListeners(200);
  }
  return g.__tripsplitBus;
}

function getPresenceMap(): Map<string, Map<string, LivePresenceEntry>> {
  if (!g.__tripsplitPresence) {
    g.__tripsplitPresence = new Map();
  }
  return g.__tripsplitPresence;
}

export function publishTripEvent(event: RealtimeTripEvent): void {
  getBus().emit(`trip:${event.tripId}`, event);
}

export function subscribeTripEvents(
  tripId: string,
  handler: (event: RealtimeTripEvent) => void,
): () => void {
  const bus = getBus();
  const channel = `trip:${tripId}`;
  bus.on(channel, handler);
  return () => {
    bus.off(channel, handler);
  };
}

export function touchTripPresence(
  tripId: string,
  entry: Omit<LivePresenceEntry, 'lastSeenAt'>,
): LivePresenceEntry[] {
  const map = getPresenceMap();
  let roomMap = map.get(tripId);
  if (!roomMap) {
    roomMap = new Map();
    map.set(tripId, roomMap);
  }
  roomMap.set(entry.userId, {
    ...entry,
    lastSeenAt: new Date().toISOString(),
  });
  return listTripPresence(tripId);
}

export function listTripPresence(tripId: string): LivePresenceEntry[] {
  const map = getPresenceMap();
  const roomMap = map.get(tripId);
  if (!roomMap) return [];
  const cutoff = Date.now() - PRESENCE_TTL_MS;
  const active: LivePresenceEntry[] = [];
  for (const [uid, item] of roomMap.entries()) {
    if (new Date(item.lastSeenAt).getTime() >= cutoff) {
      active.push(item);
    } else {
      roomMap.delete(uid);
    }
  }
  return active;
}
