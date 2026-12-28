import {
  Env,
  TransactionData,
  UserData,
  WalletData,
  BudgetData,
  PendingTransfer,
  ReminderData,
  SavingsGoalData,
  WidgetHoldings,
  WidgetHome,
  WidgetKeyData,
  WidgetSummary
} from '../types'
import { errorResponse, jsonResponse } from '../utils/response'
import { hashPassword as sha256 } from '../utils/crypto'
import { getJSON, putJSON } from '../services/kv.service'
import { getGoldPrices } from '../services/gold-price.service'
import { SAVINGS_KEY } from '../services/auto-save.service'
import { valueGoldWallet } from './finance.controller'
import { ADMIN_EMAIL } from './otp-hub.controller'
import { fetchFundNav, fetchStockPrice } from './proxy.controller'
import { upcomingReminders } from './reminder.controller'

// ====== Home Screen widget (Scriptable) ======
// A widget on the phone cannot hold the app's login, so the user makes a read-only key in
// Settings. Only its SHA-256 is kept: `widget-keys/{hash}` → user, and the user's own record.

const KEY_FORMAT = /^fnw_[0-9a-f]{64}$/
const USER_KEY = (userId: string) => `users/${userId}/widget-key`
const INDEX_KEY = (hash: string) => `widget-keys/${hash}`

export async function handleGetWidgetKey(userId: string, env: Env): Promise<Response> {
  const [data, home] = await Promise.all([
    getJSON<WidgetKeyData>(env.SMART_NOTE_KV, USER_KEY(userId)),
    isOwner(userId, env)
  ])
  return jsonResponse({
    success: true,
    // `home`: this account may use the widget of GET /api/widget/home
    data: data ? { hasKey: true, last4: data.last4, createdAt: data.createdAt, home } : { hasKey: false, home }
  })
}

/** Makes a new key and retires the old one. The key is returned once, here only. */
export async function handleCreateWidgetKey(userId: string, env: Env): Promise<Response> {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const key = 'fnw_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const hash = await sha256(key)
  const old = await getJSON<WidgetKeyData>(env.SMART_NOTE_KV, USER_KEY(userId))
  const record: WidgetKeyData = { hash, last4: key.slice(-4), createdAt: new Date().toISOString() }

  // New entries first: if a write fails, the old key keeps working
  await putJSON(env.SMART_NOTE_KV, INDEX_KEY(hash), { userId, createdAt: record.createdAt })
  await putJSON(env.SMART_NOTE_KV, USER_KEY(userId), record)
  if (old?.hash) await env.SMART_NOTE_KV.delete(INDEX_KEY(old.hash))

  return jsonResponse({ success: true, data: { key, last4: record.last4, createdAt: record.createdAt } })
}

export async function handleDeleteWidgetKey(userId: string, env: Env): Promise<Response> {
  await deleteWidgetKey(userId, env)
  return jsonResponse({ success: true, data: { hasKey: false } })
}

/** Also used when the account is deleted */
export async function deleteWidgetKey(userId: string, env: Env): Promise<void> {
  const old = await getJSON<WidgetKeyData>(env.SMART_NOTE_KV, USER_KEY(userId))
  if (old?.hash) await env.SMART_NOTE_KV.delete(INDEX_KEY(old.hash))
  await env.SMART_NOTE_KV.delete(USER_KEY(userId))
}

const pad = (n: number) => String(n).padStart(2, '0')
const dayString = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

type Position = { kind: 'stock' | 'fund'; symbol: string; units: number; cost: number }

/** The phone waits 10 s, so slow price sources must not cost it the whole summary */
const PRICE_TIMEOUT_MS = 4000
/** A price can take 3 subrequests, and a request on the free plan has 50 */
const MAX_PRICED_SYMBOLS = 12

/** Stored positions, without rows that would break a sum. `unit` turns a price into VND. */
function cleanPositions(rows: unknown, kind: Position['kind'], unit: number): Position[] {
  if (!Array.isArray(rows)) return []
  return rows.flatMap((r) => {
    const symbol = String(r?.symbol ?? '').trim().toUpperCase()
    const units = Number(r?.quantity) * unit
    const cost = Number(r?.buyPrice) * units
    return symbol && Number.isFinite(cost) ? [{ kind, symbol, units, cost }] : []
  })
}

/**
 * The user's stocks and funds, valued as usePortfolioSummary does in the app: at the live price,
 * or the buy price when there is none. Null if they cannot be read: the rest still answers.
 */
async function readHoldings(userId: string, env: Env) {
  try {
    const [stockRows, fundRows] = await Promise.all([
      getJSON<unknown>(env.SMART_NOTE_KV, `users/${userId}/stocks`),
      getJSON<unknown>(env.SMART_NOTE_KV, `users/${userId}/funds`)
    ])
    // Stock prices are in thousand VND, fund NAVs in VND
    const stocks = cleanPositions(stockRows, 'stock', 1000)
    const funds = cleanPositions(fundRows, 'fund', 1)

    const id = (p: Position) => `${p.kind}:${p.symbol}`
    const bySymbol = new Map<string, { p: Position; cost: number }>()
    for (const p of [...stocks, ...funds]) {
      bySymbol.set(id(p), { p, cost: (bySymbol.get(id(p))?.cost ?? 0) + p.cost })
    }
    const largest = [...bySymbol.values()].sort((a, b) => b.cost - a.cost).slice(0, MAX_PRICED_SYMBOLS)

    const prices = new Map<string, number>()
    const signal = AbortSignal.timeout(PRICE_TIMEOUT_MS)
    await Promise.all(
      largest.map(async ({ p }) => {
        const r =
          p.kind === 'stock'
            ? await fetchStockPrice(p.symbol, false, signal)
            : await fetchFundNav(p.symbol, false, signal)
        if ('error' in r) return
        const price = Number('price' in r ? r.price : r.nav)
        if (price > 0) prices.set(id(p), price)
      })
    )

    const total = (list: Position[]): WidgetHoldings | null => {
      if (!list.length) return null
      const live = list.filter((p) => prices.has(id(p))).length
      return {
        value: list.reduce((s, p) => s + (prices.has(id(p)) ? prices.get(id(p))! * p.units : p.cost), 0),
        cost: list.reduce((s, p) => s + p.cost, 0),
        estimated: live === list.length ? 'none' : live ? 'part' : 'all'
      }
    }
    return { stocks: total(stocks), funds: total(funds) }
  } catch {
    return null
  }
}

/** The app's owner. The stored email is compared as it is: that spelling belongs to 1 account only */
async function isOwner(userId: string, env: Env): Promise<boolean> {
  const user = await getJSON<UserData>(env.SMART_NOTE_KV, `users/${userId}/profile`)
  return user?.email === ADMIN_EMAIL
}

/** The user whose widget key the request holds, or null */
async function widgetUser(request: Request, env: Env): Promise<string | null> {
  const auth = request.headers.get('Authorization') || ''
  const key = auth.startsWith('Bearer ') ? auth.substring(7).trim() : ''
  // A malformed key costs no KV read
  if (!KEY_FORMAT.test(key)) return null

  const hash = await sha256(key)
  const entry = await getJSON<{ userId: string }>(env.SMART_NOTE_KV, INDEX_KEY(hash))
  if (!entry?.userId) return null
  const own = await getJSON<WidgetKeyData>(env.SMART_NOTE_KV, USER_KEY(entry.userId))
  // An index entry left over from a rotated key does not count
  return own?.hash === hash ? entry.userId : null
}

/** The phone's own calendar date (`?date=`), or the server's. Null: not a date */
function requestedDay(query: URLSearchParams): Date | null {
  const param = query.get('date')
  if (!param) return new Date()
  const [y, m, d] = param.split('-').map(Number)
  const day = new Date(Date.UTC(y, m - 1, d))
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(param) && !isNaN(day.getTime()) && dayString(day) === param
  return valid ? day : null
}

/** Internal transfers move money between wallets: they are neither income nor spending */
const ofType = (txs: TransactionData[] | null, type: TransactionData['type']) =>
  (txs || []).filter((t) => t.type === type && t.category !== 'transfer')
const total = (list: TransactionData[]) => list.reduce((s, t) => s + t.amount, 0)

/** Largest first */
function byCategory(list: TransactionData[]) {
  const sums: Record<string, number> = {}
  for (const t of list) sums[t.category] = (sums[t.category] || 0) + t.amount
  return Object.entries(sums)
    .map(([category, sum]) => ({ category, total: sum }))
    .sort((a, b) => b.total - a.total)
}

/** A budget the user dismissed, or set for another month, is not shown on the widget either */
const budgetFor = (budget: BudgetData | null, month: string) =>
  budget && !budget.dismissed && budget.amount > 0 && (!budget.month || budget.month === month)
    ? budget.amount
    : null

/** Gold wallets at today's price, as the app shows them; at their last value after `timeout` ms */
async function valueWallets(wallets: WalletData[] | null, env: Env, timeout?: number) {
  const list = wallets || []
  const late = timeout ? [new Promise<null>((done) => setTimeout(() => done(null), timeout))] : []
  const prices = list.some((w) => w.kind === 'gold') ? await Promise.race([getGoldPrices(env), ...late]) : null
  const valued = list.map((w) => valueGoldWallet(w, prices))
  return { valued, total: valued.reduce((s, w) => s + w.balance, 0) }
}

function netWorth(
  wallets: Awaited<ReturnType<typeof valueWallets>>,
  holdings: NonNullable<Awaited<ReturnType<typeof readHoldings>>>
): NonNullable<WidgetSummary['assets']> {
  const goldWallets = wallets.valued.filter((w) => w.kind === 'gold')
  const goldValue = goldWallets.reduce((s, w) => s + w.balance, 0)
  return {
    total: wallets.total + (holdings.stocks?.value ?? 0) + (holdings.funds?.value ?? 0),
    cash: wallets.total - goldValue,
    gold: goldWallets.length
      ? { value: goldValue, qtyChi: goldWallets.reduce((s, w) => s + (w.gold?.qtyChi ?? 0), 0) }
      : null,
    ...holdings
  }
}

/**
 * GET /api/widget/summary?date=YYYY-MM-DD&assets=1, with `Authorization: Bearer fnw_…`.
 * Public route (no JWT). `date` is the phone's own calendar date, since transactions keep
 * the user's local date. `assets=1` adds the net worth, gold, stocks and funds (2 more KV reads
 * and the market prices). Reads only, and returns totals only.
 */
export async function handleWidgetSummary(request: Request, env: Env): Promise<Response> {
  const userId = await widgetUser(request, env)
  if (!userId) return errorResponse('Invalid widget key', 401)

  const query = new URL(request.url).searchParams
  const day = requestedDay(query)
  if (!day) return errorResponse('Invalid date', 400)
  const date = dayString(day)
  const month = date.substring(0, 7)
  // Started now, so that it runs beside the reads and the gold price below
  const holdingsReady = query.get('assets') === '1' ? readHoldings(userId, env) : null

  const [txs, budget, walletRows] = await Promise.all([
    getJSON<TransactionData[]>(env.SMART_NOTE_KV, `users/${userId}/finance/transactions`),
    getJSON<BudgetData>(env.SMART_NOTE_KV, `users/${userId}/finance/budget`),
    getJSON<WalletData[]>(env.SMART_NOTE_KV, `users/${userId}/finance/wallets`)
  ])

  const spent = ofType(txs, 'expense')
  const todayList = spent.filter((t) => t.date === date)
  const monthList = spent.filter((t) => t.date.startsWith(month))

  const week = Array.from({ length: 7 }, (_, i) => {
    const d = dayString(new Date(day.getTime() - (6 - i) * 86400000))
    return { date: d, expense: total(spent.filter((t) => t.date === d)) }
  })
  const wallets = await valueWallets(walletRows, env)

  const data: WidgetSummary = {
    date,
    today: { expense: total(todayList), count: todayList.length },
    month: {
      month,
      expense: total(monthList),
      budget: budgetFor(budget, month),
      byCategory: byCategory(monthList)
    },
    week,
    wallets: { total: wallets.total, count: wallets.valued.length }
  }

  const holdings = await holdingsReady
  if (holdings) data.assets = netWorth(wallets, holdings)

  const res = jsonResponse({ success: true, data })
  res.headers.set('Cache-Control', 'no-store')
  return res
}

/**
 * GET /api/widget/home?date=YYYY-MM-DD, with `Authorization: Bearer fnw_…`: the homepage in short,
 * for the widget of the app's owner. Any other account gets 403. Reads only.
 */
export async function handleWidgetHome(request: Request, env: Env): Promise<Response> {
  const userId = await widgetUser(request, env)
  if (!userId) return errorResponse('Invalid widget key', 401)
  const day = requestedDay(new URL(request.url).searchParams)
  if (!day) return errorResponse('Invalid date', 400)
  if (!(await isOwner(userId, env))) return errorResponse('Forbidden', 403)

  const date = dayString(day)
  const month = date.substring(0, 7)
  const holdingsReady = readHoldings(userId, env)
  // These only add a line to the widget: one that cannot be read must not cost it the rest
  const extra = <T>(key: string) =>
    getJSON<T[]>(env.SMART_NOTE_KV, key)
      .then((v) => (Array.isArray(v) ? v.filter(Boolean) : []))
      .catch(() => [] as T[])

  const [txs, budget, walletRows, goals, reminders, transfers] = await Promise.all([
    getJSON<TransactionData[]>(env.SMART_NOTE_KV, `users/${userId}/finance/transactions`),
    getJSON<BudgetData>(env.SMART_NOTE_KV, `users/${userId}/finance/budget`),
    getJSON<WalletData[]>(env.SMART_NOTE_KV, `users/${userId}/finance/wallets`),
    extra<SavingsGoalData>(SAVINGS_KEY(userId)),
    extra<ReminderData>(`users/${userId}/reminders`),
    extra<PendingTransfer>(`users/${userId}/finance/pending_transfers`)
  ])

  const spent = ofType(txs, 'expense')
  const todayList = spent.filter((t) => t.date === date)
  const monthList = spent.filter((t) => t.date.startsWith(month))
  // Spending per day of a month, up to its day number `days`
  const perDay = (prefix: string, days: number) => {
    const sums: number[] = Array(days).fill(0)
    for (const t of spent) {
      const i = Number(t.date.substring(8, 10)) - 1
      if (t.date.startsWith(prefix) && i in sums) sums[i] += t.amount
    }
    return sums
  }
  const lastOfPrev = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 0))

  const [wallets, holdings] = await Promise.all([valueWallets(walletRows, env, PRICE_TIMEOUT_MS), holdingsReady])
  // The goal of HomeSavingsWidget.vue: one still to reach, first one that saves by itself
  const open = goals.filter((g) => g.currentAmount < g.targetAmount)
  const goal = open.find((g) => g.autoSaveEnabled) ?? open[0]
  const [next] = upcomingReminders(reminders, Date.now())

  const data: WidgetHome = {
    date,
    assets: holdings ? netWorth(wallets, holdings) : null,
    wallets: { total: wallets.total, count: wallets.valued.length },
    today: { expense: total(todayList), count: todayList.length },
    month: {
      income: total(ofType(txs, 'income').filter((t) => t.date.startsWith(month))),
      expense: total(monthList),
      budget: budgetFor(budget, month),
      days: perDay(month, day.getUTCDate()),
      prevDays: perDay(dayString(lastOfPrev).substring(0, 7), lastOfPrev.getUTCDate()),
      top: byCategory(monthList)[0] ?? null
    },
    goal: goal
      ? { name: goal.name, icon: goal.icon, current: goal.currentAmount, target: goal.targetAmount }
      : null,
    reminder: next ? { title: next.title, eventDate: new Date(next.at).toISOString() } : null,
    pending: transfers.filter((p) => p.status === 'pending').length
  }
  const res = jsonResponse({ success: true, data })
  res.headers.set('Cache-Control', 'no-store')
  return res
}
