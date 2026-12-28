import { HEX } from '../cube/colours.ts'
import type { Tier } from '../rarity.ts'

const FONT = "'Rubik Variable'"

/** The cube as seen from its top, front and right. */
function drawCube(c: CanvasRenderingContext2D, stickers: number[], x: number, y: number, u: number, body: string) {
  const w = u * Math.cos(Math.PI / 6), h = u / 2
  const faces: [number, number[], number[], number[]][] = [[0, [0, -3 * u - 3 * h], [w, h], [-w, h]], [2, [-3 * w, -3 * u], [w, h], [0, u]], [1, [0, -3 * u + 3 * h], [w, -h], [0, u]]]
  for (const [f, o, a, b] of faces) {
    const at = (p: number, q: number) => [x + o[0] + a[0] * p + b[0] * q, y + o[1] + a[1] * p + b[1] * q] as const
    const patch = (p: number, q: number, size: number, colour: string, round: number) => {
      c.beginPath()
      ;[[p, q], [p + size, q], [p + size, q + size], [p, q + size]].forEach(([i, j], n) => (n ? c.lineTo(...at(i, j)) : c.moveTo(...at(i, j))))
      c.closePath()
      c.fillStyle = c.strokeStyle = colour
      c.lineWidth = round
      c.lineJoin = 'round'
      c.fill()
      c.stroke()
    }
    patch(0, 0, 3, body, u * 0.12)
    for (let k = 0; k < 9; k++) patch((k % 3) + 0.13, ((k / 3) | 0) + 0.13, 0.74, HEX[stickers[f * 9 + k]], u * 0.1)
  }
}

export async function shareImage(t: Tier, odds: string, line: string, stickers: number[]) {
  await Promise.all([900, 700, 500].map(w => document.fonts.load(`${w} 40px ${FONT}`)))
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!
  canvas.width = 1080
  canvas.height = 1350
  c.fillStyle = t.color
  c.fillRect(0, 0, 1080, 1350)
  c.fillStyle = t.ink
  c.textBaseline = 'alphabetic'
  c.wordSpacing = '10px'
  const write = (text: string, y: number, weight: number, size: number) => {
    c.letterSpacing = `${-size * 0.045}px`
    c.font = `${weight} ${size}px ${FONT}`
    const wide = c.measureText(text).width
    if (wide > 920) { const fit = (size * 920) / wide; c.letterSpacing = `${-fit * 0.045}px`; c.font = `${weight} ${fit}px ${FONT}` }
    c.fillText(text, 70, y)
  }
  write(t.name, 150, 700, 72)
  write(odds, 370, 900, 250)
  write(line, 460, 500, 46)
  drawCube(c, stickers, 540, 1041, 116, t.color === '#17090f' ? '#3b222d' : '#17090f')
  c.fillStyle = t.ink
  write('How rare is yours?', 1300, 800, 62)
  return new Promise<Blob>((yes, no) => canvas.toBlob(b => (b ? yes(b) : no(Error('no picture'))), 'image/png'))
}

/** Returns what to tell the person, if anything. */
export async function share(picture: Blob | null, text: string) {
  const url = location.origin + location.pathname, file = picture && new File([picture], 'my-cube.png', { type: 'image/png' })
  try {
    if (file && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: `${text} ${url}` }); return '' }
    if (navigator.share) { await navigator.share({ text, url }); return '' }
  } catch (e) { if ((e as DOMException).name === 'AbortError') return '' }
  if (file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000) }
  try { await navigator.clipboard.writeText(`${text} ${url}`); return file ? 'Picture saved, and the words are copied.' : 'Copied. Paste it anywhere.' } catch { return file ? 'Picture saved.' : 'This browser cannot share. Take a screenshot instead.' }
}
