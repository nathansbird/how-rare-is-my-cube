import { expect, test } from 'vitest'
import { Pile, STEP, covers, reach, touch } from '../src/cube/pile.ts'

function dropped(count: number, width: number, height: number, size: number) {
  const pile = new Pile()
  Object.assign(pile, { width, height, size })
  pile.drop(count)
  return pile
}
function run(pile: Pile, seconds: number) {
  let steps = 0
  while (!pile.asleep && steps * STEP < seconds) { pile.step(); steps++ }
  return steps * STEP
}
function check(pile: Pile) {
  let deepest = 0
  pile.bodies.forEach((a, i) => {
    expect([a.x, a.y, a.wz, ...a.q].every(Number.isFinite)).toBe(true)
    deepest = Math.max(deepest, a.y + reach(a, 0, 1) - pile.height, reach(a, 1, 0) - a.x, a.x + reach(a, 1, 0) - pile.width)
    for (const b of pile.bodies.slice(i + 1)) deepest = Math.max(deepest, touch(a, b)?.over ?? 0)
  })
  return deepest
}

test.each([[1, 375, 700, 48], [12, 375, 700, 36], [40, 1400, 850, 41], [150, 1400, 850, 21]])('%i cubes come to rest without overlapping', (count, width, height, size) => {
  for (let i = 0; i < 3; i++) {
    const pile = dropped(count, width, height, size), took = run(pile, 20), deep = check(pile)
    if (process.env.SHOW) console.log(count, took.toFixed(1), 's, overlap', deep.toFixed(2))
    expect(pile.asleep).toBe(true)
    expect(deep).toBeLessThan(size * 0.08)
  }
})

test('a held cube follows the finger, and flies on when let go', () => {
  const pile = dropped(1, 1000, 800, 40), [b] = pile.bodies
  run(pile, 20)
  pile.wake()
  b.hold = { x: 200, y: 400 }
  for (let i = 0; i < 240; i++) pile.step()
  expect(Math.hypot(b.x - 200, b.y - 400)).toBeLessThan(2)
  expect(covers(b, 200, 400)).toBe(true)
  for (let i = 0; i < 60; i++) { b.hold.x += 5; pile.step() }
  b.hold = null
  const from = b.x
  for (let i = 0; i < 24; i++) pile.step()
  expect(b.x - from).toBeGreaterThan(60)
})
