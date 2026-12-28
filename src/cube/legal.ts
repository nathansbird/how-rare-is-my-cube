import { Engine as E } from './engine.js'

export type Fault = 'corner' | 'edge' | 'swap'
/** `strange`: stickers on pieces that no cube has, or that appear twice. `faults`: real pieces, put together so no turns can solve them. */
export type Check = { strange: number[]; faults: Fault[] }

const side = (s: number) => (s / 9) | 0
export const SLOTS = [...E.CF, ...E.EF]
const odd = (p: number[]) => p.reduce((n, x, i) => n + p.slice(i + 1).filter(y => y < x).length, 0) % 2

function pieceAt(st: number[], slot: number[], kind: number[][]) {
  const n = slot.length
  for (let piece = 0; piece < kind.length; piece++) for (let turn = 0; turn < n; turn++) if (slot.every((_, k) => st[slot[(k + turn) % n]] === side(kind[piece][k]))) return { piece, turn }
  return null
}

export function check(st: number[]): Check {
  const strange: number[] = [], faults: Fault[] = []
  const read = (slots: number[][]) => {
    const found = slots.map(slot => (slot.some(s => st[s] < 0) ? null : pieceAt(st, slot, slots)))
    slots.forEach((slot, i) => {
      if (slot.some(s => st[s] < 0)) return
      if (!found[i] || found.some((f, j) => j !== i && f?.piece === found[i]!.piece)) strange.push(...slot)
    })
    return found
  }
  const corners = read(E.CF), edges = read(E.EF)
  if (!strange.length && !st.includes(-1)) {
    if (corners.reduce((n, c) => n + c!.turn, 0) % 3) faults.push('corner')
    if (edges.reduce((n, e) => n + e!.turn, 0) % 2) faults.push('edge')
    if (odd(corners.map(c => c!.piece)) !== odd(edges.map(e => e!.piece))) faults.push('swap')
  }
  return { strange, faults }
}

/** Fills in a piece's last unseen sticker where its other stickers, and the pieces already found, leave one choice. */
export function fill(st: number[]) {
  const out = st.slice()
  for (const slots of [E.CF, E.EF]) {
    const taken = new Set(slots.map(slot => (slot.some(s => out[s] < 0) ? -1 : pieceAt(out, slot, slots)?.piece ?? -1)))
    for (const slot of slots) {
      const unseen = slot.filter(s => out[s] < 0)
      if (unseen.length !== 1) continue
      const fits = [0, 1, 2, 3, 4, 5].filter(c => { const t = out.slice(); t[unseen[0]] = c; const p = pieceAt(t, slot, slots); return p && !taken.has(p.piece) })
      if (fits.length === 1) out[unseen[0]] = fits[0]
    }
  }
  return out
}
