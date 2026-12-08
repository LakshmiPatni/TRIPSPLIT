import { randomUUID } from 'node:crypto';
import { buildLedger, generateInviteToken, hashInviteToken } from '../src/index';
import { hashPassword } from './auth';
import { getDb, type TripSplitDatabase } from './db';
import {
  rowToDomainExpense,
  rowToDomainMember,
  type ExpenseRow,
  type ExpenseSplitRow,
  type MemberLocationRow,
  type StopRow,
  type TripMemberRow,
  type TripMemoryRow,
  type TripMessageRow,
  type TripRow,
  type UserRow,
} from './schema';

export const DEMO_TRIP_ID = 'demo-rajasthan-6day';

export const DEMO_PERSONAS = [
  {
    id: 'demo-user-aman',
    name: 'Aman Sharma',
    email: 'aman@tripsplit.demo',
    role: 'admin' as const,
    tag: 'Admin • Day 1',
  },
  {
    id: 'demo-user-riya',
    name: 'Riya Verma',
    email: 'riya@tripsplit.demo',
    role: 'member' as const,
    tag: 'Member • Day 1',
  },
  {
    id: 'demo-user-karan',
    name: 'Karan Mehta',
    email: 'karan@tripsplit.demo',
    role: 'member' as const,
    tag: 'Member • Day 1',
  },
  {
    id: 'demo-user-neha',
    name: 'Neha Kapoor',
    email: 'neha@tripsplit.demo',
    role: 'member' as const,
    tag: 'Late Joiner • Day 4',
  },
];

function demoDayDateStr(n: number): string {
  // Schedule Days 1..6 ending yesterday (strictly before today) in IST
  const daysBeforeToday = Math.max(1, 7 - n);
  const target = new Date(Date.now() - daysBeforeToday * 86_400_000);
  const ist = new Date(target.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

const dayIso = (n: number, hour = 12, minute = 0): string =>
  new Date(
    `${demoDayDateStr(n)}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`,
  ).toISOString();

export function buildDemoUsers(): UserRow[] {
  return DEMO_PERSONAS.map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    password_hash: hashPassword('demo1234'),
    avatar_url: null,
    preferred_currency: 'INR',
    auth_provider: 'demo',
    is_demo: true,
    is_guest: false,
    created_at: dayIso(1, 7, 0),
  }));
}

export async function ensureDemoPersonaUser(
  db: TripSplitDatabase,
  userId: string,
): Promise<UserRow | null> {
  const persona = DEMO_PERSONAS.find((p) => p.id === userId);
  if (!persona) return null;
  const existing = await db.findUserById(persona.id);
  if (existing) return existing;
  return db.upsertUser({
    id: persona.id,
    name: persona.name,
    email: persona.email,
    password_hash: hashPassword('demo1234'),
    avatar_url: null,
    preferred_currency: 'INR',
    auth_provider: 'demo',
    is_demo: true,
    is_guest: false,
    created_at: dayIso(1, 7, 0),
  });
}

export async function seedRajasthanDemoTrip(
  options: { reset?: boolean; database?: TripSplitDatabase } = {},
): Promise<{ tripId: string; inviteToken: string; joinCode: string }> {
  const db = options.database ?? (await getDb());
  const users = buildDemoUsers();
  const inviteToken = generateInviteToken();
  const joinCode = '847291';

  const trip: TripRow = {
    id: DEMO_TRIP_ID,
    name: 'Royal Rajasthan 6-Day Expedition',
    origin: 'Delhi',
    destination: 'Udaipur',
    start_date: demoDayDateStr(1),
    end_date: demoDayDateStr(6),
    base_currency: 'INR',
    status: 'open',
    invite_token_hash: hashInviteToken(inviteToken),
    join_code: joinCode,
    join_code_hash: hashInviteToken(joinCode),
    cover_image_url: null,
    estimated_budget_minor: 3000000,
    created_by: 'demo-user-aman',
    created_at: dayIso(1, 7, 30),
  };

  const members: TripMemberRow[] = [
    {
      id: 'demo-mem-aman',
      trip_id: DEMO_TRIP_ID,
      user_id: 'demo-user-aman',
      display_name: 'Aman Sharma',
      role: 'admin',
      joined_at: dayIso(1, 8, 0),
      left_at: null,
      is_active: true,
      preferences: ['historical', 'nature'],
    },
    {
      id: 'demo-mem-riya',
      trip_id: DEMO_TRIP_ID,
      user_id: 'demo-user-riya',
      display_name: 'Riya Verma',
      role: 'member',
      joined_at: dayIso(1, 8, 0),
      left_at: null,
      is_active: true,
      preferences: ['shopping', 'food'],
    },
    {
      id: 'demo-mem-karan',
      trip_id: DEMO_TRIP_ID,
      user_id: 'demo-user-karan',
      display_name: 'Karan Mehta',
      role: 'member',
      joined_at: dayIso(1, 8, 0),
      left_at: null,
      is_active: true,
      preferences: ['adventure', 'nightlife'],
    },
    {
      id: 'demo-mem-neha',
      trip_id: DEMO_TRIP_ID,
      user_id: 'demo-user-neha',
      display_name: 'Neha Kapoor',
      role: 'member',
      joined_at: dayIso(4, 9, 0),
      left_at: null,
      is_active: true,
      preferences: ['relaxation', 'budget_friendly'],
    },
  ];

  const stops: StopRow[] = [
    {
      id: 'demo-stop-1',
      trip_id: DEMO_TRIP_ID,
      position: 0,
      name: 'Delhi',
      latitude: 28.6139,
      longitude: 77.209,
      planned_arrival: dayIso(1, 7, 30),
      planned_departure: dayIso(1, 9, 0),
      stay_minutes: 90,
      notes: 'Meet at India Gate circle, pick up chai & snacks, depart via NH48.',
      leg_mode_to_next: 'car/cab',
      proposed_by_user_id: 'demo-user-aman',
      proposed_by_name: 'Aman Sharma',
      votes: ['demo-user-aman', 'demo-user-riya'],
    },
    {
      id: 'demo-stop-2',
      trip_id: DEMO_TRIP_ID,
      position: 1,
      name: 'Jaipur',
      latitude: 26.9124,
      longitude: 75.7873,
      planned_arrival: dayIso(1, 14, 0),
      planned_departure: dayIso(3, 10, 0),
      stay_minutes: 2640,
      notes: 'Check into Heritage Haveli. Amer Fort sunrise & Hawa Mahal photo walk.',
      leg_mode_to_next: 'train',
      proposed_by_user_id: 'demo-user-aman',
      proposed_by_name: 'Aman Sharma',
      votes: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan'],
    },
    {
      id: 'demo-stop-3',
      trip_id: DEMO_TRIP_ID,
      position: 2,
      name: 'Ajmer',
      latitude: 26.4499,
      longitude: 74.6399,
      planned_arrival: dayIso(3, 12, 30),
      planned_departure: dayIso(3, 18, 0),
      stay_minutes: 330,
      notes: 'Ajmer Sharif Dargah visit & Ana Sagar Lake promenade before evening bus.',
      leg_mode_to_next: 'bus',
      proposed_by_user_id: 'demo-user-karan',
      proposed_by_name: 'Karan Mehta',
      votes: ['demo-user-karan'],
    },
    {
      id: 'demo-stop-4',
      trip_id: DEMO_TRIP_ID,
      position: 3,
      name: 'Pushkar',
      latitude: 26.4897,
      longitude: 74.5511,
      planned_arrival: dayIso(3, 19, 0),
      planned_departure: dayIso(4, 16, 0),
      stay_minutes: 1260,
      notes: 'Neha joins on Day 4 morning! Sunrise at Pushkar Lake ghats & Brahma Temple.',
      leg_mode_to_next: 'car/cab',
      proposed_by_user_id: 'demo-user-neha',
      proposed_by_name: 'Neha Kapoor',
      votes: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan', 'demo-user-neha'],
    },
    {
      id: 'demo-stop-5',
      trip_id: DEMO_TRIP_ID,
      position: 4,
      name: 'Udaipur',
      latitude: 24.5854,
      longitude: 73.7125,
      planned_arrival: dayIso(4, 21, 30),
      planned_departure: dayIso(6, 17, 0),
      stay_minutes: 2610,
      notes: 'City Palace tour, Lake Pichola sunset boat ride, and farewell dinner.',
      leg_mode_to_next: null,
      proposed_by_user_id: 'demo-user-riya',
      proposed_by_name: 'Riya Verma',
      votes: ['demo-user-aman', 'demo-user-riya', 'demo-user-neha'],
    },
  ];

  const expenses: ExpenseRow[] = [
    {
      id: 'demo-exp-1',
      trip_id: DEMO_TRIP_ID,
      title: 'Jaipur Heritage Haveli (Fixed Upfront)',
      amount_minor: 900000,
      category: 'stay',
      incurred_at: dayIso(1, 15, 0),
      paid_by: 'demo-user-aman',
      split_type: 'fixed_upfront',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan'],
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-aman',
      created_at: dayIso(1, 15, 5),
    },
    {
      id: 'demo-exp-2',
      trip_id: DEMO_TRIP_ID,
      title: 'Delhi to Jaipur Highway Cab & Toll',
      amount_minor: 400000,
      category: 'transport',
      incurred_at: dayIso(1, 13, 30),
      paid_by: 'demo-user-karan',
      split_type: 'equal',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan', 'demo-user-neha'],
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-karan',
      created_at: dayIso(1, 13, 35),
    },
    {
      id: 'demo-exp-3',
      trip_id: DEMO_TRIP_ID,
      title: 'Amer Fort Tickets & Audio Guide',
      amount_minor: 165000,
      category: 'activities',
      incurred_at: dayIso(2, 10, 30),
      paid_by: 'demo-user-riya',
      split_type: 'equal',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan'],
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-riya',
      created_at: dayIso(2, 10, 35),
    },
    {
      id: 'demo-exp-4',
      trip_id: DEMO_TRIP_ID,
      title: 'Chokhi Dhani Royal Thali Dinner',
      amount_minor: 270000,
      category: 'food',
      incurred_at: dayIso(2, 20, 30),
      paid_by: 'demo-user-aman',
      split_type: 'exact',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan'],
      exact_shares: {
        'demo-user-aman': 90000,
        'demo-user-riya': 85000,
        'demo-user-karan': 95000,
      },
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-aman',
      created_at: dayIso(2, 20, 35),
    },
    {
      id: 'demo-exp-5',
      trip_id: DEMO_TRIP_ID,
      title: 'Ajmer-Pushkar Train & Local Auto',
      amount_minor: 100000,
      category: 'transport',
      incurred_at: dayIso(3, 13, 0),
      paid_by: 'demo-user-riya',
      split_type: 'equal',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan'],
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-riya',
      created_at: dayIso(3, 13, 5),
    },
    {
      id: 'demo-exp-6',
      trip_id: DEMO_TRIP_ID,
      title: 'Pushkar Lake Cafe & Malpua Brunch',
      amount_minor: 160000,
      category: 'food',
      incurred_at: dayIso(4, 11, 30),
      paid_by: 'demo-user-neha',
      split_type: 'equal',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan', 'demo-user-neha'],
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-neha',
      created_at: dayIso(4, 11, 35),
    },
    {
      id: 'demo-exp-10',
      trip_id: DEMO_TRIP_ID,
      title: 'Day 4 Pushkar Scooter Rental & Fuel',
      amount_minor: 120000,
      category: 'transport',
      incurred_at: dayIso(4, 13, 0),
      paid_by: 'demo-user-karan',
      split_type: 'equal',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan', 'demo-user-neha'],
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-karan',
      created_at: dayIso(4, 13, 5),
    },
    {
      id: 'demo-exp-7',
      trip_id: DEMO_TRIP_ID,
      title: 'Udaipur Lakeside Stay (2 Nights Fixed)',
      amount_minor: 800000,
      category: 'stay',
      incurred_at: dayIso(4, 22, 0),
      paid_by: 'demo-user-aman',
      split_type: 'fixed_upfront',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan', 'demo-user-neha'],
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-aman',
      created_at: dayIso(4, 22, 5),
    },
    {
      id: 'demo-exp-8',
      trip_id: DEMO_TRIP_ID,
      title: 'Lake Pichola Boat & City Palace',
      amount_minor: 320000,
      category: 'activities',
      incurred_at: dayIso(5, 16, 30),
      paid_by: 'demo-user-riya',
      split_type: 'equal',
      participant_ids: ['demo-user-aman', 'demo-user-riya', 'demo-user-karan', 'demo-user-neha'],
      exact_shares: null,
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-riya',
      created_at: dayIso(5, 16, 35),
    },
    {
      id: 'demo-exp-9',
      trip_id: DEMO_TRIP_ID,
      title: 'Bapu Bazaar & Hathi Pol Souvenirs',
      amount_minor: 250000,
      category: 'shopping',
      incurred_at: dayIso(6, 12, 0),
      paid_by: 'demo-user-karan',
      split_type: 'exact',
      participant_ids: ['demo-user-riya', 'demo-user-neha'],
      exact_shares: {
        'demo-user-riya': 150000,
        'demo-user-neha': 100000,
      },
      admin_override_membership: false,
      override_user_ids: [],
      created_by: 'demo-user-karan',
      created_at: dayIso(6, 12, 5),
    },
  ];

  // Compute deterministic expense_splits rows via src/index.ts buildLedger
  const domainMembers = members.map(rowToDomainMember);
  const domainExpenses = expenses.map(rowToDomainExpense);
  const ledger = buildLedger(domainExpenses, domainMembers);
  const expenseById = new Map(expenses.map((e) => [e.id, e] as const));

  const expenseSplits: ExpenseSplitRow[] = [];
  for (const entry of ledger) {
    const exp = expenseById.get(entry.expenseId)!;
    for (const [userId, shareMinor] of Object.entries(entry.shares)) {
      expenseSplits.push({
        id: `split-${randomUUID().slice(0, 8)}`,
        expense_id: entry.expenseId,
        trip_id: DEMO_TRIP_ID,
        user_id: userId,
        share_minor: shareMinor,
        is_override: exp.override_user_ids.includes(userId),
      });
    }
  }

  // Live location automatically turns off once everyone at the meetup has arrived
  const memberLocations: MemberLocationRow[] = [];

  const memories: TripMemoryRow[] = [
    {
      id: 'demo-mem-post-1',
      trip_id: DEMO_TRIP_ID,
      stop_id: 'demo-stop-2',
      stop_name: 'Jaipur',
      author_user_id: 'demo-user-riya',
      author_name: 'Riya Verma',
      caption: 'Golden hour from Amer Fort ramparts + best dal baati thali in the Pink City!',
      image_url: null,
      reactions: { '❤️': ['demo-user-aman', 'demo-user-karan'], '🔥': ['demo-user-neha'] },
      created_at: dayIso(2, 18, 15),
    },
    {
      id: 'demo-mem-post-2',
      trip_id: DEMO_TRIP_ID,
      stop_id: 'demo-stop-4',
      stop_name: 'Pushkar',
      author_user_id: 'demo-user-neha',
      author_name: 'Neha Kapoor',
      caption: 'Finally joined the squad on Day 4! Pushkar ghats & hot malpua brunch hits different.',
      image_url: null,
      reactions: { '🙌': ['demo-user-aman', 'demo-user-riya', 'demo-user-karan'] },
      created_at: dayIso(4, 12, 10),
    },
  ];

  const messages: TripMessageRow[] = [
    {
      id: 'demo-msg-1',
      trip_id: DEMO_TRIP_ID,
      sender_user_id: 'demo-user-aman',
      sender_name: 'Aman Sharma',
      body: 'Booked Jaipur Heritage Haveli upfront (INR 9,000) — split among Day 1 squad.',
      kind: 'chat',
      created_at: dayIso(1, 15, 10),
    },
    {
      id: 'demo-msg-2',
      trip_id: DEMO_TRIP_ID,
      sender_user_id: 'demo-user-neha',
      sender_name: 'Neha Kapoor',
      body: 'Just landed at Ajmer! Sharing my live location — 12 mins away from Pushkar.',
      kind: 'chat',
      created_at: dayIso(4, 10, 50),
    },
    {
      id: 'demo-msg-3',
      trip_id: DEMO_TRIP_ID,
      sender_user_id: 'demo-user-karan',
      sender_name: 'Karan Mehta',
      body: 'Rented scooters for everyone at Pushkar for ₹1,200 — logged it under Day 4!',
      kind: 'chat',
      created_at: dayIso(4, 13, 10),
    },
  ];

  await db.seedDemoBundle({
    users,
    trip,
    members,
    stops,
    expenses,
    expenseSplits,
    memberLocations,
    memories,
    messages,
    reset: Boolean(options.reset),
  });

  return { tripId: DEMO_TRIP_ID, inviteToken, joinCode };
}
