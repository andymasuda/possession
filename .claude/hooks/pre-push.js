// PreToolUse (Bash): before any `git push` (a push to main publishes the site), syntax-check src/, run every
// scenario file in test/ and a 10-run sim. Any failure exits 2, which blocks the push and shows Claude why.
// It tests the working tree, so uncommitted changes count too.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, readInput } = require('./sim-files');

const cmd = (readInput().tool_input || {}).command || '';
if (!/\bgit\s+push\b/.test(cmd)) process.exit(0);

const failures = [];
const node = (args, label) => {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    const out = ((r.stdout || '') + (r.stderr || '')).split('\n');
    const fails = out.filter((l) => /^FAIL|CRASH|MISMATCH|invariant errors|Error|^\s+at /.test(l));
    failures.push(label + ' (exit ' + r.status + ')\n' + (fails.length ? fails : out.slice(-15)).slice(0, 20).join('\n'));
  }
};

// 1. syntax of every source file
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith('.js') ? [path.join(dir, d.name)] : []);
for (const f of walk(path.join(ROOT, 'src'))) node(['--check', f], 'syntax: ' + path.relative(ROOT, f));

// 2. every scripted scenario file (anything built on the harness)
for (const f of fs.readdirSync(path.join(ROOT, 'test')).sort()) {
  if (!f.endsWith('.js') || f === 'harness.js') continue;
  if (!/require\(['"]\.\/harness['"]\)/.test(fs.readFileSync(path.join(ROOT, 'test', f), 'utf8'))) continue;
  node([path.join('test', f)], 'test/' + f);
}

// 3. a short sim: determinism, crashes, invariants
if (!failures.length) node([path.join('test', 'sim.js'), '10'], 'test/sim.js 10');

if (failures.length) {
  process.stderr.write('Push blocked: the pre-push checks failed. The site would publish this.\n\n' + failures.join('\n\n') + '\n');
  process.exit(2);
}
process.exit(0);
