// Floor simulation. Pure + deterministic: step(s, input, dt) with fixed dt.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const B = PZ.BODIES;

  // ------------------------------------------------------------------ entities
  function makeEntity(s, body, x, y, team, opts) {
    opts = opts || {};
    const def = B[body];
    const e = {
      id: s.nextId++, body, def, team, isPlayer: false,
      x, y, px: x, py: y, vx: 0, vy: 0, kx: 0, ky: 0, knockT: 0,
      r: def.r * (opts.scale || 1), hp: def.hp, maxHp: def.hp, speed: def.speed,
      facing: opts.facing !== undefined ? opts.facing : -Math.PI / 2,
      state: 'move', st: 0, cd: 0, adir: 0, locked: false,
      alive: true, invuln: 0, elite: null, warded: false, keyholder: false, asleep: false,
      hitSet: [], wallImpact: 0, slamSrc: null, lastHitBy: null,
      rot: 0, rotPause: 0, dist: 0, flash: 0, spawnT: s.t,
      ai: { thinkT: 0, side: s.rng.chance(0.5) ? 1 : -1, jitter: s.rng.range(0, 6.28), losT: 0 },
      atk: null, enraged: false, noDeathBlast: false, ghost: false,
      provokeT: 0, painMark: false, polterT: 0, strikeBonus: 0, retaliateReady: false, reaperReady: false,
    };
    s.entities.push(e);
    return e;
  }

  function applyElite(e, elite) {
    e.elite = elite;
    if (elite === 'armored') { e.maxHp += 2; e.hp += 2; }
    if (elite === 'swift') e.speed *= 1.4;
    if (elite === 'warded') e.warded = true;
    if (elite === 'royal') { e.maxHp += 1; e.hp += 1; e.royal = true; } // the Bone King's court: their blows reach him
  }

  // Effective attack parameters (player gets short windups + perk mods)
  function computeAtk(s, e) {
    const a = e.def.attack;
    if (!a) { e.atk = null; return; }
    const o = Object.assign({}, a);
    if (e.team === 'player') {
      const m = s.mods;
      o.windup = a.pWindup * s.bal.playerWindupMul;
      o.cd = a.cd * m.cdMul;
      if (o.R) o.R *= m.rangeMul;
      if (o.dist) o.dist *= m.rangeMul;
      if (o.range) o.range *= m.rangeMul * (o.kind === 'shot' ? m.boltRange : 1);
      if (o.kind === 'shot') o.reach = m.rangeMul; // (an Archer's bolt has no range to end at: Long Reach keeps it flying longer)
      if (o.kind === 'arc' && m.cleave) o.half = Math.min(Math.PI * 0.95, o.half * m.cleave);
      if (o.kind === 'dash' && m.skewer) { o.pierce = true; o.dist *= 1.3; o.strike *= 1.15; }
      if (o.kind === 'detonate' && m.payload) o.R *= m.payload;
    } else if (e.team === 'ally') {
      // your allies: quick to strike, and they carry your perks (carries)
      const m = s.mods;
      o.windup = a.windup * 0.7;
      o.cd = a.cd * m.cdMul;
      if (o.R) o.R *= m.rangeMul;
      if (o.dist) o.dist *= m.rangeMul;
      if (o.range) o.range *= m.rangeMul * (o.kind === 'shot' ? m.boltRange : 1);
      if (o.kind === 'shot') o.reach = m.rangeMul; // (an Archer's bolt has no range to end at: Long Reach keeps it flying longer)
      if (o.kind === 'dash' && m.skewer) { o.pierce = true; o.dist *= 1.3; o.strike *= 1.15; }
      if (o.kind === 'arc' && m.cleave) o.half = Math.min(Math.PI * 0.95, o.half * m.cleave);
      if (o.kind === 'detonate' && m.payload) o.R *= m.payload;
    } else {
      o.windup = a.windup * s.bal.windupMulByAct[s.act];
      if (e.enraged) { o.windup *= 0.7; o.cd *= 0.7; }
    }
    if (e.scale && o.R) o.R *= e.scale;
    if ((e.hand || e.byHand) && o.dmg) o.dmg = s.bal.handsDmg; // Dead Hands
    e.atk = o;
  }

  // Whose attacks take your perks: yours and your allies' (a Caller's Rats, a thrown Bomb, Pallbearer's host). Not
  // Masquerade's enemies: they are borrowed.
  function carries(e) { return e.isPlayer || e.team === 'ally'; }
  // An ally is a host with a soul of its own, new to its body: every perk about "your host" goes by the ally itself
  // (Ossify: its HP; Retaliate: when it is hit; Second Skin: once each; Grudge: no floors yet, so nothing). It possessed
  // no husk, so perks on possessing do nothing for it. Its kills are yours, and pay you (Gorge, Reaper's Rhythm).
  function soul(e) { return e.team === 'ally' && e.body !== 'shade'; }

  // Hostility: who can an attack from `a` (team) hit?
  // A Warden's shield: blocks frontal hits until it shatters, then grows back (game.js updateShields)
  function shieldUp(e) { return !!e.def.shield && !(e.shieldHp <= 0); }
  function chipShield(s, t, ang) {
    if (t.shieldHp === undefined) t.shieldHp = s.bal.shieldHits;
    t.shieldMax = s.bal.shieldHits; t.shieldDur = s.bal.shieldRegrow;
    t.shieldHp--; t.shieldT = s.bal.shieldRegrow;
    const x = t.x + Math.cos(ang) * t.r, y = t.y + Math.sin(ang) * t.r;
    if (t.shieldHp <= 0) ev(s, 'shieldbreak', { x, y, ang, id: t.id, r: t.r });
    else ev(s, 'block', { x, y, ang, id: t.id });
  }
  function updateShields(s, wdt) {
    for (let i = 0, n = s.entities.length; i < n; i++) {
      const e = s.entities[i];
      if (!(e.shieldT > 0) || !e.alive) continue;
      e.shieldT -= wdt;
      if (e.shieldT <= 0) { if (e.shieldHp <= 0) ev(s, 'shieldup', { x: e.x, y: e.y, id: e.id, r: e.r }); e.shieldHp = s.bal.shieldHits; }
    }
  }

  // Masquerade: while you wear their kind's body, they take you for one of their own and fight at your side
  // (as your summoned rats do) until the disguise wears off
  function fooled(s, e) {
    const p = s.player;
    return !!(p && p.maskT > 0 && e.team === 'enemy' && e.body === p.body && !e.def.boss && !e.isPlayer);
  }
  function sideOf(s, e) { return fooled(s, e) ? 'ally' : e.team; } // the team its blows land for
  function canHit(team, ownerId, b) {
    if (!b.alive || b.under || b.id === ownerId) return false; // (under: the risen King, down in the floor; see Necro.goUnder)
    if (team === 'enemy') return b.body !== 'hollow';
    // your allies never aim at you, but a blow of theirs that catches you lands (parry it, or stand clear)
    if (team === 'ally' && b.isPlayer) return true;
    // player / ally
    return b.team === 'enemy';
  }

  // Frenzy: a bare spirit is attacked more often (shorter cooldowns, more attackers at once) unless you have Calm Dead.
  // Wind-ups stay as they are against a host, so an attack is always read, dodged and parried with the same timing.
  function frenzy(s) { return !!s.player && s.player.alive && s.player.body === 'spirit' && !s.mods.calmDead; }
  // How fast an enemy's cooldown runs (a Caller's stays: its Rats come every 3 s, as its card says; and one that isn't
  // after you gains nothing)
  function cdRate(s, e) {
    return e.team === 'enemy' && e.atk && e.atk.kind !== 'summon' && frenzy(s) && !PZ.AI.turned(s, e) ? s.bal.spiritCdRate : 1;
  }
  // a body's name in this fight (the unthroned King and the Necromancer's steed share a body)
  function nameOf(bal, body) { return body === 'kingBeast' && bal.finalBoss === 'king' ? B.kingRisen.name : B[body] ? B[body].name : body; }

  // ------------------------------------------------------------------ events
  function ev(s, type, o) { o = o || {}; o.type = type; s.events.push(o); return o; }

  // ------------------------------------------------------------------ damage
  // Juggernaut: through a dash and its recovery, every hit on your host is parried (blasts and bolts included)
  function dashGuard(s, t) { return !!((t.isPlayer ? t.body !== 'spirit' : soul(t)) && s.mods.juggernaut && (t.state === 'strike' || t.state === 'recover') && t.atk && t.atk.kind === 'dash'); }

  // What readied this one attack (En Garde, Retaliate, Momentum)
  function swingBonus(s, e) { return (e.strikeBonus || 0) + (s.mods.momentum && e.momentumHit ? 1 : 0); }

  function damage(s, t, amount, src, dirx, diry, knock, opts) {
    opts = opts || {};
    if (!t.alive || t.under || amount <= 0) return false;
    if (s.demo && t.isPlayer) return false; // the title screen's spirit drifts forever
    const m = s.mods;
    const srcTeam = src ? src.team : opts.team || 'world';
    if (t.invuln > 0 && !opts.pierceInvuln) {
      // invulnerable, you can still parry an attack, as you can a bolt (only a pressed parry: it ends with the first hit)
      if (t.isPlayer && t.parryT > 0 && (srcTeam === 'enemy' || srcTeam === 'ally') && canParry(s, t)) deflect(s, t, src, dirx, diry, opts.cause === 'a blast' ? knock : 0);
      return false;
    }


    if (t.def.unkillable) {
      ev(s, 'clang', { x: t.x, y: t.y, id: t.id });
      return false;
    }
    // the Bone King enthroned: only his subjects may touch him (a royal body you wear, a royal turned on him
    // by a parry), or his own lance sent home
    // the Necromancer, out of reach: on his palanquin, or warded by the will he spends on his champion
    if (t.necroWard) {
      ev(s, 'clang', { x: t.x, y: t.y, id: t.id, ward: true, necro: true });
      return false;
    }
    if (t.royalWard && !opts.lance && !(src && src.royal && (src.isPlayer || src.hand || src.team === 'ally' || src.provokeT > 0))) {
      ev(s, 'clang', { x: t.x, y: t.y, id: t.id, ward: true });
      return false;
    }
    // Warden shield blocks frontal damage
    if (shieldUp(t) && src && t.state !== 'strike') {
      const toSrc = Math.atan2(src.y - t.y, src.x - t.x);
      if (Math.abs(V.angDiff(t.facing, toSrc)) < t.def.shield) {
        chipShield(s, t, toSrc);
        t.kx += dirx * knock * 0.35; t.ky += diry * knock * 0.35; t.knockT = 0.12;
        return false;
      }
    }
    if (t.warded) {
      t.warded = false;
      ev(s, 'ward', { x: t.x, y: t.y, id: t.id });
      return false;
    }
    const base = opts.base !== undefined ? opts.base : amount;
    if (src && src.team === 'enemy' && t.team === 'enemy' && m.discord) amount *= 2;
    if (src && src.misdirected && src.provokeT > 0 && t.team === 'enemy' && t !== src) amount += s.bal.misdirectDmg; // Misdirect
    // attack bonuses: only direct hits from your host's own attacks
    if (opts.atk && src && src.isPlayer && t.team === 'enemy') {
      if (m.grudge) amount += Math.min(2, s.hostFloors);
      if (m.freshBlood && s.t - s.possessAt < 4) amount += 1;
      if (m.ossify && src.hp >= src.maxHp) amount += 1;
      amount += opts.bonus !== undefined ? opts.bonus : swingBonus(s, src); // (a bolt carries its own: pr.bonus)
      if (m.executioner && t.hp * 2 < t.maxHp) amount += m.executioner;
      if (m.mercies && B[src.body] && B[src.body].hp <= 2) amount += 1;
      if (t.painMark) { amount += 2; t.painMark = false; }
      amount *= m.dmgMul; // Millstone: every bonus added, then doubled
    } else if (opts.atk && src && src.team === 'ally' && t.team === 'enemy') {
      // your summoned allies carry the attack perks that make sense for them (not the host-only ones)
      if (m.executioner && t.hp * 2 < t.maxHp) amount += m.executioner;
      if (m.mercies && B[src.body] && B[src.body].hp <= 2) amount += 1;
      if (t.painMark) { amount += 2; t.painMark = false; }
      amount += (opts.bonus !== undefined ? opts.bonus : swingBonus(s, src)) + (m.ossify && src.hp >= src.maxHp ? 1 : 0); // what it has readied, and its own full HP
      amount *= m.dmgMul; // Millstone (their cooldowns are doubled too: computeAtk)
    }

    if (t.vulnT > 0 && (srcTeam === 'player' || srcTeam === 'ally')) amount *= 2; // a broken guard
    // Parry (spirit or host)
    const guarded = dashGuard(s, t);
    if (t.isPlayer && (t.parryT > 0 || guarded) && (srcTeam === 'enemy' || srcTeam === 'ally') && canParry(s, t)) {
      deflect(s, t, src, dirx, diry, opts.cause === 'a blast' ? knock : 0);
      return false;
    }
    if (guarded && !t.isPlayer && srcTeam === 'enemy') { allyParry(s, t, src, dirx, diry, opts.cause === 'a blast' ? knock : 0); return false; }
    if (guarded) { ev(s, 'clang', { x: t.x, y: t.y, id: t.id, ang: Math.atan2(diry, dirx) }); return false; } // (a hazard: nothing to parry)
    if (t.isPlayer && t.body === 'spirit') {
      // Eternal Flame
      const eAct = s.bal.eternalPerAct ? Math.ceil(s.run.floor / s.bal.actLen) : true; // eternalPerAct: once per act
      if (m.eternal && s.run.eternalUsed !== eAct) {
        s.run.eternalUsed = eAct; t.invuln = 2.0;
        ev(s, 'eternal', { x: t.x, y: t.y, id: t.id });
        s.slowmoT = 0.5;
        return false;
      }
      t.hp = 0;
      t.alive = false;
      s.outcome = 'dead';
      // (own: a body of yours did it; how: the blow's own name, where it has one: 'his lantern', 'a blast')
      s.deathCause = src ? nameOf(s.bal, src.body) : opts.cause || 'the dark';
      s.killer = src && B[src.body] ? { body: src.body, elite: src.elite || null, revenant: src.revenant || null, own: srcTeam === 'ally' || srcTeam === 'player', how: opts.cause || null } : null;
      s.hitStop = Math.max(s.hitStop, 0.12);
      ev(s, 'spiritdeath', { x: t.x, y: t.y, dirx, diry, id: t.id });
      return true;
    }

    // Second skin
    if (t.isPlayer && m.secondSkin && !s.secondSkinUsed && t.hp - amount <= 0) {
      s.secondSkinUsed = true;
      amount = t.hp - 1;
      ev(s, 'secondskin', { x: t.x, y: t.y, id: t.id });
    }

    if (soul(t) && m.secondSkin && !t.skinUsed && t.hp - amount <= 0) { t.skinUsed = true; amount = t.hp - 1; ev(s, 'ward', { x: t.x, y: t.y, id: t.id }); }

    const hpBefore = t.hp;
    t.hp -= amount;
    t.flash = 1;
    t.lastHitBy = src;
    const byP = !!(src && src.isPlayer);
    const byAlly = !!(src && (src.team === 'ally' || (src.team === 'enemy' && fooled(s, src))));
    if (knock && !t.anchored) {
      const kmul = t.isPlayer ? 0.8 : 1;
      t.kx += dirx * knock * kmul; t.ky += diry * knock * kmul; t.knockT = 0.2;
      t.slamSrc = src && src.atk && src.atk.slam ? src : null;
    }
    if ((t.isPlayer ? t.body !== 'spirit' : soul(t)) && m.retaliate) t.retaliateReady = true;
    if ((byP || byAlly) && opts.atk && m.provoke && t.team === 'enemy' && !t.def.boss && t.hp > 0) t.provokeT = Math.max(t.provokeT, m.provoke); // (never cuts Misdirect short)
    // Interrupt wind-ups on hit (not bosses)
    if (!t.def.boss && t.state === 'windup' && t.team === 'enemy') { t.state = 'recover'; t.st = 0; }
    t.asleep = false;
    const big = amount >= 2 || t.hp <= 0;
    const involvesPlayer = t.isPlayer || byP || byAlly || !!(src && src.hand);
    if (involvesPlayer) s.hitStop = Math.max(s.hitStop, big ? s.bal.hitStopBig : s.bal.hitStop);
    ev(s, 'hit', {
      x: t.x, y: t.y, dirx, diry, amount, bonus: Math.max(0, amount - base), id: t.id, big, player: t.isPlayer, byPlayer: byP,
      ff: !!(src && src.team === 'enemy' && t.team === 'enemy'), hp: Math.max(0, t.hp), maxHp: t.maxHp, r: t.r,
      pips: !t.isPlayer && !t.def.boss && t.team === 'enemy' && (hpBefore < t.maxHp || t.maxHp >= 3 || t.keyholder),
    });
    if (t.isPlayer) s.stats.damageTaken += amount;

    // Crown of Thorns: a host's wound hurts everything close to it, and throws it back
    if ((t.isPlayer ? t.body !== 'spirit' : soul(t)) && m.thorns && src) {
      for (const o of s.entities) if (o.alive && o.team === 'enemy' && V.dist(o.x, o.y, t.x, t.y) < 120 + o.r) {
        const a = Math.atan2(o.y - t.y, o.x - t.x);
        damage(s, o, 2, t, Math.cos(a), Math.sin(a), 260);
      }
    }
    // a boss with forms still to come cannot be killed past them in one blow
    if (t.hp <= 0 && t.hpFloor > 0) t.hp = t.hpFloor;
    // the beast does not die at its last wound: it falls, and crawls for its crown
    if (t.hp <= 0 && t.lastStand) { t.hp = 1; t.lastStand = false; PZ.Bosses.crawl(s, t); }
    // a last wound that is not a death (the Necromancer's last breath)
    if (t.hp <= 0 && t.onZero) { t.hp = 1; const f = t.onZero; t.onZero = null; f(s, t); }
    if (t.hp <= 0) {
      kill(s, t, src, opts.cause);
      // Overkill: a kill of yours hurts the nearest enemy, by a little and whatever damage was left over
      if ((byP || (src && src.team === 'ally')) && m.overkill && t.team === 'enemy') {
        let best = null, bd = 300;
        for (const o of s.entities) {
          if (!o.alive || o.team !== 'enemy' || o.def.unkillable || o.body === 'hollow') continue;
          const d = V.dist(o.x, o.y, t.x, t.y);
          if (d < bd) { bd = d; best = o; }
        }
        if (best) {
          const a = Math.atan2(best.y - t.y, best.x - t.x);
          ev(s, 'leap', { x0: t.x, y0: t.y, x1: best.x, y1: best.y });
          damage(s, best, s.bal.overkillDmg + Math.max(0, amount - hpBefore), src, Math.cos(a), Math.sin(a), 160, { cause: 'overkill' });
        }
      }
    }
    return true;
  }

  // opts: { small: corpse-bloom-sized burst, shock: knockback wave (not an explosion), atk: somebody's own attack (a
  // Bomb's: your attack perks apply to it), sized: R already has Payload in it (an attack's always does),
  // hitsYou: it is yours, but it catches you too (a Bomb you threw) }
  function blast(s, x, y, R, dmg, knock, src, team, skipId, opts) {
    opts = opts || {};
    if (team === 'player' && s.mods.payload && !opts.shock && !opts.atk && !opts.sized) R *= s.mods.payload; // Payload: all your explosions
    ev(s, 'blast', { x, y, R, small: !!opts.small, shock: !!opts.shock, player: team === 'player' });
    s.hitStop = Math.max(s.hitStop, opts.small ? 0.03 : 0.05);
    const list = s.entities.slice();
    for (const t of list) {
      if (!t.alive || t.id === skipId) continue;
      if (!canHit(opts.hitsYou ? 'ally' : team, -1, t)) continue;
      if (opts.spare && opts.spare(t)) continue; // (a caster's own: the Necromancer's burst spares his carriers)
      if (!V.circleInCircle(t.x, t.y, t.r, x, y, R)) continue;
      const a = Math.atan2(t.y - y, t.x - x);
      damage(s, t, dmg, src, Math.cos(a), Math.sin(a), knock, { team, cause: 'a blast', atk: !!opts.atk });
    }
    if (team === 'player' && s.mods.shrapnel && !opts.small) { // (Grand Entrance's shockwave counts too)
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * V.TAU + R * 0.013;
        const pr = spawnProj(s, x + Math.cos(a) * 10, y + Math.sin(a) * 10, a, 470, 5, 1 + (s.mods.blackTongue ? 1 : 0), 'player', s.player ? s.player.id : -1, 90);
        pr.life = 0.6 * s.mods.boltRange;
      }
    }
  }

  function kill(s, e, src, cause) {
    if (!e.alive || (s.demo && e.isPlayer)) return;
    e.alive = false;
    e.hp = 0;
    const m = s.mods;
    const byFooled = !!(src && src.team === 'enemy' && src.alive && fooled(s, src));
    const byPlayer = !!(src && (src.isPlayer || src.team === 'ally' || src.team === 'player' || byFooled));
    const byEnemy = !!(src && src.team === 'enemy' && src.id !== e.id && e.team === 'enemy' && !byFooled);
    // multi-kill tracking (world time: frozen time keeps the streak alive)
    let combo = 0;
    if (e.team === 'enemy' && e.body !== 'shade' && cause !== 'unmade') { // (the unmade die all at once: no streak)
      if (s.t - s.combo.last <= s.bal.comboWindow) s.combo.n++; else s.combo.n = 1;
      s.combo.last = s.t;
      combo = s.combo.n;
    }
    ev(s, 'death', { x: e.x, y: e.y, id: e.id, body: e.body, facing: e.facing, r: e.r, elite: e.elite, team: e.team, pit: !!e.fellInPit, byPlayer, byEnemy, combo, keyholder: !!e.keyholder });
    // dash kills (Skewered deed)
    if (src && src.isPlayer && src.state === 'strike' && src.atk && src.atk.kind === 'dash' && e.team === 'enemy') src.dashKills = (src.dashKills || 0) + 1;

    if (e.isPlayer) {
      // elite traits you possessed go off when your host dies
      if (e.body !== 'spirit' && e.elite === 'volatile') blast(s, e.x, e.y, 100, 2, 240, e, 'player', e.id);
      if (e.body !== 'spirit' && e.elite === 'vengeful') {
        for (let i = 0; i < 8; i++) { const a = (i / 8) * V.TAU + e.facing; const pr = spawnProj(s, e.x, e.y, a, 380, 6, 1 + (m.blackTongue ? 1 : 0), 'player', e.id, 80); pr.life = 1.2 * s.mods.boltRange; }
      }
      if (e.body !== 'spirit' && e.elite === 'broodladen') for (const sx of [-1, 1]) summonRat(s, e.x + sx * 26, e.y, 'ally', e); // your brood, for once
      if (e.body !== 'spirit' && m.deathThroes && e.atk && cause !== 'its own blast') deathThroes(s, e);
      eject(s, e, cause);
      return;
    }
    if (e.team === 'ally') {
      if (e.thrownBy && e.state === 'move') e.strikeBonus = (e.retaliateReady ? 2 : 0) + (e.spiteReady ? s.mods.spite : 0); // (killed before its attack: it explodes with what it has readied)
      if (e.thrownBy && !e.noDeathBlast) blast(s, e.x, e.y, e.atk.R, e.atk.dmg, e.atk.knock, e, 'player', e.id, { atk: !e.byHand, sized: true, hitsYou: true }); // a Bomb you threw
      if (soul(e) && m.deathThroes && e.atk && !e.thrownBy && cause !== 'its own blast') deathThroes(s, e);
      if (soul(e) && m.haunt) blast(s, e.x, e.y, 110, m.haunt, 260, e, 'player', e.id);
      return;
    }

    // enemy died
    if (byPlayer) s.hitStop = Math.max(s.hitStop, s.bal.hitStopKill + Math.min(0.05, 0.012 * (combo - 1)));
    if (combo >= 2) {
      ev(s, 'multikill', { x: e.x, y: e.y, n: combo });
      if (m.tithe && !e.summoned) { s.stats.essence += 1; ev(s, 'essence', { x: e.x, y: e.y, amount: 1 }); } // summons pay nothing: no farms
    }
    if (e.body !== 'shade' && !e.def.boss) {
      const h = makeHusk(s, e, src);
      if (byEnemy && m.ventriloquy) { h.t *= 2; h.max *= 2; }
    }

    if (e.body !== 'shade' && !e.summoned) {
      const gain = (e.elite ? s.bal.essenceElite + m.robber : s.bal.essenceNormal) + (byEnemy && m.ventriloquy ? 1 : 0);
      s.stats.essence += gain;
      ev(s, 'essence', { x: e.x, y: e.y, amount: gain });
    }
    // Reaper's Rhythm: kills ready your next attack
    const pl = s.player;
    if (byPlayer && m.reaper && pl && pl.alive && pl.body !== 'spirit') {
      if (pl.state === 'move') pl.cd = 0; else pl.reaperReady = true;
      ev(s, 'reaper', { id: pl.id, x: pl.x, y: pl.y });
    }
    if (e.body !== 'shade') s.stats.kills++;
    if (byPlayer && m.knell) knellCount(s);
    if (src && src.alive && src.def.healOnKill && !src.hand) { src.hp = Math.min(src.maxHp, src.hp + src.def.healOnKill); ev(s, 'heal', { id: src.id, x: src.x, y: src.y }); }
    // Gorge: any kill of yours counts, and heals the host you wear now (with none, the heal waits for your next kill in one)
    if (byPlayer && m.gorge) {
      s.gorgeCount++;
      if (s.gorgeCount >= s.bal.gorgeEvery && pl && pl.alive && pl.body !== 'spirit') {
        s.gorgeCount = 0;
        if (pl.hp < pl.maxHp) { pl.hp++; ev(s, 'heal', { id: pl.id, x: pl.x, y: pl.y }); }
      }
    }
    // death effects
    if (e.def.deathBlast && !e.noDeathBlast) {
      const d = e.def.deathBlast;
      blast(s, e.x, e.y, d.R, d.dmg, d.knock, e, 'enemy', e.id);
    }
    if (e.elite === 'volatile') blast(s, e.x, e.y, 100, 2, 240, e, 'enemy', e.id);
    // chain reactions: corpses that burst (credited to you, so they chain)
    const burstSrc = s.player;
    if (burstSrc && ((byPlayer && m.corpseBloom) || (byEnemy && m.marionette))) {
      blast(s, e.x, e.y, 82, 1, 170, burstSrc, 'player', e.id, { small: true });
    }
    if (e.elite === 'broodladen') for (const sx of [-1, 1]) summonRat(s, e.x + sx * 26, e.y, 'enemy', e);
    if (e.elite === 'vengeful') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * V.TAU + e.facing;
        spawnProj(s, e.x, e.y, a, 360, 6, 1, 'enemy', e.id, 80);
      }
    }
    if (e.def.boss) PZ.Bosses.onBossDeath(s, e);
    if (e.keyholder) {
      // Headhunter: the sooner the Keyholder falls, the more it pays
      if (byPlayer && m.headhunter) {
        let left = 0;
        for (const o of s.entities) if (o.alive && o.team === 'enemy' && o.body !== 'shade' && !o.def.boss && !o.summoned) left++;
        const gain = Math.min(s.bal.headhunterMax, left);
        if (gain) { s.stats.essence += gain; ev(s, 'essence', { x: e.x, y: e.y, amount: gain }); ev(s, 'headhunter', { x: e.x, y: e.y, amount: gain }); }
      }
      openPortal(s);
    }
    if (e.revenant && s.run && s.run.revenant) {
      s.run.revenant.slain = true;
      s.stats.essence += s.bal.revenantEssence;
      ev(s, 'essence', { x: e.x, y: e.y, amount: s.bal.revenantEssence });
      ev(s, 'revenant', { x: e.x, y: e.y, name: e.revenant });
    }
  }

  function makeHusk(s, e, src) {
    const m = s.mods;
    const fromPlayer = !!(src && (src.isPlayer || src.hand || src.team === 'ally'));
    let t = Math.max(1, s.bal.huskTime + m.huskTimeAdd + (fromPlayer ? m.ownHuskAdd : -m.foreignHuskSub));
    if (e.elite === 'fleeting') t = Math.min(t, 1); // Fleeting: grab it now or never
    if (e.elite === 'royal') t = Math.max(t, 6); // a royal body waits for you a while: the court is your key
    const h = {
      id: s.nextId++, body: e.body, elite: e.elite, x: e.x, y: e.y, facing: e.facing, r: e.r,
      t, max: t, infinite: !!(m.mirror && !s.bal.mirrorFades), kept: !!(m.mirror && s.bal.mirrorFades), marked: false, born: s.t,
    };
    if (e.fellInPit) { h.overPit = true; }
    s.husks.push(h);
    ev(s, 'husk', { id: h.id, x: h.x, y: h.y, body: h.body });
    return h;
  }

  // ------------------------------------------------------------------ player
  function makeSpirit(s, x, y) {
    const e = makeEntity(s, 'spirit', x, y, 'player');
    e.isPlayer = true;
    e.speed = s.bal.spiritSpeed * s.mods.spiritSpeedMul;
    e.parryT = 0; e.parryRec = 0; e.parryLeft = s.bal.parryCharges;
    s.player = e;
    return e;
  }

  function makePlayerHost(s, body, x, y, elite, carry) {
    const e = makeEntity(s, body, x, y, 'player');
    e.isPlayer = true;
    const m = s.mods;
    e.maxHp = Math.max(1, B[body].hp - (m.hollowBones && B[body].hp >= 3 ? 1 : 0) + m.maxHpAdd); // Hollow Bones spares the small
    e.hp = e.maxHp;
    e.speed = B[body].speed * m.hostSpeedMul * s.bal.hostSpeedMul;
    e.parryT = 0; e.parryRec = 0; e.parryLeft = s.bal.parryCharges;
    if (elite) applyElite(e, elite);
    if (carry) { e.maxHp = carry.maxHp; e.hp = carry.hp; e.rot = 0 /* rot starts over on every floor */; e.warded = !!carry.warded; e.noRot = !!carry.noRot; }
    computeAtk(s, e);
    s.player = e;
    return e;
  }

  function eject(s, host, cause) {
    const m = s.mods;
    if (m.haunt) blast(s, host.x, host.y, 110, m.haunt, 260, host, 'player', host.id);
    const sp = makeSpirit(s, host.x, host.y);
    sp.px = host.px; sp.py = host.py;
    sp.vx = host.vx * 0.5; sp.vy = host.vy * 0.5;
    sp.invuln = (m.ejectInvuln > 0 ? m.ejectInvuln : s.bal.ejectInvuln) * m.ejectGraceMul;
    if (cause === 'its own blast') sp.invuln = Math.max(sp.invuln, s.bal.bombInvuln * m.ejectGraceMul); // walk out of your own blast
    sp.invulnMax = sp.invuln;
    s.slowmoT = s.bal.ejectSlowmo;
    s.hitStop = Math.max(s.hitStop, 0.1);
    s.stats.ejections++;
    s.hostFloors = 0;
    s.prevBody = host.body;
    s.prevElite = host.elite;
    fadeOwn(s);
    ev(s, 'eject', { x: host.x, y: host.y, id: sp.id, hostId: host.id, body: host.body });
    if (s.startPhase === false && s.run) s.run.chain.push('✕');
  }

  // A parry refused because time is (nearly) frozen: a tell, at most twice a second, and no cost
  function tooStill(s, p) {
    if (s.realT - (s.stillTellT === undefined ? -9 : s.stillTellT) < 0.5) return;
    s.stillTellT = s.realT;
    ev(s, 'toostill', { x: p.x, y: p.y, id: p.id });
  }

  // ------------------------------------------------------------------ spirit parry
  function canParry(s, p) { return !s.bal.parryCharges || p.parryLeft > 0; }

  // A parried hit: the spirit is untouched, the attacker reels (stunned, knocked away, turned on its own).
  // blastKnock > 0: an explosion. No damage gets through, but its push still does, and nothing reels.
  function deflect(s, p, src, dirx, diry, blastKnock) {
    const b = s.bal;
    const lead = (p.parryMax || b.parryWindow) - p.parryT; // world seconds from click to impact
    p.parryHit = true; p.parryT = 0; // a caught blow ends the parry: move freely again
    p.invuln = Math.max(p.invuln, b.parryInvuln); p.invulnMax = p.invuln;
    if (b.parryCharges) p.parryLeft--;
    s.parryCd = 0;
    const host = p.body !== 'spirit';
    const m = s.mods;
    if (m.spite) s.spiteReady = true; // En Garde (id spite): your next strike, in this body or the next one, deals more
    if (host) {
      p.cd = 0; p.reaperReady = false; // the counter: your next attack is ready now
      p.parryReady = p.state !== 'move'; // (Juggernaut, mid-dash: ready once the dash and its recovery are over)
      if (m.standFast) { p.rot = 0; p.hp = Math.min(p.maxHp, p.hp + b.standFastHeal); ev(s, 'heal', { id: p.id, x: p.x, y: p.y }); }
    }
    // consecutive parries climb (world time: standing still keeps the streak)
    s.parryChain = s.t - (s.parryLastT === undefined ? -99 : s.parryLastT) < 3 ? (s.parryChain || 0) + 1 : 1;
    s.parryLastT = s.t;
    s.hitStop = Math.max(s.hitStop, b.parryHitStop);
    s.slowmoT = Math.max(s.slowmoT, b.parrySlowmo);
    if (s.run && s.run.parry) { const P = s.run.parry; P.ok++; P.lead += lead; }
    ev(s, 'deflect', { x: p.x - dirx * p.r, y: p.y - diry * p.r, ang: Math.atan2(-diry, -dirx), id: p.id, n: s.parryChain, lead, host, blast: blastKnock > 0 });
    reelFrom(s, p, src, dirx, diry, blastKnock);
  }

  // Juggernaut on an ally: its dash parries too, with what your parry perks give a host (they go to it, not to you)
  function allyParry(s, e, src, dirx, diry, blastKnock) {
    const m = s.mods;
    e.invuln = Math.max(e.invuln, s.bal.parryInvuln);
    e.cd = 0; e.parryReady = e.state !== 'move';
    if (m.spite) e.spiteReady = true;
    if (m.standFast) { e.hp = Math.min(e.maxHp, e.hp + s.bal.standFastHeal); ev(s, 'heal', { id: e.id, x: e.x, y: e.y }); }
    ev(s, 'clang', { x: e.x - dirx * e.r, y: e.y - diry * e.r, id: e.id, ang: Math.atan2(-diry, -dirx) });
    reelFrom(s, e, src, dirx, diry, blastKnock);
  }

  // What a parry by `p` does to whoever attacked it
  function reelFrom(s, p, src, dirx, diry, blastKnock) {
    const b = s.bal, host = p.body !== 'spirit';
    if (blastKnock > 0) {
      p.kx += dirx * blastKnock * 0.8; p.ky += diry * blastKnock * 0.8; p.knockT = 0.2;
      if (src && src.alive && !src.isPlayer && src.def.boss) bossReel(s, src); // a boss's own blast: it reels all the same
      return;
    }
    if (!src || !src.alive || src.isPlayer || !B[src.body]) return;
    if (src.poise !== undefined) PZ.Bosses.parried(s, src); // a boss with poise: three parries break its guard
    const a = Math.atan2(src.y - p.y, src.x - p.x);
    const stun = b.parryStagger + stunAdd(s);
    if (!src.def.boss) {
      // reel: the swing ends, no new one until the stun is over, then it turns on its own kind
      src.state = 'move'; src.st = 0; src.cd = Math.max(src.cd, stun);
      src.stunT = stun;
      turnParried(s, src, stun);
    } else if (!src.noReel) bossReel(s, src); // (the risen King does not reel from one parried blow: his poise does)
    if (!src.def.heavy) { src.kx += Math.cos(a) * 340; src.ky += Math.sin(a) * 340; src.knockT = 0.22; }
    const dmg = src.team === 'ally' ? 0 : host ? b.parryHostDamage : b.parryDamage; // (your own ally reels, unhurt)
    if (dmg > 0) damage(s, src, dmg, p, Math.cos(a), Math.sin(a), 0, { cause: 'a parry' });
  }

  // What you parry turns on its own kind once its stun is over (never sooner than a Provoke it was already under)
  function turnParried(s, e, stun) {
    if (e.def.unkillable || e.team === 'ally') return;
    e.provokeT = Math.max(e.provokeT, s.mods.misdirect ? s.bal.misdirectTime : 3) + stun;
    if (s.mods.misdirect) e.misdirected = true;
  }

  // Death Knell: every few kills of yours in one unbroken chain toll a knell that stuns and marks everything near you
  function knellCount(s) {
    const b = s.bal;
    s.knellN = s.t - (s.knellLast === undefined ? -99 : s.knellLast) <= b.knellWindow ? (s.knellN || 0) + 1 : 1;
    s.knellLast = s.t;
    if (s.knellN % b.knellEvery) return;
    const p = s.player;
    for (let i = 0, n = s.entities.length; i < n; i++) {
      const o = s.entities[i];
      if (!o.alive || o.team !== 'enemy' || o.def.boss || V.dist(o.x, o.y, p.x, p.y) > b.knellRadius + o.r) continue;
      const stun = b.knellStun + stunAdd(s);
      o.state = 'move'; o.st = 0; o.cd = Math.max(o.cd, stun);
      o.stunT = Math.max(o.stunT || 0, stun);
      if (!o.def.unkillable && !o.painMark) { o.painMark = true; ev(s, 'mark', { id: o.id, x: o.x, y: o.y }); } // and your next hit on it deals +2
    }
    ev(s, 'knell', { x: p.x, y: p.y, r: b.knellRadius });
  }

  // Concussion: every stun you cause lasts longer
  function stunAdd(s) { return s.mods.concussion; } // Concussion: extra world seconds

  // A boss reels from a parried blow too: the blow ends, and so does whatever it would have chained next
  function bossReel(s, e) {
    if (e.state !== 'move') { e.state = 'move'; e.st = 0; }
    e.stunT = Math.max(e.stunT || 0, s.bal.parryBossStagger + stunAdd(s));
    if (e.still) { e.grabT = 0; e.blink = null; }
  }

  // Readability cue: an attacker glints parryCueLead before its blow would land on you
  function parryCues(s) {
    const p = s.player;
    if (!s.bal.parryCue || !p.alive || s.startPhase || (p.body !== 'spirit' && !s.bal.parryHost)) return;
    for (const e of s.entities) {
      if (!e.alive || e.isPlayer || e.state !== 'windup' || e.glinted || !e.atk) continue;
      const a = e.atk, d = V.dist(e.x, e.y, p.x, p.y) - p.r - e.r, bolt = a.kind === 'shot' || a.kind === 'hook';
      const reach = a.kind === 'arc' ? a.R : a.kind === 'dash' ? a.dist : a.kind === 'blast' || a.kind === 'detonate' ? a.R : a.kind === 'ring' ? a.r1 : a.kind === 'cleave' ? a.dist : bolt ? a.range || 0 : 0;
      if (!reach || d > reach + 20) continue;
      // one that isn't after you (an ally, or an enemy turned on its own) glints only if you stand in its blow's way
      if ((a.kind === 'arc' || a.kind === 'dash') && (e.team === 'ally' || PZ.AI.turned(s, e))) {
        const off = Math.abs(V.angDiff(e.adir, Math.atan2(p.y - e.y, p.x - e.x)));
        if (off > (a.kind === 'arc' ? a.half : 0.1) + Math.asin(Math.min(1, (p.r + e.r) / (d + p.r + e.r || 1)))) continue;
      }
      if (a.kind === 'cleave' && !V.circleInCapsule(p.x, p.y, p.r, e.x, e.y, e.x + Math.cos(e.adir) * a.dist, e.y + Math.sin(e.adir) * a.dist, a.width)) continue; // (its line is fixed: it glints if you stand in it)
      let impact = a.windup * (e.wmul || 1) - e.st;
      if (bolt) impact += Math.max(0, d) / a.projSpeed; // (from farther off, the bolt itself glints in flight: below)
      if (a.kind === 'dash') impact += Math.max(0, d) / (a.dist / a.strike);
      if (impact <= s.bal.parryCueLead) { e.glinted = true; ev(s, 'glint', { x: e.x, y: e.y, id: e.id, r: e.r }); }
    }
    // a bolt in flight glints as it comes due (one that would hit you where you stand; its own time: soul-fire is live)
    for (const pr of s.projs) {
      if (!pr.alive || pr.glinted || pr.team === 'player' || pr.ownerId === p.id || (pr.snatch && p.body === 'spirit')) continue;
      const dx = p.x - pr.x, dy = p.y - pr.y, sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy) || 1, along = (dx * pr.vx + dy * pr.vy) / sp, R = p.r + pr.r;
      if (along <= 0 || (along - R) / sp > s.bal.parryCueLead || Math.abs(dx * pr.vy - dy * pr.vx) / sp > R) continue;
      pr.glinted = true;
      ev(s, 'glint', { x: pr.x, y: pr.y, id: pr.id, r: pr.r, bolt: true });
    }
  }

  // Pallbearer: the host you swap out of stands up at your side a while, then crumbles (Haunt goes off then)
  function pallbearer(s, old) {
    const a = makeEntity(s, old.body, old.x, old.y, 'ally', { facing: old.facing });
    a.maxHp = old.maxHp; a.hp = old.hp; a.summoned = true; a.pallT = s.bal.pallbearerTime; a.cd = 0.4; a.speed = old.speed;
    a.hostElite = old.elite; a.hostWarded = old.warded; // (for Open Grave's husk: it fights without them)
    a.px = old.px; a.py = old.py;
    computeAtk(s, a);
    ev(s, 'pallrise', { x: a.x, y: a.y, id: a.id, from: old.id, body: a.body });
  }
  function pallCrumble(s, a) {
    a.alive = false;
    if (s.mods.openGrave) { leaveHost(s, a); if (s.player.body === 'spirit') fadeOwn(s); } // Open Grave: its fight over, it lies down where it stands
    else ev(s, 'crumble', { x: a.x, y: a.y, id: a.id, body: a.body, facing: a.facing, r: a.r });
    if (s.mods.haunt) blast(s, a.x, a.y, 110, s.mods.haunt, 260, a, 'player', a.id);
  }
  // Open Grave: the host you swap out of stays as a husk with the HP it had (h.own: what it takes back when you return
  // to it). It doesn't fade while you have a host and it is your last one; after that it fades as any husk does.
  function fadeOwn(s) {
    for (const h of s.husks) if (h.mine) { h.mine = h.infinite = false; h.t = h.max = Math.max(1, s.bal.huskTime + s.mods.huskTimeAdd); }
  }
  function leaveHost(s, old) {
    fadeOwn(s);
    const ally = !old.isPlayer;
    s.husks.push({
      id: s.nextId++, body: old.body, elite: ally ? old.hostElite : old.elite, x: old.x, y: old.y, facing: old.facing, r: B[old.body].r,
      t: s.bal.huskTime, max: s.bal.huskTime, infinite: true, kept: !!(s.mods.mirror && s.bal.mirrorFades), marked: false, born: 0, mine: true,
      own: { hp: old.hp, maxHp: old.maxHp, warded: !!(ally ? old.hostWarded : old.warded), noRot: !!old.noRot },
    });
    ev(s, 'hostleft', { x: old.x, y: old.y, id: old.id, body: old.body, r: old.r });
  }
  // Carrion: while the swap recharges, a host eats the husk instead: +1 HP, and the recharge is shorter
  function devour(s, p, h) {
    s.husks.splice(s.husks.indexOf(h), 1);
    ev(s, 'huskfade', { x: h.x, y: h.y, body: h.body, facing: h.facing, r: h.r });
    s.swapCd = Math.max(0, s.swapCd - s.bal.carrionCut);
    if (p.hp < p.maxHp) p.hp++;
    ev(s, 'heal', { id: p.id, x: p.x, y: p.y });
    ev(s, 'devour', { x: h.x, y: h.y, id: p.id, body: h.body });
  }

  // Soul Leap's target: of the husks in leap range, the one nearest the point you aim at (the renderer marks it)
  function leapTarget(s, p, ax, ay) {
    let best = null, bd = 1e9;
    for (const h of s.husks) {
      if (h.start || V.dist(h.x, h.y, p.x, p.y) > s.bal.leapRange) continue;
      const d = V.dist(h.x, h.y, ax, ay);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  function huskVitality(h) {
    const v = h.marked || h.infinite ? 1 : V.clamp(h.t / h.max, 0, 1);
    return h.own ? Math.min(v, h.own.hp / h.own.maxHp) : v;
  }
  // the HP a host you left (Open Grave) wakes with: what it had, or less once it fades
  function ownHp(h) { return Math.max(1, Math.min(h.own.hp, Math.ceil(h.own.maxHp * (h.infinite ? 1 : V.clamp(h.t / h.max, 0, 1))))); }

  function possess(s, husk) {
    const m = s.mods;
    const old = s.player;
    const fromX = old.x, fromY = old.y;
    if (old.body !== 'spirit') {
      const cd = s.bal.swapCooldown * m.swapCdMul;
      s.swapCd = m.swapCdFlat ? Math.min(cd, m.swapCdFlat) : cd;
      s.prevBody = old.body;
      if (m.pallbearer) pallbearer(s, old);
      else if (m.openGrave) leaveHost(s, old);
      else {
        ev(s, 'crumble', { x: old.x, y: old.y, id: old.id, body: old.body, facing: old.facing, r: old.r });
      }
    }
    old.alive = false;
    const e = makePlayerHost(s, husk.body, husk.x, husk.y, husk.elite, husk.own || null);
    // a fading husk yields a weaker body
    e.hp = husk.own ? ownHp(husk) : Math.max(1, Math.ceil(e.maxHp * huskVitality(husk)));
    if (m.hunger && !husk.own) e.hp = e.maxHp; // Hunger: however faded the husk, it wakes whole
    if (old.body !== 'spirit' && m.haunt && !m.pallbearer) blast(s, old.x, old.y, 110, m.haunt, 260, old, 'player', old.id); // Haunt (now you are in the new host: its kills are that host's)
    e.facing = husk.facing;
    e.px = husk.x; e.py = husk.y;
    if (m.swiftPossess) {
      e.invuln = s.bal.swiftGrace;
    } else {
      e.invuln = s.bal.possessInvuln + 0.25;
      s.possessT = s.bal.possessTime;
    }
    if (m.freshStart) e.rotPause = s.bal.freshPause;
    if (m.masque) e.maskT = m.masque; // Masquerade: its kind take you for one of their own (ai.js)
    s.possessAt = s.t;
    s.husks.splice(s.husks.indexOf(husk), 1);
    s.hostFloors = 0;
    s.stats.possessions++;
    if (s.run) {
      s.run.chain.push(husk.body);
      s.run.seen[husk.body] = true;
    }
    if (s.startPhase) {
      s.startPhase = false;
      // the other starting husks crumble
      for (const h of s.husks) if (h.start) { h.marked = false; h.infinite = false; h.t = 0.6; h.max = 0.6; }
      for (const en of s.entities) if (en.team === 'enemy') en.asleep = false;
    }
    ev(s, 'possess', { x: husk.x, y: husk.y, fromX, fromY, id: e.id, body: husk.body, elite: husk.elite, swift: m.swiftPossess, left: husk.infinite || husk.marked ? null : husk.t });
    if (m.entrance) blast(s, husk.x, husk.y, 125, m.entrance, 340, e, 'player', e.id, { shock: true });
    if (m.chainHusk) {
      let best = null, bd = 240;
      for (const o of s.entities) if (o.alive && o.team === 'enemy' && o.hp <= s.bal.chainHp && !o.def.boss && !o.def.unkillable) {
        const d = V.dist(o.x, o.y, e.x, e.y);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) {
        const a = Math.atan2(best.y - e.y, best.x - e.x);
        ev(s, 'chain', { x0: e.x, y0: e.y, x1: best.x, y1: best.y });
        damage(s, best, best.hp, e, Math.cos(a), Math.sin(a), 150, { pierceInvuln: true });
      }
    }
  }

  // ------------------------------------------------------------------ attacks
  // What it has readied goes on the attack it makes now, and is used up (swingBonus). A Bomb or a Rat it sends out takes
  // it along instead, for its own first attack (gives).
  function useReady(s, e) {
    const r = e.retaliateReady, g = e.spiteReady || (e.isPlayer && s.spiteReady);
    e.gives = { r, g };
    e.strikeBonus = e.atk.kind === 'lob' || e.atk.kind === 'summon' ? 0 : (r ? 2 : 0) + (g ? s.mods.spite : 0);
    e.retaliateReady = e.spiteReady = false;
    if (e.isPlayer) s.spiteReady = false; // En Garde (id spite): the attack any parry readied (it took in Counter)
    e.momentumHit = (e.isPlayer || soul(e)) && s.mods.momentum && Math.sqrt(e.vx * e.vx + e.vy * e.vy) >= e.speed * 0.8;
  }

  function beginAttack(s, e, dir) {
    if (!e.atk) return;
    e.state = 'windup'; e.st = 0; e.adir = dir; e.locked = false; e.glinted = false;
    e.wmul = e.slowWindup || 1; // slowWindup: the King's court telegraphs a beat longer
    e.facing = dir;
    if (e.isPlayer && e.atk.kind === 'lob') e.lobD = e.aimD; // (an enemy's: ai.js)
    useReady(s, e);
    ev(s, 'windup', { id: e.id, x: e.x, y: e.y, ang: dir, kind: e.atk.kind });
    if (e.isPlayer && s.mods.deadHands) deadHands(s, e);
  }

  // ---- Dead Hands: the nearest husk within bal.handsRadius attacks when you do, toward your cursor. Its attack is the
  // real one: the husk gets a stand-in body (h.hand, never in s.entities, so nothing can aim at it or hit it) that runs
  // the same attack code as a host in that body, so it looks and lands the same, and ends where it ends (a Hound's husk
  // lies where it pounced to; a Bomb's is gone). It takes the perks that shape attacks (computeAtk; Volley; Riposte), not
  // the ones that add damage: it deals bal.handsDmg. Its kills are yours.
  function handHusk(s) {
    const p = s.player;
    if (!s.mods.deadHands || !p || !p.alive || p.body === 'spirit') return null;
    let best = null, bd = s.bal.handsRadius;
    for (const h of s.husks) {
      if (h.start || !B[h.body].attack) continue;
      const d = V.dist(h.x, h.y, p.x, p.y);
      if (d <= bd) { bd = d; best = h; }
    }
    return best;
  }
  function handBusy(h) { return !!h.hand && (h.hand.state !== 'move' || h.hand.knockT > 0); }
  function deadHands(s, p) {
    const h = handHusk(s);
    if (!h || handBusy(h) || (h.hand && h.hand.hookOut)) return;
    const def = B[h.body];
    if (def.attack.kind === 'summon' && ratsFull(s)) return;
    const e = h.hand || (h.hand = {
      id: h.id, body: h.body, def, team: 'player', isPlayer: false, hand: true, royal: h.elite === 'royal',
      x: h.x, y: h.y, px: h.x, py: h.y, vx: 0, vy: 0, kx: 0, ky: 0, knockT: 0, r: h.r, hp: def.hp, maxHp: def.hp, speed: def.speed,
      facing: h.facing, state: 'move', st: 0, cd: 0, adir: 0, alive: true, invuln: 0, hitSet: [], wallImpact: 0, slamSrc: null, dist: 0, atk: null,
    });
    h.reel = null;
    e.x = e.px = h.x; e.y = e.py = h.y; e.vx = e.vy = e.kx = e.ky = 0;
    computeAtk(s, e);
    const ax = p.x + Math.cos(p.aim) * p.aimD, ay = p.y + Math.sin(p.aim) * p.aimD; // your cursor
    e.lobD = V.dist(ax, ay, e.x, e.y);
    beginAttack(s, e, Math.atan2(ay - e.y, ax - e.x));
  }
  function updateHands(s, wdt) {
    for (let i = s.husks.length - 1; i >= 0; i--) {
      const h = s.husks[i], e = h.hand;
      if (!handBusy(h)) continue;
      if (e.state !== 'move') updateAttack(s, e, wdt);
      if (!e.alive) continue; // (a Bomb's: gone with its explosion)
      knockMove(s, e, wdt);
      if (e.state === 'move') e.vx = e.vy = 0;
      PZ.Physics.move(s, e, 0, 0);
      h.x = e.x; h.y = e.y; h.facing = e.facing;
    }
  }
  // the husk that would attack now turns to your cursor, in real time, as you do
  function aimHands(s, dt) {
    const h = handHusk(s), p = s.player;
    if (!h || handBusy(h) || p.aim === undefined) return;
    h.facing = V.lerpAngle(h.facing, Math.atan2(p.y + Math.sin(p.aim) * p.aimD - h.y, p.x + Math.cos(p.aim) * p.aimD - h.x), 1 - Math.exp(-dt * 12));
  }

  function spawnProj(s, x, y, ang, speed, r, dmg, team, ownerId, knock) {
    const p = {
      id: s.nextId++, x, y, px: x, py: y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      r, dmg, team, ownerId, life: 2.2, knock: knock || 60, alive: true, owner: null, glinted: false, srcBody: null,
    };
    const o = entityById(s, ownerId); // (whose it was, for the death screen, once its thrower is gone)
    if (o) p.srcBody = o.body;
    if (s.mods.ricochet && (team === 'player' || (team === 'ally' && o && carries(o)))) { p.bounces = s.mods.ricochet; p.life *= s.mods.boltRange; } // Ricochet: every bolt you own, from any body
    s.projs.push(p);
    return p;
  }

  // A bolt turned to your side (parried, riposted): it is yours now, so your shot forms apply to it
  // (bonus: what the swing that reflected it had readied; a parry's has none)
  function claimBolt(s, pr, ownerId, bonus) {
    const o = entityById(s, ownerId), team = o && o.team === 'ally' ? 'ally' : 'player';
    pr.team = team; pr.ownerId = ownerId; pr.atk = true; pr.bonus = bonus || 0;
    if (s.mods.ricochet) { pr.bounces = s.mods.ricochet; pr.life *= s.mods.boltRange; }
    if (s.mods.volley) {
      // Volley: a claimed bolt splits in three
      const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy), a = Math.atan2(pr.vy, pr.vx);
      for (const d of [-0.17, 0.17]) {
        const q = spawnProj(s, pr.x, pr.y, a + d, sp, pr.r, pr.dmg, team, ownerId, pr.knock);
        q.atk = true; q.life = pr.life; q.pierce = pr.pierce; q.bonus = pr.bonus;
      }
    }
  }

  // How many bolts a shot fires (Volley adds two to yours and your allies')
  function fanCount(s, a, e) { return (a.count || 1) + ((carries(e) || e.hand) && s.mods.volley ? 2 : 0); }

  function strikeStart(s, e) {
    const a = e.atk;
    const ca = Math.cos(e.adir), sa = Math.sin(e.adir);
    const side = sideOf(s, e); // (a fooled enemy's blows land for you)
    ev(s, 'strike', { id: e.id, x: e.x, y: e.y, ang: e.adir, kind: a.kind, R: a.R, half: a.half, dist: a.dist, player: e.isPlayer });
    switch (a.kind) {
      case 'arc': {
        const ox = e.x + ca * (a.lunge || 0) * 0.5, oy = e.y + sa * (a.lunge || 0) * 0.5;
        e.lungeV = (a.lunge || 0) / Math.max(0.01, a.strike);
        for (let i = 0, n = s.entities.length; i < n; i++) { // (entities spawned by these hits are not struck)
          const t = s.entities[i];
          if (!canHit(side, e.id, t)) continue;
          if (V.circleInArc(t.x, t.y, t.r, ox, oy, a.R, e.adir, a.half)) {
            const ang = Math.atan2(t.y - e.y, t.x - e.x);
            damage(s, t, a.dmg, e, Math.cos(ang), Math.sin(ang), a.knock, { atk: true });
          }
        }
        if ((carries(e) || e.hand) && s.mods.riposte) riposte(s, e, ox, oy, a);
        if (carries(e)) {
          if (s.mods.echo) s.echoes.push({ t: s.t + 0.3, kind: 'arc', x: ox, y: oy, ang: e.adir, R: a.R, half: a.half, knock: a.knock });
        }
        break;
      }
      case 'dash':
        e.hitSet.length = 0;
        e.dashKills = 0;
        e.dashV = a.dist / a.strike;
        e.dashX0 = e.x; e.dashY0 = e.y;
        break;
      case 'shot': {
        // a fan of `count` bolts (Volley adds two); quills (count > 1) expire at their range
        const n = fanCount(s, a, e), spread = a.spread || 0.17;
        const dmg = a.dmg + (carries(e) && s.mods.blackTongue ? 1 : 0); // Black Tongue: +1 on your bolts
        for (let i = 0; i < n; i++) {
          const ang = e.adir + (i - (n - 1) / 2) * spread;
          const p = spawnProj(s, e.x + Math.cos(ang) * (e.r + 4), e.y + Math.sin(ang) * (e.r + 4), ang, a.projSpeed, a.projR, dmg, side, e.id, a.knock);
          p.range = a.range; p.glinted = e.glinted;
          if (a.count > 1) p.life = a.range / a.projSpeed; else if (a.reach) p.life *= a.reach;
          if (carries(e)) { p.atk = true; p.bonus = swingBonus(s, e); } // (kept in flight, whatever you do next)
        }
        if (carries(e) && s.mods.echo) s.echoes.push({ t: s.t + 0.3, kind: 'shot', x: e.x + ca * (e.r + 4), y: e.y + sa * (e.r + 4), ang: e.adir, speed: a.projSpeed, r: a.projR, n, spread, life: a.count > 1 ? a.range / a.projSpeed : 0, reach: a.reach });
        break;
      }
      case 'hook': {
        // a hook on a chain (the Gravedigger): it flies to its range; a catch drags (hookCatch)
        const p = spawnProj(s, e.x + ca * (e.r + 4), e.y + sa * (e.r + 4), e.adir, a.projSpeed, a.projR, a.dmg, side, e.id, 0);
        p.hook = true; p.life = a.range / a.projSpeed; p.glinted = e.glinted; p.bounces = 0; // (Ricochet: a hook on a chain doesn't bounce)
        if (carries(e)) { p.atk = true; p.bonus = swingBonus(s, e); }
        e.hookOut = true; // (its hand is empty until the hook is gone: rigs.js)
        break;
      }
      case 'blast':
        blast(s, e.x, e.y, a.R * (e.scale || 1), a.dmg, a.knock, e, side, e.id, { atk: true });
        if (e.isPlayer) {

          if (s.mods.echo) s.echoes.push({ t: s.t + 0.3, kind: 'blast', x: e.x, y: e.y, R: a.R });
        }
        break;
      case 'ring': {
        ev(s, 'ring', { x: e.x, y: e.y, r0: a.r0, r1: a.r1 });
        for (let i = 0, n = s.entities.length; i < n; i++) {
          const t = s.entities[i];
          if (!canHit(side, e.id, t)) continue;
          if (V.circleInRing(t.x, t.y, t.r, e.x, e.y, a.r0, a.r1)) {
            const ang = Math.atan2(t.y - e.y, t.x - e.x);
            damage(s, t, a.dmg, e, Math.cos(ang), Math.sin(ang), a.knock);
          }
        }
        break;
      }
      case 'detonate':
        e.noDeathBlast = true;
        // (a Bomb you threw, or Pallbearer's, explodes as yours, for Shrapnel, but like any ally's attack it can hit you)
        if (carries(e) && !e.isPlayer) blast(s, e.x, e.y, a.R, a.dmg, a.knock, e, 'player', e.id, { atk: !e.byHand, sized: true, hitsYou: true });
        else blast(s, e.x, e.y, a.R, a.dmg, a.knock, e, side, e.id, { atk: true });
        if (e.hand) { e.alive = false; const i = s.husks.findIndex((h) => h.hand === e); if (i >= 0) s.husks.splice(i, 1); break; } // Dead Hands: the husk is spent
        if (s.mods.echo && carries(e)) s.echoes.push({ t: s.t + 0.3, kind: 'blast', x: e.x, y: e.y, R: a.R });
        kill(s, e, e, 'its own blast');
        break;
      case 'lob':
        throwBomb(s, e, a, e.adir, e.lobD, e.gives);
        break;
      case 'summon': {
        const n = a.count || 1;
        for (let i = 0; i < n; i++) {
          const ang = e.adir + (i - (n - 1) / 2) * 0.8;
          const x = e.x + Math.cos(ang) * (a.spawnDist + e.r), y = e.y + Math.sin(ang) * (a.spawnDist + e.r);
          summonRat(s, x, y, side === 'enemy' ? 'enemy' : 'ally', e, e.gives); // (a fooled Caller calls rats for you)
        }
        break;
      }
    }
    // a scripted boss's own kinds of blow (spells, cleaves) land through its script
    if (e.onStrike) e.onStrike(s, e);
  }

  // Where a throw lands: `dist` along `ang`, within reach and off the walls (one shared point: the aim preview asks every frame)
  const SPOT = { x: 0, y: 0 };
  function lobSpot(s, e, a, ang, dist) {
    const d = V.clamp(dist === undefined ? a.range * 0.7 : dist, e.r + B.bomb.r + 8, a.range);
    SPOT.x = V.clamp(e.x + Math.cos(ang) * d, 40, s.arena.W - 40);
    SPOT.y = V.clamp(e.y + Math.sin(ang) * d, 40, s.arena.H - 40);
    return SPOT;
  }
  // The Bombardier's throw: a Bomb. It flies over everything (it waits among the raises until it lands), then walks and
  // explodes as any Bomb does. Yours hunts your enemies, but its explosion can hit you.
  // With a.max of its own out already, a throw makes the oldest explode.
  // gives: what its thrower had readied (En Garde, Retaliate: see beginAttack)
  function throwBomb(s, e, a, ang, dist, gives) {
    let n = pendingRaises(s, (r) => r.opts.lob && r.opts.lob.by === e.id), oldest = null;
    for (const o of s.entities) if (o.alive && o.thrownBy === e.id) { n++; if (!oldest && o.state === 'move') oldest = o; }
    if (n >= a.max && oldest) beginAttack(s, oldest, oldest.facing);
    const q = lobSpot(s, e, a, ang, dist), ca = Math.cos(ang), sa = Math.sin(ang);
    const r = raise(s, 'bomb', q.x, q.y, sideOf(s, e) === 'enemy' ? 'enemy' : 'ally', {
      delay: a.fly, summoned: true, ev: 'bombland', lob: { by: e.id, x0: e.x + ca * e.r * 1.4, y0: e.y + sa * e.r * 1.4 },
      init: (b) => {
        b.thrownBy = e.id; b.cd = 0; b.byHand = !!e.hand;
        take(b, gives);
        if (b.team === 'ally') { b.maxHp = b.hp = Math.max(1, b.maxHp + s.mods.maxHpAdd); b.speed *= s.mods.hostSpeedMul; } // your max-HP and speed perks (as your rats)
      },
    });
    ev(s, 'lob', { x: r.opts.lob.x0, y: r.opts.lob.y0, id: r.id, ang });
    return r;
  }

  function take(e, gives) { if (gives) { e.retaliateReady = !!gives.r; e.spiteReady = !!gives.g; } }

  // You have all the allies a Caller can call (3): your Caller doesn't attack until one is gone
  function ratsFull(s) {
    let n = pendingRaises(s, (r) => r.team === 'ally' && r.body !== 'shade' && !r.opts.lob);
    for (const o of s.entities) if (o.alive && o.team === 'ally' && !o.thrownBy && o.body !== 'shade') n++;
    return n >= 3;
  }

  // A rat rises (for a caller, the Mother, a brood). Returns its raise (see raise), or null at the cap (the Mother's
  // helpers don't count toward it: they never cost her a Rat).
  function summonRat(s, x, y, team, owner, gives) {
    if (team === 'enemy') {
      let n = pendingRaises(s, (r) => r.team === 'enemy' && r.opts.summoned && !r.opts.lob && !r.opts.helper);
      for (const o of s.entities) if (o.alive && o.summoned && !o.thrownBy && !o.helper && o.team === 'enemy') n++;
      if (n >= 6) return null;
    } else {
      if (ratsFull(s)) return null;
    }
    return raise(s, 'rat', x, y, team, {
      summoned: true,
      init: (r) => {
        r.cd = 0.4;
        take(r, gives);
        if (team === 'ally') { r.maxHp = r.hp = Math.max(1, 1 + s.mods.maxHpAdd); r.speed *= s.mods.hostSpeedMul; } // your max-HP and speed perks
      },
    });
  }

  // ------------------------------------------------------------------ raise rings
  // Nothing simply appears: every body that joins a floor climbs out of a raise ring. The ring is marked
  // now and the body arrives bal.raiseDelay later, in world time (so it waits while you stand still).
  // opts: { delay, facing, summoned (no essence), init(e) (stats and flags on arrival), ev (arrival event,
  // default 'summon'), lob { by, x0, y0 } (no ring: a thrown Bomb on its way, see throwBomb) }
  function raise(s, body, x, y, team, opts) {
    opts = opts || {};
    const delay = opts.delay !== undefined ? opts.delay : s.bal.raiseDelay;
    const r = { id: s.nextId++, body, x, y, team, t: delay, pt: delay, max: delay, r: B[body].r, opts };
    s.raises.push(r);
    if (!opts.lob) ev(s, 'raisemark', { x, y, id: r.id, r: r.r, ally: team === 'ally' });
    return r;
  }
  function pendingRaises(s, pred) {
    let n = 0;
    for (const r of s.raises) if (pred(r)) n++;
    return n;
  }
  // the body arrives: returns it
  function landRaise(s, r) {
    const i = s.raises.indexOf(r);
    if (i < 0) return null;
    s.raises.splice(i, 1);
    const e = makeEntity(s, r.body, r.x, r.y, r.team, { facing: r.opts.facing });
    PZ.Physics.move(s, e, 0, 0);
    if (r.opts.summoned) e.summoned = true;
    if (r.opts.init) r.opts.init(e);
    computeAtk(s, e);
    ev(s, r.opts.ev || 'summon', { x: e.x, y: e.y, id: e.id, ally: r.team === 'ally', ring: r.id, r: e.r });
    return e;
  }
  function updateRaises(s, wdt) {
    for (let i = 0; i < s.raises.length; i++) {
      const r = s.raises[i];
      r.t -= wdt;
      if (r.t <= 0) { landRaise(s, r); i--; }
    }
  }
  // a fallen boss takes its pending summons with it
  function cancelRaises(s, pred) {
    for (let i = s.raises.length - 1; i >= 0; i--) if (pred(s.raises[i])) { ev(s, 'raisecancel', { id: s.raises[i].id }); s.raises.splice(i, 1); }
  }

  // Riposte: an arc swing catches enemy bolts and fires them back along the swing
  function riposte(s, e, ox, oy, a) {
    for (const pr of s.projs) {
      if (!pr.alive || pr.team !== 'enemy' || pr.hook) continue; // (a Gravedigger's hook is no bolt: parry it)
      if (!V.circleInArc(pr.x, pr.y, pr.r + 6, ox, oy, a.R + 14, e.adir, a.half + 0.2)) continue;
      const sp = Math.max(520, Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy) * 1.25);
      pr.vx = Math.cos(e.adir) * sp; pr.vy = Math.sin(e.adir) * sp;
      pr.life = 2; pr.dmg = Math.max(pr.dmg, 1) + 1;
      if (s.mods.blackTongue) { pr.dmg += 1; pr.pierce = true; pr.hits = null; } // Black Tongue
      claimBolt(s, pr, e.id, swingBonus(s, e));
      ev(s, 'reflect', { x: pr.x, y: pr.y, ang: e.adir });
    }
  }

  // Reflect a projectile off an obstacle (step back to its previous position first)
  function bounce(pr, ob) {
    let nx, ny;
    if (ob.kind === 'circle') { nx = pr.px - ob.x; ny = pr.py - ob.y; }
    else {
      const cx = V.clamp(pr.px, ob.x, ob.x + ob.w), cy = V.clamp(pr.py, ob.y, ob.y + ob.h);
      nx = pr.px - cx; ny = pr.py - cy;
      if (nx === 0 && ny === 0) { nx = -pr.vx; ny = -pr.vy; }
    }
    const l = Math.sqrt(nx * nx + ny * ny) || 1; nx /= l; ny /= l;
    const d = pr.vx * nx + pr.vy * ny;
    if (d < 0) { pr.vx -= 2 * d * nx; pr.vy -= 2 * d * ny; }
    pr.x = pr.px; pr.y = pr.py;
  }

  // Death Throes: a dying host's last attack, toward your aim (drawn as an echo). It is an attack like any other: it deals
  // your bonus damage, and uses up what was readied (En Garde: your next host doesn't get it too).
  function deathThroes(s, e) {
    const a = e.atk, ang = e.aim !== undefined ? e.aim : e.facing, c = Math.cos(ang), sn = Math.sin(ang);
    if (a.kind === 'hook' || (a.kind === 'summon' && ratsFull(s))) return; // (a hook needs a hand to hold it)
    if (e.state === 'windup') { // killed before its attack came: this is that attack
      const was = e.gives, fast = e.momentumHit;
      e.retaliateReady = e.retaliateReady || was.r; e.spiteReady = e.spiteReady || was.g;
      useReady(s, e);
      e.momentumHit = e.momentumHit || fast;
    } else useReady(s, e);
    if (a.kind === 'lob') { throwBomb(s, e, a, ang, e.aimD, e.gives); return; }
    const ec = { kind: a.kind, x: e.x, y: e.y, ang, dmg: a.dmg, by: e };
    if (a.kind === 'arc') { ec.R = a.R; ec.half = a.half; }
    else if (a.kind === 'dash') { ec.x1 = e.x + c * a.dist; ec.y1 = e.y + sn * a.dist; ec.w = e.r + (a.width || 0) * 0.3; }
    else if (a.kind === 'shot') { ec.x = e.x + c * (e.r + 4); ec.y = e.y + sn * (e.r + 4); ec.speed = a.projSpeed; ec.r = a.projR; ec.n = fanCount(s, a, e); ec.spread = a.spread || 0.17; ec.life = a.count > 1 ? a.range / a.projSpeed : 0; ec.reach = a.reach; if (s.mods.blackTongue) ec.dmg += 1; }
    else if (a.kind === 'blast' || a.kind === 'detonate') { ec.kind = 'blast'; ec.R = a.R / 0.85; }
    else if (a.kind === 'summon') { summonRat(s, e.x + c * (a.spawnDist + e.r), e.y + sn * (a.spawnDist + e.r), 'ally', e, e.gives); return; } // a Caller's last Rat
    else return;
    fireEcho(s, ec);
  }

  // Echo relic: replay an attack as a ghost that deals bal.echoDmg, with no bonuses.
  // ec.by (Death Throes): the dying host whose own attack it is, with them
  function fireEcho(s, ec) {
    const p = ec.by || s.player, atk = !!ec.by, dmg = atk ? ec.dmg : s.bal.echoDmg;
    const gore = atk && ec.kind === 'dash' && s.mods.gore;
    ev(s, 'echo', { kind: ec.kind, x: ec.x, y: ec.y, x1: ec.x1, y1: ec.y1, ang: ec.ang, R: ec.R, half: ec.half, w: ec.w, throes: atk });
    const hitIf = (test) => {
      for (const t of s.entities.slice()) {
        if (!canHit('player', -1, t) || !test(t)) continue;
        const a = Math.atan2(t.y - ec.y, t.x - ec.x);
        damage(s, t, dmg + (gore ? 1 : 0), p, Math.cos(a), Math.sin(a), gore ? 192 : 120, { team: 'player', cause: 'an echo', atk, base: dmg });
      }
    };
    switch (ec.kind) {
      case 'arc': hitIf((t) => V.circleInArc(t.x, t.y, t.r, ec.x, ec.y, ec.R, ec.ang, ec.half)); break;
      case 'dash': hitIf((t) => V.circleInCapsule(t.x, t.y, t.r, ec.x, ec.y, ec.x1, ec.y1, ec.w)); break;
      case 'blast': blast(s, ec.x, ec.y, ec.R * 0.85, dmg, 180, p, 'player', -1, { small: true, sized: true, atk }); break;
      case 'shot': // the whole fan (a Hydra's, Volley's)
        for (let i = 0; i < ec.n; i++) {
          const pr = spawnProj(s, ec.x, ec.y, ec.ang + (i - (ec.n - 1) / 2) * ec.spread, ec.speed, ec.r, dmg, 'player', p.id, 60);
          pr.ghost = true;
          if (atk) { // (it lands once the host is gone: its Grudge goes along. An ally's counts as an ally's, but can't hit you)
            pr.atk = true; pr.byAlly = !p.isPlayer;
            pr.bonus = swingBonus(s, p) + (p.isPlayer && s.mods.grudge ? Math.min(2, s.hostFloors) : 0);
          }
          if (ec.life) pr.life = ec.life; else if (ec.reach) pr.life *= ec.reach;
        }
        break;
    }
  }
  function updateEchoes(s) {
    for (let i = s.echoes.length - 1; i >= 0; i--) {
      if (s.t >= s.echoes[i].t) { const ec = s.echoes[i]; s.echoes.splice(i, 1); fireEcho(s, ec); }
    }
  }


  // Advance an entity's attack state machine by dt (its own time frame)
  function updateAttack(s, e, dt) {
    const a = e.atk;
    if (!a) { e.state = 'move'; return; }
    e.st += dt;
    if (e.state === 'windup') {
      if (e.st >= a.windup * (e.wmul || 1)) {
        e.state = 'strike'; e.st = 0;
        strikeStart(s, e);
      }
    } else if (e.state === 'strike') {
      if (!e.alive) return;
      const ca = Math.cos(e.adir), sa = Math.sin(e.adir);
      if (a.kind === 'dash') {
        const step = e.dashV * dt;
        e.vx = ca * e.dashV; e.vy = sa * e.dashV;
        PZ.Physics.move(s, e, ca * step, sa * step);
        e.dist += step;
        let stop = e.colHit;
        const list = s.entities;
        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          if (!canHit(sideOf(s, e), e.id, t) || e.hitSet.indexOf(t.id) >= 0) continue;
          if (V.dist2(t.x, t.y, e.x, e.y) <= (t.r + e.r + (a.width || 0) * 0.3) ** 2) {
            e.hitSet.push(t.id);
            const side = Math.sign((t.x - e.x) * -sa + (t.y - e.y) * ca) || 1;
            const kx = ca * 0.6 + -sa * side * 0.8, ky = sa * 0.6 + ca * side * 0.8;
            const kl = Math.sqrt(kx * kx + ky * ky);
            const gore = carries(e) && s.mods.gore;
            damage(s, t, a.dmg + (gore ? 1 : 0), e, kx / kl, ky / kl, a.knock * (gore ? 1.6 : 1), { atk: true, base: a.dmg });
            if (e.state !== 'strike') return; // parried: the dash ends where it was caught (nothing chains off it)
            if (!a.pierce) stop = true;
          }
        }

        if (stop || e.st >= a.strike) {
          e.state = 'recover'; e.st = 0;
          e.vx *= 0.15; e.vy *= 0.15;
          ev(s, 'land', { id: e.id, x: e.x, y: e.y, ang: e.adir, player: e.isPlayer, kills: e.dashKills || 0 });
          if (carries(e) && s.mods.echo && e.dashX0 !== undefined) s.echoes.push({ t: s.t + 0.3, kind: 'dash', x: e.dashX0, y: e.dashY0, x1: e.x, y1: e.y, w: e.r + (a.width || 0) * 0.3, ang: e.adir });
        }
        return;
      }
      if (a.kind === 'arc' && e.lungeV) {
        PZ.Physics.move(s, e, ca * e.lungeV * dt, sa * e.lungeV * dt);
      }
      if (e.st >= a.strike) { e.state = 'recover'; e.st = 0; }
    } else if (e.state === 'recover') {
      if (e.st >= a.recover * (e.reaperReady ? 0.3 : 1)) {
        e.state = 'move'; e.st = 0;
        e.cd = e.reaperReady || e.parryReady ? 0 : a.cd * (e.wallHooked ? s.bal.hookWallCd : 1);
        e.wallHooked = false;
        e.reaperReady = e.parryReady = false;
      }
    }
  }

  // ------------------------------------------------------------------ portal
  function openPortal(s) {
    if (s.portalOpen) return;
    if (s.boss && !PZ.Bosses.allDead(s)) return;
    s.portalOpen = true;
    ev(s, 'portal', { x: s.arena.portal.x, y: s.arena.portal.y });
  }

  // ------------------------------------------------------------------ floor creation
  // run: run state (see run.js). type: combat|elite|ossuary|boss
  function createFloor(run, type, carry) {
    const bal = run.bal;
    const floor = run.floor;
    const act = PZ.Run.actOf(floor);
    const rng = new PZ.RNG(PZ.hashString(run.seed + '|floor|' + floor));
    const boss = type === 'boss';
    const arena = PZ.Arena.generate(rng.fork('arena'), bal, { act, boss, type, final: bal.finalBoss });
    const s = {
      run, bal, mods: run.mods, rng, arena, type, floor, act, boss,
      t: 0, realT: 0, floorTime: 0, timeScale: 0, tsTarget: 0,
      entities: [], husks: [], projs: [], events: [],
      player: null, nextId: 1, hitStop: 0, slowmoT: 0, possessT: 0,
      portalOpen: false, dreadTolled: false, nextShadeT: 0,
      outcome: null, deathCause: null, startPhase: false, intro: null,
      stats: { kills: 0, essence: 0, possessions: 0, ejections: 0, damageTaken: 0 },
      hostFloors: carry && carry.hostFloors ? carry.hostFloors : 0,
      prevBody: carry ? carry.prevBody : null,
      gorgeCount: 0, secondSkinUsed: false,
      flowT: 0, attackers: 0, bellT: 0,
      consumed: { attack: false, alt: false, parry: false, possess: false },
      legionCd: 0, swapCd: 0, parryCd: 0,
      combo: { n: 0, last: -99 }, echoes: [], possessAt: -99,
      raises: [], // bodies on their way up out of raise rings (see raise)
    };

    // Player
    const st = arena.start;
    if (carry && carry.body && carry.body !== 'spirit') {
      const e = makePlayerHost(s, carry.body, st.x, st.y, carry.elite, carry);
      e.facing = -Math.PI / 2;
    } else {
      makeSpirit(s, st.x, st.y);
    }

    // Enemies
    if (boss) {
      PZ.Bosses.setup(s, rng.fork('boss'));
      s.intro = PZ.Bosses.introFor(s, run.intro, run.introSeen); // its entrance (a pre-roll: see step)
    } else {
      populate(s, rng.fork('pop'), type);
      if (act === 3 && type !== 'ossuary') PZ.Bosses.hallSetup(s); // the King's decrees reach act III's halls
      const rv = run.revenant, at = rv && PZ.Meta.revenantFloor(rv);
      if (rv && rv.pending && (type === 'combat' || type === 'elite') && floor >= at && floor <= at + 2) spawnRevenant(s, rv, rng.fork('revenant'));
    }

    // Starting husks (first floor) / lone husk if arriving as a spirit
    if (floor === 1 && !(carry && carry.body)) {
      s.startPhase = true;
      const choices = run.startBodies;
      const n = choices.length;
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.9;
        const h = {
          id: s.nextId++, body: choices[i], elite: null,
          x: st.x + Math.cos(a) * 120, y: st.y + Math.sin(a) * 120 + 20,
          facing: -Math.PI / 2, r: B[choices[i]].r, t: 99, max: 99, infinite: true, marked: true, start: true, born: 0,
        };
        s.husks.push(h);
      }
      for (const e of s.entities) if (e.team === 'enemy') e.asleep = true;
    } else if (s.player.body === 'spirit') {
      const body = rng.pick(['rat', 'hound', 'archer']);
      s.husks.push({ id: s.nextId++, body, elite: null, x: st.x, y: st.y - 90, facing: -Math.PI / 2, r: B[body].r, t: 99, max: 99, infinite: true, marked: true, born: 0, start: true });
      s.startPhase = true;
      for (const e of s.entities) if (e.team === 'enemy') e.asleep = true;
    } else {
      // brief grace: enemies wake after a moment
      for (const e of s.entities) if (e.team === 'enemy' && !e.def.boss) { e.asleep = true; e.wakeT = 0.8 + rng.range(0, 0.6); }
    }
    if (type === 'ossuary') {
      const unseen = PZ.ROSTER.filter((b) => !run.seen[b] && B[b].act <= act + 1);
      const pool = unseen.length >= 3 ? unseen : PZ.ROSTER.filter((b) => B[b].act <= act + 1);
      rng.shuffle(pool);
      for (let i = 0; i < 3 && i < pool.length; i++) {
        const c = rng.pick(arena.spawnCells);
        s.husks.push({ id: s.nextId++, body: pool[i], elite: null, x: c.x, y: c.y, facing: rng.range(0, 6.28), r: B[pool[i]].r, t: 99, max: 99, infinite: true, marked: true, born: 0 });
      }
    }
    // the floor rises: as you arrive, every one of them climbs out of a raise ring (they sleep through it
    // anyway, so this is only to be seen), a few at a time. (Not the Mother's first brood: her entrance shows them
    // bursting out of her heap, and they stand ready when it ends.)
    let ri = 0;
    for (const e of s.entities) if (e.team === 'enemy' && !e.bossUnit && !e.firstBrood) ev(s, 'rise', { id: e.id, x: e.x, y: e.y, r: e.r, delay: Math.min(0.5, 0.05 * ri++) });
    for (const e of s.entities) computeAtk(s, e);
    PZ.AI.recomputeFlow(s);
    return s;
  }

  function populate(s, rng, type) {
    const bal = s.bal, act = s.act;
    let budget = bal.budgetBase + bal.budgetPerFloor * s.floor * 4 / bal.actLen + (bal.budgetActAdd ? bal.budgetActAdd[act] : 0);
    if (type === 'elite') budget = Math.round(budget * bal.eliteBudgetMul);
    if (type === 'ossuary') budget = Math.round(budget * bal.ossuaryBudgetMul);
    const avail = PZ.ROSTER.filter((b) => B[b].act <= act);
    const chance = bal.eliteChanceByAct[act];
    let forced = bal.extraElites + s.mods.extraElites + (type === 'elite' ? 1 : 0);
    const picks = []; // {body, elite}
    // your build calls to its kind: bodies your form perks fit turn up more often
    const fit = {};
    for (const id of s.run ? s.run.perks : []) {
      const p = PZ.PERK_BY_ID[id];
      if (p.kind) for (const b of PZ.formBodies(p.kind)) fit[b] = (fit[b] || 0) + 1;
    }
    let guard = 0;
    while (budget > 0 && guard++ < 200) {
      const options = avail.filter((b) => B[b].cost <= budget);
      if (!options.length) break;
      const b = rng.weighted(options, (k) => (B[k].act === act ? 1.7 : 1) * (k === 'caller' ? 0.6 : 1) * (type === 'ossuary' ? Math.pow(B[k].cost, -bal.ossuaryCheap) : 1) * (1 + bal.formCall * Math.min(2, fit[k] || 0)));
      let elite = null;
      if (b !== 'rat' && (forced > 0 || rng.chance(chance))) {
        elite = rng.pick(PZ.eliteKeys(act));
        if (forced > 0) forced--;
      }
      picks.push({ body: b, elite });
      budget -= B[b].cost + (elite ? bal.eliteCost : 0);
    }
    // keyholder: weighted toward sturdier enemies; elite from act 2
    const kIdx = picks.indexOf(rng.weighted(picks, (p) => B[p.body].cost));
    if (act >= 2 && kIdx >= 0 && !picks[kIdx].elite) picks[kIdx].elite = rng.pick(PZ.eliteKeys(act));

    // clusters far from the start; the keyholder's cluster is the farthest
    const st = s.arena.start;
    const far = s.arena.spawnCells.filter((c) => V.dist(c.x, c.y, st.x, st.y) > 420);
    const clusters = [];
    const nc = Math.min(4, Math.max(2, Math.ceil(picks.length / 3)));
    for (let i = 0; i < nc; i++) clusters.push(rng.pick(far));
    clusters.sort((a, b) => V.dist(b.x, b.y, st.x, st.y) - V.dist(a.x, a.y, st.x, st.y));
    // order so the keyholder + guards land in cluster 0
    const order = picks.map((p, i) => i);
    if (kIdx > 0) { order.splice(order.indexOf(kIdx), 1); order.unshift(kIdx); }
    const placed = [];
    const guards = Math.max(2, Math.round(picks.length * 0.35)); // keyholder's cluster is crowded
    order.forEach((pi, n) => {
      const pk = picks[pi];
      const c = n < guards ? clusters[0] : clusters[1 + ((n - guards) % Math.max(1, nc - 1))];
      let best = null;
      for (let k = 0; k < 30; k++) {
        const cand = rng.pick(far);
        if (V.dist(cand.x, cand.y, c.x, c.y) > 140 && k < 25) continue;
        let ok = true;
        for (const p of placed) if (V.dist(p.x, p.y, cand.x, cand.y) < 46) { ok = false; break; }
        if (ok) { best = cand; break; }
      }
      if (!best) best = rng.pick(far);
      placed.push(best);
      const e = makeEntity(s, pk.body, best.x + rng.range(-6, 6), best.y + rng.range(-6, 6), 'enemy', { facing: Math.atan2(st.y - best.y, st.x - best.x) });
      e.cd = rng.range(0.3, 1.2);
      if (pk.elite) applyElite(e, pk.elite);
      if (pi === kIdx) { const bonus = act >= 2 ? 2 : 1; e.keyholder = true; e.maxHp += bonus; e.hp += bonus; }
    });
  }

  // Your past death, walking again: its last host and elite, sturdier for every perk it carried
  function spawnRevenant(s, rv, rng) {
    rv.pending = false;
    const st = s.arena.start;
    const far = s.arena.spawnCells.filter((c) => V.dist(c.x, c.y, st.x, st.y) > 420);
    const c = rng.pick(far.length ? far : s.arena.spawnCells);
    const e = makeEntity(s, rv.body, c.x, c.y, 'enemy', { facing: Math.atan2(st.y - c.y, st.x - c.x) });
    if (rv.elite && PZ.ELITES[rv.elite]) applyElite(e, rv.elite);
    const bonus = Math.min(s.bal.revenantHpMax, rv.perks.length);
    e.maxHp += bonus; e.hp += bonus;
    e.cd = 1;
    e.revenant = rv.name;
    s.revenant = e;
  }

  // ------------------------------------------------------------------ step
  const dirTmp = { x: 0, y: 0 };

  function introStep(s, input, dt) {
    const I = s.intro;
    I.t += dt;
    if (input.skip && I.t >= I.skipFrom && I.t < I.len) { I.skipped = true; I.t = I.len; }
    if (I.t >= I.len - 1e-9) { s.intro = null; ev(s, 'introend', { id: I.id, kind: I.kind, skipped: I.skipped }); }
  }

  function step(s, input, dt) {
    s.consumed.attack = s.consumed.alt = s.consumed.parry = s.consumed.possess = false;
    // remember previous positions for interpolation
    for (let i = 0; i < s.entities.length; i++) { const e = s.entities[i]; e.px = e.x; e.py = e.y; }
    for (let i = 0; i < s.projs.length; i++) { const p = s.projs[i]; p.px = p.x; p.py = p.y; }
    for (let i = 0; i < s.raises.length; i++) s.raises[i].pt = s.raises[i].t;
    if (s.mods.deadHands) for (const h of s.husks) if (h.hand) { h.hand.px = h.hand.x; h.hand.py = h.hand.y; }
    // a boss's entrance: only its clock runs (no time passes, nothing moves, your hands are held), so the fight
    // starts from the same state however the entrance ends: played out, skipped (input.skip) or never shown
    if (s.intro) { introStep(s, input, dt); return; }
    s.realT += dt;
    if (s.outcome) { s.timeScale += (0.0 - s.timeScale) * 0.1; return; }

    if (s.hitStop > 0) { s.hitStop -= dt; return; }

    const p = s.player;
    // a cinematic (the Necromancer's end) holds your hands: no moving, no blows, no swaps
    if (s.cine) input = { mx: 0, my: 0, ax: p.x + Math.cos(p.facing) * 50, ay: p.y + Math.sin(p.facing) * 50, attack: false, alt: false, parry: false, possess: false, wait: false };
    // -------- time scale
    let target;
    const pspeed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    const frac = V.clamp(pspeed / Math.max(1, p.speed), 0, 1);
    target = Math.pow(frac, s.bal.timeCurve);
    if (p.state !== 'move') target = 1;
    if (p.parryT > 0 || p.parryRec > 0) target = 1; // parrying commits you: the world moves
    if (p.knockT > 0) target = Math.max(target, 0.8);
    if (input.wait) target = 1;
    if (s.kneelT > 0) { s.kneelT -= dt; target = 1; } // made to kneel: you cannot move, and the world does not wait
    if (s.startPhase && p.body === 'spirit') target = Math.max(target, 0); // world asleep anyway
    if (s.possessT > 0) { s.possessT -= dt; target = 0.04; }
    if (s.slowmoT > 0) { s.slowmoT -= dt; target = Math.min(target, 0.18); }
    const resp = target > s.timeScale ? 22 : s.bal.timeResponse;
    s.timeScale += (target - s.timeScale) * (1 - Math.exp(-resp * dt));
    if (s.timeScale < 0.002 && target === 0) s.timeScale = 0;
    s.tsTarget = target;
    const wdt = dt * s.timeScale;
    s.t += wdt;
    s.floorTime += wdt;

    // -------- player
    updatePlayer(s, input, dt, wdt);
    if (s.mods.deadHands) aimHands(s, dt);

    // -------- world
    if (wdt > 0) {
      s.flowT -= wdt;
      if (s.flowT <= 0) { PZ.AI.recomputeFlow(s); s.flowT = 0.2; }
      s.attackers = 0;
      for (const e of s.entities) if (e.alive && e.team === 'enemy' && (e.state === 'windup' || e.state === 'strike') && !e.def.boss && e.body !== 'shade') s.attackers++;
      const list = s.entities;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.alive || e.isPlayer) continue;
        updateTimers(s, e, wdt);
        if (e.pallT !== undefined && (e.pallT -= wdt) <= 0) { pallCrumble(s, e); continue; } // Pallbearer: its time is up
        PZ.AI.update(s, e, wdt);
        knockMove(s, e, wdt);
      }
      if (s.boss) PZ.Bosses.update(s, wdt);
      else if (s.hall && !s.startPhase) PZ.Bosses.hallUpdate(s, wdt);
      if (s.raises.length) updateRaises(s, wdt);
      parryCues(s);
      if (s.echoes.length) updateEchoes(s);
      if (s.mods.deadHands) updateHands(s, wdt);
      updateProjectiles(s, wdt, false);
      updateHusks(s, wdt);
      updateDread(s, wdt);
      updateBells(s, wdt);
      updateRot(s, wdt);
      updateShields(s, wdt);
      if (s.player.maskT > 0) s.player.maskT -= wdt;
    }
    // the Still lives in inverted time: it moves while the world is frozen, or while you look away
    if (s.boss) PZ.Bosses.updateStill(s, dt);
    // the Necromancer lives in living time: he and his soul-fire move whether you do or not
    if (s.necro) { PZ.Necro.updateLiving(s, dt); updateProjectiles(s, dt, true); }
    PZ.Physics.separate(s);
    for (const e of s.entities) if (e.alive) {
      PZ.Physics.move(s, e, 0, 0);
      if (PZ.Physics.overPit(s, e)) {
        e.fellInPit = true;
        ev(s, 'fall', { x: e.x, y: e.y, id: e.id });
        if (e.isPlayer) { s.stats.damageTaken += e.hp; kill(s, e, e.lastHitBy, 'the pit'); }
        else kill(s, e, e.lastHitBy, 'the pit');
      }
    }
    // cleanup
    if (s.entities.length > 64 || (s.realT * 120 | 0) % 60 === 0) s.entities = s.entities.filter((e) => e.alive);
    // portal
    const pl = s.player;
    if (s.portalOpen && pl.alive && !s.demo && V.dist(pl.x, pl.y, s.arena.portal.x, s.arena.portal.y) < 34 + pl.r) {
      s.outcome = 'exit';
      let left = 0;
      for (const e of s.entities) if (e.alive && e.team === 'enemy' && e.body !== 'shade') left++;
      s.clean = left === 0;
      s.cleanBonus = s.clean ? s.bal.cleanBonus + s.mods.robber : 0;
      s.stats.essence += s.cleanBonus;
      ev(s, 'exit', { x: pl.x, y: pl.y });
    }
  }

  function updateTimers(s, e, wdt) {
    if (e.invuln > 0) e.invuln -= wdt;
    if (e.flash > 0) e.flash -= wdt * 8;
    if (e.cd > 0 && e.state === 'move') e.cd -= wdt * cdRate(s, e);
    if (e.provokeT > 0) e.provokeT -= wdt;
    if (e.polterT > 0) e.polterT -= wdt;
    if (e.wakeT !== undefined && e.asleep) { e.wakeT -= wdt; if (e.wakeT <= 0) { e.asleep = false; e.wakeT = undefined; } }
  }

  function knockMove(s, e, dt) {
    if (e.knockT > 0 || e.kx !== 0 || e.ky !== 0) {
      e.knockT -= dt;
      e.wallImpact = 0;
      PZ.Physics.move(s, e, e.kx * dt, e.ky * dt);
      const f = Math.exp(-dt * 9);
      e.kx *= f; e.ky *= f;
      if (Math.abs(e.kx) + Math.abs(e.ky) < 8) { e.kx = 0; e.ky = 0; }
      if (e.wallImpact > 140 && e.slamSrc && e.alive) {
        const src = e.slamSrc; e.slamSrc = null;
        ev(s, 'slam', { x: e.x, y: e.y, id: e.id, nx: e.colNx || 0, ny: e.colNy || 0, r: e.r });
        damage(s, e, 1, src, e.colNx || 0, e.colNy || 0, 0);
      }
    }
  }

  function updatePlayer(s, input, dt, wdt) {
    const p = s.player;
    if (!p.alive) return;
    if (p.invuln > 0) p.invuln -= wdt;
    if (p.flash > 0) p.flash -= dt * 8;
    // attack cooldowns recover in world time: standing in a frozen world earns no extra strikes
    if (p.cd > 0 && p.state === 'move') p.cd -= wdt;
    if (s.legionCd > 0) s.legionCd -= wdt;
    if (s.swapCd > 0) s.swapCd -= wdt;
    if (s.parryCd > 0) s.parryCd -= wdt;
    if (p.parryT > 0) { p.parryT -= wdt; if (p.parryT <= 0) p.parryRec = p.parryHit ? 0 : s.bal.parryRecover; }
    else if (p.parryRec > 0) p.parryRec -= wdt;
    const locked = s.possessT > 0 || s.kneelT > 0;

    // aim
    const aimAng = Math.atan2(input.ay - p.y, input.ax - p.x);
    if (isFinite(aimAng)) { p.aim = aimAng; p.aimD = V.dist(input.ax, input.ay, p.x, p.y); } // where you are looking (the Still moves while you look away)

    // movement
    let mx = input.mx, my = input.my;
    const ml = Math.sqrt(mx * mx + my * my);
    if (ml > 1) { mx /= ml; my /= ml; }
    if (locked) { mx = 0; my = 0; }
    let maxSp = p.speed;
    if (p.state === 'windup') maxSp *= p.def.aimSlow || 0.35;
    if (p.state === 'recover') maxSp *= 0.6;
    if (p.parryT > 0 || p.parryRec > 0) maxSp *= 0.5;
    const tx = mx * maxSp, ty = my * maxSp;
    if (p.tether) haulStep(s, p, dt);
    else if (!(p.state === 'strike' && p.atk && p.atk.kind === 'dash')) {
      const accelling = tx * tx + ty * ty >= p.vx * p.vx + p.vy * p.vy;
      const accelT = accelling ? (p.def.accel || s.bal.accelTime) : s.bal.decelTime;
      const maxDv = (p.speed / accelT) * dt;
      let dvx = tx - p.vx, dvy = ty - p.vy;
      const dl = Math.sqrt(dvx * dvx + dvy * dvy);
      if (dl > maxDv) { dvx *= maxDv / dl; dvy *= maxDv / dl; }
      p.vx += dvx; p.vy += dvy;
      PZ.Physics.move(s, p, p.vx * dt, p.vy * dt);
      p.dist += Math.sqrt(p.vx * p.vx + p.vy * p.vy) * dt;
    }
    // knockback on player runs in real time
    knockMove(s, p, dt);

    // facing
    if (p.body === 'spirit') {
      if (ml > 0.1) p.facing = V.lerpAngle(p.facing, Math.atan2(my, mx), 1 - Math.exp(-dt * 14));
    } else if (p.state === 'move') {
      p.facing = p.tether ? p.tether.ang : aimAng; // (hauled, you face where you are going)
    }

    // attacks
    const parrying = p.parryT > 0 || p.parryRec > 0;
    if (p.body !== 'spirit' && p.atk) {
      // the Gravedigger's follow-up: soon after its hook catches, the next attack swings the grapnel, cooldown or not
      const follow = p.hookFollowT > s.t && p.def.follow && p.atk.kind === 'hook' && !p.legionRestore;
      if (p.state === 'move' && (p.cd <= 0 || follow) && input.attack && !locked && !parrying && !(p.atk.kind === 'summon' && ratsFull(s))) {
        s.consumed.attack = true;
        if (follow) {
          const tmpE = { atk: null, def: { attack: p.def.follow }, team: 'player', isPlayer: true };
          computeAtk(s, tmpE);
          p.legionRestore = p.atk; p.atk = tmpE.atk; p.hookFollowT = 0; // (put back the moment the swing is done, below)
          ev(s, 'hookfollow', { id: p.id, x: p.x, y: p.y });
        }
        beginAttack(s, p, aimAng);
      }
      if (p.state !== 'move') updateAttack(s, p, dt);
      // Legion alt-fire: previous host's attack
      if (s.mods.legion && input.alt && s.prevBody && s.legionCd <= 0 && p.state === 'move' && !locked && !parrying && B[s.prevBody].attack && !(B[s.prevBody].attack.kind === 'summon' && ratsFull(s))) {
        s.consumed.alt = true;
        const saved = p.atk;
        const tmpE = { atk: null, def: B[s.prevBody], team: 'player', isPlayer: true };
        computeAtk(s, tmpE);
        p.atk = tmpE.atk;
        beginAttack(s, p, aimAng);
        p.legionRestore = saved;
        s.legionCd = tmpE.atk.cd * 2;
      }
      if (p.legionRestore && p.state === 'move') { p.atk = p.legionRestore; p.legionRestore = null; }
    }

    if (!p.alive) return; // detonated
    // parry: right-click / K, as a spirit or a host. A host must be between swings to parry.
    // (pressed in frozen time, it is held a moment, parryHold real s: it goes live as soon as the world moves)
    if (p.parryHold > 0) p.parryHold -= dt;
    const wantParry = input.parry || p.parryHold > 0;
    const free = p.body === 'spirit' || (s.bal.parryHost && p.state === 'move');
    if (wantParry && free && !(s.possessT > 0) && !(s.parryCd > 0) && !parrying && canParry(s, p) && s.timeScale < s.bal.parryMinTime) {
      // too still: time is (nearly) frozen. Held for a moment; if the world doesn't move by then, refused, with a tell and no cost
      if (input.parry) { s.consumed.parry = true; p.parryHold = Math.max(s.bal.parryHold, 1e-6); p.parryHeld = true; }
    } else if (p.parryHeld && !(p.parryHold > 0) && !wantParry) {
      p.parryHeld = false;
      if (s.timeScale < s.bal.parryMinTime) tooStill(s, p);
    } else if (wantParry && free && !(s.possessT > 0) && !(s.parryCd > 0) && !parrying && canParry(s, p)) {
      s.consumed.parry = true; p.parryHold = 0; p.parryHeld = false;
      p.parryT = p.parryMax = s.bal.parryWindow * s.mods.parryWindowMul; p.parryHit = false; // Stopped Clock: wider
      s.parryCd = s.bal.parryCooldown * s.mods.parryCdMul; // Leaden Hand: slower to come back
      if (s.run) (s.run.parry || (s.run.parry = { press: 0, ok: 0, lead: 0 })).press++;
      ev(s, 'parry', { x: p.x, y: p.y, id: p.id, ang: aimAng });
    }
    // possession
    if (!locked) {
      // a swap may cut short the recovery after an attack (not its wind-up or the blow itself)
      const canSwap = input.possess && (p.state === 'move' || p.state === 'recover') && s.swapCd <= 0 && !s.mods.noSwap;
      // Soul Leap: you possess from afar, as a spirit or a host, the husk nearest your aim
      if (s.mods.soulLeap && (p.body === 'spirit' ? input.possess : canSwap)) {
        const best = leapTarget(s, p, input.ax, input.ay);
        if (best) { s.consumed.possess = true; possess(s, best); return; }
      }
      for (let i = 0; i < s.husks.length; i++) {
        const h = s.husks[i];
        const d = V.dist(h.x, h.y, p.x, p.y);
        const reach = h.r + p.r + 6;
        if (d > reach) continue;
        if (p.body === 'spirit' || canSwap) {
          if (input.possess) s.consumed.possess = true;
          possess(s, h);
          return;
        }
        // Carrion: a host that can't swap eats it instead
        if (s.mods.carrion && input.possess && p.state === 'move' && !h.start && !h.mine) { s.consumed.possess = true; devour(s, p, h); return; }
      }

    }
    // spirit touch: Wraith Touch, Phantom Pain, Poltergeist
    const m = s.mods;
    if (p.body === 'spirit' && (m.wraithTouch || m.phantomPain || m.poltergeist)) {
      for (const e of s.entities) {
        if (!e.alive || e.under || e.team !== 'enemy' || e.def.unkillable || e.body === 'hollow') continue;
        if (V.dist(e.x, e.y, p.x, p.y) >= e.r + p.r + 2) continue;
        const a = Math.atan2(e.y - p.y, e.x - p.x);
        if (m.phantomPain && !e.painMark && !e.def.boss) { e.painMark = true; ev(s, 'mark', { id: e.id, x: e.x, y: e.y }); }
        if (m.wraithTouch && e.hp <= (m.poltergeist ? 2 : 1) && !e.def.boss) damage(s, e, e.hp, p, Math.cos(a), Math.sin(a), 120); // (with Poltergeist: 2-HP enemies too, in one touch)
        else if (m.poltergeist && e.polterT <= 0) { e.polterT = 1.5; damage(s, e, 1, p, Math.cos(a), Math.sin(a), 150, { cause: 'a poltergeist' }); }
      }
    }
  }

  function entityById(s, id, alive) {
    const es = s.entities;
    for (let i = 0; i < es.length; i++) if (es[i].id === id && (!alive || es[i].alive)) return es[i];
    if (s.mods.deadHands) for (const h of s.husks) if (h.hand && h.id === id) return h.hand; // (a husk's attack)
    return null;
  }
  // a stand-in source for a bolt whose owner is gone
  function projSrc(pr) {
    return { team: pr.byAlly ? 'ally' : pr.team, def: {}, x: pr.x - pr.vx, y: pr.y - pr.vy, body: pr.srcBody || 'archer', isPlayer: pr.team === 'player' && !pr.byAlly, hp: 0, maxHp: 1 };
  }

  // live: the bolts that fly on living time (the Necromancer's soul-fire), stepped on real time; the rest on world time
  function updateProjectiles(s, wdt, live) {
    const obs = s.arena.obstacles;
    for (let i = 0; i < s.projs.length; i++) {
      const pr = s.projs[i];
      if (!pr.alive || !!pr.live !== live) continue;
      // a returning blade (the King's crown of blades): out, then home to whoever threw it, cutting both ways
      if (pr.ret && (pr.returned || pr.life <= pr.ret)) {
        const o = entityById(s, pr.ownerId, true);
        if (o) {
          // homes on him every step (he keeps walking), and is gone once it reaches him
          const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy), a = Math.atan2(o.y - pr.y, o.x - pr.x), d = V.dist(o.x, o.y, pr.x, pr.y);
          pr.vx = Math.cos(a) * sp; pr.vy = Math.sin(a) * sp;
          if (!pr.returned) { pr.returned = true; pr.hits = null; }
          pr.life = d <= o.r ? 0 : Math.max(pr.life, 0.2);
        } else if (pr.returned) pr.life = 0;
      }
      // a homing bolt (the Necromancer's snatching soul) turns toward your host, pr.home rad/s (a bare spirit it lets be)
      if (pr.home && pr.team === 'enemy') {
        const t = s.player;
        if (t && t.alive && t.body !== 'spirit') {
          const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy), cur = Math.atan2(pr.vy, pr.vx);
          const a = cur + V.clamp(V.angDiff(cur, Math.atan2(t.y - pr.y, t.x - pr.x)), -pr.home * wdt, pr.home * wdt);
          pr.vx = Math.cos(a) * sp; pr.vy = Math.sin(a) * sp;
        }
      }
      pr.x += pr.vx * wdt; pr.y += pr.vy * wdt;
      pr.life -= wdt;
      let dead = pr.life <= 0;
      for (let k = 0; k < obs.length && !dead && !pr.phase; k++) if (V.pointInObstacle(obs[k], pr.x, pr.y, pr.r * 0.5)) {
        ev(s, 'spark', { x: pr.x, y: pr.y, ang: Math.atan2(pr.vy, pr.vx) });
        if (pr.hook && hookWall(s, pr)) { pr.alive = false; dead = true; break; }
        if (pr.bounces > 0) { bounce(pr, obs[k]); pr.bounces--; pr.life = Math.max(pr.life, 0.8 * s.mods.boltRange); break; }
        dead = true;
      }
      if (!dead) {
        for (const t of s.entities) {
          if (!canHit(pr.team, pr.ownerId, t)) continue;
          if (pr.spareOwn && pr.team === 'enemy' && t.team === 'enemy') continue; // the Necromancer's soul-fire passes through his dead (parried, it is yours: it hits them)
          if (V.dist2(t.x, t.y, pr.x, pr.y) <= (t.r + pr.r) ** 2) {
            const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy) || 1;
            // a parrying spirit sends bolts back at whoever loosed them
            if (t.isPlayer && (t.parryT > 0 || dashGuard(s, t)) && pr.team !== 'player' && canParry(s, t) && pr.hook) {
              deflect(s, t, null, pr.vx / sp, pr.vy / sp);
              hookSnap(s, pr, t);
              dead = true;
              break;
            }
            if (t.isPlayer && (t.parryT > 0 || dashGuard(s, t)) && pr.team !== 'player' && canParry(s, t)) {
              const owner = entityById(s, pr.ownerId, true);
              const ang = owner ? Math.atan2(owner.y - pr.y, owner.x - pr.x) : Math.atan2(-pr.vy, -pr.vx);
              deflect(s, t, null, pr.vx / sp, pr.vy / sp);
              const v = Math.max(520, sp * 1.4);
              pr.vx = Math.cos(ang) * v; pr.vy = Math.sin(ang) * v;
              pr.life = 2; pr.dmg = Math.max(pr.dmg, 1) + 1;
              if (pr.snatch) { pr.snatch = false; pr.home = 0; pr.dmg = Math.max(pr.dmg, pr.parryDmg || 0); } // his soul, sent home
              if (s.mods.blackTongue) { pr.dmg += 1; pr.pierce = true; } // Black Tongue
              claimBolt(s, pr, t.id);
              ev(s, 'reflect', { x: pr.x, y: pr.y, ang });
              break;
            }
            // an ally's Juggernaut dash sends a bolt back too
            if (!t.isPlayer && pr.team === 'enemy' && !pr.hook && !pr.snatch && dashGuard(s, t)) {
              const owner = entityById(s, pr.ownerId, true), ang = owner ? Math.atan2(owner.y - pr.y, owner.x - pr.x) : Math.atan2(-pr.vy, -pr.vx), v = Math.max(520, sp * 1.4);
              allyParry(s, t, null, pr.vx / sp, pr.vy / sp);
              pr.vx = Math.cos(ang) * v; pr.vy = Math.sin(ang) * v;
              pr.life = 2; pr.dmg = Math.max(pr.dmg, 1) + 1;
              if (s.mods.blackTongue) { pr.dmg += 1; pr.pierce = true; pr.hits = null; }
              claimBolt(s, pr, t.id);
              ev(s, 'reflect', { x: pr.x, y: pr.y, ang });
              break;
            }
            // a Warden's shield spits back the bolts it blocks: yours as a parry would (never a boss's), and an enemy
            // Warden's back at you, at the damage they came with. Every bolt it throws back costs the shield a block.
            const shieldFoe = t.isPlayer ? pr.team !== 'player' : t.team === 'enemy' && (pr.team === 'player' || pr.team === 'ally');
            if (shieldFoe && shieldUp(t) && t.state !== 'strike' && !pr.blade && !pr.hook &&
                Math.abs(V.angDiff(t.facing, Math.atan2(pr.y - t.y, pr.x - t.x))) < t.def.shield) {
              const owner = entityById(s, pr.ownerId, true);
              if (!(owner && owner.def.boss)) {
                const ang = owner ? Math.atan2(owner.y - pr.y, owner.x - pr.x) : Math.atan2(-pr.vy, -pr.vx);
                const v = Math.max(520, sp * 1.4);
                pr.vx = Math.cos(ang) * v; pr.vy = Math.sin(ang) * v;
                pr.life = 2;
                if (t.isPlayer) {
                  pr.dmg = Math.max(pr.dmg, 1) + 1;
                  if (s.mods.blackTongue) { pr.dmg += 1; pr.pierce = true; pr.hits = null; } // Black Tongue
                  claimBolt(s, pr, t.id);
                } else {
                  pr.team = 'enemy'; pr.ownerId = t.id; pr.srcBody = t.body; pr.glinted = false; pr.atk = false; pr.pierce = false; pr.hits = null; pr.bounces = 0;
                }
                chipShield(s, t, ang);
                ev(s, 'reflect', { x: pr.x, y: pr.y, ang });
                break;
              }
            }

            // the Necromancer's snatching soul: it takes your host (you're torn out of it); a spirit or an ally it passes
            if (pr.snatch) {
              if (!t.isPlayer || t.body === 'spirit' || t.invuln > 0 || dashGuard(s, t)) continue;
              ev(s, 'snatched', { x: t.x, y: t.y, id: t.id, body: t.body });
              kill(s, t, entityById(s, pr.ownerId), 'his hand on your soul');
              dead = true;
              break;
            }
            if (pr.pierce) { if ((pr.hits || (pr.hits = [])).indexOf(t.id) >= 0) continue; pr.hits.push(t.id); }
            const src = entityById(s, pr.ownerId) || projSrc(pr);
            const hitOk = !(t.invuln > 0) && !dashGuard(s, t);
            damage(s, t, pr.dmg, src, pr.vx / sp, pr.vy / sp, pr.knock, { atk: !!pr.atk, bonus: pr.bonus || 0, lance: !!pr.lance && pr.team === 'player' });
            if (pr.hook && hitOk) hookCatch(s, pr, t);
            if (pr.pierce) continue;
            dead = true;
            break;
          }
        }
      }
      // your hook catches husks too: it drags them to you
      if (!dead && pr.hook && pr.team === 'player') for (const h of s.husks) {
        if (h.start || h.id === pr.ownerId || V.dist2(h.x, h.y, pr.x, pr.y) > (h.r + pr.r) ** 2) continue;
        reelHusk(s, pr, h); dead = true; break;
      }
      if (dead) { pr.alive = false; if (pr.hook) { const o = entityById(s, pr.ownerId, true); if (o && !o.tether) o.hookOut = false; } }
    }
    // compact in place (no new array each step)
    let w = 0;
    for (let i = 0; i < s.projs.length; i++) if (s.projs[i].alive) s.projs[w++] = s.projs[i];
    s.projs.length = w;
  }

  // ---- the Gravedigger's hook
  // what it catches comes to its thrower; something with more max HP than the thrower, or that can't be moved (a boss,
  // a carrier), drags the thrower instead
  function hookCatch(s, pr, t) {
    const o = entityById(s, pr.ownerId, true);
    ev(s, 'hooked', { x: t.x, y: t.y, id: t.id, owner: pr.ownerId });
    if (!o || !t.alive) return;
    if (o.isPlayer && o.def.follow) o.hookFollowT = s.t + s.bal.hookFollow; // follow it up: the grapnel swing is ready
    const d = V.dist(o.x, o.y, t.x, t.y) || 1, gap = d - o.r - t.r - 6;
    if (gap <= 0) return;
    const ux = (t.x - o.x) / d, uy = (t.y - o.y) / d, v = gap * 9; // knockback decays at 9/s: this carries it the gap
    if (!o.isPlayer) o.holdT = s.bal.hookHold; // it plants its feet to haul
    const heavy = t.maxHp > o.maxHp || t.def.boss || t.anchored || t.scriptMove || t.carrier !== undefined;
    if (heavy) { o.kx += ux * v; o.ky += uy * v; o.knockT = Math.max(o.knockT || 0, 0.3); ev(s, 'haul', { id: o.id, to: t.id }); return; }
    t.kx -= ux * v; t.ky -= uy * v; t.knockT = Math.max(t.knockT || 0, 0.3);
    ev(s, 'haul', { id: t.id, to: o.id });
    // your hook: what it drags in arrives stunned
    if ((o.isPlayer || o.hand) && !t.def.unkillable) {
      const stun = s.bal.hookStun + stunAdd(s);
      t.state = 'move'; t.st = 0; t.cd = Math.max(t.cd, stun); t.stunT = Math.max(t.stunT || 0, stun);
    }
  }
  // your hook bites a wall, a pillar or a bell: it holds, and hauls you to it (over pits too). Enemies' hooks just fall.
  function hookWall(s, pr) {
    const o = entityById(s, pr.ownerId, true);
    if (!o || !o.isPlayer || pr.team !== 'player') return false;
    const d = V.dist(o.x, o.y, pr.x, pr.y) || 1;
    o.tether = { x: pr.x, y: pr.y, ang: Math.atan2(pr.y - o.y, pr.x - o.x), best: d, stall: 0 };
    o.slamSrc = null; o.kx = o.ky = 0; // (an old shove doesn't slam you into the wall you chose)
    // part of its cooldown back (or, still recovering from the throw, off the one to come)
    if (o.atk && o.atk.kind === 'hook') { if (o.state === 'recover' || o.state === 'strike') o.wallHooked = true; else o.cd *= s.bal.hookWallCd; }
    ev(s, 'anchor', { x: pr.x, y: pr.y, ang: Math.atan2(pr.vy, pr.vx), id: o.id });
    return true;
  }
  // real time, like your own steps: fast at first, then set down against the wall
  function haulStep(s, p, dt) {
    const t = p.tether, dx = t.x - p.x, dy = t.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1, gap = d - p.r - 4;
    const step = Math.min(Math.max(0, gap), Math.max(s.bal.hookWallSpeed, gap * 9) * dt);
    p.vx = p.vy = 0; p.knockT = Math.max(p.knockT, 0.05); // (the world moves while you do)
    PZ.Physics.move(s, p, dx / d * step, dy / d * step);
    const left = V.dist(t.x, t.y, p.x, p.y);
    if (left < t.best - 0.5) { t.best = left; t.stall = 0; } else t.stall += dt; // something is in the way
    if (gap - step > 0.5 && t.stall < 0.08) return;
    p.tether = null; p.hookOut = false; p.knockT = 0; // (set down on a pit's edge, you step off it, not in)
    ev(s, 'tetherend', { x: p.x, y: p.y, id: p.id });
  }
  // a parried hook snaps back: its thrower is yanked to you, and reels
  function hookSnap(s, pr, p) {
    const o = entityById(s, pr.ownerId, true);
    ev(s, 'hooksnap', { x: pr.x, y: pr.y, id: pr.ownerId });
    if (!o || o.def.boss) return;
    const d = V.dist(o.x, o.y, p.x, p.y) || 1, gap = Math.max(0, d - o.r - p.r - 10);
    o.kx += (p.x - o.x) / d * gap * 9; o.ky += (p.y - o.y) / d * gap * 9; o.knockT = Math.max(o.knockT || 0, 0.3);
    const stun = s.bal.parryStagger + stunAdd(s);
    o.state = 'move'; o.st = 0; o.cd = Math.max(o.cd, stun); o.stunT = Math.max(o.stunT || 0, stun);
    turnParried(s, o, stun);
  }
  // your hook on a husk: it slides to your feet
  function reelHusk(s, pr, h) {
    const o = entityById(s, pr.ownerId, true);
    if (!o) return;
    const d = V.dist(o.x, o.y, h.x, h.y) || 1, k = (o.r + h.r + 4) / d;
    h.reel = { x: o.x + (h.x - o.x) * k, y: o.y + (h.y - o.y) * k };
    ev(s, 'hooked', { x: h.x, y: h.y, husk: h.id, owner: o.id });
  }

  function updateHusks(s, wdt) {
    for (let i = s.husks.length - 1; i >= 0; i--) {
      const h = s.husks[i];
      if (h.reel) { // hooked: it slides in (fast at first)
        const f = 1 - Math.exp(-wdt * 9);
        h.x += (h.reel.x - h.x) * f; h.y += (h.reel.y - h.y) * f;
        if (V.dist(h.x, h.y, h.reel.x, h.reel.y) < 2) h.reel = null;
      }
      if (h.infinite || h.marked) continue;
      // Grave Lantern: husks within reach of you do not fade
      const pl = s.player;
      if (s.mods.lantern && pl && pl.alive && V.dist(h.x, h.y, pl.x, pl.y) < s.bal.lanternRadius) continue;
      h.t -= wdt;
      if (h.t <= 0 && h.kept) { h.t = 0; continue; } // Mirror: spent, but it stays
      if (h.t <= 0) {
        s.husks.splice(i, 1); ev(s, 'huskfade', { x: h.x, y: h.y, body: h.body, facing: h.facing, r: h.r });
        if (s.mods.pyre && !h.start) blast(s, h.x, h.y, s.bal.pyreRadius, s.mods.pyre, 170, s.player, 'player', -1, { small: true }); // Pyre: it bursts
      }
    }
  }

  // a Shade rises: an ally beside you, or a hunter on the edge farthest from you
  function spawnShade(s, ally) {
    const W = s.arena.W, H = s.arena.H, p = s.player;
    const cands = [[W / 2, 20], [W / 2, H - 20], [20, H / 2], [W - 20, H / 2], [20, 20], [W - 20, 20], [20, H - 20], [W - 20, H - 20]];
    let best = cands[0], bd = -1;
    for (const c of cands) { const d = V.dist(c[0], c[1], p.x, p.y); if (d > bd) { bd = d; best = c; } }
    const at = ally ? [V.clamp(p.x, 40, W - 40), V.clamp(p.y, 40, H - 40)] : best;
    return raise(s, 'shade', at[0], at[1], ally ? 'ally' : 'enemy', { ev: 'shade', init: (e) => { e.speed = s.bal.shadeSpeed; } });
  }

  function updateDread(s, wdt) {
    if (s.boss || s.startPhase || s.demo) return; // (no dread on the title screen)
    const delay = s.bal.dreadDelay + s.mods.dreadDelayAdd;
    if (!s.dreadTolled && s.floorTime >= delay) {
      s.dreadTolled = true;
      s.nextShadeT = s.floorTime;
      ev(s, 'toll', {});
    }
    if (s.dreadTolled && s.floorTime >= s.nextShadeT) {
      s.nextShadeT += s.bal.shadeInterval;
      let n = pendingRaises(s, (r) => r.body === 'shade');
      for (const e of s.entities) if (e.alive && e.body === 'shade') n++;
      if (n < 4) spawnShade(s, false);
    }
  }

  function updateBells(s, wdt) {
    const bells = s.arena.bells;
    if (!bells.length) return;
    const I = s.bal.bellInterval, W = s.bal.bellWindup;
    for (const b of bells) {
      const prev = ((s.t - wdt + b.offset) % I + I) % I;
      const cur = ((s.t + b.offset) % I + I) % I;
      b.charge = cur > I - W ? (cur - (I - W)) / W : 0;
      if (cur < prev) {
        // ring fires
        ev(s, 'bell', { x: b.x, y: b.y });
        // (a bell never wounds a boss: luring one into a bell's ring must not replace fighting it)
        for (let i = 0, n = s.entities.length; i < n; i++) {
          const t = s.entities[i];
          if (!t.alive || t.def.boss) continue;
          if (V.circleInRing(t.x, t.y, t.r, b.x, b.y, 34, 170)) {
            const a = Math.atan2(t.y - b.y, t.x - b.x);
            damage(s, t, 1, null, Math.cos(a), Math.sin(a), 220, { team: 'world', cause: 'the bell' });
          }
        }
      }
    }
  }

  function updateRot(s, wdt) {
    const p = s.player;
    if (!p.alive || p.body === 'spirit' || p.noRot || p.def.noRot) return;
    if (s.startPhase) return;
    if (p.rotPause > 0) { p.rotPause -= wdt; return; }
    const interval = s.bal.rotInterval / (s.bal.rotMul * s.mods.rotMul);
    p.rot += wdt;
    if (p.rot >= interval) {
      p.rot -= interval;
      p.hp -= 1; p.flash = 1;
      s.stats.damageTaken++;
      ev(s, 'rot', { x: p.x, y: p.y, id: p.id });
      if (p.hp <= 0) kill(s, p, null, 'rot');
    }
  }

  PZ.Game = {
    createFloor, step, makeEntity, computeAtk, applyElite, damage, kill, blast, beginAttack,
    updateAttack, spawnProj, summonRat, throwBomb, lobSpot, fooled, raise, landRaise, cancelRaises, pendingRaises, makeHusk, canHit, ev, openPortal, possess, huskVitality, spawnRevenant, frenzy, nameOf,
    entityById, makePlayerHost, stunAdd, leapTarget, handHusk, handBusy, ownHp,
  };
})();
