export type Outcome = number | 'impossible'
export const TOTAL = 43252003274489856000
/** Cubes that need exactly this many moves. Exact up to 15, estimated from 16. Source: cube20.org */
export const COUNTS = [1, 18, 243, 3240, 43239, 574908, 7618438, 100803036, 1332343288, 17596479795, 232248063316, 3063288809012, 40374425656248, 531653418284628, 6989320578825358, 91365146187124313, 1.1e18, 1.2e19, 2.9e19, 1.5e18, 4.9e8]

/** `glow` runs from 0, flat colour, to 1. */
export type Tier = { name: string; color: string; ink: string; glow: number }
const DARK = '#17090f', LIGHT = '#ffffff'
const TIERS = {
  solved: { name: 'A class of its own', color: '#43c7c2', ink: DARK, glow: 0 },
  common: { name: 'Common', color: '#ffffff', ink: DARK, glow: 0 },
  uncommon: { name: 'Uncommon', color: '#2fb866', ink: DARK, glow: 0 },
  rare: { name: 'Rare', color: '#0a5bd8', ink: LIGHT, glow: 0.25 },
  epic: { name: 'Epic', color: '#d3122a', ink: LIGHT, glow: 0.5 },
  legendary: { name: 'Legendary', color: '#ff7a00', ink: DARK, glow: 0.75 },
  mythic: { name: 'Mythic', color: '#ffd400', ink: DARK, glow: 1 },
  impossible: { name: 'Impossible', color: DARK, ink: LIGHT, glow: 0 },
} satisfies Record<string, Tier>

export function tier(o: Outcome): Tier {
  if (o === 'impossible') return TIERS.impossible
  if (o === 0) return TIERS.solved
  if (o === 18) return TIERS.common
  if (o === 17) return TIERS.uncommon
  if (o === 19 || o === 16) return TIERS.rare
  if (o === 15 || o === 14) return TIERS.epic
  return o === 20 || o < 9 ? TIERS.mythic : TIERS.legendary
}

/** Rarest first. Solved and impossible cubes are left out: anyone can make one on purpose. */
export const RANKED: Outcome[] = COUNTS.map((_, n) => n).slice(1).sort((a, b) => COUNTS[a] - COUNTS[b])
export const LADDER: Outcome[] = [0, 'impossible', ...RANKED]
/** 0 for the kinds that have no rank. */
export const rank = (o: Outcome) => RANKED.indexOf(o) + 1

const UNITS: [number, string][] = [[1e18, 'quintillion'], [1e15, 'quadrillion'], [1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']]
export function short(n: number) {
  for (const [size, name] of UNITS) if (n >= size) { const v = n / size; return `${v < 9.95 ? +v.toFixed(1) : Math.round(v)} ${name}` }
  return Math.round(n).toLocaleString('en-US')
}

export function odds(o: Outcome) {
  if (o === 'impossible') return '0 in 43 quintillion'
  if (o === 0) return 'Solved'
  if (o === 18) return '2 in 3'
  return `1 in ${short(TOTAL / COUNTS[o])}`
}

/** The share of all cubes that sit in a bigger bucket than this one, in percent. */
export function rarerThan(o: Outcome) {
  if (o === 'impossible') return 100
  return (COUNTS.reduce((sum, c) => sum + (c > COUNTS[o] ? c : 0), 0) / COUNTS.reduce((a, b) => a + b)) * 100
}
/** Never rounds up to 100: something is always more common. */
export function percent(p: number) {
  if (p < 99) return `${Math.round(p)}%`
  const nines = Math.min(6, Math.max(1, Math.ceil(-Math.log10(100 - p))))
  return p > 99.999999 ? '99.999999%' : `${(Math.floor(p * 10 ** nines) / 10 ** nines).toFixed(nines)}%`
}
