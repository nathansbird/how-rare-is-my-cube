import { HEX } from './colours.ts'

const TURNS = ['rotateX(90deg)', 'rotateY(90deg)', '', 'rotateX(-90deg)', 'rotateY(-90deg)', 'rotateY(180deg)']
const home = (s: number) => {
  const r = (((s % 9) / 3) | 0) - 1, c = (s % 3) - 1
  return [[c, -1, r], [1, r, -c], [c, r, 1], [c, 1, -r], [-1, r, c], [-c, r, -1]][(s / 9) | 0].join()
}

const cube = document.createElement('div'), still = matchMedia('(prefers-reduced-motion:reduce)')
cube.id = 'cube'
cube.setAttribute('aria-hidden', 'true')
const cubies = new Map<string, HTMLElement>()
for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) {
  if (!x && !y && !z) continue
  const d = document.createElement('div')
  d.style.transform = `translate3d(calc(var(--u)*${x}),calc(var(--u)*${y}),calc(var(--u)*${z}))`
  d.innerHTML = TURNS.map(t => `<i style="transform:${t} translateZ(calc(var(--u)/2))"></i>`).join('')
  cube.append(d)
  cubies.set([x, y, z].join(), d)
}
const stickers = Array.from({ length: 54 }, (_, s) => {
  const b = document.createElement('b')
  cubies.get(home(s))!.children[(s / 9) | 0].append(b)
  return b
})

let tilt = -26, turn = -34, speed = 0.18, held: { x: number; y: number; tilt: number; turn: number } | null = null
const place = () => { cube.style.transform = `rotateX(${tilt}deg) rotateY(${turn}deg)` }
place()
;(function spin() {
  if (!held && !still.matches && cube.isConnected && !document.hidden) { turn += speed; place() }
  requestAnimationFrame(spin)
})()

for (const slot of document.querySelectorAll<HTMLElement>('.cube-slot')) {
  slot.onpointerdown = e => { held = { x: e.clientX, y: e.clientY, tilt, turn }; slot.setPointerCapture(e.pointerId) }
  slot.onpointermove = e => { if (held) { tilt = Math.max(-85, Math.min(85, held.tilt - (e.clientY - held.y) * 0.5)); turn = held.turn + (e.clientX - held.x) * 0.5; place() } }
  slot.onpointerup = slot.onpointercancel = () => { held = null }
}

export function showCube(screen: HTMLElement, colours: number[], pace = 0.18) {
  screen.querySelector('.cube-slot')?.append(cube)
  speed = pace
  stickers.forEach((b, s) => { b.style.background = colours[s] >= 0 ? HEX[colours[s]] : '' })
}
