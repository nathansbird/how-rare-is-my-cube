import { expect, test } from 'vitest'
import { Engine as E } from '../src/cube/engine.js'
import { check, fill } from '../src/cube/legal.ts'
import { COUNTS, LADDER, RANKED, TOTAL, odds, percent, rank, rarerThan, tier } from '../src/rarity.ts'

const random = () => E.random(), clean = { strange: [], faults: [] }

test('every reachable cube passes', () => { for (let i = 0; i < 300; i++) expect(check(E.toStickers(random()))).toEqual(clean) })

test('names what is wrong with an impossible cube', () => {
  for (let i = 0; i < 50; i++) {
    const a = random(); a.co[3] = (a.co[3] + 1) % 3
    expect(check(E.toStickers(a)).faults).toEqual(['corner'])
    const b = random(); b.eo[5] ^= 1
    expect(check(E.toStickers(b)).faults).toEqual(['edge'])
    const c = random(); [c.ep[0], c.ep[1]] = [c.ep[1], c.ep[0]]
    expect(check(E.toStickers(c)).faults).toEqual(['swap'])
  }
})

test('one misread sticker is always caught as a piece that cannot exist, never as an impossible cube', () => {
  for (let i = 0; i < 300; i++) {
    const s = E.toStickers(random()), at = (Math.random() * 54) | 0
    if (at % 9 === 4) continue
    s[at] = (s[at] + 1 + ((Math.random() * 5) | 0)) % 6
    const c = check(s)
    expect(c.strange).toContain(at)
    expect(c.faults).toEqual([])
  }
})

test('fills one unseen sticker correctly, and does not guess at more, even on an impossible cube', () => {
  for (let i = 0; i < 200; i++) {
    const cube = random(); if (i % 2) cube.co[0] = (cube.co[0] + 1) % 3
    const s = E.toStickers(cube), t = s.slice(), [a, b] = [E.CF[i % 8], E.EF[i % 12]]
    t[a[i % 3]] = -1; t[b[i % 2]] = -1
    expect(fill(t)).toEqual(s)
    const u = s.slice(); u[b[0]] = u[b[1]] = -1
    expect(fill(u)).toEqual(u)
  }
})

test('the buckets add up, and rank from 1 move to 18', () => {
  expect(COUNTS).toHaveLength(21)
  expect(COUNTS.reduce((a, b) => a + b) / TOTAL).toBeCloseTo(1, 1)
  expect(LADDER).toHaveLength(22)
  expect(RANKED).toHaveLength(20)
  expect([rank(1), rank(17), rank(18)]).toEqual([1, 19, 20])
  expect([18, 17, 19, 16, 15].map(n => odds(n))).toEqual(['2 in 3', '1 in 4', '1 in 29', '1 in 39', '1 in 473'])
  expect(rarerThan(18)).toBe(0)
  expect(COUNTS.map((_, n) => percent(rarerThan(n))).filter(p => p === '100%')).toEqual([])
})

test('solved and impossible cubes have no rank, and solved shares its tier with nothing', () => {
  expect([rank(0), rank('impossible')]).toEqual([0, 0])
  expect(LADDER.filter(o => tier(o) === tier(0))).toEqual([0])
  expect(odds(0)).toBe('Solved')
})
