// Perks, relics, curses. Each modifies the run's `mods` object; game.js reads the flags.
// Perks marked parry: true only work if you parry; drafts favour them once you do (run.js synergyWeight).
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
  const PERKS = [
    // ---- Hopper: change bodies constantly ----
    { id: 'swift', name: 'Swift Possession', tag: 'hopper', rarity: 'rare', desc: 'Possession is instant and grants 1 s of grace.', apply: (m) => { m.swiftPossess = true; } },
    { id: 'hunger', name: 'Hunger', tag: 'hopper', rarity: 'common', desc: 'Each new host gains +1 max HP.', apply: (m) => { m.hunger += 1; } },
    { id: 'lingering', name: 'Lingering', tag: 'hopper', rarity: 'common', desc: 'Husks last 2 s longer.', apply: (m) => { m.huskTimeAdd += 2; } },
    { id: 'fresh', name: 'Fresh Start', tag: 'hopper', rarity: 'common', desc: 'Rot pauses for 6 s after each possession.', apply: (m) => { m.freshStart = true; } },
    { id: 'entrance', name: 'Grand Entrance', tag: 'hopper', rarity: 'common', desc: 'Possessing a husk sends out a shockwave: 1 damage, heavy knockback.', apply: (m) => { m.entrance = true; } },
    { id: 'freshblood', name: 'Fresh Blood', tag: 'hopper', rarity: 'rare', desc: 'For 4 s after possessing, your host deals +1 damage.', apply: (m) => { m.freshBlood = true; } },
    { id: 'restless', name: 'Restless', tag: 'hopper', rarity: 'common', desc: 'Swap cooldown is halved.', apply: (m) => { m.swapCdMul *= 0.5; } },
    { id: 'slip', name: 'Slip', tag: 'hopper', parry: true, rarity: 'common', desc: 'A parry as a bare spirit adds 1 s to every husk within reach.', apply: (m) => { m.slip = true; } },
    // ---- Anchor: keep one body ----
    { id: 'embalm', name: 'Embalm', tag: 'anchor', rarity: 'common', desc: 'Rot works half as fast.', apply: (m) => { m.rotMul *= 0.5; } },
    { id: 'grudge', name: 'Grudge', tag: 'anchor', rarity: 'rare', desc: '+1 damage per floor kept in the same host (max +2).', apply: (m) => { m.grudge = true; } },
    { id: 'bulwark', name: 'Bulwark', tag: 'anchor', rarity: 'common', desc: 'Clearing a floor grants your host +1 max HP and heals 1.', apply: (m) => { m.bulwark = true; } },
    { id: 'secondskin', name: 'Second Skin', tag: 'anchor', rarity: 'rare', desc: 'Once per floor, a lethal hit leaves your host at 1 HP.', apply: (m) => { m.secondSkin = true; } },
    { id: 'ossify', name: 'Ossify', tag: 'anchor', rarity: 'common', desc: 'While at full HP, your host deals +1 damage.', apply: (m) => { m.ossify = true; } },
    { id: 'retaliate', name: 'Retaliate', tag: 'anchor', rarity: 'rare', desc: 'When your host is hurt, its next attack deals +2 damage.', apply: (m) => { m.retaliate = true; } },
    { id: 'standfast', name: 'Stand Fast', tag: 'anchor', parry: true, rarity: 'common', desc: 'When your host parries, its rot starts over.', apply: (m) => { m.standFast = true; } },
    // ---- Puppeteer: enemies kill each other ----
    { id: 'discord', name: 'Discord', tag: 'puppeteer', rarity: 'common', desc: 'Enemies deal double damage to each other.', apply: (m) => { m.discord = true; } },
    { id: 'haunt', name: 'Haunt', tag: 'puppeteer', rarity: 'common', desc: 'Hosts you leave or lose explode for 2 damage.', apply: (m) => { m.haunt = true; } },
    { id: 'lure', name: 'Lure', tag: 'puppeteer', rarity: 'rare', desc: 'Enemies near your spirit attack whatever is closest to them.', apply: (m) => { m.lure = true; } },
    { id: 'chain', name: 'Chain Husk', tag: 'puppeteer', rarity: 'rare', desc: 'Possessing kills the nearest 1-HP enemy within reach.', apply: (m) => { m.chainHusk = true; } },
    { id: 'provoke', name: 'Provoke', tag: 'puppeteer', rarity: 'common', desc: 'Enemies you hit turn on the nearest other enemy for 3 s.', apply: (m) => { m.provoke = true; } },
    { id: 'misdirect', name: 'Misdirect', tag: 'puppeteer', parry: true, rarity: 'common', desc: 'Enemies you parry turn on their own for 6 s, and hit them for +1.', apply: (m) => { m.misdirect = true; } },
    { id: 'ventriloquy', name: 'Ventriloquy', tag: 'puppeteer', rarity: 'rare', desc: 'Enemies slain by other enemies yield +1 Essence, and their husks last twice as long.', apply: (m) => { m.ventriloquy = true; } },
    // ---- Wraith: thrive as a bare spirit ----
    { id: 'wraith', name: 'Wraith Touch', tag: 'wraith', rarity: 'rare', desc: 'Your spirit kills 1-HP enemies on touch.', apply: (m) => { m.wraithTouch = true; } },
    { id: 'ecto', name: 'Ectoplasm', tag: 'wraith', rarity: 'common', desc: 'Spirit moves 25% faster.', apply: (m) => { m.spiritSpeedMul *= 1.25; } },
    { id: 'afterimage', name: 'Afterimage', tag: 'wraith', rarity: 'common', desc: 'Ejection grace lasts 2 s.', apply: (m) => { m.ejectInvuln = Math.max(m.ejectInvuln || 0, 2); } },
    { id: 'ward', name: 'Ward', tag: 'wraith', rarity: 'rare', desc: 'The first hit on your spirit this run is blocked.', apply: (m) => { m.ward = true; } },
    { id: 'calm', name: 'Calm Dead', tag: 'wraith', rarity: 'rare', desc: 'Enemies hasten their attacks against your bare spirit a third less.', apply: (m) => { m.calmDead = true; } },
    { id: 'spite', name: 'Spite', tag: 'wraith', parry: true, rarity: 'common', desc: 'A parry as a bare spirit marks the attacker: your next hit on it deals +2.', apply: (m) => { m.spite = true; } },
    { id: 'pain', name: 'Phantom Pain', tag: 'wraith', rarity: 'common', desc: 'Enemies your spirit passes through are marked: your next hit on them deals +2.', apply: (m) => { m.phantomPain = true; } },
    // ---- Carnage: kills that cause kills ----
    { id: 'reach', name: 'Long Reach', tag: 'carnage', rarity: 'common', desc: 'Host attacks reach 20% further.', apply: (m) => { m.rangeMul *= 1.2; } },
    { id: 'quick', name: 'Quickening', tag: 'carnage', rarity: 'common', desc: 'Host attacks recover 30% faster.', apply: (m) => { m.cdMul *= 0.7; } },
    { id: 'momentum', name: 'Momentum', tag: 'carnage', rarity: 'rare', desc: 'Attacks begun at full speed deal +1 damage.', apply: (m) => { m.momentum = true; } },
    { id: 'vamp', name: 'Gorge', tag: 'carnage', rarity: 'rare', desc: 'Every 3rd kill heals your host 1.', apply: (m) => { m.gorge = true; } },
    { id: 'bloom', name: 'Corpse Bloom', tag: 'carnage', rarity: 'rare', desc: 'Enemies you kill burst, dealing 1 damage around them.', apply: (m) => { m.corpseBloom = true; } },
    { id: 'juggernaut', name: 'Juggernaut', tag: 'carnage', rarity: 'common', desc: 'Your hits knock 50% harder, and any enemy you slam into a wall takes +1.', apply: (m) => { m.juggernaut = true; } },
    { id: 'executioner', name: 'Executioner', tag: 'carnage', rarity: 'common', desc: 'Your hits deal +1 to enemies below half HP.', apply: (m) => { m.executioner = true; } },
    { id: 'counter', name: 'Counter', tag: 'carnage', parry: true, rarity: 'common', desc: 'The strike your host readies with a parry deals +2.', apply: (m) => { m.counter = true; } },
    { id: 'overkill', name: 'Overkill', tag: 'carnage', rarity: 'rare', desc: 'Excess damage from your killing blows leaps to the nearest enemy.', apply: (m) => { m.overkill = true; } },
    // ---- Forms: reshape one attack shape ----
    { id: 'cleave', name: 'Cleave', tag: 'form', kind: 'arc', rarity: 'common', desc: 'Arc attacks sweep 40% wider.', apply: (m) => { m.cleave = true; } },
    { id: 'riposte', name: 'Riposte', tag: 'form', kind: 'arc', rarity: 'rare', desc: 'Arc attacks catch enemy bolts and send them back.', apply: (m) => { m.riposte = true; } },
    { id: 'gore', name: 'Gore', tag: 'form', kind: 'dash', rarity: 'common', desc: 'Dashes deal +1 damage and fling enemies aside.', apply: (m) => { m.gore = true; } },
    { id: 'skewer', name: 'Skewer', tag: 'form', kind: 'dash', rarity: 'rare', desc: 'Your dashes pierce every enemy and travel 30% further.', apply: (m) => { m.skewer = true; } },
    { id: 'volley', name: 'Volley', tag: 'form', kind: 'shot', rarity: 'rare', desc: 'Your shots fire three bolts in a fan, and bolts you parry or riposte split in three.', apply: (m) => { m.volley = true; } },
    { id: 'ricochet', name: 'Ricochet', tag: 'form', kind: 'shot', rarity: 'common', desc: 'Every bolt you own bounces off walls twice: shots, parried bolts, shrapnel, echoes.', apply: (m) => { m.ricochet = true; } },
    { id: 'payload', name: 'Payload', tag: 'form', kind: 'blast', rarity: 'common', desc: 'Bomber hosts blast 30% wider, and you leave your own blast with 1 s of grace.', apply: (m) => { m.payload = true; } },
    { id: 'shrapnel', name: 'Shrapnel', tag: 'form', kind: 'blast', rarity: 'common', desc: 'Explosions you cause (a Bomber host, Haunt) fling 6 bolts.', apply: (m) => { m.shrapnel = true; } },
    { id: 'mercies', name: 'Small Mercies', tag: 'form', kind: 'small', rarity: 'common', desc: 'Hosts born with 2 HP or less deal +1 damage.', apply: (m) => { m.mercies = true; } },
    // ---- Economy / route ----
    { id: 'robber', name: 'Grave Robber', tag: 'economy', rarity: 'common', desc: '+1 Essence per elite kill and per clean floor.', apply: (m) => { m.robber = true; } },
    { id: 'carto', name: 'Cartographer', tag: 'economy', rarity: 'common', desc: 'See 3 doors instead of 2.', apply: (m) => { m.doorsAdd += 1; } },
    { id: 'beldeaf', name: 'Bell-Deaf', tag: 'economy', rarity: 'common', desc: 'Dread tolls 20 s later.', apply: (m) => { m.dreadDelayAdd += 20; } },
    { id: 'tithe', name: 'Tithe', tag: 'economy', rarity: 'common', desc: 'Multi-kills grant +1 Essence for every kill after the first.', apply: (m) => { m.tithe = true; } },
  ];

  const RELICS = [
    { id: 'legion', name: 'Legion', tag: 'relic', rarity: 'relic', desc: 'Q (or middle-click) uses your previous host\'s attack.', apply: (m) => { m.legion = true; } },
    { id: 'mirror', name: 'Mirror', tag: 'relic', rarity: 'relic', desc: 'Husks from your own kills never fade.', apply: (m) => { m.mirror = true; } },
    { id: 'knell', name: 'Death Knell', tag: 'relic', rarity: 'relic', desc: 'Every third kill in a row (each within 3 s of the last) tolls a knell: enemies near you are stunned for 1.5 s, and your next hit on each deals +2.', apply: (m) => { m.knell = true; } },
    { id: 'thorns', name: 'Crown of Thorns', tag: 'relic', rarity: 'relic', desc: 'When your host is hurt, nearby enemies take 2 and are thrown back.', apply: (m) => { m.thorns = true; } },
    { id: 'heart', name: 'Ossuary Heart', tag: 'relic', rarity: 'relic', desc: 'Every host gains +1 max HP.', apply: (m) => { m.maxHpAdd += 1; } },
    { id: 'eternal', name: 'Eternal Flame', tag: 'relic', rarity: 'relic', desc: 'Once per run, survive a killing blow as a spirit.', apply: (m) => { m.eternal = true; } },
    { id: 'echo', name: 'Echo', tag: 'relic', rarity: 'relic', desc: 'Every attack you make repeats as a ghost 0.3 s later, dealing 1 damage.', apply: (m) => { m.echo = true; } },
    { id: 'lantern', name: 'Grave Lantern', tag: 'relic', rarity: 'relic', desc: 'Husks within reach of you never fade.', apply: (m) => { m.lantern = true; } },
    { id: 'clock', name: 'Stopped Clock', tag: 'relic', rarity: 'relic', parry: true, desc: 'Your parries stay open 60% longer.', apply: (m) => { m.parryWindowMul *= 1.6; } },
    { id: 'tongue', name: 'Black Tongue', tag: 'relic', rarity: 'relic', desc: 'Your host\'s bolts deal +1. Every bolt you turn back pierces and deals +1 too: parried, riposted, or caught on a Warden\'s shield, which spits it back.', apply: (m) => { m.blackTongue = true; } },
  ];

  const CURSES = [
    { id: 'brittle', name: 'Brittle', tag: 'curse', rarity: 'curse', desc: 'Spirit moves 15% slower.', apply: (m) => { m.spiritSpeedMul *= 0.85; } },
    { id: 'hungryrot', name: 'Hungry Rot', tag: 'curse', rarity: 'curse', desc: 'Rot works 25% faster.', apply: (m) => { m.rotMul *= 1.25; } },
    { id: 'marked', name: 'Marked', tag: 'curse', rarity: 'curse', desc: '+1 elite on every floor.', apply: (m) => { m.extraElites += 1; } },
    { id: 'thinveil', name: 'Thin Veil', tag: 'curse', rarity: 'curse', desc: 'Husks fade 0.5 s sooner.', apply: (m) => { m.huskTimeAdd -= 0.5; } },
    { id: 'heavy', name: 'Heavy', tag: 'curse', rarity: 'curse', desc: 'Hosts move 10% slower.', apply: (m) => { m.hostSpeedMul *= 0.9; } },
    { id: 'hollowbones', name: 'Hollow Bones', tag: 'curse', rarity: 'curse', desc: 'Hosts born with 3 HP or more have 1 less max HP.', apply: (m) => { m.hollowBones = true; } },
    { id: 'leaden', name: 'Leaden Hand', tag: 'curse', rarity: 'curse', desc: 'A parry takes twice as long to come back (a caught blow still refunds it).', apply: (m) => { m.parryCdMul *= 2; } },
    { id: 'baresoul', name: 'Bare Soul', tag: 'curse', rarity: 'curse', desc: 'Your grace after being ejected is 30% shorter.', apply: (m) => { m.ejectGraceMul *= 0.7; } },
  ];

  // Three perks of one archetype awaken its resonance (applied after everything else).
  const RES_AT = 3;
  const RESONANCE = {
    hopper: { name: 'Transmigration', desc: 'Swapping bodies recharges in 2 s.', apply: (m) => { m.swapCdFlat = 2; } },
    anchor: { name: 'Bedrock', desc: 'Rot no longer touches your host.', apply: (m) => { m.rotMul = 0; } },
    puppeteer: { name: 'Marionette', desc: 'Enemies slain by other enemies burst for 1 damage.', apply: (m) => { m.marionette = true; } },
    wraith: { name: 'Poltergeist', desc: 'Your bare spirit deals 1 damage to any enemy it touches.', apply: (m) => { m.poltergeist = true; } },
    carnage: { name: "Reaper's Rhythm", desc: 'Every kill instantly readies your next attack.', apply: (m) => { m.reaper = true; } },
  };

  function freshMods() {
    return {
      huskTimeAdd: 0, spiritSpeedMul: 1, rotMul: 1, ejectInvuln: 0, dreadDelayAdd: 0,
      rangeMul: 1, cdMul: 1, doorsAdd: 0, hostSpeedMul: 1, maxHpAdd: 0, extraElites: 0, hunger: 0,
      swapCdMul: 1, swapCdFlat: 0,
      noSwap: false, ownHuskAdd: 0, foreignHuskSub: 0, // natures
      slip: false, standFast: false, misdirect: false, spite: false, counter: false, payload: false, // parry perks, blast form
      lantern: false, blackTongue: false, ejectGraceMul: 1, hollowBones: false, parryWindowMul: 1, parryCdMul: 1,
      swiftPossess: false, freshStart: false, entrance: false, freshBlood: false,
      grudge: false, bulwark: false, secondSkin: false, ossify: false, retaliate: false,
      discord: false, haunt: false, lure: false, chainHusk: false, provoke: false, ventriloquy: false,
      wraithTouch: false, ward: false, calmDead: false, phantomPain: false,
      momentum: false, gorge: false, corpseBloom: false, juggernaut: false, executioner: false, overkill: false,
      cleave: false, riposte: false, gore: false, skewer: false, volley: false, ricochet: false, shrapnel: false, mercies: false,
      robber: false, tithe: false,
      legion: false, mirror: false, knell: false, thorns: false, eternal: false, echo: false,
      marionette: false, poltergeist: false, reaper: false,
      tags: {}, resonant: {},
    };
  }

  // Build the mods object from owned perk ids (perks, relics, curses) and the run's nature (applied last)
  function buildMods(perks, relics, curses, nature) {
    const m = freshMods();
    for (const id of perks.concat(relics, curses)) ALL[id].apply(m);
    for (const id of perks) { const t = ALL[id].tag; m.tags[t] = (m.tags[t] || 0) + 1; }
    for (const t in RESONANCE) if ((m.tags[t] || 0) >= RES_AT) { m.resonant[t] = true; RESONANCE[t].apply(m); }
    if (nature && PZ.NATURE_BY_ID && PZ.NATURE_BY_ID[nature]) PZ.NATURE_BY_ID[nature].apply(m);
    return m;
  }

  const ALL = {};
  for (const p of PERKS.concat(RELICS, CURSES)) ALL[p.id] = p;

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
  PZ.formBodies = formBodies;
  PZ.TAG_GLYPH = { hopper: '⟳', anchor: '■', puppeteer: '⚯', wraith: '◌', carnage: '✕', form: '◭', economy: '◇', relic: '✦', curse: '☍' };
  PZ.TAG_NAME = { hopper: 'Hopper', anchor: 'Anchor', puppeteer: 'Puppeteer', wraith: 'Wraith', carnage: 'Carnage', form: 'Form', economy: 'Economy', relic: 'Relic', curse: 'Curse' };
})();
