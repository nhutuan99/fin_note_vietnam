# Chi tiêu hôm nay — iPhone widget

A Claude Home Screen / Lock Screen widget for logging today's spending: pick a
category (Ăn uống, Di chuyển, Shopping, Khác — names and colors from
`src/constants/finance.ts`), tap an amount, see today's total, the split by
category and the last 7 days. Colors follow the app's dark theme
(`src/assets/styles/base.css`).

- Live widget: the Claude artifact "Chi tiêu hôm nay" (https://claude.ai/artifact/ViZh9iQWqxSmu5niCG5mLk).
  This folder is a copy of its source, not what the iPhone runs.
- Data lives only in the widget's own state on the phone. It is **not** synced
  with FinNote: the transaction API needs a login token, which a widget must not hold.
- Needs iOS 26.4+ and the newest Claude app.

## Changing it

Ask Claude to change the widget (the iphone-widget-builder skill rebuilds,
checks and updates the artifact), then copy the new `widget.js` / `widget.json`
here. Editing these files alone changes nothing on the phone.
