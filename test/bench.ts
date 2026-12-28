import { Engine as E } from '../src/cube/engine.js'
import { prove } from '../src/proof/prove.ts'
import { buildTable } from '../src/proof/team.ts'
import { nodeTeam } from './node-team.ts'

// node test/bench.ts <threads> <seconds>
const threads = +(process.argv[2] ?? 8), limit = +(process.argv[3] ?? 45) * 1000, team = nodeTeam(threads), t0 = performance.now()
await buildTable(team)
console.log(`${threads} threads, table ${((performance.now() - t0) / 1000).toFixed(1)}s`)
const began = performance.now(), end = setTimeout(() => { console.log('out of time'); process.exit() }, limit + 10000)
while (performance.now() - began < limit) {
  const cube = E.random(), t1 = performance.now(), p = await prove(team, cube, () => {})
  if (p.solution && JSON.stringify(E.apply(cube, p.solution)) !== JSON.stringify(E.solved())) throw Error('not a solution')
  console.log(`${p.moves} moves in ${((performance.now() - t1) / 1000).toFixed(1)}s`)
}
clearTimeout(end)
await team.stop()
