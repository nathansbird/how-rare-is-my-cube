/* Exact lower bounds for cube solutions, shared by many threads over one memory.
   For each of the three axes, a two-bit table says how far a cube is from the subgroup
   <U,D,R2,F2,L2,B2> along that axis: 0 = 8 or less, 1 = 9, 2 = 10, 3 = 11 or more.
   Rows are the 64430 flip+slice classes under the 16 symmetries that keep the axis; columns are corner twists. */

const CLASSES: u32 = 64430, TWISTS: u32 = 2187, ROW: u32 = 547, SLICES: u32 = 495, PREFIXES: i32 = 5832;

export const CONTROL: u32 = 4096; // next chunk, chunks done, found length
export const PATH: u32 = CONTROL + 64;
export const CUBE: u32 = CONTROL + 128; // edges and corners, then the inverse's
export const HOME_CUBE: u32 = CONTROL + 192;
const LOCAL: u32 = 8192, SHARE: u32 = 32768; // working space for each of up to 16 threads
export const TWIST_MOVE: u32 = LOCAL + 16 * SHARE;
export const FLIP_MOVE: u32 = TWIST_MOVE + 2187 * 36;
export const SLICE_MOVE: u32 = FLIP_MOVE + 2048 * 36;
export const TWIST_TURN: u32 = SLICE_MOVE + 495 * 36;
export const CLASS_OF: u32 = TWIST_TURN + 2187 * 32;
export const CLASS_REP: u32 = CLASS_OF + 1013760 * 4;
export const CLASS_SAME: u32 = CLASS_REP + CLASSES * 4;
export const AXIS: u32 = (CLASS_SAME + CLASSES * 2 + 63) & ~63; // three axes: edge pieces, edge places, corner pieces, corner places
export const MOVE: u32 = AXIS + 3 * 64;
export const MOVE_LEFT: u32 = MOVE + 18 * 64;
export const INSIDE: u32 = MOVE_LEFT + 18 * 32; // moves in each axis's subgroup
export const AFTER: u32 = INSIDE + 16; // moves worth trying after a face, and before one
export const BEFORE: u32 = AFTER + 32;
export const TWIST_BITS: u32 = BEFORE + 32;
export const FLIP_BITS: u32 = TWIST_BITS + 3 * 512;
export const SLICE_BITS: u32 = FLIP_BITS + 3 * 8192;
export const AXIS_MOVE: u32 = SLICE_BITS + 3 * 8192;
export const TWIST_NEAR: u32 = AXIS_MOVE + 64;
export const FLIP_NEAR: u32 = TWIST_NEAR + 2187 * 495;
export const TABLE: u32 = ((FLIP_NEAR + 1013760) + 63) & ~63;
export const TABLE_BYTES: u32 = (CLASSES * ROW + 7) & ~7;

let local: u32 = LOCAL;
export function init(thread: u32): void { local = LOCAL + thread * SHARE; }

@inline function take(limit: i32): i32 { const i = atomic.add<i32>(CONTROL, 1); return i < limit ? i : -1; }
@inline function get(row: u32, t: u32): u32 { return (<u32>load<u8>(row + (t >> 2)) >> ((t & 3) << 1)) & 3; }

@inline function clear1(t: u32): u32 { const bit: u32 = 1; return ~(bit << ((t & 3) << 1)); }

/* ---------- building the table ---------- */
const CHUNK: i32 = 256;
const CHUNKS: i32 = 252;

// `home`: the solved cube's flip and slice
export function clear(home: u32): void { memory.fill(TABLE, 0xff, TABLE_BYTES); store<u8>(TABLE + (load<u32>(CLASS_OF + (home << 2)) >> 4) * ROW, 0xfd); }

function gather(row: u32, want: u32): i32 {
  const list = local + 2048;
  let n = 0;
  for (let t: u32 = 0; t < TWISTS; t++) if (get(row, t) == want) { store<u16>(list + (n << 1), <u16>t); n++; }
  return n;
}

// from every cube on the frontier (1), mark the neighbours nobody has reached (3) as new (2)
export function forward(): void {
  const list = local + 2048;
  for (let c = take(CHUNKS); c >= 0; c = take(CHUNKS)) {
    const end = min<u32>((c + 1) * CHUNK, CLASSES);
    for (let k: u32 = c * CHUNK; k < end; k++) {
      const n = gather(TABLE + k * ROW, 1);
      if (!n) continue;
      const rep = load<u32>(CLASS_REP + (k << 2)), flip = rep / SLICES, slice = rep % SLICES;
      for (let m: u32 = 0; m < 18; m++) {
        const x = load<u32>(CLASS_OF + ((<u32>load<u16>(FLIP_MOVE + ((flip * 18 + m) << 1)) * SLICES + load<u16>(SLICE_MOVE + ((slice * 18 + m) << 1))) << 2));
        const cls = x >> 4, turn = x & 15, row = TABLE + cls * ROW, same: u32 = load<u16>(CLASS_SAME + (cls << 1));
        for (let i = 0; i < n; i++) {
          const t: u32 = load<u16>(TWIST_TURN + (((<u32>load<u16>(TWIST_MOVE + ((<u32>load<u16>(list + (i << 1)) * 18 + m) << 1)) << 4) | turn) << 1));
          for (let q = same; q; q &= q - 1) {
            const u: u32 = load<u16>(TWIST_TURN + (((t << 4) | ctz(q)) << 1));
            if (get(row, u) == 3) atomic.and<u8>(row + (u >> 2), <u8>clear1(u));
          }
        }
      }
    }
  }
}

// for every cube nobody has reached, look for a neighbour on the frontier
export function backward(): void {
  const list = local + 2048;
  for (let c = take(CHUNKS); c >= 0; c = take(CHUNKS)) {
    const end = min<u32>((c + 1) * CHUNK, CLASSES);
    for (let k: u32 = c * CHUNK; k < end; k++) {
      const own = TABLE + k * ROW;
      let n = gather(own, 3);
      const rep = load<u32>(CLASS_REP + (k << 2)), flip = rep / SLICES, slice = rep % SLICES;
      for (let m: u32 = 0; m < 18 && n; m++) {
        const x = load<u32>(CLASS_OF + ((<u32>load<u16>(FLIP_MOVE + ((flip * 18 + m) << 1)) * SLICES + load<u16>(SLICE_MOVE + ((slice * 18 + m) << 1))) << 2));
        const turn = x & 15, row = TABLE + (x >> 4) * ROW;
        let left = 0;
        for (let i = 0; i < n; i++) {
          const t: u32 = load<u16>(list + (i << 1));
          const u: u32 = load<u16>(TWIST_TURN + (((<u32>load<u16>(TWIST_MOVE + ((t * 18 + m) << 1)) << 4) | turn) << 1));
          if (get(row, u) == 1) store<u8>(own + (t >> 2), load<u8>(own + (t >> 2)) & <u8>clear1(t));
          else { store<u16>(list + (left << 1), <u16>t); left++; }
        }
        n = left;
      }
    }
  }
}

// frontier becomes done, new becomes frontier
export function advance(): void {
  const step: u32 = 1 << 17, parts = <i32>((TABLE_BYTES + step - 1) / step);
  for (let c = take(parts); c >= 0; c = take(parts)) {
    const from = TABLE + <u32>c * step, end = min<u32>(from + step, TABLE + TABLE_BYTES);
    for (let p = from; p < end; p += 8) {
      const w = load<u64>(p), hi = (w >> 1) & 0x5555555555555555;
      store<u64>(p, hi | ((hi & w) << 1));
    }
  }
}

export function tally(value: u32): f64 {
  let sum: f64 = 0;
  for (let k: u32 = 0; k < CLASSES; k++) {
    let n = 0;
    for (let t: u32 = 0; t < TWISTS; t++) if (get(TABLE + k * ROW, t) == value) n++;
    sum += <f64>(n * 16 / <i32>popcnt<u32>(load<u16>(CLASS_SAME + (k << 1))));
  }
  return sum;
}

/* ---------- searching ----------
   A solution of X is also, read backwards, a solution of X's inverse, so each step may take either the first or the
   last move of what is left. Both cubes are kept. A move inside an axis's subgroup cannot bring the other cube closer
   along that axis, which rules out most moves before they are tried.
   Edges are bytes of piece | flip << 4, corners piece | twist << 4. Cubes sit in frames of 176 bytes:
   edges and corners, the inverse's edges and corners, three distances for each, then each axis's flip, slice and twist. */
const FRAME: u32 = 176, FIRST: u32 = 0, LAST: u32 = 32, FRAMES: u32 = 128;
// where each part of a frame sits, for the cube and for its inverse
@inline function farOf(side: u32): u32 { return 64 + side * 12; }
@inline function seenOf(side: u32): u32 { return 96 + side * 36; }
let nodes: f64 = 0;
export function visited(): f64 { const n = nodes; nodes = 0; return n; }

@inline function mod3(x: v128): v128 { return i8x16.min_u(x, i8x16.sub(x, i8x16.splat(0x30))); }
@inline function pieces(x: v128): v128 { return v128.and(x, i8x16.splat(15)); }

// how far along an axis, at least. Exact from 9 up; below that only worked out when `rest` is small enough to need it
@inline function look(flip: u32, slice: u32, twist: u32, rest: i32): i32 {
  const fs = flip * SLICES + slice, y = load<u32>(CLASS_OF + (fs << 2)), v = get(TABLE + (y >> 4) * ROW, load<u16>(TWIST_TURN + (((twist << 4) | (y & 15)) << 1)));
  if (rest > 8) return 8 + v;
  return v ? 8 + v : max<i32>(load<u8>(TWIST_NEAR + twist * SLICES + slice), load<u8>(FLIP_NEAR + fs));
}

// after a move on the right, what each axis sees follows from what it saw before
@inline function walk(from: u32, to: u32, k: u32, m: u32, rest: i32): i32 {
  const p = from + k * 12, o = to + k * 12, x: u32 = load<u8>(AXIS_MOVE + k * 18 + m);
  const flip: u32 = load<u16>(FLIP_MOVE + ((load<u32>(p) * 18 + x) << 1)), slice: u32 = load<u16>(SLICE_MOVE + ((load<u32>(p, 4) * 18 + x) << 1)), twist: u32 = load<u16>(TWIST_MOVE + ((load<u32>(p, 8) * 18 + x) << 1));
  store<u32>(o, flip); store<u32>(o, slice, 4); store<u32>(o, twist, 8);
  return look(flip, slice, twist, rest);
}

// after a move on the left it has to be read off the pieces
@inline function read(e: v128, c: v128, to: u32, k: u32, rest: i32): i32 {
  const a = AXIS + (k << 6), o = to + k * 12, g = i8x16.swizzle(v128.load(a), pieces(e));
  const flips = i8x16.bitmask(i8x16.shl(v128.xor(v128.xor(e, g), v128.load(a, 16)), 3)) & 0xfff, places = i8x16.bitmask(g) & 0xfff;
  const t = mod3(i8x16.add(mod3(i8x16.add(v128.and(c, i8x16.splat(0x30)), i8x16.swizzle(v128.load(a, 32), pieces(c)))), v128.load(a, 48)));
  const ones = i8x16.bitmask(i8x16.shl(t, 3)) & 0xff, twos = i8x16.bitmask(i8x16.shl(t, 2)) & 0xff;
  const twist = <u32>load<u16>(TWIST_BITS + (((k << 8) | ones) << 1)) + (<u32>load<u16>(TWIST_BITS + (((k << 8) | twos) << 1)) << 1);
  const slice: u32 = load<u16>(SLICE_BITS + (((k << 12) | places) << 1)), flip: u32 = load<u16>(FLIP_BITS + (((k << 12) | flips) << 1));
  store<u32>(o, flip); store<u32>(o, slice, 4); store<u32>(o, twist, 8);
  return look(flip, slice, twist, rest);
}

// the other cube after its move on the left. Inside an axis's subgroup that axis sees no change
@inline function follow(e: v128, c: v128, at: u32, next: u32, side: u32, k: u32, m: u32, rest: i32): i32 {
  if (!((load<u32>(INSIDE + (k << 2)) >> m) & 1)) return read(e, c, next + seenOf(side), k, rest);
  const p = at + seenOf(side) + k * 12, o = next + seenOf(side) + k * 12;
  store<u64>(o, load<u64>(p)); store<u32>(o, load<u32>(p, 8), 8);
  return rest > 8 ? load<i32>(at + farOf(side) + (k << 2)) : look(load<u32>(p), load<u32>(p, 4), load<u32>(p, 8), rest);
}

@inline function rightEdges(e: v128, m: u32): v128 { const p = MOVE + (m << 6); return v128.xor(i8x16.swizzle(e, v128.load(p)), v128.load(p, 16)); }
@inline function rightCorners(c: v128, m: u32): v128 { const p = MOVE + (m << 6); return mod3(i8x16.add(i8x16.swizzle(c, v128.load(p, 32)), v128.load(p, 48))); }
@inline function leftEdges(e: v128, m: u32): v128 { return v128.xor(i8x16.swizzle(v128.load(MOVE_LEFT + (m << 5)), pieces(e)), v128.and(e, i8x16.splat(0x10))); }
@inline function leftCorners(c: v128, m: u32): v128 { return mod3(i8x16.add(i8x16.swizzle(v128.load(MOVE_LEFT + (m << 5), 16), pieces(c)), v128.and(c, i8x16.splat(0x30)))); }
@inline function undo(m: u32): u32 { return m + 2 - 2 * (m % 3); }

@inline function blocked(d: u32, left: i32): u32 {
  return (load<i32>(d) == left ? load<u32>(INSIDE) : 0) | (load<i32>(d, 4) == left ? load<u32>(INSIDE, 4) : 0) | (load<i32>(d, 8) == left ? load<u32>(INSIDE, 8) : 0);
}

function solved(at: u32): bool {
  return !v128.any_true(v128.or(v128.xor(v128.load(at), v128.load(HOME_CUBE)), v128.xor(v128.load(at, 16), v128.load(HOME_CUBE, 16))));
}

// front, back: how many moves are fixed so far at each end. lastFront, lastBack: their faces, 6 for none
function go(left: i32, at: u32, front: u32, back: u32, lastFront: u32, lastBack: u32): bool {
  if (!left) { store<u8>(local + LAST + 31, <u8>back); return solved(at); }
  if (left > 8 && atomic.load<i32>(CONTROL + 8)) return false;
  nodes += 1;
  const a = load<u32>(AFTER + (lastFront << 2)) & ~blocked(at + farOf(1), left), b = load<u32>(BEFORE + (lastBack << 2)) & ~blocked(at + farOf(0), left);
  const inFront = popcnt(a) <= popcnt(b), rest = left - 1, next = at + FRAME;
  const own: u32 = inFront ? 0 : 1, other = own ^ 1, seen = at + seenOf(own), nextSeen = next + seenOf(own), nextFar = next + farOf(own);
  // the axis furthest from home rules out the most, so ask it first
  let k0: u32 = 0, k1: u32 = 1, k2: u32 = 2;
  const d0 = load<i32>(at + farOf(own)), d1 = load<i32>(at + farOf(own), 4), d2 = load<i32>(at + farOf(own), 8);
  if (d1 > d0 && d1 >= d2) { k0 = 1; k1 = 0; } else if (d2 > d0 && d2 > d1) { k0 = 2; k2 = 0; }
  let todo = inFront ? a : b;
  if (rest == 9) {
    let keep: u32 = 0;
    for (let i = todo; i; i &= i - 1) { const m = ctz(i); keep |= u32(walk(seen, nextSeen, k0, inFront ? m : undo(m), 99) <= 9) << m; }
    todo = keep;
  }
  for (; todo; todo &= todo - 1) {
    const m = ctz(todo), x = inFront ? m : undo(m), y = undo(x); // x goes on the right of the cube in hand, y on the left of the other
    const p = walk(seen, nextSeen, k0, x, rest); if (p > rest) continue;
    const q = walk(seen, nextSeen, k1, x, rest); if (q > rest) continue;
    const r = walk(seen, nextSeen, k2, x, rest); if (r > rest) continue;
    // the last move always lies inside one axis's subgroup, so all three cannot be this far away
    if (rest && min(p, min(q, r)) >= rest) continue;
    const e = leftEdges(v128.load(at + (other << 5)), y), c = leftCorners(v128.load(at + (other << 5), 16), y);
    const s = follow(e, c, at, next, other, 0, m, rest); if (s > rest) continue;
    const t = follow(e, c, at, next, other, 1, m, rest); if (t > rest) continue;
    const u = follow(e, c, at, next, other, 2, m, rest); if (u > rest) continue;
    if (rest && min(s, min(t, u)) >= rest) continue;
    store<i32>(nextFar + (k0 << 2), p); store<i32>(nextFar + (k1 << 2), q); store<i32>(nextFar + (k2 << 2), r);
    store<i32>(next + farOf(other), s); store<i32>(next + farOf(other), t, 4); store<i32>(next + farOf(other), u, 8);
    v128.store(next + (other << 5), e); v128.store(next + (other << 5), c, 16);
    v128.store(next + (own << 5), rightEdges(v128.load(at + (own << 5)), x)); v128.store(next + (own << 5), rightCorners(v128.load(at + (own << 5), 16), x), 16);
    if (inFront) { store<u8>(local + FIRST + front, <u8>m); if (go(rest, next, front + 1, back, m / 3, lastBack)) return true; }
    else { store<u8>(local + LAST + back, <u8>m); if (go(rest, next, front, back + 1, lastFront, m / 3)) return true; }
  }
  return false;
}

/* The same step while there are 11 or more moves left. Little can be ruled out this early, so every child is worked
   out in full first: this lets the slow lookups in the big table overlap. */
function wide(left: i32, at: u32, front: u32, back: u32, lastFront: u32, lastBack: u32): bool {
  if (atomic.load<i32>(CONTROL + 8)) return false;
  nodes += 1;
  const a = load<u32>(AFTER + (lastFront << 2)) & ~blocked(at + farOf(1), left), b = load<u32>(BEFORE + (lastBack << 2)) & ~blocked(at + farOf(0), left);
  const inFront = popcnt(a) <= popcnt(b), rest = left - 1, all = inFront ? a : b, own: u32 = inFront ? 0 : 1, other = own ^ 1;
  const e = v128.load(at + (own << 5)), c = v128.load(at + (own << 5), 16), oe = v128.load(at + (other << 5)), oc = v128.load(at + (other << 5), 16);
  let next = at + FRAME;
  for (let todo = all; todo; todo &= todo - 1, next += FRAME) {
    const m = ctz(todo), x = inFront ? m : undo(m), y = undo(x), ne = leftEdges(oe, y), nc = leftCorners(oc, y);
    v128.store(next + (own << 5), rightEdges(e, x)); v128.store(next + (own << 5), rightCorners(c, x), 16);
    v128.store(next + (other << 5), ne); v128.store(next + (other << 5), nc, 16);
    for (let k: u32 = 0; k < 3; k++) {
      store<i32>(next + farOf(own) + (k << 2), walk(at + seenOf(own), next + seenOf(own), k, x, 99));
      store<i32>(next + farOf(other) + (k << 2), follow(ne, nc, at, next, other, k, m, 99));
    }
  }
  const end = next;
  next = at + FRAME;
  for (let todo = all; todo; todo &= todo - 1, next += FRAME) {
    const m = ctz(todo), p = load<i32>(next + 64), q = load<i32>(next + 68), r = load<i32>(next + 72), s = load<i32>(next + 76), t = load<i32>(next + 80), u = load<i32>(next + 84);
    if (max(max(p, max(q, r)), max(s, max(t, u))) > rest || min(p, min(q, r)) >= rest || min(s, min(t, u)) >= rest) continue;
    if (next != end) memory.copy(end, next, FRAME);
    let f = lastFront, g = lastBack;
    if (inFront) { store<u8>(local + FIRST + front, <u8>m); f = m / 3; } else { store<u8>(local + LAST + back, <u8>m); g = m / 3; }
    if (rest > 10 ? wide(rest, end, front + u32(inFront), back + u32(!inFront), f, g) : go(rest, end, front + u32(inFront), back + u32(!inFront), f, g)) return true;
  }
  return false;
}

function measure(at: u32, rest: i32): void {
  for (let side: u32 = 0; side < 2; side++) for (let k: u32 = 0; k < 3; k++) {
    store<i32>(at + farOf(side) + (k << 2), read(v128.load(at + (side << 5)), v128.load(at + (side << 5), 16), at + seenOf(side), k, rest));
  }
}

function step(from: u32, to: u32, m: u32): void {
  v128.store(to, rightEdges(v128.load(from), m)); v128.store(to, rightCorners(v128.load(from, 16), m), 16);
  v128.store(to, leftEdges(v128.load(from, 32), undo(m)), 32); v128.store(to, leftCorners(v128.load(from, 48), undo(m)), 48);
}

// the six distances of the cube itself, for checking against another way of working them out
export function probe(i: u32): i32 { const top = local + FRAMES; memory.copy(top, CUBE, 64); measure(top, 99); return load<i32>(top + 64 + (i << 2)); }

function report(length: i32): void {
  if (atomic.cmpxchg<i32>(CONTROL + 8, 0, length + 1) != 0) return;
  let n = 0;
  // moves fixed at the back were written last one first
  const back: i32 = load<u8>(local + LAST + 31);
  for (; n < length - back; n++) store<u8>(PATH + n, load<u8>(local + FIRST + n));
  for (let i = 0; i < back; i++) store<u8>(PATH + n + i, load<u8>(local + LAST + back - 1 - i));
}

// looks for a solution of exactly this length. Threads share the work by first three moves
export function search(length: i32): void {
  if (length < 6) {
    if (take(1) < 0) return;
    const top = local + FRAMES;
    memory.copy(top, CUBE, 64);
    measure(top, length);
    if (go(length, top, 0, 0, 6, 6)) report(length);
    return;
  }
  for (let i = take(PREFIXES); i >= 0; i = take(PREFIXES)) {
    const n: u32 = i * 2749 % PREFIXES, a = n % 18, b = n / 18 % 18, c = n / 324;
    if ((load<u32>(AFTER + (a / 3 << 2)) >> b) & (load<u32>(AFTER + (b / 3 << 2)) >> c) & 1) {
      const top = local + FRAMES, at = top + FRAME * 3;
      memory.copy(top, CUBE, 64);
      step(top, top + FRAME, a); step(top + FRAME, top + FRAME * 2, b); step(top + FRAME * 2, at, c);
      store<u8>(local + FIRST, <u8>a); store<u8>(local + FIRST + 1, <u8>b); store<u8>(local + FIRST + 2, <u8>c);
      measure(at, length - 3);
      if (length > 13 ? wide(length - 3, at, 3, 0, c / 3, 6) : go(length - 3, at, 3, 0, c / 3, 6)) report(length);
    }
    if (atomic.load<i32>(CONTROL + 8)) return;
    atomic.add<i32>(CONTROL + 4, 1);
  }
}

/* ---------- hunting ----------
   Finds most solutions of a given length far sooner than searching for all of them: first every way into one axis's
   subgroup in `entry` moves, then from there whatever is left. Finding nothing proves nothing. */
const VIEWS: i32 = 6 * 324;

function enter(left: i32, at: u32, k: u32, side: u32, depth: u32, last: u32, after: i32, entry: u32): bool {
  if (!left) {
    let e = v128.load(CUBE + (side << 5)), c = v128.load(CUBE + (side << 5), 16);
    for (let i: u32 = 0; i < entry; i++) { const x: u32 = load<u8>(local + 64 + i); e = rightEdges(e, x); c = rightCorners(c, x); }
    const top = local + FRAMES + FRAME * 24;
    for (let i: u32 = 0; i < 3; i++) { const d = read(e, c, top + seenOf(side), i, after); if (d > after) return false; store<i32>(top + farOf(side) + (i << 2), d); }
    let oe = v128.load(CUBE + ((side ^ 1) << 5)), oc = v128.load(CUBE + ((side ^ 1) << 5), 16);
    for (let i: u32 = 0; i < entry; i++) { const y = undo(load<u8>(local + 64 + i)); oe = leftEdges(oe, y); oc = leftCorners(oc, y); }
    for (let i: u32 = 0; i < 3; i++) { const d = read(oe, oc, top + seenOf(side ^ 1), i, after); if (d > after) return false; store<i32>(top + farOf(side ^ 1) + (i << 2), d); }
    v128.store(top + (side << 5), e); v128.store(top + (side << 5), c, 16);
    v128.store(top + ((side ^ 1) << 5), oe); v128.store(top + ((side ^ 1) << 5), oc, 16);
    for (let i: u32 = 0; i < entry; i++) { const x: u32 = load<u8>(local + 64 + i); store<u8>(local + (side ? LAST : FIRST) + i, <u8>(side ? undo(x) : x)); }
    return go(after, top, side ? 0 : entry, side ? entry : 0, 6, 6);
  }
  if (atomic.load<i32>(CONTROL + 8)) return false;
  const rest = left - 1;
  let todo = load<u32>(AFTER + (last << 2));
  if (!rest) todo &= ~load<u32>(INSIDE + (k << 2)); // coming in on an inside move would mean being in already
  for (; todo; todo &= todo - 1) {
    const m = ctz(todo);
    if (walk(at, at + 36, k, m, rest) > rest) continue;
    store<u8>(local + 64 + depth, <u8>m);
    if (enter(rest, at + 36, k, side, depth + 1, m / 3, after, entry)) return true;
  }
  return false;
}

export function hunt(length: i32, entry: i32): void {
  for (let i = take(VIEWS); i >= 0; i = take(VIEWS)) {
    const n: u32 = i * 685 % VIEWS, a = n % 18, b = n / 18 % 18, view = n / 324, side = view & 1, k = view >> 1, at = local + FRAMES;
    if ((load<u32>(AFTER + (a / 3 << 2)) >> b) & 1) {
      read(v128.load(CUBE + (side << 5)), v128.load(CUBE + (side << 5), 16), at, k, 99);
      walk(at, at + 36, k, a, 99); walk(at + 36, at + 72, k, b, 99);
      store<u8>(local + 64, <u8>a); store<u8>(local + 65, <u8>b);
      if (enter(entry - 2, at + 72, k, side, 2, b / 3, length - entry, entry)) report(length);
    }
    if (atomic.load<i32>(CONTROL + 8)) return;
    atomic.add<i32>(CONTROL + 4, 1);
  }
}
