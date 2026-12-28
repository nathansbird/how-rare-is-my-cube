import type { Cubies } from '../cube/engine.js'
import { prove, type Proof, type Step } from './prove.ts'
import { buildTable, interrupt, progress, type Team } from './team.ts'
import { newMemory, start, work, type Job } from './thread.ts'
import wasm from './prover.wasm?url'

export type Order = { kind: 'prove'; id: number; cube: Cubies } | { kind: 'stop' }
export type Report = { id: number } & (Step | { kind: 'progress'; share: number } | ({ kind: 'proved' } & Proof))

// Threads can only share memory on a page served with the isolation headers. Without them, one does all the work.
const shared = self.crossOriginIsolated, threads = shared ? Math.min(12, Math.max(2, navigator.hardwareConcurrency || 4)) : 1

async function gather(): Promise<Team> {
  const module = await WebAssembly.compile(await (await fetch(wasm)).arrayBuffer()), memory = newMemory(), prover = start(module, memory, 15)
  if (!shared) return { prover, memory, all: async job => { work(prover, memory, 0, job); await new Promise(r => setTimeout(r)) } }
  let left = 0, done = () => {}
  const helpers = Array.from({ length: threads }, (_, thread) => {
    const w = new Worker(new URL('./helper.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = () => { if (!--left) done() }
    w.postMessage({ module, memory, thread })
    return w
  })
  return { prover, memory, all: (job: Job) => new Promise<void>(r => { left = threads; done = r; helpers.forEach(w => w.postMessage(job)) }) }
}

const ready = gather().then(async team => { await buildTable(team); return team })
let current = 0, queue: Promise<unknown> = ready

onmessage = async ({ data }: MessageEvent<Order>) => {
  const team = await ready
  if (data.kind === 'stop') { current = 0; interrupt(team); return }
  const { id, cube } = data
  current = id
  interrupt(team)
  queue = queue.then(async () => {
    if (current !== id) return
    const say = (r: Report) => { if (current === id) postMessage(r); else throw Error('stopped') }
    let full = false
    const clock = setInterval(() => { if (full && current === id) say({ id, kind: 'progress', share: progress(team) }) }, 200)
    try {
      const proof = await prove(team, cube, step => { full = step.kind === 'checking' && !step.hunting; say({ id, ...step }) })
      say({ id, kind: 'proved', ...proof })
    } catch (e) { if (current === id) throw e } finally { clearInterval(clock) }
  })
}
