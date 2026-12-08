# TripSplit

**Every journey. Every expense. One shared adventure.**

TripSplit is a collaborative, real-time group trip planner featuring multi-stop segment-first routing, deterministic minor-unit expense splitting (with late-joiner, early-leaver, fixed upfront, and partial split support), minimum-transaction debt settlement, and a context-aware AI Travel Copilot (`TripMate`).

- **Live Deployment:** [https://tripsplit-tau-seven.vercel.app/](https://tripsplit-tau-seven.vercel.app/)
- **Database Health Check:** [`/api/health`](https://tripsplit-tau-seven.vercel.app/api/health) (`storage: "postgres"` on Neon PostgreSQL)

---

## Table of Contents
1. [Overview](#overview)
2. [Screenshots](#screenshots)
3. [Core Features](#core-features)
4. [Extra Features Implemented](#extra-features-implemented)
5. [Tech Stack & Architecture](#tech-stack--architecture)
6. [How the Late-Joiner, Edge-Case & Settlement Logic Works](#how-the-late-joiner-edge-case--settlement-logic-works)
7. [Edge Cases Handled](#edge-cases-handled)
8. [Environment Variables](#environment-variables)
9. [Local Setup & Verification](#local-setup--verification)
10. [Sample Demo Scenario (Rajasthan 6-Day Trip)](#sample-demo-scenario-rajasthan-6-day-trip)
11. [Deployment (Vercel / Render)](#deployment-vercel--render)

---

## Overview

Group trips rarely follow a simple A-to-B path or equal split. Friends travel on different modes across consecutive legs, join mid-trip or leave early, book hotels up front, contribute jointly, and rack up circular debts (`A → B → C → A`).

TripSplit keeps every route edit, shared cost, running balance, and settlement plan in a single collaborative room—combining an editorial travel workspace with strict, non-LLM deterministic integer accounting.

---

## Screenshots

### Workspace Overview & Docked TripMate AI Companion
![TripSplit Overview and Live TripMate AI Companion](docs/screenshots/overview-copilot.png)

### Interactive Multi-Stop Route Map & Tiered Segment Connections
![Interactive Multi-Stop Route Map and Transport Legs](docs/screenshots/route-map.png)

### Live Day-by-Day Travel Calendar & `.ICS` Export
![Day-by-Day Travel Calendar and ICS Export](docs/screenshots/calendar-timeline.png)

### Minimal Debt Settlement, UPI QR & Spend Analytics Charts
![Minimal Settlement Plan, UPI QR and Analytics Charts](docs/screenshots/settlement-analytics.png)

---

## Core Features

### 1. Trip & Group Management
- **Multi-User Rooms:** Create trips with name, origin, destination, start/end dates, estimated budget, and base currency (`INR`, `USD`, `EUR`, etc.).
- **Shareable Invites & Join Codes:** Invite via non-guessable 256-bit cryptographic invite tokens (SHA-256 hashed at rest, constant-time verified) or 6-digit join codes (`/join`, `/api/trips/join`, `/api/trips/[tripId]/invite/rotate`, `/api/trips/claim`).
- **Role-Based Access & Member Lifecycle:** `Admin` and `Member` roles (`Active` / `Left` status, automatic `joinedAt` timestamps, admin `leftAt` controls, ownership transfer, and member removal).
- **Live Collaboration:** Multiple authenticated users share the same server-persisted trip state with real-time Server-Sent Events (SSE) and open-trip sync (`/api/trips/[tripId]/events`, `/api/trips/[tripId]/sync`).

### 2. Multi-Stop Route Planning (Segment-First Architecture)
- **Unlimited Intermediate Stops:** Origin, destination, and unlimited stops with drag-and-drop reordering, insert-between-stops, inline editing, and deletion.
- **Per-Segment Transport Modes:** Transport belongs to the connection between consecutive stops (`Stop i → Stop i+1`) and supports all 6 required modes: `car/cab`, `bus`, `train`, `flight`, `bike/two-wheeler`, and `walking`. Reordering or inserting stops automatically updates affected segments.
- **Stop Timing & Logistics:** Arrival/departure date-times, automatic stay duration calculation, notes/instructions, and Haversine segment distance & travel-time estimates.

### 3. Expense Tracking & Fair Splits
- **Complete Expense Metadata:** Title, integer minor-unit amount, category (`stay`, `food`, `transport`, `activities`, `shopping`, `other`), timestamp, single or multiple payers, split participants, split type, optional description, receipt attachment URL, associated trip stop, and recurring/fixed flags.
- **Split Modes:**
  - `equal`: Even division among eligible selected participants with deterministic remainder-minor distribution.
  - `exact`: Exact per-person amounts validated strictly against `totalMinor`.
  - `fixed_upfront`: Pre-booked costs (hotels, cabs, passes) assigned up front to explicitly named participants.
- **Late-Joiner & Early-Leaver Eligibility:** Automatically filters participants using `joinedAt <= occurredAt < leftAt` while allowing Admin explicit overrides (`adminOverrideMembership` / `overrideUserIds`) when someone shares an earlier booking.

### 4. Live Balances & End-of-Trip Analysis
- **Running Member Balances:** Live paid vs. consumed share and net balance at any point during the trip.
- **End-of-Trip Closed View & Charts:** Once Admin closes the trip (`Closed`), mutations are locked (`409 Conflict`) and the Settlement & Analytics view renders:
  - Total trip cost and average spend per active member.
  - Category-wise spend breakdown bar/ring visualizations and percentages.
  - Day-wise expenditure trend chart across trip days.
  - Member Financial Position cards & Paid vs. Actual Share comparison table.
  - Minimised greedy debt settlement plan (`<= n - 1` transfers).

---

## Extra Features Implemented

All extra features listed below are live and interactive in the application:

1. **One-Click Rajasthan 6-Day Demo & Welcome Profile Auto-Fill (`/`, `/demo`):**
   - Clickable demo persona cards (**Aman**, **Riya**, **Karan**, **Neha**) on the Welcome screen auto-fill email & password credentials, or launch directly into the pre-seeded **Rajasthan Heritage Circuit (6 Days)** trip showcasing a Day 4 late joiner, fixed upfront stays, exact/equal splits, and route updates.
   - Also supports Google OAuth 2.0 (`/api/auth/google`), Email/Password registration & login (`/api/auth/register`, `/api/auth/login`), and temporary Guest joiners with 6-character claim codes.
2. **Overview Dashboard & Trip Health Indicator (`components/OverviewHealthTab.tsx`):**
   - Immediate health status badges for **Budget** (`Within` / `Over budget`), **Expenses** (`Accounted` / `Needs review`), **Itinerary** (`Planned` / `Incomplete`), and **Settlement** (`Settled` / `Pending`), alongside trip countdown, next stop, budget vs. actual pace, pending settlements, and recent activity.
3. **Interactive Route Map, Schedule Warnings, Voting & Itinerary Versions (`components/RoutePlannerTab.tsx`, `components/LiveRouteMap.tsx`):**
   - Live OpenStreetMap/Leaflet polyline route map (with optional Google Maps JS API enhancement + external route launch links).
   - Automatic detection of overlapping stop schedules and unrealistic transfer buffers, plus suggested departure times and estimated segment transport costs.
   - Member voting on proposed stops, proposer/last-editor attribution, and saved itinerary version snapshots.
   - Opt-in **Live Location Sharing** on active trips (`/api/trips/[tripId]/location`) that automatically clears/disables once participants meet up or on past trips.
4. **Multi-Payer Expenses, OCC, Admin Approval Mode & Audit History:**
   - Support for multiple contributors on a single expense (`contributions`).
   - **Optimistic Concurrency Control (OCC):** Every mutation carries `expectedVersion`; simultaneous conflicting edits return `409 Conflict` with live reload prompts instead of silently overwriting data.
   - Optional **Admin Approval Mode** (`/api/trips/[tripId]/approvals/[approvalId]`) queuing sensitive expense/member changes for Admin sign-off, plus full edit/delete audit logs.
5. **Two-Step Share & Settlement Payment Confirmations (Live Trips Only):**
   - While a trip is live, payers/debtors mark individual expense shares (`/api/trips/[tripId]/expenses/[expenseId]/share-status`) or settlement transfers (`/api/trips/[tripId]/settlements`) as **Paid**, and the recipient confirms **Yes, Received** to mark the obligation settled and recalculate remaining balances.
6. **Central Notification Centre, Budget Threshold Alerts & Real-Time Date Activity Log (`components/TripWorkspaceClient.tsx`):**
   - Read/unread notifications triggered automatically for new/edited/deleted expenses, joins/leaves, route updates, settlement requests/confirmations, and automatic **75% / 90% / 100% Budget Alerts** (`checkAndEmitBudgetAlert`).
   - Chronological activity feed timestamped with trip day, weekday, calendar date, and real-time clock (`Day N · Weekday, Date, Time`).
7. **TripMate Context-Aware Docked AI Companion & Stop Concierge (`server/tripmate.ts`, `components/AiCopilotDrawer.tsx`):**
   - **Live Side-by-Side Companion:** Docks persistently alongside the workspace tabs on desktop (`>= 1180px`) with tab-contextual actions as you switch between Overview, Calendar, Route, Expenses, and Settlement (plus responsive mobile drawer).
   - Automatically jumps in when an Admin creates a trip or switches transport modes to give **best tiered fare comparisons** (`train`, `bus`, `car/cab`, `flight`, `bike/two-wheeler`, `walking`) and **best route ideas**.
   - **Natural-Language Trip Management** protected by an explicit user **Confirmation Gate** before executing any route/expense/member mutation, with strict non-LLM financial math guarantees and curated offline fallback.
8. **Live User Dashboard Calendar & Day-by-Day Workspace Timeline (`components/UserCalendarDashboard.tsx`, `components/CalendarScheduleTab.tsx`):**
   - Personal interactive monthly **Travel Calendar** on every signed-in user's Home Dashboard mapping flights, trains, cabs, and stops across all active trips.
   - Dedicated **Calendar** tab inside each trip showing **Day 1..Day N** chronological cards, transit details, expenses, 1-click **"Plan Day with AI"**, and standard **`.ICS` Calendar Export**.
9. **UPI QR Pay, WhatsApp Summary, CSV Ledger & Printable PDF Report (`components/SettlementTab.tsx`, `components/UpiQrModal.tsx`):**
   - Save optional UPI IDs (`name@bank`) in Profile Settings, generate scannable **UPI Payment QR codes** & deep links (`upi://pay?...`) right beside **Mark Completed**, copy WhatsApp-ready settlement plans, download full **CSV ledgers**, or print PDF reports.
10. **Daily Budget Runway, Smart Bill Pre-Fill & Compressed Photo Uploads (`components/OverviewHealthTab.tsx`, `components/ExpensesBalancesTab.tsx`, `components/SocialTripTab.tsx`):**
    - Live daily spend pace and remaining daily allowance runway on Overview.
    - Client-side canvas compression for large mobile receipts, cover photos, and Polaroid trip memories, plus **Smart Bill / UPI SMS Text Pre-Fill** in Add Expense.
11. **Server-Synced Polls, Checklists, Group Chat, Explore & Wizard (`components/GroupPollsChecklist.tsx`, `app/api/trips/[tripId]/collab/route.ts`):**
    - Multi-user live-synced visual voting polls, shared packing checklists, group announcements, real-time group chat, Explore Destinations shelf, 5-step Trip Creation Wizard, and Light/Dark warm editorial theme.

---

## Tech Stack & Architecture

- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript (strict mode)
- **Domain Engine (`src/domain/`, `src/lib/`):** Pure deterministic TypeScript functions for money parsing/formatting, equal/exact/upfront splitting, membership eligibility, ledger construction, net balances, greedy debt settlement, validation, role authorization, and 256-bit invite token security. Zero framework or I/O dependencies.
- **Server & Database (`server/`, `app/api/`):**
  - PostgreSQL (`pg`) with normalized tables (`users`, `trips`, `trip_members`, `stops`, `expenses`, `expense_splits`, `stop_suggestions`, plus collaboration tables for locations, notifications, alerts, approvals, polls, checklists, itinerary versions, chat messages, and memories).
  - Automatic zero-config local/temp JSON relational fallback store when `DATABASE_URL` is blank or unreachable.
  - HMAC-SHA256 signed HTTP-only session cookies (`server/auth.ts`), SSE real-time hub (`server/realtime.ts`), and 4-domain TripMate orchestrator (`server/tripmate.ts`).
- **Frontend (`components/`, `app/globals.css`):** Warm ivory (`#FAF8F3`), deep plum (`#594477`), sunset orange (`#F4A36B`), and fresh mint (`#DDEFE5`) editorial design system with Leaflet maps, responsive desktop tab bar, and fixed mobile bottom navigation.
- **Testing:** Vitest unit & integration test suite (`tests/`).

---

## How the Late-Joiner, Edge-Case & Settlement Logic Works

1. **Integer Minor Units Only (`src/domain/money.ts`):**
   - Amounts are converted character-by-character into integer minor units (e.g., paise for `INR`, cents for `USD`; `0` decimals for `JPY`/`KRW`) via `parseMoneyToMinor`—eliminating floating-point rounding drift.
2. **Deterministic Remainder Allocation (`src/domain/split.ts`):**
   - Equal and `fixed_upfront` splits divide `totalMinor` using integer division (`floor`) and distribute remainder units (`totalMinor % count`) `+1` each in deterministic sorted `userId` order, guaranteeing `sum(shares) === totalMinor`.
3. **Late-Joiner & Early-Leaver Eligibility (`src/domain/eligibility.ts`, `src/domain/ledger.ts`):**
   - Each participant is evaluated against `joinedAt <= occurredAt < leftAt` (`eligibilityAt`).
   - Ineligible participants receive `0` share and are excluded from auto-redistribution—unless an Admin enables explicit override (`adminOverrideMembership` or `overrideUserIds`), allowing a late joiner to opt into pre-booked hotels/transport.
   - For `exact` splits, charging an ineligible member without an Admin override raises a clear validation error rather than silently changing user-entered totals.
4. **Self-Share Cancellation (`src/domain/balances.ts`):**
   - When a member pays `P` and consumes `S`, their net ledger entry credits `+P` and debits `-S` (`net = paid - consumed`), ensuring nobody ever owes money to themselves.
5. **Minimum-Transaction Debt Simplification (`src/domain/settlement.ts`):**
   - After aggregating net balances (and accounting for confirmed transfers), `simplifyDebts` separates sorted creditors (`net > 0`) and debtors (`net < 0`), greedily matching the largest debtor to the largest creditor in each step.
   - Circular debts (`A → B → C → A`) collapse mathematically and resolve in at most `n - 1` deterministic transfers (`sum(payouts) === sum(receipts)`).

---

## Edge Cases Handled

| Scenario | Implementation |
|---|---|
| Person joins mid-trip | Excluded from earlier expenses by `joinedAt <= occurredAt` unless Admin override is set |
| Person leaves early | Excluded from expenses after `leftAt` (`occurredAt < leftAt`) |
| Partial split among subset | Only listed participants are charged; totals stay balanced |
| Self-payer in split | Payer's own share offsets their credit; no self-transfer generated |
| Uneven division (e.g. ₹100 ÷ 3) | Integer division + sorted remainder assignment (`34 + 33 + 33 = 100`) |
| Circular debts (`A → B → C → A`) | Netted into net creditor/debtor pools and settled in `<= n - 1` transfers |
| Simultaneous edits by two users | `expectedVersion` Optimistic Concurrency Control rejects stale writes with `409 Conflict` |
| Intermediate stop inserted/reordered | Route leg segments recalculate cleanly from `position 0..k` without losing connection integrity |
| Segment travel mode updated | Stored per consecutive stop link (`leg_mode_to_next`) and broadcast via real-time SSE |

---

## Environment Variables

Copy `.env.example` to `.env` (or `.env.local`). Never commit real secrets.

| Variable | Required | Description |
|---|---|---|
| `APP_URL` | Optional | Base application URL (defaults to `http://localhost:3000`) |
| `SESSION_SECRET` | Recommended (Prod) | 32+ character secret for signing HTTP-only auth cookies |
| `ALLOW_DEMO_LOGIN` | Optional | Enables one-click Demo Login & Rajasthan demo seed (`true` for evaluators/local, `false` to disable) |
| `DATABASE_URL` | Optional | PostgreSQL connection string (`postgresql://...`). When blank/unreachable, falls back to local JSON storage |
| `TRIPSPLIT_DATA_FILE` | Optional | Override file path for the local JSON relational fallback store (defaults to `.data/tripsplit-db.json` or temp dir) |
| `GOOGLE_CLIENT_ID` | Optional | Google OAuth 2.0 Client ID for **Continue with Google** |
| `GOOGLE_CLIENT_SECRET` | Optional | Google OAuth 2.0 Client Secret |
| `GOOGLE_REDIRECT_URI` | Optional | Custom Google OAuth callback URL (defaults dynamically to `<origin>/api/auth/google/callback`) |
| `GEMINI_API_KEY` | Optional | Google Gemini API key for TripMate AI & Stop Guide; curated offline fallback activates automatically when unset |
| `AI_MODEL` | Optional | Gemini model identifier (default `gemini-3-flash-preview`) |
| `AI_TIMEOUT_MS` | Optional | Request timeout in ms for Gemini API calls (default `20000`) |
| `AI_MAX_REQUESTS_PER_MINUTE` | Optional | Per-route AI rate limit threshold (default `20`) |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Optional | Google Maps JS API key; when omitted, live OpenStreetMap/Leaflet maps render automatically |

---

## Local Setup & Verification

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
   *(All keys are optional for local evaluation—the local JSON store and curated offline AI concierge work out of the box.)*
3. **Run strict typechecking & unit/integration tests:**
   ```bash
   npx tsc --noEmit --noUnusedLocals --noUnusedParameters
   npm test
   ```
4. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) and click any demo persona card (**Aman**, **Riya**, **Karan**, or **Neha**) or **Launch Live Rajasthan Demo**.

---

## Sample Demo Scenario (Rajasthan 6-Day Trip)

Opening `/demo` or selecting a demo persona loads **Rajasthan Heritage Circuit (`Delhi → Jaipur → Ajmer → Pushkar → Udaipur`)** seeded automatically across past 6-day dates ending yesterday:
1. **Aman Sharma (Admin)** starts the trip on Day 1 with **Riya Verma** and **Karan Mehta**, setting multi-modal segments (`car/cab`, `train`, `bus`, `car/cab`) and entering the **₹9,000 Jaipur Heritage Haveli** fixed upfront booking + Day 2 exact dinner split.
2. **Neha Kapoor** joins on **Day 4** (`joinedAt = Day 4`), automatically avoiding Day 1–3 expenses while sharing **Day 4 Pushkar Scooter Rental (₹1,200)**, **Pushkar brunch**, **Udaipur Lakeside Stay**, and **Lake Pichola Boat** costs.
3. Evaluators can switch between all 4 personas instantaneously, test adding intermediate stops, log new expenses with live budget alerts, inspect **TripMate AI** suggestions, confirm two-step share payments, or click **Close Trip** to view full end-of-trip charts and simplified `<= n - 1` debt transfers.

---

## Deployment (Vercel / Render)

- **Vercel (Live):** Hosted at [https://tripsplit-tau-seven.vercel.app/](https://tripsplit-tau-seven.vercel.app/) backed by **Neon PostgreSQL** (`DATABASE_URL`), `SESSION_SECRET`, `ALLOW_DEMO_LOGIN=true` (for demo evaluator access), `GEMINI_API_KEY`, and `AI_MODEL=gemini-3-flash-preview`. Automatic database schema creation and connectivity are verified via `/api/health`.
- **Render:** Create a Web Service with Build Command `npm install && npm run build`, Start Command `npm run start`, and Health Check Path `/api/health`, adding the same environment variables above.
