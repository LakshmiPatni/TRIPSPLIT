import { parseSuggestionJson, type SuggestionProvider } from '../src/index';

export function getModelChain(): string[] {
  const configured = process.env.AI_MODEL?.trim() || 'gemini-3-flash-preview';
  const healthyDefaults = [
    'gemini-3-flash-preview',
    'gemini-3.1-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-flash-latest',
  ];
  if (configured === 'gemini-3.8-flash') {
    return [...healthyDefaults, configured];
  }
  return [configured, ...healthyDefaults.filter((m) => m !== configured)];
}

function combineTimeoutSignal(outer: AbortSignal, ms: number): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([outer, AbortSignal.timeout(ms)]);
  }
  return outer;
}

function normalizeSuggestionKind(rawKind: unknown): 'food' | 'place' | 'travel_tip' {
  const k = String(rawKind ?? '').trim().toLowerCase();
  if (k === 'food' || k === 'place' || k === 'travel_tip') return k;
  if (/\b(food|eat|dish|snack|drink|cafe|dining|restaurant|cuisine|meal)\b/.test(k)) return 'food';
  if (/\b(tip|advice|transport|timing|best time|safety|getting around|pack|etiquette)\b/.test(k)) {
    return 'travel_tip';
  }
  return 'place';
}

function extractAndNormalizeSuggestionJson(raw: string): string {
  const cleaned = raw.replace(/```json|```/gi, '').trim();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return cleaned;
      }
    }
  }

  const obj = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
  const list = Array.isArray(parsed)
    ? parsed
    : obj
      ? (obj.items ?? obj.suggestions ?? obj.recommendations ?? obj.data)
      : null;

  if (!Array.isArray(list)) return cleaned;

  const normalized = list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      kind: normalizeSuggestionKind(item.kind ?? item.category ?? item.type),
      title: String(item.title ?? item.name ?? '').trim(),
      detail: String(item.detail ?? item.description ?? '').trim(),
    }))
    .filter((item) => item.title.length > 0 && item.detail.length > 0);

  return JSON.stringify(normalized);
}

/** Shared Gemini HTTP client used by both structured stop discovery and TripMate Copilot. */
async function requestGeminiContent(params: {
  apiKey: string;
  model: string;
  prompt: string;
  signal: AbortSignal;
  jsonMode?: boolean;
}): Promise<string> {
  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: params.prompt }] }],
  };
  if (params.jsonMode) {
    body.generationConfig = { responseMimeType: 'application/json' };
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': params.apiKey,
      },
      body: JSON.stringify(body),
      signal: params.signal,
    },
  );
  if (!response.ok) {
    throw new Error(`Model ${params.model} responded with ${response.status}`);
  }
  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) throw new Error(`Empty response from ${params.model}`);
  return text;
}

async function runWithModelFallback<T>(
  signal: AbortSignal,
  primaryTimeoutMs: number,
  runner: (model: string, modelSignal: AbortSignal) => Promise<T>,
): Promise<T> {
  const [primary, ...backups] = getModelChain();
  try {
    return await runner(primary, combineTimeoutSignal(signal, primaryTimeoutMs));
  } catch {
    // Primary unavailable/503/slow; race healthy backup models in parallel.
  }
  if (signal.aborted || backups.length === 0) {
    throw new Error('Gemini unavailable');
  }
  return Promise.any(backups.map((model) => runner(model, signal)));
}

export function createResilientGeminiProvider(apiKey: string): SuggestionProvider {
  return {
    name: 'gemini',
    suggest(stopName, signal) {
      const prompt = [
        'You suggest travel discovery ideas only. Never mention prices, costs, or money.',
        'Return ONLY a JSON array of up to 5 objects. Each object must have:',
        '- "kind": strictly one of "food", "place", or "travel_tip"',
        '- "title": short name of the dish, attraction, or tip',
        '- "detail": 1 concise practical sentence',
        `Target destination: "${stopName}".`,
      ].join('\n');

      return runWithModelFallback(signal, 5000, async (model, s) => {
        const text = await requestGeminiContent({ apiKey, model, prompt, signal: s, jsonMode: true });
        const items = parseSuggestionJson(extractAndNormalizeSuggestionJson(text));
        if (items.length === 0) throw new Error(`Empty suggestions from ${model}`);
        return items;
      });
    },
  };
}

export async function generateGeminiTextResilient(
  apiKey: string,
  prompt: string,
  signal: AbortSignal,
): Promise<string | null> {
  try {
    return await runWithModelFallback(signal, 6000, (model, s) =>
      requestGeminiContent({ apiKey, model, prompt, signal: s }),
    );
  } catch {
    return null;
  }
}
