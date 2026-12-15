// Scripted parry scenarios (headless). Usage: node test/parry.js
// Each case builds an empty floor, places the player and enemies, steps the sim and presses parry on cue.
const { PZ, G, setup, enemy, run, remaining, has, arriving, check, grant, summary } = require('./harness');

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
  const late = bomberDetonates('spirit', 0.115);
  check('spirit, parry 0.115 s before impact: inside the 0.125 s window', !late.s.outcome && has(late.evs, 'deflect'), 'outcome=' + late.s.outcome);
  check('spirit, parry 0.15 s before impact: outside the 0.125 s window, too early', r.s.outcome === 'dead' && !has(r.evs, 'deflect'), 'outcome=' + r.s.outcome);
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
    if (phase >= 2 && phase < 90) { phase++; return phase === 50 ? { wait: false, parry: true } : { wait: false }; }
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

// ---------------------------------------------------------------- attacking in a frozen world
{
  // an archer standing still and clicking: the first shot fires, then the cooldown is frozen with the world
  const s = setup('archer');
  enemy(s, 'rat', 300, 0);
  const evs = run(s, () => ({ wait: false, attack: true }), () => s.realT > 3, 400);
  const shots = evs.filter((e) => e.type === 'strike' && e.player).length;
  check('standing still in frozen time: one shot, then the cooldown waits for the world', shots === 1, 'shots in 3 real s=' + shots + ' world t=' + s.t.toFixed(2));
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

// ---------------------------------------------------------------- the Hydra's fan of quills
{
  // a Hydra looses at a host standing off-centre of the fan: only the quill that would hit is parried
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
  // as a Hydra host with Volley: five quills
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

// ---------------------------------------------------------------- new perks, relics, curses, elites do what they say
function parryBrute(body, ids) {
  const s = setup(body); grant(s, ...ids);
  const br = enemy(s, 'brute', 70, 0); G.beginAttack(s, br, Math.PI);
  let pressed = false;
  const evs = run(s, () => { if (!pressed && br.state === 'windup' && remaining(br) <= 0.05) { pressed = true; return { parry: true }; } }, () => s.player.parryHit && s.t > 0.4, 900);
  return { s, br, evs, p: s.player };
}
{
  check('Counter is folded into En Garde (id spite)', !PZ.PERK_BY_ID.counter);
}
{
  const s = setup('brute'); grant(s, 'standfast');
  s.player.rot = 7;
  const br = enemy(s, 'brute', 70, 0); G.beginAttack(s, br, Math.PI);
  let pressed = false;
  const evs = run(s, () => { if (!pressed && br.state === 'windup' && remaining(br) <= 0.05) { pressed = true; return { parry: true }; } }, () => s.player.parryHit, 900);
  check('Stand Fast: a host parry starts its rot over', s.player.rot < 1, 'rot=' + s.player.rot.toFixed(2));
}
{
  const r = PZ.Run.newRun('rot-floor', 0); r.floor = 3; r.nextType = 'combat';
  r.carry = { body: 'brute', hp: 3, maxHp: 5, elite: null, rot: 9 }; // a save from before the change still carries it
  const s = PZ.Run.beginFloor(r);
  check('rot starts over on every floor (your host keeps its HP)', s.player.body === 'brute' && s.player.rot === 0 && s.player.hp === 3, 'rot=' + s.player.rot);
}
{
  // Masquerade on a boss floor (the Ossuary Mother's rats): the disguise wears off there too
  const r = PZ.Run.newRun('masque-mother', 0); r.floor = 4; r.carry = null;
  const s = PZ.Run.beginFloor(r); s.startPhase = false; grant(s, 'masque');
  const h = { id: 990, body: 'rat', elite: null, x: s.player.x, y: s.player.y, facing: 0, r: 11, t: 3, max: 3, born: 0 };
  s.husks.push(h); G.possess(s, h); s.player.invuln = 99;
  const t0 = s.player.maskT;
  run(s, () => { s.player.invuln = 99; }, null, Math.round(2.5 / PZ.BALANCE_BASE.step));
  check('Masquerade: on the Mother\'s floor the disguise wears off after 2 s', t0 > 1.9 && !(s.player.maskT > 0), 'start ' + t0 + ' now ' + s.player.maskT);
}

// ---------------------------------------------------------------- a Warden's shield breaks, then grows back
{
  const s = setup('brute'), b = s.bal;
  const w = enemy(s, 'warden', 100, 0); w.facing = Math.PI; // facing you
  const hit = () => { const evs = []; const hp = w.hp; G.damage(s, w, 1, s.player, 1, 0, 0, { atk: true }); s.events.forEach((e) => evs.push(e.type)); s.events.length = 0; w.invuln = 0; return { lost: hp - w.hp, evs }; };
  const blocks = []; for (let i = 0; i < b.shieldHits; i++) blocks.push(hit());
  check('Warden: its shield blocks ' + b.shieldHits + ' frontal blows, then shatters', blocks.every((h) => h.lost === 0) && blocks[b.shieldHits - 1].evs.includes('shieldbreak'), blocks.map((h) => h.lost + ':' + h.evs.join('/')).join(' '));
  const open = hit();
  check('  shattered, it takes the next blow', open.lost === 1, 'lost=' + open.lost);
  run(s, () => { w.stunT = 1; }, null, Math.round((b.shieldRegrow + 0.3) / b.step));
  const back = hit();
  check('  ' + b.shieldRegrow + ' s later the shield is whole again', back.lost === 0, 'lost=' + back.lost + ' shieldHp=' + w.shieldHp);
}
{
  const s = setup('brute'), b = s.bal;
  const w = enemy(s, 'warden', 100, 0); w.facing = Math.PI;
  G.damage(s, w, 1, s.player, 1, 0, 0, {}); w.invuln = 0;
  run(s, () => { w.stunT = 1; }, null, Math.round((b.shieldRegrow + 0.3) / b.step));
  check('  a chipped shield mends if you back off', w.shieldHp === b.shieldHits, 'shieldHp=' + w.shieldHp);
}

{
  // an enemy Warden throws your bolts back at you (at the damage they came with), and it costs its shield
  const shoot = (facing) => {
    const s = setup('archer'), p = s.player; p.hp = p.maxHp = 5; p.invuln = 0;
    const w = enemy(s, 'warden', 250, 0); w.facing = facing; w.stunT = 99;
    G.spawnProj(s, p.x + 24, p.y, 0, 420, 6, 1, 'player', p.id, 60);
    const evs = run(s, () => { w.stunT = 99; }, () => s.t > 1.6, 900);
    return { s, p, w, evs };
  };
  const f = shoot(Math.PI), r = shoot(0);
  check('an enemy Warden throws your bolt back at you', f.p.hp === f.p.maxHp - 1 && f.w.hp === f.w.maxHp && has(f.evs, 'reflect') && f.w.shieldHp === f.s.bal.shieldHits - 1, 'you ' + f.p.hp + '/' + f.p.maxHp + ' warden ' + f.w.hp + '/' + f.w.maxHp + ' shield ' + f.w.shieldHp);
  check('  a bolt in its back lands', r.w.hp === r.w.maxHp - 1 && r.p.hp === r.p.maxHp, 'warden ' + r.w.hp + ' you ' + r.p.hp);
}

// ---------------------------------------------------------------- Masquerade and Light Step (they replaced Slip and Bell-Deaf)
function masqueScene(perk, opts) {
  opts = opts || {};
  const s = setup('spirit'); if (perk) grant(s, 'masque');
  const husk = { id: 999, body: 'rat', elite: null, x: 640, y: 400, facing: 0, r: 11, t: 3, max: 3, born: 0 };
  s.husks.push(husk);
  const rats = [enemy(s, 'rat', -90, 0), enemy(s, 'rat', 90, 0)];
  const hound = opts.alone ? null : enemy(s, 'hound', 0, 140);
  if (hound) { hound.hp = hound.maxHp = opts.houndHp || 99; hound.cd = 99; } // (it stands its ground and takes the blows)
  for (const e of rats) e.cd = 0;
  G.possess(s, husk);
  const p = s.player; p.invuln = 0; p.hp = p.maxHp = 99;
  const hitYou = { early: 0, late: 0 }; let houndHitEarly = 0, walked = 0;
  const x0 = rats.map((e) => [e.x, e.y]);
  const evs = run(s, () => {
    const early = s.t - s.possessAt < 1.8;
    if (rats.includes(p.lastHitBy)) hitYou[early ? 'early' : 'late']++;
    p.lastHitBy = null; p.invuln = 0;
    if (hound && hound.alive) { if (hound.cd < 50) hound.cd = 99; if (early && rats.includes(hound.lastHitBy)) houndHitEarly++; hound.lastHitBy = null; }
    if (early) walked = Math.max(walked, ...rats.map((e, i) => Math.hypot(e.x - x0[i][0], e.y - x0[i][1])));
  }, null, Math.round(4 / PZ.BALANCE_BASE.step));
  return { s, rats, hound, hitYou, houndHitEarly, walked, evs };
}
{
  const r = masqueScene(true), base = masqueScene(false);
  check('Masquerade: for 2 s after possessing a rat, the rats leave you be', r.hitYou.early === 0, 'early hits on you=' + r.hitYou.early);
  check('  and fight at your side: they set on the hound, as your summoned rats would', r.houndHitEarly > 0, 'hound hits=' + r.houndHitEarly);
  check('  then the disguise wears off and the rats come for you', r.hitYou.late > 0, 'late hits=' + r.hitYou.late);
  check('  without it, the rats go for you at once', base.hitYou.early > 0, 'early=' + base.hitYou.early);
  const k = masqueScene(true, { houndHp: 1 });
  const d = k.evs.find((e) => e.type === 'death' && e.id === k.hound.id);
  check('  a kill by a fooled rat counts as yours', !!d && d.byPlayer && !d.byEnemy, d ? 'byPlayer=' + d.byPlayer + ' byEnemy=' + d.byEnemy : 'hound lived');
  const a = masqueScene(true, { alone: true });
  check('  with no one else to fight, the fooled rats mill about (they do not freeze)', a.walked > 25 && a.hitYou.early === 0, 'moved ' + a.walked.toFixed(0) + ' px, hits ' + a.hitYou.early);
}
{
  // Who is drawn black (AI.turned): any enemy not after you, and only while that is so
  const turned = PZ.AI.turned;
  const scene = () => {
    const s = setup('spirit'); grant(s, 'masque');
    const h = { id: 999, body: 'rat', elite: null, x: 640, y: 400, facing: 0, r: 11, t: 3, max: 3, born: 0 };
    s.husks.push(h);
    const rat = enemy(s, 'rat', 300, 0), hound = enemy(s, 'hound', -300, 0);
    rat.hp = rat.maxHp = hound.hp = hound.maxHp = 99;
    G.possess(s, h);
    return { s, rat, hound };
  };
  const a = scene(), on = turned(a.s, a.rat), other = turned(a.s, a.hound);
  run(a.s, () => { a.s.player.invuln = 99; }, () => !(a.s.player.maskT > 0), Math.round(4 / PZ.BALANCE_BASE.step));
  check('Masquerade: only their kind turn to your side, and they turn back when it wears off', on && !other && a.rat.alive && !turned(a.s, a.rat), 'rat=' + on + ' hound=' + other + ' after=' + turned(a.s, a.rat));
  const b = scene(), husk2 = { id: 998, body: 'brute', elite: null, x: 640, y: 400, facing: 0, r: 20, t: 3, max: 3, born: 0 };
  b.s.husks.push(husk2); G.possess(b.s, husk2);
  check('  and at once when you leave that body for another kind', b.s.player.body === 'brute' && b.s.player.maskT > 0 && !turned(b.s, b.rat), 'body=' + b.s.player.body + ' rat=' + turned(b.s, b.rat));
  const c = setup('spirit'), r1 = enemy(c, 'rat', 200, 0), r2 = enemy(c, 'rat', 300, 0);
  const before = turned(c, r1);
  r1.provokeT = 1;
  const during = turned(c, r1), bystander = turned(c, r2);
  r2.alive = false; const alone = turned(c, r1); r2.alive = true;
  run(c, () => { c.player.invuln = 99; }, () => !(r1.provokeT > 0), 900);
  check('Provoke: the struck enemy is turned until it wears off, and not the others', !before && during && !bystander && r1.alive && r2.alive && !turned(c, r1), [before, during, bystander, turned(c, r1)].join());
  check('  with no other enemy near it is still after you (not turned)', !alone);
}
{
  // Allies never aim at you, but their blows land on you if you are in the way
  const allyAt = (s, body, dx) => { const e = G.makeEntity(s, body, 640 + dx, 400, 'ally'); G.computeAtk(s, e); e.cd = 99; return e; };
  const swing = (host, act, mask) => {
    const s = setup(host);
    const a = mask ? enemy(s, host, -30, 0) : allyAt(s, 'rat', -30);
    if (mask) s.player.maskT = 9;
    a.hp = a.maxHp = 5;
    G.beginAttack(s, a, 0);
    let pressed = false;
    const hp0 = s.player.hp, host0 = s.player;
    const evs = run(s, () => { if (act && !pressed && a.state === 'windup' && remaining(a) <= 0.05) { pressed = true; return { parry: true }; } }, () => a.state === 'recover' || a.stunT > 0, 600);
    return { s, a, evs, lost: hp0 - host0.hp };
  };
  const h = swing('brute'), d = swing('spirit'), f = swing('rat', false, true), q = swing('spirit', true);
  check('an ally\'s swing that catches your host hurts it', h.lost === 1, 'lost ' + h.lost);
  check('  and kills a bare spirit', d.s.outcome === 'dead' && d.s.deathCause === 'Rat', d.s.outcome + ' ' + d.s.deathCause);
  check('  a fooled enemy\'s swing lands on you as well', f.lost >= 1, 'lost ' + f.lost);
  check('  it glints, and can be parried: your ally reels, unhurt, and does not turn', !q.s.outcome && has(q.evs, 'glint') && has(q.evs, 'deflect') && q.a.stunT > 0 && q.a.hp === 5 && !(q.a.provokeT > 0), 'outcome=' + q.s.outcome + ' stun=' + q.a.stunT + ' hp=' + q.a.hp);
  const s = setup('brute'), rat = allyAt(s, 'rat', -60); rat.cd = 0; s.player.invuln = 0;
  const evs = run(s, null, null, 400);
  check('  with no enemies about, an ally never swings at you', !evs.some((e) => e.type === 'windup' && e.id === rat.id) && s.player.hp === s.player.maxHp);
  const bolt = (parry) => {
    const s = setup('spirit'), ar = allyAt(s, 'archer', -200); G.beginAttack(s, ar, 0);
    let pressed = false;
    const evs = run(s, () => { const pr = s.projs[0]; if (parry && !pressed && pr && s.player.x - pr.x < 40) { pressed = true; return { parry: true }; } }, () => !!s.outcome || s.t > 2.5, 900);
    return { s, evs };
  };
  const b0 = bolt(false), b1 = bolt(true);
  check('  an ally\'s bolt hits you too, and a parry claims it', b0.s.outcome === 'dead' && !b1.s.outcome && has(b1.evs, 'reflect'), b0.s.outcome + ' / ' + b1.s.outcome);
  const p = setup('brute'), al = allyAt(p, 'brute', 40);
  check('  your own blows still pass through your allies', !G.canHit('player', p.player.id, al) && !G.canHit('ally', -1, al));
}
{
  const s = setup('brute'), v0 = s.player.speed;
  const s2 = setup('brute'); grant(s2, 'lightstep');
  const host = G.makePlayerHost(s2, 'brute', 640, 400, null, null);
  check('Light Step: hosts move 15% faster', Math.abs(host.speed / v0 - 1.15) < 1e-6, (host.speed / v0).toFixed(3) + 'x');
}
{
  // Hunger: every husk wakes at full HP, however faded (no extra max HP)
  const take = (perk, t) => {
    const s = setup('spirit'); if (perk) grant(s, 'hunger');
    const h = { id: 999, body: 'brute', elite: null, x: 640, y: 400, facing: 0, r: 16, t, max: 4, born: 0 };
    s.husks.push(h); G.possess(s, h); return s.player;
  };
  const faded = take(true, 0.4), fadedBase = take(false, 0.4), fresh = take(true, 4);
  check('Hunger: a nearly faded husk wakes at full HP', faded.hp === faded.maxHp && fadedBase.hp < fadedBase.maxHp, faded.hp + '/' + faded.maxHp + ' vs ' + fadedBase.hp + '/' + fadedBase.maxHp + ' without');
  check('  and gains no extra max HP', faded.maxHp === fadedBase.maxHp && fresh.maxHp === PZ.BODIES.brute.hp, faded.maxHp + ' / ' + fresh.maxHp);
}
{
  // Mirror: every husk fades like any other, but never disappears; spent, it wakes at 1 HP (Hunger: whole)
  const kept = (perks, byEnemy) => {
    const s = setup('brute'); for (const id of perks) grant(s, id);
    const br = enemy(s, 'brute', 60, 0); G.kill(s, br, byEnemy ? enemy(s, 'bomber', 200, 0) : s.player);
    const h = s.husks.find((x) => x.body === 'brute');
    run(s, () => ({ wait: true }), null, Math.round((s.bal.huskTime + 1.5) / PZ.BALANCE_BASE.step));
    const still = s.husks.indexOf(h) >= 0;
    if (still) { s.player.alive = false; s.player = G.makePlayerHost(s, 'spirit', h.x, h.y, null, null); G.possess(s, h); }
    return { still, hp: still ? s.player.hp : 0, max: still ? s.player.maxHp : 0, t: h.t };
  };
  const m = kept(['mirror']), mh = kept(['mirror', 'hunger']), none = kept([]), foe = kept(['mirror'], true), foeNone = kept([], true);
  check('Mirror: a husk of your kill fades but stays', m.still && m.t === 0 && !none.still, 'kept=' + m.still + ' t=' + m.t + ' without=' + none.still);
  check('  so does one an enemy killed', foe.still && foe.t === 0 && !foeNone.still, 'kept=' + foe.still + ' t=' + foe.t + ' without=' + foeNone.still);
  check('  spent, it wakes at 1 HP', m.hp === 1, m.hp + '/' + m.max);
  check('  with Hunger, it wakes whole', mh.hp === mh.max && mh.max === PZ.BODIES.brute.hp, mh.hp + '/' + mh.max);
}
{
  // Wraith Touch kills 1-HP enemies on touch; with Poltergeist (the wraith resonance), 2-HP ones, in one touch
  const touch = (polter, hp) => {
    const s = setup('spirit'); grant(s, 'wraith'); if (polter) s.mods.poltergeist = true;
    const e = enemy(s, 'hound', 20, 0); e.speed = 0; e.cd = 99; e.hp = hp;
    s.player.invuln = 5; run(s, () => ({ mx: 0, my: 0 }), null, 2);
    return e;
  };
  check('Wraith Touch: one touch kills a 1-HP enemy', !touch(false, 1).alive);
  check('  but not a 2-HP one', touch(false, 2).alive);
  check('  with Poltergeist, one touch kills a 2-HP enemy', !touch(true, 2).alive);
  const e3 = touch(true, 3);
  check('  a 3-HP one only takes Poltergeist\'s 1', e3.alive && e3.hp === 2, 'hp=' + e3.hp);
}
{
  // Shrapnel: Grand Entrance's shockwave flings its 6 bolts, as an explosion does
  const enter = (perks) => {
    const s = setup('spirit'); grant(s, ...perks);
    const e = enemy(s, 'rat', 30, 0); G.kill(s, e, s.player);
    const h = s.husks[s.husks.length - 1];
    G.possess(s, h);
    return s.projs.filter((p) => p.alive && p.team === 'player').length;
  };
  const both = enter(['entrance', 'shrapnel']), alone = enter(['entrance']);
  check('Shrapnel: Grand Entrance\'s shockwave flings 6 bolts', both === 6 && alone === 0, 'bolts ' + both + ', without Shrapnel ' + alone);
}
{
  const r = parryBrute('spirit', ['spite']);
  check('En Garde: a spirit parry readies more damage on your next strike', r.s.spiteReady === true && !r.br.painMark, 'ready=' + r.s.spiteReady);
  const h = parryBrute('rat', ['spite']);
  G.beginAttack(h.s, h.p, 0);
  check('  so does a host parry, and the next strike carries it (once)', h.p.strikeBonus === PZ.BALANCE_BASE.spiteDmg && !h.s.spiteReady, 'bonus=' + h.p.strikeBonus);
  const n = parryBrute('rat', []);
  check('  without En Garde, a parry readies nothing', !n.s.spiteReady);
}
{
  const r = parryBrute('rat', ['misdirect']);
  check('Misdirect: the parried enemy hunts its own kind for 6 s+', r.br.provokeT > 6 && r.br.misdirected, 'provokeT=' + r.br.provokeT.toFixed(2));
}
{
  const s = setup('bomber'); grant(s, 'payload');
  const R0 = PZ.BODIES.bomber.attack.R;
  check('Payload: bomber host blast is 30% wider', Math.abs(s.player.atk.R - R0 * 1.3) < 1e-6, 'R=' + s.player.atk.R.toFixed(1));
  run(s, (s, i) => (i === 3 ? { attack: true } : null), () => s.player.body === 'spirit' || s.t > 2, 900);
  check('  and you leave your own blast with 1 s of grace', s.player.body === 'spirit' && s.player.invuln > 0.8, 'invuln=' + s.player.invuln.toFixed(2));
}
{
  const s = setup('brute'); grant(s, 'lantern');
  s.husks.push({ id: 7, body: 'rat', elite: null, x: 700, y: 400, facing: 0, r: 11, t: 2.5, max: 2.5, born: 0 });
  s.husks.push({ id: 8, body: 'rat', elite: null, x: 1100, y: 400, facing: 0, r: 11, t: 2.5, max: 2.5, born: 0 });
  run(s, () => null, () => s.t > 1, 900);
  const near = s.husks.find((h) => h.id === 7), far = s.husks.find((h) => h.id === 8);
  check('Grave Lantern: husks within reach of you do not fade; far ones do', near && far && near.t === 2.5 && far.t < 1.6, 'near=' + (near ? near.t.toFixed(2) : '-') + ' far=' + (far ? far.t.toFixed(2) : '-'));
}
{
  // Black Tongue: your host's own bolts deal +1 (an archer's bolt, a hydra's quills)
  const bolt = (body, relic) => {
    const s = setup(body); if (relic) grant(s, 'tongue');
    G.beginAttack(s, s.player, 0);
    run(s, () => ({ wait: true }), () => s.projs.some((p) => p.team === 'player'), 300);
    const ps = s.projs.filter((p) => p.team === 'player');
    return ps.length ? Math.min(...ps.map((p) => p.dmg)) + '/' + Math.max(...ps.map((p) => p.dmg)) : 'none';
  };
  check('Black Tongue: your host\'s bolts deal +1', bolt('archer', false) === '1/1' && bolt('archer', true) === '2/2' && bolt('quillback', true) === '2/2',
    'archer ' + bolt('archer', false) + ' -> ' + bolt('archer', true) + ', hydra ' + bolt('quillback', true));
}
{
  const s = setup('spirit'); grant(s, 'tongue');
  // rats stand behind the archer: the bolt you send back goes through it and on into them
  const ar = enemy(s, 'archer', 300, 0); const r1 = enemy(s, 'rat', 360, 4); const r2 = enemy(s, 'rat', 420, -4);
  r1.stunT = r2.stunT = 99;
  G.beginAttack(s, ar, Math.PI);
  let pressed = false;
  run(s, () => {
    if (s.projs.length && !ar.stunT) ar.stunT = 99; // hold still once it has loosed (kiting archers strafe out of the line)
    if (!pressed && arriving(s, 0.05)) { pressed = true; return { parry: true }; }
  }, () => pressed && s.t > 2, 900);
  check('Black Tongue: a parried bolt pierces the archer and both rats behind it', !ar.alive && !r1.alive && !r2.alive, 'archer=' + ar.alive + ' rat1=' + r1.alive + ' rat2=' + r2.alive);
}
{
  // a Warden host's shield spits back the bolts it blocks (+1, as a parry); Black Tongue adds +1 and pierce
  const shieldShot = (relic, dx) => {
    const s = setup('warden'); if (relic) grant(s, 'tongue');
    s.player.facing = 0;
    const ar = enemy(s, 'archer', dx, 0, 'armored');
    G.beginAttack(s, ar, dx > 0 ? Math.PI : 0);
    const evs = run(s, () => { if (s.projs.length && !ar.stunT) ar.stunT = 99; const p = s.player; return { ax: p.x + 100, ay: p.y }; }, () => s.t > 2, 900);
    return { s, ar, evs };
  };
  const a = shieldShot(true, 300);
  const b = shieldShot(false, 300);
  check('a Warden host\'s shield throws a frontal bolt back into the archer', b.s.player.hp === b.s.player.maxHp && has(b.evs, 'block') && b.ar.hp < b.ar.maxHp, 'you ' + b.s.player.hp + '/' + b.s.player.maxHp + ' archer ' + b.ar.hp + '/' + b.ar.maxHp);
  check('  with Black Tongue it hits 1 harder', a.s.player.hp === a.s.player.maxHp && a.ar.hp === b.ar.hp - 1, 'archer ' + a.ar.hp + ' vs ' + b.ar.hp);
  const c = shieldShot(true, -300);
  check('  and a bolt from behind still lands', c.s.player.hp < c.s.player.maxHp && c.ar.hp === c.ar.maxHp, 'you ' + c.s.player.hp + ' archer ' + c.ar.hp);
}
{
  // Black Tongue + Riposte: a riposted bolt pierces the archer and the rats behind it
  const ripo = (relic) => {
    const s = setup('brute'); grant(s, 'riposte'); if (relic) grant(s, 'tongue');
    const ar = enemy(s, 'archer', 300, 0); const r1 = enemy(s, 'rat', 360, 4); const r2 = enemy(s, 'rat', 420, -4);
    r1.stunT = r2.stunT = 99;
    G.beginAttack(s, ar, Math.PI);
    let pressed = false;
    run(s, () => {
      if (s.projs.length && !ar.stunT) ar.stunT = 99;
      const pr = s.projs.find((q) => q.team === 'enemy');
      if (!pressed && pr && Math.abs(pr.x - s.player.x) < 170) { pressed = true; return { attack: true, ax: 940, ay: 400 }; }
      return { ax: 940, ay: 400 };
    }, () => pressed && s.t > 2.5, 1200);
    return [ar.alive, r1.alive, r2.alive];
  };
  const w = ripo(true), wo = ripo(false);
  check('Black Tongue: a riposted bolt pierces the archer and both rats behind it', !w[0] && !w[1] && !w[2], 'with ' + w + ' / without ' + wo);
  check('  without the Tongue it stops at the first', !wo[0] && wo[1] && wo[2], 'without ' + wo);
}
{
  // Death Knell: the third kill in a chain stuns every enemy near you, and cuts their wind-ups short
  const s = setup('brute'); grant(s, 'knell');
  const near = enemy(s, 'hound', 200, 0), far = enemy(s, 'hound', 560, 0);
  const boss = G.makeEntity(s, 'mother', 640, 200, 'enemy'); G.computeAtk(s, boss);
  G.beginAttack(s, near, Math.PI); G.beginAttack(s, far, Math.PI);
  const rats = [1, 2, 3].map((i) => enemy(s, 'rat', -100, i * 30));
  const evs = [];
  G.kill(s, rats[0], s.player); G.kill(s, rats[1], s.player);
  run(s, null, () => true, 1, evs);
  check('Death Knell: two kills do not toll', !has(evs, 'knell') && near.state === 'windup');
  G.kill(s, rats[2], s.player);
  run(s, null, () => true, 1, evs);
  check('  the third tolls: an enemy near you is stunned, marked, and its wind-up cut short', has(evs, 'knell') && near.state === 'move' && near.stunT > 1.4 && near.painMark, 'state=' + near.state + ' stun=' + (near.stunT || 0).toFixed(2) + ' marked=' + near.painMark);
  check('  one beyond its reach is not, and neither is a boss', far.state === 'windup' && !(boss.stunT > 0), 'far=' + far.state + ' boss stun=' + boss.stunT);
}
{
  // a broken chain starts over
  const s = setup('brute'); grant(s, 'knell');
  const rats = [1, 2, 3].map((i) => enemy(s, 'rat', -100, i * 30));
  const evs = [];
  G.kill(s, rats[0], s.player); G.kill(s, rats[1], s.player);
  const t0 = s.t;
  run(s, () => ({ wait: true }), () => s.t > t0 + PZ.BALANCE_BASE.knellWindow + 0.3, 3000, evs);
  G.kill(s, rats[2], s.player);
  run(s, null, () => true, 1, evs);
  check('  kills spaced wider than the chain window do not toll', !has(evs, 'knell'));
}
{
  // Hollow Bones takes 1 max HP from hosts born with 3 or more; small bodies are spared
  const hosts = {};
  for (const b of ['brute', 'hound', 'rat']) {
    const s = setup('spirit'); grant(s, 'hollowbones');
    const hk = { id: 99, body: b, elite: null, x: 640, y: 400, facing: 0, r: PZ.BODIES[b].r, t: 9, max: 9, born: 0 };
    s.husks.push(hk); G.possess(s, hk);
    hosts[b] = s.player.maxHp;
  }
  check('Hollow Bones: a brute host has 4 max HP; a hound keeps 2 and a rat 1', hosts.brute === 4 && hosts.hound === 2 && hosts.rat === 1, JSON.stringify(hosts));
}
{
  const s = setup('bomber'); grant(s, 'baresoul');
  run(s, (s, i) => (i === 3 ? { attack: true } : null), () => s.player.body === 'spirit' || s.t > 2, 900);
  check('Bare Soul: ejection grace is 30% shorter', s.player.body === 'spirit' && s.player.invuln <= PZ.BALANCE_BASE.ejectInvuln * 0.7 + 1e-6 && s.player.invuln > PZ.BALANCE_BASE.ejectInvuln * 0.5, 'invuln=' + s.player.invuln.toFixed(2));
}
{
  const s = setup('brute');
  const e = enemy(s, 'hound', 200, 0, 'broodladen');
  G.kill(s, e, s.player);
  for (const r of s.raises.slice()) G.landRaise(s, r); // they climb out of their rings
  const rats = s.entities.filter((x) => x.alive && x.body === 'rat' && x.team === 'enemy').length;
  check('Brood-laden: spills two rats when it dies', rats === 2, 'rats=' + rats);
  const e2 = enemy(s, 'hound', -200, 0, 'fleeting');
  G.kill(s, e2, s.player);
  const h = s.husks.find((x) => x.body === 'hound' && x.elite === 'fleeting');
  check('Fleeting: its husk lasts at most 1 s', h && h.t <= 1, 'husk t=' + (h ? h.t : '-'));
  check('  and Brood-laden never appears in act 1', PZ.eliteKeys(1).indexOf('broodladen') < 0 && PZ.eliteKeys(2).indexOf('broodladen') >= 0);
}

{
  // Stopped Clock: a parry 0.17 s before impact is too early without it, in time with it; and it doubles the
  // window (0.125 -> 0.25 s), so even 0.23 s early is caught (it was 0.2 s at x1.6)
  const tryIt = (relic, at) => {
    const s = setup('spirit'); if (relic) grant(s, 'clock');
    const b = enemy(s, 'bomber', 55, 0);
    G.beginAttack(s, b, Math.PI);
    let pressed = false;
    const evs = run(s, () => { if (!pressed && b.state === 'windup' && remaining(b) <= at) { pressed = true; return { parry: true }; } }, () => !b.alive && s.t > 1.8, 900);
    return !s.outcome && has(evs, 'deflect');
  };
  check('Stopped Clock: a parry 0.17 s early is caught with it, and too early without', tryIt(true, 0.17) && !tryIt(false, 0.17));
  check('  it doubles the window: 0.23 s early is caught too', tryIt(true, 0.23));
}
{
  // Leaden Hand: a whiffed parry takes twice as long to come back
  const s = setup('spirit'); grant(s, 'leaden');
  run(s, (s, i) => (i === 40 ? { parry: true } : null), () => s.parryCd > 0, 120);
  check('Leaden Hand: the parry cooldown is doubled', Math.abs(s.parryCd - PZ.BALANCE_BASE.parryCooldown * 2) < 0.05, 'cd=' + s.parryCd.toFixed(2));
}

// ---------------------------------------------------------------- the next update's perks
// a husk to hand: kill an enemy `dx` from you (as you, so it is yours)
const huskAt = (s, body, dx, dy) => { const e = enemy(s, body, dx, dy || 0); G.kill(s, e, s.player); return s.husks[s.husks.length - 1]; };
{
  // Carrion: while the swap recharges, a host eats the husk: +1 HP, and the recharge is 3 s shorter
  const eat = (perks, opts) => {
    const s = setup('brute'); grant(s, ...perks);
    if (opts.tether) s.mods.noSwap = true;
    const p = s.player; p.hp = opts.hp || 3; p.rot = 4; s.swapCd = opts.cd;
    const h = huskAt(s, 'rat', 12);
    const evs = run(s, (s, i) => (i === 1 ? { possess: true } : {}), null, 20);
    return { s, p: s.player, h, evs, gone: s.husks.indexOf(h) < 0, cd: s.swapCd };
  };
  const a = eat(['carrion'], { cd: 5 });
  check('Carrion: swap recharging, E on a husk eats it', a.gone && a.p.body === 'brute' && has(a.evs, 'devour'), 'body=' + a.p.body + ' gone=' + a.gone);
  check('  your host heals 1, and the recharge is 3 s shorter', a.p.hp === 4 && Math.abs(a.cd - (5 - 3)) < 0.1, 'hp=' + a.p.hp + ' cd=' + a.cd.toFixed(2));
  check('  (its rot carries on: that was the old Carrion)', a.p.rot > 3.9, 'rot=' + a.p.rot.toFixed(2));
  const a2 = eat(['carrion'], { cd: 2 });
  check('  a bite with less than 3 s to go: the swap is ready at once', a2.gone && a2.cd === 0, 'cd=' + a2.cd.toFixed(2));
  const a3 = eat(['carrion'], { cd: 5, hp: 5 });
  check('  at full HP it still eats, for the recharge', a3.gone && a3.p.hp === 5 && Math.abs(a3.cd - 2) < 0.1, 'hp=' + a3.p.hp + ' cd=' + a3.cd.toFixed(2));
  check('  a hopper perk now', PZ.PERK_BY_ID.carrion.tag === 'hopper');
  const b = eat(['carrion'], { cd: 0 });
  check('  swap ready: E swaps as always', b.p.body === 'rat' && !has(b.evs, 'devour'), 'body=' + b.p.body);
  const c = eat([], { cd: 5 });
  check('  without it: nothing happens', !c.gone && c.p.body === 'brute' && c.p.hp === 3, 'gone=' + c.gone + ' hp=' + c.p.hp);
  const d = eat(['carrion'], { cd: 0, tether: true });
  check('  Tether (never swaps): it always eats', d.gone && d.p.body === 'brute' && d.p.hp === 4, 'body=' + d.p.body + ' hp=' + d.p.hp);
}
{
  // Pyre: a husk that fades unworn bursts for 1
  const burn = (perks, wear) => {
    const s = setup('brute'); grant(s, ...perks);
    const h = huskAt(s, 'rat', 300);
    const br = enemy(s, 'brute', 300, 50); br.speed = 0;
    if (wear) { s.player.x = s.player.px = h.x - 20; s.player.y = s.player.py = h.y; }
    const evs = run(s, (s, i) => (wear && i === 1 ? { possess: true } : {}), () => s.t > s.bal.huskTime + 0.5, 2000);
    return { br, evs, s };
  };
  const a = burn(['pyre']), b = burn([]), c = burn(['pyre'], true);
  check('Pyre: a husk fades unworn and bursts: 1 to what stands by it', a.br.hp === a.br.maxHp - 1 && a.evs.some((e) => e.type === 'blast' && e.player), 'brute ' + a.br.hp + '/' + a.br.maxHp);
  check('  without it, the husk just fades', b.br.hp === b.br.maxHp && !b.evs.some((e) => e.type === 'blast'));
  check('  a husk you wear never bursts', c.s.player.body === 'rat' && !c.evs.some((e) => e.type === 'blast'), 'body=' + c.s.player.body);
}
{
  // Soul Leap: a host swaps from afar, to the husk nearest your aim
  const leap = (perks, dx, aimX, other) => {
    const s = setup('brute'); grant(s, ...perks);
    const h = huskAt(s, 'rat', dx);
    if (other) huskAt(s, 'hound', other);
    run(s, (s, i) => (i === 1 ? { possess: true, ax: aimX, ay: 400 } : { ax: aimX, ay: 400 }), null, 20);
    return { s, p: s.player, h };
  };
  const a = leap(['leap'], 200, 840);
  check('Soul Leap: a husk 200 px away, aimed at: you swap into it', a.p.body === 'rat' && Math.abs(a.p.x - a.h.x) < 2, 'body=' + a.p.body);
  check('  the swap still costs its cooldown', a.s.swapCd > 0);
  check('  250 px away: out of reach', leap(['leap'], 250, 890).p.body === 'brute');
  check('  without it, 200 px is too far', leap([], 200, 840).p.body === 'brute');
  const b = leap(['leap'], 180, 440, -180);
  check('  two in reach: it takes the one you aim at', b.p.body === 'hound', 'body=' + b.p.body);
}
{
  // Death Throes: your dying host strikes once more toward your aim, at full damage
  const throes = (perks, dx) => {
    const s = setup('brute'); grant(s, ...perks);
    const hd = enemy(s, 'hound', dx, 0);
    run(s, null, null, 2); // (aiming right)
    const evs = [];
    G.kill(s, s.player, null, 'rot');
    for (const e of s.events) evs.push(e);
    return { s, hd, evs };
  };
  const a = throes(['throes'], 60);
  check('Death Throes: your brute rots away and swings once more: the hound (2 HP) dies', !a.hd.alive && a.evs.some((e) => e.type === 'echo' && e.throes), 'hound hp=' + a.hd.hp);
  check('  and you are a spirit', a.s.player.body === 'spirit');
  check('  without it, the hound lives', throes([], 60).hd.alive);
  check('  the blow goes where you aim, not behind you', throes(['throes'], -60).hd.alive);
}
{
  // Pallbearer: the host you swap out of fights at your side for 5 s, then crumbles
  const pall = (perks) => {
    const s = setup('brute'); grant(s, ...perks);
    s.player.hp = 3;
    huskAt(s, 'rat', 12);
    const evs = run(s, (s, i) => (i === 1 ? { possess: true } : {}), () => s.player.body === 'rat', 20);
    const ally = s.entities.find((e) => e.alive && e.team === 'ally' && e.body === 'brute');
    const at = evs.filter((e) => e.type === 'blast').length;
    run(s, null, () => s.t > s.bal.pallbearerTime + 0.5, 2000, evs);
    return { s, ally, evs, at };
  };
  const a = pall(['pallbearer']);
  check('Pallbearer: swap out of a brute: it stands at your side, as hurt as you left it', a.ally && a.ally.hp === 3, a.ally ? 'hp=' + a.ally.hp : 'no ally');
  check('  after 5 s it crumbles, leaving no husk', a.ally && !a.ally.alive && !a.s.husks.some((h) => h.body === 'brute') && has(a.evs, 'crumble'));
  check('  without it, the brute crumbles at once', !pall([]).ally);
  const b = pall(['pallbearer', 'haunt']);
  check('  with Haunt, it blows when it crumbles, not when you leave', b.at === 0 && b.evs.filter((e) => e.type === 'blast').length === 1, 'at swap ' + b.at + ', total ' + b.evs.filter((e) => e.type === 'blast').length);
}

{
  // Concussion: every stun you cause lasts 1 s longer
  const stunned = (perks) => {
    const s = setup('spirit'); grant(s, ...perks);
    const br = enemy(s, 'brute', 70, 0); G.beginAttack(s, br, Math.PI);
    let pressed = false, t0 = null;
    run(s, () => { if (!pressed && br.state === 'windup' && remaining(br) <= 0.05) { pressed = true; return { parry: true }; } },
      () => { if (t0 === null && s.player.parryHit) t0 = s.t; return t0 !== null && !(br.stunT > 0); }, 3000);
    return s.t - t0;
  };
  const a = stunned(['concussion']), b = stunned([]);
  check('Concussion: a parried brute reels 1 s longer', Math.abs(a - b - 1) < 0.05, a.toFixed(2) + ' s vs ' + b.toFixed(2) + ' s');
  const s = setup('brute'); grant(s, 'knell', 'concussion');
  const rats = [0, 1, 2].map((i) => enemy(s, 'rat', 200, -60 + 60 * i)), far = enemy(s, 'hound', 120, 0);
  for (const r of rats) G.kill(s, r, s.player);
  check('  a Death Knell stuns 1 s longer', Math.abs(far.stunT - s.bal.knellStun - 1) < 0.01, 'stun ' + (far.stunT || 0).toFixed(2));
}

{
  // Headhunter: the Keyholder pays 1 essence for each enemy still standing (up to 5)
  const hunt = (perks, others) => {
    const s = setup('brute'); grant(s, ...perks);
    const k = enemy(s, 'rat', 40, 0); k.keyholder = true;
    for (let i = 0; i < others; i++) enemy(s, 'rat', -200, -150 + i * 50);
    const e0 = s.stats.essence;
    G.kill(s, k, s.player);
    return s.stats.essence - e0;
  };
  const base = hunt([], 3);
  check('Headhunter: kill the Keyholder with 3 others standing: +3 essence', hunt(['headhunter'], 3) - base === 3, '+' + (hunt(['headhunter'], 3) - base));
  check('  with 7 standing: +5 (its most)', hunt(['headhunter'], 7) - hunt([], 7) === 5);
  check('  killed last: nothing extra', hunt(['headhunter'], 0) === hunt([], 0));
}

{
  // Juggernaut (dash form): through a dash and its recovery, every hit on your host is parried, blasts included
  const blastAt = (perks, when) => {
    const s = setup('hound'); grant(s, ...perks);
    const p = s.player, hp0 = p.hp;
    let boomed = false;
    const evs = run(s, (s, i) => {
      if (!boomed && when(s.player)) { boomed = true; G.blast(s, s.player.x, s.player.y, 115, 3, 260, null, 'enemy', -1); }
      return i === 1 ? { attack: true, ax: 1000, ay: 400 } : { ax: 1000, ay: 400 };
    }, () => boomed && s.t > 0.6, 600);
    return { s, p: s.player, hp0, evs, boomed };
  };
  const mid = (p) => p.state === 'strike';
  const a = blastAt(['juggernaut'], mid);
  check('Juggernaut: a bomb goes off on your hound mid-dash: parried, unhurt', a.boomed && a.p.body === 'hound' && a.p.hp === a.hp0 && has(a.evs, 'deflect'), a.p.body + ' ' + a.p.hp + '/' + a.hp0);
  const b = blastAt([], mid);
  check('  without it, the blast kills the hound', b.boomed && b.p.body === 'spirit', b.p.body);
  const c = blastAt(['juggernaut'], (p) => p.state === 'recover');
  check('  in the recovery after the dash: parried too', c.boomed && c.p.body === 'hound' && has(c.evs, 'deflect'), c.p.body);
  let dashed = false;
  const d = blastAt(['juggernaut'], (p) => { if (p.state !== 'move') dashed = true; return dashed && p.state === 'move'; });
  check('  once the dash is over, a blast hurts again', d.boomed && d.p.body === 'spirit', d.p.body);
  // a blow mid-dash: the attacker is stunned, and your next strike is ready at once (a parry)
  const s = setup('lancer'); grant(s, 'juggernaut');
  const br = enemy(s, 'brute', 0, 300);
  let hit = false;
  run(s, (s, i) => {
    if (!hit && s.player.state === 'strike') { hit = true; G.damage(s, s.player, 2, br, 0, -1, 330, { atk: true }); }
    return i === 1 ? { attack: true, ax: 1100, ay: 400 } : { ax: 1100, ay: 400 };
  }, () => hit, 600);
  check('  a brute\'s blow mid-dash: parried (it is stunned, your strike is ready)', s.player.hp === s.player.maxHp && br.stunT > 0 && s.player.cd === 0, 'hp ' + s.player.hp + ' stun ' + (br.stunT || 0).toFixed(2) + ' cd ' + s.player.cd);
  const bolt = (perks) => {
    const s = setup('lancer'); grant(s, ...perks);
    const ar = enemy(s, 'archer', 300, 0);
    let shot = false;
    run(s, (s, i) => {
      if (!shot && s.player.state === 'strike') { shot = true; const pr = G.spawnProj(s, s.player.x + 40, 400, Math.PI, 900, 6, 1, 'enemy', ar.id, 80); }
      return i === 1 ? { attack: true, ax: 1100, ay: 400 } : { ax: 1100, ay: 400 };
    }, () => shot && s.t > 0.5, 600);
    return s.player;
  };
  const bj = bolt(['juggernaut']), bn = bolt([]);
  check('  a bolt mid-dash: parried back, your lancer unhurt', bj.hp === bj.maxHp, bj.hp + '/' + bj.maxHp);
  check('  without it, the bolt hurts', bn.hp < bn.maxHp, bn.hp + '/' + bn.maxHp);
}

{
  // Millstone: your host's attacks deal double damage, bonuses added first; they recover half as fast
  const hitFor = (perks) => {
    const s = setup('rat'); grant(s, ...perks);
    const br = enemy(s, 'brute', 60, 0); br.maxHp = 20; br.hp = 9; // below half: Executioner's +1 applies
    G.damage(s, br, s.player.atk.dmg, s.player, 1, 0, 0, { atk: true });
    return { dealt: 9 - br.hp, cd: s.player.atk.cd };
  };
  const plain = hitFor([]), mill = hitFor(['millstone']), both = hitFor(['millstone', 'executioner']);
  check('Millstone: a rat\'s bite deals 2 instead of 1', plain.dealt === 1 && mill.dealt === 2, plain.dealt + ' -> ' + mill.dealt);
  check('  bonuses are added, then doubled: (1 + Executioner 1) x 2 = 4', both.dealt === 4, 'dealt ' + both.dealt);
  check('  its attacks recover half as fast', Math.abs(mill.cd - plain.cd * 2) < 1e-9, plain.cd + ' -> ' + mill.cd);
  // Quicksilver: attacks recover twice as fast (no cost)
  const hurt = (perks) => {
    const s = setup('brute'); grant(s, ...perks);
    const rat = enemy(s, 'rat', 40, 0);
    G.damage(s, s.player, 1, rat, -1, 0, 0, { atk: true });
    return { lost: s.player.maxHp - s.player.hp, cd: s.player.atk.cd };
  };
  const q = hurt(['quicksilver']), q0 = hurt([]);
  check('Quicksilver: attacks recover twice as fast', Math.abs(q.cd - q0.cd / 2) < 1e-9, q0.cd + ' -> ' + q.cd);
  check('  and a rat\'s bite still costs your host just 1', q.lost === 1 && q0.lost === 1, q.lost + ' vs ' + q0.lost);
  // both in one run: double damage, the cooldowns cancel out
  const s2 = setup('rat'); grant(s2, 'millstone', 'quicksilver');
  const base = PZ.BODIES.rat.attack;
  check('  Millstone and Quicksilver together: double damage at the usual pace', Math.abs(s2.player.atk.cd - base.cd) < 1e-9 && s2.mods.dmgMul === 2, 'cd ' + s2.player.atk.cd + ' dmgMul ' + s2.mods.dmgMul);
}

{
  // Soul Leap from the recovery after a swing (a swap may cut it short), and the target the screen marks
  const s = setup('brute'); grant(s, 'leap');
  const e = enemy(s, 'rat', 180, 0); G.kill(s, e, s.player);
  const h = s.husks[s.husks.length - 1];
  const far = enemy(s, 'hound', -170, 0); G.kill(s, far, s.player);
  check('Soul Leap: the marked husk is the one nearest your aim, in range', G.leapTarget(s, s.player, 900, 400) === h && G.leapTarget(s, s.player, 300, 400) !== h);
  let pressed = false, inRecover = false;
  run(s, (s, i) => {
    const p = s.player;
    if (i === 1) return { attack: true, ax: 900, ay: 400 };
    if (!pressed && p.state === 'recover') { pressed = true; inRecover = true; return { possess: true, ax: 900, ay: 400 }; }
    return { ax: 900, ay: 400 };
  }, () => s.player.body === 'rat' || s.t > 2, 600);
  check('  pressed in the recovery after a swing, the leap goes through', inRecover && s.player.body === 'rat', 'body=' + s.player.body);
}

{
  // your Bomber's explosion is its attack: "your attacks" perks apply to it, and once each
  const dealt = (...perks) => {
    const s = setup('bomber'); grant(s, ...perks);
    const br = enemy(s, 'brute', 50, 0); br.maxHp = br.hp = 40; br.stunT = 9;
    run(s, () => ({ attack: true, wait: true, ax: br.x, ay: br.y }), () => s.player.body === 'spirit', 400);
    return { n: 40 - br.hp, turned: br.provokeT > 0 };
  };
  const D = PZ.BODIES.bomber.attack.dmg, plain = dealt(), oss = dealt('ossify'), mill = dealt('millstone'), all = dealt('ossify', 'mercies', 'millstone');
  check('your Bomber\'s explosion takes "+damage" perks (Ossify)', plain.n === D && oss.n === D + 1, plain.n + ' -> ' + oss.n);
  check('  Millstone doubles it once, bonuses included', mill.n === D * 2 && all.n === (D + 2) * 2, mill.n + ', ' + all.n);
  check('  Provoke turns whoever it hits', dealt('provoke').turned && !plain.turned);
  const s = setup('brute'); grant(s, 'haunt', 'ossify');
  const br = enemy(s, 'brute', 60, 0); br.maxHp = br.hp = 40;
  G.kill(s, s.player, br, 'x');
  check('  Haunt\'s explosion is no attack: it stays at 1', 40 - br.hp === 1, 'dealt ' + (40 - br.hp));
}

summary('parry scenarios');
