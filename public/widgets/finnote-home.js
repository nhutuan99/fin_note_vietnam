// FinNote home widget for Scriptable (https://scriptable.app): the FinNote homepage on the iPhone.
//
// Only the account of FinNote's owner may use it: the server answers any other account with 403,
// and those use finnote-scriptable.js. It holds no data and no key: every number comes from
// GET /api/widget/home, asked with your own read-only widget key.
//
// Setup: FinNote → Settings → Security → iPhone widget → "Create widget key", then "Copy script
// with key", and paste it into a script in Scriptable. If the other FinNote script already saved a
// key on this iPhone, a copy without the key works too: they share it.
//
// The picture is the data. The bright ridge is what you spent this month, day by day, and the cat
// sits at today. The hills behind it, and the dotted line, are last month.

const API = 'https://smart-note-api.smart-note.workers.dev/api/widget/home'
const SITE = 'https://finnote-f4n.pages.dev/'
const KEY_NAME = 'finnote_widget_key'
// Filled in by FinNote's "Copy script with key", on the user's own device. Empty in the public file
const BUILT_IN_KEY = ''
const REFRESH_MINUTES = 15

const C = {
  ground: new Color('#07050F'),
  ink: Color.white(),
  gray: new Color('#C2BED6'),
  muted: new Color('#9893B0'),
  violet: new Color('#A79BFF'),
  over: new Color('#FF8597'),
  good: new Color('#4ADEAB'),
  warn: new Color('#FFC861'),
  track: new Color('#FFFFFF', 0.14)
}
// The parts of the net worth, in the order of the bar
const PARTS = [
  ['cash', 'Tiền', '#8F83FF', 'wallets'],
  ['gold', 'Vàng', '#FFC857', 'wallets'],
  ['stocks', 'Cổ phiếu', '#46C8F0', 'stocks'],
  ['funds', 'Quỹ', '#F57FB4', 'stocks']
]
// The expense categories of FinNote (src/constants/finance.ts: EXPENSE_CATEGORIES)
const CATS = {
  food: '🍔 Ăn uống',
  transport: '🚕 Di chuyển',
  shopping: '🛒 Shopping',
  entertainment: '🎬 Giải trí',
  bills: '🧾 Hóa đơn',
  health: '🩺 Sức khỏe',
  education: '🎓 Học tập',
  rent: '🏡 Nhà/Thuê',
  gift: '🎁 Quà tặng',
  bank_transfer: '🏦 Chuyển khoản',
  bank_fee: '💳 Phí ngân hàng',
  subscription: '📋 Đăng ký dịch vụ',
  other_expense: '📌 Khác',
  saving: '🐷 Tiết kiệm'
}

const fm = FileManager.local()
const file = (name) => fm.joinPath(fm.documentsDirectory(), name)
const CACHE = file('finnote-home-cache.json')
const PREFS = file('finnote-home-prefs.json')
// Name on the phone → address. A changed picture needs a new name here
const ART = {
  logo: ['finnote-logo.png', 'images/logo-512.png'],
  sky: ['finnote-home-sky-1.jpg', 'widgets/art/sky.jpg'],
  moon: ['finnote-home-moon-1.png', 'widgets/art/moon.png'],
  cat: ['finnote-home-mit-1.png', 'widgets/art/mit.png']
}

const readFile = (path) => {
  try {
    return fm.fileExists(path) ? JSON.parse(fm.readString(path)) : null
  } catch (e) {
    return null
  }
}
let hidden = !!readFile(PREFS)?.hidden

// 125k, 1,25tr, 1,25 tỷ, -300k, 0đ
const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const money = (v) => {
  if (v < 0) return '-' + money(-v)
  if (!(v > 0)) return '0đ'
  return v < 1e6 ? Math.round(v / 1000) + 'k' : v < 1e9 ? NF.format(v / 1e6) + 'tr' : NF.format(v / 1e9) + ' tỷ'
}
// Every amount on the widget goes through here, so that hiding misses none
const amt = (v) => (hidden ? '••••' : money(v))
const pct = (x) => NF.format(Math.abs(x) < 1 ? Math.round(x * 1000) / 10 : Math.round(x * 100)) + '%'
const short = (s, most) => (s.length > most ? s.slice(0, most - 1).trimEnd() + '…' : s)
const pad = (n) => String(n).padStart(2, '0')
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const sum = (list) => list.reduce((s, v) => s + v, 0)

// ── Key ──
const cleanKey = (s) => String(s || '').replace(/\s+/g, '')
const validKey = (s) => /^fnw_[0-9a-f]{64}$/.test(s)

function saveKey(key) {
  Keychain.set(KEY_NAME, key)
  if (fm.fileExists(CACHE)) fm.remove(CACHE)
  return key
}

// Asks until a well-formed key is saved or the person cancels
async function askKey() {
  const clip = cleanKey(Pasteboard.paste())
  let value = validKey(clip) ? clip : ''
  let hint = 'Dán khoá tạo trong FinNote → Cài đặt → Bảo mật → Widget iPhone.'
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
    hint = 'Đây không phải khoá widget: khoá bắt đầu bằng fnw_ và dài 68 ký tự.'
  }
}

// Hiding is done at once. Showing always asks, since any link can open this script
async function setHidden(hide) {
  if (!hide) {
    const a = new Alert()
    a.title = 'Hiện số tiền?'
    a.message = 'Widget ngoài màn hình chính đổi theo khi iOS làm mới nó, có thể sau vài phút.'
    a.addAction('Hiện lại')
    a.addCancelAction('Huỷ')
    if ((await a.present()) === -1) return
  }
  hidden = hide
  fm.writeString(PREFS, JSON.stringify({ hidden }))
}

// ── Data ──
// { state: 'ok' | 'nokey' | 'badkey' | 'notowner' | 'offline', data, at }
async function loadData(key) {
  if (!key) return { state: 'nokey' }
  try {
    const req = new Request(API + '?date=' + localDate(new Date()))
    req.headers = { Authorization: 'Bearer ' + key }
    req.timeoutInterval = 12
    const body = await req.loadJSON()
    const status = req.response.statusCode
    if (status === 401) return { state: 'badkey' }
    if (status === 403) return { state: 'notowner' }
    if (status !== 200 || !body || !body.success) throw new Error('HTTP ' + status)
    const fresh = { data: body.data, at: Date.now() }
    fm.writeString(CACHE, JSON.stringify(fresh))
    return { state: 'ok', ...fresh }
  } catch (e) {
    return { state: 'offline', ...readFile(CACHE) }
  }
}

// The pictures are loaded once and kept. One that fails is left out: no number is in them
async function loadArt() {
  const art = {}
  await Promise.all(
    Object.entries(ART).map(async ([id, [name, address]]) => {
      try {
        const path = file(name)
        if (!fm.fileExists(path)) {
          const req = new Request(SITE + address)
          req.timeoutInterval = 10
          const data = await req.load()
          if (req.response.statusCode !== 200 || !Image.fromData(data)) return
          fm.write(path, data)
        }
        art[id] = fm.readImage(path)
      } catch (e) {}
    })
  )
  return art
}

// ── The picture ──
// The widget's size in points, by the width of the screen. A wrong guess only scales the picture
function sizeOf(family) {
  const s = Device.screenSize()
  const w = Math.min(s.width, s.height)
  const h = Math.max(s.width, s.height)
  const [small, wide, tall] =
    w >= 428 ? [170, 364, 382] : w >= 414 ? [169, 360, 379] : w >= 390 ? [158, 338, 354] : h >= 780 ? [155, 329, 345] : [148, 321, 324]
  return { w: family === 'small' ? small : wide, h: family === 'large' ? tall : small }
}

const mix = (a, b, t) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t).toString(16).padStart(2, '0')).join('')
const along = (stops, t) => {
  const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1)
  return mix(stops[Math.floor(x)], stops[Math.floor(x) + 1], x % 1)
}

// A smooth line through running totals, which never dips below an earlier day
function smooth(points) {
  const n = points.length
  const slope = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x))
  const m = points.map((_, i) => {
    if (i === 0) return slope[0]
    if (i === n - 1) return slope[n - 2]
    const [a, b] = [slope[i - 1], slope[i]]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  const out = [points[0]]
  for (let i = 0; i < n - 1; i++) {
    const [p, q] = [points[i], points[i + 1]]
    const w = q.x - p.x
    for (let k = 1; k <= 5; k++) {
      const t = k / 5
      const u = 1 - t
      out.push({
        x: p.x + w * t,
        y: (1 + 2 * t) * u * u * p.y + t * u * u * w * m[i] + t * t * (3 - 2 * t) * q.y - t * t * u * w * m[i + 1]
      })
    }
  }
  return out
}

// Text goes on the side where the cat is not
const early = (d) => d.month.days.length < Math.max(d.month.days.length, d.month.prevDays.length) * 0.55

// The sky, last month's hills and this month's ridge. `bottom`: the foot of the hills. `words`: the
// box of the text on the sky (left, right, bottom), which the hills and the cat keep out of. Beside
// it the cat may sit as high as `words.roof`
function picture(d, art, family, bottom, words) {
  const { w, h } = sizeOf(family)
  const ctx = new DrawContext()
  ctx.size = new Size(w, h)
  ctx.opaque = true
  ctx.respectScreenScale = true
  const shape = (pts, color) => {
    const p = new Path()
    p.addLines(pts.map((q) => new Point(q.x, q.y)))
    p.closeSubpath()
    ctx.addPath(p)
    ctx.setFillColor(color)
    ctx.fillPath()
  }
  const stroke = (pts, color, width) => {
    const p = new Path()
    p.addLines(pts.map((q) => new Point(q.x, q.y)))
    ctx.addPath(p)
    ctx.setStrokeColor(color)
    ctx.setLineWidth(width)
    ctx.strokePath()
  }
  const oval = (x, y, rx, ry, color) => {
    ctx.setFillColor(color)
    ctx.fillEllipse(new Rect(x - rx, y - ry, 2 * rx, 2 * ry))
  }

  ctx.setFillColor(C.ground)
  ctx.fillRect(new Rect(0, 0, w, h))
  if (art.sky) {
    const sh = Math.max((w * 1146) / 1092, bottom * 1.12)
    // A low widget shows the middle of the sky, a tall one all of it down to the horizon
    ctx.drawImageInRect(art.sky, new Rect(0, (bottom * 1.06 - sh) * (family === 'large' ? 1 : 0.62), w, sh))
  }
  if (art.moon) {
    const [x, y, r] = family === 'large' ? [w - 50, 73, 40] : family === 'medium' ? [w * 0.46, 32, 24] : [w - 30, 32, 25]
    ctx.drawImageInRect(art.moon, new Rect(x - r, y - r, 2 * r, 2 * r))
  }

  const { days, prevDays } = d.month
  const catHeight = family === 'large' ? 48 : 36
  const catW = catHeight * 0.8
  const span = Math.max(days.length, prevDays.length)
  const highest = Math.max(sum(days), sum(prevDays), 1)
  // From day 1 to the last day of the month, with room for the cat on both
  const first = catW / 2 + 8
  const step = (w - first - catW / 2 - 6) / (span - 1)
  const dayX = (n) => first + step * (n - 1)
  const dayAt = (x) => Math.max(0, Math.round((x - first) / step) + 1)
  const share = Math.max(...[days, prevDays].map((list) => sum(list.slice(0, dayAt(words.right))))) / highest
  const catX = dayX(days.length)
  const beside = catX - catW / 2 > words.right || catX + catW / 2 < words.left
  const rise = Math.max(
    8,
    Math.min(bottom - (beside ? words.roof : words.bottom) - catHeight - 2, (bottom - words.bottom - 4) / Math.max(share, 0.01))
  )
  const ridge = (list) => {
    let run = 0
    const pts = [{ x: 0, y: bottom }]
    list.forEach((v, i) => {
      run += v
      pts.push({ x: dayX(i + 1), y: bottom - (run / highest) * rise })
    })
    return smooth(pts)
  }
  const ground = (pts) => [...pts, { x: pts[pts.length - 1].x, y: h }, { x: 0, y: h }]

  // Last month, behind
  const far = ridge(prevDays)
  far.push({ x: w, y: far[far.length - 1].y })
  shape(ground(far), new Color('#4A3A94', 0.5))
  stroke(far, new Color('#B9AEFF', 0.4), 1)

  // This month: up to today, a ledge for the cat, then a round fall to the ground
  const near = ridge(days)
  const today = { ...near[near.length - 1] }
  const edge = today.x + catW / 2 + 1
  near.push({ x: edge, y: today.y })
  if (days.length < span) {
    const fall = bottom - today.y
    for (let k = 1; k <= 8; k++) near.push({ x: edge + 14 * (k / 8), y: today.y + fall * (1 - Math.cos((Math.PI * k) / 8)) * 0.5 })
  }
  // The line stops there: the days to come are only ground
  const line = near.slice()
  near.push({ x: w, y: near[near.length - 1].y })
  const over = compare(d)?.more
  const stops = over ? ['#FFB38A', '#FF6F91', '#FF5FA8'] : ['#4FD8F7', '#8F83FF', '#F57FD0']
  shape(ground(near), new Color('#120A2E'))
  // Light from the ridge, fading downwards
  for (let k = 1; k <= 10; k++) {
    shape([...near, ...near.map((p) => ({ x: p.x, y: p.y + k * 4.5 })).reverse()], new Color(over ? '#FF6F91' : '#7C6FF7', 0.045))
  }
  for (let k = 1; k <= 3; k++) stroke(near.map((p) => ({ x: p.x, y: p.y + k * 9 })), new Color('#FFFFFF', 0.07 - k * 0.015), 0.8)
  // The ground gets darker towards the bottom, under the text
  for (let k = 0; k < 8; k++) {
    ctx.setFillColor(new Color('#05030D', 0.12))
    const y = bottom + ((h - bottom) * k) / 8
    ctx.fillRect(new Rect(0, y, w, h - y))
  }
  // Last month again, dotted, where it is behind the ridge
  for (let i = 0; i + 1 < far.length; i += 3) stroke([far[i], far[i + 1]], new Color('#E4DEFF', 0.6), 1.1)
  // The ridge as a neon line, like the logo
  for (const [width, alpha] of [[11, 0.07], [7, 0.12], [4, 0.22]]) stroke(line, new Color(along(stops, 0.5), alpha), width)
  for (let i = 0; i + 1 < line.length; i++) stroke([line[i], line[i + 1]], new Color(along(stops, line[i].x / w)), 2)

  if (art.cat) {
    for (let k = 1; k <= 4; k++) oval(today.x, today.y + 1, catW * 0.13 * k, 1.1 * k, new Color('#05030D', 0.22))
    ctx.drawImageInRect(art.cat, new Rect(today.x - catW / 2, today.y - catHeight + 2.5, catW, catHeight))
  } else {
    oval(today.x, today.y, 4.5, 4.5, C.ink)
  }
  return ctx.getImage()
}

// The net worth as 1 bar, cut into its parts
function partsBar(assets, w, h) {
  const ctx = new DrawContext()
  ctx.size = new Size(w, h)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const parts = held(assets).filter((p) => p.value > 0)
  const all = sum(parts.map((p) => p.value))
  const room = w - 2 * (parts.length - 1)
  // A small part stays visible, at the cost of the others
  const least = 4
  const big = sum(parts.map((p) => (p.value / all) * room).filter((x) => x > least))
  const taken = parts.filter((p) => (p.value / all) * room <= least).length * least
  let x = 0
  for (const p of parts) {
    const own = (p.value / all) * room
    const len = own <= least ? least : (own / big) * (room - taken)
    const path = new Path()
    path.addRoundedRect(new Rect(x, 0, len, h), Math.min(h, len) / 2, Math.min(h, len) / 2)
    ctx.addPath(path)
    ctx.setFillColor(new Color(p.color))
    ctx.fillPath()
    x += len + 2
  }
  return ctx.getImage()
}

function progressBar(share, color, w, h) {
  const ctx = new DrawContext()
  ctx.size = new Size(w, h)
  ctx.opaque = false
  ctx.respectScreenScale = true
  for (const [len, c] of [[w, C.track], [Math.max(h, w * Math.min(1, share)), color]]) {
    const path = new Path()
    path.addRoundedRect(new Rect(0, 0, len, h), h / 2, h / 2)
    ctx.addPath(path)
    ctx.setFillColor(c)
    ctx.fillPath()
  }
  return ctx.getImage()
}

// ── Words ──
// This month against the same number of days of last month, as the homepage does. Null: nothing to compare
function compare(d) {
  const { days, prevDays, expense } = d.month
  const before = sum(prevDays.slice(0, days.length))
  if (before <= 0) return null
  const ratio = expense / before
  return {
    before,
    more: ratio > 1,
    text: (ratio > 1 ? '▲ ' : '▼ ') + (ratio >= 3 ? '×' + NF.format(Math.round(ratio * 10) / 10) : Math.abs(Math.round((ratio - 1) * 100)) + '%')
  }
}

// The parts of the net worth that the person has
function held(assets) {
  return PARTS.flatMap(([id, label, color, page]) => {
    const x = assets?.[id]
    if (x === null || x === undefined) return []
    const value = id === 'cash' ? x : x.value
    const gain = (id === 'stocks' || id === 'funds') && x.estimated !== 'all' && x.cost > 0 ? x.value / x.cost - 1 : null
    return [{ label, color, page, value, gain }]
  })
}

// Profit of stocks and funds together, or null
function profit(assets) {
  const list = [assets?.stocks, assets?.funds].filter((x) => x && x.estimated !== 'all' && x.cost > 0)
  if (!list.length) return null
  const cost = sum(list.map((x) => x.cost))
  const gain = sum(list.map((x) => x.value)) - cost
  return { gain, share: gain / cost }
}

function until(iso) {
  const minutes = Math.floor((new Date(iso).getTime() - Date.now()) / 60000)
  if (minutes < 0) return 'Đã đến giờ'
  if (minutes < 60) return 'còn ' + minutes + ' phút'
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? 'còn ' + hours + ' giờ' : 'còn ' + Math.floor(hours / 24) + ' ngày'
}

// The lines at the foot of the large widget, most urgent first
function news(d) {
  const { month, goal, reminder, pending } = d
  const lines = []
  if (pending) lines.push({ icon: 'exclamationmark.circle.fill', color: C.warn, title: pending + ' giao dịch lớn', value: 'chờ xác nhận', page: '' })
  const soon = reminder && new Date(reminder.eventDate).getTime() - Date.now() < 2 * 86400000
  const bell = reminder && { icon: 'bell.fill', color: soon ? C.warn : C.violet, title: reminder.title, value: until(reminder.eventDate), page: 'reminders' }
  if (soon) lines.push(bell)
  if (month.budget) {
    const left = month.budget - month.expense
    const share = month.expense / month.budget
    lines.push({
      icon: 'target',
      color: left < 0 ? C.over : share >= 0.8 ? C.warn : C.violet,
      title: 'Ngân sách',
      share,
      value: left < 0 ? 'vượt ' + amt(-left) : 'còn ' + amt(left),
      page: 'budget'
    })
  }
  if (goal) lines.push({ emoji: goal.icon || '🎯', color: C.good, title: goal.name, share: goal.current / goal.target, value: pct(goal.current / goal.target), page: 'savings' })
  if (month.top) {
    const [emoji, ...name] = (CATS[month.top.category] || '📌 ' + month.top.category).split(' ')
    lines.push({ emoji, title: 'Chi nhiều nhất: ' + name.join(' '), value: amt(month.top.total), page: 'transactions' })
  }
  if (reminder && !soon) lines.push(bell)
  return lines
}

// ── Layout ──
const FONTS = {
  regular: (s) => Font.regularRoundedSystemFont(s),
  medium: (s) => Font.mediumRoundedSystemFont(s),
  semibold: (s) => Font.semiboldRoundedSystemFont(s),
  bold: (s) => Font.boldRoundedSystemFont(s)
}
function text(stack, s, size, color = C.ink, weight = 'regular') {
  const t = stack.addText(s)
  t.font = FONTS[weight](size)
  t.textColor = color
  t.lineLimit = 1
  t.minimumScaleFactor = 0.6
  return t
}

// 1 line of text at the start of its column. A stack with a size centers what is narrower than itself
function line(col, ...words) {
  const row = col.addStack()
  row.centerAlignContent()
  const t = text(row, ...words)
  row.addSpacer()
  return t
}

function column(parent, page, width, height) {
  const c = parent.addStack()
  c.layoutVertically()
  if (width) c.size = new Size(width, height)
  if (page !== undefined) c.url = SITE + page
  return c
}

// When the numbers were read: the time, or the day if that was not today
function stamp(res) {
  const t = new Date(res.at)
  const when = localDate(t) === localDate(new Date()) ? pad(t.getHours()) + ':' + pad(t.getMinutes()) : pad(t.getDate()) + '/' + pad(t.getMonth() + 1)
  return (res.state === 'offline' ? 'Offline · ' : '') + when
}

function header(w, art, res, family) {
  const h = w.addStack()
  h.centerAlignContent()
  if (art.logo) {
    const i = h.addImage(art.logo)
    i.imageSize = new Size(20, 20)
    i.cornerRadius = 6
    h.addSpacer(6)
  }
  text(h, 'FinNote', 13, C.ink, 'semibold')
  h.addSpacer()
  // A small widget has 1 tap target, which opens FinNote
  if (family === 'small' || !res.data) return
  text(h, stamp(res), 11, C.muted)
  // The eye says what it does (set=hide or set=show), as the widget can be older than the prefs
  const e = h.addStack()
  e.size = new Size(32, 22)
  e.centerAlignContent()
  const link = URLScheme.forRunningScript()
  e.url = link + (link.includes('?') ? '&' : '?') + 'set=' + (hidden ? 'show' : 'hide') + '&family=' + family
  const i = e.addImage(SFSymbol.named(hidden ? 'eye.slash' : 'eye').image)
  i.imageSize = new Size(18, 13)
  i.tintColor = C.gray
}

function message(w, title, line) {
  w.addSpacer()
  text(w, title, 15, C.ink, 'semibold').lineLimit = 2
  w.addSpacer(4)
  text(w, line, 12, C.gray).lineLimit = 4
  w.addSpacer()
}

// What was spent this month, and against last month
function spending(col, d, size) {
  text(col, 'Đã chi tháng này', 11, C.gray)
  const row = col.addStack()
  row.centerAlignContent()
  text(row, amt(d.month.expense), size, C.ink, 'bold')
  const c = compare(d)
  if (c) {
    row.addSpacer(6)
    text(row, c.text, 12, c.more ? C.over : C.good, 'semibold')
  }
  return row
}

function wealth(col, d, size) {
  // Stocks and funds not read: the wallets alone, and named so
  text(col, d.assets ? 'Tổng tài sản' : 'Số dư ví', 11, C.gray)
  text(col, amt(d.assets ? d.assets.total : d.wallets.total), size, C.ink, 'bold')
}

function small(w, d, res) {
  w.addSpacer(6)
  spending(w, d, 25)
  text(w, res.state === 'offline' ? stamp(res) : 'Hôm nay ' + amt(d.today.expense), 11, C.gray)
  w.addSpacer()
}

function medium(w, d) {
  w.addSpacer(5)
  const row = w.addStack()
  const inner = sizeOf('medium').w - 32
  const left = column(row, 'wallets', Math.floor(inner * 0.53), 60)
  wealth(left, d, 26)
  const p = profit(d.assets)
  if (p) line(left, 'Đầu tư ' + (p.gain < 0 ? '' : '+') + (hidden ? '' : money(p.gain) + ' · ') + pct(p.share), 11, p.gain < 0 ? C.over : C.good)
  else line(left, 'Thu tháng này ' + amt(d.month.income), 11, C.gray)
  left.addSpacer()
  const side = column(row, 'transactions', Math.floor(inner * 0.47), 60)
  spending(side, d, 22).addSpacer()
  text(side, 'Hôm nay ' + amt(d.today.expense), 11, C.gray)
  side.addSpacer()
  w.addSpacer()
}

const ROW = 22
const linesFor = (h) => (h < 340 ? 1 : h < 370 ? 2 : 3)

function large(w, d) {
  const size = sizeOf('large')
  const inner = size.w - 32
  w.addSpacer(8)
  wealth(column(w, 'wallets'), d, 34)
  w.addSpacer(6)
  const parts = held(d.assets)
  if (parts.some((p) => p.value > 0)) w.addImage(partsBar(d.assets, inner, 7)).imageSize = new Size(inner, 7)
  w.addSpacer(6)
  const legend = w.addStack()
  parts.forEach((p, i) => {
    // As wide as its words, with the rest of the room shared between the columns
    if (i) legend.addSpacer(parts.length < 4 ? 28 : undefined)
    const col = column(legend, p.page)
    const name = col.addStack()
    name.centerAlignContent()
    text(name, '●', 7, new Color(p.color))
    name.addSpacer(3)
    text(name, p.label, 10, C.gray)
    const value = col.addStack()
    value.centerAlignContent()
    // From 10 tỷ on, 1 decimal: 4 columns have no room for 2
    text(value, amt(Math.abs(p.value) >= 1e10 ? Math.round(p.value / 1e8) * 1e8 : p.value), 13, p.value < 0 ? C.over : C.ink, 'semibold')
    if (p.gain !== null) {
      value.addSpacer(3)
      text(value, (p.gain < 0 ? '' : '+') + pct(p.gain), 9, p.gain < 0 ? C.over : C.good, 'medium')
    }
  })
  w.addSpacer(8)

  // On the sky, on the side where the cat is not
  const onSky = w.addStack()
  if (early(d)) onSky.addSpacer()
  const month = column(onSky, 'transactions')
  spending(month, d, 22)
  const c = compare(d)
  if (c) text(month, '··· cùng kỳ tháng trước ' + amt(c.before), 10, C.gray)
  if (!early(d)) onSky.addSpacer()
  w.addSpacer()

  // In the mountain
  const stats = w.addStack()
  const left = d.month.income - d.month.expense
  const facts = [
    ['Thu tháng này', amt(d.month.income), d.month.income > 0 ? C.good : C.ink],
    ['Còn lại', amt(left), left < 0 ? C.over : C.ink],
    ['Chi hôm nay', amt(d.today.expense), C.ink]
  ]
  for (const [label, value, color] of facts) {
    const col = column(stats, 'transactions', Math.floor(inner / 3), 32)
    line(col, label, 10, C.gray)
    line(col, value, 15, color, 'semibold')
  }
  for (const n of news(d).slice(0, linesFor(size.h))) {
    w.addSpacer(3)
    const row = w.addStack()
    row.size = new Size(inner, ROW - 3)
    row.centerAlignContent()
    row.url = SITE + n.page
    if (n.icon) {
      const i = row.addImage(SFSymbol.named(n.icon).image)
      i.imageSize = new Size(14, 14)
      i.tintColor = n.color
    } else text(row, n.emoji, 12)
    row.addSpacer(7)
    text(row, short(String(n.title || ''), n.share === undefined ? 34 : 24), 12, C.ink, 'medium')
    row.addSpacer()
    if (n.share !== undefined) {
      row.addImage(progressBar(n.share, n.color, 60, 5)).imageSize = new Size(60, 5)
      row.addSpacer(8)
    }
    text(row, n.value, 12, C.gray, 'medium')
  }
}

function build(res, art, family) {
  const w = new ListWidget()
  w.backgroundColor = C.ground
  w.setPadding(14, 16, 12, 16)
  w.url = SITE
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000)
  header(w, art, res, family)
  if (res.state === 'nokey') message(w, 'Chưa có khoá', 'Mở app Scriptable, bấm vào script này để chạy và dán khoá.')
  else if (res.state === 'badkey') message(w, 'Khoá không hợp lệ', 'Tạo khoá mới trong Cài đặt của FinNote, rồi sao chép và dán lại script kèm khoá.')
  else if (res.state === 'notowner') message(w, 'Không dùng được ở đây', 'Widget này chỉ dành cho chủ FinNote. Hãy sao chép script trong Cài đặt của bạn.')
  else if (!res.data) message(w, 'Không tải được', 'Kiểm tra kết nối mạng. Widget sẽ thử lại sau.')
  else {
    const d = res.data
    const { h } = sizeOf(family)
    if (family === 'small') {
      small(w, d, res)
      w.backgroundImage = picture(d, art, family, h - 9, { left: 0, right: 94, bottom: 95, roof: 82 })
    } else if (family === 'medium') {
      medium(w, d)
      w.backgroundImage = picture(d, art, family, h - 9, { left: 0, right: 250, bottom: 97, roof: 80 })
    } else {
      large(w, d)
      const lines = Math.min(news(d).length, linesFor(h))
      const words = early(d) ? { left: sizeOf(family).w - 150, right: 999 } : { left: 0, right: 150 }
      w.backgroundImage = picture(d, art, family, h - 12 - 32 - lines * ROW - 6, { ...words, bottom: 208, roof: 164 })
    }
  }
  return w
}

// ── Run ──
// A key in the script itself comes first: it is the one the user just made
let key = validKey(BUILT_IN_KEY) ? BUILT_IN_KEY : Keychain.contains(KEY_NAME) ? Keychain.get(KEY_NAME) : null
let family = ['small', 'medium'].includes(config.widgetFamily) ? config.widgetFamily : 'large'

if (config.runsInApp) {
  const { set, family: from } = args.queryParameters || {}
  if (key && (set === 'hide' || set === 'show')) {
    // Opened by the eye on the widget
    if (from === 'medium') family = from
    await setHidden(set === 'hide')
  } else if (!key) {
    key = await askKey()
  } else {
    const a = new Alert()
    a.title = 'FinNote'
    a.addAction('Xem thử cỡ lớn')
    a.addAction('Xem thử cỡ vừa')
    a.addAction('Xem thử cỡ nhỏ')
    a.addAction(hidden ? 'Hiện số tiền' : 'Ẩn số tiền')
    // A key in the script itself is changed by pasting a new copy of the script
    if (!validKey(BUILT_IN_KEY)) a.addAction('Đổi khoá')
    a.addCancelAction('Đóng')
    const i = await a.present()
    if (i === -1) {
      Script.complete()
      return
    }
    family = ['large', 'medium', 'small'][i] || 'large'
    if (i === 3) await setHidden(!hidden)
    // A cancelled change keeps the key already saved
    if (i === 4) key = (await askKey()) || key
  }
}
const [res, art] = await Promise.all([loadData(key), loadArt()])
// A user has 1 working key. Saved for later copies without a key, and for the other FinNote script
if (res.state === 'ok' && key === BUILT_IN_KEY) Keychain.set(KEY_NAME, key)
const widget = build(res, art, family)
if (config.runsInWidget) Script.setWidget(widget)
else if (family === 'small') await widget.presentSmall()
else if (family === 'medium') await widget.presentMedium()
else await widget.presentLarge()
Script.complete()
