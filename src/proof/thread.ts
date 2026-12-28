import { HOME, writeTables, type Layout } from './tables.ts'

export type Phase = 'forward' | 'backward' | 'advance'
export type Job = { kind: Phase | 'tables' } | { kind: 'search'; length: number } | { kind: 'hunt'; length: number; entry: number }
export type Prover = Layout & Record<Phase, () => void> & { init(thread: number): void; clear(home: number): void; tally(value: number): number; search(length: number): void; hunt(length: number, entry: number): void; probe(i: number): number; visited(): number }

export const newMemory = () => new WebAssembly.Memory({ initial: 704, maximum: 704, shared: true })

export function start(module: WebAssembly.Module, memory: WebAssembly.Memory, thread: number) {
  const prover = new WebAssembly.Instance(module, { env: { memory, abort() { throw Error('prover stopped') } } }).exports as unknown as Prover
  prover.init(thread)
  return prover
}

/** One thread's part in a job. */
export function work(p: Prover, memory: WebAssembly.Memory, thread: number, job: Job) {
  if (job.kind === 'search') p.search(job.length)
  else if (job.kind === 'hunt') p.hunt(job.length, job.entry)
  else if (job.kind !== 'tables') p[job.kind]()
  else if (thread === 0) { writeTables(memory.buffer, p); p.clear(HOME) }
}
