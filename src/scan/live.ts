import { Tracker as T, type Area, type Frame, type Pose, type Scanner, type Spot } from '../cube/tracker.js'
import { HEX, NAMES } from '../cube/colours.ts'
import { cameraTrouble, facesUser, holdColours, openCamera } from './camera.ts'
import type { Seen } from './finder.worker.ts'
import { Gather } from './gather.ts'

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E
const root = $('live'), canvas = $<HTMLCanvasElement>('live-view'), video = $<HTMLVideoElement>('live-video'), says = $('live-says'), sides = $('live-sides'), start = $<HTMLButtonElement>('live-start'), flip = $<HTMLButtonElement>('live-flip')
const draw = canvas.getContext('2d')!, whole = document.createElement('canvas'), wholeCtx = whole.getContext('2d')!, small = document.createElement('canvas'), smallCtx = small.getContext('2d', { willReadFrequently: true })!
const PICK = [0, 1, 2, 3, 4, 5].map(f => [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]].map(([a, b]) => T.at(f, a, b)))
const DARK = '#17090f'

type Session = {
  done: (stickers: number[] | null, unsure: boolean) => void
  q: Scanner; gather: Gather; stream: MediaStream | null; mirrored: boolean; front: boolean
  look: number; lookSince: number; place: Spot | null; brackets: Spot | null; tap: (Area & { t: number }) | null
  map: { X: number; Y: number; z: number; w: number; h: number } | null; lostAt: number; fine: number; asked: number
}
let live: Session | null = null, finder: Worker | null = null

const tell = (t: string) => { if (says.textContent !== t) says.textContent = t }

/** Opens the live view over the page. `done` gets null if the person closes it. */
export function scanLive(done: Session['done']) {
  const q = T.scanner()
  q.away = true
  finder ??= new Worker(new URL('./finder.worker.ts', import.meta.url), { type: 'module' })
  live = { done, q, gather: new Gather(), stream: null, mirrored: !matchMedia('(min-width:900px)').matches, front: false, look: 0, lookSince: 0, place: null, brackets: null, tap: null, map: null, lostAt: 0, fine: 0, asked: -1 }
  sides.innerHTML = NAMES.map(n => `<span aria-label="${n} side">${'<i></i>'.repeat(9)}</span>`).join('')
  draw.clearRect(0, 0, canvas.width, canvas.height)
  flip.hidden = true
  root.hidden = false
  document.body.style.overflow = 'hidden'
  $('live-close').focus()
  void turnOn()
}

async function turnOn() {
  const l = live
  if (!l || l.stream) return
  start.hidden = true
  tell('Starting the camera')
  let stream: MediaStream
  try { stream = await openCamera() } catch (e) {
    if (live === l) { start.hidden = false; tell(cameraTrouble(e)) }
    return
  }
  if (live !== l) { stream.getTracks().forEach(t => t.stop()); return }
  const track = stream.getVideoTracks()[0]
  l.stream = stream
  l.front = facesUser(track)
  track.onended = () => { if (live === l) { l.stream = null; start.hidden = false; tell('The camera stopped.') } }
  mirror(l)
  video.srcObject = stream
  await video.play().catch(() => {})
  tell('Looking for your cube')
  if (live === l) tick(l)
}

function mirror(l: Session) {
  canvas.classList.toggle('flip', l.front && l.mirrored)
  flip.hidden = !l.front
  flip.setAttribute('aria-pressed', String(l.mirrored))
}

function close(stickers: number[] | null, unsure = false) {
  const l = live
  if (!l) return
  live = null
  l.stream?.getTracks().forEach(t => t.stop())
  video.srcObject = null
  root.hidden = true
  document.body.style.overflow = ''
  l.done(stickers, unsure)
}

start.onclick = () => void turnOn()
flip.onclick = () => { if (live) { live.mirrored = !live.mirrored; mirror(live) } }
$('live-close').onclick = () => close(null)
addEventListener('keydown', e => { if (e.key === 'Escape') close(null) })
document.addEventListener('visibilitychange', () => { if (document.hidden) close(null) })

// tap the cube to say where it is
canvas.onpointerdown = e => {
  const l = live, map = l?.map
  if (!l || !map) return
  const b = canvas.getBoundingClientRect(), d = canvas.width / b.width, x = ((canvas.classList.contains('flip') ? b.right - e.clientX : e.clientX - b.left) * d - map.X) / map.z, y = ((e.clientY - b.top) * d - map.Y) / map.z, m = Math.min(map.w, map.h) * 0.12
  l.tap = { x0: x - m, x1: x + m, y0: y - m, y1: y + m, t: performance.now() }
  l.look++; l.lookSince = 0; l.place = null
  if (l.q.named) { l.q.P = null; l.q.vel = null } else l.q.reset()
}

// finding the cube is the slow part, so it runs on its own and never holds up the picture
function seek(l: Session, frame: Frame, now: number) {
  if (!l.q.want || (l.lookSince && now - l.lookSince < 4000)) return
  if (l.tap && now - l.tap.t > 5000) l.tap = null
  l.lookSince = now
  const n = ++l.look, d = frame.d.slice().buffer
  finder!.onmessage = ({ data }: MessageEvent<Seen>) => {
    if (live !== l || data.n !== l.look) return
    l.lookSince = 0
    if (data.place) l.place = data.place
    if (data.pose) l.q.offer = data.pose
  }
  finder!.postMessage({ n, d, w: frame.w, h: frame.h, foc: frame.foc, refs: l.q.refs, known: l.q.expects, roi: l.tap }, [d])
}

function tick(l: Session) {
  if (live !== l || !l.stream) return
  const next = () => tick(l), again = () => { if (live === l) video.requestVideoFrameCallback ? video.requestVideoFrameCallback(next) : requestAnimationFrame(next) }
  const vw = video.videoWidth, vh = video.videoHeight
  if (!vw) { requestAnimationFrame(next); return }
  const k = 480 / Math.max(vw, vh), w = Math.round(vw * k), h = Math.round(vh * k)
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; smallCtx.imageSmoothingQuality = 'high' }
  if (whole.width !== vw || whole.height !== vh) { whole.width = vw; whole.height = vh }
  wholeCtx.drawImage(video, 0, 0)
  smallCtx.drawImage(whole, 0, 0, w, h)
  const frame: Frame = { d: smallCtx.getImageData(0, 0, w, h).data, w, h, foc: 384 }

  const dpr = Math.min(2, devicePixelRatio || 1), W = (canvas.clientWidth * dpr) | 0, H = (canvas.clientHeight * dpr) | 0
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
  const top = root.querySelector('header')!.offsetHeight * dpr, bottom = root.querySelector('footer')!.offsetHeight * dpr
  const z = Math.max(W / w, (H - top - bottom) / h), X = (W - w * z) / 2, Y = top + (H - top - bottom - h * z) / 2, now = performance.now()
  l.map = { X, Y, z, w, h }
  draw.fillStyle = DARK
  draw.fillRect(0, 0, W, H)
  draw.drawImage(whole, X, Y, w * z, h * z)

  const q = l.q
  q.push(frame)
  seek(l, frame, now)
  const pose = q.sound ? q.P : null
  if (q.e < 10 && ++l.fine === 25) holdColours(l.stream.getVideoTracks()[0])
  if (pose) l.lostAt = now
  if (q.named) {
    const got = l.gather.take(q, now)
    paintSides(l)
    if (got) { navigator.vibrate?.(60); close(got.stickers, got.unsure); return }
  }
  if (pose || now - l.lostAt > 500) tell(pose ? ask(l, pose) : q.named ? 'Lost it. Hold still, or tap the cube' : 'Looking for your cube. Tap it to help')
  if (pose) { mark(l, frame, pose); l.place = null }
  const spot = pose ? T.spot(frame, pose) : l.place
  if (spot) corners(l, pose ? { ...spot, s: spot.s * 1.12 } : spot, !!pose)
  else l.brackets = null
  again()
}

function ask(l: Session, pose: Pose) {
  // it takes two centres to know which side is which, so one side alone never gets any further
  if (!l.q.named) return [0, 1, 2, 3, 4, 5].filter(f => facing(pose, f) > 0.3).length > 1 ? 'Got it. Hold still a moment' : 'Got it. Now tilt it to show me a second side'
  const left = [0, 1, 2, 3, 4, 5].map(f => ({ f, n: l.gather.missing(f) })).filter(x => x.n)
  if (!left.length) return 'Checking the colours'
  // stay with one side until it is read, then take whichever is quickest to turn to
  if (!left.some(x => x.f === l.asked)) l.asked = left.sort((a, b) => facing(pose, b.f) - facing(pose, a.f))[0].f
  const n = left.find(x => x.f === l.asked)!.n
  return n < 4 ? `Nearly. Tilt the ${NAMES[l.asked]} side towards me` : `Now show me the ${NAMES[l.asked]} side`
}

function paintSides(l: Session) {
  ;[...sides.children].forEach((el, f) => {
    el.classList.toggle('want', f === l.asked && l.gather.missing(f) > 0)
    ;[...el.children].forEach((i, k) => { const c = l.gather.stickers[f * 9 + k]; (i as HTMLElement).style.background = c >= 0 ? HEX[c] : '' })
  })
  const read = [0, 1, 2, 3, 4, 5].filter(f => !l.gather.missing(f)).length
  $('live-count').textContent = `${read} of 6 sides`
}

function facing(p: Pose, f: number) {
  const n = T.mv(p.R, T.N[f]), c = n.map((x, i) => x * 1.5 + p.t[i])
  return -(n[0] * c[0] + n[1] * c[1] + n[2] * c[2]) / Math.hypot(...c)
}

function mark(l: Session, frame: Frame, pose: Pose) {
  const { X, Y, z } = l.map!, u = (frame.foc / pose.t[2]) * z, at = (p: number[]) => { const q = T.project(frame, pose, p); return [X + q[0] * z, Y + q[1] * z] as const }
  draw.lineJoin = 'round'
  for (let f = 0; f < 6; f++) {
    if (facing(pose, f) < 0.08) continue
    draw.strokeStyle = '#fff'
    draw.lineWidth = u * 0.07
    draw.beginPath()
    PICK[f].forEach((p, i) => { const q = at(p); i ? draw.lineTo(...q) : draw.moveTo(...q) })
    draw.closePath()
    draw.stroke()
    if (facing(pose, f) < 0.2) continue
    for (let k = 0; k < 9; k++) {
      const s = f * 9 + k, c = l.gather.doubtful(s) ? -1 : l.q.showing(s), q = at(T.at(f, (k % 3) - 1, ((k / 3) | 0) - 1))
      draw.beginPath()
      draw.arc(q[0], q[1], u * (c < 0 ? 0.09 : 0.2), 0, 7)
      draw.fillStyle = c < 0 ? '#ffffffb0' : HEX[c]
      draw.fill()
      if (c >= 0) { draw.lineWidth = u * 0.06; draw.strokeStyle = DARK; draw.stroke() }
    }
  }
}

function corners(l: Session, to: Spot, found: boolean) {
  const { X, Y, z } = l.map!, b = l.brackets
  if (b) for (const k of ['x', 'y', 's'] as const) b[k] += (to[k] - b[k]) * 0.35
  else l.brackets = { ...to }
  const c = l.brackets!, half = (c.s * z) / 2, x = X + c.x * z, y = Y + c.y * z, g = half * 0.3
  draw.lineJoin = draw.lineCap = 'round'
  for (const [width, colour] of [[9, DARK], [5, found ? '#fff' : '#f7b3c6']] as const) {
    draw.lineWidth = width
    draw.strokeStyle = colour
    for (const [a, d] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      draw.beginPath()
      draw.moveTo(x + a * half, y + d * (half - g))
      draw.lineTo(x + a * half, y + d * half)
      draw.lineTo(x + a * (half - g), y + d * half)
      draw.stroke()
    }
  }
}
