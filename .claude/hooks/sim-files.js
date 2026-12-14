// Shared by the hooks: the project root, and the sim files as test/harness.js lists them (so the hooks and the
// tests always agree on what counts as sim code).
const fs = require('fs');
const path = require('path');

const ROOT = process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, '..', '..');

function simFiles() {
  const src = fs.readFileSync(path.join(ROOT, 'test', 'harness.js'), 'utf8');
  return [...src.matchAll(/'(src\/[^']+\.js)'/g)].map((m) => m[1]);
}

// the hook's JSON from standard input
function readInput() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch (e) { return {}; }
}

module.exports = { ROOT, simFiles, readInput };
