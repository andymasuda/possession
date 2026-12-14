// The Necromancer: act III's final boss (bal.finalBoss 'necro', the default; 'king' gives the Bone King's old fight).
// The only living thing down here, and the reason the dead get up. He keeps living time: his dead freeze
// when you stop, as everything does, but he doesn't. His casts, his walk and his soul-fire run on real time.
//  I · THE PROCESSION: six of his dead carry him round the hall on a palanquin. He can't be reached up
//      there. Kill his carriers (he raises new ones into empty places, slowly); at two left it falls.
//      Each carrier you kill, he answers: the procession halts and soul-fire bursts from the palanquin.
//  II · THE STEED: he kneels and raises the King's steed (the King's beast patterns: pounce, maul, shriek, charge).
//  III · THE KING: when the steed falls, he raises its rider: the Bone King on his feet, with his
//      sentence (three blows; parry all three to break his guard), his thrust and his blades.
//      While his champion stands, a thread of his will wards him.
//  IV · LAST BREATH: alone and frail, he backs away, casting faster. At his last breath the world goes
//      still and you take the last living body down here: the run ends, ascended.
// Throughout I–III he raises a crowd now and then: rings everywhere, bodies (yours to take, no essence).
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const B = PZ.BODIES;

  const NECRO = {
    hp: 8, beastHp: 22, knightHp: 10, // his own HP is only for his last breath; the forms have their own
    champWindup: 1.25, // his champions' wind-ups, on top of the Bone King's (bal.kingWindupMul): over 1 is slower
    // the steed's charge, gentler than the King's own: a longer wind-up whose aim stops following you halfway
    // through (lock: its fraction), so there's time to step out of the line; a slower dash (strike: s for its
    // 760 px); and at least `gap` patterns between charges (it used to charge whenever you kept your distance)
    charge: { windupMul: 1.35, lock: 0.5, strike: 0.7, gap: 3 },
    speed: 80, keep: 260, // on foot he keeps this far from you (real time)
    pal: {
      cx: 640, cy: 420, rx: 300, ry: 140, // the loop round the hall the procession walks (world time)
      speed: 62, // px/s at the palanquin's centre with all six carriers; slower with fewer
      slots: [[-80, -78], [0, -78], [80, -78], [-80, 78], [0, 78], [80, 78]], // [ahead, beside] of its centre
      bodies: ['brute', 'warden', 'brute', 'warden', 'brute', 'warden'],
      fallAt: 2, // carriers left when it falls
      retort: { R: 190, tell: 0.75 }, // a carrier falls: the procession halts and a burst leaves the palanquin (real s)
      reraise: 10, reraiseAdd: 4, // real s from a carrier's death to a ring for a new one in its place (each time longer)
    },
    // soul-fire from his lantern: a fan of slow bolts that fly on living time (they don't wait for you)
    bolt: { every: [0, 2.8, 0, 0, 3.6], // (none while a champion stands: his will goes into holding it together)
            tell: 0.75, n: [0, 3, 3, 3, 3], spread: 0.26, speed: 230, r: 8, life: 4.5 },
    // the mass raise: a crowd out of the floor at once (the rings wait on world time, like every raise)
    crowd: { first: 10, every: 21, tell: 1.3, n: [0, 4, 4, 3, 3], cap: 7, bodies: ['rat', 'rat', 'hound', 'leech', 'archer', 'brute', 'bomber', 'hound'] },
    champ: { tell: 1.0, delay: 1.7 }, // his kneel before the ring, and the ring's wait (world s)
    flare: { R: 115, tell: 0.7, cd: 3.0, near: 110 }, // on foot: a burst from the lantern if you crowd him
    end: { still: 1.4, wear: 1.9 }, // last breath: real s before you take him, then before the floor ends
  };
  const LABELS = ['', 'the procession', 'the king\'s steed', 'the bone king', 'last breath', 'last breath'];

  const G = () => PZ.Game;

  // ---------------------------------------------------------------- setup
  function setup(s) {
    const P = NECRO.pal;
    s.bossName = 'The Necromancer'; s.bossSub = 'the only living thing down here';
    const u0 = 0;
    const px = P.cx + Math.cos(u0) * P.rx, py = P.cy + Math.sin(u0) * P.ry;
    const n = G().makeEntity(s, 'necro', px, py, 'enemy', { facing: Math.PI / 2 });
    n.keyholder = true; n.bossUnit = true; n.scripted = true; n.living = true; n.anchored = true;
    n.necroWard = true; n.onZero = lastBreath; // his last wound is not a death (see lastBreath)
    n.maxHp = n.hp = Math.round(NECRO.hp * (s.bal.finalHpMul || 1));
    n.pose = 'idle';
    s.bossUnits.push(n);
    // the King's patterns (his beast and his sentence) read their state from here
    s.king = { form: 0, n: 0, decrees: [], cracks: [], wave: null, crown: null, crawl: false, revived: false, punish: false, decreeT: 1e9, levyT: 1e9, seats: [] };
    const N = s.necro = {
      phase: 1, unit: n, champ: null,
      pal: { u: u0, x: px, y: py, h: Math.PI / 2, tilt: 0, fallen: false, fallT: 0 },
      slots: P.slots.map((sl, i) => ({ i, body: P.bodies[i], unit: null, t: 0, pend: null })),
      boltT: 2.2, crowdT: NECRO.crowd.first, cast: null, flareCd: 0, stunT: 0, endT: -1, worn: false,
    };
    for (const sl of N.slots) { const e = G().makeEntity(s, sl.body, 0, 0, 'enemy', { facing: N.pal.h }); makeCarrier(s, e, sl); }
    placeCarriers(s, 1e9);
    // you arrive whole: the last fight is decided here
    const p = s.player;
    if (p && p.body !== 'spirit' && p.hp < p.maxHp) { p.hp = p.maxHp; G().ev(s, 'heal', { id: p.id, x: p.x, y: p.y }); }
  }

  function makeCarrier(s, e, sl) {
    e.carrier = sl.i; e.scriptMove = true; e.summoned = true; e.cd = 1.2;
    sl.unit = e; sl.pend = null;
    G().computeAtk(s, e);
  }
  // where a slot stands now
  function slotPos(N, i) {
    const pl = N.pal, sl = NECRO.pal.slots[i], c = Math.cos(pl.h), sn = Math.sin(pl.h);
    return [pl.x + c * sl[0] - sn * sl[1], pl.y + sn * sl[0] + c * sl[1]];
  }

  // ---------------------------------------------------------------- the procession (world time)
  function carried(N) { return N.phase === 1; }
  function carriersAlive(N) { let k = 0; for (const sl of N.slots) if (sl.unit && sl.unit.alive) k++; return k; }

  // carriers walk to their places (snap: teleport there, for setup), facing the way they carry him (a Warden's
  // shield points ahead, so you can take one from the side); they turn on you only to swing (procession)
  function placeCarriers(s, maxStep) {
    const N = s.necro;
    for (const sl of N.slots) {
      const e = sl.unit;
      if (!e || !e.alive) continue;
      const [tx, ty] = slotPos(N, sl.i);
      if (maxStep >= 1e8) { e.x = e.px = tx; e.y = e.py = ty; continue; }
      if (e.state !== 'move') continue; // mid-swing: it catches up after
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      const k = d > maxStep ? maxStep / d : 1;
      PZ.Physics.move(s, e, dx * k, dy * k);
      e.vx = dx * k / Math.max(1e-4, s.lastWdt || 1e-4); e.vy = dy * k / Math.max(1e-4, s.lastWdt || 1e-4);
      e.dist += d * k;
      e.facing = N.pal.h;
    }
  }

  function procession(s, wdt) {
    const N = s.necro, P = NECRO.pal, pl = N.pal, p = s.player;
    const alive = carriersAlive(N);
    if (alive <= P.fallAt) { fall(s); return; }
    // the palanquin: slower, and listing toward its empty places, as its carriers fall (and halted while he
    // answers a fallen carrier, so his burst lands where its ring showed)
    const k = (N.cast && N.cast.kind === 'flare') ? 0 : alive / 6;
    if (k) pl.u += (P.speed * (0.35 + 0.65 * k) * wdt) / ((P.rx + P.ry) / 2);
    pl.x = P.cx + Math.cos(pl.u) * P.rx; pl.y = P.cy + Math.sin(pl.u) * P.ry;
    pl.h = Math.atan2(Math.cos(pl.u) * P.ry, -Math.sin(pl.u) * P.rx);
    let lean = 0;
    for (const sl of N.slots) if (!(sl.unit && sl.unit.alive)) lean += NECRO.pal.slots[sl.i][1] > 0 ? 1 : -1;
    pl.tilt += (lean * 0.035 - pl.tilt) * (1 - Math.exp(-wdt * 4));
    s.lastWdt = wdt;
    placeCarriers(s, 260 * wdt);
    // carriers swing at you as you come close (their own blows), carrying on after
    for (const sl of N.slots) {
      const e = sl.unit;
      if (!e || !e.alive) continue;
      if (e.stunT > 0) { e.stunT -= wdt; continue; } // reeling from a parry
      if (e.state !== 'move') {
        const was = e.state;
        G().updateAttack(s, e, wdt);
        if (was === 'strike' && e.state === 'recover' && e.onStrikeEnd) e.onStrikeEnd(s, e);
        continue;
      }
      if (e.cd > 0 || !p.alive || !e.atk || e.stunT > 0) continue;
      const d = V.dist(p.x, p.y, e.x, e.y) - p.r - e.r;
      if (d < (e.atk.R || 40) * 0.8) G().beginAttack(s, e, Math.atan2(p.y - e.y, p.x - e.x));
    }
    // he rides at its centre
    const n = N.unit;
    n.x = pl.x; n.y = pl.y; n.vx = n.vy = 0;
  }

  // three carriers left: the palanquin goes down, and he with it
  function fall(s) {
    const N = s.necro, n = N.unit, pl = N.pal;
    N.phase = 1.5;
    pl.fallen = true; pl.fallT = 0;
    for (const sl of N.slots) {
      if (sl.unit && sl.unit.alive) { const e = sl.unit; e.scriptMove = false; e.carrier = undefined; e.cd = Math.max(e.cd, 0.8); } // the last three fight on
      sl.unit = null;
    }
    G().cancelRaises(s, (r) => r.opts.carrier !== undefined);
    n.anchored = false; n.pose = 'kneel';
    N.cast = null; N.stunT = 1.3; N.retort = 0;
    G().ev(s, 'palfall', { x: pl.x, y: pl.y, h: pl.h, id: n.id });
    PZ.Bosses.phaseTurn(s, n, 2, 'THE PROCESSION FALLS', 'he raises the King\'s steed');
    N.next = 'kingBeast';
  }

  // ---------------------------------------------------------------- his champions
  // he kneels, the ring opens, and the body climbs out (the ring waits on world time)
  function raiseChampion(s, body, x, y) {
    const N = s.necro, n = N.unit;
    const W = s.arena.W, H = s.arena.H;
    x = V.clamp(x, 120, W - 120); y = V.clamp(y, 150, H - 110);
    N.pendChamp = G().raise(s, body, x, y, 'enemy', { delay: NECRO.champ.delay, ev: 'champrise', champ: true, init: (e) => champion(s, e) });
    n.pose = 'raise';
    G().ev(s, 'champmark', { x, y, id: n.id, body });
  }
  function champion(s, e) {
    const N = s.necro, K = s.king, BS = PZ.Bosses;
    const beast = e.body === 'kingBeast';
    e.bossUnit = true; e.scripted = true; e.champion = true;
    e.onStrike = BS.kingStrike; e.onStrikeEnd = BS.kingStrikeEnd;
    e.maxHp = e.hp = Math.round((beast ? NECRO.beastHp : NECRO.knightHp) * (s.bal.finalHpMul || 1));
    e.cd = 1.0;
    K.form = beast ? 3 : 2; K.n = 0;
    s.bossUnits.push(e);
    N.champ = e; N.pendChamp = null;
    N.phase = beast ? 2 : 3;
    N.unit.pose = 'idle';
  }
  // the champion's next pattern (the King's own choices, without his decrees or his crown)
  function champUpdate(s, h) {
    const K = s.king, p = s.player, BS = PZ.Bosses;
    if (h.dazed && !(h.stunT > 0)) h.dazed = false;
    if (h.vulnT > 0) h.vulnT -= s.lastWdt || 0;
    if (h.state !== 'move' || h.cd > 0 || h.stunT > 0 || !p.alive) return;
    const d = V.dist(p.x, p.y, h.x, h.y) - p.r - h.r;
    K.n++;
    if (K.form === 2) {
      if (d < 170) { h.poise = 3; h.noReel = true; BS.kingBegin(s, h, 'cut'); return; } // the sentence
      BS.kingBegin(s, h, d > 300 && K.n % 3 ? 'thrust' : 'blades');
    } else {
      if (K.n % 3 === 0) { BS.kingBegin(s, h, 'storm'); return; }
      if (d < 100) { BS.kingBegin(s, h, 'maul'); return; }
      if ((K.n % 3 === 2 || d >= 360) && K.n - (h.chargeN === undefined ? -99 : h.chargeN) >= NECRO.charge.gap) { h.chargeN = K.n; BS.kingBegin(s, h, 'charge'); return; }
      h.pounces = s.bal.bossExtraPattern ? 4 : 3;
      BS.kingBegin(s, h, 'pounce');
    }
  }

  // ---------------------------------------------------------------- deaths
  function onDeath(s, e) {
    const N = s.necro, n = N.unit;
    if (!e.champion || !n.alive) return;
    s.hitStop = Math.max(s.hitStop, 0.3);
    N.champ = null;
    s.king.cracks.length = 0;
    for (const pr of s.projs) if (pr.ownerId === e.id) pr.alive = false;
    G().ev(s, 'champfall', { x: e.x, y: e.y, id: e.id, body: e.body, r: e.r });
    if (e.body === 'kingBeast') {
      // its bones stand up whole: the King
      PZ.Bosses.phaseTurn(s, n, 3, 'THE KING RISES', 'parry his sentence: all three blows break his guard');
      N.phase = 2.5; N.stunT = 1.0; N.next = 'kingRisen'; N.nextAt = [e.x, e.y];
    } else {
      // alone
      N.phase = 4;
      n.necroWard = false;
      N.boltT = 1.4; N.crowdT = 9; N.cast = null;
      PZ.Bosses.phaseTurn(s, n, 4, 'HIS LAST BREATH', 'he is only a man');
    }
  }

  // his last wound: the world goes still, his dead fall, and you take his living body
  function lastBreath(s, n) {
    const N = s.necro;
    N.phase = 5; N.endT = NECRO.end.still; N.cast = null;
    n.necroWard = true; n.dying = true; n.pose = 'kneel'; n.vx = n.vy = 0;
    for (let i = 0, k = s.entities.length; i < k; i++) { const o = s.entities[i]; if (o.alive && o.team === 'enemy' && o !== n) { o.summoned = true; G().kill(s, o, null, 'unmade'); } }
    G().cancelRaises(s, (r) => r.team === 'enemy');
    for (const pr of s.projs) if (pr.team === 'enemy') pr.alive = false;
    s.king.cracks.length = 0;
    s.hitStop = Math.max(s.hitStop, 0.4);
    s.slowmoT = Math.max(s.slowmoT, 1.2);
    const p = s.player;
    if (p.alive) p.invuln = Math.max(p.invuln, 10);
    G().ev(s, 'lastbreath', { x: n.x, y: n.y, id: n.id });
  }
  // you take him (called once the world has gone still)
  function wear(s) {
    const N = s.necro, n = N.unit, old = s.player;
    N.worn = true; N.endT = NECRO.end.wear;
    const fromX = old.x, fromY = old.y;
    if (old.body !== 'spirit') G().ev(s, 'crumble', { x: old.x, y: old.y, id: old.id, body: old.body, facing: old.facing, r: old.r });
    old.alive = false;
    n.alive = false; // (he is not killed: he is worn)
    const e = G().makePlayerHost(s, 'necro', n.x, n.y, null, null);
    e.facing = n.facing; e.px = n.x; e.py = n.y; e.invuln = 10; e.pose = 'idle';
    s.possessT = s.bal.possessTime;
    s.stats.possessions++;
    if (s.run) s.run.chain.push('necro');
    G().ev(s, 'possess', { x: n.x, y: n.y, fromX, fromY, id: e.id, body: 'necro', last: true });
  }

  // ---------------------------------------------------------------- living time (real dt, every step)
  function updateLiving(s, dt) {
    const N = s.necro;
    if (!N) return;
    const n = N.unit, p = s.player;
    if (N.phase === 5) {
      // last breath: still, then worn, then the floor ends
      N.endT -= dt;
      if (N.endT > 0) return;
      if (!N.worn) { wear(s); return; }
      s.outcome = 'exit'; s.clean = true; s.cleanBonus = 0;
      G().ev(s, 'exit', { x: s.player.x, y: s.player.y, ascend: true });
      return;
    }
    if (!n.alive || !p.alive || s.outcome) return;
    // a phase turn holds him, as it holds everyone (its slow-motion is not you standing still)
    if (n.stunT > 0) { n.stunT -= dt; return; }
    if (N.stunT > 0) {
      N.stunT -= dt;
      if (N.stunT <= 0 && N.next) {
        const body = N.next; N.next = null;
        let x, y;
        if (N.nextAt) { [x, y] = N.nextAt; N.nextAt = null; }
        else { const a = Math.atan2(p.y - n.y, p.x - n.x); x = n.x + Math.cos(a) * 170; y = n.y + Math.sin(a) * 170; }
        raiseChampion(s, body, x, y);
      }
      return;
    }
    // the carriers he raises into empty places (only while carried; his casts don't hold it up)
    if (carried(N)) for (const sl of N.slots) {
      if ((sl.unit && sl.unit.alive) || sl.pend) continue;
      if (sl.unit && !sl.unit.alive) { sl.unit = null; sl.t = NECRO.pal.reraise + NECRO.pal.reraiseAdd * (N.reraised || 0); N.retort = (N.retort || 0) + 1; }
      sl.t -= dt;
      if (sl.t <= 0) {
        const [x, y] = slotPos(N, sl.i);
        N.reraised = (N.reraised || 0) + 1;
        sl.pend = G().raise(s, sl.body, V.clamp(x, 40, s.arena.W - 40), V.clamp(y, 40, s.arena.H - 40), 'enemy', { summoned: true, carrier: sl.i, init: (e) => makeCarrier(s, e, sl) });
      }
    }
    if (N.pendChamp) { n.pose = 'raise'; return; } // kneeling over the ring until it opens
    const a = Math.atan2(p.y - n.y, p.x - n.x);
    const d = V.dist(p.x, p.y, n.x, n.y);
    n.facing = a;
    // a cast in progress: soul-fire, a crowd, or (on foot) the flare
    if (N.cast) {
      const c = N.cast;
      c.t += dt;
      if (c.t >= c.tell) { N.cast = null; release(s, c); }
      return;
    }
    // carried: each carrier you've killed, he answers with a burst from the palanquin
    if (carried(N) && N.retort > 0) { N.retort--; begin(s, 'flare'); return; }
    // on foot (from the beast on): he keeps his distance, behind his champion if he has one
    if (!carried(N)) walk(s, n, dt, d, a);
    if (N.phase === 4 && d < NECRO.flare.near + p.r && !(N.flareCd > 0)) { begin(s, 'flare'); return; }
    if (N.flareCd > 0) N.flareCd -= dt;
    const ph = Math.floor(N.phase);
    if (ph <= 3 && Number.isInteger(N.phase)) { N.crowdT -= dt; if (N.crowdT <= 0) { N.crowdT = NECRO.crowd.every; begin(s, 'crowd'); return; } }
    if (Number.isInteger(N.phase) && NECRO.bolt.every[ph]) { N.boltT -= dt; if (N.boltT <= 0) { N.boltT = NECRO.bolt.every[ph]; begin(s, 'bolt'); } }
  }
  function walk(s, n, dt, d, a) {
    const N = s.necro, h = N.champ;
    let tx = n.x, ty = n.y;
    if (h && h.alive) {
      // behind his champion, away from you
      const ba = Math.atan2(h.y - s.player.y, h.x - s.player.x);
      tx = h.x + Math.cos(ba) * 150; ty = h.y + Math.sin(ba) * 150;
    } else if (d < NECRO.keep) { tx = n.x - Math.cos(a) * 80; ty = n.y - Math.sin(a) * 80; }
    tx = V.clamp(tx, 70, s.arena.W - 70); ty = V.clamp(ty, 90, s.arena.H - 70);
    const dx = tx - n.x, dy = ty - n.y, l = Math.hypot(dx, dy);
    if (l < 6) { n.vx *= 0.8; n.vy *= 0.8; n.pose = 'idle'; return; }
    const sp = NECRO.speed;
    n.vx = dx / l * sp; n.vy = dy / l * sp;
    PZ.Physics.move(s, n, n.vx * dt, n.vy * dt);
    n.dist += sp * dt;
    n.pose = 'walk';
  }
  function begin(s, kind) {
    const N = s.necro, n = N.unit;
    const ret = kind === 'flare' && carried(N);
    const tell = kind === 'crowd' ? NECRO.crowd.tell : ret ? NECRO.pal.retort.tell : kind === 'flare' ? NECRO.flare.tell : NECRO.bolt.tell;
    N.cast = { kind, t: 0, tell };
    n.pose = kind === 'crowd' || ret ? 'raise' : 'cast';
    G().ev(s, 'necrocast', { x: n.x, y: n.y, id: n.id, kind, tell, R: ret ? NECRO.pal.retort.R : kind === 'flare' ? NECRO.flare.R : 0 });
  }
  function release(s, c) {
    const N = s.necro, n = N.unit, p = s.player, Gm = G();
    n.pose = 'idle';
    if (c.kind === 'bolt') {
      const k = NECRO.bolt, cnt = k.n[Math.floor(N.phase)] || 3, a = Math.atan2(p.y - n.y, p.x - n.x);
      for (let i = 0; i < cnt; i++) {
        const pr = Gm.spawnProj(s, n.x, n.y - 30, a + (i - (cnt - 1) / 2) * k.spread, k.speed, k.r, 1, 'enemy', n.id, 120);
        pr.life = k.life; pr.live = true; pr.soul = true; // living time: it flies whether you move or not
      }
      Gm.ev(s, 'soulfire', { x: n.x, y: n.y - 30, ang: a, id: n.id });
    } else if (c.kind === 'flare') {
      N.flareCd = NECRO.flare.cd;
      if (carried(N)) Gm.blast(s, n.x, n.y, NECRO.pal.retort.R, 1, 340, n, 'enemy', n.id, { spare: (t) => t.carrier !== undefined });
      else Gm.blast(s, n.x, n.y, NECRO.flare.R, 1, 340, n, 'enemy', n.id);
    } else crowd(s);
  }
  // a crowd out of the floor: rings at the hall's spawn places, away from you (bodies for you, no essence)
  function crowd(s) {
    const N = s.necro, Gm = G(), p = s.player, k = NECRO.crowd;
    let have = Gm.pendingRaises(s, (r) => r.opts.crowd);
    for (const e of s.entities) if (e.alive && e.crowd) have++;
    const want = Math.min(k.n[Math.floor(N.phase)] || 4, k.cap - have);
    const cells = s.arena.spawnCells.filter((c) => V.dist(c.x, c.y, p.x, p.y) > 260);
    s.rng.shuffle(cells);
    let made = 0;
    for (let i = 0; i < cells.length && made < want; i++) {
      const c = cells[i];
      let ok = true;
      for (const r of s.raises) if (V.dist(r.x, r.y, c.x, c.y) < 60) { ok = false; break; }
      if (!ok) continue;
      Gm.raise(s, s.rng.pick(k.bodies), c.x, c.y, 'enemy', { summoned: true, crowd: true, delay: s.bal.raiseDelay + made * 0.08, init: (e) => { e.crowd = true; e.cd = 0.8; } });
      made++;
    }
    Gm.ev(s, 'crowdrise', { x: N.unit.x, y: N.unit.y, id: N.unit.id, n: made });
  }

  // ---------------------------------------------------------------- the world-time part (called by Bosses.update)
  function update(s, wdt) {
    const N = s.necro;
    if (!N || N.phase === 5) return;
    s.lastWdt = wdt;
    if (N.phase === 1) procession(s, wdt);
    if (N.pal.fallen) N.pal.fallT += wdt;
    if (N.champ && N.champ.alive) champUpdate(s, N.champ);
    PZ.Bosses.hazardsUpdate(s, wdt); // the King's cleave still splits the floor
  }

  // ---------------------------------------------------------------- the HUD
  function label(s) { const N = s.necro; return N ? ' · ' + LABELS[Math.floor(N.phase)] : ''; }
  function hint(s) {
    const N = s.necro;
    if (!N) return '';
    if (N.phase < 2) return 'He can\'t be reached up there · kill his carriers · he keeps moving when you stop';
    if (N.phase < 3) return 'Lure the steed into a pillar · while it stands, he can\'t be hurt';
    if (N.phase < 4) return '<kbd>Right-click</kbd> parry the King\'s sentence · all three blows break his guard';
    return 'He is only a man · he keeps moving when you stop';
  }
  // the boss bar: carriers left above the fall in the procession, then whoever you are fighting
  function bar(s) {
    const N = s.necro;
    if (N.phase < 2) { const P = NECRO.pal; return [Math.max(0, carriersAlive(N) - P.fallAt), 6 - P.fallAt]; }
    const h = N.champ && N.champ.alive ? N.champ : null;
    if (h) return [h.hp, h.maxHp];
    if (N.phase < 4) return [0, 1];
    return [Math.max(0, N.unit.alive ? N.unit.hp - 1 : 0), N.unit.maxHp - 1];
  }
  // who to go for (the sim bot's focus)
  function focus(s) {
    const N = s.necro, p = s.player;
    if (N.phase < 2) {
      let best = null, bd = 1e9;
      for (const sl of N.slots) { const e = sl.unit; if (e && e.alive) { const d = V.dist(e.x, e.y, p.x, p.y); if (d < bd) { bd = d; best = e; } } }
      return best;
    }
    if (N.champ && N.champ.alive) return N.champ;
    return N.phase >= 4 && N.unit.alive ? N.unit : null;
  }

  PZ.Necro = { NECRO, setup, update, updateLiving, onDeath, label, hint, bar, focus, slotPos, carriersAlive };
})();
