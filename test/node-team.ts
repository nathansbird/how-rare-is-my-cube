import { readFileSync } from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { Team } from '../src/proof/team.ts'
import { newMemory, start, work, type Job } from '../src/proof/thread.ts'

if (!isMainThread && workerData?.prover) {
  const { module, memory, thread } = workerData, p = start(module, memory, thread)
  parentPort!.on('message', (job: Job) => { work(p, memory, thread, job); parentPort!.postMessage(0) })
}

export function nodeTeam(threads: number): Team & { stop(): Promise<unknown> } {
  const module = new WebAssembly.Module(readFileSync(new URL('../src/proof/prover.wasm', import.meta.url))), memory = newMemory()
  let left = 0, done = () => {}
  const workers = Array.from({ length: threads }, (_, thread) => {
    const w = new Worker(new URL('./node-team.ts', import.meta.url), { workerData: { prover: true, module, memory, thread } })
    w.on('message', () => { if (!--left) done() })
    w.on('error', e => { throw e })
    return w
  })
  const all = (job: Job) => new Promise<void>(r => { left = threads; done = r; workers.forEach(w => w.postMessage(job)) })
  return { prover: start(module, memory, 15), memory, all, stop: () => Promise.all(workers.map(w => w.terminate())) }
}
