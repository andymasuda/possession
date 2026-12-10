// Boss scripts: Ossuary Mother (act 1), Twin Lances (act 2), The Hollow (act 3).
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const B = PZ.BODIES;

  const NAMES = { 1: 'The Ossuary Mother', 2: 'The Twin Lances', 3: 'The Hollow' };
  const SUBTITLES = { 1: 'she births the dead', 2: 'two blades, one will', 3: 'another like you' };
  // codex lines
  const DESCS = {
    1: 'Rats pour from her, and their husks are yours to take. Past half, her blast becomes a ring you must stand inside.',
    2: 'Two lances charge in turn while squires are fed to them. Kill one and the other is enraged.',
    3: 'A spirit that wears bodies as you do. Break its cores while it is bare.',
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
      m.keyholder = true; m.bossUnit = true;
      m.maxHp = m.hp = 34;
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
      for (const sx of [-1, 1]) {
        const t = G.makeEntity(s, 'twin', W / 2 + sx * 260, 190, 'enemy', { facing: Math.PI / 2 });
        t.keyholder = true; t.bossUnit = true; t.cd = sx > 0 ? 1.2 : 0.4;
        t.onStrikeEnd = (s, e) => {
          if (extra || e.enraged) {
            const p = s.player;
            const a = Math.atan2(p.y - e.y, p.x - e.x);
            const n = e.enraged && extra ? 5 : 3;
            for (let i = 0; i < n; i++) G.spawnProj(s, e.x, e.y, a + (i - (n - 1) / 2) * 0.22, 420, 6, 1, 'enemy', e.id, 90);
          }
        };
        s.bossUnits.push(t);
      }
    } else {
      // The Hollow wears what you wore: the bodies of your run, starting with the one you arrive in
      s.hollowFloor = true;
      const borrowed = [];
      for (const b of s.run ? s.run.chain : []) if (PZ.ROSTER.indexOf(b) >= 0 && borrowed.indexOf(b) < 0) borrowed.push(b);
      s.hollow = { cores: s.bal.hollowCores, maxCores: s.bal.hollowCores, phase: 1, defeated: false, summonT: 4, spiritId: null, homeless: 0, borrowed, lash: null };
      const p = s.player;
      const first = p && p.body !== 'spirit' && PZ.ROSTER.indexOf(p.body) >= 0 ? p.body : borrowed.length ? borrowed[borrowed.length - 1] : 'brute';
      const host = hollowHost(s, first, W / 2, 200, 'armored');
      s.hollow.hostId = host.id;
      for (const sx of [-1, 1]) G.makeEntity(s, 'rat', W / 2 + sx * 120, 230, 'enemy');
    }
  }

  // ---- The Hollow's three phases: Borrowed (wears your bodies), Mirror (parries you, races you to husks),
  // Hollow (bare, lashing; only your bare spirit can end it)
  const HOLLOW_BODIES = ['rat', 'hound', 'archer', 'lancer', 'phantom', 'leech', 'warden', 'bomber', 'quillback'];
  function hollowPhase(cores) { return cores >= 3 ? 1 : cores === 2 ? 2 : 3; }
  // bodies it borrows: yours, most of the time
  function borrowBody(s, fallback) {
    const h = s.hollow;
    return h.borrowed.length && s.rng.chance(0.65) ? s.rng.pick(h.borrowed) : s.rng.pick(fallback);
  }
  const PHASE_LINES = {
    2: ['I WAS YOU, ONCE', 'it parries now: make it guard, then strike again'],
    3: ['ONLY A SPIRIT CAN END IT', 'press E to leave your body, then touch it'],
  };
  function enterPhase(s, ph, sp) {
    const h = s.hollow, G = PZ.Game;
    h.phase = ph;
    s.hitStop = Math.max(s.hitStop, 0.25);
    G.ev(s, 'hollowphase', { x: sp.x, y: sp.y, phase: ph, title: PHASE_LINES[ph][0], sub: PHASE_LINES[ph][1] });
    if (ph === 2) {
      // your revenant stands with it
      const rv = s.run && s.run.revenant;
      if (rv && !rv.slain && G.spawnRevenant) G.spawnRevenant(s, rv, s.rng.fork('hollow-revenant'));
    }
    if (ph === 3) {
      // it has nothing left to borrow: it stays bare and flees into the dark, the light goes, the Dread tolls
      sp.bare = true;
      sp.channel = null;
      sp.speed = s.bal.bossExtraPattern ? 315 : 290;
      const p = s.player;
      let far = null, fd = -1;
      for (const c of s.arena.spawnCells) { const d = V.dist(c.x, c.y, p.x, p.y); if (d > fd) { fd = d; far = c; } }
      if (far) {
        G.ev(s, 'hollowflee', { x0: sp.x, y0: sp.y, x1: far.x, y1: far.y });
        sp.x = sp.px = far.x; sp.y = sp.py = far.y; sp.kx = sp.ky = 0;
      }
      sp.invuln = 1.6; sp.flickCd = 1.5;
      h.lashCd = 2.0;
      s.dreadTolled = true; s.nextShadeT = s.floorTime + 2;
      G.ev(s, 'toll', {});
    }
  }

  function ringAtk(s) {
    // longer than her close blast: escaping the band takes more travel than escaping the blast
    return { kind: 'ring', r0: 105, r1: 280, windup: 1.45 * s.bal.windupMulByAct[1], strike: 0.12, recover: 0.6, cd: 1.6, dmg: 2, knock: 320 };
  }

  function hollowHost(s, body, x, y, elite) {
    const G = PZ.Game;
    const e = G.makeEntity(s, body, x, y, 'enemy');
    e.hollowHost = true;
    const extra = s.hollow && s.hollow.phase >= 2 ? 4 : 3; // the Mirror wears its bodies harder
    e.maxHp += extra; e.hp += extra;
    G.applyElite(e, elite || s.rng.pick(PZ.eliteKeys(3)));
    if (s.bal.bossExtraPattern && e.elite !== 'swift') e.speed *= 1.25;
    G.computeAtk(s, e);
    e.cd = 0.8;
    return e;
  }

  function allDead(s) {
    if (s.hollowFloor) return s.hollow.defeated;
    for (const u of s.bossUnits) if (u.alive) return false;
    return true;
  }

  function onBossDeath(s, e) {
    if (s.act === 2) {
      for (const u of s.bossUnits) if (u.alive && !u.enraged) {
        u.enraged = true;
        u.speed *= 1.3;
        PZ.Game.computeAtk(s, u);
        PZ.Game.ev(s, 'enrage', { x: u.x, y: u.y, id: u.id });
      }
      // both lances down: the squires scatter (no essence for stragglers)
      if (allDead(s)) for (const o of s.entities) if (o.alive && o.squire && o.team === 'enemy') { o.summoned = true; PZ.Game.kill(s, o, null); }
    }
    if (s.act === 1) {
      // her brood collapses
      for (const o of s.entities) if (o.alive && o.summoned && o.team === 'enemy') PZ.Game.kill(s, o, null);
    }
  }

  function hollowHostDied(s, e) {
    const G = PZ.Game;
    const sp = G.makeEntity(s, 'hollow', e.x, e.y, 'enemy');
    sp.invuln = 0.7;
    sp.speed = s.bal.bossExtraPattern ? 240 : 205;
    s.hollow.spiritId = sp.id;
    s.hollow.hostId = null;
    s.hollow.homeless = 0;
    G.ev(s, 'hollowout', { x: e.x, y: e.y, id: sp.id });
  }

  // A blow on the Hollow's bare spirit. src: what struck it. In the last phase only your bare spirit can.
  function hitHollow(s, t, dirx, diry, src) {
    const h = s.hollow, G = PZ.Game;
    if (h.phase === 3 && !(src && src.isPlayer && src.body === 'spirit')) {
      if (s.realT - (h.toldT || -9) > 1.5) { h.toldT = s.realT; G.ev(s, 'onlyspirit', { x: t.x, y: t.y }); }
      G.ev(s, 'clang', { x: t.x, y: t.y, id: t.id });
      return;
    }
    h.cores--;
    t.invuln = 0.9;
    t.kx += dirx * 420; t.ky += diry * 420; t.knockT = 0.25;
    t.flash = 1;
    s.hitStop = Math.max(s.hitStop, 0.14);
    G.ev(s, 'core', { x: t.x, y: t.y, id: t.id, left: h.cores });
    if (h.cores <= 0) {
      t.alive = false;
      h.defeated = true; h.lash = null;
      s.slowmoT = Math.max(s.slowmoT, 1.2);
      s.hitStop = Math.max(s.hitStop, 0.35);
      G.ev(s, 'hollowdeath', { x: t.x, y: t.y, id: t.id });
      for (const o of s.entities) if (o.alive && o.team === 'enemy') G.kill(s, o, null);
      G.openPortal(s);
      return;
    }
    const ph = hollowPhase(h.cores);
    if (ph !== h.phase) enterPhase(s, ph, t);
  }

  // Mirror phase: its host raises a guard when it sees you swing. A guarded blow is turned back on you.
  function hollowGuards(s, host) {
    const G = PZ.Game, p = s.player;
    const a = Math.atan2(p.y - host.y, p.x - host.x);
    s.hitStop = Math.max(s.hitStop, 0.1);
    if (p.alive) {
      p.kx += Math.cos(a) * 300; p.ky += Math.sin(a) * 300; p.knockT = 0.2;
      if (p.body !== 'spirit') p.cd = Math.max(p.cd, 0.7);
    }
    host.guardT = 0;
    G.ev(s, 'hollowparried', { x: host.x + Math.cos(a) * host.r, y: host.y + Math.sin(a) * host.r, ang: a });
  }

  function update(s, wdt) {
    const G = PZ.Game;
    if (s.act === 1) {
      const m = s.bossUnits[0];
      if (!m.alive) return;
      if (!m.blastAtk) { m.blastAtk = m.atk; m.ringAtk = ringAtk(s); }
      if (m.phase === 1 && m.hp <= m.maxHp / 2) {
        m.phase = 2;
        G.ev(s, 'phase', { x: m.x, y: m.y, id: m.id });
      }
      if (m.phase === 2 && m.state === 'move') {
        const p = s.player;
        const d = V.dist(p.x, p.y, m.x, m.y);
        m.atk = d < 165 ? m.blastAtk : m.ringAtk;
      }
      m.summonT -= wdt;
      if (m.summonT <= 0 && m.state === 'move') {
        m.summonT = m.phase === 2 ? 3.2 : 4.0;
        for (const sx of [-1, 1]) {
          const a = m.facing + sx * 1.1;
          const r = G.summonRat(s, m.x + Math.cos(a) * 75, m.y + Math.sin(a) * 75, 'enemy', m);
          if (r) r.summoned = false; // her rats leave husks: food for you
        }
      }
    } else if (s.act === 2) {
      // squires: fodder that the lances' charges skewer — and bodies for you
      if (allDead(s)) return; // no squires once both lances have fallen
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
            e.cd = 1; e.squire = true;
            G.ev(s, 'summon', { x: e.x, y: e.y, id: e.id });
          }
        }
      }
    } else if (s.act === 3) {
      const h = s.hollow;
      if (h.defeated) return;
      const p = s.player;
      // summons keep the board stocked with bodies (yours, mostly) until it stops borrowing
      h.summonT -= wdt;
      let count = 0;
      for (const o of s.entities) if (o.alive && o.team === 'enemy' && o.body !== 'hollow' && o.body !== 'shade') count++;
      if (h.summonT <= 0 && h.phase < 3) {
        h.summonT = 4.5 - (h.maxCores - h.cores) * 0.6;
        if (count < 7) {
          const c = s.rng.pick(s.arena.spawnCells.filter((c) => V.dist(c.x, c.y, s.player.x, s.player.y) > 360));
          const e = G.makeEntity(s, borrowBody(s, HOLLOW_BODIES), c.x, c.y, 'enemy');
          G.computeAtk(s, e);
          e.cd = 0.8;
          G.ev(s, 'summon', { x: e.x, y: e.y, id: e.id });
        }
      }
      // Mirror: its host guards when it sees you begin a swing
      if (h.phase >= 2 && h.hostId) {
        const host = s.entities.find((e) => e.id === h.hostId && e.alive);
        if (host) {
          if (host.guardT > 0) host.guardT -= wdt;
          if (host.guardCd > 0) host.guardCd -= wdt;
          if (p.alive && p.body !== 'spirit' && p.state === 'windup' && !(host.guardCd > 0) && V.dist(p.x, p.y, host.x, host.y) < 280) {
            host.guardT = 0.45; host.guardCd = 2.2;
            G.ev(s, 'hollowguard', { x: host.x, y: host.y, id: host.id, r: host.r });
          }
        }
      }
      // spirit behaviour
      if (h.spiritId) {
        const sp = s.entities.find((e) => e.id === h.spiritId && e.alive);
        if (!sp) return;
        if (sp.invuln > 0) sp.invuln -= wdt;
        if (sp.flash > 0) sp.flash -= wdt * 8;
        if (sp.bare) { bareSpirit(s, sp, wdt); return; }
        // knockback
        if (sp.kx || sp.ky) {
          PZ.Physics.move(s, sp, sp.kx * wdt, sp.ky * wdt);
          const f = Math.exp(-wdt * 7); sp.kx *= f; sp.ky *= f;
          if (Math.abs(sp.kx) + Math.abs(sp.ky) < 8) sp.kx = sp.ky = 0;
        }
        let mx = 0, my = 0;
        const p = s.player;
        // channelling a possession: stationary and exposed
        if (sp.channel) {
          const hk = sp.channel.husk;
          if (s.husks.indexOf(hk) < 0) { sp.channel = null; }
          else {
            sp.channel.t -= wdt;
            sp.vx *= 0.8; sp.vy *= 0.8;
            if (sp.channel.t <= 0) {
              s.husks.splice(s.husks.indexOf(hk), 1);
              sp.alive = false;
              const host = hollowHost(s, hk.body, hk.x, hk.y, null);
              host.facing = hk.facing;
              h.hostId = host.id; h.spiritId = null;
              G.ev(s, 'possess', { x: hk.x, y: hk.y, fromX: sp.x, fromY: sp.y, id: host.id, body: hk.body, enemy: true });
            }
            return;
          }
        }
        // in the Mirror it races you: when you are bare, it goes for the husk nearest you
        let best = null, bd = 1e9;
        const race = h.phase >= 2 && p.alive && p.body === 'spirit';
        for (const hk of s.husks) {
          const d = race ? V.dist(hk.x, hk.y, p.x, p.y) : V.dist(hk.x, hk.y, sp.x, sp.y);
          if (d < bd) { bd = d; best = hk; }
        }
        if (best) bd = V.dist(best.x, best.y, sp.x, sp.y);
        if (best) {
          mx = best.x - sp.x; my = best.y - sp.y;
          if (bd < best.r + sp.r + 4) {
            const ct = h.phase >= 2 ? 0.4 : 0.55; // the Mirror takes a body faster
            sp.channel = { husk: best, t: ct, max: ct };
            G.ev(s, 'hollowchannel', { x: best.x, y: best.y, id: sp.id });
            return;
          }
        } else {
          mx = sp.x - p.x; my = sp.y - p.y;
          h.homeless += wdt;
          if (h.homeless > 3.2) {
            sp.alive = false;
            const host = hollowHost(s, borrowBody(s, ['brute', 'lancer', 'warden', 'leech']), sp.x, sp.y, null);
            h.hostId = host.id; h.spiritId = null;
            G.ev(s, 'possess', { x: sp.x, y: sp.y, fromX: sp.x, fromY: sp.y, id: host.id, body: host.body, enemy: true });
            return;
          }
        }
        const l = Math.sqrt(mx * mx + my * my) || 1;
        const tvx = (mx / l) * sp.speed, tvy = (my / l) * sp.speed;
        const k = 1 - Math.exp(-wdt * 8);
        sp.vx += (tvx - sp.vx) * k; sp.vy += (tvy - sp.vy) * k;
        PZ.Physics.move(s, sp, sp.vx * wdt, sp.vy * wdt);
        sp.facing = Math.atan2(sp.vy, sp.vx);
        sp.dist += sp.speed * wdt;
      }
    }
  }

  // Last phase: bare, it keeps its distance and lashes at you; parry a lash and it reels; touch it to end it
  function bareSpirit(s, sp, wdt) {
    const h = s.hollow, G = PZ.Game, p = s.player;
    if (sp.kx || sp.ky) {
      PZ.Physics.move(s, sp, sp.kx * wdt, sp.ky * wdt);
      const f = Math.exp(-wdt * 7); sp.kx *= f; sp.ky *= f;
      if (Math.abs(sp.kx) + Math.abs(sp.ky) < 8) sp.kx = sp.ky = 0;
    }
    // your bare spirit touching it: the end
    if (p.alive && p.body === 'spirit' && !(sp.invuln > 0) && V.dist(p.x, p.y, sp.x, sp.y) < sp.r + p.r + 4) {
      const a = Math.atan2(sp.y - p.y, sp.x - p.x);
      hitHollow(s, sp, Math.cos(a), Math.sin(a), p);
      return;
    }
    if (sp.dazeT > 0) { sp.dazeT -= wdt; sp.vx *= 0.85; sp.vy *= 0.85; h.lash = null; return; }
    // flicker: when you close in, it slips away (parry a lash, bait a flicker, or corner it)
    if (sp.flickCd > 0) sp.flickCd -= wdt;
    const dp = V.dist(p.x, p.y, sp.x, sp.y);
    if (p.alive && dp < 140 && !(sp.flickCd > 0)) {
      const a = Math.atan2(sp.y - p.y, sp.x - p.x) + (s.rng.chance(0.5) ? 0.6 : -0.6);
      const x0 = sp.x, y0 = sp.y;
      PZ.Physics.move(s, sp, Math.cos(a) * 230, Math.sin(a) * 230);
      sp.px = sp.x; sp.py = sp.y;
      sp.flickCd = 2.4; h.lash = null;
      G.ev(s, 'hollowflicker', { x0, y0, x1: sp.x, y1: sp.y });
      return;
    }
    // a lash in progress: it holds still, then whips the line
    if (h.lash) {
      const L = h.lash;
      L.t += wdt;
      sp.vx *= 0.8; sp.vy *= 0.8;
      if (L.t >= L.windup) {
        const x1 = L.x + Math.cos(L.ang) * L.len, y1 = L.y + Math.sin(L.ang) * L.len;
        G.ev(s, 'lash', { x: L.x, y: L.y, x1, y1, ang: L.ang });
        h.lash = null;
        h.lashCd = s.bal.bossExtraPattern ? 2.0 : 2.4;
        if (p.alive && V.circleInCapsule(p.x, p.y, p.r, L.x, L.y, x1, y1, L.w)) {
          G.damage(s, p, 2, sp, Math.cos(L.ang), Math.sin(L.ang), 260, { cause: 'the Hollow' });
        }
      }
      return;
    }
    h.lashCd -= wdt;
    const d = V.dist(p.x, p.y, sp.x, sp.y);
    if (h.lashCd <= 0 && d < 620) {
      h.lash = { x: sp.x, y: sp.y, ang: Math.atan2(p.y - sp.y, p.x - sp.x), t: 0, windup: 0.75, len: 600, w: 16 };
      G.ev(s, 'lashwindup', { x: sp.x, y: sp.y, ang: h.lash.ang });
      return;
    }
    // keep its distance, circling
    const ux = (sp.x - p.x) / (d || 1), uy = (sp.y - p.y) / (d || 1);
    const away = d < 300 ? 1 : d > 420 ? -0.6 : 0;
    const mx = ux * away - uy * 0.8, my = uy * away + ux * 0.8;
    const l = Math.sqrt(mx * mx + my * my) || 1;
    const tvx = (mx / l) * sp.speed, tvy = (my / l) * sp.speed;
    const k = 1 - Math.exp(-wdt * 6);
    sp.vx += (tvx - sp.vx) * k; sp.vy += (tvy - sp.vy) * k;
    PZ.Physics.move(s, sp, sp.vx * wdt, sp.vy * wdt);
    sp.facing = Math.atan2(sp.vy, sp.vx);
    sp.dist += sp.speed * wdt;
  }

  PZ.Bosses = { setup, update, allDead, onBossDeath, hollowHostDied, hitHollow, hollowGuards, hollowPhase, NAMES, SUBTITLES, DESCS };
})();
