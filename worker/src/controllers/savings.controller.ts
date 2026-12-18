import { Env, SavingsGoalData, WalletData, TransactionData } from '../types'
import { errorResponse, jsonResponse } from '../utils/response'
import { generateId } from '../utils/crypto'
import { getJSON, putJSON } from '../services/kv.service'
import { SAVINGS_KEY, syncAutoSaveIndex, settleUserAutoSaves } from '../services/auto-save.service'

const WALLETS_KEY = (userId: string) => `users/${userId}/finance/wallets`
const TXS_KEY = (userId: string) => `users/${userId}/finance/transactions`

/**
 * Every savings goal owns a real wallet (`goalWalletId` ↔ `wallet.savingsGoalId`).
 * Deposits move money from the source wallet INTO the goal wallet, withdrawals the
 * other way — so the user's total balance stays intact while saving; the money just
 * lives in a dedicated account. `currentAmount` mirrors the goal wallet's balance.
 */
async function getWallets(userId: string, env: Env): Promise<WalletData[]> {
  return (await getJSON<WalletData[]>(env.SMART_NOTE_KV, WALLETS_KEY(userId))) || []
}

/** Creates the goal's wallet (empty) and links it to the goal; returns both saved. */
async function createGoalWallet(userId: string, env: Env, goal: SavingsGoalData): Promise<WalletData> {
  const wallets = await getWallets(userId, env)
  const wallet: WalletData = {
    id: generateId(),
    name: `Quỹ ${goal.name}`,
    balance: 0,
    currency: 'VND',
    icon: goal.icon || '🎯',
    color: goal.color || '#10b981',
    order: wallets.length,
    savingsGoalId: goal.id
  }
  wallets.push(wallet)
  goal.goalWalletId = wallet.id
  await putJSON(env.SMART_NOTE_KV, WALLETS_KEY(userId), wallets)
  return wallet
}

/** Back-fills wallets for goals created before this feature (idempotent per goal). */
export async function ensureGoalWallets(userId: string, env: Env): Promise<void> {
  const savings = (await getJSON<SavingsGoalData[]>(env.SMART_NOTE_KV, SAVINGS_KEY(userId))) || []
  const missing = savings.filter((g) => !g.goalWalletId)
  if (!missing.length) return
  const wallets = await getWallets(userId, env)
  for (const g of missing) {
    const wallet: WalletData = {
      id: generateId(),
      name: `Quỹ ${g.name}`,
      balance: g.currentAmount || 0,
      currency: 'VND',
      icon: g.icon || '🎯',
      color: g.color || '#10b981',
      order: wallets.length,
      savingsGoalId: g.id
    }
    wallets.push(wallet)
    g.goalWalletId = wallet.id
  }
  await putJSON(env.SMART_NOTE_KV, WALLETS_KEY(userId), wallets)
  await putJSON(env.SMART_NOTE_KV, SAVINGS_KEY(userId), savings)
}

export async function handleListSavings(userId: string, env: Env): Promise<Response> {
  // Lazy migration: old goals get their dedicated wallet the first time the list is read
  await ensureGoalWallets(userId, env)
  const savings = (await getJSON<SavingsGoalData[]>(env.SMART_NOTE_KV, SAVINGS_KEY(userId))) || []
  return jsonResponse({ success: true, data: savings })
}

export async function handleCreateSaving(userId: string, request: Request, env: Env): Promise<Response> {
  const body = (await request.json()) as any
  const savings = (await getJSON<SavingsGoalData[]>(env.SMART_NOTE_KV, SAVINGS_KEY(userId))) || []

  const saving: SavingsGoalData = {
    id: generateId(),
    name: body.name,
    icon: body.icon || '🎯',
    color: body.color || '#10b981',
    targetAmount: body.targetAmount || 0,
    currentAmount: 0,
    deadline: body.deadline,
    autoSaveEnabled: !!body.autoSaveEnabled,
    autoSaveAmount: body.autoSaveAmount,
    autoSaveWalletId: body.autoSaveWalletId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }

  await createGoalWallet(userId, env, saving)
  savings.push(saving)
  await putJSON(env.SMART_NOTE_KV, SAVINGS_KEY(userId), savings)
  await syncAutoSaveIndex(env, userId, savings)
  return jsonResponse({ success: true, data: saving }, 201)
}

export async function handleUpdateSaving(userId: string, id: string, request: Request, env: Env): Promise<Response> {
  const savings = (await getJSON<SavingsGoalData[]>(env.SMART_NOTE_KV, SAVINGS_KEY(userId))) || []
  const idx = savings.findIndex(s => s.id === id)
  if (idx === -1) return errorResponse('Saving goal not found', 404)

  const body = (await request.json()) as any
  if (body.name !== undefined) savings[idx].name = body.name
  if (body.icon !== undefined) savings[idx].icon = body.icon
  if (body.color !== undefined) savings[idx].color = body.color
  if (body.targetAmount !== undefined) savings[idx].targetAmount = body.targetAmount
  if (body.deadline !== undefined) savings[idx].deadline = body.deadline

  if (body.autoSaveEnabled !== undefined && body.autoSaveEnabled !== savings[idx].autoSaveEnabled) {
    savings[idx].autoSaveEnabled = !!body.autoSaveEnabled
    // No stamp here: a goal that has never run (no autoSaveLastRunAt) is due immediately,
    // so the settle endpoint (called by the FE right after this) takes the first deduction.
    // The daily cron is the safety net if the FE call never happens.
  }

  if (body.autoSaveAmount !== undefined) savings[idx].autoSaveAmount = body.autoSaveAmount
  if (body.autoSaveWalletId !== undefined) savings[idx].autoSaveWalletId = body.autoSaveWalletId

  savings[idx].updatedAt = new Date().toISOString()
  await putJSON(env.SMART_NOTE_KV, SAVINGS_KEY(userId), savings)
  await syncAutoSaveIndex(env, userId, savings)

  // Keep the goal wallet's label in sync (icon/name/color)
  if (body.name !== undefined || body.icon !== undefined || body.color !== undefined) {
    const wallets = await getWallets(userId, env)
    const w = wallets.find((x) => x.id === savings[idx].goalWalletId)
    if (w) {
      if (body.name !== undefined) w.name = `Quỹ ${savings[idx].name}`
      if (body.icon !== undefined) w.icon = savings[idx].icon
      if (body.color !== undefined) w.color = savings[idx].color
      await putJSON(env.SMART_NOTE_KV, WALLETS_KEY(userId), wallets)
    }
  }

  return jsonResponse({ success: true, data: savings[idx] })
}

export async function handleDeleteSaving(userId: string, id: string, env: Env): Promise<Response> {
  const savings = (await getJSON<SavingsGoalData[]>(env.SMART_NOTE_KV, SAVINGS_KEY(userId))) || []
  const goal = savings.find(s => s.id === id)
  const filtered = savings.filter(s => s.id !== id)
  await putJSON(env.SMART_NOTE_KV, SAVINGS_KEY(userId), filtered)
  await syncAutoSaveIndex(env, userId, filtered)

  // The goal's wallet disappears with it; its remaining balance is returned to the first
  // money wallet so deleting a goal never destroys money.
  if (goal?.goalWalletId) {
    const wallets = await getWallets(userId, env)
    const wIdx = wallets.findIndex(w => w.id === goal.goalWalletId)
    if (wIdx !== -1) {
      const balance = wallets[wIdx].balance
      wallets.splice(wIdx, 1)
      if (balance > 0) {
        const target = wallets.find(w => w.kind !== 'gold' && !w.savingsGoalId)
        if (target) {
          target.balance += balance
          const txs = (await getJSON<TransactionData[]>(env.SMART_NOTE_KV, TXS_KEY(userId))) || []
          txs.push({
            id: generateId(),
            type: 'income',
            amount: balance,
            category: 'saving_withdraw',
            note: `Hoàn quỹ đã xóa: ${goal.name}`,
            walletId: target.id,
            source: 'manual',
            date: new Date().toISOString().substring(0, 10),
            createdAt: new Date().toISOString()
          })
          await putJSON(env.SMART_NOTE_KV, TXS_KEY(userId), txs)
        }
      }
      await putJSON(env.SMART_NOTE_KV, WALLETS_KEY(userId), wallets)
    }
  }
  return jsonResponse({ success: true })
}

/**
 * Settles everything due for this user (first deduction after enabling, or days the cron missed).
 * Called by the FE right after enabling auto-save and when the Savings view opens.
 */
export async function handleSettleAutoSaves(userId: string, env: Env): Promise<Response> {
  const settled = await settleUserAutoSaves(env, userId, Date.now(), true)
  return jsonResponse({ success: true, data: { settled: settled.length } })
}

export async function handleDepositSaving(userId: string, id: string, request: Request, env: Env): Promise<Response> {
  const body = (await request.json()) as any
  const amount = body.amount
  const walletId = body.walletId

  if (!amount || amount <= 0) return errorResponse('Invalid amount')

  const savings = (await getJSON<SavingsGoalData[]>(env.SMART_NOTE_KV, SAVINGS_KEY(userId))) || []
  const idx = savings.findIndex(s => s.id === id)
  if (idx === -1) return errorResponse('Saving goal not found', 404)

  const wallets = await getWallets(userId, env)
  let goalWallet = wallets.find(w => w.id === savings[idx].goalWalletId)
  // The goal may not have been migrated yet (cron/settle could run before the Savings page was ever opened)
  if (!goalWallet) {
    goalWallet = {
      id: generateId(),
      name: `Quỹ ${savings[idx].name}`,
      balance: savings[idx].currentAmount || 0,
      currency: 'VND',
      icon: savings[idx].icon || '🎯',
      color: savings[idx].color || '#10b981',
      order: wallets.length,
      savingsGoalId: savings[idx].id
    }
    wallets.push(goalWallet)
    savings[idx].goalWalletId = goalWallet.id
  }

  // Source wallet: money is transferred out of it (never created out of thin air)
  if (walletId) {
    const wIdx = wallets.findIndex(w => w.id === walletId)
    if (wIdx === -1) return errorResponse('Wallet not found')
    if (wallets[wIdx].kind === 'gold' || wallets[wIdx].savingsGoalId) {
      return errorResponse('Không thể dùng ví vàng/ví quỹ làm nguồn trích — hãy chọn ví tiền')
    }
    if (wallets[wIdx].balance < amount) return errorResponse('Số dư ví không đủ để trích')
    wallets[wIdx].balance -= amount
    goalWallet.balance += amount

    const txs = (await getJSON<TransactionData[]>(env.SMART_NOTE_KV, TXS_KEY(userId))) || []
    txs.push({
      id: generateId(),
      type: 'expense',
      amount: amount,
      category: 'saving',
      note: `Trích tiền vào quỹ: ${savings[idx].name}`,
      walletId,
      source: 'manual',
      date: new Date().toISOString().substring(0, 10),
      createdAt: new Date().toISOString()
    })
    await putJSON(env.SMART_NOTE_KV, TXS_KEY(userId), txs)
  } else {
    // "Trích tiền ngoài" (no source wallet): the goal wallet must still track the balance
    goalWallet.balance += amount
  }

  // Deposit
  savings[idx].currentAmount += amount
  savings[idx].updatedAt = new Date().toISOString()
  // A wallet-backed extraction is also proof the goal was funded today — the daily cron keys off this
  if (walletId) savings[idx].autoSaveLastRunAt = new Date().toISOString()
  await putJSON(env.SMART_NOTE_KV, SAVINGS_KEY(userId), savings)
  await putJSON(env.SMART_NOTE_KV, WALLETS_KEY(userId), wallets)

  return jsonResponse({ success: true, data: savings[idx] })
}

export async function handleWithdrawSaving(userId: string, id: string, request: Request, env: Env): Promise<Response> {
  const body = (await request.json()) as any
  const amount = body.amount
  const walletId = body.walletId

  if (!amount || amount <= 0) return errorResponse('Invalid amount')

  const savings = (await getJSON<SavingsGoalData[]>(env.SMART_NOTE_KV, SAVINGS_KEY(userId))) || []
  const idx = savings.findIndex(s => s.id === id)
  if (idx === -1) return errorResponse('Saving goal not found', 404)

  if (savings[idx].currentAmount < amount) return errorResponse('Not enough balance in saving goal')

  const wallets = await getWallets(userId, env)
  let goalWallet = wallets.find(w => w.id === savings[idx].goalWalletId)
  // Not migrated yet: materialise the goal wallet from currentAmount, then check it
  if (!goalWallet) {
    goalWallet = {
      id: generateId(),
      name: `Quỹ ${savings[idx].name}`,
      balance: savings[idx].currentAmount || 0,
      currency: 'VND',
      icon: savings[idx].icon || '🎯',
      color: savings[idx].color || '#10b981',
      order: wallets.length,
      savingsGoalId: savings[idx].id
    }
    wallets.push(goalWallet)
    savings[idx].goalWalletId = goalWallet.id
  }
  if (goalWallet.balance < amount) return errorResponse('Số dư ví quỹ không đủ để rút')

  if (walletId) {
    const wIdx = wallets.findIndex(w => w.id === walletId)
    if (wIdx === -1) return errorResponse('Wallet not found')
    if (wallets[wIdx].kind === 'gold') return errorResponse('Ví vàng không nhận giao dịch tiền')
    wallets[wIdx].balance += amount
    goalWallet.balance -= amount

    const txs = (await getJSON<TransactionData[]>(env.SMART_NOTE_KV, TXS_KEY(userId))) || []
    txs.push({
      id: generateId(),
      type: 'income',
      amount: amount,
      category: 'saving_withdraw',
      note: `Rút tiền từ quỹ: ${savings[idx].name}`,
      walletId,
      source: 'manual',
      date: new Date().toISOString().substring(0, 10),
      createdAt: new Date().toISOString()
    })
    await putJSON(env.SMART_NOTE_KV, TXS_KEY(userId), txs)
  } else {
    // "Rút ra ngoài" (no destination wallet): the goal wallet must still track the balance
    goalWallet.balance -= amount
  }

  savings[idx].currentAmount -= amount
  savings[idx].updatedAt = new Date().toISOString()
  await putJSON(env.SMART_NOTE_KV, SAVINGS_KEY(userId), savings)
  await putJSON(env.SMART_NOTE_KV, WALLETS_KEY(userId), wallets)

  return jsonResponse({ success: true, data: savings[idx] })
}