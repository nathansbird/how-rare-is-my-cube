import { Tracker, type Area, type Frame } from '../cube/tracker.js'

export type Look = { n: number; d: ArrayBuffer; w: number; h: number; foc: number; refs: number[][]; known: unknown; roi: Area | null }
export type Seen = { n: number; pose: { R: number[]; t: number[]; e?: number } | null; place: { x: number; y: number; s: number } | null }

onmessage = ({ data }: MessageEvent<Look>) => {
  const frame: Frame & { regions?: Seen['place'][] } = { d: new Uint8ClampedArray(data.d), w: data.w, h: data.h, foc: data.foc, refs: data.refs }
  const p = Tracker.detect(frame, data.known, data.roi)
  postMessage({ n: data.n, pose: p && { R: p.R, t: p.t, e: p.e }, place: frame.regions?.[0] ?? null } satisfies Seen)
}
