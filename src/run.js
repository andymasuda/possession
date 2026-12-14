// Run-level state: floors, doors, rooms, drafts, shrine, pact, essence, relics, score.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const B = PZ.BODIES;

  // opts: { nature, unlocks (null = all open), deedsDone, revenant }
  function newRun(seed, tier, opts) {
    opts = opts || {};
    const bal = PZ.balanceFor(tier || 0);
    const run = {
      seed: String(seed), tier: tier || 0, bal,
      nature: opts.nature && PZ.NATURE_BY_ID[opts.nature] ? opts.nature : 'drifter',
      unlocks: opts.unlocks || null,
      rng: new PZ.RNG(PZ.hashString(seed + '|run')),
      perks: [], curses: [], relics: [], mods: null,
      essence: 0, floor: 1, nextType: 'combat', lastType: null,
      chain: [], seen: {}, carry: null, eternalUsed: false,
      shrineOffered: {}, // act -> the floor whose doors first offered a shrine
      stats: { kills: 0, possessions: 0, ejections: 0, essence: 0, damageTaken: 0, floorsCleared: 0, time: 0 },
      outcome: null, deathCause: null, deathFloor: 0,
      startBodies: [],
    };
    recomputeMods(run);
    const pool = PZ.ROSTER.filter((b) => B[b].act === 1);
    run.rng.shuffle(pool);
    run.startBodies = pool.slice(0, bal.startHusks);
    for (const b of run.startBodies) run.seen[b] = true;
    const nat = PZ.NATURE_BY_ID[run.nature];
    if (nat.start) nat.start(run);
    PZ.Meta.init(run, opts.deedsDone);
    // revenant: a copy of the save's record; spawned/slain/gifted track it through this run
    run.revenant = opts.revenant ? Object.assign({}, opts.revenant, { pending: true, slain: false, gift: null }) : null;
    return run;
  }

  // Menus draw from their own per-floor streams, so which buttons you press never shifts later rolls
  // and a shared seed offers the same doors, drafts and shrines to everyone.
  function stream(run, label) {
    return new PZ.RNG(PZ.hashString(run.seed + '|' + label + '|' + run.floor));
  }

  function recomputeMods(run) {
    run.mods = PZ.buildMods(run.perks, run.relics, run.curses, run.nature);
  }

  // acts are bal.actLen floors long, the last one a boss (read from the base: no Grave tier changes it)
  function actOf(floor) { return Math.min(3, Math.ceil(floor / PZ.BALANCE_BASE.actLen)); }
  function isBossFloor(floor) { return floor % PZ.BALANCE_BASE.actLen === 0; }

  function beginFloor(run) {
    const type = isBossFloor(run.floor) ? 'boss' : run.nextType;
    run.currentType = type;
    return PZ.Game.createFloor(run, type, run.carry);
  }

  // Called when a floor ends (exit or death). Returns reward kind.
  function endFloor(run, s) {
    const st = s.stats;
    run.stats.kills += st.kills;
    run.stats.possessions += st.possessions;
    run.stats.ejections += st.ejections;
    run.stats.damageTaken += st.damageTaken;
    run.stats.time += s.t;
    if (s.outcome === 'dead') {
      run.outcome = 'dead';
      run.deathCause = s.deathCause;
      run.deathFloor = run.floor;
      return 'dead';
    }
    run.essence += st.essence;
    run.stats.essence += st.essence;
    run.stats.floorsCleared++;
    run.lastClean = s.cleanBonus || 0;
    const p = s.player;
    if (p.alive && p.body !== 'spirit') {
      run.carry = { body: p.body, hp: p.hp, maxHp: p.maxHp, elite: p.elite, warded: p.warded, noRot: !!p.noRot, hostFloors: s.hostFloors + 1, prevBody: s.prevBody };
      if (run.mods.bulwark) { run.carry.maxHp += 1; run.carry.hp = Math.min(run.carry.maxHp, run.carry.hp + 1); }
    } else {
      run.carry = { body: 'spirit', prevBody: s.prevBody };
    }
    const type = run.currentType;
    run.lastType = type;
    if (type === 'boss') {
      if (run.carry.body !== 'spirit') run.carry.hp = run.carry.maxHp;
      if (run.floor >= run.bal.floors) { run.outcome = 'victory'; return 'victory'; }
      return 'relic';
    }
    if (type === 'ossuary') return 'ossuary';
    return type === 'elite' ? 'draft-rare' : 'draft';
  }

  function ownedSet(run) {
    const o = {};
    for (const id of run.perks.concat(run.relics, run.curses)) o[id] = true;
    return o;
  }

  // Bodies the run has recently lived in (form perks for their shapes are favoured)
  function recentBodies(run) {
    const out = {};
    if (run.carry && run.carry.body && run.carry.body !== 'spirit') out[run.carry.body] = true;
    let n = 0;
    for (let i = run.chain.length - 1; i >= 0 && n < 3; i--) if (B[run.chain[i]]) { out[run.chain[i]] = true; n++; }
    return out;
  }

  // Draft weighting: rarity × synergy. Archetypes you've started on come up more often
  // (until their resonance is awake), and forms that fit bodies you're using come up more.
  function synergyWeight(run, q) {
    const tags = run.mods.tags;
    let w = 1;
    const have = tags[q.tag] || 0;
    if (PZ.RESONANCE[q.tag]) w *= have >= PZ.RES_AT ? 1.25 : 1 + run.bal.draftTagWeight * have;
    if (q.kind) {
      const fits = PZ.formBodies(q.kind);
      const rec = recentBodies(run);
      if (fits.some((b) => rec[b])) w *= 2;
    }
    // parry perks come up once you have been parrying this run, and rarely if you haven't
    if (q.parry) w *= run.parry && run.parry.ok > 0 ? 0.7 : 0.35;
    return w;
  }

  // An elite floor's draft is a normal one whose first eliteRareSlots cards are sure to be rare.
  function makeDraft(run, kind) {
    const owned = ownedSet(run);
    const pool = kind === 'relic' ? PZ.RELICS.filter((p) => !owned[p.id] && PZ.Meta.isOpen(run, p.id)) : PZ.PERKS.filter((p) => !owned[p.id]);
    const n = kind === 'relic' ? 3 : run.bal.draftSize;
    const sure = kind === 'draft-rare' ? Math.min(n, run.bal.eliteRareSlots) : 0;
    const out = [];
    const avail = pool.slice();
    const tagN = {};
    const rng = stream(run, 'draft|' + kind);
    while (out.length < n && avail.length) {
      const rareOnly = out.length < sure && avail.some((q) => q.rarity === 'rare');
      const p = rng.weighted(avail, (q) => {
        if (kind === 'relic') return 1;
        if (rareOnly && q.rarity !== 'rare') return 0;
        if ((tagN[q.tag] || 0) >= 2) return 0.0001; // keep drafts varied
        return (q.rarity === 'rare' && !rareOnly ? run.bal.draftRareWeight : 70) * synergyWeight(run, q);
      });
      out.push(p.id);
      tagN[p.tag] = (tagN[p.tag] || 0) + 1;
      avail.splice(avail.indexOf(p), 1);
    }
    // a slain revenant leaves one of its perks in your next draft
    const rv = run.revenant;
    if (rv && rv.slain && !rv.gift && kind !== 'relic' && out.length) {
      const gift = rv.perks.find((id) => PZ.PERK_BY_ID[id] && PZ.PERK_BY_ID[id].rarity !== 'relic' && PZ.PERK_BY_ID[id].rarity !== 'curse' && !owned[id] && out.indexOf(id) < 0);
      rv.gift = gift || 'none';
      if (gift) out[out.length - 1] = gift;
    }
    return out;
  }

  // What taking perk `id` would do to resonance: { tag, have, need, completes }
  function resonanceInfo(run, id) {
    const p = PZ.PERK_BY_ID[id];
    if (!p || !PZ.RESONANCE[p.tag]) return null;
    const have = run.mods.tags[p.tag] || 0;
    return { tag: p.tag, have, need: PZ.RES_AT, completes: have + 1 === PZ.RES_AT, awake: have >= PZ.RES_AT };
  }

  function takePerk(run, id) {
    const p = PZ.PERK_BY_ID[id];
    const before = Object.assign({}, run.mods.resonant);
    if (p.rarity === 'relic') run.relics.push(id);
    else if (p.rarity === 'curse') run.curses.push(id);
    else run.perks.push(id);
    recomputeMods(run);
    for (const t in run.mods.resonant) if (!before[t]) run.pendingResonance = t; // UI announces it
  }

  function makeDoors(run) {
    const next = run.floor + 1;
    if (isBossFloor(next)) return ['boss'];
    const n = run.bal.doors + run.mods.doorsAdd;
    const w = Object.assign({}, run.bal.roomWeights);
    // no back-to-back rest rooms
    if (run.lastType === 'shrine' || run.lastType === 'pact') { w.shrine = 0; w.pact = 0; }
    // every act offers a shrine at least once: if none has come up by the doors before its boss, one does
    // now (even straight after a rest room). `< next` keeps a second call for the same floor identical.
    const act = actOf(next);
    const seen = run.shrineOffered || (run.shrineOffered = {});
    const owe = isBossFloor(next + 1) && !(seen[act] < next);
    if (owe) w.shrine = 0;
    const types = Object.keys(w);
    const out = [];
    const rng = stream(run, 'doors');
    while (out.length < n - (owe ? 1 : 0)) {
      const left = types.filter((t) => out.indexOf(t) < 0 && w[t] > 0);
      if (!left.length) break;
      out.push(rng.weighted(left, (t) => w[t]));
    }
    if (owe) out.splice(rng.int(0, out.length), 0, 'shrine');
    if (out.indexOf('shrine') >= 0 && !(seen[act] < next)) seen[act] = next;
    return out;
  }

  function chooseDoor(run, type) {
    run.floor++;
    run.nextType = type;
  }

  // Rest rooms (no combat)
  function makeShrine(run, rolls) {
    const owned = ownedSet(run);
    const pool = PZ.PERKS.filter((p) => !owned[p.id]);
    const stock = [];
    const rng = stream(run, 'shrine|' + (rolls || 0));
    while (stock.length < 2 && pool.length) {
      const p = rng.weighted(pool, (q) => synergyWeight(run, q) * (q.rarity === 'rare' ? run.bal.shrineRareWeight : 1));
      stock.push(p.id); pool.splice(pool.indexOf(p), 1);
    }
    return { stock, bought: {}, rolls: rolls || 0 };
  }
  // Shrine prices rise by act; each reroll at the same shrine costs one more step than the last (Second Look: the
  // first secondLookRerolls are free, and the paid ones start from the first step)
  // id: for a perk, rares cost more than commons
  function shrinePrice(run, key, shrine, id) {
    let v = run.bal[key] * run.bal.shrineActMul[actOf(run.floor)];
    if (key === 'shrinePerk' && id && PZ.PERK_BY_ID[id].rarity === 'rare') v *= run.bal.shrineRareMul;
    const base = Math.round(v);
    if (key !== 'shrineReroll' || !shrine) return base;
    const free = run.mods.secondLook ? run.bal.secondLookRerolls : 0, rolls = shrine.rolls || 0;
    return rolls < free ? 0 : base * (1 + rolls - free);
  }
  function shrineReroll(run, shrine) {
    const cost = shrinePrice(run, 'shrineReroll', shrine);
    if (run.essence < cost) return false;
    run.essence -= cost;
    const fresh = makeShrine(run, shrine.rolls + 1);
    shrine.stock = fresh.stock; shrine.bought = {}; shrine.rolls = fresh.rolls;
    return true;
  }
  function shrineBuy(run, shrine, id) {
    const cost = shrinePrice(run, 'shrinePerk', shrine, id);
    if (run.essence < cost || shrine.bought[id]) return false;
    run.essence -= cost;
    shrine.bought[id] = true;
    takePerk(run, id);
    return true;
  }
  function shrineMend(run) {
    const c = run.carry;
    const cost = shrinePrice(run, 'shrineMend');
    if (!c || c.body === 'spirit' || c.hp >= c.maxHp || run.essence < cost) return false;
    run.essence -= cost;
    c.hp = Math.min(c.maxHp, c.hp + 2);
    return true;
  }
  function shrinePurge(run, id) {
    const cost = shrinePrice(run, 'shrinePurge');
    if (run.essence < cost || run.curses.indexOf(id) < 0) return false;
    run.essence -= cost;
    run.curses.splice(run.curses.indexOf(id), 1);
    recomputeMods(run);
    return true;
  }
  // Ossuary reward: one free choice
  function canOssuaryMend(run) {
    const c = run.carry;
    return !!(c && c.body !== 'spirit' && c.hp < c.maxHp);
  }
  // the ossuary's essence keeps pace with what essence buys: it scales by act like shrine prices (3 / 5 / 6)
  function ossuaryEssence(run) { return Math.round(run.bal.ossuaryEssence * run.bal.shrineActMul[actOf(run.floor)]); }
  function ossuaryClaim(run, choice) {
    if (choice === 'mend' && canOssuaryMend(run)) { run.carry.hp = Math.min(run.carry.maxHp, run.carry.hp + run.bal.ossuaryMend); return true; }
    if (choice === 'essence') { run.essence += ossuaryEssence(run); return true; }
    return false;
  }
  // A pact: a few bargains, each a curse for a gift. The rares are drawn to fit your build, and one
  // bargain offers a relic instead (when one is left to offer). Refusing pays a little essence.
  function makePact(run) {
    const owned = ownedSet(run);
    const curses = PZ.CURSES.filter((c) => !owned[c.id]);
    const perks = PZ.PERKS.filter((p) => !owned[p.id] && p.rarity === 'rare');
    const relics = PZ.RELICS.filter((p) => !owned[p.id] && PZ.Meta.isOpen(run, p.id));
    const rng = stream(run, 'pact');
    rng.shuffle(curses);
    const gifts = [];
    if (relics.length) gifts.push(rng.pick(relics).id);
    while (gifts.length < run.bal.pactOffers && perks.length) {
      const p = rng.weighted(perks, (q) => synergyWeight(run, q));
      gifts.push(p.id); perks.splice(perks.indexOf(p), 1);
    }
    const out = [];
    for (let i = 0; i < gifts.length && i < curses.length; i++) out.push({ curse: curses[i].id, perk: gifts[gifts.length - 1 - i] });
    return out;
  }
  function refusePact(run) { run.essence += run.bal.pactRefuseEssence; }
  function takePact(run, offer) {
    takePerk(run, offer.curse);
    takePerk(run, offer.perk);
  }
  function finishRestRoom(run) {
    run.lastType = run.nextType;
  }

  function score(run) {
    const floors = run.outcome === 'victory' ? run.bal.floors : Math.max(0, run.floor - 1);
    return Math.round((floors * 100 + run.stats.kills * 5 + run.stats.essence * 3 + (run.outcome === 'victory' ? 1000 : 0)) * (1 + run.tier * 0.15));
  }

  PZ.Run = {
    newRun, recomputeMods, beginFloor, endFloor, makeDraft, takePerk, makeDoors, chooseDoor,
    makeShrine, shrineReroll, shrineBuy, shrineMend, shrinePurge, shrinePrice, makePact, takePact, refusePact, finishRestRoom,
    canOssuaryMend, ossuaryClaim, ossuaryEssence,
    score, actOf, isBossFloor, resonanceInfo, synergyWeight,
  };
})();
