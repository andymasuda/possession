// The bot testing behind the perk levels in src/data/perks.js: how much deeper does the bot get with each level?
// Usage: node test/sweep.js <stage> <outdir> [jobs=6] [runs]     node test/sweep.js report <stage> <outdir>
//   mix    every run starts with 4 to 8 of the levelled perks, each at a random level (the number has to vary, or a
//          perk's worth can't be told from the baseline). A least-squares fit then reads off
//          what each perk and each level is worth, so one run tells us about several perks at once.
//   whole  normal runs, against the game in $BEFORE (a copy of the repo from before a change, with the same MEASURE)
// Half the runs are the usual bot, half one that reacts more slowly (closer to a person). Work is split into 50-run
// jobs at idle priority and saved as it finishes: run the same command again to go on after a stop. A file named STOP
// in <outdir> ends it cleanly. Results are only reused while the sim and bot files are unchanged.
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');

const args = process.argv.slice(2);
const reporting = args[0] === 'report' && !!args.shift();
const stage = args[0], OUT = args[1], JOBS = parseInt(args[2] || '6', 10);
const CHUNK = 50, WIN = 13; // (a win counts as floor 13)
const BOTS = { standard: { BOTSTILL: '1' }, clumsy: { BOTSTILL: '1', REACT: '0.4' } };
// level I, then two candidates above it
const VALUES = {
  quick: [0.6, 0.4, 0.25], reach: [1.2, 1.3, 1.4], lightstep: [1.15, 1.22, 1.3], concussion: [1, 1.5, 2], masque: [2, 3, 4],
  ricochet: [2, 3, 4], lingering: [2, 3, 4], ecto: [1.25, 1.4, 1.55], afterimage: [2, 3, 4], cleave: [1.4, 1.7, 2],
  payload: [1.3, 1.5, 1.7], provoke: [3, 5, 7], haunt: [2, 3, 4], entrance: [1, 2, 3], pyre: [1, 2, 3], executioner: [1, 2, 3],
  bulwark: [1, 2, 3], robber: [1, 2, 3], spite: [2, 3, 4],
};
const STAGES = {
  // (no ossuaries here: a level raised mid-run would blur the ones handed out)
  mix: { runs: 2000, seeds: 'mix', cells: [{ id: 'mix', env: { MIX: '4-8', MIXVALUES: JSON.stringify(VALUES), BAL_roomWeights: '{"combat":45,"elite":20,"shrine":15,"pact":10,"ossuary":0}' } }] },
  whole: { runs: 250, seeds: 'w', cells: [{ id: 'before', env: {}, root: process.env.BEFORE }, { id: 'after', env: {} }] },
};
const S = STAGES[stage];
if (!S || !OUT) { console.log('usage: node test/sweep.js [report] mix|whole <outdir> [jobs] [runs per bot]'); process.exit(1); }
if (args[3]) S.runs = parseInt(args[3], 10);
if (S.cells.some((c) => 'root' in c && !c.root)) { console.log('set BEFORE=<a copy of the repo from before the change>'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
const FILE = path.join(OUT, 'results.jsonl');

const hashes = {};
function simHash(root) {
  if (hashes[root]) return hashes[root];
  const h = crypto.createHash('md5');
  for (const f of ['rng', 'vec', 'balance', 'arena', 'physics', 'game', 'ai', 'run', 'autopsy', 'meta', 'data/bodies', 'data/perks', 'data/natures', 'data/bosses', 'data/necromancer']) h.update(fs.readFileSync(path.join(root, 'src', f + '.js')));
  for (const f of ['bot', 'policy', 'sim']) h.update(fs.readFileSync(path.join(root, 'test', f + '.js')));
  return (hashes[root] = h.digest('hex').slice(0, 10));
}
const keyOf = (c, bot, from) => JSON.stringify([simHash(c.root || ROOT), bot, Object.entries(c.env).sort(), S.seeds, from]);
const done = new Map();
if (fs.existsSync(FILE)) for (const line of fs.readFileSync(FILE, 'utf8').split('\n')) if (line) { try { const r = JSON.parse(line); done.set(r.key, r); } catch (err) { /* a half-written last line */ } }

function go() {
  const todo = [];
  for (let from = 0; from < S.runs; from += CHUNK) for (const c of S.cells) for (const bot in BOTS) if (!done.has(keyOf(c, bot, from))) todo.push({ c, bot, from });
  const total = todo.length, t0 = Date.now();
  let fin = 0, live = 0, stopping = false, failed = 0;
  console.log(`${stage}: ${total * CHUNK} runs left`);
  const next = () => {
    if (fs.existsSync(path.join(OUT, 'STOP'))) stopping = true;
    if (stopping || !todo.length) {
      if (!live) { console.log(`${stopping ? 'stopped' : 'done'}: ${fin} of ${total} jobs, ${failed} failed, ${((Date.now() - t0) / 60000).toFixed(1)} min`); process.exitCode = failed ? 1 : 0; }
      return;
    }
    const { c, bot, from } = todo.shift();
    live++;
    const env = Object.assign({}, process.env, { NODETERM: '1', SEEDBASE: S.seeds, MEASURE: from + ':' + CHUNK }, BOTS[bot], c.env);
    const child = spawn(process.execPath, ['test/sim.js'], { cwd: c.root || ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch (err) { /* already over */ }
    let out = '', errs = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { errs += d; });
    child.on('close', (code) => {
      live--; fin++;
      const m = /^MEASURE (.*)$/m.exec(out);
      if (code === 0 && m) fs.appendFileSync(FILE, JSON.stringify(Object.assign({ key: keyOf(c, bot, from), id: c.id, bot, from }, JSON.parse(m[1]))) + '\n');
      else { failed++; console.log('FAILED', c.id, bot, from, (errs || out).split('\n').slice(0, 4).join(' | ')); if (failed > 5) stopping = true; }
      next();
    });
  };
  for (let i = 0; i < JOBS; i++) next();
}

// ---- reports
function rowsOf(c, bots) { // one row per run: { bot, deep, mix: { id: level } }
  const out = [];
  for (const bot of bots) for (let from = 0; from < S.runs; from += CHUNK) {
    const r = done.get(keyOf(c, bot, from));
    if (r) r.deep.forEach((deep, i) => { const mix = {}; if (r.mix && r.mix[i]) for (const g of r.mix[i].split(',')) { const [id, lv] = g.split(':'); mix[id] = +lv; } out.push({ bot, deep, mix, i: from + i }); });
  }
  return out;
}
// least squares: the coefficients and their standard errors
function fit(X, y) {
  const n = X.length, k = X[0].length, A = Array.from({ length: k }, () => new Float64Array(2 * k)), b = new Float64Array(k);
  for (let r = 0; r < n; r++) for (let i = 0; i < k; i++) if (X[r][i]) { b[i] += X[r][i] * y[r]; for (let j = 0; j < k; j++) A[i][j] += X[r][i] * X[r][j]; }
  for (let i = 0; i < k; i++) A[i][k + i] = 1;
  for (let i = 0; i < k; i++) {
    let p = i; for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    const d = A[i][i]; for (let j = 0; j < 2 * k; j++) A[i][j] /= d;
    for (let r = 0; r < k; r++) if (r !== i && A[r][i]) { const m = A[r][i]; for (let j = 0; j < 2 * k; j++) A[r][j] -= m * A[i][j]; }
  }
  const inv = A.map((row) => row.slice(k)), coef = inv.map((row) => row.reduce((a, v, j) => a + v * b[j], 0));
  let rss = 0;
  for (let r = 0; r < n; r++) { let h = 0; for (let i = 0; i < k; i++) h += X[r][i] * coef[i]; rss += (y[r] - h) ** 2; }
  return { coef, se: inv.map((row, i) => Math.sqrt(row[i] * rss / (n - k))) };
}
const num = (v, se) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} ±${(1.96 * se).toFixed(2)}`.padEnd(14);
function report() {
  let bad = 0; for (const c of S.cells) for (const bot in BOTS) for (let from = 0; from < S.runs; from += CHUNK) { const r = done.get(keyOf(c, bot, from)); if (r) bad += r.bad; }
  console.log(`${stage}: floors deeper (± is a 95% margin). ${bad} runs with errors or timeouts\n`);
  const sum = (c, rows) => console.log(`${c.id.padEnd(10)} ${String(rows.length).padStart(5)} runs  average depth ${(rows.reduce((a, r) => a + r.deep, 0) / rows.length).toFixed(2)}  wins ${(100 * rows.filter((r) => r.deep >= WIN).length / rows.length).toFixed(1)}%`);
  for (const bots of [['standard', 'clumsy'], ['standard'], ['clumsy']]) {
    console.log(`--- ${bots.join(' + ')}`);
    for (const c of S.cells) { const rows = rowsOf(c, bots); if (rows.length) sum(c, rows); }
    if (stage !== 'mix') continue;
    const rows = rowsOf(S.cells[0], bots), ids = Object.keys(VALUES);
    if (rows.length < 100) continue;
    const y = rows.map((r) => r.deep), bot = (r) => (r.bot === 'clumsy' ? 1 : 0), two = bots.length > 1;
    const head = (r) => (two ? [1, bot(r)] : [1]), h0 = two ? 2 : 1;
    // per level on average, and level by level
    const line = fit(rows.map((r) => head(r).concat(...ids.map((id) => [r.mix[id] ? 1 : 0, r.mix[id] ? r.mix[id] - 1 : 0]))), y);
    const steps = fit(rows.map((r) => head(r).concat(...ids.map((id) => [r.mix[id] ? 1 : 0, r.mix[id] >= 2 ? 1 : 0, r.mix[id] >= 3 ? 1 : 0]))), y);
    console.log('perk'.padEnd(13) + 'values'.padEnd(20) + 'having it (I)  ' + 'each level    ' + ' I to II       ' + 'II to III');
    ids.map((id, i) => ({ id, i, v: line.coef[h0 + 2 * i + 1] })).sort((a, b) => b.v - a.v).forEach(({ id, i }) => {
      const L = h0 + 2 * i, T = h0 + 3 * i;
      console.log(id.padEnd(13) + VALUES[id].join(' / ').padEnd(20) + num(steps.coef[T], steps.se[T]) + ' ' + num(line.coef[L + 1], line.se[L + 1]) + ' ' + num(steps.coef[T + 1], steps.se[T + 1]) + num(steps.coef[T + 2], steps.se[T + 2]));
    });
  }
}

if (reporting) report(); else go();
