<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { Copy, ShieldCheck, Smartphone, CheckCircle } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useFinanceStore } from '@/stores/finance'
import { httpClient } from '@/shared/api/httpClient'

const auth = useAuthStore()
const ui = useUiStore()
const { t } = useI18n()
const financeStore = useFinanceStore()

// Loaded after the PIN check. Without it there is no link to show or copy
const smsKey = ref('')
const loading = ref(false)
const justReplaced = ref(false)

const webhookUrl = computed(() => {
  if (!smsKey.value) return ''
  const baseUrl = import.meta.env.VITE_API_BASE_URL || window.location.origin
  return `${baseUrl}/api/webhook/sms?userId=${auth.user?.id}&key=${smsKey.value}`
})

async function revealUrl() {
  if (!(await ui.requestPinValidation())) return
  loading.value = true
  try {
    smsKey.value = (await httpClient.get<{ key: string }>('/api/webhook/sms/key')).key
  } catch {
    ui.showToast('error', t('autoSync.loadFailed'))
  } finally {
    loading.value = false
  }
}

// No await before writeText: on iOS the copy must happen directly in the tap
function copyWebhookUrl() {
  const failed = () => ui.showToast('error', t('autoSync.copyFailed'))
  if (!navigator.clipboard) return failed()
  navigator.clipboard
    .writeText(webhookUrl.value)
    .then(() => ui.showToast('success', t('autoSync.copySuccess')), failed)
}

async function replaceUrl() {
  const ok = await ui.requestConfirm({
    title: t('autoSync.replaceTitle'),
    message: t('autoSync.replaceMessage'),
    confirmText: t('autoSync.replace'),
    danger: true
  })
  if (!ok) return
  loading.value = true
  try {
    // Use this answer: for about a minute a new GET may still return the old key
    smsKey.value = (await httpClient.post<{ key: string }>('/api/webhook/sms/key', {})).key
    justReplaced.value = true
  } catch {
    ui.showToast('error', t('autoSync.replaceFailed'))
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  financeStore.fetchAll()
})
</script>

<template>
  <div class="mx-auto max-w-4xl">
    <div class="mb-8">
      <h2 class="mb-2 text-2xl font-bold tracking-tight">{{ t('autoSync.title') }}</h2>
      <p class="text-text-secondary text-sm">{{ t('autoSync.desc') }}</p>
    </div>

    <!-- Intro Card -->
    <div class="card-premium mb-8 overflow-hidden p-0 border-accent/20">
      <div class="bg-accent/10 px-6 py-6 sm:px-8">
        <div class="flex flex-col gap-6 sm:flex-row sm:items-center">
          <div class="bg-bg-primary border-border-default flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border shadow-sm">
            <Smartphone class="text-accent h-8 w-8" />
          </div>
          <div class="flex-1">
            <h3 class="mb-2 text-lg font-bold text-text-primary">{{ t('autoSync.whyTitle') }}</h3>
            <div class="grid gap-3 sm:grid-cols-2">
              <div class="flex items-start gap-2">
                <ShieldCheck class="text-success h-5 w-5 shrink-0" />
                <p class="text-text-secondary text-[0.8125rem]" v-html="t('autoSync.security')"></p>
              </div>
              <div class="flex items-start gap-2">
                <CheckCircle class="text-success h-5 w-5 shrink-0" />
                <p class="text-text-secondary text-[0.8125rem]" v-html="t('autoSync.native')"></p>
              </div>
              <div class="flex items-start gap-2">
                <CheckCircle class="text-success h-5 w-5 shrink-0" />
                <p class="text-text-secondary text-[0.8125rem]" v-html="t('autoSync.free')"></p>
              </div>
              <div class="flex items-start gap-2">
                <CheckCircle class="text-success h-5 w-5 shrink-0" />
                <p class="text-text-secondary text-[0.8125rem]" v-html="t('autoSync.instant')"></p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Config URL -->
    <div class="mb-8">
      <h3 class="mb-3 text-sm font-semibold uppercase tracking-wider text-text-tertiary">{{ t('autoSync.step1Title') }}</h3>
      <div class="card-premium p-6">
        <p class="mb-4 text-sm text-text-secondary">{{ t('autoSync.step1Desc') }}</p>
        <p
          v-if="auth.isGuest"
          class="text-text-primary text-sm font-medium"
        >
          {{ t('autoSync.guest') }}
        </p>
        <template v-else>
          <div
            class="bg-bg-elevated border-border-default flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center"
          >
            <code class="text-accent min-w-0 flex-1 text-[0.8125rem] leading-relaxed break-all">
              {{ webhookUrl || t('autoSync.hiddenUrl') }}
            </code>
            <button
              v-if="!smsKey"
              class="btn-primary shrink-0 justify-center disabled:opacity-50"
              :disabled="loading"
              @click="revealUrl"
            >
              {{ t('autoSync.revealUrl') }}
            </button>
            <div
              v-else
              class="flex shrink-0 gap-2"
            >
              <button
                class="btn-secondary flex-1 justify-center whitespace-nowrap disabled:opacity-50"
                :disabled="loading"
                @click="replaceUrl"
              >
                {{ t('autoSync.replace') }}
              </button>
              <button
                class="btn-primary flex-1 justify-center whitespace-nowrap disabled:opacity-50"
                :disabled="loading"
                @click="copyWebhookUrl"
              >
                <Copy :size="16" />
                {{ t('common.copyLink') }}
              </button>
            </div>
          </div>
          <p class="text-text-secondary mt-3 text-sm">
            {{ justReplaced ? t('autoSync.replacedHint') : t('autoSync.oldLinkHint') }}
          </p>
        </template>
      </div>
    </div>

    <!-- Setup Guide -->
    <div>
      <h3 class="mb-3 text-sm font-semibold uppercase tracking-wider text-text-tertiary">{{ t('autoSync.step2Title') }}</h3>
      <div class="card-premium divide-border-default divide-y p-0">
        
        <div class="flex items-start gap-5 px-6 py-5">
          <div class="bg-bg-elevated border-border-default flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-bold text-text-primary">1</div>
          <div class="flex-1 pt-1">
            <h4 class="mb-1 font-semibold text-text-primary">{{ t('autoSync.s1Title') }}</h4>
            <p class="text-text-secondary mb-3 text-sm" v-html="t('autoSync.s1Desc')"></p>
          </div>
        </div>

        <div class="flex items-start gap-5 px-6 py-5">
          <div class="bg-bg-elevated border-border-default flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-bold text-text-primary">2</div>
          <div class="flex-1 pt-1">
            <h4 class="mb-1 font-semibold text-text-primary">{{ t('autoSync.s2Title') }}</h4>
            <p class="text-text-secondary mb-3 text-sm" v-html="t('autoSync.s2Desc')"></p>
            <ul class="text-text-secondary list-inside list-disc space-y-1 text-sm">
              <li v-html="t('autoSync.s2Li1')"></li>
              <li v-html="t('autoSync.s2Li2')"></li>
            </ul>
            <p class="text-text-secondary mt-3 text-sm" v-html="t('autoSync.s2Next')"></p>
          </div>
        </div>

        <div class="flex items-start gap-5 px-6 py-5">
          <div class="bg-bg-elevated border-border-default flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-bold text-text-primary">3</div>
          <div class="flex-1 pt-1">
            <h4 class="mb-1 font-semibold text-text-primary">{{ t('autoSync.s3Title') }}</h4>
            <p class="text-text-secondary mb-3 text-sm" v-html="t('autoSync.s3Desc')"></p>
          </div>
        </div>

        <div class="flex items-start gap-5 px-6 py-5">
          <div class="bg-bg-elevated border-border-default flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-bold text-text-primary">4</div>
          <div class="flex-1 pt-1">
            <h4 class="mb-1 font-semibold text-text-primary">{{ t('autoSync.s4Title') }}</h4>
            <p class="text-text-secondary mb-3 text-sm" v-html="t('autoSync.s4Desc')"></p>
            <ul class="text-text-secondary list-inside list-disc space-y-2 text-sm">
              <li v-html="t('autoSync.s4Li1')"></li>
              <li v-html="t('autoSync.s4Li2')"></li>
              <li v-html="t('autoSync.s4Li3')"></li>
              <li v-html="t('autoSync.s4Li4')"></li>
            </ul>
            <div class="bg-success/10 border-success/20 mt-4 flex items-center gap-3 rounded-lg border px-4 py-3">
              <CheckCircle class="text-success h-5 w-5 shrink-0" />
              <p class="text-sm font-medium text-text-primary" v-html="t('autoSync.s4Done')"></p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
