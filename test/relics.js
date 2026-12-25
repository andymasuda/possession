// Scripted scenarios for Open Grave and Dead Hands. Usage: node test/relics.js
const { PZ, G, STEP, setup, enemy, run, has, check, grant, summary } = require('./harness');
const B = PZ.BODIES, V = PZ.V, BASE = PZ.BALANCE_BASE;
const husk = (s, body, dx, dy, t) => { const h = { id: s.nextId++, body, elite: null, x: 640 + dx, y: 400 + (dy || 0), facing: 0, r: B[body].r, t: t || 99, max: t || 99, born: 0 }; s.husks.push(h); return h; };
const dummy = (s, dx, dy, hp, body) => { const e = enemy(s, body || 'brute', dx, dy || 0); e.maxHp = e.hp = hp || 100; e.stunT = 1e9; e.anchored = true; e.facing = -Math.PI / 2; return e; };
const swapTo = (s, h) => { const b = h.body; s.swapCd = 0; G.possess(s, h); run(s, null, () => !(s.possessT > 0), 120); return s.player.body === b; };
const mine = (s) => s.husks.filter((h) => h.mine);

// ---------------------------------------------------------------- Open Grave
{
  const s = setup('brute'); grant(s, 'opengrave'); s.player.hp = 3; s.player.maxHp = 7; s.player.elite = 'swift'; s.player.rot = 5;
  const evs = run(s, (q, i) => { if (i === 0) husk(s, 'rat', 10); return { possess: i === 1 }; }, () => s.player.body === 'rat', 40);
  const h = mine(s)[0];
  check('Open Grave: swap, and your old host stays as a husk', !!h && h.body === 'brute' && h.elite === 'swift' && !has(evs, 'crumble'));
  s.player.noRot = true; // (a Rat would rot away meanwhile)
  run(s, null, () => s.t > 20, 4000);
  check('  it doesn\'t fade', s.husks.indexOf(h) >= 0);
  swapTo(s, h);
  const p = s.player;
  check('  back in it: the HP and max HP it had, its elite trait, its rot started over', p.body === 'brute' && p.hp === 3 && p.maxHp === 7 && p.elite === 'swift' && p.rot < 0.5, p.hp + '/' + p.maxHp + ' ' + p.elite);
  check('  once per floor: the Rat you left crumbles', mine(s).length === 0 && !s.husks.some((q) => q.body === 'rat'));
}
{
  const s = setup('brute'); grant(s, 'opengrave', 'hunger'); s.player.hp = 2;
  swapTo(s, husk(s, 'rat', 10)); swapTo(s, mine(s)[0]);
  check('  Hunger doesn\'t refill it', s.player.body === 'brute' && s.player.hp === 2, 'hp ' + s.player.hp);
}
{
  const s = setup('brute'); grant(s, 'opengrave');
  swapTo(s, husk(s, 'rat', 10)); const first = mine(s)[0];
  swapTo(s, husk(s, 'hound', 60)); s.player.invuln = 99;
  run(s, null, () => s.t > BASE.huskTime + 2, 4000);
  check('  swap again on that floor: the first husk still stays, and the Rat leaves none', mine(s).length === 1 && mine(s)[0] === first && first.infinite && !s.husks.some((q) => q.body === 'rat'));
  const n = setup('brute'); grant(n, 'opengrave'); swapTo(n, husk(n, 'rat', 10));
  const used = n.openGraveUsed; n.run.floor = 2;
  const m = G.createFloor(n.run, 'combat', { body: 'brute', hp: 3, maxHp: 7 }); m.entities = m.entities.filter((e) => e.isPlayer); m.player.hp = 3; m.player.invuln = 99;
  const r = { id: m.nextId++, body: 'rat', elite: null, x: m.player.x, y: m.player.y, facing: 0, r: B.rat.r, t: 99, max: 99, born: 0 }; m.husks.push(r); swapTo(m, r);
  check('  the next floor: it works again', used && mine(m).length === 1 && mine(m)[0].body === 'brute' && mine(m)[0].own.hp === 3);
}
{
  const s = setup('brute'); grant(s, 'opengrave');
  swapTo(s, husk(s, 'rat', 10)); s.player.invuln = 0;
  G.damage(s, s.player, 9, enemy(s, 'brute', 300, 0), 1, 0, 0, {});
  const h = s.husks.find((q) => q.body === 'brute');
  const out = s.player.body === 'spirit' && !!h, t0 = s.t, isOut = () => s.player.body === 'spirit';
  s.player.invuln = 99; s.player.x = s.player.px = 900; run(s, null, () => s.t > t0 + 10, 4000); // (your spirit well away: it takes a husk it touches)
  check('  your host dies: the husk still doesn\'t fade', out && isOut() && s.t > t0 + 10 && s.husks.indexOf(h) >= 0 && h.own.hp === B.brute.hp);
}
{
  const s = setup('brute'); grant(s, 'opengrave'); s.player.hp = 3;
  swapTo(s, husk(s, 'rat', 10)); s.player.invuln = 0;
  G.damage(s, s.player, 9, enemy(s, 'brute', 300, 0), 1, 0, 0, {});
  const h = s.husks.find((q) => q.body === 'brute');
  swapTo(s, h);
  check('    your spirit takes it: it wakes with the HP it had', s.player.body === 'brute' && s.player.hp === 3, 'hp ' + s.player.hp);
}
{
  const go = (perks) => { const s = setup('brute'); grant(s, 'opengrave', ...perks); s.player.hp = 3; const evs = []; husk(s, 'rat', 12); s.swapCd = 0; run(s, (q, i) => ({ possess: i === 1 }), () => s.player.body === 'rat', 40, evs); return { s, evs }; };
  const a = go(['haunt']);
  check('Open Grave + Haunt: it explodes as you leave, and stays', a.evs.filter((e) => e.type === 'blast').length === 1 && mine(a.s).length === 1);
  const b = go(['pallbearer']);
  check('Open Grave + Pallbearer: it fights first', mine(b.s).length === 0 && b.s.entities.some((e) => e.alive && e.team === 'ally' && e.body === 'brute'));
  run(b.s, null, () => b.s.t > BASE.pallbearerTime + 0.5, 3000, b.evs);
  check('  then lies down as a husk, with the HP it has left', mine(b.s).length === 1 && mine(b.s)[0].own.hp === 3 && !has(b.evs, 'crumble'));
  const b2 = go(['pallbearer']); swapTo(b2.s, husk(b2.s, 'hound', 60)); b2.s.player.invuln = 99;
  run(b2.s, null, () => b2.s.t > BASE.pallbearerTime * 2, 4000, b2.evs);
  check('  once per floor there too: the second host you leave fights, then crumbles', mine(b2.s).length === 1 && mine(b2.s)[0].body === 'brute' && has(b2.evs, 'crumble'));
  const e = go(['pallbearer']); e.s.player.invuln = 0;
  G.damage(e.s, e.s.player, 9, enemy(e.s, 'brute', 300, 0), 1, 0, 0, {}); e.s.player.invuln = 99;
  run(e.s, null, () => has(e.evs, 'hostleft'), 3000, e.evs);
  const eh = e.s.husks.find((q) => q.body === 'brute');
  check('  if your host died meanwhile, that husk stays too', e.s.player.body === 'spirit' && !!eh && eh.infinite && eh.own.hp === 3);
  const c = go(['carrion']);
  run(c.s, (q, i) => ({ possess: i % 20 === 1 }), () => c.s.t > 1, 400);
  check('Open Grave + Carrion: E never eats your old host', c.s.swapCd > 0 && mine(c.s).length === 1);
  const d = go(['leap']);
  run(d.s, null, () => !(d.s.possessT > 0), 120);
  d.s.player.x = d.s.player.px = 640 + BASE.leapRange - 20; d.s.swapCd = 0;
  run(d.s, (q, i) => ({ possess: i === 1, ax: 640, ay: 400 }), () => d.s.player.body === 'brute', 60);
  check('Open Grave + Soul Leap: back into it from afar', d.s.player.body === 'brute');
}

// ---------------------------------------------------------------- Dead Hands
// you (a Rat) attack once, with a husk of `body` at (hx, hy) and a target at (tx, ty), your cursor on it
function hands(body, o) {
  o = Object.assign({ hx: 0, hy: 100, tx: 160, ty: 100, perks: [], hp: 100, from: 'rat' }, o);
  const s = setup(o.from); grant(s, 'deadhands', ...o.perks);
  const h = husk(s, body, o.hx, o.hy), t = dummy(s, o.tx, o.ty, o.hp, o.foe), hp = t.hp, evs = [];
  s.player.invuln = 0;
  run(s, (q, i) => ({ attack: i === 5, ax: t.x, ay: t.y }), () => s.t > (o.time || 3), 3000, evs);
  return { s, h, t, evs, dealt: hp - t.hp, strike: evs.find((e) => e.type === 'strike' && e.id === h.id), hurt: s.player.maxHp - s.player.hp };
}
// where each body's attack reaches its target from the husk
const DIST = { rat: 45, hound: 120, archer: 200, bomb: 70, brute: 70, lancer: 200, phantom: 45, leech: 45, quillback: 120, warden: 60, digger: 200 };
{
  const bad = [], got = [];
  for (const body in DIST) {
    const r = hands(body, { tx: DIST[body] }), atk = B[body].attack, bolts = atk.count || 1;
    // the same attack from a living host in that body, from the same spot
    const s = setup(body), t = dummy(s, DIST[body], 0), evs = run(s, (q, i) => ({ attack: i === 5, ax: t.x, ay: t.y }), () => s.t > 1.5, 2000), live = evs.find((e) => e.type === 'strike');
    const same = r.strike && ['kind', 'R', 'half', 'dist'].every((k) => r.strike[k] === live[k]);
    if (!same || r.dealt < 1 || r.dealt > bolts) bad.push(body);
    got.push(body + ' ' + r.dealt);
  }
  check('Dead Hands: every body\'s husk makes the attack a living host would, for ' + BASE.handsDmg + ' damage (a Hydra\'s: each bolt)', !bad.length, bad.length ? 'wrong: ' + bad.join(', ') + ' | ' + got.join(', ') : got.join(', '));
}
{
  const at = (d) => hands('archer', { hy: d, ty: d, tx: 200 }).dealt;
  check('  within ' + BASE.handsRadius + ' px, not past it', at(BASE.handsRadius - 4) === 1 && at(BASE.handsRadius + 10) === 0);
  const s = setup('rat'); grant(s, 'deadhands'); const far = husk(s, 'archer', 0, 120), near = husk(s, 'archer', 0, -60);
  const evs = run(s, (q, i) => ({ attack: i === 5, ax: 900, ay: 400 }), () => s.t > 1, 1000);
  check('  only the nearest husk attacks', evs.some((e) => e.type === 'strike' && e.id === near.id) && !evs.some((e) => e.type === 'strike' && e.id === far.id));
  check('  it turns to your cursor', Math.abs(V.angDiff(near.facing, Math.atan2(400 - near.y, 900 - near.x))) < 0.1);
  check('  without the relic, it doesn\'t', (() => { const q = setup('rat'); const h = husk(q, 'archer', 0, 60); return !run(q, (z, i) => ({ attack: i === 5 }), () => q.t > 1, 1000).some((e) => e.type === 'strike' && e.id === h.id); })());
}
{
  const r = hands('hound', { tx: 120 });
  check('A Hound\'s husk lies where it pounced to, and stays a husk', r.s.husks.indexOf(r.h) >= 0 && r.h.x > 700 && !G.handBusy(r.h), 'x ' + r.h.x.toFixed(0));
  const b = hands('bomb', { hx: 0, hy: 60, tx: 100, ty: 60 });
  check('A Bomb\'s explodes and is gone; it can\'t hurt you', b.s.husks.indexOf(b.h) < 0 && b.dealt === 1 && b.hurt === 0, 'dealt ' + b.dealt + ', hurt ' + b.hurt);
  const d = hands('digger', { hx: 0, hy: 100, tx: 200, foe: 'rat', hp: 3 });
  check('A Gravedigger\'s hooks its target, not itself', d.dealt === 1 && has(d.evs, 'haul') && d.s.husks.indexOf(d.h) >= 0 && !d.h.hand.hookOut);
  const c = setup('rat'); grant(c, 'deadhands'); husk(c, 'caller', 0, 80);
  run(c, (q, i) => ({ attack: i % 150 === 5, ax: 900, ay: 400 }), () => c.t > 12, 4000);
  check('A Caller\'s summons Rats, 3 at most', c.entities.filter((e) => e.alive && e.team === 'ally').length === 3);
  const l = hands('bombardier', { tx: 180, time: 5 });
  check('A Bombardier\'s throws a Bomb, for 1 damage too', l.dealt === 1 && l.evs.some((e) => e.type === 'lob'), 'dealt ' + l.dealt);
}
{
  const n = (perks, body) => hands(body || 'archer', { tx: DIST[body || 'archer'], perks });
  check('Perks that add damage don\'t change it', ['executioner', 'ossify', 'millstone', 'tongue', 'mercies'].every((p) => n([p]).dealt === 1) && n(['gore'], 'hound').dealt === 1 && n(['executioner', 'millstone'], 'bombardier').dealt <= 1);
  check('Perks that shape attacks do: Long Reach, Cleave, Skewer, Payload', n(['reach'], 'brute').strike.R === 86 * PZ.PERK_BY_ID.reach.levels[0].v && n(['cleave'], 'brute').strike.half > B.brute.attack.half && n(['skewer'], 'hound').strike.dist === 165 * 1.3 && n(['payload'], 'bomb').strike.R === 115 * 1.3);
  const s = setup('rat'); grant(s, 'deadhands', 'volley', 'ricochet'); husk(s, 'archer', 0, 80);
  run(s, (q, i) => ({ attack: i === 5, ax: 900, ay: 480 }), () => s.projs.length > 0, 600);
  check('  Volley and Ricochet: 3 bolts, that bounce', s.projs.length === 3 && s.projs.every((p) => p.team === 'player' && p.bounces === 2));
  check('  Echo repeats your attack, not the husk\'s', n(['echo'], 'brute').evs.filter((e) => e.type === 'echo').length === 1);
}
{
  const r = hands('archer', { tx: 200, hp: 1, foe: 'rat', perks: ['bloom'] });
  check('Its kills are yours (Corpse Bloom)', r.evs.some((e) => e.type === 'death' && e.id === r.t.id && e.byPlayer) && r.evs.some((e) => e.type === 'blast' && e.small));
}
{
  const s = setup('brute'); grant(s, 'deadhands', 'opengrave'); s.player.hp = 4;
  swapTo(s, husk(s, 'archer', 30)); s.player.y = s.player.py = 330;
  const h = mine(s)[0], t = dummy(s, 60, 0);
  run(s, (q, i) => ({ attack: i % 200 === 5, ax: t.x, ay: t.y }), () => s.t > 8, 4000);
  check('Dead Hands + Open Grave: your old host keeps attacking, and keeps its HP', t.hp < 100 && s.husks.indexOf(h) >= 0 && h.own.hp === 4, 'dealt ' + (100 - t.hp));
  // nobody can hit it: it is no body on the floor
  check('  it is never among the bodies on the floor', !s.entities.some((e) => e.hand));
}
summary('relic scenarios');
