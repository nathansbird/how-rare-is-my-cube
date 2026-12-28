import '@fontsource-variable/rubik'
import { Boxes, Camera, FlipHorizontal2, LayoutGrid, Paintbrush, RotateCcw, ScanLine, Share, Shuffle, X, createElement } from 'lucide'
import './style.css'
import { Engine as E } from './cube/engine.js'
import { check, type Check } from './cube/legal.ts'
import { showCube } from './cube/view.ts'
import { askFor, prepare, stop } from './proof/client.ts'
import type { Report } from './proof/lead.worker.ts'
import { RANKED, odds, percent, rank, rarerThan, tier, type Outcome, type Tier } from './rarity.ts'
import { forget, inventory, save } from './inventory.ts'
import { scanLive } from './scan/live.ts'
import { showCubes } from './ui/cubes.ts'
import { BLANK, edit } from './ui/editor.ts'
import { drawLadder, label, rung } from './ui/ladder.ts'
import { share, shareImage } from './ui/share.ts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const ICONS = { Boxes, Camera, FlipHorizontal2, LayoutGrid, Paintbrush, RotateCcw, ScanLine, Share, Shuffle, X }
for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) el.prepend(createElement(ICONS[el.dataset.icon as keyof typeof ICONS], { 'aria-hidden': 'true' }))

const PINK: Tier = { name: '', color: '#f7b3c6', ink: '#17090f', glow: 0 }
const NIGHT: Tier = { name: '', color: '#17090f', ink: '#ffffff', glow: 0 }
const screens = ['home', 'edit', 'proof', 'result', 'cubes'].map(id => $(id))
let cube = BLANK, run = 0, own = false // `own`: the person's real cube, not a random one

function show(id: string, look = PINK) {
  for (const s of screens) s.hidden = s.id !== id
  for (const b of document.querySelectorAll<HTMLElement>('.to-cubes')) b.hidden = !inventory().length
  const root = document.documentElement
  root.style.setProperty('--back', look.color)
  root.style.setProperty('--ink', look.ink)
  root.classList.toggle('dark', look.color === '#17090f')
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', look.color)
  scrollTo(0, 0)
  $(id).querySelector<HTMLElement>('h2[tabindex]')?.focus({ preventScroll: true })
}

function goHome() {
  run++
  stop()
  show('home')
  showCube($('home'), E.toStickers(E.random()))
}

function openCubes() {
  run++
  stop()
  show('cubes', NIGHT)
  showCubes(inventory(), s => {
    cube = [...s.stickers].map(Number)
    own = true
    s.outcome === null || s.outcome === 'impossible' ? decide(cube) : finish(s.outcome)
  })
}

function scan() {
  prepare()
  scanLive((stickers, unsure) => { if (stickers) { cube = stickers; own = true; unsure ? openEditor(stickers, true) : decide(stickers) } })
}
function openEditor(from: number[], unsure = false) {
  run++
  stop()
  prepare()
  edit(from, unsure, stickers => {
    if (stickers.join() !== from.join()) forget(from)
    cube = stickers
    decide(stickers)
  })
  show('edit')
}
function decide(stickers: number[]) {
  const c = check(stickers), impossible = c.strange.length || c.faults.length
  if (own) save(stickers, impossible ? 'impossible' : null)
  if (impossible) finish('impossible', c)
  else work(stickers)
}

/* ---------- proof ---------- */
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

async function work(stickers: number[]) {
  const me = ++run, list = $('proof-ladder'), title = $('proof-title'), says = $('proof-says'), bar = $('bar'), fill = bar.firstElementChild as HTMLElement, peek = $('proof-peek')
  let settled = false, peeking = false
  drawLadder(list)
  rung(list, 'impossible').classList.add('out')
  title.textContent = 'Getting ready'
  says.textContent = 'I need the shortest way to solve it. To be sure, I rule out every shorter one.'
  bar.className = 'unsure'
  fill.style.width = ''
  peek.hidden = true
  show('proof')
  showCube($('proof'), stickers, 0.9)
  const awake = await navigator.wakeLock?.request('screen').catch(() => null)

  // short lengths fall in milliseconds, so let the ladder keep a readable pace
  let line = Promise.resolve()
  const later = (then: () => void | Promise<void>, ms = 0) => { line = line.then(async () => { if (me !== run) return; await then(); if (ms) await wait(ms) }) }
  const focus = (n: number) => { for (const li of list.children) li.classList.toggle('now', (li as HTMLElement).dataset.o === String(n)) }

  peek.onclick = () => { peeking = true; finish(18, undefined, true, () => { peeking = false; show('proof'); showCube($('proof'), stickers, 0.9) }) }
  const hear = (r: Report) => {
    if (r.kind === 'progress') { if (!settled && r.share > 0.01) { bar.className = ''; fill.style.width = `${r.share * 100}%` } return }
    if (r.kind === 'checking') later(() => {
      title.textContent = `Ruling out ${label(r.length)}`
      focus(r.length)
      bar.className = 'unsure'
      fill.style.width = ''
      if (r.length === 17) says.textContent = 'This is the long one: about 100 million positions, checked on your device.'
      if (r.length === 18) {
        title.textContent = r.hunting ? 'More than 17' : '18 or 19?'
        says.textContent = r.hunting ? 'Looking for a way in 18.' : 'No way in 18 found yet, so this could be a rare one. Proving it takes a few minutes. Keep this page open.'
        peek.hidden = r.hunting
      }
    })
    if (r.kind === 'ruled-out') later(() => rung(list, r.length).classList.add('out'), 75)
    if (r.kind === 'proved') {
      settled = true
      if (own) save(stickers, r.moves)
      later(async () => {
        focus(r.moves)
        title.textContent = r.moves ? `${label(r.moves)}. Proved.` : 'It is already solved'
        bar.className = ''
        fill.style.width = '100%'
        peek.hidden = true
        await wait(peeking ? 0 : 900)
        await awake?.release().catch(() => {})
        if (me === run) finish(r.moves)
      })
    }
  }
  const broken = () => { if (me === run) { title.textContent = 'This browser cannot do the sums'; says.textContent = 'Try a current version of Safari, Chrome or Firefox.'; bar.className = ''; fill.style.width = '0' } }
  if (me === run) askFor(E.fromStickers(stickers), hear, broken)
}

/* ---------- result ---------- */
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
const FAULTS = { corner: 'a corner is twisted', edge: 'an edge is flipped', swap: 'two pieces are swapped' }

function reason(o: Outcome, c?: Check) {
  if (o === 'impossible') {
    const what = c?.strange.length ? 'It has pieces that no real cube has, so somebody moved the stickers.' : `${c!.faults.map(f => FAULTS[f]).join(' and ').replace(/^./, x => x.toUpperCase())}, so somebody took it apart or forced it.`
    return `Your cube cannot be solved. ${what} None of the 43 quintillion states you can reach by turning looks like this.`
  }
  if (o === 0) return 'Your cube is solved. Only 1 of the 43 quintillion states is, but anyone who learns to solve a cube can get there. So it does not count as rare.'
  const far = `Your cube is ${label(o)} from solved, and not one fewer.`
  if (o === 18) return `${far} Most cubes are. But yours in particular is one of 43 quintillion, and probably nobody has ever held it before.`
  return `${far} That makes it rarer than ${percent(rarerThan(o))} of all cubes.`
}

/** `open`: still being worked out. All that is known is 18 or 19. */
function finish(o: Outcome, c?: Check, open = false, resume?: () => void) {
  const look = open ? { ...PINK, name: 'Common or Rare' } : tier(o), chance = open ? '18 or 19' : odds(o), stickers = cube
  $('tier').textContent = look.name
  const big = $('odds')
  big.textContent = chance
  big.style.setProperty('--wide', String(Math.max(6, chance.length)))
  $('why').textContent = open ? 'Your cube needs 18 or 19 moves. Everything shorter is ruled out. At 18 it is common, at 19 it is 1 in 29. I am still working on it.' : reason(o, c)
  $('rank').textContent = open ? 'Two places left' : !rank(o) ? `Not ranked with the other ${RANKED.length} kinds` : o === 18 ? `The most common of ${RANKED.length} kinds` : `${rank(o) === 1 ? 'The rarest' : `${nth(rank(o))} rarest`} of ${RANKED.length} kinds`
  drawLadder($('result-ladder'), open ? [18, 19] : [o])

  const pitch = $('pitch'), [head, body] = [pitch.querySelector('h2')!, pitch.querySelector('p')!]
  pitch.hidden = o === 0
  head.textContent = o === 'impossible' ? 'Finally time to fix it?' : 'Finally time to solve it?'
  body.textContent = o === 'impossible' ? 'Take it apart and put it back together solved. Then scramble it, and the solver app will show you every turn back.' : `You are ${open ? '18 or 19 moves' : label(o)} away. The solver app watches your cube through the camera and shows you each turn.`

  show('result', look)
  showCube($('result'), stickers, 0.25)
  const page = $('result')
  page.classList.remove('enter')
  void page.offsetWidth
  page.classList.add('enter')

  const again = $('again'), said = $('shared'), button = $<HTMLButtonElement>('share')
  again.lastChild!.textContent = open ? 'Keep watching' : 'Check another'
  again.onclick = resume ?? goHome
  said.textContent = ''
  const line = o === 'impossible' ? 'My cube cannot be solved.' : open ? 'moves from solved. Still being proved.' : o === 0 ? 'Zero moves to go.' : `My cube is ${label(o)} from solved.`
  // drawn ahead of time: phones only allow sharing straight after a tap
  let picture: Blob | null = null
  shareImage(look, chance, line, stickers).then(p => { picture = p }).catch(() => {})
  button.onclick = async () => { said.textContent = await share(picture, `My cube is ${open ? '18 or 19 moves from solved' : o === 0 ? 'solved' : `${look.name.toLowerCase()}: ${chance}`}. How rare is yours?`) }
}

$('scan').onclick = $('edit-scan').onclick = scan
$('by-hand').onclick = () => { own = true; openEditor(BLANK) }
$('random').onclick = () => { own = false; cube = E.toStickers(E.random()); decide(cube) }
$('edit-home').onclick = $('cubes-home').onclick = goHome
$('cubes-scan').onclick = scan
for (const b of document.querySelectorAll<HTMLElement>('.to-cubes')) b.onclick = openCubes
$('fix').onclick = () => openEditor(cube)
goHome()
