import { paintCube, type Look } from '../cube/paint.ts'
import { Pile, covers, pose, type Body } from '../cube/pile.ts'
import type { Saved } from '../inventory.ts'
import { odds, tier } from '../rarity.ts'
import { label } from './ladder.ts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const root = $('cubes'), canvas = $<HTMLCanvasElement>('cubes-view'), list = $('cube-list'), says = $('cubes-says'), toggles = { pile: $('view-pile'), grid: $('view-grid') }
const c = canvas.getContext('2d')!, pile = new Pile(), still = matchMedia('(prefers-reduced-motion:reduce)')
const CARD = 33, SPARE = 200, TILT = -26 * Math.PI / 360
const HINTS = { pile: 'Grab one and throw it. Tap it to see how rare it is.', grid: 'Rarest first. They are saved in this browser only.' }

type View = keyof typeof toggles
type Cube = { saved: Saved; stickers: number[]; look: Look; body: Body; slot: HTMLElement; x: number; y: number }
let view: View = still.matches ? 'grid' : 'pile', cubes: Cube[] = [], pick: (s: Saved) => void = () => {}, raf = 0, last = 0, clock = 0
const holds = new Map<number, { cube: Cube; x: number; y: number; at: number; moved: boolean }>()
let tapped: Cube | null = null

function lookOf({ outcome: o }: Saved): Look {
  if (o === null) return { rim: '#f7b3c6', glow: 0, body: '#17090f' }
  if (o === 'impossible') return { rim: '#7d5a68', glow: 0, body: '#3b222d' }
  const t = tier(o)
  return { rim: t.color, glow: t.glow, body: '#17090f' }
}

function card(s: Saved, look: Look) {
  const li = document.createElement('li'), button = document.createElement('button'), slot = document.createElement('i'), o = s.outcome
  const write = (tag: string, text: string) => { const el = document.createElement(tag); el.textContent = text; button.append(el) }
  button.style.setProperty('--rim', look.rim)
  button.append(slot)
  write('b', o === null ? 'Not proved yet' : tier(o).name)
  write('span', o === null ? 'Open it to finish' : o === 'impossible' ? 'Cannot be solved' : label(o))
  if (typeof o === 'number' && o) write('span', odds(o))
  button.onclick = () => pick(s)
  li.append(button)
  return { li, slot }
}

/** Call once the page is showing: it needs the page's size. */
export function showCubes(saved: Saved[], onPick: (s: Saved) => void) {
  pick = onPick
  holds.clear()
  tapped = null
  cubes = []
  const cards = saved.map(s => card(s, lookOf(s)))
  list.replaceChildren(...cards.map(k => k.li))
  dress()
  measure()
  pile.drop(saved.length)
  cubes = saved.map((s, i) => ({ saved: s, stickers: [...s.stickers].map(Number), look: lookOf(s), body: pile.bodies[i], slot: cards[i].slot, x: 0, y: 0 }))
  measure()
  if (view === 'grid') cubes.forEach((k, i) => rest(k, i, 1))
  else if (still.matches) settle()
  start()
}

function dress() {
  root.classList.toggle('pile', view === 'pile')
  for (const v of ['pile', 'grid'] as const) toggles[v].setAttribute('aria-pressed', String(v === view))
  says.textContent = HINTS[view]
}

function measure() {
  if (root.hidden) return
  const box = root.getBoundingClientRect(), width = root.clientWidth, height = view === 'pile' ? root.clientHeight : innerHeight
  if (width !== pile.width || height !== pile.height) pile.wake()
  pile.width = width
  pile.height = height
  pile.size = Math.max(13, Math.min(72, width * 0.13, Math.sqrt((width * height * 0.35) / (6 * Math.max(1, cubes.length || list.children.length)))))
  if (view === 'grid') for (const k of cubes) { const r = k.slot.getBoundingClientRect(); k.x = r.left - box.left + r.width / 2; k.y = r.top - box.top + r.height / 2 }
  const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(width * dpr), h = Math.round((innerHeight + SPARE * 2) * dpr)
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; canvas.style.height = `${h / dpr}px` }
  start()
}

function settle() {
  for (let i = 0; i < 2400 && !pile.asleep; i++) pile.step()
}

function choose(next: View) {
  if (next === view) return
  const scrolled = scrollY
  view = next
  for (const h of holds.values()) h.cube.body.hold = null
  holds.clear()
  dress()
  if (view === 'pile') scrollTo(0, 0)
  measure()
  if (view === 'pile') {
    for (const { body: b } of cubes) {
      b.y -= scrolled
      if (b.y > pile.height - b.a) { b.x = Math.random() * pile.width; b.y = -Math.random() * pile.height }
      b.vx = (Math.random() - 0.5) * 500
      b.vy = -Math.random() * 500
      b.wx = (Math.random() - 0.5) * 8
      b.wy = (Math.random() - 0.5) * 8
      b.wz = (Math.random() - 0.5) * 8
    }
    pile.wake()
    if (still.matches) settle()
  } else if (still.matches) cubes.forEach((k, i) => rest(k, i, 1))
  start()
}

/** Moves a cube `share` of the way to its card, tilted like the big cube and turning on the spot. */
function rest({ body: b, x, y }: Cube, i: number, share: number) {
  const t = (still.matches ? -0.6 : clock * 0.3 + i * 0.7) / 2, to = [Math.cos(TILT) * Math.cos(t), Math.sin(TILT) * Math.cos(t), Math.cos(TILT) * Math.sin(t), Math.sin(TILT) * Math.sin(t)]
  const side = to.reduce((n, v, k) => n + v * b.q[k], 0) < 0 ? -1 : 1
  b.x += (x - b.x) * share
  b.y += (y - b.y) * share
  b.a += (CARD - b.a) * share
  b.q = b.q.map((v, k) => v + (to[k] * side - v) * share)
  const n = Math.hypot(...b.q) || 1
  b.q = b.q.map(v => v / n)
  pose(b)
}

function start() {
  if (raf || root.hidden) return
  last = performance.now()
  raf = requestAnimationFrame(frame)
}

function frame(now: number) {
  raf = 0
  if (root.hidden) return
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000))
  last = now
  clock += dt
  if (view === 'pile') pile.advance(dt)
  else cubes.forEach((k, i) => rest(k, i, 1 - Math.exp(-11 * dt)))
  draw()
  if (view === 'grid' || !pile.asleep) raf = requestAnimationFrame(frame)
}

// The canvas sits in the page and scrolls with it, so cubes never lag behind their cards.
function draw() {
  const dpr = canvas.width / (root.clientWidth || 1), top = scrollY - SPARE, bottom = top + canvas.height / dpr
  canvas.style.top = `${top}px`
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.clearRect(0, 0, canvas.width, canvas.height)
  c.setTransform(dpr, 0, 0, dpr, 0, -top * dpr)
  // the brightest go last, so their glow falls on their neighbours
  for (const k of [...cubes].sort((p, q) => p.look.glow - q.look.glow)) if (k.body.y > top - k.body.a * 4 && k.body.y < bottom + k.body.a * 4) paintCube(c, k.body, k.stickers, k.look)
}

const point = (e: PointerEvent) => { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
const under = (e: PointerEvent) => { const p = point(e); return cubes.find(k => covers(k.body, p.x, p.y)) ?? cubes.find(k => covers(k.body, p.x, p.y, 8)) }

root.addEventListener('pointerdown', e => {
  tapped = null
  if (view !== 'pile' || e.button || (e.target as HTMLElement).closest('button')) return
  const cube = under(e)
  if (!cube || cube.body.hold) return
  const p = point(e)
  root.setPointerCapture(e.pointerId)
  holds.set(e.pointerId, { cube, x: p.x - cube.body.x, y: p.y - cube.body.y, at: performance.now(), moved: false })
  cube.body.hold = { x: cube.body.x, y: cube.body.y }
  root.style.cursor = 'grabbing'
  pile.wake()
  start()
})
root.addEventListener('pointermove', e => {
  const h = holds.get(e.pointerId)
  if (!h) { if (e.pointerType === 'mouse') root.style.cursor = view === 'pile' && under(e) ? 'grab' : ''; return }
  const p = point(e), to = { x: p.x - h.x, y: p.y - h.y }
  if (Math.hypot(to.x - h.cube.body.hold!.x, to.y - h.cube.body.hold!.y) > 4) h.moved = true
  if (h.moved) h.cube.body.hold = to
  pile.wake()
  start()
})
const letGo = (e: PointerEvent) => {
  const h = holds.get(e.pointerId)
  if (!h) return
  holds.delete(e.pointerId)
  h.cube.body.hold = null
  root.style.cursor = ''
  if (e.type === 'pointerup' && !h.moved && performance.now() - h.at < 400) tapped = h.cube
  pile.wake()
  start()
}
root.addEventListener('pointerup', letGo)
root.addEventListener('pointercancel', letGo)
root.addEventListener('click', () => { const k = tapped; tapped = null; if (k) pick(k.saved) })

toggles.pile.onclick = () => choose('pile')
toggles.grid.onclick = () => choose('grid')
const sized = new ResizeObserver(measure)
sized.observe(root)
sized.observe(list)
