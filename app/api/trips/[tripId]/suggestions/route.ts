import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  cleanText,
  FixedWindowRateLimiter,
  ForbiddenError,
  getStopSuggestions,
} from '@/src/index';
import { createResilientGeminiProvider } from '@/server/ai-resilient';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { mapAuthError, requireRoomActiveMember } from '@/server/trip-service';

interface LimiterGlobal {
  __tripsplitAiLimiter?: FixedWindowRateLimiter;
}

function getLimiter(): FixedWindowRateLimiter {
  const g = globalThis as unknown as LimiterGlobal;
  if (!g.__tripsplitAiLimiter) {
    const maxPerMin = Number(process.env.AI_MAX_REQUESTS_PER_MINUTE || 20);
    g.__tripsplitAiLimiter = new FixedWindowRateLimiter(
      Number.isFinite(maxPerMin) && maxPerMin > 0 ? maxPerMin : 20,
    );
  }
  return g.__tripsplitAiLimiter;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    stopName?: unknown;
    stopId?: unknown;
    vibes?: unknown;
  };
  const stopName = cleanText(body.stopName, 120);
  if (!stopName) {
    return NextResponse.json({ error: 'Stop name is required' }, { status: 400 });
  }

  const vibes = Array.isArray(body.vibes)
    ? body.vibes.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).slice(0, 4)
    : [];

  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    requireRoomActiveMember(bundle, user.id);

    const stopId =
      typeof body.stopId === 'string' && bundle.stops.some((s) => s.id === body.stopId)
        ? body.stopId
        : null;

    const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    const timeoutRaw = Number(process.env.AI_TIMEOUT_MS || 20000);
    const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : 20000;

    // Query using clean stopName so curated offline lookup matches city keys reliably,
    // and pass vibe preference in AI query when Gemini is enabled.
    const queryTerm =
      apiKey && vibes.length > 0 ? `${stopName} (${vibes.join(', ')})` : stopName;

    const result = await getStopSuggestions(queryTerm, {
      provider: apiKey ? createResilientGeminiProvider(apiKey) : null,
      timeoutMs,
      limiter: getLimiter(),
    });

    await db.saveStopSuggestion({
      id: `sug-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      stop_id: stopId,
      stop_name: stopName,
      source: result.source,
      notice: result.notice,
      items: result.items,
      created_at: new Date().toISOString(),
    });

    return NextResponse.json(result);
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
