/**
 * AI DISCOVERY ONLY.
 * This module suggests places, food, and tips. It must never be imported by domain/ code,
 * and its output must never affect any amount, split, or balance.
 * If the provider is missing, rate-limited, slow, or failing, the user gets curated tips.
 */

export interface Suggestion {
  kind: 'food' | 'place' | 'travel_tip';
  title: string;
  detail: string;
}

export interface SuggestionResult {
  source: 'ai' | 'curated';
  items: Suggestion[];
  /** Shown to the user when the app falls back. null when AI answered. */
  notice: string | null;
}

export interface SuggestionProvider {
  readonly name: string;
  suggest(stopName: string, signal: AbortSignal): Promise<Suggestion[]>;
}

const CURATED: Readonly<Record<string, Suggestion[]>> = {
  jaipur: [
    { kind: 'place', title: 'Amer Fort', detail: 'Hilltop fort with a palace and sheesh mahal.' },
    { kind: 'place', title: 'Hawa Mahal', detail: 'Iconic palace with a famous street-facing facade.' },
    { kind: 'food', title: 'Dal baati churma', detail: 'Classic Rajasthani meal, best at local thalis.' },
  ],
  pushkar: [
    { kind: 'place', title: 'Pushkar Lake', detail: 'Sacred lake with ghats, best at sunrise or dusk.' },
    { kind: 'place', title: 'Brahma Temple', detail: 'One of the few temples dedicated to Brahma.' },
    { kind: 'food', title: 'Malpua', detail: 'Sweet pancake that is a local specialty.' },
  ],
  udaipur: [
    { kind: 'place', title: 'City Palace', detail: 'Large palace complex overlooking Lake Pichola.' },
    { kind: 'place', title: 'Lake Pichola', detail: 'Boat rides with views of the lake palaces.' },
    { kind: 'food', title: 'Mirchi vada', detail: 'Stuffed chilli fritter, a popular street snack.' },
  ],
  ajmer: [
    { kind: 'place', title: 'Ajmer Sharif Dargah', detail: 'Major Sufi shrine. Dress modestly.' },
    { kind: 'food', title: 'Kachori', detail: 'Crisp, spiced snack, often eaten in the morning.' },
  ],
};

const GENERIC_TIPS: Suggestion[] = [
  {
    kind: 'travel_tip',
    title: 'Check local transport',
    detail: 'Ask your stay host about the easiest way to get around.',
  },
  {
    kind: 'travel_tip',
    title: 'Book popular stays early',
    detail: 'Peak-season rooms in tourist towns sell out quickly.',
  },
];

/** Looks up curated tips by a simple key match on the stop name. Works with no network. */
export function curatedSuggestions(stopName: string): Suggestion[] {
  const key = stopName.toLowerCase().replace(/[^a-z]/g, '');
  for (const [place, items] of Object.entries(CURATED)) {
    if (key.includes(place)) return items;
  }
  return GENERIC_TIPS;
}

/** Simple fixed-window limiter. It is per server process, so use Redis for multi-instance scaling. */
export class FixedWindowRateLimiter {
  private count = 0;
  private windowStart = Date.now();

  constructor(private readonly maxPerMinute: number) {}

  tryAcquire(now: number = Date.now()): boolean {
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now;
      this.count = 0;
    }
    if (this.count >= this.maxPerMinute) return false;
    this.count += 1;
    return true;
  }
}

export interface SuggestionDeps {
  provider: SuggestionProvider | null;
  timeoutMs: number;
  limiter: FixedWindowRateLimiter;
}

/**
 * Returns AI suggestions when possible, and curated tips otherwise.
 * Never throws, so the core trip screens keep working.
 */
export async function getStopSuggestions(
  stopName: string,
  deps: SuggestionDeps,
): Promise<SuggestionResult> {
  const cleanName = stopName.trim().slice(0, 80);
  const fallback = (notice: string): SuggestionResult => ({
    source: 'curated',
    items: curatedSuggestions(cleanName),
    notice,
  });

  if (!deps.provider) {
    return fallback('AI suggestions are not configured. Showing curated tips.');
  }
  if (!deps.limiter.tryAcquire()) {
    return fallback('Suggestion limit reached for now. Showing curated tips.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs);
  try {
    const items = await deps.provider.suggest(cleanName, controller.signal);
    if (items.length === 0) {
      return fallback('No AI suggestions were returned. Showing curated tips.');
    }
    return { source: 'ai', items: items.slice(0, 6), notice: null };
  } catch {
    return fallback('AI suggestions are temporarily unavailable. Showing curated tips.');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gemini REST provider. The API key goes in a header, not the URL, so it does not leak into logs.
 * Requires Node 18+ for the global fetch.
 */
export function createGeminiProvider(options: { apiKey: string; model: string }): SuggestionProvider {
  return {
    name: 'gemini',
    async suggest(stopName, signal) {
      const prompt = [
        'You suggest travel discovery ideas only. Never mention prices, costs, or money.',
        `Return ONLY a JSON array of up to 5 objects with keys "kind" ("food" | "place" | "travel_tip"),`,
        `"title", and "detail", for the travel stop: "${stopName}".`,
      ].join('\n');

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': options.apiKey,
          },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          signal,
        },
      );
      if (!response.ok) {
        throw new Error(`Suggestion provider responded with ${response.status}`);
      }

      const data = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      return parseSuggestionJson(text);
    },
  };
}

/** Validates model output. Anything malformed is dropped rather than shown. */
export function parseSuggestionJson(text: string): Suggestion[] {
  const stripped = text.replace(/```json|```/g, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripped);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const kinds = ['food', 'place', 'travel_tip'];
  return parsed
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .filter((item) => typeof item.kind === 'string' && kinds.includes(item.kind))
    .filter((item) => typeof item.title === 'string' && typeof item.detail === 'string')
    .map((item) => ({
      kind: item.kind as Suggestion['kind'],
      title: String(item.title).slice(0, 120),
      detail: String(item.detail).slice(0, 300),
    }));
}
