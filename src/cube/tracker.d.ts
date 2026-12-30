export type Pose = { R: number[]; t: number[]; e?: number }
export type Frame = { d: Uint8ClampedArray; w: number; h: number; foc: number; refs?: number[][] }
export type Spot = { x: number; y: number; s: number }
export type Area = { x0: number; x1: number; y0: number; y1: number }
export type Scanner = {
  P: Pose | null; vel: unknown; e: number; named: boolean; away: boolean; want: boolean; offer: Pose | null
  /** The colour expected on each sticker, for the background search. Null until it is known which side is which. */
  expects: (number[] | null)[] | null
  /** Whether the cube is placed well enough to draw. */
  readonly sound: boolean
  known: (number[] | null)[]; votes: Float32Array[]; refs: number[][]
  push(f: Frame): Scanner
  sure(sticker: number): number
  /** The settled colour, or what the sticker looks like now. Only for drawing. */
  showing(sticker: number): number
  forget(sticker: number): void
  reset(): void
}
export declare const Tracker: {
  N: number[][]
  REF0: number[][]
  scanner(): Scanner
  detect(f: Frame, known: unknown, roi: Spot | Area | null): Pose | null
  project(f: Frame, p: Pose, point: number[]): number[]
  spot(f: Frame, p: Pose): Spot
  at(face: number, u: number, v: number, n?: number): number[]
  mv(R: number[], p: number[]): number[]
}
