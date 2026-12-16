// Enemy / ally steering, attack selection, telegraph tracking.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const dir = { x: 0, y: 0 };

  function recomputeFlow(s) {
    const p = s.player;
    if (p) PZ.Arena.flow(s.arena.gridWalk, p.x, p.y);
  }

  function pickTarget(s, e) {
    const fooled = e.team === 'enemy' && PZ.Game.fooled(s, e);
    if (e.team === 'ally' || fooled) { // (Masquerade: a fooled enemy fights at your side, as your summoned rats do)
      let best = null, bd = 1e9;
      for (const o of s.entities) {
        if (!o.alive || o.under || o === e || o.team !== 'enemy' || o.body === 'shade' || o.body === 'hollow') continue;
        if (fooled && PZ.Game.fooled(s, o)) continue; // not its own pack, who are fooled as well
        const d = V.dist2(o.x, o.y, e.x, e.y);
        if (d < bd) { bd = d; best = o; }
      }
      return best;
    }
    const p = s.player;
    if (!p || !p.alive) return null;
    // Provoke: a struck enemy turns on its nearest neighbour
    if (e.provokeT > 0) {
      let best = null, bd = 380 * 380;
      for (const o of s.entities) {
        if (!o.alive || o.under || o === e || o.team !== 'enemy' || o.body === 'shade' || o.body === 'hollow') continue;
        const d = V.dist2(o.x, o.y, e.x, e.y);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) return best;
    }
    if (s.mods.lure && p.body === 'spirit' && V.dist(p.x, p.y, e.x, e.y) < 280 && e.body !== 'shade' && !e.def.boss) {
      let best = null, bd = 220 * 220;
      for (const o of s.entities) {
        if (!o.alive || o.under || o === e || o.isPlayer || o.body === 'shade' || o.body === 'hollow') continue;
        const d = V.dist2(o.x, o.y, e.x, e.y);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) return best;
    }
    return p;
  }

  // An enemy that isn't after you just now: it is fooled (Masquerade), provoked or parried with another enemy near, or
  // lured (Lure). The renderer draws it black, as it does your allies, and white again as soon as this is false.
  function turned(s, e) {
    const p = s.player;
    if (!p || !p.alive || e.team !== 'enemy' || e.asleep || e.kneel || e.scriptMove || e.body === 'hollow') return false;
    return pickTarget(s, e) !== p;
  }

  // Masquerade, with no one left to fight: it mills about like one of its pack (ambling between nearby spots)
  function mill(s, e, wdt) {
    const ai = e.ai;
    ai.millT = (ai.millT || 0) - wdt;
    if (!ai.mill || ai.millT <= 0 || V.dist(e.x, e.y, ai.mill.x, ai.mill.y) < 12) {
      const a = s.rng.next() * Math.PI * 2, d = 50 + s.rng.next() * 90;
      ai.mill = { x: V.clamp(e.x + Math.cos(a) * d, 40, s.arena.W - 40), y: V.clamp(e.y + Math.sin(a) * d, 40, s.arena.H - 40) };
      ai.millT = 0.8 + s.rng.next() * 0.9;
    }
    const dx = ai.mill.x - e.x, dy = ai.mill.y - e.y, l = Math.sqrt(dx * dx + dy * dy) || 1;
    const sp = e.speed * 0.4, accel = e.def.accel || 0.08, maxDv = (e.speed / accel) * wdt;
    let dvx = dx / l * sp - e.vx, dvy = dy / l * sp - e.vy;
    const dl = Math.sqrt(dvx * dvx + dvy * dvy);
    if (dl > maxDv) { dvx *= maxDv / dl; dvy *= maxDv / dl; }
    e.vx += dvx; e.vy += dvy;
    PZ.Physics.move(s, e, e.vx * wdt, e.vy * wdt);
    const vlen = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
    e.dist += vlen * wdt;
    if (vlen > 10) e.facing = V.lerpAngle(e.facing, Math.atan2(e.vy, e.vx), 1 - Math.exp(-wdt * 6));
    if (e.colHit) ai.millT = 0; // bumped a wall: pick another spot
  }

  const LOCK = { arc: 0.65, dash: 0.7, shot: 0.75, hook: 0.75, blast: 0, detonate: 0, summon: 0, ring: 0, cast: 0, lob: 0.75 };

  function inRange(e, t, d) {
    const a = e.atk;
    switch (a.kind) {
      case 'arc': return d <= a.R * 0.85 + t.r;
      case 'dash': return d <= a.dist * 0.9 + t.r && d > e.r + t.r - 4;
      case 'shot': return d <= (e.def.ai ? e.def.ai.engage : 420);
      case 'hook': return d <= a.range * 0.95 + t.r;
      case 'blast': return d <= a.R * 0.9 + t.r;
      case 'ring': return d <= a.r1 * 0.85 && d >= a.r0 * 0.6;
      case 'detonate': return d <= a.R * 0.55;
      case 'summon': return d <= 750;
      case 'lob': return d <= a.range * 0.95; // (over pillars: it needs no line to you)
    }
    return false;
  }

  function hasLos(s, e, t) {
    if (e.def.ghost) return true;
    e.ai.losT -= 1;
    if (e.ai.losT <= 0 || e.ai.losTarget !== t.id) {
      e.ai.losT = 14; // re-check every ~14 world steps
      e.ai.losTarget = t.id;
      e.ai.los = !V.segmentBlocked(s.arena.obstacles, e.x, e.y, t.x, t.y, 4);
    }
    return e.ai.los;
  }

  function update(s, e, wdt) {
    if (e.body === 'hollow' || e.still || e.living) return; // controlled by Bosses (the Necromancer keeps living time)
    if (e.kneel) { e.vx *= 0.8; e.vy *= 0.8; return; } // the King's court, kneeling at his feet until called
    if (e.scriptMove) return; // moved by its boss script (the beast crawling for its crown)
    if (e.stunT > 0) { e.stunT -= wdt; e.vx *= 0.85; e.vy *= 0.85; return; } // reeling from a parry
    if (e.holdT > 0) { e.holdT -= wdt; e.vx *= 0.8; e.vy *= 0.8; if (e.state !== 'move') PZ.Game.updateAttack(s, e, wdt); return; } // hauling in its hook
    if (e.asleep) {
      const p = s.player;
      if (p && p.body !== 'spirit' && !s.startPhase && V.dist(p.x, p.y, e.x, e.y) < 200) e.asleep = false;
      e.vx *= 0.9; e.vy *= 0.9;
      return;
    }
    // Masquerade: for a moment after you possess one of their kind, they take you for one of their own and turn
    // on the rest (pickTarget); with no one to fight they mill about
    const t = pickTarget(s, e);
    if (!t && e.state === 'move' && e.team === 'enemy' && PZ.Game.fooled(s, e)) { mill(s, e, wdt); return; }

    // ---- attack in progress
    if (e.state !== 'move') {
      if (e.state === 'windup' && !e.locked && t) {
        const lockAt = (e.atk.lock !== undefined ? e.atk.lock : LOCK[e.atk.kind] || 0) * e.atk.windup * (e.wmul || 1); // (atk.lock: its own fraction)
        if (e.st >= lockAt) {
          e.locked = true;
        } else {
          // some attacks lead their aim: they track where you are going (atk.lead seconds ahead), and turn faster
          const lead = e.atk.lead || 0;
          const wx = t.x + (t.vx || 0) * lead - e.x, wy = t.y + (t.vy || 0) * lead - e.y, want = Math.atan2(wy, wx);
          if (e.atk.kind === 'lob') e.lobD = Math.sqrt(wx * wx + wy * wy); // how far to throw
          const d = V.angDiff(e.adir, want);
          const maxTurn = (e.atk.turn || 2.6) * wdt;
          e.adir += V.clamp(d, -maxTurn, maxTurn);
          e.facing = e.adir;
        }
      }
      if (e.state === 'windup') { e.vx *= 0.8; e.vy *= 0.8; }
      const was = e.state;
      PZ.Game.updateAttack(s, e, wdt);
      if (was === 'strike' && e.state === 'recover' && e.onStrikeEnd) e.onStrikeEnd(s, e);
      if (e.state === 'recover') { e.vx *= 0.9; e.vy *= 0.9; }
      return;
    }
    if (!t) { e.vx *= 0.9; e.vy *= 0.9; return; }

    const dx = t.x - e.x, dy = t.y - e.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const ux = dx / d, uy = dy / d;
    const ai = e.def.ai || { engage: 60, style: 'swarm' };

    // ---- decide to attack
    if (e.atk && e.cd <= 0 && !e.scripted && inRange(e, t, d)) { // scripted bosses choose their own attacks
      const isToken = e.team === 'enemy' && !e.def.boss && e.body !== 'shade' && !PZ.Game.fooled(s, e); // (a fooled one fights for you: it takes no turn)
      const maxA = s.bal.maxAttackersBase + s.act + (PZ.Game.frenzy(s) ? s.bal.spiritAttackers : 0);
      const needLos = e.atk.kind === 'shot' || e.atk.kind === 'hook' || e.atk.kind === 'dash' || e.atk.kind === 'arc';
      if ((!isToken || s.attackers < maxA) && (!needLos || hasLos(s, e, t))) {
        let ang = Math.atan2(dy, dx);
        if (e.atk.kind === 'summon') ang += e.ai.side * 1.2;
        PZ.Game.beginAttack(s, e, ang);
        if (isToken) s.attackers++;
        return;
      }
    }

    // ---- steering
    let mx = ux, my = uy;
    const los = hasLos(s, e, t);
    if (!los && !e.def.ghost && t === s.player) {
      if (PZ.Arena.flowDir(s.arena.gridWalk, e.x, e.y, dir)) { mx = dir.x; my = dir.y; }
    }
    const tx = -my, ty = mx; // tangent
    const side = e.ai.side;
    e.ai.thinkT -= wdt;
    if (e.ai.thinkT <= 0) {
      e.ai.thinkT = 1.2 + s.rng.next() * 1.6;
      if (s.rng.chance(0.35)) e.ai.side = -e.ai.side;
    }
    let speedMul = 1;
    switch (ai.style) {
      case 'swarm':
        if (d < ai.engage * 2.2) { mx += tx * side * 0.55; my += ty * side * 0.55; }
        break;
      case 'flank':
        if (d > ai.engage * 1.1 && los) { mx += tx * side * 0.9; my += ty * side * 0.9; }
        break;
      case 'kite': {
        const keep = ai.keep || 250;
        if (d < keep) { mx = -ux + tx * side * 0.6; my = -uy + ty * side * 0.6; }
        else if (d < ai.engage && los) { mx = tx * side; my = ty * side; speedMul = 0.6; }
        break;
      }
      case 'line':
        if (d < ai.engage * 0.55 && los) { mx = -ux * 0.6 + tx * side; my = -uy * 0.6 + ty * side; }
        else if (d < ai.engage && los) { mx = tx * side * 0.8 + ux * 0.3; my = ty * side * 0.8 + uy * 0.3; speedMul = 0.7; }
        break;
      case 'press':
        if (d < ai.engage * 1.6) speedMul = 0.75;
        break;
      case 'rush':
        speedMul = 1.1;
        break;
      case 'boss':
        speedMul = d < ai.engage ? 0.3 : 1;
        break;
    }
    // stay off walls for ranged units' strafing
    const ml = Math.sqrt(mx * mx + my * my) || 1;
    mx /= ml; my /= ml;
    if (d < e.r + t.r + 2 && ai.style !== 'kite') speedMul = 0;

    const sp = e.speed * speedMul * (ai.pace || 1);
    const tvx = mx * sp, tvy = my * sp;
    const accel = e.def.accel || 0.08;
    const maxDv = (e.speed / accel) * wdt;
    let dvx = tvx - e.vx, dvy = tvy - e.vy;
    const dl = Math.sqrt(dvx * dvx + dvy * dvy);
    if (dl > maxDv) { dvx *= maxDv / dl; dvy *= maxDv / dl; }
    e.vx += dvx; e.vy += dvy;
    PZ.Physics.move(s, e, e.vx * wdt, e.vy * wdt);
    const vlen = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
    e.dist += vlen * wdt;
    const faceTo = d < (ai.engage || 60) * 1.5 ? Math.atan2(dy, dx) : vlen > 10 ? Math.atan2(e.vy, e.vx) : e.facing;
    e.facing = V.lerpAngle(e.facing, faceTo, 1 - Math.exp(-wdt * 10));
  }

  PZ.AI = { update, recomputeFlow, turned };
})();
