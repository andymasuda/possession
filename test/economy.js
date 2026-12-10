// Economy scenarios (headless): shrine prices by act, escalating rerolls, no boss-floor essence farms.
// Usage: node test/economy.js
const { PZ, G, run, check, summary } = require('./harness');

// ---------------------------------------------------------------- shrine prices
{
  const r = PZ.Run.newRun('econ', 0);
  const prices = [];
  for (const floor of [2, 6, 10]) {
    r.floor = floor;
    prices.push(['shrinePerk', 'shrineMend', 'shrinePurge', 'shrineReroll'].map((k) => PZ.Run.shrinePrice(r, k)).join('/'));
  }
  check('shrine prices rise by act (perk/mend/purge/reroll)', prices[0] === '6/3/6/2' && prices[1] === '9/5/9/3' && prices[2] === '12/6/12/4', prices.join('  '));
}
{
  const r = PZ.Run.newRun('econ', 0);
  r.floor = 2; r.essence = 100;
  const sh = PZ.Run.makeShrine(r);
  const paid = [];
  for (let i = 0; i < 4; i++) { const before = r.essence; PZ.Run.shrineReroll(r, sh); paid.push(before - r.essence); }
  check('each reroll at a shrine costs more than the last', paid.join(',') === '2,4,6,8', 'paid ' + paid.join(','));
  const next = PZ.Run.makeShrine(r);
  check('  and the next shrine starts over', PZ.Run.shrinePrice(r, 'shrineReroll', next) === 2);
  r.essence = 5;
  check('  a reroll you cannot afford is refused', !PZ.Run.shrineReroll(r, sh) && r.essence === 5);
}
{
  const r = PZ.Run.newRun('econ-g7', 7);
  r.floor = 10;
  check('Grave 7 prices still scale by act (perk 9 -> 18 in act 3)', PZ.Run.shrinePrice(r, 'shrinePerk') === 18, 'perk=' + PZ.Run.shrinePrice(r, 'shrinePerk'));
}

// ---------------------------------------------------------------- the act-2 twins: no squire farm after they fall
{
  const r = PZ.Run.newRun('twins', 0);
  r.floor = 8; r.carry = { body: 'brute', hp: 99, maxHp: 99, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  s.player.invuln = 1e9;
  const arrivals = (evs) => evs.filter((e) => e.type === 'summon' && !e.ally).length;
  const during = [];
  run(s, () => ({ wait: true }), () => s.t > 8, 4000, during); // let squires arrive
  for (const u of s.bossUnits) G.kill(s, u, s.player);
  const essAtDeath = s.stats.essence;
  const after = [];
  run(s, () => ({ wait: true }), () => s.t > 40, 6000, after);
  const alive = s.entities.filter((e) => e.alive && e.squire).length;
  check('twins: squires arrive during the fight', arrivals(during) > 0, 'arrived=' + arrivals(during));
  check('  once both fall, no more squires come', arrivals(after) === 0 && alive === 0 && s.portalOpen, 'arrived after=' + arrivals(after) + ' alive=' + alive);
  check('  and the stragglers scatter without paying essence', s.stats.essence === essAtDeath, 'essence ' + essAtDeath + ' -> ' + s.stats.essence);
}

summary('economy scenarios');
