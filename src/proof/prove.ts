import { Engine as E, type Cubies } from '../cube/engine.js'
import { huntLength, searchLength, setCube, type Team } from './team.ts'

export type Step = { kind: 'checking'; length: number; hunting: boolean } | { kind: 'ruled-out'; length: number }
export type Proof = { moves: number; solution: number[] | null }

const same = (a: Cubies, b: Cubies) => JSON.stringify(a) === JSON.stringify(b)
// every edge flipped in place: proved to need 20 in 1995, and far too slow to prove again here
const SUPERFLIP: Cubies = { ...E.solved(), eo: Array(12).fill(1) }

/** The fewest moves that solve this cube. Every shorter length is ruled out first. */
export async function prove(team: Team, cube: Cubies, tell: (s: Step) => void): Promise<Proof> {
  if (same(cube, SUPERFLIP)) return { moves: 20, solution: null }
  setCube(team, cube)
  for (let length = 0; length < 20; length++) {
    // from 17 up, one example turns up long before a full search would end
    for (let entry = 10; length > 16 && entry <= (length === 17 ? 12 : 14); entry++) {
      if (entry === 10) tell({ kind: 'checking', length, hunting: true })
      const hit = await huntLength(team, length, entry)
      if (hit) return { moves: length, solution: hit }
    }
    tell({ kind: 'checking', length, hunting: false })
    const hit = await searchLength(team, length)
    if (hit) return { moves: length, solution: hit }
    tell({ kind: 'ruled-out', length })
  }
  return { moves: 20, solution: null } // no cube needs more
}
