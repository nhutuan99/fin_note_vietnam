export interface Env {
  SMART_NOTE_KV: any // KVNamespace
  JWT_SECRET: string
  TELEGRAM_WEBHOOK_SECRET: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  RESEND_API_KEY: string
  VAPID_PUBLIC_KEY: string
  VAPID_PRIVATE_KEY: string
  AI: any // Cloudflare AI binding
  GEMINI_API_KEY?: string
  FRONTEND_URL: string
  API_URL: string
}

export interface UserData {
  id: string
  email: string
  name: string
  avatarUrl?: string
  passwordHash: string
  createdAt: string
  pinHash?: string
  hasCompletedOnboarding?: boolean
  disableLargeTransferConfirmation?: boolean
}

export interface PendingTransfer {
  id: string
  transactionId: string
  amount: number
  walletId: string
  walletName: string
  note: string
  date: string
  createdAt: string
  status: 'pending' | 'resolved'
}


export interface NoteData {
  id: string
  title: string
  content: string
  tags: string[]
  pinned: boolean
  isPublic?: boolean
  sharedWith?: string[]
  createdAt: string
  updatedAt: string
}

/** Lightweight note entry stored in `users/{userId}/notes/_index` and returned by the list endpoint. */
export interface NoteIndexItem {
  id: string
  title: string
  /** Plain-text preview (first ~160 chars) */
  excerpt: string
  /** Plain-text body (first ~2000 chars) for client-side full-text search */
  text: string
  wordCount: number
  hasImages: boolean
  tags: string[]
  pinned: boolean
  createdAt: string
  updatedAt: string
  /** Index item schema version */
  v: number
}

export interface TransactionData {
  id: string
  type: 'income' | 'expense'
  amount: number
  category: string
  note: string
  walletId: string
  source: 'manual' | 'telegram' | 'notification' | 'sms' | 'routine'
  date: string
  createdAt: string
}

export interface PendingNotification {
  id: string
  rawText: string
  appName: string
  status: 'pending' | 'resolved'
  createdAt: string
}

export interface WalletData {
  id: string
  name: string
  balance: number
  currency: string
  icon: string
  color: string
  order: number
  customLogoUrl?: string
  /** 'gold' wallets hold a quantity of gold; balance is derived from the live price */
  kind?: 'cash' | 'gold'
  gold?: GoldHolding
  /** Savings-goal wallet: mirrors a goal's currentAmount, cannot be edited/deleted directly */
  savingsGoalId?: string
}

export interface GoldHolding {
  /** Price-board product code (PNJ masp: 'SJC', 'N24K', '24K', '75' = 18K, ...) */
  type: string
  /** Quantity in chỉ (1 cây = 10 chỉ, 1 chỉ = 10 phân) */
  qtyChi: number
}

export interface GoldPriceItem {
  code: string
  name: string
  /** VND per chỉ the shop pays you */
  buy: number
  /** VND per chỉ the shop sells at (0 when not quoted) */
  sell: number
}

export interface GoldPrices {
  source: string
  updatedAt: string
  items: GoldPriceItem[]
  /** Served from the last good fetch because every source failed */
  stale?: boolean
}

export interface NotificationData {
  id: string
  type: 'bank_in' | 'bank_out' | 'system'
  title: string
  body: string
  read: boolean
  createdAt: string
  meta?: {
    amount?: number
    txType?: 'income' | 'expense'
    walletName?: string
    bankName?: string
    savingId?: string
  }
}

export interface PushSubscriptionRecord {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
  createdAt: string
}

/** One day of the weekly review schedule: which weekday and at what local time. */
export interface ReviewScheduleEntry {
  /** 0 = Sunday … 6 = Saturday */
  day: number
  /** Local "HH:MM" */
  time: string
}

/** Quick-add popup settings, synced across the user's devices (`users/{userId}/quick_add`). */
export interface QuickAddPrefs {
  /** Weekly review reminder on/off (pushes once a week) */
  enabled: boolean
  /** Last chosen tab: money in (income) or out (expense) */
  type: 'income' | 'expense'
  /** Last chosen wallet (money source) */
  walletId: string | null
  /** Last chosen category per tab */
  categories: { income: string; expense: string }
  /** Weekly review schedule: the days and their local times the reminder fires */
  reviewSchedule: ReviewScheduleEntry[]
  /** User's UTC offset in minutes (so the push fires at their local time) */
  tzOffset: number
  /** Local date (YYYY-MM-DD) the weekly reminder was last sent — dedupe guard */
  reviewLastSent: string
  updatedAt: string
}

export interface BudgetData {
  amount: number
  dismissed: boolean
  /** The month it is for (YYYY-MM). Records from before Dec 2026 have none */
  month?: string
  updatedAt: string
}

/** The user's read-only widget key (users/{id}/widget-key); the key itself is never stored */
export interface WidgetKeyData {
  hash: string
  last4: string
  createdAt: string
}

/** Present only once the user has replaced the SMS auto-sync link (users/{id}/sms-key) */
export interface SmsKeyData {
  salt: string
  replacedAt: string
}

export interface WidgetHoldings {
  value: number
  cost: number
  /** How much of the value uses the buy price, for want of a live price */
  estimated: 'none' | 'part' | 'all'
}

/** What GET /api/widget/summary returns: totals only, no transaction text */
export interface WidgetSummary {
  date: string
  today: { expense: number; count: number }
  month: { month: string; expense: number; budget: number | null; byCategory: { category: string; total: number }[] }
  week: { date: string; expense: number }[]
  wallets: { total: number; count: number }
  /** Only with `?assets=1`, and left out if it could not be read. A kind the user has none of is null */
  assets?: {
    /** Net worth as the app shows it: wallets + stocks + funds */
    total: number
    /** Wallets without the gold ones */
    cash: number
    gold: { value: number; qtyChi: number } | null
    stocks: WidgetHoldings | null
    funds: WidgetHoldings | null
  }
}

/** What GET /api/widget/home returns: the homepage in short, for the owner's own widget */
export interface WidgetHome {
  date: string
  /** Null if the stocks and funds could not be read */
  assets: WidgetSummary['assets'] | null
  wallets: { total: number; count: number }
  today: { expense: number; count: number }
  month: {
    income: number
    expense: number
    budget: number | null
    /** Spending of each day, from the 1st to `date` */
    days: number[]
    /** Spending of each day of the whole last month */
    prevDays: number[]
    top: { category: string; total: number } | null
  }
  /** The savings goal the homepage shows */
  goal: { name: string; icon: string; current: number; target: number } | null
  reminder: { title: string; eventDate: string } | null
  /** Large transfers waiting for an answer */
  pending: number
}

export interface SavingsGoalData {
  id: string
  name: string
  icon: string
  color: string
  targetAmount: number
  currentAmount: number
  deadline?: string
  autoSaveEnabled?: boolean
  autoSaveAmount?: number
  autoSaveWalletId?: string
  /** UTC instant of the last automatic daily extraction (cron + first-deduction set it) */
  autoSaveLastRunAt?: string
  /** Dedicated wallet that holds this goal's money (visible in the wallet list) */
  goalWalletId?: string
  createdAt: string
  updatedAt: string
}

export interface StockAlert {
  id: string
  symbol: string
  targetPrice: number
  direction: 'above' | 'below' // above = sell target, below = buy target
  label: string
  triggered: boolean
  notifiedAt?: string
  createdAt: string
}

export interface StockData {
  id: string
  symbol: string
  buyPrice: number
  quantity: number
  targetProfit?: number
  stopLoss?: number
  alerts?: StockAlert[]
  createdAt: string
  updatedAt: string
}

export interface ContactFeedback {
  id: string
  userId: string
  userName: string
  userEmail: string
  subject: string
  message: string
  createdAt: string
}

export interface ReminderData {
  id: string
  title: string
  description: string
  /** An optional URL relevant to the reminder (e.g. Jira link) */
  url?: string
  /** The target event datetime (ISO string) */
  eventDate: string
  /** Pre-calculated reminder fire times (ISO strings) */
  remindAt: string[]
  /** User-selected offsets: '15m','30m','1h','2h','3h','1d','2d','3d','1w' */
  offsets: string[]
  /** User-defined custom reminder datetime (ISO string, optional) */
  customRemindAt?: string
  /** Repeat interval: 'none','daily','weekly','monthly', or custom minutes number */
  repeatInterval?: string
  /** Which remindAt entries have been notified (ISO strings) */
  notifiedAt: string[]
  /** Whether user has acknowledged/seen the reminder */
  acknowledged: boolean
  /** Whether the auto last-chance noti (1h before deadline) has been sent */
  lastChanceSent: boolean
  /** Source feature that created this reminder */
  sourceType: 'note' | 'manual' | 'debt' | 'recurring'
  sourceId?: string
  status: 'active' | 'completed' | 'expired'
  createdAt: string
  updatedAt: string
}

// ── OTP Hub ──

export interface OtpCodeData {
  id: string
  /** Service identifier: 'netflix', 'spotify', 'youtube', 'custom' */
  service: string
  /** Display name for the service */
  serviceName: string
  /** The OTP code string */
  code: string
  /** When this OTP expires (ISO string) */
  expiresAt: string
  createdAt: string
}

export interface OtpHubSettings {
  /** Default expiry time in minutes */
  defaultExpiryMinutes: number
  passwordEnabled?: boolean
  password?: string
  updatedAt: string
}

export interface OtpHubSubscriber {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
  createdAt: string
}


// ── Routines: recurring money in/out, recorded automatically at their time and announced by push ──

export type RoutineRepeat =
  | { kind: 'daily' }
  /** 0 = Sunday … 6 = Saturday (Mon–Fri = [1,2,3,4,5]) */
  | { kind: 'weekdays'; days: number[] }
  /** Day of month; clamped to the month's last day (31 → 30/28) */
  | { kind: 'monthly'; day: number }

export interface RoutineData {
  id: string
  name: string
  type: 'income' | 'expense'
  amount: number
  category: string
  walletId: string
  note: string
  repeat: RoutineRepeat
  /** Local reminder time "HH:MM", 15-minute steps */
  time: string
  /** Minutes east of UTC when the routine was saved (Vietnam = 420) */
  tzOffset: number
  /**
   * 'record': recorded at its time, the push says so (tap to edit / undo).
   * 'skip': remind only — the push asks the user to record it; unanswered by day's end → missed.
   * (Name kept from when recording waited for the end of the day.)
   */
  onMissed: 'record' | 'skip'
  enabled: boolean
  /** No occurrences before this local date (YYYY-MM-DD) */
  pausedUntil?: string
  /** Created / last re-enabled: nothing is due before this moment (no back-filling) */
  activeFrom: string
  createdAt: string
  updatedAt: string
}

export type RoutineOccurrenceStatus = 'pending' | 'confirmed' | 'skipped' | 'auto' | 'missed'

export interface RoutineOccurrence {
  /** `${routineId}:${date}` — deterministic, so a repeated cron run can't create duplicates */
  id: string
  routineId: string
  /** Local date the occurrence belongs to (YYYY-MM-DD); also the transaction date */
  date: string
  status: RoutineOccurrenceStatus
  /** Planned amount (the routine's at the time); the recorded one once confirmed */
  amount: number
  /** Transaction recorded for it (confirmed / auto) */
  txId?: string
  /** End of the local day: after this an unanswered (remind-only) occurrence is marked missed */
  deadline: string
  createdAt: string
  resolvedAt?: string
}

export interface RoutineOccurrenceDoc {
  /** Last local date materialised per routine */
  cursor: Record<string, string>
  items: RoutineOccurrence[]
}
