// Scripted scenarios for the boss entrances (bosses.js INTRO, game.js introStep): a pre-roll that holds the floor
// still while the renderer plays the entrance. Nothing moves, no time passes, nothing can hurt you, and the fight
// starts from the same state whether the entrance plays out, is skipped, or never shows.
// Usage: node test/intro.js
const { PZ, G, STEP, run, has, check, summary } = require('./harness');
const I = PZ.Bosses.INTRO;

const ACTS = [[4, 'mother', 'king'], [8, 'twins', 'king'], [12, 'necro', 'necro'], [12, 'king', 'king']];
// a boss floor, with its entrance in the given mode ('full', 'short', 'auto', 'off' or undefined)
function bossFloor(floor, finalBoss, mode, seen) {
  const was = PZ.BALANCE_BASE.finalBoss;
  PZ.BALANCE_BASE.finalBoss = finalBoss;
  const r = PZ.Run.newRun('intro-scn', 0);
  r.floor = floor; r.chain = ['rat', 'hound'];
  r.carry = { body: 'brute', hp: 30, maxHp: 30, elite: null, rot: 0 };
  r.intro = mode; r.introSeen = seen;
  const s = PZ.Run.beginFloor(r);
  PZ.BALANCE_BASE.finalBoss = was;
  return s;
}
// everything that matters about the floor's state, as a string to compare
function snap(s) {
  const ents = s.entities.map((e) => [e.id, e.body, e.alive, +e.x.toFixed(4), +e.y.toFixed(4), e.hp, e.state, +(e.cd || 0).toFixed(4), +(e.st || 0).toFixed(4), +(e.facing || 0).toFixed(4), e.asleep, e.frozen, e.wakeIn]);
  const N = s.necro ? [s.necro.phase, s.necro.boltT, s.necro.crowdT, s.necro.pal && +s.necro.pal.u.toFixed(4)] : null;
  return JSON.stringify({ ents, N, t: s.t, realT: s.realT, ts: s.timeScale, id: s.nextId, rng: s.rng && s.rng.state, projs: s.projs.length, raises: s.raises.length, husks: s.husks.length });
}
const hostile = () => ({ mx: 1, my: -0.4, attack: true, alt: true, parry: true, possess: true, wait: true });

for (const id in I) I[id].ready = true; // (the scenarios run every entrance, drawn or not)

// ---------------------------------------------------------------- no entrance unless the run asks for one
{
  const s = bossFloor(4, 'king');
  check('no entrance unless the run asks (the sim and the bot never see one)', s.intro === null);
  check('  nor on a regular floor', bossFloor(3, 'king', 'full').intro === null);
  check('  nor with entrances off', bossFloor(4, 'king', 'off').intro === null);
  I.mother.ready = false;
  check('  nor for a boss whose entrance is not drawn yet', bossFloor(4, 'king', 'full').intro === null);
  I.mother.ready = true;
}

for (const [floor, id, fb] of ACTS) {
  const name = id.toUpperCase();
  // ---------------------------------------------------------------- the floor holds still
  {
    const s = bossFloor(floor, fb, 'full'), p = s.player, before = snap(s), evs = [];
    s.events.length = 0; // (the floor's own arrival: the court kneeling, rings for the risen; the renderer holds those for the entrance)
    check(name + ': its entrance', s.intro && s.intro.id === id && s.intro.len === I[id].len && s.intro.t === 0, s.intro && s.intro.id);
    const hp0 = p.hp, x0 = p.x, y0 = p.y;
    let mid = null;
    run(s, (st, i) => { if (i === Math.floor(I[id].len / STEP / 2)) mid = snap(st); return hostile(); }, () => !s.intro, 2000, evs);
    check('  nothing moves, no time passes, while it plays (move, swing, parry, swap held all through)', mid === before, mid === before ? '' : 'state changed');
    check('  you are untouched', p.hp === hp0 && p.x === x0 && p.y === y0 && s.player === p);
    const end = evs.filter((e) => e.type === 'introend');
    check('  it ends once, on time', end.length === 1 && !end[0].skipped && evs.length === 1 && Math.abs(s.realT - 0) < 1e-9, end.length + ' end events of ' + evs.length);
  }
  // ---------------------------------------------------------------- skipping
  {
    const s = bossFloor(floor, fb, 'full'), evs = [];
    run(s, () => ({ skip: true }), null, Math.round(0.1 / STEP), evs);
    check('  a press in its first moment does not skip (a key still down from before)', !!s.intro);
    run(s, () => ({ skip: true }), () => !s.intro, Math.round(0.3 / STEP), evs);
    const e = evs.find((v) => v.type === 'introend');
    check('  a press after that skips it at once', !s.intro && e && e.skipped && s.realT === 0, 'intro ' + !!s.intro);
  }
  // ---------------------------------------------------------------- the fight starts the same, however it ends
  {
    const none = bossFloor(floor, fb), full = bossFloor(floor, fb, 'full'), skip = bossFloor(floor, fb, 'full');
    run(full, () => ({}), () => !full.intro, 2000);
    run(skip, (st, i) => (i >= Math.round(0.5 / STEP) ? { skip: true } : {}), () => !skip.intro, 2000);
    check('  the fight starts the same: played out, skipped, or never shown', snap(none) === snap(full) && snap(none) === snap(skip));
    // and stays the same: the same 10 s of play on each
    const script = (st, i) => ({ mx: Math.cos(i * 0.013), my: Math.sin(i * 0.017), ax: st.player.x + 100, ay: st.player.y, attack: i % 40 === 0, parry: i % 97 === 0, wait: false });
    for (const s of [none, full, skip]) run(s, (st, i) => { st.player.invuln = 1; return script(st, i); }, null, Math.round(10 / STEP));
    check('  and plays out the same after it', snap(none) === snap(full) && snap(none) === snap(skip));
  }
}

// ---------------------------------------------------------------- the short cut, for a boss met before
{
  const a = bossFloor(4, 'king', 'auto', {}), b = bossFloor(4, 'king', 'auto', { mother: 2 }), c = bossFloor(4, 'king', 'auto', { twins: 1 });
  check('first sighting: the full entrance; a boss met before: the short cut', a.intro.kind === 'full' && a.intro.t === 0 && b.intro.kind === 'short' && b.intro.t === I.mother.from && c.intro.kind === 'full');
  const evs = run(b, () => ({}), () => !b.intro, 2000);
  check('  it lasts len - from', Math.abs(b.realT) < 1e-9 && has(evs, 'introend') && Math.abs(evs.length) === 1);
  const meta = {};
  PZ.Meta.markIntro(meta, 'mother'); PZ.Meta.markIntro(meta, 'mother');
  const seen = PZ.Meta.introSeen(meta);
  check('  the save counts each entrance played (a copy goes to the run)', meta.intros.mother === 2 && seen.mother === 2 && seen !== meta.intros);
}

summary('entrance scenarios');
