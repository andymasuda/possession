// One table drives both player hosts and enemies.
// attack.kind: arc | dash | shot | blast(self-centered) | detonate | summon | lob (throws a Bomb)
// Enemy windups are base (Act 1) values; balance.windupMulByAct scales them.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const D = Math.PI / 180;

  const BODIES = {
    spirit: {
      name: 'Spirit', hp: 1, r: 10, speed: 380, act: 0, cost: 0,
      desc: 'Can\'t attack. Dies in one hit.',
      attack: null, spring: { f: 4.5, z: 0.35, r: 1.5 },
    },
    rat: {
      name: 'Rat', hp: 1, r: 11, speed: 265, act: 1, cost: 1,
      desc: 'Fast, with a short bite.',
      attack: { kind: 'arc', R: 50, half: 55 * D, windup: 0.5, pWindup: 0.08, strike: 0.08, recover: 0.18, cd: 0.9, dmg: 1, knock: 90, lunge: 26 },
      ai: { engage: 56, style: 'swarm' },
      spring: { f: 6, z: 0.6, r: 2 }, accel: 0.05,
    },
    hound: {
      name: 'Hound', hp: 2, r: 14, speed: 225, act: 1, cost: 2,
      desc: 'Pounces a short distance.',
      attack: { kind: 'dash', dist: 165, windup: 0.7, pWindup: 0.12, strike: 0.17, recover: 0.25, cd: 1.5, dmg: 2, knock: 140, width: 18 },
      ai: { engage: 165, style: 'flank' },
      spring: { f: 4.5, z: 0.45, r: 1.5 }, accel: 0.06,
    },
    archer: {
      name: 'Archer', hp: 2, r: 13, speed: 175, act: 1, cost: 2,
      desc: 'Fires a bolt. Slow while aiming.',
      attack: { kind: 'shot', windup: 0.85, pWindup: 0.14, strike: 0.05, recover: 0.2, cd: 1.6, dmg: 1, projSpeed: 520, projR: 6, range: 700, knock: 80 },
      ai: { engage: 420, keep: 260, style: 'kite' },
      spring: { f: 3.5, z: 0.5, r: 1 }, accel: 0.07, aimSlow: 0.45,
    },
    bomb: {
      name: 'Bomb', hp: 2, r: 15, speed: 165, act: 1, cost: 2,
      desc: 'Explodes when close or killed. As your host, its attack kills it and leaves you invulnerable for 1 s.',
      attack: { kind: 'detonate', R: 115, windup: 1.0, pWindup: 0.2, strike: 0.05, recover: 0, cd: 1, dmg: 3, knock: 260 },
      ai: { engage: 70, style: 'rush' },
      deathBlast: { R: 115, dmg: 3, knock: 260 },
      spring: { f: 3, z: 0.3, r: 1 }, accel: 0.07,
    },
    brute: {
      name: 'Brute', hp: 5, r: 22, speed: 128, act: 1, cost: 4,
      desc: 'A wide swing with heavy knockback. Being knocked into a wall deals damage.',
      attack: { kind: 'arc', R: 86, half: 72 * D, windup: 0.95, pWindup: 0.2, strike: 0.12, recover: 0.35, cd: 1.7, dmg: 2, knock: 330, lunge: 14, slam: true },
      ai: { engage: 90, style: 'press' },
      spring: { f: 2.2, z: 0.35, r: 0.5 }, accel: 0.12,
    },
    lancer: {
      name: 'Lancer', hp: 3, r: 15, speed: 175, act: 2, cost: 3,
      desc: 'A long dash that pierces.',
      attack: { kind: 'dash', dist: 330, windup: 0.85, pWindup: 0.12, strike: 0.22, recover: 0.4, cd: 2.0, dmg: 2, knock: 200, width: 16, pierce: true },
      ai: { engage: 320, style: 'line' },
      spring: { f: 3.2, z: 0.5, r: 1.2 }, accel: 0.08,
    },
    phantom: {
      name: 'Phantom', hp: 2, r: 14, speed: 215, act: 2, cost: 3,
      desc: 'Moves through pillars. Doesn\'t rot.',
      attack: { kind: 'arc', R: 46, half: 70 * D, windup: 0.6, pWindup: 0.1, strike: 0.1, recover: 0.2, cd: 1.1, dmg: 1, knock: 70, lunge: 16 },
      ai: { engage: 50, style: 'swarm' },
      ghost: true, noRot: true,
      spring: { f: 1.6, z: 0.25, r: 0.5 }, accel: 0.12,
    },
    leech: {
      name: 'Leech', hp: 3, r: 15, speed: 172, act: 2, cost: 3,
      desc: 'A short bite. Heals 1 for each kill.',
      attack: { kind: 'arc', R: 54, half: 55 * D, windup: 0.7, pWindup: 0.1, strike: 0.1, recover: 0.22, cd: 1.2, dmg: 1, knock: 90, lunge: 22 },
      ai: { engage: 58, style: 'press' },
      healOnKill: 1,
      spring: { f: 3, z: 0.4, r: 1 }, accel: 0.08,
    },
    quillback: {
      name: 'Hydra', hp: 3, r: 16, speed: 150, act: 2, cost: 3,
      desc: 'Fires 3 short-range bolts.',
      // count/spread: a fan of bolts; quills expire at their range (archers' bolts do not)
      attack: { kind: 'shot', count: 3, spread: 0.22, windup: 0.8, pWindup: 0.14, strike: 0.05, recover: 0.25, cd: 1.8, dmg: 1, projSpeed: 460, projR: 5, range: 360, knock: 70 },
      ai: { engage: 300, keep: 170, style: 'kite' },
      spring: { f: 3, z: 0.45, r: 1 }, accel: 0.08, aimSlow: 0.5,
    },
    bombardier: {
      name: 'Bombardier', hp: 3, r: 16, speed: 165, act: 3, cost: 4,
      desc: 'Throws Bombs, 3 at most: a fourth makes the oldest explode. As your host, its Bombs can hit you.',
      // lob: the Bomb lands `fly` world s after the throw, at your cursor (an enemy's: a little ahead of you, lead s)
      attack: { kind: 'lob', windup: 0.9, pWindup: 0.18, strike: 0.08, recover: 0.4, cd: 3.2, range: 320, fly: 0.6, max: 3, lead: 0.4 },
      // (pace: an enemy one walks at this share of its speed. Yours is as fast as a Bomb: just enough to run clear of
      // one it set off at its feet)
      ai: { engage: 320, keep: 230, style: 'kite', pace: 0.8 },
      spring: { f: 2.8, z: 0.4, r: 1 }, accel: 0.08, aimSlow: 0.5,
    },
    warden: {
      name: 'Warden', hp: 4, r: 19, speed: 122, act: 3, cost: 4,
      desc: 'Its shield blocks 3 hits from the front and reflects bolts.',
      attack: { kind: 'arc', R: 64, half: 45 * D, windup: 0.8, pWindup: 0.14, strike: 0.1, recover: 0.3, cd: 1.5, dmg: 1, knock: 280, lunge: 18, slam: true },
      ai: { engage: 68, style: 'press' },
      shield: 62 * D,
      spring: { f: 2.5, z: 0.6, r: 0.5 }, accel: 0.1,
    },
    caller: {
      name: 'Caller', hp: 3, r: 16, speed: 125, act: 2, cost: 4,
      desc: 'Summons a Rat every 3 s. As your host, it can have 3 at once.',
      attack: { kind: 'summon', windup: 1.0, pWindup: 0.18, strike: 0.05, recover: 0.4, cd: 3.0, count: 1, spawnDist: 50 },
      ai: { engage: 999, keep: 300, style: 'kite' },
      spring: { f: 2.8, z: 0.35, r: 1 }, accel: 0.1,
    },
    digger: {
      name: 'Gravedigger', hp: 4, r: 15, speed: 150, act: 3, cost: 4,
      desc: 'Throws a hook that pulls its target in. A target with more max HP pulls the Gravedigger instead. As your host, its hook also pulls you to walls.',
      // the hook flies like a bolt to its range; on a catch, game.js hookCatch does the dragging
      attack: { kind: 'hook', windup: 0.9, pWindup: 0.16, strike: 0.05, recover: 0.35, cd: 1.6, dmg: 1, projSpeed: 620, projR: 8, range: 300, knock: 0 },
      // yours only: once your hook catches something, your next attack (soon after, at once) swings the grapnel
      follow: { kind: 'arc', R: 64, half: 75 * D, windup: 0.12, pWindup: 0.12, strike: 0.1, recover: 0.3, cd: 1.0, dmg: 2, knock: 260, lunge: 20 },
      ai: { engage: 290, keep: 150, style: 'kite' },
      spring: { f: 3, z: 0.45, r: 1 }, accel: 0.08, aimSlow: 0.5,
    },

    // ---- non-roster ----
    shade: {
      name: 'Shade', hp: 99, r: 15, speed: 235, act: 0, cost: 0,
      desc: 'Can\'t be killed.',
      attack: { kind: 'arc', R: 44, half: 80 * D, windup: 0.45, pWindup: 0.1, strike: 0.08, recover: 0.3, cd: 0.9, dmg: 1, knock: 140, lunge: 18 },
      ai: { engage: 46, style: 'swarm' },
      ghost: true, unkillable: true,
      spring: { f: 2, z: 0.3, r: 0.5 }, accel: 0.1,
    },
    // act 3 boss: the Bone King, in three forms (bosses.js swaps his body as he changes). Enthroned he never
    // moves and casts; risen he duels with a greatsword; unthroned he is a beast of bone.
    king: {
      name: 'The Bone King', hp: 60, r: 50, speed: 0, act: 0, cost: 0, boss: true, heavy: true,
      desc: 'All the dead kneel.',
      attack: null, // his spells are chosen by his boss script
      ai: { engage: 0, style: 'boss' },
      spring: { f: 1.2, z: 0.5, r: 0.2 }, accel: 0.3,
    },
    kingRisen: {
      name: 'The Bone King', hp: 60, r: 40, speed: 118, act: 0, cost: 0, boss: true, heavy: true,
      desc: 'He rises.',
      // the cut that opens his sentence (the rest are chosen by his boss script)
      attack: { kind: 'arc', R: 190, half: 72 * D, windup: 0.85, pWindup: 0.3, strike: 0.14, recover: 0.5, cd: 1.0, dmg: 2, knock: 380, lunge: 40 },
      ai: { engage: 175, style: 'boss' },
      spring: { f: 1.6, z: 0.45, r: 0.4 }, accel: 0.2,
    },
    // (in the old fight, ?finalBoss=king, the unthroned King himself: Game.nameOf)
    kingBeast: {
      name: 'The King\'s Steed', hp: 60, r: 38, speed: 205, act: 0, cost: 0, boss: true, heavy: true,
      desc: 'Unthroned.',
      attack: { kind: 'arc', R: 120, half: 65 * D, windup: 0.5, pWindup: 0.2, strike: 0.1, recover: 0.4, cd: 0.8, dmg: 2, knock: 320, lunge: 50 },
      ai: { engage: 120, style: 'press' },
      spring: { f: 2.6, z: 0.4, r: 0.8 }, accel: 0.12,
    },
    // the final boss when bal.finalBoss is 'necro' (necromancer.js): the one living thing down here. He
    // never strikes himself; his lantern, his raises and his champions do. Drawn standing up.
    necro: {
      name: 'The Necromancer', hp: 16, r: 20, speed: 95, act: 0, cost: 0, boss: true,
      desc: 'The only living thing down here.',
      attack: null,
      ai: { engage: 0, style: 'boss' },
      spring: { f: 1.6, z: 0.55, r: 0.4 }, accel: 0.2,
    },
    mother: {
      name: 'Ossuary Mother', hp: 45, r: 46, speed: 70, act: 0, cost: 0, boss: true,
      desc: 'She births the dead.',
      attack: { kind: 'blast', R: 150, windup: 0.8, pWindup: 0.3, strike: 0.1, recover: 0.6, cd: 2.4, dmg: 2, knock: 360 },
      ai: { engage: 170, style: 'boss' },
      spring: { f: 1.4, z: 0.4, r: 0.3 }, accel: 0.2,
    },
    // act 2 boss: the Reaper (waking) and the Widow (still), twins in opposite time (bosses.js). The Reaper moves with the world; the Widow only
    // while the world is frozen (when you stand still) or while you look away, and is stone the moment you
    // move with it in sight.
    waking: {
      name: 'The Reaper', hp: 42, r: 26, speed: 175, act: 0, cost: 0, boss: true,
      desc: 'It moves when you move.',
      attack: { kind: 'arc', R: 118, half: 80 * D, windup: 0.95, pWindup: 0.2, strike: 0.12, recover: 0.45, cd: 1.2, dmg: 2, knock: 320, lunge: 30 },
      ai: { engage: 110, style: 'press' },
      spring: { f: 2.6, z: 0.45, r: 0.8 }, accel: 0.1,
    },
    still: {
      name: 'The Widow', hp: 30, r: 26, speed: 150, act: 0, cost: 0, boss: true,
      desc: 'She moves when you are still, or when you look away.',
      attack: null,
      ai: { engage: 0, style: 'boss' },
      spring: { f: 1.4, z: 0.6, r: 0.3 }, accel: 0.2,
    },
    twin: {
      name: 'Twin Lance', hp: 10, r: 20, speed: 160, act: 0, cost: 0, boss: true,
      desc: 'Two blades, one will.',
      attack: { kind: 'dash', dist: 520, windup: 1.1, pWindup: 0.15, strike: 0.3, recover: 0.5, cd: 2.2, dmg: 2, knock: 260, width: 20, pierce: true },
      ai: { engage: 520, style: 'line' },
      spring: { f: 3, z: 0.45, r: 1 }, accel: 0.1,
    },
    hollow: {
      name: 'The Hollow', hp: 1, r: 12, speed: 300, act: 0, cost: 0, boss: true,
      desc: 'Another like you.',
      attack: null,
      spring: { f: 4, z: 0.3, r: 1.5 },
    },
  };

  const ROSTER = ['rat', 'hound', 'archer', 'bomb', 'brute', 'lancer', 'phantom', 'leech', 'quillback', 'caller', 'warden', 'bombardier', 'digger'];

  const ELITES = {
    armored: { name: 'Armored', desc: '+2 HP' },
    swift: { name: 'Swift', desc: '+40% speed' },
    volatile: { name: 'Volatile', desc: 'Explodes when killed' },
    vengeful: { name: 'Vengeful', desc: 'Fires 8 bolts when killed' },
    warded: { name: 'Warded', desc: 'Blocks the first hit' },
    broodladen: { name: 'Brood-laden', desc: 'Leaves 2 Rats when killed', act: 2 },
    fleeting: { name: 'Fleeting', desc: 'Its husk lasts 1 s' },
    // never rolled: only the Bone King's court wears it (act 99 keeps it out of eliteKeys)
    royal: { name: 'Royal', desc: 'Can hurt the Bone King. Its husk lasts 6 s', act: 99 },
  };
  const ELITE_KEYS = Object.keys(ELITES);
  // elites that can appear in an act (some only from act 2)
  PZ.eliteKeys = (act) => ELITE_KEYS.filter((k) => (ELITES[k].act || 1) <= act);

  PZ.BODIES = BODIES;
  PZ.ROSTER = ROSTER;
  PZ.ELITES = ELITES;
  PZ.ELITE_KEYS = ELITE_KEYS;
})();
