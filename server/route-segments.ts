import { randomUUID } from 'node:crypto';
import type { Minor, TravelMode } from '../src/domain/types';
import type { RouteSegmentRow, StopRow } from './schema';

const MODE_SPEED_KMH: Record<TravelMode, number> = {
  'car/cab': 56,
  bus: 44,
  train: 64,
  flight: 680,
  'bike/two-wheeler': 45,
  walking: 4.8,
};

const MODE_BUFFER_MINS: Record<TravelMode, number> = {
  'car/cab': 0,
  bus: 15,
  train: 20,
  flight: 105,
  'bike/two-wheeler': 10,
  walking: 0,
};

export type SegmentFareBasis = 'per_seat' | 'per_vehicle' | 'free';

export function getSegmentFareBasis(mode: TravelMode): SegmentFareBasis {
  if (mode === 'walking') return 'free';
  if (mode === 'car/cab' || mode === 'bike/two-wheeler') return 'per_vehicle';
  return 'per_seat';
}

/**
 * Computes realistic single-unit INR fares (1 passenger for train/bus/flight,
 * 1 vehicle for cab/bike) using tiered distance bands rather than flat rates.
 */
function computeUnitFareInr(mode: TravelMode, distanceKm: number): number {
  switch (mode) {
    case 'walking':
      return 0;
    case 'train': {
      // Indian Railways 3AC / Chair Car realistic tiered benchmark
      if (distanceKm <= 150) return 80 + distanceKm * 1.4;
      if (distanceKm <= 600) return 140 + distanceKm * 1.25;
      return 280 + distanceKm * 1.05;
    }
    case 'bus': {
      // AC Express / Overnight Volvo Sleeper benchmark
      if (distanceKm <= 80) return 60 + distanceKm * 1.6;
      return 140 + distanceKm * 1.45;
    }
    case 'flight': {
      // Domestic Economy advance-fare curve (base taxes + capped distance slope)
      return 2350 + Math.min(distanceKm, 2400) * 2.1;
    }
    case 'car/cab': {
      // Private AC Sedan/SUV per vehicle (highway tolls + long-haul driver allowance)
      if (distanceKm <= 60) return Math.max(250, 220 + distanceKm * 14);
      if (distanceKm <= 500) return 300 + distanceKm * 13;
      const daysAllowance = Math.max(1, Math.ceil(distanceKm / 600)) * 400;
      return 300 + distanceKm * 13 + daysAllowance;
    }
    case 'bike/two-wheeler': {
      // Fuel + service/rental estimate per bike
      return 60 + distanceKm * 2.9;
    }
  }
}

export function currencyUnitsPerInr(currency: string): number {
  switch (currency.toUpperCase()) {
    case 'USD':
    case 'EUR':
    case 'GBP':
    case 'AUD':
    case 'SGD':
      return 1 / 80;
    case 'AED':
      return 1 / 23;
    case 'JPY':
      return 1.8;
    case 'THB':
      return 0.42;
    case 'INR':
    default:
      return 1;
  }
}

export function haversineDistanceKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
  mode: TravelMode,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  const straightKm = 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  const detourFactor =
    mode === 'flight' ? 1.05 : mode === 'walking' ? 1.15 : mode === 'train' ? 1.18 : 1.22;
  return Math.max(1, Math.round(straightKm * detourFactor));
}

function roundFriendlyMajor(amountMajor: number, currency: string): number {
  if (amountMajor <= 0) return 0;
  if (currency.toUpperCase() === 'INR' && amountMajor >= 100) {
    return Math.round(amountMajor / 10) * 10;
  }
  return Math.round(amountMajor);
}

export function estimateSegmentMetrics(
  fromStop: Pick<StopRow, 'latitude' | 'longitude'>,
  toStop: Pick<StopRow, 'latitude' | 'longitude'>,
  mode: TravelMode,
  currency: string,
  decimals = 2,
  travelerCount = 1,
): {
  distanceKm: number | null;
  travelMinutes: number | null;
  estimatedCostMinor: Minor | null;
  perPersonCostMinor: Minor | null;
  fareBasis: SegmentFareBasis;
} {
  const safeCount = Math.max(1, travelerCount);
  const fareBasis = getSegmentFareBasis(mode);
  const factor = Math.pow(10, decimals);

  if (
    fromStop.latitude === null ||
    fromStop.longitude === null ||
    toStop.latitude === null ||
    toStop.longitude === null
  ) {
    // Never fabricate flat fees when distance cannot be resolved
    return {
      distanceKm: null,
      travelMinutes: null,
      estimatedCostMinor: fareBasis === 'free' ? 0 : null,
      perPersonCostMinor: fareBasis === 'free' ? 0 : null,
      fareBasis,
    };
  }

  const distanceKm = haversineDistanceKm(
    fromStop.latitude,
    fromStop.longitude,
    toStop.latitude,
    toStop.longitude,
    mode,
  );
  const speed = MODE_SPEED_KMH[mode] || 50;
  const buffer = MODE_BUFFER_MINS[mode] || 0;
  const breakMins =
    mode === 'car/cab' && distanceKm > 250 ? Math.floor(distanceKm / 300) * 25 : 0;
  const travelMinutes = Math.max(
    10,
    Math.round((distanceKm / speed) * 60 + buffer + breakMins),
  );

  if (fareBasis === 'free') {
    return {
      distanceKm,
      travelMinutes,
      estimatedCostMinor: 0,
      perPersonCostMinor: 0,
      fareBasis,
    };
  }

  const unitInr = computeUnitFareInr(mode, distanceKm);
  const multiplier =
    mode === 'car/cab'
      ? Math.max(1, Math.ceil(safeCount / 4))
      : mode === 'bike/two-wheeler'
        ? Math.max(1, Math.ceil(safeCount / 2))
        : safeCount;

  const groupMajor = roundFriendlyMajor(
    unitInr * multiplier * currencyUnitsPerInr(currency),
    currency,
  );
  const estimatedCostMinor = Math.max(0, Math.round(groupMajor * factor));
  const perPersonCostMinor = Math.round(estimatedCostMinor / safeCount);

  return {
    distanceKm,
    travelMinutes,
    estimatedCostMinor,
    perPersonCostMinor,
    fareBasis,
  };
}

/**
 * Reconciles consecutive Stop -> Stop route segments cleanly after stops are
 * inserted, reordered, edited, or deleted. Transport mode lives on the
 * connection (from_stop_id -> to_stop_id) rather than the stop itself.
 */
export function reconcileRouteSegments(params: {
  tripId: string;
  stops: StopRow[];
  existingSegments: RouteSegmentRow[];
  baseCurrency: string;
  decimals?: number;
  travelerCount?: number;
  modeHintsByPair?: Record<string, TravelMode>;
}): { segments: RouteSegmentRow[]; syncedStops: StopRow[] } {
  const sortedStops = [...params.stops].sort((a, b) => a.position - b.position);
  const existingByPair = new Map<string, RouteSegmentRow>();
  for (const seg of params.existingSegments) {
    existingByPair.set(`${seg.from_stop_id}::${seg.to_stop_id}`, seg);
  }
  const existingByFrom = new Map<string, RouteSegmentRow>();
  for (const seg of params.existingSegments) {
    if (!existingByFrom.has(seg.from_stop_id)) {
      existingByFrom.set(seg.from_stop_id, seg);
    }
  }

  const decimals = params.decimals ?? 2;
  const travelerCount = Math.max(1, params.travelerCount ?? 1);
  const nextSegments: RouteSegmentRow[] = [];

  for (let i = 0; i < sortedStops.length - 1; i++) {
    const fromStop = sortedStops[i];
    const toStop = sortedStops[i + 1];
    const pairKey = `${fromStop.id}::${toStop.id}`;
    const exactExisting = existingByPair.get(pairKey);
    const hintedMode = params.modeHintsByPair?.[pairKey];

    const mode: TravelMode =
      hintedMode ??
      exactExisting?.travel_mode ??
      fromStop.leg_mode_to_next ??
      existingByFrom.get(fromStop.id)?.travel_mode ??
      'car/cab';

    const computed = estimateSegmentMetrics(
      fromStop,
      toStop,
      mode,
      params.baseCurrency,
      decimals,
      travelerCount,
    );

    const preserveCustomCost = Boolean(
      exactExisting?.is_custom_cost &&
        exactExisting.travel_mode === mode &&
        exactExisting.estimated_cost_minor !== null,
    );

    nextSegments.push({
      id: exactExisting?.id ?? `seg-${randomUUID().slice(0, 8)}`,
      trip_id: params.tripId,
      from_stop_id: fromStop.id,
      to_stop_id: toStop.id,
      position: i,
      travel_mode: mode,
      distance_km: computed.distanceKm,
      travel_minutes: computed.travelMinutes,
      estimated_cost_minor: preserveCustomCost
        ? exactExisting!.estimated_cost_minor
        : computed.estimatedCostMinor,
      is_custom_cost: preserveCustomCost,
      notes: exactExisting?.notes ?? '',
    });
  }

  // Mirror leg_mode_to_next on StopRow solely for compatibility with domain Stop consumers
  const segByFromStop = new Map(nextSegments.map((s) => [s.from_stop_id, s] as const));
  const syncedStops = sortedStops.map((s, idx) => ({
    ...s,
    position: idx,
    leg_mode_to_next:
      idx === sortedStops.length - 1
        ? null
        : segByFromStop.get(s.id)?.travel_mode ?? 'car/cab',
  }));

  return { segments: nextSegments, syncedStops };
}

export interface ScheduleConflict {
  kind: 'self_overlap' | 'segment_overlap' | 'unrealistic_travel';
  severity: 'error' | 'warn';
  stopId: string;
  segmentId?: string;
  message: string;
  suggestedDepartureIso?: string | null;
  suggestedArrivalIso?: string | null;
}

export function analyzeScheduleAndSegments(
  stops: StopRow[],
  segments: RouteSegmentRow[],
): {
  conflicts: ScheduleConflict[];
  segmentAdviceById: Record<
    string,
    {
      status: 'ok' | 'overlap' | 'unrealistic';
      message: string | null;
      suggestedDepartureIso: string | null;
      suggestedArrivalIso: string | null;
    }
  >;
} {
  const sortedStops = [...stops].sort((a, b) => a.position - b.position);
  const stopById = new Map(sortedStops.map((s) => [s.id, s] as const));
  const conflicts: ScheduleConflict[] = [];
  const segmentAdviceById: Record<
    string,
    {
      status: 'ok' | 'overlap' | 'unrealistic';
      message: string | null;
      suggestedDepartureIso: string | null;
      suggestedArrivalIso: string | null;
    }
  > = {};

  for (const s of sortedStops) {
    if (s.planned_arrival && s.planned_departure) {
      const arr = new Date(s.planned_arrival).getTime();
      const dep = new Date(s.planned_departure).getTime();
      if (!Number.isNaN(arr) && !Number.isNaN(dep) && dep < arr) {
        conflicts.push({
          kind: 'self_overlap',
          severity: 'error',
          stopId: s.id,
          message: `Overlap at ${s.name}: departure time is earlier than planned arrival.`,
        });
      }
    }
  }

  for (const seg of [...segments].sort((a, b) => a.position - b.position)) {
    const fromStop = stopById.get(seg.from_stop_id);
    const toStop = stopById.get(seg.to_stop_id);
    if (!fromStop || !toStop) continue;

    const depMs = fromStop.planned_departure
      ? new Date(fromStop.planned_departure).getTime()
      : NaN;
    const arrMs = toStop.planned_arrival
      ? new Date(toStop.planned_arrival).getTime()
      : NaN;
    const travelMs = (seg.travel_minutes ?? 0) * 60_000;

    // Suggest leaving 15 mins earlier than exact travel time so next stop arrival stays realistic
    const suggestedDepartureIso =
      !Number.isNaN(arrMs) && seg.travel_minutes !== null
        ? new Date(arrMs - travelMs - 15 * 60_000).toISOString()
        : null;
    const suggestedArrivalIso =
      !Number.isNaN(depMs) && seg.travel_minutes !== null
        ? new Date(depMs + travelMs).toISOString()
        : null;

    if (!Number.isNaN(depMs) && !Number.isNaN(arrMs)) {
      if (depMs > arrMs) {
        const message = `Schedule overlap: leaving ${fromStop.name} after ${toStop.name} begins.`;
        conflicts.push({
          kind: 'segment_overlap',
          severity: 'error',
          stopId: fromStop.id,
          segmentId: seg.id,
          message,
          suggestedDepartureIso,
          suggestedArrivalIso,
        });
        segmentAdviceById[seg.id] = {
          status: 'overlap',
          message,
          suggestedDepartureIso,
          suggestedArrivalIso,
        };
        continue;
      }

      const gapMinutes = Math.round((arrMs - depMs) / 60_000);
      if (seg.travel_minutes !== null && gapMinutes + 10 < seg.travel_minutes) {
        const message = `Travel time warning: ${fromStop.name} → ${toStop.name} (${seg.travel_mode}, ${seg.distance_km ?? '?'} km) needs ~${seg.travel_minutes} mins, but only ${gapMinutes} mins are scheduled.`;
        conflicts.push({
          kind: 'unrealistic_travel',
          severity: 'warn',
          stopId: toStop.id,
          segmentId: seg.id,
          message,
          suggestedDepartureIso,
          suggestedArrivalIso,
        });
        segmentAdviceById[seg.id] = {
          status: 'unrealistic',
          message,
          suggestedDepartureIso,
          suggestedArrivalIso,
        };
        continue;
      }
    }

    segmentAdviceById[seg.id] = {
      status: 'ok',
      message: null,
      suggestedDepartureIso,
      suggestedArrivalIso,
    };
  }

  return { conflicts, segmentAdviceById };
}
