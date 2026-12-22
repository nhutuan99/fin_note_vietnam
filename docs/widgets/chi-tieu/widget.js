// Chi tiêu hôm nay: bấm để ghi một khoản chi, xem tổng hôm nay và 7 ngày qua. Dữ liệu chỉ nằm trong widget.
const AMOUNTS = [10000, 20000, 50000, 100000, 200000, 500000];
const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

// from start.js, as they are
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });
// from parts.js, as it is
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o, hidden: undefined })),
    quiet: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o, hidden: undefined })),
    round: (icon, label, action, args, o) => Button({ action, args, hidden: o?.hidden }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o, hidden: undefined })),
    tile: (name, o = {}) => Icon(name, { font: 20, color: accent, width: 36, height: 36, background: well, cornerRadius: 12, ...o }),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    pair: (title, line, font = 15, o = {}) => VStack({ align: "leading", spacing: font > 13 ? 6 : 4, maxWidth: "infinity", frameAlign: "leading" }, t(title, font, "semibold", o), line ? t(line, font, "regular", { color: gray, ...o }) : null),
    chip: (value, font = 15, o = {}) => t(value, font, "bold", { color: ground, background: accent, cornerRadius: 10, height: 36, padding: { horizontal: 8 }, ...o }),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };

const P = (light, dark) => ({ light, dark }), LEFT = { maxWidth: "infinity", frameAlign: "leading" };
// FinNote's dark theme (src/assets/styles/base.css), in light and dark mode alike: black ground, violet accent
const ACCENT = "#7C6FF7", ACCENT_SOFT = "#7C6FF780", BUTTON = "#6D60F0", INK25 = "#FFFFFF40";
const S = system({ ground: "#000000", well: "#171717", ink: "#FFFFFF", gray: "#A3A3A3", muted: "#8C8C8C", accent: ACCENT }), { t, second, root } = S;
const muted = (s, font = 13, o = {}) => t(s, font, "regular", { color: S.muted, ...o });

const NF = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const money = v => (v <= 0 ? "0đ" : v < 1e6 ? Math.round(v / 1000) + "k" : NF.format(v / 1e6) + "tr");   // 125k, 1,25tr
// The expense categories of FinNote (src/constants/finance.ts), with their colors there
const CATS = [
  { key: "food", name: "Ăn uống", icon: "fork-knife", color: "#F59E0B" },
  { key: "transport", name: "Di chuyển", icon: "car", color: "#3B82F6" },
  { key: "shopping", name: "Shopping", icon: "shopping-cart", color: "#EC4899" },
  { key: "other_expense", name: "Khác", icon: "dots-three", color: "#A3A3A3" },
];
// An entry is [amount, category index]; a bare number (before categories) counts as "Khác"
const valOf = e => (Array.isArray(e) ? e[0] : e), catOf = e => (Array.isArray(e) ? e[1] : 3);
const sum = a => (a || []).reduce((x, y) => x + (typeof y === "number" ? y : valOf(y)), 0);
const dayList = (s, d) => (s.log || {})[d] || [];
const STEPS = [1000, 10000, 100000];
const logEntry = (ctx, v) => {
  const d = dayOf(ctx.now, ctx.timeZone), log = ctx.state.log || {}, c = CATS[ctx.state.cat] ? ctx.state.cat : 0;
  log[d] = dayList(ctx.state, d).concat([[v, c]]);
  for (const k of Object.keys(log)) if (+k < d - 40) delete log[k];
  ctx.state.log = log;
};

// The motif: a day is a bar on 1 base line; a day with no spending is a dot, today is solid violet
const bars = (days, today, w, h, bw) => { const hi = Math.max(1, ...days.map(x => x.v));
  return HStack({ spacing: (w - days.length * bw) / (days.length - 1), align: "bottom", width: w, height: h, privacy: true, label: "Chi tiêu 7 ngày qua" }, days.map(x =>
    Capsule({ fill: x.d === today ? ACCENT : x.v > 0 ? ACCENT_SOFT : INK25, width: bw, height: Math.max(bw, (x.v / hi) * h), accentable: x.d === today })));
};
const labels = (days, today, w, bw) => HStack({ spacing: (w - days.length * bw) / (days.length - 1), width: w }, days.map(x =>
  t(WEEKDAYS[partsOf(x.d).weekday], 13, x.d === today ? "semibold" : "regular", { color: x.d === today ? S.ink : S.muted, width: bw, textAlign: "center" })));

widget = {
  layout: 2,
  initialState: { log: {}, cat: 0, draft: null },
  refreshMinutes: 720,
  timeline(ctx) { return midnights(ctx.now); },
  leftOut: { small: ["pick", "openCustom", "step", "undoStep", "logCustom", "closeCustom"], medium: ["undoStep", "closeCustom"] },
  actions: {
    async pick(ctx, args) { if (CATS[args?.c]) ctx.state.cat = args.c; },
    async add(ctx, args) { logEntry(ctx, args?.v > 0 ? args.v : 50000); },
    // A custom amount: open, add steps (+1k, +10k, +100k), then log it as 1 entry
    async openCustom(ctx) { ctx.state.draft = []; },
    async step(ctx, args) { ctx.state.draft = (Array.isArray(ctx.state.draft) ? ctx.state.draft : []).concat(args?.v > 0 ? args.v : 1000); },
    async undoStep(ctx) { if (Array.isArray(ctx.state.draft)) ctx.state.draft = ctx.state.draft.slice(0, -1); },
    async logCustom(ctx) { const v = sum(ctx.state.draft); if (v > 0) logEntry(ctx, v); ctx.state.draft = null; },
    async closeCustom(ctx) { ctx.state.draft = null; },
    async undo(ctx) { const d = dayOf(ctx.now, ctx.timeZone), list = dayList(ctx.state, d); if (list.length) ctx.state.log[d] = list.slice(0, -1); },
  },
  render(ctx) {
    const s = ctx.state, f = ctx.family, cw = ctx.width - 40, ch = ctx.height - 40, col = { ...root, align: "leading", spacing: 0 };
    const today = dayOf(ctx.now, ctx.timeZone), list = dayList(s, today), total = sum(list), n = list.length;
    const week = Array.from({ length: 7 }, (_, k) => today - 6 + k).map(d => ({ d, v: sum(dayList(s, d)) })), week7 = sum(week.map(x => x.v));
    const lead = (font, line = 15) => VStack({ align: "leading", spacing: 2, ...LEFT },
      second("Đã chi hôm nay", 15),
      t(money(total), font, "bold", { contentTransition: "numericText", accentable: true, privacy: true, minScale: 0.8 }),
      second(n ? n + " khoản" : "Chưa có khoản", line, { padding: { top: 2 } }));
    const undo = S.round("arrow-bend-up-left", "Hoàn tác khoản vừa ghi", "undo", {}, { hidden: !n });
    const add = (v, o = {}) => S.quiet("+" + money(v), "add", { v }, { maxWidth: "infinity", ...o });
    const keys = (vs, last) => HStack({ spacing: 8, maxWidth: "infinity" }, vs.map(v => add(v, { padding: { horizontal: 6 } })), last);
    // Categories: the chosen one is filled violet; the amount keys log into it
    const cur = CATS[s.cat] ? s.cat : 0;
    const chip = (c, i, wide) => { const on = i === cur;
      return Button({ action: "pick", args: { c: i } }, HStack({ spacing: 6, height: 32, ...(wide ? { maxWidth: "infinity", padding: { horizontal: 12 } } : { width: 32 }), background: on ? BUTTON : S.well, clip: "capsule" },
        Icon(c.icon, { font: 17, color: on ? "#FFFFFF" : c.color, style: on ? "fill" : undefined, label: wide ? (on ? "Đang chọn" : "Chưa chọn") : (on ? "Đang chọn " : "Chọn ") + c.name }),
        wide ? t(c.name, 15, on ? "semibold" : "regular", { color: on ? "#FFFFFF" : S.ink, ...LEFT }) : null)); };
    const cats = wide => VStack({ spacing: 8, maxWidth: wide ? "infinity" : undefined }, [[0, 1], [2, 3]].map(p => HStack({ spacing: 8 }, p.map(i => chip(CATS[i], i, wide)))));
    if (f === "small") return VStack(col, lead(28, 13), Spacer({ minLength: 8 }),
      HStack({ spacing: 8, maxWidth: "infinity" }, Button({ action: "add", args: { v: 50000 } },
        HStack({ spacing: 6, height: 36, maxWidth: "infinity", background: BUTTON, clip: "capsule" },
          Icon(CATS[cur].icon, { font: 17, color: "#FFFFFF", style: "fill", label: CATS[cur].name }), t("+50k", 15, "semibold", { color: "#FFFFFF" }))), undo));
    // Custom amount: steps add up in the draft, "Ghi" logs it into the chosen category
    const draft = Array.isArray(s.draft) ? s.draft : null, dv = sum(draft);
    const stepKey = (v, font) => S.quiet("+" + money(v), "step", { v }, { maxWidth: "infinity", font, padding: { horizontal: 6 } });
    // At 0 it closes the draft ("Huỷ") where no own cancel button stands beside it
    const save = (font, o = {}, cancelAtZero = false) => Button({ action: "logCustom", hidden: !dv && !cancelAtZero },
      t(dv ? "Ghi " + money(dv) : cancelAtZero ? "Huỷ" : "Ghi", font, "semibold", { color: "#FFFFFF", height: 32, padding: { horizontal: 12 }, background: BUTTON, clip: "capsule", fixedSize: true, contentTransition: "numericText", ...o }));
    const other = S.quiet("Khác", "openCustom", {}, { width: 64, padding: 0 });
    if (f === "medium") return VStack(col,
      HStack({ align: "top", spacing: 12, maxWidth: "infinity" }, lead(28), cats(false)),
      Spacer({ minLength: 12 }),
      draft ? HStack({ spacing: 8, maxWidth: "infinity" }, STEPS.map(v => stepKey(v, 13)), save(13, { width: 88, padding: 0, fixedSize: false, minScale: 0.7 }, true))
        : HStack({ spacing: 8, maxWidth: "infinity" }, add(20000), add(50000), other, undo));
    const byCat = CATS.map((_, i) => sum(list.filter(e => catOf(e) === i)));
    const split = VStack({ align: "leading", spacing: 4, width: 130 }, CATS.map((c, i) => HStack({ spacing: 6, maxWidth: "infinity" },
      Icon(c.icon, { font: 13, color: c.color }), muted(c.name, 13, LEFT), t(money(byCat[i]), 13, "semibold", { privacy: true, monospacedDigit: true, color: byCat[i] ? S.ink : S.muted }))));
    const leadRow = HStack({ align: "top", spacing: 16, margin: { vertical: 12 }, maxWidth: "infinity" }, lead(34), split);
    const date = formatOf("vi-VN", { weekday: "long", day: "numeric", month: "numeric", timeZone: "UTC" }).format(new Date(today * DAY));
    const head = HStack({ spacing: 12, height: 44, align: "top", maxWidth: "infinity" },
      VStack({ align: "leading", spacing: 6, ...LEFT }, t("Chi tiêu", 17, "semibold"), second(date, 15)));
    // An outlined undo key, as wide as "Khác" and "Huỷ" under it, so the columns line up
    const back = (action, label, hidden) => Button({ action, hidden }, Icon("arrow-bend-up-left", { label, font: 17, color: S.ink, width: 64, height: 32,
      border: { color: { color: S.ink, opacity: 0.2 }, width: 1 }, clip: "capsule" }));
    const pads = (o = {}) => draft
      ? VStack({ spacing: 8, ...o }, HStack({ spacing: 8, maxWidth: "infinity" }, STEPS.map(v => stepKey(v, 15)), back("undoStep", "Bỏ bước vừa cộng", !draft.length)),
        HStack({ spacing: 8, maxWidth: "infinity" }, save(15, { maxWidth: "infinity", fixedSize: false }), S.quiet("Huỷ", "closeCustom", {}, { width: 64, padding: 0 })))
      : VStack({ spacing: 8, ...o }, keys(AMOUNTS.slice(0, 3), back("undo", "Hoàn tác khoản vừa ghi", !n)), keys(AMOUNTS.slice(3), other));
    const chart = (w, h, o) => VStack({ align: "leading", spacing: 6, ...o }, bars(week, today, w, h, 24), labels(week, today, w, 24));
    const month = sum(Object.keys(s.log || {}).filter(k => { const p = partsOf(+k), q = partsOf(today); return +k <= today && p.month === q.month && p.year === q.year; }).map(k => sum(s.log[k])));
    const facts = o => HStack({ spacing: 12, maxWidth: "infinity", ...o }, [["7 ngày", week7], ["Tháng này", month], ["TB/ngày", week7 / 7]].map(([l, v]) =>
      VStack({ align: "leading", spacing: 4, ...LEFT }, second(l, 13), t(money(v), 17, "semibold", { privacy: true, monospacedDigit: true }))));
    if (f === "large") return VStack(col, head, leadRow, cats(true), Spacer({ minLength: 16 }), pads());
    if (f === "extraWide") { const half = (cw - 32) / 2;
      return HStack({ ...root, align: "top", spacing: 32 },
        VStack({ align: "leading", spacing: 0, width: half, maxHeight: "infinity" }, head, leadRow, cats(true), Spacer({ minLength: 16 }), pads()),
        VStack({ align: "leading", spacing: 0, width: half, maxHeight: "infinity" }, facts({ margin: { bottom: 16 } }), chart(half, ch - 98))); }
    return VStack(col, head, leadRow, cats(true), facts({ margin: { top: 16 } }), chart(cw, ch - 403, { margin: { top: 16 } }),
      pads({ margin: { top: 16 } }));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const total = sum(dayList(ctx.state, dayOf(ctx.now, ctx.timeZone)));
      return VStack({ spacing: 0 }, Text("Chi", { font: 13, color: "secondary" }), Text(money(total), { font: 17, weight: "bold", lineLimit: 1, minScale: 0.6, privacy: true })); },
    rectangular: ctx => { const list = dayList(ctx.state, dayOf(ctx.now, ctx.timeZone));
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" }, Text("Chi tiêu hôm nay", { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(money(sum(list)), { font: 15, lineLimit: 1, minScale: 0.6, privacy: true }),
        Text(list.length ? list.length + " khoản" : "Chưa ghi khoản nào", { font: 15, lineLimit: 1, minScale: 0.6, color: "secondary" })); },
    inline: ctx => Text("Chi hôm nay " + money(sum(dayList(ctx.state, dayOf(ctx.now, ctx.timeZone)))), { privacy: true }),
  },
};
