// Shared headless test harness: loads the sim, builds open test floors, steps with buffered input.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
for (const f of ['src/rng.js', 'src/vec.js', 'src/balance.js', 'src/data/bodies.js', 'src/data/perks.js', 'src/data/natures.js',
  'src/arena.js', 'src/physics.js', 'src/game.js', 'src/ai.js', 'src/data/bosses.js', 'src/data/necromancer.js', 'src/run.js', 'src/autopsy.js', 'src/meta.js'])
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
const PZ = globalThis.PZ, G = PZ.Game, STEP = PZ.BALANCE_BASE.step;

// Empty act-1 floor with the player at the centre: 'spirit' or a host body
function setup(body) {
  const run = PZ.Run.newRun('parry-scn', 0);
  run.floor = 2; run.nextType = 'combat';
  if (body !== 'spirit') run.carry = { body, hp: PZ.BODIES[body].hp, maxHp: PZ.BODIES[body].hp, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(run);
  s.entities = s.entities.filter((e) => e.isPlayer);
  s.husks.length = 0; s.startPhase = false; s.dreadTolled = true; s.nextShadeT = 1e9; // no shades
  s.arena.bells.length = 0;
  s.arena.obstacles = s.arena.obstacles.filter((o) => o.border); // open ground: bolts fly clear
  const p = s.player; p.x = p.px = 640; p.y = p.py = 400; p.invuln = 0; p.vx = p.vy = 0;
  return s;
}
function enemy(s, body, dx, dy, elite) {
  const e = G.makeEntity(s, body, 640 + dx, 400 + dy, 'enemy');
  if (elite) G.applyElite(e, elite);
  G.computeAtk(s, e); e.asleep = false; e.cd = 99; // only attacks when we tell it to
  return e;
}
const idle = () => ({ mx: 0, my: 0, ax: 700, ay: 400, attack: false, alt: false, parry: false, possess: false, wait: true });
// Step until done() or a limit; act(s, i) may return presses for that step. Presses are buffered exactly like
// main.js: held 0.12 s until the sim consumes them, and the buffer does not drain during hit-stop.
function run(s, act, done, limit, evs) {
  evs = evs || [];
  const buf = { attack: 0, parry: 0, possess: 0 };
  for (let i = 0; i < (limit || 600); i++) {
    const o = act ? act(s, i) || {} : {};
    for (const k in buf) if (o[k]) buf[k] = 0.12;
    const inp = Object.assign(idle(), o, { attack: buf.attack > 0, parry: buf.parry > 0, possess: buf.possess > 0 });
    G.step(s, inp, STEP);
    for (const k in buf) if (s.consumed[k]) buf[k] = 0;
    if (!(s.hitStop > 0)) for (const k in buf) buf[k] = Math.max(0, buf[k] - STEP);
    for (const e of s.events) evs.push(e);
    s.events.length = 0;
    if (done && done(s)) break;
  }
  return evs;
}
const remaining = (e) => e.atk.windup * (e.wmul || 1) - e.st; // world seconds until the strike
const has = (evs, type) => evs.some((e) => e.type === type);
// an enemy bolt will reach the player within `t` world seconds
const arriving = (s, t) => s.projs.some((pr) => {
  if (!pr.alive || pr.team !== 'enemy') return false;
  const p = s.player, sp = Math.hypot(pr.vx, pr.vy) || 1;
  const along = ((p.x - pr.x) * pr.vx + (p.y - pr.y) * pr.vy) / sp, off = Math.abs((p.x - pr.x) * pr.vy - (p.y - pr.y) * pr.vx) / sp;
  return along > 0 && off < p.r + pr.r && (along - p.r - pr.r) / sp <= t;
});

let fails = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  -- ' + detail : ''));
  if (!ok) fails++;
}
// grant perks mid-floor (in play they're taken between floors, when the host's attack is rebuilt)
const grant = (s, ...ids) => { for (const id of ids) PZ.Run.takePerk(s.run, id); s.mods = s.run.mods; if (s.player.body !== 'spirit') G.computeAtk(s, s.player); };
function summary(what) {
  console.log(fails ? '\n' + fails + ' failing' : '\nall ' + what + ' pass');
  process.exitCode = fails ? 1 : 0;
}

module.exports = { PZ, G, STEP, setup, enemy, idle, run, remaining, has, arriving, check, grant, summary };
