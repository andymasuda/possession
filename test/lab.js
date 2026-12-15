// The lab: run a matrix of experiments on the sim bot and compare each cell with the first, run for run.
// Usage: node test/lab.js <matrix.json> [outdir]      node test/lab.js report <matrix.json> [outdir]
//   matrix.json: { "runs": 200, "seeds": "a", "base": { "STARTFLOOR": "12" },
//                  "cells": [ { "id": "base", "env": {} }, { "id": "king24", "env": { "NECRO_knightHp": "24" } } ] }
//   Every cell plays the same seeds (so cells are compared run by run), with `base` and its own `env` as the
//   environment of test/sim.js (BOT=, BAL_*, NECRO_*, KING_*, WATCH_*, GRAB_*, BODY_*, LV_*, PERKS=, NATURE=, tier...).
//   "tier": 3 in a cell (or at the top) plays that Grave. The first cell is the baseline.
// Work is split into 50-run jobs at idle priority and saved as it finishes (results.jsonl in outdir, default next
// to the matrix): run the same command again to go on after a stop; a file named STOP in outdir ends it cleanly.
// Results are reused only while the sim and bot files are unchanged.
// At most LAB_JOBS (default 10) sim jobs run at once ACROSS every lab on this machine: each job holds a slot, a
// directory in LAB_SLOTS (default <tmp>/possession-lab-slots).
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');

const args = process.argv.slice(2);
const reporting = args[0] === 'report' && !!args.shift();
if (!args[0]) { console.log('usage: node test/lab.js [report] <matrix.json> [outdir]'); process.exit(1); }
const M = JSON.parse(fs.readFileSync(args[0], 'utf8'));
const OUT = args[1] || path.join(path.dirname(args[0]), path.basename(args[0], '.json') + '-out');
const CHUNK = M.chunk || 50, RUNS = M.runs || 200, SEEDS = M.seeds || 'lab';
const JOBS = parseInt(process.env.LAB_JOBS || '10', 10);
const SLOTS = process.env.LAB_SLOTS || path.join(os.tmpdir(), 'possession-lab-slots');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(SLOTS, { recursive: true });
const FILE = path.join(OUT, 'results.jsonl');

let simHash = null;
function hashSim() {
  if (simHash) return simHash;
  const h = crypto.createHash('md5');
  const walk = (d) => { for (const f of fs.readdirSync(d).sort()) { const q = path.join(d, f); if (fs.statSync(q).isDirectory()) walk(q); else if (f.endsWith('.js')) h.update(fs.readFileSync(q)); } };
  for (const f of ['rng', 'vec', 'balance', 'arena', 'physics', 'game', 'ai', 'run', 'autopsy', 'meta']) h.update(fs.readFileSync(path.join(ROOT, 'src', f + '.js')));
  walk(path.join(ROOT, 'src', 'data'));
  for (const f of ['bot', 'policy', 'sim']) h.update(fs.readFileSync(path.join(ROOT, 'test', f + '.js')));
  return (simHash = h.digest('hex').slice(0, 10));
}
const envOf = (c) => Object.assign({}, M.base || {}, c.env || {});
const tierOf = (c) => String(c.tier !== undefined ? c.tier : M.tier || 0);
const keyOf = (c, k) => JSON.stringify([hashSim(), Object.entries(envOf(c)).sort(), tierOf(c), SEEDS, k, CHUNK]);
const done = new Map();
if (fs.existsSync(FILE)) for (const line of fs.readFileSync(FILE, 'utf8').split('\n')) if (line) { try { const r = JSON.parse(line); done.set(r.key, r); } catch (err) { /* a half-written last line */ } }

// ---- the shared job slots
function alive(pid) { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } }
function takeSlot() {
  for (let i = 0; i < JOBS; i++) {
    const d = path.join(SLOTS, 'slot-' + i);
    try { fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'pid'), String(process.pid)); return d; }
    catch (err) {
      // a slot whose lab has died is free again
      try { const pid = parseInt(fs.readFileSync(path.join(d, 'pid'), 'utf8'), 10); if (!alive(pid)) { fs.rmSync(d, { recursive: true, force: true }); i--; } }
      catch (e2) { try { if (Date.now() - fs.statSync(d).mtimeMs > 5000) fs.rmSync(d, { recursive: true, force: true }); } catch (e3) { /* gone already */ } }
    }
  }
  return null;
}
const held = new Set();
function freeSlot(d) { held.delete(d); try { fs.rmSync(d, { recursive: true, force: true }); } catch (err) { /* gone */ } }
process.on('exit', () => { for (const d of held) try { fs.rmSync(d, { recursive: true, force: true }); } catch (err) { /* gone */ } });
process.on('SIGINT', () => process.exit(130));

function go() {
  const todo = [];
  for (let k = 0; k * CHUNK < RUNS; k++) for (const c of M.cells) if (!done.has(keyOf(c, k))) todo.push({ c, k });
  const total = todo.length, t0 = Date.now();
  let fin = 0, live = 0, failed = 0, stopping = false;
  console.log(`${path.basename(args[0])}: ${M.cells.length} cells x ${RUNS} runs, ${total * CHUNK} runs left`);
  const finish = () => { console.log(`${stopping ? 'stopped' : 'done'}: ${fin} of ${total} jobs, ${failed} failed, ${((Date.now() - t0) / 60000).toFixed(1)} min`); report(); process.exitCode = failed ? 1 : 0; };
  const pump = () => {
    if (fs.existsSync(path.join(OUT, 'STOP'))) stopping = true;
    if (stopping || !todo.length) { if (!live) finish(); return; }
    const slot = takeSlot();
    if (!slot) { setTimeout(pump, 120 + Math.random() * 160); return; }
    held.add(slot);
    const { c, k } = todo.shift();
    live++;
    const env = Object.assign({}, process.env, { NODETERM: '1', SUMMARY: '1', SEEDBASE: SEEDS + 'c' + k }, envOf(c));
    const child = spawn(process.execPath, ['test/sim.js', String(Math.min(CHUNK, RUNS - k * CHUNK)), tierOf(c)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch (err) { /* already over */ }
    let out = '', errs = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { errs += d; });
    child.on('close', () => {
      live--; fin++; freeSlot(slot);
      const m = /^SUMMARY (.*)$/m.exec(out);
      if (m) { const r = Object.assign({ key: keyOf(c, k), id: c.id, k }, JSON.parse(m[1])); done.set(r.key, r); fs.appendFileSync(FILE, JSON.stringify(r) + '\n'); }
      else { failed++; console.log('FAILED', c.id, k, (errs || out).split('\n').slice(0, 4).join(' | ')); if (failed > 5) stopping = true; }
      setTimeout(pump, 300 + Math.random() * 900); // let a lab that holds no slot take this one first
    });
    if (todo.length) setImmediate(pump);
  };
  if (!total) finish(); else pump();
}

// ---- the report
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');
function wilson(k, n) { // a 95% interval for k of n, in points
  if (!n) return '';
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return `${(100 * Math.max(0, c - h)).toFixed(0)}-${(100 * Math.min(1, c + h)).toFixed(0)}`;
}
function sumInto(a, b) { for (const k in b) { if (typeof b[k] === 'number') a[k] = (a[k] || 0) + b[k]; else if (Array.isArray(b[k])) a[k] = (a[k] || []).concat(b[k]); else if (b[k] && typeof b[k] === 'object') a[k] = sumInto(a[k] || {}, b[k]); } return a; }
function cellData(c) {
  const agg = {}, deep = [];
  let n = 0;
  for (let k = 0; k * CHUNK < RUNS; k++) { const r = done.get(keyOf(c, k)); if (!r) { deep.push(null); continue; } n++; sumInto(agg, { runs: r.runs, wins: r.wins, bad: r.bad, deaths: r.deaths, reach: r.reach, causes: r.causes, necro: r.necro, realMin: r.realMin, essLeft: r.essLeft, bossT: r.bossT, floorCauses: r.floorCauses, offered: r.offered, taken: r.taken, perkWins: r.perkWins, perkRuns: r.perkRuns }); deep.push(r.deep); }
  return { agg, deep, chunks: n };
}
const med = (a) => { if (!a || !a.length) return '-'; const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)].toFixed(0); };
function report() {
  const L = (M.base && M.base.BAL_actLen ? parseInt(M.base.BAL_actLen, 10) : 4), bossF = [L, 2 * L, 3 * L];
  console.log(`\n${path.basename(args[0])}  (sim ${hashSim()}; ± and ranges are 95%)`);
  console.log('cell'.padEnd(22) + 'runs'.padStart(6) + '  wins'.padEnd(18) + 'depth'.padStart(6) + '  vs base (depth)   ' + bossF.map((f) => ('boss f' + f + ' died').padEnd(20)).join('') + 'boss s (med)   bad');
  const base = cellData(M.cells[0]);
  const out = {};
  for (const c of M.cells) {
    const { agg, deep } = c === M.cells[0] ? base : cellData(c);
    if (!agg.runs) { console.log(c.id.padEnd(22) + '  (no results yet)'); continue; }
    const flat = [].concat(...deep.filter(Boolean)), avg = flat.reduce((a, b) => a + b, 0) / flat.length;
    // paired with the baseline, run for run
    let dn = 0, ds = 0, dq = 0;
    deep.forEach((d, k) => { const b = base.deep[k]; if (!d || !b) return; for (let i = 0; i < Math.min(d.length, b.length); i++) { const x = d[i] - b[i]; dn++; ds += x; dq += x * x; } });
    const dm = dn ? ds / dn : 0, dse = dn > 1 ? Math.sqrt(Math.max(0, dq / dn - dm * dm) / dn) : 0;
    const bosses = bossF.map((f) => { const d = (agg.deaths || {})[f] || 0, r = (agg.reach || {})[f] || 0; return (r ? `${d}/${r} ${pct(d, r)} (${wilson(d, r)})` : '-').padEnd(20); }).join('');
    const bt = agg.bossT ? [1, 2, 3].map((a) => med(agg.bossT[a])).join('/') : '-';
    console.log(c.id.padEnd(22) + String(agg.runs).padStart(6) + ('  ' + pct(agg.wins, agg.runs) + ' (' + wilson(agg.wins, agg.runs) + ')').padEnd(18) + avg.toFixed(2).padStart(6) + '  ' + (c === M.cells[0] ? 'baseline' : `${dm >= 0 ? '+' : ''}${dm.toFixed(2)} ±${(1.96 * dse).toFixed(2)}`).padEnd(18) + bosses + bt.padEnd(15) + (agg.bad || 0));
    out[c.id] = agg;
  }
  // the Necromancer's fight, phase by phase (deaths in each phase / fights reaching it)
  const anyN = M.cells.some((c) => out[c.id] && out[c.id].necro);
  if (anyN) {
    console.log('\nNecromancer: died in phase / reached it        1 procession      2 steed           3 King            4 last breath     phase s (med) 1/2/3/4');
    for (const c of M.cells) {
      const N = out[c.id] && out[c.id].necro; if (!N) continue;
      let reach = N.fights || 0; const cols = [];
      for (let ph = 1; ph <= 4; ph++) { const d = (N.died || {})[ph] || 0; cols.push(`${d}/${reach} ${pct(d, reach)}`.padEnd(18)); reach -= d; }
      console.log(c.id.padEnd(22) + ' '.repeat(25) + cols.join('') + [1, 2, 3, 4].map((ph) => med((N.len || {})[ph])).join('/'));
    }
  }
  console.log('\ntop causes of death (share of deaths):');
  for (const c of M.cells) {
    const a = out[c.id]; if (!a || !a.causes) continue;
    const tot = Object.values(a.causes).reduce((x, y) => x + y, 0);
    console.log('  ' + c.id.padEnd(20) + Object.entries(a.causes).sort((x, y) => y[1] - x[1]).slice(0, 7).map(([k, v]) => `${k} ${pct(v, tot)}`).join('  ') + `   | run ${(a.realMin / a.runs).toFixed(1)} min, essence unspent ${(a.essLeft / a.runs).toFixed(1)}`);
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(out));
  console.log(`\n(full numbers per cell: ${path.join(OUT, 'report.json')}: deaths and reach by floor, causes by floor, perks offered/taken, perkRuns/perkWins)`);
}

if (reporting) report(); else go();
