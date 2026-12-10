// Scripted scenarios for the Hollow's three phases (headless). Usage: node test/hollow.js
const { PZ, G, run, has, check, summary } = require('./harness');
const V = PZ.V;

// The final floor, opened up: your host (or spirit), the chain you wore, no summons or extra rats
function hollowFloor(body, chain, opts) {
  opts = opts || {};
  const r = PZ.Run.newRun('hollow-scn', 0);
  r.floor = 12; r.chain = chain || ['rat', 'hound', 'archer'];
  if (body !== 'spirit') r.carry = { body, hp: PZ.BODIES[body].hp + 4, maxHp: PZ.BODIES[body].hp + 4, elite: null, rot: 0 };
  if (opts.revenant) r.revenant = Object.assign({ pending: true, slain: false, gift: null }, opts.revenant);
  const s = PZ.Run.beginFloor(r);
  s.arena.obstacles = s.arena.obstacles.filter((o) => o.border);
  s.arena.bells.length = 0;
  s.entities = s.entities.filter((e) => e.isPlayer || e.hollowHost);
  s.hollow.summonT = 1e9;
  s.startPhase = false;
  const p = s.player; p.x = p.px = 640; p.y = p.py = 560; p.invuln = 0;
  return s;
}
const hollowHost = (s) => s.entities.find((e) => e.alive && e.hollowHost);
const hollowSpirit = (s) => s.entities.find((e) => e.alive && e.body === 'hollow');
// knock the Hollow out of its host and break one core
function breakCore(s) {
  const h = hollowHost(s);
  if (h) G.kill(s, h, s.player);
  const sp = hollowSpirit(s);
  sp.invuln = 0;
  PZ.Bosses.hitHollow(s, sp, 1, 0, s.player.body === 'spirit' ? s.player : { isPlayer: true, body: 'brute' });
  return sp;
}

// ---------------------------------------------------------------- Borrowed
{
  const s = hollowFloor('warden', ['rat', 'hound', 'warden']);
  check('it arrives wearing your body', hollowHost(s).body === 'warden', 'host=' + hollowHost(s).body);
  check('  and borrows the bodies you wore', s.hollow.borrowed.join(',') === 'rat,hound,warden', 'borrowed=' + s.hollow.borrowed);
  check('  starting in phase 1', s.hollow.phase === 1);
}
// ---------------------------------------------------------------- Mirror
{
  const s = hollowFloor('brute');
  const evs = [];
  breakCore(s);
  run(s, () => null, () => s.t > 0.05, 50, evs);
  check('breaking the first core turns the Mirror', s.hollow.phase === 2, 'phase=' + s.hollow.phase);
}
{
  const s = hollowFloor('brute', null, { revenant: { name: 'Testa', body: 'hound', elite: null, floor: 9, perks: ['bloom'], runNo: 1, tier: 0 } });
  breakCore(s);
  check('in the Mirror, your revenant stands with it', s.entities.some((e) => e.alive && e.revenant === 'Testa'));
}
{
  // its host guards when you swing, and turns the blow back on you
  const s = hollowFloor('brute');
  s.hollow.phase = 2;
  const host = hollowHost(s);
  host.x = host.px = 640; host.y = host.py = 470; host.stunT = 99; // hold it in reach
  const hp0 = host.hp;
  const evs = [];
  run(s, (s, i) => (i === 10 ? { attack: true, ax: 640, ay: 470 } : null), () => s.t > 1, 600, evs);
  check('Mirror: its host guards your swing and parries it', has(evs, 'hollowguard') && has(evs, 'hollowparried') && host.hp === hp0, 'guard=' + has(evs, 'hollowguard') + ' parried=' + has(evs, 'hollowparried') + ' hp ' + host.hp + '/' + hp0);
  check('  you reel: your next strike waits', s.player.cd > 0.2, 'cd=' + s.player.cd.toFixed(2));
}
// ---------------------------------------------------------------- Hollow
{
  const s = hollowFloor('brute');
  breakCore(s);
  const sp = breakCore(s);
  check('breaking the second core: the last phase', s.hollow.phase === 3 && sp.bare === true, 'phase=' + s.hollow.phase);
  check('  it flees to the far side of the arena', V.dist(sp.x, sp.y, s.player.x, s.player.y) > 500, 'distance=' + V.dist(sp.x, sp.y, s.player.x, s.player.y).toFixed(0));
  check('  and the Dread tolls', s.dreadTolled === true);
  const cores = s.hollow.cores;
  sp.invuln = 0;
  PZ.Bosses.hitHollow(s, sp, 1, 0, s.player);
  check('  a blow from your host passes through it', s.hollow.cores === cores && !s.hollow.defeated, 'cores=' + s.hollow.cores);
}
{
  // E leaves your body in the last phase (and only then)
  const s = hollowFloor('brute');
  run(s, (s, i) => (i === 5 ? { possess: true } : null), () => s.t > 0.3, 200);
  check('E does nothing outside the last phase', s.player.body === 'brute');
  breakCore(s); breakCore(s);
  run(s, (s, i) => (i === 5 ? { possess: true } : null), () => s.player.body === 'spirit' || s.t > 1, 300);
  check('E leaves your body in the last phase', s.player.body === 'spirit' && s.player.alive);
}
{
  // your bare spirit touching it ends the fight
  const s = hollowFloor('spirit');
  s.player.invuln = 99;
  breakCore(s); const sp = breakCore(s);
  sp.invuln = 0; sp.flickCd = 99; s.hollow.lashCd = 99;
  const evs = [];
  run(s, () => ({ mx: (sp.x - s.player.x) / (V.dist(sp.x, sp.y, s.player.x, s.player.y) || 1), my: (sp.y - s.player.y) / (V.dist(sp.x, sp.y, s.player.x, s.player.y) || 1), wait: false }), () => s.hollow.defeated || s.t > 8, 6000, evs);
  check('your bare spirit touches it: the Hollow falls', s.hollow.defeated && has(evs, 'hollowdeath') && s.portalOpen, 'defeated=' + s.hollow.defeated);
}
{
  // it flickers away when you close in
  const s = hollowFloor('spirit');
  s.player.invuln = 99;
  breakCore(s); const sp = breakCore(s);
  sp.invuln = 0; sp.flickCd = 0; s.hollow.lashCd = 99;
  s.player.x = s.player.px = sp.x - 120; s.player.y = s.player.py = sp.y;
  const evs = [];
  run(s, () => ({ wait: true }), () => s.t > 0.2, 200, evs);
  check('it flickers away when you close in', has(evs, 'hollowflicker') && !s.hollow.defeated);
}
{
  // a lash you stand in kills your spirit; a parried lash makes it reel
  for (const parry of [false, true]) {
    const s = hollowFloor('spirit');
    breakCore(s); const sp = breakCore(s);
    sp.invuln = 0; sp.flickCd = 99; s.hollow.lashCd = 0;
    // stand 300 px from it, toward the middle of the arena
    const a = Math.atan2(400 - sp.y, 640 - sp.x);
    s.player.x = s.player.px = sp.x + Math.cos(a) * 300; s.player.y = s.player.py = sp.y + Math.sin(a) * 300; s.player.invuln = 0;
    let pressed = false;
    const evs = [];
    run(s, () => {
      const L = s.hollow.lash;
      if (parry && L && !pressed && L.windup - L.t <= 0.05) { pressed = true; return { parry: true, wait: true }; }
      return { wait: true };
    }, () => has(evs, 'lash') || s.outcome || has(evs, 'hollowdazed') || s.t > 3, 900, evs);
    if (!parry) check('a lash you stand in ends you', s.outcome === 'dead' && s.deathCause === 'The Hollow', 'outcome=' + s.outcome + ' cause=' + s.deathCause);
    else check('a parried lash: it reels, open to your touch', has(evs, 'hollowdazed') && sp.dazeT > 0 && !s.outcome, 'dazed=' + has(evs, 'hollowdazed') + ' outcome=' + s.outcome);
  }
}

summary('Hollow scenarios');
