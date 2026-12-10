// Natures: a pre-run choice that bends one core verb. Applied last in buildMods, after perks and resonance.
// Natures other than Drifter are opened by deeds (see meta.js).
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  const NATURES = [
    {
      id: 'drifter', name: 'Drifter', glyph: '◌',
      desc: 'No bargain. The spirit as it has always been.',
      apply: () => {},
    },
    {
      id: 'wisp', name: 'Wisp', glyph: '≈',
      desc: 'Your spirit moves 15% faster. Husks fade 0.8 s sooner.',
      apply: (m) => { m.spiritSpeedMul *= 1.15; m.huskTimeAdd -= 0.8; },
    },
    {
      id: 'tether', name: 'Tether', glyph: '⊸',
      desc: 'Begin inside a Rat with +1 HP that never rots. You cannot swap: you change bodies only when yours dies.',
      apply: (m) => { m.noSwap = true; },
      start: (run) => { run.carry = { body: 'rat', hp: 2, maxHp: 2, elite: null, rot: 0, noRot: true }; run.chain.push('rat'); run.seen.rat = true; },
    },
    {
      id: 'gravebound', name: 'Gravebound', glyph: '⚰',
      desc: 'Husks of enemies you kill last 1.5 s longer. Husks of enemies slain any other way fade 1 s sooner.',
      apply: (m) => { m.ownHuskAdd += 1.5; m.foreignHuskSub += 1; },
    },
  ];
  const NATURE_BY_ID = {};
  for (const n of NATURES) NATURE_BY_ID[n.id] = n;

  PZ.NATURES = NATURES;
  PZ.NATURE_BY_ID = NATURE_BY_ID;
})();
