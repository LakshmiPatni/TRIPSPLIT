import { EXPENSE_CATEGORIES, SPLIT_MODES, TRAVEL_MODES } from '../domain/types';
import type {
  ExpenseCategory,
  Minor,
  SplitMode,
  TravelMode,
} from '../domain/types';
import { parseMoneyToMinor } from '../domain/money';

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export interface TripCreateInput {
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
}

export interface StopInput {
  name: string;
  latitude: number | null;
  longitude: number | null;
  plannedArrival: Date | null;
  plannedDeparture: Date | null;
  stayMinutes: number;
  notes: string;
  travelModeToNext: TravelMode | null;
}

export interface ExpenseCreateInput {
  title: string;
  amountMinor: Minor;
  category: ExpenseCategory;
  occurredAt: Date;
  paidBy: string;
  splitMode: SplitMode;
  participantIds: string[];
  exactShares?: Record<string, Minor>;
  overrideUserIds: string[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_CODE = /^[A-Z]{3}$/;
const MAX_TEXT = 200;
const MAX_NOTES = 2000;
const MAX_PARTICIPANTS = 50;

/** Narrows an unknown value to one of a fixed set of strings. */
export function isOneOf<T extends string>(values: readonly T[], input: unknown): input is T {
  return typeof input === 'string' && (values as readonly string[]).includes(input);
}

/** Returns trimmed text, or null when the value is not a non-empty string under maxLength. */
export function cleanText(input: unknown, maxLength: number): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

/** Accepts only real calendar dates in YYYY-MM-DD format. */
export function validateIsoDate(input: unknown): Validation<string> {
  if (typeof input !== 'string' || !ISO_DATE.test(input)) {
    return { ok: false, errors: ['Date must use the YYYY-MM-DD format'] };
  }
  const parsed = new Date(`${input}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== input) {
    return { ok: false, errors: [`"${input}" is not a real calendar date`] };
  }
  return { ok: true, value: input };
}

export function validateTripCreate(raw: unknown): Validation<TripCreateInput> {
  const errors: string[] = [];
  const data = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  const name = cleanText(data.name, MAX_TEXT);
  const origin = cleanText(data.origin, MAX_TEXT);
  const destination = cleanText(data.destination, MAX_TEXT);
  const currency = typeof data.baseCurrency === 'string' ? data.baseCurrency.trim().toUpperCase() : '';
  const start = validateIsoDate(data.startDate);
  const end = validateIsoDate(data.endDate);

  if (!name) errors.push('Trip name is required (max 200 characters)');
  if (!origin) errors.push('Origin is required');
  if (!destination) errors.push('Destination is required');
  if (!CURRENCY_CODE.test(currency)) errors.push('Base currency must be a 3-letter ISO code, e.g. INR');
  if (!start.ok) errors.push(...start.errors);
  if (!end.ok) errors.push(...end.errors);
  if (start.ok && end.ok && end.value < start.value) errors.push('End date cannot be before start date');

  if (errors.length > 0 || !name || !origin || !destination || !start.ok || !end.ok) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: { name, origin, destination, startDate: start.value, endDate: end.value, baseCurrency: currency },
  };
}

export function validateStop(raw: unknown): Validation<StopInput> {
  const errors: string[] = [];
  const data = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  const name = cleanText(data.name, MAX_TEXT);
  if (!name) errors.push('Stop name is required');

  const stayMinutes = Number(data.stayMinutes ?? 0);
  if (!Number.isInteger(stayMinutes) || stayMinutes < 0 || stayMinutes > 60 * 24 * 60) {
    errors.push('Stay duration must be a whole number of minutes (0 to 86400)');
  }

  const travelModeToNext =
    data.travelModeToNext === null || data.travelModeToNext === undefined
      ? null
      : isOneOf(TRAVEL_MODES, data.travelModeToNext)
        ? data.travelModeToNext
        : undefined;
  if (travelModeToNext === undefined) {
    errors.push(`Travel mode must be one of: ${TRAVEL_MODES.join(', ')}`);
  }

  const notes = data.notes === undefined ? '' : cleanText(data.notes, MAX_NOTES) ?? null;
  if (notes === null) errors.push(`Notes must be at most ${MAX_NOTES} characters`);

  const plannedArrival = parseOptionalDate(data.plannedArrival);
  const plannedDeparture = parseOptionalDate(data.plannedDeparture);
  if (plannedArrival === undefined || plannedDeparture === undefined) {
    errors.push('Planned times must be valid date-time strings');
  }

  if (errors.length > 0 || !name || notes === null || travelModeToNext === undefined ||
      plannedArrival === undefined || plannedDeparture === undefined) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      name,
      latitude: typeof data.latitude === 'number' ? data.latitude : null,
      longitude: typeof data.longitude === 'number' ? data.longitude : null,
      plannedArrival,
      plannedDeparture,
      stayMinutes,
      notes,
      travelModeToNext,
    },
  };
}

export function validateExpense(raw: unknown, decimals = 2): Validation<ExpenseCreateInput> {
  const errors: string[] = [];
  const data = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  const title = cleanText(data.title, MAX_TEXT);
  if (!title) errors.push('Expense title is required');

  let amountMinor: Minor | null = null;
  try {
    amountMinor = parseMoneyToMinor(String(data.amount ?? ''), decimals);
    if (amountMinor === 0) errors.push('Amount must be greater than zero');
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'Invalid amount');
  }

  if (!isOneOf(EXPENSE_CATEGORIES, data.category)) {
    errors.push(`Category must be one of: ${EXPENSE_CATEGORIES.join(', ')}`);
  }
  if (!isOneOf(SPLIT_MODES, data.splitMode)) {
    errors.push(`Split mode must be one of: ${SPLIT_MODES.join(', ')}`);
  }

  const occurredAt = typeof data.occurredAt === 'string' ? new Date(data.occurredAt) : null;
  if (!occurredAt || Number.isNaN(occurredAt.getTime())) {
    errors.push('Expense date-time is required and must be valid');
  }

  const paidBy = cleanText(data.paidBy, 100);
  if (!paidBy) errors.push('Who paid is required');

  const participantIds = Array.isArray(data.participantIds)
    ? data.participantIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  if (participantIds.length === 0) errors.push('Select at least one person to split among');
  if (participantIds.length > MAX_PARTICIPANTS) errors.push(`At most ${MAX_PARTICIPANTS} participants`);

  const overrideUserIds = Array.isArray(data.overrideUserIds)
    ? data.overrideUserIds.filter((id): id is string => typeof id === 'string')
    : [];

  let exactShares: Record<string, Minor> | undefined;
  if (data.splitMode === 'exact') {
    const rawShares = (typeof data.exactShares === 'object' && data.exactShares !== null
      ? data.exactShares
      : {}) as Record<string, unknown>;
    exactShares = {};
    for (const [userId, value] of Object.entries(rawShares)) {
      try {
        exactShares[userId] = parseMoneyToMinor(String(value), decimals);
      } catch {
        errors.push(`Invalid exact share for ${userId}`);
      }
    }
  }

  if (errors.length > 0 || !title || amountMinor === null || !occurredAt || !paidBy ||
      !isOneOf(EXPENSE_CATEGORIES, data.category) || !isOneOf(SPLIT_MODES, data.splitMode)) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      title,
      amountMinor,
      category: data.category,
      occurredAt,
      paidBy,
      splitMode: data.splitMode,
      participantIds: [...new Set(participantIds)],
      exactShares,
      overrideUserIds,
    },
  };
}

/** Returns a Date, null for an empty value, or undefined for an invalid value. */
function parseOptionalDate(input: unknown): Date | null | undefined {
  if (input === undefined || input === null || input === '') return null;
  if (typeof input !== 'string') return undefined;
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
