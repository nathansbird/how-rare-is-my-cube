import { start, work, type Job } from './thread.ts'

let run: (job: Job) => void
onmessage = ({ data }: MessageEvent<{ module: WebAssembly.Module; memory: WebAssembly.Memory; thread: number } | Job>) => {
  if ('module' in data) {
    const p = start(data.module, data.memory, data.thread)
    run = job => work(p, data.memory, data.thread, job)
    return
  }
  run(data)
  postMessage(null)
}
