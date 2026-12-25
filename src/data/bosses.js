// Boss scripts: the Ossuary Mother (act I), the Reaper & the Widow (act II), the Bone King (act III).
// (In code the act II twins keep their first names: the Waking is the Reaper, the Still is the Widow.)
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const B = PZ.BODIES;

  const NAMES = { 1: 'The Ossuary Mother', 2: 'The Reaper & the Widow', 3: 'The Bone King' };
  const SUBTITLES = { 1: 'she births the dead', 2: 'she moves when you look away', 3: 'all the dead kneel' };
  // codex lines
  const DESCS = {
    1: 'Her Rats leave husks. Other enemies join the fight. She blasts up close and fires rings from range. Below half HP, she lunges.',
    2: 'The Reaper moves when you move. The Widow moves when you stand still or aim away from her.',
    3: 'Only Royal hosts can hurt him. Parry all three blows to break his guard. When his crown falls, reach it first.',
  };
  // act III's boss is the Necromancer unless bal.finalBoss says 'king' (doors and the codex follow the switch)
  const NECRO_TXT = { name: 'The Necromancer', sub: 'the only living thing down here',
    desc: 'He keeps moving when you stop. Kill his carriers, then the King\'s steed, then the King, then him.' };
  const isNecro = () => PZ.BALANCE_BASE.finalBoss === 'necro';
  const KING_TXT = { name: NAMES[3], sub: SUBTITLES[3], desc: DESCS[3] };
  for (const [o, k] of [[NAMES, 'name'], [SUBTITLES, 'sub'], [DESCS, 'desc']]) Object.defineProperty(o, 3, { get: () => (isNecro() ? NECRO_TXT : KING_TXT)[k], enumerable: true });

  // ---------------------------------------------------------------- boss entrances
  // An entrance is a pre-roll: while s.intro is set, Game.step only runs its clock (nothing else moves, no time
  // passes, nothing can hurt you), so a floor starts its fight in the same state whether the entrance is watched,
  // skipped or off. Everything seen is the renderer's choreography over that still floor. len: the full cut;
  // from: where a repeat sighting starts; ready: the renderer has it (an entrance with nothing to show never starts).
  const INTRO = {
    mother: { len: 5.2, from: 1.9, ready: true },
    twins: { len: 4.6, from: 2.2, ready: true },
    necro: { len: 5.6, from: 2.3, ready: true },
    king: { len: 5.2, from: 2.6, ready: true },
  };
  const INTRO_SKIP = 0.25; // a press this soon after it starts doesn't skip (a key still down from the last floor)
  const introId = (s) => (s.act === 1 ? 'mother' : s.act === 2 ? 'twins' : s.bal.finalBoss === 'necro' ? 'necro' : 'king');
  // mode: run.intro, 'auto' (the full cut the first time you meet this boss, the short one after), 'full', 'short'
  // or 'off'; seen: run.introSeen, how often each entrance has played ({ id: n }, from the meta save)
  function introFor(s, mode, seen) {
    if (!s.boss || !mode || mode === 'off') return null;
    const id = introId(s), I = INTRO[id];
    if (!I || !I.ready) return null;
    const kind = mode === 'auto' ? (seen && seen[id] ? 'short' : 'full') : mode;
    const t0 = kind === 'short' ? I.from : 0;
    return { id, kind, t: t0, t0, len: I.len, skipFrom: t0 + INTRO_SKIP, skipped: false };
  }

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
      m.maxHp = m.hp = B.mother.hp; // (her HP lives in bodies.js)
      m.summonT = 2.5;
      m.phase = 1;
      m.ringNext = false;
      m.onStrikeEnd = (s, e) => {
        if (e.phase === 2 && extra && e.atk.kind === 'blast') {
          for (let i = 0; i < 10; i++) G.spawnProj(s, e.x, e.y, (i / 10) * V.TAU + s.t, 300, 7, 1, 'enemy', e.id, 90);
        }
        // the moment a lurch ends she charges her next attack: never a second lurch, but her blast close in, else her ring
        if (e.pattern === 'lurch' && e.alive && s.player.alive && !(e.stunT > 0)) {
          const near = V.dist(s.player.x, s.player.y, e.x, e.y) < 165;
          bossBegin(s, e, near ? e.blastAtk : e.ringAtk, near ? 'blast' : 'ring');
        }
      };
      s.bossUnits.push(m);
      // her first brood: the two rats that live through her entrance's slam (intro-mother.js) stand at her flanks,
      // where a brood rises, facing you. Here whether the entrance plays, is skipped or is off.
      for (const sx of [-1, 1]) {
        const a = m.facing + sx * 1.1, x = m.x + Math.cos(a) * 75, y = m.y + Math.sin(a) * 75;
        const r = G.makeEntity(s, 'rat', x, y, 'enemy', { facing: Math.atan2(s.player.y - y, s.player.x - x) });
        PZ.Physics.move(s, r, 0, 0);
        r.summoned = true; r.cd = 0.4; r.firstBrood = sx; // (summoned: no essence, and they fall with her, like any brood)
        G.computeAtk(s, r);
      }
    } else if (s.act === 2) {
      // the Waking moves with the world; the Still only while the world is frozen
      const wk = G.makeEntity(s, 'waking', W / 2 - 230, 210, 'enemy', { facing: Math.PI / 2 });
      wk.keyholder = true; wk.bossUnit = true; wk.scripted = true; wk.cd = 1.0;
      wk.onStrikeEnd = wakingStrikeEnd;
      const st = G.makeEntity(s, 'still', W / 2 + 230, 210, 'enemy', { facing: Math.PI / 2 });
      st.keyholder = true; st.bossUnit = true; st.still = true; st.frozen = true;
      st.grabT = 0; st.grabCd = 0; st.wakeIn = 2.0; // a moment's grace before it first stirs
      s.bossUnits.push(wk, st);
    } else if (s.bal.finalBoss === 'necro') {
      PZ.Necro.setup(s);
    } else {
      kingSetup(s);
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
  // begin a scripted boss attack
  function bossBegin(s, e, atk, pattern) {
    const p = s.player;
    e.atk = atk; e.pattern = pattern;
    PZ.Game.beginAttack(s, e, Math.atan2(p.y - e.y, p.x - e.x));
  }

  const motherWm = (s) => s.bal.windupMulByAct[1] * s.bal.motherWindupMul;
  // the Mother's lurch, unlocked when she screams: she throws her whole bulk along a line. It leads its aim
  // (where you are going, not where you are), so circling her doesn't dodge it.
  function lurchAtk(s) {
    return { kind: 'dash', dist: 300, width: 30, windup: 1.05 * motherWm(s), strike: 0.38, recover: 0.7, cd: 1.6, dmg: 2, knock: 380, pierce: true, lead: 0.35, turn: 4.0 };
  }
  // once she screams, any attack may be a lurch; dodging her blast by hugging her makes it likelier each time
  const LURCH = { chance: 0.3, perCloseBlast: 0.25, max: 0.85 };

  function ringAtk(s) {
    // longer than her close blast: escaping the band takes more travel than escaping the blast
    return { kind: 'ring', r0: 105, r1: 280, windup: 1.35 * motherWm(s), strike: 0.12, recover: 0.6, cd: 1.6, dmg: 2, knock: 320 };
  }

  // ------------------------------------------------------------------ act 2: the Reaper (Waking) & the Widow (Still)
  // The Waking moves with the world: it sweeps, charges, reaps after a charge, and (wounded) throws scythe
  // waves. The Still moves in inverted time: while you stand still it creeps, reaches, and if you stop
  // too often it flickers behind you; its grab tears you out of your body. It also moves whenever you look
  // away from it, so the Waking cannot be fought with your back to it. Every so often they exchange places.
  const GRAB = { reach: 30, windup: 0.55, knock: 300, creep: 190 };
  const BLINK = { at: 1.4, atWounded: 1.0, tell: 0.35, cd: 5, decay: 0.8 }; // stillness it needs to notice you
  const WATCH = { half: Math.PI / 3, pace: 1 }; // your view: this far either side of your aim, and it is stone; out of it, it creeps at this share of its pace
  const EXCHANGE = { every: 13, tell: 0.8 };

  function wakingAtk(s, e, name) {
    const wm = s.bal.reaperWindupMul * (e.enraged ? 0.75 : 1);
    switch (name) {
      case 'sweep': return { kind: 'arc', R: 118, half: 80 * Math.PI / 180, windup: 0.95 * wm, strike: 0.12, recover: 0.45, cd: 1.1, dmg: 2, knock: 320, lunge: 30 };
      case 'charge': return { kind: 'dash', dist: 340, width: 22, windup: 1.0 * wm, strike: 0.26, recover: 0.5, cd: 1.1, dmg: 2, knock: 300 };
      // after a charge (never the fight's first), if you're close: a full turn of the scythe
      case 'reap': return { kind: 'arc', R: 150, half: Math.PI, windup: Math.max(s.bal.reapMinWindup, 0.55 * wm), strike: 0.14, recover: 0.6, cd: 1.2, dmg: 2, knock: 360, lunge: 0 };
      // wounded, from range: a crescent of wide blades
      case 'wave': return { kind: 'shot', count: 5, spread: 0.24, range: 720, projSpeed: 320, projR: 11, windup: 0.9 * wm, strike: 0.05, recover: 0.35, cd: 1.6, dmg: 2, knock: 220 };
    }
  }
  function wakingBegin(s, e, name) {
    const p = s.player;
    e.atk = wakingAtk(s, e, name); e.pattern = name;
    PZ.Game.beginAttack(s, e, Math.atan2(p.y - e.y, p.x - e.x));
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
      // its first charge of the fight comes alone: you see the charge before you learn what can follow it
      e.charges = (e.charges || 0) + 1;
      if (e.charges > 1 && V.dist(p.x, p.y, e.x, e.y) - p.r - e.r < 150) wakingBegin(s, e, 'reap');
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

  // is the Still inside your view (the cone around where you aim)? No aim to go by counts as watching.
  function watched(s, st) {
    const p = s.player;
    if (p.aim === undefined) return true;
    return Math.abs(V.angDiff(p.aim, Math.atan2(st.y - p.y, st.x - p.x))) <= WATCH.half;
  }

  // The Still lives in inverted time: real time scaled by how frozen the world is. When you stand still
  // it creeps toward you and reaches; the moment you move (or hold Space) it is stone. But only while you
  // watch it: look away and it moves with the world as well, and a glance turns it back to stone, even
  // mid-reach. And up close it never sleeps: within reach of its hands it reaches in world time, watched or
  // not, moving or not; only stepping out of reach freezes it. Called every step.
  function updateStill(s, dt) {
    if (s.act !== 2 || !s.bossUnits) return;
    const st = s.bossUnits[1], p = s.player;
    if (!st || !st.alive || !p.alive || s.outcome) return;
    if (st.stunT > 0) { st.stunT -= dt; st.frozen = true; st.unseen = false; return; } // rearing in a phase turn
    // possession and ejection slow-motion are not you standing still; and it turns to stone the instant
    // you move (keyed to the time you ask for, not the time still ramping up)
    const kStill = s.possessT > 0 || s.slowmoT > 0 || s.tsTarget > 0.2 ? 0 : Math.max(0, 1 - s.timeScale);
    st.unseen = !watched(s, st);
    const kSeen = st.unseen ? s.timeScale : 0;
    const dNear = V.dist(p.x, p.y, st.x, st.y) - p.r - st.r;
    const kNear = dNear < GRAB.reach + 12 ? s.timeScale : 0; // within reach of its hands (its tear range)
    const k = Math.max(kStill, kSeen, kNear);
    st.frozen = k < 0.2;
    // how much you have been standing still lately: it builds while you stop, ebbs while you move
    if (kStill <= 0) st.stillFor = Math.max(0, (st.stillFor || 0) - dt * BLINK.decay);
    const sdt = dt * k;
    if (sdt <= 0) return;
    if (st.wakeIn > 0) { st.wakeIn -= sdt; return; }
    st.stillFor = (st.stillFor || 0) + dt * kStill;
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
      // (a glint before its hands close, as every blow has: a parry refuses it)
      if (s.bal.parryCue && !st.glinted && d < GRAB.reach + 12 && (GRAB.windup - st.grabT) / mul <= s.bal.parryCueLead) { st.glinted = true; G.ev(s, 'glint', { x: st.x, y: st.y, id: st.id, r: st.r }); }
      if (st.grabT >= GRAB.windup) {
        st.grabT = 0; st.grabCd = 1.0;
        const torn = d < GRAB.reach + 12;
        G.ev(s, 'grab', { x: st.x + Math.cos(a) * st.r, y: st.y + Math.sin(a) * st.r, ang: a, id: st.id, torn: torn && p.body !== 'spirit' });
        if (torn) G.damage(s, p, Math.max(1, p.hp), st, Math.cos(a), Math.sin(a), GRAB.knock, { cause: 'the Widow' });
      }
      return;
    }
    if (d < GRAB.reach && !(st.grabCd > 0)) { st.grabT = 1e-4; st.glinted = false; G.ev(s, 'grabwindup', { x: st.x, y: st.y, id: st.id }); return; }
    if (st.stillFor >= (wounded ? BLINK.atWounded : BLINK.at) && !(st.blinkCd > 0) && d > GRAB.reach + 60) {
      // behind you: on your far side from where it stands now
      const r = p.r + st.r + GRAB.reach * 0.6;
      const bx = V.clamp(p.x + Math.cos(a) * r, st.r + 20, s.arena.W - st.r - 20), by = V.clamp(p.y + Math.sin(a) * r, st.r + 20, s.arena.H - st.r - 20);
      st.blink = { x: bx, y: by, t: 0 };
      G.ev(s, 'blinkwindup', { x: bx, y: by, id: st.id });
      return;
    }
    if (kStill < 0.2 && kSeen < 0.2) return; // awake only because you are close: it reaches, it does not creep
    const step = GRAB.creep * mul * (wounded ? 1.3 : 1) * (kStill >= kSeen ? 1 : WATCH.pace) * sdt;
    PZ.Physics.move(s, st, Math.cos(a) * step, Math.sin(a) * step);
    st.dist += step;
    st.creepSoundT = (st.creepSoundT || 0) - sdt;
    if (st.creepSoundT <= 0) { st.creepSoundT = 0.45; G.ev(s, 'creep', { x: st.x, y: st.y, id: st.id }); }
  }

  // ------------------------------------------------------------------ act 3: the Bone King
  // Three forms.
  //  ENTHRONED: he never moves. His ward turns every blow but a royal one: his court kneels at his feet, two
  //   standing at a time; kill one and wear it, and your blows reach him. Or parry his lance home. He names
  //   decrees that raise bone from the flagstones, hurls his lance, and sends a wave that makes you KNEEL
  //   (rooted, with time flowing) unless you parry it.
  //  RISEN: a duelist. His sentence is three blows (cut, counter-cut, cleave); he does not reel from one
  //   parried blow, but parrying all three breaks his guard. Far off he thrusts, or throws a crown of blades
  //   that come back to him.
  //  UNTHRONED: a beast of bone. It pounces, mauls, shrieks a storm of shards, and charges wall to wall:
  //   lure it into a pillar and the pillar breaks, and so does the beast, for a moment. At its last wound it
  //   falls and crawls for its crown. Strike it, or reach the crown first; if it gets there, it rises once.
  const KING = {
    seat: { x: 640, y: 122 },
    seats: [[452, 230], [562, 250], [718, 250], [828, 230]],
    court: ['warden', 'brute', 'lancer', 'archer'],
    standing: 2, // royals on their feet at once
    rekneel: 5, // world s after the court falls short (a royal husk crumbled unused) before a new royal kneels
    raise: 1.2, // world s before a kneeling royal rises to fill the standing court
    tile: 160, cols: 8, rows: 5, // the flagstones his decrees use
    fuse: 1.25, // world s from a decree's marking to its spikes
    decreeEvery: [0, 5.0, 6.5, 7.0], // by form; the beast's are always SEIZE THEM, and come without a cast
    levyEvery: 11, levyCap: 3, levyCapBeast: 4, levyBodies: ['rat', 'hound', 'rat', 'leech'],
    wave: { speed: 250, band: 48, root: 1.0 },
    crack: { fuse: 0.6, w: 30 },
    crawl: { speed: 120, revive: 0.3, away: 260, roll: 0.7 }, // at its last wound the crown rolls `away` from you, past it
    maxProjs: 60, // shards, blades and storms never flood the floor
    thrustFollow: true, // the risen King's thrust (the old fight only: the Necromancer's King burrows instead) ends in his next attack at once: the sentence close in, else his blades
  };
  const FORM_LINES = {
    2: ['THE KING RISES', 'parry all three blows to break his guard'],
    3: ['THE CROWN FALLS', 'lure the steed into a pillar to stun it'],
  };
  const DECREES = {
    rows: 'BY RANK', checker: 'BY HALVES', hunt: 'SEIZE THEM', cross: 'NO QUARTER',
  };
  const FORM_NAMES = ['', 'enthroned', 'risen', 'unthroned'];

  function kingAtk(s, name) {
    const wm = s.bal.kingWindupMul * (s.necro ? PZ.Necro.NECRO.champWindup : 1), D = Math.PI / 180; // (the Necromancer's champions: their own pace)
    switch (name) {
      case 'lance': return { kind: 'shot', count: 1, projSpeed: 560, projR: 13, range: 1100, windup: 0.95 * wm, strike: 0.05, recover: 0.45, cd: 1.5, dmg: 2, knock: 300, lead: 0.25, turn: 3.2 };
      case 'kneel': return { kind: 'cast', windup: 1.0 * wm, strike: 0.1, recover: 0.5, cd: 0.6 };
      case 'decree': return { kind: 'cast', windup: 0.55 * wm, strike: 0.05, recover: 0.25, cd: 0.4 };
      case 'cut': return { kind: 'arc', R: 190, half: 72 * D, windup: 0.85 * wm, strike: 0.14, recover: 0.3, cd: 1.1, dmg: 1, knock: 380, lunge: 40 };
      case 'counter': return { kind: 'arc', R: 190, half: 72 * D, windup: 0.55 * wm, strike: 0.14, recover: 0.3, cd: 1.1, dmg: 1, knock: 380, lunge: 30 };
      case 'cleave': return { kind: 'cleave', dist: 420, width: 40, windup: 0.7 * wm, strike: 0.12, recover: 0.8, cd: 1.3, dmg: 2, knock: 420 };
      case 'thrust': return { kind: 'dash', dist: 420, width: 26, windup: 0.8 * wm, strike: 0.26, recover: 0.6, cd: 1.2, dmg: 2, knock: 320, pierce: true, lead: 0.3, turn: 3.5 };
      case 'blades': return { kind: 'cast', windup: 0.9 * wm, strike: 0.1, recover: 0.6, cd: 1.2, ring: 8 };
      case 'burrow': { const U = PZ.Necro.NECRO.burrow; return { kind: 'cast', windup: U.windup * wm, strike: U.under, recover: U.rise, cd: 0, dmg: 0 }; } // (only the Necromancer's King: see necromancer.js)
      case 'pounce': case 'pounce2': {
        const a = { kind: 'dash', dist: 300, width: 24, windup: (name === 'pounce' ? 0.55 : 0.4) * wm, strike: 0.2, recover: 0.15, cd: 0.9, dmg: 2, knock: 300, lead: 0.2, turn: 5 };
        if (s.necro) { const C = PZ.Necro.NECRO.pounce; a.windup *= C.windupMul; a.strike = C.strike; a.lock = C.lock; } // (his steed's: see NECRO.pounce)
        return a;
      }
      case 'maul': return { kind: 'arc', R: 120, half: 65 * D, windup: 0.55 * wm, strike: 0.1, recover: 0.55, cd: 1.2, dmg: 1, knock: 320, lunge: 50 };
      case 'charge': {
        const a = { kind: 'dash', dist: 760, width: 30, windup: 0.9 * wm, strike: 0.5, recover: 0.6, cd: 1.0, dmg: 2, knock: 420, pierce: true, lead: 0.15, turn: 3 };
        if (s.necro) { const C = PZ.Necro.NECRO.charge; a.windup *= C.windupMul; a.strike = C.strike; a.lock = C.lock; } // (his steed's: see NECRO.charge)
        return a;
      }
      case 'storm': return { kind: 'cast', windup: 0.7 * wm, strike: 0.1, recover: 0.5, cd: 1.0, ring: 16 };
    }
  }
  function kingBegin(s, h, name) { bossBegin(s, h, kingAtk(s, name), name); }

  // his body changes with his form (the renderer rebuilds its rig when the body does)
  function swapBody(s, h, body) {
    h.body = body; h.def = B[body]; h.r = h.def.r; h.speed = h.def.speed;
    h.state = 'move'; h.st = 0;
    PZ.Game.computeAtk(s, h);
  }

  function kingSetup(s) {
    const G = PZ.Game;
    const h = G.makeEntity(s, 'king', KING.seat.x, KING.seat.y, 'enemy', { facing: Math.PI / 2 });
    h.keyholder = true; h.bossUnit = true; h.scripted = true;
    h.anchored = true; h.royalWard = true; h.hpFloor = 1; // he cannot die before the beast
    h.maxHp = h.hp = Math.round(B.king.hp * (s.bal.finalHpMul || 1));
    h.onStrike = kingStrike; h.onStrikeEnd = kingStrikeEnd;
    h.cd = 1.6;
    s.bossUnits.push(h);
    s.king = {
      form: 1, n: 0, decrees: [], cracks: [], wave: null, crown: null, crawl: false, revived: false, punish: false,
      decreeT: 3.0, levyT: 7, courtT: 0, raiseT: 0,
      seats: KING.seats.map(([x, y], i) => ({ x, y, body: KING.court[i], unit: null })),
    };
    for (const seat of s.king.seats) seatRoyal(s, seat);
    raiseRoyal(s); raiseRoyal(s);
    // you arrive whole: the last fight is decided here, not by the chip damage of the floor before
    const p = s.player;
    if (p && p.body !== 'spirit' && p.hp < p.maxHp) { p.hp = p.maxHp; G.ev(s, 'heal', { id: p.id, x: p.x, y: p.y }); }
  }

  // ---- the court
  function seatRoyal(s, seat) {
    const G = PZ.Game;
    const e = G.makeEntity(s, seat.body, seat.x, seat.y, 'enemy', { facing: Math.PI / 2 });
    G.applyElite(e, 'royal');
    G.computeAtk(s, e);
    e.kneel = true; e.summoned = true; e.cd = 1; // no essence: the court never ends
    e.slowWindup = 1.3; // the court is the key to him, not the threat: its blows are slow to read
    seat.unit = e;
    G.ev(s, 'courtkneel', { x: e.x, y: e.y, id: e.id });
    return e;
  }
  function raiseRoyal(s) {
    for (const seat of s.king.seats) {
      const e = seat.unit;
      if (e && e.alive && e.kneel) { e.kneel = false; e.asleep = false; e.cd = 0.8; PZ.Game.ev(s, 'courtrise', { x: e.x, y: e.y, id: e.id }); return true; }
    }
    return false;
  }
  // keep four royals in the hall (standing, kneeling, as husks, or worn by you) and two of them standing
  function courtUpdate(s, wdt) {
    const K = s.king;
    let total = 0, standing = 0, kneeling = 0;
    for (const seat of K.seats) if (seat.unit && !seat.unit.alive) seat.unit = null;
    for (const e of s.entities) {
      if (!e.alive || !e.royal) continue;
      total++;
      if (e.team === 'enemy') { if (e.kneel) kneeling++; else standing++; }
    }
    for (const hk of s.husks) if (hk.elite === 'royal') total++;
    if (total < K.seats.length) {
      K.courtT += wdt;
      if (K.courtT >= KING.rekneel) {
        K.courtT = 0;
        for (const seat of K.seats) if (!seat.unit) { seatRoyal(s, seat); break; }
      }
    } else K.courtT = 0;
    if (standing < KING.standing && kneeling > 0) {
      K.raiseT += wdt;
      if (K.raiseT >= KING.raise) { K.raiseT = 0; raiseRoyal(s); }
    } else K.raiseT = 0;
  }

  // ---- decrees: flagstones marked, then bone erupts from them
  function tileOf(x, y) {
    const c = V.clamp(Math.floor(x / KING.tile), 0, KING.cols - 1), r = V.clamp(Math.floor(y / KING.tile), 0, KING.rows - 1);
    return r * KING.cols + c;
  }
  // mark flagstones on `list` (the King's hall, or the halls above it in act III)
  function makeDecree(s, list, kind, hall) {
    const p = s.player;
    const tiles = new Uint8Array(KING.cols * KING.rows);
    const pt = tileOf(p.x, p.y), pc = pt % KING.cols, pr = (pt / KING.cols) | 0;
    const par = s.rng.chance(0.5) ? 1 : 0;
    for (let r = 0; r < KING.rows; r++) {
      for (let c = 0; c < KING.cols; c++) {
        let on = false;
        if (kind === 'rows') on = r % 2 === par;
        else if (kind === 'checker') on = (r + c) % 2 === par;
        else if (kind === 'hunt') on = Math.abs(r - pr) <= 1 && Math.abs(c - pc) <= 1;
        else if (kind === 'cross') on = r === pr || c === pc;
        tiles[r * KING.cols + c] = on ? 1 : 0;
      }
    }
    list.push({ tiles, t: 0, fuse: KING.fuse, kind });
    PZ.Game.ev(s, 'decree', { kind, title: DECREES[kind], hall: !!hall });
  }
  function decree(s, kind) { makeDecree(s, s.king.decrees, kind); }
  // a decree's fuse burns down in world time; then bone erupts and wounds whoever stands on its stones
  function fireDecrees(s, list, wdt, dmg) {
    const G = PZ.Game;
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      d.t += wdt;
      if (d.t < d.fuse) continue;
      list.splice(i, 1);
      G.ev(s, 'spikes', { tiles: d.tiles });
      for (let j = 0, n = s.entities.length; j < n; j++) {
        const e = s.entities[j];
        if (!e.alive || e.def.boss || !d.tiles[tileOf(e.x, e.y)]) continue;
        G.damage(s, e, dmg, null, 0, -1, 140, { team: 'enemy', cause: 'a decree' });
      }
    }
  }
  // Act III's ordinary floors: the King's decrees reach the halls above his. Now and then flagstones are
  // marked and erupt, for everyone standing on them (his subjects too).
  function hallSetup(s) {
    s.hall = { decrees: [], t: s.bal.hallDecreeFirst };
  }
  function hallUpdate(s, wdt) {
    const H = s.hall;
    fireDecrees(s, H.decrees, wdt, s.bal.hallDecreeDmg);
    if (!s.player.alive) return;
    H.t -= wdt;
    if (H.t > 0) return;
    H.t = s.bal.hallDecreeEvery;
    const kinds = s.bal.hallDecreeKinds;
    makeDecree(s, H.decrees, s.rng.weighted(Object.keys(kinds), (k) => kinds[k]), true);
  }
  function hazardsUpdate(s, wdt) {
    const G = PZ.Game, K = s.king;
    fireDecrees(s, K.decrees, wdt, 2);
    for (let i = K.cracks.length - 1; i >= 0; i--) {
      const c = K.cracks[i];
      c.t += wdt;
      if (c.t < c.fuse) continue;
      K.cracks.splice(i, 1);
      G.ev(s, 'crackburst', { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, w: c.w });
      for (let j = 0, n = s.entities.length; j < n; j++) {
        const e = s.entities[j];
        if (!e.alive || e.def.boss || !V.circleInCapsule(e.x, e.y, e.r, c.x0, c.y0, c.x1, c.y1, c.w)) continue;
        G.damage(s, e, 1, null, 0, -1, 160, { team: 'enemy', cause: 'a crack' });
      }
    }
    // KNEEL: a wave rolls out from the throne; it roots whoever it passes, unless they parry it
    const w = K.wave;
    if (w) {
      w.r += KING.wave.speed * wdt;
      const p = s.player, h = s.bossUnits[0];
      if (!w.done && p.alive) {
        const d = V.dist(p.x, p.y, w.x, w.y);
        if (d <= w.r + p.r && d >= w.r - KING.wave.band - p.r) {
          const a = Math.atan2(p.y - w.y, p.x - w.x);
          if (p.parryT > 0) {
            // refused: a parried blow (the King reels on his throne)
            w.done = true;
            G.damage(s, p, 1, h, Math.cos(a), Math.sin(a), 0, { cause: 'the King' });
            if (h.alive) h.stunT = Math.max(h.stunT || 0, 1.5 + G.stunAdd(s));
            G.ev(s, 'refuse', { x: p.x, y: p.y, id: p.id });
          } else if (!(p.invuln > 0)) {
            w.done = true;
            s.kneelT = KING.wave.root;
            p.vx = p.vy = 0;
            K.punish = true; // and his lance follows
            if (h.alive && h.state === 'move') h.cd = Math.min(h.cd, 0.15);
            G.ev(s, 'kneel', { x: p.x, y: p.y, id: p.id });
          }
        }
      }
      if (w.r > 1600) K.wave = null;
    }
  }

  // the levy: bodies rise at the hall's edges (fodder, and bodies for you; no essence)
  function levyUpdate(s, wdt, now) {
    const G = PZ.Game, K = s.king, p = s.player;
    K.levyT -= wdt;
    if (K.levyT > 0 && !now) return;
    K.levyT = KING.levyEvery;
    let n = G.pendingRaises(s, (r) => r.opts.levy);
    for (const e of s.entities) if (e.alive && e.levy) n++;
    const cap = K.form >= 3 ? KING.levyCapBeast : KING.levyCap;
    const far = s.arena.spawnCells.filter((c) => c.y > 300 && V.dist(c.x, c.y, p.x, p.y) > 360);
    for (let i = 0; i < 2 && n < cap && far.length; i++, n++) {
      const c = s.rng.pick(far);
      G.raise(s, s.rng.pick(KING.levyBodies), c.x, c.y, 'enemy', { summoned: true, levy: true, init: (e) => { e.cd = 1; e.levy = true; } });
    }
  }

  // ---- his blows (at strike start) and what follows them (at strike end)
  function kingStrike(s, h) {
    const G = PZ.Game, K = s.king;
    switch (h.pattern) {
      case 'burrow': PZ.Necro.goUnder(s, h); break;
      case 'decree': {
        if (K.form === 1) {
          decree(s, s.rng.pick(['rows', 'checker', 'hunt', 'cross']));
          if (s.bal.bossExtraPattern) decree(s, 'hunt'); // Grave 6: two at once
        } else decree(s, s.rng.chance(0.5) ? 'hunt' : 'cross');
        break;
      }
      case 'kneel':
        K.wave = { x: h.x, y: h.y, r: h.r, done: false };
        G.ev(s, 'kneelwave', { x: h.x, y: h.y });
        break;
      case 'lance':
        for (let i = s.projs.length - 1; i >= 0; i--) { const pr = s.projs[i]; if (pr.ownerId === h.id && !pr.lance) { pr.lance = true; break; } }
        break;
      case 'cleave': {
        const a = h.atk, ca = Math.cos(h.adir), sa = Math.sin(h.adir);
        const x0 = h.x, y0 = h.y, x1 = V.clamp(h.x + ca * a.dist, 10, s.arena.W - 10), y1 = V.clamp(h.y + sa * a.dist, 10, s.arena.H - 10);
        for (let j = 0, n = s.entities.length; j < n; j++) {
          const t = s.entities[j];
          if (!G.canHit(h.team, h.id, t) || !V.circleInCapsule(t.x, t.y, t.r, x0, y0, x1, y1, a.width)) continue;
          G.damage(s, t, a.dmg, h, ca, sa, a.knock, { atk: true });
          if (h.state !== 'strike') break; // parried hard enough to break his guard
        }
        // the cleave leaves a crack in the floor that bursts a moment later (Grave 6: it forks)
        K.cracks.push({ x0, y0, x1, y1, w: KING.crack.w, t: 0, fuse: KING.crack.fuse });
        if (s.bal.bossExtraPattern) {
          for (const sd of [-1, 1]) {
            const fa = h.adir + sd * 0.6;
            K.cracks.push({ x0: x1, y0: y1, x1: V.clamp(x1 + Math.cos(fa) * 260, 10, s.arena.W - 10), y1: V.clamp(y1 + Math.sin(fa) * 260, 10, s.arena.H - 10), w: KING.crack.w, t: -0.15, fuse: KING.crack.fuse });
          }
        }
        G.ev(s, 'cleave', { x0, y0, x1, y1 });
        break;
      }
      case 'blades': case 'storm': {
        const n = h.atk.ring, blades = h.pattern === 'blades';
        for (let i = 0; i < n && s.projs.length < KING.maxProjs; i++) {
          const pr = G.spawnProj(s, h.x, h.y, (i / n) * V.TAU + s.t, blades ? 330 : 280, blades ? 9 : 7, 1, 'enemy', h.id, blades ? 160 : 90);
          if (blades) { pr.life = 1.6; pr.ret = 0.8; pr.pierce = true; pr.phase = true; pr.blade = true; } // out, then home
        }
        G.ev(s, blades ? 'blades' : 'shriek', { x: h.x, y: h.y, id: h.id });
        break;
      }
    }
  }
  function kingStrikeEnd(s, h) {
    const G = PZ.Game, K = s.king;
    if (!h.alive) return;
    if (h.pattern === 'burrow') { PZ.Necro.surface(s, h); return; }
    if (h.pattern === 'cleave') { h.poise = undefined; h.noReel = false; } // the sentence is over
    if (h.stunT > 0) return; // reeling (or broken): nothing chains
    switch (h.pattern) {
      case 'cut': kingBegin(s, h, 'counter'); break;
      case 'counter': kingBegin(s, h, 'cleave'); break;
      case 'thrust': { // like the Mother's lurch: no breather after it
        if (!KING.thrustFollow || !s.player.alive) break;
        const p = s.player, d = V.dist(p.x, p.y, h.x, h.y) - p.r - h.r;
        if (d < 170) { h.poise = 3; h.noReel = true; kingBegin(s, h, 'cut'); } else kingBegin(s, h, 'blades');
        break;
      }
      case 'pounce': case 'pounce2':
        if (h.pounces > 0) { h.pounces--; kingBegin(s, h, 'pounce2'); }
        else { G.blast(s, h.x, h.y, 120, 2, 300, h, 'enemy', h.id); G.ev(s, 'beastland', { x: h.x, y: h.y }); }
        break;
      case 'charge': {
        if (!h.colHit) break;
        // into a pillar: it breaks, and so does the beast for a moment; a bare wall only dazes it
        let hit = null;
        for (const ob of s.arena.obstacles) if (ob.breakable && V.dist(ob.x, ob.y, h.x, h.y) < ob.r + h.r + 8) { hit = ob; break; }
        if (hit) {
          PZ.Arena.removeObstacle(s.arena, hit);
          h.stunT = 1.5 + PZ.Game.stunAdd(s); h.dazed = true;
          s.hitStop = Math.max(s.hitStop, 0.18);
          G.ev(s, 'pillarbreak', { x: hit.x, y: hit.y, r: hit.r, ang: h.adir });
        } else {
          h.stunT = 0.8 + PZ.Game.stunAdd(s); h.dazed = true;
          G.ev(s, 'beastdazed', { x: h.x, y: h.y, id: h.id });
        }
        break;
      }
    }
  }

  // ---- form turns
  function kingForm2(s, h) {
    const G = PZ.Game, K = s.king;
    K.form = 2;
    swapBody(s, h, 'kingRisen');
    h.anchored = false; h.royalWard = false; h.poise = undefined; h.noReel = false;
    // the court kneels and crumbles: their bodies are yours to take
    for (let i = 0, n = s.entities.length; i < n; i++) { const e = s.entities[i]; if (e.alive && e.royal && e.team === 'enemy') { e.kneel = false; G.kill(s, e, null); } }
    // the throne bursts
    const T = s.arena.throne || KING.seat;
    for (let i = 0; i < 14 && s.projs.length < KING.maxProjs; i++) G.spawnProj(s, T.x, T.y, Math.PI * (i / 13), 300, 7, 1, 'enemy', h.id, 120);
    G.ev(s, 'throneburst', { x: T.x, y: T.y });
    K.decreeT = 4;
    phaseTurn(s, h, 2, FORM_LINES[2][0], FORM_LINES[2][1]);
  }
  function kingForm3(s, h) {
    const G = PZ.Game, K = s.king;
    K.form = 3;
    swapBody(s, h, 'kingBeast');
    h.poise = undefined; h.noReel = false; h.vulnT = 0;
    h.hpFloor = 0; h.lastStand = true; // its last wound does not kill it: it crawls
    K.decrees.length = 0; K.decreeT = 3;
    K.crown = { x: h.x, y: h.y, x0: h.x, y0: h.y, tx: s.arena.W / 2, ty: s.arena.H / 2 + 30, t: 0, roll: 1.2, worn: false };
    G.ev(s, 'crownfall', { x: h.x, y: h.y });
    levyUpdate(s, 0, true);
    phaseTurn(s, h, 3, FORM_LINES[3][0], FORM_LINES[3][1]);
  }
  // its last wound: it falls and crawls for its crown (called by damage)
  function crawl(s, h) {
    const K = s.king;
    if (!K || !h.alive) return;
    K.crawl = true;
    h.scriptMove = true; h.state = 'move'; h.st = 0; h.vulnT = 0;
    if (!K.crown) K.crown = { x: s.arena.W / 2, y: s.arena.H / 2 + 30, t: 9, roll: 1, worn: false };
    // it calls its crown: the crown rolls out past it, away from you, so you must chase it down or outrun it
    // (of 16 spots around it, the one farthest from you, kept inside the hall)
    const p = s.player, c = K.crown;
    c.x0 = c.x; c.y0 = c.y; c.t = 0; c.roll = KING.crawl.roll;
    let bd = -1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * V.TAU;
      const x = V.clamp(h.x + Math.cos(a) * KING.crawl.away, 90, s.arena.W - 90), y = V.clamp(h.y + Math.sin(a) * KING.crawl.away, 140, s.arena.H - 90);
      const d = V.dist(x, y, p.x, p.y);
      if (d > bd) { bd = d; c.tx = x; c.ty = y; }
    }
    phaseTurn(s, h, 4, 'IT CRAWLS FOR THE CROWN', 'kill it, or reach the crown first');
  }
  function crawlUpdate(s, h, wdt) {
    const G = PZ.Game, K = s.king, c = K.crown, p = s.player;
    // you reach the crown: the dead kneel
    if (p.alive && V.dist(p.x, p.y, c.x, c.y) < p.r + 18) {
      c.worn = true;
      G.ev(s, 'crowned', { x: c.x, y: c.y, id: p.id });
      G.kill(s, h, p, 'the crown');
      return;
    }
    if (h.stunT > 0) { h.stunT -= wdt; return; }
    const d = V.dist(h.x, h.y, c.x, c.y);
    if (d < h.r + 14) {
      // it gets there first: crowned again, once
      K.crawl = false; K.revived = true; K.crown = null;
      h.scriptMove = false; h.lastStand = false;
      h.hp = Math.max(1, Math.round(h.maxHp * KING.crawl.revive));
      G.ev(s, 'crownrise', { x: h.x, y: h.y, id: h.id });
      h.recrowned = true;
      phaseTurn(s, h, 5, 'HE IS CROWNED AGAIN', '');
      return;
    }
    const a = Math.atan2(c.y - h.y, c.x - h.x), step = KING.crawl.speed * wdt;
    h.facing = a; h.vx = Math.cos(a) * KING.crawl.speed; h.vy = Math.sin(a) * KING.crawl.speed;
    PZ.Physics.move(s, h, Math.cos(a) * step, Math.sin(a) * step);
    h.dist += step;
  }

  function kingUpdate(s, wdt) {
    const K = s.king, h = s.bossUnits[0], p = s.player;
    if (!h || !h.alive) return;
    if (h.vulnT > 0) h.vulnT -= wdt;
    if (h.dazed && !(h.stunT > 0)) h.dazed = false; // (the beast's daze is drawn while it lasts)
    if (K.form === 1 && h.hp <= h.maxHp * 2 / 3) kingForm2(s, h);
    if (K.form === 2 && h.hp <= h.maxHp / 3) kingForm3(s, h);
    hazardsUpdate(s, wdt);
    if (K.form === 1) courtUpdate(s, wdt);
    levyUpdate(s, wdt);
    K.decreeT -= wdt;
    if (K.crown && !K.crown.worn && K.crown.t < K.crown.roll) {
      // rolling to the middle of the hall
      K.crown.t += wdt;
      const k = V.ease.outCubic(Math.min(1, K.crown.t / K.crown.roll));
      K.crown.x = V.lerp(K.crown.x0, K.crown.tx, k); K.crown.y = V.lerp(K.crown.y0, K.crown.ty, k);
    }
    if (K.crawl) { crawlUpdate(s, h, wdt); return; }
    // the beast still decrees: SEIZE THEM, with no cast to warn of it (the marked stones are warning enough)
    if (K.form === 3 && K.decreeT <= 0) { K.decreeT = KING.decreeEvery[3]; decree(s, 'hunt'); }
    // choose and begin his next pattern (the generic AI only moves him)
    if (h.state !== 'move' || h.cd > 0 || h.stunT > 0 || !p.alive) return;
    const d = V.dist(p.x, p.y, h.x, h.y) - p.r - h.r;
    K.n++;
    if (K.form === 1) {
      if (K.punish) { K.punish = false; kingBegin(s, h, 'lance'); return; }
      if (K.decreeT <= 0 && !K.wave) { K.decreeT = KING.decreeEvery[1]; kingBegin(s, h, 'decree'); return; }
      if (!K.wave && K.n % 5 === 0) { kingBegin(s, h, 'kneel'); return; }
      kingBegin(s, h, 'lance');
    } else if (K.form === 2) {
      if (K.decreeT <= 0) { K.decreeT = KING.decreeEvery[2]; kingBegin(s, h, 'decree'); return; }
      if (d < 170) { h.poise = 3; h.noReel = true; kingBegin(s, h, 'cut'); return; } // the sentence
      kingBegin(s, h, d > 300 && K.n % 3 ? 'thrust' : 'blades');
    } else {
      if (K.n % 3 === 0) { kingBegin(s, h, 'storm'); return; } // the shriek, near or far: it breaks up a maul-trade
      if (d < 100) { kingBegin(s, h, 'maul'); return; }
      if (K.n % 3 === 2 || d >= 360) { kingBegin(s, h, 'charge'); return; }
      h.pounces = s.bal.bossExtraPattern ? 4 : 3;
      kingBegin(s, h, 'pounce');
    }
  }

  // A parried blow of a boss with poise (the risen King's sentence): poise drops; at zero his guard breaks
  function parried(s, e) {
    if (e.poise === undefined || !e.alive) return;
    e.poise--;
    if (e.poise > 0) { PZ.Game.ev(s, 'poise', { x: e.x, y: e.y, id: e.id, left: e.poise }); return; }
    e.poise = undefined; e.noReel = false;
    e.state = 'move'; e.st = 0; e.cd = Math.max(e.cd, 0.5);
    e.stunT = 2.0 + PZ.Game.stunAdd(s); e.vulnT = 2.0;
    s.hitStop = Math.max(s.hitStop, 0.25);
    PZ.Game.ev(s, 'guardbreak', { x: e.x, y: e.y, id: e.id });
  }

  // the boss bar's form label, and the hint line
  function label(s) {
    if (s.necro) return PZ.Necro.label(s);
    if (s.act !== 3 || !s.king || allDead(s)) return '';
    return ' · ' + (s.king.crawl ? 'crawling' : FORM_NAMES[s.king.form]);
  }
  function hint(s) {
    if (s.necro) return PZ.Necro.hint(s);
    const K = s.king;
    if (!K) return '';
    if (K.crawl) return 'Kill it, or reach the crown first';
    if (K.form === 1) return 'Only Royal hosts can hurt him · kill his court for their husks';
    if (K.form === 2) return 'Parry all three blows to break his guard';
    return 'Lure the steed into a pillar to stun it';
  }

  function allDead(s) {
    for (const u of s.bossUnits) if (u.alive) return false;
    return true;
  }

  // the boss bar: [hp, max] (every boss unit's together; the Necromancer's fight says whose)
  function bar(s) {
    if (s.necro) return PZ.Necro.bar(s);
    let hp = 0, mx = 0;
    for (const u of s.bossUnits) { hp += Math.max(0, u.alive ? u.hp : 0); mx += u.maxHp; }
    return [hp, mx];
  }
  // who the fight is with now (the sim bot's focus)
  function focus(s) {
    if (s.necro) return PZ.Necro.focus(s);
    return s.bossUnits.find((e) => e.alive) || null;
  }

  function onBossDeath(s, e) {
    if (s.necro) { PZ.Necro.onDeath(s, e); return; }
    if (s.act === 2) {
      for (const u of s.bossUnits) if (u.alive && !u.enraged) {
        u.enraged = true;
        u.speed *= 1.3;
        PZ.Game.computeAtk(s, u);
        phaseTurn(s, u, 3, u.body === 'waking' ? 'THE REAPER RAGES' : 'THE WIDOW RAGES', u.body === 'waking' ? 'it is faster' : 'she is faster');
      }
      // both twins down: the squires scatter (no essence for stragglers)
      if (allDead(s)) { for (const o of s.entities) if (o.alive && o.squire && o.team === 'enemy') { o.summoned = true; PZ.Game.kill(s, o, null); } PZ.Game.cancelRaises(s, (r) => r.team === 'enemy'); }
    }
    if (s.act === 1) {
      // her brood collapses, and her helpers with it (a Bomb among them doesn't explode: she is dead, you have won)
      for (const o of s.entities) if (o.alive && o.summoned && o.team === 'enemy') { if (o.helper) o.noDeathBlast = true; PZ.Game.kill(s, o, null); }
      PZ.Game.cancelRaises(s, (r) => r.team === 'enemy');
    }
    if (s.act === 3) {
      // the King falls: THE DEAD KNEEL. Everything left in the hall kneels and crumbles (no essence for
      // stragglers), his hazards end, and his shards fall out of the air.
      s.slowmoT = Math.max(s.slowmoT, 1.4);
      s.hitStop = Math.max(s.hitStop, 0.4);
      PZ.Game.ev(s, 'kingdeath', { x: e.x, y: e.y, id: e.id, r: e.r });
      for (let i = 0, n = s.entities.length; i < n; i++) { const o = s.entities[i]; if (o.alive && o.team === 'enemy' && o !== e) { o.summoned = true; o.kneel = false; PZ.Game.kill(s, o, null); } }
      PZ.Game.cancelRaises(s, (r) => r.team === 'enemy');
      for (const pr of s.projs) if (pr.team === 'enemy') pr.alive = false;
      const K = s.king;
      if (K) { K.decrees.length = 0; K.cracks.length = 0; K.wave = null; K.crawl = false; }
      s.kneelT = 0;
    }
  }

  // Other enemies join the Mother's fight, one at a time, from the corner farthest from you: better bodies than her
  // Rats, but no essence (they never stop coming)
  function helperUpdate(s, wdt) {
    const G = PZ.Game, b = s.bal, p = s.player, W = s.arena.W, H = s.arena.H;
    s.helperT = (s.helperT === undefined ? b.motherHelperFirst : s.helperT) - wdt;
    if (s.helperT > 0) return;
    s.helperT = b.motherHelperEvery;
    let n = G.pendingRaises(s, (r) => !!r.opts.helper);
    for (const o of s.entities) if (o.alive && o.helper && o.team === 'enemy') n++;
    if (n >= b.motherHelperMax) return;
    let c = null, cd = -1;
    for (const x of [90, W - 90]) for (const y of [90, H - 90]) { const d = V.dist(x, y, p.x, p.y); if (d > cd) { cd = d; c = [x, y]; } }
    G.raise(s, s.rng.pick(b.motherHelpers), c[0], c[1], 'enemy', { summoned: true, helper: true, init: (e) => { e.cd = 1; e.helper = true; } });
  }

  function update(s, wdt) {
    const G = PZ.Game;
    if (s.act === 1) {
      const m = s.bossUnits[0];
      if (!m.alive) return;
      if (!m.blastAtk) { m.blastAtk = Object.assign({}, m.atk, { windup: B.mother.attack.windup * motherWm(s) }); m.ringAtk = ringAtk(s); m.lurchAtk = lurchAtk(s); }
      if (m.phase === 1 && m.hp <= m.maxHp / 2) {
        m.phase = 2;
        phaseTurn(s, m, 2, 'SHE SCREAMS', 'she lunges at you now');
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
      helperUpdate(s, wdt);
      m.summonT -= wdt;
      if (m.summonT <= 0 && m.state === 'move') {
        m.summonT = m.phase === 2 ? 2.6 : 3.3;
        for (const sx of [-1, 1]) {
          const a = m.facing + sx * 1.1;
          // husks for you, no essence (no farm). broodN counts the rats she raises (her rig splits her flanks for them)
          if (G.summonRat(s, m.x + Math.cos(a) * 75, m.y + Math.sin(a) * 75, 'enemy', m)) m.broodN = (m.broodN || 0) + 1;
        }
      }
    } else if (s.act === 2) {
      // wounded twins turn a phase: the Waking throws its blades, the Still notices sooner
      const [wk, st] = s.bossUnits;
      if (wk.alive && !wk.woundTurn && wk.hp <= wk.maxHp * 0.6) { wk.woundTurn = true; phaseTurn(s, wk, 2, 'THE REAPER HUNGERS', 'it throws blades now'); }
      if (st.alive && !st.woundTurn && st.hp <= st.maxHp / 2) { st.woundTurn = true; phaseTurn(s, st, 2, 'THE WIDOW STIRS', 'she notices you sooner'); }
      wakingUpdate(s);
      exchangeUpdate(s, wdt);
      // squires: fodder, and bodies for you
      if (allDead(s)) return; // no squires once both twins have fallen
      s.squireT = (s.squireT === undefined ? 3 : s.squireT) - wdt;
      if (s.squireT <= 0) {
        s.squireT = 7;
        let n = G.pendingRaises(s, (r) => r.team === 'enemy');
        for (const o of s.entities) if (o.alive && o.team === 'enemy' && !o.bossUnit) n++;
        if (n < 4) {
          const W = s.arena.W, H = s.arena.H, p = s.player;
          const corners = [[90, 90], [W - 90, 90], [90, H - 90], [W - 90, H - 90]];
          corners.sort((a, b) => V.dist(b[0], b[1], p.x, p.y) - V.dist(a[0], a[1], p.x, p.y));
          for (let i = 0; i < 2; i++) {
            const c = corners[i];
            // bodies for you, but no essence: they never stop coming
            G.raise(s, s.rng.pick(['rat', 'hound', 'leech']), c[0], c[1], 'enemy', { summoned: true, init: (e) => { e.cd = 1; e.squire = true; } });
          }
        }
      }
    } else if (s.act === 3) {
      if (s.necro) PZ.Necro.update(s, wdt);
      else kingUpdate(s, wdt);
    }
  }

  PZ.Bosses = { INTRO, introFor, introId, setup, update, updateStill, allDead, onBossDeath, parried, crawl, label, hint, bar, focus, tileOf, hallSetup, hallUpdate, NAMES, SUBTITLES, DESCS, GRAB, BLINK, WATCH, KING, DECREES,
    wakingBegin, phaseTurn, kingBegin, kingStrike, kingStrikeEnd, hazardsUpdate }; // (the last five: the Necromancer's champions fight with the King's patterns)
})();
