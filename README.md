# How rare is my cube?

Scans a Rubik's Cube, proves the fewest moves that solve it, and says how rare that is.

    pnpm dev      build the solver and serve the page
    pnpm test     check the solver, legality rules and rarity numbers
    pnpm bench    time exact answers: node test/bench.ts <threads> <seconds>
    pnpm build    write dist/

The camera and the solver's threads both need HTTPS (or localhost) and the two headers in `vercel.json`. Without the headers it still works, on one thread.

Set `VITE_SITE_URL` in `.env` to the real address before launch, or link previews will have no picture.

- `assembly/prover.ts`: the exact solver. Every shorter length is ruled out before an answer is given.
- `src/cube/tracker.js`, `src/cube/engine.js`: taken from the Live cube solver artifact. The tracker's scan follows `CubeScanner`, `Fitter`, `Lines` and `Edges` in the solver app.
- `src/rarity.ts`: counts per distance from cube20.org, and the tiers. Solved and impossible cubes are not ranked.
- `src/inventory.ts`: the cubes a person has scanned, kept in `localStorage`.
- `src/cube/pile.ts`: the physics of the pile on the My cubes page. `src/cube/paint.ts` draws its cubes.
