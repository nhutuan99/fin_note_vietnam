// FinNote · Tài chính hôm nay: chi tiêu hôm nay, vòng ngân sách tháng theo danh mục, giá vàng SJC và cổ phiếu từ server FinNote. Các khoản chi chỉ nằm trong widget.
const API = "https://smart-note-api.smart-note.workers.dev";
const BUDGET = 5000000;               // ngân sách chi mỗi tháng
const STOCKS = ["FPT", "VCB"];        // mã cổ phiếu theo dõi giá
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

const LEFT = { maxWidth: "infinity", frameAlign: "leading" }, MINE = { privacy: true, monospacedDigit: true };
// FinNote's look: a violet-black ground, the brand gradient pink to violet (--accent-gradient), its green and rose for up and down
const VIOLET = "#7C6FF7", PINK = "#F0709A", UP = "#34D399", OVER = "#FB7185", INK15 = "#FFFFFF1F", INK25 = "#FFFFFF40", VIOLET_SOFT = "#7C6FF766";
const KEY = { linear: ["#7C3AED", "#4B32D4"], from: "leading", to: "trailing" };            // deep royal violet, white holds at each stop
const TODAY = { linear: [VIOLET, PINK], from: "bottom", to: "top" };
const S = system({ ground: "#0B0A12", well: "#18161F", ink: "#FFFFFF", gray: "#A9A6BA", muted: "#8F8BA3", accent: VIOLET }), { t, second, root } = S;
const muted = (s, font = 13, o = {}) => t(s, font, "regular", { color: S.muted, ...o });

const NF = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const PRICE = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }), PCT = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const money = v => (v <= 0 ? "0đ" : v < 1e6 ? Math.round(v / 1000) + "k" : NF.format(v / 1e6) + "tr");   // 125k, 1,25tr
const pctOf = (now, before) => (now > 0 && before > 0 ? ((now - before) / before) * 100 : null);
const sayPct = p => (p > 0 ? "+" : "") + PCT.format(p) + "%";
const tone = p => (p == null ? S.muted : p >= 0.05 ? UP : p <= -0.05 ? OVER : S.gray);
// The expense categories of FinNote, all of them, in the app's order and colors (src/constants/finance.ts: EXPENSE_CATEGORIES)
const CATS = [
  { key: "food", name: "Ăn uống", icon: "fork-knife", color: "#F59E0B" },
  { key: "transport", name: "Di chuyển", icon: "car", color: "#3B82F6" },
  { key: "shopping", name: "Shopping", icon: "shopping-cart", color: "#EC4899" },
  { key: "entertainment", name: "Giải trí", icon: "film-slate", color: "#8B5CF6" },
  { key: "bills", name: "Hóa đơn", icon: "receipt", color: "#EF4444" },
  { key: "health", name: "Sức khỏe", icon: "heartbeat", color: "#14B8A6" },
  { key: "education", name: "Học tập", icon: "graduation-cap", color: "#6366F1" },
  { key: "rent", name: "Nhà/Thuê", icon: "house", color: "#78716C" },
  { key: "gift", name: "Quà tặng", icon: "gift", color: "#F43F5E" },
  { key: "bank_transfer", name: "Chuyển khoản", icon: "bank", color: "#0EA5E9" },
  { key: "bank_fee", name: "Phí ngân hàng", icon: "credit-card", color: "#64748B" },
  { key: "subscription", name: "Đăng ký dịch vụ", icon: "clipboard-text", color: "#A855F7" },
  { key: "other_expense", name: "Khác", icon: "push-pin", color: "#737373" },
  { key: "saving", name: "Tiết kiệm", icon: "piggy-bank", color: "#10B981" },
];
const AT = Object.fromEntries(CATS.map((c, i) => [c.key, i]));
// An entry is [amount, category key]. Older entries hold the index of the first 4 categories; a bare number counts as "Khác"
const OLD = ["food", "transport", "shopping", "other_expense"];
const valOf = e => (Array.isArray(e) ? e[0] : e), catOf = e => (!Array.isArray(e) ? "other_expense" : typeof e[1] === "number" ? OLD[e[1]] ?? "other_expense" : e[1]);
const sum = a => (a || []).reduce((x, y) => x + (typeof y === "number" ? y : valOf(y)), 0);
const dayList = (s, d) => (s.log || {})[d] || [];
const byCatOf = list => CATS.map(c => sum(list.filter(e => catOf(e) === c.key)));
// The category that the amounts log into: "ck" holds its key; "cat" (an index of the first 4) is read once for the widgets that had it
const curOf = s => AT[s.ck] ?? AT[OLD[s.cat]] ?? 0;
const STEPS = [1000, 10000, 100000];
const logEntry = (ctx, v) => {
  const d = dayOf(ctx.now, ctx.timeZone), log = ctx.state.log || {}, c = CATS[curOf(ctx.state)].key;
  log[d] = dayList(ctx.state, d).concat([[v, c]]);
  for (const k of Object.keys(log)) if (+k < d - 40) delete log[k];
  ctx.state.log = log;
};

// The FinNote logo, the app icon itself (public/images/logo-512.png on the FinNote site)
const LOGO = "https://finnote-f4n.pages.dev/images/logo-512.png";
// A tap on the logo and name opens FinNote in Safari: its login page, which goes on to the app when already signed in
const APP = "https://finnote-f4n.pages.dev/login";
const mark = d => Image(LOGO, { mode: "fill", width: d, height: d, cornerRadius: Math.round(d * 0.24), label: "FinNote" });
// 7 days: a bar for each day on 1 base line (a dot at 0), today in the brand gradient; the dashed line is the 7-day average
const history = (week, today, avg, w, h) => { const hi = Math.max(1, avg, ...week.map(x => x.v)), slot = w / 7, bw = Math.min(18, slot - 8);
  return ZStack({ align: "topLeading", width: w, height: h + 20 },
    HStack({ spacing: 0, width: w, align: "bottom" }, week.map(x => VStack({ spacing: 4, width: slot },
      ZStack({ align: "bottom", width: slot, height: h }, Capsule({ fill: x.d === today ? TODAY : x.v > 0 ? VIOLET_SOFT : INK25, width: bw, height: Math.max(bw, (x.v / hi) * h), privacy: true, accentable: x.d === today })),
      t(WEEKDAYS[partsOf(x.d).weekday], 13, x.d === today ? "semibold" : "regular", { color: x.d === today ? S.ink : S.muted, width: slot, textAlign: "center" })))),
    Path({ d: [["M", 0, 1 - avg / hi], ["L", 1, 1 - avg / hi]], stroke: S.muted, lineWidth: 1, dash: [3, 3], width: w, height: h, hidden: !avg, label: "Mức trung bình 7 ngày" })); };

const KEEP = ["undoStep", "closeCustom"];
widget = {
  layout: 2,
  initialState: { log: {}, cat: 0, ck: null, draft: null, mk: null },
  refreshMinutes: 30,
  timeline(ctx) { return midnights(ctx.now); },
  leftOut: { small: ["pick", "openCustom", "step", "logCustom", "refresh", ...KEEP], medium: ["refresh", ...KEEP], large: KEEP, extraLarge: KEEP },
  // Gold and stock prices from FinNote's public routes (no login); a price that fails keeps its last value
  async load(ctx) {
    const get = async (path, name) => { const r = await fetch(API + path);
      if (!r.ok) throw new Error("HTTP " + r.status + " for " + name + ": " + (await r.text()).slice(0, 200));
      const j = await r.json(); if (!j?.success || !j.data) throw new Error("No data for " + name); return j.data; };
    const [gold, ...stocks] = await Promise.allSettled([get("/api/gold/prices", "gold"), ...STOCKS.map(k => get("/api/proxy/stock-history?symbol=" + k + "&days=7", k))]);
    if (gold.status === "rejected" && stocks.every(r => r.status === "rejected")) throw gold.reason;
    const mk = ctx.state.mk || {}, today = dayOf(ctx.now, ctx.timeZone), sjc = gold.status === "fulfilled" ? (gold.value.items || []).find(i => i.code === "SJC") : null;
    if (sjc?.sell > 0) { const gh = mk.gh || {}; gh[today] = sjc.sell; for (const k of Object.keys(gh)) if (+k < today - 10) delete gh[k]; mk.gold = { buy: sjc.buy, sell: sjc.sell }; mk.gh = gh; }
    const st = mk.st || {};
    stocks.forEach((r, i) => { const h = r.status === "fulfilled" && Array.isArray(r.value.history) ? r.value.history.map(x => x.price).filter(v => v > 0) : [];
      if (h.length) st[STOCKS[i]] = { p: h[h.length - 1], prev: h.length > 1 ? h[h.length - 2] : null, h: h.slice(-7) }; });
    ctx.state.mk = { ...mk, st, at: ctx.now };
  },
  actions: {
    async refresh(ctx) { await widget.load(ctx); },
    async pick(ctx, args) { if (args?.k in AT) ctx.state.ck = args.k; },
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
    const s = ctx.state, f = ctx.family, cw = ctx.width - 40, col = { ...root, align: "leading", spacing: 0 };
    const today = dayOf(ctx.now, ctx.timeZone), list = dayList(s, today), total = sum(list), n = list.length;
    const week = Array.from({ length: 7 }, (_, k) => today - 6 + k).map(d => ({ d, v: sum(dayList(s, d)) }));
    // The average of the 7 days before today: 0 when there is no history yet
    const before = Array.from({ length: 7 }, (_, k) => sum(dayList(s, today - 1 - k))), avg = before.some(v => v > 0) ? sum(before) / 7 : 0;
    const over = avg > 0 && total > avg, pct = over ? Math.round(((total - avg) / avg) * 100) : 0;
    const say = long => { const plain = n + " khoản", full = plain + " · TB " + money(avg);
      return !n ? "Chưa có khoản" : over ? (pct < 1000 ? "+" + pct + "% so TB" : "Gấp " + Math.round(total / avg) + " lần TB") : long && avg && full.length <= 14 ? full : plain; };
    const verdict = (font, long) => HStack({ spacing: 4, privacy: true, ...LEFT },
      t(say(long), font, "regular", { color: over ? OVER : S.gray }), over ? Icon("trend-up", { font, color: OVER, label: "Cao hơn trung bình" }) : null);
    const big = (font, o = {}) => t(money(total), font, "bold", { contentTransition: "numericText", accentable: true, privacy: true, minScale: 0.6, ...o });
    // The month against the budget
    const q = partsOf(today), monthDays = Object.keys(s.log || {}).filter(k => { const p = partsOf(+k); return +k <= today && p.month === q.month && p.year === q.year; });
    const byMonth = byCatOf(monthDays.flatMap(k => s.log[k])), month = sum(byMonth), spent = month > BUDGET, used = Math.min(1, month / BUDGET);
    const share = Math.round((month / BUDGET) * 100) + "%";
    // The motif: the budget ring, filled by arcs in the category colors; the share stands in its middle
    const ring = (d, w, ...middle) => { let at = 0;
      const arcs = byMonth.map((v, i) => { if (!v) return null; const len = (used * v) / month, a = Circle({ trim: [at, at + Math.max(0.004, len - 0.012)], stroke: CATS[i].color, lineWidth: w, rotation: -90, width: d - w, height: d - w, privacy: true }); at += len; return a; });
      return ZStack({ width: d, height: d, label: "Ngân sách tháng" }, Circle({ trim: [0, 1], stroke: INK15, lineWidth: w, width: d - w, height: d - w }), arcs, VStack({ spacing: 6 }, middle)); };
    const inner = (font, word) => [t(share, font, "bold", { color: spent ? OVER : S.ink, privacy: true, minScale: 0.6, contentTransition: "numericText" }), muted(word, 15)];
    const cur = curOf(s);
    const undo = S.round("arrow-bend-up-left", "Hoàn tác khoản vừa ghi", "undo", {}, { hidden: !n });
    const key = (v, font = 15, h = 32) => Button({ action: "add", args: { v } }, t("+" + money(v), font, "semibold", { color: "#FFFFFF", height: h, maxWidth: "infinity", background: KEY, clip: "capsule" }));

    if (f === "small") {
      // A small ring: 1 arc of the month budget, the icon of the category that +50k logs into in its middle
      const mini = ZStack({ width: 34, height: 34, label: "Ngân sách tháng" }, Circle({ trim: [0, 1], stroke: INK15, lineWidth: 5, width: 29, height: 29 }),
        month ? Circle({ trim: [0, Math.max(0.01, used)], stroke: spent ? OVER : VIOLET, lineWidth: 5, lineCap: "round", rotation: -90, width: 29, height: 29, privacy: true }) : null,
        Icon(CATS[cur].icon, { font: 17, color: CATS[cur].color, style: "fill", label: "Ghi vào " + CATS[cur].name }));
      return VStack(col,
        HStack({ align: "top", spacing: 8, height: 36, maxWidth: "infinity" }, Link(APP, VStack({ align: "leading", spacing: 2, ...LEFT },
          HStack({ spacing: 4 }, mark(16), t("FinNote", 13, "semibold")), second("Đã chi", 15))), mini),
        big(34), Spacer({ minLength: 8 }), HStack({ spacing: 8, maxWidth: "infinity" }, key(50000, 15, 36), undo));
    }

    // Custom amount: steps add up in the draft, "Ghi" logs it; at 0 the same key closes it ("Huỷ")
    const draft = Array.isArray(s.draft) ? s.draft : null, dv = sum(draft);
    const draftRow = HStack({ spacing: 8, maxWidth: "infinity" }, STEPS.map(v => S.quiet("+" + money(v), "step", { v }, { maxWidth: "infinity", font: 13, padding: { horizontal: 6 } })),
      Button({ action: "logCustom" }, t(dv ? "Ghi" : "Huỷ", 13, "semibold", { color: "#FFFFFF", width: 56, height: 32, background: KEY, clip: "capsule" })));
    const typing = font => t("Nhập " + money(dv), font, "semibold", { contentTransition: "numericText", privacy: true, ...LEFT });
    // 1 key turns the category: it shows the one that the amounts log into
    const turn = Button({ action: "pick", args: { k: CATS[(cur + 1) % CATS.length].key } }, Icon(CATS[cur].icon, { font: 17, color: CATS[cur].color, style: "fill", width: 44, height: 32, background: S.well, clip: "capsule", label: "Danh mục " + CATS[cur].name }));
    const keys = draft ? draftRow : HStack({ spacing: 8, maxWidth: "infinity" }, turn, S.quiet("+20k", "add", { v: 20000 }, { maxWidth: "infinity", padding: { horizontal: 6 } }), key(50000), S.quiet("Nhập", "openCustom", {}, { width: 64, padding: 0 }), undo);

    if (f === "medium") return VStack(col,
      HStack({ align: "top", spacing: 16, height: 82, maxWidth: "infinity" }, ring(82, 10, ...inner(20, "tháng")),
        VStack({ align: "leading", spacing: 0, ...LEFT }, Link(APP, VStack({ align: "leading", spacing: 0, ...LEFT }, HStack({ spacing: 6, maxWidth: "infinity" }, second("Chi hôm nay", 15, LEFT), mark(18), t("FinNote", 13, "semibold")), big(28))), draft ? typing(15) : verdict(15, false))),
      Spacer({ minLength: 8 }), keys);

    // Prices: gold SJC per chỉ, its change since the last day seen; stocks against their last close, with their trend line
    const mk = s.mk || {}, gh = mk.gh || {}, days = Object.keys(gh).map(Number).filter(k => k <= today).sort((a, b) => a - b), lastDay = days.filter(k => k < today).pop();
    const marks = [{ head: "SJC · chỉ", v: mk.gold ? money(mk.gold.sell) : "–", p: mk.gold && lastDay ? pctOf(mk.gold.sell, gh[lastDay]) : null, h: days.map(k => gh[k]), none: "giá bán" },
      ...STOCKS.map(k => { const x = (mk.st || {})[k]; return { head: k, v: x ? PRICE.format(x.p * 1000) : "–", p: x ? pctOf(x.p, x.prev) : null, h: x?.h || [], none: "–" }; })];
    const tile = m => VStack({ align: "leading", spacing: 4, padding: 10, background: S.well, cornerRadius: 14, ...LEFT },
      second(m.head, 13), t(m.v, 15, "semibold", { monospacedDigit: true }),
      m.h.length > 1 ? Chart({ type: "line", data: m.h, color: tone(m.p), lineWidth: 2, smooth: true, xAxis: false, yAxis: false, fill: { from: 0.3, to: 0 }, height: 18, maxWidth: "infinity", label: "Xu hướng " + m.head })
        : Capsule({ fill: INK15, height: 2, maxWidth: "infinity", margin: { vertical: 8 } }),
      t(m.p == null ? m.none : sayPct(m.p), 13, "regular", { color: tone(m.p) }));
    const date = formatOf("vi-VN", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" }).format(new Date(today * DAY));
    const refresh = S.round("arrow-clockwise", "Làm mới giá", "refresh", {}, { frameAlign: "trailing" });
    const brand = corner => HStack({ spacing: 8, height: 32, maxWidth: "infinity" }, Link(APP, HStack({ spacing: 8, height: 32, ...LEFT }, mark(24), t("FinNote", 17, "semibold"))), second(date, 13, { fixedSize: true }), corner ? refresh : null);
    const main = (w, corner = true) => [brand(corner),
      HStack({ spacing: 16, height: 112, margin: { top: 10, bottom: 12 }, maxWidth: "infinity" }, ring(112, 12, ...inner(28, "ngân sách")),
        VStack({ align: "leading", spacing: 0, ...LEFT }, second("Đã chi hôm nay", 15), big(34), VStack({ padding: { top: 2 }, ...LEFT }, draft ? typing(15) : verdict(15, true)),
          t("Tháng " + money(month) + " / " + money(BUDGET), 13, "regular", { color: spent ? OVER : S.gray, privacy: true, padding: { top: 6 } }))),
      HStack({ spacing: 8, maxWidth: "infinity" }, marks.map(tile))];
    // Larger sizes: the last 7 days, and the month by category as the legend of the ring
    const week7 = (w, h, corner) => VStack({ align: "leading", spacing: 8, width: w }, HStack({ spacing: 8, height: corner ? 32 : 20, maxWidth: "infinity" },
      t("7 ngày qua", 15, "semibold", LEFT), avg ? second("TB " + money(avg), 13, { privacy: true }) : null, corner ? refresh : null), history(week, today, avg, w, h));
    const top = CATS.map((_, i) => i).sort((a, b) => byMonth[b] - byMonth[a] || a - b).slice(0, 6);
    const legend = VStack({ align: "leading", spacing: 8, maxWidth: "infinity" }, [[top[0], top[1]], [top[2], top[3]], [top[4], top[5]]].map(p => HStack({ spacing: 16, maxWidth: "infinity" }, p.map(i =>
      HStack({ spacing: 8, ...LEFT }, Circle({ fill: CATS[i].color, width: 8, height: 8 }), muted(CATS[i].name, 13, LEFT), t(money(byMonth[i]), 13, "semibold", { color: byMonth[i] ? S.ink : S.muted, ...MINE }))))));

    if (f === "large") return VStack(col, main(cw), Spacer({ minLength: 12 }), keys);
    if (f === "extraWide") { const half = (cw - 32) / 2;
      const facts = HStack({ spacing: 12, maxWidth: "infinity" }, [["Hôm qua", before[0]], ["TB 7 ngày", avg], ["7 ngày qua", sum(week.map(x => x.v))]].map(([l, v]) =>
        VStack({ align: "leading", spacing: 4, ...LEFT }, second(l, 13), t(money(v), 15, "semibold", MINE))));
      return HStack({ ...root, align: "top", spacing: 32 },
        VStack({ align: "leading", spacing: 0, width: half, maxHeight: "infinity" }, main(half, false), Spacer({ minLength: 12 }), keys),
        VStack({ align: "leading", spacing: 0, width: half, maxHeight: "infinity" }, week7(half, 92, refresh), VStack({ margin: { top: 16 } }, legend), Spacer({ minLength: 16 }), facts)); }
    return VStack(col, main(cw), VStack({ margin: { top: 16 } }, week7(cw, 60)), VStack({ margin: { top: 16 } }, legend), Spacer({ minLength: 12 }), keys);
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const total = sum(dayList(ctx.state, dayOf(ctx.now, ctx.timeZone)));
      return VStack({ spacing: 0 }, Text("Chi", { font: 13, color: "secondary" }), Text(money(total), { font: 17, weight: "bold", lineLimit: 1, minScale: 0.6, privacy: true })); },
    rectangular: ctx => { const s = ctx.state, today = dayOf(ctx.now, ctx.timeZone), q = partsOf(today);
      const month = sum(Object.keys(s.log || {}).filter(k => { const p = partsOf(+k); return +k <= today && p.month === q.month && p.year === q.year; }).map(k => sum(s.log[k])));
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" }, Text("Chi tiêu hôm nay", { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(money(sum(dayList(s, today))), { font: 15, lineLimit: 1, minScale: 0.6, privacy: true }),
        Text(month > BUDGET ? "Vượt ngân sách" : "Tháng còn " + money(BUDGET - month), { font: 15, lineLimit: 1, minScale: 0.6, color: "secondary", privacy: true })); },
    inline: ctx => Text("Chi hôm nay " + money(sum(dayList(ctx.state, dayOf(ctx.now, ctx.timeZone)))), { privacy: true }),
  },
};
