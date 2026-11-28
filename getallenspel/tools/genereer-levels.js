#!/usr/bin/env node
// Genereert de 4 x 100 vaste levels van het Getallenspel en zet ze in ../index.html (tussen de LEVELS-markeringen).
// Gebruik:  node getallenspel/tools/genereer-levels.js
//
// Per niveau (2, 3, 4 of 5 bewerkingen) en per reeks (bereik van het doel) wordt een grote pool puzzels gemaakt.
// Elke puzzel in de pool voldoet aan:
//   - 6 getallen van 1 t/m 9, doel binnen het bereik van de reeks, doel is zelf geen van de 6 getallen;
//   - de kortste oplossing heeft PRECIES het aantal bewerkingen van het niveau (geen kortere route, met welke
//     deelverzameling van de getallen dan ook), en de opgeslagen oplossing is een geldige route.
// Moeilijkheid D (hoger = moeilijker) combineert twee metingen:
//   W    = het aantal verschillende manieren (bewerkingsbomen) waarop het doel met precies dat aantal bewerkingen
//          bereikt kan worden. Weinig manieren = moeilijk.
//   cmin = het minste "lastige werk" dat nodig is: elke aftrekking telt 1, elke deling 2, plus en keer tellen 0.
//          Kan het doel met alleen plus en keer, dan is het makkelijker dan wanneer delen nodig is.
//   sub  = de reeks (bereik van het doel): een groter bereik werkt als extra moeilijkheid (SUB_WEIGHT per reeks).
//   D = 3 * cmin - ln(W) + SUB_WEIGHT * reeks. Per niveau loopt de gewenste D lineair op van het makkelijkste
// (level 1) naar het moeilijkste (level 100) wat de pools bieden. Elk level krijgt, uit de pool van zijn eigen
// reeks, de nog niet gebruikte puzzel die het dichtst bij die gewenste D ligt, en nooit een lagere D dan het
// vorige level. Level 1 is dus het makkelijkst en level 100 het moeilijkst van dat niveau.
// Alles is deterministisch (vaste seeds), dus opnieuw draaien geeft dezelfde levels.
const fs = require('fs'), path = require('path');
const N = 6, OPS = ['+', '−', '×', '÷'], OPS_PER_NIVEAU = [2, 3, 4, 5], LV = 100;
const SUBS = [{ lo: 1, hi: 999 }, { lo: 1000, hi: 9999 }, { lo: 10000, hi: 99999 }];
const maxSub = k => { let m = 0; for (let i = 0; i < SUBS.length; i++) if (Math.pow(9, k + 1) >= SUBS[i].lo) m = i; return m; };
const subForLevel = (k, n) => { const m = maxSub(k) + 1; return Math.min(m - 1, Math.floor((n - 1) * m / LV)); };
const SUB_WEIGHT = 2.5;
const POOL_FACTOR = +process.env.POOL_FACTOR || 6;

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function apply(a, op, b) {
  switch (op) { case 0: return a + b; case 1: return a - b; case 2: return a * b; default: return (b !== 0 && a % b === 0) ? a / b : null; }
}
const pop = m => { let c = 0; while (m) { c += m & 1; m >>= 1; } return c; };
const add = (map, k, w) => map.set(k, (map.get(k) || 0) + w);

// Voor elke deelverzameling van de getallen (tot popcount maxPop): welke waarden zijn te maken en op hoeveel manieren.
function buildMaps(nums, maxPop) {
  const S = new Array(1 << N).fill(null);
  for (let i = 0; i < N; i++) S[1 << i] = new Map([[nums[i], 1]]);
  for (let p = 2; p <= maxPop; p++) for (let m = 1; m < (1 << N); m++) {
    if (pop(m) !== p) continue;
    const map = new Map();
    for (let sub = (m - 1) & m; sub > 0; sub = (sub - 1) & m) {
      const other = m ^ sub; if (sub < other) continue;
      for (const [a, ca] of S[sub]) for (const [b, cb] of S[other]) {
        const w = ca * cb;
        add(map, a + b, w); add(map, a - b, w); add(map, b - a, w); add(map, a * b, w);
        if (b !== 0 && a % b === 0) add(map, a / b, w);
        if (a !== 0 && b % a === 0) add(map, b / a, w);
      }
    }
    S[m] = map;
  }
  return S;
}
// Zelfde indeling, maar met het minste "lastige werk" (aftrekken 1, delen 2, plus/keer 0) per waarde.
function buildCostMaps(nums, maxPop) {
  const S = new Array(1 << N).fill(null);
  const put = (map, k, c) => { const o = map.get(k); if (o === undefined || c < o) map.set(k, c); };
  for (let i = 0; i < N; i++) S[1 << i] = new Map([[nums[i], 0]]);
  for (let p = 2; p <= maxPop; p++) for (let m = 1; m < (1 << N); m++) {
    if (pop(m) !== p) continue;
    const map = new Map();
    for (let sub = (m - 1) & m; sub > 0; sub = (sub - 1) & m) {
      const other = m ^ sub; if (sub < other) continue;
      for (const [a, ca] of S[sub]) for (const [b, cb] of S[other]) {
        const w = ca + cb;
        put(map, a + b, w); put(map, a * b, w); put(map, a - b, w + 1); put(map, b - a, w + 1);
        if (b !== 0 && a % b === 0) put(map, a / b, w + 2);
        if (a !== 0 && b % a === 0) put(map, b / a, w + 2);
      }
    }
    S[m] = map;
  }
  return S;
}
// Minste "lastige werk" om T te maken met precies k bewerkingen.
function minCost(S, k, T) {
  let best = Infinity;
  for (let m = 1; m < (1 << N); m++) {
    if (pop(m) !== k + 1) continue;
    for (let sub = (m - 1) & m; sub > 0; sub = (sub - 1) & m) {
      const other = m ^ sub; if (sub < other) continue;
      const B = S[other];
      for (const [a, ca] of S[sub]) {
        let c;
        if ((c = B.get(T - a)) !== undefined) best = Math.min(best, ca + c);
        if ((c = B.get(a - T)) !== undefined) best = Math.min(best, ca + c + 1);
        if ((c = B.get(T + a)) !== undefined) best = Math.min(best, ca + c + 1);
        if (a !== 0 && T % a === 0 && (c = B.get(T / a)) !== undefined) best = Math.min(best, ca + c);
        if (a !== 0 && a % T === 0 && (c = B.get(a / T)) !== undefined) best = Math.min(best, ca + c + 2);
        if (a !== 0 && (c = B.get(T * a)) !== undefined) best = Math.min(best, ca + c + 2);
      }
    }
  }
  return best;
}
// Is het doel met minder dan k bewerkingen te halen (deelverzamelingen tot k getallen)?
function hasShortcut(S, k, T) {
  for (let m = 1; m < (1 << N); m++) if (pop(m) <= k && S[m].has(T)) return true;
  return false;
}
// Aantal manieren om T te maken met precies k bewerkingen (deelverzamelingen van k+1 getallen).
function ways(S, k, T) {
  let total = 0;
  for (let m = 1; m < (1 << N); m++) {
    if (pop(m) !== k + 1) continue;
    for (let sub = (m - 1) & m; sub > 0; sub = (sub - 1) & m) {
      const other = m ^ sub; if (sub < other) continue;
      const B = S[other];
      for (const [a, ca] of S[sub]) {
        let c;
        if ((c = B.get(T - a))) total += ca * c;                       // a + b = T
        if ((c = B.get(a - T))) total += ca * c;                       // a - b = T
        if ((c = B.get(T + a))) total += ca * c;                       // b - a = T
        if (a !== 0 && T % a === 0 && (c = B.get(T / a))) total += ca * c;   // a × b = T
        if (a !== 0 && a % T === 0 && (c = B.get(a / T))) total += ca * c;   // a ÷ b = T  (b = a / T)
        if (a !== 0 && (c = B.get(T * a))) total += ca * c;            // b ÷ a = T  (b = T × a)
      }
    }
  }
  return total;
}

// Maakt één kandidaat via een willekeurige route met k bewerkingen (zoals een speler het zou doen).
function candidate(k, sub, rng) {
  const R = SUBS[sub], high = sub > 0, rnd = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const nums = []; for (let i = 0; i < N; i++) nums.push(rnd(1, 9));
  const order = nums.map((_, q) => q);
  if (high && rng() < .8) order.sort((x, y) => nums[y] - nums[x] || x - y);
  else for (let q = order.length - 1; q > 0; q--) { const z = Math.floor(rng() * (q + 1)); [order[q], order[z]] = [order[z], order[q]]; }
  let pool = order.slice(0, k + 1).map(q => ({ v: nums[q], e: String(nums[q]), st: [] }));
  for (let step = 0; step < k; step++) {
    let done = false;
    for (let t = 0; t < 30 && !done; t++) {
      const i1 = rnd(0, pool.length - 1); let i2; do { i2 = rnd(0, pool.length - 1); } while (i2 === i1);
      const o = (high && rng() < .7) ? 2 : rnd(0, 3), r = apply(pool[i1].v, o, pool[i2].v);
      if (r === null) continue;
      const e = '(' + pool[i1].e + ' ' + OPS[o] + ' ' + pool[i2].e + ')';
      const st = pool[i1].st.concat(pool[i2].st, [pool[i1].v + ' ' + OPS[o] + ' ' + pool[i2].v + ' = ' + r]);
      pool = pool.filter((_, q) => q !== i1 && q !== i2); pool.push({ v: r, e, st }); done = true;
    }
    if (!done) return null;
  }
  const last = pool[0];
  if (last.v < R.lo || last.v > R.hi || nums.includes(last.v)) return null;
  return { nums, target: last.v, steps: last.st, expr: last.e.replace(/^\((.*)\)$/, '$1') + ' = ' + last.v };
}

function makePool(ni, sub, count) {
  const k = OPS_PER_NIVEAU[ni], rng = mulberry32((ni + 1) * 1000003 + sub * 7919 + 99);
  const want = Math.max(POOL_FACTOR * count, 120), seen = new Set(), pool = [];
  for (let tries = 0; pool.length < want && tries < 400000; tries++) {
    const c = candidate(k, sub, rng); if (!c) continue;
    const key = c.nums.slice().sort().join('') + ':' + c.target;
    if (seen.has(key)) continue;
    const S = buildMaps(c.nums, k);
    if (hasShortcut(S, k, c.target)) continue;       // er is een kortere route: niet geschikt voor dit niveau
    c.w = ways(S, k, c.target);
    if (c.w < 1) continue;                            // moet minstens de opgeslagen oplossing zijn
    c.cmin = minCost(buildCostMaps(c.nums, k), k, c.target);
    if (!isFinite(c.cmin)) continue;
    c.d = 3 * c.cmin - Math.log(c.w) + SUB_WEIGHT * sub;
    seen.add(key); pool.push(c);
  }
  if (pool.length < count) throw new Error(`pool te klein voor niveau ${ni} reeks ${sub}: ${pool.length}/${count}`);
  // makkelijk (lage D) -> moeilijk (hoge D); bij gelijke D: kleinste doel eerst, daarna op getallen
  pool.sort((a, b) => a.d - b.d || a.target - b.target || a.nums.join('').localeCompare(b.nums.join('')));
  return pool;
}

const out = [];
for (let ni = 0; ni < 4; ni++) {
  const k = OPS_PER_NIVEAU[ni], groups = [];
  for (let sub = 0; sub <= maxSub(k); sub++) {
    let count = 0; for (let n = 1; n <= LV; n++) if (subForLevel(k, n) === sub) count++;
    const t0 = Date.now(), pool = makePool(ni, sub, count);
    console.error(`niveau ${ni} (${k} bew.) reeks ${sub}: pool ${pool.length} puzzels voor ${count} levels (${Math.round((Date.now() - t0) / 1000)}s)`);
    groups.push({ sub, pool, used: new Set() });
  }
  // Gewenste D loopt lineair van "laag" (level 1) naar "hoog" (level 100). Laag en hoog zijn de 2e en 98e percentiel van
  // de eerste respectievelijk laatste pool, zodat enkele uitschieters de schaal niet bepalen.
  const q = (pool, f) => pool[Math.round(f * (pool.length - 1))].d;
  const dLo = q(groups[0].pool, 0.02), dHi = q(groups[groups.length - 1].pool, 0.98);
  const levels = new Array(LV), dl = new Array(LV);
  for (const G of groups) {
    const nrs = []; for (let n = 1; n <= LV; n++) if (subForLevel(k, n) === G.sub) nrs.push(n);
    const chosen = [];
    for (const n of nrs) {
      const T = dLo + (dHi - dLo) * (n - 1) / (LV - 1);
      let best = -1, bestDist = Infinity;
      for (let i = 0; i < G.pool.length; i++) {
        if (G.used.has(i)) continue;
        const dist = Math.abs(G.pool[i].d - T); if (dist < bestDist - 1e-12) { best = i; bestDist = dist; }
      }
      if (best < 0) throw new Error(`geen puzzel meer voor niveau ${ni} level ${n}`);
      G.used.add(best); chosen.push(G.pool[best]);
    }
    chosen.sort((a, b) => a.d - b.d);                   // binnen een reeks oplopend in moeilijkheid
    nrs.forEach((n, i) => { const c = chosen[i]; dl[n - 1] = c.d;
      levels[n - 1] = [c.nums.join(''), c.target, c.steps.map(s => s.replace(/ /g, '')).join(';'), c.expr, c.w, c.cmin]; });
  }
  let regress = 0; for (let n = 1; n < LV; n++) if (dl[n] < dl[n - 1] - 1e-9) regress++;
  console.error(`niveau ${ni}: D loopt van ${dl[0].toFixed(1)} (level 1) naar ${dl[LV - 1].toFixed(1)} (level 100); levels die makkelijker zijn dan het vorige: ${regress}`);
  out.push(levels);
}
const file = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(file, 'utf8');
const a = html.indexOf('/*LEVELS-START*/'), b = html.indexOf('/*LEVELS-END*/');
if (a < 0 || b < 0) throw new Error('markeringen niet gevonden in index.html');
const data = '/*LEVELS-START*/var LEVELDATA=' + JSON.stringify(out) + ';';
fs.writeFileSync(file, html.slice(0, a) + data + html.slice(b));
console.error('klaar: ' + out.reduce((s, l) => s + l.length, 0) + ' levels in index.html');
