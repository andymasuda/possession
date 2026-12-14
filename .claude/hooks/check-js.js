// PostToolUse (Edit|Write): after a .js file in src/ or test/ changes, check its syntax, and flag Math.random
// in sim code (the files test/harness.js loads), which would break seeded replays. Problems exit 2 so Claude
// sees them at once.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, simFiles, readInput } = require('./sim-files');

const file = (readInput().tool_input || {}).file_path;
if (!file || !file.endsWith('.js')) process.exit(0);
const rel = path.relative(ROOT, path.resolve(ROOT, file)).split(path.sep).join('/');
if (!/^(src|test)\//.test(rel) || !fs.existsSync(path.join(ROOT, rel))) process.exit(0);

const problems = [];
const r = spawnSync(process.execPath, ['--check', path.join(ROOT, rel)], { encoding: 'utf8' });
if (r.status !== 0) problems.push('Syntax error in ' + rel + ':\n' + (r.stderr || '').trim());

if (simFiles().includes(rel)) {
  const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n');
  const hits = lines.map((l, i) => [i + 1, l]).filter(([, l]) => /Math\.random\s*\(/.test(l.replace(/\/\/.*$/, '')));
  if (hits.length) problems.push(rel + ' is sim code but calls Math.random (use a seeded stream from src/rng.js):\n' +
    hits.slice(0, 5).map(([n, l]) => '  ' + rel + ':' + n + '  ' + l.trim().slice(0, 120)).join('\n'));
}

if (problems.length) { process.stderr.write(problems.join('\n\n') + '\n'); process.exit(2); }
process.exit(0);
