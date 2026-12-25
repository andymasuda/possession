// Scripted scenarios: the Ossuary Mother, boss phase turns, and your allies' perks. Usage: node test/bosses.js
const { PZ, G, setup, enemy, run, has, check, grant, summary } = require('./harness');
const V = PZ.V;

function bossFloor(floor) {
  const r = PZ.Run.newRun('boss-scn', 0);
  r.floor = floor;
  r.carry = { body: 'brute', hp: 30, maxHp: 30, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  s.arena.obstacles = s.arena.obstacles.filter((o) => o.border);
  s.arena.bells.length = 0;
  s.startPhase = false;
  return s;
}
const strikes = (evs, id) => evs.filter((e) => e.type === 'strike' && e.id === id).map((e) => e.kind);
// hold the player at a distance from the boss (and out of harm) and record its first strike
function firstStrike(s, m, dist) {
  const evs = [];
  run(s, () => { s.player.invuln = 1; s.player.x = m.x; s.player.y = Math.min(s.arena.H - 30, m.y + dist); return { wait: true }; }, () => strikes(evs, m.id).length >= 1 || s.t > 8, 3000, evs);
  return strikes(evs, m.id)[0];
}

// ---------------------------------------------------------------- the Ossuary Mother
{
  // her first brood: the two rats that live through her entrance stand at her flanks when the fight begins
  const s = bossFloor(4); const m = s.bossUnits[0], p = s.player;
  const rats = s.entities.filter((e) => e.alive && e.team === 'enemy' && e.body === 'rat');
  const at = (e, sx) => { const a = m.facing + sx * 1.1; return Math.hypot(e.x - (m.x + Math.cos(a) * 75), e.y - (m.y + Math.sin(a) * 75)) < 0.5; };
  check('Mother: the fight starts with her first brood, two rats at her flanks', rats.length === 2 && rats.some((e) => at(e, 1)) && rats.some((e) => at(e, -1)), rats.map((e) => e.x.toFixed(0) + ',' + e.y.toFixed(0)).join(' '));
  check('  facing you, summoned (no essence), as brood', rats.every((e) => e.summoned && Math.abs(Math.atan2(Math.sin(e.facing - Math.atan2(p.y - e.y, p.x - e.x)), Math.cos(e.facing - Math.atan2(p.y - e.y, p.x - e.x)))) < 1e-6));
  m.hp = 1; G.damage(s, m, 5, p, 0, 1, 0, {});
  run(s, () => ({ wait: true }), () => s.t > 0.5, 200);
  check('  and they fall with her', rats.every((e) => !e.alive), rats.map((e) => e.alive).join(','));
}
{
  const s = bossFloor(4); const m = s.bossUnits[0];
  check('Mother, full health, close: her blast', firstStrike(s, m, 120) === 'blast');
}
{
  const s = bossFloor(4); const m = s.bossUnits[0];
  check('Mother, full health, farther: her ring (no longer waits for half)', firstStrike(s, m, 230) === 'ring');
}
{
  const s = bossFloor(4); const m = s.bossUnits[0];
  const k = firstStrike(s, m, 420);
  check('Mother, full health, far off: she walks in, no lurch yet', k !== 'dash', 'first strike=' + k);
}
{
  const s = bossFloor(4); const m = s.bossUnits[0];
  m.hp = Math.floor(m.maxHp / 2);
  const evs = [];
  run(s, () => ({ wait: true }), () => s.t > 0.05, 100, evs);
  const ph = evs.find((e) => e.type === 'bossphase');
  check('at half health she screams: a phase turn', ph && ph.title === 'SHE SCREAMS' && m.angry === true, ph && ph.title);
  check('  she rears (paused) and you are spared for the beat', m.stunT > 0 && s.player.invuln > 1);
  run(s, () => ({ wait: true }), () => !(m.stunT > 0), 3000);
  check('  then, far off, she lurches at you', firstStrike(s, m, 420) === 'dash');
}
{
  // circling her closely after she screams: she lurches at you before long, aimed where you are going
  const s = bossFloor(4); const m = s.bossUnits[0];
  m.phase = 2; m.angry = true; m.cd = 0;
  const evs = [];
  let ang = 0, firstLurchAt = -1, blastsBefore = 0, leadOk = false, leadBy = 0;
  run(s, () => {
    s.player.invuln = 1;
    ang += 2.2 / 120; // orbit at ~130 px, about 2.2 rad/s
    const x = m.x + Math.cos(ang) * 130, y = m.y + Math.sin(ang) * 130;
    const p = s.player;
    p.vx = -Math.sin(ang) * 130 * 2.2; p.vy = Math.cos(ang) * 130 * 2.2; p.x = x; p.y = y; // true orbital velocity
    if (m.pattern === 'lurch' && m.state === 'windup' && m.locked && firstLurchAt < 0) {
      firstLurchAt = s.t;
      const toNow = Math.atan2(p.y - m.y, p.x - m.x);
      leadBy = V.angDiff(toNow, m.adir); leadOk = leadBy > 0.05; // aimed ahead of you along your orbit
    }
    return { wait: true };
  }, () => firstLurchAt >= 0 || s.t > 30, 9000, evs);
  blastsBefore = evs.filter((e) => e.type === 'strike' && e.id === m.id && e.kind === 'blast').length;
  check('circling her closely, she soon lurches at you', firstLurchAt >= 0 && blastsBefore <= 4, 'blasts before the lurch=' + blastsBefore);
  check('  and the lurch leads its aim along your orbit', leadOk, 'aim ahead by ' + leadBy.toFixed(2) + ' rad');
}
{
  // the moment a lurch ends she charges her next attack, and it is never a second lurch
  const s = bossFloor(4); const m = s.bossUnits[0];
  m.phase = 2; m.angry = true; m.cd = 0; m.summonT = 1e9;
  const px = m.x, py = Math.min(s.arena.H - 30, m.y + 420);
  const log = []; let last = '';
  run(s, () => {
    s.player.invuln = 1; s.player.x = px; s.player.y = py;
    const k = m.state + ':' + m.pattern;
    if (k !== last) { log.push({ t: s.t, state: m.state, pattern: m.pattern }); last = k; }
    return { wait: true };
  }, () => s.t > 14, 9000);
  const ends = [];
  for (let i = 0; i + 1 < log.length; i++) if (log[i].state === 'strike' && log[i].pattern === 'lurch') ends.push([log[i], log[i + 1]]);
  const windups = log.filter((e) => e.state === 'windup').map((e) => e.pattern);
  const twice = windups.some((w, i) => i > 0 && w === 'lurch' && windups[i - 1] === 'lurch');
  check('after a lurch she charges her next attack at once', ends.length >= 1 && ends.every(([a, b]) => b.state === 'windup' && b.t - a.t < 0.5), ends.map(([a, b]) => b.state + ':' + b.pattern + ' +' + (b.t - a.t).toFixed(2) + 's').join(' '));
  check('  and never a lurch twice in a row', ends.length >= 1 && ends.every(([, b]) => b.pattern !== 'lurch') && !twice, 'windups: ' + windups.join(','));
}
{
  // other enemies join her fight, from the corner farthest from you, and never cost her a Rat
  const s = bossFloor(4), b = s.bal, m = s.bossUnits[0], p = s.player;
  const raises = [], held = () => { p.invuln = 1; p.x = p.px = 200; p.y = p.py = s.arena.H - 150; m.hp = m.maxHp; m.x = m.px = 640; m.y = m.py = 300; };
  let most = 0, rats = 0; const seen = new Set();
  run(s, () => { held(); return { wait: true }; }, () => {
    for (const r of s.raises) if (!seen.has(r.id)) { seen.add(r.id); if (r.opts.helper) raises.push({ t: s.t, body: r.body, x: r.x, y: r.y }); else if (r.body === 'rat') rats++; }
    most = Math.max(most, s.entities.filter((e) => e.alive && e.helper).length + s.raises.filter((r) => r.opts.helper).length);
    return s.t > 30;
  }, 12000);
  check('Mother: another enemy joins after ' + b.motherHelperFirst + ' s', raises.length >= 2 && Math.abs(raises[0].t - b.motherHelperFirst) < 0.1, raises.map((r) => r.body + ' ' + r.t.toFixed(1)).join(', '));
  check('  never a Rat, always from the corner farthest from you', raises.every((r) => b.motherHelpers.indexOf(r.body) >= 0 && r.body !== 'rat' && r.x > s.arena.W / 2 && r.y < s.arena.H / 2));
  check('  ' + b.motherHelperMax + ' at once at most', most > 0 && most <= b.motherHelperMax, 'most ' + most);
  check('  and she still raises Rats', rats >= 4, rats + ' Rats');
}
{
  const s = bossFloor(4), p = s.player;
  const join = (body) => { const e = G.landRaise(s, G.raise(s, body, p.x + 60, p.y, 'enemy', { summoned: true, helper: true, init: (o) => { o.helper = true; o.cd = 99; } })); return e; };
  s.entities = s.entities.filter((e) => !e.firstBrood);
  const hs = [join('brute'), join('bomb')];
  let n = 0;
  for (let i = 0; i < 10; i++) if (G.summonRat(s, 600 + i * 20, 200, 'enemy', s.bossUnits[0])) n++;
  check('  they don\'t count toward her 6 Rats', n === 6, n + ' Rats');
  const e0 = s.stats.essence, hp0 = p.hp; p.invuln = 0;
  G.kill(s, hs[0], p);
  check('  they leave a husk but pay no essence', s.stats.essence === e0 && s.husks.some((h) => h.body === 'brute'));
  G.kill(s, s.bossUnits[0], p);
  check('  and fall with her: a Bomb doesn\'t explode', !hs[1].alive && p.hp === hp0 && s.raises.length === 0, 'hp ' + p.hp + '/' + hp0);
}
// ---------------------------------------------------------------- phase turns for the other bosses
{
  const s = bossFloor(8); const [wk, st] = s.bossUnits;
  wk.hp = Math.floor(wk.maxHp * 0.55);
  const evs = [];
  run(s, () => ({ wait: true }), () => s.t > 0.05, 100, evs);
  check('the Waking, wounded: a phase turn (THE REAPER HUNGERS)', evs.some((e) => e.type === 'bossphase' && e.title === 'THE REAPER HUNGERS') && wk.angry);
  st.hp = Math.floor(st.maxHp / 2);
  const evs2 = [];
  run(s, () => ({ wait: true }), () => s.t > 0.2, 100, evs2);
  check('the Still, wounded: a phase turn (THE WIDOW STIRS)', evs2.some((e) => e.type === 'bossphase' && e.title === 'THE WIDOW STIRS') && st.angry);
  const evs3 = [];
  G.kill(s, wk, s.player);
  run(s, () => ({ wait: true }), () => true, 1, evs3);
  check('one twin falls: the other rages (a phase turn)', evs3.some((e) => e.type === 'bossphase' && e.title === 'THE WIDOW RAGES') && st.enraged);
}
// ---------------------------------------------------------------- a parried boss blow stuns it for a second
// hold the player `dist` below the boss and parry its first blow just before it lands
function parryFirstBlow(s, m, dist) {
  s.entities = s.entities.filter((e) => !e.firstBrood); // (the boss alone: the Mother's first brood would bite)
  const evs = [], seen = [];
  let pressedAt = -1, stun = 0;
  run(s, () => {
    const p = s.player;
    if (pressedAt < 0) { p.x = p.px = m.x; p.y = p.py = Math.min(s.arena.H - 30, m.y + dist); p.vx = p.vy = 0; } else stun = Math.max(stun, m.stunT || 0);
    if (m.pattern && seen.indexOf(m.pattern) < 0) seen.push(m.pattern);
    if (pressedAt < 0 && m.state !== 'move' && m.atk) {
      let impact = m.state === 'windup' ? m.atk.windup * (m.wmul || 1) - m.st : 0;
      if (m.atk.kind === 'dash') impact += Math.max(0, V.dist(p.x, p.y, m.x, m.y) - p.r - m.r) / (m.atk.dist / m.atk.strike);
      if (impact <= 0.05) { pressedAt = s.t; return { parry: true, wait: true }; }
    }
    return { wait: true };
  }, () => (pressedAt >= 0 && s.t > pressedAt + 1.2) || s.t > 10, 5000, evs);
  return { evs, stun, seen, hurt: s.player.hp < s.player.maxHp };
}
const stunned = (r) => has(r.evs, 'deflect') && !r.hurt && r.stun >= 0.9 && r.stun <= 1.1;
{
  const s = bossFloor(4); const m = s.bossUnits[0];
  const r = parryFirstBlow(s, m, 120);
  check('parrying the Mother\'s blast stuns her for a second (its push still lands)', stunned(r) && r.seen[0] === 'blast', 'stun=' + r.stun.toFixed(2) + ' ' + r.seen);
}
{
  const s = bossFloor(4); const m = s.bossUnits[0];
  const r = parryFirstBlow(s, m, 230);
  check('parrying the Mother\'s ring stuns her too', stunned(r) && r.seen[0] === 'ring', 'stun=' + r.stun.toFixed(2) + ' ' + r.seen);
}
{
  const s = bossFloor(4); const m = s.bossUnits[0];
  m.phase = 2; m.angry = true; m.summonT = 99; // no rats nipping at you
  const r = parryFirstBlow(s, m, 330);
  check('parrying her lurch stops it dead and stuns her', stunned(r) && r.seen[0] === 'lurch' && m.state !== 'strike', 'stun=' + r.stun.toFixed(2) + ' ' + r.seen);
}
{
  // a parried lurch is not followed up: she reels, and once she recovers she may lurch again
  const s = bossFloor(4); const m = s.bossUnits[0];
  m.phase = 2; m.angry = true; m.cd = 0; m.summonT = 1e9;
  let parriedAt = -1, nextAt = -1, nextPat = null;
  run(s, () => {
    const p = s.player;
    p.invuln = 1;
    if (parriedAt < 0) {
      p.x = p.px = m.x; p.y = p.py = Math.min(s.arena.H - 30, m.y + 330); p.vx = p.vy = 0;
      if (m.pattern === 'lurch' && m.state === 'strike') { m.state = 'move'; m.st = 0; m.stunT = s.bal.parryBossStagger; parriedAt = s.t; } // as a parry does to a boss (game.js bossReel)
    } else {
      p.x = m.x; p.y = Math.min(s.arena.H - 30, m.y + 420); // far off: a lurch is her pick
      if (nextAt < 0 && m.state === 'windup') { nextAt = s.t; nextPat = m.pattern; }
    }
    return { wait: true };
  }, () => nextAt >= 0 || s.t > 20, 8000);
  check('a parried lurch is not followed up at once', parriedAt >= 0 && nextAt - parriedAt >= 0.9, 'next windup ' + (nextAt - parriedAt).toFixed(2) + ' s after the parry');
  check('  and once she recovers she can lurch again', nextPat === 'lurch', 'next=' + nextPat);
}
{
  const s = bossFloor(8); const wk = s.bossUnits[0];
  s.bossUnits[1].wakeIn = 99;
  const r = parryFirstBlow(s, wk, 200);
  check('parrying the Waking\'s charge stuns it, and the reap it would chain is lost', stunned(r) && r.seen[0] === 'charge' && r.seen.indexOf('reap') < 0, 'stun=' + r.stun.toFixed(2) + ' ' + r.seen);
}
// ---------------------------------------------------------------- your allies carry the perks that fit them
{
  const s = setup('caller');
  grant(s, 'heart', 'quick', 'executioner', 'reach');
  const rat = G.landRaise(s, G.summonRat(s, 700, 400, 'ally', s.player));
  check('a summoned rat gains your max HP (Ossuary Heart: 2 HP)', rat.maxHp === 2 && rat.hp === 2, rat.hp + '/' + rat.maxHp);
  check('  attacks faster with Quickening and reaches further with Long Reach', rat.atk.cd < PZ.BODIES.rat.attack.cd && rat.atk.R > PZ.BODIES.rat.attack.R, 'cd ' + rat.atk.cd.toFixed(2) + ' R ' + rat.atk.R.toFixed(0));
  const foe = enemy(s, 'brute', 120, 0);
  foe.hp = 2; // below half
  const hp0 = foe.hp;
  G.damage(s, foe, 1, rat, 1, 0, 0, { atk: true });
  check('  and Executioner adds to its bites on the wounded', hp0 - foe.hp === 2 || !foe.alive, 'took ' + (hp0 - foe.hp));
}
{
  const s = setup('caller');
  grant(s, 'ossify', 'grudge'); s.hostFloors = 2;
  const rat = G.landRaise(s, G.summonRat(s, 700, 400, 'ally', s.player));
  const foe = enemy(s, 'brute', 120, 0);
  const hp0 = foe.hp;
  G.damage(s, foe, 1, rat, 1, 0, 0, { atk: true });
  check('a perk about your host goes by the ally itself: Ossify +1 at its full HP, Grudge nothing (it is new)', hp0 - foe.hp === 2, 'took ' + (hp0 - foe.hp));
}

// ---------------------------------------------------------------- act III: the King's decrees reach the halls
function hallFloor(floor, type) {
  const r = PZ.Run.newRun('hall-scn', 0);
  r.floor = floor; r.nextType = type;
  r.carry = { body: 'brute', hp: 5, maxHp: 5, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  s.startPhase = false;
  return s;
}
{
  check('hall decrees: on act III combat and elite floors, not on ossuaries, bosses or earlier acts',
    !!hallFloor(10, 'combat').hall && !!hallFloor(9, 'elite').hall && !hallFloor(11, 'ossuary').hall && !hallFloor(12, 'boss').hall && !hallFloor(7, 'combat').hall);
  const s = hallFloor(10, 'combat');
  for (const e of s.entities) if (!e.isPlayer) e.alive = false; // nobody else on the floor
  const p = s.player; p.x = p.px = 640; p.y = p.py = 400; p.invuln = 0; p.noRot = true;
  const evs = [];
  // stand still: the world (and the fuse) waits
  run(s, () => ({ wait: false }), () => s.realT > 10, 1200, evs);
  check('  standing still, no decree comes (world time is frozen)', !has(evs, 'decree') && p.hp === 5, 'decrees=' + evs.filter((e) => e.type === 'decree').length);
  // let the world run: the first decree is named after hallDecreeFirst s, and its stones erupt after the fuse
  run(s, () => ({ wait: true }), () => has(evs, 'spikes') || s.t > 12, 3000, evs);
  const d = evs.find((e) => e.type === 'decree');
  check('  a decree is named, then its stones erupt', d && d.hall && has(evs, 'spikes'), d ? d.kind : 'none');
  const marked = d && ['hunt', 'cross'].indexOf(d.kind) >= 0; // these always take your stone
  if (marked) check('  standing on its stone costs your host 1 HP', p.hp === 4, 'hp=' + p.hp);
}

// ---------------------------------------------------------------- raise rings: every mid-floor body climbs out of one
{
  const s = setup('caller');
  const n0 = s.entities.length;
  const evs = [];
  const r = G.summonRat(s, 700, 400, 'enemy', null);
  check('a summon marks a ring first, and no body yet', r && !r.alive && s.raises.length === 1 && s.entities.length === n0);
  run(s, () => ({ wait: false }), () => s.realT > 3, 400, evs);
  check('  standing still, it stays in the ground (it waits on world time)', s.raises.length === 1 && !has(evs, 'summon'));
  const t0 = s.t;
  run(s, () => ({ wait: true }), () => has(evs, 'summon') || s.t - t0 > 3, 1000, evs);
  const dt = s.t - t0;
  check('  with the world running it climbs out after raiseDelay', has(evs, 'summon') && s.raises.length === 0 && Math.abs(dt - s.bal.raiseDelay) < 0.05, 'took ' + dt.toFixed(2) + 's');
  const rat = s.entities.find((e) => e.alive && e.body === 'rat' && e.team === 'enemy');
  check('  as a summoned rat (no essence)', rat && rat.summoned);
}
{
  const s = setup('caller');
  let made = 0;
  for (let i = 0; i < 10; i++) if (G.summonRat(s, 600 + i * 20, 400, 'enemy', null)) made++;
  check('summon caps count bodies still in the ground (6 for enemies)', made === 6 && s.raises.length === 6, 'made ' + made);
  G.cancelRaises(s, (r) => r.team === 'enemy');
  check('  and cancelling takes them back', s.raises.length === 0);
}
{
  const r = PZ.Run.newRun('rise-scn', 0); r.floor = 2; r.nextType = 'combat';
  const evs = [];
  const s = PZ.Run.beginFloor(r);
  const rises = s.events.filter((e) => e.type === 'rise');
  const foes = s.entities.filter((e) => e.alive && e.team === 'enemy');
  check('floor start: every enemy rises from a ring (visual only)', rises.length === foes.length && foes.length > 0 && s.raises.length === 0, rises.length + '/' + foes.length);
}

summary('boss and ally scenarios');
