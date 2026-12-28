import { LADDER, rank, type Outcome } from './rarity.ts'

/** `outcome` is null until the proof has finished. */
export type Saved = { stickers: string; outcome: Outcome | null; at: number }

const KEY = 'cubes'
const key = (stickers: number[]) => stickers.join('')
const valid = (s: Saved) => /^[0-5]{54}$/.test(s?.stickers) && (s.outcome === null || LADDER.includes(s.outcome))

function read(): Saved[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(all) ? all.filter(valid) : []
  } catch { return [] }
}
function write(all: Saved[]) {
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* storage is full or blocked */ }
}

/** Each state is kept once. Saving it again without an outcome never loses a proved one. */
export function save(stickers: number[], outcome: Outcome | null) {
  const all = read(), old = all.find(s => s.stickers === key(stickers))
  if (!old) all.push({ stickers: key(stickers), outcome, at: Date.now() })
  else if (outcome !== null) old.outcome = outcome
  write(all)
}
export const forget = (stickers: number[]) => write(read().filter(s => s.stickers !== key(stickers)))

const place = ({ outcome: o }: Saved) => (o === null ? 100 : o === 'impossible' ? 101 : o === 0 ? 102 : rank(o))
/** Rarest first, then the unproved, the impossible and the solved, which have no rank. */
export const inventory = () => read().sort((a, b) => place(a) - place(b) || b.at - a.at)
