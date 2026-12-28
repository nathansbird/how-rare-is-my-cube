import type { Cubies } from '../cube/engine.js'
import type { Report } from './lead.worker.ts'

let lead: Worker | null = null, id = 0, listen: (r: Report) => void = () => {}, broke: () => void = () => {}

/** Starts the threads and builds the table, so it is done by the time a cube has been scanned. */
export function prepare() {
  if (lead) return lead
  lead = new Worker(new URL('./lead.worker.ts', import.meta.url), { type: 'module' })
  lead.onmessage = ({ data }: MessageEvent<Report>) => { if (data.id === id) listen(data) }
  lead.onerror = () => { lead?.terminate(); lead = null; broke() }
  lead.addEventListener('messageerror', () => broke())
  return lead
}

export function askFor(cube: Cubies, onReport: (r: Report) => void, onBroken: () => void) {
  listen = onReport
  broke = onBroken
  prepare().postMessage({ kind: 'prove', id: ++id, cube })
}

export function stop() {
  id++
  if (crossOriginIsolated) lead?.postMessage({ kind: 'stop' })
  else { lead?.terminate(); lead = null } // a lone thread cannot be interrupted
}
