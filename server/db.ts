import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import type {
  AuthProvider,
  ExpenseAuditRow,
  ExpenseRow,
  ExpenseShareConfirmation,
  ExpenseSplitRow,
  ItineraryVersionRow,
  MemberActivityStatus,
  MemberLocationRow,
  PendingApprovalRow,
  RelationalTables,
  RouteSegmentRow,
  SessionRow,
  SettlementPaymentRow,
  StopRow,
  StopSuggestionRow,
  TravelPreference,
  TripBundle,
  TripCollabState,
  TripMemberRow,
  TripMemoryRow,
  TripMessageRow,
  TripNotificationRow,
  TripRow,
  UserRow,
} from './schema';
import { resolveMemberStatus } from './schema';
import { reconcileRouteSegments } from './route-segments';

export class ConcurrencyConflictError extends Error {
  readonly status = 409;
  constructor(message = 'Conflict: another member updated this record while you were editing. Reloaded latest data.') {
    super(message);
    this.name = 'ConcurrencyConflictError';
  }
}

const EXAMPLE_PLACEHOLDER_DB = 'postgresql://user:password@localhost:5432/tripsplit';

export interface TripListRecord {
  trip: TripRow;
  role: 'admin' | 'member';
  memberCount: number;
  stopCount: number;
}

export interface PendingInviteClaimRecord {
  tripId: string;
  tripName: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  memberId: string;
  displayName: string;
  isGuest: boolean;
  invitedEmail: string | null;
}

export interface TripSplitDatabase {
  readonly mode: 'postgres' | 'local';
  findUserById(id: string): Promise<UserRow | null>;
  findUserByEmail(email: string): Promise<UserRow | null>;
  upsertUser(user: UserRow): Promise<UserRow>;
  listDemoUsers(): Promise<UserRow[]>;
  createSession(session: SessionRow): Promise<SessionRow>;
  findSessionById(id: string): Promise<SessionRow | null>;
  findUserBySessionId(id: string): Promise<UserRow | null>;
  deleteSession(id: string): Promise<void>;
  listActiveTripsForUser(userId: string): Promise<TripListRecord[]>;
  listAllTrips(): Promise<TripRow[]>;
  getTripBundle(tripId: string): Promise<TripBundle | null>;
  createTripRoom(params: {
    trip: TripRow;
    adminMember: TripMemberRow;
    initialStops: StopRow[];
  }): Promise<void>;
  upsertTripMember(member: TripMemberRow): Promise<void>;
  updateMemberLeave(
    tripId: string,
    memberId: string,
    leftAt: string | null,
    isActive: boolean,
  ): Promise<void>;
  updateMemberStatus(params: {
    tripId: string;
    memberId: string;
    status: MemberActivityStatus;
    leftAt: string | null;
    isActive: boolean;
    joinedAt?: string;
    invitedEmail?: string | null;
    guestClaimCode?: string | null;
  }): Promise<void>;
  updateMemberRole(tripId: string, memberId: string, role: 'admin' | 'member'): Promise<void>;
  updateMemberPreferences(tripId: string, memberId: string, preferences: TravelPreference[]): Promise<void>;
  transferTripOwnership(params: {
    tripId: string;
    newAdminMemberId: string;
    previousAdminMemberId: string;
    newOwnerUserId: string;
  }): Promise<void>;
  removeTripMember(tripId: string, memberId: string): Promise<void>;
  claimGuestMember(params: {
    tripId: string;
    memberId: string;
    guestUserId: string;
    claimUser: UserRow;
  }): Promise<void>;
  findGuestByClaimCode(
    claimCode: string,
  ): Promise<{ trip: TripRow; member: TripMemberRow } | null>;
  listPendingClaimsForUser(email: string): Promise<PendingInviteClaimRecord[]>;
  syncMemberDisplayName(userId: string, displayName: string): Promise<void>;
  updateInviteTokenHash(tripId: string, inviteTokenHash: string): Promise<void>;
  updateInviteCodes(
    tripId: string,
    inviteTokenHash: string,
    joinCode: string,
    joinCodeHash: string,
  ): Promise<void>;
  closeTrip(tripId: string): Promise<void>;
  updateTripDetails(params: {
    tripId: string;
    name?: string;
    startDate?: string;
    endDate?: string;
    coverImageUrl?: string | null;
    estimatedBudgetMinor?: number | null;
    requireAdminApproval?: boolean;
  }): Promise<void>;
  bumpTripVersion(tripId: string): Promise<number>;
  replaceTripStops(tripId: string, stops: StopRow[]): Promise<void>;
  replaceTripRoute(
    tripId: string,
    stops: StopRow[],
    segments: RouteSegmentRow[],
    expectedTripVersion?: number,
  ): Promise<number>;
  updateRouteSegment(segment: RouteSegmentRow): Promise<void>;
  toggleStopVote(tripId: string, stopId: string, userId: string): Promise<void>;
  createItineraryVersion(version: ItineraryVersionRow): Promise<void>;
  createExpenseWithSplits(
    expense: ExpenseRow,
    splits: ExpenseSplitRow[],
  ): Promise<void>;
  updateExpenseWithSplitsOcc(params: {
    tripId: string;
    expense: ExpenseRow;
    splits: ExpenseSplitRow[];
    expectedVersion?: number;
  }): Promise<void>;
  updateExpenseShareConfirmation(params: {
    tripId: string;
    expenseId: string;
    debtorUserId: string;
    confirmation: ExpenseShareConfirmation;
    expectedVersion?: number;
  }): Promise<void>;
  deleteExpense(tripId: string, expenseId: string, expectedVersion?: number): Promise<void>;
  createExpenseAudit(entry: ExpenseAuditRow): Promise<void>;
  createNotification(notification: TripNotificationRow): Promise<void>;
  markNotificationsRead(tripId: string, userId: string): Promise<void>;
  createPendingApproval(approval: PendingApprovalRow): Promise<void>;
  resolvePendingApproval(params: {
    tripId: string;
    approvalId: string;
    status: 'approved' | 'rejected';
    resolvedByName: string;
  }): Promise<PendingApprovalRow>;
  upsertSettlementPayment(payment: SettlementPaymentRow): Promise<void>;
  saveStopSuggestion(suggestion: StopSuggestionRow): Promise<void>;
  upsertMemberLocation(location: MemberLocationRow): Promise<void>;
  deleteMemberLocations(tripId: string, userIds?: string[]): Promise<void>;
  createMemory(memory: TripMemoryRow): Promise<void>;
  toggleMemoryReaction(tripId: string, memoryId: string, emoji: string, userId: string): Promise<void>;
  createMessage(message: TripMessageRow): Promise<void>;
  saveTripCollab(tripId: string, collab: TripCollabState): Promise<void>;
  seedDemoBundle(params: {
    users: UserRow[];
    trip: TripRow;
    members: TripMemberRow[];
    stops: StopRow[];
    segments?: RouteSegmentRow[];
    itineraryVersions?: ItineraryVersionRow[];
    expenses: ExpenseRow[];
    expenseSplits: ExpenseSplitRow[];
    memberLocations?: MemberLocationRow[];
    memories?: TripMemoryRow[];
    messages?: TripMessageRow[];
    reset: boolean;
  }): Promise<void>;
}

const emptyTables = (): RelationalTables => ({
  users: [],
  sessions: [],
  trips: [],
  trip_members: [],
  stops: [],
  route_segments: [],
  itinerary_versions: [],
  expenses: [],
  expense_splits: [],
  expense_audit_logs: [],
  trip_notifications: [],
  pending_approvals: [],
  settlement_payments: [],
  stop_suggestions: [],
  member_locations: [],
  trip_memories: [],
  trip_messages: [],
  trip_collab: {},
});

function cloneTables(tables: RelationalTables): RelationalTables {
  return structuredClone(tables);
}

interface DbGlobal {
  __tripsplitTables?: RelationalTables;
  __tripsplitLock?: Promise<void>;
  __tripsplitPool?: Pool | null;
  __tripsplitDbMode?: 'unknown' | 'postgres' | 'local';
  __tripsplitFilePath?: string;
}

const g = globalThis as unknown as DbGlobal;

function resolveLocalFilePath(): string {
  const configured = process.env.TRIPSPLIT_DATA_FILE?.trim();
  if (configured) return path.resolve(configured);
  if (g.__tripsplitFilePath) return g.__tripsplitFilePath;

  const preferredDir = path.join(process.cwd(), '.data');
  try {
    fs.mkdirSync(preferredDir, { recursive: true });
    const probe = path.join(preferredDir, '.probe');
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    g.__tripsplitFilePath = path.join(preferredDir, 'tripsplit-db.json');
  } catch {
    g.__tripsplitFilePath = path.join(os.tmpdir(), 'tripsplit-db.json');
  }
  return g.__tripsplitFilePath;
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const prev = g.__tripsplitLock ?? Promise.resolve();
  const next = prev.then(task, task);
  g.__tripsplitLock = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function readLocalTables(): RelationalTables {
  if (g.__tripsplitTables) {
    return cloneTables(g.__tripsplitTables);
  }
  const filePath = resolveLocalFilePath();
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(filePath, 'utf8'),
      ) as Partial<RelationalTables>;
      const tables: RelationalTables = {
        users: parsed.users ?? [],
        sessions: parsed.sessions ?? [],
        trips: parsed.trips ?? [],
        trip_members: parsed.trip_members ?? [],
        stops: parsed.stops ?? [],
        route_segments: parsed.route_segments ?? [],
        itinerary_versions: parsed.itinerary_versions ?? [],
        expenses: parsed.expenses ?? [],
        expense_splits: parsed.expense_splits ?? [],
        expense_audit_logs: parsed.expense_audit_logs ?? [],
        trip_notifications: parsed.trip_notifications ?? [],
        pending_approvals: parsed.pending_approvals ?? [],
        settlement_payments: parsed.settlement_payments ?? [],
        stop_suggestions: parsed.stop_suggestions ?? [],
        member_locations: parsed.member_locations ?? [],
        trip_memories: parsed.trip_memories ?? [],
        trip_messages: parsed.trip_messages ?? [],
        trip_collab: parsed.trip_collab ?? {},
      };
      g.__tripsplitTables = tables;
      return cloneTables(tables);
    }
  } catch {
    // Ignore corrupt local file and initialize clean relational tables.
  }
  const fresh = emptyTables();
  g.__tripsplitTables = fresh;
  return cloneTables(fresh);
}

function writeLocalTables(tables: RelationalTables): void {
  g.__tripsplitTables = tables;
  const filePath = resolveLocalFilePath();
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    // Store compact JSON to minimize disk footprint and I/O latency
    fs.writeFileSync(tmpPath, JSON.stringify(tables), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup errors
    }
    // Keep memory store functional if disk is read-only.
  }
}

class LocalRelationalRepository implements TripSplitDatabase {
  readonly mode = 'local' as const;

  private async mutate<T>(fn: (db: RelationalTables) => T): Promise<T> {
    return enqueue(async () => {
      const db = readLocalTables();
      const result = fn(db);
      writeLocalTables(db);
      return result;
    });
  }

  async findUserById(id: string): Promise<UserRow | null> {
    const db = readLocalTables();
    return db.users.find((u) => u.id === id) ?? null;
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    const db = readLocalTables();
    const norm = email.toLowerCase();
    return db.users.find((u) => u.email.toLowerCase() === norm) ?? null;
  }

  async upsertUser(user: UserRow): Promise<UserRow> {
    return this.mutate((db) => {
      const normEmail = user.email.toLowerCase();
      const byId = db.users.findIndex((u) => u.id === user.id);
      const byEmail = db.users.findIndex(
        (u) => u.email.toLowerCase() === normEmail && u.id !== user.id,
      );
      if (byEmail !== -1) {
        throw new Error('An account with this email already exists.');
      }
      const normalized = { ...user, email: normEmail };
      if (byId >= 0) {
        db.users[byId] = normalized;
      } else {
        db.users.push(normalized);
      }
      return normalized;
    });
  }

  async listDemoUsers(): Promise<UserRow[]> {
    const db = readLocalTables();
    return db.users.filter((u) => u.is_demo);
  }

  async createSession(session: SessionRow): Promise<SessionRow> {
    return this.mutate((db) => {
      const now = Date.now();
      // Prune expired sessions opportunistically
      db.sessions = db.sessions.filter(
        (s) => new Date(s.expires_at).getTime() > now && s.id !== session.id,
      );
      db.sessions.push(session);
      return session;
    });
  }

  async findSessionById(id: string): Promise<SessionRow | null> {
    const db = readLocalTables();
    const row = db.sessions.find((s) => s.id === id);
    if (!row) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return null;
    }
    return row;
  }

  async findUserBySessionId(id: string): Promise<UserRow | null> {
    const db = readLocalTables();
    const row = db.sessions.find((s) => s.id === id);
    if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
      return null;
    }
    return db.users.find((u) => u.id === row.user_id) ?? null;
  }

  async deleteSession(id: string): Promise<void> {
    await this.mutate((db) => {
      db.sessions = db.sessions.filter((s) => s.id !== id);
    });
  }

  async listActiveTripsForUser(userId: string): Promise<TripListRecord[]> {
    const db = readLocalTables();
    const byTripId = new Map<string, TripMemberRow>();
    const memberCountByTrip = new Map<string, number>();
    const stopCountByTrip = new Map<string, number>();

    for (const m of db.trip_members) {
      if (m.is_active && m.left_at === null && resolveMemberStatus(m) !== 'left') {
        memberCountByTrip.set(m.trip_id, (memberCountByTrip.get(m.trip_id) ?? 0) + 1);
        if (m.user_id === userId && resolveMemberStatus(m) === 'active' && !m.is_guest) {
          byTripId.set(m.trip_id, m);
        }
      }
    }
    for (const s of db.stops) {
      stopCountByTrip.set(s.trip_id, (stopCountByTrip.get(s.trip_id) ?? 0) + 1);
    }

    return db.trips
      .filter((t) => byTripId.has(t.id))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((trip) => ({
        trip,
        role: byTripId.get(trip.id)!.role,
        memberCount: memberCountByTrip.get(trip.id) ?? 0,
        stopCount: stopCountByTrip.get(trip.id) ?? 0,
      }));
  }

  async listAllTrips(): Promise<TripRow[]> {
    return readLocalTables().trips;
  }

  async getTripBundle(tripId: string): Promise<TripBundle | null> {
    const db = readLocalTables();
    const trip = db.trips.find((t) => t.id === tripId);
    if (!trip) return null;
    const userById = new Map(db.users.map((u) => [u.id, u] as const));
    const stops = db.stops
      .filter((s) => s.trip_id === tripId)
      .sort((a, b) => a.position - b.position);
    const storedSegments = db.route_segments
      .filter((seg) => seg.trip_id === tripId)
      .sort((a, b) => a.position - b.position);
    const { segments } = reconcileRouteSegments({
      tripId,
      stops,
      existingSegments: storedSegments,
      baseCurrency: trip.base_currency,
    });

    return {
      trip,
      members: db.trip_members
        .filter((m) => m.trip_id === tripId)
        .map((m) => {
          const u = userById.get(m.user_id);
          return {
            ...m,
            email: m.invited_email || u?.email || '',
            avatar_url: u?.avatar_url ?? null,
            upi_id: u?.upi_id ?? null,
            status: resolveMemberStatus(m),
          };
        }),
      stops,
      segments,
      itineraryVersions: db.itinerary_versions
        .filter((v) => v.trip_id === tripId)
        .sort((a, b) => b.version_number - a.version_number),
      expenses: db.expenses
        .filter((e) => e.trip_id === tripId)
        .sort(
          (a, b) =>
            new Date(a.incurred_at).getTime() - new Date(b.incurred_at).getTime(),
        ),
      expenseSplits: db.expense_splits.filter((es) => es.trip_id === tripId),
      expenseAuditLogs: db.expense_audit_logs
        .filter((a) => a.trip_id === tripId)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
      notifications: db.trip_notifications
        .filter((n) => n.trip_id === tripId)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
      pendingApprovals: db.pending_approvals
        .filter((p) => p.trip_id === tripId)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
      settlementPayments: (db.settlement_payments ?? [])
        .filter((sp) => sp.trip_id === tripId)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
      stopSuggestions: db.stop_suggestions
        .filter((ss) => ss.trip_id === tripId)
        .sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        ),
      memberLocations: db.member_locations.filter((ml) => ml.trip_id === tripId),
      memories: db.trip_memories
        .filter((m) => m.trip_id === tripId)
        .sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        ),
      messages: db.trip_messages
        .filter((msg) => msg.trip_id === tripId)
        .sort(
          (a, b) =>
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
        ),
      collab: db.trip_collab?.[tripId],
    };
  }

  async createTripRoom(params: {
    trip: TripRow;
    adminMember: TripMemberRow;
    initialStops: StopRow[];
  }): Promise<void> {
    await this.mutate((db) => {
      db.trips.push(params.trip);
      db.trip_members.push(params.adminMember);
      const { segments, syncedStops } = reconcileRouteSegments({
        tripId: params.trip.id,
        stops: params.initialStops,
        existingSegments: [],
        baseCurrency: params.trip.base_currency,
      });
      db.stops.push(...syncedStops);
      db.route_segments.push(...segments);
    });
  }

  async upsertTripMember(member: TripMemberRow): Promise<void> {
    await this.mutate((db) => {
      const idx = db.trip_members.findIndex(
        (m) => m.trip_id === member.trip_id && m.user_id === member.user_id,
      );
      if (idx >= 0) {
        db.trip_members[idx] = member;
      } else {
        db.trip_members.push(member);
      }
    });
  }

  async updateMemberLeave(
    tripId: string,
    memberId: string,
    leftAt: string | null,
    isActive: boolean,
  ): Promise<void> {
    await this.updateMemberStatus({
      tripId,
      memberId,
      status: isActive && leftAt === null ? 'active' : 'left',
      leftAt,
      isActive,
    });
  }

  async updateMemberStatus(params: {
    tripId: string;
    memberId: string;
    status: MemberActivityStatus;
    leftAt: string | null;
    isActive: boolean;
    joinedAt?: string;
    invitedEmail?: string | null;
    guestClaimCode?: string | null;
  }): Promise<void> {
    await this.mutate((db) => {
      const target = db.trip_members.find(
        (m) => m.trip_id === params.tripId && m.id === params.memberId,
      );
      if (!target) throw new Error('Member not found on this trip');
      target.status = params.status;
      target.left_at = params.leftAt;
      target.is_active = params.isActive;
      if (params.joinedAt !== undefined) target.joined_at = params.joinedAt;
      if (params.invitedEmail !== undefined) target.invited_email = params.invitedEmail;
      if (params.guestClaimCode !== undefined) target.guest_claim_code = params.guestClaimCode;
    });
  }

  async updateMemberRole(
    tripId: string,
    memberId: string,
    role: 'admin' | 'member',
  ): Promise<void> {
    await this.mutate((db) => {
      const target = db.trip_members.find(
        (m) => m.trip_id === tripId && m.id === memberId,
      );
      if (!target) throw new Error('Member not found on this trip');
      target.role = role;
    });
  }

  async updateMemberPreferences(
    tripId: string,
    memberId: string,
    preferences: TravelPreference[],
  ): Promise<void> {
    await this.mutate((db) => {
      const target = db.trip_members.find(
        (m) => m.trip_id === tripId && m.id === memberId,
      );
      if (!target) throw new Error('Member not found on this trip');
      target.preferences = preferences;
      const trip = db.trips.find((t) => t.id === tripId);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async transferTripOwnership(params: {
    tripId: string;
    newAdminMemberId: string;
    previousAdminMemberId: string;
    newOwnerUserId: string;
  }): Promise<void> {
    await this.mutate((db) => {
      const trip = db.trips.find((t) => t.id === params.tripId);
      const nextAdmin = db.trip_members.find(
        (m) => m.trip_id === params.tripId && m.id === params.newAdminMemberId,
      );
      const prevAdmin = db.trip_members.find(
        (m) => m.trip_id === params.tripId && m.id === params.previousAdminMemberId,
      );
      if (!trip || !nextAdmin || !prevAdmin) {
        throw new Error('Ownership transfer target not found');
      }
      nextAdmin.role = 'admin';
      prevAdmin.role = 'member';
      trip.created_by = params.newOwnerUserId;
    });
  }

  async removeTripMember(tripId: string, memberId: string): Promise<void> {
    await this.mutate((db) => {
      const target = db.trip_members.find(
        (m) => m.trip_id === tripId && m.id === memberId,
      );
      if (!target) return;
      db.trip_members = db.trip_members.filter(
        (m) => !(m.trip_id === tripId && m.id === memberId),
      );
      db.member_locations = db.member_locations.filter(
        (ml) => !(ml.trip_id === tripId && ml.user_id === target.user_id),
      );
      if (target.is_guest) {
        const stillReferenced =
          db.trip_members.some((m) => m.user_id === target.user_id) ||
          db.expenses.some(
            (e) =>
              e.paid_by === target.user_id ||
              e.created_by === target.user_id ||
              e.participant_ids.includes(target.user_id),
          );
        if (!stillReferenced) {
          db.users = db.users.filter((u) => !(u.id === target.user_id && u.is_guest));
        }
      }
    });
  }

  async claimGuestMember(params: {
    tripId: string;
    memberId: string;
    guestUserId: string;
    claimUser: UserRow;
  }): Promise<void> {
    await this.mutate((db) => {
      const member = db.trip_members.find(
        (m) => m.trip_id === params.tripId && m.id === params.memberId,
      );
      if (!member) throw new Error('Guest profile not found');

      member.user_id = params.claimUser.id;
      member.display_name = params.claimUser.name;
      member.is_guest = false;
      member.status = 'active';
      member.is_active = true;
      member.left_at = null;
      member.guest_claim_code = null;
      member.invited_email = params.claimUser.email;

      if (params.guestUserId !== params.claimUser.id) {
        for (const exp of db.expenses) {
          if (exp.trip_id !== params.tripId) continue;
          if (exp.paid_by === params.guestUserId) exp.paid_by = params.claimUser.id;
          if (exp.created_by === params.guestUserId) exp.created_by = params.claimUser.id;
          exp.participant_ids = exp.participant_ids.map((id) =>
            id === params.guestUserId ? params.claimUser.id : id,
          );
          exp.override_user_ids = exp.override_user_ids.map((id) =>
            id === params.guestUserId ? params.claimUser.id : id,
          );
          if (exp.exact_shares && Object.prototype.hasOwnProperty.call(exp.exact_shares, params.guestUserId)) {
            const val = exp.exact_shares[params.guestUserId];
            delete exp.exact_shares[params.guestUserId];
            exp.exact_shares[params.claimUser.id] = val;
          }
        }
        for (const sp of db.expense_splits) {
          if (sp.trip_id === params.tripId && sp.user_id === params.guestUserId) {
            sp.user_id = params.claimUser.id;
          }
        }
        for (const ml of db.member_locations) {
          if (ml.trip_id === params.tripId && ml.user_id === params.guestUserId) {
            ml.user_id = params.claimUser.id;
          }
        }
        for (const mem of db.trip_memories) {
          if (mem.trip_id === params.tripId && mem.author_user_id === params.guestUserId) {
            mem.author_user_id = params.claimUser.id;
            mem.author_name = params.claimUser.name;
          }
        }
        for (const msg of db.trip_messages) {
          if (msg.trip_id === params.tripId && msg.sender_user_id === params.guestUserId) {
            msg.sender_user_id = params.claimUser.id;
            msg.sender_name = params.claimUser.name;
          }
        }
        const stillUsed = db.trip_members.some((m) => m.user_id === params.guestUserId);
        if (!stillUsed) {
          db.users = db.users.filter((u) => !(u.id === params.guestUserId && u.is_guest));
        }
      }
    });
  }

  async findGuestByClaimCode(
    claimCode: string,
  ): Promise<{ trip: TripRow; member: TripMemberRow } | null> {
    const norm = claimCode.trim().toUpperCase();
    if (!norm) return null;
    const db = readLocalTables();
    const member = db.trip_members.find(
      (m) =>
        (m.guest_claim_code ?? '').toUpperCase() === norm &&
        resolveMemberStatus(m) === 'invited',
    );
    if (!member) return null;
    const trip = db.trips.find((t) => t.id === member.trip_id);
    return trip ? { trip, member } : null;
  }

  async listPendingClaimsForUser(email: string): Promise<PendingInviteClaimRecord[]> {
    const norm = email.trim().toLowerCase();
    if (!norm) return [];
    const db = readLocalTables();
    const tripById = new Map(db.trips.map((t) => [t.id, t] as const));
    const userById = new Map(db.users.map((u) => [u.id, u] as const));
    const results: PendingInviteClaimRecord[] = [];
    for (const m of db.trip_members) {
      if (resolveMemberStatus(m) !== 'invited') continue;
      const u = userById.get(m.user_id);
      const memberEmail = (m.invited_email || u?.email || '').toLowerCase();
      if (memberEmail !== norm) continue;
      const trip = tripById.get(m.trip_id);
      if (!trip) continue;
      results.push({
        tripId: trip.id,
        tripName: trip.name,
        origin: trip.origin,
        destination: trip.destination,
        startDate: trip.start_date,
        endDate: trip.end_date,
        memberId: m.id,
        displayName: m.display_name,
        isGuest: Boolean(m.is_guest),
        invitedEmail: m.invited_email ?? u?.email ?? null,
      });
    }
    return results;
  }

  async syncMemberDisplayName(userId: string, displayName: string): Promise<void> {
    await this.mutate((db) => {
      for (const m of db.trip_members) {
        if (m.user_id === userId) {
          m.display_name = displayName;
        }
      }
    });
  }

  async updateInviteTokenHash(tripId: string, inviteTokenHash: string): Promise<void> {
    await this.mutate((db) => {
      const trip = db.trips.find((t) => t.id === tripId);
      if (!trip) throw new Error('Trip not found');
      trip.invite_token_hash = inviteTokenHash;
    });
  }

  async updateInviteCodes(
    tripId: string,
    inviteTokenHash: string,
    joinCode: string,
    joinCodeHash: string,
  ): Promise<void> {
    await this.mutate((db) => {
      const trip = db.trips.find((t) => t.id === tripId);
      if (!trip) throw new Error('Trip not found');
      trip.invite_token_hash = inviteTokenHash;
      trip.join_code = joinCode;
      trip.join_code_hash = joinCodeHash;
    });
  }

  async closeTrip(tripId: string): Promise<void> {
    await this.mutate((db) => {
      const trip = db.trips.find((t) => t.id === tripId);
      if (!trip) throw new Error('Trip not found');
      trip.status = 'closed';
    });
  }

  async updateTripDetails(params: {
    tripId: string;
    name?: string;
    startDate?: string;
    endDate?: string;
    coverImageUrl?: string | null;
    estimatedBudgetMinor?: number | null;
    requireAdminApproval?: boolean;
  }): Promise<void> {
    await this.mutate((db) => {
      const trip = db.trips.find((t) => t.id === params.tripId);
      if (!trip) throw new Error('Trip not found');
      if (params.name !== undefined) trip.name = params.name;
      if (params.startDate !== undefined) trip.start_date = params.startDate;
      if (params.endDate !== undefined) trip.end_date = params.endDate;
      if (params.coverImageUrl !== undefined) trip.cover_image_url = params.coverImageUrl;
      if (params.estimatedBudgetMinor !== undefined) {
        trip.estimated_budget_minor = params.estimatedBudgetMinor;
      }
      if (params.requireAdminApproval !== undefined) {
        trip.require_admin_approval = params.requireAdminApproval;
      }
      trip.version = (trip.version ?? 1) + 1;
    });
  }

  async bumpTripVersion(tripId: string): Promise<number> {
    return this.mutate((db) => {
      const trip = db.trips.find((t) => t.id === tripId);
      if (!trip) return 1;
      trip.version = (trip.version ?? 1) + 1;
      return trip.version;
    });
  }

  async replaceTripStops(tripId: string, stops: StopRow[]): Promise<void> {
    await this.mutate((db) => {
      const trip = db.trips.find((t) => t.id === tripId);
      const existingSegments = db.route_segments.filter((seg) => seg.trip_id === tripId);
      const { segments, syncedStops } = reconcileRouteSegments({
        tripId,
        stops,
        existingSegments,
        baseCurrency: trip?.base_currency ?? 'INR',
      });
      db.stops = [...db.stops.filter((s) => s.trip_id !== tripId), ...syncedStops];
      db.route_segments = [
        ...db.route_segments.filter((seg) => seg.trip_id !== tripId),
        ...segments,
      ];
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async replaceTripRoute(
    tripId: string,
    stops: StopRow[],
    segments: RouteSegmentRow[],
    expectedTripVersion?: number,
  ): Promise<number> {
    return this.mutate((db) => {
      const trip = db.trips.find((t) => t.id === tripId);
      if (
        expectedTripVersion !== undefined &&
        trip &&
        (trip.version ?? 1) !== expectedTripVersion
      ) {
        throw new ConcurrencyConflictError(
          'Itinerary was updated by another member. Refreshed latest route — please review and retry.',
        );
      }
      db.stops = [...db.stops.filter((s) => s.trip_id !== tripId), ...stops];
      db.route_segments = [
        ...db.route_segments.filter((seg) => seg.trip_id !== tripId),
        ...segments,
      ];
      if (!trip) return 1;
      trip.version = (trip.version ?? 1) + 1;
      return trip.version;
    });
  }

  async updateRouteSegment(segment: RouteSegmentRow): Promise<void> {
    await this.mutate((db) => {
      const idx = db.route_segments.findIndex(
        (s) => s.trip_id === segment.trip_id && s.id === segment.id,
      );
      if (idx >= 0) {
        db.route_segments[idx] = segment;
      } else {
        db.route_segments.push(segment);
      }
      const fromStop = db.stops.find(
        (s) => s.trip_id === segment.trip_id && s.id === segment.from_stop_id,
      );
      if (fromStop) {
        fromStop.leg_mode_to_next = segment.travel_mode;
      }
    });
  }

  async toggleStopVote(tripId: string, stopId: string, userId: string): Promise<void> {
    await this.mutate((db) => {
      const stop = db.stops.find((s) => s.trip_id === tripId && s.id === stopId);
      if (!stop) throw new Error('Stop not found');
      const current = stop.votes ?? [];
      stop.votes = current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId];
    });
  }

  async createItineraryVersion(version: ItineraryVersionRow): Promise<void> {
    await this.mutate((db) => {
      db.itinerary_versions.push(version);
    });
  }

  async createExpenseWithSplits(
    expense: ExpenseRow,
    splits: ExpenseSplitRow[],
  ): Promise<void> {
    await this.mutate((db) => {
      db.expenses.push({ ...expense, version: expense.version ?? 1 });
      db.expense_splits.push(...splits);
      const trip = db.trips.find((t) => t.id === expense.trip_id);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async updateExpenseWithSplitsOcc(params: {
    tripId: string;
    expense: ExpenseRow;
    splits: ExpenseSplitRow[];
    expectedVersion?: number;
  }): Promise<void> {
    await this.mutate((db) => {
      const idx = db.expenses.findIndex(
        (e) => e.trip_id === params.tripId && e.id === params.expense.id,
      );
      if (idx === -1) throw new ConcurrencyConflictError('Expense was deleted by another member.');
      const currentVersion = db.expenses[idx].version ?? 1;
      if (params.expectedVersion !== undefined && currentVersion !== params.expectedVersion) {
        throw new ConcurrencyConflictError(
          `Conflict: "${db.expenses[idx].title}" was edited concurrently (v${currentVersion} vs your v${params.expectedVersion}). Reloaded latest changes.`,
        );
      }
      db.expenses[idx] = { ...params.expense, version: currentVersion + 1 };
      db.expense_splits = [
        ...db.expense_splits.filter(
          (es) => !(es.trip_id === params.tripId && es.expense_id === params.expense.id),
        ),
        ...params.splits,
      ];
      const trip = db.trips.find((t) => t.id === params.tripId);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async updateExpenseShareConfirmation(params: {
    tripId: string;
    expenseId: string;
    debtorUserId: string;
    confirmation: ExpenseShareConfirmation;
    expectedVersion?: number;
  }): Promise<void> {
    await this.mutate((db) => {
      const exp = db.expenses.find(
        (e) => e.trip_id === params.tripId && e.id === params.expenseId,
      );
      if (!exp) throw new Error('Expense not found');
      const currentVersion = exp.version ?? 1;
      if (params.expectedVersion !== undefined && currentVersion !== params.expectedVersion) {
        throw new ConcurrencyConflictError(
          `Conflict: "${exp.title}" changed concurrently (v${currentVersion} vs your v${params.expectedVersion}). Reloaded latest state.`,
        );
      }
      exp.share_confirmations = {
        ...(exp.share_confirmations ?? {}),
        [params.debtorUserId]: params.confirmation,
      };
      exp.version = currentVersion + 1;
      exp.updated_at = new Date().toISOString();
      const trip = db.trips.find((t) => t.id === params.tripId);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async deleteExpense(tripId: string, expenseId: string, expectedVersion?: number): Promise<void> {
    await this.mutate((db) => {
      const target = db.expenses.find((e) => e.trip_id === tripId && e.id === expenseId);
      if (!target) throw new ConcurrencyConflictError('Expense was already removed.');
      const currentVersion = target.version ?? 1;
      if (expectedVersion !== undefined && currentVersion !== expectedVersion) {
        throw new ConcurrencyConflictError(
          `Conflict: "${target.title}" was edited concurrently before delete. Reloaded latest data.`,
        );
      }
      db.expenses = db.expenses.filter(
        (e) => !(e.trip_id === tripId && e.id === expenseId),
      );
      db.expense_splits = db.expense_splits.filter(
        (es) => !(es.trip_id === tripId && es.expense_id === expenseId),
      );
      const trip = db.trips.find((t) => t.id === tripId);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async createExpenseAudit(entry: ExpenseAuditRow): Promise<void> {
    await this.mutate((db) => {
      db.expense_audit_logs.push(entry);
    });
  }

  async createNotification(notification: TripNotificationRow): Promise<void> {
    await this.mutate((db) => {
      db.trip_notifications.push(notification);
    });
  }

  async markNotificationsRead(tripId: string, userId: string): Promise<void> {
    await this.mutate((db) => {
      for (const n of db.trip_notifications) {
        if (n.trip_id === tripId && !n.read_by.includes(userId)) {
          n.read_by.push(userId);
        }
      }
    });
  }

  async createPendingApproval(approval: PendingApprovalRow): Promise<void> {
    await this.mutate((db) => {
      db.pending_approvals.push(approval);
      const trip = db.trips.find((t) => t.id === approval.trip_id);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async resolvePendingApproval(params: {
    tripId: string;
    approvalId: string;
    status: 'approved' | 'rejected';
    resolvedByName: string;
  }): Promise<PendingApprovalRow> {
    return this.mutate((db) => {
      const target = db.pending_approvals.find(
        (p) => p.trip_id === params.tripId && p.id === params.approvalId,
      );
      if (!target) throw new Error('Approval request not found');
      if (target.status !== 'pending') {
        throw new ConcurrencyConflictError('This approval request was already resolved.');
      }
      target.status = params.status;
      target.resolved_at = new Date().toISOString();
      target.resolved_by_name = params.resolvedByName;
      const trip = db.trips.find((t) => t.id === params.tripId);
      if (trip) trip.version = (trip.version ?? 1) + 1;
      return target;
    });
  }

  async upsertSettlementPayment(payment: SettlementPaymentRow): Promise<void> {
    await this.mutate((db) => {
      if (!db.settlement_payments) db.settlement_payments = [];
      const idx = db.settlement_payments.findIndex(
        (p) => p.trip_id === payment.trip_id && p.id === payment.id,
      );
      if (idx >= 0) {
        db.settlement_payments[idx] = payment;
      } else {
        db.settlement_payments.push(payment);
      }
      const trip = db.trips.find((t) => t.id === payment.trip_id);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async saveStopSuggestion(suggestion: StopSuggestionRow): Promise<void> {
    await this.mutate((db) => {
      const keyName = suggestion.stop_name.toLowerCase().trim();
      db.stop_suggestions = db.stop_suggestions.filter(
        (s) =>
          !(
            s.trip_id === suggestion.trip_id &&
            (suggestion.stop_id
              ? s.stop_id === suggestion.stop_id
              : s.stop_name.toLowerCase().trim() === keyName)
          ),
      );
      db.stop_suggestions.push(suggestion);
    });
  }

  async upsertMemberLocation(location: MemberLocationRow): Promise<void> {
    await this.mutate((db) => {
      db.member_locations = db.member_locations.filter(
        (l) => !(l.trip_id === location.trip_id && l.user_id === location.user_id),
      );
      db.member_locations.push(location);
      const trip = db.trips.find((t) => t.id === location.trip_id);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async deleteMemberLocations(tripId: string, userIds?: string[]): Promise<void> {
    await this.mutate((db) => {
      if (userIds && userIds.length > 0) {
        const set = new Set(userIds);
        db.member_locations = db.member_locations.filter(
          (l) => !(l.trip_id === tripId && set.has(l.user_id)),
        );
      } else {
        db.member_locations = db.member_locations.filter((l) => l.trip_id !== tripId);
      }
      const trip = db.trips.find((t) => t.id === tripId);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async createMemory(memory: TripMemoryRow): Promise<void> {
    await this.mutate((db) => {
      db.trip_memories.push(memory);
    });
  }

  async toggleMemoryReaction(
    tripId: string,
    memoryId: string,
    emoji: string,
    userId: string,
  ): Promise<void> {
    await this.mutate((db) => {
      const mem = db.trip_memories.find((m) => m.trip_id === tripId && m.id === memoryId);
      if (!mem) return;
      const list = mem.reactions[emoji] ?? [];
      mem.reactions[emoji] = list.includes(userId)
        ? list.filter((id) => id !== userId)
        : [...list, userId];
    });
  }

  async createMessage(message: TripMessageRow): Promise<void> {
    await this.mutate((db) => {
      db.trip_messages.push(message);
    });
  }

  async saveTripCollab(tripId: string, collab: TripCollabState): Promise<void> {
    await this.mutate((db) => {
      if (!db.trip_collab) db.trip_collab = {};
      db.trip_collab[tripId] = collab;
      const trip = db.trips.find((t) => t.id === tripId);
      if (trip) trip.version = (trip.version ?? 1) + 1;
    });
  }

  async seedDemoBundle(params: {
    users: UserRow[];
    trip: TripRow;
    members: TripMemberRow[];
    stops: StopRow[];
    segments?: RouteSegmentRow[];
    itineraryVersions?: ItineraryVersionRow[];
    expenses: ExpenseRow[];
    expenseSplits: ExpenseSplitRow[];
    memberLocations?: MemberLocationRow[];
    memories?: TripMemoryRow[];
    messages?: TripMessageRow[];
    reset: boolean;
  }): Promise<void> {
    await this.mutate((db) => {
      for (const u of params.users) {
        if (!db.users.some((existing) => existing.id === u.id)) {
          db.users.push(u);
        }
      }
      const existingTrip = db.trips.find((t) => t.id === params.trip.id);
      if (existingTrip && !params.reset) {
        existingTrip.invite_token_hash = params.trip.invite_token_hash;
        return;
      }
      db.trips = db.trips.filter((t) => t.id !== params.trip.id);
      const scopedTables = [
        'trip_members',
        'stops',
        'route_segments',
        'itinerary_versions',
        'expenses',
        'expense_splits',
        'expense_audit_logs',
        'trip_notifications',
        'pending_approvals',
        'settlement_payments',
        'stop_suggestions',
        'member_locations',
        'trip_memories',
        'trip_messages',
      ] as const;
      for (const table of scopedTables) {
        const rows = db[table] as { trip_id: string }[] | undefined;
        if (rows) {
          (db[table] as { trip_id: string }[]) = rows.filter(
            (r) => r.trip_id !== params.trip.id,
          );
        }
      }

      db.trips.push(params.trip);
      db.trip_members.push(...params.members);
      const { segments, syncedStops } = reconcileRouteSegments({
        tripId: params.trip.id,
        stops: params.stops,
        existingSegments: params.segments ?? [],
        baseCurrency: params.trip.base_currency,
      });
      db.stops.push(...syncedStops);
      db.route_segments.push(...segments);
      if (params.itineraryVersions) db.itinerary_versions.push(...params.itineraryVersions);
      db.expenses.push(...params.expenses);
      db.expense_splits.push(...params.expenseSplits);
      if (params.memberLocations) db.member_locations.push(...params.memberLocations);
      if (params.memories) db.trip_memories.push(...params.memories);
      if (params.messages) db.trip_messages.push(...params.messages);
    });
  }
}

const POSTGRES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  avatar_url TEXT,
  upi_id TEXT,
  preferred_currency TEXT NOT NULL DEFAULT 'INR',
  auth_provider TEXT NOT NULL DEFAULT 'email',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS upi_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_currency TEXT NOT NULL DEFAULT 'INR';
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'email';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  base_currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  invite_token_hash TEXT NOT NULL,
  join_code TEXT,
  join_code_hash TEXT,
  cover_image_url TEXT,
  estimated_budget_minor BIGINT,
  require_admin_approval BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE trips ADD COLUMN IF NOT EXISTS join_code TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS join_code_hash TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS cover_image_url TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS estimated_budget_minor BIGINT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS require_admin_approval BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS trip_members (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'left')),
  is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  invited_email TEXT,
  guest_claim_code TEXT,
  joined_at TIMESTAMPTZ NOT NULL,
  left_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (trip_id, user_id)
);

ALTER TABLE trip_members ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE trip_members ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE trip_members ADD COLUMN IF NOT EXISTS invited_email TEXT;
ALTER TABLE trip_members ADD COLUMN IF NOT EXISTS guest_claim_code TEXT;
ALTER TABLE trip_members ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS stops (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  planned_arrival TIMESTAMPTZ,
  planned_departure TIMESTAMPTZ,
  stay_minutes INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  leg_mode_to_next TEXT,
  proposed_by_user_id TEXT,
  proposed_by_name TEXT,
  edited_by_user_id TEXT,
  edited_by_name TEXT,
  updated_at TIMESTAMPTZ,
  votes JSONB NOT NULL DEFAULT '[]'::jsonb
);

ALTER TABLE stops ADD COLUMN IF NOT EXISTS proposed_by_user_id TEXT;
ALTER TABLE stops ADD COLUMN IF NOT EXISTS proposed_by_name TEXT;
ALTER TABLE stops ADD COLUMN IF NOT EXISTS edited_by_user_id TEXT;
ALTER TABLE stops ADD COLUMN IF NOT EXISTS edited_by_name TEXT;
ALTER TABLE stops ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE stops ADD COLUMN IF NOT EXISTS votes JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS route_segments (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  from_stop_id TEXT NOT NULL,
  to_stop_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  travel_mode TEXT NOT NULL,
  distance_km INTEGER,
  travel_minutes INTEGER,
  estimated_cost_minor BIGINT,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS itinerary_versions (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  label TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  stops_snapshot JSONB NOT NULL,
  segments_snapshot JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  amount_minor BIGINT NOT NULL,
  category TEXT NOT NULL,
  incurred_at TIMESTAMPTZ NOT NULL,
  paid_by TEXT NOT NULL REFERENCES users(id),
  contributions JSONB,
  split_type TEXT NOT NULL CHECK (split_type IN ('equal', 'exact', 'fixed_upfront')),
  participant_ids JSONB NOT NULL,
  exact_shares JSONB,
  admin_override_membership BOOLEAN NOT NULL DEFAULT FALSE,
  override_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  description TEXT,
  receipt_url TEXT,
  stop_id TEXT,
  is_recurring_or_fixed BOOLEAN NOT NULL DEFAULT FALSE,
  share_confirmations JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ
);

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS contributions JSONB;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_url TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS stop_id TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS is_recurring_or_fixed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS share_confirmations JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS expense_audit_logs (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  expense_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trip_notifications (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  target_user_id TEXT,
  read_by JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pending_approvals (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  requested_by_user_id TEXT NOT NULL,
  requested_by_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolved_by_name TEXT
);

CREATE TABLE IF NOT EXISTS settlement_payments (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  from_user_id TEXT NOT NULL,
  to_user_id TEXT NOT NULL,
  amount_minor BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'marked_paid',
  note TEXT,
  marked_paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_splits (
  id TEXT PRIMARY KEY,
  expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  share_minor BIGINT NOT NULL,
  is_override BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (expense_id, user_id)
);

CREATE TABLE IF NOT EXISTS stop_suggestions (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  stop_id TEXT REFERENCES stops(id) ON DELETE SET NULL,
  stop_name TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('ai', 'curated')),
  notice TEXT,
  items JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS member_locations (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  status_note TEXT NOT NULL DEFAULT '',
  eta_minutes INTEGER,
  target_stop_id TEXT REFERENCES stops(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (trip_id, user_id)
);

CREATE TABLE IF NOT EXISTS trip_memories (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  stop_id TEXT REFERENCES stops(id) ON DELETE SET NULL,
  stop_name TEXT NOT NULL,
  author_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  caption TEXT NOT NULL,
  image_url TEXT,
  reactions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trip_messages (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  sender_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'chat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trip_collab (
  trip_id TEXT PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

class PostgresRepository implements TripSplitDatabase {
  readonly mode = 'postgres' as const;

  constructor(private readonly pool: Pool) {}

  private async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private mapUser(row: Record<string, unknown>): UserRow {
    return {
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      password_hash: row.password_hash ? String(row.password_hash) : null,
      avatar_url: row.avatar_url ? String(row.avatar_url) : null,
      upi_id: row.upi_id ? String(row.upi_id) : null,
      preferred_currency: row.preferred_currency ? String(row.preferred_currency) : 'INR',
      auth_provider: (row.auth_provider ? String(row.auth_provider) : row.is_demo ? 'demo' : 'email') as AuthProvider,
      is_demo: Boolean(row.is_demo),
      is_guest: Boolean(row.is_guest),
      created_at: new Date(String(row.created_at)).toISOString(),
    };
  }

  private mapTrip(row: Record<string, unknown>): TripRow {
    return {
      id: String(row.id),
      name: String(row.name),
      origin: String(row.origin),
      destination: String(row.destination),
      start_date: String(row.start_date),
      end_date: String(row.end_date),
      base_currency: String(row.base_currency),
      status: String(row.status) as TripRow['status'],
      invite_token_hash: String(row.invite_token_hash),
      join_code: row.join_code ? String(row.join_code) : undefined,
      join_code_hash: row.join_code_hash ? String(row.join_code_hash) : undefined,
      cover_image_url: row.cover_image_url ? String(row.cover_image_url) : null,
      estimated_budget_minor:
        row.estimated_budget_minor !== null && row.estimated_budget_minor !== undefined
          ? Number(row.estimated_budget_minor)
          : null,
      require_admin_approval: Boolean(row.require_admin_approval),
      version: row.version !== null && row.version !== undefined ? Number(row.version) : 1,
      created_by: row.created_by ? String(row.created_by) : null,
      created_at: new Date(String(row.created_at)).toISOString(),
    };
  }

  private mapMember(row: Record<string, unknown>): TripMemberRow {
    const isActive = Boolean(row.is_active);
    const leftAt = row.left_at ? new Date(String(row.left_at)).toISOString() : null;
    const rawStatus = row.status ? String(row.status) : undefined;
    const status = resolveMemberStatus({
      status:
        rawStatus === 'invited' || rawStatus === 'active' || rawStatus === 'left'
          ? rawStatus
          : undefined,
      is_active: isActive,
      left_at: leftAt,
    });
    return {
      id: String(row.id),
      trip_id: String(row.trip_id),
      user_id: String(row.user_id),
      display_name: String(row.display_name),
      email: row.invited_email
        ? String(row.invited_email)
        : row.email
          ? String(row.email)
          : undefined,
      avatar_url: row.avatar_url ? String(row.avatar_url) : null,
      upi_id: row.upi_id ? String(row.upi_id) : null,
      role: String(row.role) as TripMemberRow['role'],
      status,
      is_guest: Boolean(row.is_guest),
      invited_email: row.invited_email ? String(row.invited_email) : null,
      guest_claim_code: row.guest_claim_code ? String(row.guest_claim_code) : null,
      preferences: Array.isArray(row.preferences)
        ? (row.preferences as TravelPreference[])
        : [],
      joined_at: new Date(String(row.joined_at)).toISOString(),
      left_at: leftAt,
      is_active: isActive,
    };
  }

  private mapStop(row: Record<string, unknown>): StopRow {
    return {
      id: String(row.id),
      trip_id: String(row.trip_id),
      position: Number(row.position),
      name: String(row.name),
      latitude: row.latitude !== null ? Number(row.latitude) : null,
      longitude: row.longitude !== null ? Number(row.longitude) : null,
      planned_arrival: row.planned_arrival
        ? new Date(String(row.planned_arrival)).toISOString()
        : null,
      planned_departure: row.planned_departure
        ? new Date(String(row.planned_departure)).toISOString()
        : null,
      stay_minutes: Number(row.stay_minutes),
      notes: String(row.notes ?? ''),
      leg_mode_to_next: row.leg_mode_to_next
        ? (String(row.leg_mode_to_next) as StopRow['leg_mode_to_next'])
        : null,
      proposed_by_user_id: row.proposed_by_user_id ? String(row.proposed_by_user_id) : null,
      proposed_by_name: row.proposed_by_name ? String(row.proposed_by_name) : null,
      edited_by_user_id: row.edited_by_user_id ? String(row.edited_by_user_id) : null,
      edited_by_name: row.edited_by_name ? String(row.edited_by_name) : null,
      updated_at: row.updated_at ? new Date(String(row.updated_at)).toISOString() : null,
      votes: Array.isArray(row.votes) ? (row.votes as string[]) : [],
    };
  }

  private mapSegment(row: Record<string, unknown>): RouteSegmentRow {
    return {
      id: String(row.id),
      trip_id: String(row.trip_id),
      from_stop_id: String(row.from_stop_id),
      to_stop_id: String(row.to_stop_id),
      position: Number(row.position),
      travel_mode: String(row.travel_mode) as RouteSegmentRow['travel_mode'],
      distance_km: row.distance_km !== null && row.distance_km !== undefined ? Number(row.distance_km) : null,
      travel_minutes:
        row.travel_minutes !== null && row.travel_minutes !== undefined ? Number(row.travel_minutes) : null,
      estimated_cost_minor:
        row.estimated_cost_minor !== null && row.estimated_cost_minor !== undefined
          ? Number(row.estimated_cost_minor)
          : null,
      notes: String(row.notes ?? ''),
    };
  }

  private mapExpense(row: Record<string, unknown>): ExpenseRow {
    return {
      id: String(row.id),
      trip_id: String(row.trip_id),
      title: String(row.title),
      amount_minor: Number(row.amount_minor),
      category: String(row.category) as ExpenseRow['category'],
      incurred_at: new Date(String(row.incurred_at)).toISOString(),
      paid_by: String(row.paid_by),
      contributions: (row.contributions as Record<string, number> | null) ?? null,
      split_type: String(row.split_type) as ExpenseRow['split_type'],
      participant_ids: (row.participant_ids as string[]) ?? [],
      exact_shares: (row.exact_shares as Record<string, number> | null) ?? null,
      admin_override_membership: Boolean(row.admin_override_membership),
      override_user_ids: (row.override_user_ids as string[]) ?? [],
      description: row.description ? String(row.description) : null,
      receipt_url: row.receipt_url ? String(row.receipt_url) : null,
      stop_id: row.stop_id ? String(row.stop_id) : null,
      is_recurring_or_fixed: Boolean(row.is_recurring_or_fixed),
      share_confirmations:
        (row.share_confirmations as Record<string, ExpenseShareConfirmation> | null) ?? null,
      version: row.version !== null && row.version !== undefined ? Number(row.version) : 1,
      created_by: String(row.created_by),
      created_at: new Date(String(row.created_at)).toISOString(),
      updated_at: row.updated_at ? new Date(String(row.updated_at)).toISOString() : null,
    };
  }

  async findUserById(id: string): Promise<UserRow | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE id = $1', [id]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [
      email,
    ]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async upsertUser(user: UserRow): Promise<UserRow> {
    const norm = {
      ...user,
      email: user.email.toLowerCase(),
      avatar_url: user.avatar_url ?? null,
      upi_id: user.upi_id ?? null,
      preferred_currency: user.preferred_currency ?? 'INR',
      auth_provider: user.auth_provider ?? (user.is_demo ? 'demo' : 'email'),
      is_guest: Boolean(user.is_guest),
    };
    const res = await this.pool.query(
      `INSERT INTO users (id, name, email, password_hash, avatar_url, upi_id, preferred_currency, auth_provider, is_demo, is_guest, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         avatar_url = EXCLUDED.avatar_url,
         upi_id = EXCLUDED.upi_id,
         preferred_currency = EXCLUDED.preferred_currency,
         auth_provider = EXCLUDED.auth_provider,
         is_guest = EXCLUDED.is_guest,
         password_hash = COALESCE(EXCLUDED.password_hash, users.password_hash)
       RETURNING *`,
      [
        norm.id,
        norm.name,
        norm.email,
        norm.password_hash,
        norm.avatar_url,
        norm.upi_id,
        norm.preferred_currency,
        norm.auth_provider,
        norm.is_demo,
        norm.is_guest,
        norm.created_at,
      ],
    );
    return this.mapUser(res.rows[0]);
  }

  async listDemoUsers(): Promise<UserRow[]> {
    const res = await this.pool.query('SELECT * FROM users WHERE is_demo = TRUE');
    return res.rows.map((r) => this.mapUser(r));
  }

  async createSession(session: SessionRow): Promise<SessionRow> {
    await this.pool.query('DELETE FROM sessions WHERE expires_at <= NOW()');
    await this.pool.query(
      `INSERT INTO sessions (id, user_id, expires_at, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET user_id = EXCLUDED.user_id, expires_at = EXCLUDED.expires_at`,
      [session.id, session.user_id, session.expires_at, session.created_at],
    );
    return session;
  }

  async findSessionById(id: string): Promise<SessionRow | null> {
    const res = await this.pool.query(
      'SELECT * FROM sessions WHERE id = $1 AND expires_at > NOW()',
      [id],
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      id: String(r.id),
      user_id: String(r.user_id),
      expires_at: new Date(String(r.expires_at)).toISOString(),
      created_at: new Date(String(r.created_at)).toISOString(),
    };
  }

  async findUserBySessionId(id: string): Promise<UserRow | null> {
    const res = await this.pool.query(
      `SELECT u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.expires_at > NOW()
       LIMIT 1`,
      [id],
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async deleteSession(id: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE id = $1', [id]);
  }

  async listActiveTripsForUser(userId: string): Promise<TripListRecord[]> {
    const res = await this.pool.query(
      `SELECT t.*, tm.role AS viewer_role,
              (SELECT COUNT(*)::int FROM trip_members m WHERE m.trip_id = t.id AND m.is_active = TRUE AND m.left_at IS NULL AND COALESCE(m.status, 'active') <> 'left') AS member_count,
              (SELECT COUNT(*)::int FROM stops s WHERE s.trip_id = t.id) AS stop_count
       FROM trips t
       JOIN trip_members tm ON tm.trip_id = t.id
       WHERE tm.user_id = $1 AND tm.is_active = TRUE AND tm.left_at IS NULL AND COALESCE(tm.status, 'active') = 'active' AND COALESCE(tm.is_guest, FALSE) = FALSE
       ORDER BY t.created_at DESC`,
      [userId],
    );
    return res.rows.map((r) => ({
      trip: this.mapTrip(r),
      role: String(r.viewer_role) as 'admin' | 'member',
      memberCount: Number(r.member_count),
      stopCount: Number(r.stop_count),
    }));
  }

  async listAllTrips(): Promise<TripRow[]> {
    const res = await this.pool.query('SELECT * FROM trips');
    return res.rows.map((r) => this.mapTrip(r));
  }

  async getTripBundle(tripId: string): Promise<TripBundle | null> {
    const tripRes = await this.pool.query('SELECT * FROM trips WHERE id = $1', [tripId]);
    if (tripRes.rows.length === 0) return null;

      const [
        membersRes,
        stopsRes,
        segmentsRes,
        versionsRes,
        expensesRes,
        splitsRes,
        auditsRes,
        notificationsRes,
        approvalsRes,
        settlementPaymentsRes,
        suggestionsRes,
        locationsRes,
        memoriesRes,
        messagesRes,
        collabRes,
      ] = await Promise.all([
        this.pool.query(
          `SELECT tm.*, u.email AS email, u.avatar_url AS avatar_url, u.upi_id AS upi_id
           FROM trip_members tm
           LEFT JOIN users u ON u.id = tm.user_id
           WHERE tm.trip_id = $1
           ORDER BY tm.joined_at ASC`,
          [tripId],
        ),
        this.pool.query('SELECT * FROM stops WHERE trip_id = $1 ORDER BY position ASC', [
          tripId,
        ]),
        this.pool.query('SELECT * FROM route_segments WHERE trip_id = $1 ORDER BY position ASC', [
          tripId,
        ]),
        this.pool.query(
          'SELECT * FROM itinerary_versions WHERE trip_id = $1 ORDER BY version_number DESC',
          [tripId],
        ),
        this.pool.query('SELECT * FROM expenses WHERE trip_id = $1 ORDER BY incurred_at ASC', [
          tripId,
        ]),
        this.pool.query('SELECT * FROM expense_splits WHERE trip_id = $1', [tripId]),
        this.pool.query(
          'SELECT * FROM expense_audit_logs WHERE trip_id = $1 ORDER BY created_at DESC',
          [tripId],
        ),
        this.pool.query(
          'SELECT * FROM trip_notifications WHERE trip_id = $1 ORDER BY created_at DESC',
          [tripId],
        ),
        this.pool.query(
          'SELECT * FROM pending_approvals WHERE trip_id = $1 ORDER BY created_at DESC',
          [tripId],
        ),
        this.pool.query(
          'SELECT * FROM settlement_payments WHERE trip_id = $1 ORDER BY created_at DESC',
          [tripId],
        ),
        this.pool.query(
          'SELECT * FROM stop_suggestions WHERE trip_id = $1 ORDER BY created_at DESC',
          [tripId],
        ),
        this.pool.query('SELECT * FROM member_locations WHERE trip_id = $1', [tripId]),
        this.pool.query(
          'SELECT * FROM trip_memories WHERE trip_id = $1 ORDER BY created_at DESC',
          [tripId],
        ),
        this.pool.query(
          'SELECT * FROM trip_messages WHERE trip_id = $1 ORDER BY created_at ASC',
          [tripId],
        ),
        this.pool.query('SELECT payload FROM trip_collab WHERE trip_id = $1', [tripId]),
      ]);

    const mappedTrip = this.mapTrip(tripRes.rows[0]);
    const mappedStops = stopsRes.rows.map((r) => this.mapStop(r));
    const storedSegments = segmentsRes.rows.map((r) => this.mapSegment(r));
    const { segments } = reconcileRouteSegments({
      tripId,
      stops: mappedStops,
      existingSegments: storedSegments,
      baseCurrency: mappedTrip.base_currency,
    });

    return {
      trip: mappedTrip,
      members: membersRes.rows.map((r) => this.mapMember(r)),
      stops: mappedStops,
      segments,
      itineraryVersions: versionsRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        version_number: Number(r.version_number),
        label: String(r.label),
        created_by_user_id: String(r.created_by_user_id),
        created_by_name: String(r.created_by_name),
        created_at: new Date(String(r.created_at)).toISOString(),
        stops_snapshot: (r.stops_snapshot as StopRow[]) ?? [],
        segments_snapshot: (r.segments_snapshot as RouteSegmentRow[]) ?? [],
      })),
      expenses: expensesRes.rows.map((r) => this.mapExpense(r)),
      expenseSplits: splitsRes.rows.map((r) => ({
        id: String(r.id),
        expense_id: String(r.expense_id),
        trip_id: String(r.trip_id),
        user_id: String(r.user_id),
        share_minor: Number(r.share_minor),
        is_override: Boolean(r.is_override),
      })),
      expenseAuditLogs: auditsRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        expense_id: String(r.expense_id),
        action: String(r.action) as ExpenseAuditRow['action'],
        actor_user_id: String(r.actor_user_id),
        actor_name: String(r.actor_name),
        summary: String(r.summary),
        created_at: new Date(String(r.created_at)).toISOString(),
      })),
      notifications: notificationsRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        kind: String(r.kind) as TripNotificationRow['kind'],
        title: String(r.title),
        body: String(r.body),
        actor_user_id: String(r.actor_user_id),
        actor_name: String(r.actor_name),
        target_user_id: r.target_user_id ? String(r.target_user_id) : null,
        read_by: Array.isArray(r.read_by) ? (r.read_by as string[]) : [],
        created_at: new Date(String(r.created_at)).toISOString(),
      })),
      pendingApprovals: approvalsRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        kind: String(r.kind) as PendingApprovalRow['kind'],
        target_id: String(r.target_id),
        title: String(r.title),
        summary: String(r.summary),
        payload: (r.payload as Record<string, unknown>) ?? {},
        requested_by_user_id: String(r.requested_by_user_id),
        requested_by_name: String(r.requested_by_name),
        status: String(r.status) as PendingApprovalRow['status'],
        created_at: new Date(String(r.created_at)).toISOString(),
        resolved_at: r.resolved_at ? new Date(String(r.resolved_at)).toISOString() : null,
        resolved_by_name: r.resolved_by_name ? String(r.resolved_by_name) : null,
      })),
      settlementPayments: settlementPaymentsRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        from_user_id: String(r.from_user_id),
        to_user_id: String(r.to_user_id),
        amount_minor: Number(r.amount_minor),
        status: String(r.status) as SettlementPaymentRow['status'],
        note: r.note ? String(r.note) : null,
        marked_paid_at: new Date(String(r.marked_paid_at)).toISOString(),
        confirmed_at: r.confirmed_at ? new Date(String(r.confirmed_at)).toISOString() : null,
        created_at: new Date(String(r.created_at)).toISOString(),
      })),
      stopSuggestions: suggestionsRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        stop_id: r.stop_id ? String(r.stop_id) : null,
        stop_name: String(r.stop_name),
        source: String(r.source) as 'ai' | 'curated',
        notice: r.notice ? String(r.notice) : null,
        items: (r.items as StopSuggestionRow['items']) ?? [],
        created_at: new Date(String(r.created_at)).toISOString(),
      })),
      memberLocations: locationsRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        user_id: String(r.user_id),
        latitude: Number(r.latitude),
        longitude: Number(r.longitude),
        status_note: String(r.status_note ?? ''),
        eta_minutes: r.eta_minutes !== null ? Number(r.eta_minutes) : null,
        target_stop_id: r.target_stop_id ? String(r.target_stop_id) : null,
        updated_at: new Date(String(r.updated_at)).toISOString(),
      })),
      memories: memoriesRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        stop_id: r.stop_id ? String(r.stop_id) : null,
        stop_name: String(r.stop_name),
        author_user_id: String(r.author_user_id),
        author_name: String(r.author_name),
        caption: String(r.caption),
        image_url: r.image_url ? String(r.image_url) : null,
        reactions: (r.reactions as Record<string, string[]>) ?? {},
        created_at: new Date(String(r.created_at)).toISOString(),
      })),
      messages: messagesRes.rows.map((r) => ({
        id: String(r.id),
        trip_id: String(r.trip_id),
        sender_user_id: String(r.sender_user_id),
        sender_name: String(r.sender_name),
        body: String(r.body),
        kind: (String(r.kind) === 'system' ? 'system' : 'chat') as 'chat' | 'system',
        created_at: new Date(String(r.created_at)).toISOString(),
      })),
      collab: collabRes.rows[0]?.payload
        ? (collabRes.rows[0].payload as TripCollabState)
        : undefined,
    };
  }

  async createTripRoom(params: {
    trip: TripRow;
    adminMember: TripMemberRow;
    initialStops: StopRow[];
  }): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO trips (id, name, origin, destination, start_date, end_date, base_currency, status, invite_token_hash, join_code, join_code_hash, cover_image_url, estimated_budget_minor, created_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          params.trip.id,
          params.trip.name,
          params.trip.origin,
          params.trip.destination,
          params.trip.start_date,
          params.trip.end_date,
          params.trip.base_currency,
          params.trip.status,
          params.trip.invite_token_hash,
          params.trip.join_code ?? null,
          params.trip.join_code_hash ?? null,
          params.trip.cover_image_url ?? null,
          params.trip.estimated_budget_minor ?? null,
          params.trip.created_by,
          params.trip.created_at,
        ],
      );
      await this.insertMemberClient(client, params.adminMember);
      const { segments, syncedStops } = reconcileRouteSegments({
        tripId: params.trip.id,
        stops: params.initialStops,
        existingSegments: [],
        baseCurrency: params.trip.base_currency,
      });
      for (const s of syncedStops) {
        await this.insertStopClient(client, s);
      }
      for (const seg of segments) {
        await this.insertSegmentClient(client, seg);
      }
    });
  }

  private async insertMemberClient(client: PoolClient, m: TripMemberRow): Promise<void> {
    const status = resolveMemberStatus(m);
    await client.query(
      `INSERT INTO trip_members (id, trip_id, user_id, display_name, role, status, is_guest, invited_email, guest_claim_code, preferences, joined_at, left_at, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13)
       ON CONFLICT (trip_id, user_id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         role = EXCLUDED.role,
         status = EXCLUDED.status,
         is_guest = EXCLUDED.is_guest,
         invited_email = EXCLUDED.invited_email,
         guest_claim_code = EXCLUDED.guest_claim_code,
         preferences = EXCLUDED.preferences,
         joined_at = EXCLUDED.joined_at,
         left_at = EXCLUDED.left_at,
         is_active = EXCLUDED.is_active`,
      [
        m.id,
        m.trip_id,
        m.user_id,
        m.display_name,
        m.role,
        status,
        Boolean(m.is_guest),
        m.invited_email ?? null,
        m.guest_claim_code ?? null,
        JSON.stringify(m.preferences ?? []),
        m.joined_at,
        m.left_at,
        m.is_active,
      ],
    );
  }

  private async insertStopClient(client: PoolClient, s: StopRow): Promise<void> {
    await client.query(
      `INSERT INTO stops (id, trip_id, position, name, latitude, longitude, planned_arrival, planned_departure, stay_minutes, notes, leg_mode_to_next, proposed_by_user_id, proposed_by_name, edited_by_user_id, edited_by_name, updated_at, votes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)`,
      [
        s.id,
        s.trip_id,
        s.position,
        s.name,
        s.latitude,
        s.longitude,
        s.planned_arrival,
        s.planned_departure,
        s.stay_minutes,
        s.notes,
        s.leg_mode_to_next,
        s.proposed_by_user_id ?? null,
        s.proposed_by_name ?? null,
        s.edited_by_user_id ?? null,
        s.edited_by_name ?? null,
        s.updated_at ?? null,
        JSON.stringify(s.votes ?? []),
      ],
    );
  }

  private async insertSegmentClient(client: PoolClient, seg: RouteSegmentRow): Promise<void> {
    await client.query(
      `INSERT INTO route_segments (id, trip_id, from_stop_id, to_stop_id, position, travel_mode, distance_km, travel_minutes, estimated_cost_minor, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        seg.id,
        seg.trip_id,
        seg.from_stop_id,
        seg.to_stop_id,
        seg.position,
        seg.travel_mode,
        seg.distance_km,
        seg.travel_minutes,
        seg.estimated_cost_minor,
        seg.notes ?? '',
      ],
    );
  }

  async upsertTripMember(member: TripMemberRow): Promise<void> {
    await this.withTx((client) => this.insertMemberClient(client, member));
  }

  async updateMemberLeave(
    tripId: string,
    memberId: string,
    leftAt: string | null,
    isActive: boolean,
  ): Promise<void> {
    await this.updateMemberStatus({
      tripId,
      memberId,
      status: isActive && leftAt === null ? 'active' : 'left',
      leftAt,
      isActive,
    });
  }

  async updateMemberStatus(params: {
    tripId: string;
    memberId: string;
    status: MemberActivityStatus;
    leftAt: string | null;
    isActive: boolean;
    joinedAt?: string;
    invitedEmail?: string | null;
    guestClaimCode?: string | null;
  }): Promise<void> {
    await this.pool.query(
      `UPDATE trip_members
       SET status = $1,
           left_at = $2,
           is_active = $3,
           joined_at = COALESCE($4, joined_at),
           invited_email = CASE WHEN $5::text IS NULL THEN invited_email ELSE $5::text END,
           guest_claim_code = CASE WHEN $6::boolean THEN $7 ELSE guest_claim_code END
       WHERE trip_id = $8 AND id = $9`,
      [
        params.status,
        params.leftAt,
        params.isActive,
        params.joinedAt ?? null,
        params.invitedEmail ?? null,
        params.guestClaimCode !== undefined,
        params.guestClaimCode ?? null,
        params.tripId,
        params.memberId,
      ],
    );
  }

  async updateMemberRole(
    tripId: string,
    memberId: string,
    role: 'admin' | 'member',
  ): Promise<void> {
    await this.pool.query(
      'UPDATE trip_members SET role = $1 WHERE trip_id = $2 AND id = $3',
      [role, tripId, memberId],
    );
  }

  async updateMemberPreferences(
    tripId: string,
    memberId: string,
    preferences: TravelPreference[],
  ): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        'UPDATE trip_members SET preferences = $1::jsonb WHERE trip_id = $2 AND id = $3',
        [JSON.stringify(preferences), tripId, memberId],
      );
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [tripId]);
    });
  }

  async transferTripOwnership(params: {
    tripId: string;
    newAdminMemberId: string;
    previousAdminMemberId: string;
    newOwnerUserId: string;
  }): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `UPDATE trip_members SET role = 'admin' WHERE trip_id = $1 AND id = $2`,
        [params.tripId, params.newAdminMemberId],
      );
      await client.query(
        `UPDATE trip_members SET role = 'member' WHERE trip_id = $1 AND id = $2`,
        [params.tripId, params.previousAdminMemberId],
      );
      await client.query(`UPDATE trips SET created_by = $1 WHERE id = $2`, [
        params.newOwnerUserId,
        params.tripId,
      ]);
    });
  }

  async removeTripMember(tripId: string, memberId: string): Promise<void> {
    await this.withTx(async (client) => {
      const targetRes = await client.query(
        'SELECT user_id, is_guest FROM trip_members WHERE trip_id = $1 AND id = $2',
        [tripId, memberId],
      );
      if (targetRes.rows.length === 0) return;
      const guestUserId = String(targetRes.rows[0].user_id);
      const isGuest = Boolean(targetRes.rows[0].is_guest);

      await client.query('DELETE FROM trip_members WHERE trip_id = $1 AND id = $2', [
        tripId,
        memberId,
      ]);
      await client.query(
        'DELETE FROM member_locations WHERE trip_id = $1 AND user_id = $2',
        [tripId, guestUserId],
      );
      if (isGuest) {
        const refRes = await client.query(
          'SELECT 1 FROM trip_members WHERE user_id = $1 LIMIT 1',
          [guestUserId],
        );
        if (refRes.rows.length === 0) {
          await client.query('DELETE FROM users WHERE id = $1 AND is_guest = TRUE', [
            guestUserId,
          ]);
        }
      }
    });
  }

  async claimGuestMember(params: {
    tripId: string;
    memberId: string;
    guestUserId: string;
    claimUser: UserRow;
  }): Promise<void> {
    await this.withTx(async (client) => {
      if (params.guestUserId !== params.claimUser.id) {
        await client.query(
          `UPDATE expenses SET paid_by = $1 WHERE trip_id = $2 AND paid_by = $3`,
          [params.claimUser.id, params.tripId, params.guestUserId],
        );
        await client.query(
          `UPDATE expenses SET created_by = $1 WHERE trip_id = $2 AND created_by = $3`,
          [params.claimUser.id, params.tripId, params.guestUserId],
        );
        const expRows = await client.query(
          `SELECT id, participant_ids, override_user_ids, exact_shares FROM expenses WHERE trip_id = $1`,
          [params.tripId],
        );
        for (const r of expRows.rows) {
          const pids = ((r.participant_ids as string[]) ?? []).map((id) =>
            id === params.guestUserId ? params.claimUser.id : id,
          );
          const oids = ((r.override_user_ids as string[]) ?? []).map((id) =>
            id === params.guestUserId ? params.claimUser.id : id,
          );
          const exact = (r.exact_shares as Record<string, number> | null) ?? null;
          if (exact && Object.prototype.hasOwnProperty.call(exact, params.guestUserId)) {
            exact[params.claimUser.id] = exact[params.guestUserId];
            delete exact[params.guestUserId];
          }
          await client.query(
            `UPDATE expenses SET participant_ids = $1::jsonb, override_user_ids = $2::jsonb, exact_shares = $3::jsonb WHERE id = $4`,
            [JSON.stringify(pids), JSON.stringify(oids), exact ? JSON.stringify(exact) : null, r.id],
          );
        }
        await client.query(
          `UPDATE expense_splits SET user_id = $1 WHERE trip_id = $2 AND user_id = $3`,
          [params.claimUser.id, params.tripId, params.guestUserId],
        );
        await client.query(
          `UPDATE member_locations SET user_id = $1 WHERE trip_id = $2 AND user_id = $3`,
          [params.claimUser.id, params.tripId, params.guestUserId],
        );
        await client.query(
          `UPDATE trip_memories SET author_user_id = $1, author_name = $2 WHERE trip_id = $3 AND author_user_id = $4`,
          [params.claimUser.id, params.claimUser.name, params.tripId, params.guestUserId],
        );
        await client.query(
          `UPDATE trip_messages SET sender_user_id = $1, sender_name = $2 WHERE trip_id = $3 AND sender_user_id = $4`,
          [params.claimUser.id, params.claimUser.name, params.tripId, params.guestUserId],
        );
      }

      await client.query(
        `UPDATE trip_members
         SET user_id = $1,
             display_name = $2,
             is_guest = FALSE,
             status = 'active',
             is_active = TRUE,
             left_at = NULL,
             guest_claim_code = NULL,
             invited_email = $3
         WHERE trip_id = $4 AND id = $5`,
        [params.claimUser.id, params.claimUser.name, params.claimUser.email, params.tripId, params.memberId],
      );

      if (params.guestUserId !== params.claimUser.id) {
        const refRes = await client.query(
          'SELECT 1 FROM trip_members WHERE user_id = $1 LIMIT 1',
          [params.guestUserId],
        );
        if (refRes.rows.length === 0) {
          await client.query('DELETE FROM users WHERE id = $1 AND is_guest = TRUE', [
            params.guestUserId,
          ]);
        }
      }
    });
  }

  async findGuestByClaimCode(
    claimCode: string,
  ): Promise<{ trip: TripRow; member: TripMemberRow } | null> {
    const res = await this.pool.query(
      `SELECT tm.*, t.id AS t_id, t.name AS t_name, t.origin AS t_origin, t.destination AS t_destination,
              t.start_date AS t_start_date, t.end_date AS t_end_date, t.base_currency AS t_base_currency,
              t.status AS t_status, t.invite_token_hash AS t_invite_token_hash,
              t.join_code AS t_join_code, t.join_code_hash AS t_join_code_hash,
              t.created_by AS t_created_by, t.created_at AS t_created_at
       FROM trip_members tm
       JOIN trips t ON t.id = tm.trip_id
       WHERE UPPER(tm.guest_claim_code) = UPPER($1) AND COALESCE(tm.status, 'active') = 'invited'
       LIMIT 1`,
      [claimCode.trim()],
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      member: this.mapMember(r),
      trip: this.mapTrip({
        id: r.t_id,
        name: r.t_name,
        origin: r.t_origin,
        destination: r.t_destination,
        start_date: r.t_start_date,
        end_date: r.t_end_date,
        base_currency: r.t_base_currency,
        status: r.t_status,
        invite_token_hash: r.t_invite_token_hash,
        join_code: r.t_join_code,
        join_code_hash: r.t_join_code_hash,
        created_by: r.t_created_by,
        created_at: r.t_created_at,
      }),
    };
  }

  async listPendingClaimsForUser(email: string): Promise<PendingInviteClaimRecord[]> {
    const res = await this.pool.query(
      `SELECT tm.id AS member_id, tm.display_name, tm.is_guest, tm.invited_email,
              t.id AS trip_id, t.name AS trip_name, t.origin, t.destination, t.start_date, t.end_date
       FROM trip_members tm
       JOIN trips t ON t.id = tm.trip_id
       LEFT JOIN users u ON u.id = tm.user_id
       WHERE COALESCE(tm.status, 'active') = 'invited'
         AND LOWER(COALESCE(tm.invited_email, u.email, '')) = LOWER($1)`,
      [email.trim()],
    );
    return res.rows.map((r) => ({
      tripId: String(r.trip_id),
      tripName: String(r.trip_name),
      origin: String(r.origin),
      destination: String(r.destination),
      startDate: String(r.start_date),
      endDate: String(r.end_date),
      memberId: String(r.member_id),
      displayName: String(r.display_name),
      isGuest: Boolean(r.is_guest),
      invitedEmail: r.invited_email ? String(r.invited_email) : null,
    }));
  }

  async syncMemberDisplayName(userId: string, displayName: string): Promise<void> {
    await this.pool.query('UPDATE trip_members SET display_name = $1 WHERE user_id = $2', [
      displayName,
      userId,
    ]);
  }

  async updateInviteTokenHash(tripId: string, inviteTokenHash: string): Promise<void> {
    await this.pool.query('UPDATE trips SET invite_token_hash = $1 WHERE id = $2', [
      inviteTokenHash,
      tripId,
    ]);
  }

  async updateInviteCodes(
    tripId: string,
    inviteTokenHash: string,
    joinCode: string,
    joinCodeHash: string,
  ): Promise<void> {
    await this.pool.query(
      'UPDATE trips SET invite_token_hash = $1, join_code = $2, join_code_hash = $3 WHERE id = $4',
      [inviteTokenHash, joinCode, joinCodeHash, tripId],
    );
  }

  async closeTrip(tripId: string): Promise<void> {
    await this.pool.query(`UPDATE trips SET status = 'closed' WHERE id = $1`, [tripId]);
  }

  async updateTripDetails(params: {
    tripId: string;
    name?: string;
    startDate?: string;
    endDate?: string;
    coverImageUrl?: string | null;
    estimatedBudgetMinor?: number | null;
    requireAdminApproval?: boolean;
  }): Promise<void> {
    await this.pool.query(
      `UPDATE trips
       SET name = COALESCE($1, name),
           start_date = COALESCE($2, start_date),
           end_date = COALESCE($3, end_date),
           cover_image_url = CASE WHEN $4::boolean THEN $5 ELSE cover_image_url END,
           estimated_budget_minor = CASE WHEN $6::boolean THEN $7 ELSE estimated_budget_minor END,
           require_admin_approval = COALESCE($8, require_admin_approval),
           version = version + 1
       WHERE id = $9`,
      [
        params.name ?? null,
        params.startDate ?? null,
        params.endDate ?? null,
        params.coverImageUrl !== undefined,
        params.coverImageUrl ?? null,
        params.estimatedBudgetMinor !== undefined,
        params.estimatedBudgetMinor ?? null,
        params.requireAdminApproval ?? null,
        params.tripId,
      ],
    );
  }

  async bumpTripVersion(tripId: string): Promise<number> {
    const res = await this.pool.query(
      'UPDATE trips SET version = version + 1 WHERE id = $1 RETURNING version',
      [tripId],
    );
    return Number(res.rows[0]?.version ?? 1);
  }

  async replaceTripStops(tripId: string, stops: StopRow[]): Promise<void> {
    await this.withTx(async (client) => {
      const tripRes = await client.query('SELECT base_currency FROM trips WHERE id = $1', [tripId]);
      const baseCurrency = String(tripRes.rows[0]?.base_currency ?? 'INR');
      const segRes = await client.query('SELECT * FROM route_segments WHERE trip_id = $1', [tripId]);
      const existingSegments = segRes.rows.map((r) => this.mapSegment(r));
      const { segments, syncedStops } = reconcileRouteSegments({
        tripId,
        stops,
        existingSegments,
        baseCurrency,
      });

      await client.query('DELETE FROM stops WHERE trip_id = $1', [tripId]);
      await client.query('DELETE FROM route_segments WHERE trip_id = $1', [tripId]);
      for (const s of syncedStops) {
        await this.insertStopClient(client, s);
      }
      for (const seg of segments) {
        await this.insertSegmentClient(client, seg);
      }
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [tripId]);
    });
  }

  async replaceTripRoute(
    tripId: string,
    stops: StopRow[],
    segments: RouteSegmentRow[],
    expectedTripVersion?: number,
  ): Promise<number> {
    return this.withTx(async (client) => {
      const lockRes = await client.query('SELECT version FROM trips WHERE id = $1 FOR UPDATE', [
        tripId,
      ]);
      const currentVer = Number(lockRes.rows[0]?.version ?? 1);
      if (expectedTripVersion !== undefined && currentVer !== expectedTripVersion) {
        throw new ConcurrencyConflictError(
          'Itinerary was updated by another member. Refreshed latest route — please review and retry.',
        );
      }
      await client.query('DELETE FROM stops WHERE trip_id = $1', [tripId]);
      await client.query('DELETE FROM route_segments WHERE trip_id = $1', [tripId]);
      for (const s of stops) {
        await this.insertStopClient(client, s);
      }
      for (const seg of segments) {
        await this.insertSegmentClient(client, seg);
      }
      const nextVer = currentVer + 1;
      await client.query('UPDATE trips SET version = $1 WHERE id = $2', [nextVer, tripId]);
      return nextVer;
    });
  }

  async updateRouteSegment(segment: RouteSegmentRow): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `UPDATE route_segments
         SET travel_mode = $1, distance_km = $2, travel_minutes = $3, estimated_cost_minor = $4, notes = $5
         WHERE trip_id = $6 AND id = $7`,
        [
          segment.travel_mode,
          segment.distance_km,
          segment.travel_minutes,
          segment.estimated_cost_minor,
          segment.notes ?? '',
          segment.trip_id,
          segment.id,
        ],
      );
      await client.query(
        `UPDATE stops SET leg_mode_to_next = $1 WHERE trip_id = $2 AND id = $3`,
        [segment.travel_mode, segment.trip_id, segment.from_stop_id],
      );
    });
  }

  async toggleStopVote(tripId: string, stopId: string, userId: string): Promise<void> {
    await this.withTx(async (client) => {
      const res = await client.query(
        'SELECT votes FROM stops WHERE trip_id = $1 AND id = $2 FOR UPDATE',
        [tripId, stopId],
      );
      if (res.rows.length === 0) throw new Error('Stop not found');
      const current = (res.rows[0].votes as string[]) ?? [];
      const next = current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId];
      await client.query(
        'UPDATE stops SET votes = $1::jsonb WHERE trip_id = $2 AND id = $3',
        [JSON.stringify(next), tripId, stopId],
      );
    });
  }

  async createItineraryVersion(version: ItineraryVersionRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO itinerary_versions (id, trip_id, version_number, label, created_by_user_id, created_by_name, created_at, stops_snapshot, segments_snapshot)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb)`,
      [
        version.id,
        version.trip_id,
        version.version_number,
        version.label,
        version.created_by_user_id,
        version.created_by_name,
        version.created_at,
        JSON.stringify(version.stops_snapshot),
        JSON.stringify(version.segments_snapshot),
      ],
    );
  }

  async createExpenseWithSplits(
    expense: ExpenseRow,
    splits: ExpenseSplitRow[],
  ): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO expenses (id, trip_id, title, amount_minor, category, incurred_at, paid_by, contributions, split_type, participant_ids, exact_shares, admin_override_membership, override_user_ids, description, receipt_url, stop_id, is_recurring_or_fixed, share_confirmations, version, created_by, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::jsonb,$11::jsonb,$12,$13::jsonb,$14,$15,$16,$17,$18::jsonb,$19,$20,$21,$22)`,
        [
          expense.id,
          expense.trip_id,
          expense.title,
          expense.amount_minor,
          expense.category,
          expense.incurred_at,
          expense.paid_by,
          expense.contributions ? JSON.stringify(expense.contributions) : null,
          expense.split_type,
          JSON.stringify(expense.participant_ids),
          expense.exact_shares ? JSON.stringify(expense.exact_shares) : null,
          expense.admin_override_membership,
          JSON.stringify(expense.override_user_ids),
          expense.description ?? null,
          expense.receipt_url ?? null,
          expense.stop_id ?? null,
          Boolean(expense.is_recurring_or_fixed),
          JSON.stringify(expense.share_confirmations ?? {}),
          expense.version ?? 1,
          expense.created_by,
          expense.created_at,
          expense.updated_at ?? null,
        ],
      );
      for (const sp of splits) {
        await client.query(
          `INSERT INTO expense_splits (id, expense_id, trip_id, user_id, share_minor, is_override)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [sp.id, sp.expense_id, sp.trip_id, sp.user_id, sp.share_minor, sp.is_override],
        );
      }
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [expense.trip_id]);
    });
  }

  async updateExpenseWithSplitsOcc(params: {
    tripId: string;
    expense: ExpenseRow;
    splits: ExpenseSplitRow[];
    expectedVersion?: number;
  }): Promise<void> {
    await this.withTx(async (client) => {
      const lockRes = await client.query(
        'SELECT version, title FROM expenses WHERE trip_id = $1 AND id = $2 FOR UPDATE',
        [params.tripId, params.expense.id],
      );
      if (lockRes.rows.length === 0) {
        throw new ConcurrencyConflictError('Expense was deleted by another member.');
      }
      const currentVersion = Number(lockRes.rows[0].version ?? 1);
      if (params.expectedVersion !== undefined && currentVersion !== params.expectedVersion) {
        throw new ConcurrencyConflictError(
          `Conflict: "${lockRes.rows[0].title}" was edited concurrently (v${currentVersion} vs your v${params.expectedVersion}). Reloaded latest changes.`,
        );
      }
      await client.query(
        `UPDATE expenses
         SET title = $1, amount_minor = $2, category = $3, incurred_at = $4, paid_by = $5,
             contributions = $6::jsonb, split_type = $7, participant_ids = $8::jsonb,
             exact_shares = $9::jsonb, admin_override_membership = $10, override_user_ids = $11::jsonb,
             description = $12, receipt_url = $13, stop_id = $14, is_recurring_or_fixed = $15,
             share_confirmations = $16::jsonb, version = $17, updated_at = $18
         WHERE trip_id = $19 AND id = $20`,
        [
          params.expense.title,
          params.expense.amount_minor,
          params.expense.category,
          params.expense.incurred_at,
          params.expense.paid_by,
          params.expense.contributions ? JSON.stringify(params.expense.contributions) : null,
          params.expense.split_type,
          JSON.stringify(params.expense.participant_ids),
          params.expense.exact_shares ? JSON.stringify(params.expense.exact_shares) : null,
          params.expense.admin_override_membership,
          JSON.stringify(params.expense.override_user_ids),
          params.expense.description ?? null,
          params.expense.receipt_url ?? null,
          params.expense.stop_id ?? null,
          Boolean(params.expense.is_recurring_or_fixed),
          JSON.stringify(params.expense.share_confirmations ?? {}),
          currentVersion + 1,
          new Date().toISOString(),
          params.tripId,
          params.expense.id,
        ],
      );
      await client.query('DELETE FROM expense_splits WHERE trip_id = $1 AND expense_id = $2', [
        params.tripId,
        params.expense.id,
      ]);
      for (const sp of params.splits) {
        await client.query(
          `INSERT INTO expense_splits (id, expense_id, trip_id, user_id, share_minor, is_override)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [sp.id, sp.expense_id, sp.trip_id, sp.user_id, sp.share_minor, sp.is_override],
        );
      }
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [params.tripId]);
    });
  }

  async updateExpenseShareConfirmation(params: {
    tripId: string;
    expenseId: string;
    debtorUserId: string;
    confirmation: ExpenseShareConfirmation;
    expectedVersion?: number;
  }): Promise<void> {
    await this.withTx(async (client) => {
      const lockRes = await client.query(
        'SELECT version, title, share_confirmations FROM expenses WHERE trip_id = $1 AND id = $2 FOR UPDATE',
        [params.tripId, params.expenseId],
      );
      if (lockRes.rows.length === 0) throw new Error('Expense not found');
      const currentVersion = Number(lockRes.rows[0].version ?? 1);
      if (params.expectedVersion !== undefined && currentVersion !== params.expectedVersion) {
        throw new ConcurrencyConflictError(
          `Conflict: "${lockRes.rows[0].title}" changed concurrently. Reloaded latest state.`,
        );
      }
      const nextMap = {
        ...((lockRes.rows[0].share_confirmations as Record<string, ExpenseShareConfirmation>) ?? {}),
        [params.debtorUserId]: params.confirmation,
      };
      await client.query(
        'UPDATE expenses SET share_confirmations = $1::jsonb, version = $2, updated_at = $3 WHERE trip_id = $4 AND id = $5',
        [JSON.stringify(nextMap), currentVersion + 1, new Date().toISOString(), params.tripId, params.expenseId],
      );
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [params.tripId]);
    });
  }

  async deleteExpense(tripId: string, expenseId: string, expectedVersion?: number): Promise<void> {
    await this.withTx(async (client) => {
      const lockRes = await client.query(
        'SELECT version, title FROM expenses WHERE trip_id = $1 AND id = $2 FOR UPDATE',
        [tripId, expenseId],
      );
      if (lockRes.rows.length === 0) {
        throw new ConcurrencyConflictError('Expense was already deleted.');
      }
      const currentVersion = Number(lockRes.rows[0].version ?? 1);
      if (expectedVersion !== undefined && currentVersion !== expectedVersion) {
        throw new ConcurrencyConflictError(
          `Conflict: "${lockRes.rows[0].title}" was edited concurrently before delete. Reloaded latest data.`,
        );
      }
      await client.query('DELETE FROM expenses WHERE trip_id = $1 AND id = $2', [
        tripId,
        expenseId,
      ]);
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [tripId]);
    });
  }

  async createExpenseAudit(entry: ExpenseAuditRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO expense_audit_logs (id, trip_id, expense_id, action, actor_user_id, actor_name, summary, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        entry.id,
        entry.trip_id,
        entry.expense_id,
        entry.action,
        entry.actor_user_id,
        entry.actor_name,
        entry.summary,
        entry.created_at,
      ],
    );
  }

  async createNotification(notification: TripNotificationRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO trip_notifications (id, trip_id, kind, title, body, actor_user_id, actor_name, target_user_id, read_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
      [
        notification.id,
        notification.trip_id,
        notification.kind,
        notification.title,
        notification.body,
        notification.actor_user_id,
        notification.actor_name,
        notification.target_user_id ?? null,
        JSON.stringify(notification.read_by),
        notification.created_at,
      ],
    );
  }

  async markNotificationsRead(tripId: string, userId: string): Promise<void> {
    await this.withTx(async (client) => {
      const res = await client.query(
        'SELECT id, read_by FROM trip_notifications WHERE trip_id = $1 FOR UPDATE',
        [tripId],
      );
      for (const r of res.rows) {
        const readBy = (r.read_by as string[]) ?? [];
        if (!readBy.includes(userId)) {
          readBy.push(userId);
          await client.query('UPDATE trip_notifications SET read_by = $1::jsonb WHERE id = $2', [
            JSON.stringify(readBy),
            r.id,
          ]);
        }
      }
    });
  }

  async createPendingApproval(approval: PendingApprovalRow): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO pending_approvals (id, trip_id, kind, target_id, title, summary, payload, requested_by_user_id, requested_by_name, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)`,
        [
          approval.id,
          approval.trip_id,
          approval.kind,
          approval.target_id,
          approval.title,
          approval.summary,
          JSON.stringify(approval.payload),
          approval.requested_by_user_id,
          approval.requested_by_name,
          approval.status,
          approval.created_at,
        ],
      );
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [approval.trip_id]);
    });
  }

  async resolvePendingApproval(params: {
    tripId: string;
    approvalId: string;
    status: 'approved' | 'rejected';
    resolvedByName: string;
  }): Promise<PendingApprovalRow> {
    return this.withTx(async (client) => {
      const res = await client.query(
        'SELECT * FROM pending_approvals WHERE trip_id = $1 AND id = $2 FOR UPDATE',
        [params.tripId, params.approvalId],
      );
      if (res.rows.length === 0) throw new Error('Approval request not found');
      const r = res.rows[0];
      if (r.status !== 'pending') {
        throw new ConcurrencyConflictError('This approval request was already resolved.');
      }
      const resolvedAt = new Date().toISOString();
      await client.query(
        `UPDATE pending_approvals SET status = $1, resolved_at = $2, resolved_by_name = $3 WHERE id = $4`,
        [params.status, resolvedAt, params.resolvedByName, params.approvalId],
      );
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [params.tripId]);
      return {
        id: String(r.id),
        trip_id: String(r.trip_id),
        kind: String(r.kind) as PendingApprovalRow['kind'],
        target_id: String(r.target_id),
        title: String(r.title),
        summary: String(r.summary),
        payload: (r.payload as Record<string, unknown>) ?? {},
        requested_by_user_id: String(r.requested_by_user_id),
        requested_by_name: String(r.requested_by_name),
        status: params.status,
        created_at: new Date(String(r.created_at)).toISOString(),
        resolved_at: resolvedAt,
        resolved_by_name: params.resolvedByName,
      };
    });
  }

  async upsertSettlementPayment(payment: SettlementPaymentRow): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO settlement_payments (id, trip_id, from_user_id, to_user_id, amount_minor, status, note, marked_paid_at, confirmed_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           note = EXCLUDED.note,
           marked_paid_at = EXCLUDED.marked_paid_at,
           confirmed_at = EXCLUDED.confirmed_at`,
        [
          payment.id,
          payment.trip_id,
          payment.from_user_id,
          payment.to_user_id,
          payment.amount_minor,
          payment.status,
          payment.note ?? null,
          payment.marked_paid_at,
          payment.confirmed_at ?? null,
          payment.created_at,
        ],
      );
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [payment.trip_id]);
    });
  }

  async saveStopSuggestion(suggestion: StopSuggestionRow): Promise<void> {
    await this.withTx(async (client) => {
      if (suggestion.stop_id) {
        await client.query(
          'DELETE FROM stop_suggestions WHERE trip_id = $1 AND stop_id = $2',
          [suggestion.trip_id, suggestion.stop_id],
        );
      } else {
        await client.query(
          'DELETE FROM stop_suggestions WHERE trip_id = $1 AND LOWER(stop_name) = LOWER($2)',
          [suggestion.trip_id, suggestion.stop_name],
        );
      }
      await client.query(
        `INSERT INTO stop_suggestions (id, trip_id, stop_id, stop_name, source, notice, items, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
        [
          suggestion.id,
          suggestion.trip_id,
          suggestion.stop_id,
          suggestion.stop_name,
          suggestion.source,
          suggestion.notice,
          JSON.stringify(suggestion.items),
          suggestion.created_at,
        ],
      );
    });
  }

  async upsertMemberLocation(location: MemberLocationRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO member_locations (id, trip_id, user_id, latitude, longitude, status_note, eta_minutes, target_stop_id, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (trip_id, user_id) DO UPDATE SET
         latitude = EXCLUDED.latitude,
         longitude = EXCLUDED.longitude,
         status_note = EXCLUDED.status_note,
         eta_minutes = EXCLUDED.eta_minutes,
         target_stop_id = EXCLUDED.target_stop_id,
         updated_at = EXCLUDED.updated_at`,
      [
        location.id,
        location.trip_id,
        location.user_id,
        location.latitude,
        location.longitude,
        location.status_note,
        location.eta_minutes,
        location.target_stop_id,
        location.updated_at,
      ],
    );
    await this.pool.query('UPDATE trips SET version = version + 1 WHERE id = $1', [location.trip_id]);
  }

  async deleteMemberLocations(tripId: string, userIds?: string[]): Promise<void> {
    await this.withTx(async (client) => {
      if (userIds && userIds.length > 0) {
        await client.query(
          'DELETE FROM member_locations WHERE trip_id = $1 AND user_id = ANY($2::text[])',
          [tripId, userIds],
        );
      } else {
        await client.query('DELETE FROM member_locations WHERE trip_id = $1', [tripId]);
      }
      await client.query('UPDATE trips SET version = version + 1 WHERE id = $1', [tripId]);
    });
  }

  async createMemory(memory: TripMemoryRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO trip_memories (id, trip_id, stop_id, stop_name, author_user_id, author_name, caption, image_url, reactions, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
      [
        memory.id,
        memory.trip_id,
        memory.stop_id,
        memory.stop_name,
        memory.author_user_id,
        memory.author_name,
        memory.caption,
        memory.image_url,
        JSON.stringify(memory.reactions),
        memory.created_at,
      ],
    );
  }

  async toggleMemoryReaction(
    tripId: string,
    memoryId: string,
    emoji: string,
    userId: string,
  ): Promise<void> {
    await this.withTx(async (client) => {
      const res = await client.query(
        'SELECT reactions FROM trip_memories WHERE trip_id = $1 AND id = $2 FOR UPDATE',
        [tripId, memoryId],
      );
      if (res.rows.length === 0) return;
      const reactions = (res.rows[0].reactions as Record<string, string[]>) ?? {};
      const current = reactions[emoji] ?? [];
      reactions[emoji] = current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId];
      await client.query(
        'UPDATE trip_memories SET reactions = $1::jsonb WHERE trip_id = $2 AND id = $3',
        [JSON.stringify(reactions), tripId, memoryId],
      );
    });
  }

  async createMessage(message: TripMessageRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO trip_messages (id, trip_id, sender_user_id, sender_name, body, kind, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        message.id,
        message.trip_id,
        message.sender_user_id,
        message.sender_name,
        message.body,
        message.kind,
        message.created_at,
      ],
    );
  }

  async saveTripCollab(tripId: string, collab: TripCollabState): Promise<void> {
    await this.pool.query(
      `INSERT INTO trip_collab (trip_id, payload, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (trip_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
      [tripId, JSON.stringify(collab)],
    );
    await this.bumpTripVersion(tripId);
  }

  async seedDemoBundle(params: {
    users: UserRow[];
    trip: TripRow;
    members: TripMemberRow[];
    stops: StopRow[];
    segments?: RouteSegmentRow[];
    itineraryVersions?: ItineraryVersionRow[];
    expenses: ExpenseRow[];
    expenseSplits: ExpenseSplitRow[];
    memberLocations?: MemberLocationRow[];
    memories?: TripMemoryRow[];
    messages?: TripMessageRow[];
    reset: boolean;
  }): Promise<void> {
    await this.withTx(async (client) => {
      for (const u of params.users) {
        await client.query(
          `INSERT INTO users (id, name, email, password_hash, is_demo, created_at)
           VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (id) DO NOTHING`,
          [u.id, u.name, u.email.toLowerCase(), u.password_hash, u.is_demo, u.created_at],
        );
      }
      const existing = await client.query('SELECT id FROM trips WHERE id = $1', [
        params.trip.id,
      ]);
      if (existing.rows.length > 0 && !params.reset) {
        await client.query('UPDATE trips SET invite_token_hash = $1 WHERE id = $2', [
          params.trip.invite_token_hash,
          params.trip.id,
        ]);
        return;
      }
      await client.query('DELETE FROM trips WHERE id = $1', [params.trip.id]);
      await client.query(
        `INSERT INTO trips (id, name, origin, destination, start_date, end_date, base_currency, status, invite_token_hash, join_code, join_code_hash, cover_image_url, estimated_budget_minor, created_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          params.trip.id,
          params.trip.name,
          params.trip.origin,
          params.trip.destination,
          params.trip.start_date,
          params.trip.end_date,
          params.trip.base_currency,
          params.trip.status,
          params.trip.invite_token_hash,
          params.trip.join_code ?? null,
          params.trip.join_code_hash ?? null,
          params.trip.cover_image_url ?? null,
          params.trip.estimated_budget_minor ?? null,
          params.trip.created_by,
          params.trip.created_at,
        ],
      );
      for (const m of params.members) {
        await this.insertMemberClient(client, m);
      }
      const { segments, syncedStops } = reconcileRouteSegments({
        tripId: params.trip.id,
        stops: params.stops,
        existingSegments: params.segments ?? [],
        baseCurrency: params.trip.base_currency,
      });
      for (const s of syncedStops) {
        await this.insertStopClient(client, s);
      }
      for (const seg of segments) {
        await this.insertSegmentClient(client, seg);
      }
      for (const v of params.itineraryVersions ?? []) {
        await client.query(
          `INSERT INTO itinerary_versions (id, trip_id, version_number, label, created_by_user_id, created_by_name, created_at, stops_snapshot, segments_snapshot)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb)`,
          [
            v.id,
            v.trip_id,
            v.version_number,
            v.label,
            v.created_by_user_id,
            v.created_by_name,
            v.created_at,
            JSON.stringify(v.stops_snapshot),
            JSON.stringify(v.segments_snapshot),
          ],
        );
      }
      for (const e of params.expenses) {
        await client.query(
          `INSERT INTO expenses (id, trip_id, title, amount_minor, category, incurred_at, paid_by, split_type, participant_ids, exact_shares, admin_override_membership, override_user_ids, created_by, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12::jsonb,$13,$14)`,
          [
            e.id,
            e.trip_id,
            e.title,
            e.amount_minor,
            e.category,
            e.incurred_at,
            e.paid_by,
            e.split_type,
            JSON.stringify(e.participant_ids),
            e.exact_shares ? JSON.stringify(e.exact_shares) : null,
            e.admin_override_membership,
            JSON.stringify(e.override_user_ids),
            e.created_by,
            e.created_at,
          ],
        );
      }
      for (const sp of params.expenseSplits) {
        await client.query(
          `INSERT INTO expense_splits (id, expense_id, trip_id, user_id, share_minor, is_override)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [sp.id, sp.expense_id, sp.trip_id, sp.user_id, sp.share_minor, sp.is_override],
        );
      }
      for (const loc of params.memberLocations ?? []) {
        await client.query(
          `INSERT INTO member_locations (id, trip_id, user_id, latitude, longitude, status_note, eta_minutes, target_stop_id, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            loc.id,
            loc.trip_id,
            loc.user_id,
            loc.latitude,
            loc.longitude,
            loc.status_note,
            loc.eta_minutes,
            loc.target_stop_id,
            loc.updated_at,
          ],
        );
      }
      for (const mem of params.memories ?? []) {
        await client.query(
          `INSERT INTO trip_memories (id, trip_id, stop_id, stop_name, author_user_id, author_name, caption, image_url, reactions, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
          [
            mem.id,
            mem.trip_id,
            mem.stop_id,
            mem.stop_name,
            mem.author_user_id,
            mem.author_name,
            mem.caption,
            mem.image_url,
            JSON.stringify(mem.reactions),
            mem.created_at,
          ],
        );
      }
      for (const msg of params.messages ?? []) {
        await client.query(
          `INSERT INTO trip_messages (id, trip_id, sender_user_id, sender_name, body, kind, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            msg.id,
            msg.trip_id,
            msg.sender_user_id,
            msg.sender_name,
            msg.body,
            msg.kind,
            msg.created_at,
          ],
        );
      }
    });
  }
}

export async function getDb(): Promise<TripSplitDatabase> {
  if (g.__tripsplitDbMode === 'postgres' && g.__tripsplitPool) {
    return new PostgresRepository(g.__tripsplitPool);
  }
  if (g.__tripsplitDbMode === 'local') {
    return new LocalRelationalRepository();
  }

  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl || dbUrl === EXAMPLE_PLACEHOLDER_DB) {
    g.__tripsplitDbMode = 'local';
    return new LocalRelationalRepository();
  }

  try {
    const isLocalDb =
      /localhost|127\.0\.0\.1/.test(dbUrl) || /[?&]sslmode=disable\b/i.test(dbUrl);
    const pool = new Pool({
      connectionString: dbUrl,
      connectionTimeoutMillis: 10000,
      max: 5,
      ...(isLocalDb ? {} : { ssl: { rejectUnauthorized: false } }),
    });
    await pool.query(POSTGRES_SCHEMA_SQL);
    g.__tripsplitPool = pool;
    g.__tripsplitDbMode = 'postgres';
    return new PostgresRepository(pool);
  } catch (err) {
    console.warn(
      '[TripSplit] Postgres unavailable, using local relational store:',
      err instanceof Error ? err.message : String(err),
    );
    g.__tripsplitPool = null;
    g.__tripsplitDbMode = 'local';
    return new LocalRelationalRepository();
  }
}

export function getDbStorageMode(): 'postgres' | 'local' {
  return g.__tripsplitDbMode === 'postgres' ? 'postgres' : 'local';
}

export function resetDbCacheForTests(): void {
  g.__tripsplitTables = undefined;
  g.__tripsplitDbMode = undefined;
  g.__tripsplitPool = null;
  g.__tripsplitFilePath = undefined;
}
