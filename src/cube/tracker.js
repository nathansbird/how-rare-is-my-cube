/* Live cube tracker: finds a 3x3 cube in a camera frame, follows its position
   in 3D, and reads the stickers it can see.
   Cube space: x right, y down, z away from the front face, one unit per cubie.
   Camera space: x right, y down, z forward. */
export const Tracker = (() => {
  // sticker centres and in-plane axes, same order as Engine (U R F D L B)
  const N = [[0,-1,0],[1,0,0],[0,0,-1],[0,1,0],[-1,0,0],[0,0,1]];
  const A = [[1,0,0],[0,0,1],[1,0,0],[1,0,0],[0,0,-1],[-1,0,0]]; // towards the next column
  const B = [[0,0,-1],[0,1,0],[0,1,0],[0,0,1],[0,1,0],[0,1,0]];  // towards the next row
  const at = (f, u, v, n = 1.5) => [0,1,2].map(i => N[f][i] * n + A[f][i] * u + B[f][i] * v);
  const OFF = []; for (const v of [-.33, 0, .33]) for (const u of [-.33, 0, .33]) OFF.push([u, v]);
  const PTS = new Float32Array(54 * 9 * 3); // nine sample points per sticker
  for (let s = 0; s < 54; s++) OFF.forEach(([u, v], k) => {
    const g = s % 9 === 4 ? .7 : 1, p = at(s / 9 | 0, s % 3 - 1 + u * g, (s % 9 / 3 | 0) - 1 + v * g);
    PTS.set(p, (s * 9 + k) * 3);
  });
  // rim samples: for every face edge, points just inside and just outside
  const RIM = [];
  for (let f = 0; f < 6; f++) for (const [du, dv] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const n = [0,1,2].map(i => A[f][i] * du + B[f][i] * dv), g = N.findIndex(m => m.every((x, i) => x === n[i]));
    for (const t of [-1.2, -.8, -.2, .2, .8, 1.2]) RIM.push({ f, g,
      a: at(f, du * 1.32 + (du ? 0 : t), dv * 1.32 + (dv ? 0 : t)), b: at(f, du * 1.78 + (du ? 0 : t), dv * 1.78 + (dv ? 0 : t)), c: at(f, du * 2.3 + (du ? 0 : t), dv * 2.3 + (dv ? 0 : t)) });
  }

  /* ---------- colour ---------- */
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  function lab(r, g, b) {
    r = lin(r); g = lin(g); b = lin(b);
    const F = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = F((.4124 * r + .3576 * g + .1805 * b) / .9505), y = F(.2126 * r + .7152 * g + .0722 * b), z = F((.0193 * r + .1192 * g + .9505 * b) / 1.089);
    return [(116 * y - 16) * .4, 500 * (x - y), 200 * (y - z)]; // lightness counts less than hue
  }
  const RAW = new Float32Array(32768 * 3);
  for (let i = 0; i < 32768; i++) RAW.set(lab((i >> 10) * 8.226, (i >> 5 & 31) * 8.226, (i & 31) * 8.226), i * 3);
  /* The same sticker looks very different in sun, lamplight and shade, mostly in
     strength and brightness. EVEN squashes those and keeps hue, and treats every
     cool shade from teal to violet as near enough one blue (no other sticker is cool). */
  const cool = h => h < -.85 && h > -2.75 ? -1.75 + (h + 1.75) * .35 : h;
  // white in cool shade turns lavender: bluish, but weak for how bright it is. Blue never is.
  const tint = c => c[2] < -3 && cool(Math.atan2(c[2], c[1])) !== Math.atan2(c[2], c[1]) ? Math.hypot(c[1], c[2]) / Math.max(4, c[0]) : -1;
  const even = c => { const C = Math.hypot(c[1], c[2]), t = tint(c), k = 55 * C * C / (C * C + 625) * (t < 0 ? 1 : Math.max(.1, Math.min(1, (t - .65) / .5))), h = cool(Math.atan2(c[2], c[1])); return [c[0] * .7, k * Math.cos(h), k * Math.sin(h)]; };
  const LUT = new Float32Array(32768 * 3);
  for (let i = 0; i < 32768; i++) LUT.set(even([RAW[i*3], RAW[i*3+1], RAW[i*3+2]]), i * 3);
  // white red green yellow orange blue, measured from a real cube in room light
  const REF0 = [[28,1,5],[17,52,41],[16,-36,32],[28,3,68],[23,42,57],[11,-1,-29]];
  // hue first: it survives shade, where lightness and strength do not
  // and a few shades each, since the top of a cube is lit far more than its sides
  const MORE = [[], [[27,55,42],[11,45,36]], [[33,-46,43],[32,-65,66]], [[37,-13,72],[17,9,51],[22,13,62]], [[31,20,52],[14,38,46],[19,51,56]], [[7,-2,-19],[12,-8,-20],[26,-19,-27]]];
  const far1 = (c, r, q) => { const C = Math.hypot(c[1], c[2]), t = tint(c);
    if (!r) return Math.hypot(t < 0 ? Math.max(0, C - 8) * 1.4 : Math.max(0, t - .7) * 26, Math.max(0, 14 - c[0]) * 1.5);
    const D = Math.hypot(q[1], q[2]), h = cool(Math.atan2(c[2], c[1])) - cool(Math.atan2(q[2], q[1]));
    return Math.hypot((c[0] - q[0]) * .25, (C - D) * (C > D ? .1 : .5), 90 * Math.sin(h / 2) * Math.min(1, C / 15), r === 5 && t >= 0 ? Math.max(0, 1.15 - t) * 28 : 0); };
  const hueFar = (c, r, ref) => MORE[r].reduce((b, q) => Math.min(b, far1(c, r, q)), far1(c, r, ref));
  // which sticker colour, if any, could each colour be (-1: none), and how far off is it?
  const KIND = new Int8Array(32768), NEAR = new Float32Array(32768);
  for (let i = 0; i < 32768; i++) {
    const c = [RAW[i*3], RAW[i*3+1], RAW[i*3+2]]; let b = -1, d = 1e9;
    for (let r = 0; r < 6; r++) { const e = hueFar(c, r, REF0[r]); if (e < d) { d = e; b = r; } }
    // dark things are not white stickers, and near-greys are not coloured ones
    const C = Math.hypot(c[1], c[2]); d += b ? Math.max(0, 15 - C) * 1.6 : Math.max(0, 17 - c[0]) * 2.2;
    KIND[i] = d < 15 ? b : -1; NEAR[i] = Math.min(40, d);
  }
  const VIVID = Uint8Array.from({ length: 32768 }, (_, i) => KIND[i] > 0 && NEAR[i] < 9 && Math.hypot(RAW[i*3+1], RAW[i*3+2]) > (KIND[i] === 5 ? 24 : 42) ? 1 : 0);
  // fingers cover stickers all the time: skin is neither a match nor a miss
  const SKIN = Uint8Array.from({ length: 32768 }, (_, i) => { const L = RAW[i*3], C = Math.hypot(RAW[i*3+1], RAW[i*3+2]), h = Math.atan2(RAW[i*3+2], RAW[i*3+1]); return L > 9 && C > 11 && C < 36 && h > .2 && h < .95 ? 1 : 0; });
  const COVER = 8;
  const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  /* ---------- rotation ---------- */
  const mm = (a, b) => { const r = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return r; };
  const mv = (R, p) => [0,3,6].map(i => R[i] * p[0] + R[i + 1] * p[1] + R[i + 2] * p[2]);
  function rot(x, y, z) { // rotation vector
    const a = Math.hypot(x, y, z); if (a < 1e-9) return [1,0,0,0,1,0,0,0,1];
    x /= a; y /= a; z /= a; const c = Math.cos(a), s = Math.sin(a), k = 1 - c;
    return [c + x*x*k, x*y*k - z*s, x*z*k + y*s, y*x*k + z*s, c + y*y*k, y*z*k - x*s, z*x*k - y*s, z*y*k + x*s, c + z*z*k];
  }
  const tr = R => [R[0],R[3],R[6],R[1],R[4],R[7],R[2],R[5],R[8]];
  function rvec(R) { const c = Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)), a = Math.acos(c), s = a < 1e-4 ? .5 : a / (2 * Math.sin(a)); return [(R[7] - R[5]) * s, (R[2] - R[6]) * s, (R[3] - R[1]) * s]; }
  // the 24 ways to pick up a cube, with what each does to the stickers
  const SPINS = (() => {
    const out = [], H = Math.PI / 2;
    const gen = [rot(H,0,0), rot(0,H,0)].map(m => m.map(Math.round)), q = [[1,0,0,0,1,0,0,0,1]], seen = new Set([q[0].join()]);
    while (q.length) { const m = q.shift(); out.push(m); for (const g of gen) { const n = mm(g, m).map(x => x + 0), k = n.join(); if (!seen.has(k)) { seen.add(k); q.push(n); } } }
    const key = p => p.map(x => Math.round(x * 2)).map(x => x + 0).join(), idx = {}, pos = [];
    for (let s = 0; s < 54; s++) { const p = at(s / 9 | 0, s % 3 - 1, (s % 9 / 3 | 0) - 1); pos.push(p); idx[key(p)] = s; }
    return out.map(m => ({ m, to: pos.map(p => idx[key(mv(m, p))]) })); // sticker s lands on to[s]
  })();

  /* ---------- how well does a pose explain the frame? ----------
     known: per-sticker colour (or null). Lower is better. */
  const buf = new Float32Array(27), ix = new Int32Array(9), MEAN = new Float32Array(162);
  const PAIRS = [[0,1],[1,2],[3,4],[4,5],[6,7],[7,8],[0,3],[3,6],[1,4],[4,7],[2,5],[5,8]]; // neighbours on one side
  // where four stickers of a side meet, with four tries round about each, and which of those each pair of neighbours touches
  const CROSS = [0,1,2,3,4,5].map(f => [[-.5,-.5],[.5,-.5],[-.5,.5],[.5,.5]].map(([u, v]) => [[0,0],[.07,.07],[-.07,.07],[.07,-.07],[-.07,-.07]].map(([a, b]) => at(f, u + a, v + b))));
  const TOUCH = PAIRS.map(([i, j]) => [0,1,2,3].filter(c => { const s = (c >> 1) * 3 + c % 2, r = [s, s + 1, s + 3, s + 4]; return r.includes(i) && r.includes(j); })), GAP = new Float64Array(4);
  // stickers that meet across an edge belong to one piece, so they never match
  const MEET = (() => { const o = []; for (let s = 0; s < 54; s++) for (let t = s + 1; t < 54; t++) { const f = s / 9 | 0, g = t / 9 | 0; if (f === g) continue; const a = at(f, s % 3 - 1, (s % 9 / 3 | 0) - 1, 1), b = at(g, t % 3 - 1, (t % 9 / 3 | 0) - 1, 1); if (a.every((x, i) => x === b[i])) o.push([s, t]); } return o; })();
  const clash = vis => { let c = 0, n = 0; for (const [s, t] of MEET) { if (!vis(s / 9 | 0) || !vis(t / 9 | 0)) continue; const p = s * 3, q = t * 3; if (MEAN[p] === 1e3 || MEAN[q] === 1e3) continue; n++; const e = Math.abs(MEAN[p]-MEAN[q]) + Math.abs(MEAN[p+1]-MEAN[q+1]) + Math.abs(MEAN[p+2]-MEAN[q+2]); if (e < 24) c += 1 - e / 24; } return n ? c / n : 0; };
  const LAYER = N.map((n, f) => { const s = []; for (let k = 0; k < 54; k++) { const p = at(k / 9 | 0, k % 3 - 1, (k % 9 / 3 | 0) - 1, 1); if (p[0]*n[0] + p[1]*n[1] + p[2]*n[2] > .5) s.push(k); } return s; });
  const inL = (f, p) => p[0]*N[f][0] + p[1]*N[f][1] + p[2]*N[f][2] > .5;
  const twist = (f, a) => rot(-N[f][0] * a, -N[f][1] * a, -N[f][2] * a);
  const TP = N.map(() => ({ a: 0, p: Float32Array.from(PTS), n: null, rim: null }));
  function part(f, a) { // sample points with that side turned
    const c = TP[f]; if (c.a === a && c.n) return c; const M = twist(f, a); c.a = a; c.M = M; c.n = N.map(n => mv(M, n)); c.on = c.on || Uint8Array.from({ length: 54 }, (_, k) => LAYER[f].includes(k) ? 1 : 0);
    for (const s of LAYER[f]) for (let k = 0; k < 9; k++) { const i = (s * 9 + k) * 3, x = PTS[i], y = PTS[i+1], z = PTS[i+2]; c.p[i] = M[0]*x + M[1]*y + M[2]*z; c.p[i+1] = M[3]*x + M[4]*y + M[5]*z; c.p[i+2] = M[6]*x + M[7]*y + M[8]*z; }
    c.rim = RIM.map(e => inL(f, e.a) ? { f: e.f, g: e.g, L: 1, a: mv(M, e.a), b: mv(M, e.b), c: mv(M, e.c) } : e); return c;
  }
  function score(fr, P, known, out) {
    const { d, w, h, foc } = fr, R = P.R, tx = P.t[0], ty = P.t[1], tz = P.t[2], cx = w / 2, cy = h / 2;
    let E = 0, W = 0, D = 0, DW = 0, V = 0; const vis = [0,0,0,0,0,0], T = P.L >= 0 && P.a ? part(P.L, P.a) : null, PT = T ? T.p : PTS, rims = T ? T.rim : RIM, vl = T ? [0,0,0,0,0,0] : vis;
    const pr = p => { const Z = R[6]*p[0] + R[7]*p[1] + R[8]*p[2] + tz, u = cx + foc * (R[0]*p[0] + R[1]*p[1] + R[2]*p[2] + tx) / Z | 0, v = cy + foc * (R[3]*p[0] + R[4]*p[1] + R[5]*p[2] + ty) / Z | 0; if (u < 0 || v < 0 || u >= w || v >= h) return -1; const o = (v * w + u) * 4; return ((d[o] >> 3) << 10 | (d[o+1] >> 3) << 5 | d[o+2] >> 3) * 3; };
    for (let f = 0; f < 6; f++) {
      const n = N[f], nx = R[0]*n[0] + R[1]*n[1] + R[2]*n[2], ny = R[3]*n[0] + R[4]*n[1] + R[5]*n[2], nz = R[6]*n[0] + R[7]*n[1] + R[8]*n[2];
      const px = tx + nx * 1.5, py = ty + ny * 1.5, pz = tz + nz * 1.5;
      vis[f] = -(nx * px + ny * py + nz * pz) / Math.hypot(px, py, pz);
    }
    if (T) for (let f = 0; f < 6; f++) { const n = T.n[f], q = mv(R, n), p = [tx + q[0] * 1.5, ty + q[1] * 1.5, tz + q[2] * 1.5]; vl[f] = -(q[0]*p[0] + q[1]*p[1] + q[2]*p[2]) / Math.hypot(...p); }
    for (let f = 0; f < 6; f++) {
      if (vis[f] < .1 && vl[f] < .1) continue;
      for (let s = f * 9; s < f * 9 + 9; s++) {
        const c = T && T.on[s] ? vl[f] : vis[f]; if (c < .1) continue; const wt = Math.min(1, c * 2);
        let a0 = 0, a1 = 0, a2 = 0, off = 0, nr = 0, sk = 0;
        for (let k = 0; k < 9; k++) {
          const i = (s * 9 + k) * 3, x = PT[i], y = PT[i+1], z = PT[i+2];
          const Z = R[6]*x + R[7]*y + R[8]*z + tz, u = cx + foc * (R[0]*x + R[1]*y + R[2]*z + tx) / Z | 0, v = cy + foc * (R[3]*x + R[4]*y + R[5]*z + ty) / Z | 0;
          if (u < 0 || v < 0 || u >= w || v >= h) { off++; buf[k*3] = 1e3; continue; }
          const o = (v * w + u) * 4, l = 3 * (ix[k] = (d[o] >> 3) << 10 | (d[o+1] >> 3) << 5 | d[o+2] >> 3);
          if (known && SKIN[l / 3]) { sk++; buf[k*3] = 1e3; continue; }
          nr += NEAR[l / 3]; a0 += buf[k*3] = LUT[l]; a1 += buf[k*3+1] = LUT[l+1]; a2 += buf[k*3+2] = LUT[l+2];
        }
        const mi = s * 3; if (off > 3) { E += wt * 45; W += wt; MEAN[mi] = 1e3; continue; }
        if (sk > 4) { if (out) out.push({ s, c: [0, 0, 0], dev: 99, near: 99, vis: c }); E += wt * COVER; W += wt; MEAN[mi] = 1e3; continue; }
        const n = 9 - off - sk; a0 /= n; a1 /= n; a2 /= n;
        MEAN[mi] = a0; MEAN[mi+1] = a1; MEAN[mi+2] = a2;
        let dev = 0; for (let k = 0; k < 9; k++) { if (buf[k*3] === 1e3) continue; const x = buf[k*3]-a0, y = buf[k*3+1]-a1, z = buf[k*3+2]-a2; dev += Math.min(28, Math.sqrt(x*x + y*y + z*z)); }
        dev /= n;
        let near = 60; const K = known && known[s];
        if (K) { near = Math.hypot((a0 - K[0]) * .6, a1 - K[1], a2 - K[2]); if (K[1]*K[1] + K[2]*K[2] < 150) near += Math.max(0, K[0] * .62 - a0) * DARK; near = Math.min(60, near); } else near = nr / n;
        const cost = sk * .4 + Math.min(18, dev) * 1.3 + (K ? Math.min(45, near) * .6 : known ? Math.min(45, near * .75 + 2) * .6 : Math.min(40, near) * .8);
        E += wt * cost; W += wt; if (cost < 18) V += wt * (1 - cost / 18);
        if (out) { const md = q => { const a = []; for (let k = 0; k < 9; k++) if (buf[k*3] !== 1e3) a.push(RAW[ix[k]*3+q]); return a.sort((x, y) => x - y)[a.length >> 1]; }; out.push({ s, c: [md(0), md(1), md(2)], dev, near, vis: c }); }
      }
      // Most neighbours on a scrambled cube differ. On a solved one none do, but it is dark where they meet; inside one sticker, or on a wall, it is not.
      if (!known) {
        const wt = Math.min(1, vis[f] * 2);
        for (let c = 0; c < 4; c++) { let m = 1e9; for (const p of CROSS[f][c]) { const l = pr(p); if (l >= 0 && LUT[l] < m) m = LUT[l]; } GAP[c] = m; }
        for (let k = 0; k < 12; k++) {
          const p = (f * 9 + PAIRS[k][0]) * 3, q = (f * 9 + PAIRS[k][1]) * 3; DW += wt; if (MEAN[p] === 1e3 || MEAN[q] === 1e3) continue;
          const x = MEAN[p]-MEAN[q], y = MEAN[p+1]-MEAN[q+1], z = MEAN[p+2]-MEAN[q+2], lit = Math.max(1, Math.min(MEAN[p], MEAN[q])); let g = 0;
          for (const c of TOUCH[k]) g += Math.min(1, Math.max(0, (.95 - GAP[c] / lit) / .2));
          D += wt * Math.max(SEAM * g / TOUCH[k].length, Math.min(30, Math.sqrt(x*x + y*y + z*z)));
        }
      }
    }
    if (!W) return 99;
    let r = 0, rn = 0, on = 0, bleed = 0, cut = 0;
    for (const e of rims) {
      const vs = e.L ? vl : vis, fc = vs[e.f]; if (fc < .15 || vs[e.g] > 0) continue; // only the outline
      // a side seen at a slant is squeezed, so step further out to get clear of its edge, and trust what is there less
      const wt = Math.min(1, fc * 2), i = pr(e.a), j = pr(fc < SLANT ? e.c : e.b); rn += wt; if (i < 0 || j < 0) continue;
      const x = LUT[i]-LUT[j], y = LUT[i+1]-LUT[j+1], z = LUT[i+2]-LUT[j+2], g = Math.sqrt(x*x + y*y + z*z); r += wt * Math.min(30, g);
      bleed += wt * Math.max(0, 1 - g / ALIKE); // the same colour carries on past the edge, so this is a small box inside a plain side
      if (known && VIVID[j / 3]) on += wt;
      else if (g > ALIKE && !SKIN[j / 3]) cut += wt * Math.max(0, 1 - NEAR[j / 3] / 10); // another sticker colour right outside means a side of the cube was left out
    }
    rn = Math.max(1, rn);
    return E / W - .4 * r / rn + 12 + SIDES * Math.max(0, 1.7 - V / 9) + (BLEED * bleed + CUT * cut) / rn + (known ? PAST * on / rn : (fr.plain ? 0 : DIF * (22 - D / DW)) + 16 * clash(f => vis[f] >= .1)) + (T ? .9 * Math.abs(Math.sin(2 * P.a)) : 0);
  }

  const DIF = .45, SIDES = 5, DARK = 3, PAST = 9, SEAM = 26, BLEED = 10, ALIKE = 9, CUT = 5, SLANT = .4; // a pose that accounts for more of the cube beats one that fits a single side
  /* ---------- quick first look ----------
     Four points near the middle of each sticker, for orientations worked out in
     advance. Forgiving of small misalignment, and many times cheaper. */
  const QUICK = [];
  for (const roll of [0, -.35, .35, -.7, .7, 1.05]) for (const pit of [.22, .45, .68, .9]) for (let y = 0; y < 6; y++) {
    const R = mm(rot(0,0,roll), mm(rot(pit,0,0), rot(0, y * Math.PI / 12, 0))), fs = [];
    for (let f = 0; f < 6; f++) { const n = mv(R, N[f]); if (n[2] > -.24) continue; const p = new Float32Array(108);
      for (let k = 0; k < 9; k++) [[-.18,-.18],[.18,-.18],[.18,.18],[-.18,.18]].forEach(([u, v], i) => p.set(mv(R, at(f, k % 3 - 1 + u, (k / 3 | 0) - 1 + v)), (k * 4 + i) * 3)); fs.push({ f, p, w: Math.min(1, -n[2] * 2) }); }
    fs.sort((a, b) => b.w - a.w); const on = new Set(fs.map(x => x.f)), meet = MEET.filter(([s, t]) => on.has(s / 9 | 0) && on.has(t / 9 | 0)).map(([s, t]) => [s * 3, t * 3]);
    QUICK.push({ R, fs, meet, slow: Math.abs(roll) > .5 });
  }
  function quick(fr, q, tx, ty, tz, limit = 1e9) {
    const { d, w, h, foc } = fr, cx = w / 2, cy = h / 2, dw = fr.plain ? 0 : .3; let E = 0, W = 0, D = 0;
    for (const { f, p, w: wt } of q.fs) {
      if (W && (E - D * dw) / W > limit + cfg.CUT) return 99; // the first side already rules it out
      for (let k = 0; k < 9; k++) {
        let a0 = 0, a1 = 0, a2 = 0, nr = 0, bad = 0, x0 = 0, x1 = 0, x2 = 0, dev = 0;
        for (let i = 0; i < 4; i++) { const o = (k * 4 + i) * 3, z = foc / (p[o+2] + tz), u = cx + (p[o] + tx) * z | 0, v = cy + (p[o+1] + ty) * z | 0;
          if (u < 0 || v < 0 || u >= w || v >= h) { bad++; continue; }
          const g = (v * w + u) * 4, li = (d[g] >> 3) << 10 | (d[g+1] >> 3) << 5 | d[g+2] >> 3, l = li * 3, b0 = LUT[l], b1 = LUT[l+1], b2 = LUT[l+2];
          if (i) dev += Math.min(30, Math.abs(b0 - x0) + Math.abs(b1 - x1) + Math.abs(b2 - x2)); x0 = b0; x1 = b1; x2 = b2; a0 += b0; a1 += b1; a2 += b2; nr += NEAR[li]; }
        const m = (f * 9 + k) * 3; W += wt; if (bad) { E += wt * 35; MEAN[m] = 1e3; continue; }
        a0 /= 4; a1 /= 4; a2 /= 4; MEAN[m] = a0; MEAN[m+1] = a1; MEAN[m+2] = a2;
        E += wt * (dev * .25 + nr * .175);
      }
      for (const [i, j] of PAIRS) { const a = (f * 9 + i) * 3, b = (f * 9 + j) * 3; if (MEAN[a] === 1e3 || MEAN[b] === 1e3) continue; D += wt * Math.min(40, Math.abs(MEAN[a]-MEAN[b]) + Math.abs(MEAN[a+1]-MEAN[b+1]) + Math.abs(MEAN[a+2]-MEAN[b+2])); }
    }
    let e = (E - D * dw) / W; if (e > limit) return e;
    let c = 0; for (const [a, b] of q.meet) { if (MEAN[a] === 1e3 || MEAN[b] === 1e3) continue; const x = Math.abs(MEAN[a]-MEAN[b]) + Math.abs(MEAN[a+1]-MEAN[b+1]) + Math.abs(MEAN[a+2]-MEAN[b+2]); if (x < 24) c += 1 - x / 24; }
    return e + (q.meet.length ? 14 * c / q.meet.length : 0);
  }

  /* ---------- fitting ---------- */
  function refine(fr, P, known, big = 1, rounds = 5) {
    let best = score(fr, P, known), cur = { R: P.R, t: P.t.slice(), L: P.L, a: P.a }, sr = .07 * big, st = .1 * big;
    for (let k = 0; k < rounds; k++) {
      let again = 2;
      while (again--) {
        let moved = false;
        for (let a = 0; a < (P.free ? 8 : 6); a++) for (const g of [1, -1]) {
          let c;
          if (a === 6) c = { R: cur.R, t: cur.t, a: (cur.a || 0) + g * sr * 1.6 };
          else if (a === 7) c = { R: mm(cur.R, twist(P.L, g * sr)), t: cur.t, a: (cur.a || 0) - g * sr }; // the rest turns, that side stays
          else if (a < 3) { const v = [0,0,0]; v[a] = g * sr; c = { R: mm(rot(...v), cur.R), t: cur.t }; }
          else { const t = cur.t.slice(); if (a === 5) { const z = 1 + g * st * .28; t[0] *= z; t[1] *= z; t[2] *= z; } else t[a - 3] += g * st; c = { R: cur.R, t }; }
          c.L = P.L; if (c.a === undefined) c.a = cur.a; const e = score(fr, c, known); if (e < best - 1e-4) { best = e; cur = c; moved = true; break; }
        }
        if (!moved) break;
      }
      sr *= .5; st *= .5;
    }
    return P.L === undefined ? { R: cur.R, t: cur.t, e: best } : { R: cur.R, t: cur.t, L: P.L, a: cur.a || 0, free: P.free, e: best };
  }

  /* ---------- lines ----------
     How sharply the picture changes at each pixel, 0 to 1, and how well a cube's own
     lines lie on that. Colours alone cannot place a side that is all one colour. */
  const CELL = 4, SHARP = Float32Array.from({ length: 11533 }, (_, i) => Math.min(1, Math.max(0, Math.sqrt(i) / 31 - .04) / .25));
  let drawn = { fr: null, w: 0, h: 0 };
  function edges(fr) {
    if (drawn.fr === fr) return drawn;
    const { d, w, h } = fr; if (drawn.w !== w || drawn.h !== h) drawn = { w, h, px: new Uint8Array(w * h * 3), fine: new Float32Array(w * h), wide: new Float32Array(w * h), sum: new Float32Array(w) };
    const { px, fine, wide, sum } = drawn, D = [3, w * 3, w * 3 + 3, w * 3 - 3]; drawn.fr = fr; drawn.rough = drawn.faint = null;
    for (let i = 0, o = 0; i < px.length; i += 3, o += 4) { px[i] = d[o] >> 3; px[i+1] = d[o+1] >> 3; px[i+2] = d[o+2] >> 3; }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 3, r = px[i] * 2, g = px[i+1] * 2, b = px[i+2] * 2; let m = 0;
      for (let k = 0; k < 4; k++) {
        const p = i + D[k], q = i - D[k], r0 = px[p], g0 = px[p+1], b0 = px[p+2], r1 = px[q], g1 = px[q+1], b1 = px[q+2];
        const e = (r0-r1)*(r0-r1) + (g0-g1)*(g0-g1) + (b0-b1)*(b0-b1), l = (r0+r1-r)*(r0+r1-r) + (g0+g1-g)*(g0+g1-g) + (b0+b1-b)*(b0+b1-b);
        if (e > m) m = e; if (l > m) m = l;
      }
      fine[y * w + x] = SHARP[m];
    }
    for (let y = 2; y < h - 2; y++) {
      const o = y * w; for (let x = 0; x < w; x++) sum[x] = fine[o + x - w] + fine[o + x] + fine[o + x + w];
      for (let x = 2; x < w - 2; x++) wide[o + x] = (sum[x-1] + sum[x] + sum[x+1]) / 9;
    }
    return drawn;
  }
  function soften(e, passes) { // a quarter of the size and blurred, for boxes that are only about right. Its outermost ring is empty
    const W = e.w / CELL | 0, H = e.h / CELL | 0; let top = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let m = 0; for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) m = Math.max(m, e.fine[(y * CELL + j) * e.w + x * CELL + i]); top[y * W + x] = m; }
    while (passes--) { const o = top.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let s = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) s += top[(y + j) * W + x + i] * (2 - Math.abs(i)) * (2 - Math.abs(j)); o[y * W + x] = s / 16; } top = o; }
    for (let y = 0; y < H; y++) top[y * W] = top[y * W + W - 1] = 0;
    top.fill(0, 0, W); top.fill(0, (H - 1) * W); return top;
  }
  const rough = fr => { const e = edges(fr); return e.rough ||= soften(e, 1); }, faint = fr => { const e = edges(fr); return e.faint ||= soften(e, 3); };
  const facing = (P, f) => { const n = mv(P.R, N[f]), x = n[0] * 1.5 + P.t[0], y = n[1] * 1.5 + P.t[1], z = n[2] * 1.5 + P.t[2]; return -(n[0]*x + n[1]*y + n[2]*z) / Math.hypot(x, y, z); };
  const ON = [], FLAT = [];
  for (let k = -7; k < 8; k++) for (const l of [-1.5, -.5, .5, 1.5]) ON.push(l, k / 5, k / 5, l);
  for (const a of [-1.25, -1, -.75, -.25, 0, .25, .75, 1, 1.25]) for (const b of [-1.25, -1, -.75, -.25, 0, .25, .75, 1, 1.25]) FLAT.push(a, b);
  function lines(fr, P, broad) { // the box's lines on the picture's edges, and its stickers between them. Higher is better
    const { w, h, foc } = fr, map = broad ? edges(fr).wide : edges(fr).fine, cx = w / 2, cy = h / 2; let sum = 0, W = 0;
    for (let f = 0; f < 6; f++) {
      const vis = facing(P, f); if (vis <= .08) continue;
      const n = mv(P.R, N[f]), a = mv(P.R, A[f]), b = mv(P.R, B[f]), x = P.t[0] + n[0] * 1.5, y = P.t[1] + n[1] * 1.5, z = P.t[2] + n[2] * 1.5, wt = Math.min(1, vis * 2);
      const add = l => { let s = 0; for (let i = 0; i < l.length; i += 2) { const p = l[i], q = l[i+1], Z = foc / (z + a[2]*p + b[2]*q), u = cx + (x + a[0]*p + b[0]*q) * Z, v = cy + (y + a[1]*p + b[1]*q) * Z; if (u > 0 && v > 0 && u < w && v < h) s += map[(v | 0) * w + (u | 0)]; } return s; };
      sum += wt * (add(ON) / 60 - add(FLAT) / 81); W += wt;
    }
    return W ? sum / W : -9;
  }
  function climb(P, step, rounds, val) { // to the best place nearby. The step halves every round
    let p = { R: P.R, t: P.t };
    for (let k = 0; k < rounds; k++, step /= 2) {
      let best = val(p, k);
      for (let i = 0; i < 4; i++) {
        let moved = false;
        for (let a = 0; a < 10; a++) for (const g of [step, -step]) {
          let R = p.R, t = p.t;
          if (a < 3) { const v = [0,0,0]; v[a] = g; R = mm(rot(...v), R); }
          else if (a < 5) { t = t.slice(); t[a - 3] += g * 1.6; }
          else { t = t.map(x => x * (1 + g * .4)); if (a > 5) t[a < 8 ? 0 : 1] += (a % 2 ? -.6 : .6) * g; } // bigger or smaller, with one edge staying where it is
          const q = { R, t }, e = val(q, k); if (e > best + 1e-6) { best = e; p = q; moved = true; break; }
        }
        if (!moved) break;
      }
    }
    return p;
  }
  // colours and lines together: how little this looks like a cube in exactly this place
  const doubt = (fr, P) => P.e - 20 * lines(fr, P);
  function snap(fr, P, known, step = .045, rounds = 5) { // on to the picture's own edges
    const p = climb(P, step, rounds, (q, k) => lines(fr, q, k < 2) - .04 * score(fr, q, known)); return { ...p, e: score(fr, p, known) };
  }
  function pull(fr, P) { // a rough box drawn towards the picture's edges, for choosing between many
    const p = climb(P, .12, 4, q => lines(fr, q, true) - .02 * score(fr, q, null)); return { ...p, e: score(fr, p, null) };
  }
  // tip a box each way and keep the best, for one that sits on a side of the cube but has missed the side next to it
  function rock(fr, P, known) {
    const l = []; for (const a of [.25, -.25, .5, -.5]) for (let x = 0; x < 3; x++) { const v = [0,0,0]; v[x] = a; const R = mm(rot(...v), P.R);
      for (const [i, j] of [[0, 0], [.5, 0], [-.5, 0], [0, .5], [0, -.5]]) { const p = { R, t: [P.t[0] + i, P.t[1] + j, P.t[2]] }; l.push({ ...p, v: score(fr, p, known) - 20 * lines(fr, p, true) }); } }
    let best = P, least = doubt(fr, P); for (const p of l.sort((a, b) => a.v - b.v).slice(0, 4)) { const q = snap(fr, p, known, .12, 6), d = doubt(fr, q); if (d < least) { best = q; least = d; } }
    return best;
  }
  // points on the lines and inside the stickers of one quick look, each with a weight
  const SKETCH = QUICK.map(q => {
    const l = [], all = q.fs.reduce((s, x) => s + x.w, 0);
    for (const { f, w } of q.fs) {
      for (const t of [-1.25, -.75, -.25, .25, .75, 1.25]) for (const k of [-1.5, -.5, .5, 1.5]) l.push([...mv(q.R, at(f, k, t)), w / 48 / all, 0], [...mv(q.R, at(f, t, k)), w / 48 / all, 0]);
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) l.push([...mv(q.R, at(f, a, b)), 0, w / 9 / all]);
    }
    return l;
  });
  // the same at one distance, with everything worked out but where the cube is
  function sheet(sk, z, foc, less) { const o = new Float32Array(sk.length * 4); sk.forEach(([x, y, d, on, off], i) => { const f = foc / (d + z); o.set([x * f, y * f, f, on - less * off], i * 4); }); return o; }
  function lay(o, map, W, H, tx, ty) {
    const cx = W / 2, cy = H / 2; let s = 0;
    for (let i = 0; i < o.length; i += 4) { const f = o[i+2], u = o[i] + cx + f * tx, v = o[i+1] + cy + f * ty; if (u > 0 && v > 0 && u < W && v < H) s += map[(v | 0) * W + (u | 0)] * o[i+3]; }
    return s;
  }
  /* Slides the cube's pattern of lines over the whole picture at every size. Only the place and
     size are kept, so each pattern is drawn once per size, as seen dead ahead, and moved by whole cells. */
  function sweep(fr, max, roi) {
    const { w, h, foc } = fr, src = faint(fr), W = w / CELL | 0, H = h / CELL | 0, M = Math.min(w, h), ids = QUICK.flatMap((q, i) => q.slow ? [] : [i]), out = [];
    const lo = roi ? Math.max(M * .16, roi.min || 0) : M * .2, hi = Math.min(M, roi?.max || M), [x0, y0, x1, y1] = roi ? [roi.x0, roi.y0, roi.x1, roi.y1] : [0, 0, w, h];
    let map = null, pad = 0, row = 0;
    for (let z = foc * 4.6 / hi + .8; z < foc * 4.6 / lo + .8; z *= Math.exp(.14)) {
      const f = foc / CELL, px = foc / z * .5, r = foc / z * 1.3;
      if (!map) { // the first size is the biggest, so an empty margin wide enough for it saves checking the bounds of every point
        for (const i of ids) for (const [x, y, d] of SKETCH[i]) pad = Math.max(pad, Math.ceil(Math.max(Math.abs(x), Math.abs(y)) * f / (d + z)) + 1);
        row = W + pad * 2; map = new Float32Array(row * (H + pad * 2)); for (let y = 0; y < H; y++) map.set(src.subarray(y * W, y * W + W), (y + pad) * row + pad);
      }
      const l = ids.map(i => ({ o: Int32Array.from(SKETCH[i], ([x, y, d]) => Math.floor(y * f / (d + z) + .5) * row + Math.floor(x * f / (d + z) + .5)), k: QUICK[i].fs.map(s => s.w), all: QUICK[i].fs.reduce((s, x) => s + x.w, 0) }));
      for (let y = Math.max(y0, r); y <= Math.min(y1, h - r); y += px) for (let x = Math.max(x0, r); x <= Math.min(x1, w - r); x += px) {
        const X = x / CELL | 0, Y = y / CELL | 0, base = (Y + pad) * row + X + pad; let v = -1e9;
        for (const { o, k, all } of l) {
          let e = 0, i = 0;
          for (let s = 0; s < k.length; s++) { let on = 0, off = 0; for (const n = i + 48; i < n; i++) on += map[base + o[i]]; for (const n = i + 9; i < n; i++) off += map[base + o[i]]; e += k[s] * (on / 48 - .8 * off / 9); }
          if (e > v * all) v = e / all;
        }
        out.push({ x: (X + .5) * CELL, y: (Y + .5) * CELL, s: foc * 4.6 / Math.max(2, z - .8), v: v / Math.sqrt(z) });
      }
    }
    const keep = []; for (const o of out.sort((a, b) => b.v - a.v)) { if (keep.every(k => Math.hypot(k.x - o.x, k.y - o.y) > .25 * Math.min(k.s, o.s) || Math.abs(Math.log(k.s / o.s)) > .25)) keep.push(o); if (keep.length >= max) break; }
    return keep;
  }
  let turn = 0;
  const cfg = { STEP: .32, RAD: 3, SPAN: [5.1, 4.6, 4.1], KEEP: 5, FIRST: 24, BIG: 14, BIG2: 6, CUT: 3, Z: .09, NR: 6 };
  /* Where could a cube be? Slides squares of many sizes over the picture and
     keeps those packed with several sticker colours. Only these are searched. */
  function regions(fr, roi, max = 8, plain) { // plain: a nearly solved cube, whose sides are each one colour
    const { d, w, h } = fr, q = 4, W = w / q | 0, H = h / q | 0, S1 = W + 1, I = regions.I && regions.I.length === S1 * (H + 1) * 6 ? regions.I : regions.I = new Uint16Array(S1 * (H + 1) * 6);
    const run = new Uint16Array(6);
    for (let y = 0; y < H; y++) { run.fill(0); for (let x = 0; x < W; x++) {
      const o = ((y * q + 2) * w + x * q + 2) * 4, k = KIND[(d[o] >> 3) << 10 | (d[o+1] >> 3) << 5 | d[o+2] >> 3]; if (k >= 0) run[k]++;
      const i = ((y + 1) * S1 + x + 1) * 6; for (let c = 0; c < 6; c++) I[i + c] = I[i - S1 * 6 + c] + run[c];
    } }
    const box = roi ? [roi.x0 / q, roi.y0 / q, roi.x1 / q, roi.y1 / q] : [0, 0, W, H], M = Math.min(W, H), out = [];
    const lo = roi ? Math.max(M * .16, roi.min / q || 0) : M * .2, hi = roi ? Math.min(M * 1.05, roi.max / q || 1e9) : M;
    for (let s = lo; s <= hi; s *= 1.17) {
      const st = Math.max(1, s / 9), r = s * .34, rr = s * .5; // the middle of the square is always cube
      for (let cy = Math.max(box[1], r); cy <= Math.min(box[3], H - r); cy += st) for (let cx = Math.max(box[0], r); cx <= Math.min(box[2], W - r); cx += st) {
        const x0 = cx - r | 0, x1 = Math.min(W, cx + r | 0), y0 = cy - r | 0, y1 = Math.min(H, cy + r | 0), A = (x1 - x0) * (y1 - y0);
        const a = (y0 * S1 + x0) * 6, b = (y0 * S1 + x1) * 6, c = (y1 * S1 + x0) * 6, e = (y1 * S1 + x1) * 6;
        let f = 0, H2 = 0, top = 0; for (let k = 0; k < 6; k++) { const p = (I[e+k] - I[b+k] - I[c+k] + I[a+k]) / A; f += k ? p : p * .55; if (p > .01) H2 -= p * Math.log(p); if (p > top) top = p; }
        if (f < .45 || top > (plain ? .95 : .75)) continue;
        // corners of the square lie outside a cube seen on its corner
        let g = 0; const m = Math.max(1, s * .13 | 0); for (const [u, v] of [[-rr, -rr], [rr - m, -rr], [-rr, rr - m], [rr - m, rr - m]]) { const X = cx + u | 0, Y = cy + v | 0; if (X < 0 || Y < 0 || X + m > W || Y + m > H) continue; const i = (Y * S1 + X) * 6, j = ((Y + m) * S1 + X) * 6; for (let k = 0; k < 6; k++) g += (I[j + m * 6 + k] - I[j + k] - I[i + m * 6 + k] + I[i + k]) / (m * m * 4); }
        out.push({ x: cx * q, y: cy * q, s: s * q, v: f * 1.5 + H2 * (plain ? .45 : .8) - g * (plain ? .6 : .35) + Math.min(.25, s / M * .3) });
      }
    }
    out.sort((a, b) => b.v - a.v); const keep = [];
    for (const o of out) { if (keep.every(k => Math.hypot(k.x - o.x, k.y - o.y) > .33 * Math.min(k.s, o.s) || Math.max(k.s, o.s) / Math.min(k.s, o.s) > 1.45)) keep.push(o); if (keep.length >= max) break; }
    return keep;
  }
  // roi: only look here. {x,y,s} is a known spot and size, {x0,y0,x1,y1} an area to search
  function detect(fr, known, roi, list) {
    fr.plain = !!known && known.every(Boolean);
    // unless a list is asked for, search by the picture's edges, and let every third look be for a solved cube, not a scrambled one
    const { w, h, foc } = fr, pool = [], near = roi && roi.s, looks = turn++, flat = !list && looks % 3 === 1, n0 = list ? looks : flat ? looks / 3 | 0 : looks - ((looks + 1) / 3 | 0);
    let all = near ? [roi] : regions(fr, roi, roi ? 5 : 11, fr.plain || flat), R0 = (roi ? all : all.filter((_, i) => i < 3 || (i - 3 >> 1) === n0 % 4)).map(b => [b, cfg.SPAN]);
    // the five likeliest places every time, and five of the rest in turn
    if (!list && !near) { all = sweep(fr, 40, roi); R0 = [...all.filter((_, i) => i < 5 || ((i - 5) / 5 | 0) === looks % 7).map(b => [b, [4.9, 4.4]]), ...R0.slice(0, 3)]; }
    fr.regions = all; if (!R0.length) return list ? [] : null;
    const { STEP, RAD, KEEP, FIRST, BIG, BIG2 } = cfg, wide = n0 % 4 === 3; // every fourth look tries steeper tilts
    // positions to try: a lattice through every region, each spot visited once.
    // The best few are kept at every size, since small patches flatter easily.
    const seen = new Set(), size = new Map(), jit = k => (turn * k) % 1; // the grid shifts a little on every look
    const jx = jit(.618), jy = jit(.755), jz = jit(.439), map = list ? null : rough(fr), W = w / CELL | 0, H = h / CELL | 0, sheets = new Map();
    for (const [b, spans] of R0) for (const sp of spans) {
      const zi = Math.round(Math.log(foc * sp / b.s + .8) / cfg.Z), z = Math.exp((zi + jz - .5) * cfg.Z), px = foc / z * STEP;
      const X = Math.round((b.x - w / 2) / px), Y = Math.round((b.y - h / 2) / px);
      let top = size.get(zi); if (!top) { size.set(zi, top = []); if (map) sheets.set(zi, QUICK.flatMap((q, i) => q.slow === wide ? [{ q, o: sheet(SKETCH[i], z, foc / CELL, .5) }] : [])); }
      const laid = sheets.get(zi);
      for (let i = -RAD; i <= RAD; i++) for (let j = -RAD; j <= RAD; j++) {
        const key = zi * 1e6 + (X + i + 500) * 1e3 + Y + j; if (seen.has(key)) continue; seen.add(key);
        const x = (X + i + jx - .5) * STEP, y = (Y + j + jy - .5) * STEP; let be = 1e9, bq = null;
        if (laid) for (const { q, o } of laid) { const e = -200 * lay(o, map, W, H, x, y); if (e < be) { be = e; bq = q; } }
        else for (const q of QUICK) { if (q.slow !== wide) continue; const e = quick(fr, q, x, y, z, Math.min(be, top.length < KEEP ? 1e9 : top[top.length - 1].e)); if (e < be) { be = e; bq = q; } }
        if (bq && (top.length < KEEP || be < top[top.length - 1].e)) { top.push({ R: bq.R, t: [x, y, z], e: be }); top.sort((a, b) => a.e - b.e); if (top.length > KEEP) top.pop(); }
      }
    }
    for (const [zi, top] of size) for (const p of top) pool.push({ ...p, e: p.e + BIG * zi * cfg.Z });
    const one = pool.sort((a, b) => a.e - b.e).slice(0, FIRST).map(p => refine(fr, p, null, 2, 3)).map(p => list ? p : pull(fr, p)).map(p => ({ ...p, v: p.e + BIG2 * Math.log(p.t[2]) - (list ? 0 : 20 * lines(fr, p, true)) })).sort((a, b) => a.v - b.v).slice(0, known || list ? 10 : 4);
    if (!one.length) return list ? [] : null;
    if (list) { fr.plain = false; return one; }
    if (known) { // colours already known: judge every candidate, every way round, by those
      const part = known.some(k => !k) ? .8 : 0, c = [];
      for (const p of one) for (const q of SPINS) { const P = { R: mm(p.R, q.m), t: p.t }; c.push({ ...P, v: score(fr, P, known) + part * p.v }); }
      return c.sort((a, b) => a.v - b.v).slice(0, 4).map(p => ({ v0: p.v, ...refine(fr, p, known) })).sort((a, b) => part ? a.v0 - b.v0 : a.e - b.e)[0];
    }
    let best = null; for (const p of one) { const r = snap(fr, refine(fr, p, null, .8, 5), null, .09, 6); r.v = doubt(fr, r) + BIG2 * Math.log(r.t[2]); if (!best || r.v < best.v) best = r; }
    return best;
  }
  // for each way round: which sticker sits where (the reverse of `to`)
  const FROM = SPINS.map(q => { const o = new Uint8Array(54); q.to.forEach((p, i) => o[p] = i); return o; });
  /* Find one exact cube. sets: colour lists to look for (the cube as it is, and with the asked-for
     side part way through its turn). Every look compares the colours themselves, every way round,
     so a solved cube is as easy as a scrambled one, and nothing else in the picture looks like it. */
  const fcfg = { A: 3, B: 4, STEP: .4, RAD: 3, TOPN: 5, REF: 14, SZ: 6, SP: [5, 4.3] };
  const cst = new Float32Array(54 * 6), cw = new Float32Array(54);
  function find(fr, sets, roi) {
    const pal = [...new Set(sets.flat())], ids = sets.map(K => Uint8Array.from(K, c => pal.indexOf(c))), np = pal.length; if (np > 6) return null;
    fr.plain = true; const { d, w, h, foc } = fr, cx = w / 2, cy = h / 2, all = roi && roi.s ? [roi] : regions(fr, roi, roi ? 6 : 14, true), n0 = turn++;
    const R0 = roi ? all : all.filter((_, i) => i < fcfg.A || (i - fcfg.A) % fcfg.B === n0 % fcfg.B); fr.regions = all; fr.plain = false; if (!R0.length) return null;
    const { Z } = cfg, { STEP, RAD, TOPN, REF, SZ } = fcfg, wide = n0 % 3 === 2, seen = new Set(), size = new Map(), jx = n0 * .618 % 1 - .5, jy = n0 * .755 % 1 - .5, jz = n0 * .439 % 1 - .5;
    for (const b of R0) for (const sp of fcfg.SP) {
      const zi = Math.round(Math.log(foc * sp / b.s + .8) / Z), z = Math.exp((zi + jz) * Z), px = foc / z * STEP; if (z > 28) continue; const X = Math.round((b.x - cx) / px), Y = Math.round((b.y - cy) / px);
      let top = size.get(zi); if (!top) size.set(zi, top = []);
      for (let i = -RAD; i <= RAD; i++) for (let j = -RAD; j <= RAD; j++) {
        const key = zi * 1e6 + (X + i + 500) * 1e3 + Y + j; if (seen.has(key)) continue; seen.add(key);
        const tx = (X + i + jx) * STEP, ty = (Y + j + jy) * STEP;
        for (const q of QUICK) {
          if (q.slow !== wide) continue; const lim = top.length < TOPN ? 24 : top[top.length - 1].e; let W = 0, base = 0, dead = false;
          for (const { f, p, w: wt } of q.fs) {
            for (let k = 0; k < 9; k++) {
              let a0 = 0, a1 = 0, a2 = 0, bad = 0, dev = 0, x0 = 0, x1 = 0, x2 = 0, sk = 0;
              for (let g = 0; g < 4; g++) { const o = (k * 4 + g) * 3, zz = foc / (p[o+2] + z), u = cx + (p[o] + tx) * zz | 0, v = cy + (p[o+1] + ty) * zz | 0;
                if (u < 0 || v < 0 || u >= w || v >= h) { bad = 1; break; }
                const m = (v * w + u) * 4, l = ((d[m] >> 3) << 10 | (d[m+1] >> 3) << 5 | d[m+2] >> 3) * 3, b0 = (sk += SKIN[l / 3], LUT[l]), b1 = LUT[l+1], b2 = LUT[l+2];
                if (g) dev += Math.min(30, Math.abs(b0 - x0) + Math.abs(b1 - x1) + Math.abs(b2 - x2)); x0 = b0; x1 = b1; x2 = b2; a0 += b0; a1 += b1; a2 += b2; }
              const s = f * 9 + k, ci = s * 6; W += wt; cw[s] = 0; if (sk > 1 && !bad) { base += wt * COVER; cw[s] = 0; for (let c = 0; c < np; c++) cst[ci + c] = 0; continue; } if (bad) { base += wt * 18; for (let c = 0; c < np; c++) cst[ci + c] = 0; continue; }
              a0 /= 4; a1 /= 4; a2 /= 4; base += wt * dev * .15; let mn = 1e9;
              for (let c = 0; c < np; c++) { const K = pal[c], x = (a0 - K[0]) * .6, y = a1 - K[1], y2 = a2 - K[2], e = Math.min(45, Math.sqrt(x*x + y*y + y2*y2) + (K[1]*K[1] + K[2]*K[2] < 150 ? Math.max(0, K[0] * .62 - a0) * DARK : 0)) * .5 * wt; cst[ci + c] = e; if (e < mn) mn = e; }
              cw[s] = mn;
            }
            let lo = base; for (const g of q.fs) { for (let k = 0; k < 9; k++) lo += cw[g.f * 9 + k]; if (g.f === f) break; } // even the kindest colours cannot save it
            if (W && lo / W > lim * (W < 9 ? 1.5 : 1.15)) { dead = true; break; }
          }
          if (dead) continue; let be = 1e9, bs = 0, bt = 0;
          for (let sp2 = 0; sp2 < 24; sp2++) { const from = FROM[sp2]; for (let t = 0; t < ids.length; t++) { const id = ids[t]; let e = base; for (const g of q.fs) { const o = g.f * 9; for (let k = o; k < o + 9; k++) e += cst[k * 6 + id[from[k]]]; } if (e < be) { be = e; bs = sp2; bt = t; } } }
          be /= W; if (be < lim) { top.push({ q, bs, bt, t: [tx, ty, z], e: be }); top.sort((a, b) => a.e - b.e); if (top.length > TOPN) top.pop(); }
        }
      }
    }
    const c = []; for (const [zi, top] of size) for (const p of top) c.push({ ...p, v: p.e + 9 * zi * Z });
    const l = c.sort((a, b) => a.v - b.v).slice(0, REF).map(p => ({ set: p.bt, ...refine(fr, { R: mm(p.q.R, SPINS[p.bs].m), t: p.t }, sets[p.bt], 2, 3) })).map(p => ({ ...p, v: p.e + SZ * Math.log(p.t[2]) })).sort((a, b) => a.v - b.v).slice(0, 4).map(p => ({ set: p.set, ...refine(fr, p, sets[p.set], .7, 5) }));
    if (!l.length) return null; let best = l.sort((a, b) => a.e + SZ * Math.log(a.t[2]) - b.e - SZ * Math.log(b.t[2]))[0];
    // often close but tipped a little wrong, missing a thin side: rock it each way and see
    if (best.e > 6 && best.e < 24) for (let g = 0; g < 2; g++) { const w = []; for (const a of [.3, -.3, .6, -.6]) for (const x of [0, 1, 2]) { const v = [0, 0, 0]; v[x] = a; for (const d of [[0, 0], [.35, 0], [-.35, 0], [0, .35], [0, -.35]]) { const P = { R: mm(rot(...v), best.R), t: [best.t[0] + d[0], best.t[1] + d[1], best.t[2]] }; w.push({ ...P, e: score(fr, P, sets[best.set]) }); } } w.sort((a, b) => a.e - b.e); let up = false; for (const p of w.slice(0, 5)) { const q = refine(fr, p, sets[best.set], 1.5, 4); if (q.e < best.e - .3) { best = { set: best.set, ...q }; up = true; } } if (!up) break; }
    return best;
  }
  // the spot and size of a pose, for looking there again
  const spot = (fr, P) => ({ x: fr.w / 2 + fr.foc * P.t[0] / P.t[2], y: fr.h / 2 + fr.foc * P.t[1] / P.t[2], s: fr.foc * 4.6 / Math.max(2, P.t[2] - .8) });
  function project(fr, P, p) { const q = mv(P.R, p); const Z = q[2] + P.t[2]; return [fr.w / 2 + fr.foc * (q[0] + P.t[0]) / Z, fr.h / 2 + fr.foc * (q[1] + P.t[1]) / Z, Z]; }
  // follow from the last pose, trying the motion so far and a little either side
  function follow(fr, P, vel, known) {
    const c = [P]; if (vel) for (const k of [1, .5, 1.6]) c.push({ R: mm(rot(...vel.r.map(x => x * k)), P.R), t: P.t.map((x, i) => x + vel.t[i] * k) });
    for (const g of [.14, -.14, .3, -.3]) { c.push({ R: mm(P.R, rot(0, g, 0)), t: P.t }); if (g * g < .05) { c.push({ R: mm(rot(g, 0, 0), P.R), t: P.t }); c.push({ R: mm(rot(0, 0, g), P.R), t: P.t }); } }
    const s = c.map(p => ({ ...p, e: score(fr, p, known) })).sort((a, b) => a.e - b.e);
    let b = refine(fr, s[0], known); const b2 = refine(fr, s[1], known); if (b2.e < b.e) b = b2;
    return b;
  }
  /* ---------- live scan: one of these per scan ---------- */
  function scanner() {
    const S = { P: null, vel: null, known: Array(54).fill(null), votes: Array.from({ length: 54 }, () => new Float32Array(6)), n: new Int32Array(54), refs: REF0.map(r => r.slice()), named: false, bad: 0, good: 0, age: 0, e: 99, away: false, want: false, offer: null, expects: null, age2: 0, floor: 14, poor: 0, lock: new Int8Array(54).fill(-1), rival: new Uint8Array(54), clash: 0, tick: 0, trust: false, off: 0, doubt: 99, usual: 0, lost: 0, looks: new Int8Array(54).fill(-1), runs: new Int32Array(54) };
    // good enough to believe, good enough to draw, probably slipped, and time to look elsewhere
    const SURE = -8, SHOWN = -4, SLIPPED = 5, ASTRAY = 8;
    const far = (c, k) => hueFar(c, k, S.refs[k]);
    /* Red, orange and yellow sit side by side and all slide towards red as they get
       darker, so the lines between them depend on brightness, and on this cube's own
       red and orange centres once those have been seen. */
    const deg = c => Math.atan2(c[2], c[1]) * 57.3;
    const strong = s => { const k = S.known[s]; return !!k && Math.hypot(k[1], k[2]) > 2.3 * k[0]; };
    const cls = (c, learned = true) => {
      const C = Math.hypot(c[1], c[2]), h = deg(c);
      if (C > 24 && h > 12 && h < 116) {
        const cr = learned && S.named && lean(13, .7, .3, 3) === 1 && strong(13) && S.known[13], co = learned && S.named && lean(40, .7, .3, 3) === 4 && strong(40) && S.known[40];
        let ro = Math.min(44.5, 34 + .55 * c[0]); if (cr && co) ro = (deg(cr) + deg(co)) / 2; else if (cr) ro = Math.max(38, Math.min(46, deg(cr) + 8)); else if (co) ro = Math.max(38, Math.min(46, deg(co) - 6));
        const oy = Math.max(ro + 8, 44 + 1.1 * c[0]), b = h < ro ? 1 : h < oy ? 4 : 3;
        const pale = b === 3 ? 0 : Math.max(0, 2.15 - C / Math.max(5, c[0])) * 22; // skin: right hue, too weak for how bright it is
        return [b, far(c, b) + pale, Math.min(Math.abs(h - ro), b === 1 ? 99 : Math.abs(h - oy)) * 1.1];
      }
      let b = 0, d = 1e9, d2 = 1e9; for (let r = 0; r < 6; r++) { const e = far(c, r); if (e < d) { d2 = d; d = e; b = r; } else if (e < d2) d2 = e; } return [b, d, d2 - d]; };
    /* Colours lock. lean() is what the readings add up to so far; a sticker's colour is
       only settled once its side's centre has been read with high confidence, then stays
       put. A rival colour has to win clearly, over many readings in a row, to replace it. */
    const lean = (s, share, least, n) => { const v = S.votes[s]; let t = 0, b = 0; for (let k = 0; k < 6; k++) { t += v[k]; if (v[k] > v[b]) b = k; } return S.n[s] >= n && t > least && v[b] > share * t ? b : -1; };
    const centre = f => lean(f * 9 + 4, .88, 1, 8);
    const sure = s => S.lock[s] >= 0 ? S.lock[s] : s % 9 === 4 ? centre(s / 9 | 0) : -1;
    /* What each sticker in view looks like now, and for how many looks in a row. Only for
       showing: a lone side can be named this way before anything says which way round it is. */
    const blank = () => { S.looks.fill(-1); S.runs.fill(0); };
    const glimpse = s => S.runs[s] >= 3 ? S.looks[s] : -1;
    const showing = s => { const c = S.named && S.trust ? sure(s) : -1; return c >= 0 ? c : glimpse(s); };
    function look(o) { // one look has no votes behind it, so it has to be close to a colour, and red or orange by both the usual line and this cube's own
      if (o.vis < .3 || o.dev > (o.s % 9 === 4 ? 20 : 8)) return; const [c, d, m] = cls(o.c);
      if (d > 8 || m < 3 || cls(o.c, false)[0] !== c) return; S.runs[o.s] = S.looks[o.s] === c ? S.runs[o.s] + 1 : 1; S.looks[o.s] = c;
    }
    function settle1(s, c) {
      const f = s / 9 | 0; if (!S.named || s % 9 === 4) return;
      if (S.lock[s] < 0) { if (lean(f * 9 + 4, .8, .5, 4) === f) S.lock[s] = lean(s, .85, .6, 5); return; }
      S.rival[s] = c === S.lock[s] ? 0 : S.rival[s] + 1;
      if (S.rival[s] >= 12) { const w = lean(s, .88, 1.5, 12); if (w >= 0 && w !== S.lock[s]) { S.lock[s] = w; S.rival[s] = 0; S.known[s] = null; } }
    }
    // both centres seen: look again at everything locked as red or orange, by this cube's own two shades
    function warm() {
      if (lean(13, .7, .3, 3) !== 1 || lean(40, .7, .3, 3) !== 4 || !strong(13) || !strong(40)) return;
      const a = deg(S.known[13]), b = deg(S.known[40]), mid = (a + b) / 2; if (b - a < 5) return;
      for (let s = 0; s < 54; s++) if (s % 9 !== 4 && (S.lock[s] === 1 || S.lock[s] === 4) && S.known[s]) { const h = deg(S.known[s]), w = h < mid ? 1 : 4; if (w !== S.lock[s] && Math.abs(h - mid) > 3) { S.lock[s] = w; S.votes[s].fill(0); S.votes[s][w] = 1; S.rival[s] = 0; } }
    }
    const forget = s => { S.votes[s].fill(0); S.n[s] = 0; S.known[s] = null; if (s % 9 !== 4) S.lock[s] = -1; S.rival[s] = 0; };
    function name() { // two or more centres fix which side is which
      const cs = [0,1,2,3,4,5].map(centre); if (cs.filter(c => c >= 0).length < 2) return;
      let hit = null, many = 0;
      for (const q of SPINS) if (cs.every((c, f) => c < 0 || q.to[f * 9 + 4] === c * 9 + 4)) { hit = q; many++; }
      if (!hit) { reset(); return; } if (many > 1) return;
      const mv54 = a => { const b = a.slice(); a.forEach((x, s) => b[hit.to[s]] = x); return b; };
      S.known = mv54(S.known); S.votes = mv54(S.votes); S.n = mv54(S.n); S.looks = mv54(S.looks); S.runs = mv54(S.runs); S.P = { ...S.P, R: mm(S.P.R, tr(hit.m)) }; S.named = true;
    }
    function reset() { S.P = null; S.vel = null; S.known.fill(null); S.votes.forEach(v => v.fill(0)); S.n.fill(0); S.named = false; S.bad = 0; S.good = 0; S.age2 = 0; S.floor = 14; S.poor = 0; S.lock.fill(-1); S.rival.fill(0); S.clash = 0; }
    /* Do the centres on show belong to the sides this pose says they do? -1 no, 0 cannot tell,
       1 one does, 2 certain. One centre alone cannot say how its side is rotated, so being
       certain takes two centres, or most of the colours already locked. */
    function agree(fr, P) {
      if (!S.named) return 2; const o = []; let hit = 0, tot = 0; score(fr, P, null, o); let y = 0, n = 0;
      for (const x of o) if (x.s % 9 === 4 && x.vis > .3 && x.dev < 14) { const [c, d, m] = cls(x.c); if (d > 14 || m < 3) continue; const f = x.s / 9 | 0; if (c === f) y++; else if ((c === 1 && f === 4) || (c === 4 && f === 1) || (m < 8 && ((c === 3 && f === 4) || (c === 4 && f === 3)))) continue; else n++; }
      for (const x of o) if (x.s % 9 !== 4 && x.vis > .3 && x.dev < 8 && S.lock[x.s] >= 0) { const [c, d, m] = cls(x.c); if (d > 12 || m < 3) continue; tot++; if (c === S.lock[x.s]) hit++; }
      if (n || (tot >= 5 && hit < tot * .55)) return -1;
      return y >= 2 || (tot >= 5 && hit >= tot * .8) ? 2 : y ? 1 : 0;
    }
    // of a fresh sighting, keep the way round whose centres agree
    function turnRight(fr, P, K) {
      if (!P || !S.named || agree(fr, P) === 2) return P;
      const l = SPINS.map(q => { const p = { R: mm(P.R, q.m), t: P.t }; return { ...p, e: score(fr, p, K) }; }).sort((a, b) => a.e - b.e).slice(0, 8).map(p => ({ ...p, a: agree(fr, p) })), c = l.find(p => p.a === 2) || l.find(p => p.a === 1);
      return c ? refine(fr, c, K, .5, 4) : null;
    }
    // the same box, the way round that is closest to where the cube was
    const nearest = (P, last) => { const l = tr(last.R), a = R => Math.hypot(...rvec(mm(R, l))); return { ...P, R: SPINS.map(q => mm(P.R, q.m)).reduce((b, R) => a(R) < a(b) ? R : b) }; };
    function read(o) {
      const mid = o.s % 9 === 4, side = o.s / 9 | 0; if (o.vis < .3 || o.dev > (mid ? 20 : 8)) return;
      let [c, d, m] = cls(o.c);
      // the cube is pinned down, so a red-or-orange centre is simply the side's own colour: learn its shade from it
      if (mid && S.named && c !== side && (c === 1 || c === 4) && (side === 1 || side === 4)) { c = side; d = Math.min(d, 6); m = 6; }
      if (d > (c ? 13 : 19) || m < 2) return; // skin and shadows land further out
      const q = Math.exp(-((c ? d : d * .6) ** 2) / 40); // a close match counts far more than a vague one
      for (let k = 0; k < 6; k++) S.votes[o.s][k] *= 1 - .06 * q;
      S.votes[o.s][c] += Math.min(2, m / 10) * o.vis * q; S.n[o.s]++;
      settle1(o.s, c);
      if (S.lock[o.s] === c || (S.lock[o.s] < 0 && lean(o.s, .7, 0, 1) === c)) { const K = S.known[o.s]; S.known[o.s] = K ? K.map((x, i) => x + (o.c[i] - x) * .15) : o.c.slice(); }
    }
    function push(fr) {
      fr.refs = S.refs; const EK = S.known.map(c => c && even(c)); if (S.named) for (let f = 0; f < 6; f++) if (!EK[f * 9 + 4]) EK[f * 9 + 4] = even(REF0[f]); // centres are never in doubt
      const k = S.named || S.good > 4 ? EK : null; let p = null;
      S.want = false; S.expects = S.named ? EK : null;
      if (S.P) {
        p = follow(fr, S.P, S.vel, k); if (p.e < 22) p = snap(fr, p, k);
        if (k && p.e > 17 && S.age++ % 3 === 0) { const q = turnRight(fr, detect(fr, k, spot(fr, S.P)), k); if (q && q.e < p.e - 3) { p = q; S.vel = null; } }
        const d0 = doubt(fr, p);
        if (d0 > S.usual + SLIPPED && S.tick % 3 === 0) { const q = rock(fr, p, k); if (doubt(fr, q) < d0 - 2) { p = q; S.vel = null; } }
        S.floor = Math.min(S.floor * 1.002, Math.max(2, p.e)); S.poor = p.e > S.floor + 3.5 ? S.poor + 1 : 0; S.tick++;
        // the full search keeps checking in the background, more often if the fit is poor
        const every = S.poor > 6 ? 8 : S.named ? 30 : 10; let q = null;
        if (S.away) {
          S.want = S.tick % every === 0 || S.poor > 6 || S.lost > 0 || S.doubt > Math.min(SHOWN, S.usual + ASTRAY);
          if (S.offer) { q = turnRight(fr, refine(fr, S.offer, k, 1.5, 5), k); S.offer = null; if (q && !S.named) q = nearest(q, S.P); }
        } else if (S.tick % every === 0) q = turnRight(fr, detect(fr, k), k);
        if (q && doubt(fr, q) < doubt(fr, p) - 2) {
          const spun = Math.hypot(...rvec(mm(q.R, tr(p.R)))), resized = Math.abs(q.t[2] / p.t[2] - 1) > .15, far = spun > .25 || resized;
          if (far) blank();
          if ((resized || spun > .6) && !S.named) { S.votes.forEach(x => x.fill(0)); S.n.fill(0); S.known.fill(null); }
          p = q; S.vel = null; S.poor = 0; if (far) { S.floor = Math.max(2, q.e); S.trust = false; }
        }
        const d = doubt(fr, p);
        if (p.e > (S.named ? 31 : 25)) { if (++S.bad > 5) p = null; } else S.bad = 0;
        if (!S.named && ++S.age2 > 50 && d > SURE) p = null; // locked on for a while and still no two centres: not a cube
        S.lost = d > SHOWN ? S.lost + 1 : 0;
        if (S.lost > 15) { p = null; S.bad = 6; S.lost = 0; }
      } else {
        const K = S.expects;
        if (S.away) { if (S.offer) { p = turnRight(fr, snap(fr, refine(fr, S.offer, K, 1.5, 5), K, .09, 6), K); S.offer = null; } }
        else p = turnRight(fr, detect(fr, K), K);
        if (p && (p.e > 26 || doubt(fr, p) > SURE)) p = null;
        S.lost = 0;
      }
      if (!p) { blank(); S.e = S.doubt = 99; S.good = 0; S.trust = false; if (S.P && (S.bad > 5 || S.age2 > 50)) { S.P = null; S.vel = null; S.bad = 0; if (!S.named) reset(); } S.want = !S.P; return S; }
      S.vel = S.P ? { r: rvec(mm(p.R, tr(S.P.R))), t: p.t.map((x, i) => x - S.P.t[i]) } : null;
      if (S.vel && Math.hypot(...S.vel.r) > .5) S.vel = null;
      S.P = { R: p.R, t: p.t }; S.e = p.e; S.doubt = doubt(fr, p); S.usual = Math.min(S.usual + .1, S.doubt); const ok = p.e < 28; if (ok) S.good++;
      // slipped a quarter turn while following? put it right, or let go
      const ag = agree(fr, S.P); S.off = ag < 0 ? S.off + 1 : 0;
      if (S.off > 3) { S.off = 0; blank(); const q = turnRight(fr, S.P, k); if (q && q.e < 20) { S.P = { R: q.R, t: q.t }; S.vel = null; } else { if (++S.clash > 2) reset(); S.P = null; S.vel = null; S.e = 99; S.want = true; return S; } }
      if (ag > 0 && S.clash) S.clash = Math.max(0, S.clash - .05);
      const out = []; score(fr, S.P, k, out);
      if (S.e < 23) { if (S.vel && Math.hypot(...S.vel.r) > .3) blank(); out.forEach(look); }
      if (ag === 2) S.trust = true; else if (ag < 0 || S.e > 14) S.trust = false; // once certain, stay so only while the fit holds
      const calm = !S.vel || Math.hypot(...S.vel.r) < .055; // blurred frames are followed, not read
      if (S.e < Math.min(23, S.floor + 7) && calm && ag > 0 && S.good > 1) {
        // one side alone could be any of four ways round, which only makes no difference if it is all one colour
        const f = [0,1,2,3,4,5].reduce((b, f) => facing(S.P, f) > facing(S.P, b) ? f : b), plain = S.named && [0,1,2,3,4,5,6,7,8].every(i => glimpse(f * 9 + i) === f);
        for (const o of out) if (S.trust || (plain && (o.s / 9 | 0) === f)) read(o);
      }
      if (!S.named && ok) name(); if (S.named && S.tick % 10 === 5) warm();
      if (S.named) for (let c = 1; c < 6; c++) { const K = S.known[c * 9 + 4]; if (K && sure(c * 9 + 4) === c) S.refs[c] = REF0[c].map((x, i) => (x + K[i]) / 2); }
      return S;
    }
    Object.defineProperty(S, 'sound', { get: () => !!S.P && S.doubt < SHOWN });
    S.push = push; S.sure = sure; S.showing = showing; S.forget = forget; S.reset = reset; S.cls = cls; return S;
  }
  /* ---------- guide: follow a cube whose colours are known, and notice turns ----------
     cols: six Lab colours. frame(fr, now, next, want): now = current stickers,
     next = the stickers after each possible turn, want = index of the asked-for turn. */
  function guide(cols) {
    const G = { cols: (cols || REF0).map(c => c.slice()), P: null, vel: null, bad: 0, age: 0, e: 99, run: -1, n: 0, stale: 0, last: -1, same: 0, away: false, want: false, offer: null, z: 0, gone: 0 };
    const kn = st => { const q = G.cols.map(even); return st.map(c => q[c]); };
    // a cube does not jump in size: a plain corner can look like a perfect tiny cube
    const sane = p => p.t[2] < 28 && (!G.z || (p.t[2] < G.z * 1.35 && p.t[2] > G.z / 1.5));
    // compare staying put with every turn, held every way round, from a fresh fit
    function settle(fr, now, next, want, p) {
      const all = [], base = [p, ...detect(fr, null, spot(fr, p), true)];
      [now, ...next].forEach((st, i) => { const K = kn(st); for (const b of base) if (b === p || i < 1 || i - 1 === want || i === 19) for (const s of SPINS) { const P = { R: mm(b.R, s.m), t: b.t }; all.push({ i: i - 1, K, P, e: score(fr, P, K) }); } });
      all.sort((a, b) => a.e - b.e); const top = all.slice(0, 10), w = all.find(a => a.i === want); if (w && !top.includes(w)) top.push(w);
      let best = null, exp = null, stay = null;
      for (const a of top) { const r = { ...refine(fr, a.P, a.K, 1, 4), i: a.i }; if (!sane(r)) continue; if (!best || r.e < best.e) best = r; if (want >= 0 && a.i === want && (!exp || r.e < exp.e)) exp = r; if (a.i < 0 && (!stay || r.e < stay.e)) stay = r; }
      if (!best) return;
      if (exp && stay && want >= 0) { const a = refine(fr, exp, kn(now), .5, 4), b = refine(fr, stay, kn(next[want]), .5, 4); if (a.e < stay.e) stay = { ...a, i: -1 }; if (b.e < exp.e) exp = { ...b, i: want }; if (stay.e < best.e) best = stay; if (exp.e < best.e) best = exp; }
      if (exp && want >= 0 && exp.e < best.e + .8) best = exp;
      if (best.i >= 0 && stay && stay.e < best.e + .4) best = stay; // cannot tell them apart from here: wait
      if (best.e > 15) { G.last = -1; return; }
      // a surprise has to be seen twice, and clearly beat both no turn and the expected one
      if (best.i >= 0 && best.i !== want) { // (18 is the asked-for turn and the one after it: a turn that was missed)
        const by = best.i === 18 ? 1.5 : 3; if (best.e > (best.i === 18 ? 10 : 8.5) || (stay && stay.e < best.e + by) || (exp && exp.e < best.e + by)) { G.last = -1; return; }
        G.same = G.last === best.i ? G.same + 1 : 1; G.last = best.i; if (G.same < 3) return; }
      G.last = -1; G.P = { R: best.R, t: best.t }; G.vel = null; G.e = best.e; if (best.i >= 0) G.hit = best.i;
    }
    G.hint = fr => G.at && G.gone < 45 && G.tries % 3 !== 2 ? { x0: G.at.x - G.at.s * .5, x1: G.at.x + G.at.s * .5, y0: G.at.y - G.at.s * .5, y1: G.at.y + G.at.s * .5, min: G.at.s * .75, max: G.at.s * 1.35 } : null;
    const Q = Math.PI / 2, near4 = a => Math.round(a / Q), wrap = a => a - 4 * Q * Math.round(a / (4 * Q));
    // the cube as it is, and with the asked-for side a quarter, half and three quarters round
    G.sets = (now, next, want) => [now, ...(want >= 0 && want < 18 ? [0, 1, 2].map(k => next[(want / 3 | 0) * 3 + k]) : [])];
    G.look = (fr, now, next, want) => { fr.refs = G.cols; const q = G.cols.map(even), p = find(fr, G.sets(now, next, want).map(st => st.map(c => q[c])), G.hint(fr)); return p && { ...p, want }; };
    // follow the cube and the side being turned together
    function track(fr, P, K, L) {
      const v = G.vel, c = [], add = (R, t, a) => c.push({ R, t, L, a: wrap(a), free: L >= 0 }), a = P.a || 0; add(P.R, P.t, a);
      if (v) for (const k of [1, .5, 1.6]) add(mm(rot(...v.r.map(x => x * k)), P.R), P.t.map((x, i) => x + v.t[i] * k), a + v.a * k);
      for (const g of [.14, -.14, .3, -.3]) { add(mm(P.R, rot(0, g, 0)), P.t, a); if (g * g < .05) { add(mm(rot(g, 0, 0), P.R), P.t, a); add(mm(rot(0, 0, g), P.R), P.t, a); } }
      if (L >= 0) { for (const g of [.25, -.25, .6, -.6]) { add(P.R, P.t, a + g); add(mm(P.R, twist(L, -g)), P.t, a + g); }
        const k = near4(a) * Q; for (const q of [0, 1, 2, 3]) { add(P.R, P.t, k + q * Q); if (q) add(mm(P.R, twist(L, -q * Q)), P.t, k + q * Q); } }
      const s = c.map(p => ({ ...p, e: score(fr, p, K) })).sort((a, b) => a.e - b.e); let b = refine(fr, s[0], K, 1, 4);
      for (const p of s.slice(1, 3)) { const q = refine(fr, p, K, 1, 4); if (q.e < b.e) b = q; }
      // stay with the angle we had unless another is really better: seen from some sides they look alike
      const h = c[0], o = refine(fr, { ...h, e: 0 }, K, 1, 4); if (o.e < b.e + .5 && Math.abs(wrap(b.a - a)) > .7) b = o;
      // a quick tip or slide: look all round where it was before giving up on it
      if (b.e > (G.floor || 6) + 5 && (G.bad || 0) < 6) {
        const w = [], D = [0, .45, -.45, .95, -.95], S = b.e < o.e ? b : o, B = G.good || P;
        for (const dx of D) for (const dy of D) { const t = [B.t[0] + dx, B.t[1] + dy, B.t[2]]; for (const g of [0, .3, -.3, .62, -.62]) for (const x of g ? [0, 1, 2] : [0]) { const r = [0, 0, 0]; r[x] = g; const p = { R: mm(rot(...r), B.R), t, L, a: B.a || 0, free: L >= 0 }; w.push({ ...p, e: score(fr, p, K) }); } }
        w.sort((x, y) => x.e - y.e); for (const p of w.slice(0, 4)) { const q = refine(fr, p, K, 1.5, 4); if (q.e < b.e - .5) b = q; }
      }
      if (b.e < (G.floor || 6) + 5) G.good = { R: b.R, t: b.t, a: b.a };
      return b;
    }
    const face = (P, f) => { const n = mv(P.R, N[f]), c = n.map((x, i) => x * 1.5 + P.t[i]); return -(n[0]*c[0] + n[1]*c[1] + n[2]*c[2]) / Math.hypot(...c); };
    const plain = st => { let n = 0; for (let f = 0; f < 6; f++) for (const [i, j] of PAIRS) if (st[f * 9 + i] === st[f * 9 + j]) n++; return n / 72; };
    const odd = p => G.z && Math.abs(Math.log(p.t[2] / G.z)) > .2; // much bigger or smaller all at once: it has slipped
    G.ok = () => G.P && !odd(G.P) && G.e < G.lim + (G.shown ? 2.5 : 0);
    G.frame = (fr, now, next, want) => {
      fr.refs = G.cols; const K = kn(now), L = want >= 0 && want < 18 ? want / 3 | 0 : undefined; let p = null; G.want = false; G.hit = -1; G.t = (G.t || 0) + 1;
      // a cube with plain sides is easy to mistake for something else, so ask more of the fit
      const loose = 18 - 4 * plain(now); G.lim = G.floor ? Math.max(12, Math.min(loose, G.floor + 9)) : loose;
      if (G.P && G.P.L !== L) G.P = { R: G.P.R, t: G.P.t, L, a: 0 };
      const take = q => { if (!q) return null; const a = q.set ? [0, Q, 2 * Q, -Q][q.set] : 0; if (a && q.want !== want) return null; return refine(fr, { R: q.R, t: q.t, L, a, free: L >= 0 }, K, 1.5, 5); };
      const search = () => { let q = null; if (G.away) { G.want = true; q = take(G.offer); G.offer = null; } else q = take(G.look(fr, now, next, want)); return q; };
      if (G.P) {
        p = track(fr, G.P, K, L); if (L === undefined) p = { R: p.R, t: p.t, e: p.e };
        if (!sane(p)) { G.P = { ...G.P, t: G.P.t.map(x => x * G.z / G.P.t[2]) }; p = { ...G.P, e: score(fr, G.P, K) }; G.vel = null; }
        // learn how well this cube normally fits; if it stays clearly worse, look again without letting go
        G.floor = Math.min((G.floor || 12) * 1.001, Math.max(3, p.e)); G.poor = p.e > G.floor + 2.5 || odd(p) ? (G.poor || 0) + 1 : 0;
        if (G.poor > (p.e > G.lim || odd(p) ? 1 : 12) && (G.away || G.poor % 6 === 2)) { const q = search(); if (q && sane(q) && (q.e < p.e - 1 || odd(p) && !odd(q) && q.e < p.e + 3)) { p = q; G.vel = null; G.poor = 0; } }
        if (p.e > G.lim + 5) { if (++G.bad > 10) { G.P = null; G.vel = null; G.gone = 0; } } else G.bad = 0;
        if (p.e < G.floor + 3) { G.z = G.z ? G.z + (p.t[2] - G.z) * .04 : p.t[2]; G.gone = 0; G.at = spot(fr, p); }
      } else { if (++G.gone > 240) G.z = 0; p = search(); if (p && !sane(p)) p = null; G.tries = (G.tries || 0) + 1; if (p && p.e > G.lim) { // not clean enough to show. Seen twice in the same place, follow it anyway: it often settles
          const c = G.cand; G.cand = p.e < G.lim + 5 ? { ...p, at: G.t } : null;
          if (!G.cand || !c || G.t - c.at > 40 || Math.abs(c.t[0] - p.t[0]) > .8 || Math.abs(c.t[1] - p.t[1]) > .8 || Math.abs(c.t[2] / p.t[2] - 1) > .15 || Math.hypot(...rvec(mm(c.R, tr(p.R)))) > .4) p = null; else p.keep = true; }
        G.bad = 0; if (p) { G.tries = 0; G.want = false; G.back = G.t; } }
      if (!p) { G.e = 99; G.n = 0; G.hold = 0; return G; }
      const v = G.P ? { r: rvec(mm(p.R, tr(G.P.R))), t: p.t.map((x, i) => x - G.P.t[i]), a: wrap((p.a || 0) - (G.P.a || 0)) } : null;
      G.vel = v && Math.hypot(...v.r) < .6 && Math.abs(v.a) < .8 ? v : null;
      if (G.P || p.e < G.lim || p.keep) G.P = { R: p.R, t: p.t, L, a: p.a || 0 }; G.e = p.e; G.shown = G.ok();
      if (!G.P) return G;
      const k = near4(G.P.a), off = Math.abs(G.P.a - k * Q), side = L >= 0 ? (k % 4 + 4) % 4 : 0;
      // the side has come to rest somewhere new: be sure it is not simply the old state seen badly
      if (side && off < .2 && G.e < G.lim) {
        G.hold = G.side === side ? G.hold + 1 : 1; G.side = side; const m = L * 3 + side - 1, sees = G.hold % 3 === 2 && LAYER[L].filter(s => now[s] !== next[m][s] && face(G.P, s / 9 | 0) > .2).length;
        if (sees > (m === want ? 0 : 1) && G.hold >= (m === want ? (sees > 2 ? 5 : 8) : 14) && Math.abs(G.P.t[2] / G.z - 1) < .13) {
          let e0 = 99; for (const s of [G.P.R, mm(G.P.R, twist(L, k * Q))]) e0 = Math.min(e0, refine(fr, { R: s, t: G.P.t }, K, 1.5, 4).e);
          if (e0 > G.e + (G.e > G.floor + 5 ? 2.5 : m === want && sees < 3 ? .75 : 1.2)) { G.hit = m; G.hold = 0; G.P = { R: G.P.R, t: G.P.t, L, a: 0 }; G.n = 0; return G; }
        }
      } else G.hold = 0;
      if (side || off > .2) { G.n = 0; return G; }
      const base = score(fr, p, K); let b = -1, be = base - .4;
      next.forEach((st, i) => { if (i < 18 && (i / 3 | 0) === L) return; const e = score(fr, G.P, kn(st)) + 1.6; if (e < be) { be = e; b = i; } });
      if (b >= 0 && be < 17) { if (b === G.run) G.n++; else { G.run = b; G.n = 1; } if (G.n >= 10) { G.n = 0; settle(fr, now, next, want, p); } } else G.n = 0;
      if (p.e > Math.min(7.5, (G.floor || 9) + 1) && ++G.stale % 8 === 0) settle(fr, now, next, want, p);
      if (b < 0 && base < 14) { const o = []; score(fr, p, K, o); for (const x of o) if (x.near < 14 && x.dev < 8 && x.s % 9 !== 4) { const c = G.cols[now[x.s]]; for (let i = 0; i < 3; i++) c[i] += (x.c[i] - c[i]) * .01; } }
      return G;
    };
    return G;
  }
  return { even, cfg, fcfg, twist, part, turn: n => turn = n, guide, scanner, N, A, B, at, lab, d3, REF0, mm, mv, rot, tr, rvec, SPINS, score, refine, regions, quick, QUICK, KIND, detect, find, spot, follow, project };
})();
