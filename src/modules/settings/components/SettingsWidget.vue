<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useUiStore } from '@/stores/ui'
import { httpClient } from '@/shared/api/httpClient'
import { WIDGET_SCRIPT_PATH, WIDGET_HOME_SCRIPT_PATH, SCRIPTABLE_APP_URL } from '@/constants/api'
import { Smartphone, Copy, KeyRound, Trash2, ExternalLink } from 'lucide-vue-next'

interface KeyStatus {
  hasKey: boolean
  last4?: string
  createdAt?: string
}

const { t, locale } = useI18n()
const ui = useUiStore()

const status = ref<KeyStatus>({ hasKey: false })
const loading = ref(false)
// Which script the copy buttons copy. Only the app's owner has the choice: the API refuses others
const canUseHome = ref(false)
const kind = ref<'home' | 'basic'>('basic')
// The new key is shown once and lives only in this component's memory
const newKey = ref('')
const script = ref('')
const showScript = ref(false)
// The empty key line of the public script. The key is put in here, on the user's device only
const KEY_LINE = "const BUILT_IN_KEY = ''"
const scriptWithKey = computed(() =>
  newKey.value && script.value.includes(KEY_LINE)
    ? script.value.replace(KEY_LINE, `const BUILT_IN_KEY = '${newKey.value}'`)
    : ''
)

function loadScript() {
  const wanted = kind.value
  return fetch(wanted === 'home' ? WIDGET_HOME_SCRIPT_PATH : WIDGET_SCRIPT_PATH)
    .then((r) => (r.ok ? r.text() : ''))
    .then((text) => {
      if (wanted === kind.value) script.value = text
    })
    .catch(() => {})
}

function choose(next: 'home' | 'basic') {
  if (next === kind.value) return
  kind.value = next
  script.value = ''
  loadScript()
}

onMounted(async () => {
  // The script is fetched now: on iOS a copy after an await in the click no longer counts as the tap
  loadScript()
  try {
    const { home, ...current } = await httpClient.get<KeyStatus & { home?: boolean }>('/api/widget/key')
    status.value = current
    if (home) {
      canUseHome.value = true
      choose('home')
    }
  } catch {
    ui.showToast('error', t('settings.widget.loadError'))
  }
})

function formatDate(iso?: string) {
  return iso ? new Date(iso).toLocaleDateString(locale.value === 'vi' ? 'vi-VN' : 'en-US') : ''
}

function copy(text: string) {
  // The script is shown, to be selected by hand
  const failed = () => {
    showScript.value = true
    ui.showToast('error', t('settings.widget.copyFailed'))
  }
  if (!text || !navigator.clipboard) return failed()
  navigator.clipboard
    .writeText(text)
    .then(() => ui.showToast('success', t('settings.widget.copied')), failed)
}

async function createKey() {
  if (status.value.hasKey) {
    const ok = await ui.requestConfirm({
      title: t('settings.widget.rotateTitle'),
      message: t('settings.widget.rotateMessage'),
      confirmText: t('settings.widget.rotate')
    })
    if (!ok) return
  }
  loading.value = true
  // The key is shown once, so the script it goes into must be here first
  if (!script.value) await loadScript()
  try {
    const data = await httpClient.post<{ key: string; last4: string; createdAt: string }>(
      '/api/widget/key',
      {}
    )
    newKey.value = data.key
    status.value = { hasKey: true, last4: data.last4, createdAt: data.createdAt }
  } catch (e: any) {
    ui.showToast('error', e?.message || t('settings.widget.loadError'))
  } finally {
    loading.value = false
  }
}

async function revokeKey() {
  const ok = await ui.requestConfirm({
    title: t('settings.widget.revokeTitle'),
    message: t('settings.widget.revokeMessage'),
    confirmText: t('settings.widget.revoke'),
    danger: true
  })
  if (!ok) return
  loading.value = true
  try {
    await httpClient.del('/api/widget/key')
    status.value = { hasKey: false }
    newKey.value = ''
    ui.showToast('success', t('settings.widget.revoked'))
  } catch (e: any) {
    ui.showToast('error', e?.message || t('settings.widget.loadError'))
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="mb-6">
    <div class="text-text-secondary mb-3 flex items-center gap-2">
      <Smartphone :size="18" />
      <h3 class="text-sm font-semibold">{{ t('settings.widget.title') }}</h3>
    </div>
    <div class="card-premium space-y-4 p-5">
      <p class="text-text-secondary text-sm">{{ t('settings.widget.desc') }}</p>

      <!-- Which widget: the owner's account only -->
      <div
        v-if="canUseHome"
        class="space-y-2"
      >
        <div class="bg-bg-elevated flex gap-1 rounded-lg p-0.5">
          <button
            v-for="k in ['home', 'basic'] as const"
            :key="k"
            class="flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
            :class="
              kind === k
                ? 'bg-bg-surface text-accent shadow-sm'
                : 'text-text-tertiary hover:text-text-secondary'
            "
            :aria-pressed="kind === k"
            @click="choose(k)"
          >
            {{ t(`settings.widget.kind.${k}`) }}
          </button>
        </div>
        <p
          v-if="kind === 'home'"
          class="text-text-tertiary text-xs"
        >
          {{ t('settings.widget.homeDesc') }}
        </p>
      </div>

      <!-- Key status and actions -->
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1">
          <KeyRound
            :size="18"
            class="text-accent shrink-0"
          />
          <span class="truncate text-sm font-medium">
            {{
              status.hasKey
                ? t('settings.widget.hasKey', {
                    last4: status.last4,
                    date: formatDate(status.createdAt)
                  })
                : t('settings.widget.noKey')
            }}
          </span>
        </div>
        <button
          class="btn-primary shrink-0 whitespace-nowrap disabled:opacity-50"
          :disabled="loading"
          @click="createKey"
        >
          {{ status.hasKey ? t('settings.widget.rotate') : t('settings.widget.create') }}
        </button>
        <button
          v-if="status.hasKey"
          class="btn-secondary text-error shrink-0 whitespace-nowrap disabled:opacity-50"
          :disabled="loading"
          @click="revokeKey"
        >
          <Trash2 :size="16" />
          {{ t('settings.widget.revoke') }}
        </button>
      </div>

      <!-- The new key, shown once -->
      <div
        v-if="newKey"
        class="border-accent bg-accent-subtle space-y-2 rounded-xl border p-3"
      >
        <p class="text-text-primary text-xs font-medium">{{ t('settings.widget.showOnce') }}</p>
        <div class="flex items-center gap-2">
          <code
            class="bg-bg-surface text-text-primary min-w-0 flex-1 rounded-lg px-2 py-1.5 text-xs break-all select-all"
          >
            {{ newKey }}
          </code>
          <button
            class="btn-secondary shrink-0"
            :aria-label="t('settings.widget.copyKey')"
            @click="copy(newKey)"
          >
            <Copy :size="16" />
          </button>
        </div>
        <button
          class="btn-primary w-full disabled:opacity-50"
          :disabled="!scriptWithKey"
          @click="copy(scriptWithKey)"
        >
          <Copy :size="16" />
          {{ t('settings.widget.copyWithKey') }}
        </button>
      </div>

      <!-- Setup steps -->
      <div class="border-border-default border-t pt-4">
        <h4 class="mb-2 text-sm font-semibold">{{ t('settings.widget.steps') }}</h4>
        <ol class="text-text-secondary list-decimal space-y-1 pl-5 text-sm">
          <li>
            {{ t('settings.widget.step1') }}
            <a
              :href="SCRIPTABLE_APP_URL"
              target="_blank"
              rel="noopener"
              class="text-accent inline-flex items-center gap-1"
            >
              App Store
              <ExternalLink :size="12" />
            </a>
          </li>
          <li>{{ t('settings.widget.step2') }}</li>
          <li>{{ t(kind === 'home' ? 'settings.widget.homeStep3' : 'settings.widget.step3') }}</li>
          <li>{{ t('settings.widget.step4') }}</li>
          <li>{{ t(kind === 'home' ? 'settings.widget.homeStep5' : 'settings.widget.step5') }}</li>
        </ol>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            class="btn-secondary"
            @click="copy(script)"
          >
            <Copy :size="16" />
            {{ t('settings.widget.copyScript') }}
          </button>
          <button
            class="btn-secondary"
            @click="showScript = !showScript"
          >
            {{ t('settings.widget.showScript') }}
          </button>
        </div>
        <textarea
          v-if="showScript"
          :value="scriptWithKey || script"
          readonly
          rows="8"
          class="bg-bg-surface border-border-default text-text-secondary mt-3 w-full rounded-lg border p-2 font-mono text-xs"
          @focus="($event.target as HTMLTextAreaElement).select()"
        />
      </div>
    </div>
  </div>
</template>
