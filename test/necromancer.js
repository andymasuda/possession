// Scripted scenarios for the Necromancer (act III's final boss with bal.finalBoss = 'necro'): the
// procession, his living time, his champions (the beast, then the King), his last breath.
// Usage: node test/necromancer.js
const { PZ, G, run, has, check, summary } = require('./harness');
const V = PZ.V;
const NC = PZ.Necro.NECRO;

// the final floor: you in a sturdy host, out of the procession's way
function necroFloor(body, hp) {
  PZ.BALANCE_BASE.finalBoss = 'necro';
  const r = PZ.Run.newRun('necro-scn', 0);
  r.floor = 12; r.chain = ['rat', 'hound'];
  r.carry = { body: body || 'brute', hp: hp || 30, maxHp: 30, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  PZ.BALANCE_BASE.finalBoss = 'king';
  s.startPhase = false;
  const p = s.player; p.x = p.px = 640; p.y = p.py = 740; p.invuln = 0;
  return s;
}
const safe = (s) => () => { s.player.invuln = 1; return { wait: true }; };
const still = (s) => () => { s.player.invuln = 1; return { wait: false }; };
const strike = (s, e, n) => G.damage(s, e, n || 2, s.player, 0, -1, 0, { atk: true });
const ids = (evs, type, id) => evs.filter((e) => e.type === type && (id === undefined || e.id === id));
// down to the champion: kill carriers until the palanquin falls, then wait for the ring to open
function toPhase(s, ph) {
  const N = s.necro;
  if (N.phase < 2) { for (const sl of N.slots.slice(0, 6 - NC.pal.fallAt)) if (sl.unit && sl.unit.alive) G.kill(s, sl.unit, s.player); }
  run(s, safe(s), () => N.phase >= 2 && N.champ, 4000);
  if (ph >= 3) { G.damage(s, N.champ, 999, s.player, 0, -1, 0, {}); run(s, safe(s), () => N.phase >= 3 && N.champ, 4000); }
  if (ph >= 4) { G.damage(s, N.champ, 999, s.player, 0, -1, 0, {}); run(s, safe(s), () => N.phase >= 4, 2000); }
}

// ---------------------------------------------------------------- his dead are spared his spells
{
  // a soul-fire bolt loosed straight through one of his dead (out on the open floor, asleep: it holds still)
  const s = necroFloor('brute', 30), N = s.necro;
  const c = G.makeEntity(s, 'brute', 300, 650, 'enemy'); G.computeAtk(s, c); c.asleep = true;
  const hp0 = c.hp;
  const pr = G.spawnProj(s, c.x - 60, c.y, 0, 300, NC.bolt.r, 1, 'enemy', N.unit.id, 120);
  pr.life = 1; pr.live = true; pr.soul = true; pr.spareOwn = NC.spareOwn;
  run(s, safe(s), () => !pr.alive || pr.x > c.x + 80, 400);
  check('his soul-fire passes through his dead (his carriers fall only to you)', c.alive && c.hp === hp0 && pr.x > c.x + 40, 'hp ' + c.hp + '/' + hp0 + ' alive=' + c.alive);
  // parried, the bolt is yours: then it hits them
  const q = G.spawnProj(s, c.x - 60, c.y, 0, 300, NC.bolt.r, 1, 'enemy', N.unit.id, 120);
  q.life = 1; q.live = true; q.soul = true; q.spareOwn = NC.spareOwn;
  q.team = 'player'; q.ownerId = s.player.id; q.atk = true; // (parried: game.js claimBolt)
  run(s, safe(s), () => !q.alive, 400);
  check('  a bolt you turned does hit them', c.hp < hp0 || !c.alive, 'hp ' + c.hp + '/' + hp0);
}
{
  // his burst when a carrier falls, and on foot his flare: they spare every one of his dead
  const s = necroFloor('brute', 30), N = s.necro, n = N.unit;
  const foe = G.makeEntity(s, 'hound', n.x + 40, n.y, 'enemy'); G.computeAtk(s, foe);
  const hp0 = foe.hp;
  G.blast(s, n.x, n.y, NC.flare.R, 1, 340, n, 'enemy', n.id, { spare: (t) => t.team === 'enemy' });
  check('  his burst spares his dead (a hound beside him)', foe.alive && foe.hp === hp0, 'hp ' + foe.hp);
}

// ---------------------------------------------------------------- arrival
{
  const s = necroFloor('brute', 9), N = s.necro, n = N.unit;
  check('the Necromancer: carried in on his palanquin by six of his dead', N.phase === 1 && PZ.Necro.carriersAlive(N) === 6 && n.body === 'necro', 'carriers=' + PZ.Necro.carriersAlive(N));
  const off = N.slots.map((sl) => { const [x, y] = PZ.Necro.slotPos(N, sl.i); return V.dist(x, y, sl.unit.x, sl.unit.y); });
  check('  each carrier in its place under the poles', Math.max(...off) < 1, off.map((d) => d.toFixed(1)).join(' '));
  check('  you arrive whole', s.player.hp === s.player.maxHp);
  check('  his hall: no throne, four breakable pillars', !s.arena.throne && s.arena.obstacles.filter((o) => o.breakable).length === 4);
  check('  named on the bar', s.bossName === 'The Necromancer' && PZ.Bosses.label(s).indexOf('procession') >= 0);
  const hp0 = n.hp, evs = [];
  G.damage(s, n, 3, s.player, 0, -1, 0, { atk: true });
  check('  up there he is out of reach: blows clang off', n.hp === hp0);
  PZ.BALANCE_BASE.finalBoss = 'king';
  const r2 = PZ.Run.newRun('king-still', 0); r2.floor = 12; r2.carry = { body: 'brute', hp: 5, maxHp: 5, elite: null };
  const s2 = PZ.Run.beginFloor(r2);
  check('  (the Bone King is still the default)', !s2.necro && s2.bossUnits[0].body === 'king' && !!s2.arena.throne);
}

// ---------------------------------------------------------------- living time
{
  const s = necroFloor(), N = s.necro, evs = [];
  run(s, safe(s), () => s.t > 2, 1000, evs);
  const u0 = N.pal.u, t0 = s.t, f0 = ids(evs, 'soulfire').length;
  run(s, still(s), () => s.realT > 12, 3000, evs);
  check('standing still, the procession stops (his dead freeze)', Math.abs(N.pal.u - u0) < 0.02 && s.t - t0 < 0.3, 'du=' + (N.pal.u - u0).toFixed(3) + ' dt=' + (s.t - t0).toFixed(2));
  check('  but he does not: his soul-fire keeps coming', ids(evs, 'soulfire').length - f0 >= 2, 'casts=' + (ids(evs, 'soulfire').length - f0));
  // a bolt of his flies on living time
  const n = N.unit;
  const pr = G.spawnProj(s, 60, 785, 0, 200, 8, 1, 'enemy', n.id, 100); // (along the bottom wall: nothing in its way)
  pr.live = true; pr.soul = true; pr.life = 9;
  const x0 = pr.x;
  run(s, still(s), () => s.realT > 13, 400);
  check('  and it flies whether you move or not', pr.x - x0 > 150, 'moved ' + (pr.x - x0).toFixed(0));
}

// ---------------------------------------------------------------- the procession
{
  const s = necroFloor(), N = s.necro, p = s.player, evs = [];
  // stand beside a carrier: it swings at you as it passes
  const c = N.slots[3].unit;
  run(s, () => { p.invuln = 1; p.x = c.x; p.y = c.y + c.r + p.r + 6; return { wait: true }; }, () => ids(evs, 'windup', c.id).length > 0 || s.t > 4, 1000, evs);
  check('a carrier swings at you as you come close', ids(evs, 'windup', c.id).length > 0);
  // they face the way they carry him (a Warden's shield points ahead), and turn on you only to swing
  const w = N.slots.map((sl) => sl.unit).find((e) => e && e.alive && e.body === 'warden' && e.state === 'move' && e.id !== c.id);
  check('  carriers face the way they walk, not you', w && Math.abs(V.angDiff(w.facing, N.pal.h)) < 0.01, w ? 'off ' + V.angDiff(w.facing, N.pal.h).toFixed(2) : 'no warden');
  check('  and turn on you to swing', ids(evs, 'windup', c.id).length > 0 && Math.abs(V.angDiff(c.adir, Math.atan2(p.y - c.y, p.x - c.x))) < 0.6);
  // kill one: a ring opens in its place a while later, and a new carrier takes it up
  p.x = 640; p.y = 760;
  G.kill(s, N.slots[0].unit, p);
  check('  a fallen carrier leaves a husk (yours to take)', s.husks.some((h) => h.body === N.slots[0].body));
  const r0 = s.realT;
  run(s, safe(s), () => !!N.slots[0].pend || s.realT - r0 > NC.pal.reraise + 2, 3000);
  check('  he raises a new one into its place (after ' + NC.pal.reraise + ' s)', !!N.slots[0].pend && Math.abs(s.realT - r0 - NC.pal.reraise) < 0.3, 'after ' + (s.realT - r0).toFixed(2));
  run(s, safe(s), () => N.slots[0].unit && N.slots[0].unit.alive || s.realT - r0 > 14, 3000);
  check('  and it walks under the pole', N.slots[0].unit && N.slots[0].unit.alive && N.slots[0].unit.carrier === 0);
  // down to three: it falls
  for (const sl of N.slots.slice(0, 6 - NC.pal.fallAt)) if (sl.unit && sl.unit.alive) G.kill(s, sl.unit, p);
  run(s, safe(s), () => N.phase !== 1, 50, evs);
  check('at ' + NC.pal.fallAt + ' carriers left, the palanquin falls', has(evs, 'palfall') && N.pal.fallen);
  const left = s.entities.filter((e) => e.alive && e.team === 'enemy' && e.body !== 'necro');
  check('  the last ' + NC.pal.fallAt + ' fight on, on foot', left.length === NC.pal.fallAt && left.every((e) => !e.scriptMove && e.carrier === undefined), left.length + '');
  const tf = s.t;
  run(s, safe(s), () => N.phase === 2 || s.t - tf > 8, 4000, evs);
  const h = N.champ;
  check('  he kneels and raises a beast of bone from a ring', has(evs, 'champmark') && has(evs, 'champrise') && h && h.body === 'kingBeast' && N.phase === 2);
  check('  the bar follows the beast now', PZ.Bosses.bar(s)[0] === h.hp && PZ.Bosses.focus(s) === h);
}

// ---------------------------------------------------------------- he answers each fallen carrier
{
  const s = necroFloor('brute', 30), N = s.necro, n = N.unit, p = s.player, evs = [];
  run(s, safe(s), () => s.t > 1, 500);
  for (const sl of N.slots) sl.unit.cd = 99; // (his carriers hold their blows: only his burst can hurt you here)
  const R = NC.pal.retort.R;
  // stand just inside the burst's reach, ahead of the palanquin, and kill a carrier
  const near = () => { const h = N.pal.h; p.x = n.x + Math.cos(h) * (R - 30); p.y = n.y + Math.sin(h) * (R - 30); p.vx = p.vy = 0; };
  near(); p.invuln = 0;
  G.kill(s, N.slots[4].unit, p);
  run(s, () => { near(); p.invuln = 1; return { wait: true }; }, () => ids(evs, 'necrocast').some((e) => e.kind === 'flare') || s.realT > 4, 600, evs);
  const cast = ids(evs, 'necrocast').find((e) => e.kind === 'flare');
  check('a carrier falls: he answers, a burst gathering at the palanquin', !!cast && cast.R === R, cast ? 'R=' + cast.R : 'no cast');
  const u0 = N.pal.u, hp0 = p.hp, others = N.slots.filter((sl) => sl.unit && sl.unit.alive).map((sl) => [sl.unit, sl.unit.hp]);
  run(s, () => { near(); p.invuln = 0; return { wait: true }; }, () => has(evs, 'blast') || s.realT > 6, 600, evs);
  check('  the procession halts while it gathers (it lands where its ring showed)', Math.abs(N.pal.u - u0) < 1e-6, 'du=' + (N.pal.u - u0).toExponential(1));
  const b = ids(evs, 'blast')[0];
  check('  it bursts after ' + NC.pal.retort.tell + ' s, from him', b && b.R === R && V.dist(b.x, b.y, n.x, n.y) < 1);
  check('  close in, it hurts you', p.hp < hp0, 'hp ' + hp0 + ' -> ' + p.hp);
  check('  and spares his carriers', others.every(([e, h]) => e.alive && e.hp === h));
  run(s, safe(s), () => s.realT > 7.5, 400);
  check('  then the procession walks on', N.pal.u > u0 + 0.01);
  // out of its reach, it misses
  const hp1 = p.hp;
  const far = () => { const h = N.pal.h; p.x = n.x + Math.cos(h) * (R + 40); p.y = n.y + Math.sin(h) * (R + 40); p.vx = p.vy = 0; };
  G.kill(s, N.slots[1].unit, p);
  const b0 = ids(evs, 'blast').length;
  run(s, () => { far(); p.invuln = 0; return { wait: true }; }, () => ids(evs, 'blast').length > b0 || s.realT > 11, 900, evs);
  check('  step out of its ring and it misses', ids(evs, 'blast').length > b0 && p.hp === hp1, 'hp ' + hp1 + ' -> ' + p.hp);
  check('  (it is the procession\'s alone: the last kill brings it down instead)', N.phase === 1);
}

// ---------------------------------------------------------------- the steed's charge: one you can step out of
{
  const s = necroFloor(), N = s.necro, p = s.player, K = s.king;
  toPhase(s, 2);
  const h = N.champ, C = NC.charge;
  // keep well away from it (the charge used to come whenever you did): to the far corner when it closes in
  const corners = [[150, 160], [1130, 160], [150, 690], [1130, 690]];
  const charges = [];
  let cur = null;
  run(s, () => {
    p.invuln = 1;
    if (V.dist(p.x, p.y, h.x, h.y) < 380) { let best = corners[0]; for (const c of corners) if (V.dist(c[0], c[1], h.x, h.y) > V.dist(best[0], best[1], h.x, h.y)) best = c; p.x = p.px = best[0]; p.y = p.py = best[1]; }
    if (h.pattern === 'charge' && h.state === 'windup' && (!cur || cur.done)) charges.push(cur = { n: K.n, t0: s.t, windup: h.atk.windup * (h.wmul || 1), lockT: null, v: 0, done: false });
    if (cur && !cur.done) {
      if (cur.lockT === null && h.locked) cur.lockT = s.t - cur.t0;
      if (h.state === 'strike') cur.v = h.dashV;
      if (h.state !== 'windup' && h.state !== 'strike') cur.done = true;
    }
    return { wait: true };
  }, () => s.t > 60 || !h.alive, 12000);
  const c0 = charges[0] || {};
  check('the steed still charges (the pillars need it)', charges.length >= 3, 'charges=' + charges.length);
  check('  its wind-up is long enough to read', c0.windup >= 1.2, 'windup=' + (c0.windup || 0).toFixed(2) + ' s');
  check('  its aim stops following you halfway through', c0.lockT !== null && Math.abs(c0.lockT - C.lock * c0.windup) < 0.05, 'lock at ' + (c0.lockT || 0).toFixed(2) + ' s');
  check('  and what is left after that is time to step aside', c0.windup - c0.lockT >= 0.6, (c0.windup - c0.lockT).toFixed(2) + ' s');
  check('  the dash is slower than the King\'s own', c0.v > 0 && c0.v <= 1100, 'v=' + (c0.v || 0).toFixed(0) + ' px/s');
  const gaps = charges.slice(1).map((c, i) => c.n - charges[i].n);
  check('  never back to back, even when you keep away', gaps.length && Math.min(...gaps) >= C.gap, 'gaps ' + gaps.join(' '));
}

// ---------------------------------------------------------------- the steed's pounce: a leap you can step out of
{
  const s = necroFloor(), N = s.necro, p = s.player;
  toPhase(s, 2);
  const h = N.champ, got = {};
  for (const name of ['pounce', 'pounce2']) {
    h.state = 'move'; h.stunT = 0; h.x = h.px = 400; h.y = h.py = 420; h.pounces = 0; p.x = p.px = 640; p.y = p.py = 420;
    PZ.Bosses.kingBegin(s, h, name);
    const t0 = s.t, w = h.atk.windup * (h.wmul || 1); let lockT = null;
    run(s, () => { p.invuln = 1; N.crowdT = N.handsT = 99; return { wait: true }; }, () => { if (lockT === null && h.locked) lockT = s.t - t0; return h.state === 'strike'; }, 600);
    got[name] = { left: w - lockT, v: h.dashV };
  }
  check('the steed\'s pounce leaves you time once its aim is set', got.pounce.left >= 0.35 && got.pounce2.left >= 0.25, got.pounce.left.toFixed(2) + ' s, then ' + got.pounce2.left.toFixed(2) + ' s');
  check('  and it leaps slower than the King\'s own beast (1500 px/s)', got.pounce.v <= 1050, got.pounce.v.toFixed(0) + ' px/s');
}

// ---------------------------------------------------------------- the King's burrow
{
  // the King on his feet, you far across the hall, nothing else going on: he chooses for himself
  const kingFar = (px, py) => {
    const s = necroFloor(), N = s.necro, p = s.player;
    toPhase(s, 3);
    const h = N.champ;
    for (const e of s.entities) if (e.alive && e.team === 'enemy' && e !== h && e !== N.unit) G.kill(s, e, null, 'unmade');
    s.raises.length = 0; s.projs.length = 0;
    h.x = h.px = 300; h.y = h.py = 400; h.state = 'move'; h.stunT = 0; h.cd = 0; s.king.n = 0; h.pattern = null;
    p.x = p.px = px || 950; p.y = p.py = py || 400; p.vx = p.vy = 0;
    const quiet = (inp) => () => { p.invuln = 1; N.crowdT = N.sweepT = 99; return inp || { wait: true }; };
    return { s, N, p, h, quiet };
  };
  {
    const { s, N, p, h, quiet } = kingFar(), evs = [], B = NC.burrow;
    run(s, quiet(), () => h.state === 'windup', 60, evs);
    check('far from you, the King burrows: he doesn\'t dash', h.pattern === 'burrow' && h.atk.kind === 'cast', h.pattern);
    run(s, quiet(), () => h.st > 0.3, 200, evs);
    check('  the Necromancer stands and lifts his lantern', N.unit.pose === 'raise' && N.unit.vx === 0);
    const hp0 = h.hp; strike(s, h, 1);
    check('  as he sinks you can still strike him', h.hp === hp0 - 1 && h.pattern === 'burrow');
    run(s, quiet(), () => h.under, 400, evs);
    const down = ids(evs, 'burrowdown')[0], t0 = s.t, d = V.dist(down.ex, down.ey, p.x, p.y) - p.r - h.r;
    check('  a ring opens close by you, not on you', Math.abs(d - B.gap) < 1, 'gap ' + d.toFixed(0) + ' px');
    const hp1 = h.hp; strike(s, h, 5); G.blast(s, h.x, h.y, 200, 5, 0, p, 'player', p.id);
    const pr = G.spawnProj(s, h.x - 80, h.y, 0, 500, 8, 3, 'player', p.id, 0);
    run(s, quiet(), () => s.t > t0 + 0.35, 200, evs);
    check('  under the floor nothing touches him, nor stops a bolt', h.under && h.hp === hp1 && pr.alive && pr.x > h.x + 40, 'hp ' + h.hp + '/' + hp1 + ' bolt x ' + pr.x.toFixed(0));
    // stand still: the world stops, and so does he
    const st = h.st; run(s, quiet({ wait: false }), () => false, 90, evs);
    check('  stand still and he waits down there', h.under && h.st - st < 0.1, 'moved on ' + (h.st - st).toFixed(3) + ' s');
    // walk off: he comes up where the ring is, not where you went
    p.x = p.px = 950; p.y = p.py = 640;
    run(s, quiet(), () => !h.under, 400, evs);
    check('  he climbs out where the ring was, though you moved', V.dist(h.x, h.y, down.ex, down.ey) < 2 && has(evs, 'burrowup'), 'd=' + V.dist(h.x, h.y, down.ex, down.ey).toFixed(1));
    const hp2 = h.hp; strike(s, h, 1);
    check('  and out of the floor he can be struck again', h.hp === hp2 - 1);
    run(s, quiet(), () => h.pattern !== 'burrow', 200, evs);
    check('  out of reach by then: his crown of blades, not a second burrow', h.pattern === 'blades', h.pattern);
  }
  {
    const { s, p, h, quiet } = kingFar(), evs = [];
    run(s, quiet(), () => h.pattern === 'burrow' && h.state === 'recover', 600, evs);
    const t0 = s.t;
    run(s, quiet(), () => h.pattern !== 'burrow', 200, evs);
    check('stay by the ring and he goes straight into his sentence', h.pattern === 'cut' && h.state === 'windup' && h.poise === 3 && s.t - t0 < NC.burrow.rise + 0.05, h.pattern + ' after ' + (s.t - t0).toFixed(2) + ' s');
    check('  with its whole wind-up to parry', h.atk.windup * h.wmul - h.st > 0.8, (h.atk.windup * h.wmul).toFixed(2) + ' s');
  }
  {
    // wherever you stand, he comes up on open floor
    let bad = 0, n = 0, worst = 0;
    const { s, p, h } = kingFar();
    for (let x = 30; x < s.arena.W; x += 60) for (let y = 30; y < s.arena.H; y += 60) {
      if (s.arena.obstacles.some((ob) => V.pointInObstacle(ob, x, y, p.r))) continue;
      p.x = x; p.y = y; h.x = 300; h.y = 400;
      PZ.Necro.goUnder(s, h); PZ.Necro.surface(s, h); n++;
      const x0 = h.x, y0 = h.y; PZ.Physics.move(s, h, 0, 0);
      worst = Math.max(worst, V.dist(x0, y0, p.x, p.y));
      if (V.dist(x0, y0, h.x, h.y) > 0.5 || (x0 === 300 && y0 === 400)) bad++;
    }
    check('anywhere in the hall, he comes up on open floor beside you', n > 100 && bad === 0 && worst < 160, n + ' places, ' + bad + ' bad, farthest ' + worst.toFixed(0) + ' px');
  }
  {
    // while the Necromancer is busy with an art of his own, the King has no lantern to go by
    const { s, N, h, quiet } = kingFar();
    N.beam = { a0: 0, a: 0, dir: 1, t: 0, hit: true };
    run(s, quiet(), () => h.state === 'windup', 60);
    check('while the lantern is sweeping, he throws his blades instead', h.pattern === 'blades', h.pattern);
  }
}

// ---------------------------------------------------------------- his champions
{
  const s = necroFloor(), N = s.necro, n = N.unit, p = s.player, evs = [];
  toPhase(s, 2);
  const h = N.champ;
  run(s, () => { p.invuln = 1; return { wait: true }; }, () => s.t > 20, 4000, evs);
  const pats = [...new Set(ids(evs, 'windup', h.id).map(() => 0))];
  check('the beast fights with the King\'s beast\'s patterns', ids(evs, 'windup', h.id).length >= 3 && ['pounce', 'pounce2', 'maul', 'charge', 'storm'].indexOf(h.pattern) >= 0, 'last=' + h.pattern + ' n=' + ids(evs, 'windup', h.id).length);
  const hp0 = n.hp; G.damage(s, n, 3, p, 0, -1, 0, { atk: true });
  check('  while it stands, its thread wards him', n.hp === hp0 && n.necroWard);
  check('  on foot, he keeps away from you', V.dist(n.x, n.y, p.x, p.y) > 200, 'd=' + V.dist(n.x, n.y, p.x, p.y).toFixed(0));
  const bx = h.x, by = h.y;
  G.damage(s, h, 999, p, 0, -1, 0, {});
  check('the beast falls: no death of his', n.alive && has(s.events.concat(evs), 'champfall') || n.alive);
  run(s, safe(s), () => N.phase === 3 || s.t > 40, 4000, evs);
  const k = N.champ;
  check('  its bones stand up whole: the King, where it fell', k && k.body === 'kingRisen' && V.dist(k.x, k.y, bx, by) < 140, k ? 'd=' + V.dist(k.x, k.y, bx, by).toFixed(0) : 'none');
  // close in: his sentence (poise 3)
  run(s, () => { p.invuln = 1; p.x = k.x; p.y = k.y + k.r + p.r + 40; return { wait: true }; }, () => k.pattern === 'cut' || s.t > 50, 3000, evs);
  check('  close in, he opens his sentence: three blows, poised', k.pattern === 'cut' && k.poise === 3, k.pattern + ' poise=' + k.poise);
  G.damage(s, k, 999, p, 0, -1, 0, {});
  run(s, safe(s), () => N.phase === 4, 100, evs);
  check('the King falls: the Necromancer alone, his ward gone', N.phase === 4 && !n.necroWard && PZ.Bosses.focus(s) === n);
  const hp1 = n.hp; strike(s, n, 2);
  check('  and now your blows land', n.hp === hp1 - 2);
}

// ---------------------------------------------------------------- the crowd
{
  const s = necroFloor(), N = s.necro, evs = [];
  run(s, safe(s), () => has(evs, 'crowdrise') || s.realT > NC.crowd.first + 4, 3000, evs);
  const n0 = s.raises.filter((r) => r.opts.crowd).length;
  check('now and then he raises a crowd: rings all over the hall', has(evs, 'crowdrise') && n0 >= 4, 'rings=' + n0);
  run(s, safe(s), () => s.raises.filter((r) => r.opts.crowd).length === 0, 2000);
  const crowd = s.entities.filter((e) => e.alive && e.crowd);
  check('  bodies for you, worth no essence', crowd.length >= 4 && crowd.every((e) => e.summoned));
  N.crowdT = 0;
  run(s, safe(s), () => s.raises.filter((r) => r.opts.crowd).length === 0 && s.realT > 60, 9000);
  const most = s.entities.filter((e) => e.alive && e.crowd).length + s.raises.filter((r) => r.opts.crowd).length;
  check('  never more than ' + NC.crowd.cap + ' of them at once', most <= NC.crowd.cap, 'most=' + most);
}

// ---------------------------------------------------------------- his arts: one more with each phase
const clearHall = (s) => { const N = s.necro; for (const e of s.entities) if (e.alive && e.team === 'enemy' && e !== N.unit && e !== N.champ) G.kill(s, e, null, 'unmade'); };
const hush = (N, but) => { for (const k of ['bolt', 'crowd', 'hands', 'sweep', 'snatch']) if (k !== but) N[k + 'T'] = 1e9; }; // only one art at a time
{
  // I · soul-fire on his palanquin: his old three, aimed where you are
  const s = necroFloor(), N = s.necro, p = s.player, evs = [];
  hush(N, 'bolt'); N.boltT = 0.5;
  run(s, () => { p.invuln = 1; return { mx: 1, wait: true }; }, () => has(evs, 'soulfire'), 2000, evs);
  const bolts = s.projs.filter((pr) => pr.soul && pr.alive), sp = bolts.length ? Math.hypot(bolts[0].vx, bolts[0].vy) : 0;
  check('soul-fire: from the palanquin, three bolts', bolts.length === NC.bolt.n[1] && Math.abs(sp - NC.bolt.speed[1]) < 1, bolts.length + ' at ' + sp.toFixed(0) + ' px/s');
}
{
  // IV · alone, five and faster: three where you are and two where you're going
  const s = necroFloor(), N = s.necro, p = s.player, evs = [];
  toPhase(s, 4); clearHall(s); hush(N, 'bolt'); N.boltT = 0.5; N.flareCd = 1e9;
  let pre = null;
  run(s, () => { p.invuln = 1; if (N.cast && N.cast.kind === 'bolt') pre = { x: p.x, y: p.y, vx: p.vx, vy: p.vy }; return { mx: 1, wait: true }; }, () => has(evs, 'soulfire'), 2000, evs);
  const fire = ids(evs, 'soulfire')[0], bolts = s.projs.filter((pr) => pr.soul && pr.alive);
  const sp = bolts.length ? Math.hypot(bolts[0].vx, bolts[0].vy) : 0;
  check('  alone, five bolts, faster', bolts.length === NC.bolt.n[4] && Math.abs(sp - NC.bolt.speed[4]) < 1, bolts.length + ' at ' + sp.toFixed(0) + ' px/s');
  const at = Math.atan2(pre.y - fire.y, pre.x - fire.x), lead = Math.atan2(pre.y + pre.vy * NC.bolt.lead - fire.y, pre.x + pre.vx * NC.bolt.lead - fire.x);
  const angs = bolts.map((pr) => Math.atan2(pr.vy, pr.vx));
  check('  three go where you are', angs.slice(0, 3).some((a) => Math.abs(V.angDiff(a, at)) < 0.01));
  check('  two go where you are going (so a plain sidestep runs into them)', Math.abs(V.angDiff(lead, at)) > 0.05 && angs.slice(3).every((a) => Math.abs(V.angDiff(a, lead)) < NC.bolt.spread[4]), 'lead off by ' + V.angDiff(at, lead).toFixed(2));
}
{
  // II · grave hands: rings under you and beside you; they wait on world time, then hands burst out
  const s = necroFloor(), N = s.necro, p = s.player, evs = [];
  toPhase(s, 2);
  const h = N.champ; h.stunT = 1e9; // (the steed holds still: this is about his hands)
  for (const e of s.entities) if (e.alive && e.team === 'enemy' && e !== N.unit && e !== h) G.kill(s, e, null, 'unmade'); // (and the procession's last two go)
  check('the steed brings his grave hands (the first new art)', N.handsT > 0 && N.handsT <= NC.hands.first + 0.01, 'handsT=' + N.handsT.toFixed(2));
  hush(N, 'hands'); N.handsT = 0.3;
  p.x = p.px = 640; p.y = p.py = 700;
  run(s, still(s), () => ids(evs, 'handsmark').length >= 3, 600, evs);
  const marks = ids(evs, 'handsmark');
  check('  standing still, he still casts: one ring under you, two beside it, none on top of another', marks.length === 3 && V.dist(marks[0].x, marks[0].y, p.x, p.y) < 1 && marks.every((m, i) => marks.every((o, j) => i === j || V.dist(m.x, m.y, o.x, o.y) > 40)), marks.length + '');
  const r0 = s.realT;
  run(s, still(s), () => s.realT - r0 > 2, 400, evs);
  check('  and they wait for you: still, they do not close', N.hands.length === 3 && N.hands.every((r) => r.t === NC.hands.close));
  const hp0 = p.hp;
  run(s, () => { p.invuln = 0; return { wait: true }; }, () => has(evs, 'hands'), 600, evs);
  check('  let time run on the ring and the hands strike you', p.hp === hp0 - NC.hands.dmg && ids(evs, 'hands').some((e) => e.hit), 'hp ' + hp0 + ' -> ' + p.hp);
  run(s, safe(s), () => N.hands.length === 0, 600, evs);
  N.handsT = 0; p.invuln = 1;
  run(s, still(s), () => N.hands.length >= 3, 600, evs);
  p.x = p.px = 640 + 200; const hp1 = p.hp, e0 = ids(evs, 'hands').length;
  run(s, () => { p.invuln = 0; return { wait: true }; }, () => N.hands.length === 0, 600, evs);
  check('  step out of them and they miss', p.hp === hp1 && ids(evs, 'hands').slice(e0).every((e) => !e.hit), 'hp ' + hp1 + ' -> ' + p.hp);
}
{
  // IV · the lantern's sweep: a beam through a fan on living time; out of reach, or behind a pillar, it misses
  const s = necroFloor(), N = s.necro, n = N.unit, p = s.player, evs = [];
  toPhase(s, 4); clearHall(s);
  check('alone, he sweeps the lantern (never while the King stands)', N.sweepT > 0 && NC.sweep.every[4] > 0 && NC.sweep.every[3] === 0 && NC.hands.every[3] === 0, 'sweepT=' + N.sweepT.toFixed(2));
  hush(N, 'sweep'); N.flareCd = 1e9;
  const nx = n.x, ny = n.y, pin = () => { n.x = n.px = nx; n.y = n.py = ny; }; // (he would back away from you)
  const sweepAt = (place) => {
    N.sweepT = 0.2; const e0 = evs.length;
    run(s, () => { p.invuln = 1; N.flareCd = 1e9; pin(); place(); return { wait: false }; }, () => N.cast && N.cast.kind === 'sweep', 600, evs);
    const hp0 = p.hp;
    run(s, () => { pin(); place(); p.invuln = N.beam ? 0 : 1; return { wait: false }; }, () => evs.slice(e0).some((e) => e.type === 'sweepend'), 900, evs);
    return hp0 - p.hp;
  };
  // in its fan and in reach, along a clear line
  let ang = 0, R = NC.sweep.reach + 60; for (let a = 0; a < 6.28; a += 0.1) if (PZ.Necro.beamReach(s, a) >= NC.sweep.reach && ny + Math.sin(a) * R > 60 && ny + Math.sin(a) * R < 740 && nx + Math.cos(a) * R > 60 && nx + Math.cos(a) * R < 1220) { ang = a; break; }
  const lost = sweepAt(() => { p.x = p.px = n.x + Math.cos(ang) * 260; p.y = p.py = n.y + Math.sin(ang) * 260; });
  check('  it sweeps over you even standing still (living time): ' + NC.sweep.dmg + ' damage', lost === NC.sweep.dmg, 'lost ' + lost);
  const far = sweepAt(() => { p.x = p.px = n.x + Math.cos(ang) * (NC.sweep.reach + 60); p.y = p.py = n.y + Math.sin(ang) * (NC.sweep.reach + 60); });
  check('  out of its reach, it misses', far === 0, 'lost ' + far);
  const ob = s.arena.obstacles.filter((o) => V.dist(o.x, o.y, n.x, n.y) < NC.sweep.reach - 80).sort((a, b) => V.dist(a.x, a.y, n.x, n.y) - V.dist(b.x, b.y, n.x, n.y))[0];
  if (ob) {
    const a = Math.atan2(ob.y - n.y, ob.x - n.x), d = V.dist(ob.x, ob.y, n.x, n.y) + ob.r + p.r + 10;
    const hid = sweepAt(() => { p.x = p.px = n.x + Math.cos(a) * d; p.y = p.py = n.y + Math.sin(a) * d; });
    check('  behind a pillar, it misses', hid === 0, 'lost ' + hid);
  } else check('  behind a pillar, it misses (no pillar in reach to test)', true);
}
{
  // IV · a crowd, but only when you are a bare spirit with no body left to take
  const casts = (body, husk) => {
    const s = necroFloor(), N = s.necro, evs = [];
    toPhase(s, 4); clearHall(s); s.husks.length = 0;
    if (body === 'spirit') { s.player.alive = false; G.makePlayerHost(s, 'spirit', 300, 600, null, null); }
    const p = s.player; hush(N, 'crowd'); N.crowdT = 0.2; N.flareCd = 1e9;
    run(s, () => { p.invuln = 1; N.flareCd = 1e9; if (husk && !s.husks.length) s.husks.push({ id: s.nextId++, body: 'rat', x: 1100, y: 100, facing: 0, r: 11, t: 9, max: 9 }); return { wait: true }; }, () => has(evs, 'crowdrise'), 480, evs);
    return has(evs, 'crowdrise');
  };
  const bare = casts('spirit', false), near = casts('spirit', true), host = casts('brute', false);
  check('at the last he raises a crowd only for a spirit with no husk left', bare && !near && !host, 'bare ' + bare + ', husk ' + near + ', host ' + host);
}
{
  // IV · soul-snatch: his soul hunts your host and tears you out of it; a spirit it passes; parried, it hits him hard
  const s = necroFloor(), N = s.necro, n = N.unit, p = s.player, evs = [];
  toPhase(s, 4); clearHall(s);
  check('alone, he has every art: the snatch comes first', N.snatchT <= NC.snatch.first + 0.01 && N.handsT > N.snatchT && N.sweepT > N.handsT);
  check('  and more life to lose: ' + NC.hp, n.maxHp === Math.round(NC.hp * (s.bal.finalHpMul || 1)), 'maxHp=' + n.maxHp);
  hush(N, 'snatch'); N.snatchT = 0.2; N.flareCd = 1e9;
  p.x = p.px = n.x - 260; p.y = p.py = n.y;
  run(s, () => { p.invuln = 1; return { wait: false }; }, () => s.projs.some((pr) => pr.snatch), 600, evs);
  const sn = s.projs.find((pr) => pr.snatch);
  check('  his soul leaves the lantern, on living time', !!sn && sn.live && sn.home > 0);
  // it turns after you
  const host = s.player;
  run(s, () => { p.invuln = 1; p.y = p.py = n.y + 120; return { wait: false }; }, () => s.realT > 0 && V.dist(sn.x, sn.y, p.x, p.y) < 90 || !sn.alive, 600, evs);
  check('  it turns after you', sn.alive && Math.abs(V.angDiff(Math.atan2(sn.vy, sn.vx), Math.atan2(p.y - sn.y, p.x - sn.x))) < 0.6);
  run(s, () => { if (s.player === host) host.invuln = 0; return { wait: false }; }, () => s.player.body === 'spirit' || !sn.alive, 600, evs);
  check('  it takes your host: you are torn out of it', s.player.body === 'spirit' && has(evs, 'snatched') && has(evs, 'eject'));
  // a bare spirit it lets be
  const sp = s.player; N.snatchT = 0.2; sp.invuln = 1;
  run(s, () => ({ wait: false }), () => s.projs.some((pr) => pr.snatch && pr.alive), 600, evs);
  const sn2 = s.projs.find((pr) => pr.snatch && pr.alive);
  sn2.x = sp.x - 30; sn2.y = sp.y; sp.invuln = 0;
  run(s, () => ({ wait: false }), () => !sn2.alive, 900, evs);
  check('  a bare spirit, it passes through', sp.alive && s.player === sp);
}
{
  const s = necroFloor(), N = s.necro, n = N.unit, p = s.player, evs = [];
  toPhase(s, 4); clearHall(s);
  hush(N, 'snatch'); N.snatchT = 0.2; N.flareCd = 1e9;
  p.x = p.px = n.x - 260; p.y = p.py = n.y;
  run(s, () => { p.invuln = 1; return { wait: true }; }, () => s.projs.some((pr) => pr.snatch), 600, evs);
  const sn = s.projs.find((pr) => pr.snatch), hp0 = n.hp;
  // parry it as it arrives (time running: a frozen parry is refused)
  run(s, () => { p.invuln = 0; const d = V.dist(sn.x, sn.y, p.x, p.y) - p.r - sn.r; return { wait: true, parry: d < 12 && d > 0 }; }, () => !sn.alive || n.hp < hp0, 900, evs);
  check('parried, his soul flies home and hits him hard (' + NC.snatch.parryDmg + ')', s.player === p && has(evs, 'reflect') && hp0 - n.hp === NC.snatch.parryDmg, 'body=' + s.player.body + ' hp ' + hp0 + ' -> ' + n.hp);
}

// ---------------------------------------------------------------- his last breath
{
  const s = necroFloor(), N = s.necro, n = N.unit, p = s.player, evs = [];
  toPhase(s, 4);
  // leave a straggler: it crumbles with him
  const rat = G.makeEntity(s, 'rat', 300, 300, 'enemy'); G.computeAtk(s, rat);
  strike(s, n, 999);
  check('his last wound is not a death: his last breath', n.alive && N.phase === 5 && !rat.alive);
  // his end plays out on real time, your hands held: try to walk away, and you can't
  const E = NC.end, t0 = s.realT, x0 = p.x, at = {};
  let seen = evs.length;
  run(s, () => ({ mx: 1, wait: false }), () => {
    const t = N.endT; // (his clock: it starts after the last blow's hit-stop)
    for (; seen < evs.length; seen++) if (!(evs[seen].type in at)) at[evs[seen].type] = t;
    return !!s.outcome || s.realT - t0 > 20;
  }, 3000, evs);
  check('  a cinematic: your hands are held', Math.abs(p.x - x0) < 1, 'moved ' + (p.x - x0).toFixed(1));
  check('  your body falls away at ' + E.leave + ' s, your soul in flight to his lantern', Math.abs(at.soulleave - E.leave) < 0.05 && at.crumble !== undefined, 'at ' + (at.soulleave || 0).toFixed(2));
  check('  it lights the lantern and takes him at ' + E.wear + ' s', Math.abs(at.possess - E.wear) < 0.05, 'at ' + (at.possess || 0).toFixed(2));
  check('  and the floor ends at ' + E.exit + ' s', Math.abs(at.exit - E.exit) < 0.05 && !s.cine, 'at ' + (at.exit || 0).toFixed(2));
  check('  the world stills, you take his living body, and the floor ends', s.outcome === 'exit' && s.player.body === 'necro' && s.player.pose === 'raise' && ids(evs, 'possess').some((e) => e.last) && ids(evs, 'exit').some((e) => e.ascend));
  check('  the run ends: victory', PZ.Run.endFloor(s.run, s) === 'victory');
}

// ---------------------------------------------------------------- how thickly he casts
{
  // twenty-four seconds of each phase, you circling far from him: what he begins, how long each warning really lasts,
  // and how far two of them overlap
  const PER = [0, 2.3, 3.1, 5, 1.35]; // at most this many s from one cast to the next, on average
  for (const ph of [1, 2, 3, 4]) {
    const s = necroFloor(), N = s.necro, p = s.player, seen = new Map();
    if (ph > 1) toPhase(s, ph);
    N.crowdT = 1e9;
    let both = 0, most = 0, cut = 0, last = s.realT, t0 = s.realT, i = 0, sentences = 0, off = false;
    const look = () => {
      const dt = s.realT - last, k = N.champ; last = s.realT;
      p.invuln = 1; N.flareCd = 1e9; if (k) k.hp = k.maxHp; N.unit.hp = N.unit.maxHp;
      const cutting = !!k && k.pattern === 'cut' && (k.state === 'windup' || k.state === 'strike');
      if (cutting) sentences++;
      for (const c of [N.cast, N.late]) if (c) { if (!seen.has(c)) { seen.set(c, s.realT); if (cutting && off) cut++; } c.seenT = s.realT - seen.get(c); }
      off = cutting; // (a sentence that began this very step is fair)
      both = N.cast && N.late ? both + dt : 0; most = Math.max(most, both);
      i++;
      return { mx: Math.cos(i / 90), my: Math.sin(i / 90), wait: true };
    };
    run(s, look, () => s.realT - t0 > 24 || Math.floor(N.phase) !== ph || !!s.outcome, 8000);
    const T = s.realT - t0, all = [...seen.keys()], done = all.filter((c) => c !== N.cast && c !== N.late), n = all.length;
    const kinds = [...new Set(all.map((c) => c.kind))].sort();
    check('phase ' + ph + ': a spell every ' + PER[ph] + ' s or less', T > 20 && T / n <= PER[ph], n + ' in ' + T.toFixed(0) + ' s: one per ' + (T / n).toFixed(2) + ' s (' + kinds.join(', ') + ')');
    const short = done.filter((c) => c.seenT < c.tell - 0.04 || c.tell < (c.kind === 'hands' ? 0.6 : c.kind === 'bolt' ? 0.75 : 0.8));
    check('  every warning runs its full length', done.length > 3 && !short.length, short.map((c) => c.kind + ' ' + c.seenT.toFixed(2) + '/' + c.tell).join(', '));
    check('  two may overlap, by ' + NC.overlap + ' s at most', most <= NC.overlap + 0.03 && (ph !== 4 || most > 0.1), 'most ' + most.toFixed(2) + ' s');
    if (ph === 3) check('  none begins during the King\'s sentence', sentences > 0 && cut === 0, sentences + ' steps of it, ' + cut + ' begun');
  }
}
{
  // his crowds come on time however thickly he casts
  const s = necroFloor(), evs = [];
  run(s, safe(s), () => has(evs, 'crowdrise') || s.realT > NC.crowd.first + 4, 3000, evs);
  check('the crowd is not held up by his spells', has(evs, 'crowdrise') && s.realT < NC.crowd.first + NC.crowd.tell + 1.2, 'at ' + s.realT.toFixed(1) + ' s');
}

summary('Necromancer scenarios');
