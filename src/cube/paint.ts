import { HEX } from './colours.ts'
import { outline, type Body } from './pile.ts'

/** Each side's outward, column and row directions, in the order U R F D L B. */
const SIDES = [
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
]

function shape(c: CanvasRenderingContext2D, points: number[][], colour: string, round: number) {
  c.beginPath()
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
  c.fillStyle = c.strokeStyle = colour
  c.lineWidth = round
  c.fill()
  c.stroke()
}

const glows = new Map<string, HTMLCanvasElement>()
function glowOf(colour: string) {
  let g = glows.get(colour)
  if (g) return g
  g = document.createElement('canvas')
  g.width = g.height = 256
  const c = g.getContext('2d')!, fade = c.createRadialGradient(128, 128, 0, 128, 128, 128)
  for (const [at, alpha] of [[0, 'ff'], [0.35, 'e0'], [0.5, '80'], [0.7, '30'], [0.85, '0c'], [1, '00']] as const) fade.addColorStop(at, colour + alpha)
  c.fillStyle = fade
  c.fillRect(0, 0, 256, 256)
  glows.set(colour, g)
  return g
}

/** `glow` runs from 0, a flat rim, to 1. */
export type Look = { rim: string; glow: number; body: string }

export function paintCube(c: CanvasRenderingContext2D, b: Body, stickers: number[], { rim, glow, body }: Look) {
  const { a, m } = b
  c.lineJoin = 'round'
  if (glow) {
    const r = a * (2 + glow * 2)
    c.globalCompositeOperation = 'lighter'
    c.globalAlpha = (0.45 + glow * 0.55) / 2
    c.drawImage(glowOf(rim), b.x - r, b.y - r, r * 2, r * 2)
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
  }
  shape(c, outline(b, 0.94), rim, a * 0.12)
  shape(c, outline(b, 0.88), body, a * 0.1)
  const e = a * 0.92, cell = (e * 2) / 3
  SIDES.forEach(([out, across, down], f) => {
    const turn = (v: number[], i: number) => v[0] * m[i] + v[1] * m[3 + i] + v[2] * m[6 + i]
    if (turn(out, 2) < 0.01) return
    const [ox, oy, ax, ay, dx, dy] = [turn(out, 0), turn(out, 1), turn(across, 0), turn(across, 1), turn(down, 0), turn(down, 1)]
    const at = (p: number, q: number) => [b.x + ox * e + (ax * (p - 1.5) + dx * (q - 1.5)) * cell, b.y + oy * e + (ay * (p - 1.5) + dy * (q - 1.5)) * cell]
    for (let k = 0; k < 9; k++) {
      const p = (k % 3) + 0.13, q = ((k / 3) | 0) + 0.13
      shape(c, [at(p, q), at(p + 0.74, q), at(p + 0.74, q + 0.74), at(p, q + 0.74)], HEX[stickers[f * 9 + k]], cell * 0.1)
    }
  })
}
