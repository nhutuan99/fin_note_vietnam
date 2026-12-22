// FinNote widget for Scriptable (https://scriptable.app) — your real FinNote spending on the iPhone Home Screen.
//
// Setup: in Scriptable make a new script and paste this file. Then FinNote → Settings → Security
// → iPhone widget → "Create widget key" and copy it. Run this script in the Scriptable app: a key
// on the clipboard is filled in, tap Save (it is kept in Scriptable's Keychain, never in this
// file). Then add a Scriptable widget to the Home Screen, edit it and choose this script.
// A key pasted into the widget's Parameter field is saved too when none is saved yet: clear
// that field after the first refresh, since iOS keeps it in plain text. Run the script again in
// the app to change or remove the key.
//
// The key can only read a summary (totals by day, month and category, wallet total).
// Revoke it any time in FinNote's Settings.

const API = 'https://smart-note-api.smart-note.workers.dev/api/widget/summary'
const SITE = 'https://finnote-f4n.pages.dev/'
const LOGO_URL = SITE + 'images/logo-512.png'
const KEY_NAME = 'finnote_widget_key'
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

// 125k, 1,25tr, 0đ
const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const money = (v) => (!(v > 0) ? '0đ' : v < 1e6 ? Math.round(v / 1000) + 'k' : NF.format(v / 1e6) + 'tr')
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

async function keyMenu() {
  const has = Keychain.contains(KEY_NAME)
  if (!has) return askKey()
  const a = new Alert()
  a.title = 'FinNote widget'
  a.addAction('Xem trước widget')
  a.addAction('Đổi khoá')
  a.addDestructiveAction('Xoá khoá khỏi máy')
  a.addCancelAction('Đóng')
  const i = await a.present()
  // A cancelled change keeps the key already saved
  if (i === 1) return (await askKey()) ?? Keychain.get(KEY_NAME)
  if (i === 2) {
    Keychain.remove(KEY_NAME)
    if (fm.fileExists(CACHE)) fm.remove(CACHE)
    const done = new Alert()
    done.title = 'Đã xoá khoá'
    done.message = 'Nếu bạn từng dán khoá vào ô Parameter của widget, hãy xoá cả ở đó, nếu không widget sẽ lưu lại khoá đó.'
    done.addAction('OK')
    await done.present()
    return null
  }
  return i === 0 ? Keychain.get(KEY_NAME) : undefined
}

// ── Data ──
// { state: 'ok' | 'nokey' | 'badkey' | 'offline', data, at }
async function loadData(key) {
  if (!key) return { state: 'nokey' }
  const cached = fm.fileExists(CACHE) ? JSON.parse(fm.readString(CACHE)) : null
  try {
    const req = new Request(API + '?date=' + localDate(new Date()))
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
  const share = m.budget > 0 ? Math.round((m.expense / m.budget) * 100) + '%' : money(m.expense)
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
  if (family !== 'small' && res.at) {
    const when = new Date(res.at)
    text(h, (res.state === 'offline' ? 'Offline · ' : '') + pad(when.getHours()) + ':' + pad(when.getMinutes()), 11, C.muted)
  }
}

function message(w, title, line) {
  w.addSpacer()
  text(w, title, 15, C.ink, 'semibold')
  w.addSpacer(4)
  const t = text(w, line, 12, C.gray)
  t.lineLimit = 3
  w.addSpacer()
}

function build(res, img, family) {
  const w = new ListWidget()
  w.backgroundColor = C.ground
  w.setPadding(14, 16, 14, 16)
  w.url = SITE
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000)
  header(w, img, res, family)
  if (res.state === 'nokey') {
    message(w, 'Chưa có khoá', 'Mở app Scriptable, bấm vào script này để chạy và dán khoá.')
    return w
  }
  if (res.state === 'badkey') {
    message(w, 'Khoá không hợp lệ', 'Tạo khoá mới trong FinNote → Cài đặt → Bảo mật, rồi chạy lại script.')
    return w
  }
  if (!res.data) {
    message(w, 'Không tải được', 'Kiểm tra kết nối mạng. Widget sẽ thử lại sau.')
    return w
  }
  const d = res.data
  const m = d.month
  const over = m.budget > 0 && m.expense > m.budget
  const monthLine = m.budget > 0 ? (over ? 'Vượt ngân sách ' + money(m.expense - m.budget) : 'Còn ' + money(m.budget - m.expense) + ' tháng này') : 'Tháng ' + money(m.expense)

  if (family === 'small') {
    w.addSpacer(8)
    text(w, 'Đã chi hôm nay', 12, C.gray)
    const big = text(w, money(d.today.expense), 28, C.ink, 'bold')
    big.minimumScaleFactor = 0.6
    w.addSpacer()
    const row = w.addStack()
    row.centerAlignContent()
    row.addImage(ring(d, 44, 6)).imageSize = new Size(44, 44)
    row.addSpacer(8)
    const col = row.addStack()
    col.layoutVertically()
    text(col, d.today.count + ' khoản', 12, C.gray)
    const ml = text(col, monthLine, 11, over ? C.over : C.muted)
    ml.lineLimit = 2
    return w
  }

  w.addSpacer(10)
  const top = w.addStack()
  top.centerAlignContent()
  const rs = family === 'large' ? 110 : 92
  top.addImage(ring(d, rs, family === 'large' ? 12 : 10)).imageSize = new Size(rs, rs)
  top.addSpacer(14)
  const col = top.addStack()
  col.layoutVertically()
  text(col, 'Đã chi hôm nay', 13, C.gray)
  const big = text(col, money(d.today.expense), family === 'large' ? 34 : 28, C.ink, 'bold')
  big.minimumScaleFactor = 0.6
  text(col, d.today.count ? d.today.count + ' khoản' : 'Chưa có khoản', 13, C.gray)
  col.addSpacer(4)
  text(col, monthLine, 12, over ? C.over : C.muted)
  text(col, 'Ví ' + money(d.wallets.total), 12, C.muted)

  if (family === 'medium') return w

  w.addSpacer(14)
  text(w, '7 ngày qua', 13, C.ink, 'semibold')
  w.addSpacer(6)
  w.addImage(week(d, 300, 70)).imageSize = new Size(300, 70)
  w.addSpacer(12)
  const rows = m.byCategory.slice(0, 4)
  if (!rows.length) text(w, 'Chưa có khoản chi tháng này', 12, C.muted)
  for (const x of rows) {
    const r = w.addStack()
    r.centerAlignContent()
    const dot = r.addText('●')
    dot.font = Font.systemFont(9)
    dot.textColor = catColor(x.category)
    r.addSpacer(8)
    text(r, catName(x.category), 13, C.gray)
    r.addSpacer()
    text(r, money(x.total), 13, C.ink, 'semibold')
    w.addSpacer(5)
  }
  w.addSpacer()
  return w
}

// ── Run ──
let key = Keychain.contains(KEY_NAME) ? Keychain.get(KEY_NAME) : null
// A key typed into the widget's Parameter field (Edit Widget) is saved when none is saved yet, so
// a key changed or removed in the app is not written back by the next widget refresh
const param = cleanKey(args.widgetParameter)
if (validKey(param) && !key) key = saveKey(param)
if (config.runsInApp) {
  const picked = await keyMenu()
  if (picked === undefined) {
    Script.complete()
    return
  }
  key = picked
}
const family = config.widgetFamily || 'medium'
const res = await loadData(key)
const widget = build(res, await logo(), family)
if (config.runsInWidget) Script.setWidget(widget)
else if (family === 'small') await widget.presentSmall()
else if (family === 'large') await widget.presentLarge()
else await widget.presentMedium()
Script.complete()
