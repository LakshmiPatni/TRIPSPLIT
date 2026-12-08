import type {
  ExpenseCategory,
  MemberRole,
  SplitMode,
  TravelMode,
  TripStatus,
} from '../src/domain/types';

export type TravelPreference =
  | 'adventure'
  | 'nature'
  | 'historical'
  | 'shopping'
  | 'food'
  | 'nightlife'
  | 'relaxation'
  | 'budget_friendly';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  upiId?: string | null;
  preferredCurrency?: string;
  authProvider?: 'email' | 'google' | 'guest' | 'demo';
  isDemo?: boolean;
}

export interface PendingInviteClaim {
  tripId: string;
  tripName: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  memberId: string;
  displayName: string;
  isGuest: boolean;
  invitedEmail: string | null;
}

export interface UserCalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  tripId: string;
  tripName: string;
  tripStatus: TripStatus;
  dayNumber: number;
  kind:
    | 'flight'
    | 'train'
    | 'bus'
    | 'car/cab'
    | 'bike/two-wheeler'
    | 'walking'
    | 'stop'
    | 'trip_start'
    | 'trip_end';
  title: string;
  subtitle: string;
  timeLabel: string;
}

export interface TripSummary {
  id: string;
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  coverImageUrl?: string | null;
  estimatedBudgetMinor?: number | null;
  status: TripStatus;
  role: MemberRole;
  memberCount: number;
  stopCount: number;
}

export interface WorkspaceMember {
  id: string;
  tripId: string;
  userId: string;
  displayName: string;
  email: string;
  avatarUrl?: string | null;
  upiId?: string | null;
  role: MemberRole;
  status?: 'invited' | 'active' | 'left';
  isGuest?: boolean;
  guestClaimCode?: string | null;
  isActive: boolean;
  joinedAt: string;
  leftAt: string | null;
  preferences: TravelPreference[];
  paidMinor: number;
  consumedMinor: number;
  netMinor: number;
  owedToOthersMinor: number;
  owedByOthersMinor: number;
  paidFormatted: string;
  consumedFormatted: string;
  netFormatted: string;
  owedToOthersFormatted: string;
  owedByOthersFormatted: string;
}

export interface WorkspaceStop {
  id: string;
  tripId: string;
  position: number;
  name: string;
  latitude: number | null;
  longitude: number | null;
  plannedArrival: string | null;
  plannedDeparture: string | null;
  stayMinutes: number;
  notes: string;
  travelModeToNext: TravelMode | null;
  proposedByUserId?: string | null;
  proposedByName?: string | null;
  editedByUserId?: string | null;
  editedByName?: string | null;
  updatedAt?: string | null;
  votes?: string[];
}

export interface WorkspaceRouteSegment {
  id: string;
  tripId: string;
  fromStopId: string;
  toStopId: string;
  fromStopName: string;
  toStopName: string;
  position: number;
  travelMode: TravelMode;
  distanceKm: number | null;
  travelMinutes: number | null;
  estimatedCostMinor: number | null;
  estimatedCostFormatted: string;
  perPersonCostMinor: number | null;
  perPersonCostFormatted: string;
  fareBasis: 'per_seat' | 'per_vehicle' | 'free';
  travelerCount: number;
  notes: string;
  adviceStatus: 'ok' | 'overlap' | 'unrealistic';
  adviceMessage: string | null;
  suggestedDepartureIso: string | null;
  suggestedArrivalIso: string | null;
}

export interface WorkspaceScheduleConflict {
  kind: 'self_overlap' | 'segment_overlap' | 'unrealistic_travel';
  severity: 'error' | 'warn';
  stopId: string;
  segmentId?: string;
  message: string;
  suggestedDepartureIso?: string | null;
  suggestedArrivalIso?: string | null;
}

export interface WorkspaceItineraryVersion {
  id: string;
  versionNumber: number;
  label: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  stopCount: number;
  totalDistanceKm: number;
  estimatedCostFormatted: string;
}

export interface TripHealthItem {
  key: 'budget' | 'expenses' | 'itinerary' | 'settlement';
  title: string;
  status: 'good' | 'warn' | 'neutral';
  badge: string;
  detail: string;
}

export interface TripOverviewDTO {
  dayCount: number;
  estimatedBudgetMinor: number | null;
  estimatedBudgetFormatted: string | null;
  budgetRemainingFormatted: string | null;
  isOverBudget: boolean;
  activeParticipants: number;
  invitedParticipants: number;
  leftParticipants: number;
  upcomingStop: WorkspaceStop | null;
  nextActivity: string;
  pendingSettlementCount: number;
  pendingSettlementTotalMinor: number;
  pendingSettlementTotalFormatted: string;
  totalRouteDistanceKm: number;
  totalRouteMinutes: number;
  totalTransportCostMinor: number;
  totalTransportCostFormatted: string;
  recentActivity: {
    id: string;
    kind: 'expense' | 'chat' | 'memory' | 'version';
    title: string;
    detail: string;
    timestamp: string;
  }[];
  health: TripHealthItem[];
}

export type ShareConfirmationStatus = 'unpaid' | 'marked_paid' | 'confirmed_received';

export interface WorkspaceExpenseShareConfirmation {
  debtorUserId: string;
  debtorName: string;
  recipientUserId: string;
  recipientName: string;
  amountMinor: number;
  amountFormatted: string;
  status: ShareConfirmationStatus;
  markedPaidAt: string | null;
  confirmedAt: string | null;
  note?: string | null;
}

export interface WorkspaceExpenseAudit {
  id: string;
  expenseId: string;
  action: 'created' | 'edited' | 'deleted' | 'share_marked_paid' | 'share_confirmed_received';
  actorUserId: string;
  actorName: string;
  summary: string;
  createdAt: string;
}

export interface WorkspaceNotification {
  id: string;
  kind: 'expense' | 'payment' | 'itinerary' | 'membership' | 'approval' | 'budget' | 'reminder';
  title: string;
  body: string;
  actorUserId: string;
  actorName: string;
  targetUserId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface WorkspaceSettlementPayment {
  id: string;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  amountMinor: number;
  amountFormatted: string;
  status: 'marked_paid' | 'confirmed_received' | 'rejected';
  note?: string | null;
  markedPaidAt: string;
  confirmedAt: string | null;
}

export interface WorkspaceActivityItem {
  id: string;
  kind: 'expense' | 'payment' | 'itinerary' | 'membership' | 'budget' | 'approval' | 'reminder';
  actorName: string;
  description: string;
  createdAt: string;
}

export interface WorkspaceUpcomingReminder {
  id: string;
  stopId: string | null;
  title: string;
  detail: string;
  whenIso: string | null;
}

export interface WorkspacePendingApproval {
  id: string;
  kind: 'expense_edit' | 'expense_delete' | 'stop_delete';
  targetId: string;
  title: string;
  summary: string;
  requestedByUserId: string;
  requestedByName: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

export interface WorkspaceLivePresence {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  currentTab: string;
  lastSeenAt: string;
}

export interface WorkspaceExpense {
  id: string;
  tripId: string;
  title: string;
  amountMinor: number;
  amountFormatted: string;
  category: ExpenseCategory;
  occurredAt: string;
  paidBy: string;
  paidByName: string;
  contributions?: Record<string, number> | null;
  formattedContributions?: { userId: string; displayName: string; amountMinor: number; formatted: string }[];
  splitMode: SplitMode;
  participantIds: string[];
  exactShares?: Record<string, number>;
  overrideUserIds: string[];
  description?: string | null;
  receiptUrl?: string | null;
  stopId?: string | null;
  stopName?: string | null;
  isRecurringOrFixed?: boolean;
  shareConfirmations: WorkspaceExpenseShareConfirmation[];
  isDone: boolean;
  version: number;
  updatedAt?: string | null;
  createdBy: string;
  shares: Record<string, number>;
  formattedShares: Record<
    string,
    { minor: number; formatted: string; displayName: string }
  >;
  excluded: {
    userId: string;
    displayName: string;
    reason: 'not_a_member' | 'joined_after_expense' | 'left_before_expense';
  }[];
}

export interface SettlementTransfer {
  fromUserId: string;
  toUserId: string;
  fromName: string;
  toName: string;
  amountMinor: number;
  formatted: string;
}

export interface CategoryBreakdownItem {
  category: ExpenseCategory;
  amountMinor: number;
  formatted: string;
  percentage: number;
}

export interface DayTrendItem {
  date: string;
  amountMinor: number;
  formatted: string;
}

export interface SuggestionItem {
  kind: 'food' | 'place' | 'travel_tip';
  title: string;
  detail: string;
}

export interface SavedStopSuggestion {
  id: string;
  stopId: string | null;
  stopName: string;
  source: 'ai' | 'curated';
  notice: string | null;
  items: SuggestionItem[];
  createdAt: string;
}

export interface MemberLocationItem {
  id: string;
  userId: string;
  displayName: string;
  latitude: number;
  longitude: number;
  statusNote: string;
  etaMinutes: number | null;
  targetStopId: string | null;
  updatedAt: string;
}

export interface TripMemoryItem {
  id: string;
  stopId: string | null;
  stopName: string;
  authorUserId: string;
  authorName: string;
  caption: string;
  imageUrl: string | null;
  reactions: Record<string, string[]>;
  createdAt: string;
}

export interface TripMessageItem {
  id: string;
  senderUserId: string;
  senderName: string;
  body: string;
  kind: 'chat' | 'system';
  createdAt: string;
}

export interface DayMemberBreakupItem {
  userId: string;
  displayName: string;
  paidMinor: number;
  consumedMinor: number;
  netMinor: number;
  paidFormatted: string;
  consumedFormatted: string;
  netFormatted: string;
}

export interface DayWiseBreakupItem {
  date: string;
  dayNumber: number;
  totalMinor: number;
  totalFormatted: string;
  expenseIds: string[];
  memberBreakup: DayMemberBreakupItem[];
  transfers: SettlementTransfer[];
}

export interface WorkspaceDTO {
  trip: {
    id: string;
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: string;
    status: TripStatus;
    joinCode?: string | null;
    coverImageUrl?: string | null;
    estimatedBudgetMinor?: number | null;
    requireAdminApproval?: boolean;
    version: number;
    createdAt: string;
  };
  isDemoTrip: boolean;
  aiConfigured?: boolean;
  allowDemoLogin?: boolean;
  decimals: number;
  currentUser: {
    userId: string;
    role: MemberRole;
    displayName: string;
  };
  userRooms: TripSummary[];
  members: WorkspaceMember[];
  stops: WorkspaceStop[];
  segments: WorkspaceRouteSegment[];
  scheduleConflicts: WorkspaceScheduleConflict[];
  itineraryVersions: WorkspaceItineraryVersion[];
  overview: TripOverviewDTO;
  expenses: WorkspaceExpense[];
  expenseAuditLogs: WorkspaceExpenseAudit[];
  notifications: WorkspaceNotification[];
  unreadNotificationCount: number;
  pendingApprovals: WorkspacePendingApproval[];
  settlementPayments: WorkspaceSettlementPayment[];
  activityFeed: WorkspaceActivityItem[];
  upcomingReminders: WorkspaceUpcomingReminder[];
  livePresence: WorkspaceLivePresence[];
  savedSuggestions: SavedStopSuggestion[];
  memberLocations: MemberLocationItem[];
  memories: TripMemoryItem[];
  messages: TripMessageItem[];
  collab: {
    polls: {
      id: string;
      question: string;
      category: 'Restaurant' | 'Hotel' | 'Activity';
      options: {
        id: string;
        label: string;
        subtitle: string;
        imageUrl: string;
        voterIds: string[];
      }[];
      createdByUserId: string;
      createdAt: string;
    }[];
    checklist: {
      id: string;
      text: string;
      assignee: string;
      done: boolean;
    }[];
    announcements: {
      id: string;
      authorName: string;
      text: string;
      createdAt: string;
    }[];
  };
  dayWiseBreakup: DayWiseBreakupItem[];
  settlement: {
    transfers: SettlementTransfer[];
  };
  analytics: {
    totalSpendMinor: number;
    totalSpendFormatted: string;
    averagePerMemberMinor: number;
    averagePerMemberFormatted: string;
    expenseCount: number;
    categoryBreakdown: CategoryBreakdownItem[];
    dayWiseTrend: DayTrendItem[];
  };
}

export interface SuggestionResponse {
  source: 'ai' | 'curated';
  items: SuggestionItem[];
  notice: string | null;
}
