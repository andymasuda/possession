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

// BOT=legacy: the bot as it was before the personas (one threat at a time, never parries unless BOTPARRY=1)
function makeLegacyBot(s) {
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
        const reach = a.kind === 'arc' ? a.R * 0.9 + fightT.r : a.kind === 'dash' ? a.dist * 0.9 : a.kind === 'shot' ? Math.min(500, (a.range || 700) * 0.8) : a.kind === 'hook' ? a.range * 0.9 : a.kind === 'detonate' ? (p.hp <= 1 ? a.R * 0.6 : 0) : a.kind === 'summon' ? 600 : a.kind === 'lob' ? a.range * 0.95 : 0;
        if (d < reach) inp.attack = true;
        // ranged bodies keep distance
        if ((a.kind === 'shot' || a.kind === 'summon' || a.kind === 'lob') && d < 220 && !s.portalOpen) { gx = p.x - (fightT.x - p.x); gy = p.y - (fightT.y - p.y); }
      }
      // swap to a fresh husk if hurt
      if (p.hp <= KN.swapAt && s.swapCd <= 0 && !s.mods.noSwap) for (const h of s.husks) if (V.dist(h.x, h.y, p.x, p.y) < 160 && !(h.own && h.own.hp <= p.hp)) { gx = h.x; gy = h.y; inp.possess = true; }
      // Carrion: while the swap recharges, eat a husk close by (it heals, and brings the next swap sooner)
      if (s.mods.carrion && (s.swapCd > 0 || s.mods.noSwap) && !inp.possess) {
        let eat = null, ed = 120;
        for (const h of s.husks) { const d = V.dist(h.x, h.y, p.x, p.y); if (!h.start && !h.mine && d < ed) { ed = d; eat = h; } }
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

// ------------------------------------------------------------------ the persona bot (the default)
// It plays the way a person does: it reads every danger on the floor at once and picks the step (one of 8
// directions, or none) that leaves it clear of them; it keeps swinging while that is safe; against a boss it goes
// in while the boss is recovering and is out of reach again before the next blow; it parries only as its persona
// does. It has a person's limits: a reaction time, 8 directions, parries that are sometimes mistimed.
//   BOT=novice|regular|expert|legacy   (regular is the reference: the player who parries as a last resort)
//   PARRYWHEN=never|last|always   PARRYSKILL=0..1 (the chance a parry is timed right, at the standard window)
//   REACT, BOTSTILL, BOTSTILLLEN override the persona's own. NOHITRUN=1: no hit-and-run against bosses.
const PERSONAS = {
  novice: { REACT: 0.4, PARRYWHEN: 'never', PARRYSKILL: 0, BOTSTILL: 1, BOTSTILLLEN: 0.8 },
  regular: { REACT: 0.22, PARRYWHEN: 'last', PARRYSKILL: 0.35, BOTSTILL: 1, BOTSTILLLEN: 0.5 },
  expert: { REACT: 0.16, PARRYWHEN: 'always', PARRYSKILL: 0.85, BOTSTILL: 1, BOTSTILLLEN: 0.25 },
};
const BOTNAME = process.env.BOT || 'regular';
const PERSONA = PERSONAS[BOTNAME] || PERSONAS.regular;
const cfg = (k) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : PERSONA[k]);
const P_REACT = parseFloat(cfg('REACT')), P_WHEN = String(cfg('PARRYWHEN')), P_SKILL = parseFloat(cfg('PARRYSKILL'));
const P_STILL = !!+cfg('BOTSTILL'), P_STILLLEN = parseFloat(cfg('BOTSTILLLEN'));
// how much this bot parries, 0..1 (test/policy.js values the parry perks by it)
const PARRYUSE = BOTNAME === 'legacy' ? (process.env.BOTPARRY ? 1 : 0) : P_WHEN === 'never' ? 0 : P_WHEN === 'always' ? P_SKILL : P_SKILL * 0.5;
globalThis.PZ_BOT = { name: BOTNAME, parryUse: PARRYUSE };

const DIRS = [];
for (let i = 0; i < 8; i++) DIRS.push([Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
const LOCKF = { arc: 0.65, dash: 0.7, shot: 0.75, hook: 0.75 }; // (ai.js LOCK: the share of a wind-up in which the aim still follows you)

// Every danger on the floor that the bot has had time to notice. Each: hit(pos) (pos(t) gives where the bot would
// be t seconds from now), t0 (seconds to its impact), dmg, and what a parry needs (src, key).
function readThreats(s, p, seen) {
  const out = [], pad = p.r + 8, N = s.necro, K = s.king;
  const at = (t, inside) => (pos) => { const q = pos(t); return inside(q[0], q[1]); };
  const span = (t0, t1, inside) => (pos) => { for (let i = 0; i <= 2; i++) { const q = pos(t0 + (t1 - t0) * i / 2); if (inside(q[0], q[1])) return true; } return false; };
  for (const e of s.entities) {
    if (!e.alive || e.isPlayer || e.under || !e.atk || (e.state !== 'windup' && e.state !== 'strike')) continue;
    if (e.team !== 'enemy' && e.team !== 'ally') continue; // (an ally's attack can hit you too)
    const a = e.atk, W = a.windup * (e.wmul || 1);
    if (e.state === 'windup' && e.st < Math.min(P_REACT, W * 0.8)) continue;
    const wind = e.state === 'windup', t0 = wind ? W - e.st : 0, t1 = t0 + (wind ? a.strike : Math.max(0, a.strike - e.st));
    const lockF = a.lock !== undefined ? a.lock : LOCKF[a.kind] || 0;
    const follows = wind && !e.locked && e.st < lockF * W && e.team === 'enemy' && !PZ.AI.turned(s, e); // its aim still turns with you
    const ca = Math.cos(e.adir), sa = Math.sin(e.adir), key = e.id + ':' + Math.round((s.t - e.st) * 20);
    const th = { t0, dmg: a.dmg || 1, src: e, key, melee: a.kind === 'arc' || a.kind === 'dash', hit: null };
    switch (a.kind) {
      case 'arc': {
        if (!wind) break; // (an arc lands as its strike begins: it is over)
        const L = (a.lunge || 0) * 0.5, ox = e.x + ca * L, oy = e.y + sa * L;
        th.hit = follows ? at(t0, (x, y) => V.dist(x, y, e.x, e.y) < a.R + L + pad) : at(t0, (x, y) => V.circleInArc(x, y, pad, ox, oy, a.R + 4, e.adir, a.half));
        break;
      }
      case 'dash': {
        const left = wind ? a.dist : (e.dashV || a.dist / a.strike) * Math.max(0, a.strike - e.st);
        const x1 = e.x + ca * left, y1 = e.y + sa * left, w = e.r + (a.width || 0) * 0.3;
        th.hit = span(t0, t1, (x, y) => V.circleInCapsule(x, y, pad, e.x, e.y, x1, y1, w));
        if (e.champion && e.pounces === 0 && (e.pattern === 'pounce' || e.pattern === 'pounce2')) { // the steed's last pounce bursts where it lands
          out.push({ t0: t1, dmg: 2, src: e, key: key + 'b', hit: at(t1, (x, y) => V.dist(x, y, x1, y1) < 120 + pad) });
        }
        if (e.body === 'waking' && e.pattern === 'charge') { // the Reaper's charge ends in a full turn of the scythe if you are near
          const tr = t1 + Math.max(s.bal.reapMinWindup, 0.55 * s.bal.reaperWindupMul * (e.enraged ? 0.75 : 1));
          out.push({ t0: tr, dmg: 2, src: e, key: key + 'r', hit: at(tr, (x, y) => V.dist(x, y, x1, y1) < 150 + pad) });
        }
        break;
      }
      case 'shot': case 'hook': {
        if (!wind) break; // (loosed: its bolts are read below)
        const n = a.kind === 'shot' ? a.count || 1 : 1, L = a.kind === 'hook' ? a.range + 20 : a.count > 1 ? a.range : 800, r = (a.projR || 6) + 2;
        const lanes = [];
        for (let i = 0; i < n; i++) { const an = e.adir + (i - (n - 1) / 2) * (a.spread || 0.17); lanes.push([e.x + Math.cos(an) * L, e.y + Math.sin(an) * L]); }
        th.hit = (pos) => {
          const q0 = pos(t0), tt = t0 + V.dist(q0[0], q0[1], e.x, e.y) / (a.projSpeed || 500), q = pos(tt);
          for (const ln of lanes) if (V.circleInCapsule(q[0], q[1], pad, e.x, e.y, ln[0], ln[1], r) || V.circleInCapsule(q0[0], q0[1], pad, e.x, e.y, ln[0], ln[1], r)) return true;
          return false;
        };
        break;
      }
      case 'blast': case 'detonate': { const R = a.R * (e.scale || 1); th.hit = wind ? at(t0, (x, y) => V.dist(x, y, e.x, e.y) < R + pad) : null; break; }
      case 'ring': th.hit = wind ? at(t0, (x, y) => V.circleInRing(x, y, pad, e.x, e.y, a.r0, a.r1)) : null; break;
      case 'cleave': {
        const x1 = e.x + ca * a.dist, y1 = e.y + sa * a.dist;
        th.hit = wind ? at(t0, (x, y) => V.circleInCapsule(x, y, pad, e.x, e.y, x1, y1, a.width)) : null;
        break;
      }
    }
    if (th.hit) out.push(th);
  }
  // bolts in the air (noticed a moment after they appear)
  for (const pr of s.projs) {
    if (!pr.alive || pr.team === 'player') continue;
    if (pr.snatch && p.body === 'spirit') continue; // his soul passes through a bare spirit
    if (!seen.has(pr.id)) seen.set(pr.id, s.realT);
    if (s.realT - seen.get(pr.id) < P_REACT * 0.5) continue;
    const rr = pr.r + p.r + 7, life = Math.min(pr.life, 1.3);
    if (V.dist(pr.x, pr.y, p.x, p.y) > Math.hypot(pr.vx, pr.vy) * life + p.speed * life + rr) continue;
    const th = { t0: 0, dmg: pr.snatch ? 3 : pr.dmg || 1, src: null, key: 'p' + pr.id, proj: pr, hit: null };
    th.hit = (pos) => {
      for (let t = 0; t <= life; t += 0.05) { const q = pos(t); if (V.dist(q[0], q[1], pr.x + pr.vx * t, pr.y + pr.vy * t) < rr) { th.t0 = t; return true; } }
      return false;
    };
    out.push(th);
  }
  // the Necromancer's arts
  const nu = N && N.unit;
  if (nu && nu.alive && N.phase < 5) {
    const NC = PZ.Necro.NECRO, c = N.cast;
    const f = c && c.kind === 'flare' ? c : N.late && N.late.kind === 'flare' ? N.late : null; // (two casts can overlap)
    if (f && (N.phase === 1 || f.t >= P_REACT * 0.5)) { // (his answer to a fallen carrier is expected)
      const R = N.phase === 1 ? NC.pal.retort.R : NC.flare.R;
      out.push({ t0: Math.max(0, f.tell - f.t), dmg: 1, src: nu, key: 'fl' + Math.round((s.realT - f.t) * 20), hit: at(Math.max(0, f.tell - f.t), (x, y) => V.dist(x, y, nu.x, nu.y) < R + pad) });
    } else if (N.phase === 1 && N.retort > 0) out.push({ t0: NC.pal.retort.tell, dmg: 1, src: nu, key: 'flq', hit: at(NC.pal.retort.tell, (x, y) => V.dist(x, y, nu.x, nu.y) < NC.pal.retort.R + pad) });
    for (const h of N.hands) {
      if (h.max - h.t < P_REACT) continue;
      out.push({ t0: h.t, dmg: 1, src: nu, key: 'h' + Math.round(h.x) + ',' + Math.round(h.y), hit: at(h.t, (x, y) => V.dist(x, y, h.x, h.y) < h.r + p.r * 0.5 + 8) });
    }
    const S = NC.sweep, sw = N.beam ? { a0: N.beam.a0, dir: N.beam.dir, wait: 0, done: N.beam.t } : c && c.kind === 'sweep' && c.t >= P_REACT ? { a0: c.a0, dir: c.dir, wait: c.tell - c.t, done: 0 } : null;
    if (sw) {
      const th = { t0: sw.wait, dmg: S.dmg, src: nu, key: 'sw', hit: null };
      th.hit = (pos) => {
        for (let t = sw.wait; t <= sw.wait + S.time - sw.done; t += 0.06) {
          const q = pos(t), d = V.dist(q[0], q[1], nu.x, nu.y);
          if (d > S.reach + p.r + 6) continue;
          const b = sw.a0 + sw.dir * S.arc * Math.min(1, (sw.done + t - sw.wait) / S.time);
          const w = d > p.r + 12 ? Math.asin((p.r + 12) / d) + 0.1 : Math.PI;
          if (Math.abs(V.angDiff(b, Math.atan2(q[1] - nu.y, q[0] - nu.x))) <= w && !V.segmentBlocked(s.arena.obstacles, nu.x, nu.y, q[0], q[1], 0)) { th.t0 = t; return true; }
        }
        return false;
      };
      out.push(th);
    }
  }
  // the King's floor (his fight, the steed's and act III's halls): cracks and decreed stones
  if (K) for (const c of K.cracks) {
    if (c.t < P_REACT * 0.5) continue;
    out.push({ t0: Math.max(0, c.fuse - c.t), dmg: 1, src: null, key: 'c', hazard: true, hit: at(Math.max(0, c.fuse - c.t), (x, y) => V.circleInCapsule(x, y, p.r + 6, c.x0, c.y0, c.x1, c.y1, c.w)) });
  }
  const decrees = K && K.decrees.length ? K.decrees : s.hall ? s.hall.decrees : null;
  if (decrees) for (const d of decrees) {
    if (d.t < P_REACT) continue;
    out.push({ t0: Math.max(0, d.fuse - d.t), dmg: 2, src: null, key: 'd', hazard: true, hit: at(Math.max(0, d.fuse - d.t), (x, y) => !!d.tiles[PZ.Bosses.tileOf(x, y)] || !!d.tiles[PZ.Bosses.tileOf(x + 12, y)] || !!d.tiles[PZ.Bosses.tileOf(x - 12, y)] || !!d.tiles[PZ.Bosses.tileOf(x, y + 12)] || !!d.tiles[PZ.Bosses.tileOf(x, y - 12)]) });
  }
  for (const b of s.arena.bells) {
    if (!(b.charge > 0.3)) continue;
    const t0 = (1 - b.charge) * s.bal.bellWindup;
    out.push({ t0, dmg: 1, src: null, key: 'b', hazard: true, hit: at(t0, (x, y) => V.circleInRing(x, y, p.r + 8, b.x, b.y, 34, 170)) });
  }
  return out;
}

// A boss's next blow, known before it starts (a person learns it): its reach from the boss's centre, its wind-up,
// and what it costs. The bot is out of that reach by the time the blow can land, and goes in when it can't.
function nextBlow(s, e) {
  const wm = s.bal.kingWindupMul * (s.necro ? PZ.Necro.NECRO.champWindup : 1);
  switch (e.body) {
    case 'kingRisen': return { R: 212, w: 0.85 * wm, dmg: 4, chain: e.pattern === 'cut' || e.pattern === 'counter' };
    case 'kingBeast': return { R: 148, w: 0.55 * wm, dmg: 1, chain: (e.pattern === 'pounce' || e.pattern === 'pounce2') && e.pounces > 0 };
    case 'waking': return { R: 136, w: 0.95 * s.bal.reaperWindupMul * (e.enraged ? 0.75 : 1), dmg: 2, chain: e.pattern === 'charge' && e.state !== 'move' };
    case 'mother': return e.blastAtk ? { R: e.blastAtk.R + 6, w: e.blastAtk.windup, dmg: e.blastAtk.dmg || 2, chain: e.pattern === 'lurch' && e.state !== 'move' } : null;
  }
  return null;
}

function makeSmartBot(s) {
  const grid = PZ.Arena.makeGrid(s.arena, 16, true);
  const rng = new PZ.RNG(PZ.hashString((s.run ? s.run.seed + '|' + s.run.floor : 'floor') + '|persona'));
  const W = s.arena.W, H = s.arena.H;
  let flowT = 0, goalX = 0, goalY = 0;
  const pause = { next: 1.5, left: 0 }, look = { unseen: 0, hold: 0 }, dir = { x: 0, y: 0 };
  const seen = new Map(), rolls = new Map();
  const roll = (key, w) => { // is this parry timed right? Decided once per blow; a wider window (Stopped Clock) helps
    if (!rolls.has(key)) rolls.set(key, rng.chance(Math.min(0.97, P_SKILL * Math.pow(V.clamp(w / 0.125, 0.5, 2.5), 0.8))));
    return rolls.get(key);
  };
  return function input() {
    const p = s.player;
    const inp = { mx: 0, my: 0, ax: p.x + 1, ay: p.y, attack: false, alt: false, possess: false, wait: false, parry: false };
    const spirit = p.body === 'spirit';
    let gx = p.x, gy = p.y, nearestEnemy = null, nd = 1e9;
    for (const e of s.entities) {
      if (!e.alive || e.under || e.team !== 'enemy') continue;
      const d = V.dist(e.x, e.y, p.x, p.y);
      if (d < nd && e.body !== 'shade') { nd = d; nearestEnemy = e; }
    }
    const K = s.boss && s.king && !s.necro && !s.portalOpen ? s.king : null; // the old Bone King fight
    const tw = s.boss && s.act === 2 && s.bossUnits && s.bossUnits[1];
    let wantAttack = false, retreat = false, fightT = null, pen = null, stillGo = false;
    // ---------------- where to go
    if (spirit) {
      let best = null, bd = 1e9;
      for (const h of s.husks) { const d = huskScore(s, h, p.x, p.y, p.speed) - (K && K.form === 1 && h.elite === 'royal' ? 600 : 0); if (d < bd) { bd = d; best = h; } }
      if (K && K.crawl && K.crown) { gx = K.crown.x; gy = K.crown.y; }
      else if (best) {
        gx = best.x; gy = best.y;
        // Soul Leap: take it from afar, once it has had time to see it
        if (s.mods.soulLeap && !best.start && s.t - (best.born || 0) >= P_REACT && V.dist(best.x, best.y, p.x, p.y) <= s.bal.leapRange) { inp.ax = best.x; inp.ay = best.y; inp.possess = true; }
      } else if (s.portalOpen) { gx = s.arena.portal.x; gy = s.arena.portal.y; }
      else if (nearestEnemy) {
        // no body to take: keep clear of the pack, circling, so that they swing at each other (and stay off the walls)
        let cx = 0, cy = 0, n = 0;
        for (const e of s.entities) if (e.alive && e.team === 'enemy' && !e.under && V.dist(e.x, e.y, p.x, p.y) < 420) { cx += e.x; cy += e.y; n++; }
        if (n) {
          cx /= n; cy /= n;
          const a = Math.atan2(p.y - cy, p.x - cx) + 0.7, R = s.boss ? 230 : 150;
          gx = V.clamp(cx + Math.cos(a) * R, 70, W - 70); gy = V.clamp(cy + Math.sin(a) * R, 70, H - 70);
        } else { gx = (p.x + W / 2) / 2; gy = (p.y + H / 2) / 2; }
      } else { gx = W / 2; gy = H / 2; }
    } else {
      let target = null;
      if (s.portalOpen) { gx = s.arena.portal.x; gy = s.arena.portal.y; }
      else {
        if (s.boss) target = PZ.Bosses.focus(s);
        else target = s.entities.find((e) => e.alive && e.keyholder);
        target = target || nearestEnemy;
        if (K && K.form === 1 && !p.royal) {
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
        if (target && target.body === 'waking' && tw && tw.alive && !(tw.wakeIn > 0) && !process.env.NOSIDE) {
          const dx = target.x - tw.x, dy = target.y - tw.y, l = Math.hypot(dx, dy) || 1;
          gx = V.clamp(target.x + dx / l * 90, 40, W - 40); gy = V.clamp(target.y + dy / l * 90, 40, H - 40);
        }
        if (K && K.crawl && K.crown) { gx = K.crown.x; gy = K.crown.y; }
      }
      fightT = nearestEnemy && nd < 220 ? nearestEnemy : target;
      const a = p.atk;
      if (fightT && a) {
        const d = V.dist(fightT.x, fightT.y, p.x, p.y);
        inp.ax = fightT.x; inp.ay = fightT.y;
        const reach = a.kind === 'arc' ? a.R * 0.9 + fightT.r : a.kind === 'dash' ? a.dist * 0.9 : a.kind === 'shot' ? Math.min(500, (a.range || 700) * 0.8) : a.kind === 'hook' ? a.range * 0.9 : a.kind === 'detonate' ? (p.hp <= 1 ? a.R * 0.6 : 0) : a.kind === 'summon' ? 600 : a.kind === 'lob' ? a.range * 0.95 : 0;
        wantAttack = d < reach;
        const ranged = a.kind === 'shot' || a.kind === 'summon' || a.kind === 'hook' || a.kind === 'lob';
        if (ranged && d < 220 && !s.portalOpen) { gx = p.x - (fightT.x - p.x); gy = p.y - (fightT.y - p.y); }
        // a boss: in while it recovers, and out of its reach again before its next blow can land
        const B = target && target.bossUnit && !process.env.NOHITRUN ? nextBlow(s, target) : null;
        if (B && target === fightT && !(target.stunT > 0.4) && !(target.vulnT > 0) && !(B.dmg < 2 && p.hp > 2)) {
          const e = target, at_ = e.atk, dc = V.dist(e.x, e.y, p.x, p.y);
          let tNext;
          if (e.state === 'move') tNext = Math.max(e.cd || 0, e.stunT || 0);
          else if (B.chain) tNext = 0;
          else tNext = (e.state === 'windup' ? at_.windup * (e.wmul || 1) - e.st + at_.strike + at_.recover : e.state === 'strike' ? at_.strike - e.st + at_.recover : at_.recover - e.st) + (at_.cd || 0);
          const usable = Math.max(0, tNext + B.w - P_REACT - 0.05);
          const stand = ranged ? Math.max(dc, 230) : reach * 0.85; // where the bot strikes from
          const out = B.R + p.r + 12, atkT = a.windup + a.strike + a.recover * 0.5;
          const need = out - stand;
          if (need > 0 && usable * p.speed * 0.9 < need + atkT * p.speed + Math.max(0, dc - stand)) {
            retreat = true;
            const hold = out + 8;
            let ax = p.x - e.x, ay = p.y - e.y; const l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l;
            gx = e.x + ax * hold; gy = e.y + ay * hold;
            // the steed: behind a pillar, so that its charge breaks on it
            if (e.body === 'kingBeast') {
              let ob = null, od = 1e9;
              for (const o of s.arena.obstacles) if (o.breakable) { const d2 = V.dist(o.x, o.y, p.x, p.y); if (d2 < od) { od = d2; ob = o; } }
              if (ob && od < 420) { const bx = ob.x - e.x, by = ob.y - e.y, bl = Math.hypot(bx, by) || 1; gx = ob.x + bx / bl * (ob.r + p.r + 34); gy = ob.y + by / bl * (ob.r + p.r + 34); }
            }
            // against a wall there is no "away": slide round him instead
            if (gx < 50 || gx > W - 50 || gy < 60 || gy > H - 50) { gx = e.x + (-ay) * hold; gy = e.y + ax * hold; if (gx < 50 || gx > W - 50 || gy < 60 || gy > H - 50) { gx = e.x + ay * hold; gy = e.y - ax * hold; } }
            gx = V.clamp(gx, 40, W - 40); gy = V.clamp(gy, 50, H - 40);
            if (dc < out) wantAttack = wantAttack && ranged;
          }
        }
      }
      // the Widow: her hands tear you out of your body if you are in their reach when they close. Keep out of it;
      // strike her from beyond it if your blow is long enough, else make her grab at nothing and go in while she recovers
      if (tw && tw.alive && !(tw.wakeIn > 0) && !process.env.NOWIDOW) {
        const GR = PZ.Bosses.GRAB, mul = tw.enraged ? 1.4 : 1, tear = p.r + tw.r + GR.reach + 14, d = V.dist(tw.x, tw.y, p.x, p.y) || 1;
        const ux = (p.x - tw.x) / d, uy = (p.y - tw.y) / d;
        pen = { x: tw.x, y: tw.y, r: tear };
        if (fightT === tw && a && a.kind === 'arc' && !s.portalOpen) {
          const full = a.R + (a.lunge || 0) * 0.5 + tw.r - 4;
          if (full >= tear + 8) { gx = tw.x + ux * (tear + 5); gy = tw.y + uy * (tear + 5); wantAttack = d < full; }
          else {
            const atkT = a.windup + a.strike + a.recover * 0.5, exitT = (tear - full + 12) / (p.speed * 0.7);
            const open = tw.grabCd > 0 ? tw.grabCd + GR.windup / mul : tw.grabT > 0 ? GR.windup / mul - tw.grabT : GR.windup / mul;
            if (open > atkT + exitT + 0.08) { stillGo = true; pen = null; gx = tw.x; gy = tw.y; wantAttack = d < full - 2; }
            else if (tw.grabT > 0) { gx = tw.x + ux * (tear + 24); gy = tw.y + uy * (tear + 24); wantAttack = false; }
            else { stillGo = true; pen = null; const bait = p.r + tw.r + GR.reach - 4; gx = tw.x + ux * bait; gy = tw.y + uy * bait; wantAttack = false; }
          }
        }
      }
      // swap to a fresh husk if hurt
      if (p.hp <= KN.swapAt && s.swapCd <= 0 && !s.mods.noSwap) for (const h of s.husks) if (V.dist(h.x, h.y, p.x, p.y) < 160 && !(h.own && h.own.hp <= p.hp)) { gx = h.x; gy = h.y; inp.possess = true; }
      if (s.mods.carrion && p.hp < p.maxHp && s.husks.length > 1 && (s.swapCd > 0 || s.mods.noSwap) && !inp.possess) { // (hurt, and with a husk to spare)
        let eat = null, ed = 120;
        for (const h of s.husks) { const d = V.dist(h.x, h.y, p.x, p.y); if (!h.start && !h.mine && d < ed) { ed = d; eat = h; } }
        if (eat) { gx = eat.x; gy = eat.y; if (ed < eat.r + p.r + 6) inp.possess = true; }
      }
      if (KN.swapUp && s.swapCd <= 0 && !s.mods.noSwap && !inp.possess && !s.boss) {
        let up = null, ud = 160;
        for (const h of s.husks) { const d = V.dist(h.x, h.y, p.x, p.y); if (d < ud && huskHp(s, h) >= p.hp + KN.swapUp) { ud = d; up = h; } }
        if (up) { gx = up.x; gy = up.y; inp.possess = true; }
      }
    }
    // ---------------- the way there (round pillars)
    flowT -= STEP;
    if (flowT <= 0 || V.dist(gx, gy, goalX, goalY) > 60) { PZ.Arena.flow(grid, gx, gy); flowT = 0.3; goalX = gx; goalY = gy; }
    let wx = gx - p.x, wy = gy - p.y;
    const far = Math.hypot(wx, wy) > 4;
    if (far && !PZ.Physics.passesPillars(p) && V.segmentBlocked(s.arena.obstacles, p.x, p.y, gx, gy, p.r)) {
      if (PZ.Arena.flowDir(grid, p.x, p.y, dir)) { wx = dir.x; wy = dir.y; }
    }
    const wl = Math.hypot(wx, wy) || 1;
    wx = far ? wx / wl : 0; wy = far ? wy / wl : 0;
    // ---------------- the step that keeps clear of every danger
    const TH = readThreats(s, p, seen);
    const parryW = s.bal.parryWindow * s.mods.parryWindowMul;
    const canParry = P_WHEN !== 'never' && !s.startPhase && (spirit || (s.bal.parryHost && p.state === 'move')) && !(s.parryCd > 0.25);
    // the expert stands and parries a blow it can counter, where the others step away
    let stood = null;
    if (P_WHEN === 'always' && canParry) for (const th of TH) if (th.melee && th.src && !th.src.def.boss && th.hit(() => [p.x, p.y]) && (!stood || th.t0 < stood.t0)) stood = th;
    const slow = p.state === 'windup' ? (p.def.aimSlow || 0.35) : p.state === 'recover' ? 0.6 : p.state === 'strike' && p.atk && p.atk.kind === 'dash' ? 0 : 1;
    const sp = p.speed * slow * (p.parryT > 0 || p.parryRec > 0 ? 0.5 : 1);
    const ghost = PZ.Physics.passesPillars(p);
    const evalMove = (dx, dy, delay) => {
      let v = sp;
      if ((dx || dy) && !ghost && V.segmentBlocked(s.arena.obstacles, p.x, p.y, p.x + dx * 34, p.y + dy * 34, p.r)) v = 0;
      const pos = (t) => { const k = Math.max(0, t - delay) * v; return [V.clamp(p.x + dx * k, p.r + 2, W - p.r - 2), V.clamp(p.y + dy * k, p.r + 2, H - p.r - 2)]; };
      let cost = 0, first = null;
      for (const th of TH) { if (th === stood) continue; if (th.hit(pos)) { cost += th.dmg; if (!first || th.t0 < first.t0) first = th; } }
      if (v > 0 && !ghost) { const q = pos(delay + 0.22); for (const ob of s.arena.pits) if (V.pointInObstacle(ob, q[0], q[1], p.r)) { cost += 50; break; } }
      return { cost, first, blocked: v === 0 && !!(dx || dy) };
    };
    let best = null, bs = 1e9, bdx = 0, bdy = 0, dodging = false;
    if (TH.length || pen) {
      const vl = Math.hypot(p.vx, p.vy), cands = [[wx, wy, 0]];
      for (const d of DIRS) cands.push([d[0], d[1], 1]);
      if (far) cands.push([0, 0, 1]);
      for (const c of cands) {
        const r = evalMove(c[0], c[1], 0);
        let sc = r.cost * 1000 + (r.blocked ? 4 : 0);
        if (c[2]) sc += far ? (c[0] || c[1] ? (1 - (c[0] * wx + c[1] * wy)) * 3 : 2.5) : 1;
        if (vl > 20 && (c[0] * p.vx + c[1] * p.vy) / vl > 0.7) sc -= 0.4; // keep going the way you are going
        if (pen && V.dist(p.x + c[0] * 55, p.y + c[1] * 55, pen.x, pen.y) < pen.r) sc += 1500; // not into the Widow's hands
        if (spirit && (c[0] || c[1])) for (const e of s.entities) { // a bare spirit keeps out of the pack
          if (!e.alive || e.team !== 'enemy' || e.under) continue;
          const d = V.dist(p.x + c[0] * 70, p.y + c[1] * 70, e.x, e.y);
          if (d < 150) sc += (150 - d) / 150 * 1.5;
        }
        if (sc < bs) { bs = sc; best = r; bdx = c[0]; bdy = c[1]; dodging = c[2] === 1 && r.cost < 1000; }
      }
      dodging = dodging || evalMove(wx, wy, 0).cost > 0;
    } else { bdx = wx; bdy = wy; }
    // ---------------- a parry: the last resort (or, for the expert, the answer to any blow it can counter)
    const plan = stood || (best && best.cost > 0 && canParry ? best.first : null);
    let parrying = false;
    if (plan && !plan.hazard) {
      const ok = roll(plan.key, parryW);
      const t = plan.t0;
      parrying = t < 0.5;
      if (ok ? t <= parryW * 0.6 : (t <= parryW + 0.12 && t > parryW + 0.03)) inp.parry = true;
      if (parrying) inp.wait = true; // (a parry needs the world moving)
    }
    // ---------------- strike, if there is time to and still get clear
    if (wantAttack && p.atk && p.state === 'move' && !(p.cd > 0) && !parrying) {
      const atkT = p.atk.windup + p.atk.strike + p.atk.recover * 0.5;
      let ok = !TH.length || (best && best.cost > 0 && !canParry); // (nothing coming; or a blow that will land anyway: trade)
      if (!ok) {
        ok = evalMove(0, 0, 0).cost === 0 ? true : false;
        if (!ok) for (const d of DIRS) if (evalMove(d[0], d[1], atkT).cost === 0) { ok = true; break; }
        if (ok && evalMove(0, 0, atkT * 0.6).cost > 0) { ok = false; for (const d of DIRS) if (evalMove(d[0], d[1], atkT).cost === 0) { ok = true; break; } }
      }
      if (ok) inp.attack = true;
    }
    let mx = bdx, my = bdy, moving = !!(bdx || bdy);
    // the Still: glance back at it; step out of its reach (as before)
    if (tw && tw.alive && !(tw.wakeIn > 0)) {
      const da = Math.abs(V.angDiff(Math.atan2(inp.ay - p.y, inp.ax - p.x), Math.atan2(tw.y - p.y, tw.x - p.x)));
      look.unseen = da > PZ.Bosses.WATCH.half && V.dist(tw.x, tw.y, p.x, p.y) < LOOKDIST ? look.unseen + STEP : 0;
      if (look.unseen > P_REACT) look.hold = 0.35;
      if (look.hold > 0) { look.hold -= STEP; inp.ax = tw.x; inp.ay = tw.y; inp.attack = false; }
    }
    if (tw && tw.alive && !stillGo && tw.grabT >= P_REACT * 0.5 && V.dist(tw.x, tw.y, p.x, p.y) - p.r - tw.r < PZ.Bosses.GRAB.reach + 30) {
      const d = V.dist(tw.x, tw.y, p.x, p.y) || 1;
      mx = (p.x - tw.x) / d; my = (p.y - tw.y) / d; moving = true; dodging = true; inp.attack = false;
    }
    if (moving) { inp.mx = mx; inp.my = my; }
    else if (!spirit) inp.wait = true;
    else { inp.mx = Math.cos(s.realT * 3); inp.my = Math.sin(s.realT * 3); }
    // pinned against a wall: let time pass and slide along it
    if (Math.hypot(p.vx, p.vy) < p.speed * 0.15 && moving) {
      inp.wait = true;
      const t = inp.mx; inp.mx = -inp.my * 0.7 + inp.mx * 0.3; inp.my = t * 0.7 + inp.my * 0.3;
    }
    // a person stops to read the field now and then (never mid-dodge, nor while the Necromancer's living time runs on)
    const stillDanger = tw && tw.alive && (tw.grabT > 0 || tw.blink || V.dist(tw.x, tw.y, p.x, p.y) < 150);
    if (P_STILL && !dodging && !parrying && !TH.length && !s.startPhase && !stillDanger && !retreat) {
      pause.next -= STEP;
      if (pause.next <= 0 && pause.left <= 0) { pause.left = P_STILLLEN; pause.next = 2.2; }
      if (pause.left > 0) { pause.left -= STEP; inp.mx = 0; inp.my = 0; inp.wait = false; inp.attack = false; inp.parry = false; }
    }
    return inp;
  };
}

const makeBot = BOTNAME === 'legacy' ? makeLegacyBot : makeSmartBot;
module.exports = { makeBot, makeLegacyBot, makeSmartBot, telegraphThreat, huskHp, KN, PERSONAS, BOTNAME };
