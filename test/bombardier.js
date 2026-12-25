// Scripted scenarios for the Bombardier: the Bombs it throws, how they explode, and the perks that work on explosions.
// Usage: node test/bombardier.js
const { PZ, G, STEP, setup, enemy, run, remaining, has, check, grant, summary } = require('./harness');
const V = PZ.V, LOB = PZ.BODIES.bombardier.attack, BOM = PZ.BODIES.bomb.attack;
const bombs = (s) => s.entities.filter((e) => e.alive && e.thrownBy);
const near = (a, b, tol) => Math.abs(a - b) < (tol || 1e-6);

// an enemy Bombardier `dx` to your right throws once; runs until its Bomb lands
function thrown(body, dx, setupFn) {
  const s = setup(body), e = enemy(s, 'bombardier', dx, 0), evs = [];
  if (setupFn) setupFn(s, e);
  G.beginAttack(s, e, Math.PI);
  let t0 = null;
  run(s, null, () => { if (t0 === null && has(evs, 'lob')) t0 = s.t; return has(evs, 'bombland') || s.t > 4; }, 1500, evs);
  return { s, e, evs, b: bombs(s)[0], p: s.player, flight: s.t - t0 };
}
// you, a Bombardier, throw at each point of `at` in turn ([dx, dy] from where you stand)
function throwAt(at, perks, setupFn, until) {
  const s = setup('bombardier'), evs = []; grant(s, ...(perks || []));
  const o = setupFn ? setupFn(s) : {};
  let i = 0;
  run(s, () => {
    const q = at[Math.min(i, at.length - 1)], inp = { ax: 640 + q[0], ay: 400 + q[1] };
    if (i < at.length && s.player.state === 'move' && s.player.cd <= 0) { inp.attack = true; }
    if (evs.filter((e) => e.type === 'lob').length > i) i++;
    return inp;
  }, () => (until ? until(s, evs) : evs.filter((e) => e.type === 'bombland').length >= at.length) || s.t > 30, 6000, evs);
  return Object.assign({ s, evs, p: s.player, bs: bombs(s) }, o);
}

// ---------------------------------------------------------------- an enemy Bombardier
{
  const r = thrown('brute', 260);
  check('an enemy Bombardier throws a Bomb at you', r.b && r.b.body === 'bomb' && r.b.team === 'enemy' && V.dist(r.b.x, r.b.y, r.p.x, r.p.y) < 45, r.b ? V.dist(r.b.x, r.b.y, r.p.x, r.p.y).toFixed(0) + ' px from you' : 'none');
  check('  it lands ' + LOB.fly + ' s after the throw', near(r.flight, LOB.fly, 0.04), r.flight.toFixed(2) + ' s');
  check('  with no raise ring', !has(r.evs, 'raisemark'));
  check('  landing hurts nobody by itself', r.p.hp === r.p.maxHp);
  run(r.s, null, () => !r.b.alive || r.s.t > 8, 1500, r.evs);
  check('  close to you, it explodes as any Bomb does (' + BOM.dmg + ' damage)', !r.b.alive && r.p.hp === r.p.maxHp - BOM.dmg, r.p.hp + '/' + r.p.maxHp);
  check('  and leaves a Bomb\'s husk', r.s.husks.some((h) => h.body === 'bomb'));
}
{
  // it walks, exactly as a Bomb from the floor does
  const chase = (throwIt) => {
    const s = setup('brute'), p = s.player; p.x = p.px = 200; p.invuln = 99; let b;
    if (throwIt) { const e = enemy(s, 'bombardier', 300, 0); e.speed = 0; G.throwBomb(s, e, e.atk, Math.PI, 100); b = G.landRaise(s, s.raises[0]); } else { b = enemy(s, 'bomb', 200, 0); b.cd = 0; }
    b.x = b.px = 840; b.y = b.py = 400; b.ai.side = 1;
    const t0 = s.t; run(s, null, () => b.state === 'windup' || s.t - t0 > 8, 1500); return { t: s.t - t0, d: V.dist(b.x, b.y, p.x, p.y), state: b.state };
  };
  const a = chase(true), b = chase(false);
  check('landed far off, it walks to you and explodes', a.state === 'windup' && a.d <= BOM.R * 0.55 + 1, a.d.toFixed(0) + ' px off after ' + a.t.toFixed(2) + ' s');
  check('  as fast as any Bomb', near(a.t, b.t, 0.1), a.t.toFixed(2) + ' s, ' + b.t.toFixed(2) + ' s');
}
{
  // a pillar between you stops no throw
  const r = thrown('brute', 280, (s) => s.arena.obstacles.push({ kind: 'circle', x: 780, y: 400, r: 40 }));
  check('it throws over a pillar', r.b && V.dist(r.b.x, r.b.y, 640, 400) < 60);
  const s = setup('brute'), e = enemy(s, 'bombardier', 280, 0), evs = []; e.cd = 0; e.speed = 0;
  s.arena.obstacles.push({ kind: 'circle', x: 780, y: 400, r: 40 });
  run(s, null, () => has(evs, 'lob') || s.t > 3, 900, evs);
  check('  and chooses to, with no clear line to you', has(evs, 'lob'));
}
{
  const s = setup('brute'), e = enemy(s, 'bombardier', 280, 0); G.beginAttack(s, e, Math.PI); s.arena.pits.push({ kind: 'rect', x: 590, y: 350, w: 110, h: 100 }); s.player.y = s.player.py = 400; s.player.x = s.player.px = 560;
  const evs = []; run(s, null, () => has(evs, 'bombland') || s.t > 3, 900, evs); const b = bombs(s)[0];
  run(s, null, null, 30, evs);
  check('thrown at a pit, it lands on the edge', b && !b.fellInPit && !PZ.Physics.overPit(s, b));
}
{
  const s = setup('spirit'), e = enemy(s, 'bombardier', 260, 0), evs = []; G.beginAttack(s, e, Math.PI);
  run(s, () => { const b = bombs(s)[0]; return b && b.state === 'windup' && b.atk.windup * b.wmul - b.st < 0.06 ? { parry: true } : {}; }, () => has(evs, 'deflect') || s.outcome || s.t > 5, 1500, evs);
  check('a spirit can parry a thrown Bomb\'s explosion', has(evs, 'deflect') && !s.outcome, 'outcome=' + s.outcome);
}
{
  // its explosion hurts its own side, and one sets off the next
  const r = thrown('brute', 260); r.p.x = r.p.px = 200;
  const rat = enemy(r.s, 'rat', 0, 0); rat.x = r.b.x + 60; rat.y = r.b.y; r.e.cd = 99;
  G.kill(r.s, r.b, r.p);
  check('killed, it explodes on the spot, and hits its own side', !rat.alive);
}

// ---------------------------------------------------------------- how many
{
  const s = setup('brute'), e = enemy(s, 'bombardier', 260, 0), p = s.player; p.invuln = 99; e.speed = 0; e.x = e.px = 900;
  const spots = [[700, 100], [700, 250], [700, 550], [700, 700]], made = [];
  for (const [x, y] of spots) {
    const ang = Math.atan2(y - e.y, x - e.x), d = V.dist(x, y, e.x, e.y), k = s.raises.length;
    G.throwBomb(s, e, e.atk, ang, d); check('  (throw ' + (made.length + 1) + ' is in the air)', s.raises.length === k + 1);
    made.push(G.landRaise(s, s.raises[s.raises.length - 1]));
  }
  check('a fourth throw makes the oldest explode, and only it', made[0].state === 'windup' && made.slice(1).every((b) => b.state === 'move'), made.map((b) => b.state).join());
  check('they leave room for a Caller\'s rats', !!G.summonRat(s, 300, 300, 'enemy', e));
}

// ---------------------------------------------------------------- yours
{
  check('your Bombardier is as fast as the Bombs it throws', PZ.BODIES.bombardier.speed === PZ.BODIES.bomb.speed, PZ.BODIES.bombardier.speed + '');
  const flee = (wait) => { // a Bomb of yours goes off right beside you; you run after `wait` s
    const s = setup('bombardier'), p = s.player; G.throwBomb(s, p, p.atk, 0, 0); const b = G.landRaise(s, s.raises[0]);
    b.x = b.px = p.x + p.r + b.r; G.beginAttack(s, b, 0);
    run(s, () => ({ mx: s.realT >= wait ? -1 : 0, my: 0 }), () => !b.alive, 900); return p.alive && p.hp === p.maxHp;
  };
  check('  run at once and you get clear of one going off beside you', flee(0));
  const s = setup('brute'), e = enemy(s, 'bombardier', 600, 0); let top = 0;
  run(s, null, () => { top = Math.max(top, Math.hypot(e.vx, e.vy)); return s.t > 1; }, 400);
  check('  an enemy one only walks', top > 60 && top < 140, 'top speed ' + top.toFixed(0));
}
{
  // mobbed: one dropped at your own feet clears them off, and catches you as well
  const r = throwAt([[0, 0]], [], (s) => ({ foes: [[50, 30], [-50, 30], [0, -55]].map(([x, y]) => { const t = enemy(s, 'leech', x, y); t.speed = 0; return t; }) }), (s, evs) => evs.some((e) => e.type === 'blast'));
  check('dropped at your feet, it kills the 3 Leeches round you, and your host', r.foes.every((t) => !t.alive) && r.p.body === 'spirit', r.foes.filter((t) => !t.alive).length + ' killed, you ' + r.p.hp + '/' + r.p.maxHp);
}
{
  const r = throwAt([[200, 60]]), b = r.bs[0];
  check('your Bombardier throws to your cursor', b && b.team === 'ally' && V.dist(b.x, b.y, 840, 460) < 3, b ? b.x.toFixed(0) + ',' + b.y.toFixed(0) : 'none');
  const f = throwAt([[900, 0]]).bs[0];
  check('  and no farther than its range', f && near(f.x - 640, LOB.range, 2), f ? (f.x - 640).toFixed(0) : 'none');
  const l = throwAt([[290, 0]], ['reach']).bs[0], m = throwAt([[900, 0]], ['reach']).bs[0];
  check('  (Long Reach throws farther, not past your cursor)', near(l.x, 930, 2) && near(m.x - 640, LOB.range * PZ.PERK_BY_ID.reach.levels[0].v, 2), (m.x - 640).toFixed(0));
}
{
  const until = (s, evs) => evs.some((e) => e.type === 'blast');
  const r = throwAt([[60, 0]], [], (s) => { const t = enemy(s, 'brute', 110, 0); t.speed = 0; t.stunT = 99; return { t }; }, until);
  check('it explodes when an enemy is close, and hits it', r.t.hp === r.t.maxHp - BOM.dmg, r.t.hp + '/' + r.t.maxHp);
  check('  and you, if you stand in it (' + BOM.dmg + ' damage); it still counts as yours', r.evs.some((e) => e.type === 'hit' && e.player && e.amount === BOM.dmg) && r.evs.find((e) => e.type === 'blast').player === true, 'you are a ' + r.p.body);
}
{
  // a Bomb you threw, set off `dx` px from you with no enemy about; press: parry as it comes due
  const own = (dx, press, setupFn) => {
    const s = setup('bombardier'), evs = []; G.throwBomb(s, s.player, s.player.atk, 0, dx); const b = G.landRaise(s, s.raises[0]);
    if (setupFn) setupFn(s, b);
    const p = s.player, hp = p.hp; let pressed = false;
    if (press !== 'kill') G.beginAttack(s, b, 0);
    run(s, () => { if (press === 'parry' && !pressed && b.state === 'windup' && remaining(b) <= 0.05) { pressed = true; return { parry: true }; } }, () => has(evs, 'blast') || s.t > 3, 900, evs);
    return { s, evs, b, p, lost: hp - p.hp };
  };
  const far = own(BOM.R + 60), near2 = own(80), parried = own(80, 'parry');
  check('your own Bomb kills a full-health Bombardier (3 HP)', near2.s.player.body === 'spirit');
  check('clear of its explosion, you are unhurt', has(far.evs, 'blast') && far.lost === 0, 'lost ' + far.lost);
  check('  caught in it, you are hit', near2.lost === BOM.dmg, 'lost ' + near2.lost);
  check('  it glints, and you can parry it', has(parried.evs, 'glint') && has(parried.evs, 'deflect') && parried.lost === 0, 'lost ' + parried.lost);
  const quiet = own(150, 'kill');
  check('  it never targets you: with no enemy about it does not explode', !has(quiet.evs, 'blast') && quiet.b.alive);
  const shot = setup('bombardier'); G.throwBomb(shot, shot.player, shot.player.atk, 0, 80); const sb = G.landRaise(shot, shot.raises[0]), hp0 = shot.player.hp;
  G.kill(shot, sb, enemy(shot, 'rat', 400, 0));
  check('  killed by an enemy, its explosion can hit you too', shot.player.body === 'spirit' || shot.player.hp < hp0);
  const two = setup('bombardier'); const bs = [200, 240].map((d) => { G.throwBomb(two, two.player, two.player.atk, 0, d); return G.landRaise(two, two.raises[two.raises.length - 1]); });
  G.beginAttack(two, bs[0], 0); run(two, null, () => !bs[0].alive, 600);
  check('  it spares your other Bombs', !bs[0].alive && bs[1].alive && bs[1].hp === bs[1].maxHp);
}
{
  // Reaper's Rhythm: a thrown Bomb's kill is yours
  const bombKill = (reaper, hp) => { const s = setup('bombardier'); s.mods.reaper = reaper; G.throwBomb(s, s.player, s.player.atk, 0, 250); const b = G.landRaise(s, s.raises[0]), t = enemy(s, 'brute', 290, 0); t.hp = hp; s.player.cd = 3; G.beginAttack(s, b, 0); run(s, null, () => !b.alive, 600); return s.player.cd; };
  check('Reaper\'s Rhythm: its kill resets your cooldown; a mere hit does not', bombKill(true, 2) === 0 && bombKill(true, 5) > 1 && bombKill(false, 2) > 1);
}
{
  const r = throwAt([[150, 0]], [], (s) => { const t = enemy(s, 'brute', 420, 0); t.speed = 0; t.stunT = 99; return { t }; }, (s, evs) => evs.some((e) => e.type === 'blast'));
  check('yours walks to an enemy out of its reach, and explodes', r.t.hp === r.t.maxHp - BOM.dmg, r.t.hp + '/' + r.t.maxHp);
}
{
  const r = throwAt([[120, 0]], [], (s) => { const t = enemy(s, 'brute', 420, 0); t.speed = 0; t.stunT = 99; return { t }; });
  G.kill(r.s, r.bs[0], r.t); run(r.s, null, null, 2, r.evs);
  check('an enemy that kills it sets it off, for you', r.evs.some((e) => e.type === 'blast' && e.player));
  const p = throwAt([[120, 0]], ['heart', 'lightstep']).bs[0];
  check('it takes your max-HP and speed perks, as a Caller\'s rats do', p.maxHp === PZ.BODIES.bomb.hp + 1 && p.speed > PZ.BODIES.bomb.speed, p.maxHp + ' HP, speed ' + p.speed.toFixed(0));
}
{
  const s = setup('bombardier'), evs = []; grant(s, 'throes'); s.player.aim = 0; s.player.aimD = 200;
  G.kill(s, s.player, enemy(s, 'brute', 300, 300), 'x');
  run(s, null, () => bombs(s).length, 600, evs);
  check('Death Throes: a dying Bombardier throws once more', bombs(s).length === 1 && bombs(s)[0].team === 'ally');
}

// ---------------------------------------------------------------- explosions and the perks on them
{
  const R = (body, perks, act) => { const s = setup(body), evs = []; grant(s, ...perks); act(s); run(s, () => ({ ax: 700, ay: 400 }), () => has(evs, 'blast') || s.t > 3, 900, evs); const b = evs.find((e) => e.type === 'blast'); return b ? b.R : 0; };
  const own = (s) => G.beginAttack(s, s.player, 0), die = (s) => G.kill(s, s.player, null, 'x'), kill = (s) => G.kill(s, enemy(s, 'rat', 200, 0), s.player);
  const lob = (s) => { G.throwBomb(s, s.player, s.player.atk, 0, 200); const b = G.landRaise(s, s.raises[0]); G.beginAttack(s, b, 0); };
  for (const [what, body, perks, act] of [['your Bomb', 'bomb', [], own], ['a Bomb you threw', 'bombardier', [], lob], ['Haunt', 'brute', ['haunt'], die], ['Corpse Bloom', 'brute', ['bloom'], kill]]) {
    const a = R(body, perks, act), b = R(body, perks.concat('payload'), act);
    check('Payload: 30% larger for ' + what + ', once', a > 0 && near(b / a, 1.3, 1e-6), a.toFixed(0) + ' -> ' + b.toFixed(0));
  }
  const shock = (perks) => { const s = setup('spirit'), evs = []; grant(s, 'entrance', ...perks); s.husks.push({ id: 900, body: 'rat', elite: null, x: 640, y: 400, facing: 0, r: 11, t: 2, max: 2 }); G.possess(s, s.husks[0]); const b = s.events.find((e) => e.type === 'blast'); return b && b.R; };
  check('  but not for Grand Entrance (a shockwave)', shock([]) > 0 && shock([]) === shock(['payload']));
}
{
  const r = throwAt([[200, 0]], ['shrapnel']), b = r.bs[0];
  G.beginAttack(r.s, b, 0); run(r.s, null, () => !b.alive, 400, r.evs);
  check('Shrapnel: a Bomb you threw fires 6 bolts, yours', r.s.projs.filter((p) => p.team === 'player').length === 6, r.s.projs.length + ' bolts');
}
{
  const blasts = (body, act) => { const s = setup(body), evs = []; grant(s, 'echo'); act(s); run(s, null, () => s.t > 2.5, 900, evs); return evs.filter((e) => e.type === 'blast').length; };
  const own = blasts('bomb', (s) => G.beginAttack(s, s.player, 0));
  const lob = blasts('bombardier', (s) => { G.throwBomb(s, s.player, s.player.atk, 0, 200); G.beginAttack(s, G.landRaise(s, s.raises[0]), 0); });
  check('Echo repeats your Bomb\'s explosion, and a thrown one\'s', own === 2 && lob === 2, own + ', ' + lob);
}
{
  const fits = PZ.formBodies('blast');
  check('blast perks fit the Bomb and the Bombardier', fits.join() === 'bomb,bombardier', fits.join());
  check('the Caller appears from act II, the Bombardier from act III', PZ.ROSTER.indexOf('bombardier') >= 0 && PZ.BODIES.bombardier.act === 3 && PZ.BODIES.caller.act === 2);
}

summary('Bombardier scenarios');
