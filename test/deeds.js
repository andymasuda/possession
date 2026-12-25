// Deeds that open palettes (headless). Usage: node test/deeds.js
// Unbroken Guard: 4 parries in a row, each within 3 s of the last. Laid to Rest: slay a revenant.
const { PZ, G, setup, enemy, run, remaining, check, summary } = require('./harness');

// a brute swings at you again and again; you parry each blow `gap` world seconds after the last one lands
function parryChain(count, gap) {
  const s = setup('spirit');
  PZ.Meta.init(s.run, {});
  const b = enemy(s, 'brute', 50, 0);
  b.hp = b.maxHp = 999; // parries hurt it: it must outlast the test
  let deflects = 0, lastT = -99, pressed = false;
  const evs = [];
  let seen = 0;
  run(s, () => {
    if (b.state !== 'windup' && s.t - lastT >= gap && deflects < count) {
      b.x = b.px = 690; b.y = b.py = 400; b.kx = b.ky = 0; b.stunT = 0; // each parry knocks it away: back beside you
      G.beginAttack(s, b, Math.PI); pressed = false;
    }
    if (b.state === 'windup' && !pressed && remaining(b) <= 0.05) { pressed = true; return { parry: true }; }
  }, (s) => {
    const fresh = evs.slice(seen); seen = evs.length; // run() gathers each step's events into evs
    for (const e of fresh) if (e.type === 'deflect') { deflects++; lastT = s.t; }
    PZ.Meta.observe(s.run, s, fresh);
    return deflects >= count || s.outcome;
  }, 120 * 40, evs);
  return { s, deflects, chain: evs.filter((e) => e.type === 'deflect').map((e) => e.n) };
}
{
  const r = parryChain(4, 0.6);
  check('4 parries in quick succession: the chain climbs to 4', r.deflects === 4 && r.chain[3] === 4, 'chain=' + r.chain + ' outcome=' + r.s.outcome);
  check('  Unbroken Guard is done', !!r.s.run.deeds.done.guard, 'prog=' + r.s.run.deeds.prog.guard);
}
{
  const r = parryChain(4, 3.5);
  check('4 parries over 3 s apart: each starts a new chain', r.deflects === 4 && r.chain.every((n) => n === 1), 'chain=' + r.chain);
  check('  Unbroken Guard is not done (best 1/4)', !r.s.run.deeds.done.guard && r.s.run.deeds.prog.guard === 1, 'prog=' + r.s.run.deeds.prog.guard);
}
{
  const r = parryChain(3, 0.6);
  check('3 quick parries: 3/4, not done', !r.s.run.deeds.done.guard && r.s.run.deeds.prog.guard === 3, 'prog=' + r.s.run.deeds.prog.guard);
}

// ---------------------------------------------------------------- Laid to Rest
{
  const s = setup('brute');
  PZ.Meta.init(s.run, {});
  s.run.revenant = { name: 'Moravel', body: 'hound', slain: false };
  const e = enemy(s, 'hound', 40, 0);
  e.revenant = 'Moravel'; e.hp = 1;
  const evs = [];
  let seen = 0;
  run(s, (s, i) => (i % 20 === 0 ? { attack: true, ax: e.x, ay: e.y } : { ax: e.x, ay: e.y }), (s) => {
    PZ.Meta.observe(s.run, s, evs.slice(seen)); seen = evs.length;
    return !e.alive;
  }, 600, evs);
  check('a revenant falls: the revenant event fires', !e.alive && evs.some((x) => x.type === 'revenant'), 'alive=' + e.alive);
  check('  Laid to Rest is done', !!s.run.deeds.done.rest);
}
{
  const s = setup('brute');
  PZ.Meta.init(s.run, {});
  const e = enemy(s, 'hound', 40, 0); e.hp = 1;
  const evs = [];
  let seen = 0;
  run(s, (s, i) => (i % 20 === 0 ? { attack: true, ax: e.x, ay: e.y } : { ax: e.x, ay: e.y }), (s) => { PZ.Meta.observe(s.run, s, evs.slice(seen)); seen = evs.length; return !e.alive; }, 600, evs);
  check('an ordinary foe falls: Laid to Rest is not done', !e.alive && !s.run.deeds.done.rest, 'alive=' + e.alive);
}

// ---------------------------------------------------------------- every palette deed opens a palette that exists
{
  const meta = { deeds: {}, open: {} };
  const runLike = { deeds: { prog: { guard: 4, rest: 1, skewer: 3, feast: 8, untouched: 1 } } };
  const fresh = PZ.Meta.settle(meta, runLike);
  check('settle opens the five new palettes', ['phosphor', 'ecto', 'rust', 'verdigris', 'sepia'].every((k) => meta.open[k]), 'fresh=' + fresh + ' open=' + Object.keys(meta.open));
  const pal = PZ.DEEDS.filter((d) => d.reward && d.reward.kind === 'palette').map((d) => d.reward.id);
  check('7 palettes are deed rewards, none twice', pal.length === 7 && new Set(pal).size === 7, pal.join(','));
}

// ---------------------------------------------------------------- Tether: a 1 HP Rat that Bulwark grows
{
  const r = PZ.Run.newRun('tether-scn', 0, { nature: 'tether' });
  check('Tether starts in a Rat with 1 HP, and owns Bulwark', r.carry.body === 'rat' && r.carry.hp === 1 && r.carry.maxHp === 1 && r.perks.join() === 'bulwark' && r.mods.bulwark > 0 && r.mods.noSwap, JSON.stringify(r.carry) + ' ' + r.perks);
  check('  it counts toward Bedrock, and an ossuary can raise it', r.mods.tags.anchor === 1 && PZ.Run.upgradable(r).indexOf('bulwark') >= 0);
  const s = PZ.Run.beginFloor(r), p0 = s.player;
  check('  the Rat is yours from the first step, with no husk to choose', p0.body === 'rat' && p0.hp === 1 && !s.startPhase);
  s.outcome = 'exit'; PZ.Run.endFloor(r, s);
  check('  after a floor it has 2 max HP, healed, and still does not rot', r.carry.maxHp === 2 && r.carry.hp === 2 && r.carry.noRot === true, r.carry.hp + '/' + r.carry.maxHp);
  r.floor = 2; const s2 = PZ.Run.beginFloor(r);
  PZ.Game.kill(s2, s2.player, null, 'x');
  s2.husks.push({ id: 900, body: 'brute', elite: null, x: s2.player.x, y: s2.player.y, facing: 0, r: 22, t: 2, max: 2 });
  PZ.Game.possess(s2, s2.husks[s2.husks.length - 1]);
  check('  a later host does rot', s2.player.body === 'brute' && !s2.player.noRot);
}

{
  // the Phantom doesn't rot; every other host does
  const { setup, run } = require('./harness');
  const lost = (body) => { const s = setup(body); s.player.hp = s.player.maxHp = 9; run(s, () => ({ wait: true }), () => s.t > s.bal.rotInterval + 1, 4000); return 9 - s.player.hp; };
  check('a Phantom host doesn\'t rot, a Lancer does', lost('phantom') === 0 && lost('lancer') === 1, lost('phantom') + ' and ' + lost('lancer') + ' HP lost');
}

// ---------------------------------------------------------------- old saves: the Bomber and the Sapper were renamed
{
  // (the save code is in ui.js: loaded here with a made-up save, never a real one)
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const old = { v: 2, codex: { bodies: { rat: true, bomber: true, sapper: true } }, meta: { bodyStats: { bomber: { possessed: 7 } }, revenant: { name: 'Testa', body: 'sapper', runNo: 3 } } };
  globalThis.localStorage = { getItem: () => JSON.stringify(old), setItem() {} };
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../src/ui.js'), 'utf8'), { filename: 'src/ui.js' });
  const d = PZ.UI.load();
  check('an old save keeps its Bomb and Bombardier: codex, record and revenant', d.codex.bodies.bomb && d.codex.bodies.bombardier && d.codex.bodies.rat && d.meta.bodyStats.bomb.possessed === 7 && d.meta.revenant.body === 'bombardier' && d.meta.revenant.name === 'Testa', JSON.stringify([d.codex.bodies, d.meta.bodyStats, d.meta.revenant]));
  check('  and nothing is left under the old names', !('bomber' in d.codex.bodies) && !('sapper' in d.codex.bodies) && !('bomber' in d.meta.bodyStats));
}

summary('deed scenarios');
