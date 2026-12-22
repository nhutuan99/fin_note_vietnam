import { Env, TransactionData, WalletData, BudgetData, WidgetKeyData, WidgetSummary } from '../types'
import { errorResponse, jsonResponse } from '../utils/response'
import { hashPassword as sha256 } from '../utils/crypto'
import { getJSON, putJSON } from '../services/kv.service'
import { getGoldPrices } from '../services/gold-price.service'
import { valueGoldWallet } from './finance.controller'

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

/**
 * GET /api/widget/summary?date=YYYY-MM-DD, with `Authorization: Bearer fnw_…`.
 * Public route (no JWT). `date` is the phone's own calendar date, since transactions keep
 * the user's local date. Reads only, and returns totals only.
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

  const param = new URL(request.url).searchParams.get('date')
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
  const walletTotal = list.map((w) => valueGoldWallet(w, prices)).reduce((s, w) => s + w.balance, 0)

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

  const res = jsonResponse({ success: true, data })
  res.headers.set('Cache-Control', 'no-store')
  return res
}
