import type { Cubies } from '../cube/engine.js'
import { writeCube } from './tables.ts'
import type { Job, Prover } from './thread.ts'

/** Every thread finishes the job before this resolves. */
export type RunAll = (job: Job) => Promise<unknown>
export type Team = { prover: Prover; memory: WebAssembly.Memory; all: RunAll }

const PREFIXES = 18 ** 3
const control = (t: Team) => new Int32Array(t.memory.buffer, t.prover.CONTROL.value, 3)
const run = (t: Team, job: Job) => { control(t).fill(0); return t.all(job) }

export async function buildTable(t: Team) {
  await run(t, { kind: 'tables' })
  for (let distance = 1; distance <= 9; distance++) { await run(t, { kind: 'forward' }); await run(t, { kind: 'advance' }) }
  await run(t, { kind: 'backward' })
}

export const setCube = (t: Team, cube: Cubies) => writeCube(t.memory.buffer, t.prover, cube)

async function seek(t: Team, job: Job) {
  await run(t, job)
  const found = control(t)[2] - 1
  return found < 0 ? null : [...new Uint8Array(t.memory.buffer, t.prover.PATH.value, found)]
}
/** Resolves to a solution of exactly this length, or null once it is certain there is none. */
export const searchLength = (t: Team, length: number) => seek(t, { kind: 'search', length })
/** A quick look for a solution of this length. Null means nothing. */
export const huntLength = (t: Team, length: number, entry: number) => seek(t, { kind: 'hunt', length, entry })
export const progress = (t: Team) => Math.min(1, Atomics.load(control(t), 1) / PREFIXES)
/** Makes a running search give up. Its answer means nothing afterwards. */
export const interrupt = (t: Team) => Atomics.store(control(t), 2, 1)
