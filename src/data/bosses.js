// Boss scripts: the Ossuary Mother (act I), the Waking & the Still (act II), the Hollow (act III).
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const B = PZ.BODIES;

  const NAMES = { 1: 'The Ossuary Mother', 2: 'The Waking & the Still', 3: 'The Hollow' };
  const SUBTITLES = { 1: 'she births the dead', 2: 'one moves when you move', 3: 'it wears them all' };
  // codex lines
  const DESCS = {
    1: 'Rats pour from her: husks for you. She blasts close and rings you from afar; wounded, she lurches.',
    2: 'Keep moving and the Still is stone, but the Waking hunts you. Stop, and the Still is behind you.',
    3: 'A colossus wearing every body you wore. Parry four of its blows to break its guard.',
  };

  function setup(s, rng) {
    const G = PZ.Game;
    const W = s.arena.W, H = s.arena.H;
    s.bossUnits = [];
    s.bossName = NAMES[s.act];
    s.bossSub = SUBTITLES[s.act];
    const extra = s.bal.bossExtraPattern;
    if (s.act === 1) {
      const m = G.makeEntity(s, 'mother', W / 2, H / 2 - 150, 'enemy', { facing: Math.PI / 2 });
      m.keyholder = true; m.bossUnit = true; m.scripted = true;
      m.maxHp = m.hp = 56;
      m.summonT = 2.5;
      m.phase = 1;
      m.ringNext = false;
      m.onStrikeEnd = (s, e) => {
        if (e.phase === 2 && extra && e.atk.kind === 'blast') {
          for (let i = 0; i < 10; i++) G.spawnProj(s, e.x, e.y, (i / 10) * V.TAU + s.t, 300, 7, 1, 'enemy', e.id, 90);
        }
      };
      s.bossUnits.push(m);
    } else if (s.act === 2) {
      // the Waking moves with the world; the Still only while the world is frozen
      const wk = G.makeEntity(s, 'waking', W / 2 - 230, 210, 'enemy', { facing: Math.PI / 2 });
      wk.keyholder = true; wk.bossUnit = true; wk.scripted = true; wk.cd = 1.0;
      wk.onStrikeEnd = wakingStrikeEnd;
      const st = G.makeEntity(s, 'still', W / 2 + 230, 210, 'enemy', { facing: Math.PI / 2 });
      st.keyholder = true; st.bossUnit = true; st.still = true; st.frozen = true;
      st.grabT = 0; st.grabCd = 0; st.wakeIn = 2.0; // a moment's grace before it first stirs
      s.bossUnits.push(wk, st);
    } else {
      hollowSetup(s);
    }
  }

  // A boss enters a new phase: everything pauses for a beat while it rears and roars (you are spared for
  // that beat), then the phase begins. It stays visibly angry from then on.
  function phaseTurn(s, e, phase, title, sub) {
    for (const u of s.bossUnits) if (u.alive) {
      u.stunT = Math.max(u.stunT || 0, 1.1);
      if (u.state !== 'move') { u.state = 'move'; u.st = 0; }
      u.cd = Math.max(u.cd, 0.6);
      if (u.still) { u.grabT = 0; u.blink = null; }
    }
    if (s.player.alive) s.player.invuln = Math.max(s.player.invuln, 1.4);
    s.hitStop = Math.max(s.hitStop, 0.2);
    s.slowmoT = Math.max(s.slowmoT, 0.9);
    e.angry = true;
    PZ.Game.ev(s, 'bossphase', { x: e.x, y: e.y, r: e.r, id: e.id, phase, title, sub });
  }
  // begin a scripted boss attack (an exposed soul makes it strike faster, as every enemy does)
  function bossBegin(s, e, atk, pattern) {
    const p = s.player;
    e.atk = atk; e.pattern = pattern;
    const frenzy = p.body === 'spirit' ? (s.mods.calmDead ? s.bal.frenzyMul + (1 - s.bal.frenzyMul) / 3 : s.bal.frenzyMul) : 1;
    PZ.Game.beginAttack(s, e, Math.atan2(p.y - e.y, p.x - e.x), frenzy);
  }

  // the Mother's lurch, unlocked when she screams: she throws her whole bulk along a line. It leads its aim
  // (where you are going, not where you are), so circling her doesn't dodge it.
  function lurchAtk(s) {
    return { kind: 'dash', dist: 300, width: 30, windup: 1.05 * s.bal.windupMulByAct[1], strike: 0.38, recover: 0.7, cd: 1.6, dmg: 2, knock: 380, pierce: true, lead: 0.35, turn: 4.0 };
  }
  // once she screams, any attack may be a lurch; dodging her blast by hugging her makes it likelier each time
  const LURCH = { chance: 0.3, perCloseBlast: 0.25, max: 0.85 };

  function ringAtk(s) {
    // longer than her close blast: escaping the band takes more travel than escaping the blast
    return { kind: 'ring', r0: 105, r1: 280, windup: 1.35 * s.bal.windupMulByAct[1], strike: 0.12, recover: 0.6, cd: 1.6, dmg: 2, knock: 320 };
  }

  // ------------------------------------------------------------------ act 2: the Waking & the Still
  // The Waking moves with the world: it sweeps, charges, reaps after a charge, and (wounded) throws scythe
  // waves. The Still moves only in inverted time: while you stand still it creeps, reaches, and if you stop
  // too often it flickers behind you; its grab tears you out of your body. Every so often they exchange places.
  const GRAB = { reach: 30, windup: 0.55, knock: 300, creep: 170 };
  const BLINK = { at: 1.4, atWounded: 1.0, tell: 0.35, cd: 5, decay: 0.8 }; // stillness it needs to notice you
  const EXCHANGE = { every: 13, tell: 0.8 };

  function wakingAtk(s, e, name) {
    const wm = s.bal.windupMulByAct[1] * (e.enraged ? 0.75 : 1);
    switch (name) {
      case 'sweep': return { kind: 'arc', R: 118, half: 80 * Math.PI / 180, windup: 0.95 * wm, strike: 0.12, recover: 0.45, cd: 1.1, dmg: 2, knock: 320, lunge: 30 };
      case 'charge': return { kind: 'dash', dist: 340, width: 22, windup: 1.0 * wm, strike: 0.26, recover: 0.5, cd: 1.1, dmg: 2, knock: 300 };
      // after a charge, if you're close: a full turn of the scythe
      case 'reap': return { kind: 'arc', R: 150, half: Math.PI, windup: 0.55 * wm, strike: 0.14, recover: 0.6, cd: 1.2, dmg: 2, knock: 360, lunge: 0 };
      // wounded, from range: a crescent of wide blades
      case 'wave': return { kind: 'shot', count: 5, spread: 0.24, range: 720, projSpeed: 320, projR: 11, windup: 0.9 * wm, strike: 0.05, recover: 0.35, cd: 1.6, dmg: 2, knock: 220 };
    }
  }
  function wakingBegin(s, e, name) {
    const p = s.player;
    e.atk = wakingAtk(s, e, name); e.pattern = name;
    const frenzy = p.body === 'spirit' ? (s.mods.calmDead ? s.bal.frenzyMul + (1 - s.bal.frenzyMul) / 3 : s.bal.frenzyMul) : 1;
    PZ.Game.beginAttack(s, e, Math.atan2(p.y - e.y, p.x - e.x), frenzy);
  }
  function wakingUpdate(s) {
    const e = s.bossUnits[0], p = s.player;
    if (!e || !e.alive || e.state !== 'move' || e.cd > 0 || e.stunT > 0 || !p.alive) return;
    const d = V.dist(p.x, p.y, e.x, e.y) - p.r - e.r;
    const wounded = e.hp <= e.maxHp * 0.6;
    const name = d < 105 ? 'sweep' : d < 360 ? (wounded && s.rng.chance(0.35) ? 'wave' : 'charge') : wounded ? 'wave' : null;
    if (name) wakingBegin(s, e, name);
  }
  function wakingStrikeEnd(s, e) {
    const G = PZ.Game, p = s.player;
    if (!e.alive || !p.alive) return;
    if (e.pattern === 'charge') {
      if (s.bal.bossExtraPattern || e.enraged) {
        const a = Math.atan2(p.y - e.y, p.x - e.x), n = e.enraged && s.bal.bossExtraPattern ? 5 : 3;
        for (let i = 0; i < n; i++) G.spawnProj(s, e.x, e.y, a + (i - (n - 1) / 2) * 0.22, 420, 6, 1, 'enemy', e.id, 90);
      }
      if (V.dist(p.x, p.y, e.x, e.y) - p.r - e.r < 150) wakingBegin(s, e, 'reap');
    }
  }

  // every so often the twins exchange places (with a tell), in world time
  function exchangeUpdate(s, wdt) {
    const wk = s.bossUnits[0], st = s.bossUnits[1];
    if (!wk.alive || !st.alive) { s.exTell = false; return; }
    s.exT = (s.exT === undefined ? EXCHANGE.every : s.exT) - wdt;
    s.exTell = s.exT <= EXCHANGE.tell;
    if (s.exT > 0 || wk.state !== 'move') return;
    s.exT = EXCHANGE.every; s.exTell = false;
    PZ.Game.ev(s, 'exchange', { x0: wk.x, y0: wk.y, x1: st.x, y1: st.y });
    const tx = wk.x, ty = wk.y;
    wk.x = wk.px = st.x; wk.y = wk.py = st.y;
    st.x = st.px = tx; st.y = st.py = ty;
    st.grabT = 0; st.blink = null;
  }

  // The Still lives in inverted time: real time scaled by how frozen the world is. When you stand still
  // it creeps toward you and reaches; the moment you move (or hold Space) it is stone. Called every step.
  function updateStill(s, dt) {
    if (s.act !== 2 || !s.bossUnits) return;
    const st = s.bossUnits[1], p = s.player;
    if (!st || !st.alive || !p.alive || s.outcome) return;
    if (st.stunT > 0) { st.stunT -= dt; st.frozen = true; return; } // rearing in a phase turn
    // possession and ejection slow-motion are not you standing still; and it turns to stone the instant
    // you move (keyed to the time you ask for, not the time still ramping up)
    const k = s.possessT > 0 || s.slowmoT > 0 || s.tsTarget > 0.2 ? 0 : Math.max(0, 1 - s.timeScale);
    st.frozen = k < 0.2;
    // how much you have been standing still lately: it builds while you stop, ebbs while you move
    if (k <= 0) st.stillFor = Math.max(0, (st.stillFor || 0) - dt * BLINK.decay);
    const sdt = dt * k;
    if (sdt <= 0) return;
    if (st.wakeIn > 0) { st.wakeIn -= sdt; return; }
    st.stillFor = (st.stillFor || 0) + sdt;
    if (st.grabCd > 0) st.grabCd -= sdt;
    if (st.blinkCd > 0) st.blinkCd -= sdt;
    const G = PZ.Game, mul = st.enraged ? 1.4 : 1, wounded = st.hp <= st.maxHp / 2;
    const d = V.dist(p.x, p.y, st.x, st.y) - p.r - st.r;
    const a = Math.atan2(p.y - st.y, p.x - st.x);
    st.facing = a;
    // Lights out: a flicker where it will stand, then it is there, behind you
    if (st.blink) {
      st.blink.t += sdt * mul;
      if (st.blink.t >= BLINK.tell) {
        G.ev(s, 'blink', { x0: st.x, y0: st.y, x: st.blink.x, y: st.blink.y, id: st.id });
        st.x = st.px = st.blink.x; st.y = st.py = st.blink.y;
        PZ.Physics.move(s, st, 0, 0);
        st.blink = null; st.blinkCd = BLINK.cd; st.stillFor = 0;
      }
      return;
    }
    if (st.grabT > 0) {
      // reaching: if you are still in reach when its hands close, it tears you out of your body
      st.grabT += sdt * mul;
      if (st.grabT >= GRAB.windup) {
        st.grabT = 0; st.grabCd = 1.0;
        const torn = d < GRAB.reach + 12;
        G.ev(s, 'grab', { x: st.x + Math.cos(a) * st.r, y: st.y + Math.sin(a) * st.r, ang: a, id: st.id, torn: torn && p.body !== 'spirit' });
        if (torn) G.damage(s, p, Math.max(1, p.hp), st, Math.cos(a), Math.sin(a), GRAB.knock, { cause: 'the Still' });
      }
      return;
    }
    if (d < GRAB.reach && !(st.grabCd > 0)) { st.grabT = 1e-4; G.ev(s, 'grabwindup', { x: st.x, y: st.y, id: st.id }); return; }
    if (st.stillFor >= (wounded ? BLINK.atWounded : BLINK.at) && !(st.blinkCd > 0) && d > GRAB.reach + 60) {
      // behind you: on your far side from where it stands now
      const r = p.r + st.r + GRAB.reach * 0.6;
      const bx = V.clamp(p.x + Math.cos(a) * r, st.r + 20, s.arena.W - st.r - 20), by = V.clamp(p.y + Math.sin(a) * r, st.r + 20, s.arena.H - st.r - 20);
      st.blink = { x: bx, y: by, t: 0 };
      G.ev(s, 'blinkwindup', { x: bx, y: by, id: st.id });
      return;
    }
    const step = GRAB.creep * mul * (wounded ? 1.3 : 1) * sdt;
    PZ.Physics.move(s, st, Math.cos(a) * step, Math.sin(a) * step);
    st.dist += step;
    st.creepSoundT = (st.creepSoundT || 0) - sdt;
    if (st.creepSoundT <= 0) { st.creepSoundT = 0.45; G.ev(s, 'creep', { x: st.x, y: st.y, id: st.id }); }
  }

  // ------------------------------------------------------------------ act 3: the Hollow
  // A colossus stitched from the bodies you wore. It never leaves its body: it sweeps close, rings you
  // from afar, sheds what it wore as adds (husks for you), and parrying three of its blows breaks its guard.
  // Phases at 2/3 and 1/3 HP: Wearing, Shedding, Hollow.
  const POISE = 4; // parried blows to break its guard
  const ADD_CAP = 3;
  const FINAL_LINES = {
    2: ['IT SHEDS WHAT IT WORE', 'parry its blows: four break its guard'],
    3: ['NOTHING LEFT TO WEAR', 'the rings close in: stand in the gap'],
  };
  const PAD_BODIES = ['brute', 'hound', 'archer', 'leech', 'lancer', 'rat', 'warden', 'quillback'];

  function hollowSetup(s) {
    const G = PZ.Game, W = s.arena.W, H = s.arena.H;
    const worn = [];
    for (const b of s.run ? s.run.chain : []) if (PZ.ROSTER.indexOf(b) >= 0 && worn.indexOf(b) < 0) worn.push(b);
    for (const b of PAD_BODIES) if (worn.length < 6 && worn.indexOf(b) < 0) worn.push(b);
    worn.length = Math.min(worn.length, 8);
    s.final = { phase: 1, addT: 5, pattern: 0, kinds: worn.slice() };
    // you arrive whole: the last fight is decided here, not by the chip damage of the floor before
    const p = s.player;
    if (p && p.body !== 'spirit' && p.hp < p.maxHp) { p.hp = p.maxHp; G.ev(s, 'heal', { id: p.id, x: p.x, y: p.y }); }
    const h = G.makeEntity(s, 'colossus', W / 2, H / 2 - 110, 'enemy', { facing: Math.PI / 2 });
    h.keyholder = true; h.bossUnit = true; h.scripted = true;
    h.maxHp = h.hp = Math.round(B.colossus.hp * (s.bal.finalHpMul || 1));
    h.poise = h.poiseMax = POISE; h.worn = worn;
    h.onStrikeEnd = hollowStrikeEnd;
    s.bossUnits.push(h);
  }

  // Its attacks. Wind-ups are set here (not by act scaling) and keyed to the Mother's ring for readability.
  function hollowAtk(s, name) {
    const wm = s.bal.windupMulByAct[1];
    const cdm = 1;
    switch (name) {
      case 'sweep': return { kind: 'arc', R: 215, half: 78 * Math.PI / 180, windup: 1.3 * wm, strike: 0.14, recover: 0.7, cd: 1.4 * cdm, dmg: 2, knock: 400, lunge: 0 };
      case 'ring': return { kind: 'ring', r0: 150, r1: 340, windup: 1.5 * wm, strike: 0.12, recover: 0.6, cd: 1.6 * cdm, dmg: 2, knock: 340 };
      case 'quills': return { kind: 'shot', count: 7, spread: 0.2, range: 640, projSpeed: 420, projR: 7, windup: 1.0 * wm, strike: 0.05, recover: 0.2, cd: 1.6 * cdm, dmg: 1, knock: 90 };
      case 'quills2': return { kind: 'shot', count: 7, spread: 0.2, range: 640, projSpeed: 420, projR: 7, windup: 0.5 * wm, strike: 0.05, recover: 0.2, cd: 1.6 * cdm, dmg: 1, knock: 90 };
      case 'inner': return { kind: 'ring', r0: 60, r1: 210, windup: 1.25 * wm, strike: 0.12, recover: 0.1, cd: 0, dmg: 2, knock: 340 };
      case 'outer': return { kind: 'ring', r0: 210, r1: 390, windup: 1.0 * wm, strike: 0.12, recover: 0.6, cd: 1.8 * cdm, dmg: 2, knock: 340 };
    }
  }

  function hollowBegin(s, h, name) {
    const p = s.player;
    h.atk = hollowAtk(s, name);
    h.pattern = name;
    // an exposed soul makes it strike faster, as every enemy does
    const frenzy = p.isPlayer && p.body === 'spirit' ? (s.mods.calmDead ? s.bal.frenzyMul + (1 - s.bal.frenzyMul) / 3 : s.bal.frenzyMul) : 1;
    PZ.Game.beginAttack(s, h, Math.atan2(p.y - h.y, p.x - h.x), frenzy);
  }

  // follow-ups chained off a strike: quill volleys, the second ring of a collapse, splinters off a sweep
  function hollowStrikeEnd(s, e) {
    const G = PZ.Game;
    if (!e.alive || e.stunT > 0) return;
    if (e.pattern === 'quills' || e.pattern === 'quills2') {
      if (e.volleys > 0) { e.volleys--; hollowBegin(s, e, 'quills2'); }
    } else if (e.pattern === 'inner') {
      hollowBegin(s, e, 'outer');
    } else if (e.pattern === 'sweep' && s.final.phase === 3) {
      // splinters off its sweep, slow enough to read
      for (let i = 0; i < 8; i++) G.spawnProj(s, e.x, e.y, (i / 8) * V.TAU + s.t, 260, 7, 1, 'enemy', e.id, 90);
    }
  }

  // shed bodies it wore as adds: husks for you, capped so the floor never floods
  function hollowShed(s, h, n) {
    const G = PZ.Game;
    let alive = 0;
    for (const o of s.entities) if (o.alive && o.shed) alive++;
    for (let i = 0; i < n && alive < ADD_CAP; i++, alive++) {
      const a = s.rng.range(0, V.TAU);
      const body = s.rng.pick(s.final.kinds);
      const e = G.makeEntity(s, body, h.x + Math.cos(a) * (h.r + 34), h.y + Math.sin(a) * (h.r + 34), 'enemy');
      PZ.Physics.move(s, e, 0, 0);
      G.computeAtk(s, e);
      e.cd = 1; e.shed = true; e.summoned = true; // husks for you, no essence (no farm)
      G.ev(s, 'shed', { x: e.x, y: e.y, id: e.id, fromX: h.x, fromY: h.y });
    }
  }

  function hollowPhaseTo(s, h, ph) {
    const G = PZ.Game;
    s.final.phase = ph;
    s.hitStop = Math.max(s.hitStop, 0.3);
    // bodies tear away: fewer hang from it each phase
    h.worn = h.worn.slice(0, ph === 2 ? Math.ceil(h.worn.length / 2) : 0);
    phaseTurn(s, h, ph, FINAL_LINES[ph][0], FINAL_LINES[ph][1]);
    hollowShed(s, h, 2);
  }

  function hollowUpdate(s, wdt) {
    const h = s.bossUnits[0];
    if (!h || !h.alive) return;
    const F = s.final, p = s.player;
    if (h.vulnT > 0) h.vulnT -= wdt;
    if (F.phase === 1 && h.hp <= h.maxHp * 2 / 3) hollowPhaseTo(s, h, 2);
    if (F.phase === 2 && h.hp <= h.maxHp / 3) hollowPhaseTo(s, h, 3);
    // adds, until it has nothing left to wear
    if (F.phase < 3) {
      F.addT -= wdt;
      if (F.addT <= 0) { F.addT = F.phase === 1 ? 6.5 : 5.5; hollowShed(s, h, 1); }
    }
    // choose and begin its next pattern (the generic AI only moves it)
    if (h.state !== 'move' || h.cd > 0 || h.stunT > 0 || !p.alive) return;
    const d = V.dist(p.x, p.y, h.x, h.y) - p.r;
    if (d < 225) { hollowBegin(s, h, 'sweep'); return; }
    F.pattern++;
    if (F.phase === 1) hollowBegin(s, h, 'ring');
    else if (F.phase === 2) {
      if (F.pattern % 2) hollowBegin(s, h, 'ring');
      else { h.volleys = 2; hollowBegin(s, h, 'quills'); }
    } else if (F.pattern % 2) hollowBegin(s, h, 'inner');
    else { h.volleys = 2; hollowBegin(s, h, 'quills'); }
  }

  // A blow of its, parried: its poise drops; at zero its guard breaks (stunned, double damage for a while)
  function parried(s, e) {
    if (e.poise === undefined || !e.alive) return;
    e.poise--;
    if (e.poise > 0) { PZ.Game.ev(s, 'poise', { x: e.x, y: e.y, id: e.id, left: e.poise }); return; }
    e.poise = POISE;
    e.state = 'move'; e.st = 0; e.cd = Math.max(e.cd, 0.5);
    e.stunT = 1.8; e.vulnT = 1.8;
    s.hitStop = Math.max(s.hitStop, 0.25);
    PZ.Game.ev(s, 'guardbreak', { x: e.x, y: e.y, id: e.id });
  }

  function allDead(s) {
    for (const u of s.bossUnits) if (u.alive) return false;
    return true;
  }

  function onBossDeath(s, e) {
    if (s.act === 2) {
      for (const u of s.bossUnits) if (u.alive && !u.enraged) {
        u.enraged = true;
        u.speed *= 1.3;
        PZ.Game.computeAtk(s, u);
        phaseTurn(s, u, 3, u.body === 'waking' ? 'THE WAKING RAGES' : 'THE STILL RAGES', 'it is alone now, and faster');
      }
      // both twins down: the squires scatter (no essence for stragglers)
      if (allDead(s)) for (const o of s.entities) if (o.alive && o.squire && o.team === 'enemy') { o.summoned = true; PZ.Game.kill(s, o, null); }
    }
    if (s.act === 1) {
      // her brood collapses
      for (const o of s.entities) if (o.alive && o.summoned && o.team === 'enemy') PZ.Game.kill(s, o, null);
    }
    if (s.act === 3) {
      // the Hollow falls: what it shed falls with it (no essence for stragglers)
      s.slowmoT = Math.max(s.slowmoT, 1.4);
      s.hitStop = Math.max(s.hitStop, 0.4);
      PZ.Game.ev(s, 'hollowdeath', { x: e.x, y: e.y, id: e.id, r: e.r });
      for (const o of s.entities) if (o.alive && o.shed && o.team === 'enemy') { o.summoned = true; PZ.Game.kill(s, o, null); }
    }
  }

  function update(s, wdt) {
    const G = PZ.Game;
    if (s.act === 1) {
      const m = s.bossUnits[0];
      if (!m.alive) return;
      if (!m.blastAtk) { m.blastAtk = m.atk; m.ringAtk = ringAtk(s); m.lurchAtk = lurchAtk(s); }
      if (m.phase === 1 && m.hp <= m.maxHp / 2) {
        m.phase = 2;
        phaseTurn(s, m, 2, 'SHE SCREAMS', 'and now she lurches at you');
      }
      // her blast close in, her ring from afar; once she screams, she lurches across the floor too
      const p = s.player;
      if (m.state === 'move' && m.cd <= 0 && !(m.stunT > 0) && p.alive) {
        const d = V.dist(p.x, p.y, m.x, m.y);
        const lurchP = Math.min(LURCH.max, LURCH.chance + LURCH.perCloseBlast * (m.closeBlasts || 0));
        if (m.phase === 2 && (d >= 300 || s.rng.chance(lurchP))) { m.closeBlasts = 0; bossBegin(s, m, m.lurchAtk, 'lurch'); }
        else if (d < 165) { m.closeBlasts = (m.closeBlasts || 0) + 1; bossBegin(s, m, m.blastAtk, 'blast'); }
        else if (d < 300) { m.closeBlasts = 0; bossBegin(s, m, m.ringAtk, 'ring'); }
      }
      m.summonT -= wdt;
      if (m.summonT <= 0 && m.state === 'move') {
        m.summonT = m.phase === 2 ? 2.6 : 3.3;
        for (const sx of [-1, 1]) {
          const a = m.facing + sx * 1.1;
          G.summonRat(s, m.x + Math.cos(a) * 75, m.y + Math.sin(a) * 75, 'enemy', m); // husks for you, no essence (no farm)
        }
      }
    } else if (s.act === 2) {
      // wounded twins turn a phase: the Waking throws its blades, the Still notices sooner
      const [wk, st] = s.bossUnits;
      if (wk.alive && !wk.woundTurn && wk.hp <= wk.maxHp * 0.6) { wk.woundTurn = true; phaseTurn(s, wk, 2, 'THE WAKING HUNGERS', 'it throws its blades now'); }
      if (st.alive && !st.woundTurn && st.hp <= st.maxHp / 2) { st.woundTurn = true; phaseTurn(s, st, 2, 'THE STILL STIRS', 'it notices you sooner'); }
      wakingUpdate(s);
      exchangeUpdate(s, wdt);
      // squires: fodder, and bodies for you
      if (allDead(s)) return; // no squires once both twins have fallen
      s.squireT = (s.squireT === undefined ? 3 : s.squireT) - wdt;
      if (s.squireT <= 0) {
        s.squireT = 7;
        let n = 0;
        for (const o of s.entities) if (o.alive && o.team === 'enemy' && !o.bossUnit) n++;
        if (n < 4) {
          const W = s.arena.W, H = s.arena.H, p = s.player;
          const corners = [[90, 90], [W - 90, 90], [90, H - 90], [W - 90, H - 90]];
          corners.sort((a, b) => V.dist(b[0], b[1], p.x, p.y) - V.dist(a[0], a[1], p.x, p.y));
          for (let i = 0; i < 2; i++) {
            const c = corners[i];
            const e = G.makeEntity(s, s.rng.pick(['rat', 'hound', 'leech']), c[0], c[1], 'enemy');
            G.computeAtk(s, e);
            e.cd = 1; e.squire = true; e.summoned = true; // bodies for you, but no essence: they never stop coming
            G.ev(s, 'summon', { x: e.x, y: e.y, id: e.id });
          }
        }
      }
    } else if (s.act === 3) {
      hollowUpdate(s, wdt);
    }
  }

  PZ.Bosses = { setup, update, updateStill, allDead, onBossDeath, parried, NAMES, SUBTITLES, DESCS, GRAB, BLINK };
})();
