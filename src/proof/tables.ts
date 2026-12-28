import { Engine as E, type Cubies } from '../cube/engine.js'


export type Layout = Record<string, WebAssembly.Global>

const SLICES = 495, FLIPS = 2048, TWISTS = 2187, PAIRS = FLIPS * SLICES
const choose = (n: number, k: number) => { if (k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r }
const twistOf = (c: Cubies) => c.co.slice(0, 7).reduce((t, x) => t * 3 + x, 0)
const flipOf = (c: Cubies) => c.eo.slice(0, 11).reduce((t, x) => t * 2 + x, 0)
const sliceOf = (c: Cubies) => { let r = 0, k = 4; for (let i = 11; i >= 0 && k; i--) if (c.ep[i] >= 8) r += choose(i, k--); return r }

const orient = (v: number, n: number, base: number) => {
  const a = Array(n).fill(0); let s = 0
  for (let i = n - 2; i >= 0; i--) { a[i] = v % base; v = (v / base) | 0; s += a[i] }
  a[n - 1] = (base - (s % base)) % base
  return a
}
const place = (v: number) => {
  const e = Array(12).fill(-1); let k = 4, q = 0
  for (let j = 11; j >= 0; j--) if (k && v >= choose(j, k)) { v -= choose(j, k); e[j] = 7 + k-- }
  return e.map(x => (x < 0 ? q++ : x))
}

const turned = (faces: string, mirrored = false) => Array.from({ length: 18 }, (_, m) => {
  const amount = m % 3
  return 'URFDLB'.indexOf(faces[(m / 3) | 0]) * 3 + (mirrored ? 2 - amount : amount)
})
// a quarter turn about the vertical axis, a half turn about the front axis, and a left-right mirror
const GENERATORS = [turned('UFLDBR'), turned('DLFURB'), turned('ULFDRB', true)]
/** What each move looks like to each of the three axes. */
export const AXES = [turned('URFDLB'), turned('RFULBD'), turned('FURBDL')]

function images(size: number, start: number, move: (c: number, m: number) => number) {
  const maps = GENERATORS.map(() => new Int32Array(size).fill(-1)), queue = new Int32Array(size)
  let head = 0, tail = 1
  queue[0] = start
  for (const g of maps) g[start] = start
  while (head < tail) {
    const c = queue[head++]
    for (let m = 0; m < 18; m++) {
      const n = move(c, m)
      if (maps[0][n] >= 0) continue
      GENERATORS.forEach((g, i) => (maps[i][n] = move(maps[i][c], g[m])))
      queue[tail++] = n
    }
  }
  return (c: number, s: number) => {
    if (s & 8) c = maps[2][c]
    if (s & 4) c = maps[1][c]
    for (let i = s & 3; i; i--) c = maps[0][c]
    return c
  }
}

export const HOME = sliceOf(E.solved())

/** Fills everything the prover needs except the big table, which the threads build together. */
export function writeTables(buffer: ArrayBufferLike, at: Layout) {
  const u16 = (name: string, n: number) => new Uint16Array(buffer, at[name].value, n), u8 = (name: string, n: number) => new Uint8Array(buffer, at[name].value, n), u32 = (name: string, n: number) => new Uint32Array(buffer, at[name].value, n)
  const twist = u16('TWIST_MOVE', TWISTS * 18), flip = u16('FLIP_MOVE', FLIPS * 18), slice = u16('SLICE_MOVE', SLICES * 18), home: Cubies = E.solved(), moves = E.MV
  for (let i = 0; i < TWISTS; i++) for (let m = 0; m < 18; m++) twist[i * 18 + m] = twistOf(E.mul({ ...home, co: orient(i, 8, 3) }, moves[m]))
  for (let i = 0; i < FLIPS; i++) for (let m = 0; m < 18; m++) flip[i * 18 + m] = flipOf(E.mul({ ...home, eo: orient(i, 12, 2) }, moves[m]))
  for (let i = 0; i < SLICES; i++) for (let m = 0; m < 18; m++) slice[i * 18 + m] = sliceOf(E.mul({ ...home, ep: place(i) }, moves[m]))

  const slice0 = sliceOf(home), turnTwist = images(TWISTS, 0, (c, m) => twist[c * 18 + m]), twistTurn = u16('TWIST_TURN', TWISTS * 16)
  for (let i = 0; i < TWISTS; i++) for (let s = 0; s < 16; s++) twistTurn[i * 16 + s] = turnTwist(i, s)

  const turnPair = images(PAIRS, slice0, (c, m) => flip[((c / SLICES) | 0) * 18 + m] * SLICES + slice[(c % SLICES) * 18 + m])
  const classOf = u32('CLASS_OF', PAIRS), rep = u32('CLASS_REP', 64430), same = u16('CLASS_SAME', 64430)
  classOf.fill(0xffffffff)
  let classes = 0
  for (let c = 0; c < PAIRS; c++) {
    if (classOf[c] !== 0xffffffff) continue
    rep[classes] = c
    let keep = 0
    for (let s = 0; s < 16; s++) if (turnPair(c, s) === c) keep |= 1 << s
    same[classes] = keep
    classes++
    // each image needs the symmetry that brings it back to c
    for (let s = 0; s < 16; s++) {
      const image = turnPair(c, s)
      if (classOf[image] !== 0xffffffff) continue
      for (let r = 0; r < 16; r++) if (turnPair(image, r) === c) { classOf[image] = ((classes - 1) << 4) | r; break }
    }
  }
  if (classes !== 64430) throw Error(`expected 64430 classes, found ${classes}`)

  const near = (name: string, size: number, table: Uint16Array) => {
    const d = u8(name, size * SLICES).fill(99), queue = new Int32Array(d.length)
    let head = 0, tail = 1
    queue[0] = slice0; d[slice0] = 0
    while (head < tail) {
      const c = queue[head++], a = (c / SLICES) | 0, b = c % SLICES
      for (let m = 0; m < 18; m++) { const n = table[a * 18 + m] * SLICES + slice[b * 18 + m]; if (d[n] === 99) { d[n] = d[c] + 1; queue[tail++] = n } }
    }
  }
  near('TWIST_NEAR', TWISTS, twist)
  near('FLIP_NEAR', FLIPS, flip)

  // what each axis sees, read straight off the pieces: X as that axis sees it is turn⁻¹ · X · turn
  const bytes = u8('AXIS', 192), inside = u32('INSIDE', 3), twistBits = u16('TWIST_BITS', 768), flipBits = u16('FLIP_BITS', 12288), sliceBits = u16('SLICE_BITS', 12288)
  AXES.forEach((axis, k) => {
    const turn = turnFor(axis), back = inverse(turn), o = k * 64
    for (let i = 0; i < 12; i++) { bytes[o + i] = (back.eo[i] << 4) | (back.ep[i] >= 8 ? 128 : 0); bytes[o + 16 + turn.ep[i]] = turn.eo[i] << 4 }
    for (let i = 0; i < 8; i++) { bytes[o + 32 + i] = back.co[i] << 4; bytes[o + 48 + turn.cp[i]] = turn.co[i] << 4 }
    for (let b = 0; b < 256; b++) twistBits[k * 256 + b] = twistOf({ ...home, co: turn.cp.map(p => (b >> p) & 1) })
    for (let b = 0; b < 4096; b++) {
      const seen = turn.ep.map(p => (b >> p) & 1)
      flipBits[k * 4096 + b] = flipOf({ ...home, eo: seen })
      if (seen.reduce((x, y) => x + y, 0) === 4) sliceBits[k * 4096 + b] = sliceOf({ ...home, ep: seen.map(x => (x ? 8 : 0)) })
    }
    axis.forEach((x, m) => { if (x % 3 === 1 || x < 3 || (x >= 9 && x < 12)) inside[k] |= 1 << m })
  })

  const right = u8('MOVE', 18 * 64), left = u8('MOVE_LEFT', 18 * 32)
  moves.forEach((m, i) => {
    right.set([...m.ep, 12, 13, 14, 15], i * 64); right.set(m.eo.map(x => x << 4), i * 64 + 16)
    right.set([...m.cp, 8, 9, 10, 11, 12, 13, 14, 15], i * 64 + 32); right.set(m.co.map(x => x << 4), i * 64 + 48)
    left.set(pack(m.ep, m.eo, 12), i * 32); left.set(pack(m.cp, m.co, 8), i * 32 + 16)
  })
  const after = u32('AFTER', 7), before = u32('BEFORE', 7)
  // never the same face twice running, and opposite faces in one order only
  for (let last = 0; last < 7; last++) for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0
    if (last === 6 || (f !== last && f + 3 !== last)) after[last] |= 1 << m
    if (last === 6 || (f !== last && last + 3 !== f)) before[last] |= 1 << m
  }
  u8('AXIS_MOVE', 54).set(AXES.flat())
  u8('HOME_CUBE', 32).set([...pack(home.ep, home.eo, 12), ...pack(home.cp, home.co, 8)])
}

const pack = (p: number[], o: number[], n: number) => Array.from({ length: 16 }, (_, i) => (i < n ? p[i] | (o[i] << 4) : i))

export function inverse(c: Cubies): Cubies {
  const r: Cubies = { cp: [], co: [], ep: [], eo: [] }
  c.cp.forEach((p, i) => { r.cp[p] = i; r.co[p] = (3 - c.co[i]) % 3 })
  c.ep.forEach((p, i) => { r.ep[p] = i; r.eo[p] = c.eo[i] })
  return r
}

/** The whole-cube turn that makes each move look the way this axis sees it. */
function turnFor(axis: number[]): Cubies {
  const face = (f: number) => (axis[f * 3] / 3) | 0, sits = (slots: number[][], n: number) => {
    const p: number[] = [], o: number[] = []
    slots.forEach((slot, i) => {
      const colours = slot.map(s => (s / 9) | 0), seen = colours.map(face)
      slots.forEach((other, j) => { for (let r = 0; r < n; r++) if (other.every((s, x) => ((s / 9) | 0) === seen[(x + r) % n])) { p[j] = i; o[j] = r } })
    })
    return [p, o]
  }
  const [cp, co] = sits(E.CF, 3), [ep, eo] = sits(E.EF, 2)
  for (const sign of [1, 2]) {
    const turn = { cp, co: co.map(x => (x * sign) % 3), ep, eo }, back = inverse(turn)
    if ((E.MV).every((m, i) => JSON.stringify(E.mul(back, E.mul(m, turn))) === JSON.stringify(E.MV[axis[i]]))) return turn
  }
  throw Error('no such turn of the cube')
}

export function writeCube(buffer: ArrayBufferLike, at: Layout, cube: Cubies) {
  const back = inverse(cube)
  new Uint8Array(buffer, at.CUBE.value, 64).set([...pack(cube.ep, cube.eo, 12), ...pack(cube.cp, cube.co, 8), ...pack(back.ep, back.eo, 12), ...pack(back.cp, back.co, 8)])
}
