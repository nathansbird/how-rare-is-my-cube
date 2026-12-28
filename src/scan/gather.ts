import { check, fill } from '../cube/legal.ts'
import type { Scanner } from '../cube/tracker.js'

const STICKERS = Array.from({ length: 54 }, (_, s) => s).filter(s => s % 9 !== 4)
const PATIENCE = 2200

/* Turns the tracker's settled colours into one whole cube. An impossible cube has to be seen in full: the solver app
   can work out hidden stickers, but only by assuming that the cube can be solved. */
export class Gather {
  stickers: number[] = Array.from({ length: 54 }, (_, s) => (s % 9 === 4 ? (s / 9) | 0 : -1))
  private doubt = new Map<number, number>()
  private retries = 0
  private oddSince = 0

  /** Returns the cube once it is complete and has held still for long enough to trust. */
  take(q: Scanner, now: number): { stickers: number[]; unsure: boolean } | null {
    for (const s of STICKERS) this.stickers[s] = q.sure(s)
    const whole = fill(this.stickers), { strange, faults } = check(whole)
    for (const s of this.doubt.keys()) if (!strange.includes(s)) this.doubt.delete(s)
    let forgot = false
    for (const s of strange) {
      const since = this.doubt.get(s) ?? now
      this.doubt.set(s, since)
      if (now - since > PATIENCE && this.retries < 3) { q.forget(s); this.stickers[s] = -1; this.doubt.delete(s); forgot = true }
    }
    if (forgot) this.retries++
    if (whole.includes(-1) || forgot) { this.oddSince = 0; return null }
    if (!strange.length && !faults.length) return { stickers: whole, unsure: false }
    this.oddSince ||= now
    return now - this.oddSince > PATIENCE && (faults.length || this.retries >= 3) ? { stickers: whole, unsure: true } : null
  }

  doubtful(s: number) { return this.doubt.has(s) }
  missing(face: number) { let n = 0; for (let s = face * 9; s < face * 9 + 9; s++) if (this.stickers[s] < 0) n++; return n }
}
