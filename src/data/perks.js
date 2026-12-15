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
    { id: 'swift', name: 'Swift Possession', tag: 'hopper', rarity: 'rare', desc: 'Possession is instant and grants 1 s of grace.', apply: (m) => { m.swiftPossess = true; } },
    { id: 'hunger', name: 'Hunger', tag: 'hopper', rarity: 'common', desc: 'Husks always wake at full HP.', apply: (m) => { m.hunger = true; } },
    { id: 'lingering', name: 'Lingering', tag: 'hopper', rarity: 'common', levels: [
      { v: 2, desc: 'Husks last 2 s longer.' },
      { v: 3, desc: 'Husks last 3 s longer.' },
    ], apply: (m, v) => { m.huskTimeAdd += v; } },
    { id: 'fresh', name: 'Fresh Start', tag: 'hopper', rarity: 'common', desc: 'Rot pauses for 6 s after each possession.', apply: (m) => { m.freshStart = true; } },
    { id: 'entrance', name: 'Grand Entrance', tag: 'hopper', rarity: 'common', levels: [
      { v: 1, desc: 'Possessing a husk sends out a shockwave: 1 damage, heavy knockback.' },
      { v: 2, desc: 'Possessing a husk sends out a shockwave: 2 damage, heavy knockback.' },
      { v: 3, desc: 'Possessing a husk sends out a shockwave: 3 damage, heavy knockback.' },
    ], apply: (m, v) => { m.entrance = v; } },
    { id: 'freshblood', name: 'Fresh Blood', tag: 'hopper', rarity: 'rare', desc: 'For 4 s after possessing, your host deals +1 damage.', apply: (m) => { m.freshBlood = true; } },
    { id: 'restless', name: 'Restless', tag: 'hopper', rarity: 'common', desc: 'Swap cooldown is halved.', apply: (m) => { m.swapCdMul *= 0.5; } },
    { id: 'leap', name: 'Soul Leap', tag: 'hopper', rarity: 'rare', desc: 'Your host can swap into a husk from far away: the one nearest your aim.', apply: (m) => { m.soulLeap = true; } },
    { id: 'carrion', name: 'Carrion', tag: 'hopper', rarity: 'common', desc: 'While your swap recharges, E on a husk eats it: your host heals 1, and the recharge is 3 s shorter.', apply: (m) => { m.carrion = true; } },
    { id: 'masque', name: 'Masquerade', tag: 'hopper', rarity: 'common', levels: [
      { v: 2, desc: 'For 2 s after you possess a husk, enemies of its kind take you for one of their own and fight at your side.' },
      { v: 3, desc: 'For 3 s after you possess a husk, enemies of its kind take you for one of their own and fight at your side.' },
      { v: 4, desc: 'For 4 s after you possess a husk, enemies of its kind take you for one of their own and fight at your side.' },
    ], apply: (m, v) => { m.masque = v; } },
    // ---- Anchor: keep one body ----
    { id: 'embalm', name: 'Embalm', tag: 'anchor', rarity: 'common', desc: 'Rot works half as fast.', apply: (m) => { m.rotMul *= 0.5; } },
    { id: 'grudge', name: 'Grudge', tag: 'anchor', rarity: 'rare', desc: 'Your host deals +1 damage for each floor you have kept it (max +2).', apply: (m) => { m.grudge = true; } },
    { id: 'bulwark', name: 'Bulwark', tag: 'anchor', rarity: 'common', levels: [
      { v: 1, desc: 'Clearing a floor grants your host +1 max HP and heals 1.' },
      { v: 3, desc: 'Clearing a floor grants your host +1 max HP and heals 3.' },
    ], apply: (m, v) => { m.bulwark = v; } },
    { id: 'secondskin', name: 'Second Skin', tag: 'anchor', rarity: 'rare', desc: 'Once per floor, a lethal hit leaves your host at 1 HP.', apply: (m) => { m.secondSkin = true; } },
    { id: 'ossify', name: 'Ossify', tag: 'anchor', rarity: 'common', desc: 'While at full HP, your host deals +1 damage.', apply: (m) => { m.ossify = true; } },
    { id: 'retaliate', name: 'Retaliate', tag: 'anchor', rarity: 'rare', desc: 'When your host is hurt, its next attack deals +2 damage.', apply: (m) => { m.retaliate = true; } },
    { id: 'standfast', name: 'Stand Fast', tag: 'anchor', parry: true, rarity: 'common', desc: 'When your host parries, its rot starts over.', apply: (m) => { m.standFast = true; } },
    // ---- Puppeteer: enemies kill each other ----
    { id: 'discord', name: 'Discord', tag: 'puppeteer', rarity: 'common', desc: 'Enemies deal double damage to each other.', apply: (m) => { m.discord = true; } },
    { id: 'haunt', name: 'Haunt', tag: 'puppeteer', rarity: 'common', levels: [
      { v: 2, desc: 'Hosts you leave or lose explode, dealing 2 damage.' },
      { v: 3, desc: 'Hosts you leave or lose explode, dealing 3 damage.' },
    ], apply: (m, v) => { m.haunt = v; } },
    { id: 'lure', name: 'Lure', tag: 'puppeteer', rarity: 'rare', desc: 'Enemies near your spirit attack whatever is closest to them.', apply: (m) => { m.lure = true; } },
    { id: 'chain', name: 'Chain Husk', tag: 'puppeteer', rarity: 'rare', desc: 'Possessing kills the nearest 1-HP enemy within reach.', apply: (m) => { m.chainHusk = true; } },
    { id: 'provoke', name: 'Provoke', tag: 'puppeteer', rarity: 'common', levels: [
      { v: 3, desc: 'Enemies you hit turn on the nearest other enemy for 3 s.' },
      { v: 7, desc: 'Enemies you hit turn on the nearest other enemy for 7 s.' },
    ], apply: (m, v) => { m.provoke = v; } },
    { id: 'misdirect', name: 'Misdirect', tag: 'puppeteer', parry: true, rarity: 'common', desc: 'Enemies you parry attack other enemies for 6 s, with +1 damage.', apply: (m) => { m.misdirect = true; } },
    { id: 'ventriloquy', name: 'Ventriloquy', tag: 'puppeteer', rarity: 'rare', desc: 'Enemies killed by other enemies give +1 essence, and their husks last twice as long.', apply: (m) => { m.ventriloquy = true; } },
    // ---- Wraith: thrive as a bare spirit ----
    { id: 'wraith', name: 'Wraith Touch', tag: 'wraith', rarity: 'rare', desc: 'Your spirit kills 1-HP enemies on touch (2-HP with Poltergeist).', apply: (m) => { m.wraithTouch = true; } },
    { id: 'ecto', name: 'Ectoplasm', tag: 'wraith', rarity: 'common', levels: [
      { v: 1.25, desc: 'Your spirit moves 25% faster.' },
      { v: 1.4, desc: 'Your spirit moves 40% faster.' },
    ], apply: (m, v) => { m.spiritSpeedMul *= v; } },
    { id: 'afterimage', name: 'Afterimage', tag: 'wraith', rarity: 'common', levels: [
      { v: 2, desc: 'Ejection grace lasts 2 s.' },
      { v: 2.5, desc: 'Ejection grace lasts 2.5 s.' },
    ], apply: (m, v) => { m.ejectInvuln = Math.max(m.ejectInvuln || 0, v); } },
    { id: 'ward', name: 'Ward', tag: 'wraith', rarity: 'rare', desc: 'The first hit on your spirit this run is blocked.', apply: (m) => { m.ward = true; } },
    { id: 'calm', name: 'Calm Dead', tag: 'wraith', rarity: 'rare', desc: 'Against your spirit, enemy wind-ups are 40% longer.', apply: (m) => { m.calmDead = true; } },
    { id: 'spite', name: 'En Garde', tag: 'wraith', parry: true, rarity: 'common', desc: 'After you parry, your next strike deals +2 damage.', apply: (m) => { m.spite = true; } },
    { id: 'clock', name: 'Stopped Clock', tag: 'wraith', rarity: 'common', parry: true, desc: 'Your parries stay open twice as long.', apply: (m) => { m.parryWindowMul *= 2; } },
    { id: 'pain', name: 'Phantom Pain', tag: 'wraith', rarity: 'common', desc: 'Enemies your spirit passes through are marked: your next hit on each deals +2 damage.', apply: (m) => { m.phantomPain = true; } },
    // ---- Carnage: kills that cause kills ----
    { id: 'reach', name: 'Long Reach', tag: 'carnage', rarity: 'common', levels: [
      { v: 1.2, desc: 'Host attacks reach 20% further.' },
      { v: 1.3, desc: 'Host attacks reach 30% further.' },
      { v: 1.4, desc: 'Host attacks reach 40% further.' },
    ], apply: (m, v) => { m.rangeMul *= v; } },
    { id: 'quick', name: 'Quickening', tag: 'carnage', rarity: 'common', levels: [
      { v: 0.6, desc: 'Host attacks recover 40% faster.' },
      { v: 0.4, desc: 'Host attacks recover 60% faster.' },
      { v: 0.25, desc: 'Host attacks recover 75% faster.' },
    ], apply: (m, v) => { m.cdMul *= v; } },
    { id: 'vamp', name: 'Gorge', tag: 'carnage', rarity: 'rare', desc: 'Every third kill heals your host 1.', apply: (m) => { m.gorge = true; } },
    { id: 'bloom', name: 'Corpse Bloom', tag: 'carnage', rarity: 'rare', desc: 'Enemies you kill burst, dealing 1 damage around them.', apply: (m) => { m.corpseBloom = true; } },
    { id: 'lightstep', name: 'Light Step', tag: 'carnage', rarity: 'common', levels: [
      { v: 1.15, desc: 'Hosts move 15% faster.' },
      { v: 1.22, desc: 'Hosts move 22% faster.' },
      { v: 1.3, desc: 'Hosts move 30% faster.' },
    ], apply: (m, v) => { m.hostSpeedMul *= v; } },
    { id: 'concussion', name: 'Concussion', tag: 'carnage', rarity: 'common', levels: [
      { v: 1, desc: 'Every stun you cause lasts 1 s longer.' },
      { v: 1.5, desc: 'Every stun you cause lasts 1.5 s longer.' },
      { v: 2, desc: 'Every stun you cause lasts 2 s longer.' },
    ], apply: (m, v) => { m.concussion = v; } },
    { id: 'executioner', name: 'Executioner', tag: 'carnage', rarity: 'common', levels: [
      { v: 1, desc: 'Your hits deal +1 damage to enemies below half HP.' },
      { v: 2, desc: 'Your hits deal +2 damage to enemies below half HP.' },
    ], apply: (m, v) => { m.executioner = v; } },
    { id: 'pyre', name: 'Pyre', tag: 'carnage', rarity: 'common', levels: [
      { v: 1, desc: 'A husk that fades unworn bursts, dealing 1 damage around it.' },
      { v: 2, desc: 'A husk that fades unworn bursts, dealing 2 damage around it.' },
    ], apply: (m, v) => { m.pyre = v; } },
    { id: 'throes', name: 'Death Throes', tag: 'carnage', rarity: 'rare', desc: 'When your host dies, it makes one last attack toward your aim, at full damage.', apply: (m) => { m.deathThroes = true; } },
    { id: 'overkill', name: 'Overkill', tag: 'carnage', rarity: 'rare', desc: 'Excess damage from your killing blows leaps to the nearest enemy.', apply: (m) => { m.overkill = true; } },
    // ---- Forms: reshape one attack shape ----
    { id: 'cleave', name: 'Cleave', tag: 'form', kind: 'arc', rarity: 'common', levels: [
      { v: 1.4, desc: 'Arc attacks sweep 40% wider.' },
      { v: 2, desc: 'Arc attacks sweep 100% wider.' },
    ], apply: (m, v) => { m.cleave = v; } },
    { id: 'riposte', name: 'Riposte', tag: 'form', kind: 'arc', rarity: 'rare', desc: 'Arc attacks catch enemy bolts and send them back.', apply: (m) => { m.riposte = true; } },
    { id: 'gore', name: 'Gore', tag: 'form', kind: 'dash', rarity: 'common', desc: 'Dashes deal +1 damage and fling enemies aside.', apply: (m) => { m.gore = true; } },
    { id: 'juggernaut', name: 'Juggernaut', tag: 'form', kind: 'dash', rarity: 'common', desc: 'Through a dash and its recovery, every blow, bolt and blast that hits your host is parried.', apply: (m) => { m.juggernaut = true; } },
    { id: 'skewer', name: 'Skewer', tag: 'form', kind: 'dash', rarity: 'rare', desc: 'Your dashes pierce every enemy and travel 30% further.', apply: (m) => { m.skewer = true; } },
    { id: 'volley', name: 'Volley', tag: 'form', kind: 'shot', rarity: 'rare', desc: 'Your shots fire 2 extra bolts in a fan. Bolts you parry or riposte split into 3.', apply: (m) => { m.volley = true; } },
    { id: 'ricochet', name: 'Ricochet', tag: 'form', kind: 'shot', rarity: 'common', levels: [
      { v: 2, desc: 'Your bolts fly 20% further and bounce off walls twice: shots, parried bolts, shrapnel, echoes.' },
      { v: 3, desc: 'Your bolts fly 40% further and bounce off walls 3 times: shots, parried bolts, shrapnel, echoes.' },
      { v: 4, desc: 'Your bolts fly 60% further and bounce off walls 4 times: shots, parried bolts, shrapnel, echoes.' },
    ], apply: (m, v) => { m.ricochet = v; m.boltRange = 1 + 0.2 * (v - 1); } },
    { id: 'payload', name: 'Payload', tag: 'form', kind: 'blast', rarity: 'common', levels: [
      { v: 1.3, desc: 'Your Bomber host explodes 30% wider, and the ejection grace after is 1 s.' },
      { v: 1.7, desc: 'Your Bomber host explodes 70% wider, and the ejection grace after is 1 s.' },
    ], apply: (m, v) => { m.payload = v; } },
    { id: 'shrapnel', name: 'Shrapnel', tag: 'form', kind: 'blast', rarity: 'common', desc: 'Explosions and shockwaves you cause (a Bomber host, Haunt, Grand Entrance) fling 6 bolts.', apply: (m) => { m.shrapnel = true; } },
    { id: 'mercies', name: 'Small Mercies', tag: 'form', kind: 'small', rarity: 'common', desc: 'Hosts born with 2 HP or less deal +1 damage.', apply: (m) => { m.mercies = true; } },
    // ---- Economy / route ----
    { id: 'robber', name: 'Grave Robber', tag: 'economy', rarity: 'common', levels: [
      { v: 1, desc: '+1 essence for each elite you kill and each floor you clear clean.' },
      { v: 3, desc: '+3 essence for each elite you kill and each floor you clear clean.' },
    ], apply: (m, v) => { m.robber = v; } },
    { id: 'carto', name: 'Cartographer', tag: 'economy', rarity: 'common', desc: 'See 3 doors instead of 2.', apply: (m) => { m.doorsAdd += 1; } },
    { id: 'headhunter', name: 'Headhunter', tag: 'economy', rarity: 'common', desc: 'Kill the Keyholder early: +1 essence for each enemy still standing (up to 5).', apply: (m) => { m.headhunter = true; } },
    { id: 'secondlook', name: 'Second Look', tag: 'economy', rarity: 'common', desc: 'The first 2 rerolls at each shrine are free.', apply: (m) => { m.secondLook = true; } },
    { id: 'tithe', name: 'Tithe', tag: 'economy', rarity: 'common', desc: 'Multi-kills give +1 essence for every kill after the first.', apply: (m) => { m.tithe = true; } },
  ];

  const RELICS = [
    { id: 'legion', name: 'Legion', tag: 'relic', rarity: 'relic', desc: 'Q (or middle-click) uses your previous host\'s attack.', apply: (m) => { m.legion = true; } },
    { id: 'mirror', name: 'Mirror', tag: 'relic', rarity: 'relic', desc: 'Husks fade, but never disappear.', apply: (m) => { m.mirror = true; } },
    { id: 'knell', name: 'Death Knell', tag: 'relic', rarity: 'relic', desc: 'Every third kill in a quick chain (each within 3 s) stuns nearby enemies for 1.5 s and marks them: your next hit on each deals +2 damage.', apply: (m) => { m.knell = true; } },
    { id: 'thorns', name: 'Crown of Thorns', tag: 'relic', rarity: 'relic', desc: 'When your host is hurt, nearby enemies take 2 damage and are thrown back.', apply: (m) => { m.thorns = true; } },
    { id: 'heart', name: 'Ossuary Heart', tag: 'relic', rarity: 'relic', desc: 'Every host gains +1 max HP.', apply: (m) => { m.maxHpAdd += 1; } },
    { id: 'eternal', name: 'Eternal Flame', tag: 'relic', rarity: 'relic', desc: 'Once per run, survive a killing blow as a spirit.', apply: (m) => { m.eternal = true; } },
    { id: 'echo', name: 'Echo', tag: 'relic', rarity: 'relic', desc: 'Every attack you make repeats as a ghost 0.3 s later, dealing 1 damage.', apply: (m) => { m.echo = true; } },
    { id: 'lantern', name: 'Grave Lantern', tag: 'relic', rarity: 'relic', desc: 'Husks near you never fade.', apply: (m) => { m.lantern = true; } },
    { id: 'momentum', name: 'Momentum', tag: 'relic', rarity: 'relic', desc: 'Attacks begun at full speed deal +1 damage.', apply: (m) => { m.momentum = true; } },
    { id: 'pallbearer', name: 'Pallbearer', tag: 'relic', rarity: 'relic', desc: 'The host you swap out of stands up and fights at your side for 5 s, then crumbles.', apply: (m) => { m.pallbearer = true; } },
    { id: 'millstone', name: 'Millstone', tag: 'relic', rarity: 'relic', desc: 'Your host\'s attacks deal double damage, bonuses included, but recover half as fast.', apply: (m) => { m.dmgMul *= 2; m.cdMul *= 2; } },
    { id: 'quicksilver', name: 'Quicksilver', tag: 'relic', rarity: 'relic', desc: 'Your host\'s attacks recover twice as fast.', apply: (m) => { m.cdMul *= 0.5; } },
    { id: 'tongue', name: 'Black Tongue', tag: 'relic', rarity: 'relic', desc: 'Your bolts deal +1 damage, reflected bolts included.', apply: (m) => { m.blackTongue = true; } },
  ];

  const CURSES = [
    { id: 'brittle', name: 'Brittle', tag: 'curse', rarity: 'curse', desc: 'Your spirit moves 15% slower.', apply: (m) => { m.spiritSpeedMul *= 0.85; } },
    { id: 'hungryrot', name: 'Hungry Rot', tag: 'curse', rarity: 'curse', desc: 'Rot works 25% faster.', apply: (m) => { m.rotMul *= 1.25; } },
    { id: 'marked', name: 'Marked', tag: 'curse', rarity: 'curse', desc: '+1 elite on every floor.', apply: (m) => { m.extraElites += 1; } },
    { id: 'thinveil', name: 'Thin Veil', tag: 'curse', rarity: 'curse', desc: 'Husks fade 0.5 s sooner.', apply: (m) => { m.huskTimeAdd -= 0.5; } },
    { id: 'heavy', name: 'Heavy', tag: 'curse', rarity: 'curse', desc: 'Hosts move 10% slower.', apply: (m) => { m.hostSpeedMul *= 0.9; } },
    { id: 'hollowbones', name: 'Hollow Bones', tag: 'curse', rarity: 'curse', desc: 'Hosts born with 3 HP or more have 1 less max HP.', apply: (m) => { m.hollowBones = true; } },
    { id: 'leaden', name: 'Leaden Hand', tag: 'curse', rarity: 'curse', desc: 'Parry cooldown is doubled (a successful parry still resets it).', apply: (m) => { m.parryCdMul *= 2; } },
    { id: 'baresoul', name: 'Bare Soul', tag: 'curse', rarity: 'curse', desc: 'Ejection grace is 30% shorter.', apply: (m) => { m.ejectGraceMul *= 0.7; } },
  ];

  // Three perks of one archetype awaken its resonance (applied after everything else).
  const RES_AT = 3;
  const RESONANCE = {
    hopper: { name: 'Transmigration', desc: 'Swap cooldown is 2 s.', apply: (m) => { m.swapCdFlat = 2; } },
    anchor: { name: 'Bedrock', desc: 'Rot no longer touches your host.', apply: (m) => { m.rotMul = 0; } },
    puppeteer: { name: 'Marionette', desc: 'Enemies killed by other enemies burst, dealing 1 damage around them.', apply: (m) => { m.marionette = true; } },
    wraith: { name: 'Poltergeist', desc: 'Your spirit deals 1 damage to any enemy it touches.', apply: (m) => { m.poltergeist = true; } },
    carnage: { name: "Reaper's Rhythm", desc: 'Every kill instantly readies your next attack.', apply: (m) => { m.reaper = true; } },
  };

  function freshMods() {
    return {
      huskTimeAdd: 0, spiritSpeedMul: 1, rotMul: 1, ejectInvuln: 0, dreadDelayAdd: 0,
      rangeMul: 1, boltRange: 1, cdMul: 1, dmgMul: 1, doorsAdd: 0, hostSpeedMul: 1, maxHpAdd: 0, extraElites: 0, hunger: false,
      swapCdMul: 1, swapCdFlat: 0,
      noSwap: false, ownHuskAdd: 0, foreignHuskSub: 0, // natures
      masque: 0, standFast: false, misdirect: false, spite: false, payload: 0, // Masquerade, parry perks, blast form
      lantern: false, blackTongue: false, ejectGraceMul: 1, hollowBones: false, parryWindowMul: 1, parryCdMul: 1,
      swiftPossess: false, freshStart: false, entrance: 0, freshBlood: false,
      grudge: false, bulwark: 0, secondSkin: false, ossify: false, retaliate: false,
      discord: false, haunt: 0, lure: false, chainHusk: false, provoke: 0, ventriloquy: false,
      wraithTouch: false, ward: false, calmDead: false, phantomPain: false,
      momentum: false, gorge: false, corpseBloom: false, juggernaut: false, concussion: 0, executioner: 0, overkill: false,
      cleave: 0, riposte: false, gore: false, skewer: false, volley: false, ricochet: 0, shrapnel: false, mercies: false,
      robber: 0, tithe: false,
      carrion: false, pyre: 0, deathThroes: false, soulLeap: false, headhunter: false, secondLook: false, pallbearer: false,
      legion: false, mirror: false, knell: false, thorns: false, eternal: false, echo: false,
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
      if (k === kind || (kind === 'blast' && (k === 'detonate' || k === 'blast'))) out.push(b);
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
