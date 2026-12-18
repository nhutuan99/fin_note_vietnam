import { Env, SavingsGoalData, TransactionData, WalletData } from '../types'
import { getJSON, putJSON } from './kv.service'
import { generateId } from '../utils/crypto'
import { sendPushToUser } from '../controllers/push.controller'

/**
 * Auto-Save: money moves from a wallet into a savings goal without the user having to
 * confirm anything — once a day per goal, plus the first deduction right after enabling.
 *
 * KV-cheap by design:
 * - Goals with auto-save on are indexed under `savings/autosave/{userId}` (written only
 *   when the enabled state changes), so the cron run is a single `list` of that prefix.
 * - Extraction writes happen only when something is actually due (max once per goal/day).
 * - The settle endpoint (FE calls it on open / right after enabling) is the primary path;
 *   the cron is the safety net for days the user never opens the app.
 */

export const SAVINGS_KEY = (userId: string) => `users/${userId}/savings`
const AUTOSAVE_PREFIX = 'savings/autosave/'
const autosaveIndexKey = (userId: string) => `${AUTOSAVE_PREFIX}${userId}`

const utcDay = (ms: number | string) =>
  (typeof ms === 'string' ? ms : new Date(ms).toISOString()).slice(0, 10)

/** A goal is due when auto-save is on, the amount is positive, it's not fully funded, and today hasn't run yet */
export function isAutoSaveDue(g: SavingsGoalData, nowMs: number): boolean {
  if (!g.autoSaveEnabled || !g.autoSaveAmount || g.autoSaveAmount <= 0) return false
  if (g.currentAmount >= g.targetAmount) return false
  return !g.autoSaveLastRunAt || g.autoSaveLastRunAt.slice(0, 10) !== utcDay(nowMs)
}

/** Keep `savings/autosave/{userId}` in sync with the user's goals (only writes when membership changes) */
export async function syncAutoSaveIndex(env: Env, userId: string, goals: SavingsGoalData[]): Promise<void> {
  const enabled = goals.some((g) => g.autoSaveEnabled && (g.autoSaveAmount || 0) > 0)
  const has = await env.SMART_NOTE_KV.get(autosaveIndexKey(userId))
  if (enabled && !has) await env.SMART_NOTE_KV.put(autosaveIndexKey(userId), '1')
  if (!enabled && has) await env.SMART_NOTE_KV.delete(autosaveIndexKey(userId))
}

/**
 * Extracts what is due for one user: wallet deduction + transaction + goal credit in one pass.
 * Skips goals whose wallet is gone, is gold, or lacks balance (retried the next day).
 * Returns the goals settled by this call. With `notify`, an in-app notification + push announce each extraction.
 */
export async function settleUserAutoSaves(
  env: Env,
  userId: string,
  nowMs: number,
  notify = false
): Promise<SavingsGoalData[]> {
  const savings = (await getJSON<SavingsGoalData[]>(env.SMART_NOTE_KV, SAVINGS_KEY(userId))) || []
  const due = savings.filter((g) => isAutoSaveDue(g, nowMs))
  if (!due.length) return []

  const [wallets, txs] = await Promise.all([
    getJSON<WalletData[]>(env.SMART_NOTE_KV, `users/${userId}/finance/wallets`).then((v) => v || []),
    getJSON<TransactionData[]>(env.SMART_NOTE_KV, `users/${userId}/finance/transactions`).then((v) => v || [])
  ])

  const money = wallets.filter((w) => w.kind !== 'gold' && !w.savingsGoalId)
  const settled: SavingsGoalData[] = []

  for (const g of due) {
    const amount = g.autoSaveAmount!
    // Configured source first (must still be a usable money wallet), otherwise fall back to the first cash wallet
    const w =
      (g.autoSaveWalletId && money.find((x) => x.id === g.autoSaveWalletId)) || money[0]
    if (!w || w.balance < amount) continue

    w.balance -= amount
    let goalWallet = wallets.find((x) => x.id === g.goalWalletId)
    // Not migrated yet (the Savings page was never opened): create the wallet now so
    // the deducted money always lands somewhere instead of vanishing.
    if (!goalWallet) {
      goalWallet = {
        id: generateId(),
        name: `Quỹ ${g.name}`,
        balance: g.currentAmount || 0,
        currency: 'VND',
        icon: g.icon || '🎯',
        color: g.color || '#10b981',
        order: wallets.length,
        savingsGoalId: g.id
      }
      wallets.push(goalWallet)
      g.goalWalletId = goalWallet.id
    }
    goalWallet.balance += amount
    txs.push({
      id: generateId(),
      type: 'expense',
      amount,
      category: 'saving',
      note: `Trích tiền tự động vào quỹ: ${g.name}`,
      walletId: w.id,
      source: 'manual',
      date: utcDay(nowMs),
      createdAt: new Date(nowMs).toISOString()
    })
    g.currentAmount += amount
    g.autoSaveLastRunAt = new Date(nowMs).toISOString()
    g.updatedAt = g.autoSaveLastRunAt
    settled.push(g)
  }

  if (!settled.length) return []

  await Promise.all([
    putJSON(env.SMART_NOTE_KV, SAVINGS_KEY(userId), savings),
    putJSON(env.SMART_NOTE_KV, `users/${userId}/finance/wallets`, wallets),
    putJSON(env.SMART_NOTE_KV, `users/${userId}/finance/transactions`, txs)
  ])

  if (notify) {
    for (const g of settled) {
      const amount = g.autoSaveAmount!
      const title = `Tiết kiệm tự động: ${g.name}`
      const body = `Đã trích ${new Intl.NumberFormat('vi-VN').format(amount)}đ từ ví vào quỹ ${g.name}.`
      // meta has no savingId on purpose — the bell must NOT offer the old "approve" button for an already-settled extraction
      try {
        const notifs =
          (await getJSON<{ id: string; type: string; title: string; body: string; read: boolean; createdAt: string; meta?: Record<string, unknown> }[]>(
            env.SMART_NOTE_KV,
            `users/${userId}/notifications`
          )) || []
        notifs.unshift({
          id: generateId(),
          type: 'system',
          title,
          body,
          read: false,
          createdAt: new Date(nowMs).toISOString(),
          meta: { amount }
        })
        await putJSON(env.SMART_NOTE_KV, `users/${userId}/notifications`, notifs)
      } catch (err) {
        console.error('[AutoSave] in-app notification failed:', err)
      }
      await sendPushToUser(userId, env, { title, body, tag: `autosave:${g.id}:${utcDay(nowMs)}`, url: '/savings' })
    }
  }

  return settled
}

/** Cron entry: settle every user indexed with an active auto-save goal */
export async function runAutoSaveCron(env: Env, scheduledTime: number): Promise<string> {
  const nowMs = Math.max(scheduledTime, Date.now())
  let cursor: string | undefined
  let settledCount = 0
  let users = 0
  do {
    const page: any = await env.SMART_NOTE_KV.list({ prefix: AUTOSAVE_PREFIX, cursor })
    for (const key of page.keys) {
      const userId = key.name.slice(AUTOSAVE_PREFIX.length)
      try {
        const done = await settleUserAutoSaves(env, userId, nowMs, true)
        settledCount += done.length
        if (done.length) users++
      } catch (err) {
        console.error(`[AutoSave] user ${userId} failed:`, err)
      }
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return `[AutoSave] ${users} user(s), ${settledCount} extraction(s)`
}