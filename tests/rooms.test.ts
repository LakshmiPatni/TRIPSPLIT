import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FixedWindowRateLimiter,
  ForbiddenError,
  generateInviteToken,
  hashInviteToken,
  requireAdmin,
} from '../src/index';
import {
  generateGuestClaimCode,
  generateSixDigitJoinCode,
  isDemoLoginEnabled,
  normalizePreferredCurrency,
  signSessionToken,
  toPublicUser,
  validateAvatarUrl,
  verifySessionToken,
} from '../server/auth';
import { ConcurrencyConflictError, getDb, resetDbCacheForTests } from '../server/db';
import { seedRajasthanDemoTrip } from '../server/demo';
import { subscribeTripEvents } from '../server/realtime';
import {
  analyzeScheduleAndSegments,
  estimateSegmentMetrics,
  reconcileRouteSegments,
} from '../server/route-segments';
import { geocodeStopName } from '../server/geocode';
import { rowToDomainMember } from '../server/schema';
import {
  buildTripWorkspaceDTO,
  checkAndEmitBudgetAlert,
  emitTripLiveActivity,
  mapAuthError,
  requireRoomActiveMember,
} from '../server/trip-service';
import {
  buildProactiveTripMateInsights,
  executeConfirmedCopilotAction,
  runTripMateOrchestration,
} from '../server/tripmate';

describe('relational DB and multi-user room isolation', () => {
  let tempFile: string;
  const origDbUrl = process.env.DATABASE_URL;
  const origDataFile = process.env.TRIPSPLIT_DATA_FILE;

  beforeEach(() => {
    tempFile = path.join(os.tmpdir(), `tripsplit-test-${Date.now()}-${Math.random()}.json`);
    process.env.DATABASE_URL = '';
    process.env.TRIPSPLIT_DATA_FILE = tempFile;
    resetDbCacheForTests();
  });

  afterEach(() => {
    resetDbCacheForTests();
    process.env.DATABASE_URL = origDbUrl;
    process.env.TRIPSPLIT_DATA_FILE = origDataFile;
    if (fs.existsSync(tempFile)) {
      fs.unlinkSync(tempFile);
    }
  });

  it('seeds relational demo tables including expense_splits and enforces room isolation', async () => {
    const db = await getDb();
    expect(db.mode).toBe('local');

    const { tripId } = await seedRajasthanDemoTrip({ reset: true, database: db });
    const bundle = await db.getTripBundle(tripId);
    expect(bundle).not.toBeNull();
    expect(bundle!.members).toHaveLength(4);
    expect(bundle!.stops).toHaveLength(5);
    expect(bundle!.expenses).toHaveLength(10);
    expect(bundle!.expenseSplits.length).toBeGreaterThan(0);

    // Non-member cannot access the room
    const outsider = await db.upsertUser({
      id: 'user-outsider',
      name: 'Outsider',
      email: 'outsider@example.com',
      password_hash: null,
      is_demo: false,
      created_at: new Date().toISOString(),
    });
    expect(() => buildTripWorkspaceDTO(bundle!, outsider.id)).toThrow(ForbiddenError);

    // Demo member can access room, but cannot pass requireAdmin
    const domainMembers = bundle!.members.map(rowToDomainMember);
    expect(() => requireAdmin(domainMembers, 'demo-user-riya')).toThrow(ForbiddenError);
    expect(requireAdmin(domainMembers, 'demo-user-aman').role).toBe('admin');

    // Outsider sees zero rooms; Aman sees Rajasthan room
    expect(await db.listActiveTripsForUser(outsider.id)).toHaveLength(0);
    expect(await db.listActiveTripsForUser('demo-user-aman')).toHaveLength(1);
  });

  it('isolates multiple rooms and enforces active membership after left_at', async () => {
    const db = await getDb();
    const u1 = await db.upsertUser({
      id: 'u1',
      name: 'User One',
      email: 'u1@example.com',
      password_hash: null,
      is_demo: false,
      created_at: new Date().toISOString(),
    });
    const u2 = await db.upsertUser({
      id: 'u2',
      name: 'User Two',
      email: 'u2@example.com',
      password_hash: null,
      is_demo: false,
      created_at: new Date().toISOString(),
    });

    const token = generateInviteToken();
    const now = new Date().toISOString();
    await db.createTripRoom({
      trip: {
        id: 'room-private',
        name: 'Private Goa Room',
        origin: 'Mumbai',
        destination: 'Goa',
        start_date: '2026-12-20',
        end_date: '2026-12-24',
        base_currency: 'INR',
        status: 'open',
        invite_token_hash: hashInviteToken(token),
        created_by: u1.id,
        created_at: now,
      },
      adminMember: {
        id: 'm1',
        trip_id: 'room-private',
        user_id: u1.id,
        display_name: u1.name,
        role: 'admin',
        joined_at: now,
        left_at: null,
        is_active: true,
      },
      initialStops: [],
    });

    expect(await db.listActiveTripsForUser(u1.id)).toHaveLength(1);
    expect(await db.listActiveTripsForUser(u2.id)).toHaveLength(0);

    // u2 joins room, then is marked left
    await db.upsertTripMember({
      id: 'm2',
      trip_id: 'room-private',
      user_id: u2.id,
      display_name: u2.name,
      role: 'member',
      joined_at: now,
      left_at: null,
      is_active: true,
    });
    expect(await db.listActiveTripsForUser(u2.id)).toHaveLength(1);

    await db.updateMemberLeave('room-private', 'm2', new Date().toISOString(), false);
    expect(await db.listActiveTripsForUser(u2.id)).toHaveLength(0);
    const bundle = await db.getTripBundle('room-private');
    expect(() => buildTripWorkspaceDTO(bundle!, u2.id)).toThrow(ForbiddenError);
  });

  it('persists stop_suggestions per trip room', async () => {
    const db = await getDb();
    const { tripId } = await seedRajasthanDemoTrip({ reset: true, database: db });
    await db.saveStopSuggestion({
      id: 'sug-1',
      trip_id: tripId,
      stop_id: 'demo-stop-2',
      stop_name: 'Jaipur',
      source: 'curated',
      notice: 'Curated fallback',
      items: [{ kind: 'place', title: 'Amer Fort', detail: 'Hilltop fort' }],
      created_at: new Date().toISOString(),
    });

    const bundle = await db.getTripBundle(tripId);
    expect(bundle!.stopSuggestions).toHaveLength(1);
    expect(bundle!.stopSuggestions[0].stop_name).toBe('Jaipur');
  });

  it('stores and validates sessions on the server and rejects tampered/expired tokens', async () => {
    const db = await getDb();
    await db.upsertUser({
      id: 'sess-user-1',
      name: 'Session User',
      email: 'sess@example.com',
      password_hash: null,
      is_demo: false,
      created_at: new Date().toISOString(),
    });

    const exp = Date.now() + 60_000;
    await db.createSession({
      id: 'sid-1',
      user_id: 'sess-user-1',
      expires_at: new Date(exp).toISOString(),
      created_at: new Date().toISOString(),
    });

    const token = signSessionToken({ sid: 'sid-1', userId: 'sess-user-1', exp });
    expect(verifySessionToken(token)).toEqual({ sid: 'sid-1', userId: 'sess-user-1', exp });
    expect(verifySessionToken(`${token}tampered`)).toBeNull();
    expect(
      verifySessionToken(signSessionToken({ sid: 'sid-1', userId: 'sess-user-1', exp: Date.now() - 1000 })),
    ).toBeNull();

    expect(await db.findSessionById('sid-1')).not.toBeNull();
    await db.deleteSession('sid-1');
    expect(await db.findSessionById('sid-1')).toBeNull();
  });

  it('controls demo login via ALLOW_DEMO_LOGIN and sanitizes internal errors', () => {
    const prev = process.env.ALLOW_DEMO_LOGIN;
    process.env.ALLOW_DEMO_LOGIN = 'false';
    expect(isDemoLoginEnabled()).toBe(false);
    process.env.ALLOW_DEMO_LOGIN = 'true';
    expect(isDemoLoginEnabled()).toBe(true);
    process.env.ALLOW_DEMO_LOGIN = prev;

    const dbErr = mapAuthError(new Error('connect ECONNREFUSED 127.0.0.1:5432\n  at Socket'));
    expect(dbErr).toEqual({ status: 500, message: 'Internal server error' });
  });

  it('supports profile picture & preferred currency, 6-digit join code, ownership transfer, and invited status access block', async () => {
    const db = await getDb();
    const admin = await db.upsertUser({
      id: 'u-admin',
      name: 'Admin User',
      email: 'admin@example.com',
      password_hash: null,
      avatar_url: validateAvatarUrl('https://example.com/avatar.png'),
      preferred_currency: normalizePreferredCurrency('usd'),
      auth_provider: 'google',
      is_demo: false,
      is_guest: false,
      created_at: new Date().toISOString(),
    });
    expect(toPublicUser(admin)).toMatchObject({
      avatarUrl: 'https://example.com/avatar.png',
      preferredCurrency: 'USD',
      authProvider: 'google',
    });
    expect(() => validateAvatarUrl('javascript:alert(1)')).toThrow();

    const member = await db.upsertUser({
      id: 'u-member',
      name: 'Member User',
      email: 'member@example.com',
      password_hash: null,
      preferred_currency: 'INR',
      is_demo: false,
      created_at: new Date().toISOString(),
    });
    const invitedUser = await db.upsertUser({
      id: 'u-invited',
      name: 'Invited User',
      email: 'invited@example.com',
      password_hash: null,
      preferred_currency: 'INR',
      is_demo: false,
      created_at: new Date().toISOString(),
    });

    const joinCode = generateSixDigitJoinCode();
    expect(joinCode).toMatch(/^\d{6}$/);
    const token = generateInviteToken();
    const now = new Date().toISOString();

    await db.createTripRoom({
      trip: {
        id: 'room-module1',
        name: 'Module 1 Trip',
        origin: 'Delhi',
        destination: 'Manali',
        start_date: '2026-12-20',
        end_date: '2026-12-24',
        base_currency: 'USD',
        status: 'open',
        invite_token_hash: hashInviteToken(token),
        join_code: joinCode,
        join_code_hash: hashInviteToken(joinCode),
        created_by: admin.id,
        created_at: now,
      },
      adminMember: {
        id: 'mem-admin',
        trip_id: 'room-module1',
        user_id: admin.id,
        display_name: admin.name,
        role: 'admin',
        status: 'active',
        joined_at: now,
        left_at: null,
        is_active: true,
      },
      initialStops: [],
    });

    await db.upsertTripMember({
      id: 'mem-active',
      trip_id: 'room-module1',
      user_id: member.id,
      display_name: member.name,
      role: 'member',
      status: 'active',
      joined_at: now,
      left_at: null,
      is_active: true,
    });
    await db.upsertTripMember({
      id: 'mem-invited',
      trip_id: 'room-module1',
      user_id: invitedUser.id,
      display_name: invitedUser.name,
      role: 'member',
      status: 'invited',
      invited_email: invitedUser.email,
      joined_at: now,
      left_at: null,
      is_active: false,
    });

    // Unaccepted 'invited' user is blocked from accessing private room
    let bundle = (await db.getTripBundle('room-module1'))!;
    expect(() => requireRoomActiveMember(bundle, invitedUser.id)).toThrow(ForbiddenError);
    expect(() => buildTripWorkspaceDTO(bundle, invitedUser.id)).toThrow(ForbiddenError);
    expect(await db.listPendingClaimsForUser('invited@example.com')).toHaveLength(1);

    // Ownership transfer promotes member to admin and demotes old admin
    await db.transferTripOwnership({
      tripId: 'room-module1',
      newAdminMemberId: 'mem-active',
      previousAdminMemberId: 'mem-admin',
      newOwnerUserId: member.id,
    });
    bundle = (await db.getTripBundle('room-module1'))!;
    const dtoAsNewOwner = buildTripWorkspaceDTO(bundle, member.id);
    expect(dtoAsNewOwner.currentUser.role).toBe('admin');
    expect(dtoAsNewOwner.trip.joinCode).toBe(joinCode);
    expect(dtoAsNewOwner.members.find((m) => m.id === 'mem-admin')?.role).toBe('member');

    // Removing unaccepted invited member deletes cleanly
    await db.removeTripMember('room-module1', 'mem-invited');
    bundle = (await db.getTripBundle('room-module1'))!;
    expect(bundle.members.some((m) => m.id === 'mem-invited')).toBe(false);
  });

  it('tracks expenses on a temporary Guest profile and preserves all totals when claimed after signup', async () => {
    const db = await getDb();
    const now = new Date().toISOString();

    const admin = await db.upsertUser({
      id: 'u-host',
      name: 'Host Admin',
      email: 'host@example.com',
      password_hash: null,
      is_demo: false,
      created_at: now,
    });
    const guestUser = await db.upsertUser({
      id: 'guest-vikram',
      name: 'Vikram Rao',
      email: 'guest-vikram@guest.tripsplit.local',
      password_hash: null,
      auth_provider: 'guest',
      is_demo: false,
      is_guest: true,
      created_at: now,
    });

    const claimCode = generateGuestClaimCode();
    await db.createTripRoom({
      trip: {
        id: 'room-guest',
        name: 'Goa Guest Room',
        origin: 'Pune',
        destination: 'Goa',
        start_date: '2026-12-20',
        end_date: '2026-12-22',
        base_currency: 'INR',
        status: 'open',
        invite_token_hash: hashInviteToken(generateInviteToken()),
        join_code: '654321',
        join_code_hash: hashInviteToken('654321'),
        created_by: admin.id,
        created_at: now,
      },
      adminMember: {
        id: 'm-host',
        trip_id: 'room-guest',
        user_id: admin.id,
        display_name: admin.name,
        role: 'admin',
        status: 'active',
        joined_at: '2026-12-20T08:00:00.000Z',
        left_at: null,
        is_active: true,
      },
      initialStops: [],
    });

    await db.upsertTripMember({
      id: 'm-guest',
      trip_id: 'room-guest',
      user_id: guestUser.id,
      display_name: guestUser.name,
      role: 'member',
      status: 'invited',
      is_guest: true,
      invited_email: 'vikram.real@example.com',
      guest_claim_code: claimCode,
      joined_at: '2026-12-20T08:00:00.000Z',
      left_at: null,
      is_active: true,
    });

    // Host tracks an expense split 50/50 with Guest Vikram (INR 1000 = 100000 minor)
    await db.createExpenseWithSplits(
      {
        id: 'exp-guest-1',
        trip_id: 'room-guest',
        title: 'Dinner at Baga',
        amount_minor: 100000,
        category: 'food',
        incurred_at: '2026-12-20T20:00:00.000Z',
        paid_by: admin.id,
        split_type: 'equal',
        participant_ids: [admin.id, guestUser.id],
        exact_shares: null,
        admin_override_membership: false,
        override_user_ids: [],
        created_by: admin.id,
        created_at: now,
      },
      [
        {
          id: 'sp-1',
          expense_id: 'exp-guest-1',
          trip_id: 'room-guest',
          user_id: admin.id,
          share_minor: 50000,
          is_override: false,
        },
        {
          id: 'sp-2',
          expense_id: 'exp-guest-1',
          trip_id: 'room-guest',
          user_id: guestUser.id,
          share_minor: 50000,
          is_override: false,
        },
      ],
    );

    const preClaimBundle = (await db.getTripBundle('room-guest'))!;
    const preClaimDto = buildTripWorkspaceDTO(preClaimBundle, admin.id);
    expect(preClaimDto.members.find((m) => m.id === 'm-guest')?.netMinor).toBe(-50000);

    // Lookup by claim code and email match works before claim
    const foundByCode = await db.findGuestByClaimCode(claimCode);
    expect(foundByCode?.member.id).toBe('m-guest');
    expect(await db.listPendingClaimsForUser('vikram.real@example.com')).toHaveLength(1);

    // Vikram registers later as a real user and claims his guest profile
    const realVikram = await db.upsertUser({
      id: 'usr-vikram-real',
      name: 'Vikram Rao',
      email: 'vikram.real@example.com',
      password_hash: null,
      is_demo: false,
      is_guest: false,
      created_at: new Date().toISOString(),
    });

    await db.claimGuestMember({
      tripId: 'room-guest',
      memberId: 'm-guest',
      guestUserId: guestUser.id,
      claimUser: realVikram,
    });

    const postClaimBundle = (await db.getTripBundle('room-guest'))!;
    const dtoAsVikram = buildTripWorkspaceDTO(postClaimBundle, realVikram.id);
    const vikramMember = dtoAsVikram.members.find((m) => m.userId === realVikram.id);
    expect(vikramMember).toBeDefined();
    expect(vikramMember?.status).toBe('active');
    expect(vikramMember?.isGuest).toBe(false);
    expect(vikramMember?.netMinor).toBe(-50000);
    expect(dtoAsVikram.settlement.transfers[0]).toMatchObject({
      fromUserId: realVikram.id,
      toUserId: admin.id,
      amountMinor: 50000,
    });
    expect(await db.findUserById(guestUser.id)).toBeNull();
  });

  it('models transport mode per route segment, updates segments on insert/reorder, detects unrealistic travel windows, and snapshots itinerary versions', async () => {
    const db = await getDb();
    const now = new Date().toISOString();
    const admin = await db.upsertUser({
      id: 'u-route-admin',
      name: 'Route Admin',
      email: 'route@example.com',
      password_hash: null,
      is_demo: false,
      created_at: now,
    });

    await db.createTripRoom({
      trip: {
        id: 'room-route',
        name: 'Segment & Health Trip',
        origin: 'Delhi',
        destination: 'Udaipur',
        start_date: '2026-12-10',
        end_date: '2026-12-13',
        base_currency: 'INR',
        status: 'open',
        invite_token_hash: hashInviteToken(generateInviteToken()),
        estimated_budget_minor: 500000, // INR 5,000
        created_by: admin.id,
        created_at: now,
      },
      adminMember: {
        id: 'm-route-admin',
        trip_id: 'room-route',
        user_id: admin.id,
        display_name: admin.name,
        role: 'admin',
        status: 'active',
        joined_at: now,
        left_at: null,
        is_active: true,
      },
      initialStops: [
        {
          id: 's-delhi',
          trip_id: 'room-route',
          position: 0,
          name: 'Delhi',
          latitude: 28.6139,
          longitude: 77.209,
          planned_arrival: '2026-12-10T07:00:00.000Z',
          planned_departure: '2026-12-10T08:00:00.000Z',
          stay_minutes: 60,
          notes: 'Depart India Gate',
          leg_mode_to_next: 'train',
          proposed_by_user_id: admin.id,
          proposed_by_name: admin.name,
          votes: [admin.id],
        },
        {
          id: 's-jaipur',
          trip_id: 'room-route',
          position: 1,
          name: 'Jaipur',
          latitude: 26.9124,
          longitude: 75.7873,
          planned_arrival: '2026-12-10T08:25:00.000Z', // Only 25 mins after Delhi departure -> unrealistic!
          planned_departure: '2026-12-11T10:00:00.000Z',
          stay_minutes: 1535,
          notes: 'Amber Fort',
          leg_mode_to_next: 'car/cab',
          proposed_by_user_id: admin.id,
          proposed_by_name: admin.name,
          votes: [],
        },
        {
          id: 's-udaipur',
          trip_id: 'room-route',
          position: 2,
          name: 'Udaipur',
          latitude: 24.5854,
          longitude: 73.7125,
          planned_arrival: '2026-12-11T18:00:00.000Z',
          planned_departure: '2026-12-13T17:00:00.000Z',
          stay_minutes: 2820,
          notes: 'Lake Pichola',
          leg_mode_to_next: null,
          proposed_by_user_id: admin.id,
          proposed_by_name: admin.name,
          votes: [],
        },
      ],
    });

    let bundle = (await db.getTripBundle('room-route'))!;
    expect(bundle.segments).toHaveLength(2);
    expect(bundle.segments[0]).toMatchObject({
      from_stop_id: 's-delhi',
      to_stop_id: 's-jaipur',
      travel_mode: 'train',
    });
    expect(bundle.segments[0].distance_km).toBeGreaterThan(200);
    expect(bundle.segments[0].estimated_cost_minor).toBeGreaterThan(0);

    // Detects unrealistic Delhi -> Jaipur 25m travel window
    const analysis = analyzeScheduleAndSegments(bundle.stops, bundle.segments);
    expect(analysis.conflicts.some((c) => c.kind === 'unrealistic_travel')).toBe(true);
    expect(analysis.segmentAdviceById[bundle.segments[0].id]?.suggestedDepartureIso).toBeTruthy();

    // Save Version 1
    await db.createItineraryVersion({
      id: 'ver-1',
      trip_id: 'room-route',
      version_number: 1,
      label: 'Original 3-stop loop',
      created_by_user_id: admin.id,
      created_by_name: admin.name,
      created_at: now,
      stops_snapshot: bundle.stops,
      segments_snapshot: bundle.segments,
    });

    // Insert Ajmer between Jaipur and Udaipur, setting Jaipur->Ajmer=car/cab and Ajmer->Udaipur=bus
    const insertedStops = [
      bundle.stops[0],
      bundle.stops[1],
      {
        id: 's-ajmer',
        trip_id: 'room-route',
        position: 2,
        name: 'Ajmer',
        latitude: 26.4499,
        longitude: 74.6399,
        planned_arrival: '2026-12-11T13:00:00.000Z',
        planned_departure: '2026-12-11T15:00:00.000Z',
        stay_minutes: 120,
        notes: 'Dargah visit',
        leg_mode_to_next: 'bus' as const,
        proposed_by_user_id: admin.id,
        proposed_by_name: admin.name,
        votes: [],
      },
      { ...bundle.stops[2], position: 3 },
    ];
    const { segments: afterInsertSegs, syncedStops: afterInsertStops } = reconcileRouteSegments({
      tripId: 'room-route',
      stops: insertedStops,
      existingSegments: bundle.segments,
      baseCurrency: 'INR',
      modeHintsByPair: {
        's-jaipur::s-ajmer': 'car/cab',
        's-ajmer::s-udaipur': 'bus',
      },
    });
    await db.replaceTripRoute('room-route', afterInsertStops, afterInsertSegs);

    bundle = (await db.getTripBundle('room-route'))!;
    expect(bundle.segments).toHaveLength(3);
    expect(bundle.segments.map((s) => `${s.from_stop_id}->${s.to_stop_id}:${s.travel_mode}`)).toEqual([
      's-delhi->s-jaipur:train',
      's-jaipur->s-ajmer:car/cab',
      's-ajmer->s-udaipur:bus',
    ]);

    // Vote toggle and Overview / Health DTO check
    await db.toggleStopVote('room-route', 's-ajmer', admin.id);
    bundle = (await db.getTripBundle('room-route'))!;
    const dto = buildTripWorkspaceDTO(bundle, admin.id);
    expect(dto.stops.find((s) => s.id === 's-ajmer')?.votes).toContain(admin.id);
    expect(dto.overview.dayCount).toBe(4);
    expect(dto.itineraryVersions).toHaveLength(1);
    expect(dto.overview.health.find((h) => h.key === 'budget')?.badge).toBe('Within budget');
    expect(dto.overview.health.find((h) => h.key === 'itinerary')?.badge).toBe('Incomplete');
  });

  it('supports multi-payer rich expenses, two-step share payment Done flow, OCC conflicts, approvals, and open-only notifications', async () => {
    const db = await getDb();
    const now = '2026-12-01T00:00:00.000Z';
    const riya = await db.upsertUser({
      id: 'u-riya-exp',
      name: 'Riya',
      email: 'riya-exp@example.com',
      password_hash: 'pw',
      is_demo: false,
      created_at: now,
    });
    const aman = await db.upsertUser({
      id: 'u-aman-exp',
      name: 'Aman',
      email: 'aman-exp@example.com',
      password_hash: 'pw',
      is_demo: false,
      created_at: now,
    });
    const karan = await db.upsertUser({
      id: 'u-karan-exp',
      name: 'Karan',
      email: 'karan-exp@example.com',
      password_hash: 'pw',
      is_demo: false,
      created_at: now,
    });

    await db.createTripRoom({
      trip: {
        id: 'room-rich',
        name: 'Jaipur Live Sync',
        origin: 'Delhi',
        destination: 'Jaipur',
        start_date: '2026-12-10',
        end_date: '2026-12-12',
        base_currency: 'INR',
        invite_token_hash: hashInviteToken('rich-tok'),
        join_code: '654321',
        status: 'open',
        require_admin_approval: true,
        version: 1,
        created_by: riya.id,
        created_at: now,
      },
      adminMember: {
        id: 'mr-riya',
        trip_id: 'room-rich',
        user_id: riya.id,
        display_name: 'Riya',
        role: 'admin',
        status: 'active',
        joined_at: now,
        left_at: null,
        is_active: true,
      },
      initialStops: [],
    });
    await db.upsertTripMember({
      id: 'mr-aman',
      trip_id: 'room-rich',
      user_id: aman.id,
      display_name: 'Aman',
      role: 'member',
      status: 'active',
      joined_at: now,
      left_at: null,
      is_active: true,
    });
    await db.upsertTripMember({
      id: 'mr-karan',
      trip_id: 'room-rich',
      user_id: karan.id,
      display_name: 'Karan',
      role: 'member',
      status: 'active',
      joined_at: now,
      left_at: null,
      is_active: true,
    });

    // Multi-payer ₹1,500 expense (Riya paid ₹1,000, Aman paid ₹500; split 500 each across 3)
    const expId = 'exp-multi-1';
    await db.createExpenseWithSplits(
      {
        id: expId,
        trip_id: 'room-rich',
        title: 'Heritage Haveli Dinner',
        amount_minor: 150000,
        category: 'food',
        incurred_at: '2026-12-10T20:00:00.000Z',
        paid_by: riya.id,
        contributions: {
          [riya.id]: 100000,
          [aman.id]: 50000,
        },
        split_type: 'equal',
        participant_ids: [riya.id, aman.id, karan.id],
        exact_shares: null,
        admin_override_membership: false,
        override_user_ids: [],
        description: 'Group dinner near Hawa Mahal',
        receipt_url: 'https://example.com/receipt.jpg',
        stop_id: null,
        is_recurring_or_fixed: false,
        share_confirmations: {},
        version: 1,
        created_by: riya.id,
        created_at: '2026-12-10T20:05:00.000Z',
      },
      [
        {
          id: 'sp-1',
          expense_id: expId,
          trip_id: 'room-rich',
          user_id: riya.id,
          share_minor: 50000,
          is_override: false,
        },
        {
          id: 'sp-2',
          expense_id: expId,
          trip_id: 'room-rich',
          user_id: aman.id,
          share_minor: 50000,
          is_override: false,
        },
        {
          id: 'sp-3',
          expense_id: expId,
          trip_id: 'room-rich',
          user_id: karan.id,
          share_minor: 50000,
          is_override: false,
        },
      ],
    );

    const netByUser = (d: ReturnType<typeof buildTripWorkspaceDTO>) =>
      Object.fromEntries(d.members.map((m) => [m.userId, m.netMinor]));

    let bundle = (await db.getTripBundle('room-rich'))!;
    let dto = buildTripWorkspaceDTO(bundle, karan.id);
    expect(netByUser(dto)).toEqual({
      [riya.id]: 50000, // paid 1000 - share 500 = +500
      [aman.id]: 0, // paid 500 - share 500 = 0
      [karan.id]: -50000, // paid 0 - share 500 = -500
    });
    expect(dto.expenses[0].isDone).toBe(false);
    expect(dto.expenses[0].description).toBe('Group dinner near Hawa Mahal');

    // Step 1: Karan marks share paid -> balance should NOT settle yet until Riya confirms
    await db.updateExpenseShareConfirmation({
      tripId: 'room-rich',
      expenseId: expId,
      debtorUserId: karan.id,
      confirmation: {
        debtorUserId: karan.id,
        recipientUserId: riya.id,
        amountMinor: 50000,
        status: 'marked_paid',
        markedPaidAt: '2026-12-10T21:00:00.000Z',
        confirmedAt: null,
        note: 'Paid via UPI',
      },
    });
    bundle = (await db.getTripBundle('room-rich'))!;
    dto = buildTripWorkspaceDTO(bundle, riya.id);
    expect(netByUser(dto)[karan.id]).toBe(-50000);
    expect(dto.expenses[0].isDone).toBe(false);

    // Step 2: Riya confirms "Yes, Received" -> Karan's balance zeroes out & expense becomes Done
    await db.updateExpenseShareConfirmation({
      tripId: 'room-rich',
      expenseId: expId,
      debtorUserId: karan.id,
      confirmation: {
        debtorUserId: karan.id,
        recipientUserId: riya.id,
        amountMinor: 50000,
        status: 'confirmed_received',
        markedPaidAt: '2026-12-10T21:00:00.000Z',
        confirmedAt: '2026-12-10T21:02:00.000Z',
        note: 'Received!',
      },
    });
    bundle = (await db.getTripBundle('room-rich'))!;
    dto = buildTripWorkspaceDTO(bundle, riya.id);
    expect(netByUser(dto)).toEqual({
      [riya.id]: 0,
      [aman.id]: 0,
      [karan.id]: 0,
    });
    expect(dto.expenses[0].isDone).toBe(true);

    // OCC test: stale expectedVersion on edit or delete throws 409 ConcurrencyConflictError
    await expect(
      db.updateExpenseWithSplitsOcc({
        tripId: 'room-rich',
        expense: { ...bundle.expenses[0], title: 'Stale overwrite' },
        splits: bundle.expenseSplits,
        expectedVersion: 1, // stale since share confirmations bumped version
      }),
    ).rejects.toBeInstanceOf(ConcurrencyConflictError);

    await expect(db.deleteExpense('room-rich', expId, 1)).rejects.toBeInstanceOf(
      ConcurrencyConflictError,
    );

    // Live SSE + Notifications: emitted when OPEN, suppressed when CLOSED
    const seenEvents: string[] = [];
    const unsubscribe = subscribeTripEvents('room-rich', (ev) => {
      seenEvents.push(ev.summary);
    });

    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'expense',
      title: 'New expense added',
      body: 'Riya added ₹1,500 dinner',
      actorUserId: riya.id,
      actorName: 'Riya',
    });
    expect(seenEvents).toHaveLength(1);

    await db.closeTrip('room-rich');
    const closedBundle = (await db.getTripBundle('room-rich'))!;
    await emitTripLiveActivity({
      db,
      trip: closedBundle.trip,
      kind: 'payment',
      title: 'Should not fire on closed trip',
      body: 'Ignored',
      actorUserId: aman.id,
      actorName: 'Aman',
    });
    unsubscribe();
    expect(seenEvents).toHaveLength(1);
    expect(closedBundle.notifications).toHaveLength(1);

    // Admin approval queue create & resolve
    await db.createPendingApproval({
      id: 'app-1',
      trip_id: 'room-rich',
      kind: 'expense_delete',
      target_id: expId,
      title: 'Delete Heritage Haveli Dinner',
      summary: 'Karan requested to delete expense',
      payload: { expenseId: expId },
      requested_by_user_id: karan.id,
      requested_by_name: 'Karan',
      status: 'pending',
      created_at: '2026-12-11T09:00:00.000Z',
    });
    const resolved = await db.resolvePendingApproval({
      tripId: 'room-rich',
      approvalId: 'app-1',
      status: 'approved',
      resolvedByName: 'Riya',
    });
    expect(resolved.status).toBe('approved');
    expect(resolved.resolved_by_name).toBe('Riya');
  });

  it('computes member financial position, recalculates settlement payments, fires budget alerts, blends preferences, and executes confirmed TripMate NL actions', async () => {
    const db = await getDb();
    await seedRajasthanDemoTrip({ reset: true, database: db });
    const bundle = (await db.getTripBundle('demo-rajasthan-6day'))!;
    const amanMember = bundle.members.find((m) => m.user_id === 'demo-user-aman')!;
    const riyaMember = bundle.members.find((m) => m.user_id === 'demo-user-riya')!;
    const karanMember = bundle.members.find((m) => m.user_id === 'demo-user-karan')!;
    const nehaMember = bundle.members.find((m) => m.user_id === 'demo-user-neha')!;

    expect(amanMember.preferences).toEqual(['historical', 'nature']);
    expect(riyaMember.preferences).toEqual(['shopping', 'food']);
    expect(karanMember.preferences).toEqual(['adventure', 'nightlife']);
    expect(nehaMember.preferences).toEqual(['relaxation', 'budget_friendly']);

    // Demo trip uses past dates strictly before today and clears live location once met
    const todayIso = new Date().toISOString().slice(0, 10);
    expect(bundle.trip.end_date < todayIso).toBe(true);
    expect(bundle.memberLocations).toEqual([]);

    // Sharing and clearing live location via deleteMemberLocations
    await db.upsertMemberLocation({
      id: 'loc-test-1',
      trip_id: bundle.trip.id,
      user_id: amanMember.user_id,
      latitude: 26.49,
      longitude: 74.55,
      status_note: 'Waiting at Pushkar',
      eta_minutes: 0,
      target_stop_id: 'demo-stop-4',
      updated_at: new Date().toISOString(),
    });
    expect((await db.getTripBundle(bundle.trip.id))!.memberLocations).toHaveLength(1);
    await db.deleteMemberLocations(bundle.trip.id, [amanMember.user_id]);
    expect((await db.getTripBundle(bundle.trip.id))!.memberLocations).toHaveLength(0);

    // Check financial position metrics on every member
    let dto = buildTripWorkspaceDTO(bundle, amanMember.user_id);
    for (const m of dto.members) {
      expect(m.owedToOthersMinor).toBeGreaterThanOrEqual(0);
      expect(m.owedByOthersMinor).toBeGreaterThanOrEqual(0);
    }
    expect(dto.activityFeed.length).toBeGreaterThan(0);

    // Module 7 step 7-8: Mark one simplified transfer completed -> Confirm received -> balances drop
    const firstTransfer = dto.settlement.transfers[0];
    expect(firstTransfer).toBeDefined();
    await db.upsertSettlementPayment({
      id: 'sp-demo-1',
      trip_id: bundle.trip.id,
      from_user_id: firstTransfer.fromUserId,
      to_user_id: firstTransfer.toUserId,
      amount_minor: firstTransfer.amountMinor,
      status: 'confirmed_received',
      note: 'Settled via UPI',
      marked_paid_at: new Date().toISOString(),
      confirmed_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });
    const afterSettleBundle = (await db.getTripBundle(bundle.trip.id))!;
    const afterSettleDto = buildTripWorkspaceDTO(afterSettleBundle, firstTransfer.fromUserId);
    const totalTransfersBefore = dto.settlement.transfers.reduce((a, t) => a + t.amountMinor, 0);
    const totalTransfersAfter = afterSettleDto.settlement.transfers.reduce(
      (a, t) => a + t.amountMinor,
      0,
    );
    expect(totalTransfersAfter).toBe(totalTransfersBefore - firstTransfer.amountMinor);

    // Proactive TripMate insights automatically detect blended preferences & financial status
    const insights = buildProactiveTripMateInsights(afterSettleDto);
    expect(insights.some((c) => c.domain === 'Group tools')).toBe(true);

    // Budget optimization question without live API key answers with verified data + Finance/Trip tools
    const optRes = await runTripMateOrchestration({
      question: 'Can we make our Jaipur trip cheaper?',
      ws: afterSettleDto,
      apiKey: '',
      timeoutMs: 5000,
      limiter: new FixedWindowRateLimiter(20),
    });
    expect(optRes.toolsUsed).toContain('Finance tools');
    expect(optRes.toolsUsed).toContain('Trip tools');
    expect(optRes.answer).toContain('Current spend is');

    // Capability 6 NL management returns a confirmation gate first, then executes cleanly on confirmation
    const nlPreview = await runTripMateOrchestration({
      question: 'Add an expense of 1200 for Airport Cab paid by Aman',
      ws: afterSettleDto,
      apiKey: '',
      timeoutMs: 5000,
      limiter: new FixedWindowRateLimiter(20),
    });
    expect(nlPreview.source).toBe('tool_confirmation');
    expect(nlPreview.pendingAction?.actionType).toBe('create_expense');

    const executed = await executeConfirmedCopilotAction({
      db,
      tripId: bundle.trip.id,
      userId: amanMember.user_id,
      action: nlPreview.pendingAction!,
    });
    expect(executed.source).toBe('tool_executed');
    expect(executed.workspace?.expenses.some((e) => e.title === 'Airport Cab')).toBe(true);

    // Trigger budget limit check when total spend exceeds estimatedBudgetMinor (₹30,000 demo budget -> add ₹25,000)
    await db.createExpenseWithSplits(
      {
        id: 'exp-budget-spike',
        trip_id: bundle.trip.id,
        title: 'Palace Group Booking',
        amount_minor: 2500000,
        category: 'stay',
        incurred_at: new Date().toISOString(),
        paid_by: amanMember.user_id,
        split_type: 'equal',
        participant_ids: [amanMember.user_id, riyaMember.user_id],
        exact_shares: null,
        admin_override_membership: false,
        override_user_ids: [],
        created_by: amanMember.user_id,
        created_at: new Date().toISOString(),
      },
      [],
    );
    await checkAndEmitBudgetAlert({
      db,
      tripId: bundle.trip.id,
      actorUserId: amanMember.user_id,
      actorName: amanMember.display_name,
    });
    const budgetBundle = (await db.getTripBundle(bundle.trip.id))!;
    expect(budgetBundle.notifications.some((n) => n.kind === 'budget')).toBe(true);

    // Transport fares & best route ideas prompt must NOT mis-trigger mutation confirmation
    const fareAdvice = await runTripMateOrchestration({
      question:
        'Our transport modes now include Jaipur -> Ajmer (train). Give best fare comparisons across transport modes, booking tips, and best route ideas for our itinerary.',
      ws: afterSettleDto,
      apiKey: '',
      timeoutMs: 5000,
      limiter: new FixedWindowRateLimiter(20),
    });
    expect(fareAdvice.source).toBe('deterministic');
    expect(fareAdvice.pendingAction).toBeUndefined();
    expect(fareAdvice.toolsUsed).toContain('Trip tools');
    expect(fareAdvice.toolsUsed).toContain('Travel tools');
    expect(fareAdvice.answer).toContain('Best Fare Estimates & Mode Comparisons');
    expect(fareAdvice.answer).toContain('Best Route & Corridor Ideas');

    // Realistic tiered fares & zero bogus fees on unresolved stops
    const pune = await geocodeStopName('Pune');
    const varanasi = await geocodeStopName('Varanasi');
    const ayodhya = await geocodeStopName('Ayodhya');
    expect(pune).not.toBeNull();
    expect(varanasi).not.toBeNull();
    expect(ayodhya).not.toBeNull();

    const trainLong = estimateSegmentMetrics(
      { latitude: pune!.latitude, longitude: pune!.longitude },
      { latitude: varanasi!.latitude, longitude: varanasi!.longitude },
      'train',
      'INR',
      2,
      1,
    );
    expect(trainLong.distanceKm).toBeGreaterThan(1200);
    expect(trainLong.perPersonCostMinor).toBeGreaterThanOrEqual(150000);
    expect(trainLong.perPersonCostMinor).toBeLessThanOrEqual(240000);

    const flightLong = estimateSegmentMetrics(
      { latitude: pune!.latitude, longitude: pune!.longitude },
      { latitude: varanasi!.latitude, longitude: varanasi!.longitude },
      'flight',
      'INR',
      2,
      1,
    );
    expect(flightLong.perPersonCostMinor).toBeGreaterThanOrEqual(400000);
    expect(flightLong.perPersonCostMinor).toBeLessThanOrEqual(750000);

    const unknownStop = estimateSegmentMetrics(
      { latitude: varanasi!.latitude, longitude: varanasi!.longitude },
      { latitude: null, longitude: null },
      'flight',
      'INR',
      2,
      1,
    );
    expect(unknownStop.distanceKm).toBeNull();
    expect(unknownStop.estimatedCostMinor).toBeNull();

    // Non-Rajasthan custom trip (Mumbai -> Pune -> Varanasi -> Ayodhya) hydrates coords cleanly
    const customNow = new Date().toISOString();
    await db.createTripRoom({
      trip: {
        id: 'room-custom-ayodhya',
        name: 'Custom Route Test',
        origin: 'Mumbai',
        destination: 'Ayodhya',
        start_date: '2026-12-15',
        end_date: '2026-12-19',
        base_currency: 'INR',
        status: 'open',
        invite_token_hash: hashInviteToken(generateInviteToken()),
        join_code: '888999',
        join_code_hash: hashInviteToken('888999'),
        created_by: amanMember.user_id,
        created_at: customNow,
      },
      adminMember: {
        id: 'mem-custom-admin',
        trip_id: 'room-custom-ayodhya',
        user_id: amanMember.user_id,
        display_name: amanMember.display_name,
        role: 'admin',
        status: 'active',
        joined_at: customNow,
        left_at: null,
        is_active: true,
      },
      initialStops: [
        {
          id: 'cs-1',
          trip_id: 'room-custom-ayodhya',
          position: 0,
          name: 'Mumbai',
          latitude: null,
          longitude: null,
          planned_arrival: customNow,
          planned_departure: customNow,
          stay_minutes: 60,
          notes: '',
          leg_mode_to_next: 'train',
        },
        {
          id: 'cs-2',
          trip_id: 'room-custom-ayodhya',
          position: 1,
          name: 'Pune',
          latitude: null,
          longitude: null,
          planned_arrival: null,
          planned_departure: null,
          stay_minutes: 180,
          notes: '',
          leg_mode_to_next: 'bus',
        },
        {
          id: 'cs-3',
          trip_id: 'room-custom-ayodhya',
          position: 2,
          name: 'Ayodhya',
          latitude: null,
          longitude: null,
          planned_arrival: null,
          planned_departure: null,
          stay_minutes: 360,
          notes: '',
          leg_mode_to_next: null,
        },
      ],
    });
    const customBundle = (await db.getTripBundle('room-custom-ayodhya'))!;
    const customDto = buildTripWorkspaceDTO(customBundle, amanMember.user_id, []);
    expect(customDto.stops.every((s) => s.latitude !== null && s.longitude !== null)).toBe(true);
    expect(customDto.segments).toHaveLength(2);
    expect(customDto.segments[0].travelMode).toBe('train');
    expect(customDto.segments[1].travelMode).toBe('bus');
    expect(customDto.segments[0].perPersonCostMinor).toBeGreaterThan(0);
    // Real user trips MUST start with clean empty polls/checklist/announcements (never demo copy)
    expect(customDto.collab.polls).toHaveLength(0);
    expect(customDto.collab.checklist).toHaveLength(0);
    expect(customDto.collab.announcements).toHaveLength(0);
  });
});
