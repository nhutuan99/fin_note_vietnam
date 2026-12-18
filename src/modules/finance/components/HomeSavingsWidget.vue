<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useSavingsStore } from '@/stores/savings'
import { useFinanceStore } from '@/stores/finance'
import { useUiStore } from '@/stores/ui'
import { formatVND } from '@/constants/finance'
import { Target, Zap, ArrowRight } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const savingsStore = useSavingsStore()
const router = useRouter()
const financeStore = useFinanceStore()
const ui = useUiStore()
const loading = ref(false)

onMounted(async () => {
  if (savingsStore.goals.length === 0) {
    await savingsStore.fetch()
  }
  // Catch up on today's automatic extraction so the widget reflects it right away
  try {
    const settled = await savingsStore.settleDue()
    if (settled > 0) {
      await financeStore.silentRefresh()
    }
  } catch {
    /* best-effort; the Savings page / cron settle the rest */
  }
})

// Find an active savings goal that is not fully funded
const suggestedGoal = computed(() => {
  return savingsStore.goals.find(g => g.currentAmount < g.targetAmount && g.autoSaveEnabled) ||
         savingsStore.goals.find(g => g.currentAmount < g.targetAmount)
})

async function quickSave() {
  if (!suggestedGoal.value || loading.value) return
  const g = suggestedGoal.value
  const amount = g.autoSaveAmount || 0
  if (amount <= 0) {
    // Shouldn't happen — the button only renders with a positive amount — but never fail silently
    ui.showToast('warning', t('savings.autoSaveNoAmount'))
    return
  }

  // The configured source wallet may have been deleted since auto-save was set up.
  // Fetch wallets when the list is empty or the stored id is unknown, so we can fall back.
  const storedWallet = g.autoSaveWalletId
    ? financeStore.cashWallets.find(w => w.id === g.autoSaveWalletId)
    : undefined
  if (!storedWallet && (financeStore.cashWallets.length === 0 || g.autoSaveWalletId)) {
    try {
      await financeStore.fetchWallets()
    } catch {
      ui.showToast('error', t('savings.depositError'))
      return
    }
  }

  const walletId = g.autoSaveWalletId || financeStore.cashWallets[0]?.id
  if (!walletId) {
    ui.showToast('error', t('savings.depositNoWallet'))
    return
  }

  loading.value = true
  try {
    // httpClient throws on failure (incl. insufficient balance) and toasts the server error
    const res = await savingsStore.deposit(g.id, amount, walletId)
    if (res) {
      ui.showToast('success', t('savings.autoSaveQuickSuccess', { amount: formatVND(amount), name: g.name }))
      // Refresh wallet balances + monthly stats so the deduction is visible right away
      await financeStore.silentRefresh()
    }
  } catch (err) {
    ui.showToast('error', err instanceof Error && err.message ? err.message : t('savings.depositError'))
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div v-if="suggestedGoal" class="bg-gradient-to-r from-accent/10 to-accent-subtle/30 border border-accent/20 rounded-2xl p-5 mb-6 relative overflow-hidden group">
    <div class="absolute -right-6 -top-6 text-accent/10 group-hover:scale-110 transition-transform duration-500">
      <Target :size="120" />
    </div>
    
    <div class="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div class="flex items-center gap-4">
        <div class="h-12 w-12 rounded-xl bg-white dark:bg-bg-elevated flex items-center justify-center text-2xl shadow-sm border border-border-default">
          {{ suggestedGoal.icon }}
        </div>
        <div>
          <div class="flex items-center gap-2 mb-1">
            <h3 class="font-bold text-text-primary">{{ suggestedGoal.name }}</h3>
            <span v-if="suggestedGoal.autoSaveEnabled" class="bg-accent/10 text-accent text-[0.625rem] px-2 py-0.5 rounded-full font-semibold flex items-center gap-1">
              <Zap :size="10" /> Auto-Save
            </span>
          </div>
          <div class="text-sm text-text-secondary">
            {{ t('savings.targetLabel') }}: <span class="font-semibold text-text-primary">{{ formatVND(suggestedGoal.targetAmount) }}</span>
            <span class="mx-2 text-text-tertiary">•</span>
            {{ t('savings.achievedLabel') }}: <span class="font-semibold text-success">{{ formatVND(suggestedGoal.currentAmount) }}</span>
          </div>
          
          <div class="w-full max-w-xs bg-bg-surface/50 h-1.5 mt-2 rounded-full overflow-hidden">
            <div class="h-full bg-accent rounded-full transition-all duration-1000" :style="{ width: Math.min((suggestedGoal.currentAmount / suggestedGoal.targetAmount) * 100, 100) + '%' }"></div>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2 sm:gap-3">
        <button 
          v-if="suggestedGoal.autoSaveEnabled && suggestedGoal.autoSaveAmount"
          @click="quickSave"
          :disabled="loading"
          class="btn-primary py-2 px-4 whitespace-nowrap shadow-md shadow-accent/20 flex items-center gap-2"
        >
          <Zap :size="16" />
          {{ t('savings.autoSaveExtractBtn', { amount: formatVND(suggestedGoal.autoSaveAmount) }) }}
        </button>
        <button 
          v-else
          @click="router.push('/savings')" 
          class="bg-white dark:bg-bg-elevated border border-border-default hover:border-accent text-text-primary py-2 px-4 rounded-lg text-sm font-semibold transition-all flex items-center gap-2 whitespace-nowrap"
        >
          {{ t('savings.autoSaveEnable') }}
        </button>
        <button @click="router.push('/savings')" class="p-2 text-text-tertiary hover:text-text-primary hover:bg-white dark:hover:bg-bg-elevated rounded-lg transition-all border border-transparent hover:border-border-default">
          <ArrowRight :size="18" />
        </button>
      </div>
    </div>
  </div>
</template>
