// The Necromancer: act III's final boss (bal.finalBoss 'necro', the default; 'king' gives the Bone King's old fight).
// The only living thing down here, and the reason the dead get up. He keeps living time: his dead freeze
// when you stop, as everything does, but he doesn't. His casts, his walk and his soul-fire run on real time.
//  I · THE PROCESSION: six of his dead carry him round the hall on a palanquin. He can't be reached up
//      there. Kill his carriers (he raises new ones into empty places, slowly); at two left it falls.
//      Each carrier you kill, he answers: the procession halts and soul-fire bursts from the palanquin.
//  II · THE STEED: he kneels and raises the King's steed (the King's beast patterns: pounce, maul, shriek, charge).
//  III · THE KING: when the steed falls, he raises its rider: the Bone King on his feet, with his
//      sentence (three blows; parry all three to break his guard) and his blades. Far from you he doesn't dash:
//      the Necromancer's lantern blazes up, the King sinks into the floor and climbs out beside you.
//      While his champion stands, a thread of his will wards him.
//  IV · LAST BREATH: alone and frail, he backs away, casting almost without a pause. At his last breath the world goes
//      still and you take the last living body down here: the run ends, ascended.
// Throughout I–III he raises a crowd now and then: rings everywhere, bodies (yours to take, no essence). In IV only
// when you are a bare spirit and no husk is left.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const B = PZ.BODIES;

  const NECRO = {
    hp: 8, beastHp: 28, knightHp: 30, // his own HP is only for his last breath; the forms have their own (the King the tankiest)
    spareOwn: true, // his spells (soul-fire, his bursts) pass through his own dead: his carriers fall only to you
    champWindup: 1.25, // his champions' wind-ups, on top of the Bone King's (bal.kingWindupMul): over 1 is slower
    // the steed's charge, gentler than the King's own: a longer wind-up whose aim stops following you halfway
    // through (lock: its fraction), so there's time to step out of the line; a slower dash (strike: s for its
    // 760 px, so about 890 px/s); and at least `gap` patterns between charges (it used to charge whenever you kept your distance)
    charge: { windupMul: 1.35, lock: 0.5, strike: 0.85, gap: 3 },
    // its pounces, gentler in the same way (300 px each): longer wind-ups, an earlier lock, a slower leap
    pounce: { windupMul: 1.45, lock: 0.5, strike: 0.3 },
    // the King's burrow, when you are more than `far` from him (world s): the lantern blazes and he sinks (windup;
    // you can still strike him), he is under the floor and untouchable (under) while a ring opens `gap` px off you,
    // where you stood as he went down, and he climbs out of it (rise) straight into his next attack
    burrow: { far: 300, windup: 1.0, under: 0.75, rise: 0.35, gap: 60 },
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
    // How he casts: every spell has its own clock (`every`: real s between casts, by phase; 0: not in it), and all of
    // them run on while he casts, so they come thicker from phase to phase; alone, he hardly stops. The longest overdue
    // goes first, and the next may start in the last `overlap` s of the one before (two at once, never three). The
    // warning before each (tell) is never cut short for it. While he casts he stands still: that is your chance at him.
    overlap: 0.3,
    // soul-fire from his lantern: a fan of bolts that fly on living time (they don't wait for you). Three go where
    // you are; two go where you're going (lead: s ahead of your motion), so a plain sidestep runs into them.
    bolt: { every: [0, 2, 5, 4.5, 2], // (fewer and slower while a champion stands)
            tell: 0.75, n: [0, 3, 3, 3, 5], spread: [0, 0.26, 0.26, 0.26, 0.22], lead: 0.45, speed: [0, 230, 240, 240, 300], r: 8, life: 4.5 },
    // His arts: the hands come with the steed; alone, at the last, he uses every one. (Beside the King: soul-fire only.)
    // II · GRAVE HANDS: he points, and rings open on the floor where you are and where you're heading. They close on
    //      world time, like every raise (still, you freeze them; walking out runs their clock), and hands burst out.
    hands: { from: 2, every: [0, 0, 5.5, 0, 4], first: 3, tell: 0.6, n: 4, r: 46, close: 1.1, ahead: 0.55, dmg: 1, knock: 260, cap: 6 },
    // IV · THE LANTERN'S SWEEP: he lifts the lantern; a beam sweeps a fan of the floor on living time. Pillars block it.
    //      (Not while the King stands: his sentence and a beam together left nowhere to be.)
    sweep: { from: 4, every: [0, 0, 0, 0, 6], tell: 0.9, arc: 1.9, reach: 400, time: 1.5, dmg: 2, knock: 300 },
    // IV · SOUL-SNATCH: his own soul leaves the lantern and hunts you on living time. If it touches your host, it tears
    //      you out of it (a bare spirit, it passes through). Parried, it flies home and hits him hard.
    snatch: { from: 4, every: [0, 0, 0, 0, 7], first: 1.5, tell: 0.8, speed: 185, turn: 2.2, r: 12, life: 3.6, parryDmg: 3 },
    // the mass raise: a crowd out of the floor at once (the rings wait on world time, like every raise)
    crowd: { first: 10, every: 21, tell: 1.3, n: [0, 4, 4, 3, 3], cap: 7, bodies: ['rat', 'rat', 'hound', 'leech', 'archer', 'brute', 'bomber', 'hound'] },
    champ: { tell: 1.0, delay: 1.7 }, // his kneel before the ring, and the ring's wait (world s)
    flare: { R: 115, tell: 0.7, cd: 3.0, near: 110 }, // on foot: a burst from the lantern if you crowd him
    // his end (real s from his last breath): his lantern gutters out, your body falls away and your soul flies into
    // the lantern (leave), lights it and takes him (wear); he stands, lifts it high, and the floor ends (exit)
    end: { gutter: 1.3, out: 2.2, leave: 2.7, wear: 4.2, stand: 5.3, raise: 6.5, exit: 8.0 },
  };
  const LABELS = ['', 'the procession', 'the king\'s steed', 'the bone king', 'last breath', 'last breath'];

  const SPELLS = ['snatch', 'sweep', 'hands', 'bolt']; // each with its clock, N[kind + 'T'] (the newest first, when two come due together)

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
      boltT: 2.2, crowdT: NECRO.crowd.first, cast: null, late: null, flareCd: 0, stunT: 0, endT: -1, worn: false,
      handsT: 0, sweepT: 0, snatchT: 0, hands: [], beam: null, // his later arts (see NECRO.hands / sweep / snatch)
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
    const k = (N.cast && N.cast.kind === 'flare') || (N.late && N.late.kind === 'flare') ? 0 : alive / 6;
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
    N.cast = N.late = null; N.stunT = 1.3; N.retort = 0;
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
    if (beast) N.handsT = NECRO.hands.first; // a new art with the steed: the grave hands
    N.boltT = beast ? 5 : 4;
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
      // far off he burrows to you (never twice running, nor while the Necromancer's hands are full: it is his lantern)
      const free = h.pattern !== 'burrow' && !s.necro.cast && !s.necro.late && !s.necro.beam;
      const burrow = d > NECRO.burrow.far && K.n % 3 && free;
      BS.kingBegin(s, h, burrow ? 'burrow' : 'blades');
      if (burrow) G().ev(s, 'burrowtell', { x: h.x, y: h.y, id: h.id });
    } else {
      if (K.n % 3 === 0) { BS.kingBegin(s, h, 'storm'); return; }
      if (d < 100) { BS.kingBegin(s, h, 'maul'); return; }
      if ((K.n % 3 === 2 || d >= 360) && K.n - (h.chargeN === undefined ? -99 : h.chargeN) >= NECRO.charge.gap) { h.chargeN = K.n; BS.kingBegin(s, h, 'charge'); return; }
      h.pounces = s.bal.bossExtraPattern ? 4 : 3;
      BS.kingBegin(s, h, 'pounce');
    }
  }

  // ---- the King's burrow (world time, like all his dead: stand still and he waits down there)
  function burrowing(h) { return !!(h && h.alive && h.pattern === 'burrow' && h.state !== 'move'); }
  // how long the last part of the wind-up is, where he goes down (s; the sword is driven in as it starts)
  function burrowSink(h) { return Math.min(0.45, 0.45 * h.atk.windup * (h.wmul || 1)); }
  // where he will come up: beside you, on his side of you if there is room for him there, else the nearest way round
  function burrowSpot(s, h) {
    const p = s.player, D = p.r + h.r + NECRO.burrow.gap, a0 = Math.atan2(h.y - p.y, h.x - p.x), W = s.arena.W, H = s.arena.H;
    for (let i = 0; i < 16; i++) {
      const a = a0 + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI / 8, x = p.x + Math.cos(a) * D, y = p.y + Math.sin(a) * D;
      if (x < h.r + 10 || x > W - h.r - 10 || y < h.r + 20 || y > H - h.r - 30) continue;
      let ok = true;
      for (const ob of s.arena.obstacles) if (V.pointInObstacle(ob, x, y, h.r + 4)) { ok = false; break; }
      if (ok) for (const ob of s.arena.pits) if (V.pointInObstacle(ob, x, y, h.r)) { ok = false; break; }
      if (ok) return [x, y];
    }
    return [h.x, h.y]; // (hemmed in on every side: he comes up where he went down)
  }
  function goUnder(s, h) {
    const [x, y] = burrowSpot(s, h);
    h.under = true; h.exit = [x, y];
    h.vx = h.vy = h.kx = h.ky = 0; h.knockT = 0;
    G().ev(s, 'burrowdown', { x: h.x, y: h.y, ex: x, ey: y, id: h.id });
  }
  function surface(s, h) {
    const p = s.player;
    h.under = false;
    h.x = h.px = h.exit[0]; h.y = h.py = h.exit[1];
    h.facing = h.adir = Math.atan2(p.y - h.y, p.x - h.x);
    G().ev(s, 'burrowup', { x: h.x, y: h.y, id: h.id });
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
      PZ.Bosses.phaseTurn(s, n, 3, 'THE KING RISES', 'parry all three blows to break his guard');
      N.phase = 2.5; N.stunT = 1.0; N.cast = N.late = null; N.next = 'kingRisen'; N.nextAt = [e.x, e.y];
    } else {
      // alone
      N.phase = 4;
      n.necroWard = false;
      N.boltT = 0.8; N.crowdT = 9; N.cast = N.late = null;
      // alone, every art he has, staggered so they come one at a time (the snatch first: it is new)
      N.snatchT = NECRO.snatch.first; N.handsT = NECRO.snatch.first + 1.5; N.sweepT = NECRO.snatch.first + 3;
      PZ.Bosses.phaseTurn(s, n, 4, 'HIS LAST BREATH', 'he can be hurt now');
    }
  }

  // his last wound: the world goes still, his dead fall, and you take his living body (a cinematic: see NECRO.end)
  function lastBreath(s, n) {
    const N = s.necro;
    N.phase = 5; N.endT = 0; N.left = false; N.cast = N.late = null; s.cine = true;
    n.necroWard = true; n.dying = true; n.pose = 'kneel'; n.vx = n.vy = 0;
    for (let i = 0, k = s.entities.length; i < k; i++) { const o = s.entities[i]; if (o.alive && o.team === 'enemy' && o !== n) { o.summoned = true; G().kill(s, o, null, 'unmade'); } }
    G().cancelRaises(s, (r) => r.team === 'enemy');
    for (const pr of s.projs) if (pr.team === 'enemy') pr.alive = false;
    s.king.cracks.length = 0; N.hands.length = 0; N.beam = null;
    s.hitStop = Math.max(s.hitStop, 0.4);
    s.slowmoT = Math.max(s.slowmoT, 1.2);
    const p = s.player;
    if (p.alive) p.invuln = Math.max(p.invuln, 10);
    G().ev(s, 'lastbreath', { x: n.x, y: n.y, id: n.id });
  }
  // your body falls away (its soul is on its way to his lantern: the renderer flies it there)
  function leave(s) {
    const N = s.necro, old = s.player;
    N.left = true; N.leftAt = [old.x, old.y];
    if (old.body !== 'spirit') G().ev(s, 'crumble', { x: old.x, y: old.y, id: old.id, body: old.body, facing: old.facing, r: old.r });
    old.hidden = true; // (still you until the soul arrives: nothing can touch it now)
    G().ev(s, 'soulleave', { x: old.x, y: old.y, id: N.unit.id });
  }
  // your soul reaches the lantern: you take him, kneeling as he is (called once the world has gone still)
  function wear(s) {
    const N = s.necro, n = N.unit, old = s.player;
    N.worn = true;
    const fromX = old.x, fromY = old.y;
    old.alive = false;
    n.alive = false; // (he is not killed: he is worn)
    const e = G().makePlayerHost(s, 'necro', n.x, n.y, null, null);
    e.facing = n.facing; e.px = n.x; e.py = n.y; e.invuln = 10; e.pose = 'kneel'; e.dying = true;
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
      // his end, on real time: the lantern gutters, your soul leaves, takes him, he stands and lifts it, the floor ends
      const E = NECRO.end, t = (N.endT += dt);
      if (!N.left && t >= E.leave) leave(s);
      if (!N.worn && t >= E.wear) wear(s);
      if (N.worn) { const p = s.player; p.pose = t < E.stand ? 'kneel' : t < E.raise ? 'idle' : 'raise'; p.dying = t < E.wear + 0.7; }
      if (t >= E.exit && !s.outcome) {
        s.outcome = 'exit'; s.clean = true; s.cleanBonus = 0; s.cine = false;
        G().ev(s, 'exit', { x: s.player.x, y: s.player.y, ascend: true });
      }
      return;
    }
    if (!n.alive || !p.alive || s.outcome) return;
    // his spells' clocks (they run on while he casts; not through a phase turn, or while he kneels to raise a champion)
    const ph = Math.floor(N.phase), whole = Number.isInteger(N.phase);
    const stranded = ph === 4 && p.body === 'spirit' && !s.husks.length;
    if (whole && !(n.stunT > 0) && !(N.stunT > 0) && !N.pendChamp) {
      for (const k of SPELLS) if (NECRO[k].every[ph]) N[k + 'T'] -= dt;
      if (ph <= 3 || stranded) N.crowdT -= dt;
      if (N.flareCd > 0) N.flareCd -= dt;
    }
    // the lantern's sweep, once loosed, runs to its end (living time: standing still doesn't stop it); he holds it
    if (N.beam) { stepBeam(s, dt); if (N.beam && NECRO.sweep.time - N.beam.t > NECRO.overlap) return; }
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
    // (late: the cast before it, in its last moments: see NECRO.overlap)
    if (N.late) { const c = N.late; c.t += dt; if (c.t >= c.tell) { N.late = null; release(s, c); } }
    if (N.cast) {
      const c = N.cast;
      c.t += dt;
      if (c.t >= c.tell) { N.cast = null; release(s, c); return; }
      if (N.late || c.kind === 'sweep' || c.tell - c.t > NECRO.overlap) return; // (the sweep: not until its beam is ending)
    }
    const casting = !!(N.cast || N.late || N.beam); // the next may begin, but he doesn't move
    // carried: each carrier you've killed, he answers with a burst from the palanquin
    if (carried(N) && N.retort > 0) { N.retort--; begin(s, 'flare'); return; }
    // on foot (from the beast on): he keeps his distance, behind his champion if he has one
    if (!carried(N) && !casting) walk(s, n, dt, d, a);
    if (N.phase === 4 && d < NECRO.flare.near + p.r && !(N.flareCd > 0)) { begin(s, 'flare'); return; }
    // the mass raise: through III; alone at the last, only while you are a bare spirit with no husk to run to
    if ((ph <= 3 || stranded) && whole && N.crowdT <= 0) { N.crowdT = NECRO.crowd.every; begin(s, 'crowd'); return; }
    // his spells: the one longest overdue. Not into the King's sentence (you need room to answer it), nor while his
    // lantern is busy taking the King under the floor
    const h = N.champ, busy = h && h.alive && (burrowing(h) || (h.pattern === 'cut' && (h.state === 'windup' || h.state === 'strike')));
    if (!whole || busy) return;
    let due = null;
    for (const k of SPELLS) if (NECRO[k].every[ph] && N[k + 'T'] <= 0 && (!due || N[k + 'T'] < N[due + 'T'])) due = k;
    if (due) { N[due + 'T'] = NECRO[due].every[ph]; begin(s, due); }
  }
  function walk(s, n, dt, d, a) {
    const N = s.necro, h = N.champ;
    if (burrowing(h)) { n.vx = n.vy = 0; n.pose = 'raise'; return; } // he stands and holds the lantern up until his King is out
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
    const tell = kind === 'crowd' ? NECRO.crowd.tell : ret ? NECRO.pal.retort.tell : kind === 'flare' ? NECRO.flare.tell : NECRO[kind].tell;
    if (N.cast) N.late = N.cast;
    N.cast = { kind, t: 0, tell };
    n.pose = kind === 'crowd' || kind === 'sweep' || ret ? 'raise' : 'cast';
    const evo = { x: n.x, y: n.y, id: n.id, kind, tell, R: ret ? NECRO.pal.retort.R : kind === 'flare' ? NECRO.flare.R : 0 };
    if (kind === 'sweep') {
      // the fan is fixed now (its tell shows it): centred on you, swept one way or the other
      const S = NECRO.sweep, p = s.player, a = Math.atan2(p.y - n.y, p.x - n.x), dir = s.rng.chance(0.5) ? 1 : -1;
      N.cast.dir = dir; N.cast.a0 = a - dir * S.arc / 2;
      Object.assign(evo, { a0: N.cast.a0, dir, arc: S.arc, reach: S.reach });
    }
    G().ev(s, 'necrocast', evo);
  }
  function release(s, c) {
    const N = s.necro, n = N.unit, p = s.player, Gm = G();
    if (!N.cast) n.pose = 'idle'; // (else his hand is already up for the next)
    if (c.kind === 'bolt') {
      // three where you are, the rest where you're going (if you're still, those close the fan's middle)
      const k = NECRO.bolt, ph = Math.floor(N.phase), cnt = k.n[ph] || 3, spread = k.spread[ph] || 0.26, speed = k.speed[ph] || 230, ox = n.x, oy = n.y - 30;
      const a = Math.atan2(p.y - oy, p.x - ox), al = Math.atan2(p.y + (p.vy || 0) * k.lead - oy, p.x + (p.vx || 0) * k.lead - ox);
      const angs = [a - spread, a, a + spread];
      for (let i = 3; i < cnt; i++) angs.push(al + (i % 2 ? -0.5 : 0.5) * spread * Math.ceil((i - 2) / 2));
      for (const an of angs) {
        const pr = Gm.spawnProj(s, ox, oy, an, speed, k.r, 1, 'enemy', n.id, 120);
        pr.life = k.life; pr.live = true; pr.soul = true; // living time: it flies whether you move or not
        pr.spareOwn = NECRO.spareOwn;
      }
      Gm.ev(s, 'soulfire', { x: ox, y: oy, ang: a, id: n.id });
    } else if (c.kind === 'hands') hands(s);
    else if (c.kind === 'sweep') {
      N.beam = { a0: c.a0, a: c.a0, pa: c.a0, dir: c.dir, t: 0, hit: false }; // (pa: its angle a step ago, for the renderer)
      n.pose = 'raise';
      Gm.ev(s, 'sweep', { x: n.x, y: n.y, id: n.id, a0: c.a0, dir: c.dir, arc: NECRO.sweep.arc, reach: NECRO.sweep.reach, time: NECRO.sweep.time });
    } else if (c.kind === 'snatch') {
      const S = NECRO.snatch, a = Math.atan2(p.y - n.y + 30, p.x - n.x);
      const pr = Gm.spawnProj(s, n.x, n.y - 30, a, S.speed, S.r, 0, 'enemy', n.id, 0);
      pr.life = S.life; pr.live = true; pr.snatch = true; pr.home = S.turn; pr.parryDmg = S.parryDmg; // (game.js: it homes, and takes your host)
      Gm.ev(s, 'snatch', { x: n.x, y: n.y - 30, id: n.id, pid: pr.id });
    } else if (c.kind === 'flare') {
      N.flareCd = NECRO.flare.cd;
      const spare = NECRO.spareOwn ? (t) => t.team === 'enemy' : (t) => t.carrier !== undefined;
      if (carried(N)) Gm.blast(s, n.x, n.y, NECRO.pal.retort.R, 1, 340, n, 'enemy', n.id, { spare });
      else Gm.blast(s, n.x, n.y, NECRO.flare.R, 1, 340, n, 'enemy', n.id, NECRO.spareOwn ? { spare } : undefined);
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

  // ---------------------------------------------------------------- his later arts
  // the grave hands: rings where you are and where you're heading (still: one under you, two beside it)
  function hands(s) {
    const N = s.necro, n = N.unit, p = s.player, H = NECRO.hands, W = s.arena.W, Hh = s.arena.H;
    const vx = p.vx || 0, vy = p.vy || 0, sp = Math.hypot(vx, vy), pts = [[p.x, p.y]];
    if (sp > 40) for (let k = 1; k < H.n; k++) pts.push([p.x + vx * H.ahead * k, p.y + vy * H.ahead * k]);
    else { const a = Math.atan2(p.y - n.y, p.x - n.x); for (let k = 1; k < Math.min(3, H.n); k++) { const b = a + (k % 2 ? 1 : -1) * Math.PI / 2; pts.push([p.x + Math.cos(b) * H.r * 1.7, p.y + Math.sin(b) * H.r * 1.7]); } }
    while (N.hands.length + pts.length > H.cap) N.hands.shift();
    for (const [x0, y0] of pts) {
      const x = V.clamp(x0, 40, W - 40), y = V.clamp(y0, 40, Hh - 40);
      N.hands.push({ x, y, r: H.r, t: H.close, max: H.close });
      G().ev(s, 'handsmark', { x, y, r: H.r, t: H.close, id: n.id });
    }
  }
  // (world time) they close, and the hands burst out: whoever stands in one is struck
  function handsUpdate(s, wdt) {
    const N = s.necro, H = NECRO.hands, p = s.player;
    let w = 0;
    for (const h of N.hands) {
      h.t -= wdt;
      if (h.t > 0) { N.hands[w++] = h; continue; }
      const d = V.dist(h.x, h.y, p.x, p.y), hit = p.alive && d < h.r + p.r * 0.5;
      if (hit) G().damage(s, p, H.dmg, N.unit, d > 1 ? (p.x - h.x) / d : 0, d > 1 ? (p.y - h.y) / d : -1, H.knock, { cause: 'the grave\'s hands' });
      G().ev(s, 'hands', { x: h.x, y: h.y, r: h.r, hit });
    }
    N.hands.length = w;
  }
  // (living time) the lantern's beam turns through its fan; it strikes you once if it passes over you in reach,
  // unless a pillar stands between you
  function stepBeam(s, dt) {
    const N = s.necro, n = N.unit, p = s.player, S = NECRO.sweep, b = N.beam;
    const prev = b.pa = b.a;
    b.t += dt;
    b.a = b.a0 + b.dir * S.arc * Math.min(1, b.t / S.time);
    n.pose = 'raise';
    if (!b.hit && p.alive) {
      const d = V.dist(n.x, n.y, p.x, p.y);
      if (d <= S.reach + p.r) {
        const ap = Math.atan2(p.y - n.y, p.x - n.x), w = d > p.r + 6 ? Math.asin((p.r + 6) / d) : Math.PI;
        const rel = V.angDiff(prev, ap) * b.dir, step = Math.abs(b.a - prev);
        if (rel >= -w && rel <= step + w && !V.segmentBlocked(s.arena.obstacles, n.x, n.y, p.x, p.y, 0)) {
          b.hit = true;
          const ka = ap + b.dir * Math.PI / 2;
          G().damage(s, p, S.dmg, n, Math.cos(ka), Math.sin(ka), S.knock, { cause: 'his lantern' });
        }
      }
    }
    if (b.t >= S.time) { N.beam = null; n.pose = 'idle'; G().ev(s, 'sweepend', { id: n.id }); }
  }
  // how far the beam reaches along angle a (to the first pillar, or its full reach): for the renderer and the bot
  function beamReach(s, a) {
    const n = s.necro.unit, R = NECRO.sweep.reach, obs = s.arena.obstacles;
    for (let d = 12; d < R; d += 12) { const x = n.x + Math.cos(a) * d, y = n.y + Math.sin(a) * d; for (let k = 0; k < obs.length; k++) if (V.pointInObstacle(obs[k], x, y, 0)) return d; }
    return R;
  }

  // ---------------------------------------------------------------- the world-time part (called by Bosses.update)
  function update(s, wdt) {
    const N = s.necro;
    if (!N || N.phase === 5) return;
    s.lastWdt = wdt;
    if (N.phase === 1) procession(s, wdt);
    if (N.pal.fallen) N.pal.fallT += wdt;
    if (N.champ && N.champ.alive) champUpdate(s, N.champ);
    if (N.hands.length) handsUpdate(s, wdt);
    PZ.Bosses.hazardsUpdate(s, wdt); // the King's cleave still splits the floor
  }

  // ---------------------------------------------------------------- the HUD
  function label(s) { const N = s.necro; return N ? ' · ' + LABELS[Math.ceil(N.phase)] : ''; } // (between champions, the one he is raising)
  function hint(s) {
    const N = s.necro;
    if (!N) return '';
    const ph = Math.ceil(N.phase);
    if (ph < 2) return 'Kill his carriers to bring him down';
    if (ph < 3) return 'Lure the steed into a pillar to stun it';
    if (ph < 4) return 'Parry all three blows to break the King\'s guard';
    return 'He keeps moving when you stop';
  }
  // the boss bar: carriers left above the fall in the procession, then whoever you are fighting
  function bar(s) {
    const N = s.necro;
    if (N.phase === 1) { const P = NECRO.pal; return [Math.max(0, carriersAlive(N) - P.fallAt), 6 - P.fallAt]; }
    const h = N.champ && N.champ.alive ? N.champ : null;
    if (h) return [h.hp, h.maxHp];
    // between champions: the next one's bar, filling as he raises it (never an empty bar)
    if (N.phase < 4) { const k = N.pendChamp ? 1 - V.clamp(N.pendChamp.t / Math.max(0.01, N.pendChamp.max || NECRO.champ.delay), 0, 1) : 0.04; return [Math.max(0.04, k), 1]; }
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
    if (N.champ && N.champ.alive) return N.champ.under ? null : N.champ;
    return N.phase >= 4 && N.unit.alive ? N.unit : null;
  }

  PZ.Necro = { NECRO, setup, update, updateLiving, onDeath, label, hint, bar, focus, goUnder, surface, burrowing, burrowSink, slotPos, carriersAlive, beamReach };
})();
