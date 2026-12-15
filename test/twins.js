// Scripted scenarios for the act-2 boss: the Waking (moves with the world) and the Still (moves only
// while the world is frozen, i.e. while you stand still). Usage: node test/twins.js
const { PZ, G, run, has, check, summary } = require('./harness');
const V = PZ.V;

function twinsFloor(body) {
  const r = PZ.Run.newRun('twins-scn', 0);
  r.floor = 8;
  r.carry = { body: body || 'brute', hp: 30, maxHp: 30, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  s.arena.obstacles = s.arena.obstacles.filter((o) => o.border);
  s.arena.bells.length = 0;
  s.startPhase = false;
  s.squireT = 1e9; // no squires unless a test wants them
  const p = s.player; p.x = p.px = 640; p.y = p.py = 600; p.invuln = 0;
  return s;
}
const waking = (s) => s.bossUnits[0], still = (s) => s.bossUnits[1];
const standStill = () => ({ wait: false, mx: 0, my: 0 });
const keepTime = () => ({ wait: true });

{
  const s = twinsFloor();
  check('two bosses: the Waking and the Still', waking(s).body === 'waking' && still(s).body === 'still' && s.bossUnits.length === 2);
}
{
  // holding Space (time flowing): the Still is stone
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  const x0 = st.x, y0 = st.y;
  run(s, () => { s.player.invuln = 1; return keepTime(); }, () => s.realT > 3, 600);
  check('while time flows, the Still is stone and does not move', V.dist(x0, y0, st.x, st.y) < 1 && st.frozen, 'moved ' + V.dist(x0, y0, st.x, st.y).toFixed(1));
}
{
  // standing still (time frozen): it creeps toward you
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  const d0 = V.dist(st.x, st.y, s.player.x, s.player.y);
  run(s, standStill, () => s.realT > 1.5, 600);
  const d1 = V.dist(st.x, st.y, s.player.x, s.player.y);
  check('standing still, the Still creeps toward you', d0 - d1 > 120 && !st.frozen, 'closed ' + (d0 - d1).toFixed(0) + ' px');
}
{
  // a moment's grace before it first stirs
  const s = twinsFloor();
  const st = still(s); waking(s).stunT = 1e9;
  const x0 = st.x, y0 = st.y;
  run(s, standStill, () => s.realT > 1.0, 600);
  check('it waits a moment before it first stirs', V.dist(x0, y0, st.x, st.y) < 1);
}
{
  // stay still in its reach and it takes you
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  st.x = st.px = s.player.x; st.y = st.py = s.player.y - (st.r + s.player.r + 20);
  const evs = [];
  run(s, standStill, () => has(evs, 'grab') || s.realT > 3, 900, evs);
  check('stay still in its reach and its hands tear you out of your body', has(evs, 'grab') && s.player.body === 'spirit' && has(evs, 'eject'), 'body=' + s.player.body);
}
{
  // move out of its reach while it reaches: it freezes mid-reach
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  st.x = st.px = s.player.x; st.y = st.py = s.player.y - (st.r + s.player.r + 20);
  run(s, standStill, () => st.grabT > 0.2, 900);
  const g = st.grabT;
  run(s, () => { s.player.x = s.player.px = 640; s.player.y = s.player.py = 800; return keepTime(); }, () => s.realT > 3, 900);
  check('move out of reach while it reaches and it freezes mid-reach', Math.abs(st.grabT - g) < 1e-9 && s.player.hp === s.player.maxHp, 'grabT ' + g.toFixed(2) + ' -> ' + st.grabT.toFixed(2));
}
{
  // possession and ejection slow-motion don't count as standing still
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  s.slowmoT = 5;
  const x0 = st.x;
  PZ.Bosses.updateStill(s, 0.5);
  check('ejection slow-motion is not you standing still', Math.abs(st.x - x0) < 1e-9);
}
{
  // time flowing, but looking away from it: it moves with the world
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  const away = () => ({ wait: true, ax: 2 * s.player.x - st.x, ay: 2 * s.player.y - st.y });
  const d0 = V.dist(st.x, st.y, s.player.x, s.player.y);
  run(s, () => { s.player.invuln = 1; return away(); }, () => s.realT > 1.5, 600);
  const d1 = V.dist(st.x, st.y, s.player.x, s.player.y);
  check('look away while time flows and the Still comes for you', d0 - d1 > 120 && !st.frozen && st.unseen, 'closed ' + (d0 - d1).toFixed(0) + ' px');
  // look back at it: stone again
  const x0 = st.x, y0 = st.y;
  run(s, () => ({ wait: true, ax: st.x, ay: st.y }), () => s.realT > 2.5, 600);
  check('  look back and it is stone', V.dist(x0, y0, st.x, st.y) < 1 && st.frozen && !st.unseen, 'moved ' + V.dist(x0, y0, st.x, st.y).toFixed(1));
}
{
  // its hands close on you from behind, unless you glance back
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  st.x = st.px = s.player.x; st.y = st.py = s.player.y - (st.r + s.player.r + 20);
  const away = () => ({ wait: true, ax: s.player.x, ay: s.player.y + 100 });
  const evs = [];
  run(s, away, () => has(evs, 'grab') || s.realT > 3, 900, evs);
  check('with your back to it, it reaches and tears you out', has(evs, 'grab') && s.player.body === 'spirit', 'body=' + s.player.body);
  const s2 = twinsFloor();
  const st2 = still(s2); st2.wakeIn = 0; waking(s2).stunT = 1e9;
  st2.x = st2.px = s2.player.x; st2.y = st2.py = s2.player.y - (st2.r + s2.player.r + 20);
  run(s2, () => ({ wait: true, ax: s2.player.x, ay: s2.player.y + 100 }), () => st2.grabT > 0.2, 900);
  const g = st2.grabT;
  run(s2, () => ({ wait: true, ax: st2.x, ay: st2.y }), () => s2.realT > 3 || st2.grabT === 0, 900);
  check('  a glance back does not save you within its reach', st2.grabT !== g && s2.player.body === 'spirit', 'body=' + s2.player.body);
}
{
  // up close it never sleeps: watched, with time flowing, it still reaches and takes you
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  st.x = st.px = s.player.x; st.y = st.py = s.player.y - (st.r + s.player.r + 20);
  const evs = [];
  run(s, () => ({ wait: true, ax: st.x, ay: st.y }), () => has(evs, 'grab') || s.realT > 3, 900, evs);
  check('watched up close with time flowing, it still reaches and tears you out', has(evs, 'grab') && s.player.body === 'spirit' && !st.unseen, 'body=' + s.player.body);
  // and step out of reach while it reaches: it freezes again
  const s2 = twinsFloor();
  const st2 = still(s2); st2.wakeIn = 0; waking(s2).stunT = 1e9;
  st2.x = st2.px = s2.player.x; st2.y = st2.py = s2.player.y - (st2.r + s2.player.r + 20);
  run(s2, () => ({ wait: true, ax: st2.x, ay: st2.y }), () => st2.grabT > 0.2, 900);
  const g = st2.grabT, x0 = st2.x, y0 = st2.y;
  run(s2, () => { s2.player.x = s2.player.px = 640; s2.player.y = s2.player.py = 600 + 200; return { wait: true, ax: st2.x, ay: st2.y }; }, () => s2.realT > 3, 900);
  check('  step out of its reach and it is stone again, mid-reach', Math.abs(st2.grabT - g) < 1e-9 && V.dist(x0, y0, st2.x, st2.y) < 1 && s2.player.hp === s2.player.maxHp, 'grabT ' + g.toFixed(2) + ' -> ' + st2.grabT.toFixed(2));
}
{
  // the Waking: sweeps close in, charges from range
  const s = twinsFloor();
  const wk = waking(s); still(s).wakeIn = 1e9;
  wk.x = wk.px = s.player.x; wk.y = wk.py = s.player.y - 90;
  const evs = [];
  run(s, () => { s.player.invuln = 1; return keepTime(); }, () => evs.some((e) => e.type === 'strike' && e.id === wk.id), 900, evs);
  check('close in, the Waking sweeps', evs.find((e) => e.type === 'strike' && e.id === wk.id).kind === 'arc');
  wk.x = wk.px = s.player.x; wk.y = wk.py = s.player.y - 300; wk.cd = 0; wk.state = 'move';
  const evs2 = [];
  run(s, () => { s.player.invuln = 1; s.player.x = 640; s.player.y = 600; return keepTime(); }, () => evs2.some((e) => e.type === 'strike' && e.id === wk.id), 900, evs2);
  check('from range, it charges', evs2.find((e) => e.type === 'strike' && e.id === wk.id).kind === 'dash');
}
{
  // stop too often and it is behind you: a flicker where it will stand, then it is there
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  st.x = st.px = 200; st.y = st.py = 200; // far away
  const evs = [];
  run(s, standStill, () => has(evs, 'blink') || s.realT > 4, 900, evs);
  const tell = evs.find((e) => e.type === 'blinkwindup');
  check('stand still long enough and it flickers behind you', has(evs, 'blink') && tell && V.dist(st.x, st.y, s.player.x, s.player.y) < 120, 'distance after=' + V.dist(st.x, st.y, s.player.x, s.player.y).toFixed(0));
  check('  with a tell at the spot first', tell && Math.abs(tell.x - st.x) < 30 && Math.abs(tell.y - st.y) < 30);
}
{
  // short, frequent stops add up; moving lets it ebb
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  st.x = st.px = 200; st.y = st.py = 200;
  // one stop of 0.6 s, then the same stop repeated with short moves between: the second reading is higher
  run(s, standStill, () => s.realT > 0.6, 600);
  const one = st.stillFor;
  run(s, (s) => ((s.realT - 0.6) % 0.9 < 0.3 ? keepTime() : standStill()), () => s.realT > 0.6 + 0.9 * 2, 900);
  const several = st.stillFor;
  run(s, keepTime, () => s.realT > 6, 900);
  check('short, frequent stops add up', several > one + 0.3, 'one stop ' + one.toFixed(2) + ', three stops ' + several.toFixed(2));
  check('  and moving lets its attention ebb', st.stillFor < several, 'after moving ' + st.stillFor.toFixed(2));
}
{
  // move during the flicker and it holds: you can see where it will be
  const s = twinsFloor();
  const st = still(s); st.wakeIn = 0; waking(s).stunT = 1e9;
  st.x = st.px = 200; st.y = st.py = 200; st.stillFor = 5;
  run(s, standStill, () => !!st.blink, 400);
  const x0 = st.x;
  run(s, () => ({ wait: true, ax: st.x, ay: st.y }), () => s.realT > 3, 900); // eyes on it
  check('move during the flicker (watching it) and it holds where it was', st.blink && st.x === x0, 'blink pending=' + !!st.blink);
}
{
  // its first charge of the fight comes alone
  const s = twinsFloor();
  const wk = waking(s); still(s).wakeIn = 1e9;
  wk.x = wk.px = s.player.x; wk.y = wk.py = s.player.y - 250; wk.cd = 0;
  const evs = [];
  run(s, () => { s.player.invuln = 1; s.player.x = 640; s.player.y = 600; return keepTime(); }, () => wk.charges === 1 && wk.state === 'recover', 3000, evs);
  const d = V.dist(wk.x, wk.y, s.player.x, s.player.y) - wk.r - s.player.r;
  check('the Reaper\'s first charge comes alone: no reap after it, however close you are', wk.charges === 1 && d < 150 && wk.pattern === 'charge', 'gap ' + d.toFixed(0) + ', ' + wk.pattern);
}
{
  // after that, the Waking reaps after a charge when you are close
  const s = twinsFloor();
  const wk = waking(s); still(s).wakeIn = 1e9; wk.charges = 1;
  wk.x = wk.px = s.player.x; wk.y = wk.py = s.player.y - 250; wk.cd = 0;
  const evs = [];
  run(s, () => { s.player.invuln = 1; s.player.x = 640; s.player.y = 600; return keepTime(); }, () => evs.filter((e) => e.type === 'strike' && e.id === wk.id).length >= 2 || s.t > 8, 3000, evs);
  const kinds = evs.filter((e) => e.type === 'strike' && e.id === wk.id).map((e) => e.kind + (e.half && e.half > 3 ? ':360' : ''));
  check('after a charge, if you are close, it reaps all around', kinds[0] === 'dash' && kinds[1] === 'arc:360', kinds.join(','));
}
{
  // wounded, from range: a crescent of blades
  const s = twinsFloor();
  const wk = waking(s); still(s).wakeIn = 1e9;
  wk.hp = Math.floor(wk.maxHp * 0.5);
  wk.x = wk.px = 640; wk.y = wk.py = 120; wk.cd = 0;
  const evs = [];
  run(s, () => { s.player.invuln = 1; s.player.x = 640; s.player.y = 640; return keepTime(); }, () => evs.some((e) => e.type === 'strike' && e.id === wk.id) || s.t > 8, 3000, evs);
  check('wounded and far off, it throws a crescent of blades', evs.some((e) => e.type === 'strike' && e.id === wk.id && e.kind === 'shot') && s.projs.length >= 5, 'bolts=' + s.projs.length);
}
{
  // they trade places, after a tell
  const s = twinsFloor();
  const wk = waking(s), st = still(s); st.wakeIn = 1e9; wk.stunT = 1e9;
  const w0 = { x: wk.x, y: wk.y }, s0 = { x: st.x, y: st.y };
  const evs = [];
  let told = false;
  run(s, () => { s.player.invuln = 1; if (s.exTell) told = true; return keepTime(); }, () => has(evs, 'exchange') || s.t > 20, 6000, evs);
  check('every so often they trade places, after a tell', told && has(evs, 'exchange') && Math.abs(wk.x - s0.x) < 1 && Math.abs(st.x - w0.x) < 1);
}
{
  // kill one and the other is enraged
  const s = twinsFloor();
  G.kill(s, waking(s), s.player);
  check('kill the Waking and the Still is enraged', still(s).enraged === true);
  const s2 = twinsFloor();
  G.kill(s2, still(s2), s2.player);
  check('kill the Still and the Waking is enraged', waking(s2).enraged === true);
  G.kill(s2, waking(s2), s2.player);
  check('both down: the way opens', s2.portalOpen);
}

summary('twin scenarios');
