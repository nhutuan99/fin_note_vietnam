import {
  Env,
  TransactionData,
  WalletData,
  BudgetData,
  WidgetHoldings,
  WidgetKeyData,
  WidgetSummary
} from '../types'
import { errorResponse, jsonResponse } from '../utils/response'
import { hashPassword as sha256 } from '../utils/crypto'
import { getJSON, putJSON } from '../services/kv.service'
import { getGoldPrices } from '../services/gold-price.service'
import { valueGoldWallet } from './finance.controller'
import { fetchFundNav, fetchStockPrice } from './proxy.controller'

// ====== Home Screen widget (Scriptable) ======
// A widget on the phone cannot hold the app's login, so the user makes a read-only key in
// Settings. Only its SHA-256 is kept: `widget-keys/{hash}` → user, and the user's own record.

const KEY_FORMAT = /^fnw_[0-9a-f]{64}$/
const USER_KEY = (userId: string) => `users/${userId}/widget-key`
const INDEX_KEY = (hash: string) => `widget-keys/${hash}`

export async function handleGetWidgetKey(userId: string, env: Env): Promise<Response> {
  const data = await getJSON<WidgetKeyData>(env.SMART_NOTE_KV, USER_KEY(userId))
  return jsonResponse({
    success: true,
    data: data ? { hasKey: true, last4: data.last4, createdAt: data.createdAt } : { hasKey: false }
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

/**
 * GET /api/widget/summary?date=YYYY-MM-DD&assets=1, with `Authorization: Bearer fnw_…`.
 * Public route (no JWT). `date` is the phone's own calendar date, since transactions keep
 * the user's local date. `assets=1` adds the net worth, gold, stocks and funds (2 more KV reads
 * and the market prices). Reads only, and returns totals only.
 */
export async function handleWidgetSummary(request: Request, env: Env): Promise<Response> {
  const auth = request.headers.get('Authorization') || ''
  const key = auth.startsWith('Bearer ') ? auth.substring(7).trim() : ''
  // A malformed key costs no KV read
  if (!KEY_FORMAT.test(key)) return errorResponse('Invalid widget key', 401)

  const hash = await sha256(key)
  const entry = await getJSON<{ userId: string }>(env.SMART_NOTE_KV, INDEX_KEY(hash))
  if (!entry?.userId) return errorResponse('Invalid widget key', 401)
  const userId = entry.userId
  const own = await getJSON<WidgetKeyData>(env.SMART_NOTE_KV, USER_KEY(userId))
  // An index entry left over from a rotated key does not count
  if (own?.hash !== hash) return errorResponse('Invalid widget key', 401)

  const query = new URL(request.url).searchParams
  const param = query.get('date')
  let day = new Date()
  if (param) {
    const [y, m, d] = param.split('-').map(Number)
    day = new Date(Date.UTC(y, m - 1, d))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(param) || isNaN(day.getTime()) || dayString(day) !== param) {
      return errorResponse('Invalid date', 400)
    }
  }
  const date = dayString(day)
  const month = date.substring(0, 7)
  // Started now, so that it runs beside the reads and the gold price below
  const holdingsReady = query.get('assets') === '1' ? readHoldings(userId, env) : null

  const [txs, budget, wallets] = await Promise.all([
    getJSON<TransactionData[]>(env.SMART_NOTE_KV, `users/${userId}/finance/transactions`),
    getJSON<BudgetData>(env.SMART_NOTE_KV, `users/${userId}/finance/budget`),
    getJSON<WalletData[]>(env.SMART_NOTE_KV, `users/${userId}/finance/wallets`)
  ])

  // Internal transfers move money between wallets: they are not spending
  const spent = (txs || []).filter((t) => t.type === 'expense' && t.category !== 'transfer')
  const total = (list: TransactionData[]) => list.reduce((s, t) => s + t.amount, 0)

  const todayList = spent.filter((t) => t.date === date)
  const monthList = spent.filter((t) => t.date.startsWith(month))
  const byCat: Record<string, number> = {}
  for (const t of monthList) byCat[t.category] = (byCat[t.category] || 0) + t.amount

  const week = Array.from({ length: 7 }, (_, i) => {
    const d = dayString(new Date(day.getTime() - (6 - i) * 86400000))
    return { date: d, expense: total(spent.filter((t) => t.date === d)) }
  })

  // Gold wallets at today's price, as the app shows them
  const list = wallets || []
  const prices = list.some((w) => w.kind === 'gold') ? await getGoldPrices(env) : null
  const valued = list.map((w) => valueGoldWallet(w, prices))
  const walletTotal = valued.reduce((s, w) => s + w.balance, 0)

  const data: WidgetSummary = {
    date,
    today: { expense: total(todayList), count: todayList.length },
    month: {
      month,
      expense: total(monthList),
      // A budget the user dismissed in the app is not shown on the widget either
      budget: budget && !budget.dismissed && budget.amount > 0 ? budget.amount : null,
      byCategory: Object.entries(byCat)
        .map(([category, sum]) => ({ category, total: sum }))
        .sort((a, b) => b.total - a.total)
    },
    week,
    wallets: { total: walletTotal, count: list.length }
  }

  const holdings = await holdingsReady
  if (holdings) {
    const goldWallets = valued.filter((w) => w.kind === 'gold')
    const goldValue = goldWallets.reduce((s, w) => s + w.balance, 0)
    data.assets = {
      total: walletTotal + (holdings.stocks?.value ?? 0) + (holdings.funds?.value ?? 0),
      cash: walletTotal - goldValue,
      gold: goldWallets.length
        ? { value: goldValue, qtyChi: goldWallets.reduce((s, w) => s + (w.gold?.qtyChi ?? 0), 0) }
        : null,
      ...holdings
    }
  }

  const res = jsonResponse({ success: true, data })
  res.headers.set('Cache-Control', 'no-store')
  return res
}
