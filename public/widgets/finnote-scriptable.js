// FinNote widget for Scriptable (https://scriptable.app) — your real FinNote spending on the iPhone Home Screen.
//
// Setup: FinNote → Settings → Security → iPhone widget → "Create widget key", then "Copy script
// with key". Paste it into a new script in Scriptable, add a Scriptable widget to the Home Screen,
// edit it and choose this script. A copy with your key in it is yours alone: do not share it.
//
// Run it in the Scriptable app to choose what the widget shows or to hide the amounts. To change
// the key, paste a new copy over this one.
//
// With a copy that has no key: run it and paste the key, which is kept in Scriptable's Keychain
// (its menu can change or remove it). A key pasted into the widget's Parameter field is saved too
// when none is saved yet: clear that field after the first refresh, since iOS keeps it in plain text.
//
// The key can only read a summary (totals by day, month and category, and the totals of your
// wallets, gold, stocks and funds).
// Revoke it any time in FinNote's Settings.

const API = 'https://smart-note-api.smart-note.workers.dev/api/widget/summary'
const SITE = 'https://finnote-f4n.pages.dev/'
const LOGO_URL = SITE + 'images/logo-512.png'
const KEY_NAME = 'finnote_widget_key'
// Filled in by FinNote's "Copy script with key", on the user's own device. Empty in the public file
const BUILT_IN_KEY = ''
const REFRESH_MINUTES = 15

// FinNote's look: violet-black ground, its violet and pink, green/rose for good/bad
const C = {
  ground: new Color('#0B0A12'),
  well: new Color('#18161F'),
  ink: Color.white(),
  gray: new Color('#A9A6BA'),
  muted: new Color('#8F8BA3'),
  violet: new Color('#7C6FF7'),
  pink: new Color('#F0709A'),
  over: new Color('#FB7185'),
  good: new Color('#34D399'),
  track: new Color('#FFFFFF', 0.12)
}
// The expense categories of FinNote (src/constants/finance.ts: EXPENSE_CATEGORIES)
const CATS = {
  food: ['Ăn uống', '#F59E0B'],
  transport: ['Di chuyển', '#3B82F6'],
  shopping: ['Shopping', '#EC4899'],
  entertainment: ['Giải trí', '#8B5CF6'],
  bills: ['Hóa đơn', '#EF4444'],
  health: ['Sức khỏe', '#14B8A6'],
  education: ['Học tập', '#6366F1'],
  rent: ['Nhà/Thuê', '#78716C'],
  gift: ['Quà tặng', '#F43F5E'],
  bank_transfer: ['Chuyển khoản', '#0EA5E9'],
  bank_fee: ['Phí ngân hàng', '#64748B'],
  subscription: ['Đăng ký dịch vụ', '#A855F7'],
  other_expense: ['Khác', '#737373'],
  saving: ['Tiết kiệm', '#10B981']
}
const catName = (k) => (CATS[k] ? CATS[k][0] : k)
const catColor = (k) => new Color(CATS[k] ? CATS[k][1] : '#737373')
const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

const fm = FileManager.local()
const CACHE = fm.joinPath(fm.documentsDirectory(), 'finnote-widget-cache.json')
const LOGO = fm.joinPath(fm.documentsDirectory(), 'finnote-logo.png')
const PREFS = fm.joinPath(fm.documentsDirectory(), 'finnote-widget-prefs.json')

// ── What to show ──
const ITEMS = {
  today: 'Chi hôm nay',
  budget: 'Ngân sách tháng',
  total: 'Tổng tài sản (ví + chứng khoán + quỹ)',
  cash: 'Tiền trong ví (không gồm vàng)',
  gold: 'Vàng',
  stocks: 'Chứng khoán',
  funds: 'Quỹ',
  week: '7 ngày qua (cỡ lớn)',
  categories: 'Danh mục chi nhiều (cỡ lớn)'
}
const ASSETS = ['total', 'cash', 'gold', 'stocks', 'funds']
const DEFAULT_SHOW = ['today', 'budget', 'total', 'gold', 'stocks', 'week', 'categories']
const prefs = { hidden: false, show: DEFAULT_SHOW }
try {
  if (fm.fileExists(PREFS)) Object.assign(prefs, JSON.parse(fm.readString(PREFS)))
} catch (e) {}
if (!Array.isArray(prefs.show)) prefs.show = DEFAULT_SHOW
const savePrefs = () => fm.writeString(PREFS, JSON.stringify(prefs))
const shows = (id) => prefs.show.includes(id)

// 125k, 1,25tr, 1,25 tỷ, -300k, 0đ
const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const money = (v) => {
  if (v < 0) return '-' + money(-v)
  if (!(v > 0)) return '0đ'
  return v < 1e6 ? Math.round(v / 1000) + 'k' : v < 1e9 ? NF.format(v / 1e6) + 'tr' : NF.format(v / 1e9) + ' tỷ'
}
// Every amount on the widget goes through here, so that hiding misses none
let hidden = prefs.hidden
const secret = (s) => (hidden ? '******' : s)
const amt = (v) => secret(money(v))
const pad = (n) => String(n).padStart(2, '0')
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// ── Key ──
const cleanKey = (s) => String(s || '').replace(/\s+/g, '')
const validKey = (s) => /^fnw_[0-9a-f]{64}$/.test(s)

function saveKey(key) {
  Keychain.set(KEY_NAME, key)
  if (fm.fileExists(CACHE)) fm.remove(CACHE)
  return key
}

// Asks until a well-formed key is saved or the person cancels. A key already on the clipboard
// (FinNote's copy button) is filled in, in a plain field so the person sees what was pasted.
async function askKey() {
  const clip = cleanKey(Pasteboard.paste())
  let value = validKey(clip) ? clip : ''
  let hint = value
    ? 'Đã điền sẵn khoá vừa sao chép từ FinNote. Bấm Lưu.'
    : 'Dán khoá tạo trong FinNote → Cài đặt → Bảo mật → Widget iPhone.'
  for (;;) {
    const a = new Alert()
    a.title = 'Khoá widget FinNote'
    a.message = hint
    a.addTextField('fnw_…', value)
    a.addAction('Lưu')
    a.addCancelAction('Huỷ')
    if ((await a.present()) === -1) return null
    const key = cleanKey(a.textFieldValue(0))
    if (validKey(key)) return saveKey(key)
    value = ''
    hint = 'Đây không phải khoá widget: khoá bắt đầu bằng fnw_ và dài 68 ký tự. Trong FinNote bấm nút sao chép cạnh khoá, rồi dán lại.'
  }
}

// Resolves to the key to preview the widget with (null: none), or undefined to stop
async function menu() {
  if (!Keychain.contains(KEY_NAME)) return askKey()
  const a = new Alert()
  a.title = 'FinNote widget'
  a.addAction('Xem trước widget')
  a.addAction('Chọn thông tin hiển thị')
  a.addAction(prefs.hidden ? 'Hiện số tiền' : 'Ẩn số tiền')
  // A key in the script itself is changed by pasting a new copy of the script
  if (!validKey(BUILT_IN_KEY)) {
    a.addAction('Đổi khoá')
    a.addDestructiveAction('Xoá khoá khỏi máy')
  }
  a.addCancelAction('Đóng')
  const i = await a.present()
  if (i === -1) return undefined
  if (i === 1) await chooseItems()
  if (i === 2 && !(await setHidden(!prefs.hidden))) return undefined
  // A cancelled change keeps the key already saved
  if (i === 3) await askKey()
  if (i === 4) {
    Keychain.remove(KEY_NAME)
    if (fm.fileExists(CACHE)) fm.remove(CACHE)
    const done = new Alert()
    done.title = 'Đã xoá khoá'
    done.message = 'Nếu bạn từng dán khoá vào ô Parameter của widget, hãy xoá cả ở đó, nếu không widget sẽ lưu lại khoá đó.'
    done.addAction('OK')
    await done.present()
    return null
  }
  return Keychain.get(KEY_NAME)
}

async function chooseItems() {
  const table = new UITable()
  table.showSeparators = true
  const draw = () => {
    table.removeAllRows()
    const head = new UITableRow()
    head.height = 64
    head.addText('Chọn thông tin hiển thị', 'Bấm để bật hoặc tắt. Mục bạn không có (ví dụ không giữ vàng) sẽ không hiện.')
    table.addRow(head)
    for (const id of Object.keys(ITEMS)) {
      const row = new UITableRow()
      row.dismissOnSelect = false
      row.addText((shows(id) ? '✅  ' : '⬜️  ') + ITEMS[id])
      row.onSelect = () => {
        // Kept in the order of ITEMS, which is the order on the widget
        prefs.show = Object.keys(ITEMS).filter((x) => (x === id ? !shows(id) : shows(x)))
        savePrefs()
        draw()
        table.reload()
      }
      table.addRow(row)
    }
  }
  draw()
  await table.present()
  // These 2 are only on the large widget, so that is the size to preview
  if (shows('week') || shows('categories')) family = 'large'
}

// Hiding is done at once. Showing always asks, since any link can open this script. False: cancelled
async function setHidden(hide) {
  if (!hide) {
    const a = new Alert()
    a.title = 'Hiện số tiền?'
    a.message = 'Widget ngoài màn hình chính đổi theo khi iOS làm mới nó, có thể sau vài phút.'
    a.addAction('Chỉ xem một lần')
    a.addAction('Hiện lại trên widget')
    a.addCancelAction('Huỷ')
    const i = await a.present()
    if (i === -1) return false
    hidden = false
    if (i === 0) return true
  }
  hidden = prefs.hidden = hide
  savePrefs()
  return true
}

// ── Data ──
// { state: 'ok' | 'nokey' | 'badkey' | 'offline', data, at }
async function loadData(key) {
  if (!key) return { state: 'nokey' }
  const cached = fm.fileExists(CACHE) ? JSON.parse(fm.readString(CACHE)) : null
  try {
    const assets = ASSETS.some(shows) ? '&assets=1' : ''
    const req = new Request(API + '?date=' + localDate(new Date()) + assets)
    req.headers = { Authorization: 'Bearer ' + key }
    req.timeoutInterval = 10
    const body = await req.loadJSON()
    const status = req.response.statusCode
    if (status === 401) return { state: 'badkey' }
    if (status !== 200 || !body || !body.success) throw new Error('HTTP ' + status)
    const fresh = { data: body.data, at: Date.now() }
    fm.writeString(CACHE, JSON.stringify(fresh))
    return { state: 'ok', ...fresh }
  } catch (e) {
    return cached ? { state: 'offline', ...cached } : { state: 'offline' }
  }
}

async function logo() {
  try {
    if (fm.fileExists(LOGO)) return fm.readImage(LOGO)
    const img = await new Request(LOGO_URL).loadImage()
    fm.writeImage(LOGO, img)
    return img
  } catch (e) {
    return null
  }
}

// ── Drawing ──
// A ring: the month budget, cut into the category colors (or, with no budget, the month's split)
function ring(d, size, width) {
  const ctx = new DrawContext()
  ctx.size = new Size(size, size)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const r = (size - width) / 2
  const c = size / 2
  const arc = (from, to, color) => {
    const p = new Path()
    const steps = Math.max(2, Math.ceil((to - from) * 120))
    const pts = []
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + 2 * Math.PI * (from + ((to - from) * i) / steps)
      pts.push(new Point(c + r * Math.cos(a), c + r * Math.sin(a)))
    }
    p.addLines(pts)
    ctx.addPath(p)
    ctx.setStrokeColor(color)
    ctx.setLineWidth(width)
    ctx.strokePath()
  }
  arc(0, 1, C.track)
  const m = d.month
  const base = m.budget > 0 ? Math.max(m.budget, m.expense) : m.expense
  let at = 0
  if (base > 0) {
    for (const x of m.byCategory) {
      const len = x.total / base
      if (len > 0.004) arc(at, at + Math.max(0.003, len - 0.01), catColor(x.category))
      at += len
    }
  }
  const over = m.budget > 0 && m.expense > m.budget
  const share = m.budget > 0 ? Math.round((m.expense / m.budget) * 100) + '%' : amt(m.expense)
  ctx.setTextAlignedCenter()
  ctx.setFont(Font.boldSystemFont(size * 0.2))
  ctx.setTextColor(over ? C.over : C.ink)
  ctx.drawTextInRect(share, new Rect(0, size * 0.33, size, size * 0.26))
  ctx.setFont(Font.systemFont(size * 0.11))
  ctx.setTextColor(C.muted)
  ctx.drawTextInRect(m.budget > 0 ? 'ngân sách' : 'tháng này', new Rect(0, size * 0.57, size, size * 0.16))
  return ctx.getImage()
}

// 7 days: a bar for each day on 1 base line, today in FinNote's violet
function week(d, w, h) {
  const ctx = new DrawContext()
  ctx.size = new Size(w, h)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const label = 16
  const hi = Math.max(1, ...d.week.map((x) => x.expense))
  const slot = w / 7
  const bw = Math.min(16, slot - 10)
  d.week.forEach((x, i) => {
    const isToday = x.date === d.date
    const bh = Math.max(bw, (x.expense / hi) * (h - label - 4))
    const p = new Path()
    p.addRoundedRect(new Rect(i * slot + (slot - bw) / 2, h - label - bh, bw, bh), bw / 2, bw / 2)
    ctx.addPath(p)
    ctx.setFillColor(isToday ? C.violet : x.expense > 0 ? new Color('#7C6FF7', 0.4) : C.track)
    ctx.fillPath()
    const [y, mo, da] = x.date.split('-').map(Number)
    ctx.setTextAlignedCenter()
    ctx.setFont(isToday ? Font.semiboldSystemFont(11) : Font.systemFont(11))
    ctx.setTextColor(isToday ? C.ink : C.muted)
    ctx.drawTextInRect(WEEKDAYS[new Date(y, mo - 1, da).getDay()], new Rect(i * slot, h - label + 2, slot, label))
  })
  return ctx.getImage()
}

// ── Layout ──
function text(stack, s, size, color = C.ink, weight = 'regular') {
  const t = stack.addText(s)
  t.font = weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size)
  t.textColor = color
  t.lineLimit = 1
  return t
}

// The eye says what it does (set=hide or set=show), as the widget can be older than the prefs
function eye(h, family) {
  const e = h.addStack()
  e.size = new Size(34, 24)
  e.centerAlignContent()
  const link = URLScheme.forRunningScript()
  e.url = link + (link.includes('?') ? '&' : '?') + 'set=' + (hidden ? 'show' : 'hide') + '&family=' + family
  const i = e.addImage(SFSymbol.named(hidden ? 'eye.slash' : 'eye').image)
  i.imageSize = new Size(18, 14)
  i.tintColor = C.gray
}

function header(w, img, res, family) {
  const h = w.addStack()
  h.centerAlignContent()
  if (img) {
    const i = h.addImage(img)
    i.imageSize = new Size(18, 18)
    i.cornerRadius = 5
    h.addSpacer(6)
  }
  text(h, 'FinNote', 13, C.ink, 'semibold')
  h.addSpacer()
  if (family === 'small') return
  if (res.at) {
    const when = new Date(res.at)
    text(h, (res.state === 'offline' ? 'Offline · ' : '') + pad(when.getHours()) + ':' + pad(when.getMinutes()), 11, C.muted)
  }
  // A small widget has 1 tap target, which opens FinNote
  if (res.data) eye(h, family)
}

function message(w, title, line) {
  w.addSpacer()
  text(w, title, 15, C.ink, 'semibold')
  w.addSpacer(4)
  const t = text(w, line, 12, C.gray)
  t.lineLimit = 3
  w.addSpacer()
}

// 2 cây 5 chỉ
function goldQty(chi) {
  const cay = Math.floor(chi / 10)
  const rest = Math.round((chi - cay * 10) * 100) / 100
  return [cay && cay + ' cây', (rest || !cay) && NF.format(rest) + ' chỉ'].filter(Boolean).join(' ')
}

// { label, value, sub, color } of an item, or null when the user holds none of it
function tile(id, d) {
  const m = d.month
  if (id === 'today') {
    return { label: 'Đã chi hôm nay', value: amt(d.today.expense), sub: d.today.count ? d.today.count + ' khoản' : 'Chưa có khoản' }
  }
  if (id === 'budget') {
    if (!(m.budget > 0)) return { label: 'Đã chi tháng này', value: amt(m.expense), sub: 'Chưa đặt ngân sách' }
    const left = m.budget - m.expense
    const used = 'Đã chi ' + Math.round((m.expense / m.budget) * 100) + '%'
    return left < 0
      ? { label: 'Vượt ngân sách', value: amt(-left), sub: used, color: C.over }
      : { label: 'Còn tháng này', value: amt(left), sub: used }
  }
  const label = { total: 'Tổng tài sản', cash: 'Tiền trong ví', gold: 'Vàng', stocks: 'Chứng khoán', funds: 'Quỹ' }[id]
  // Not read (an older offline copy, or the server could not): not the same as holding none
  if (!d.assets) return { label, value: '—', sub: 'Chưa tải được' }
  const x = d.assets[id]
  if (x === null) return null
  if (id === 'total' || id === 'cash') return { label, value: amt(x), sub: id === 'total' ? 'Ví và đầu tư' : 'Không gồm vàng' }
  if (id === 'gold') return { label, value: amt(x.value), sub: secret(goldQty(x.qtyChi)) }
  if (x.estimated === 'all' || !(x.cost > 0)) return { label, value: amt(x.value), sub: 'Theo giá mua' }
  const gain = x.value - x.cost
  const pct = (gain < 0 ? '-' : '+') + NF.format(Math.round(Math.abs(gain / x.cost) * 1000) / 10) + '%'
  return {
    label,
    value: amt(x.value),
    // ≈: a live price is missing for some of them, so these count at the buy price
    sub: (x.estimated === 'part' ? '≈ ' : '') + (hidden ? pct : (gain < 0 ? '' : '+') + money(gain) + ' ' + pct),
    subColor: gain < 0 ? C.over : C.good
  }
}

// 1 line of text at the start of its column
function line(col, s, size, color, weight) {
  const row = col.addStack()
  const t = text(row, s, size, color, weight)
  t.minimumScaleFactor = 0.6
  row.addSpacer()
}

const TILE_W = 96
const TILE_H = 45
// Tiles in rows of `columns`, all of 1 width, so that the columns line up
function grid(parent, tiles, columns) {
  for (let r = 0; r < tiles.length; r += columns) {
    if (r) parent.addSpacer(4)
    const row = parent.addStack()
    for (let c = 0; c < columns; c++) {
      if (c) row.addSpacer()
      const col = row.addStack()
      col.layoutVertically()
      col.size = new Size(TILE_W, TILE_H)
      const t = tiles[r + c]
      if (!t) {
        col.addSpacer()
        continue
      }
      line(col, t.label, 11, C.gray)
      line(col, t.value, 16, t.color || C.ink, 'bold')
      line(col, t.sub, 10, t.subColor || C.muted)
    }
  }
}

function build(res, img, family) {
  const w = new ListWidget()
  w.backgroundColor = C.ground
  w.setPadding(12, 16, 12, 16)
  w.url = SITE
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000)
  header(w, img, res, family)
  if (res.state === 'nokey') {
    message(w, 'Chưa có khoá', 'Mở app Scriptable, bấm vào script này để chạy và dán khoá.')
    return w
  }
  if (res.state === 'badkey') {
    const next = validKey(BUILT_IN_KEY) ? 'dán lại script kèm khoá.' : 'chạy lại script và đổi khoá.'
    message(w, 'Khoá không hợp lệ', 'Tạo khoá mới trong Cài đặt của FinNote, rồi ' + next)
    return w
  }
  if (!res.data) {
    message(w, 'Không tải được', 'Kiểm tra kết nối mạng. Widget sẽ thử lại sau.')
    return w
  }
  const d = res.data
  const m = d.month
  const ids = prefs.show.filter((id) => ITEMS[id] && id !== 'week' && id !== 'categories')
  const tiles = ids.map((id) => ({ id, ...tile(id, d) })).filter((t) => t.label)
  const isLarge = family !== 'small' && family !== 'medium'
  if (!tiles.length && !(isLarge && (shows('week') || shows('categories')))) {
    if (shows('week') || shows('categories')) message(w, 'Cần widget cỡ lớn', '7 ngày qua và danh mục chi chỉ hiện ở cỡ lớn.')
    else message(w, 'Chưa có gì để hiện', 'Chạy script trong app Scriptable, bấm "Chọn thông tin hiển thị".')
    return w
  }

  if (family === 'small') {
    const [a, b] = tiles
    w.addSpacer(8)
    line(w, a.label, 12, C.gray)
    line(w, a.value, 26, a.color || C.ink, 'bold')
    if (!b || b.id !== 'budget') line(w, a.sub, 11, a.subColor || C.muted)
    w.addSpacer()
    if (!b) return w
    const row = w.addStack()
    row.centerAlignContent()
    if (b.id === 'budget') {
      row.addImage(ring(d, 44, 6)).imageSize = new Size(44, 44)
      row.addSpacer(8)
    }
    const col = row.addStack()
    col.layoutVertically()
    line(col, b.label, 11, C.gray)
    line(col, b.value, 15, b.color || C.ink, 'semibold')
    return w
  }

  // The budget is a ring, beside 4 tiles in 2 columns. With no ring: 3 columns
  const hasRing = tiles.some((t) => t.id === 'budget')
  const rest = tiles.filter((t) => t.id !== 'budget')
  let used = 24 + 4
  w.addSpacer(4)
  if (hasRing) {
    const size = 90
    const top = w.addStack()
    top.centerAlignContent()
    top.addImage(ring(d, size, 10)).imageSize = new Size(size, size)
    top.addSpacer(12)
    const side = top.addStack()
    side.layoutVertically()
    // With few other items there is room for the budget in words too
    grid(side, rest.length < 4 ? [...rest.slice(0, 1), tiles.find((t) => t.id === 'budget'), ...rest.slice(1)] : rest.slice(0, 4), 2)
    used += 94
  } else if (rest.length) {
    grid(w, rest, 3)
    used += Math.ceil(rest.length / 3) * (TILE_H + 4)
  }
  if (!isLarge) {
    w.addSpacer()
    return w
  }

  const more = hasRing ? rest.slice(4) : []
  if (more.length) {
    w.addSpacer(8)
    grid(w, more, 3)
    used += 8 + TILE_H
  }
  if (shows('week')) {
    const h = more.length ? 48 : 64
    w.addSpacer(10)
    text(w, '7 ngày qua', 13, C.ink, 'semibold')
    w.addSpacer(4)
    w.addImage(week(d, 288, h)).imageSize = new Size(288, h)
    used += 30 + h
  }
  if (shows('categories')) {
    // As many rows as fit in the smallest large widget (about 300 pt inside)
    const rows = m.byCategory.slice(0, Math.max(0, Math.min(8, Math.floor((290 - used) / 21))))
    w.addSpacer(10)
    if (!m.byCategory.length) text(w, 'Chưa có khoản chi tháng này', 12, C.muted)
    for (const x of rows) {
      const r = w.addStack()
      r.centerAlignContent()
      const dot = r.addText('●')
      dot.font = Font.systemFont(9)
      dot.textColor = catColor(x.category)
      r.addSpacer(8)
      text(r, catName(x.category), 13, C.gray)
      r.addSpacer()
      text(r, amt(x.total), 13, C.ink, 'semibold')
      w.addSpacer(5)
    }
  }
  w.addSpacer()
  return w
}

// ── Run ──
let key = Keychain.contains(KEY_NAME) ? Keychain.get(KEY_NAME) : null
// Saved too, so that a later copy of the script without the key goes on working
if (validKey(BUILT_IN_KEY) && key !== BUILT_IN_KEY) key = saveKey(BUILT_IN_KEY)
// A key typed into the widget's Parameter field (Edit Widget) is saved when none is saved yet, so
// a key changed or removed in the app is not written back by the next widget refresh
const param = cleanKey(args.widgetParameter)
if (validKey(param) && !key) key = saveKey(param)
let family = config.widgetFamily || 'medium'
if (config.runsInApp) {
  // Opened by the eye on the widget, or run by hand
  const { set, family: from } = args.queryParameters || {}
  const byEye = key && (set === 'hide' || set === 'show')
  if (byEye && ['medium', 'large', 'extraLarge'].includes(from)) family = from
  const picked = byEye ? ((await setHidden(set === 'hide')) ? key : undefined) : await menu()
  if (picked === undefined) {
    Script.complete()
    return
  }
  key = picked
}
const res = await loadData(key)
const widget = build(res, await logo(), family)
if (config.runsInWidget) Script.setWidget(widget)
else if (family === 'medium') await widget.presentMedium()
else await widget.presentLarge()
Script.complete()
