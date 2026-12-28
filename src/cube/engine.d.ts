export type Cubies = { cp: number[]; co: number[]; ep: number[]; eo: number[] }
export declare const Engine: {
  FACES: string
  CF: number[][]
  EF: number[][]
  MV: Cubies[]
  solved(): Cubies
  random(): Cubies
  mul(a: Cubies, b: Cubies): Cubies
  apply(c: Cubies, moves: number[]): Cubies
  toStickers(c: Cubies): number[]
  fromStickers(s: number[]): Cubies
}
