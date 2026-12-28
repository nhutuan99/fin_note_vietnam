---
doc: knowledge
scanned_at: 2026-12-28
commit: 78e03ea
---

# Project knowledge
<!-- Pointers (path:line) over prose; keep it under ~250 lines. Rules for writing code live in
CLAUDE.md / AGENTS.md and are not repeated here. This repository can be read by anyone: never put
secrets, personal data or details of open security findings in this file. -->

## Product
- FinNote: personal finance + notes web app (PWA) for Vietnamese users; vi is the default language, en the second.
- Users: the owner first, plus outside users who register or try guest mode (owner, 2026-12-28). So stored data must stay readable after a change, and guest mode must keep working.
- Live site: https://finnote-f4n.pages.dev
- Domains: transactions and wallets, gold, stocks, funds, savings goals, debts, budget, routines (recurring entries), reminders, notes, bank-message auto-sync, OTP hub, iPhone widget.

## Stack and commands
| Purpose | Command | Notes |
|---|---|---|
| Install | `npm ci` and `cd worker && npm ci` | npm only; two lock files |
| Run front end | `npm run dev` | :3000, `/api` proxied to :8787 |
| Run worker | `cd worker && npm run dev` | :8787, local KV, reads `worker/.dev.vars` |
| Test | none | no test runner; see Quality bars |
| Type-check worker | `npx tsc --noEmit -p worker` | not part of the root build |
| Build | `npm run build` | `vue-tsc -b && vite build`; restore `tsconfig.tsbuildinfo` afterwards |
| Deploy front end | push to `main` | `.github/workflows/deploy.yml` → Cloudflare Pages project `finnote` |
| Deploy worker | `cd worker && npm run deploy` | manual, and before the front-end push when both change |

Vue 3.5, Vite 6, Pinia 2, Vue Router 4, vue-i18n 10, Tailwind 4, TipTap 3, Chart.js 4, Capacitor 8 · Cloudflare Worker + KV + Workers AI · TypeScript 5.7 (worker 5.9).

## Architecture map
```mermaid
flowchart LR
  View[views / modules] --> Store[Pinia stores] --> Http[httpClient]
  Http -- guest --> Local[localDbMock, localStorage]
  Http -- JWT --> Worker[handleRequest] --> Ctrl[controllers] --> KV[(Workers KV)]
  Cron[cron, 15 min] --> Svc[services] --> KV
  Widget[iPhone widget] -- widget key --> Worker
```
- Routes and guard: `src/router/index.ts:12`, guard at `:158`.
- API client: `src/shared/api/httpClient.ts` (guest switch `:28`, one shared silent refresh `:62`).
- Guest back end: `src/shared/localDb.ts`; an unhandled route logs a warning and returns `null` (end of file).
- Worker entry: `worker/src/index.ts:162` `handleRequest`; public routes, then the JWT gate `:288`, then per-user routes; `fetch` `:628`, cron `:656`.
- Cron runs three jobs: `runRoutineSlot` (`routine.service.ts:316`), `runAutoSaveCron` (`auto-save.service.ts:147`), `runWeeklyReviewSlot` (`weekly-review.service.ts:65`).
- Pages Functions: `functions/notes/shared/` and `functions/otp-hub.ts` (SEO/OG pages).
- Service worker: `public/sw.js`; answers from cache first, except `/widgets/`, which always comes from the network.

## Domain glossary
| Term | Meaning | Where in code |
|---|---|---|
| Wallet | money account; may hold gold instead of cash | `worker/src/types/index.ts:91` |
| Transaction | income or expense entry | `worker/src/types/index.ts:71` |
| Pending transfer | transaction waiting for the user to resolve it as a transfer | `worker/src/types/index.ts:28`, `finance.controller.ts:476` |
| Routine / occurrence | recurring entry and one dated instance (pending, confirmed, skipped, auto, missed) | `worker/src/types/index.ts:346`, `:374` |
| Savings goal | target with deposits, withdrawals and auto-save | `worker/src/types/index.ts:222` |
| Quick-add prefs | last tab, wallet and category of the quick-add popup, and the weekly review schedule | `worker/src/types/index.ts:165` |
| Widget key | read-only key for `GET /api/widget/summary`, and for `GET /api/widget/home` (the app owner's account only); one per user, only its SHA-256 is stored | `worker/src/controllers/widget.controller.ts` |
| Chỉ | gold unit used for holdings and prices | `gold-price.service.ts:110` |

## Data and APIs
**Workers KV** holds whole JSON blobs; there are no migrations and read-modify-write is not atomic.

| Key | Holds |
|---|---|
| `users/_index` | email → user id |
| `users/{id}/profile`, `/pin`, `/push_subscriptions`, `/notifications` | account |
| `users/{id}/notes/_index`, `/notes/{noteId}`; `shared_notes/{noteId}` | notes and shared notes |
| `users/{id}/finance/{wallets,transactions,budget,pending,pending_transfers,request_history}` | money |
| `users/{id}/{stocks,funds,savings,reminders,routines,routine_occurrences,quick_add}` | per domain |
| `users/{id}/widget-key`, `widget-keys/{hash}` | widget access |
| `users/{id}/sms-key` | salt of the auto-sync link key; exists only after the user replaced the link |
| `routines/slots/{HHmm}/{userId}` | cron index |
| `public/{gold,stocks,funds}/…` | price caches |
| `otp_hub/{codes,subscribers,settings}`, `contact_feedbacks/list` | shared lists |

**Only in the browser (localStorage), not synced between devices**
- Debts: `finnote_debts` (`src/stores/debt.ts:5`).
- Budget: `finnote_budget` (`src/views/BudgetView.vue:18`, read by `MonthSummaryCard.vue:53`). The Budget page also sends the total to `PUT /api/finance/budget` with its month, only for the iPhone widgets; the app itself never reads that copy back, and a budget set in onboarding is sent when the Budget page is next opened.
- Theme, hidden balances, locale and other view preferences (`src/stores/ui.ts`).

**API**: no spec file; the route list is `worker/src/index.ts:168-615`. Envelope `{ success, data, error }`.
**Auth**: HMAC JWT, access 15 min, refresh 30 days (`worker/src/utils/jwt.ts:12`, `:37`); Google sign-in; PIN for the app lock. The API gate takes access tokens only (`verifyAccessToken`).
**SMS auto-sync link**: `?userId=…&key=fns_…`; the key is an HMAC of the user id and salt with `JWT_SECRET` (`worker/src/controllers/sms-key.controller.ts`), so rotating `JWT_SECRET` invalidates every link. `LEGACY_SMS_LINK_UNTIL` marks when the transition code and its notice can be removed.
**Environment names**: `JWT_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `GEMINI_API_KEY`, `FRONTEND_URL`, `API_URL` (`worker/src/types/index.ts:1`).

## UI
- No design file: the tokens and components in the code are the reference (owner, 2026-12-28).
- Tokens: `src/assets/styles/base.css` (dark default, `[data-theme='light']`). Shared parts: `src/components/ui/`.
- Screens: `/` dashboard, `/transactions`, `/transactions/add`, `/wallets`, `/planning` (hub for `/routines`, `/budget`, `/savings`, `/subscriptions`, `/debts`, `/reminders`, `/stocks`), `/notes`, `/notes/:id`, `/settings`, `/auto-sync`; public: `/landing`, `/login`, `/notes/shared/:id`, `/otp-hub`.
- `/subscriptions` stores nothing: it guesses subscriptions from repeated expenses (`src/views/SubscriptionsView.vue:22`).
- Editor: `src/components/editor/RichEditor.vue`; read its rules in CLAUDE.md before touching it.
- iPhone widgets: `public/widgets/finnote-scriptable.js` and, for the owner's account, `public/widgets/finnote-home.js` with `public/widgets/art/` (both run in the Scriptable app), settings in `src/modules/settings/components/SettingsWidget.vue`, notes in `docs/widgets/chi-tieu/README.md`.

## Conventions
- Conventional Commits with a scope; work lands on `main`.
- When a task is done and reviewed: stop and wait. Commit, push and worker deploy happen only when the owner asks (owner, 2026-12-28).
- Present a plan before editing code; answer in Vietnamese.
- Every new per-user endpoint needs a branch in `localDbMock` and both i18n files.
- No feature flags, except the user's own `sn_enable_stocks` switch (`src/stores/ui.ts:63`).

## Quality bars
- CI: `npm ci && npm run build` on pull requests; nothing checks the worker.
- No automated tests. Acceptance criteria are verified by the build, the worker type-check, scripts against a local worker and the running app.
- Must work well on: iPhone, Safari or installed PWA (owner, 2026-12-28). Desktop layout exists; Android and the Capacitor app are not a stated target.
- No Mac is available, so the Capacitor app cannot be built here, and there is no iPhone to test on in this environment: list device checks for the owner.
- KV free tier: keep writes and background work near zero; one cron only.

## External knowledge
| Source | Link | What it covers | Last checked |
|---|---|---|---|
| Entrade | https://services.entrade.com.vn | stock prices and history | not checked |
| Fmarket | https://api.fmarket.vn | fund NAV and list | not checked |
| PNJ, vang.today | https://edge-api.pnj.io · https://www.vang.today | gold prices | not checked |
| Open-Meteo | https://api.open-meteo.com | weather and air quality | not checked |
| ExchangeRate-API | https://api.exchangerate-api.com | USD rates | not checked |
| Resend | https://api.resend.com | email | not checked |
| Google OAuth | https://accounts.google.com | sign-in | not checked |

All addresses are in `worker/src/constants/api.ts` and `src/constants/api.ts`.

## Risk areas
- Large files: `StocksView.vue` (1148 lines), `RoutinesView.vue` (1052), `NoteDetailView.vue` (894), `RemindersView.vue` (886); `worker/src/index.ts` is one route chain where order matters.
- `src/shared/localDb.ts` can drift from the worker: nothing compares them.
- KV writes can overwrite each other when two requests change the same blob (transactions, wallets).
- Account deletion removes a fixed key list (`auth.controller.ts:135`); a new per-user key must be added there.
- Security-sensitive: `worker/src/utils/{jwt,crypto}.ts`, `auth`, `pin`, `webhook`, `notification`, `otp-hub` and `widget` controllers. Treat changes here as the critical lane.
- Service worker caching: users can keep an old asset for one visit after a deploy.
- Bank-message parsing (`notification.controller.ts`) depends on each bank's wording.

## Lessons learned
- 2026-12: the service worker served an old widget script right after a deploy; `/widgets/` now skips the cache (`78e03ea`).
- 2026-12: Cloudflare edges can serve a mix of old and new files for a minute or two after a deploy; compare several times in a row before calling it live.

## Unknowns
- KV usage against the free-tier limits, and the number of active users.
- Whether budget and debts are meant to stay on one device.
- Whether the OTP hub is still in use.
