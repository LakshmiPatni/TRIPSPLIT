import type {
  PendingInviteClaim,
  PublicUser,
  TripSummary,
  UserCalendarEvent,
} from '../components/types';
import {
  getCurrentUser,
  isDemoLoginEnabled,
  isGoogleOAuthConfigured,
  toPublicUser,
} from './auth';
import { getDb } from './db';
import { buildTripCalendarEvents } from './trip-service';

export async function loadLobbyProps(): Promise<{
  initialUser: PublicUser | null;
  initialTrips: TripSummary[];
  initialPendingClaims: PendingInviteClaim[];
  initialCalendarEvents: UserCalendarEvent[];
  storageMode: 'postgres' | 'local';
  aiConfigured: boolean;
  allowDemoLogin: boolean;
  googleOAuthEnabled: boolean;
}> {
  const user = await getCurrentUser();
  const db = await getDb();

  let initialTrips: TripSummary[] = [];
  let initialPendingClaims: PendingInviteClaim[] = [];
  let initialCalendarEvents: UserCalendarEvent[] = [];
  if (user) {
    const [records, claims] = await Promise.all([
      db.listActiveTripsForUser(user.id),
      db.listPendingClaimsForUser(user.email),
    ]);
    initialPendingClaims = claims;
    initialTrips = records.map((r) => ({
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
    }));

    const bundles = await Promise.all(
      records.slice(0, 12).map((r) => db.getTripBundle(r.trip.id)),
    );
    initialCalendarEvents = bundles
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
      .flatMap((b) => buildTripCalendarEvents(b.trip, b.stops, b.segments ?? []))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  return {
    initialUser: user ? toPublicUser(user) : null,
    initialTrips,
    initialPendingClaims,
    initialCalendarEvents,
    storageMode: db.mode,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    allowDemoLogin: isDemoLoginEnabled(),
    googleOAuthEnabled: isGoogleOAuthConfigured(),
  };
}
