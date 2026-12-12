// Headless simulator: seeded bot runs, invariant checks, balance report.
// Usage: node test/sim.js [runs=150] [tier=0]
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FILES = [
  'src/rng.js', 'src/vec.js', 'src/balance.js', 'src/data/bodies.js', 'src/data/perks.js', 'src/data/natures.js',
  'src/arena.js', 'src/physics.js', 'src/game.js', 'src/ai.js', 'src/data/bosses.js', 'src/data/necromancer.js', 'src/run.js',
  'src/autopsy.js', 'src/meta.js',
];
for (const f of FILES) vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
const PZ = globalThis.PZ;
const V = PZ.V;
const POLICY = require('./policy');
// tuning: BAL_<key>=<json> overrides any balance number (BAL_windupMulByAct=[0,1,0.75,0.5])
for (const k in process.env) if (k.startsWith('BAL_') && k.slice(4) in PZ.BALANCE_BASE) PZ.BALANCE_BASE[k.slice(4)] = JSON.parse(process.env[k]);
// KING_<key>=<json> overrides the Bone King's numbers (KING_crawl='{"speed":140,"revive":0.3}')
for (const k in process.env) if (k.startsWith('KING_') && k.slice(5) in PZ.Bosses.KING) PZ.Bosses.KING[k.slice(5)] = JSON.parse(process.env[k]);
// WATCH_<key>=<json> overrides the Still's watching rule (WATCH_pace=0.5)
for (const k in process.env) if (k.startsWith('WATCH_') && k.slice(6) in PZ.Bosses.WATCH) PZ.Bosses.WATCH[k.slice(6)] = JSON.parse(process.env[k]);
// same overrides as the ?parry...= URL params, from the environment (parryHost=false node test/sim.js)
for (const k in process.env) if (/^parry[A-Za-z]+$/.test(k) && k in PZ.BALANCE_BASE) { const v = process.env[k]; PZ.BALANCE_BASE[k] = v === 'true' ? true : v === 'false' ? false : parseFloat(v); }

const RUNS = parseInt(process.argv[2] || '150', 10);
const TIER = parseInt(process.argv[3] || '0', 10);
const STEP = PZ.BALANCE_BASE.step;
const FLOOR_LIMIT = 240; // world seconds before we call the bot stuck

// ------------------------------------------------------------------ bot
const REACT = parseFloat(process.env.REACT || '0.22'); // world-seconds before a telegraph is noticed
const LOOKDIST = parseFloat(process.env.LOOKDIST || '360'); // how near the unseen Still must be before the bot glances back
function telegraphThreat(s, e, p) {
  if (e.state !== 'windup' && e.state !== 'strike') return null;
  if (e.state === 'windup' && e.st < Math.min(REACT, e.atk.windup * (e.wmul || 1) * 0.8)) return null;
  const a = e.atk; if (!a) return null;
  const margin = p.r + 18;
  switch (a.kind) {
    case 'arc': if (V.circleInArc(p.x, p.y, margin, e.x, e.y, a.R + 10, e.adir, a.half)) return { x: e.x, y: e.y }; break;
    case 'dash': {
      const ex = e.x + Math.cos(e.adir) * a.dist, ey = e.y + Math.sin(e.adir) * a.dist;
      if (V.circleInCapsule(p.x, p.y, margin, e.x, e.y, ex, ey, e.r)) return { x: e.x, y: e.y, ang: e.adir }; break;
    }
    case 'shot': {
      // every lane of the fan
      const n = a.count || 1, L = a.count > 1 ? a.range : 800;
      for (let i = 0; i < n; i++) {
        const an = e.adir + (i - (n - 1) / 2) * (a.spread || 0.17);
        if (V.circleInCapsule(p.x, p.y, margin, e.x, e.y, e.x + Math.cos(an) * L, e.y + Math.sin(an) * L, 6)) return { x: e.x, y: e.y, ang: an };
      }
      break;
    }
    case 'blast': case 'detonate': if (V.dist(p.x, p.y, e.x, e.y) < a.R + margin) return { x: e.x, y: e.y }; break;
    case 'ring': if (V.circleInRing(p.x, p.y, margin, e.x, e.y, a.r0, a.r1)) return { x: e.x, y: e.y, ring: true }; break;
    case 'cleave': {
      const ex = e.x + Math.cos(e.adir) * a.dist, ey = e.y + Math.sin(e.adir) * a.dist;
      if (V.circleInCapsule(p.x, p.y, margin, e.x, e.y, ex, ey, a.width)) return { x: e.x, y: e.y, ang: e.adir }; break;
    }
  }
  return null;
}
// the Bone King: where to stand off his decrees (the nearest stone no decree has marked)
function safeStone(s, p, decrees) {
  const B = PZ.Bosses.KING;
  let bx = p.x, by = p.y, bd = 1e9;
  for (let i = 0; i < B.cols * B.rows; i++) {
    let marked = false;
    for (const d of decrees) if (d.tiles[i]) { marked = true; break; }
    if (marked) continue;
    const x = (i % B.cols + 0.5) * B.tile, y = (((i / B.cols) | 0) + 0.5) * B.tile, dd = V.dist(x, y, p.x, p.y);
    if (dd < bd) { bd = dd; bx = x; by = y; }
  }
  return { x: bx, y: by };
}

// playstyle knobs (all off by default, so the standard bot is unchanged):
//   HUSK_FRESH=w   prefer fresher husks (w px of distance per unit of vitality left)
//   HUSK_HP=w      prefer sturdier bodies (w px per point of max HP the husk would wake with)
//   HUSK_OWN=w     prefer husks of your own kills (Gravebound makes them last longer)
//   HUSK_REACH=1   skip husks that will fade before the spirit gets there
//   SWAPAT=n       swap out of a host at n HP or less (default 1; 0 never bails out)
//   SWAPUP=k       also swap into a nearby husk with at least k more max HP than your host has HP left
const KN = { fresh: +(process.env.HUSK_FRESH || 0), hp: +(process.env.HUSK_HP || 0), own: +(process.env.HUSK_OWN || 0), reach: !!process.env.HUSK_REACH,
  swapAt: process.env.SWAPAT !== undefined ? +process.env.SWAPAT : 1, swapUp: process.env.SWAPUP !== undefined ? +process.env.SWAPUP : 0 };
function huskHp(s, h) { return Math.max(1, Math.ceil((PZ.BODIES[h.body].hp + s.mods.maxHpAdd) * PZ.Game.huskVitality(h))); }
function huskOwn(s, h) { return s.mods.ownHuskAdd > 0 && h.max >= s.bal.huskTime + s.mods.huskTimeAdd + s.mods.ownHuskAdd - 0.01; }
// how much the bot wants husk h from (x, y) at speed v (lower is better; Infinity = can't make it)
function huskScore(s, h, x, y, v) {
  const d = V.dist(h.x, h.y, x, y);
  if (KN.reach && !h.infinite && !h.marked && d / v > h.t * 0.9) return Infinity;
  return d - KN.fresh * (h.infinite || h.marked ? 1 : h.t / h.max) - KN.hp * huskHp(s, h) - (KN.own && huskOwn(s, h) ? KN.own : 0);
}

function makeBot(s) {
  const grid = PZ.Arena.makeGrid(s.arena, 16, true);
  let flowT = 0, goalX = 0, goalY = 0;
  const pause = { next: 1.5, left: 0 }; // BOTSTILL=1: stop to think now and then, with time frozen
  const look = { unseen: 0, hold: 0 }; // glances back at the Still
  const dir = { x: 0, y: 0 };
  return function input() {
    const p = s.player;
    const inp = { mx: 0, my: 0, ax: p.x + 1, ay: p.y, attack: false, alt: false, possess: false, wait: false };
    let dodging = false;
    let gx = p.x, gy = p.y;
    let nearestEnemy = null, nd = 1e9;
    for (const e of s.entities) {
      if (!e.alive || e.team !== 'enemy') continue;
      const d = V.dist(e.x, e.y, p.x, p.y);
      if (d < nd && e.body !== 'shade') { nd = d; nearestEnemy = e; }
    }
    const K = s.boss && s.king && !s.portalOpen ? s.king : null;
    if (p.body === 'spirit') {
      let best = null, bd = 1e9;
      // before the King: a royal husk first (only a royal body can wound him)
      for (const h of s.husks) { const d = huskScore(s, h, p.x, p.y, p.speed) - (K && K.form === 1 && h.elite === 'royal' ? 600 : 0); if (d < bd) { bd = d; best = h; } }
      if (K && K.crawl && K.crown) { gx = K.crown.x; gy = K.crown.y; }
      else if (best) { gx = best.x; gy = best.y; }
      else if (s.portalOpen) { gx = s.arena.portal.x; gy = s.arena.portal.y; }
      else if (nearestEnemy) {
        // bait: circle at a distance so enemies swing at each other
        const a = Math.atan2(p.y - nearestEnemy.y, p.x - nearestEnemy.x) + 0.9;
        gx = nearestEnemy.x + Math.cos(a) * 130; gy = nearestEnemy.y + Math.sin(a) * 130;
      } else { gx = s.arena.W / 2; gy = s.arena.H / 2; }
    } else {
      let target = null;
      if (s.portalOpen) { gx = s.arena.portal.x; gy = s.arena.portal.y; }
      else {
        if (s.boss) target = PZ.Bosses.focus(s);
        else target = s.entities.find((e) => e.alive && e.keyholder);
        target = target || nearestEnemy;
        if (K && K.form === 1 && !p.royal) {
          // enthroned, and you are not royal: take a royal husk if there is one, else cut down a royal
          let rh = null, rd = 1e9;
          for (const h of s.husks) if (h.elite === 'royal') { const d = V.dist(h.x, h.y, p.x, p.y); if (d < rd) { rd = d; rh = h; } }
          if (rh) { target = null; gx = rh.x; gy = rh.y; if (rd < rh.r + p.r + 6 && s.swapCd <= 0) inp.possess = true; }
          else {
            let best = null, bd = 1e9;
            for (const e of s.entities) if (e.alive && e.royal && e.team === 'enemy') { const d = V.dist(e.x, e.y, p.x, p.y) + (e.kneel ? 300 : 0); if (d < bd) { bd = d; best = e; } }
            target = best || nearestEnemy;
          }
        }
        if (target) { gx = target.x; gy = target.y; }
        // the twins: fight the Waking from its far side from the Still, so both stay in view
        const tw = s.boss && s.act === 2 && s.bossUnits && s.bossUnits[1];
        if (target && target.body === 'waking' && tw && tw.alive && !(tw.wakeIn > 0) && !process.env.NOSIDE) {
          const dx = target.x - tw.x, dy = target.y - tw.y, l = Math.hypot(dx, dy) || 1;
          gx = V.clamp(target.x + dx / l * 90, 40, s.arena.W - 40); gy = V.clamp(target.y + dy / l * 90, 40, s.arena.H - 40);
        }
        // it crawls for the crown: get there first
        if (K && K.crawl && K.crown) { gx = K.crown.x; gy = K.crown.y; }
      }
      // fight whatever is close
      const fightT = nearestEnemy && nd < 220 ? nearestEnemy : target;
      if (fightT && p.atk) {
        const d = V.dist(fightT.x, fightT.y, p.x, p.y);
        inp.ax = fightT.x; inp.ay = fightT.y;
        const a = p.atk;
        const reach = a.kind === 'arc' ? a.R * 0.9 + fightT.r : a.kind === 'dash' ? a.dist * 0.9 : a.kind === 'shot' ? Math.min(500, (a.range || 700) * 0.8) : a.kind === 'detonate' ? (p.hp <= 1 ? a.R * 0.6 : 0) : a.kind === 'summon' ? 600 : 0;
        if (d < reach) inp.attack = true;
        // ranged bodies keep distance
        if ((a.kind === 'shot' || a.kind === 'summon') && d < 220 && !s.portalOpen) { gx = p.x - (fightT.x - p.x); gy = p.y - (fightT.y - p.y); }
      }
      // swap to a fresh husk if hurt
      if (p.hp <= KN.swapAt && s.swapCd <= 0 && !s.mods.noSwap) for (const h of s.husks) if (V.dist(h.x, h.y, p.x, p.y) < 160) { gx = h.x; gy = h.y; inp.possess = true; }
      // trade up: a much sturdier body within reach
      if (KN.swapUp && s.swapCd <= 0 && !s.mods.noSwap && !inp.possess && !s.boss) {
        let up = null, ud = 160;
        for (const h of s.husks) { const d = V.dist(h.x, h.y, p.x, p.y); if (d < ud && huskHp(s, h) >= p.hp + KN.swapUp) { ud = d; up = h; } }
        if (up) { gx = up.x; gy = up.y; inp.possess = true; }
      }

    }
    // pathing
    flowT -= STEP;
    if (flowT <= 0 || V.dist(gx, gy, goalX, goalY) > 60) { PZ.Arena.flow(grid, gx, gy); flowT = 0.3; goalX = gx; goalY = gy; }
    let mx = gx - p.x, my = gy - p.y;
    let moving = Math.hypot(mx, my) > 4;
    if (!PZ.Physics.passesPillars(p) && V.segmentBlocked(s.arena.obstacles, p.x, p.y, gx, gy, p.r)) {
      if (PZ.Arena.flowDir(grid, p.x, p.y, dir)) { mx = dir.x; my = dir.y; }
    }
    // dodge telegraphs
    for (const e of s.entities) {
      if (!e.alive || e.isPlayer) continue;
      const th = telegraphThreat(s, e, p);
      if (!th) continue;
      let ax = p.x - th.x, ay = p.y - th.y;
      if (th.ang !== undefined) { ax = -Math.sin(th.ang); ay = Math.cos(th.ang); if ((p.x - th.x) * ax + (p.y - th.y) * ay < 0) { ax = -ax; ay = -ay; } }
      if (th.ring) { const d = V.dist(p.x, p.y, th.x, th.y); if (d < (e.atk.r0 + e.atk.r1) / 2) { ax = -ax; ay = -ay; } }
      // imprecise human-ish dodge direction
      const err = (Math.sin(e.id * 12.9898 + Math.floor(e.st * 4)) * 0.6);
      const ca = Math.cos(err), sa = Math.sin(err);
      const rx = ax * ca - ay * sa, ry = ax * sa + ay * ca;
      const l = Math.hypot(rx, ry) || 1;
      mx = rx / l * 3; my = ry / l * 3; moving = true; dodging = true;
      inp.attack = false;
    }

    // decrees (the King's, or act III's halls): off a decreed stone once you have read it
    const decrees = K ? K.decrees : s.hall ? s.hall.decrees : null;
    if (decrees) {
      for (const d of decrees) {
        if (d.t < REACT || !d.tiles[PZ.Bosses.tileOf(p.x, p.y)]) continue;
        const st = safeStone(s, p, decrees);
        mx = st.x - p.x; my = st.y - p.y; moving = true; dodging = true; inp.attack = false;
        break;
      }
    }
    // the King's floor: away from a crack before it bursts
    if (K) {
      for (const c of K.cracks) {
        if (c.t < REACT * 0.5 || !V.circleInCapsule(p.x, p.y, p.r + 14, c.x0, c.y0, c.x1, c.y1, c.w)) continue;
        const dx = c.x1 - c.x0, dy = c.y1 - c.y0, L = Math.hypot(dx, dy) || 1;
        let nx = -dy / L, ny = dx / L;
        if ((p.x - c.x0) * nx + (p.y - c.y0) * ny < 0) { nx = -nx; ny = -ny; }
        mx = nx * 3; my = ny * 3; moving = true; dodging = true; inp.attack = false;
      }
    }
    for (const b of s.arena.bells) {
      if (b.charge > 0.3 && V.circleInRing(p.x, p.y, p.r + 16, b.x, b.y, 34, 170)) {
        const d = V.dist(p.x, p.y, b.x, b.y), sgn = d < 100 ? -1 : 1;
        mx = (p.x - b.x) / d * 3 * sgn; my = (p.y - b.y) / d * 3 * sgn; moving = true;
      }
    }
    for (const pr of s.projs) {
      if (!pr.alive || pr.team === 'player') continue;
      const d = V.dist(pr.x, pr.y, p.x, p.y);
      if (d < 110) { const l = Math.hypot(pr.vx, pr.vy) || 1; const ax = -pr.vy / l, ay = pr.vx / l; const sd = (p.x - pr.x) * ax + (p.y - pr.y) * ay >= 0 ? 1 : -1; mx = ax * sd * 3; my = ay * sd * 3; moving = true; }
    }
    // BOTPARRY=1: parry blows that are about to land and bolts that are about to arrive (perfect reflexes)
    if (process.env.BOTPARRY && (p.body === 'spirit' || (s.bal.parryHost && p.state === 'move')) && !s.startPhase) {
      const W = s.bal.parryWindow * s.mods.parryWindowMul * 0.6;
      for (const e of s.entities) {
        if (!e.alive || e.isPlayer || !e.atk || e.state !== 'windup') continue;
        if (!telegraphThreat(s, e, p)) continue;
        if (e.atk.windup * (e.wmul || 1) - e.st <= W) inp.parry = true;
      }
      for (const pr of s.projs) {
        if (!pr.alive || pr.team === 'player') continue;
        const sp = Math.hypot(pr.vx, pr.vy) || 1, d = V.dist(pr.x, pr.y, p.x, p.y);
        if (d / sp <= W && ((p.x - pr.x) * pr.vx + (p.y - pr.y) * pr.vy) > 0) inp.parry = true;
      }
      // KNEEL: refuse the wave as it reaches you
      const w = s.king && s.king.wave;
      if (w && !w.done) { const gap = V.dist(p.x, p.y, w.x, w.y) - p.r - w.r; if (gap >= -4 && gap / PZ.Bosses.KING.wave.speed <= W) inp.parry = true; }

    }
    const l = Math.hypot(mx, my) || 1;
    if (moving) { inp.mx = mx / l; inp.my = my / l; }
    else if (p.body !== 'spirit') inp.wait = true;
    else { inp.mx = Math.cos(s.realT * 3); inp.my = Math.sin(s.realT * 3); }
    // pinned against a wall: let time pass (like holding Space) and slide along it
    if (Math.hypot(p.vx, p.vy) < p.speed * 0.15 && moving) {
      inp.wait = true;
      const t = inp.mx; inp.mx = -inp.my * 0.7 + inp.mx * 0.3; inp.my = t * 0.7 + inp.my * 0.3;
    }
    // a person stops to read the field: every couple of seconds, half a second of frozen time (unless dodging)
    // ...but not when the Still is reaching for it, flickering in, or close: a person would move
    const st = s.boss && s.act === 2 && s.bossUnits && s.bossUnits[1];
    // the Still moves while you look away: once it has been out of view (and near) for a reaction time, a
    // glance back at it, for a moment (no swinging at the Waking while you look)
    if (st && st.alive && !(st.wakeIn > 0)) {
      const da = Math.abs(V.angDiff(Math.atan2(inp.ay - p.y, inp.ax - p.x), Math.atan2(st.y - p.y, st.x - p.x)));
      look.unseen = da > PZ.Bosses.WATCH.half && V.dist(st.x, st.y, p.x, p.y) < LOOKDIST ? look.unseen + STEP : 0;
      if (look.unseen > REACT) look.hold = 0.35;
      if (look.hold > 0) { look.hold -= STEP; inp.ax = st.x; inp.ay = st.y; inp.attack = false; }
    }
    const stillDanger = st && st.alive && (st.grabT > 0 || st.blink || V.dist(st.x, st.y, p.x, p.y) < 150);
    if (process.env.BOTSTILL && !dodging && !s.startPhase && !stillDanger) {
      pause.next -= STEP;
      if (pause.next <= 0 && pause.left <= 0) { pause.left = parseFloat(process.env.BOTSTILLLEN || '0.5'); pause.next = 2.2; }
      if (pause.left > 0) { pause.left -= STEP; inp.mx = 0; inp.my = 0; inp.wait = false; inp.attack = false; inp.parry = false; }
    }
    return inp;
  };
}

// ------------------------------------------------------------------ invariants
function checkInvariants(s, errors) {
  for (const e of s.entities) {
    if (!e.alive) continue;
    if (!isFinite(e.x) || !isFinite(e.y)) { errors.push('NaN position ' + e.body); continue; }
    if (e.x < -5 || e.y < -5 || e.x > s.arena.W + 5 || e.y > s.arena.H + 5) errors.push('out of bounds ' + e.body + ' ' + e.x.toFixed(0) + ',' + e.y.toFixed(0));
    if (!PZ.Physics.passesPillars(e)) {
      for (const ob of s.arena.obstacles) {
        if (ob.border) continue;
        if (V.pointInObstacle(ob, e.x, e.y, -3)) { errors.push('inside pillar ' + e.body); break; }
      }
    }
  }
}

// ------------------------------------------------------------------ run
// GRANT: perk ids granted at the start of every run (env PERKS=a,b or BUILD=<tag>)
const GRANT = (process.env.PERKS ? process.env.PERKS.split(',') : []).concat(
  process.env.BUILD ? PZ.PERKS.filter((p) => p.tag === process.env.BUILD).map((p) => p.id) : []);
const EVC = {}; // event counters (do chain effects actually fire?)
const STILLC = {}; // STILLSTAT=1: the Still's grabs (by outcome and how it got close), damage to each twin by source, which falls first
const DEEDC = {}; // runs in which each deed was completed (catches unreachable deeds)
const DEEDH = {}; // DEEDHIST=1: best progress reached per run, per deed
const REV = { met: 0, slain: 0, gift: 0 };
const DOORC = {}; // doors taken
const HST = {};
const NST = {};
let maxCombo = 0;
function playRun(seed, tier, opts) {
  opts = opts || {};
  // REVENANT=1: every run meets a fixed revenant (spawn, kill reward and draft gift coverage)
  const revenant = process.env.REVENANT ? { name: 'Testa', body: 'brute', elite: 'armored', floor: 3, perks: ['bloom', 'swift', 'quick'], runNo: 1, tier } : null;
  const run = PZ.Run.newRun(seed, tier, { nature: opts.nature || process.env.NATURE, revenant });
  for (const id of (opts.grant || GRANT)) if (PZ.PERK_BY_ID[id] && run.perks.indexOf(id) < 0 && run.relics.indexOf(id) < 0) PZ.Run.takePerk(run, id);
  const rng = new PZ.RNG(PZ.hashString(seed + '|bot'));
  // between-floor decisions: smart by default, BOTPICK=random for coin flips. DOORPREF=<type>: always take it.
  const pol = process.env.BOTPICK === 'random' ? POLICY.randomPolicy(rng) : POLICY.smart;
  const takeDraft = (kind) => {
    const d = PZ.Run.makeDraft(run, kind);
    if (!d.length) return;
    const id = pol.draft(run, d, kind);
    if (id) PZ.Run.takePerk(run, id); else run.essence += run.bal.skipDraftEssence;
  };
  // STARTFLOOR=N: draft a build for floors 1..N-1 (relics on boss floors), then begin at floor N in a fresh host
  // STARTDRAFTS=k: k drafts per regular floor instead of 1 (a build stronger than it should be by then)
  if (process.env.STARTFLOOR) {
    const N = parseInt(process.env.STARTFLOOR, 10), K = parseInt(process.env.STARTDRAFTS || '1', 10);
    for (let fl = 1; fl < N; fl++) {
      run.floor = fl;
      if (PZ.Run.isBossFloor(fl)) takeDraft('relic'); else for (let k = 0; k < K; k++) takeDraft('draft');
      run.chain.push(rng.pick(PZ.ROSTER));
    }
    run.floor = N;
    const body = rng.pick(['brute', 'hound', 'archer', 'leech', 'lancer', 'warden']);
    run.carry = { body, hp: PZ.BODIES[body].hp, maxHp: PZ.BODIES[body].hp, elite: null, rot: 0 };
  }
  const errors = [];
  const log = { floors: [], hash: 0 };
  let guard = 0;
  while (!run.outcome && guard++ < 40) {
    // what a build looks like when it walks into each act (perks, relics)
    if ((run.floor === 5 || run.floor === 9) && !log['in' + run.floor]) { log['in' + run.floor] = 1; const B = BUILDIN[run.floor] || (BUILDIN[run.floor] = { n: 0, perks: 0, relics: 0, res: 0 }); B.n++; B.perks += run.perks.length; B.relics += run.relics.length; B.res += Object.keys(PZ.buildMods(run.perks, run.relics, run.curses, run.nature).resonant).length; }
    const type = PZ.Run.isBossFloor(run.floor) ? 'boss' : run.nextType;
    if (type === 'shrine') {
      pol.shrine(run, PZ.Run.makeShrine(run));
      PZ.Run.finishRestRoom(run);
    } else if (type === 'pact') {
      const o = pol.pact(run, PZ.Run.makePact(run));
      if (o) PZ.Run.takePact(run, o); else PZ.Run.refusePact(run);
      PZ.Run.finishRestRoom(run);
    } else {
      const s = PZ.Run.beginFloor(run);
      const bot = makeBot(s);
      let steps = 0;
      while (!s.outcome) {
        PZ.Game.step(s, bot(), STEP);
        PZ.Meta.observe(run, s, s.events);
        let hazard = false;
        for (const ev of s.events) { if (ev.type === 'spikes' || ev.type === 'crackburst') hazard = true; else if (ev.type === 'slam' && ev.id === s.player.id && !hazard) hazard = 'slam'; else if (ev.type === 'rot' && !hazard) hazard = 'rot'; }
        if (process.env.STILLSTAT && s.boss && s.act === 2) for (const ev of s.events) {
          if (ev.type === 'hit' && !ev.player) {
            const u = s.bossUnits.find((b) => b.id === ev.id);
            if (u) { const k = u.body + (ev.ff ? '<-enemy' : ev.byPlayer ? '<-you' : '<-other'); STILLC[k] = (STILLC[k] || 0) + ev.amount; }
          }
          if (!s.twinFirst && (!s.bossUnits[0].alive || !s.bossUnits[1].alive)) { s.twinFirst = true; const k = 'first down: ' + (!s.bossUnits[0].alive ? 'waking' : 'still'); STILLC[k] = (STILLC[k] || 0) + 1; }
          if (ev.type !== 'grab') continue;
          const st = s.bossUnits[1], k = (ev.torn ? 'torn' : 'miss') + (st.unseen ? '-unseen' : '-seen') + (s.timeScale < 0.3 ? '-still' : '-moving');
          STILLC[k] = (STILLC[k] || 0) + 1;
        }
        for (const ev of s.events) {
          if (ev.type === 'eject') {
            let nd = 1e9; for (const h of s.husks) nd = Math.min(nd, V.dist(h.x, h.y, ev.x, ev.y));
            EJ.n++; EJ.nearSum += Math.min(nd, 1500); if (nd > 1400) EJ.none++;
            EJ.pending = s.t;
          } else if (ev.type === 'possess' && EJ.pending !== null && !ev.enemy) { EJ.recSum += s.t - EJ.pending; EJ.rec++; EJ.pending = null; }
          else if (ev.type === 'spiritdeath') { EJ.deaths++; EJ.pending = null; }
          else if (ev.type === 'hit' && ev.player) EJ.hitsTaken++;
          else if (ev.type === 'rot') EJ.rot++;
          if (ev.type === 'deflect' || ev.type === 'parry') EVC[ev.type] = (EVC[ev.type] || 0) + 1;
          // KINGSTAT=1: when each form of the Bone King begins, how he falls, and how the fight goes
          if (s.king) {
            if (ev.type === 'bossphase') HST['p' + ev.phase] = (HST['p' + ev.phase] || []).concat(s.t);
            if (ev.type === 'kingdeath') HST.end = (HST.end || []).concat(s.t);
            if (['guardbreak', 'poise', 'kneel', 'refuse', 'pillarbreak', 'beastdazed', 'crowned', 'crownrise', 'decree', 'kneelwave'].indexOf(ev.type) >= 0) HST[ev.type] = (HST[ev.type] || 0) + 1;
            if (ev.type === 'clang' && ev.ward) HST.ward = (HST.ward || 0) + 1;
            if (ev.type === 'possess' && s.player.royal) HST.royal = (HST.royal || 0) + 1;
            if (ev.type === 'hit' && ev.player) {
              HST.hits = (HST.hits || 0) + 1;
              // what hurt you, in which form (a bolt counts as its owner's current pattern; no source: a decree or crack)
              const hb = PZ.Game.entityById(s, ev.id, false) || s.player, src = hb.lastHitBy, f = 'f' + (s.king.crawl ? 4 : s.king.form);
              const key = !src ? (hazard === true ? 'decree/crack' : hazard || 'other') : src.bossUnit ? 'king:' + (src.pattern || '?') : src.royal ? 'royal' : src.levy ? 'levy' : src.body;
              const D = HST.dmg || (HST.dmg = {}), Df = D[f] || (D[f] = {});
              Df[key] = (Df[key] || 0) + ev.amount;
            }
          }
          if (ev.type === 'multikill' || ev.type === 'leap' || ev.type === 'reflect' || ev.type === 'echo' || ev.type === 'mark' || ev.type === 'reaper' || ev.type === 'knell' || (ev.type === 'blast' && ev.player)) EVC[ev.type] = (EVC[ev.type] || 0) + 1;
          if (ev.type === 'multikill' && ev.n > maxCombo) maxCombo = ev.n;
        }
        s.events.length = 0;
        steps++;
        if (steps % 30 === 0) checkInvariants(s, errors);
        if (s.t > FLOOR_LIMIT || steps > FLOOR_LIMIT * 120 * 3) {
          if (process.env.DEBUG) {
            const p = s.player, inp = bot();
            const kh = s.king && s.bossUnits[0]; if (kh) console.log('KING', 't', s.t, 'realT', s.realT, 'hitStop', s.hitStop, 'slowmo', s.slowmoT, 'kneelT', s.kneelT, 'phaseT', s.phaseT, 'graceT', s.graceT, 'form', s.king.form, 'hp', kh.hp, '/', kh.maxHp, 'crawl', s.king.crawl, 'revived', s.king.revived, 'lastStand', kh.lastStand, 'hpFloor', kh.hpFloor, 'state', kh.state, kh.pattern, 'stun', kh.stunT, 'x', kh.x | 0, kh.y | 0, 'crown', JSON.stringify(s.king.crown));
            console.log('TIMEOUT', seed, 'floor', run.floor, type, p.body, p.x.toFixed(0), p.y.toFixed(0), 'v', p.vx.toFixed(1), p.vy.toFixed(1), 'ts', s.timeScale.toFixed(3), 'state', p.state, 'inp', JSON.stringify(inp), 'husks', s.husks.length, 'portal', s.portalOpen, 'husk', JSON.stringify(s.husks.map(h=>[h.body,h.x|0,h.y|0,h.t.toFixed(2),h.marked,h.infinite])), 'possT', s.possessT, 'enemies', s.entities.filter((e) => e.alive && e.team === 'enemy').map((e) => e.body + (e.asleep ? 'z' : '') + (e.keyholder ? 'K' : '')).join(','));
          }
          s.outcome = 'dead'; s.deathCause = 'TIMEOUT'; break;
        }
      }
      for (const e of s.entities) if (e.alive) log.hash = (log.hash * 31 + Math.round(e.x * 10) + Math.round(e.y * 10)) | 0;
      log.floors.push({ floor: run.floor, type, t: s.t, outcome: s.outcome });
      const fs_ = FS[run.floor] || (FS[run.floor] = { n: 0, t: 0, ej: 0, dmg: 0, enemies: 0, kills: 0, toll: 0 });
      fs_.n++; fs_.t += s.t; fs_.ej += s.stats.ejections; fs_.dmg += s.stats.damageTaken; fs_.kills += s.stats.kills; fs_.toll += s.dreadTolled ? 1 : 0;
      if (s.outcome === 'dead') run.autopsy = PZ.Autopsy.snapshot(s);
      // NECROSTAT=1: where the Necromancer's fights end (the phase you died, timed out or won in, and when)
      if (s.necro && process.env.NECROSTAT) {
        const k = (s.deathCause === 'TIMEOUT' ? 'timeout' : s.outcome === 'dead' ? 'died' : 'won') + ' in ' + Math.floor(s.necro.phase);
        NST[k] = (NST[k] || 0) + 1; NST.t = (NST.t || []).concat(s.t);
        if (s.deathCause === 'TIMEOUT') console.log('NECRO TIMEOUT phase', s.necro.phase, 'carriers', PZ.Necro.carriersAlive(s.necro), 'champ', s.necro.champ && s.necro.champ.body, s.necro.champ && s.necro.champ.hp, 'necro hp', s.necro.unit.hp, 'player', s.player.body, s.player.x | 0, s.player.y | 0, 'necro at', s.necro.unit.x | 0, s.necro.unit.y | 0);
      }
      const r = PZ.Run.endFloor(run, s);
      if (r === 'dead' || r === 'victory') break;
      if (r === 'ossuary') PZ.Run.ossuaryClaim(run, pol.ossuary(run));
      if (r === 'draft' || r === 'draft-rare' || r === 'relic') takeDraft(r);
    }
    const doors = PZ.Run.makeDoors(run);
    const pref = process.env.DOORPREF;
    const door = pref && doors.indexOf(pref) >= 0 ? pref : pol.door(run, doors);
    DOORC[door] = (DOORC[door] || 0) + 1;
    PZ.Run.chooseDoor(run, door);
  }
  for (const id in run.deeds.done) DEEDC[id] = (DEEDC[id] || 0) + 1;
  if (run.revenant) { REV.met += run.revenant.pending ? 0 : 1; REV.slain += run.revenant.slain ? 1 : 0; REV.gift += run.revenant.gift && run.revenant.gift !== 'none' && run.perks.indexOf(run.revenant.gift) >= 0 ? 1 : 0; }
  if (process.env.DEEDHIST) for (const id in run.deeds.prog) { const h = DEEDH[id] || (DEEDH[id] = {}); const v = run.deeds.prog[id]; h[v] = (h[v] || 0) + 1; }
  // the death screen's text must build for every outcome
  const misses = PZ.Autopsy.nearMisses(run, run.autopsy, { best: 6, score: 1 }, []);
  log.autopsy = PZ.Autopsy.epitaph(run, run.autopsy) + (misses.length ? '  | ' + misses.join(' | ') : '');
  log.morgue = PZ.Autopsy.morgue(run);
  if (!log.autopsy || /undefined|NaN/.test(log.autopsy + log.morgue)) errors.push('autopsy text: ' + log.autopsy + ' / ' + log.morgue);
  return { run, errors, log };
}

const FS = {};
const BUILDIN = {};
const ACTS = { 1: { reach: 0, clear: 0 }, 2: { reach: 0, clear: 0 }, 3: { reach: 0, clear: 0 } };
const EJ = { n: 0, nearSum: 0, none: 0, pending: null, recSum: 0, rec: 0, deaths: 0, hitsTaken: 0, rot: 0 };
// determinism check
{
  const a = playRun('determinism-check', 0);
  const b = playRun('determinism-check', 0);
  const same = a.log.hash === b.log.hash && a.run.floor === b.run.floor && a.run.stats.kills === b.run.stats.kills;
  console.log('determinism:', same ? 'OK' : 'MISMATCH', a.log.hash, b.log.hash);
  if (!same) process.exitCode = 1;
}

// PERKTEST=K: for every perk, K runs with it granted from the start vs K baseline runs
if (process.env.PERKTEST) {
  const K = parseInt(process.env.PERKTEST, 10);
  const measure = (grant) => {
    let floors = 0, wins = 0;
    for (let i = 0; i < K; i++) {
      try { const r = playRun('perk-' + i, TIER, { grant }).run; floors += r.outcome === 'victory' ? 13 : r.deathFloor; if (r.outcome === 'victory') wins++; }
      catch (err) { console.log('CRASH', grant.join(','), err.stack.split('\n').slice(0, 3).join(' | ')); process.exitCode = 1; }
    }
    return { floor: floors / K, win: (100 * wins) / K };
  };
  const base = measure([]);
  console.log(`baseline: floor ${base.floor.toFixed(2)}  win ${base.win.toFixed(0)}%`);
  const rows = [];
  // PERKTEST_IDS=a,b limits the list (e.g. parry perks with BOTPARRY=1)
  const only = process.env.PERKTEST_IDS ? process.env.PERKTEST_IDS.split(',') : null;
  for (const p of PZ.PERKS.concat(PZ.RELICS, PZ.CURSES)) { if (only && only.indexOf(p.id) < 0) continue; const m = measure([p.id]); rows.push([p.id, p.tag, m.floor - base.floor, m.win]); }
  if (!only) for (const t in PZ.RESONANCE) { const ids = PZ.PERKS.filter((p) => p.tag === t).map((p) => p.id); const m = measure(ids); rows.push(['ALL ' + t, 'build', m.floor - base.floor, m.win]); }
  rows.sort((a, b) => b[2] - a[2]);
  for (const r of rows) console.log(`  ${r[0].padEnd(16)} ${r[1].padEnd(10)} ${(r[2] >= 0 ? '+' : '') + r[2].toFixed(2)} floors   win ${r[3].toFixed(0)}%`);
  process.exit();
}

const t0 = Date.now();
const deaths = {}, causes = {}, byType = {};
const autopsySamples = [];
let wins = 0, possessions = 0, ejections = 0, essence = 0, errCount = 0, timeouts = 0, floorTime = 0, floorsPlayed = 0;
const errSamples = new Set();
for (let i = 0; i < RUNS; i++) {
  let res;
  try { res = playRun('sim-' + (process.env.SEEDBASE ? process.env.SEEDBASE + '-' : '') + i, TIER); } // SEEDBASE: a different seed set
  catch (err) { errCount++; errSamples.add('CRASH ' + err.stack.split('\n').slice(0, 3).join(' | ')); continue; }
  const { run, errors, log } = res;
  for (const e of errors) { errCount++; errSamples.add(e); }
  // per act: runs that entered it, and runs that beat its boss (acts skipped by STARTFLOOR don't count)
  for (let a = 1; a <= 3; a++) {
    if (4 * a < parseInt(process.env.STARTFLOOR || '1', 10)) continue;
    if (run.outcome === 'victory' || run.deathFloor >= 4 * a - 3) { ACTS[a].reach++; if (run.outcome === 'victory' || run.deathFloor > 4 * a) ACTS[a].clear++; }
  }
  if (run.outcome === 'victory') wins++;
  else {
    deaths[run.deathFloor] = (deaths[run.deathFloor] || 0) + 1;
    causes[run.deathCause] = (causes[run.deathCause] || 0) + 1;
    if (run.deathCause === 'TIMEOUT') timeouts++;
  }
  possessions += run.stats.possessions; ejections += run.stats.ejections; essence += run.stats.essence;
  for (const f of log.floors) { floorTime += f.t; floorsPlayed++; byType[f.type] = (byType[f.type] || 0) + 1; }
  if (i < 6) autopsySamples.push(log.autopsy, '    ' + log.morgue);
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\n${RUNS} runs at Grave ${TIER}${process.env.NATURE ? ' as ' + process.env.NATURE : ''} in ${secs}s`);
console.log('wins:', wins, `(${(100 * wins / RUNS).toFixed(1)}%)`, ' timeouts:', timeouts);
console.log('per act (cleared / entered):', [1, 2, 3].filter((a) => ACTS[a].reach).map((a) => `act ${a} ${ACTS[a].clear}/${ACTS[a].reach} (${(100 * ACTS[a].clear / ACTS[a].reach).toFixed(1)}%)`).join('  '));
for (const f in BUILDIN) { const B = BUILDIN[f]; console.log(`  build entering floor ${f}: ${(B.perks / B.n).toFixed(1)} perks, ${(B.relics / B.n).toFixed(1)} relics, ${(B.res / B.n).toFixed(2)} resonances (${B.n} runs)`); }
console.log('ACTS ' + JSON.stringify({ ACTS, BUILDIN, wins, runs: RUNS }));
console.log('death floor histogram:');
for (let f = 1; f <= 12; f++) if (deaths[f]) console.log(`  floor ${String(f).padStart(2)}: ${'#'.repeat(Math.ceil(deaths[f] * 60 / RUNS))} ${deaths[f]}`);
const avgFloor = Object.entries(deaths).reduce((a, [f, n]) => a + f * n, 0) / Math.max(1, RUNS - wins);
console.log('avg death floor:', avgFloor.toFixed(2));
console.log('causes:', Object.entries(causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  '));
console.log('per run: possessions', (possessions / RUNS).toFixed(1), ' ejections', (ejections / RUNS).toFixed(1), ' essence', (essence / RUNS).toFixed(1));
console.log('avg floor world-time:', (floorTime / Math.max(1, floorsPlayed)).toFixed(1) + 's', ' rooms:', JSON.stringify(byType));
console.log(`ejections: ${EJ.n}  avg nearest husk ${(EJ.nearSum / Math.max(1, EJ.n)).toFixed(0)}  none-nearby ${EJ.none}  recovered ${EJ.rec} (avg ${(EJ.recSum / Math.max(1, EJ.rec)).toFixed(2)}s)  spirit deaths ${EJ.deaths}  hits taken ${EJ.hitsTaken}  rot ticks ${EJ.rot}`);
console.log('per floor: n  time  ejections  dmg  kills  tolled%');
for (let f = 1; f <= 12; f++) { const x = FS[f]; if (!x) continue; console.log(`  ${String(f).padStart(2)}: ${String(x.n).padStart(3)}  ${(x.t / x.n).toFixed(1).padStart(5)}s  ${(x.ej / x.n).toFixed(2)}  ${(x.dmg / x.n).toFixed(1)}  ${(x.kills / x.n).toFixed(1)}  ${(100 * x.toll / x.n).toFixed(0)}%`); }
console.log('chain events:', JSON.stringify(EVC), ' best multi-kill:', maxCombo);
console.log('doors taken:', Object.entries(DOORC).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join('  '), ' policy:', process.env.BOTPICK === 'random' ? 'random' : 'smart');
console.log('deeds (runs completing):', PZ.DEEDS.map((d) => `${d.id}:${DEEDC[d.id] || 0}`).join('  '));
if (process.env.NECROSTAT) console.log('necro:', JSON.stringify(Object.assign({}, NST, { t: undefined })), ' avg fight', (NST.t || []).reduce((a, b) => a + b, 0) / Math.max(1, (NST.t || []).length));
if (process.env.KINGSTAT) {
  const avg = (a) => (a && a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) + 's (' + a.length + ')' : '-');
  console.log('king: risen at', avg(HST.p2), ' unthroned at', avg(HST.p3), ' crawls at', avg(HST.p4), ' falls at', avg(HST.end));
  console.log('  royal possessions', HST.royal || 0, ' ward clangs', HST.ward || 0, ' decrees', HST.decree || 0, ' KNEEL waves', HST.kneelwave || 0, ' knelt', HST.kneel || 0, ' refused', HST.refuse || 0);
  for (const f in HST.dmg || {}) console.log('  damage taken in ' + f + ':', Object.entries(HST.dmg[f]).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join('  '));
  console.log('  guard breaks', HST.guardbreak || 0, ' poise cracks', HST.poise || 0, ' pillars broken', HST.pillarbreak || 0, ' wall dazes', HST.beastdazed || 0, ' crown taken', HST.crowned || 0, ' crowned again', HST.crownrise || 0, ' hits taken', HST.hits || 0);
}
if (process.env.STILLSTAT) console.log('still grabs:', JSON.stringify(STILLC), ' ejections on the twins floor:', FS[8] ? (FS[8].ej / FS[8].n).toFixed(2) : '-');
if (process.env.REVENANT) console.log('revenant: met', REV.met, ' slain', REV.slain, ' gift taken', REV.gift);
if (process.env.DEEDHIST) for (const id in DEEDH) console.log('  ' + id.padEnd(10), JSON.stringify(DEEDH[id]));
console.log('autopsy samples:');
for (const a of autopsySamples) console.log('  ', a);
console.log('invariant errors:', errCount);
for (const e of [...errSamples].slice(0, 8)) console.log('  ', e);
if (errCount) process.exitCode = 1;
