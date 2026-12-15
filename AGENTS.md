# AI DevKit Rules - FinNote (smart_note) Project

> Tool-agnostic rules for AI coding agents (Gemini, Kilo, Cursor, Codex, …). Claude Code reads `CLAUDE.md`; keep the two in sync.
> Respond to the user in **Vietnamese** unless asked otherwise. Before editing code, present a plan (files + what changes) and wait for confirmation, unless the user already said to implement.

## Project Context

FinNote is a personal finance + notes PWA (also shipped as an iOS app via Capacitor):

- **Vue 3.5** (`<script setup lang="ts">`) + **Vite 6** + TypeScript (strict, `vue-tsc`)
- **Pinia** setup stores · **Vue Router 4** · **vue-i18n 10** (vi default, en)
- **Tailwind CSS 4** (`@tailwindcss/vite`) with theme tokens from CSS variables
- **TipTap 3** rich-text editor · **Chart.js** (vue-chartjs) · **lucide-vue-next** icons
- Backend: **one Cloudflare Worker** (`worker/`) + **Cloudflare KV** (only database) + Workers AI
- Hosting: Cloudflare Pages (`dist/`) + Pages Functions (`functions/`) for shared-note SEO and OTP hub
- Guest mode: a full mock backend in localStorage (`src/shared/localDb.ts`)

## Documentation Structure

- `CLAUDE.md` – architecture, commands, conventions (source of truth)
- `docs/ai/QUICK_REFERENCE.md` – copy-paste snippets
- `docs/ai/requirements/` – problem understanding and requirements (per feature)
- `docs/ai/design/` – architecture and design decisions (use mermaid diagrams)
- `docs/ai/planning/` – task breakdown
- `docs/ai/implementation/` – implementation notes
- `docs/ai/testing/` – test cases / manual test checklists

Create a stage folder only when a feature needs it; name files `<feature>.md`.

---

## Commands

| Task | Command |
|---|---|
| Frontend dev (port 3000, proxies `/api` → 8787) | `npm run dev` |
| Worker dev (port 8787) | `cd worker && npm run dev` |
| Type-check + production build | `npm run build` |
| Worker type-check | `npx tsc --noEmit -p worker` |
| iOS | `npm run ios:build` / `ios:open` / `ios:dev` |
| Deploy worker (manual) | `cd worker && npm run deploy` |

- Package manager: **npm**.
- No test runner, no lint script. **`npm run build` must pass** before a change is done.
- Push to `main` auto-deploys the frontend (GitHub Actions → Cloudflare Pages). The worker is never auto-deployed.

---

## Project Structure

```
src/
  views/         route components (*View.vue)
  modules/       feature folders (finance/components, settings/components) — put new feature UI here
  components/    shared UI: ui/, layout/, editor/, notes/, landing/
  composables/   use* hooks
  stores/        Pinia setup stores (one per domain)
  shared/        api/httpClient.ts, localDb.ts (guest mock), utils/
  constants/     categories, wallets, storage keys, URLs
  i18n/          vi.ts, en.ts
  types/         frontend types
  assets/styles/ base.css (theme tokens dark + light, Tailwind theme, globals)
worker/src/      index.ts (router + cron), controllers/, services/, utils/, types/
functions/       Cloudflare Pages Functions
```

**Naming**: components and views `PascalCase.vue` (`QuickAddModal.vue`, `WalletsView.vue`); composables `useXxx.ts`; stores by domain (`savings.ts` → `useSavingsStore`); worker `<domain>.controller.ts` / `<name>.service.ts`, handlers `handleXxx`.

---

## Critical Rules

1. **All API calls go through `httpClient`** (`@/shared/api/httpClient`). It injects the JWT, unwraps `{ success, data, error }`, refreshes tokens on 401 and logs out through the auth store. Never `fetch('/api/...')` directly.
2. **Guest mode must keep working.** Every new user-data endpoint needs a branch in `localDbMock()` (`src/shared/localDb.ts`) that mirrors the worker's behaviour and response shape.
3. **i18n both languages.** Add every user-visible string to `src/i18n/vi.ts` **and** `src/i18n/en.ts`. Category names via `categoryLabel(key)`.
4. **Theme tokens, not hex.** Use `bg-bg-surface`, `text-text-primary/secondary/tertiary`, `text-accent`, `border-border-default`, `text-success|error|warning|info`. New tokens go in `base.css` (both the `:root` dark block and `[data-theme='light']`); `variables.css` is not loaded app-wide.
5. **KV is precious (free tier).** No new crons, no background polling, no extra KV writes per request. Data is stored as whole JSON blobs per key (`users/{id}/…`).
6. **Shared types**: types imported from `worker/src/types` are used by both sides — update both when changing them.
7. **Secrets**: never read, print or commit `.env*` or `worker/.dev.vars`.
8. **Prettier**: no semicolons, single quotes, width 100, no trailing commas, one attribute per line in templates, Tailwind classes sorted by the plugin.
9. **Editor**: `RichEditor`'s `v-model` updates ~300ms after typing stops. Call `editorRef.value?.flush()` (`syncEditor()` in `NoteDetailView`) before reading the note content. Never call `editor.isActive()`/`can()` in a template — it re-renders on every keystroke; use the `toolState` snapshot.
10. **Commits**: Conventional Commits with scope, lowercase imperative (`fix(savings): surface create errors`). Body explains why.

---

## Patterns

### Pinia setup store

```ts
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { httpClient } from '@/shared/api/httpClient'
import type { Thing } from '@/types'

export const useThingsStore = defineStore('things', () => {
  const items = ref<Thing[]>([])
  const loading = ref(false)
  const total = computed(() => items.value.length)

  async function fetch() {
    loading.value = true
    try {
      const data = await httpClient.get<Thing[]>('/api/things')
      if (data) items.value = data
    } finally {
      loading.value = false
    }
  }

  async function create(payload: Partial<Thing>) {
    const res = await httpClient.post<Thing>('/api/things', payload)
    if (res) items.value.push(res)
    return res
  }

  return { items, loading, total, fetch, create }
})
```

### Component

```vue
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useThingsStore } from '@/stores/things'

const props = defineProps<{ id: string; compact?: boolean }>()
const emit = defineEmits<{ close: []; saved: [id: string] }>()

const { t } = useI18n()
const store = useThingsStore()
const item = computed(() => store.items.find((x) => x.id === props.id))
</script>

<template>
  <div class="rounded-xl border border-border-default bg-bg-surface p-4">
    <h3 class="text-text-primary font-semibold">{{ item?.name ?? t('things.empty') }}</h3>
  </div>
</template>
```

### Worker endpoint

```ts
// worker/src/controllers/thing.controller.ts
import { Env } from '../types'
import { errorResponse, jsonResponse } from '../utils/response'
import { getJSON, putJSON } from '../services/kv.service'
import { generateId } from '../utils/crypto'

const THINGS_KEY = (userId: string) => `users/${userId}/things`

export async function handleListThings(userId: string, env: Env): Promise<Response> {
  const things = (await getJSON<ThingData[]>(env.SMART_NOTE_KV, THINGS_KEY(userId))) || []
  return jsonResponse({ success: true, data: things })
}

export async function handleCreateThing(userId: string, request: Request, env: Env): Promise<Response> {
  const body = (await request.json()) as Partial<ThingData>
  if (!body.name) return errorResponse('Name is required', 400)
  const things = (await getJSON<ThingData[]>(env.SMART_NOTE_KV, THINGS_KEY(userId))) || []
  const thing: ThingData = { id: generateId(), name: body.name, createdAt: new Date().toISOString() }
  things.push(thing)
  await putJSON(env.SMART_NOTE_KV, THINGS_KEY(userId), things)
  return jsonResponse({ success: true, data: thing }, 201)
}
```

Register it in `worker/src/index.ts` **after** the JWT gate (where `userId` exists):

```ts
if (path === '/api/things' && request.method === 'GET') return handleListThings(userId, env)
if (path === '/api/things' && request.method === 'POST') return handleCreateThing(userId, request, env)
const thingIdMatch = path.match(/^\/api\/things\/([^\/]+)$/)
```

### Guest mock branch (`src/shared/localDb.ts`)

```ts
// ── THINGS ──
if (path === '/api/things') {
  if (method === 'GET') return sendResponse(db.things)
  if (method === 'POST') {
    const thing = { id: generateId(), ...body, createdAt: new Date().toISOString() }
    db.things.push(thing)
    saveDb(db)
    return sendResponse(thing)
  }
}
```

Also add the collection to `LocalSchema`, the default data, and the "repair missing array" step in `getDb()`.

### i18n

```ts
// src/i18n/vi.ts                       // src/i18n/en.ts
things: { empty: 'Chưa có mục nào' }    things: { empty: 'Nothing here yet' }
```

---

## Verification checklist (before saying "done")

- [ ] `npm run build` passes (and `npx tsc --noEmit -p worker` if the worker changed)
- [ ] Works logged in **and** as a guest
- [ ] Both `vi` and `en` strings exist; no raw i18n keys on screen
- [ ] Dark and light themes both readable (tokens, not hex)
- [ ] Mobile width (≤ 430px) and desktop checked
- [ ] No `console.log` left in the diff
