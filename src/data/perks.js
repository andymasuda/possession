// Perks, relics, curses. Each modifies the run's `mods` object; game.js reads the flags.
// Perks marked parry: true only work if you parry (drafts don't weight them; the sim bot skips them if it doesn't parry).
// Builds come from three layers:
//   1. Archetype tags (hopper/anchor/puppeteer/wraith/carnage). Owning 3 perks of one tag
//      awakens its RESONANCE: a rule-breaking capstone.
//   2. Forms: perks that reshape one attack shape (arc/dash/shot/blast). They only matter in
//      bodies with that shape, so they change which husks you want to take.
//   3. Chain effects (Corpse Bloom, Overkill, Marionette, Shrapnel, Echo...) that trigger each
//      other: kills cause bursts, bursts cause kills.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  // tag = build archetype; kind = attack shape a form perk works with
  // Levels (commons only): `levels` holds each level's number and text, and apply gets the number of the level you
  // own. A level replaces the one before it. Ossuaries raise them (run.js); run.perkLv holds levels above the first.
  const PERKS = [
    // ---- Hopper: change bodies constantly ----
    { id: 'swift', name: 'Swift Possession', tag: 'hopper', rarity: 'rare', desc: 'Possessing a husk is instant, and you are invulnerable for 2 s after.', apply: (m) => { m.swiftPossess = true; } },
    { id: 'hunger', name: 'Hunger', tag: 'hopper', rarity: 'common', desc: 'Your hosts start at full HP, however faded the husk.', apply: (m) => { m.hunger = true; } },
    { id: 'lingering', name: 'Lingering', tag: 'hopper', rarity: 'common', levels: [
      { v: 2, desc: 'Husks last 2 s longer.' },
      { v: 4, desc: 'Husks last 4 s longer.' },
    ], apply: (m, v) => { m.huskTimeAdd += v; } },
    { id: 'fresh', name: 'Fresh Start', tag: 'hopper', rarity: 'common', desc: 'Possessing a husk pauses rot for 10 s.', apply: (m) => { m.freshStart = true; } },
    { id: 'entrance', name: 'Grand Entrance', tag: 'hopper', rarity: 'common', levels: [
      { v: 1, desc: 'Possessing a husk causes a shockwave: 1 damage and heavy knockback.' },
      { v: 2, desc: 'Possessing a husk causes a shockwave: 2 damage and heavy knockback.' },
      { v: 3, desc: 'Possessing a husk causes a shockwave: 3 damage and heavy knockback.' },
    ], apply: (m, v) => { m.entrance = v; } },
    { id: 'restless', name: 'Restless', tag: 'hopper', rarity: 'common', desc: 'Swap cooldown is 50% shorter.', apply: (m) => { m.swapCdMul *= 0.5; } },
    { id: 'leap', name: 'Soul Leap', tag: 'hopper', rarity: 'rare', desc: 'Press E to possess a husk from a distance, as a spirit or a host. It picks the one nearest your cursor.', apply: (m) => { m.soulLeap = true; } },
    { id: 'carrion', name: 'Carrion', tag: 'hopper', rarity: 'common', desc: 'While swap is on cooldown, press E on a husk to eat it: heal 1 and shorten the cooldown by 3 s.', apply: (m) => { m.carrion = true; } },
    // ---- Anchor: keep one body ----
    { id: 'embalm', name: 'Embalm', tag: 'anchor', rarity: 'common', desc: 'Rot is 50% slower.', apply: (m) => { m.rotMul *= 0.5; } },
    { id: 'grudge', name: 'Grudge', tag: 'anchor', rarity: 'rare', desc: 'Your attacks deal +1 damage for each floor you have kept this host (max +2).', apply: (m) => { m.grudge = true; } },
    { id: 'bulwark', name: 'Bulwark', tag: 'anchor', rarity: 'common', levels: [
      { v: 1, desc: 'After each floor, your host gains +1 max HP and heals 1.' },
      { v: 3, desc: 'After each floor, your host gains +1 max HP and heals 3.' },
    ], apply: (m, v) => { m.bulwark = v; } },
    { id: 'secondskin', name: 'Second Skin', tag: 'anchor', rarity: 'rare', desc: 'Once per floor, your host survives a lethal hit with 1 HP.', apply: (m) => { m.secondSkin = true; } },
    { id: 'ossify', name: 'Ossify', tag: 'anchor', rarity: 'rare', desc: 'While your host is at full HP, your attacks deal +1 damage.', apply: (m) => { m.ossify = true; } },
    { id: 'retaliate', name: 'Retaliate', tag: 'anchor', rarity: 'common', desc: 'After your host is hit, your next attack deals +2 damage.', apply: (m) => { m.retaliate = true; } },
    { id: 'standfast', name: 'Stand Fast', tag: 'anchor', parry: true, rarity: 'common', desc: 'When your host parries, it heals 1 and its rot resets.', apply: (m) => { m.standFast = true; } },
    { id: 'lightstep', name: 'Light Step', tag: 'anchor', rarity: 'common', levels: [
      { v: 1.15, desc: 'Your hosts move 15% faster.' },
      { v: 1.22, desc: 'Your hosts move 22% faster.' },
      { v: 1.3, desc: 'Your hosts move 30% faster.' },
    ], apply: (m, v) => { m.hostSpeedMul *= v; } },
    // ---- Puppeteer: enemies kill each other ----
    { id: 'discord', name: 'Discord', tag: 'puppeteer', rarity: 'common', desc: 'Enemies deal double damage to each other.', apply: (m) => { m.discord = true; } },
    { id: 'haunt', name: 'Haunt', tag: 'puppeteer', rarity: 'common', levels: [
      { v: 1, desc: 'When your host dies or you swap out of it, it explodes for 1 damage.' },
      { v: 2, desc: 'When your host dies or you swap out of it, it explodes for 2 damage.' },
    ], apply: (m, v) => { m.haunt = v; } },
    { id: 'lure', name: 'Lure', tag: 'puppeteer', rarity: 'rare', desc: 'Enemies near your spirit attack other enemies.', apply: (m) => { m.lure = true; } },
    { id: 'chain', name: 'Chain Husk', tag: 'puppeteer', rarity: 'rare', desc: 'Possessing a husk kills a nearby enemy with 3 HP or less.', apply: (m) => { m.chainHusk = true; } },
    { id: 'provoke', name: 'Provoke', tag: 'puppeteer', rarity: 'common', levels: [
      { v: 5, desc: 'Enemies hit by your attacks attack other enemies for 5 s.' },
      { v: 10, desc: 'Enemies hit by your attacks attack other enemies for 10 s.' },
    ], apply: (m, v) => { m.provoke = v; } },
    { id: 'misdirect', name: 'Misdirect', tag: 'puppeteer', parry: true, rarity: 'common', desc: 'Enemies you parry attack other enemies for 10 s instead of 3, and deal them +2 damage.', apply: (m) => { m.misdirect = true; } },
    { id: 'ventriloquy', name: 'Ventriloquy', tag: 'puppeteer', rarity: 'rare', desc: 'Enemies killed by other enemies give +1 essence, and their husks last twice as long.', apply: (m) => { m.ventriloquy = true; } },
    { id: 'masque', name: 'Masquerade', tag: 'puppeteer', rarity: 'common', levels: [
      { v: 2, desc: 'For 2 s after possessing a husk, enemies of that kind fight for you.' },
      { v: 3, desc: 'For 3 s after possessing a husk, enemies of that kind fight for you.' },
      { v: 4, desc: 'For 4 s after possessing a husk, enemies of that kind fight for you.' },
    ], apply: (m, v) => { m.masque = v; } },
    // ---- Wraith: thrive as a bare spirit ----
    { id: 'wraith', name: 'Wraith Touch', tag: 'wraith', rarity: 'rare', desc: 'Your spirit kills enemies with 1 HP by touching them (2 HP with Poltergeist).', apply: (m) => { m.wraithTouch = true; } },
    { id: 'ecto', name: 'Ectoplasm', tag: 'wraith', rarity: 'common', levels: [
      { v: 1.25, desc: 'Your spirit moves 25% faster.' },
      { v: 1.4, desc: 'Your spirit moves 40% faster.' },
    ], apply: (m, v) => { m.spiritSpeedMul *= v; } },
    { id: 'afterimage', name: 'Afterimage', tag: 'wraith', rarity: 'common', levels: [
      { v: 1.5, desc: 'When your host dies, you are invulnerable for 1.5 s (normally 0.5 s).' },
      { v: 2.5, desc: 'When your host dies, you are invulnerable for 2.5 s (normally 0.5 s).' },
    ], apply: (m, v) => { m.ejectInvuln = Math.max(m.ejectInvuln || 0, v); } },
    { id: 'calm', name: 'Calm Dead', tag: 'wraith', rarity: 'rare', desc: 'Enemies no longer attack more often while you are a spirit.', apply: (m) => { m.calmDead = true; } },
    { id: 'spite', name: 'En Garde', tag: 'wraith', parry: true, rarity: 'common', levels: [
      { v: 2, desc: 'After you parry, your next attack deals +2 damage.' },
      { v: 3, desc: 'After you parry, your next attack deals +3 damage.' },
    ], apply: (m, v) => { m.spite = v; } },
    { id: 'clock', name: 'Stopped Clock', tag: 'wraith', rarity: 'rare', parry: true, desc: 'Your parry window is twice as long.', apply: (m) => { m.parryWindowMul *= 2; } },
    { id: 'pain', name: 'Phantom Pain', tag: 'wraith', rarity: 'common', desc: 'Your next attack on an enemy your spirit has touched deals +2 damage. Bosses are immune.', apply: (m) => { m.phantomPain = true; } },
    { id: 'concussion', name: 'Concussion', tag: 'wraith', rarity: 'common', levels: [
      { v: 1, desc: 'Your stuns last 1 s longer.' },
      { v: 1.5, desc: 'Your stuns last 1.5 s longer.' },
      { v: 2, desc: 'Your stuns last 2 s longer.' },
    ], apply: (m, v) => { m.concussion = v; } },
    // ---- Carnage: kills that cause kills ----
    { id: 'reach', name: 'Long Reach', tag: 'carnage', rarity: 'common', levels: [
      { v: 1.2, desc: 'Your attacks reach 20% farther.' },
      { v: 1.3, desc: 'Your attacks reach 30% farther.' },
      { v: 1.4, desc: 'Your attacks reach 40% farther.' },
    ], apply: (m, v) => { m.rangeMul *= v; } },
    { id: 'quick', name: 'Quickening', tag: 'carnage', rarity: 'common', levels: [
      { v: 0.6, desc: 'Attack cooldown is 40% shorter.' },
      { v: 0.4, desc: 'Attack cooldown is 60% shorter.' },
      { v: 0.25, desc: 'Attack cooldown is 75% shorter.' },
    ], apply: (m, v) => { m.cdMul *= v; } },
    { id: 'vamp', name: 'Gorge', tag: 'carnage', rarity: 'rare', desc: 'Each enemy you kill heals your host 1.', apply: (m) => { m.gorge = true; } },
    { id: 'bloom', name: 'Corpse Bloom', tag: 'carnage', rarity: 'rare', desc: 'Enemies you kill explode for 1 damage.', apply: (m) => { m.corpseBloom = true; } },
    { id: 'executioner', name: 'Executioner', tag: 'carnage', rarity: 'common', levels: [
      { v: 1, desc: 'Your attacks deal +1 damage to enemies below half HP.' },
      { v: 2, desc: 'Your attacks deal +2 damage to enemies below half HP.' },
    ], apply: (m, v) => { m.executioner = v; } },
    { id: 'freshblood', name: 'Fresh Blood', tag: 'carnage', rarity: 'rare', desc: 'For 4 s after possessing a husk, your attacks deal +1 damage.', apply: (m) => { m.freshBlood = true; } },
    { id: 'momentum', name: 'Momentum', tag: 'carnage', rarity: 'common', desc: 'Attacking at full speed deals +1 damage.', apply: (m) => { m.momentum = true; } },
    { id: 'pyre', name: 'Pyre', tag: 'carnage', rarity: 'common', levels: [
      { v: 1, desc: 'Husks that fade explode for 1 damage.' },
      { v: 2, desc: 'Husks that fade explode for 2 damage.' },
    ], apply: (m, v) => { m.pyre = v; } },
    { id: 'overkill', name: 'Overkill', tag: 'carnage', rarity: 'rare', desc: 'When you kill an enemy, the nearest one takes 1 damage, plus any left over.', apply: (m) => { m.overkill = true; } },
    // ---- Forms: reshape one attack shape ----
    { id: 'cleave', name: 'Cleave', tag: 'form', kind: 'arc', rarity: 'common', levels: [
      { v: 1.4, desc: 'Arc attacks are 40% wider.' },
      { v: 2, desc: 'Arc attacks are 100% wider.' },
    ], apply: (m, v) => { m.cleave = v; } },
    { id: 'riposte', name: 'Riposte', tag: 'form', kind: 'arc', rarity: 'rare', desc: 'Arc attacks reflect enemy bolts.', apply: (m) => { m.riposte = true; } },
    { id: 'gore', name: 'Gore', tag: 'form', kind: 'dash', rarity: 'rare', desc: 'Dash attacks deal +1 damage and knock enemies farther.', apply: (m) => { m.gore = true; } },
    { id: 'juggernaut', name: 'Juggernaut', tag: 'form', kind: 'dash', rarity: 'common', desc: 'Your host parries every hit during a dash attack and its recovery.', apply: (m) => { m.juggernaut = true; } },
    { id: 'skewer', name: 'Skewer', tag: 'form', kind: 'dash', rarity: 'common', desc: 'Dash attacks pierce enemies and go 30% farther.', apply: (m) => { m.skewer = true; } },
    { id: 'volley', name: 'Volley', tag: 'form', kind: 'shot', rarity: 'rare', desc: 'Shot attacks fire 2 extra bolts. Bolts you parry or reflect split into 3.', apply: (m) => { m.volley = true; } },
    { id: 'ricochet', name: 'Ricochet', tag: 'form', kind: 'shot', rarity: 'common', levels: [
      { v: 2, desc: 'Your bolts bounce off walls 2 times and fly 20% farther.' },
      { v: 4, desc: 'Your bolts bounce off walls 4 times and fly 60% farther.' },
      { v: 6, desc: 'Your bolts bounce off walls 6 times and fly 100% farther.' },
    ], apply: (m, v) => { m.ricochet = v; m.boltRange = 1 + 0.2 * (v - 1); } },
    { id: 'tongue', name: 'Black Tongue', tag: 'form', kind: 'shot', rarity: 'rare', desc: 'Your bolts deal +1 damage. Bolts you parry or reflect also pierce.', apply: (m) => { m.blackTongue = true; } },
    { id: 'payload', name: 'Payload', tag: 'form', kind: 'blast', rarity: 'common', levels: [
      { v: 1.3, desc: 'Your explosions are 30% larger.' },
      { v: 1.7, desc: 'Your explosions are 70% larger.' },
    ], apply: (m, v) => { m.payload = v; } },
    { id: 'shrapnel', name: 'Shrapnel', tag: 'form', kind: 'blast', rarity: 'common', desc: 'Your Bombs, Haunt and Grand Entrance also fire 6 bolts.', apply: (m) => { m.shrapnel = true; } },
    { id: 'mercies', name: 'Small Mercies', tag: 'form', kind: 'small', rarity: 'common', desc: 'In bodies with 2 HP or less, your attacks deal +1 damage.', apply: (m) => { m.mercies = true; } },
    // ---- Economy / route ----
    { id: 'robber', name: 'Grave Robber', tag: 'economy', rarity: 'common', levels: [
      { v: 1, desc: '+1 essence for each elite killed and each floor left with no enemies alive.' },
      { v: 3, desc: '+3 essence for each elite killed and each floor left with no enemies alive.' },
    ], apply: (m, v) => { m.robber = v; } },
    { id: 'carto', name: 'Cartographer', tag: 'economy', rarity: 'common', desc: 'Choose from 3 doors instead of 2.', apply: (m) => { m.doorsAdd += 1; } },
    { id: 'headhunter', name: 'Headhunter', tag: 'economy', rarity: 'common', desc: 'Killing the Keyholder gives +1 essence for each enemy still alive (max 5).', apply: (m) => { m.headhunter = true; } },
    { id: 'secondlook', name: 'Second Look', tag: 'economy', rarity: 'common', desc: 'The first 2 rerolls at each shrine are free.', apply: (m) => { m.secondLook = true; } },
    { id: 'tithe', name: 'Tithe', tag: 'economy', rarity: 'common', desc: 'Each kill within 1.2 s of the last gives +1 essence.', apply: (m) => { m.tithe = true; } },
  ];

  const RELICS = [
    { id: 'legion', name: 'Legion', tag: 'relic', rarity: 'relic', desc: 'Press Q or middle-click to use your previous host\'s attack.', apply: (m) => { m.legion = true; } },
    { id: 'mirror', name: 'Mirror', tag: 'relic', rarity: 'relic', desc: 'Husks never disappear. A fully faded one starts your host at 1 HP.', apply: (m) => { m.mirror = true; } },
    { id: 'knell', name: 'Death Knell', tag: 'relic', rarity: 'relic', desc: 'Every third kill in a row (each within 3 s of the last) stuns nearby enemies for 1.5 s. Your next attack on each deals +2 damage. Bosses are immune.', apply: (m) => { m.knell = true; } },
    { id: 'thorns', name: 'Crown of Thorns', tag: 'relic', rarity: 'relic', desc: 'When your host is hit, nearby enemies take 2 damage and are knocked back.', apply: (m) => { m.thorns = true; } },
    { id: 'throes', name: 'Death Throes', tag: 'relic', rarity: 'relic', desc: 'When your host dies, it attacks once more toward your cursor.', apply: (m) => { m.deathThroes = true; } },
    { id: 'heart', name: 'Ossuary Heart', tag: 'relic', rarity: 'relic', desc: 'Your hosts have +1 max HP.', apply: (m) => { m.maxHpAdd += 1; } },
    { id: 'eternal', name: 'Eternal Flame', tag: 'relic', rarity: 'relic', desc: 'Once per run, your spirit survives a hit and is invulnerable for 2 s.', apply: (m) => { m.eternal = true; } },
    { id: 'echo', name: 'Echo', tag: 'relic', rarity: 'relic', desc: 'Your attacks repeat after 0.3 s for 2 damage.', apply: (m) => { m.echo = true; } },
    { id: 'lantern', name: 'Grave Lantern', tag: 'relic', rarity: 'relic', desc: 'Husks near you don\'t fade.', apply: (m) => { m.lantern = true; } },
    { id: 'pallbearer', name: 'Pallbearer', tag: 'relic', rarity: 'relic', desc: 'When you swap, your old host fights for you for 5 s.', apply: (m) => { m.pallbearer = true; } },
    { id: 'opengrave', name: 'Open Grave', tag: 'relic', rarity: 'relic', desc: 'When you swap, your old host stays as a husk and keeps its HP. It doesn\'t fade until your host dies.', apply: (m) => { m.openGrave = true; } },
    { id: 'deadhands', name: 'Dead Hands', tag: 'relic', rarity: 'relic', desc: 'When you attack near a husk, it also attacks toward your cursor for 1 damage.', apply: (m) => { m.deadHands = true; } },
    { id: 'millstone', name: 'Millstone', tag: 'relic', rarity: 'relic', desc: 'Your attacks deal double damage, but attack cooldown is doubled.', apply: (m) => { m.dmgMul *= 2; m.cdMul *= 2; } },
  ];

  const CURSES = [
    { id: 'brittle', name: 'Brittle', tag: 'curse', rarity: 'curse', desc: 'Your spirit moves 20% slower.', apply: (m) => { m.spiritSpeedMul *= 0.8; } },
    { id: 'hungryrot', name: 'Hungry Rot', tag: 'curse', rarity: 'curse', desc: 'Rot is 35% faster.', apply: (m) => { m.rotMul *= 1.35; } },
    { id: 'marked', name: 'Marked', tag: 'curse', rarity: 'curse', desc: '+2 elites on every floor.', apply: (m) => { m.extraElites += 2; } },
    { id: 'thinveil', name: 'Thin Veil', tag: 'curse', rarity: 'curse', desc: 'Husks last 1.25 s less.', apply: (m) => { m.huskTimeAdd -= 1.25; } },
    { id: 'heavy', name: 'Heavy', tag: 'curse', rarity: 'curse', desc: 'Your hosts move 15% slower.', apply: (m) => { m.hostSpeedMul *= 0.85; } },
    { id: 'hollowbones', name: 'Hollow Bones', tag: 'curse', rarity: 'curse', desc: 'In bodies with 3 HP or more, your host has 1 less max HP.', apply: (m) => { m.hollowBones = true; } },
    { id: 'leaden', name: 'Leaden Hand', tag: 'curse', rarity: 'curse', desc: 'Parry cooldown is doubled after a miss.', apply: (m) => { m.parryCdMul *= 2; } },
    { id: 'baresoul', name: 'Bare Soul', tag: 'curse', rarity: 'curse', desc: 'When your host dies, you are invulnerable for 40% less time.', apply: (m) => { m.ejectGraceMul *= 0.6; } },
  ];

  // Three perks of one archetype awaken its resonance (applied after everything else).
  const RES_AT = 3;
  const RESONANCE = {
    hopper: { name: 'Transmigration', desc: 'Swap cooldown is 2 s.', apply: (m) => { m.swapCdFlat = 2; } },
    anchor: { name: 'Bedrock', desc: 'Your hosts don\'t rot.', apply: (m) => { m.rotMul = 0; } },
    puppeteer: { name: 'Marionette', desc: 'Enemies killed by other enemies explode for 1 damage.', apply: (m) => { m.marionette = true; } },
    wraith: { name: 'Poltergeist', desc: 'Your spirit deals 1 damage to enemies it touches.', apply: (m) => { m.poltergeist = true; } },
    carnage: { name: "Reaper's Rhythm", desc: 'Killing an enemy resets your attack cooldown.', apply: (m) => { m.reaper = true; } },
  };

  function freshMods() {
    return {
      huskTimeAdd: 0, spiritSpeedMul: 1, rotMul: 1, ejectInvuln: 0, dreadDelayAdd: 0,
      rangeMul: 1, boltRange: 1, cdMul: 1, dmgMul: 1, doorsAdd: 0, hostSpeedMul: 1, maxHpAdd: 0, extraElites: 0, hunger: false,
      swapCdMul: 1, swapCdFlat: 0,
      noSwap: false, ownHuskAdd: 0, foreignHuskSub: 0, // natures
      masque: 0, standFast: false, misdirect: false, spite: 0, payload: 0, // Masquerade, parry perks, blast form
      lantern: false, blackTongue: false, ejectGraceMul: 1, hollowBones: false, parryWindowMul: 1, parryCdMul: 1,
      swiftPossess: false, freshStart: false, entrance: 0, freshBlood: false,
      grudge: false, bulwark: 0, secondSkin: false, ossify: false, retaliate: false,
      discord: false, haunt: 0, lure: false, chainHusk: false, provoke: 0, ventriloquy: false,
      wraithTouch: false, calmDead: false, phantomPain: false,
      momentum: false, gorge: false, corpseBloom: false, juggernaut: false, concussion: 0, executioner: 0, overkill: false,
      cleave: 0, riposte: false, gore: false, skewer: false, volley: false, ricochet: 0, shrapnel: false, mercies: false,
      robber: 0, tithe: false,
      carrion: false, pyre: 0, deathThroes: false, soulLeap: false, headhunter: false, secondLook: false, pallbearer: false,
      legion: false, mirror: false, knell: false, thorns: false, eternal: false, echo: false, openGrave: false, deadHands: false,
      marionette: false, poltergeist: false, reaper: false,
      tags: {}, resonant: {},
    };
  }

  // Build the mods object from owned perk ids (perks, relics, curses) and the run's nature (applied last).
  // levels: perk id -> level, for perks above level 1
  function buildMods(perks, relics, curses, nature, levels) {
    const m = freshMods();
    for (const id of perks.concat(relics, curses)) { const p = ALL[id]; p.apply(m, p.levels && p.levels[((levels && levels[id]) || 1) - 1].v); }
    for (const id of perks) { const t = ALL[id].tag; m.tags[t] = (m.tags[t] || 0) + 1; }
    for (const t in RESONANCE) if ((m.tags[t] || 0) >= RES_AT) { m.resonant[t] = true; RESONANCE[t].apply(m); }
    if (nature && PZ.NATURE_BY_ID && PZ.NATURE_BY_ID[nature]) PZ.NATURE_BY_ID[nature].apply(m);
    return m;
  }

  const ALL = {};
  for (const p of PERKS.concat(RELICS, CURSES)) { ALL[p.id] = p; if (p.levels) p.desc = p.levels[0].desc; }
  function perkMax(id) { return ALL[id].levels ? ALL[id].levels.length : 1; }
  function perkDesc(id, lv) { const p = ALL[id]; return p.levels ? p.levels[(lv || 1) - 1].desc : p.desc; }

  // Which bodies a form perk works with (for draft cards and weighting)
  function formBodies(kind) {
    const out = [];
    for (const b of PZ.ROSTER) {
      const d = PZ.BODIES[b];
      if (kind === 'small') { if (d.hp <= 2) out.push(b); continue; }
      const k = d.attack && d.attack.kind;
      if (k === kind || (kind === 'blast' && (k === 'detonate' || k === 'blast' || k === 'lob'))) out.push(b);
    }
    return out;
  }

  PZ.PERKS = PERKS;
  PZ.RELICS = RELICS;
  PZ.CURSES = CURSES;
  PZ.RESONANCE = RESONANCE;
  PZ.RES_AT = RES_AT;
  PZ.PERK_BY_ID = ALL;
  PZ.freshMods = freshMods;
  PZ.buildMods = buildMods;
  PZ.perkMax = perkMax;
  PZ.perkDesc = perkDesc;
  PZ.formBodies = formBodies;
  PZ.TAG_GLYPH = { hopper: '⟳', anchor: '■', puppeteer: '⚯', wraith: '◌', carnage: '✕', form: '◭', economy: '◇', relic: '✦', curse: '☍' };
  PZ.TAG_NAME = { hopper: 'Hopper', anchor: 'Anchor', puppeteer: 'Puppeteer', wraith: 'Wraith', carnage: 'Carnage', form: 'Form', economy: 'Economy', relic: 'Relic', curse: 'Curse' };
})();
