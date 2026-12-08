import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  generateInviteToken,
  hashInviteToken,
  isOneOf,
  parseMoneyToMinor,
  TRAVEL_MODES,
  validateTripCreate,
} from '@/src/index';
import type { TravelMode } from '@/src/domain/types';
import {
  generateSixDigitJoinCode,
  getCurrentUser,
  validateAvatarUrl,
} from '@/server/auth';
import { getDb } from '@/server/db';
import { geocodeStopName } from '@/server/geocode';
import { buildTripCalendarEvents, currencyDecimals } from '@/server/trip-service';
import { parseTravelPreferences, type StopRow, type TripMemberRow, type TripRow } from '@/server/schema';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  const db = await getDb();
  const [records, pendingClaims] = await Promise.all([
    db.listActiveTripsForUser(user.id),
    db.listPendingClaimsForUser(user.email),
  ]);
  const bundles = await Promise.all(
    records.slice(0, 12).map((r) => db.getTripBundle(r.trip.id)),
  );
  const calendarEvents = bundles
    .filter((b): b is NonNullable<typeof b> => Boolean(b))
    .flatMap((b) => buildTripCalendarEvents(b.trip, b.stops, b.segments ?? []))
    .sort((a, b) => a.date.localeCompare(b.date));

  return NextResponse.json({
    pendingClaims,
    calendarEvents,
    trips: records.map((r) => ({
      id: r.trip.id,
      name: r.trip.name,
      origin: r.trip.origin,
      destination: r.trip.destination,
      startDate: r.trip.start_date,
      endDate: r.trip.end_date,
      baseCurrency: r.trip.base_currency,
      coverImageUrl: r.trip.cover_image_url ?? null,
      estimatedBudgetMinor: r.trip.estimated_budget_minor ?? null,
      status: r.trip.status,
      role: r.role,
      memberCount: r.memberCount,
      stopCount: r.stopCount,
    })),
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in first' }, { status: 401 });
  }

  const rawBody = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const validation = validateTripCreate(rawBody);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.errors.join('. ') }, { status: 400 });
  }

  let estimatedBudgetMinor: number | null = null;
  if (
    rawBody.estimatedBudget !== undefined &&
    rawBody.estimatedBudget !== null &&
    String(rawBody.estimatedBudget).trim() !== ''
  ) {
    try {
      estimatedBudgetMinor = parseMoneyToMinor(
        String(rawBody.estimatedBudget),
        currencyDecimals(validation.value.baseCurrency),
      );
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Invalid estimated budget' },
        { status: 400 },
      );
    }
  }

  let coverImageUrl: string | null = null;
  if (rawBody.coverImageUrl) {
    try {
      coverImageUrl = validateAvatarUrl(rawBody.coverImageUrl);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Invalid cover image URL' },
        { status: 400 },
      );
    }
  }

  const db = await getDb();
  const existingTrips = await db.listAllTrips();
  const existingJoinCodes = new Set(
    existingTrips.map((t) => t.join_code).filter((c): c is string => Boolean(c)),
  );
  const input = validation.value;
  const inviteToken = generateInviteToken();
  const joinCode = generateSixDigitJoinCode(existingJoinCodes);
  const tripId = `trip-${randomUUID().slice(0, 8)}`;
  const nowIso = new Date().toISOString();

  const trip: TripRow = {
    id: tripId,
    name: input.name,
    origin: input.origin,
    destination: input.destination,
    start_date: input.startDate,
    end_date: input.endDate,
    base_currency: input.baseCurrency,
    status: 'open',
    invite_token_hash: hashInviteToken(inviteToken),
    join_code: joinCode,
    join_code_hash: hashInviteToken(joinCode),
    cover_image_url: coverImageUrl,
    estimated_budget_minor: estimatedBudgetMinor,
    created_by: user.id,
    created_at: nowIso,
  };

  const adminMember: TripMemberRow = {
    id: `mem-${randomUUID().slice(0, 8)}`,
    trip_id: tripId,
    user_id: user.id,
    display_name: user.name,
    role: 'admin',
    status: 'active',
    is_guest: false,
    invited_email: user.email,
    joined_at: nowIso,
    left_at: null,
    is_active: true,
    preferences: parseTravelPreferences(rawBody.preferences),
  };

  const [originGeo, destGeo] = await Promise.all([
    geocodeStopName(input.origin),
    geocodeStopName(input.destination),
  ]);
  const initialTravelMode: TravelMode = isOneOf(TRAVEL_MODES, rawBody.initialTravelMode)
    ? rawBody.initialTravelMode
    : 'car/cab';

  const destinationNotes =
    typeof rawBody.destinationNotes === 'string' && rawBody.destinationNotes.trim()
      ? rawBody.destinationNotes.trim().slice(0, 500)
      : 'Final destination.';

  const initialStops: StopRow[] = [
    {
      id: `stop-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      position: 0,
      name: input.origin,
      latitude: originGeo?.latitude ?? null,
      longitude: originGeo?.longitude ?? null,
      planned_arrival: new Date(`${input.startDate}T09:00:00`).toISOString(),
      planned_departure: new Date(`${input.startDate}T10:00:00`).toISOString(),
      stay_minutes: 60,
      notes: 'Trip starting point.',
      leg_mode_to_next: initialTravelMode,
    },
    {
      id: `stop-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      position: 1,
      name: input.destination,
      latitude: destGeo?.latitude ?? null,
      longitude: destGeo?.longitude ?? null,
      planned_arrival: new Date(`${input.endDate}T10:00:00`).toISOString(),
      planned_departure: new Date(`${input.endDate}T18:00:00`).toISOString(),
      stay_minutes: 480,
      notes: destinationNotes,
      leg_mode_to_next: null,
    },
  ];

  await db.createTripRoom({ trip, adminMember, initialStops });

  return NextResponse.json(
    {
      tripId: trip.id,
      inviteToken,
      joinCode,
    },
    { status: 201 },
  );
}
