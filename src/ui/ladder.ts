import { COUNTS, LADDER, odds, type Outcome } from '../rarity.ts'

const LONGEST = Math.log10(Math.max(...COUNTS)) + 1
export const label = (o: Outcome) => (o === 'impossible' ? 'Impossible' : o === 0 ? 'Solved' : o === 1 ? '1 move' : `${o} moves`)

/** Every bucket: the two unranked ones, then rarest first. Bars are on a log scale: each extra bit is ten times the cubes. */
export function drawLadder(list: HTMLElement, mine: Outcome[] = []) {
  list.replaceChildren(...LADDER.map(o => {
    const li = document.createElement('li'), name = document.createElement('b'), chance = document.createElement('span')
    li.dataset.o = String(o)
    li.style.setProperty('--w', `${o === 'impossible' ? 0 : ((Math.log10(COUNTS[o]) + 1) / LONGEST) * 100}%`)
    name.textContent = label(o)
    chance.textContent = o === 'impossible' ? 'cannot be solved' : o === 0 ? 'in its own class' : odds(o)
    if (mine.includes(o)) { li.className = 'mine'; li.setAttribute('aria-current', 'true') }
    li.append(name, chance)
    return li
  }))
}
export const rung = (list: HTMLElement, o: Outcome) => list.querySelector<HTMLElement>(`[data-o="${o}"]`)!
