# Quick Reference — FinNote (smart_note)

Fast lookup for the common patterns. Full rules: `CLAUDE.md` / `AGENTS.md`.

## Imports

```ts
import { httpClient, ApiError } from '@/shared/api/httpClient'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { useI18n } from 'vue-i18n'
import { categoryLabel, getCategoryConfig } from '@/constants/finance'
import { AUTH_TOKEN_KEY } from '@/constants/auth'
import type { Wallet, Transaction, Note } from '@/types'
import type { SavingsGoalData } from '../../worker/src/types' // shared with the worker
import { Plus, Trash2 } from 'lucide-vue-next'
```

## API calls

```ts
const list = await httpClient.get<Note[]>('/api/notes')            // returns data (envelope unwrapped)
const page = await httpClient.getPaginated<Transaction>('/api/finance/transactions?page=1')
const created = await httpClient.post<Note>('/api/notes', payload)
await httpClient.put(`/api/notes/${id}`, patch)
await httpClient.del(`/api/notes/${id}`)
```

Guests: the same calls are answered by `localDbMock()` — add a branch there for new endpoints.

## Auth checks

```ts
const auth = useAuthStore()
auth.isAuthenticated   // logged in or guest
auth.isGuest           // guest session (localStorage backend, expires after 7 days)
```

## Router meta

```ts
{ path: '/x', component: () => import('@/views/XView.vue'), meta: { isPublic: true } }      // no auth
{ path: '/login', ..., meta: { requiresGuest: true } }                                       // bounce logged-in users
{ path: '/savings', ..., meta: { parentRoute: '/planning' } }                                // back target
```

## Theme tokens (Tailwind classes)

| Purpose | Class |
|---|---|
| Page / card / raised background | `bg-bg-primary` / `bg-bg-surface` / `bg-bg-elevated` |
| Hover / active | `bg-bg-hover` / `bg-bg-active` |
| Text primary / secondary / muted / disabled | `text-text-primary` / `text-text-secondary` / `text-text-tertiary` / `text-text-disabled` |
| Note body text (editor CSS only, not a Tailwind class) | `var(--text-body)` |
| Accent | `text-accent`, `bg-accent`, `bg-accent-subtle`, `hover:bg-accent-hover` |
| Borders | `border-border-subtle` / `border-border-default` / `border-border-strong` |
| Status | `text-success`, `text-error`, `text-warning`, `text-info` |

Tokens: `src/assets/styles/base.css` (`:root` = dark, `[data-theme='light']`), mapped to Tailwind in the same file. `variables.css` is not loaded app-wide.

## i18n

```ts
const { t } = useI18n()
t('notes.title')
categoryLabel(tx.category)        // finance categories (falls back to config label)
setLocale('en')                   // from '@/i18n'
```

Add keys to **both** `src/i18n/vi.ts` and `src/i18n/en.ts`.

## Worker

```ts
jsonResponse({ success: true, data }, 201)
errorResponse('Not found', 404)
await getJSON<T>(env.SMART_NOTE_KV, `users/${userId}/things`)
await putJSON(env.SMART_NOTE_KV, `users/${userId}/things`, things)
```

Routes: `worker/src/index.ts` (public routes before the JWT gate, user routes after it).

## Commands

```bash
npm run dev                  # FE :3000
cd worker && npm run dev     # API :8787
npm run build                # type-check + build (the check)
npx tsc --noEmit -p worker   # worker type-check
```

## Commit format

```
type(scope): lowercase imperative subject

Why the change was needed.
```

Types seen in history: `feat`, `fix`, `perf`, `refactor`, `style`, `chore`, `revert`.
