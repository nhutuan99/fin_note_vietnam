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
// Glass cards on a night sky, one for each card of the homepage. In the month's card the bright ridge is
// what you spent, day by day, and the cat sits at today; the hills behind it, dotted, are last month.

const API = 'https://smart-note-api.smart-note.workers.dev/api/widget/home'
const SITE = 'https://finnote-f4n.pages.dev/'
const KEY_NAME = 'finnote_widget_key'
// Filled in by FinNote's "Copy script with key", on the user's own device. Empty in the public file
const BUILT_IN_KEY = ''
const REFRESH_MINUTES = 15

const C = {
  ink: Color.white(),
  gray: new Color('#C2BED6'),
  muted: new Color('#9893B0'),
  violet: new Color('#A79BFF'),
  over: new Color('#FF8597'),
  good: new Color('#4ADEAB'),
  warn: new Color('#FFC861'),
  track: new Color('#FFFFFF', 0.14),
  glass: new Color('#FFFFFF', 0.08),
  rim: new Color('#FFFFFF', 0.13)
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
  // The widgets of this phone share 1 answer of the server: 3 sizes side by side cost 1 call, not 3.
  // Opening the script always asks again
  const kept = readFile(CACHE)
  const age = Date.now() - (kept?.at ?? 0)
  const recent = age >= 0 && age < (REFRESH_MINUTES - 1) * 60000
  if (config.runsInWidget && recent && kept.key === key.slice(-4) && kept.data.date === localDate(new Date())) {
    return { state: 'ok', data: kept.data, at: kept.at }
  }
  try {
    const req = new Request(API + '?date=' + localDate(new Date()))
    req.headers = { Authorization: 'Bearer ' + key }
    req.timeoutInterval = 12
    const body = await req.loadJSON()
    const status = req.response.statusCode
    if (status === 401) return { state: 'badkey' }
    if (status === 403) return { state: 'notowner' }
    if (status !== 200 || !body || !body.success) throw new Error('HTTP ' + status)
    const fresh = { data: body.data, at: Date.now(), key: key.slice(-4) }
    fm.writeString(CACHE, JSON.stringify(fresh))
    return { state: 'ok', ...fresh }
  } catch (e) {
    const old = readFile(CACHE)
    return { state: 'offline', ...(old?.key === key.slice(-4) ? old : null) }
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
// The widget's size in points, by the size of the screen
function sizeOf(family) {
  const s = Device.screenSize()
  const w = Math.min(s.width, s.height)
  const h = Math.max(s.width, s.height)
  const [small, wide, tall] =
    w >= 428
      ? [170, 364, 382]
      : w >= 414
        ? h >= 800
          ? [169, 360, 379]
          : [157, 348, 351]
        : w >= 390
          ? [158, 338, 354]
          : w >= 375
            ? h >= 780
              ? [155, 329, 345]
              : [148, 321, 324]
            : [141, 292, 311]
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

// The number of days in this month
function monthLength(d) {
  const [y, m] = d.date.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}
// The days from left to right: from the 1st to the last of the month, with room for the cat on both
function daysAcross(d, w, catHeight) {
  const catW = catHeight ? catHeight * 0.8 : 10
  const first = catW / 2 + 6
  const step = (w - 2 * first) / (Math.max(monthLength(d), d.month.prevDays.length) - 1)
  return { catW, first, step, today: first + step * (d.month.days.length - 1) }
}

function canvas(w, h) {
  const ctx = new DrawContext()
  ctx.size = new Size(w, h)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const lines = (pts) => {
    const p = new Path()
    p.addLines(pts.map((q) => new Point(q.x, q.y)))
    return p
  }
  return {
    ctx,
    shape(pts, color) {
      const p = lines(pts)
      p.closeSubpath()
      ctx.addPath(p)
      ctx.setFillColor(color)
      ctx.fillPath()
    },
    stroke(pts, color, width) {
      ctx.addPath(lines(pts))
      ctx.setStrokeColor(color)
      ctx.setLineWidth(width)
      ctx.strokePath()
    },
    oval(x, y, rx, ry, color) {
      ctx.setFillColor(color)
      ctx.fillEllipse(new Rect(x - rx, y - ry, 2 * rx, 2 * ry))
    },
    // A bar with round ends
    pill(x, y, bw, bh, color) {
      const p = new Path()
      const r = Math.min(bw, bh) / 2
      p.addRoundedRect(new Rect(x, y, bw, bh), r, r)
      ctx.addPath(p)
      ctx.setFillColor(color)
      ctx.fillPath()
    }
  }
}

// The night sky of FinNote, as plain light: beside a number, a star looks like a dot
function sky() {
  const g = new LinearGradient()
  g.colors = ['#07050F', '#0F0A29', '#2A1C5E', '#4B2B66'].map((c) => new Color(c))
  g.locations = [0, 0.4, 0.8, 1]
  g.startPoint = new Point(0.25, 0)
  g.endPoint = new Point(0.75, 1)
  return g
}

// The month's card: last month's hills and this month's ridge on glass. `words`: the box of the text
// (left, right, bottom), which the ridge and the cat keep out of. Beside it the cat may sit as high
// as the top of the card. `catHeight` 0: a dot marks today
function ridgeCard(d, art, w, h, catHeight, words) {
  const { ctx, shape, stroke, oval } = canvas(w, h)
  ctx.setFillColor(C.glass)
  ctx.fillRect(new Rect(0, 0, w, h))

  const { days, prevDays } = d.month
  const bottom = h - (h < 60 ? 5 : 9)
  const { catW, first, step, today: catX } = daysAcross(d, w, catHeight)
  const highest = Math.max(sum(days), sum(prevDays), 1)
  const dayX = (n) => first + step * (n - 1)
  const dayAt = (x) => Math.max(0, Math.round((x - first) / step) + 1)
  const beside = catX - catW / 2 > words.right || catX + catW / 2 < words.left
  // The highest that a line gets under the text, as a share of the highest of all
  const under = [days, prevDays].map((list) => sum(list.slice(0, words.left > 0 ? list.length : dayAt(words.right))))
  const share = Math.max(...under) / highest
  const rise = Math.max(
    3,
    Math.min(
      (bottom - (beside ? 4 : words.bottom) - (catHeight || 5)) / Math.max(sum(days) / highest, 0.01),
      (bottom - words.bottom - 3) / Math.max(share, 0.01),
      bottom - 12
    )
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
  shape(ground(far), new Color('#8F83FF', 0.16))

  // This month: up to today, with a ledge for the cat, then a round fall to the ground
  const near = ridge(days)
  const today = { ...near[near.length - 1] }
  const ended = days.length >= monthLength(d)
  const edge = !ended ? Math.min(w, today.x + catW / 2 + 1) : w
  near.push({ x: edge, y: today.y })
  if (!ended) {
    const fall = bottom - today.y
    for (let k = 1; k <= 8; k++) near.push({ x: edge + 12 * (k / 8), y: today.y + fall * (1 - Math.cos((Math.PI * k) / 8)) * 0.5 })
  }
  // The line stops there: the days to come are only ground
  const line = near.slice()
  if (!ended) near.push({ x: w, y: bottom })
  const over = compare(d)?.more
  const stops = over ? ['#FFB38A', '#FF6F91', '#FF5FA8'] : ['#4FD8F7', '#8F83FF', '#F57FD0']
  shape(ground(near), new Color(over ? '#3A1030' : '#1B1048', 0.75))
  // Light from the ridge, fading downwards
  for (let k = 1; k <= 10; k++) {
    shape([...near, ...near.map((p) => ({ x: p.x, y: Math.min(h, p.y + k * 4) })).reverse()], new Color(over ? '#FF6F91' : '#7C6FF7', 0.055))
  }
  // Last month again, dotted, over the ridge
  for (let i = 0; i + 2 < far.length; i += 3) stroke([far[i], far[i + 1]], new Color('#E4DEFF', 0.65), 1.1)
  // The ridge as a neon line, like the logo
  for (const [width, alpha] of [[9, 0.08], [6, 0.13], [3.6, 0.22]]) stroke(line, new Color(along(stops, 0.5), alpha), width)
  for (let i = 0; i + 1 < line.length; i++) stroke([line[i], line[i + 1]], new Color(along(stops, line[i].x / w)), 2)

  if (catHeight && art.cat) {
    for (let k = 1; k <= 4; k++) oval(today.x, today.y + 1, catW * 0.13 * k, 1.1 * k, new Color('#05030D', 0.22))
    ctx.drawImageInRect(art.cat, new Rect(today.x - catW / 2, today.y - catHeight + 2.5, catW, catHeight))
  } else {
    oval(today.x, today.y, 6.5, 6.5, new Color(along(stops, today.x / w), 0.35))
    oval(today.x, today.y, 3.5, 3.5, C.ink)
  }
  return ctx.getImage()
}

// Spending of the last 7 days, today in full color
function weekBars(d, w, h) {
  const { ctx, pill } = canvas(w, h)
  const week = [...d.month.prevDays, ...d.month.days].slice(-7)
  const most = Math.max(...week, 1)
  const bw = (w - 6 * 4) / 7
  week.forEach((v, i) => {
    const bh = Math.max(3, (v / most) * h)
    pill(i * (bw + 4), h - bh, bw, bh, i === week.length - 1 ? C.violet : new Color('#FFFFFF', 0.26))
  })
  return ctx.getImage()
}

function ring(share, color, size) {
  const { ctx, stroke, oval } = canvas(size, size)
  const r = size / 2 - 2.5
  const at = (t) => ({ x: size / 2 + r * Math.sin(t * 2 * Math.PI), y: size / 2 - r * Math.cos(t * 2 * Math.PI) })
  const arc = (to) => Array.from({ length: 61 }, (_, i) => at((i / 60) * to))
  stroke(arc(1), C.track, 4)
  const full = Math.min(1, Math.max(0, share))
  if (full > 0) {
    stroke(arc(full), color, 4)
    for (const p of [at(0), at(full)]) oval(p.x, p.y, 2, 2, color)
  }
  return ctx.getImage()
}

// The net worth as 1 bar, cut into its parts
function partsBar(assets, w, h) {
  const { ctx, pill } = canvas(w, h)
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
    pill(x, 0, len, h, new Color(p.color))
    x += len + 2
  }
  return ctx.getImage()
}

function progressBar(share, color, w, h) {
  const { ctx, pill } = canvas(w, h)
  pill(0, 0, w, h, C.track)
  pill(0, 0, Math.max(h, w * Math.min(1, share)), h, color)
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
    text: (ratio > 1 ? '▲ ' : '▼ ') + (ratio >= 3 ? '×' + NF.format(ratio >= 10 ? Math.round(ratio) : Math.round(ratio * 10) / 10) : Math.abs(Math.round((ratio - 1) * 100)) + '%')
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

// What is left of the budget for each day to come, as the homepage does. Null: no budget
function budgetLeft(d) {
  const { budget, expense } = d.month
  if (!budget) return null
  const left = budget - expense
  const share = expense / budget
  return {
    share,
    color: left < 0 ? C.over : share >= 0.8 ? C.warn : C.violet,
    text: left < 0 ? 'Vượt ' + amt(-left) : amt(left / (monthLength(d) - d.month.days.length + 1)) + '/ngày'
  }
}

// The lines at the foot of the large widget, most urgent first. The goal has the budget's card if there is no budget
function news(d) {
  const { month, goal, reminder, pending } = d
  const lines = []
  if (pending) lines.push({ urgent: true, icon: 'exclamationmark.circle.fill', color: C.warn, title: pending + ' giao dịch lớn', value: 'chờ xác nhận', page: '' })
  const soon = reminder && new Date(reminder.eventDate).getTime() - Date.now() < 2 * 86400000
  const bell = reminder && { urgent: soon, icon: 'bell.fill', color: soon ? C.warn : C.violet, title: reminder.title, value: until(reminder.eventDate), page: 'reminders' }
  if (soon) lines.push(bell)
  if (goal && month.budget) lines.push({ emoji: goal.icon || '🎯', color: C.good, title: goal.name, share: goal.current / goal.target, value: pct(goal.current / goal.target), page: 'savings' })
  if (month.top) {
    const [emoji, ...name] = (CATS[month.top.category] || '📌 ' + month.top.category).split(' ')
    lines.push({ emoji, title: 'Chi nhiều nhất: ' + name.join(' '), value: amt(month.top.total), page: 'transactions' })
  }
  if (reminder && !soon) lines.push(bell)
  return lines
}

// ── Layout ──
// San Francisco, the font of iOS itself
const FONTS = {
  regular: (s) => Font.regularSystemFont(s),
  medium: (s) => Font.mediumSystemFont(s),
  semibold: (s) => Font.semiboldSystemFont(s),
  bold: (s) => Font.boldSystemFont(s)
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

// A pane of glass with a page of FinNote behind it
function card(parent, page, width, height) {
  const c = column(parent, page, width, height)
  c.cornerRadius = 14
  c.backgroundColor = C.glass
  c.borderWidth = 0.7
  c.borderColor = C.rim
  c.setPadding(7, 10, 7, 10)
  return c
}

function logo(row, art, size, gap = 0) {
  if (!art.logo) return
  const i = row.addImage(art.logo)
  i.imageSize = new Size(size, size)
  i.cornerRadius = size * 0.3
  if (gap) row.addSpacer(gap)
}

function header(w, art, res, family) {
  const h = w.addStack()
  h.centerAlignContent()
  logo(h, art, 20, 6)
  // The narrow column of the medium widget has room for 1 of them
  const old = res.state === 'offline' && res.data
  if (!(old && family === 'medium')) text(h, 'FinNote', 13, C.ink, 'semibold')
  else text(h, stamp(res), 11, C.warn, 'medium')
  h.addSpacer()
  // A small widget has 1 tap target, which opens FinNote
  if (family === 'small' || !res.data) return
  if (!(old && family === 'medium')) text(h, stamp(res), 11, old ? C.warn : C.muted)
  // The eye says what it does (set=hide or set=show), as the widget can be older than the prefs
  const e = h.addStack()
  e.size = new Size(family === 'medium' ? 24 : 28, 22)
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
function spending(col, d, size, label = 'Đã chi tháng này') {
  text(col, label, 11, C.gray)
  const row = col.addStack()
  row.centerAlignContent()
  text(row, amt(d.month.expense), size, C.ink, 'bold')
  const c = compare(d)
  // Nothing spent yet is no saving of 100%
  if (c && d.month.expense > 0) {
    row.addSpacer(5)
    text(row, c.text, 11, c.more ? C.over : C.good, 'semibold')
  }
}

// The month's card: the words on the side where the cat is not. A cat that has room neither beside
// nor under the words becomes a dot
function monthCard(parent, d, art, w, h, { size, cat, label, words, foot }) {
  const c = card(parent, 'transactions', w, h)
  const { today, catW } = daysAcross(d, w, cat)
  const clearsLeft = today - catW / 2 > words.right
  const clearsRight = today + catW / 2 < w - words.right
  const right = cat && !clearsLeft && (clearsRight || today < w / 2)
  const box = right ? { left: w - words.right, right: w, bottom: words.bottom } : { left: 0, ...words }
  const fits = clearsLeft || clearsRight || h - 9 - words.bottom > cat
  c.backgroundImage = ridgeCard(d, art, w, h, fits ? cat : 0, box)
  const row = c.addStack()
  if (right) row.addSpacer()
  const col = column(row)
  spending(col, d, size, label)
  if (foot) text(col, foot, 10, C.gray)
  if (!right) row.addSpacer()
  c.addSpacer()
}

function wealth(col, d, size) {
  // Stocks and funds not read: the wallets alone, and named so
  text(col, d.assets ? 'Tổng tài sản' : 'Số dư ví', 11, C.gray)
  text(col, amt(d.assets ? d.assets.total : d.wallets.total), size, C.ink, 'bold')
}

// The gain of stocks and funds together, as a colored tag
function gainTag(parent, d) {
  const p = profit(d.assets)
  if (!p) return false
  const color = p.gain < 0 ? C.over : C.good
  const tag = parent.addStack()
  tag.centerAlignContent()
  tag.setPadding(2, 7, 2, 7)
  tag.cornerRadius = 8
  tag.backgroundColor = new Color(p.gain < 0 ? '#FF8597' : '#4ADEAB', 0.16)
  text(tag, (p.gain < 0 ? '▼ ' : '▲ ') + (hidden ? '' : money(Math.abs(p.gain)) + ' · ') + pct(Math.abs(p.share)), 11, color, 'semibold')
  return true
}

const hasParts = (d) => held(d.assets).some((p) => p.value > 0)

function small(w, d, art, res) {
  const size = sizeOf('small')
  const inner = size.w - 24
  const top = w.addStack()
  const col = column(top)
  wealth(col, d, 27)
  top.addSpacer()
  logo(top, art, 20)
  w.addSpacer(5)
  if (hasParts(d)) w.addImage(partsBar(d.assets, inner, 6)).imageSize = new Size(inner, 6)
  w.addSpacer()
  const label = res.state === 'offline' ? 'Đã chi · ' + stamp(res) : 'Đã chi tháng này'
  monthCard(w, d, art, inner, size.h - 24 - 46 - 5 - 6 - 7, { size: 17, cat: 0, label, words: { right: inner, bottom: 43 } })
}

function medium(w, d, art, res) {
  const size = sizeOf('medium')
  const high = size.h - 24
  const wide = Math.floor((size.w - 24) * 0.52)
  const slim = size.w - 24 - wide - 12
  const row = w.addStack()
  const left = column(row, 'wallets', slim, high)
  header(left, art, res, 'medium')
  left.addSpacer()
  line(left, d.assets ? 'Tổng tài sản' : 'Số dư ví', 11, C.gray)
  line(left, amt(d.assets ? d.assets.total : d.wallets.total), 28, C.ink, 'bold')
  left.addSpacer(3)
  const tag = left.addStack()
  if (!gainTag(tag, d)) text(tag, 'Thu tháng này ' + amt(d.month.income), 11, C.gray)
  tag.addSpacer()
  left.addSpacer()
  if (hasParts(d)) left.addImage(partsBar(d.assets, slim, 7)).imageSize = new Size(slim, 7)
  row.addSpacer(12)
  monthCard(row, d, art, wide, high, { size: 22, cat: 34, foot: 'Hôm nay ' + amt(d.today.expense), words: { right: 122, bottom: 64 } })
}

const LINE = 20
const TILE = 54

function large(w, d, art) {
  const size = sizeOf('large')
  const inner = size.w - 28
  w.addSpacer(4)
  const hero = w.addStack()
  hero.size = new Size(inner, 53)
  wealth(column(hero, 'wallets'), d, 33)
  hero.addSpacer()
  if (profit(d.assets)) {
    const side = column(hero, 'stocks')
    side.addSpacer(17)
    gainTag(side, d)
  }
  w.addSpacer(4)
  const parts = held(d.assets)
  const wealthHigh = hasParts(d) ? 7 + 5 : 0
  if (wealthHigh) {
    w.addImage(partsBar(d.assets, inner, 7)).imageSize = new Size(inner, 7)
    w.addSpacer(5)
  }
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

  // The month's card takes the height that the rest leaves, and gives some of it to the lines below
  const rest = size.h - 26 - 22 - 4 - 53 - 4 - wealthHigh - (parts.length ? 29 : 0) - 8 - 7 - TILE
  const all = news(d)
  // The smallest phones have room only for what is urgent
  const lines = all.slice(0, Math.max(all[0]?.urgent ? 1 : 0, Math.floor((rest - 110) / LINE)))
  const high = rest - lines.length * LINE
  const c = high < 84 ? null : compare(d)
  w.addSpacer(8)
  monthCard(w, d, art, inner, high, {
    size: 23,
    cat: 40,
    foot: c ? '··· cùng kỳ ' + amt(c.before) : null,
    words: { right: 136, bottom: c ? 63 : 50 }
  })
  w.addSpacer(7)
  tiles(w, d, inner)

  for (const n of lines) {
    w.addSpacer(4)
    const row = w.addStack()
    row.size = new Size(inner, LINE - 4)
    row.centerAlignContent()
    row.url = SITE + n.page
    row.addSpacer(4)
    if (n.icon) {
      const i = row.addImage(SFSymbol.named(n.icon).image)
      i.imageSize = new Size(13, 13)
      i.tintColor = n.color
    } else text(row, n.emoji, 11)
    row.addSpacer(7)
    text(row, short(String(n.title || ''), n.share === undefined ? 32 : 22), 12, C.ink, 'medium')
    row.addSpacer()
    if (n.share !== undefined) {
      row.addImage(progressBar(n.share, n.color, 52, 5)).imageSize = new Size(52, 5)
      row.addSpacer(8)
    }
    text(row, n.value, 12, C.gray, 'medium')
    row.addSpacer(4)
  }
}

// Income and what is left, the last 7 days, and the budget (or the savings goal, or the daily average)
function tiles(w, d, inner) {
  const row = w.addStack()
  const wide = Math.floor((inner - 14) * 0.315)
  const { month, today, goal } = d
  const tile = (page, width = wide) => {
    const c = card(row, page, width, TILE)
    c.setPadding(7, 8, 7, 8)
    return c
  }

  const flow = tile('transactions')
  const left = month.income - month.expense
  for (const [name, value, color] of [['Thu', month.income, month.income > 0 ? C.good : C.ink], ['Còn', left, left < 0 ? C.over : C.ink]]) {
    flow.addSpacer()
    const l = flow.addStack()
    l.centerAlignContent()
    text(l, name, 10, C.gray)
    l.addSpacer()
    text(l, amt(value), 13, color, 'semibold')
  }
  flow.addSpacer()
  row.addSpacer(7)

  const week = tile('transactions')
  const l = week.addStack()
  l.centerAlignContent()
  text(l, 'Hôm nay', 10, C.gray)
  l.addSpacer()
  text(l, amt(today.expense), 12, C.ink, 'semibold')
  week.addSpacer()
  week.addImage(weekBars(d, wide - 16, 18)).imageSize = new Size(wide - 16, 18)
  row.addSpacer(7)

  const b = budgetLeft(d)
  const plan = tile(b ? 'budget' : goal ? 'savings' : 'transactions', inner - 14 - 2 * wide)
  if (b || goal) {
    const share = b ? b.share : goal.current / goal.target
    const p = plan.addStack()
    p.centerAlignContent()
    const dial = p.addStack()
    dial.size = new Size(34, 34)
    dial.centerAlignContent()
    dial.backgroundImage = ring(share, b ? b.color : C.good, 34)
    text(dial, Math.round(share * 100) + '%', share >= 9.995 ? 8 : 9.5, C.ink, 'semibold')
    p.addSpacer(5)
    const words = column(p)
    text(words, b ? 'Ngân sách' : 'Mục tiêu', 9, C.gray)
    text(words, b ? b.text : short(String(goal.name || ''), 14), 11, b && b.share > 1 ? C.over : C.ink, 'semibold')
    p.addSpacer()
  } else {
    line(plan, 'Trung bình ngày', 10, C.gray)
    line(plan, amt(month.expense / month.days.length), 15, C.ink, 'semibold')
  }
}

function build(res, art, family) {
  const w = new ListWidget()
  w.backgroundGradient = sky()
  w.url = SITE
  // Counted from when the numbers were read, so that shared ones do not get twice as old. A minute
  // apart, so that the first size to wake up asks the server and the others find its answer
  const turn = ['small', 'medium', 'large'].indexOf(family)
  w.refreshAfterDate = new Date((res.state === 'ok' ? res.at : Date.now()) + (REFRESH_MINUTES + turn) * 60 * 1000)
  if (!res.data) {
    w.setPadding(14, 16, 12, 16)
    header(w, art, res, family)
    if (res.state === 'nokey') message(w, 'Chưa có khoá', 'Mở app Scriptable, bấm vào script này để chạy và dán khoá.')
    else if (res.state === 'badkey') message(w, 'Khoá không hợp lệ', 'Tạo khoá mới trong Cài đặt của FinNote, rồi sao chép và dán lại script kèm khoá.')
    else if (res.state === 'notowner') message(w, 'Không dùng được ở đây', 'Widget này chỉ dành cho chủ FinNote. Hãy sao chép script trong Cài đặt của bạn.')
    else message(w, 'Không tải được', 'Kiểm tra kết nối mạng. Widget sẽ thử lại sau.')
  } else if (family === 'large') {
    w.setPadding(14, 14, 12, 14)
    header(w, art, res, family)
    large(w, res.data, art)
  } else {
    w.setPadding(12, 12, 12, 12)
    if (family === 'small') small(w, res.data, art, res)
    else medium(w, res.data, art, res)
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
