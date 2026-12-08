import { NextResponse } from 'next/server';
import {
  cleanText,
  ForbiddenError,
  parseMoneyToMinor,
  requireOpenTrip,
  validateIsoDate,
} from '@/src/index';
import { getCurrentUser, validateAvatarUrl } from '@/server/auth';
import { getDb } from '@/server/db';
import { rowToDomainTrip } from '@/server/schema';
import {
  buildTripWorkspaceDTO,
  currencyDecimals,
  mapAuthError,
  requireRoomAdmin,
} from '@/server/trip-service';

export async function GET(
  _request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;
  const db = await getDb();
  const bundle = await db.getTripBundle(tripId);
  if (!bundle) {
    return NextResponse.json({ error: 'Trip not found' }, { status: 404 });
  }

  try {
    const userRooms = await db.listActiveTripsForUser(user.id);
    const workspace = buildTripWorkspaceDTO(bundle, user.id, userRooms);
    return NextResponse.json(workspace);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: 'Unable to load trip' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
    name?: unknown;
    startDate?: unknown;
    endDate?: unknown;
    coverImageUrl?: unknown;
    estimatedBudget?: unknown;
    requireAdminApproval?: unknown;
  };

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    requireRoomAdmin(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const nextName = body.name !== undefined ? cleanText(body.name, 200) : undefined;
    if (body.name !== undefined && !nextName) {
      throw new Error('Trip name is required (max 200 chars)');
    }

    let nextStart: string | undefined;
    let nextEnd: string | undefined;
    if (body.startDate !== undefined) {
      const s = validateIsoDate(body.startDate);
      if (!s.ok) throw new Error(s.errors.join('. '));
      nextStart = s.value;
    }
    if (body.endDate !== undefined) {
      const e = validateIsoDate(body.endDate);
      if (!e.ok) throw new Error(e.errors.join('. '));
      nextEnd = e.value;
    }
    const effectiveStart = nextStart ?? bundle.trip.start_date;
    const effectiveEnd = nextEnd ?? bundle.trip.end_date;
    if (effectiveEnd < effectiveStart) {
      throw new Error('End date cannot be before start date');
    }

    const nextCover =
      body.coverImageUrl !== undefined
        ? validateAvatarUrl(body.coverImageUrl)
        : undefined;

    let nextBudgetMinor: number | null | undefined;
    if (body.estimatedBudget !== undefined) {
      if (body.estimatedBudget === null || String(body.estimatedBudget).trim() === '') {
        nextBudgetMinor = null;
      } else {
        const decimals = currencyDecimals(bundle.trip.base_currency);
        nextBudgetMinor = parseMoneyToMinor(String(body.estimatedBudget), decimals);
      }
    }

    await db.updateTripDetails({
      tripId,
      name: nextName ?? undefined,
      startDate: nextStart,
      endDate: nextEnd,
      coverImageUrl: nextCover,
      estimatedBudgetMinor: nextBudgetMinor,
      requireAdminApproval:
        typeof body.requireAdminApproval === 'boolean'
          ? body.requireAdminApproval
          : undefined,
    });

    const updated = (await db.getTripBundle(tripId))!;
    const userRooms = await db.listActiveTripsForUser(user.id);
    return NextResponse.json(buildTripWorkspaceDTO(updated, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
