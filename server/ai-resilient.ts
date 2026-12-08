import { parseSuggestionJson, type Suggestion, type SuggestionProvider } from '../src/index';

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
  if (/\b(food|eat|dish|snack|drink|cafe|dining|restaurant|cuisine|meal)\b/.test(k)) {
    return 'food';
  }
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
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    if (firstBracket >= 0 && lastBracket > firstBracket) {
      try {
        parsed = JSON.parse(cleaned.slice(firstBracket, lastBracket + 1));
      } catch {
        return cleaned;
      }
    }
  }

  let list: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const nested = obj.items ?? obj.suggestions ?? obj.recommendations ?? obj.data;
    if (Array.isArray(nested)) list = nested;
  }

  if (!list) return cleaned;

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

async function suggestWithModel(
  apiKey: string,
  model: string,
  stopName: string,
  signal: AbortSignal,
): Promise<Suggestion[]> {
  const prompt = [
    'You suggest travel discovery ideas only. Never mention prices, costs, or money.',
    'Return ONLY a JSON array of up to 5 objects. Each object must have:',
    '- "kind": strictly one of "food", "place", or "travel_tip"',
    '- "title": short name of the dish, attraction, or tip',
    '- "detail": 1 concise practical sentence',
    `Target destination: "${stopName}".`,
  ].join('\n');

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(`Model ${model} responded with ${response.status}`);
  }
  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  const items = parseSuggestionJson(extractAndNormalizeSuggestionJson(text));
  if (items.length === 0) {
    throw new Error(`Empty suggestions from ${model}`);
  }
  return items;
}

export function createResilientGeminiProvider(apiKey: string): SuggestionProvider {
  const [primary, ...backups] = getModelChain();
  return {
    name: 'gemini',
    async suggest(stopName, signal) {
      try {
        return await suggestWithModel(
          apiKey,
          primary,
          stopName,
          combineTimeoutSignal(signal, 5000),
        );
      } catch {
        // Primary unavailable/503/slow; race healthy backup models in parallel.
      }

      if (signal.aborted || backups.length === 0) {
        throw new Error('Gemini primary unavailable');
      }

      return Promise.any(
        backups.map((model) => suggestWithModel(apiKey, model, stopName, signal)),
      );
    },
  };
}

async function callSingleModelText(
  apiKey: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
): Promise<string> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(`Model ${model} responded with ${response.status}`);
  }
  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) throw new Error(`Empty response from ${model}`);
  return text;
}

export async function generateGeminiTextResilient(
  apiKey: string,
  prompt: string,
  signal: AbortSignal,
): Promise<string | null> {
  const [primary, ...backups] = getModelChain();
  try {
    return await callSingleModelText(
      apiKey,
      primary,
      prompt,
      combineTimeoutSignal(signal, 6000),
    );
  } catch {
    if (signal.aborted || backups.length === 0) return null;
  }

  try {
    return await Promise.any(
      backups.map((model) => callSingleModelText(apiKey, model, prompt, signal)),
    );
  } catch {
    return null;
  }
}
