import { NextResponse } from 'next/server';
import {
  cleanText,
  FixedWindowRateLimiter,
  ForbiddenError,
} from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import {
  buildProactiveTripMateInsights,
  executeConfirmedCopilotAction,
  runTripMateOrchestration,
  type PendingCopilotAction,
} from '@/server/tripmate';
import { buildTripWorkspaceDTO, mapAuthError } from '@/server/trip-service';

interface CopilotLimiterGlobal {
  __tripsplitCopilotLimiter?: FixedWindowRateLimiter;
}

function getCopilotLimiter(): FixedWindowRateLimiter {
  const g = globalThis as unknown as CopilotLimiterGlobal;
  if (!g.__tripsplitCopilotLimiter) {
    const maxPerMin = Number(process.env.AI_MAX_REQUESTS_PER_MINUTE || 20);
    g.__tripsplitCopilotLimiter = new FixedWindowRateLimiter(
      Number.isFinite(maxPerMin) && maxPerMin > 0 ? maxPerMin : 20,
    );
  }
  return g.__tripsplitCopilotLimiter;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  const { tripId } = await context.params;
  try {
    const db = await getDb();
    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');
    const ws = buildTripWorkspaceDTO(bundle, user.id, []);
    return NextResponse.json({
      proactiveInsights: buildProactiveTripMateInsights(ws),
    });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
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
    question?: unknown;
    confirmAction?: PendingCopilotAction;
  };

  try {
    const db = await getDb();

    // Confirmed Natural-Language Backend Action (Authorization · Validation · Confirmation · Business logic)
    if (body.confirmAction && typeof body.confirmAction === 'object') {
      const result = await executeConfirmedCopilotAction({
        db,
        tripId,
        userId: user.id,
        action: body.confirmAction,
      });
      return NextResponse.json({
        ...result,
        proactiveInsights: result.workspace
          ? buildProactiveTripMateInsights(result.workspace)
          : [],
      });
    }

    const question = cleanText(body.question, 350);
    if (!question) {
      return NextResponse.json({ error: 'Please type a question or command' }, { status: 400 });
    }

    const bundle = await db.getTripBundle(tripId);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const ws = buildTripWorkspaceDTO(bundle, user.id, []);
    const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    const timeoutRaw = Number(process.env.AI_TIMEOUT_MS || 20000);
    const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : 20000;

    const result = await runTripMateOrchestration({
      question,
      ws,
      apiKey,
      timeoutMs,
      limiter: getCopilotLimiter(),
    });

    return NextResponse.json({
      ...result,
      proactiveInsights: buildProactiveTripMateInsights(ws),
    });
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
