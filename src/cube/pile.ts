/* Cubes that turn freely in 3D but only move across the screen. What collides is each cube's outline as the camera
   sees it, so no cube can pass in front of or behind another. That outline is the sum of the cube's three edges,
   flattened: at most six sides, in parallel pairs. x runs right, y down, z towards the camera. */

export type Body = {
  x: number; y: number; vx: number; vy: number
  /** Orientation as a quaternion: w, x, y, z. */
  q: number[]
  wx: number; wy: number; wz: number
  /** Half the length of an edge. */
  a: number
  /** Where the cube's x, y and z axes point, three numbers each. */
  m: number[]
  /** The three edges as seen on screen: x, y each. */
  g: number[]
  hold: { x: number; y: number } | null
  touching: boolean
}
type Contact = { a: Body; b: Body | null; nx: number; ny: number; ax: number; ay: number; bx: number; by: number; sep: number; pn: number; pt: number; kn: number; kt: number; bounce: number }

export const STEP = 1 / 240
const GRAVITY = 2600, FRICTION = 0.45, BOUNCE = 0.25, SLOP = 0.5, NEAR = 1, FASTEST = 3600, ROUNDS = 10

export function pose(b: Body) {
  const [w, x, y, z] = b.q, m = b.m
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y + w * z); m[2] = 2 * (x * z - w * y)
  m[3] = 2 * (x * y - w * z); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z + w * x)
  m[6] = 2 * (x * z + w * y); m[7] = 2 * (y * z - w * x); m[8] = 1 - 2 * (x * x + y * y)
  for (let i = 0; i < 3; i++) { b.g[i * 2] = 2 * b.a * m[i * 3]; b.g[i * 2 + 1] = 2 * b.a * m[i * 3 + 1] }
}

export function body(x: number, y: number, a: number): Body {
  const q = Array.from({ length: 4 }, () => Math.random() - 0.5), n = Math.hypot(...q) || 1, spin = () => (Math.random() - 0.5) * 8
  const b: Body = { x, y, vx: 0, vy: 0, q: q.map(v => v / n), wx: spin(), wy: spin(), wz: spin(), a, m: Array(9).fill(0), g: Array(6).fill(0), hold: null, touching: false }
  pose(b)
  return b
}

function spinBy(b: Body, h: number) {
  const [w, x, y, z] = b.q, { wx, wy, wz } = b, k = h / 2
  const q = [w - k * (wx * x + wy * y + wz * z), x + k * (wx * w + wy * z - wz * y), y + k * (wy * w + wz * x - wx * z), z + k * (wz * w + wx * y - wy * x)], n = Math.hypot(...q)
  for (let i = 0; i < 4; i++) b.q[i] = q[i] / n
}

/** How far the outline reaches from its middle in direction n. */
export const reach = ({ g }: Body, nx: number, ny: number) => (Math.abs(g[0] * nx + g[1] * ny) + Math.abs(g[2] * nx + g[3] * ny) + Math.abs(g[4] * nx + g[5] * ny)) / 2

/** Calls back with the unit normal of each pair of sides. */
function sides(b: Body, each: (nx: number, ny: number, k: number) => boolean | void) {
  for (let k = 0; k < 3; k++) {
    const x = b.g[k * 2], y = b.g[k * 2 + 1], n = Math.hypot(x, y)
    if (n > b.a * 0.02 && each(-y / n, x / n, k)) return true
  }
  return false
}

export const covers = (b: Body, x: number, y: number, room = 0) => !sides(b, (nx, ny) => Math.abs((x - b.x) * nx + (y - b.y) * ny) > reach(b, nx, ny) + room)

/** The outline's corners, in order around it. */
export function outline(b: Body, scale = 1) {
  const e = [0, 1, 2].map(k => { const x = b.g[k * 2] * scale, y = b.g[k * 2 + 1] * scale; return y < 0 || (y === 0 && x < 0) ? [-x, -y] : [x, y] }).sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]))
  let x = b.x - (e[0][0] + e[1][0] + e[2][0]) / 2, y = b.y - (e[0][1] + e[1][1] + e[2][1]) / 2
  return [...e, ...e.map(([p, q]) => [-p, -q])].map(([p, q]) => { const at = [x, y]; x += p; y += q; return at })
}

/** The side that faces direction n most squarely, as its two ends. */
function sideFacing(b: Body, nx: number, ny: number) {
  let best = -1, k = 0, mx = 0, my = 0
  sides(b, (x, y, i) => { const d = x * nx + y * ny; if (Math.abs(d) > best) { best = Math.abs(d); k = i; mx = d < 0 ? -x : x; my = d < 0 ? -y : y } })
  let x = b.x, y = b.y
  for (let j = 0; j < 3; j++) if (j !== k) { const s = b.g[j * 2] * mx + b.g[j * 2 + 1] * my < 0 ? -0.5 : 0.5; x += b.g[j * 2] * s; y += b.g[j * 2 + 1] * s }
  const ex = b.g[k * 2] / 2, ey = b.g[k * 2 + 1] / 2
  return [[x - ex, y - ey], [x + ex, y + ey]]
}

export class Pile {
  bodies: Body[] = []
  width = 0
  height = 0
  /** The size every cube grows or shrinks towards. */
  size = 40
  asleep = false
  private quiet = 0
  private spare = 0
  private before = new Map<number, Contact[]>()

  wake() { this.asleep = false; this.quiet = 0 }

  /** Lines the cubes up above the page. The first ones land last, so they end up on top. */
  drop(count: number) {
    const gap = this.size * 3.6, across = Math.max(1, Math.floor(this.width / gap)), column = this.width / across
    this.bodies = Array.from({ length: count }, (_, i) => {
      const k = count - 1 - i
      return body(((k % across) + 0.5) * column + (Math.random() - 0.5) * (column - gap), -gap * (0.6 + Math.floor(k / across)), this.size)
    })
    this.before.clear()
    this.wake()
  }

  advance(seconds: number) {
    this.spare = Math.min(this.spare + seconds, STEP * 10)
    for (; this.spare >= STEP && !this.asleep; this.spare -= STEP) this.step()
  }

  step() {
    const { bodies, width, height } = this
    for (const b of bodies) {
      b.a += (this.size - b.a) * 0.03
      pose(b)
      b.touching = false
      if (b.hold) {
        const x = Math.max(b.a, Math.min(width - b.a, b.hold.x)), y = Math.min(height - b.a, b.hold.y)
        b.vx += ((x - b.x) * 28 - b.vx) * 0.3
        b.vy += ((y - b.y) * 28 - b.vy) * 0.3
        const roll = 0.35 / b.a
        b.wx += (-b.vy * roll - b.wx) * 0.06
        b.wy += (b.vx * roll - b.wy) * 0.06
      } else b.vy += GRAVITY * STEP
      const fast = Math.hypot(b.vx, b.vy) / FASTEST
      if (fast > 1) { b.vx /= fast; b.vy /= fast }
    }

    const contacts = this.meet()
    for (const c of contacts) if (c.pn) push(c, c.pn, c.pt)
    for (let round = 0; round < ROUNDS; round++) for (const c of contacts) settle(c)

    let still = true
    for (const b of bodies) {
      const slow = b.touching && !b.hold && Math.hypot(b.vx, b.vy) < 14 && Math.abs(b.wz) * b.a < 14
      if (slow) { b.vx *= 0.94; b.vy *= 0.94; b.wz *= 0.94 }
      b.x = Math.max(0, Math.min(width, b.x + b.vx * STEP))
      b.y = Math.min(height, b.y + b.vy * STEP)
      const fade = Math.exp(-(b.touching && !b.hold ? 5 : 0.5) * STEP)
      b.wx *= fade
      b.wy *= fade
      b.wz *= Math.exp(-0.8 * STEP)
      spinBy(b, STEP)
      pose(b)
      if (!slow || Math.hypot(b.wx, b.wy) > 0.05 || Math.abs(this.size - b.a) > 0.1) still = false
    }
    this.quiet = still ? this.quiet + STEP : 0
    if (this.quiet > 0.4) this.asleep = true
  }

  private meet() {
    const all: Contact[] = [], now = new Map<number, Contact[]>(), { bodies, width, height } = this
    const add = (key: number, a: Body, b: Body | null, nx: number, ny: number, points: number[][]) => {
      const old = this.before.get(key), list: Contact[] = []
      for (const [x, y, sep] of points) {
        const ax = x - a.x, ay = y - a.y, bx = b ? x - b.x : 0, by = b ? y - b.y : 0, ia = 1.5 / (a.a * a.a), ib = b ? 1.5 / (b.a * b.a) : 0
        const cross = (px: number, py: number) => 1 + (b ? 1 : 0) + ia * (ax * py - ay * px) ** 2 + ib * (bx * py - by * px) ** 2
        const c: Contact = { a, b, nx, ny, ax, ay, bx, by, sep, pn: 0, pt: 0, kn: 1 / cross(nx, ny), kt: 1 / cross(-ny, nx), bounce: 0 }
        const speed = -along(c, nx, ny), same = old?.find(o => Math.hypot(o.ax - ax, o.ay - ay) < a.a * 0.25)
        if (same) { c.pn = same.pn; c.pt = same.pt }
        if (speed > 160 && speed * STEP > sep) {
          c.bounce = speed * BOUNCE
          if (!old) for (const hit of [a, b]) if (hit) { const kick = Math.min(speed, 1200) / hit.a * 0.25; hit.wx += (Math.random() - 0.5) * kick; hit.wy += (Math.random() - 0.5) * kick }
        }
        list.push(c)
        all.push(c)
      }
      a.touching = true
      if (b) b.touching = true
      now.set(key, list)
    }

    const fastest = Math.max(0, ...bodies.map(b => Math.hypot(b.vx, b.vy)))
    const order = bodies.map((_, i) => i).sort((i, j) => bodies[i].x - bodies[j].x)
    order.forEach((i, n) => {
      const a = bodies[i]
      ;[[0, 1, height], [-1, 0, 0], [1, 0, width]].forEach(([nx, ny, at], wall) => {
        const near = NEAR + Math.hypot(a.vx, a.vy) * STEP
        if (a.x * nx + a.y * ny + reach(a, nx, ny) < at - near) return
        add(i * 4096 + 4090 + wall, a, null, nx, ny, sideFacing(a, nx, ny).map(([x, y]) => [x, y, at - x * nx - y * ny]).filter(p => p[2] < near))
      })
      for (let m = n + 1; m < order.length; m++) {
        const j = order[m], b = bodies[j], far = (a.a + b.a) * 1.733 + NEAR + fastest * 2 * STEP
        if (b.x - a.x > far) break
        if (Math.abs(b.y - a.y) > far) continue
        const [p, q] = i < j ? [a, b] : [b, a], hit = touch(p, q, NEAR + Math.hypot(a.vx - b.vx, a.vy - b.vy) * STEP)
        if (hit) add(Math.min(i, j) * 4096 + Math.max(i, j), p, q, hit.nx, hit.ny, hit.points)
      }
    })
    this.before = now
    return all
  }
}

/** Where two outlines meet, with the direction from `a` to `b`. */
export function touch(a: Body, b: Body, near = NEAR) {
  let least = Infinity, nx = 0, ny = 0, owner = a
  const dx = b.x - a.x, dy = b.y - a.y
  for (const from of [a, b]) {
    const apart = sides(from, (x, y) => {
      const d = x * dx + y * dy, over = reach(a, x, y) + reach(b, x, y) - Math.abs(d)
      if (over < -near) return true
      if (over < least - (from === b ? 0.2 : 0)) { least = over; owner = from; nx = d < 0 ? -x : x; ny = d < 0 ? -y : y }
    })
    if (apart) return null
  }
  const other = owner === a ? b : a, s = owner === a ? 1 : -1, ox = nx * s, oy = ny * s
  const [r0, r1] = sideFacing(owner, ox, oy), [p, q] = sideFacing(other, -ox, -oy), long = Math.hypot(r1[0] - r0[0], r1[1] - r0[1]) || 1, tx = (r1[0] - r0[0]) / long, ty = (r1[1] - r0[1]) / long
  const at = (e: number[]) => (e[0] - r0[0]) * tx + (e[1] - r0[1]) * ty, u = at(p), v = at(q), gap = (e: number[]) => [e[0], e[1], (e[0] - r0[0]) * ox + (e[1] - r0[1]) * oy]
  const cut = (t: number) => { const f = Math.abs(v - u) < 1e-6 ? 0 : Math.max(0, Math.min(1, (Math.max(0, Math.min(long, t)) - u) / (v - u))); return gap([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]) }
  const ends = [cut(u), cut(v)], points = ends.filter(e => e[2] < near)
  return { nx, ny, over: least, points: points.length ? points : [ends[0][2] < ends[1][2] ? ends[0] : ends[1]] }
}

/** How fast the two sides of a contact move apart in one direction. */
function along({ a, b, ax, ay, bx, by }: Contact, x: number, y: number) {
  const va = (a.vx - a.wz * ay) * x + (a.vy + a.wz * ax) * y
  return (b ? (b.vx - b.wz * by) * x + (b.vy + b.wz * bx) * y : 0) - va
}

function push({ a, b, nx, ny, ax, ay, bx, by }: Contact, n: number, t: number) {
  const x = nx * n - ny * t, y = ny * n + nx * t
  a.vx -= x; a.vy -= y; a.wz -= (ax * y - ay * x) * 1.5 / (a.a * a.a)
  if (b) { b.vx += x; b.vy += y; b.wz += (bx * y - by * x) * 1.5 / (b.a * b.a) }
}

function settle(c: Contact) {
  const want = c.bounce || (c.sep > 0 ? -c.sep / STEP : Math.min(900, Math.max(0, -c.sep - SLOP) * 0.12 / STEP))
  const n = Math.max(0, c.pn + (want - along(c, c.nx, c.ny)) * c.kn)
  push(c, n - c.pn, 0)
  c.pn = n
  const most = FRICTION * n, t = Math.max(-most, Math.min(most, c.pt - along(c, -c.ny, c.nx) * c.kt))
  push(c, 0, t - c.pt)
  c.pt = t
}
