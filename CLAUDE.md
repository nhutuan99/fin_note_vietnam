# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Behavior Rules

- **Before editing any code**: always present a plan listing every file to be changed and what will change. Wait for explicit user confirmation ("ok", "go ahead", etc.) before implementing — unless the user's message already says to implement.
- **Language**: always respond in Vietnamese, unless the user explicitly requests another language. Technical tokens (function names, file paths, CLI flags) stay in English.

## Commands

```bash
npm run dev          # Vite dev server on :3000, proxies /api → http://localhost:8787 (the worker)
npm run build        # vue-tsc -b && vite build → dist/   (this is the only automated check)
npm run preview      # Serve dist/
npm run ios:build    # build + npx cap sync ios
npm run ios:open     # Open the Xcode project
npm run ios:dev      # Run on device/simulator with live reload

cd worker
npm run dev          # wrangler dev on :8787 (reads worker/.dev.vars)
npm run deploy       # wrangler deploy — the worker is deployed MANUALLY
```

Use `npm` (there is a `package-lock.json` in both root and `worker/`).

**No test runner and no lint script are configured.** Verification = `npm run build` passes (type-check included) plus checking the change in the running app. The worker has its own `tsconfig.json`; type-check it with `npx tsc --noEmit -p worker` when you touch `worker/`.

**CI/CD** (`.github/workflows/`): PRs to `main` run `npm ci && npm run build`. A push to `main` builds and deploys `dist/` to Cloudflare Pages project `finnote` (https://finnote-f4n.pages.dev). The worker is **not** deployed by CI.

## Architecture

**Frontend**: Vue 3.5 (`<script setup>` + TypeScript) · Vite 6 · Pinia (setup stores) · Vue Router 4 · vue-i18n 10 (composition mode) · Tailwind CSS 4 (`@tailwindcss/vite`) · TipTap 3 editor · Chart.js · lucide-vue-next icons · Capacitor 8 (iOS shell, `webDir: dist`).
**Backend**: one Cloudflare Worker (`worker/`) with Cloudflare KV as the only database and Workers AI. **Pages Functions** (`functions/`) serve SEO/OG pages for shared notes and the OTP hub.

**Module alias**: `@/*` → `src/*`.

```
src/
  main.ts           — createApp + Pinia + router + i18n + unhead; wires router into httpClient
  App.vue           — shell: public layout vs AppLayout (header + sidebar)
  router/index.ts   — routes + global guard (auth, guest expiry, onboarding)
  views/            — one file per route (*View.vue); several are large (StocksView, RoutinesView, NotesView)
  modules/          — newer feature folders: finance/components, settings/components
  components/       — shared UI: ui/ (dialogs, pickers, toast), layout/, editor/ (TipTap), notes/, landing/
  composables/      — use* hooks (currency, device, gemini, weather, push, obsidian sync, …)
  stores/           — Pinia stores, one per domain (auth, notes, finance, savings, reminders, routines, stock, fund, debt, ui, quickAdd, notifications)
  shared/
    api/httpClient.ts — the ONLY way the app calls the API
    localDb.ts        — guest-mode mock backend (localStorage)
    utils/            — gold, imageCompress, jsonFormatter, noteText
  services/api/     — thin API modules (fund, stock)
  constants/        — finance categories/wallets, auth storage keys, OAuth URLs, palettes
  i18n/             — vi.ts (default) + en.ts
  types/            — shared FE types (index.ts + per-domain files)
  assets/styles/    — base.css (theme tokens for dark + light, Tailwind theme mapping, globals); variables.css is NOT loaded globally (only useChartTheme.ts imports it)
worker/src/
  index.ts          — single handleRequest(): if-chain on path + method; scheduled() cron handler
  controllers/      — <domain>.controller.ts, handlers named handleXxx
  services/         — kv.service (getJSON/putJSON), cache, gold-price, routine, weekly-review
  utils/            — jwt, crypto, response (jsonResponse / errorResponse / corsHeaders)
  types/index.ts    — Env + server data types (some are imported by the frontend)
functions/          — Cloudflare Pages Functions (notes/shared/[[id]].ts, otp-hub.ts, _shared/seoUtils.ts)
ios/                — Capacitor iOS project
.specify/           — spec-kit (speckit) templates and scripts
```

### API layer (frontend)

`src/shared/api/httpClient.ts` exports `httpClient = { get, getPaginated, post, put, del }` and `ApiError`.

- Base URL is `VITE_API_BASE_URL`; it is empty in dev so the Vite proxy forwards `/api`.
- Injects the JWT from the auth store and **unwraps** the worker's `{ success, data, error }` envelope — callers get `data` directly.
- 401 → one deduplicated silent refresh via `POST /api/auth/refresh`, then retries; if refresh fails → `auth.logout()` + router navigation to `/login` (must go through the store, not just localStorage, or the guard loops).
- Never call `fetch` for app endpoints directly — go through `httpClient` (public third-party calls go through the worker's `/api/proxy/*`).

### Guest mode (important)

A guest (`auth.isGuest`) has no server account. `httpClient` sends every `/api/*` call **except** `/api/proxy/*`, `/api/gold/*` and `/api/otp-hub*` to `localDbMock()` in `src/shared/localDb.ts`, which stores everything in localStorage under `smart_note_guest_data`. Guest sessions expire after 7 days (router guard).

⇒ **Any new user-data endpoint needs a matching branch in `localDbMock`**, otherwise the feature silently breaks for guests (see commit `fix(savings): add guest-mode mock…`).

### Worker

- Routing is one long if-chain in `worker/src/index.ts`. Public routes come first (proxy, gold prices, auth, webhooks); then the JWT gate (`verifyJWT(token, env.JWT_SECRET)` → `userId`); then per-user routes calling `handleXxx(userId, request, env)`.
- Responses: `jsonResponse({ success: true, data })` / `errorResponse(message, status)`. CORS allow-list lives in `corsHeaders()` (FRONTEND_URL, localhost:3000/5173, `capacitor://`, `app://`, `http://127.0.0.1:*`) — add new origins there.
- **Storage is KV only** (`env.SMART_NOTE_KV`), whole JSON blobs per key: `users/_index`, `users/{id}/profile`, `users/{id}/pin`, `users/{id}/notes/_index`, `users/{id}/finance/wallets`, `users/{id}/finance/transactions`, … Read-modify-write is not atomic.
- **Free-tier KV budget**: keep background traffic near zero. There is exactly one cron (`*/15 * * * *`) which lists the current routine slot (`routines/slots/{HHmm}/{userId}`) and runs the weekly review. Do not add crons or per-request KV writes casually.
- `env.AI` = Workers AI binding (used by `ai.controller.ts`).
- Types shared with the frontend live in `worker/src/types/index.ts` and are imported as `../../worker/src/types` (e.g. `SavingsGoalData`). Changing them affects both sides.

### State & routing

- Pinia **setup stores**: `defineStore('name', () => { const items = ref([]); const loading = ref(false); async function fetch() {…}; return {…} })`. Stores own API calls; views call store actions.
- Route `meta`: `isPublic` (no auth, public layout), `requiresGuest` (login/landing — authenticated users are bounced), `parentRoute` (back-navigation target). Unauthenticated → `/landing`; first login → `/onboarding`.

### Editor

TipTap 3 in `src/components/editor/` (`RichEditor.vue` + slash menu, custom image node, AI panel). Note text for previews/search is derived with `deriveNoteText()` (`shared/utils/noteText.ts`).

- **`v-model` lags the editor by ~300ms on purpose**: `RichEditor` serializes (`getHTML()`) only after a typing pause, never per keystroke. Any code in `NoteDetailView` that reads `content` must call `syncEditor()` (= `editorRef.value?.flush()`) first, or it reads stale text.
- **Never call `editor.isActive()` / `editor.can()` / `editor.state` from a template**: `@tiptap/vue-3` makes `editor.state` reactive, so the component would re-render after every transaction (each keystroke and caret move). Toolbar/bubble state comes from the `toolState` snapshot, recomputed once per frame in `onTransaction`.
- Note body typography uses `--text-body` (calm body text); headings, `strong` and `mark` use `--text-primary`.

## Key Conventions

- **i18n**: every user-facing string goes in **both** `src/i18n/vi.ts` and `src/i18n/en.ts`, read with `t('…')`. `vi` is the default and fallback locale; the choice is persisted in localStorage `sn_locale` (`setLocale()`). Finance category names go through `categoryLabel(key)` (`constants/finance.ts`), never `t('categories.' + key)` inline.
- **Constants**: storage keys, cookie/header names and fixed URLs live in `src/constants/*` (e.g. `AUTH_TOKEN_KEY`), not inline.
- **Colors / theming**: theme tokens are defined in `assets/styles/base.css` (`:root` = dark, `[data-theme='light']`) and exposed to Tailwind there as `--color-*`. Don't add tokens to `variables.css` — it is not loaded app-wide, so values there have no effect. Use token classes (`bg-bg-surface`, `bg-bg-hover`, `text-text-primary`, `text-text-secondary`, `text-text-tertiary`, `text-accent`, `border-border-default`, `text-success|error|warning|info`). Don't hard-code hex for UI chrome; data palettes (categories, wallet brands) are the exception and live in `constants/`.
- **Styling**: Tailwind utility classes first; scoped `<style>` only for what Tailwind can't express (e.g. ProseMirror content).
- **Components**: `<script setup lang="ts">`, typed `defineProps`/`defineEmits`. Shared primitives first (`ConfirmDialog`, `CustomSelect`, `CustomDatePicker`, `CurrencyInput`, `AppSpinner`, toasts via the `ui` store).
- **Prettier** (`.prettierrc`): `semi: false`, `singleQuote: true`, `printWidth: 100`, `trailingComma: 'none'`, `singleAttributePerLine: true`, `prettier-plugin-tailwindcss` (class sorting).
- **Commits**: Conventional Commits, lowercase imperative subject with a scope — `feat(quick-add): …`, `fix(savings): …`, `perf(kv): …`, `refactor(components): …`. The body explains *why*.
- **Never commit** `.env*` or `worker/.dev.vars`. Worker secrets are set with `npx wrangler secret put <NAME>`.

## Environment

- Frontend: `.env.development` / `.env.production` → `VITE_API_BASE_URL`, `VITE_FRONTEND_URL`, `VITE_VAPID_PUBLIC_KEY`.
- Worker: `[vars]` in `worker/wrangler.toml` (`ENVIRONMENT`, `FRONTEND_URL`, `API_URL`) + secrets (e.g. `JWT_SECRET`); locally in `worker/.dev.vars` (template: `.dev.vars.example`).
- Local full stack: run `cd worker && npm run dev` (8787) and `npm run dev` (3000) side by side.

## AI docs

- `AGENTS.md` — tool-agnostic rules + code templates (read by Gemini/Kilo/Cursor/Codex; keep it in sync with this file).
- `docs/ai/QUICK_REFERENCE.md` — copy-paste snippets for the common patterns.
- `docs/ai/<stage>/` (`requirements`, `design`, `planning`, `implementation`, `testing`) — per-feature notes when a feature is big enough to need them.

---

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:

- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:

- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
