// Scripted scenarios for the Bone King, the final boss: enthroned, risen, unthroned, and the crawl.
// Usage: node test/king.js
const { PZ, G, run, has, check, summary } = require('./harness');
const V = PZ.V;
const K = PZ.Bosses.KING;
PZ.BALANCE_BASE.finalBoss = 'king'; // the Bone King's own fight (the Necromancer is the default final boss)

// The final floor, opened up: you in a sturdy host (or a given one), the court at his feet
function kingFloor(body, hp) {
  const r = PZ.Run.newRun('king-scn', 0);
  r.floor = 12; r.chain = ['rat', 'hound'];
  r.carry = { body: body || 'brute', hp: hp || 30, maxHp: 30, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  s.startPhase = false;
  const p = s.player; p.x = p.px = 640; p.y = p.py = 640; p.invuln = 0;
  return s;
}
const king = (s) => s.bossUnits[0];
const royals = (s) => s.entities.filter((e) => e.alive && e.royal && e.team === 'enemy');
const invincible = (s) => () => { s.player.invuln = 1; return { wait: true }; };
// quiet the court and the levy so one thing is tested at a time
function quiet(s) {
  for (const e of s.entities) if (e.alive && e.team === 'enemy' && !e.bossUnit) { e.alive = false; }
  for (const seat of s.king.seats) seat.unit = null;
  s.king.courtT = -1e9; s.king.levyT = 1e9; s.king.decreeT = 1e9;
}
// strike the King once from the player, as a host's blow
const strike = (s, h, n) => G.damage(s, h, n || 2, s.player, 0, -1, 0, { atk: true });

// ---------------------------------------------------------------- arrival
{
  const s = kingFloor('brute', 9);
  const h = king(s);
  check('the Bone King, enthroned: one boss unit, anchored on his throne', s.bossUnits.length === 1 && h.body === 'king' && h.anchored && h.royalWard);
  check('  his court: four royals, two standing and two kneeling', royals(s).length === 4 && royals(s).filter((e) => !e.kneel).length === 2, royals(s).map((e) => e.body + (e.kneel ? '(k)' : '')).join(' '));
  check('  you arrive whole', s.player.hp === s.player.maxHp, 'hp=' + s.player.hp);
  check('  the Throne Room: four breakable pillars, no bells, no pits', s.arena.obstacles.filter((o) => o.breakable).length === 4 && s.arena.bells.length === 0 && s.arena.pits.length === 0);
  // he does not budge when shoved
  const x0 = h.x, y0 = h.y;
  run(s, () => { s.player.invuln = 1; s.player.x = h.x; s.player.y = h.y + h.r + 10; return { mx: 0, my: -1 }; }, () => s.realT > 1, 200);
  check('  nothing moves him from his throne', Math.abs(h.x - x0) < 0.5 && Math.abs(h.y - y0) < 0.5);
}
// ---------------------------------------------------------------- the royal ward
{
  const s = kingFloor();
  const h = king(s);
  const hp0 = h.hp;
  const evs = [];
  strike(s, h, 2);
  run(s, null, () => true, 1, evs);
  check('his ward turns a common blow (it clangs)', h.hp === hp0, 'hp ' + hp0 + ' -> ' + h.hp);
  s.player.royal = true;
  strike(s, h, 2);
  check('  a royal host\'s blow lands', h.hp === hp0 - 2, 'hp ' + hp0 + ' -> ' + h.hp);
}
{
  // a royal you kill leaves a husk that waits; wear it and your attacks pierce the ward
  const s = kingFloor();
  const h = king(s);
  const r0 = royals(s).find((e) => !e.kneel);
  G.kill(s, r0, s.player);
  const hk = s.husks.find((x) => x.elite === 'royal');
  check('a slain royal leaves a royal husk that lasts six seconds', hk && hk.t >= 6, hk && hk.t.toFixed(1));
  check('  and pays no essence (the court is endless)', s.stats.essence === 0, 'essence ' + s.stats.essence);
  G.possess(s, hk);
  check('  wearing it, you are royal', s.player.royal === true && s.player.body === r0.body);
}
{
  // a royal husk crumbles unused: a new royal kneels at the throne a while later
  const s = kingFloor();
  for (const e of royals(s)) { e.alive = false; }
  for (const seat of s.king.seats) seat.unit = null;
  run(s, invincible(s), () => s.t > K.rekneel + 0.2, 4000);
  const n = royals(s).length;
  check('the court refills: a royal kneels back after a while', n >= 1, 'royals=' + n);
}
{
  // the court keeps two on their feet
  const s = kingFloor();
  for (const e of royals(s)) if (!e.kneel) e.alive = false;
  run(s, invincible(s), () => s.t > K.raise * 2 + 0.3, 3000);
  check('  when the standing royals fall, the kneeling ones rise', royals(s).filter((e) => !e.kneel).length === 2, royals(s).map((e) => (e.kneel ? 'k' : 'S')).join(''));
}
// ---------------------------------------------------------------- his lance, sent home
{
  const s = kingFloor();
  const h = king(s);
  quiet(s);
  s.king.n = 1; // not a KNEEL turn
  h.cd = 0;
  const hp0 = h.hp;
  let pressed = false;
  const evs = [];
  run(s, () => {
    const p = s.player;
    p.x = p.px = 640; p.y = p.py = 520;
    const lance = s.projs.find((pr) => pr.lance && pr.team === 'enemy');
    if (!pressed && lance && V.dist(lance.x, lance.y, p.x, p.y) - p.r - lance.r < Math.hypot(lance.vx, lance.vy) * 0.05) { pressed = true; return { parry: true, wait: true }; }
    return { wait: true };
  }, () => h.hp < hp0 || s.t > 8, 3000, evs);
  check('parrying his lance sends it home through his ward, for 3', has(evs, 'reflect') && hp0 - h.hp === 3, 'hp ' + hp0 + ' -> ' + h.hp);
}
{
  // Black Tongue: a Warden host's shield blocks his lance, but never spits it home through his ward
  const s = kingFloor('warden');
  PZ.Run.takePerk(s.run, 'tongue'); s.mods = s.run.mods;
  const h = king(s);
  quiet(s);
  s.king.n = 1; h.cd = 0;
  const hp0 = h.hp, php0 = s.player.hp;
  const evs = [];
  run(s, () => { const p = s.player; p.x = p.px = 640; p.y = p.py = 520; return { wait: true, ax: 640, ay: 100 }; }, () => has(evs, 'block') || s.t > 6, 3000, evs);
  run(s, () => ({ wait: true, ax: 640, ay: 100 }), () => true, 60, evs);
  check('Black Tongue: a Warden\'s shield blocks his lance but does not send it home', has(evs, 'block') && !has(evs, 'reflect') && s.player.hp === php0 && h.hp === hp0, 'you ' + php0 + ' -> ' + s.player.hp + ', king ' + hp0 + ' -> ' + h.hp);
}
// ---------------------------------------------------------------- decrees
{
  const s = kingFloor();
  quiet(s);
  const p = s.player;
  p.x = p.px = 5 * 160 + 80; p.y = p.py = 3 * 160 + 80; // tile (5, 3)
  const cases = {
    rows: (t, par) => ((t / 8) | 0) % 2 === par,
    hunt: (t) => Math.abs(((t / 8) | 0) - 3) <= 1 && Math.abs((t % 8) - 5) <= 1,
    cross: (t) => ((t / 8) | 0) === 3 || t % 8 === 5,
  };
  let ok = true;
  const detail = [];
  // lay each kind through his cast (parity fixed at 0) and compare the tiles
  const h = king(s);
  for (const kind of ['rows', 'checker', 'hunt', 'cross']) {
    s.king.decrees.length = 0;
    s.rng.chance = () => false; // parity 0
    s.rng.pick = (arr) => (arr.indexOf(kind) >= 0 ? kind : arr[0]);
    h.pattern = 'decree'; h.onStrike(s, h);
    const d = s.king.decrees[s.king.decrees.length - 1];
    let n = 0, bad = 0;
    for (let t = 0; t < 40; t++) {
      if (d.tiles[t]) n++;
      const want = kind === 'checker' ? (((t / 8) | 0) + (t % 8)) % 2 === 0 : cases[kind](t, 0);
      if (!!d.tiles[t] !== want) bad++;
    }
    detail.push(kind + ':' + n);
    if (bad) ok = false;
  }
  check('decrees mark the right flagstones (rows, checker, hunt, cross)', ok, detail.join(' '));
}
{
  // spikes hit only on marked flagstones, after the fuse
  const s = kingFloor();
  quiet(s);
  const p = s.player;
  const a = G.makeEntity(s, 'brute', 80, 400, 'enemy'); G.computeAtk(s, a); a.cd = 99; a.asleep = true; // tile (0, 2)
  const b = G.makeEntity(s, 'brute', 240, 400, 'enemy'); G.computeAtk(s, b); b.cd = 99; b.asleep = true; // tile (1, 2)
  p.x = p.px = 1100; p.y = p.py = 720;
  const tiles = new Uint8Array(40); tiles[2 * 8 + 0] = 1;
  s.king.decrees.push({ tiles, t: 0, fuse: K.fuse, kind: 'test' });
  const ha = a.hp, hb = b.hp;
  run(s, () => { s.player.invuln = 1; a.x = 80; a.y = 400; b.x = 240; b.y = 400; return { wait: true }; }, () => s.t > K.fuse * 0.5, 600);
  const early = a.hp === ha;
  const evs = run(s, () => { s.player.invuln = 1; a.x = 80; a.y = 400; b.x = 240; b.y = 400; return { wait: true }; }, () => s.t > K.fuse + 0.1, 600);
  check('a decree\'s spikes wait for the fuse, then strike only the marked flagstone', early && a.hp === ha - 2 && b.hp === hb && has(evs, 'spikes'), `marked ${ha}->${a.hp} unmarked ${hb}->${b.hp}`);
}
// ---------------------------------------------------------------- KNEEL
{
  const s = kingFloor();
  const h = king(s);
  quiet(s);
  const p = s.player; p.x = p.px = 640; p.y = p.py = 420;
  h.cd = 0; s.king.n = 3; // the next pattern is KNEEL
  let rooted = false, flowing = true, punished = false;
  const evs = [];
  let kneltAt = -1;
  run(s, () => {
    if (s.kneelT > 0) {
      rooted = true;
      if (kneltAt < 0) kneltAt = s.realT;
      if (s.realT - kneltAt > 0.2 && s.timeScale < 0.5) flowing = false;
    }
    if (s.king.punish) punished = true;
    // let time pass until he makes you kneel; then try to stand still (you cannot freeze it while kneeling)
    return { mx: 0, my: 0, wait: kneltAt < 0 };
  }, () => (has(evs, 'kneel') && s.kneelT <= 0) || s.t > 8, 4000, evs);
  check('KNEEL: his wave roots you where you stand', has(evs, 'kneelwave') && has(evs, 'kneel') && rooted);
  check('  and time flows while you kneel (you cannot freeze it)', flowing);
  check('  and his lance follows', punished || evs.some((e) => e.type === 'windup' && e.id === h.id));
}
{
  // parry the wave: you refuse, and he reels on his throne
  const s = kingFloor();
  const h = king(s);
  quiet(s);
  const p = s.player; p.x = p.px = 640; p.y = p.py = 420;
  h.cd = 0; s.king.n = 3;
  let pressed = false;
  const evs = [];
  run(s, () => {
    const w = s.king.wave;
    if (w && !pressed) {
      const d = V.dist(p.x, p.y, w.x, w.y);
      if (w.r + p.r >= d - 4) { pressed = true; return { parry: true, wait: true }; }
    }
    return { wait: true };
  }, () => (s.king.wave && s.king.wave.done) || s.t > 8, 4000, evs);
  check('parrying his wave refuses it: no kneeling, and he reels', has(evs, 'refuse') && !(s.kneelT > 0) && h.stunT > 1, 'stun=' + (h.stunT || 0).toFixed(2));
}
// ---------------------------------------------------------------- form II: risen
{
  const s = kingFloor();
  const h = king(s);
  const evs = [];
  h.hp = Math.floor(h.maxHp * 2 / 3);
  run(s, invincible(s), () => s.t > 0.2, 200, evs);
  check('at two-thirds HP: THE KING RISES', s.king.form === 2 && h.body === 'kingRisen' && evs.some((e) => e.type === 'bossphase' && e.title === 'THE KING RISES'));
  check('  his ward is gone, and he walks', !h.royalWard && !h.anchored && h.speed > 0);
  check('  his court kneels and crumbles to husks: bodies for you', royals(s).length === 0 && s.husks.filter((x) => x.elite === 'royal').length >= 2, 'royal husks=' + s.husks.filter((x) => x.elite === 'royal').length);
  check('  the throne bursts into shards', has(evs, 'throneburst') && s.projs.length >= 10, 'projs=' + s.projs.length);
}
{
  // his sentence: cut, counter, cleave; one parry neither stops him nor ends it; all three break his guard
  const s = kingFloor();
  const h = king(s);
  h.hp = Math.floor(h.maxHp * 2 / 3);
  run(s, invincible(s), () => s.king.form === 2 && !(h.stunT > 0), 600);
  quiet(s); s.projs.length = 0;
  const p = s.player;
  const seq = [];
  let parries = 0, pressedFor = -1;
  const evs = [];
  run(s, () => {
    p.x = p.px = h.x; p.y = p.py = h.y + h.r + p.r + 60; p.vx = p.vy = 0;
    if (h.state === 'windup' && seq[seq.length - 1] !== h.pattern + h.id + ':' + parries) seq.push(h.pattern);
    if (h.state === 'windup' && pressedFor !== h.st && h.atk.windup * (h.wmul || 1) - h.st <= 0.04 && parries < 1 && h.pattern === 'cut') { pressedFor = h.st; parries++; return { parry: true, wait: true }; }
    return { wait: true };
  }, () => evs.some((e) => e.type === 'cleave') || s.t > 10, 4000, evs);
  const pats = [...new Set(seq)];
  check('his sentence: cut, counter, cleave in one string', pats.slice(0, 3).join(',') === 'cut,counter,cleave', pats.join(','));
  check('  one parried blow does not stop it', has(evs, 'deflect') && has(evs, 'cleave'));
  // now all three
  const s2 = kingFloor();
  const h2 = king(s2);
  h2.hp = Math.floor(h2.maxHp * 2 / 3);
  run(s2, invincible(s2), () => s2.king.form === 2 && !(h2.stunT > 0), 600);
  quiet(s2); s2.projs.length = 0;
  h2.poise = 3; h2.noReel = true;
  const evs2 = [];
  for (let i = 0; i < 3; i++) PZ.Bosses.parried(s2, h2);
  run(s2, null, () => true, 1, evs2);
  check('  three parried blows of one sentence break his guard (stunned, double damage)', h2.vulnT > 0 && h2.stunT > 1.5 && has(evs2, 'guardbreak'));
  const hp0 = h2.hp;
  strike(s2, h2, 2);
  check('  and a blow then lands double', hp0 - h2.hp === 4, 'took ' + (hp0 - h2.hp));
}
{
  // his thrust ends in his next attack at once (like the Mother's lurch): the sentence if you're close, else blades
  const follow = (far) => {
    const s = kingFloor();
    const h = king(s);
    h.hp = Math.floor(h.maxHp * 2 / 3);
    run(s, invincible(s), () => s.king.form === 2 && !(h.stunT > 0), 600);
    quiet(s); s.projs.length = 0;
    const p = s.player;
    let thrusting = false, after = null, rested = false;
    run(s, () => {
      p.invuln = 1;
      if (!thrusting) { p.x = p.px = h.x; p.y = p.py = Math.min(s.arena.H - 30, h.y + 380); if (h.pattern === 'thrust' && h.state === 'strike') thrusting = true; }
      else if (far && h.state === 'strike') { p.x = p.px = h.x < 640 ? 1200 : 80; p.y = p.py = h.y; } // out of reach as it lands
      if (thrusting && h.pattern === 'thrust' && h.state === 'recover') rested = true; // (a breather: no follow-up)
      if (thrusting && h.pattern !== 'thrust') after = (rested ? 'after a rest: ' : '') + h.pattern + ':' + h.state;
      return { wait: true };
    }, () => after !== null || s.t > 12, 4000);
    return after;
  };
  check('his thrust ends in his sentence at once if you are close', follow(false) === 'cut:windup', follow(false));
  check('  in his crown of blades if you are not', follow(true) === 'blades:windup', follow(true));
}
{
  // the crown of blades: out, then back to him
  const s = kingFloor();
  const h = king(s);
  h.hp = Math.floor(h.maxHp * 2 / 3);
  run(s, invincible(s), () => s.king.form === 2 && !(h.stunT > 0), 600);
  quiet(s); s.projs.length = 0;
  h.pattern = 'blades'; h.atk = { ring: 8 }; h.onStrike(s, h);
  const b0 = s.projs.filter((pr) => pr.blade);
  const d0 = b0.map((pr) => V.dist(pr.x, pr.y, h.x, h.y));
  const t0 = s.t;
  h.state = 'move'; h.cd = 99; // he walks on; the blades follow him home
  const hold = () => { s.player.invuln = 1; h.cd = 99; return { wait: true }; };
  run(s, hold, () => s.t > t0 + 0.75, 400);
  const out = b0.map((pr) => V.dist(pr.x, pr.y, h.x, h.y));
  run(s, hold, () => s.t > t0 + 1.0, 400);
  const turned = b0.every((pr) => pr.returned);
  run(s, hold, () => s.t > t0 + 3.0 || b0.every((pr) => !pr.alive), 1000);
  const left = b0.filter((pr) => pr.alive).length;
  check('his crown of blades flies out, then comes home', b0.length === 8 && Math.min(...out) > Math.max(...d0) + 150 && turned && left === 0, 'out ' + Math.min(...out).toFixed(0) + ' turned ' + turned + ' still flying ' + left);
}
// ---------------------------------------------------------------- form III: unthroned
{
  const s = kingFloor();
  const h = king(s);
  h.hp = Math.floor(h.maxHp * 2 / 3);
  run(s, invincible(s), () => s.king.form === 2, 200);
  h.hp = Math.floor(h.maxHp / 3);
  const evs = run(s, invincible(s), () => s.king.form === 3 && s.t > 2, 800);
  check('at one-third HP: THE CROWN FALLS, and he is a beast', s.king.form === 3 && h.body === 'kingBeast' && evs.some((e) => e.type === 'bossphase' && e.title === 'THE CROWN FALLS'));
  check('  the crown rolls to the middle of the hall', s.king.crown && V.dist(s.king.crown.x, s.king.crown.y, s.arena.W / 2, s.arena.H / 2 + 30) < 4);
}
{
  // a charge into a pillar breaks it, and stuns the beast; the walking grid is rebuilt
  const s = kingFloor();
  const h = king(s);
  h.hp = Math.floor(h.maxHp * 2 / 3);
  run(s, invincible(s), () => s.king.form === 2, 200);
  h.hp = Math.floor(h.maxHp / 3);
  run(s, invincible(s), () => s.king.form === 3 && !(h.stunT > 0), 800);
  quiet(s); s.projs.length = 0;
  const pil = s.arena.obstacles.find((o) => o.breakable);
  const grid0 = s.arena.gridWalk;
  // the beast just west of a pillar, you just east of it: it charges straight through
  h.x = h.px = pil.x - 200; h.y = h.py = pil.y; h.cd = 0; h.state = 'move';
  s.king.n = 1; // n % 3 === 2 next: a charge
  const p = s.player;
  const evs = [];
  run(s, () => { p.invuln = 1; p.x = p.px = pil.x + 160; p.y = p.py = pil.y; return { wait: true }; }, () => has(evs, 'pillarbreak') || s.t > 4, 2000, evs);
  check('the beast charges into a pillar: the pillar breaks', has(evs, 'pillarbreak') && s.arena.obstacles.indexOf(pil) < 0);
  check('  and the beast is stunned', h.stunT > 1.0, 'stun=' + (h.stunT || 0).toFixed(2));
  check('  and the walking grid is rebuilt', s.arena.gridWalk !== grid0);
}
// ---------------------------------------------------------------- the crawl
function toCrawl() {
  const s = kingFloor();
  const h = king(s);
  h.hp = Math.floor(h.maxHp * 2 / 3);
  run(s, invincible(s), () => s.king.form === 2, 200);
  h.hp = Math.floor(h.maxHp / 3);
  run(s, invincible(s), () => s.king.form === 3 && s.king.crown.t >= s.king.crown.roll, 800);
  quiet(s); s.projs.length = 0;
  h.hp = 2;
  strike(s, h, 2);
  return s;
}
{
  const s = toCrawl();
  const h = king(s);
  check('its last wound does not kill it: it crawls for the crown', h.alive && s.king.crawl && h.hp === 1);
  const c = s.king.crown, p = s.player;
  check('  and the crown rolls out past it, away from you', V.dist(c.tx, c.ty, p.x, p.y) > V.dist(h.x, h.y, p.x, p.y) && c.t < c.roll, 'crown->you ' + V.dist(c.tx, c.ty, p.x, p.y).toFixed(0) + ' beast->you ' + V.dist(h.x, h.y, p.x, p.y).toFixed(0));
  strike(s, h, 1);
  const evs = run(s, null, () => true, 1);
  check('  any blow now ends it, and the way opens', !h.alive && s.portalOpen, 'alive=' + h.alive + ' portal=' + s.portalOpen);
}
{
  const s = toCrawl();
  const h = king(s);
  const c = s.king.crown;
  const p = s.player;
  const lv = G.makeEntity(s, 'rat', 100, 700, 'enemy'); G.computeAtk(s, lv); lv.levy = true; lv.summoned = true;
  const evs = [];
  run(s, () => { p.invuln = 1; p.x = c.x; p.y = c.y; return { wait: true }; }, () => !h.alive || s.t > 3, 1000, evs);
  check('you reach the crown first: THE DEAD KNEEL (the King falls, and all his hall with him)', !h.alive && has(evs, 'crowned') && !lv.alive && s.portalOpen);
}
{
  const s = toCrawl();
  const h = king(s);
  const c = s.king.crown;
  const p = s.player;
  p.x = p.px = 80; p.y = p.py = 760;
  h.x = h.px = c.x - 120; h.y = h.py = c.y;
  const evs = [];
  run(s, () => { p.invuln = 1; p.x = 80; p.y = 760; return { wait: true }; }, () => has(evs, 'crownrise') || s.t > 8, 3000, evs);
  check('it reaches the crown first: it rises once more, at ' + K.crawl.revive * 100 + '% of its HP', has(evs, 'crownrise') && h.alive && h.hp === Math.round(h.maxHp * K.crawl.revive) && !s.king.crawl, 'hp=' + h.hp);
  h.hp = 1;
  strike(s, h, 2);
  check('  only once: its next last wound kills it', !h.alive);
}
// ---------------------------------------------------------------- no one-shot past a form
{
  const s = kingFloor();
  const h = king(s);
  s.player.royal = true;
  strike(s, h, 999);
  check('no blow kills him before the beast (he holds at 1, then turns)', h.alive && h.hp === 1);
}
// ---------------------------------------------------------------- bells never wound a boss
{
  const s = kingFloor();
  const h = king(s);
  quiet(s);
  s.arena.bells.push({ x: h.x, y: h.y + h.r + 60, r: 22, offset: 0, charge: 0 });
  const p = s.player; p.x = p.px = h.x + 100; p.y = p.py = h.y + h.r + 60;
  const hp0 = h.hp, php0 = p.hp;
  run(s, () => { p.x = h.x + 100; p.y = h.y + h.r + 60; return { wait: true }; }, () => s.t > s.bal.bellInterval + 0.2, 3000);
  check('a bell never wounds a boss (it still wounds you)', h.hp === hp0 && p.hp < php0, `king ${hp0}->${h.hp} you ${php0}->${p.hp}`);
}
// ---------------------------------------------------------------- the levy
{
  const s = kingFloor();
  for (const e of royals(s)) e.alive = false;
  s.king.courtT = -1e9;
  let most = 0;
  run(s, () => { s.player.invuln = 1; s.player.x = 640; s.player.y = 700; most = Math.max(most, s.entities.filter((e) => e.alive && e.levy).length); return { wait: true }; }, () => s.t > 40, 12000);
  const ess = s.stats.essence;
  for (const e of s.entities) if (e.alive && e.levy) G.kill(s, e, s.player);
  check('the levy never exceeds three, and pays no essence', most > 0 && most <= 3 && s.stats.essence - ess <= 1, 'most=' + most + ' essence +' + (s.stats.essence - ess));
}

summary('Bone King scenarios');
