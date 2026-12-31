# FinNote · Tài chính — iPhone widget

A Claude Home Screen / Lock Screen widget that brings a few FinNote features to
the Home Screen:

- **Today's spending**: pick one of the 14 FinNote expense categories (keys, names
  and colors copied from `EXPENSE_CATEGORIES` in `src/constants/finance.ts`), tap an amount or build a
  custom one; today's total, compared with the 7-day average, and the last 7 days.
- **Month budget** (constant `BUDGET`, 5,000,000đ): on a night sky, a ridge climbs with what
  was spent this month, day by day, and the cat sits on today. The dashed line is an even
  pace to the budget; the ridge turns warm above it. A bar shows the month by category.
- **Brand**: the real FinNote logo, loaded from
  `https://finnote-f4n.pages.dev/images/logo-512.png`, and the name "FinNote".
  A tap on the logo and name opens
  `https://finnote-f4n.pages.dev/login` in Safari; signed-in users go on to the dashboard.
- **Market**: SJC gold (per chỉ) and stock prices (constant `STOCKS`: FPT, VCB)
  from the worker's public routes `/api/gold/prices` and
  `/api/proxy/stock-history` (no login). VNINDEX is not supported by that route.

Notes:

- Live widget: the Claude artifact at https://claude.ai/artifact/ViZh9iQWqxSmu5niCG5mLk.
  This folder is a copy of its source, not what the iPhone runs.
- Spending entries live only in the widget's own state on the phone. They are
  **not** synced with FinNote: account data (wallets, transactions, debts,
  reminders) needs a login token, which a widget must not hold. For the real
  account data, use the Scriptable widget below.
- Adding, renaming or recoloring an expense category in the app does not reach the
  widget: update `CATS` in `widget.js` too.
- Renaming or changing those public worker routes breaks the market part of the widget.
  Moving or renaming `public/images/logo-512.png` breaks the logo, and
  `public/widgets/art/*` the sky, the coin and the cat (the homepage widget uses the cat too).
- Needs iOS 26.4+ and the newest Claude app.

## Changing it

Ask Claude to change the widget (the iphone-widget-builder skill rebuilds,
checks and updates the artifact), then copy the new `widget.js` / `widget.json`
here. Editing these files alone changes nothing on the phone.

# Scriptable widget — the real account data

A second widget, for the free [Scriptable](https://scriptable.app) app, that shows
the user's own FinNote data: today's spending, the month against the app's budget,
total assets, cash, gold, stocks, funds, the last 7 days and the month by category.

- **What it shows**: run the script in Scriptable → "Chọn thông tin hiển thị". The choice
  is kept on the phone (`finnote-widget-prefs.json`) and holds for every FinNote widget
  there. Small shows the first 2 items, medium up to 5 (6 with no budget ring), large as
  many as fit. A kind the user holds none of is left out; `—` means it could not be read.
- **Hiding amounts**: the eye on medium and large opens Scriptable and hides them, or asks
  whether to show them once or again on the widget. Small has a single tap target (it
  opens FinNote), so use the script's menu. Percentages stay. The Home Screen follows only
  when iOS next refreshes the widget: Scriptable has no known way to force that.
- **`≈`** before a gain or loss: some positions had no live price and count at the buy price.

- **Script**: `public/widgets/finnote-scriptable.js`, served at
  `https://finnote-f4n.pages.dev/widgets/finnote-scriptable.js` (`/widgets/*` is listed
  in `public/_redirects` so the SPA fallback does not answer it). Settings → Security →
  iPhone widget copies it to the clipboard.
- **Key**: Settings → Security → iPhone widget makes a read-only key `fnw_…` (64 hex).
  It is shown once. "Copy script with key" fills it into the script's empty
  `BUILT_IN_KEY` line in the browser, so the pasted script works with no key prompt; the
  public file never holds a key. (Keep that line as `const BUILT_IN_KEY = ''`:
  `SettingsWidget.vue` looks for it.) The script also saves the key in Scriptable's
  Keychain, so later updates can use "Copy script without key". With no key in the
  script, it asks for one.
  The worker stores only its SHA-256: `widget-keys/{hash}` → user, and
  `users/{id}/widget-key` (hash, last 4, date). 1 key per user: a new key retires the
  old one, and deleting the account removes it.
- **API** (`worker/src/controllers/widget.controller.ts`):
  - `GET /api/widget/summary?date=YYYY-MM-DD` with `Authorization: Bearer fnw_…`.
    Public route (before the JWT gate). `date` is the phone's local date. Reads only
    (5 KV reads: key index, user key, transactions, budget, wallets; a gold wallet adds
    the shared gold price cache) and returns totals only, no transaction text. Internal
    transfers are not counted; gold wallets use today's price, as in the app.
    `&assets=1` (sent only when an asset item is chosen) adds `assets`: net worth, cash,
    gold, stocks and funds, with no symbols. It costs 2 more KV reads and the market
    prices, for the 12 largest symbols and within 4 s; the others count at the buy price.
  - `GET / POST / DELETE /api/widget/key` (JWT): status, create or rotate, revoke.
- The worker is deployed by hand: `cd worker && npm run deploy`.
- After a change to the script, users copy and paste it into Scriptable again. The key and
  their choices stay on the phone.
- Adding a category in the app: also add it to `CATS` in the script, or it shows
  the raw key in gray.

# Home widget (the owner's account only)

A third widget, also for Scriptable: the FinNote homepage in short, as glass cards on a night sky.

- **What it shows**
  - Small: net worth, the bar of its parts, this month's spending with its ridge.
  - Medium: net worth, the gain or loss of stocks and funds, the bar; the month's card with the cat
    and today's spending.
  - Large: all of that with the 4 parts in numbers, then 3 cards: income and what is left; today and
    the last 7 days; the budget as a ring with what may still be spent each day (without a budget the
    savings goal, else the daily average). Under them, as room allows (usually 1 or 2), some of: large transfers
    waiting for an answer, a reminder within 2 days, the savings goal, the top category, a later
    reminder. The smallest phones show only the urgent ones.
- **The picture is the data**: the bright ridge is this month's running spending, violet while it
  is below the same day of last month and rose when above. The cat (a dot in small, and where it has no room) sits at today.
  The hills and the dotted line behind are last month.
- **Script**: `public/widgets/finnote-home.js`. The cards are drawn on the phone; the logo and the
  cat are files of the site, loaded once and kept on the phone. A changed picture needs a new file
  name in `ART`, or phones keep the old one. If a picture cannot be loaded the widget goes without
  it. No number is ever inside a picture.
  Not checked yet: how the cards look on tinted and clear Home Screens.
- **Who may use it**: `GET /api/widget/home?date=YYYY-MM-DD` takes the same widget key and then
  checks on the server that the account is the owner's (403 for others). Settings shows the
  choice "Homepage / Basic" only to that account (`home` in `GET /api/widget/key`). Besides
  totals it returns the name of 1 savings goal and the title of the next reminder.
- **Calls**: the FinNote home widgets of a phone share 1 answer for 14 minutes, so 3 sizes usually
  cost 1 call and not 3: about 100 calls a day at most, some 1,200 KV reads. Running the script always asks anew.
- **Cost**: 11 KV reads per call (12 with a gold wallet) and the prices of at most 12 symbols, each within 4 s; then
  the last known gold value and the buy prices count. It writes nothing to the user's data.
- **Key**: shared with the other script (Scriptable's Keychain). A key inside the pasted
  script is saved there once the server has accepted it; one typed in is saved at once.
- **Budget**: the app keeps the budget on the device. The Budget page sends a copy with its month
  to the server, and a widget shows it in that month only.
- Hidden amounts, the offline copy and the kept pictures are this script's own files
  (`finnote-home-*`), so the 2 scripts can run side by side.
