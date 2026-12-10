// Scripted parry scenarios (headless). Usage: node test/parry.js
// Each case builds an empty floor, places the player and enemies, steps the sim and presses parry on cue.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
for (const f of ['src/rng.js', 'src/vec.js', 'src/balance.js', 'src/data/bodies.js', 'src/data/perks.js', 'src/data/natures.js',
  'src/arena.js', 'src/physics.js', 'src/game.js', 'src/ai.js', 'src/data/bosses.js', 'src/run.js', 'src/autopsy.js', 'src/meta.js'])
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
  const buf = { attack: 0, parry: 0 };
  for (let i = 0; i < (limit || 600); i++) {
    const o = act ? act(s, i) || {} : {};
    if (o.attack) buf.attack = 0.12;
    if (o.parry) buf.parry = 0.12;
    const inp = Object.assign(idle(), o, { attack: buf.attack > 0, parry: buf.parry > 0 });
    G.step(s, inp, STEP);
    if (s.consumed.attack) buf.attack = 0;
    if (s.consumed.parry) buf.parry = 0;
    if (!(s.hitStop > 0)) { buf.attack = Math.max(0, buf.attack - STEP); buf.parry = Math.max(0, buf.parry - STEP); }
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
// an enemy bomber starts its detonation; we parry when `at` world-seconds remain (null = never)
function bomberDetonates(playerBody, at, opts) {
  opts = opts || {};
  const s = setup(playerBody);
  const b = enemy(s, 'bomber', 55, 0, opts.elite);
  G.beginAttack(s, b, Math.PI);
  let pressed = false;
  const evs = run(s, () => {
    if (at !== null && !pressed && b.state === 'windup' && remaining(b) <= at) { pressed = true; return opts.key === 'attack' ? { attack: true } : { parry: true }; }
  }, () => !b.alive && s.t > 1.8, 900);
  return { s, b, evs, p: s.player };
}

// ---------------------------------------------------------------- getting hit by an enemy bomber
{
  const r = bomberDetonates('spirit', null);
  check('spirit, no parry: the detonation kills you', r.s.outcome === 'dead' && r.s.deathCause === 'Bomber', 'outcome=' + r.s.outcome + ' cause=' + r.s.deathCause);
}
{
  const r = bomberDetonates('spirit', 0.05, { key: 'attack' });
  check('spirit, left-click does not parry: the blast kills you', r.s.outcome === 'dead' && !has(r.evs, 'parry') && !has(r.evs, 'deflect'), 'outcome=' + r.s.outcome);
}
{
  const r = bomberDetonates('spirit', 0.05, { key: 'parry' });
  check('spirit, right-click parry in time: you survive the blast', !r.s.outcome && r.p.alive && has(r.evs, 'deflect'), 'outcome=' + r.s.outcome);
  check('  the bomber still blows itself up and leaves a husk', !r.b.alive && r.s.husks.some((h) => h.body === 'bomber'), 'bomberAlive=' + r.b.alive + ' husks=' + r.s.husks.map((h) => h.body));
  check('  exactly one explosion (parry damage does not set off a second)', r.evs.filter((e) => e.type === 'blast').length === 1, 'blasts=' + r.evs.filter((e) => e.type === 'blast').length);
}
{
  const r = bomberDetonates('spirit', 0.45);
  check('spirit, parry too early: window closes, the blast kills you', r.s.outcome === 'dead' && !has(r.evs, 'deflect'), 'outcome=' + r.s.outcome);
}
{
  const r = bomberDetonates('spirit', 0.15);
  check('spirit, parry 0.15 s before impact: outside the 0.1 s window, too early', r.s.outcome === 'dead' && !has(r.evs, 'deflect'), 'outcome=' + r.s.outcome);
}
{
  const r = bomberDetonates('rat', null);
  check('rat host, no parry: the blast kills the rat and ejects you', has(r.evs, 'eject') && r.p.body === 'spirit', 'body=' + r.p.body);
}
{
  const r = bomberDetonates('brute', null);
  check('brute host, no parry: takes the full 3 damage', r.p.body === 'brute' && r.p.hp === r.p.maxHp - 3, 'hp=' + r.p.hp + '/' + r.p.maxHp);
}
{
  const r = bomberDetonates('brute', 0.05);
  check('brute host, parry in time: no damage taken', r.p.body === 'brute' && r.p.hp === r.p.maxHp && has(r.evs, 'deflect'), 'hp=' + r.p.hp + '/' + r.p.maxHp);
  check('  host parry readied your strike (cd 0)', r.p.cd <= 0, 'cd=' + r.p.cd.toFixed(2));
}
{
  const r = bomberDetonates('spirit', 0.05, { elite: 'volatile' });
  const blasts = r.evs.filter((e) => e.type === 'blast').length;
  check('volatile bomber: parry covers the detonation and the volatile burst after it', !r.s.outcome && r.p.alive, 'outcome=' + r.s.outcome + ' blasts=' + blasts);
}

// ---------------------------------------------------------------- the speed gate and blast knockback
{
  // stand still: time freezes, the parry is refused; then let time pass and the blast lands
  const s = setup('spirit');
  const b = enemy(s, 'bomber', 55, 0);
  G.beginAttack(s, b, Math.PI);
  let phase = 0;
  const evs = run(s, (s, i) => {
    if (phase === 0 && remaining(b) <= 0.1) { phase = 1; return { wait: true }; }
    if (phase === 1) { phase = 2; return { wait: false }; } // stop: let the world freeze
    if (phase >= 2 && phase < 60) { phase++; return phase === 50 ? { wait: false, parry: true } : { wait: false }; }
    return { wait: true };
  }, () => !b.alive && s.t > 1.8, 900);
  check('parry while time is frozen is refused (and you die to the blast)', has(evs, 'toostill') && !has(evs, 'deflect') && s.outcome === 'dead', 'fail=' + has(evs, 'toostill') + ' outcome=' + s.outcome);
}
{
  // walking at about half speed keeps the world above the gate
  const s = setup('spirit');
  const b = enemy(s, 'bomber', 55, 0);
  G.beginAttack(s, b, Math.PI);
  let pressed = false, ts = 0;
  const evs = run(s, () => {
    const o = { wait: false, mx: 0, my: (Math.floor(s.realT * 4) % 2 ? 0.75 : -0.75) }; // pace up and down
    if (!pressed && remaining(b) <= 0.05) { pressed = true; ts = s.timeScale; o.parry = true; }
    return o;
  }, () => !b.alive && s.t > 1.8, 3000);
  check('parry while moving (time flowing) works', has(evs, 'deflect') && !s.outcome, 'timeScale at press=' + ts.toFixed(2) + ' outcome=' + s.outcome);
}
{
  const r = bomberDetonates('spirit', 0.05);
  check('parried detonation still knocks you back', r.p.x < 640 - 15, 'x=' + r.p.x.toFixed(0) + ' (bomber was at +55)');
  const d = r.evs.find((e) => e.type === 'deflect');
  check('  and is flagged as a blast parry', d && d.blast === true);
}
{
  const r = bomberDetonates('brute', 0.05);
  check('brute host parries a detonation: no damage, still pushed', r.p.hp === r.p.maxHp && r.p.x < 640 - 15, 'hp=' + r.p.hp + ' x=' + r.p.x.toFixed(0));
}
{
  // melee parries still make the attacker reel
  const s = setup('spirit');
  const br = enemy(s, 'brute', 70, 0);
  G.beginAttack(s, br, Math.PI);
  let pressed = false, stun = 0;
  const evs = run(s, () => {
    if (!pressed && br.state === 'windup' && remaining(br) <= 0.05) { pressed = true; return { parry: true }; }
    if (br.stunT > stun) stun = br.stunT;
  }, () => pressed && s.t > 2, 900);
  check('melee parry: the brute reels and takes the parry damage', has(evs, 'deflect') && stun > 0 && br.hp === br.maxHp - 1 && !s.outcome, 'stun=' + stun.toFixed(2) + ' hp=' + br.hp + '/' + br.maxHp);
}

// ---------------------------------------------------------------- a bomber's death blast (killed by something else)
{
  const s = setup('spirit');
  const b = enemy(s, 'bomber', 50, 0);
  let killed = false;
  const evs = run(s, (s, i) => {
    if (i === 8) return { parry: true }; // once time is flowing (the gate refuses a frozen-world parry)
    if (!killed && i >= 12) { killed = true; G.kill(s, b, null, 'test'); }
  }, () => killed && s.t > 0.5, 300);
  check('spirit parrying as a nearby bomber is killed: its death blast is parried', !s.outcome && has(evs, 'deflect'), 'outcome=' + s.outcome);
}
{
  const s = setup('spirit');
  const b = enemy(s, 'bomber', 50, 0);
  let killed = false;
  run(s, (s, i) => { if (!killed && i >= 6) { killed = true; G.kill(s, b, null, 'test'); } }, () => killed && s.t > 0.5, 300);
  check('spirit not parrying as a nearby bomber is killed: its death blast kills you', s.outcome === 'dead', 'outcome=' + s.outcome);
}

// ---------------------------------------------------------------- playing as a bomber
{
  const s = setup('bomber');
  const t = enemy(s, 'rat', 60, 0);
  const evs = [];
  run(s, (s, i) => (i === 8 ? { attack: true } : null), () => has(evs, 'eject') && s.t > 1.5, 900, evs);
  // (the fresh spirit may land on the rat's husk and take it: that's fine)
  check('as a bomber: detonating kills nearby enemies and ejects you', !t.alive && has(evs, 'eject'), 'body=' + s.player.body + ' ratAlive=' + t.alive);
  check('  you survive your own blast as a spirit', !s.outcome && s.player.alive, 'outcome=' + s.outcome);
}
{
  const s = setup('bomber');
  const p = s.player;
  let tried = 0;
  const evs = run(s, (s, i) => {
    if (i === 8) return { attack: true }; // once time flows
    if (p.state === 'windup' && tried < 5) { tried++; return { parry: true }; }
  }, () => s.player.body === 'spirit' && s.t > 1.5, 900);
  check('as a bomber: parry is refused during your own detonation wind-up', tried > 0 && !has(evs, 'parry'), 'tried=' + tried + ' parries=' + evs.filter((e) => e.type === 'parry').length);
}
{
  const s = setup('bomber');
  const p = s.player;
  const br = enemy(s, 'brute', 70, 0);
  G.beginAttack(s, br, Math.PI);
  let pressed = false, det = false;
  const evs = [];
  run(s, () => {
    if (!pressed && br.state === 'windup' && remaining(br) <= 0.05) { pressed = true; return { parry: true }; }
    // click the counter the instant the parry lands, mid-freeze, as a player would
    if (pressed && !det && has(evs, 'deflect')) { det = true; return { attack: true }; }
  }, () => det && s.player.body === 'spirit' && s.t > 2, 1200, evs);
  check('as a bomber: parry a brute, then detonate on the readied strike', has(evs, 'deflect') && det && evs.some((e) => e.type === 'blast' && e.player), 'deflect=' + has(evs, 'deflect') + ' detonated=' + det + ' bruteHp=' + br.hp);
}
{
  const s = setup('bomber');
  const p = s.player;
  const b = enemy(s, 'bomber', 60, 0);
  G.beginAttack(s, b, Math.PI);
  let pressed = false;
  const evs = run(s, () => { if (!pressed && b.state === 'windup' && remaining(b) <= 0.05) { pressed = true; return { parry: true }; } }, () => !b.alive && s.t > 1.5, 900);
  check('as a bomber: parry an enemy bomber detonation', has(evs, 'deflect') && p.alive && s.player === p && p.hp === p.maxHp, 'body=' + s.player.body + ' hp=' + p.hp);
}
{
  // your own detonation ejects you; the fresh spirit parries the next blast
  const s = setup('bomber');
  const b = enemy(s, 'bomber', 150, 0);
  b.stunT = 99; // frozen, out of your own blast, until we arm it (sleepers wake near a host)
  let armed = false, pressed = false;
  const evs = run(s, (s, i) => {
    if (i === 8) return { attack: true }; // once time flows
    if (s.player.body === 'spirit' && !armed) { armed = true; b.stunT = 0; b.x = s.player.x + 55; b.y = s.player.y; G.beginAttack(s, b, Math.PI); }
    if (armed && !pressed && b.state === 'windup' && remaining(b) <= 0.05) { pressed = true; return { parry: true }; }
  }, () => armed && !b.alive && s.t > 2.5, 1500);
  check('as a bomber: after your detonation ejects you, the spirit parries the next blast', !s.outcome && has(evs, 'deflect'), 'outcome=' + s.outcome + ' armed=' + armed + ' bomberAlive=' + b.alive);
}

// ---------------------------------------------------------------- no fighting in a frozen world
{
  // an archer standing still: clicks are refused while time is frozen, so no frozen-time volleys
  const s = setup('archer');
  enemy(s, 'rat', 300, 0);
  let tries = 0;
  const evs = run(s, () => { tries++; return { wait: false, attack: true }; }, () => s.realT > 3, 400);
  check('standing still in frozen time: attacks are refused', !evs.some((e) => e.type === 'strike' && e.player) && has(evs, 'toostill'), 'strikes=' + evs.filter((e) => e.type === 'strike' && e.player).length + ' tells=' + evs.filter((e) => e.type === 'toostill').length);
  check('  the refusal tell is rate-limited', evs.filter((e) => e.type === 'toostill').length <= 7, 'tells=' + evs.filter((e) => e.type === 'toostill').length + ' over ' + tries + ' clicks');
}
{
  // holding Space keeps time flowing: the archer fires at its normal rhythm
  const s = setup('archer');
  enemy(s, 'rat', 300, 0);
  const evs = run(s, () => ({ wait: true, attack: true }), () => s.t > 4, 900);
  const shots = evs.filter((e) => e.type === 'strike' && e.player).length;
  check('holding Space, the archer fires at its normal rate', shots >= 2 && shots <= 4, 'shots in 4 world-s=' + shots);
}

{
  // shuffling at about half speed: the cooldown runs on world time, so no extra shots per world second
  const s = setup('archer');
  enemy(s, 'rat', 300, 0);
  let slowT = 0, steps = 0;
  const evs = run(s, () => { steps++; slowT += s.timeScale; return { wait: false, mx: 0, my: Math.floor(s.realT * 4) % 2 ? 0.6 : -0.6, attack: true }; }, () => s.t > 4, 6000);
  const shots = evs.filter((e) => e.type === 'strike' && e.player).length;
  check('walking at half speed, the archer fires no faster per world second', shots <= 3, 'shots in 4 world-s=' + shots + ' avg timeScale=' + (slowT / steps).toFixed(2));
}

// ---------------------------------------------------------------- the Quillback's fan of quills
{
  // a Quillback looses at a host standing off-centre of the fan: only the quill that would hit is parried
  const s = setup('brute');
  const q = enemy(s, 'quillback', 150, 0);
  G.beginAttack(s, q, Math.PI);
  let pressed = false, fired = 0;
  const evs = run(s, () => {
    if (!fired && s.projs.length) fired = s.projs.length;
    if (!pressed && arriving(s, 0.05)) { pressed = true; return { parry: true }; }
  }, () => fired && !s.projs.some((pr) => pr.alive && pr.team === 'enemy') && s.t > 1.5, 900);
  const mine = s.projs.filter((pr) => pr.team === 'player').length;
  check('quillback fires a fan of 3 quills', fired === 3, 'fired=' + fired);
  check('  parrying reflects only the quill that would hit (1 reflected)', has(evs, 'deflect') && evs.filter((e) => e.type === 'reflect').length === 1, 'reflects=' + evs.filter((e) => e.type === 'reflect').length + ' playerBolts=' + mine);
  check('  the host took no damage', s.player.hp === s.player.maxHp, 'hp=' + s.player.hp);
}
{
  // quills expire at their range instead of crossing the arena
  const s = setup('spirit');
  const q = enemy(s, 'quillback', -200, -200);
  G.beginAttack(s, q, -Math.PI / 2); // aim away from the player, into open space
  let maxD = 0;
  run(s, () => { for (const pr of s.projs) if (pr.alive) maxD = Math.max(maxD, Math.hypot(pr.x - q.x, pr.y - q.y)); }, () => q.state === 'move' && !s.projs.some((pr) => pr.alive) && s.t > 1, 900);
  check('quills expire near their 360 px range', maxD > 250 && maxD < 420, 'farthest=' + maxD.toFixed(0));
}
{
  // as a Quillback host with Volley: five quills
  const s = setup('quillback');
  s.run.perks.push('volley'); PZ.Run.recomputeMods(s.run); s.mods = s.run.mods;
  let n = 0;
  run(s, (s, i) => (i === 3 ? { attack: true } : null), () => { n = Math.max(n, s.projs.filter((pr) => pr.team === 'player').length); return s.t > 1; }, 600);
  check('quillback host with Volley fires 5 quills', n === 5, 'quills=' + n);
}
{
  // Ricochet reaches a bolt you parried back (any body)
  const s = setup('spirit');
  s.run.perks.push('ricochet'); PZ.Run.recomputeMods(s.run); s.mods = s.run.mods;
  const ar = enemy(s, 'archer', 300, 0);
  G.beginAttack(s, ar, Math.PI);
  let pressed = false, bounces = -1;
  run(s, () => {
    if (!pressed && arriving(s, 0.05)) { pressed = true; return { parry: true }; }
    const mine = s.projs.find((pr) => pr.team === 'player');
    if (mine && bounces < 0) bounces = mine.bounces || 0;
  }, () => bounces >= 0 && s.t > 1.5, 900);
  check('Ricochet applies to a parried bolt', bounces === 2, 'bounces=' + bounces);
}

console.log(fails ? '\n' + fails + ' failing' : '\nall parry scenarios pass');
process.exitCode = fails ? 1 : 0;
