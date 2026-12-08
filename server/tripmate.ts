import { randomUUID } from 'node:crypto';
import {
  cleanText,
  FixedWindowRateLimiter,
  ForbiddenError,
  formatMinor,
  getStopSuggestions,
  requireOpenTrip,
  validateExpense,
} from '../src/index';
import type { ExpenseCategory, TravelMode } from '../src/domain/types';
import { createResilientGeminiProvider, generateGeminiTextResilient } from './ai-resilient';
import type { TripSplitDatabase } from './db';
import { geocodeStopName } from './geocode';
import { estimateSegmentMetrics, reconcileRouteSegments } from './route-segments';
import {
  parseTravelPreferences,
  rowToDomainExpense,
  rowToDomainMember,
  rowToDomainTrip,
  TRAVEL_PREFERENCE_LABELS,
  TRAVEL_PREFERENCES,
  type ExpenseRow,
  type StopRow,
  type TravelPreference,
} from './schema';
import {
  buildExpenseSplitsFromLedger,
  buildTripWorkspaceDTO,
  checkAndEmitBudgetAlert,
  currencyDecimals,
  emitTripLiveActivity,
  requireRoomActiveMember,
} from './trip-service';
import type { WorkspaceDTO } from '../components/types';

export type CopilotToolDomain =
  | 'Trip tools'
  | 'Finance tools'
  | 'Group tools'
  | 'Travel tools';

export type PendingCopilotAction =
  | {
      id: string;
      toolDomain: 'Finance tools';
      actionType: 'create_expense';
      title: string;
      summary: string;
      details: string[];
      payload: {
        title: string;
        amountInput: string;
        category: ExpenseCategory;
        paidByUserId: string;
        participantIds: string[];
      };
    }
  | {
      id: string;
      toolDomain: 'Trip tools';
      actionType: 'add_stop';
      title: string;
      summary: string;
      details: string[];
      payload: {
        name: string;
        stayMinutes: number;
        travelModeToNext: TravelMode;
        notes: string;
      };
    }
  | {
      id: string;
      toolDomain: 'Trip tools';
      actionType: 'update_segment_mode';
      title: string;
      summary: string;
      details: string[];
      payload: {
        segmentId: string;
        fromStopName: string;
        toStopName: string;
        travelMode: TravelMode;
      };
    }
  | {
      id: string;
      toolDomain: 'Group tools';
      actionType: 'vote_stop';
      title: string;
      summary: string;
      details: string[];
      payload: {
        stopId: string;
        stopName: string;
      };
    }
  | {
      id: string;
      toolDomain: 'Group tools';
      actionType: 'set_preferences';
      title: string;
      summary: string;
      details: string[];
      payload: {
        memberId: string;
        preferences: TravelPreference[];
      };
    };

export interface ProactiveInsightCard {
  id: string;
  domain: CopilotToolDomain;
  severity: 'info' | 'warn';
  title: string;
  detail: string;
  suggestedPrompt: string;
}

export interface TripMateOrchestrationResult {
  source: 'deterministic' | 'ai' | 'curated' | 'tool_confirmation' | 'tool_executed';
  answer: string;
  notice: string | null;
  toolsUsed: CopilotToolDomain[];
  intent: string;
  pendingAction?: PendingCopilotAction | null;
  workspace?: WorkspaceDTO;
}

export function buildGroupPreferenceSummary(ws: WorkspaceDTO): {
  preference: TravelPreference;
  label: string;
  members: string[];
}[] {
  const byPref = new Map<TravelPreference, string[]>();
  for (const m of ws.members) {
    if (m.status === 'left') continue;
    for (const pref of m.preferences ?? []) {
      const list = byPref.get(pref) ?? [];
      list.push(m.displayName);
      byPref.set(pref, list);
    }
  }
  return [...byPref.entries()].map(([preference, members]) => ({
    preference,
    label: TRAVEL_PREFERENCE_LABELS[preference],
    members,
  }));
}

export function buildProactiveTripMateInsights(ws: WorkspaceDTO): ProactiveInsightCard[] {
  const cards: ProactiveInsightCard[] = [];
  const me = ws.members.find((m) => m.userId === ws.currentUser.userId);
  const prefSummary = buildGroupPreferenceSummary(ws);

  if (ws.scheduleConflicts.length > 0) {
    const first = ws.scheduleConflicts[0];
    cards.push({
      id: `proactive-conf-${first.stopId}`,
      domain: 'Trip tools',
      severity: 'warn',
      title: `Tight or overlapping schedule (${ws.scheduleConflicts.length})`,
      detail: first.message,
      suggestedPrompt: 'Analyze our itinerary timing and suggest a better order or departure time',
    });
  }

  if (ws.overview.estimatedBudgetMinor && ws.analytics.totalSpendMinor > 0) {
    const pct = Math.round(
      (ws.analytics.totalSpendMinor / ws.overview.estimatedBudgetMinor) * 100,
    );
    if (pct >= 80) {
      cards.push({
        id: 'proactive-budget',
        domain: 'Finance tools',
        severity: 'warn',
        title: `Budget check: ${pct}% used`,
        detail: `${ws.analytics.totalSpendFormatted} spent vs ${ws.overview.estimatedBudgetFormatted} budget.`,
        suggestedPrompt: `How can we make our ${ws.trip.destination} trip cheaper right now?`,
      });
    }
  }

  if (me && (me.owedToOthersMinor > 0 || me.owedByOthersMinor > 0)) {
    cards.push({
      id: 'proactive-settle',
      domain: 'Finance tools',
      severity: 'info',
      title:
        me.owedToOthersMinor > 0
          ? `You owe ${me.owedToOthersFormatted}`
          : `You get back ${me.owedByOthersFormatted}`,
      detail: 'Balances & minimal transfers are verified deterministically from the ledger.',
      suggestedPrompt: 'How much do I owe or receive and to whom?',
    });
  }

  if (prefSummary.length > 0) {
    const blend = prefSummary
      .map((p) => `${p.label} (${p.members.map((n) => n.split(' ')[0]).join(', ')})`)
      .join(' • ');
    cards.push({
      id: 'proactive-prefs',
      domain: 'Group tools',
      severity: 'info',
      title: 'Blended Group Preferences Ready',
      detail: blend,
      suggestedPrompt: `Recommend stops & activities along ${ws.trip.origin} to ${ws.trip.destination} matching all group preferences`,
    });
  }

  const nextStop = ws.overview.upcomingStop;
  if (nextStop) {
    cards.push({
      id: `proactive-stop-${nextStop.id}`,
      domain: 'Travel tools',
      severity: 'info',
      title: `Next up: ${nextStop.name}`,
      detail: `${Math.round(nextStop.stayMinutes / 60)}h stop planned — ask TripMate for food, nearby gems & timing.`,
      suggestedPrompt: `Recommend food & activities at ${nextStop.name} within our ${Math.round(nextStop.stayMinutes / 60)}h stay`,
    });
  }

  return cards.slice(0, 4);
}

function buildVerifiedTripContextBlock(ws: WorkspaceDTO): string {
  const me = ws.members.find((m) => m.userId === ws.currentUser.userId);
  const prefs = buildGroupPreferenceSummary(ws);
  const topCategories = [...ws.analytics.categoryBreakdown]
    .filter((c) => c.amountMinor > 0)
    .sort((a, b) => b.amountMinor - a.amountMinor)
    .map((c) => `${c.category}: ${c.formatted} (${c.percentage}%)`)
    .join(', ');

  return [
    `Trip: ${ws.trip.name} (${ws.trip.origin} -> ${ws.trip.destination}, ${ws.trip.startDate} to ${ws.trip.endDate}, ${ws.overview.dayCount} days, currency ${ws.trip.baseCurrency})`,
    `Travelers (${ws.members.filter((m) => m.status !== 'left').length}): ${ws.members
      .map(
        (m) =>
          `${m.displayName} [${m.role}${m.preferences.length ? `; likes ${m.preferences.map((p) => TRAVEL_PREFERENCE_LABELS[p]).join('/')}` : ''}]`,
      )
      .join('; ')}`,
    `Combined preferences: ${prefs.length ? prefs.map((p) => `${p.label}: ${p.members.join(', ')}`).join(' | ') : 'None specified yet'}`,
    `Budget: ${ws.overview.estimatedBudgetFormatted ?? 'Not set'} | Actual spend: ${ws.analytics.totalSpendFormatted} | Categories: ${topCategories || 'None yet'}`,
    `Transport segments: ${
      ws.segments
        .map(
          (s) =>
            `${s.fromStopName}->${s.toStopName} (${s.travelMode}${s.distanceKm ? `, ${s.distanceKm}km` : ''}${s.estimatedCostMinor ? `, est ${s.estimatedCostFormatted}` : ''})`,
        )
        .join(' ; ') || 'Only endpoints'
    }`,
    `Stops & duration: ${ws.stops.map((s) => `${s.name} (${s.stayMinutes}m)`).join(' -> ')}`,
    `Schedule conflicts: ${ws.scheduleConflicts.length ? ws.scheduleConflicts.map((c) => c.message).join(' | ') : 'None'}`,
    me
      ? `Current user (${me.displayName}): Paid ${me.paidFormatted}, Share ${me.consumedFormatted}, Net ${me.netFormatted}, Owes others ${me.owedToOthersFormatted}, Owed by others ${me.owedByOthersFormatted}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildBudgetOptimizationFacts(ws: WorkspaceDTO): string {
  const topCats = [...ws.analytics.categoryBreakdown]
    .filter((c) => c.amountMinor > 0)
    .sort((a, b) => b.amountMinor - a.amountMinor);
  const highestCat = topCats[0];
  const recurringCount = ws.expenses.filter((e) => e.isRecurringOrFixed).length;
  const cabSegments = ws.segments.filter((s) => s.travelMode === 'car/cab');
  const perMember = ws.analytics.averagePerMemberFormatted;

  const lines = [
    `Current spend is ${ws.analytics.totalSpendFormatted} (${perMember}/member across ${ws.analytics.expenseCount} expenses)${
      ws.overview.estimatedBudgetFormatted
        ? ` against your ${ws.overview.estimatedBudgetFormatted} budget (${
            ws.overview.isOverBudget
              ? `over by ${ws.overview.budgetRemainingFormatted}`
              : `${ws.overview.budgetRemainingFormatted} remaining`
          })`
        : ''
    }.`,
  ];

  if (highestCat) {
    lines.push(
      `Highest spend category: ${highestCat.category} at ${highestCat.formatted} (${highestCat.percentage}% of total).`,
    );
  }
  if (cabSegments.length > 0) {
    lines.push(
      `${cabSegments.length} route leg${cabSegments.length > 1 ? 's' : ''} (${cabSegments
        .map((s) => `${s.fromStopName}->${s.toStopName}`)
        .join(', ')}) use cab/car — switching inter-city legs to train or bus can trim transport cost (~${ws.overview.totalTransportCostFormatted} est. route transport).`,
    );
  }
  if (recurringCount > 0) {
    lines.push(
      `${recurringCount} fixed/recurring expense(s) exist; variable spend can be trimmed on food/shopping stops.`,
    );
  }
  return lines.join(' ');
}

function getModeBookingTip(mode: TravelMode, distanceKm: number | null, groupCount: number): string {
  switch (mode) {
    case 'train':
      return 'Book IRCTC 3AC / Chair Car early; ~65% cheaper than single-cab rides on rail corridors.';
    case 'bus':
      return distanceKm && distanceKm >= 220
        ? 'Overnight AC Volvo/Sleeper saves both transport cost & 1 hotel night.'
        : 'Express state/Volvo buses offer the lowest per-seat fare on short hops.';
    case 'car/cab':
      return groupCount >= 3
        ? `Splitting 1 cab across ${groupCount} travelers keeps per-seat cost competitive with door-to-door halts.`
        : 'Consider train/bus instead of private cab unless adding scenic highway stopovers.';
    case 'flight':
      return distanceKm && distanceKm < 450
        ? 'Airport buffer (+90m) makes train/highway faster door-to-door under 450 km.'
        : 'Book 2–4 weeks ahead for base economy fares before surge slabs.';
    case 'bike/two-wheeler':
      return 'Ideal for scenic loops under 120 km and beating town parking traffic.';
    case 'walking':
    default:
      return 'Zero fare & best for heritage walks under 5 km.';
  }
}

export function buildBestFaresAndRouteIdeas(ws: WorkspaceDTO): string {
  const activeCount = Math.max(
    1,
    ws.members.filter((m) => m.status !== 'left' && !m.isGuest).length || ws.members.length,
  );
  const currency = ws.trip.baseCurrency;
  const stopById = new Map(ws.stops.map((s) => [s.id, s] as const));
  const prefs = buildGroupPreferenceSummary(ws);

  const lines: string[] = [];
  lines.push('### Best Fare Estimates & Mode Comparisons');

  if (ws.segments.length === 0) {
    lines.push(
      `- Add at least two stops to compare segment fares across ${ws.trip.origin} → ${ws.trip.destination}.`,
    );
  } else {
    let totalCurrentMinor = 0;
    let totalCheapestMinor = 0;

    for (const seg of ws.segments) {
      const fromStop = stopById.get(seg.fromStopId);
      const toStop = stopById.get(seg.toStopId);
      const distKm = seg.distanceKm;

      if (distKm === null) {
        lines.push(
          `- **${seg.fromStopName} → ${seg.toStopName}** (current: \`${seg.travelMode}\`): Distance unavailable — edit stop names to standard cities (or set custom leg cost) for automated multi-mode fare quotes.`,
        );
        continue;
      }

      const candidateModes: TravelMode[] = ['train', 'bus', 'car/cab', 'flight', 'bike/two-wheeler'];
      if (distKm <= 10) candidateModes.push('walking');

      const options = candidateModes.map((mode) => {
        const metrics = estimateSegmentMetrics(
          { latitude: fromStop?.latitude ?? null, longitude: fromStop?.longitude ?? null },
          { latitude: toStop?.latitude ?? null, longitude: toStop?.longitude ?? null },
          mode,
          currency,
          ws.decimals,
          activeCount,
        );
        return {
          mode,
          distKm: metrics.distanceKm,
          mins: metrics.travelMinutes,
          groupMinor: metrics.estimatedCostMinor ?? 0,
          perPersonMinor: metrics.perPersonCostMinor ?? 0,
        };
      });

      const currentOpt =
        options.find((o) => o.mode === seg.travelMode) ?? options[0];
      const currentGroupMinor =
        seg.estimatedCostMinor !== null ? seg.estimatedCostMinor : currentOpt.groupMinor;
      const cheapestOpt = [...options].sort((a, b) => a.groupMinor - b.groupMinor)[0];
      const fastestOpt = [...options].sort(
        (a, b) => (a.mins ?? 9999) - (b.mins ?? 9999),
      )[0];

      totalCurrentMinor += currentGroupMinor;
      totalCheapestMinor += cheapestOpt.groupMinor;

      const currentGroupLabel = formatMinor(currentGroupMinor, currency, ws.decimals);
      const currentPerPaxLabel = formatMinor(
        Math.round(currentGroupMinor / activeCount),
        currency,
        ws.decimals,
      );
      const bestFareLabel = formatMinor(cheapestOpt.groupMinor, currency, ws.decimals);
      const perPersonBest = formatMinor(cheapestOpt.perPersonMinor, currency, ws.decimals);
      const tip = getModeBookingTip(seg.travelMode, distKm, activeCount);

      lines.push(
        `- **${seg.fromStopName} → ${seg.toStopName}** (${distKm} km, current \`${seg.travelMode}\` ~${currentPerPaxLabel}/pax${activeCount > 1 ? ` · ${currentGroupLabel} group` : ''}): Best budget fare is **${cheapestOpt.mode}** (~${perPersonBest}/pax${activeCount > 1 ? ` · ${bestFareLabel} group` : ''}); fastest is **${fastestOpt.mode}**${fastestOpt.mins ? ` (~${Math.round((fastestOpt.mins / 60) * 10) / 10}h)` : ''}. ${tip}`,
      );
    }

    const totalCurrentFmt = formatMinor(totalCurrentMinor, currency, ws.decimals);
    const totalCheapestFmt = formatMinor(totalCheapestMinor, currency, ws.decimals);
    const potentialSavingsMinor = Math.max(0, totalCurrentMinor - totalCheapestMinor);
    const savingsFmt = formatMinor(potentialSavingsMinor, currency, ws.decimals);

    lines.push(
      `- **Route Fare Summary (${activeCount} travelers):** Selected route modes estimate **${totalCurrentFmt}** total (${ws.overview.totalRouteDistanceKm} km). Mixing the lowest-fare modes brings estimated transport down to **${totalCheapestFmt}**${potentialSavingsMinor > 0 ? ` (potential savings of **~${savingsFmt}**)` : ''}.`,
    );
  }

  lines.push('');
  lines.push('### Best Route & Corridor Ideas');

  if (ws.scheduleConflicts.length > 0) {
    lines.push(
      `- **Timing Watchout:** ${ws.scheduleConflicts[0].message} Consider shifting departure 30–60 mins earlier or switching that leg to a faster mode.`,
    );
  }

  const longLeg = ws.segments.find((s) => (s.distanceKm ?? 0) >= 240);
  if (longLeg) {
    lines.push(
      `- **Split Long Leg (${longLeg.fromStopName} → ${longLeg.toStopName}, ${longLeg.distanceKm} km):** Add a 2–3h scenic meal/heritage halt midway so nobody burns out on transit.`,
    );
  } else if (ws.stops.length <= 2) {
    lines.push(
      `- **Enrich Your ${ws.trip.origin} → ${ws.trip.destination} Route:** Add 1–2 intermediate stops along the way (use **+ Add Stop** on Route & Map) to unlock food breaks, viewpoint detours, and group voting.`,
    );
  }

  if (prefs.length > 0) {
    lines.push(
      `- **Preference-Matched Route Stops:** Blend ${prefs
        .map((p) => `${p.label} (${p.members.map((n) => n.split(' ')[0]).join(', ')})`)
        .join(', ')} by scheduling morning heritage/nature sightseeing, local lunch markets, and relaxed sunset views at **${ws.trip.destination}**.`,
    );
  } else {
    lines.push(
      `- **Smart Planning Tip:** Set member travel preferences in Team & Roles so TripMate matches intermediate stopovers along **${ws.trip.origin} → ${ws.trip.destination}** to everyone's vibe.`,
    );
  }

  return lines.join('\n');
}

function detectCategoryFromText(text: string): ExpenseCategory {
  const t = text.toLowerCase();
  if (/\b(hotel|hostel|stay|room|resort|airbnb|camp)\b/.test(t)) return 'stay';
  if (/\b(cab|taxi|uber|ola|train|bus|flight|auto|rickshaw|fuel|petrol|toll|transport)\b/.test(t))
    return 'transport';
  if (/\b(food|dinner|lunch|breakfast|chai|coffee|cafe|restaurant|meal|snack|thali)\b/.test(t))
    return 'food';
  if (/\b(ticket|fort|museum|safari|safari|boating|ride|entry|activity|adventure|zip)\b/.test(t))
    return 'activities';
  if (/\b(shop|market|bazaar|souvenir|clothes|gift)\b/.test(t)) return 'shopping';
  return 'other';
}

function detectTravelMode(text: string): TravelMode | null {
  const t = text.toLowerCase();
  if (/\btrain|rail\b/.test(t)) return 'train';
  if (/\bbus|coach|volvo\b/.test(t)) return 'bus';
  if (/\bflight|fly|plane|air\b/.test(t)) return 'flight';
  if (/\bbike|scooter|motorcycle\b/.test(t)) return 'bike/two-wheeler';
  if (/\bwalk|foot\b/.test(t)) return 'walking';
  if (/\bcab|car|taxi|drive\b/.test(t)) return 'car/cab';
  return null;
}

function parsePendingActionFromNaturalLanguage(
  question: string,
  ws: WorkspaceDTO,
): PendingCopilotAction | null {
  const q = question.trim();

  // 1. Add expense intent: e.g. "add expense of 1500 for cab" / "log 800 dinner paid by me"
  const addExpMatch =
    /\b(?:add|log|record|create)\b.*?\bexpense\b|\bspent\s+(?:₹|rs\.?|inr|\$|€|£)?\s*(\d+(?:\.\d{1,2})?)/i.exec(
      q,
    );
  if (addExpMatch) {
    const amtMatch = /(?:₹|rs\.?|inr|\$|€|£|\bof\b|\bspent\b)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i.exec(
      q,
    );
    const numStr = amtMatch ? amtMatch[1].replace(/,/g, '') : '';
    if (numStr && Number(numStr) > 0) {
      const forMatch = /\bfor\s+([a-zA-Z0-9\s,&'-]{2,45}?)(?:\s+(?:paid|split|at|between|on)\b|$)/i.exec(
        q,
      );
      const title = cleanText(forMatch?.[1] ?? 'Trip expense', 80) || 'Trip expense';
      const category = detectCategoryFromText(`${title} ${q}`);
      const activeMembers = ws.members.filter((m) => m.status === 'active' && !m.isGuest);
      let payer = ws.members.find((m) => m.userId === ws.currentUser.userId);
      for (const m of ws.members) {
        const first = m.displayName.split(' ')[0].toLowerCase();
        if (new RegExp(`paid\\s+by\\s+${first}\\b`, 'i').test(q)) {
          payer = m;
          break;
        }
      }
      const paidByUserId = payer?.userId ?? ws.currentUser.userId;
      const participantIds = (activeMembers.length > 0 ? activeMembers : ws.members).map(
        (m) => m.userId,
      );

      return {
        id: `act-${randomUUID().slice(0, 8)}`,
        toolDomain: 'Finance tools',
        actionType: 'create_expense',
        title: `Confirm Expense: ${title}`,
        summary: `Log ${ws.trip.baseCurrency} ${numStr} (${category}) paid by ${payer?.displayName ?? ws.currentUser.displayName}, split equally across ${participantIds.length} active member(s).`,
        details: [
          `Amount: ${ws.trip.baseCurrency} ${numStr}`,
          `Category: ${category}`,
          `Paid by: ${payer?.displayName ?? ws.currentUser.displayName}`,
          `Participants: ${participantIds.length} active members (equal split)`,
        ],
        payload: {
          title,
          amountInput: numStr,
          category,
          paidByUserId,
          participantIds,
        },
      };
    }
  }

  // 2. Add stop intent: e.g. "add stop at Jodhpur for 3 hours by train"
  const stopMatch =
    /\b(?:add|insert|include)\b.*?\b(?:stop|destination)\b(?:\s+(?:at|in|to))?\s+([A-Z][a-zA-Z\s-]{1,35}?)(?:\s+(?:for|by|between|with)\b|$)/i.exec(
      q,
    );
  if (stopMatch) {
    const stopName = cleanText(stopMatch[1], 60);
    const hoursMatch = /(\d+)\s*(?:h|hr|hrs|hour|hours)\b/i.exec(q);
    const stayMinutes = hoursMatch ? Math.min(7200, Number(hoursMatch[1]) * 60) : 180;
    const mode = detectTravelMode(q) ?? 'car/cab';
    if (stopName) {
      return {
        id: `act-${randomUUID().slice(0, 8)}`,
        toolDomain: 'Trip tools',
        actionType: 'add_stop',
        title: `Confirm New Stop: ${stopName}`,
        summary: `Add "${stopName}" (${Math.round(stayMinutes / 60)}h stay) and update route segments using ${mode}.`,
        details: [
          `Stop name: ${stopName}`,
          `Planned stay: ${stayMinutes} minutes`,
          `Connecting travel mode: ${mode}`,
        ],
        payload: {
          name: stopName,
          stayMinutes,
          travelModeToNext: mode,
          notes: `Added via TripMate: ${stopName}`,
        },
      };
    }
  }

  // 3. Change transport mode for a segment: e.g. "change Jaipur to Ajmer transport to train"
  const segMode = detectTravelMode(q);
  if (segMode && /\b(change|switch|set|make|update)\b/i.test(q)) {
    const matchedSeg = ws.segments.find(
      (s) =>
        q.toLowerCase().includes(s.fromStopName.toLowerCase()) &&
        q.toLowerCase().includes(s.toStopName.toLowerCase()),
    );
    if (matchedSeg) {
      return {
        id: `act-${randomUUID().slice(0, 8)}`,
        toolDomain: 'Trip tools',
        actionType: 'update_segment_mode',
        title: `Change ${matchedSeg.fromStopName} -> ${matchedSeg.toStopName} to ${segMode}`,
        summary: `Update route segment "${matchedSeg.fromStopName} -> ${matchedSeg.toStopName}" from ${matchedSeg.travelMode} to ${segMode} and recalculate estimated time & cost.`,
        details: [
          `Segment: ${matchedSeg.fromStopName} -> ${matchedSeg.toStopName}`,
          `Current mode: ${matchedSeg.travelMode}`,
          `New mode: ${segMode}`,
        ],
        payload: {
          segmentId: matchedSeg.id,
          fromStopName: matchedSeg.fromStopName,
          toStopName: matchedSeg.toStopName,
          travelMode: segMode,
        },
      };
    }
  }

  // 4. Vote for stop intent: e.g. "vote for Pushkar"
  if (/\bvote\b/i.test(q)) {
    const stop = ws.stops.find((s) => q.toLowerCase().includes(s.name.toLowerCase()));
    if (stop) {
      return {
        id: `act-${randomUUID().slice(0, 8)}`,
        toolDomain: 'Group tools',
        actionType: 'vote_stop',
        title: `Confirm Vote for ${stop.name}`,
        summary: `Toggle your group vote on stop "${stop.name}".`,
        details: [
          `Stop: ${stop.name}`,
          `Current votes: ${stop.votes?.length ?? 0}`,
        ],
        payload: {
          stopId: stop.id,
          stopName: stop.name,
        },
      };
    }
  }

  // 5. Update my travel preferences intent: e.g. "set my preferences to adventure, food and historical"
  if (/\b(preference|preferences|interests|i like)\b/i.test(q) && /\b(set|update|add|save)\b/i.test(q)) {
    const detected = TRAVEL_PREFERENCES.filter((pref) => {
      const label = TRAVEL_PREFERENCE_LABELS[pref].toLowerCase();
      return (
        q.toLowerCase().includes(pref.replace('_', '-')) ||
        q.toLowerCase().includes(pref.replace('_', ' ')) ||
        q.toLowerCase().includes(label) ||
        (pref === 'historical' && /\bhistory|historic\b/i.test(q)) ||
        (pref === 'relaxation' && /\brelax|calm|chill\b/i.test(q)) ||
        (pref === 'budget_friendly' && /\bbudget|cheap\b/i.test(q))
      );
    });
    const me = ws.members.find((m) => m.userId === ws.currentUser.userId);
    if (detected.length > 0 && me) {
      return {
        id: `act-${randomUUID().slice(0, 8)}`,
        toolDomain: 'Group tools',
        actionType: 'set_preferences',
        title: 'Save Your Travel Preferences',
        summary: `Update ${me.displayName}'s TripMate preferences to: ${detected
          .map((d) => TRAVEL_PREFERENCE_LABELS[d])
          .join(', ')}.`,
        details: detected.map((d) => TRAVEL_PREFERENCE_LABELS[d]),
        payload: {
          memberId: me.id,
          preferences: detected,
        },
      };
    }
  }

  return null;
}

export async function executeConfirmedCopilotAction(params: {
  db: TripSplitDatabase;
  tripId: string;
  userId: string;
  action: PendingCopilotAction;
}): Promise<TripMateOrchestrationResult> {
  const { db, tripId, userId, action } = params;
  const bundle = await db.getTripBundle(tripId);
  if (!bundle) throw new ForbiddenError('Trip not found');

  const caller = requireRoomActiveMember(bundle, userId);
  requireOpenTrip(rowToDomainTrip(bundle.trip));
  const nowIso = new Date().toISOString();
  const decimals = currencyDecimals(bundle.trip.base_currency);

  if (action.actionType === 'create_expense') {
    const members = bundle.members.map(rowToDomainMember);
    const domainExpenses = bundle.expenses.map(rowToDomainExpense);
    const validation = validateExpense(
      {
        title: action.payload.title,
        amount: action.payload.amountInput,
        category: action.payload.category,
        occurredAt: nowIso,
        paidBy: action.payload.paidByUserId,
        splitMode: 'equal',
        participantIds: action.payload.participantIds,
        overrideUserIds: [],
      },
      decimals,
    );
    if (!validation.ok) {
      throw new Error(validation.errors.join('. '));
    }
    const input = validation.value;
    const expenseRow: ExpenseRow = {
      id: `exp-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      title: input.title,
      amount_minor: input.amountMinor,
      category: input.category,
      incurred_at: input.occurredAt.toISOString(),
      paid_by: input.paidBy,
      contributions: { [input.paidBy]: input.amountMinor },
      split_type: input.splitMode,
      participant_ids: input.participantIds,
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      description: 'Added via TripMate NL action',
      receipt_url: null,
      stop_id: null,
      is_recurring_or_fixed: false,
      share_confirmations: {},
      version: 1,
      created_by: userId,
      created_at: nowIso,
    };
    const nextDomain = [...domainExpenses, rowToDomainExpense(expenseRow)];
    const splitRows = buildExpenseSplitsFromLedger(expenseRow, members, nextDomain);
    await db.createExpenseWithSplits(expenseRow, splitRows);

    const formattedAmt = formatMinor(input.amountMinor, bundle.trip.base_currency, decimals);
    await db.createExpenseAudit({
      id: `aud-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      expense_id: expenseRow.id,
      action: 'created',
      actor_user_id: userId,
      actor_name: caller.display_name,
      summary: `${caller.display_name} added "${input.title}" (${formattedAmt}) via TripMate`,
      created_at: nowIso,
    });
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'expense',
      title: 'New expense added',
      body: `${caller.display_name} added "${input.title}" (${formattedAmt}) via TripMate`,
      actorUserId: userId,
      actorName: caller.display_name,
      realtimeKind: 'expense',
    });
    await checkAndEmitBudgetAlert({
      db,
      tripId,
      actorUserId: userId,
      actorName: caller.display_name,
    });

    const updated = (await db.getTripBundle(tripId))!;
    const ws = buildTripWorkspaceDTO(updated, userId, await db.listActiveTripsForUser(userId));
    return {
      source: 'tool_executed',
      intent: 'create_expense',
      toolsUsed: ['Finance tools'],
      answer: `Done! Logged "${input.title}" (${formattedAmt}) and recalculated all balances deterministically.`,
      notice: null,
      workspace: ws,
    };
  }

  if (action.actionType === 'add_stop') {
    const geo = await geocodeStopName(action.payload.name);
    const existingSorted = [...bundle.stops].sort((a, b) => a.position - b.position);
    const newStop: StopRow = {
      id: `stop-${randomUUID().slice(0, 8)}`,
      trip_id: tripId,
      position: existingSorted.length,
      name: action.payload.name,
      latitude: geo?.latitude ?? null,
      longitude: geo?.longitude ?? null,
      planned_arrival: null,
      planned_departure: null,
      stay_minutes: action.payload.stayMinutes,
      notes: action.payload.notes,
      leg_mode_to_next: action.payload.travelModeToNext,
      proposed_by_user_id: userId,
      proposed_by_name: caller.display_name,
      edited_by_user_id: userId,
      edited_by_name: caller.display_name,
      updated_at: nowIso,
      votes: [userId],
    };
    const nextStops = [...existingSorted, newStop].map((s, idx) => ({ ...s, position: idx }));
    const { segments, syncedStops } = reconcileRouteSegments({
      tripId,
      stops: nextStops,
      existingSegments: bundle.segments ?? [],
      baseCurrency: bundle.trip.base_currency,
      decimals,
    });
    await db.replaceTripRoute(tripId, syncedStops, segments, bundle.trip.version ?? 1);
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'itinerary',
      title: 'New destination added',
      body: `${caller.display_name} added "${newStop.name}" via TripMate.`,
      actorUserId: userId,
      actorName: caller.display_name,
      realtimeKind: 'itinerary',
    });

    const updated = (await db.getTripBundle(tripId))!;
    const ws = buildTripWorkspaceDTO(updated, userId, await db.listActiveTripsForUser(userId));
    return {
      source: 'tool_executed',
      intent: 'add_stop',
      toolsUsed: ['Trip tools'],
      answer: `Added "${newStop.name}" to your itinerary and updated route segments!`,
      notice: null,
      workspace: ws,
    };
  }

  if (action.actionType === 'update_segment_mode') {
    const seg = (bundle.segments ?? []).find((s) => s.id === action.payload.segmentId);
    if (!seg) throw new Error('Route segment no longer exists');
    const updatedSeg = { ...seg, travel_mode: action.payload.travelMode };
    const nextSegments = bundle.segments.map((s) => (s.id === seg.id ? updatedSeg : s));
    const { segments, syncedStops } = reconcileRouteSegments({
      tripId,
      stops: bundle.stops,
      existingSegments: nextSegments,
      baseCurrency: bundle.trip.base_currency,
      decimals,
      modeHintsByPair: {
        [`${seg.from_stop_id}::${seg.to_stop_id}`]: action.payload.travelMode,
      },
    });
    await db.replaceTripRoute(tripId, syncedStops, segments, bundle.trip.version ?? 1);
    await emitTripLiveActivity({
      db,
      trip: bundle.trip,
      kind: 'itinerary',
      title: 'Route transport updated',
      body: `${caller.display_name} set ${action.payload.fromStopName} -> ${action.payload.toStopName} to ${action.payload.travelMode}.`,
      actorUserId: userId,
      actorName: caller.display_name,
      realtimeKind: 'itinerary',
    });

    const updated = (await db.getTripBundle(tripId))!;
    const ws = buildTripWorkspaceDTO(updated, userId, await db.listActiveTripsForUser(userId));
    return {
      source: 'tool_executed',
      intent: 'update_segment_mode',
      toolsUsed: ['Trip tools'],
      answer: `Updated ${action.payload.fromStopName} -> ${action.payload.toStopName} to ${action.payload.travelMode}.`,
      notice: null,
      workspace: ws,
    };
  }

  if (action.actionType === 'vote_stop') {
    await db.toggleStopVote(tripId, action.payload.stopId, userId);
    const updated = (await db.getTripBundle(tripId))!;
    const ws = buildTripWorkspaceDTO(updated, userId, await db.listActiveTripsForUser(userId));
    return {
      source: 'tool_executed',
      intent: 'vote_stop',
      toolsUsed: ['Group tools'],
      answer: `Updated your vote on "${action.payload.stopName}".`,
      notice: null,
      workspace: ws,
    };
  }

  if (action.actionType === 'set_preferences') {
    const prefs = parseTravelPreferences(action.payload.preferences);
    await db.updateMemberPreferences(tripId, action.payload.memberId, prefs);
    const updated = (await db.getTripBundle(tripId))!;
    const ws = buildTripWorkspaceDTO(updated, userId, await db.listActiveTripsForUser(userId));
    return {
      source: 'tool_executed',
      intent: 'set_preferences',
      toolsUsed: ['Group tools'],
      answer: `Saved your travel preferences (${prefs.map((p) => TRAVEL_PREFERENCE_LABELS[p]).join(', ')}). TripMate will now blend them into recommendations!`,
      notice: null,
      workspace: ws,
    };
  }

  throw new Error('Unsupported TripMate action');
}

export async function runTripMateOrchestration(params: {
  question: string;
  ws: WorkspaceDTO;
  apiKey: string;
  timeoutMs: number;
  limiter: FixedWindowRateLimiter;
}): Promise<TripMateOrchestrationResult> {
  const { question, ws, apiKey, timeoutMs, limiter } = params;
  const q = question.toLowerCase();

  // Check if user wants a natural-language state mutation -> route through Confirmation Gate
  const pendingAction = parsePendingActionFromNaturalLanguage(question, ws);
  if (pendingAction) {
    if (ws.trip.status === 'closed') {
      return {
        source: 'deterministic',
        intent: pendingAction.actionType,
        toolsUsed: [pendingAction.toolDomain],
        answer:
          'This trip is closed and read-only, so I cannot modify expenses, stops, or preferences.',
        notice: 'Re-open or create a new trip to make edits.',
      };
    }
    return {
      source: 'tool_confirmation',
      intent: pendingAction.actionType,
      toolsUsed: [pendingAction.toolDomain],
      answer: `${pendingAction.summary} Review the action card below and click Confirm to apply via the TripSplit backend.`,
      notice: 'Confirmation required before modifying trip state.',
      pendingAction,
    };
  }

  // Classify read-only intent & select relevant tool domains
  const toolsUsed = new Set<CopilotToolDomain>();
  const me = ws.members.find((m) => m.userId === ws.currentUser.userId);
  const currency = ws.trip.baseCurrency;
  const facts: string[] = [];

  // Fare, booking, transport-mode & best-route ideas triggers
  const asksTransportFares =
    /\b(fare|fares|ticket|tickets|booking|transport|mode|modes|bus|train|cab|flight|bike|route ideas?|cheapest way|best route|corridor)\b/i.test(
      q,
    );

  // Finance triggers
  const dayMatch = /\bday\s*(\d+)\b/i.exec(q);
  const asksCheaper = /\b(cheap|cheaper|save|saving|budget|cost|reduce|trim|expensive)\b/i.test(q);
  const asksFinance =
    /\b(owe|owed|settle|settlement|balance|paid|spend|spent|expense|split|money|pay)\b/i.test(q) ||
    asksCheaper ||
    Boolean(dayMatch);

  if (asksTransportFares) {
    toolsUsed.add('Trip tools');
    toolsUsed.add('Travel tools');
    toolsUsed.add('Finance tools');
    facts.push(buildBestFaresAndRouteIdeas(ws));
  }

  if (asksFinance) {
    toolsUsed.add('Finance tools');
    if (dayMatch) {
      const dayNum = Number(dayMatch[1]);
      const day = ws.dayWiseBreakup.find((d) => d.dayNumber === dayNum);
      if (!day) {
        facts.push(`Day ${dayNum}: no logged expenses yet.`);
      } else {
        const mine = day.memberBreakup.find((b) => b.userId === ws.currentUser.userId);
        const transfersText =
          day.transfers.length === 0
            ? 'No transfers needed for that day.'
            : day.transfers.map((t) => `${t.fromName} -> ${t.toName}: ${t.formatted}`).join('; ');
        facts.push(
          `Day ${day.dayNumber} (${day.date}) spend: ${day.totalFormatted}. ${
            mine
              ? `Your summary: Paid ${mine.paidFormatted}, Share ${mine.consumedFormatted}, Net ${mine.netFormatted}. `
              : ''
          }Transfers: ${transfersText}`,
        );
      }
    } else if (asksCheaper && !asksTransportFares) {
      toolsUsed.add('Trip tools');
      facts.push(buildBudgetOptimizationFacts(ws));
    } else if (me && !asksTransportFares) {
      const netAbs = formatMinor(Math.abs(me.netMinor), currency, ws.decimals);
      const outgoing = ws.settlement.transfers.filter((t) => t.fromUserId === me.userId);
      const incoming = ws.settlement.transfers.filter((t) => t.toUserId === me.userId);
      facts.push(
        me.netMinor > 0
          ? `You get back ${netAbs} (Paid ${me.paidFormatted} vs Share ${me.consumedFormatted}).`
          : me.netMinor < 0
            ? `You owe ${netAbs} (Paid ${me.paidFormatted} vs Share ${me.consumedFormatted}).`
            : `You are settled (Paid ${me.paidFormatted} = Share ${me.consumedFormatted}).`,
      );
      if (outgoing.length) {
        facts.push(`Pay: ${outgoing.map((t) => `${t.toName} ${t.formatted}`).join(', ')}.`);
      }
      if (incoming.length) {
        facts.push(`Receive from: ${incoming.map((t) => `${t.fromName} ${t.formatted}`).join(', ')}.`);
      }
      facts.push(`Total group spend: ${ws.analytics.totalSpendFormatted}.`);
    }
  }

  // Group tools triggers (preferences, members, locations)
  const asksGroup = /\b(prefer|preference|interest|member|who|everybody|everyone|where|eta|location|vote|poll)\b/i.test(
    q,
  );
  if (asksGroup) {
    toolsUsed.add('Group tools');
    if (/\b(where|location|eta|away|reach|arriving|live)\b/i.test(q)) {
      toolsUsed.add('Travel tools');
      if (ws.memberLocations.length === 0) {
        facts.push('No live squad locations shared yet.');
      } else {
        facts.push(
          `Live squad: ${ws.memberLocations
            .map((loc) => `${loc.displayName}: ${loc.statusNote}${loc.etaMinutes !== null ? ` (${loc.etaMinutes}m)` : ''}`)
            .join(' | ')}`,
        );
      }
    } else {
      const prefs = buildGroupPreferenceSummary(ws);
      if (prefs.length > 0) {
        facts.push(
          `Blended group preferences: ${prefs.map((p) => `${p.label} (${p.members.join(', ')})`).join('; ')}.`,
        );
      }
    }
  }

  // Trip & Travel tools triggers (itinerary order, conflicts, stops along route, food/places)
  const stopMention = ws.stops.find((s) => q.includes(s.name.toLowerCase()));
  const asksItineraryOrRoute = /\b(itinerary|route|stop|order|schedule|conflict|time|realistic|departure|between|along)\b/i.test(
    q,
  );
  const asksDiscovery = /\b(food|eat|visit|place|sight|recommend|do|tip|guide|attraction|restaurant|activity|activities)\b/i.test(
    q,
  );

  if (asksItineraryOrRoute) {
    toolsUsed.add('Trip tools');
    if (ws.scheduleConflicts.length > 0) {
      facts.push(
        `Detected schedule/travel alerts: ${ws.scheduleConflicts.map((c) => c.message).join(' | ')}.`,
      );
    }
  }

  if (asksDiscovery || stopMention) {
    toolsUsed.add('Travel tools');
    if (ws.members.some((m) => (m.preferences?.length ?? 0) > 0)) {
      toolsUsed.add('Group tools');
    }
  }

  // Fallback if general trip question
  if (toolsUsed.size === 0) {
    toolsUsed.add('Trip tools');
    toolsUsed.add('Finance tools');
    toolsUsed.add('Travel tools');
    facts.push(buildBudgetOptimizationFacts(ws));
  }

  // Direct stop guide retrieval when no complex multi-tool AI synthesis is needed
  if (stopMention && asksDiscovery && !asksCheaper && !asksItineraryOrRoute && !asksFinance) {
    const guide = await getStopSuggestions(stopMention.name, {
      provider: apiKey ? createResilientGeminiProvider(apiKey) : null,
      timeoutMs,
      limiter,
    });
    const prefNote = buildGroupPreferenceSummary(ws);
    const summary = guide.items
      .map((i) => `${i.title} (${i.kind.replace('_', ' ')}): ${i.detail}`)
      .join(' • ');
    return {
      source: guide.source,
      intent: 'stop_recommendations',
      toolsUsed: [...toolsUsed],
      answer: `For ${stopMention.name} (${Math.round(stopMention.stayMinutes / 60)}h stay): ${summary}${
        prefNote.length
          ? ` — Tailored for group preferences: ${prefNote.map((p) => p.label).join(', ')}.`
          : ''
      }`,
      notice: guide.notice,
    };
  }

  const deterministicText =
    facts.length > 0 ? facts.join(' ') : `${ws.trip.name}: ${ws.stops.map((s) => s.name).join(' -> ')}.`;

  // Rich Context-Aware AI Orchestration (strictly preserves verified monetary facts)
  if (apiKey && limiter.tryAcquire()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const prompt = [
        'You are TripMate, the context-aware collaborative AI Copilot inside TripSplit.',
        'You have real application data below from Trip tools, Finance tools, Group tools, and Travel tools.',
        'CRITICAL RULES:',
        '1. NEVER invent, alter, recalculate, or guess any monetary amounts, balances, or totals — cite ONLY the exact verified figures given below.',
        '2. Combine EVERY member preference when making activity, food, stop, or budget suggestions (explain briefly why each recommendation fits specific group members if preferences are set).',
        '3. If suggesting route improvements, transport fares, new stops along the corridor, or cheaper choices, anchor them to the actual itinerary stops, stay durations, transport modes, and fare estimates below.',
        '4. Format your reply using clean Markdown headings (`### ...`), bullet points (`- ...`), and bold highlights for leg names, modes, and fare options.',
        '',
        '--- LIVE TRIPSPLIT CONTEXT ---',
        buildVerifiedTripContextBlock(ws),
        `Verified tool output: ${deterministicText}`,
        `Tools selected: ${[...toolsUsed].join(', ')}`,
        `Traveler question: ${question}`,
      ].join('\n');

      const aiText = await generateGeminiTextResilient(apiKey, prompt, controller.signal);
      if (aiText) {
        return {
          source: 'ai',
          intent: asksCheaper ? 'budget_optimization' : 'contextual_advice',
          toolsUsed: [...toolsUsed],
          answer: aiText,
          notice: null,
        };
      }
    } catch {
      // Fall through cleanly to deterministic grounded response
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    source: 'deterministic',
    intent: asksCheaper ? 'budget_optimization' : 'verified_facts',
    toolsUsed: [...toolsUsed],
    answer: deterministicText,
    notice: apiKey
      ? 'Answered using verified TripSplit tool data.'
      : 'Gemini key not configured — answered using verified ledger, itinerary & preference tools.',
  };
}
