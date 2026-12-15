// Scripted scenarios for the Gravedigger's hook: what it catches comes to it, the heavy drag it instead, a parry
// snaps it back, and your own hook fishes husks and hauls you to walls. Usage: node test/gravedigger.js
const { PZ, G, setup, enemy, run, arriving, has, check, grant, summary } = require('./harness');
const V = PZ.V;

// an enemy Gravedigger `dx` to your right throws at you; parryAt: press parry when its hook is this close (world s)
function thrown(body, dx, parryAt) {
  const s = setup(body);
  const d = enemy(s, 'digger', dx, 0);
  G.beginAttack(s, d, Math.PI);
  let pressed = false, thrown = false;
  const evs = run(s, () => {
    if (s.projs.some((p) => p.hook)) thrown = true;
    if (parryAt !== undefined && !pressed && arriving(s, parryAt)) { pressed = true; return { parry: true }; }
  }, () => (thrown && !s.projs.some((p) => p.hook)) || s.t > 3, 900);
  // let the drag play out (a parry slows the world a moment); the closest they come (it backs off after, to kite)
  let near = 1e9;
  run(s, null, () => { near = Math.min(near, V.dist(s.player.x, s.player.y, d.x, d.y)); }, 150, evs);
  return { s, d, p: s.player, evs, near };
}
{
  const r = thrown('archer', 260);
  check('an enemy hook catches your archer (light): it drags you to its feet', r.p.alive && r.near < 70 && r.p.x > 780 && has(r.evs, 'hooked'), 'closest ' + r.near.toFixed(0) + ', you at x=' + r.p.x.toFixed(0));
  check('  and hurts (1)', r.p.hp === r.p.maxHp - 1, r.p.hp + '/' + r.p.maxHp);
}
{
  const r = thrown('brute', 260);
  check('it catches your brute (heavy): the Gravedigger is dragged to you instead', V.dist(r.p.x, r.p.y, 640, 400) < 20 && r.near < 70, 'you moved ' + V.dist(r.p.x, r.p.y, 640, 400).toFixed(0) + ', it came within ' + r.near.toFixed(0));
}
{
  const r = thrown('spirit', 260, 0.05);
  check('a spirit parries the hook: unhurt', !r.s.outcome && r.p.alive && has(r.evs, 'deflect') && has(r.evs, 'hooksnap'), 'outcome=' + r.s.outcome);
  check('  the line snaps back: the Gravedigger is yanked to you, reeling', r.near < 70 && r.d.stunT > 0, 'closest ' + r.near.toFixed(0) + ' stun ' + (r.d.stunT || 0).toFixed(2));
  const late = thrown('spirit', 260, 0.3);
  check('  parried too early: the window shuts and the hook kills the spirit', late.s.outcome === 'dead', 'outcome=' + late.s.outcome);
}
{
  const r = thrown('archer', 400);
  check('out of its range (300), the hook falls short', !has(r.evs, 'hooked') && r.p.hp === r.p.maxHp, 'hp=' + r.p.hp);
}
// you, a Gravedigger, throw at (dx, 0)
function throwAt(perks, setupFn) {
  const s = setup('digger'); grant(s, ...perks);
  const o = setupFn(s);
  const evs = run(s, (s, i) => (i === 1 ? { attack: true, ax: 1000, ay: 400 } : { ax: 1000, ay: 400 }), () => s.t > 1.2, 1500);
  return Object.assign({ s, p: s.player, evs }, o);
}
{
  const r = throwAt([], (s) => { const a = enemy(s, 'archer', 250, 0); a.speed = 0; return { a }; });
  check('your hook catches an archer: it comes to your feet', V.dist(r.a.x, r.a.y, r.p.x, r.p.y) < 70 && r.a.hp === r.a.maxHp - 1, 'd=' + V.dist(r.a.x, r.a.y, r.p.x, r.p.y).toFixed(0) + ' hp=' + r.a.hp);
}
{
  const s = setup('digger');
  const a = enemy(s, 'archer', 250, 0); a.speed = 0;
  let stunAt = null;
  run(s, (s, i) => (i === 1 ? { attack: true, ax: 1000, ay: 400 } : { ax: 1000, ay: 400 }), () => { if (stunAt === null && a.stunT > 0) stunAt = a.stunT; return s.t > 1.2; }, 1500);
  check('what your hook drags in is stunned for 0.6 s', stunAt !== null && Math.abs(stunAt - PZ.BALANCE_BASE.hookStun) < 0.05, 'stun ' + (stunAt === null ? 'none' : stunAt.toFixed(2)));
}
{
  const r = throwAt([], (s) => { const b = enemy(s, 'brute', 250, 0); b.speed = 0; return { b }; });
  check('your hook on a brute (heavy): it stays, and you are dragged to it', V.dist(r.b.x, r.b.y, 890, 400) < 10 && V.dist(r.p.x, r.p.y, r.b.x, r.b.y) < 80, 'you are ' + V.dist(r.p.x, r.p.y, r.b.x, r.b.y).toFixed(0) + ' away');
}
{
  const r = throwAt([], (s) => { const e = enemy(s, 'rat', 240, 0); G.kill(s, e, s.player); return { h: s.husks[s.husks.length - 1] }; });
  check('your hook fishes a husk: it slides to your feet', r.s.husks.indexOf(r.h) >= 0 && V.dist(r.h.x, r.h.y, r.p.x, r.p.y) < r.p.r + r.h.r + 12, 'd=' + V.dist(r.h.x, r.h.y, r.p.x, r.p.y).toFixed(0));
}
{
  // an enemy hook passes over a husk: it is never theirs to take
  const s = setup('brute');
  const d = enemy(s, 'digger', 260, 0);
  const e = enemy(s, 'rat', 130, 0); G.kill(s, e, s.player);
  const h = s.husks[s.husks.length - 1], hx = h.x;
  G.beginAttack(s, d, Math.PI);
  run(s, null, () => s.t > 1.2, 1500);
  check('an enemy hook never drags a husk', Math.abs(h.x - hx) < 1, 'moved ' + Math.abs(h.x - hx).toFixed(1));
}
{
  // the procession: its carriers can't be torn away (the hook drags you to them)
  PZ.BALANCE_BASE.finalBoss = 'necro';
  const run0 = PZ.Run.newRun('digger-necro', 0); run0.floor = 12; run0.carry = { body: 'digger', hp: 9, maxHp: 9, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(run0);
  s.startPhase = false;
  const c = s.necro.slots[3].unit, p = s.player;
  p.x = p.px = c.x; p.y = p.py = c.y + 220; p.invuln = 99;
  const evs = [];
  run(s, (s, i) => (i === 1 ? { attack: true, ax: c.x, ay: c.y } : { ax: c.x, ay: c.y }), () => has(evs, 'haul') || s.t > 1.5, 1500, evs);
  const pal = PZ.Necro.slotPos(s.necro, 3);
  check('hooking one of the Necromancer\'s carriers drags you to it, not it off the pole', has(evs, 'haul') && V.dist(c.x, c.y, pal[0], pal[1]) < 30, 'carrier off its place by ' + V.dist(c.x, c.y, pal[0], pal[1]).toFixed(0));
}
{
  // follow it up: once your hook catches, your next attack swings the grapnel at once (cooldown or not)
  const s = setup('digger');
  const b = enemy(s, 'brute', 250, 0); b.speed = 0; // heavy: you are dragged to it
  const evs = [];
  let pressed = false, hpBefore = null;
  run(s, (s, i) => {
    if (i === 1) return { attack: true, ax: 1000, ay: 400 };
    if (!pressed && has(evs, 'haul') && s.player.state === 'move') { pressed = true; hpBefore = b.hp; return { attack: true, ax: b.x, ay: b.y }; }
    return { ax: b.x, ay: b.y };
  }, () => s.t > 2, 2000, evs);
  const swing = evs.find((e) => e.type === 'strike' && e.id === s.player.id && e.kind === 'arc');
  check('after a catch, your next attack swings the grapnel at once', has(evs, 'hookfollow') && !!swing, 'pressed=' + pressed + ' swing=' + !!swing);
  check('  it lands for 2', hpBefore !== null && hpBefore - b.hp === 2, 'hp ' + hpBefore + ' -> ' + b.hp);
  check('  then the hook is back in your hand', s.player.atk.kind === 'hook' && !s.player.legionRestore, 'atk=' + s.player.atk.kind);
  // a miss readies nothing: the hook's cooldown holds
  const m = setup('digger');
  const evs2 = [];
  run(m, (s, i) => (i === 1 || i === 60 ? { attack: true, ax: 1000, ay: 400 } : { ax: 1000, ay: 400 }), () => m.t > 1.2, 1500, evs2);
  check('  a miss readies no swing', !has(evs2, 'hookfollow') && !evs2.some((e) => e.type === 'strike' && e.kind === 'arc'));
}

// ---------------------------------------------------------------- your hook on a wall or a pillar hauls you to it
// throw right, with the obstacle's near face at x = face; returns where you end up
function wallThrow(opts) {
  const s = setup(opts.body || 'digger'), p = s.player;
  if (opts.perks) grant(s, ...opts.perks);
  s.arena.obstacles.push(opts.ob || { kind: 'rect', x: opts.face, y: 300, w: 60, h: 200 });
  if (opts.pit) s.arena.pits.push(opts.pit);
  if (opts.setup) opts.setup(s);
  const evs = [];
  let cdAt = null, landT = null, peak = 0;
  run(s, (s, i) => {
    if (landT === null && has(evs, 'tetherend')) { landT = s.t; cdAt = p.cd; }
    if (p.tether) peak = Math.max(peak, p.x);
    return Object.assign({ ax: 1000, ay: 400 }, i === 1 ? { attack: true } : {}, opts.hold || {});
  }, () => s.t > 1.4 || !p.alive, 1500, evs);
  return { s, p: s.player, d: p, evs, cdAt, landT };
}
{
  const r = wallThrow({ face: 880 });
  check('your hook bites a wall: you are hauled to it', has(r.evs, 'anchor') && Math.abs(r.p.x - (880 - r.p.r)) < 12 && Math.abs(r.p.y - 400) < 3, 'you at x=' + r.p.x.toFixed(0) + ', the wall at 880');
  check('  unhurt, no slam, and the hook is back in hand', r.p.hp === r.p.maxHp && !has(r.evs, 'slam') && !r.p.hookOut && !r.p.tether);
  check('  it readies no grapnel swing (that is for a catch)', !(r.p.hookFollowT > r.s.t));
  const cd = r.p.atk.cd, miss = wallThrow({ face: 5000 });
  const readyAt = (x) => { const s = setup('digger'); s.arena.obstacles.push({ kind: 'rect', x, y: 300, w: 60, h: 200 }); let back = null, seen = false; run(s, (s, i) => { if (s.player.state !== 'move') seen = true; if (seen && back === null && s.player.state === 'move' && s.player.cd <= 0) back = s.t; return Object.assign({ ax: 1000, ay: 400 }, i === 1 ? { attack: true } : {}); }, () => back !== null, 3000); return back; };
  const near = readyAt(720), far = readyAt(900), none = readyAt(5000);
  check('  out of reach (300), it falls short and you stay put', !has(miss.evs, 'anchor') && Math.abs(miss.p.x - 640) < 1);
  check('  a wall gives back half the cooldown left', near < none - cd * 0.4 && far < none - 0.3, 'ready again after ' + near.toFixed(2) + ' s (near wall), ' + far.toFixed(2) + ' s (far), ' + none.toFixed(2) + ' s (a miss)');
}
{
  const r = wallThrow({ ob: { kind: 'circle', x: 860, y: 400, r: 36 } });
  check('a pillar holds it too', has(r.evs, 'anchor') && Math.abs(V.dist(r.p.x, r.p.y, 860, 400) - 36 - r.p.r) < 12, 'gap ' + (V.dist(r.p.x, r.p.y, 860, 400) - 36 - r.p.r).toFixed(1));
  const s = setup('digger'), p = s.player; p.x = p.px = s.arena.W - 220;
  const evs = run(s, (s, i) => ({ ax: 5000, ay: 400, attack: i === 1 }), () => s.t > 1.2, 1500);
  check('  and the arena\'s own walls', has(evs, 'anchor') && p.x > s.arena.W - p.r - 12, 'x=' + p.x.toFixed(0) + ' of ' + s.arena.W);
}
{
  const pit = { kind: 'rect', x: 700, y: 340, w: 110, h: 120 };
  const r = wallThrow({ face: 880, pit });
  check('it carries you over a pit', r.d.alive && r.p.x > 840 && !has(r.evs, 'fall'), 'x=' + r.p.x.toFixed(0) + (r.d.alive ? '' : ' (fell)'));
  check('  (a pit on its own still blocks your feet)', (() => { const s = setup('digger'); s.arena.pits.push(pit); run(s, () => ({ mx: 1, my: 0, wait: false }), () => s.t > 1.5, 1500); return s.player.alive && s.player.x < 705; })());
}
{
  // blocked halfway, over the pit: the haul ends, and you are set down at the pit's edge
  const s = setup('digger'), p = s.player, evs = [];
  s.arena.obstacles.push({ kind: 'rect', x: 880, y: 300, w: 60, h: 200 });
  s.arena.pits.push({ kind: 'rect', x: 700, y: 340, w: 110, h: 120 });
  let put = false;
  run(s, (s, i) => { if (!put && p.tether && p.x > 730) { put = true; s.arena.obstacles.push({ kind: 'rect', x: p.x + p.r + 2, y: 300, w: 10, h: 200 }); } return { ax: 1000, ay: 400, attack: i === 1 }; }, () => s.t > 1.4, 1500, evs);
  check('blocked halfway over a pit: the haul ends and you don\'t fall', put && p.alive && !p.tether && !has(evs, 'fall'), 'x=' + p.x.toFixed(0));
}
{
  const r = wallThrow({ face: 880, setup: (s) => { const a = enemy(s, 'archer', 150, 0); a.speed = 0; s.mark = a; } });
  check('a body in the way is caught first, not the wall', !has(r.evs, 'anchor') && has(r.evs, 'hooked') && r.p.x < 660, 'x=' + r.p.x.toFixed(0));
}
{
  // an enemy's hook that misses you and finds a wall just falls
  const s = setup('brute'), d = enemy(s, 'digger', 200, 0); d.speed = 0;
  s.arena.obstacles.push({ kind: 'rect', x: 700, y: 300, w: 30, h: 200 });
  G.beginAttack(s, d, Math.PI);
  const evs = run(s, null, () => s.t > 1.6, 2000);
  check('an enemy Gravedigger is never hauled by a wall', has(evs, 'spark') && !has(evs, 'anchor') && !d.tether && Math.abs(d.x - 840) < 3, 'x=' + d.x.toFixed(0));
}

// ---------------------------------------------------------------- who is dragged: whoever has less max HP (a tie: the catch)
{
  // your Gravedigger (4) hooks a body 250 px away, with its max HP and yours set
  const pull = (body, set) => {
    const s = setup('digger'), p = s.player, e = enemy(s, body, 250, 0); e.speed = 0;
    if (set) set(p, e);
    run(s, (s, i) => ({ ax: 1000, ay: 400, attack: i === 1 }), () => s.t > 1.2, 1500);
    return { you: Math.abs(p.x - 640) > 100, it: Math.abs(e.x - 890) > 100, t: e.maxHp + ' against your ' + p.maxHp };
  };
  const w = pull('warden', (p, e) => { e.facing = 0; e.shieldHp = 0; }), b = pull('brute');
  check('a Warden (4 max HP, the same as yours) comes to you', w.it && !w.you, w.t);
  check('  a Brute (5) drags you to it', b.you && !b.it, b.t);
  const hurt = pull('brute', (p, e) => { e.hp = 2; });
  check('  a Brute hurt to 2 HP still does: max HP decides', hurt.you && !hurt.it, hurt.t);
  const weak = pull('archer', (p) => { p.hp = 1; });
  check('  and at 1 HP yourself, an archer still comes to you', weak.it && !weak.you, weak.t);
  const grown = pull('brute', (p) => { p.maxHp = p.hp = 5; });
  check('  with 5 max HP (Bulwark, Ossuary Heart), you haul in a Brute', grown.it && !grown.you, grown.t);
  const arm = pull('lancer', (p, e) => G.applyElite(e, 'armored'));
  check('  an Armored Lancer (3 + 2) drags you', arm.you && !arm.it, arm.t);
}
{
  // the same rule for the hook of an enemy Gravedigger (4) on you
  const s = setup('archer'), p = s.player; p.maxHp = p.hp = 5;
  const d = enemy(s, 'digger', 260, 0);
  G.beginAttack(s, d, Math.PI);
  let near = 1e9;
  run(s, null, () => { near = Math.min(near, V.dist(p.x, p.y, d.x, d.y)); return s.t > 1.8; }, 2500);
  check('an enemy Gravedigger hooking your 5 max HP archer is dragged to you', Math.abs(p.x - 640) < 20 && near < 70, 'you moved ' + Math.abs(p.x - 640).toFixed(0) + ', it came within ' + near.toFixed(0));
}
check('no perk is left that fits only the hook', !PZ.PERKS.some((p) => p.kind === 'hook'));

summary('Gravedigger scenarios');
