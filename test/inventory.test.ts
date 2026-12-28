import { beforeEach, expect, test, vi } from 'vitest'
import { Engine as E } from '../src/cube/engine.js'
import { forget, inventory, save } from '../src/inventory.ts'

const cube = (...moves: number[]) => E.toStickers(E.apply(E.solved(), moves))
let kept: Record<string, string>
beforeEach(() => {
  kept = {}
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v } })
})

test('lists the rarest first and solved last', () => {
  save(cube(), 0)
  save(cube(0), 18)
  save(cube(3), null)
  save(cube(6), 'impossible')
  save(cube(9), 20)
  save(cube(12), 19)
  expect(inventory().map(s => s.outcome)).toEqual([20, 19, 18, null, 'impossible', 0])
})

test('keeps each state once, and a second scan does not lose its proof', () => {
  save(cube(0), null)
  save(cube(0), 1)
  save(cube(0), null)
  expect(inventory().map(s => s.outcome)).toEqual([1])
  forget(cube(0))
  expect(inventory()).toEqual([])
})

test('survives broken or blocked storage', () => {
  for (const bad of ['{', '{}', '[null,{"stickers":"12","outcome":1}]']) { kept.cubes = bad; expect(inventory()).toEqual([]) }
  vi.stubGlobal('localStorage', { getItem() { throw Error() }, setItem() { throw Error() } })
  expect(() => save(cube(), 0)).not.toThrow()
})
