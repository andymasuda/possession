// Scripted scenarios for perks that should work together, judging by their descriptions (not resonances).
// Usage: node test/synergies.js
// check(): a synergy that works, and must keep working. gap(): one the descriptions promise that the game doesn't do;
// it prints GAP without failing the run, and PASS once it is fixed (then make it a check).
const { PZ, G, STEP, setup, enemy, run, remaining, has, check, grant, summary } = require('./harness');
const B = PZ.BODIES, R = PZ.Run, BASE = PZ.BALANCE_BASE, P = PZ.PERK_BY_ID, EG = P.spite.levels[0].v; // (EG: En Garde's number)
let gaps = 0;
const gap = (name, ok, detail) => { if (ok) return check(name, true, detail); gaps++; console.log('GAP   ' + name + (detail ? '  -- ' + detail : '')); };
const aim = (x, y) => ({ ax: x, ay: y === undefined ? 400 : y });
const near = (a, b, tol) => Math.abs(a - b) < (tol || 0.01);
const husk = (s, body, dx, dy, t) => { const h = { id: s.nextId++, body, elite: null, x: 640 + dx, y: 400 + (dy || 0), facing: 0, r: B[body].r, t: t || 2, max: 2, born: 0 }; s.husks.push(h); return h; };
// an enemy that only stands there (it faces up: a shield is never in the way)
const dummy = (s, dx, dy, hp, body) => { const e = enemy(s, body || 'brute', dx, dy || 0); e.maxHp = e.hp = hp || 100; e.stunT = 1e9; e.anchored = true; e.facing = -Math.PI / 2; return e; };
const swap = (s, body) => run(s, (q, i) => ({ possess: i === 1 }), () => s.player.body === body, 30);
const bolt = (s, owner) => G.spawnProj(s, s.player.x + 120, 400, Math.PI, 300, 6, 1, 'enemy', owner.id, 80);
const dueBolt = (s) => { const pr = s.projs[0]; return pr && pr.team === 'enemy' && Math.abs(pr.x - s.player.x) < 42; };
const explosions = (evs) => evs.filter((e) => e.type === 'blast').length;
const mine = (s) => s.projs.filter((p) => p.team === 'player');
// e swings at you; you parry it in time
function parry(s, e, keep) {
  let pressed = false;
  G.beginAttack(s, e, Math.PI);
  return run(s, () => { if (keep) keep(); if (!pressed && e.state === 'windup' && remaining(e) <= 0.05) { pressed = true; return { parry: true }; } }, () => s.player.parryHit || (pressed && e.state !== 'windup'), 900);
}
// your host attacks a 100-HP dummy once: what the first hit deals
const AT = { rat: 45, brute: 70, hound: 110, archer: 200, bomb: 60, digger: 160, bombardier: 180 };
function hit(body, perks, prep) {
  const s = setup(body); grant(s, ...perks);
  const t = dummy(s, AT[body]);
  if (prep) prep(s, t);
  const from = t.hp;
  run(s, (q, i) => ({ attack: i === 1, ...aim(t.x) }), () => t.hp < from || s.t > 6, 2000);
  return from - t.hp;
}

// ---------------------------------------------------------------- "your attacks deal more" x every attack
const MORE = [ // [perk, how much more, what readies it]
  ['grudge', 2, (s) => { s.hostFloors = 2; }], ['ossify', 1], ['freshblood', 1, (s) => { s.possessAt = s.t + 2; }],
  ['retaliate', 2, (s) => { s.player.retaliateReady = true; }], ['spite', EG, (s) => { s.spiteReady = true; }],
  ['executioner', 1, (s, t) => { t.hp = 40; }], ['pain', 2, (s, t) => { t.painMark = true; }],
];
for (const [body, what] of [['rat', 'an arc attack'], ['hound', 'a dash'], ['archer', 'a bolt'], ['bomb', 'your Bomb\'s explosion'], ['digger', 'a hook']]) {
  const b = hit(body, []), got = MORE.map(([id, n, prep]) => [id, hit(body, [id], prep) - b, n]), mill = hit(body, ['millstone']);
  check('+damage perks all apply to ' + what + ', and Millstone doubles it', got.every(([, g, n]) => g === n) && mill === b * 2, got.map(([id, g]) => id + ' +' + g).join(', ') + ', Millstone x' + mill / b);
}
{
  // a thrown Bomb is a host with its own soul, as a Rat is: a perk goes by the Bomb
  const b = hit('bombardier', []), got = MORE.map(([id, n, prep]) => [id, hit('bombardier', [id], id === 'ossify' ? (s) => { s.player.hp = 1; } : prep) - b]), want = { ossify: 1, executioner: 1, pain: 2, spite: EG, retaliate: 2 };
  check('a thrown Bomb: Ossify goes by its own HP, Grudge and Fresh Blood do nothing; it takes your En Garde or Retaliate along', got.every(([id, g]) => g === (want[id] || 0)), got.map(([id, g]) => id + ' +' + g).join(', '));
  check('  Millstone doubles it, Small Mercies adds 1', hit('bombardier', ['millstone']) === b * 2 && hit('bombardier', ['mercies']) === b + 1);
  const next = (body, dx) => { // what two attacks in a row deal, En Garde and Retaliate readied for the first
    const s = setup(body); grant(s, 'spite', 'retaliate'); s.spiteReady = s.player.retaliateReady = true; const f = dummy(s, dx), ds = []; let n = 0;
    run(s, (q, i) => ({ attack: i === 1 || (body === 'bombardier' && ds.length === 1), ...aim(f.x) }), () => ds.length > 1 || s.t > 12, 5000, { push: (e) => { if (e.type === 'hit' && e.id === f.id) ds.push(e.amount); } });
    return ds.concat(s.spiteReady || s.player.retaliateReady ? 'kept' : 'spent').join();
  };
  check('  it deals them once, and so does a Caller\'s Rat with its first bite', next('bombardier', 180) === (5 + EG) + ',3,spent' && next('caller', 110) === (3 + EG) + ',1,spent', next('bombardier', 180) + '; ' + next('caller', 110));
  // readied once the Bomb is out (in the air, or walking): the Bomb gets none of it, your next one does
  const late = (id, when) => {
    const s = setup('bombardier'); grant(s, id); s.player.hp = s.player.maxHp = 50;
    const f = dummy(s, 180), o = dummy(s, -300), ds = []; let at = 0, ready = false;
    const out = () => (when === 'air' ? s.raises.some((r) => r.opts.lob) : s.entities.some((e) => e.alive && e.thrownBy));
    run(s, (q, i) => {
      if (!at && out() && s.player.state === 'move') { // (no parry during the throw's own recovery)
        at = i;
        if (id === 'retaliate') G.damage(s, s.player, 1, o, 1, 0, 0, {});
        else G.spawnProj(s, s.player.x - 60, 400, 0, 300, 6, 1, 'enemy', o.id, 80);
      }
      if (at && !ds.length && (id === 'retaliate' ? s.player.retaliateReady : s.spiteReady)) ready = true;
      return { attack: i === 1 || ds.length === 1, parry: id === 'spite' && at > 0 && i === at + 1, ...aim(f.x) };
    }, () => ds.length > 1 || s.t > 12, 5000, { push: (e) => { if (e.type === 'hit' && e.id === f.id) ds.push(e.amount); } });
    return (ready ? '' : 'never readied: ') + ds.join();
  };
  for (const [id, n, what] of [['spite', EG, 'parry'], ['retaliate', 2, 'are hit']]) {
    const got = [late(id, 'air'), late(id, 'walking')];
    check('  throw a Bomb, then you ' + what + ': that Bomb has no ' + P[id].name + ' bonus, your next one does', got.every((g) => g === '3,' + (3 + n)), got.join('; '));
  }
  const shot = (() => { const s = setup('bombardier'); grant(s, 'spite'); const f = dummy(s, 250); G.throwBomb(s, s.player, s.player.atk, 0, 200, { g: true }); G.damage(s, G.landRaise(s, s.raises[0]), 9, f, 1, 0, 0, { atk: true }); return 100 - f.hp; })();
  check('  a charged Bomb killed early explodes with its bonus too', shot === 3 + EG, 'dealt ' + shot);
  const thrown = (perks) => { const s = setup('bombardier'); grant(s, ...perks); G.throwBomb(s, s.player, s.player.atk, 0, 200); return { s, a: G.landRaise(s, s.raises[0]), f: dummy(s, 250) }; };
  const boom = (perks) => { const { s, a, f } = thrown(perks); G.damage(s, a, 9, f, 1, 0, 0, { atk: true }); return { alive: a.alive, n: 100 - f.hp }; };
  check('  Second Skin, Haunt: it survives one lethal hit; it explodes for Haunt\'s damage too', boom(['secondskin']).alive && boom([]).n === 3 && boom(['haunt']).n === 4);
  check('  Death Throes adds nothing: it already explodes when killed', boom(['throes']).n === 3);
}
{
  const last = (body) => { const s = setup(body); grant(s, 'throes'); s.player.aim = 0; G.kill(s, s.player, null, 'rot'); return s.raises.map((r) => r.body + ' ' + r.team).join(); };
  check('Death Throes: a dying Caller summons one more Rat, a Bombardier throws one more Bomb', last('caller') === 'rat ally' && last('bombardier') === 'bomb ally', last('caller') + '; ' + last('bombardier'));
  const s = setup('caller'); let after = null; const evs = [];
  const rats = () => s.entities.filter((e) => e.alive && e.team === 'ally');
  run(s, () => ({ attack: true, ...aim(900) }), () => s.t > 14, 4000, evs);
  const n = evs.filter((e) => e.type === 'strike' && e.player).length, cd = s.player.cd;
  G.kill(s, rats()[0], null); run(s, () => ({ attack: true, ...aim(900) }), () => s.t > 15, 400, evs); after = evs.filter((e) => e.type === 'strike' && e.player).length;
  check('your Caller doesn\'t waste an attack with 3 Rats out, and is ready the moment one dies', n === 3 && cd <= 0 && after === 4, n + ' summons, then ' + after);
}
{
  check('En Garde and Retaliate add up', hit('brute', ['spite', 'retaliate'], (s) => { s.spiteReady = true; s.player.retaliateReady = true; }) === B.brute.attack.dmg + 2 + EG);
  check('En Garde, then Millstone doubles all of it', hit('rat', ['spite', 'millstone'], (s) => { s.spiteReady = true; }) === (1 + EG) * 2);
  // En Garde on each enemy a wide swing or a piercing dash hits
  const many = (body, perks, at) => { const s = setup(body); grant(s, 'spite', ...perks); s.spiteReady = true; const ts = at.map(([x, y]) => { const e = dummy(s, x, y, 100, body === 'rat' ? 'rat' : 'brute'); e.anchored = false; return e; }); run(s, (q, i) => ({ attack: i === 1, ...aim(1200) }), () => s.t > 1, 600); return ts.map((t) => 100 - t.hp); };
  const c0 = many('rat', [], [[45, 0], [19, 45]]), c1 = many('rat', ['cleave'], [[45, 0], [19, 45]]);
  const k0 = many('hound', [], [[70, 0], [150, 0]]), k1 = many('hound', ['skewer'], [[70, 0], [150, 0]]);
  check('En Garde + Cleave: the wider arc carries it to more enemies', c0[0] === 1 + EG && c1.every((d) => d === 1 + EG), c0 + ' -> ' + c1);
  check('En Garde + Skewer: so does a piercing dash', k0.filter(Boolean).length === 1 && k1.every((d) => d === 2 + EG), k0 + ' -> ' + k1);
}
{
  // a bolt takes the bonus of the attack that fired it, however soon you fire again
  const shoot = (dx, perks, lv) => {
    const s = setup('archer'); grant(s, 'spite', ...perks); for (let k = 1; k < lv; k++) R.upgradePerk(s.run, 'quick'); s.mods = s.run.mods; G.computeAtk(s, s.player);
    const t = dummy(s, dx), hits = []; s.spiteReady = true;
    run(s, () => ({ attack: true, ...aim(t.x) }), () => hits.length > 1 || s.t > 6, 3000, { push: (e) => { if (e.type === 'hit' && e.id === t.id) hits.push(e.amount); } });
    return hits[0];
  };
  check('En Garde: an Archer\'s bolt carries it', shoot(450, [], 1) === 1 + EG);
  const q = [[450, 2], [560, 2], [450, 3]].map(([dx, lv]) => [dx + ' px, level ' + lv, shoot(dx, ['quick'], lv)]);
  check('  with Quickening too, at any distance', q.every(([, d]) => d === 1 + EG), q.map((x) => x.join(': ')).join('; ') + ' (' + (1 + EG) + ' expected)');
  const back = (used) => { const s = setup('brute'); grant(s, 'spite'); s.spiteReady = used; run(s, (q2, i) => ({ attack: i === 1, ...aim(900) }), () => s.t > 1, 600); const a = dummy(s, 250, 0, 100, 'archer'); bolt(s, a); run(s, () => ({ parry: dueBolt(s) }), () => a.hp < 100 || s.t > 4, 900); return 100 - a.hp; };
  check('  and a bolt you parry later doesn\'t get a bonus already spent', back(true) === back(false), back(true) + ' damage, ' + back(false) + ' without');
}

// ---------------------------------------------------------------- parries
{
  const still = (perks, dx) => { // parry as a spirit, take a husk, run back and attack: is it still stunned?
    const s = setup('spirit'); grant(s, 'spite', ...perks); const e = enemy(s, 'brute', 70, 0); e.maxHp = e.hp = 50; husk(s, 'rat', -dx).infinite = true; parry(s, e);
    const h0 = e.hp;
    run(s, () => { const q = s.player, a = Math.atan2(e.y - q.y, e.x - q.x); return q.body === 'spirit' ? { mx: -1, wait: false, ...aim(e.x, e.y) } : { mx: Math.cos(a), my: Math.sin(a), wait: false, attack: Math.hypot(e.x - q.x, e.y - q.y) < 60 + e.r, ...aim(e.x, e.y) }; }, () => e.hp < h0 || s.t > 8, 4000);
    return { dealt: h0 - e.hp, left: e.stunT || 0 };
  };
  const a = still([], 200), b = still(['concussion'], 200);
  check('En Garde + Concussion: time to take a husk 200 px away and land the bonus on a stunned enemy', a.dealt === 1 + EG && a.left <= 0 && b.dealt === 1 + EG && b.left > 0.4, 'stun left ' + a.left.toFixed(2) + ' s -> ' + b.left.toFixed(2) + ' s');
}
{
  const s = setup('brute'); grant(s, 'standfast', 'ossify', 'spite', 'misdirect', 'concussion'); s.player.hp = 4;
  const e = enemy(s, 'brute', 70, 0); parry(s, e);
  check('one parry feeds En Garde, Stand Fast, Misdirect and Concussion at once', s.spiteReady && s.player.hp === 5 && near(e.stunT, 2, 0.1) && near(e.provokeT, 12, 0.1), 'stun ' + e.stunT.toFixed(1) + ' s, turned ' + e.provokeT.toFixed(1) + ' s');
  check('  Concussion\'s extra stun doesn\'t eat into Misdirect\'s 10 s', near(e.provokeT - e.stunT, BASE.misdirectTime, 0.1));
  const t = dummy(s, 0, 60); G.damage(s, t, 2, s.player, 0, 1, 0, { atk: true });
  check('  Stand Fast + Ossify: healed to full, your attacks deal +1', 100 - t.hp === 3, 'dealt ' + (100 - t.hp));
}
{
  // Juggernaut: a blow mid-dash is a parry, for every parry perk
  const jug = (perks, struck) => {
    const s = setup('lancer'); grant(s, 'juggernaut', ...perks); s.player.hp = 2; const br = enemy(s, 'brute', 0, 300); let done = false, end = null, next = null, seen = false;
    run(s, (q, i) => { const p = s.player; if (p.state === 'strike') { seen = true; if (struck && !done) { done = true; G.damage(s, p, 2, br, 0, -1, 0, { atk: true }); } } return { attack: i === 1 || end !== null, ...aim(1100) }; },
      () => { const p = s.player; if (seen && end === null && p.state === 'move') end = s.t; if (end !== null && p.state === 'windup') next = s.t; return next !== null || s.t > 6; }, 3000);
    return { s, br, wait: next - end };
  };
  const a = jug(['spite', 'standfast', 'misdirect', 'concussion'], true);
  check('Juggernaut + En Garde, Stand Fast, Misdirect, Concussion: a hit mid-dash feeds them all', a.s.player.strikeBonus === EG && a.s.player.hp === 3 && a.br.misdirected && a.br.provokeT > 5, 'bonus ' + a.s.player.strikeBonus + ', hp ' + a.s.player.hp + ', turned ' + a.br.provokeT.toFixed(1) + ' s');
  const w = jug([], true).wait, w0 = jug([], false).wait;
  check('  and resets your attack cooldown, as the help screen says a parry does', w < 0.1, 'next attack ' + w.toFixed(2) + ' s after the dash (' + w0.toFixed(2) + ' s with no parry)');
}
{
  // a parry while you are invulnerable (Swift Possession and Afterimage give 2 s of it)
  const swift = (kind) => {
    const s = setup('spirit'); grant(s, 'swift', 'spite'); husk(s, 'brute', 0); run(s, null, () => s.player.body === 'brute', 5);
    if (kind === 'attack') { parry(s, enemy(s, 'brute', 70, 0)); return s.spiteReady; }
    bolt(s, dummy(s, 250, 0, 100, 'archer')); run(s, () => ({ parry: dueBolt(s) }), () => s.player.parryHit || s.t > 1.5, 600); return s.spiteReady;
  };
  const after = () => { const s = setup('brute'); grant(s, 'afterimage', 'misdirect'); G.kill(s, s.player, null, 'rot'); const e = enemy(s, 'brute', 70, 0); parry(s, e); return !!e.misdirected; };
  check('Swift Possession + En Garde: you can parry a bolt while invulnerable', swift('bolt') === true);
  check('  and an attack', swift('attack') === true, 'the parry misses');
  check('Afterimage + Misdirect: likewise as a spirit', after(), 'the parry misses');
}
{
  const s = setup('brute'); grant(s, 'misdirect', 'provoke'); const e = enemy(s, 'brute', 70, 0); e.maxHp = e.hp = 50; parry(s, e);
  const t0 = e.provokeT; G.damage(s, e, 1, s.player, 1, 0, 0, { atk: true });
  check('Misdirect + Provoke: attacking what you parried doesn\'t cut its time short', e.provokeT >= t0, t0.toFixed(1) + ' s -> ' + e.provokeT.toFixed(1) + ' s');
  const s2 = setup('brute'); grant(s2, 'provoke'); R.upgradePerk(s2.run, 'provoke'); s2.mods = s2.run.mods;
  const e2 = enemy(s2, 'brute', 70, 0); e2.maxHp = e2.hp = 50; G.damage(s2, e2, 1, s2.player, 1, 0, 0, { atk: true }); const t2 = e2.provokeT; parry(s2, e2);
  check('  nor does parrying one you provoked', e2.provokeT >= t2 - 1.5, t2.toFixed(1) + ' s -> ' + e2.provokeT.toFixed(1) + ' s');
}
{
  const s = setup('brute'); grant(s, 'misdirect', 'concussion'); const d = enemy(s, 'digger', 200, 0); G.beginAttack(s, d, Math.PI);
  run(s, () => ({ parry: !!s.projs[0] && s.projs[0].x - s.player.x < 55 }), () => d.stunT > 0 || s.t > 3, 900);
  check('Concussion: a Gravedigger whose hook you parry is stunned 1 s longer', near(d.stunT, 2, 0.05), (d.stunT || 0).toFixed(2) + ' s');
  check('  Misdirect: and it turns on the others', d.provokeT > 0, 'turned for ' + d.provokeT + ' s');
}

// ---------------------------------------------------------------- bolts
{
  const claim = (perks, how) => {
    const s = setup('brute'); grant(s, 'riposte', ...perks); bolt(s, dummy(s, 400, 0, 100, 'archer'));
    run(s, (q, i) => (how === 'parry' ? { parry: dueBolt(s), ...aim(900) } : { attack: i === 1, ...aim(900) }), () => mine(s).length > 0 || s.t > 2, 600);
    return mine(s);
  };
  for (const how of ['parry', 'riposte']) {
    const b = claim(['volley', 'ricochet'], how), t = claim(['volley', 'tongue'], how);
    const what = how === 'parry' ? 'a parried bolt' : 'a bolt Riposte reflects';
    check('Volley + Ricochet: ' + what + ' splits into 3, and all 3 bounce', b.length === 3 && b.every((p) => p.bounces === 2), b.map((p) => p.bounces).join());
    check('Volley + Black Tongue: ' + what + ' splits into 3, and all 3 pierce', t.length === 3 && t.every((p) => p.pierce), t.filter((p) => p.pierce).length + ' of ' + t.length + ' pierce');
  }
  const reach = (perks) => { const s = setup('rat'); grant(s, 'riposte', ...perks); const a = dummy(s, 400, 0, 100, 'archer'), pr = G.spawnProj(s, 640, 490, Math.PI / 2, 1, 6, 1, 'enemy', a.id, 80); run(s, (q, i) => ({ attack: i === 1, ...aim(720, 470) }), () => s.t > 0.4, 300); return pr.team === 'player'; };
  check('Riposte + Long Reach + Cleave: the bigger arc reflects bolts a plain one misses', !reach([]) && reach(['reach', 'cleave']), reach([]) + ' -> ' + reach(['reach', 'cleave']));
  const s = setup('brute'); grant(s, 'riposte'); const d = enemy(s, 'digger', 250, 0); G.beginAttack(s, d, Math.PI); let swung = false;
  run(s, () => { if (!swung && s.projs[0] && s.projs[0].x - s.player.x < 220) { swung = true; return { attack: true, ...aim(900, 250) }; } return aim(900, 250); }, () => s.t > 3, 1500);
  const moved = Math.hypot(s.player.x - 640, s.player.y - 400);
  check('Riposte against a Gravedigger\'s hook doesn\'t haul you across the room', moved < 100, 'you moved ' + moved.toFixed(0) + ' px');
}
{
  const shr = (...perks) => { const s = setup('brute'); grant(s, 'haunt', 'shrapnel', ...perks); G.kill(s, s.player, null, 'rot'); return mine(s); };
  check('Shrapnel + Haunt: 6 bolts; + Ricochet: they bounce', shr().length === 6 && shr('ricochet').every((p) => p.bounces === 2));
  check('Shrapnel + Black Tongue: your bolts deal +1 damage', shr('tongue').every((p) => p.dmg === 2), 'each deals ' + shr('tongue')[0].dmg);
  const vt = (perks) => { const s = setup('archer'); grant(s, ...perks); run(s, (q, i) => ({ attack: i === 1, ...aim(1200) }), () => mine(s).length > 0, 200); return mine(s); };
  check('Volley + Black Tongue + Ricochet: 3 bolts, each +1 damage and bouncing', vt(['volley', 'tongue', 'ricochet']).every((p) => p.dmg === 2 && p.bounces === 2) && vt(['volley', 'tongue']).length === 3);
}
{
  const ghosts = (perk, perks, body) => { const s = setup(body); grant(s, perk, ...perks); let n = 0; run(s, (q, i) => { if (perk === 'throes' && i === 1) G.kill(s, s.player, null, 'rot'); return { attack: i === 1, ...aim(1200) }; }, () => { n = Math.max(n, s.projs.filter((p) => p.ghost).length); return s.t > 1; }, 600); return n; };
  check('Echo + Volley: the repeat fires 3 bolts too', ghosts('echo', ['volley'], 'archer') === 3, ghosts('echo', ['volley'], 'archer') + ' bolt (a Hydra: ' + ghosts('echo', [], 'quillback') + ' of its 3)');
  check('Death Throes + Volley: so does the last attack', ghosts('throes', ['volley'], 'archer') === 3, ghosts('throes', ['volley'], 'archer') + ' bolt (a Hydra: ' + ghosts('throes', [], 'quillback') + ' of its 3)');
}

// ---------------------------------------------------------------- your host dies, or you leave it
{
  // your host is killed next to a dummy, with Death Throes: what its last attack deals, and whether En Garde is still ready
  const die = (body, perks, prep, how) => {
    const s = setup(body); grant(s, 'throes', ...perks); const t = dummy(s, AT[body]);
    run(s, () => aim(t.x), null, 2); if (prep) prep(s, t); const from = t.hp;
    if (how === 'rot') G.kill(s, s.player, null, 'rot'); else G.damage(s, s.player, 99, enemy(s, 'rat', -300, 0), 1, 0, 0, { atk: true });
    const after = s.spiteReady; run(s, () => aim(t.x), () => s.t > 1 && !s.raises.length, 900); return { s, t, after, n: from - t.hp };
  };
  const last = (...a) => die(...a).n;
  for (const body of ['brute', 'hound', 'archer', 'bomb']) {
    const b = last(body, []), got = MORE.filter(([id]) => id !== 'ossify').map(([id, n, prep]) => [id, last(body, [id], id === 'retaliate' ? null : prep) - b, n]);
    check('Death Throes (' + body + '): the last attack takes your +damage perks; Millstone doubles it', b === B[body].attack.dmg && got.every(([, g, n]) => g === n) && last(body, ['millstone']) === b * 2, b + '; ' + got.map(([id, g]) => id + ' +' + g).join(', '));
  }
  const b = B.brute.attack.dmg, charged = (s) => { s.spiteReady = true; };
  check('  Retaliate: not if the host rots away', last('brute', ['retaliate'], null, 'rot') === b);
  check('  Ossify: no (a dying host isn\'t at full HP)', last('brute', ['ossify']) === b);
  check('  Gore on a dash, Black Tongue on a bolt: +1', last('hound', ['gore']) === B.hound.attack.dmg + 1 && last('archer', ['tongue']) === B.archer.attack.dmg + 1);
  check('  Provoke: it turns whoever it hits', die('brute', ['provoke']).t.provokeT > 0);
  const lv2 = (() => { const s = setup('brute'); grant(s, 'throes', 'spite'); R.upgradePerk(s.run, 'spite'); s.mods = s.run.mods; const t = dummy(s, 70); run(s, () => aim(t.x), null, 2); s.spiteReady = true; G.kill(s, s.player, null, 'rot'); return 100 - t.hp; })();
  check('  En Garde at level 2: +3', lv2 === b + 3, 'dealt ' + lv2);
  // the charge is spent on it: your next host's first attack has none
  const g = die('brute', ['spite'], charged); husk(g.s, 'brute', g.s.player.x - 640, g.s.player.y - 400); swap(g.s, 'brute');
  const from = g.t.hp; run(g.s, () => ({ attack: true, ...aim(g.t.x, g.t.y) }), () => g.t.hp < from || g.s.t > 8, 3000);
  check('  En Garde: the last attack uses it up, so your next host doesn\'t get it too', g.n === b + EG && !g.after && from - g.t.hp === b, g.n + ', then ' + (from - g.t.hp));
  // killed while winding up a charged attack: the last attack is that one (once)
  const cut = (id, prep) => { const s = setup('brute'); grant(s, 'throes', id); const t = dummy(s, 70); run(s, () => aim(t.x), null, 2); prep(s); G.beginAttack(s, s.player, 0); G.kill(s, s.player, null, 'rot'); return (100 - t.hp) + (s.spiteReady ? ' kept' : ''); };
  check('  killed while winding up a charged attack: the last attack has the charge', cut('spite', charged) === String(b + EG) && cut('retaliate', (s) => { s.player.retaliateReady = true; }) === String(b + 2), cut('spite', charged));
  // ...and killed once the charged attack has landed, it has none left
  const s2 = setup('brute'); grant(s2, 'throes', 'spite'); const t2 = dummy(s2, 70); s2.spiteReady = true; run(s2, (q, i) => ({ attack: i === 1, ...aim(t2.x) }), () => t2.hp < 100, 900);
  const one = 100 - t2.hp; G.kill(s2, s2.player, null, 'rot');
  check('  killed after a charged attack landed: the last attack has no bonus', one === b + EG && 100 - t2.hp === one + b, one + ', then ' + (100 - t2.hp - one));
  const bd = die('bombardier', ['spite'], charged), bf = bd.t.hp, dg = die('digger', ['spite'], charged);
  run(bd.s, () => aim(bd.t.x), () => bd.t.hp < bf || bd.s.t > 8, 4000);
  check('  a Bombardier\'s last Bomb takes it along; a Gravedigger makes no last attack, so you keep it', 100 - bd.t.hp === B.bomb.attack.dmg + EG && !bd.after && dg.after, 'Bomb dealt ' + (100 - bd.t.hp));
  const al = (id) => { const s = setup('brute'); grant(s, 'throes', id); s.hostFloors = 2; s.possessAt = s.t; s.spiteReady = true; const t = dummy(s, 200), a = G.makeEntity(s, 'archer', 700, 400, 'ally', { facing: 0 }); G.computeAtk(s, a); G.damage(s, a, 99, t, -1, 0, 0, { atk: true }); run(s, null, () => t.hp < 100 || s.t > 2, 900); return 100 - t.hp + (s.spiteReady ? ' kept' : ' spent'); };
  check('  an ally\'s last attack has its own Retaliate, not your Grudge, Fresh Blood or En Garde', al('retaliate') === (B.archer.attack.dmg + 2) + ' kept' && ['grudge', 'freshblood', 'spite'].every((id) => al(id) === B.archer.attack.dmg + ' kept'), ['retaliate', 'grudge', 'freshblood', 'spite'].map((id) => id + ' ' + al(id)).join(', '));
}
{
  const pall = (early) => { const s = setup('brute'); grant(s, 'pallbearer', 'haunt'); husk(s, 'rat', 12); swap(s, 'rat'); const al = s.entities.find((e) => e.alive && e.team === 'ally'); if (early) G.damage(s, al, 99, enemy(s, 'hound', 60, 60), 1, 0, 0, { atk: true }); return explosions(run(s, null, () => s.t > 6, 3000)); };
  check('Pallbearer + Haunt: your old host explodes when its 5 s are up', pall(false) === 1);
  check('  and if enemies kill it first', pall(true) === 1, pall(true) + ' explosions');
}
{
  const s = setup('brute'); grant(s, 'leap', 'haunt', 'entrance', 'freshblood'); const h = husk(s, 'hound', 200), by = dummy(s, 0, 80), at = dummy(s, 200, 80);
  run(s, (q, i) => ({ possess: i === 1, ...aim(h.x) }), () => s.player.body === 'hound', 30);
  check('Soul Leap + Haunt + Grand Entrance: one explodes where you left, the other where you land', 100 - by.hp === 1 && 100 - at.hp === 1, (100 - by.hp) + ' and ' + (100 - at.hp));
  G.damage(s, at, 2, s.player, 0, 1, 0, { atk: true });
  check('  and Fresh Blood adds +1 from there', 100 - at.hp === 4);
}
{
  const s = setup('brute'); grant(s, 'secondskin', 'retaliate', 'thorns'); const e = dummy(s, 70); G.damage(s, s.player, 9, e, -1, 0, 0, { atk: true });
  const thorn = 100 - e.hp; G.beginAttack(s, s.player, 0);
  check('Second Skin + Retaliate + Crown of Thorns: surviving a lethal hit triggers both', s.player.hp === 1 && thorn === 2 && s.player.strikeBonus === 2, 'hp ' + s.player.hp + ', thorns ' + thorn + ', bonus ' + s.player.strikeBonus);
}

// ---------------------------------------------------------------- what a kill sets off x everything that kills
const vic = (s, dx, dy, hp, body) => { const e = dummy(s, dx, dy, 5, body); e.hp = hp || 1; return e; };
const press = (key, x) => (s, i) => Object.assign(aim(x || 900), i === 1 ? { [key]: true } : {});
const KILLS = { // source: [host, its perks, (s) => [victim, presses]]
  'an attack': ['brute', [], (s) => [vic(s, 70), press('attack')]],
  'a bolt': ['archer', [], (s) => [vic(s, 200), press('attack')]],
  'Corpse Bloom': ['brute', ['bloom'], (s) => { vic(s, 70); return [vic(s, 160), press('attack')]; }],
  'Grand Entrance': ['brute', ['entrance'], (s) => { husk(s, 'brute', 12, 0, 1); return [vic(s, 0, 90), press('possess')]; }],
  'Chain Husk': ['brute', ['chain'], (s) => { husk(s, 'brute', 12, 0, 1); return [vic(s, 0, 150), press('possess')]; }],
  'Pyre': ['brute', ['pyre'], (s) => { husk(s, 'rat', 300, 0, 0.1); return [vic(s, 300, 60)]; }],
  'Echo': ['brute', ['echo'], (s) => [vic(s, 70, 0, 3), press('attack')]],
  'Crown of Thorns': ['brute', ['thorns'], (s) => { const v = vic(s, 0, 80); G.damage(s, s.player, 1, v, 0, -1, 0, { atk: true }); return [v]; }],
  'a reflected bolt': ['brute', ['riposte'], (s) => { const v = vic(s, 250, 0, 1, 'archer'); G.spawnProj(s, 730, 400, Math.PI, 200, 6, 1, 'enemy', v.id, 80); return [v, press('attack')]; }],
  'Haunt': ['brute', ['haunt'], (s) => { husk(s, 'brute', 12, 0, 1); return [vic(s, 0, 90), press('possess')]; }],
  'a thrown Bomb': ['bombardier', [], (s) => [vic(s, 200), press('attack', 840)]],
  'a Caller\'s Rat': ['caller', [], (s) => { const r = G.landRaise(s, G.summonRat(s, 690, 400, 'ally', s.player)); r.cd = 0; return [vic(s, 90)]; }],
};
for (const [what, [body, own, make]] of Object.entries(KILLS)) {
  const go = (perk) => {
    const s = setup(body); grant(s, ...own.filter((id) => id !== perk), perk); const p = s.player; p.maxHp += 3; p.rotPause = 99;
    s.gorgeCount = what === 'Corpse Bloom' ? 0 : 1;
    const evs = [], [v, act] = make(s);
    run(s, act, () => s.t > 2.5, 2400, evs); const d = evs.find((e) => e.type === 'death' && e.id === v.id);
    return { s, evs, d };
  };
  const b = go('bloom'), k = go('knell'), g = go('vamp'), heals = g.evs.filter((e) => e.type === 'heal');
  check(what + ' kills: Corpse Bloom and Death Knell count it', !!b.d && b.evs.some((e) => e.type === 'blast' && e.R === 82 && e.x === b.d.x && e.y === b.d.y) && k.s.knellN >= 1);
  const ok = heals.length > 0 && heals.every((e) => e.id === g.s.player.id), say = heals.length ? (ok ? '' : 'it heals the host you left') : 'not counted';
  check('  and Gorge', ok, say);
}
{
  // Gorge: a heal earned as a spirit waits for a host
  const s = setup('spirit'); grant(s, 'vamp'); for (let i = 0; i < 3; i++) G.kill(s, vic(s, 200, 60 * i), s.player);
  const h = husk(s, 'brute', 0, 0, 0.8); G.possess(s, h); const hp = s.player.hp; G.kill(s, vic(s, 200, -60), s.player);
  check('Gorge: kills as a spirit count towards your next host\'s first heal, once', s.player.hp === hp + 1 && s.gorgeCount === 0, hp + ' -> ' + s.player.hp);
}
{
  // Overkill: a kill deals the next enemy 1, plus what is left over
  const leap = (body, perks, prep) => { const s = setup(body); grant(s, 'overkill', ...perks); const v = vic(s, AT[body]), n = dummy(s, AT[body], -150); if (prep) prep(s, v); run(s, (q, i) => ({ attack: i === 1, ...aim(v.x) }), () => s.t > 3, 1500); return 100 - n.hp; };
  const b = leap('brute', []), e = leap('brute', ['spite'], (s) => { s.spiteReady = true; }), m = leap('brute', ['millstone']);
  check('Overkill + En Garde, Millstone: the extra damage leaps on', b === 2 && e === 2 + EG && m === 4, b + ' -> ' + e + ', ' + m);
  check('Overkill: a thrown Bomb\'s extra damage leaps too', leap('bombardier', []) === 3, leap('bombardier', []) + ' of 3');
  const chain = (perks) => { const s = setup('spirit'); grant(s, 'chain', ...perks); const h = husk(s, 'rat', 0); const v = vic(s, 120, 0, 2), n = dummy(s, 220, 0); G.possess(s, h); return [!v.alive, 100 - n.hp]; };
  const c = chain(['overkill']);
  check('Chain Husk kills its target', chain([])[0]);
  check('Chain Husk + Overkill: a kill with nothing left over still deals 1', c[0] && c[1] === 1, c[1] + ' damage leaps to the next enemy');
  const row = setup('brute'); grant(row, 'overkill'); const rats = [60, 160, 260].map((dx) => vic(row, dx)), last = dummy(row, 360); G.damage(row, rats[0], 1, row.player, 1, 0, 0, { atk: true });
  check('Overkill: its kills set it off again, down a row of 1-HP enemies', rats.every((r) => !r.alive) && 100 - last.hp === 1, rats.filter((r) => !r.alive).length + ' of 3 killed, the last in line took ' + (100 - last.hp));
}
{
  const two = (perks) => { const s = setup('spirit'); grant(s, 'chain', ...perks); const h = husk(s, 'rat', 0), v = vic(s, 0, 100, 4); G.possess(s, h); return !v.alive; };
  check('Grand Entrance + Chain Husk: the shockwave takes a 4-HP enemy to 3, and the chain kills it', !two([]) && two(['entrance']));
}

// ---------------------------------------------------------------- enemies against each other
{
  const foe = (perks, prep) => { const s = setup('rat'); grant(s, ...perks); const t = dummy(s, 300), r = enemy(s, 'rat', 255, 0); prep(s, r); G.beginAttack(s, r, 0); run(s, null, () => r.state === 'recover' || s.t > 2, 600); return 100 - t.hp; };
  const prov = (s, r) => { r.provokeT = 9; }, mask = (s) => { s.player.maskT = 9; }, mis = (s, r) => { r.provokeT = 9; r.misdirected = true; };
  check('Discord + Provoke, Masquerade: turned enemies hit twice as hard', foe(['discord'], prov) === 2 * foe([], prov) && foe(['discord'], mask) === 2 * foe([], mask));
  check('Discord + Misdirect: doubled, then +2', foe(['discord', 'misdirect'], mis) === 4, foe(['misdirect'], mis) + ' -> ' + foe(['discord', 'misdirect'], mis));
  const lured = (perks) => { const s = setup('spirit'); grant(s, 'lure', ...perks); const a = enemy(s, 'rat', 100, 0), b = vic(s, 160, 0, 1, 'hound'); a.cd = 0; const evs = run(s, () => { s.player.invuln = 9; }, () => !b.alive || s.t > 4, 2000); const h = s.husks.find((x) => x.body === 'hound'); return { d: evs.find((e) => e.type === 'death' && e.id === b.id), ess: s.stats.essence, max: h && h.max }; };
  const l = lured([]), v = lured(['ventriloquy', 'lingering']);
  check('Lure + Ventriloquy + Lingering: a lured kill pays +1, and its husk lasts (2.5 + 2) x 2 s', !!l.d && v.ess - l.ess === 1 && near(v.max, (BASE.huskTime + 2) * 2), 'essence ' + l.ess + ' -> ' + v.ess + ', husk ' + l.max + ' -> ' + v.max + ' s');
  const bomb = (perks) => { const s = setup('brute'); grant(s, ...perks); const b = enemy(s, 'bomb', 300, 0), t = dummy(s, 360, 0); enemy(s, 'rat', 300, 60); G.kill(s, b, s.player); return [100 - t.hp, s.stats.essence]; };
  check('Discord, Ventriloquy: a Bomb you kill explodes for double, and its kills pay', bomb(['discord'])[0] === 6 && bomb(['ventriloquy'])[1] - bomb([])[1] === 1);
  const pv = (body, perks) => { const s = setup(body); grant(s, 'provoke', ...perks); const ts = [dummy(s, 260, -50), dummy(s, 260, 0), dummy(s, 260, 50)]; run(s, (q, i) => ({ attack: i === 1, ...aim(900) }), () => s.t > 1.5, 900); return ts.filter((t) => t.provokeT > 0).length; };
  check('Provoke + Volley: each bolt turns whoever it hits', pv('archer', []) === 1 && pv('archer', ['volley']) === 3, pv('archer', []) + ' -> ' + pv('archer', ['volley']));
}

// ---------------------------------------------------------------- husks, healing and hosts
{
  const fade = (perks) => { const s = setup('brute'); grant(s, 'pyre', ...perks); G.kill(s, enemy(s, 'rat', 300, 0), s.player); const evs = run(s, null, () => s.t > 6, 3000); return explosions(evs); };
  check('Pyre: a faded husk explodes', fade([]) === 1);
  check('  but never with Mirror, which keeps husks from disappearing (intended)', fade(['mirror']) === 0, fade(['mirror']) + ' explosions');
  const s = setup('spirit'); grant(s, 'hunger', 'ossify'); const h = husk(s, 'brute', 0, 0, 0.2); G.possess(s, h); const t = dummy(s, 70); G.damage(s, t, 2, s.player, 1, 0, 0, { atk: true });
  check('Hunger + Ossify: a faded husk still starts at full HP, so +1 damage', 100 - t.hp === 3);
  const eat = setup('brute'); grant(eat, 'carrion', 'mirror', 'ossify'); eat.swapCd = 5; eat.player.hp = 4; const k = husk(eat, 'rat', 12, 0, 0.01); k.kept = true; run(eat, null, () => k.t === 0, 60); run(eat, (q, i) => ({ possess: i === 1 }), null, 10);
  check('Carrion + Mirror: a fully faded husk can still be eaten', eat.player.hp === 5 && eat.husks.length === 0);
  const r = setup('brute'); grant(r, 'bulwark', 'ossify'); r.outcome = 'exit'; R.endFloor(r.run, r);
  check('Bulwark + Ossify: a host at full HP is still at full HP after the +1', r.run.carry.hp === 6 && r.run.carry.maxHp === 6);
  const m = setup('hound'); grant(m, 'mercies', 'bulwark'); m.player.maxHp = m.player.hp = 5; const mt = dummy(m, 70); G.damage(m, mt, 2, m.player, 1, 0, 0, { atk: true });
  check('Small Mercies + Bulwark: a Hound grown past 2 HP keeps its +1', 100 - mt.hp === 3);
  const run0 = R.newRun('heart', 0); run0.floor = 5; run0.carry = { body: 'brute', hp: 5, maxHp: 5, elite: null }; R.takePerk(run0, 'heart');
  const hs = R.beginFloor(run0), now = hs.player.maxHp;
  check('Ossuary Heart: the host you already have gets the +1 max HP (for Grudge, Bulwark and other one-host builds)', now === 6, 'max HP ' + now + '; your next host gets it');
}
{
  const atk = (body, ...perks) => { const s = setup(body); grant(s, ...perks); return s.player.atk; };
  check('Long Reach + Skewer, Payload, Cleave: all multiply', near(atk('hound', 'reach', 'skewer').dist, 165 * PZ.PERK_BY_ID.reach.levels[0].v * 1.3) && near(atk('bomb', 'reach', 'payload').R, 115 * PZ.PERK_BY_ID.reach.levels[0].v * 1.3) && near(atk('brute', 'reach', 'cleave').R, 86 * PZ.PERK_BY_ID.reach.levels[0].v));
  {
    // how far an Archer's bolt flies (with room to: the walls are out of the way unless it bounces), your own, an echo's and Death Throes'
    const RM = PZ.PERK_BY_ID.reach.levels[0].v, RB = 1.2;
    const life = (how, ...perks) => {
      const s = setup('archer'); grant(s, ...(how === 'echo' ? ['echo'] : how === 'throes' ? ['throes'] : []), ...perks);
      let l = 0; run(s, (q, i) => { if (how === 'throes' && i === 1) G.kill(s, s.player, null, 'rot'); return { attack: how !== 'throes' && i === 1, wait: true, ax: 1200, ay: 400 }; }, () => { const b = s.projs.find((p) => how === 'own' ? !p.ghost : p.ghost); if (b) l = b.life; return !!b; }, 400);
      return l;
    };
    for (const how of ['own', 'echo', 'throes']) check('Long Reach: an Archer\'s bolt flies longer' + ({ own: '', echo: ' (Echo\'s too)', throes: ' (Death Throes\' too)' })[how], near(life(how, 'reach') / life(how), RM, 0.02), life(how).toFixed(2) + ' s -> ' + life(how, 'reach').toFixed(2) + ' s');
    check('  and Ricochet\'s range multiplies with it', near(life('own', 'reach', 'ricochet') / life('own'), RM * RB, 0.02), life('own', 'reach', 'ricochet').toFixed(2) + ' s');
    const path = (...perks) => { const s = setup('archer'); grant(s, ...perks); let d = 0, b = null; run(s, (q, i) => ({ attack: i === 1, wait: true, ax: 1200, ay: 400 }), () => { b = b || s.projs[0]; if (b && b.alive) d += Math.hypot(b.x - b.px, b.y - b.py); return !!b && !b.alive; }, 3000); return d; };
    check('  so a bouncing bolt covers more ground', path('ricochet', 'reach') > path('ricochet') * 1.15, path('ricochet').toFixed(0) + ' -> ' + path('ricochet', 'reach').toFixed(0) + ' px');
    const foe = setup('rat'); grant(foe, 'reach'); const e = enemy(foe, 'archer', 200, 0);
    check('  an enemy Archer\'s doesn\'t', !e.atk.reach && e.atk.range === B.archer.attack.range);
    const c = setup('caller'); grant(c, 'reach'); const rat = G.landRaise(c, G.summonRat(c, 700, 400, 'ally', c.player));
    check('Long Reach: a Caller\'s Rats bite farther', near(rat.atk.R, B.rat.attack.R * RM), B.rat.attack.R + ' -> ' + rat.atk.R);
  }
  check('Quickening + Millstone: cooldowns multiply', near(atk('brute', 'quick', 'millstone').cd, B.brute.attack.cd * 1.2));
  const r = (perks) => { const s = setup('brute'); grant(s, ...perks); husk(s, 'rat', 300, 0, 0.1); const b = run(s, null, () => s.t > 0.5, 200).find((e) => e.type === 'blast'); return b.R; };
  check('Payload + Pyre: a bigger explosion', near(r(['pyre', 'payload']), r(['pyre']) * 1.3));
}

// ---------------------------------------------------------------- your allies: what they inherit
{
  const ally = (body, perks) => { // swap out of `body` with Pallbearer
    const s = setup(body); grant(s, 'pallbearer', ...perks); s.player.speed *= s.mods.hostSpeedMul; /* (in play a host takes it as a floor begins) */ husk(s, 'rat', 0); G.possess(s, s.husks[0]);
    return { s, a: s.entities.find((e) => e.alive && e.team === 'ally') };
  };
  const rat = (perks) => { const s = setup('caller'); grant(s, ...perks); return { s, a: G.landRaise(s, G.summonRat(s, 700, 400, 'ally', s.player)) }; };
  // `a` attacks a dummy dx away, alone: what it deals to each
  const blow = ({ s, a }, at, prep) => {
    a.x = a.px = 300; a.y = a.py = 200; s.player.x = s.player.px = 1100; s.player.y = s.player.py = 700;
    const ts = at.map((dx) => { const t = dummy(s, dx - 340, -200); t.anchored = false; return t; });
    if (prep) prep(s, ts[0]);
    const from = ts.map((t) => t.hp); let bolts = 0;
    G.beginAttack(s, a, 0);
    run(s, () => { a.cd = 99; }, () => { bolts = Math.max(bolts, s.projs.length); return s.t > 2; }, 1500);
    return { d: ts.map((t, i) => from[i] - t.hp), bolts, ts };
  };
  check('Millstone doubles a Rat\'s damage, as it doubles its cooldown', blow(rat([]), [45]).d[0] === 1 && blow(rat(['millstone']), [45]).d[0] === 2 && near(rat(['millstone']).a.atk.cd, B.rat.attack.cd * 2));
  check('  and Pallbearer\'s host\'s, after its other bonuses', blow(ally('hound', ['millstone']), [90]).d[0] === 4 && blow(ally('hound', ['millstone', 'gore']), [90]).d[0] === 6);
  const sp = ally('hound', ['lightstep']).a.speed;
  check('Pallbearer\'s host keeps your Light Step', near(sp, B.hound.speed * 1.15), sp.toFixed(0) + ' px/s');
  const k0 = blow(ally('hound', []), [80, 150]), k1 = blow(ally('hound', ['skewer']), [80, 150]);
  check('  Skewer: its dash pierces', k0.d.join() === '2,0' && k1.d.join() === '2,2', k0.d + ' -> ' + k1.d);
  check('  Long Reach: its dash goes farther', near(ally('hound', ['reach']).a.atk.dist, B.hound.attack.dist * PZ.PERK_BY_ID.reach.levels[0].v));
  const v0 = blow(ally('archer', []), [200]), v1 = blow(ally('archer', ['volley']), [200]);
  check('  Volley: it fires 3 bolts', v0.bolts === 1 && v1.bolts === 3, v0.bolts + ' -> ' + v1.bolts);
  const ex = blow(ally('archer', ['executioner', 'provoke']), [200], (s, t) => { t.hp = 40; });
  check('  Executioner and Provoke work on its bolts too', ex.d[0] === 2 && ex.ts[0].provokeT > 0, 'dealt ' + ex.d[0]);
  // each is a host with a soul of its own, new to its body: a perk goes by the ally, never by you
  const more = (make, id, prep) => blow(make([id]), [make === rat ? 45 : 90], prep).d[0] - blow(make([]), [make === rat ? 45 : 90]).d[0];
  const pall = (perks) => ally('hound', perks);
  const full = (s) => { s.player.hp = 0.5; }, hurtIt = (s) => { const x = s.entities.find((e) => e.alive && e.team === 'ally'); x.hp -= 0.5; };
  check('Ossify: an ally at full HP deals +1, whatever your HP', [rat, pall].every((k) => more(k, 'ossify', full) === 1 && more(k, 'ossify', hurtIt) === 0));
  check('  Grudge and Fresh Blood do nothing for it: it is new, and possessed no husk', [rat, pall].every((k) => more(k, 'grudge', (s) => { s.hostFloors = 2; }) === 0 && more(k, 'freshblood', (s) => { s.possessAt = s.t + 2; }) === 0));
  check('  your own En Garde and Retaliate stay with you', [rat, pall].every((k) => more(k, 'spite', (s) => { s.spiteReady = true; }) === 0 && more(k, 'retaliate', (s) => { s.player.retaliateReady = true; }) === 0));
  const struck = (perks, dmg, src) => { const r = ally('brute', perks), f = dummy(r.s, 0, 60, 100, src); r.a.hp = r.a.maxHp = 5; G.damage(r.s, r.a, dmg, f, 0, -1, 0, { atk: true }); return Object.assign(r, { f }); };
  check('  Retaliate: an ally that is hit deals +2 with its next attack', blow(struck(['retaliate'], 1), [70]).d[0] === 4);
  const sk = struck(['secondskin'], 9), left = sk.a.hp; G.damage(sk.s, sk.a, 9, sk.f, 0, -1, 0, { atk: true });
  check('  Second Skin: each survives one lethal hit, and yours is not spent', left === 1 && !sk.a.alive && !sk.s.secondSkinUsed);
  check('  Crown of Thorns: hitting one hurts the attacker', 100 - struck(['thorns'], 1).f.hp === 2);
  const die = (perks) => { const r = rat(perks), t = dummy(r.s, 100, 0); r.a.facing = 0; G.kill(r.s, r.a, t, 'x'); return 100 - t.hp; };
  check('  Haunt, Death Throes: a Rat that dies explodes, and attacks once more', die([]) === 0 && die(['haunt']) === 1 && die(['throes']) === 1, die(['haunt']) + ', ' + die(['throes']));
  const mo = (v) => { const r = pall(['momentum']); r.a.vx = r.a.speed * v; return blow(r, [90]).d[0]; };
  check('  Momentum: attacking at full speed, it deals +1', mo(1) === 3 && mo(0) === 2, mo(0) + ' -> ' + mo(1));
  check('  Echo repeats its attacks', blow(rat(['echo']), [45]).d[0] === 3);
  const b = ally('archer', ['ricochet', 'tongue']); G.beginAttack(b.s, b.a, 0); run(b.s, null, () => b.s.projs.length > 0, 300);
  check('  Ricochet and Black Tongue work on its bolts', b.s.projs[0].bounces === 2 && b.s.projs[0].dmg === 2);
  const rp = ally('brute', ['riposte']), ar = dummy(rp.s, 300, 0, 100, 'archer'), pr = G.spawnProj(rp.s, rp.a.x + 60, rp.a.y, Math.PI, 1, 6, 1, 'enemy', ar.id, 80); G.beginAttack(rp.s, rp.a, 0); run(rp.s, null, () => rp.a.state === 'recover', 300);
  check('  Riposte: its arc reflects bolts', pr.team === 'ally' && pr.vx > 0);
  const j = ally('lancer', ['juggernaut', 'standfast', 'spite', 'misdirect']), foe1 = enemy(j.s, 'brute', 0, 250); j.a.hp = 1; G.beginAttack(j.s, j.a, 0); run(j.s, null, () => j.a.state === 'strike', 300);
  G.damage(j.s, j.a, 2, foe1, 0, -1, 0, { atk: true });
  check('  Juggernaut: its dash parries, and Stand Fast, En Garde and Misdirect follow (for it, not you)', j.a.hp === 2 && j.a.spiteReady && !j.s.spiteReady && foe1.misdirected && foe1.stunT > 0, 'hp ' + j.a.hp);
  const gj = ally('lancer', ['juggernaut', 'volley']), ga = dummy(gj.s, 400, 0, 100, 'archer'); G.beginAttack(gj.s, gj.a, 0); run(gj.s, null, () => gj.a.state === 'strike', 300); const gh = gj.a.hp; G.spawnProj(gj.s, gj.a.x + 60, gj.a.y, Math.PI, 300, 6, 1, 'enemy', ga.id, 80); run(gj.s, null, () => gj.s.projs.some((p) => p.team === 'ally'), 60);
  check('    and sends bolts back, split by Volley', gj.a.hp === gh && gj.s.projs.filter((p) => p.team === 'ally').length === 3);
  const sh = setup('rat'); grant(sh, 'shrapnel'); const pb = G.makeEntity(sh, 'bomb', 900, 400, 'ally'); pb.pallT = 5; G.computeAtk(sh, pb); G.beginAttack(sh, pb, 0); run(sh, null, () => !pb.alive, 600);
  check('  Shrapnel: Pallbearer\'s Bomb fires 6 bolts', mine(sh).length === 6);
  const kk = rat(['overkill']), kv = vic(kk.s, 200, 0, 0.5), kn = dummy(kk.s, 200, -120); G.damage(kk.s, kv, 1, kk.a, 1, 0, 0, { atk: true });
  check('  Overkill: its extra damage leaps on', near(100 - kn.hp, 1.5));
  const foe = (perks) => { const s = setup('rat'); grant(s, ...perks); const r = enemy(s, 'rat', 255, 0), t = dummy(s, 300); s.player.maskT = 9; G.beginAttack(s, r, 0); run(s, null, () => r.state === 'recover' || s.t > 2, 600); return [100 - t.hp, r.atk.cd, r.atk.R, r.speed].join(); };
  check('Masquerade\'s enemies are borrowed: they inherit nothing', foe([]) === foe(['millstone', 'reach', 'quick', 'lightstep', 'executioner', 'ossify', 'echo', 'momentum']), foe([]));
  const { s, a } = rat([]); s.mods.reaper = true; s.player.cd = 3; a.cd = 2; G.kill(s, vic(s, 200), a);
  check('Reaper\'s Rhythm: a Rat\'s kill resets your cooldown, not its own', s.player.cd === 0 && a.cd === 2);
}

if (gaps) console.log('\n' + gaps + ' known gap' + (gaps > 1 ? 's' : ''));
summary('working synergies');
