/* Cube engine: exact counting of legal cubes that match a partial capture,
   sticker prediction, enumeration, and a two-phase solver.
   Sticker index = face*9 + cell, faces in the order U R F D L B, cells read
   left-to-right, top-to-bottom with the usual net orientation. */
export const Engine = (() => {
  const FACES = 'URFDLB';
  // Sticker positions of each corner / edge slot (clockwise for corners)
  const CF = [[8,9,20],[6,18,38],[0,36,47],[2,45,11],[29,26,15],[27,44,24],[33,53,42],[35,17,51]];
  const EF = [[5,10],[7,19],[3,37],[1,46],[32,16],[28,25],[30,43],[34,52],[23,12],[21,41],[50,39],[48,14]];
  const CC = CF.map(a => a.map(i => i / 9 | 0));
  const EC = EF.map(a => a.map(i => i / 9 | 0));
  const pop = n => { let c = 0; while (n) { n &= n - 1; c++; } return c; };

  /* ---------- counting ----------
     state index = (mask*M + orientation)*2 + parity, walking slots in order. */
  function chain(slots, colors, M, st) {
    const N = slots.length, S = (1 << N) * M * 2;
    const opts = slots.map(sl => {
      const o = [];
      for (let c = 0; c < N; c++) for (let r = 0; r < M; r++) {
        let ok = true;
        for (let k = 0; k < M && ok; k++) { const v = st[sl[(k + r) % M]]; ok = v < 0 || v === colors[c][k]; }
        if (ok) o.push([c, r]);
      }
      return o;
    });
    const masks = Array.from({ length: N + 1 }, () => []);
    for (let m = 0; m < 1 << N; m++) masks[pop(m)].push(m);
    const f = new Float64Array(S), b = new Float64Array(S);
    f[0] = 1;
    const step = (m, c, r, o, p) => ((m | 1 << c) * M + (o + r) % M) * 2 + ((p + pop(m >> (c + 1))) & 1);
    for (let i = 0; i < N; i++) for (const m of masks[i]) for (let o = 0; o < M; o++) for (let p = 0; p < 2; p++) {
      const v = f[(m * M + o) * 2 + p]; if (!v) continue;
      for (const [c, r] of opts[i]) if (!(m >> c & 1)) f[step(m, c, r, o, p)] += v;
    }
    const full = (1 << N) - 1, tot = [f[full * M * 2], f[full * M * 2 + 1]];
    return { N, M, f, b, opts, masks, step, full, tot, slots, colors };
  }
  // weight w[p] = number of ways the other piece type can finish with parity p
  function marginals(ch, w, prob) {
    const { N, M, f, b, opts, masks, step, full, slots, colors } = ch;
    b[full * M * 2] = w[0]; b[full * M * 2 + 1] = w[1];
    for (let i = N - 1; i >= 0; i--) {
      const acc = new Float64Array(opts[i].length);
      for (const m of masks[i]) for (let o = 0; o < M; o++) for (let p = 0; p < 2; p++) {
        const s = (m * M + o) * 2 + p, fv = f[s]; if (!fv) continue;
        let t = 0;
        opts[i].forEach(([c, r], k) => { if (m >> c & 1) return; const v = b[step(m, c, r, o, p)]; t += v; acc[k] += fv * v; });
        b[s] = t;
      }
      opts[i].forEach(([c, r], k) => { if (acc[k]) for (let q = 0; q < M; q++) prob[slots[i][(q + r) % M]][colors[c][q]] += acc[k]; });
    }
  }
  // st: 54 entries, -1 unknown. Returns {count: BigInt, prob: 54x6}
  function analyse(st, want = true) {
    const C = chain(CF, CC, 3, st), E = chain(EF, EC, 2, st);
    const count = BigInt(C.tot[0]) * BigInt(E.tot[0]) + BigInt(C.tot[1]) * BigInt(E.tot[1]);
    if (!want || !count) return { count, prob: null };
    const prob = Array.from({ length: 54 }, () => new Float64Array(6));
    marginals(C, E.tot, prob); marginals(E, C.tot, prob);
    prob.forEach((p, i) => {
      if (i % 9 === 4) { p[i / 9 | 0] = 1; return; }
      let s = 0; for (const x of p) s += x;
      for (let k = 0; k < 6; k++) p[k] /= s;
    });
    return { count, prob };
  }
  const entropy = p => { let h = 0; for (const x of p) if (x > 0 && x < 1) h -= x * Math.log2(x); return h; };

  // Every legal cube matching st (call only when the count is small)
  function enumerate(st, limit = 200) {
    const list = (slots, colors, M) => {
      const N = slots.length, ch = chain(slots, colors, M, st), out = [[], []];
      // completable states, so the walk never enters a dead end
      const ok = new Uint8Array((1 << N) * M * 2);
      ok[ch.full * M * 2] = ok[ch.full * M * 2 + 1] = 1;
      for (let i = N - 1; i >= 0; i--) for (const m of ch.masks[i]) for (let o = 0; o < M; o++) for (let p = 0; p < 2; p++)
        for (const [c, r] of ch.opts[i]) if (!(m >> c & 1) && ok[ch.step(m, c, r, o, p)]) { ok[(m * M + o) * 2 + p] = 1; break; }
      const pc = [], or = [];
      (function go(i, m, o, p) {
        if (out[0].length + out[1].length >= limit) return;
        if (i === N) { out[p].push([pc.slice(), or.slice()]); return; }
        for (const [c, r] of ch.opts[i]) {
          if (m >> c & 1) continue;
          const s = ch.step(m, c, r, o, p); if (!ok[s]) continue;
          pc[i] = c; or[i] = r; go(i + 1, m | 1 << c, (o + r) % M, s & 1);
        }
      })(0, 0, 0, 0);
      return out;
    };
    const C = list(CF, CC, 3), E = list(EF, EC, 2), res = [];
    for (const p of [0, 1]) for (const c of C[p]) for (const e of E[p]) {
      if (res.length >= limit) return res;
      res.push(toStickers({ cp: c[0], co: c[1], ep: e[0], eo: e[1] }));
    }
    return res;
  }

  /* ---------- cubies and moves ---------- */
  const solved = () => ({ cp: [0,1,2,3,4,5,6,7], co: Array(8).fill(0), ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: Array(12).fill(0) });
  function toStickers(c) {
    const s = new Array(54); for (let f = 0; f < 6; f++) s[f * 9 + 4] = f;
    for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) s[CF[i][(k + c.co[i]) % 3]] = CC[c.cp[i]][k];
    for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) s[EF[i][(k + c.eo[i]) % 2]] = EC[c.ep[i]][k];
    return s;
  }
  function fromStickers(s) {
    const c = { cp: [], co: [], ep: [], eo: [] };
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) for (let r = 0; r < 3; r++)
      if ([0,1,2].every(k => s[CF[i][(k + r) % 3]] === CC[j][k])) { c.cp[i] = j; c.co[i] = r; }
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) for (let r = 0; r < 2; r++)
      if ([0,1].every(k => s[EF[i][(k + r) % 2]] === EC[j][k])) { c.ep[i] = j; c.eo[i] = r; }
    return c;
  }
  const mul = (a, b) => ({
    cp: b.cp.map(x => a.cp[x]), co: b.cp.map((x, i) => (a.co[x] + b.co[i]) % 3),
    ep: b.ep.map(x => a.ep[x]), eo: b.ep.map((x, i) => (a.eo[x] + b.eo[i]) % 2)
  });
  const O12 = Array(12).fill(0), O8 = Array(8).fill(0);
  const base = [
    { cp: [3,0,1,2,4,5,6,7], co: O8, ep: [3,0,1,2,4,5,6,7,8,9,10,11], eo: O12 },
    { cp: [4,1,2,0,7,5,6,3], co: [2,0,0,1,1,0,0,2], ep: [8,1,2,3,11,5,6,7,4,9,10,0], eo: O12 },
    { cp: [1,5,2,3,0,4,6,7], co: [1,2,0,0,2,1,0,0], ep: [0,9,2,3,4,8,6,7,1,5,10,11], eo: [0,1,0,0,0,1,0,0,1,1,0,0] },
    { cp: [0,1,2,3,5,6,7,4], co: O8, ep: [0,1,2,3,5,6,7,4,8,9,10,11], eo: O12 },
    { cp: [0,2,6,3,4,1,5,7], co: [0,1,2,0,0,2,1,0], ep: [0,1,10,3,4,5,9,7,8,2,6,11], eo: O12 },
    { cp: [0,1,3,7,4,5,2,6], co: [0,0,1,2,0,0,2,1], ep: [0,1,2,11,4,5,6,10,8,9,3,7], eo: [0,0,0,1,0,0,0,1,0,0,1,1] }
  ];
  const MV = []; // 18 moves: face*3 + (0 quarter, 1 half, 2 reverse)
  base.forEach(b => { let x = b; for (let k = 0; k < 3; k++) { MV.push(x); x = mul(x, b); } });
  const names = m => FACES[m / 3 | 0] + ['', '2', "'"][m % 3];
  const apply = (c, moves) => moves.reduce((a, m) => mul(a, MV[m]), c);

  /* ---------- two-phase solver ---------- */
  const P2 = [0,1,2,9,10,11,4,7,13,16]; // U* D* R2 F2 L2 B2
  const comb = (n, k) => { if (k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
  const rank = a => { let r = 0; for (let i = 0; i < a.length; i++) { let c = 0; for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) c++; r = r * (a.length - i) + c; } return r; };
  const unrank = (r, n) => { const d = []; for (let i = 1; i <= n; i++) { d.unshift(r % i); r = r / i | 0; } const p = [...Array(n).keys()]; return d.map(x => p.splice(x, 1)[0]); };
  const gTw = c => { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; };
  const gFl = c => { let t = 0; for (let i = 0; i < 11; i++) t = t * 2 + c.eo[i]; return t; };
  const gSl = c => { let r = 0, k = 4; for (let i = 11; i >= 0 && k; i--) if (c.ep[i] >= 8) r += comb(i, k--); return r; };
  let T = null;
  function init() {
    if (T) return;
    const tw = new Int16Array(2187 * 18), fl = new Int16Array(2048 * 18), sl = new Int16Array(495 * 18);
    const cp = new Uint16Array(40320 * 10), ep = new Uint16Array(40320 * 10), sp = new Uint8Array(24 * 10);
    const setO = (v, n, M) => { const a = Array(n).fill(0); let s = 0; for (let i = n - 2; i >= 0; i--) { a[i] = v % M; v = v / M | 0; s += a[i]; } a[n - 1] = (M - s % M) % M; return a; };
    const id = solved();
    for (let i = 0; i < 2187; i++) { const c = { ...id, co: setO(i, 8, 3) }; for (let m = 0; m < 18; m++) tw[i * 18 + m] = gTw(mul(c, MV[m])); }
    for (let i = 0; i < 2048; i++) { const c = { ...id, eo: setO(i, 12, 2) }; for (let m = 0; m < 18; m++) fl[i * 18 + m] = gFl(mul(c, MV[m])); }
    for (let i = 0; i < 495; i++) {
      const e = Array(12).fill(-1); let v = i, k = 4;
      for (let j = 11; j >= 0; j--) if (k && v >= comb(j, k)) { v -= comb(j, k); e[j] = 7 + k--; }
      let q = 0; for (let j = 0; j < 12; j++) if (e[j] < 0) e[j] = q++;
      const c = { ...id, ep: e }; for (let m = 0; m < 18; m++) sl[i * 18 + m] = gSl(mul(c, MV[m]));
    }
    for (let i = 0; i < 40320; i++) {
      const p = unrank(i, 8);
      for (let m = 0; m < 10; m++) {
        const b = MV[P2[m]];
        cp[i * 10 + m] = rank(b.cp.map(x => p[x]));
        ep[i * 10 + m] = rank(b.ep.slice(0, 8).map(x => p[x]));
      }
    }
    for (let i = 0; i < 24; i++) { const p = unrank(i, 4); for (let m = 0; m < 10; m++) sp[i * 10 + m] = rank(MV[P2[m]].ep.slice(8).map(x => p[x - 8])); }
    const prune = (nA, nB, tA, tB, mv, a0, b0) => {
      const d = new Uint8Array(nA * nB).fill(99), q = new Int32Array(nA * nB); let h = 0, t = 1;
      q[0] = a0 * nB + b0; d[q[0]] = 0;
      while (h < t) { const s = q[h++], a = s / nB | 0, b = s % nB, n = d[s] + 1;
        for (let m = 0; m < mv; m++) { const x = tA[a * mv + m] * nB + tB[b * mv + m]; if (d[x] === 99) { d[x] = n; q[t++] = x; } } }
      return d;
    };
    const s0 = gSl(id);
    T = { tw, fl, sl, cp, ep, sp, s0,
      pT: prune(2187, 495, tw, sl, 18, 0, s0), pF: prune(2048, 495, fl, sl, 18, 0, s0),
      pC: prune(40320, 24, cp, sp, 10, 0, 0), pE: prune(40320, 24, ep, sp, 10, 0, 0) };
  }
  // Best solution found within `ms`; keeps improving until the clock runs out
  function solve(cube, ms = 600) {
    init();
    const { tw, fl, sl, cp, ep, sp, pT, pF, pC, pE } = T, t0 = Date.now();
    let best = null, bestLen = 26, nodes = 0, stop = false;
    const path = [], late = () => { if (!(++nodes & 1023) && best && Date.now() - t0 > ms) stop = true; return stop; };
    const clash = (f, l) => f === l || f + 3 === l; // same face, or opposite pair in one order only
    function ph2(c, e, s, left, last, tail) {
      if (late()) return false;
      if (left === 0) return c === 0 && e === 0 && s === 0;
      if (pC[c * 24 + s] > left || pE[e * 24 + s] > left) return false;
      for (let m = 0; m < 10; m++) {
        const f = P2[m] / 3 | 0; if (clash(f, last)) continue;
        tail.push(P2[m]);
        if (ph2(cp[c * 10 + m], ep[e * 10 + m], sp[s * 10 + m], left - 1, f, tail)) return true;
        tail.pop();
      }
      return false;
    }
    function ph1(t, f, s, left, last) {
      if (stop || late()) return;
      if (pT[t * 495 + s] > left || pF[f * 495 + s] > left) return;
      if (left === 0) {
        const c = apply(cube, path), a = rank(c.cp), b = rank(c.ep.slice(0, 8)), d = rank(c.ep.slice(8).map(x => x - 8));
        const cap = Math.min(best ? 18 : 11, bestLen - 1 - path.length);
        for (let n = Math.max(pC[a * 24 + d], pE[b * 24 + d]); n <= cap && !stop; n++) {
          const tail = [];
          if (ph2(a, b, d, n, last, tail)) { best = path.concat(tail); bestLen = best.length; break; }
          if (n >= 11) break;
        }
        return;
      }
      for (let m = 0; m < 18; m++) {
        const g = m / 3 | 0; if (clash(g, last)) continue;
        path.push(m); ph1(tw[t * 18 + m], fl[f * 18 + m], sl[s * 18 + m], left - 1, g); path.pop();
        if (stop) return;
      }
    }
    for (let d = 0; d < bestLen && d <= 20 && !stop; d++) ph1(gTw(cube), gFl(cube), gSl(cube), d, -9);
    return best;
  }
  function random() {
    const sh = n => { const a = [...Array(n).keys()]; for (let i = n - 1; i; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const par = a => { let p = 0; a.forEach((x, i) => { for (let j = i + 1; j < a.length; j++) p ^= a[j] < x; }); return p; };
    const cp = sh(8), ep = sh(12); if (par(cp) !== par(ep)) [ep[0], ep[1]] = [ep[1], ep[0]];
    const o = (n, M) => { const a = Array.from({ length: n - 1 }, () => Math.random() * M | 0); a.push((M - a.reduce((x, y) => x + y, 0) % M) % M); return a; };
    return { cp, co: o(8, 3), ep, eo: o(12, 2) };
  }
  // Best unseen face to look at next: the one we know least about
  function nextFace(prob, seen) {
    let b = -1, h = -1;
    for (const f of [0, 2, 1, 5, 4, 3]) { if (seen[f]) continue; let e = 0; for (let k = 0; k < 9; k++) e += entropy(prob[f * 9 + k]); if (e > h + 1e-6) { h = e; b = f; } }
    return b;
  }
  function nextSticker(prob) { let b = -1, h = 1e-9; prob.forEach((p, i) => { const e = entropy(p); if (e > h + 1e-9) { h = e; b = i; } }); return b; }
  return { FACES, CF, EF, analyse, entropy, enumerate, solved, toStickers, fromStickers, mul, MV, names, apply, init, solve, random, nextFace, nextSticker };
})();
