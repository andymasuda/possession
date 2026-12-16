// Natures: a pre-run choice that bends one core verb. Applied last in buildMods, after perks and resonance.
// Natures other than Drifter are opened by deeds (see meta.js).
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  const NATURES = [
    {
      id: 'drifter', name: 'Drifter', glyph: '◌',
      desc: 'Standard rules.',
      apply: () => {},
    },
    {
      id: 'wisp', name: 'Wisp', glyph: '≈',
      desc: 'Your spirit moves 15% faster. Husks last 0.8 s less.',
      apply: (m) => { m.spiritSpeedMul *= 1.15; m.huskTimeAdd -= 0.8; },
    },
    {
      id: 'tether', name: 'Tether', glyph: '⊸',
      desc: 'You start with Bulwark, in a Rat with 1 HP. It doesn\'t rot, but later hosts do. You can\'t swap as a host.',
      apply: (m) => { m.noSwap = true; },
      start: (run) => { run.carry = { body: 'rat', hp: 1, maxHp: 1, elite: null, rot: 0, noRot: true }; run.chain.push('rat'); run.seen.rat = true; PZ.Run.takePerk(run, 'bulwark'); },
    },
    {
      id: 'gravebound', name: 'Gravebound', glyph: '⚰',
      desc: 'Husks of enemies you kill last 1.5 s longer. Other husks last 1 s less.',
      apply: (m) => { m.ownHuskAdd += 1.5; m.foreignHuskSub += 1; },
    },
  ];
  const NATURE_BY_ID = {};
  for (const n of NATURES) NATURE_BY_ID[n.id] = n;

  PZ.NATURES = NATURES;
  PZ.NATURE_BY_ID = NATURE_BY_ID;
})();
