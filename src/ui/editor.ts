import { HEX, NAMES } from '../cube/colours.ts'
import { check, type Check } from '../cube/legal.ts'

const $ = (id: string) => document.getElementById(id)!
const net = $('net'), paints = $('paints'), title = $('edit-title'), says = $('edit-says'), done = $('edit-done') as HTMLButtonElement
const SPOTS = ['1/2', '2/3', '2/2', '3/2', '2/1', '2/4']
export const BLANK = Array.from({ length: 54 }, (_, s) => (s % 9 === 4 ? (s / 9) | 0 : -1))

let stickers = BLANK, paint = 0, warned = '', finish: (stickers: number[]) => void = () => {}

const problem = (c: Check) => (c.strange.length ? 'The outlined pieces do not exist on a real cube, or appear twice. Check those colours first.' : c.faults.length ? 'With these colours, no turns can ever solve this cube. Check them once more before I call it.' : '')

/** `unsure`: a scan that did not make sense, so open with the problem showing. */
export function edit(from: number[], unsure: boolean, onDone: (stickers: number[]) => void) {
  stickers = from.slice()
  finish = onDone
  warned = unsure ? stickers.join() : ''
  title.textContent = unsure ? 'Is this your cube?' : from.includes(-1) ? 'Paint your cube' : 'Fix a colour'
  draw()
}

function draw() {
  const c = check(stickers), bad = warned === stickers.join(), left = stickers.filter(s => s < 0).length
  net.innerHTML = SPOTS.map((spot, f) => `<div style="grid-area:${spot}">${Array.from({ length: 9 }, (_, k) => {
    const s = f * 9 + k, v = stickers[s]
    return `<button data-s="${s}" ${k === 4 ? 'disabled' : ''} class="${bad && c.strange.includes(s) ? 'strange' : ''}" style="${v >= 0 ? `background:${HEX[v]}` : ''}" aria-label="${NAMES[f]} side, square ${k + 1}: ${v >= 0 ? NAMES[v] : 'empty'}"></button>`
  }).join('')}</div>`).join('')
  paints.innerHTML = HEX.map((h, k) => {
    const more = 9 - stickers.filter(s => s === k).length
    return `<button role="radio" aria-checked="${k === paint}" data-c="${k}" class="${[1, 2, 5].includes(k) ? 'light' : ''}" style="background:${h}" aria-label="${NAMES[k]}, ${more} left">${more || ''}</button>`
  }).join('')
  says.textContent = bad ? problem(c) : 'Hold it with white on top and green facing you. Pick a colour, then tap its squares.'
  done.disabled = left > 0
  done.textContent = left ? `${left} squares to go` : bad ? 'It really looks like this' : 'This is my cube'
}

net.onclick = e => {
  const s = (e.target as HTMLElement).dataset.s
  if (s === undefined) return
  stickers[+s] = paint
  draw()
  net.querySelector<HTMLElement>(`[data-s="${s}"]`)?.focus()
}
paints.onclick = e => {
  const c = (e.target as HTMLElement).dataset.c
  if (c === undefined) return
  paint = +c
  draw()
  paints.querySelector<HTMLElement>(`[data-c="${c}"]`)?.focus()
}
done.onclick = () => {
  if (problem(check(stickers)) && warned !== stickers.join()) { warned = stickers.join(); draw(); title.focus(); title.scrollIntoView({ block: 'center' }); return }
  finish(stickers.slice())
}
