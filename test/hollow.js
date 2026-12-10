// Scripted scenarios for the Hollow, the final boss: a colossus that wears the bodies of your run.
// Usage: node test/hollow.js
const { PZ, G, run, has, check, summary } = require('./harness');
const V = PZ.V;

// The final floor, opened up: you in a sturdy host (or a given one), the chain you wore
function hollowFloor(body, chain, hp) {
  const r = PZ.Run.newRun('hollow-scn', 0);
  r.floor = 12; r.chain = chain || ['rat', 'hound', 'archer'];
  r.carry = { body: body || 'brute', hp: hp || 30, maxHp: 30, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  s.arena.obstacles = s.arena.obstacles.filter((o) => o.border);
  s.arena.bells.length = 0;
  s.startPhase = false;
  const p = s.player; p.x = p.px = 640; p.y = p.py = 640; p.invuln = 0;
  return s;
}
const boss = (s) => s.bossUnits[0];
const adds = (s) => s.entities.filter((e) => e.alive && e.shed).length;
const strikes = (evs, id) => evs.filter((e) => e.type === 'strike' && e.id === id);
const invincible = (s) => () => { s.player.invuln = 1; return { wait: true }; };

// ---------------------------------------------------------------- arrival
{
  const s = hollowFloor('brute', ['rat', 'hound', 'warden', 'rat'], 12);
  const h = boss(s);
  check('it wears the bodies of your run', h.worn.slice(0, 3).join(',') === 'rat,hound,warden', 'worn=' + h.worn.join(','));
  check('  padded to at least six', h.worn.length >= 6, 'n=' + h.worn.length);
  check('  and you arrive whole', s.player.hp === s.player.maxHp, 'hp=' + s.player.hp + '/' + s.player.maxHp);
  check('  one HP bar, one body: it is the only boss unit', s.bossUnits.length === 1 && h.body === 'colossus');
}
// ---------------------------------------------------------------- patterns by distance
{
  const s = hollowFloor();
  const h = boss(s);
  s.player.x = s.player.px = h.x; s.player.y = s.player.py = h.y + 180;
  const evs = [];
  run(s, invincible(s), () => strikes(evs, h.id).length >= 1, 2000, evs);
  check('close in, it sweeps', strikes(evs, h.id)[0] && strikes(evs, h.id)[0].kind === 'arc', 'kind=' + (strikes(evs, h.id)[0] || {}).kind);
}
{
  const s = hollowFloor();
  const h = boss(s);
  s.player.x = s.player.px = h.x; s.player.y = s.player.py = h.y + 330;
  const evs = [];
  run(s, () => { s.player.invuln = 1; s.player.x = h.x; s.player.y = h.y + 330; return { wait: true }; }, () => strikes(evs, h.id).length >= 1, 2000, evs);
  check('from afar, it rings you', strikes(evs, h.id)[0] && strikes(evs, h.id)[0].kind === 'ring', 'kind=' + (strikes(evs, h.id)[0] || {}).kind);
}
// ---------------------------------------------------------------- phases
{
  const s = hollowFloor();
  const h = boss(s);
  const n0 = h.worn.length;
  h.hp = Math.floor(h.maxHp * 0.6);
  const evs = run(s, invincible(s), () => s.final.phase === 2 && s.t > 0.2, 400);
  check('at two-thirds HP it begins Shedding', s.final.phase === 2 && evs.some((e) => e.type === 'bossphase' && e.phase === 2));
  check('  bodies tear away from it', h.worn.length === Math.ceil(n0 / 2), 'worn ' + n0 + ' -> ' + h.worn.length);
  check('  and stand up as adds', evs.filter((e) => e.type === 'shed').length >= 2 && adds(s) >= 2, 'adds=' + adds(s));
  // far away in Shedding: rings and three-volley quill storms alternate
  const evs2 = [];
  run(s, () => { s.player.invuln = 1; s.player.x = h.x; s.player.y = h.y + 340; return { wait: true }; }, () => strikes(evs2, h.id).length >= 5 || s.t > 40, 9000, evs2);
  const kinds = strikes(evs2, h.id).map((e) => e.kind).join(',');
  check('  from afar it alternates rings and quill storms of three volleys', /ring,shot,shot,shot/.test(kinds) || /shot,shot,shot,ring/.test(kinds), kinds);
}
{
  const s = hollowFloor();
  const h = boss(s);
  h.hp = Math.floor(h.maxHp * 0.6); s.final.phase = 2;
  h.hp = Math.floor(h.maxHp * 0.3);
  const evs = [];
  const rings = () => evs.filter((e) => e.type === 'ring');
  run(s, () => { s.player.invuln = 1; s.player.x = h.x; s.player.y = h.y + 340; return { wait: true }; }, () => rings().length >= 2 || s.t > 30, 9000, evs);
  check('at one-third HP: Hollow, with nothing left to wear', s.final.phase === 3 && h.worn.length === 0);
  const rr = rings();
  const i = rr.findIndex((e) => e.r0 === 60);
  check('  its rings collapse: inner, then outer at once', i >= 0 && rr[i + 1] && rr[i + 1].r0 === 210, rr.map((e) => e.r0 + '-' + e.r1).join(' '));
  const a0 = adds(s);
  run(s, invincible(s), () => s.t > 30, 6000);
  check('  and it sheds no more adds', adds(s) <= a0, 'adds ' + a0 + ' -> ' + adds(s));
}
{
  // the player stands far off and never kills them: adds pile up as fast as they can
  const s = hollowFloor();
  const h = boss(s);
  let most = 0, shed = 0;
  run(s, () => { s.player.invuln = 1; s.player.x = 80; s.player.y = 720; most = Math.max(most, adds(s)); return { wait: true }; }, () => s.t > 60, 20000);
  check('adds never exceed three at a time', most === 3, 'most at once=' + most);
}
// ---------------------------------------------------------------- parry breaks its guard
{
  const s = hollowFloor();
  const h = boss(s);
  const evs = [];
  for (let i = 0; i < 4; i++) PZ.Bosses.parried(s, h);
  run(s, () => null, () => true, 1, evs);
  check('four parried blows break its guard', h.vulnT > 0 && h.stunT > 0 && h.poise === h.poiseMax, 'vulnT=' + (h.vulnT || 0).toFixed(2) + ' poise=' + h.poise);
  const hp0 = h.hp;
  G.damage(s, h, 2, s.player, 0, 1, 0, { atk: true });
  check('  and it takes double damage while broken', hp0 - h.hp === 4, 'took ' + (hp0 - h.hp));
}
{
  // a real parry of its sweep counts toward the break
  const s = hollowFloor();
  const h = boss(s);
  s.player.x = s.player.px = h.x; s.player.y = s.player.py = h.y + 170;
  let pressed = false;
  const evs = [];
  run(s, () => {
    if (!pressed && h.state === 'windup' && h.atk.windup * (h.wmul || 1) - h.st <= 0.05) { pressed = true; return { parry: true, wait: true }; }
    return { wait: true };
  }, () => (pressed && s.t > 0.5 && h.state !== 'windup') || s.t > 6, 3000, evs);
  check('parrying its sweep cracks its guard', has(evs, 'deflect') && h.poise === h.poiseMax - 1 && s.player.hp === s.player.maxHp, 'poise=' + h.poise + ' hp=' + s.player.hp);
}
// ---------------------------------------------------------------- its fall
{
  const s = hollowFloor();
  const h = boss(s);
  s.final.addT = 0;
  run(s, invincible(s), () => adds(s) >= 1, 2000);
  const ess = s.stats.essence;
  G.kill(s, h, s.player);
  const evs = [];
  run(s, invincible(s), () => s.realT > 2, 600, evs);
  check('the Hollow falls: the way opens', s.portalOpen && has(evs, 'hollowdeath'), 'portal=' + s.portalOpen);
  check('  what it shed falls with it, for no essence', adds(s) === 0 && s.stats.essence - ess <= 1, 'adds=' + adds(s) + ' essence +' + (s.stats.essence - ess));
}

summary('Hollow scenarios');
