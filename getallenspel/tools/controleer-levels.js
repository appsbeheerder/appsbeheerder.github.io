#!/usr/bin/env node
// Onafhankelijke controle van de 400 levels in ../index.html. Gebruikt andere code dan de generator:
// een gewone zoekopdracht in de spelregels (twee getallen kiezen, + - × ÷, delen alleen als het precies uitkomt).
// Gebruik:  node getallenspel/tools/controleer-levels.js
// Controleert per level: 6 getallen (1-9), doel in het bereik van de reeks, opgeslagen oplossing is geldig en heeft
// precies het aantal bewerkingen van het niveau, en er is GEEN kortere route (geen "shortcut").
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const data = JSON.parse(html.match(/\/\*LEVELS-START\*\/var LEVELDATA=([\s\S]*?);\/\*LEVELS-END\*\//)[1]);
const SUB_WEIGHT = 2.5, K = [2, 3, 4, 5], LV = 100, SUBS = [[1, 999], [1000, 9999], [10000, 99999]];
const maxSub = k => { let m = 0; for (let i = 0; i < 3; i++) if (Math.pow(9, k + 1) >= SUBS[i][0]) m = i; return m; };
const subFor = (k, n) => { const m = maxSub(k) + 1; return Math.min(m - 1, Math.floor((n - 1) * m / LV)); };
const moves = (a, b) => { const r = [a + b, a - b, b - a, a * b]; if (b !== 0 && a % b === 0) r.push(a / b); if (a !== 0 && b % a === 0) r.push(b / a); return r; };
function reach(nums, target, maxD) {            // kan het doel binnen maxD bewerkingen op enig moment bereikt worden?
  const seen = new Map();
  function dfs(arr, d) {
    if (arr.includes(target)) return true;
    if (d === 0 || arr.length < 2) return false;
    const key = arr.slice().sort((x, y) => x - y).join(',');
    if ((seen.get(key) || -1) >= d) return false; seen.set(key, d);
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const rest = arr.filter((_, q) => q !== i && q !== j);
      for (const r of moves(arr[i], arr[j])) if (dfs(rest.concat(r), d - 1)) return true;
    }
    return false;
  }
  return dfs(nums, maxD);
}
function replay(nums, steps, target) {          // speel de oplossing na met de spelregels
  let arr = nums.slice();
  for (const st of steps) {
    const [lhs, res] = st.split('=');
    const m = lhs.match(/^(-?\d+)([+−×÷])(-?\d+)$/); if (!m) return false;
    const a = +m[1], b = +m[3], r = +res, op = m[2];
    const ia = arr.indexOf(a); if (ia < 0) return false;
    const rest = arr.filter((_, q) => q !== ia), ib = rest.indexOf(b); if (ib < 0) return false;
    const v = { '+': a + b, '−': a - b, '×': a * b, '÷': (b !== 0 && a % b === 0) ? a / b : NaN }[op];
    if (v !== r) return false; arr = rest.filter((_, q) => q !== ib).concat(v);
  }
  return arr.includes(target);
}
let bad = 0, shortcuts = 0, dup = 0; const seenKeys = new Set();
const fail = msg => { bad++; console.log('FOUT:', msg); };
if (data.length !== 4) throw new Error('verwacht 4 niveaus');
data.forEach((lvls, ni) => {
  const k = K[ni];
  if (lvls.length !== LV) fail(`niveau ${ni}: ${lvls.length} levels`);
  lvls.forEach(([ns, target, steps, expr, w, cmin], i) => {
    const n = i + 1, nums = ns.split('').map(Number), st = steps.split(';'), R = SUBS[subFor(k, n)], id = `niveau ${ni} level ${n}`;
    if (nums.length !== 6 || nums.some(x => x < 1 || x > 9)) fail(id + ' getallen');
    if (target < R[0] || target > R[1]) fail(id + ' bereik');
    if (nums.includes(target)) fail(id + ' doel is al een getal');
    if (st.length !== k) fail(id + ' aantal stappen');
    if (!replay(nums, st, target)) fail(id + ' oplossing ongeldig');
    if (reach(nums, target, k - 1)) { shortcuts++; fail(id + ' SHORTCUT: kortere route bestaat'); }
    const key = ni + ':' + nums.slice().sort().join('') + ':' + target; if (seenKeys.has(key)) dup++; seenKeys.add(key);
  });
});
console.log(`gecontroleerd: ${data.reduce((s, l) => s + l.length, 0)} levels | fouten: ${bad} | shortcuts: ${shortcuts} | dubbele puzzels: ${dup}`);
// Moeilijkheidsverloop (D = 3*cmin - ln W + 2.5*reeks, uit de data zelf): rangcorrelatie met het levelnummer
// en het aantal keer dat een level makkelijker is dan het vorige (zou 0 moeten zijn)
function spearman(x, y) {
  const rank = a => { const idx = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]), r = new Array(a.length); let i = 0;
    while (i < idx.length) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let q = i; q <= j; q++) r[idx[q][1]] = (i + j) / 2; i = j + 1; } return r; };
  const rx = rank(x), ry = rank(y), n = x.length, mx = rx.reduce((a, b) => a + b) / n, my = ry.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (rx[i] - mx) * (ry[i] - my); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}
data.forEach((lvls, ni) => {
  const ns = lvls.map((_, i) => i + 1), D = lvls.map((l, i) => 3 * l[5] - Math.log(l[4]) + SUB_WEIGHT * subFor(K[ni], i + 1));
  const g = [0, 1, 2].filter(s => ns.some(n => subFor(K[ni], n) === s)).map(s => {
    const sel = ns.filter(n => subFor(K[ni], n) === s); return `reeks ${s + 1}: ρ=${spearman(sel, sel.map(n => D[n - 1])).toFixed(2)}`; });
  const pick = [1, 25, 50, 75, 100].map(n => `L${n}: W=${lvls[n - 1][4]} cmin=${lvls[n - 1][5]}`).join(' | ');
  console.log(`niveau ${ni + 1} (${K[ni]} bew.): ρ(level,D)=${spearman(ns, D).toFixed(2)}; ${g.join(', ')}\n   ${pick}`);
});
process.exit(bad ? 1 : 0);
