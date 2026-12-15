// The sim's bot: steering, fighting, dodging and husk choice, from the floor state alone. Shared by test/sim.js
// (headless) and tools/watch.html (the same bot, drawn). Its knobs come from process.env (see sim.js).
const PZ = globalThis.PZ;
const V = PZ.V;
const STEP = PZ.BALANCE_BASE.step;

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
    case 'hook': {
      const ex = e.x + Math.cos(e.adir) * (a.range + 20), ey = e.y + Math.sin(e.adir) * (a.range + 20);
      if (V.circleInCapsule(p.x, p.y, margin, e.x, e.y, ex, ey, a.projR)) return { x: e.x, y: e.y, ang: e.adir }; break;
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
  if (KN.reach && !h.infinite && !h.marked && !h.kept && d / v > h.t * 0.9) return Infinity;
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
      if (!e.alive || e.under || e.team !== 'enemy') continue;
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
        const reach = a.kind === 'arc' ? a.R * 0.9 + fightT.r : a.kind === 'dash' ? a.dist * 0.9 : a.kind === 'shot' ? Math.min(500, (a.range || 700) * 0.8) : a.kind === 'hook' ? a.range * 0.9 : a.kind === 'detonate' ? (p.hp <= 1 ? a.R * 0.6 : 0) : a.kind === 'summon' ? 600 : 0;
        if (d < reach) inp.attack = true;
        // ranged bodies keep distance
        if ((a.kind === 'shot' || a.kind === 'summon') && d < 220 && !s.portalOpen) { gx = p.x - (fightT.x - p.x); gy = p.y - (fightT.y - p.y); }
      }
      // swap to a fresh husk if hurt
      if (p.hp <= KN.swapAt && s.swapCd <= 0 && !s.mods.noSwap) for (const h of s.husks) if (V.dist(h.x, h.y, p.x, p.y) < 160) { gx = h.x; gy = h.y; inp.possess = true; }
      // Carrion: while the swap recharges, eat a husk close by (it heals, and brings the next swap sooner)
      if (s.mods.carrion && (s.swapCd > 0 || s.mods.noSwap) && !inp.possess) {
        let eat = null, ed = 120;
        for (const h of s.husks) { const d = V.dist(h.x, h.y, p.x, p.y); if (!h.start && d < ed) { ed = d; eat = h; } }
        if (eat) { gx = eat.x; gy = eat.y; if (ed < eat.r + p.r + 6) inp.possess = true; }
      }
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
    // the Necromancer's arts: out of a closing ring, out of the lantern's fan, away from his snatching soul
    const NN = s.necro, nu = NN && NN.unit;
    if (nu && nu.alive) {
      let ex = 0, ey = 0;
      for (const h of NN.hands) {
        const d = V.dist(p.x, p.y, h.x, h.y);
        if (d >= h.r + p.r + 10) continue;
        if (d > 2) { ex += (p.x - h.x) / d; ey += (p.y - h.y) / d; } else { ex += -(nu.y - p.y); ey += nu.x - p.x; } // (dead centre: sideways)
      }
      const fan = NN.beam ? [NN.beam.a, NN.beam.a0 + NN.beam.dir * PZ.Necro.NECRO.sweep.arc, NN.beam.dir] : NN.cast && NN.cast.kind === 'sweep' ? [NN.cast.a0, NN.cast.a0 + NN.cast.dir * PZ.Necro.NECRO.sweep.arc, NN.cast.dir] : null;
      if (fan) {
        const d = V.dist(p.x, p.y, nu.x, nu.y), ap = Math.atan2(p.y - nu.y, p.x - nu.x);
        const rel = V.angDiff(fan[0], ap) * fan[2], span = Math.abs(fan[1] - fan[0]);
        if (d < PZ.Necro.NECRO.sweep.reach + p.r + 30 && rel > -0.3 && rel < span + 0.3 && !V.segmentBlocked(s.arena.obstacles, nu.x, nu.y, p.x, p.y, 0)) { ex += (p.x - nu.x) / (d || 1) * 2; ey += (p.y - nu.y) / (d || 1) * 2; }
      }
      for (const pr of s.projs) {
        if (!pr.alive || !pr.snatch || p.body === 'spirit') continue;
        const d = V.dist(p.x, p.y, pr.x, pr.y);
        if (d < 220) { ex += (p.x - pr.x) / (d || 1) * 1.5; ey += (p.y - pr.y) / (d || 1) * 1.5; }
      }
      if (ex || ey) { mx = ex; my = ey; moving = true; dodging = true; inp.attack = false; }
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
    // up close the Still reaches whether you watch it or not: once its reach has been seen, step out of it
    if (st && st.alive && st.grabT >= REACT && V.dist(st.x, st.y, p.x, p.y) - p.r - st.r < PZ.Bosses.GRAB.reach + 30) {
      const d = V.dist(st.x, st.y, p.x, p.y) || 1;
      inp.mx = (p.x - st.x) / d; inp.my = (p.y - st.y) / d; inp.wait = false; inp.attack = false;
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

module.exports = { makeBot, telegraphThreat, huskHp, KN };
