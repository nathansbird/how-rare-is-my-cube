import { afterAll, beforeAll, expect, test } from 'vitest'
import { Engine as E, type Cubies } from '../src/cube/engine.js'
import { prove } from '../src/proof/prove.ts'
import { buildTable, huntLength, searchLength, setCube } from '../src/proof/team.ts'
import { nodeTeam } from './node-team.ts'

const team = nodeTeam(6), id = (c: Cubies) => JSON.stringify(c), home = id(E.solved())
beforeAll(() => buildTable(team), 60000)
afterAll(() => team.stop())

let seed = 11
const pick = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
function scramble(length: number) {
  const out: number[] = []
  while (out.length < length) { const m = pick(18), f = (m / 3) | 0, l = out.length ? (out[out.length - 1] / 3) | 0 : -9; if (f !== l && f + 3 !== l) out.push(m) }
  return out
}

test('the table matches the known count of cubes at each distance', () => {
  expect([0, 1, 2, 3].map(v => team.prover.tally(v))).toEqual([138155502, 821605960, 1199128738, 58202920])
}, 30000)

test('agrees with a plain breadth-first count for every depth up to 4, and a sample of 5', async () => {
  const depth = new Map([[home, 0]])
  let edge = [E.solved()]
  const counts = [1]
  for (let d = 1; d <= 4; d++) {
    const next: Cubies[] = []
    for (const c of edge) for (const m of E.MV) { const n = E.mul(c, m), k = id(n); if (!depth.has(k)) { depth.set(k, d); next.push(n) } }
    counts.push(next.length)
    for (let i = 0; i < 40; i++) expect((await prove(team, next[pick(next.length)], () => {})).moves).toBe(d)
    edge = next
  }
  expect(counts).toEqual([1, 18, 243, 3240, 43239])
  for (let i = 0; i < 60; i++) { const n = E.mul(edge[pick(edge.length)], E.MV[pick(18)]); if (!depth.has(id(n))) expect((await prove(team, n, () => {})).moves).toBe(5) }
}, 60000)

test.each([[8, 60], [11, 60], [13, 60], [14, 40], [15, 30], [16, 8]])('never misses a solution planted at %i moves', async (length, times) => {
  for (let i = 0; i < times; i++) {
    const cube = E.apply(E.solved(), scramble(length)), p = await prove(team, cube, () => {})
    expect(p.moves).toBeLessThanOrEqual(length)
    expect(p.solution).toHaveLength(p.moves)
    expect(id(E.apply(cube, p.solution!))).toBe(home)
  }
}, 60000)

test('a cube and its inverse need the same number of moves', async () => {
  for (let i = 0; i < 6; i++) {
    const s = scramble(16), back = s.map(m => ((m / 3) | 0) * 3 + 2 - (m % 3)).reverse()
    const [a, b] = [await prove(team, E.apply(E.solved(), s), () => {}), await prove(team, E.apply(E.solved(), back), () => {})]
    expect(a.moves).toBe(b.moves)
  }
}, 60000)

test('the hunt only reports real solutions', async () => {
  for (let i = 0; i < 6; i++) {
    const cube = E.random()
    setCube(team, cube)
    const hit = await huntLength(team, 19, 13)
    if (hit) { expect(hit).toHaveLength(19); expect(id(E.apply(cube, hit))).toBe(home) }
  }
  setCube(team, E.solved())
  expect(await searchLength(team, 0)).toEqual([])
}, 60000)

test('the superflip needs 20', async () => {
  expect((await prove(team, { ...E.solved(), eo: Array(12).fill(1) }, () => {})).moves).toBe(20)
})
