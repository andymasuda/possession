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
      s.hollowFloor = true;
      s.hollow = { cores: s.bal.hollowCores, maxCores: s.bal.hollowCores, defeated: false, summonT: 4, spiritId: null, homeless: 0 };
      const host = hollowHost(s, 'brute', W / 2, 200, 'armored');
      s.hollow.hostId = host.id;
      for (const sx of [-1, 1]) G.makeEntity(s, 'rat', W / 2 + sx * 120, 230, 'enemy');
    }
  }

  function ringAtk(s) {
    return { kind: 'ring', r0: 105, r1: 280, windup: 1.25 * s.bal.windupMulByAct[1], strike: 0.12, recover: 0.6, cd: 1.6, dmg: 2, knock: 320 };
  }

  function hollowHost(s, body, x, y, elite) {
    const G = PZ.Game;
    const e = G.makeEntity(s, body, x, y, 'enemy');
    e.hollowHost = true;
    e.maxHp += 3; e.hp += 3;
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

  function hitHollow(s, t, dirx, diry) {
    const h = s.hollow;
    h.cores--;
    t.invuln = 0.9;
    t.kx += dirx * 420; t.ky += diry * 420; t.knockT = 0.25;
    t.flash = 1;
    s.hitStop = Math.max(s.hitStop, 0.14);
    PZ.Game.ev(s, 'core', { x: t.x, y: t.y, id: t.id, left: h.cores });
    if (h.cores <= 0) {
      t.alive = false;
      h.defeated = true;
      PZ.Game.ev(s, 'hollowdeath', { x: t.x, y: t.y, id: t.id });
      for (const o of s.entities) if (o.alive && o.team === 'enemy') PZ.Game.kill(s, o, null);
      PZ.Game.openPortal(s);
    }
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
            e.cd = 1;
            G.ev(s, 'summon', { x: e.x, y: e.y, id: e.id });
          }
        }
      }
    } else if (s.act === 3) {
      const h = s.hollow;
      if (h.defeated) return;
      // summons keep the board stocked with bodies
      h.summonT -= wdt;
      let count = 0;
      for (const o of s.entities) if (o.alive && o.team === 'enemy' && o.body !== 'hollow') count++;
      if (h.summonT <= 0) {
        h.summonT = 4.5 - (h.maxCores - h.cores) * 0.6;
        if (count < 7) {
          const c = s.rng.pick(s.arena.spawnCells.filter((c) => V.dist(c.x, c.y, s.player.x, s.player.y) > 360));
          const body = s.rng.pick(['rat', 'hound', 'archer', 'lancer', 'phantom', 'leech', 'warden', 'bomber', 'quillback']);
          const e = G.makeEntity(s, body, c.x, c.y, 'enemy');
          G.computeAtk(s, e);
          e.cd = 0.8;
          G.ev(s, 'summon', { x: e.x, y: e.y, id: e.id });
        }
      }
      // spirit behaviour
      if (h.spiritId) {
        const sp = s.entities.find((e) => e.id === h.spiritId && e.alive);
        if (!sp) return;
        if (sp.invuln > 0) sp.invuln -= wdt;
        if (sp.flash > 0) sp.flash -= wdt * 8;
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
        let best = null, bd = 1e9;
        for (const hk of s.husks) {
          const d = V.dist(hk.x, hk.y, sp.x, sp.y);
          if (d < bd) { bd = d; best = hk; }
        }
        if (best) {
          mx = best.x - sp.x; my = best.y - sp.y;
          if (bd < best.r + sp.r + 4) {
            sp.channel = { husk: best, t: 0.55, max: 0.55 };
            G.ev(s, 'hollowchannel', { x: best.x, y: best.y, id: sp.id });
            return;
          }
        } else {
          mx = sp.x - p.x; my = sp.y - p.y;
          h.homeless += wdt;
          if (h.homeless > 3.2) {
            sp.alive = false;
            const host = hollowHost(s, s.rng.pick(['brute', 'lancer', 'warden', 'leech']), sp.x, sp.y, null);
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

  PZ.Bosses = { setup, update, allDead, onBossDeath, hollowHostDied, hitHollow, NAMES, SUBTITLES, DESCS };
})();
