// ALL tunable numbers live here. Grave tiers are cumulative override layers.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  const BASE = {
    // world
    arenaW: 1280,
    arenaH: 800,
    step: 1 / 120,

    // time scale (Superhot-style): world time follows player speed
    timeMin: 0.0,
    timeResponse: 16, // 1/s exponential approach
    timeCurve: 0.85, // timeScale = (speedFrac)^curve

    // player movement
    accelTime: 0.07,
    decelTime: 0.09,
    spiritSpeed: 275, // just faster than a Rat
    spiritRadius: 10,
    hostSpeedMul: 1.0,

    // raise rings
    raiseDelay: 0.45, // world s from a raise ring's marking to the body climbing out of it (every mid-floor spawn)

    // possession / husks
    huskTime: 2.5,
    eternalPerAct: false, // Eternal Flame: once per act instead of once per run (off; the per-act variant measured +5 pts win)
    mirrorFades: true, // Mirror: every husk fades but never disappear (spent, they wake at 1 HP; Hunger wakes them whole)
    ejectInvuln: 0.5,
    ejectSlowmo: 0.3, // real seconds
    bombInvuln: 1, // ...and after your own Bomb's explosion (ejectInvuln if that is longer)
    possessTime: 0.35, // real seconds of choreography (world frozen-ish)
    possessInvuln: 0.35,
    // while you are a spirit, enemies attack more often, never faster: a wind-up takes the same time against a host
    spiritCdRate: 2, // enemy cooldowns run this many times as fast...
    spiritAttackers: 2, // ...and this many more enemies can attack at once (see maxAttackersBase)
    swiftGrace: 2, // Swift Possession: s of grace after you possess
    freshPause: 10, // Fresh Start: world s rot waits after you possess
    chainHp: 3, // Chain Husk: possessing kills the nearest enemy with this much HP or less
    swapCooldown: 8, // world seconds between host-to-host swaps (spirit possession is always free)
    carrionCut: 3, // Carrion: world seconds a husk eaten takes off the swap's recharge

    // spirit parry (prototype): click as a bare spirit. Time flows while you parry, so you commit to it.
    // Tuned by hand in playtests: one window, caught or not.
    parryWindow: 0.125, // world seconds the parry is live (7.5 frames at 60 fps)
    parryMinTime: 0.5, // the world must be moving at least this fast (time scale) to parry: no frozen-time parries
    parryCue: true, // attackers glint (and tink) shortly before their blow lands
    parryCueLead: 0.3, // world seconds before impact the glint fires: long enough to react to (it was 0.2, shorter than a person's reaction)
    parryHold: 0.2, // real seconds a parry pressed in frozen time waits for the world to move, before it is refused
    parryRecover: 0.3, // whiffed parry: slowed, time flowing, exposed
    parryCooldown: 0.6, // between parries (refunded on success)
    parryInvuln: 0.5, // grace after a successful parry
    parryDamage: 1, // dealt back to a parried melee attacker
    parryStagger: 1.0, // attacker stunned this long (world seconds)
    parryBossStagger: 1.0, // a boss, likewise (world seconds; what it chained next is lost)
    parryHitStop: 0.14, // real seconds of freeze on contact
    parrySlowmo: 0.35, // real seconds of slow world after, to make your move
    parryCharges: 0, // 0 = unlimited; N = successful parries per ejection
    parryHost: true, // hosts parry too (right-click / K); their reward is a readied counterattack
    misdirectTime: 10, // Misdirect: world s a parried enemy fights its own side (3 without it)...
    misdirectDmg: 2, // ...and the extra damage its blows deal them
    standFastHeal: 1, // Stand Fast: what a host's parry heals it (and its rot starts over)
    parryHostDamage: 0, // a host's parry stuns and knocks back but deals this much (the counter is yours to land)

    // rot
    rotInterval: 9,
    shieldHits: 3, // a Warden's shield shatters after this many blocks...
    shieldRegrow: 4, // ...and is whole again this many world seconds after the last one (chips heal too)
    leapRange: 220, // Soul Leap: how far a host can swap
    pyreRadius: 110, // Pyre: a fading husk's burst (wider than Corpse Bloom's 82)
    gorgeEvery: 1, // Gorge: every this many kills of yours heal your host 1
    overkillDmg: 1, // Overkill: what the nearest enemy takes when you kill one, on top of the damage left over
    echoDmg: 2, // Echo: the ghost's damage
    pallbearerTime: 5, // Pallbearer: world seconds the host you left fights at your side
    hookHold: 0.4, // world seconds a Gravedigger stands still to haul in what it caught
    hookFollow: 1.2, // your Gravedigger's hook: world seconds after a catch in which your next attack is the grapnel swing
    hookWallCd: 0.5, // your hook bites a wall or pillar and hauls you to it: the share of its cooldown that leaves (1: no refund)
    hookWallSpeed: 260, // ...the slowest you are hauled, px/s (it starts far faster)
    hookStun: 0.6, // your Gravedigger's hook: world seconds what it drags in is stunned (was the Undertow perk, 1 s)
    headhunterMax: 5, // Headhunter: most essence a Keyholder kill pays (1 for each enemy still standing)
    rotMul: 1.0,

    // dread
    dreadDelay: 45,
    shadeInterval: 15,
    shadeSpeed: 235,
    shadeRadius: 15,

    // essence
    startEssence: 2, // in hand as a run begins: with floor 1 cleared, a shrine on floor 2 always has a common you can afford
    essenceNormal: 1,
    essenceElite: 3,
    cleanBonus: 2,

    // enemies
    budgetBase: 5,
    budgetPerFloor: 2.5, // per floor of a 4-floor act (longer acts scale it, so each act's last floor stays as full)
    budgetActAdd: [0, 0, 0, 0], // extra enemy budget by act (more enemies mostly meant more essence, not more danger)
    eliteBudgetMul: 1.35,
    ossuaryBudgetMul: 1.6, // an ossuary is a crowd: this much more to fight (and so more essence)...
    ossuaryCheap: 1, // ...made of small bodies: each is this much (a power of its cost) likelier the cheaper it is
    windupMulByAct: [0, 1.0, 0.75, 0.58],
    eliteChanceByAct: [0, 0.0, 0.25, 0.55],
    extraElites: 0,
    eliteCost: 2, // elites consume extra budget: fewer, tougher enemies
    formCall: 0.3, // each owned form perk makes bodies it fits this much likelier to spawn (max 2 counted per body)
    maxAttackersBase: 3, // simultaneous enemy wind-ups: base + act
    enemySleepRadius: 0, // enemies wake when player is hosted

    // player attack
    playerWindupMul: 1.0,


    // hit feel
    hitStop: 0.06,
    hitStopBig: 0.09,
    hitStopKill: 0.1, // your kills freeze a beat longer
    comboWindow: 1.2, // world seconds between kills to keep a multi-kill going

    // run
    actLen: 4, // floors in each act, its boss included (3 acts; bal.floors = 3 * actLen); ?actLen=5 to try longer acts
    startHusks: 3,
    draftSize: 3,
    doors: 2,
    shrinePerk: 6,
    shrineReroll: 2,
    secondLookRerolls: 2, // Second Look: free rerolls at each shrine
    shrineMend: 3,
    shrinePurge: 6,
    shrineActMul: [0, 1, 1.5, 2], // shrine prices by act: income per floor roughly doubles by act 2, triples by act 3
    shrineRareMul: 1.5, // rare perks cost this much more than commons
    skipDraftEssence: 3, // (this and pactRefuseEssence rise by act with shrineActMul: 3, 5, 6)
    draftRareWeight: 12, // vs 70 for commons: about one card in ten is rare
    eliteRareSlots: 1, // an elite floor's draft: this many of its cards are sure to be rare (the rest are a normal draft's)
    shrineRareWeight: 0.5, // rares are stocked half as often as commons
    pactOffers: 3, // bargains on the table...
    pactRelic: 1 / 6, // ...each this likely to be for a relic instead of a rare perk
    pactRefuseEssence: 3, // walking away isn't wasted
    ossuaryOffers: 3, // an ossuary offers this many of your perks, to raise one by a level (data/perks.js levels)...
    ossuaryDraft: 2, // ...before its crowd; and after it, a draft of this many cards
    revenantHpMax: 3, // revenant: +1 HP per perk it carried, up to this
    revenantEssence: 4,
    roomWeights: { combat: 45, elite: 20, shrine: 15, pact: 10, ossuary: 15 },

    // bosses
    bossExtraPattern: false,
    finalBoss: 'necro', // act III's boss: 'necro' (the Necromancer) or 'king' (the Bone King alone); ?finalBoss=king for the old fight
    finalHpMul: 1, // the final boss's HP multiplier (Grave 9 raises it)
    kingWindupMul: 0.85, // the Bone King's wind-ups
    reaperWindupMul: 0.7, // the Reaper's...
    reapMinWindup: 0.35, // ...but its spin after a charge never takes less than this (longer than the glint: parryCueLead)
    motherWindupMul: 0.65, // the Mother's, on top of act I's windupMulByAct (so Graves 5 and 8 shorten all three)

    // the enemies that join the Mother's fight, besides the Rats she raises (world seconds)
    motherHelpers: ['hound', 'archer', 'bomb', 'brute'],
    motherHelperFirst: 6,
    motherHelperEvery: 8,
    motherHelperMax: 2, // this many alive at once

    // relics
    lanternRadius: 160, // Grave Lantern: husks this close to you do not fade
    handsRadius: 160, // Dead Hands: a husk this close to you attacks when you do (the nearest one)...
    handsDmg: 1, // ...for this much, whatever its body
    knellEvery: 3, // Death Knell: every 3rd kill of yours in one chain tolls...
    knellWindow: 3, // ...a chain: each kill within this many world seconds of the last
    knellRadius: 360, // ...stunning and marking (+2 on your next hit) every enemy this close to you (never a boss)...
    knellStun: 1.5, // ...for this long (world seconds)

    // act III's halls: the Bone King's decrees reach them (world seconds; the fuse is his, 1.25 s)
    hallDecreeFirst: 6,
    hallDecreeEvery: 9,
    hallDecreeDmg: 1,
    hallDecreeKinds: { hunt: 4, cross: 4, rows: 1, checker: 1 },

    // hazards
    bellInterval: 6,
    bellWindup: 1.0,
  };

  // every wind-up in the game (floors and bosses) times k
  function quicken(b, k) { b.windupMulByAct = b.windupMulByAct.map((v) => v * k); b.kingWindupMul *= k; b.reaperWindupMul *= k; }
  const TIERS = [
    { name: 'Grave 0', desc: 'Standard difficulty.', apply: () => {} },
    { name: 'Grave 1', desc: 'Husks last 1.8 s (was 2.5). Elites appear in act I.', apply: (b) => { b.huskTime = 1.8; b.eliteChanceByAct = b.eliteChanceByAct.slice(); b.eliteChanceByAct[1] = 0.1; } },
    { name: 'Grave 2', desc: 'You start with 2 husks to choose from (was 3).', apply: (b) => { b.startHusks = 2; } },
    { name: 'Grave 3', desc: 'Rot is 25% faster.', apply: (b) => { b.rotMul *= 1.25; } },
    { name: 'Grave 4', desc: 'You choose from 2 perks (was 3). Shrines cost 50% more.', apply: (b) => { b.draftSize = 2; b.shrinePerk = 9; b.shrineReroll = 3; b.shrineMend = 5; b.shrinePurge = 9; } },
    { name: 'Grave 5', desc: 'Enemy wind-ups are 8% shorter.', apply: (b) => quicken(b, 0.92) },
    { name: 'Grave 6', desc: 'When your host dies, you are invulnerable for 0.3 s (was 0.5). Bosses gain an attack.', apply: (b) => { b.ejectInvuln = 0.3; b.bossExtraPattern = true; } },
    { name: 'Grave 7', desc: '+1 elite on every floor.', apply: (b) => { b.extraElites += 1; } },
    { name: 'Grave 8', desc: 'Enemy wind-ups are 15% shorter (was 8%).', apply: (b) => quicken(b, 0.85 / 0.92) },
    { name: 'Grave 9', desc: 'The final boss has 25% more HP.', apply: (b) => { b.finalHpMul = 1.25; } },
    { name: 'Grave 10', desc: 'Shades appear after 20 s (was 45).', apply: (b) => { b.dreadDelay = 20; } },
  ];

  function balanceFor(tier) {
    const b = JSON.parse(JSON.stringify(BASE));
    for (let i = 0; i <= tier && i < TIERS.length; i++) TIERS[i].apply(b);
    b.floors = 3 * b.actLen;
    b.tier = tier;
    return b;
  }

  PZ.BALANCE_BASE = BASE;
  PZ.TIERS = TIERS;
  PZ.balanceFor = balanceFor;
})();
