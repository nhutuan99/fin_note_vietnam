# FinNote · Tài chính — iPhone widget

A Claude Home Screen / Lock Screen widget that brings a few FinNote features to
the Home Screen:

- **Today's spending**: pick one of the 14 FinNote expense categories (keys, names
  and colors copied from `EXPENSE_CATEGORIES` in `src/constants/finance.ts`), tap an amount or build a
  custom one; today's total, compared with the 7-day average, and the last 7 days.
- **Month budget** (constant `BUDGET`, 5,000,000đ): a ring of what was spent this
  month, cut into the category colors, with the share in its middle.
- **Brand**: the real FinNote logo, loaded from
  `https://finnote-f4n.pages.dev/images/logo-512.png`, and the name "FinNote".
  A tap on the logo and name (with the total, in small and medium) opens
  `https://finnote-f4n.pages.dev/login` in Safari; signed-in users go on to the dashboard.
- **Market**: SJC gold (per chỉ) and stock prices (constant `STOCKS`: FPT, VCB)
  from the worker's public routes `/api/gold/prices` and
  `/api/proxy/stock-history` (no login). VNINDEX is not supported by that route.

Notes:

- Live widget: the Claude artifact at https://claude.ai/artifact/ViZh9iQWqxSmu5niCG5mLk.
  This folder is a copy of its source, not what the iPhone runs.
- Spending entries live only in the widget's own state on the phone. They are
  **not** synced with FinNote: account data (wallets, transactions, debts,
  reminders) needs a login token, which a widget must not hold.
- Adding, renaming or recoloring an expense category in the app does not reach the
  widget: update `CATS` in `widget.js` too.
- Renaming or changing those public worker routes breaks the market part of the widget.
  Moving or renaming `public/images/logo-512.png` breaks the logo.
- Needs iOS 26.4+ and the newest Claude app.

## Changing it

Ask Claude to change the widget (the iphone-widget-builder skill rebuilds,
checks and updates the artifact), then copy the new `widget.js` / `widget.json`
here. Editing these files alone changes nothing on the phone.
