// Between-floor decision policy for the sim bot: drafts, doors, shrines, pacts, ossuary.
// BOTPICK=random keeps the old coin-flip behaviour; the default is this "smart" policy, which builds the
// way a thoughtful player does: chase resonances, fit forms to the bodies in use, mend when hurt, spend
// essence, take pacts only when the gift outweighs the curse.
const PZ = globalThis.PZ;

// Prior strength of each gift (floors gained when granted from the start, from PERKTEST). Curses negative.
const PRIOR = {
  heart: 3.3, thorns: 2.8, lantern: 2.7, ward: 2.9, haunt: 2.8, mirror: 2.7, calm: 2.6, eternal: 2.6, freshblood: 2.4, discord: 2.1, echo: 2.1,
  lingering: 2.0, hunger: 0.6, secondskin: 2.0, mercies: 1.9, ecto: 1.8, afterimage: 1.8, provoke: 1.8, fresh: 1.6,
  ossify: 1.5, embalm: 1.5, wraith: 1.4, swift: 1.4, restless: 1.3, lure: 1.3, reach: 1.2, riposte: 1.2, ventriloquy: 1.2,
  gore: 1.2, momentum: 1.2, shrapnel: 1.1, bulwark: 1.1, grudge: 0.9, bloom: 0.9, pain: 0.9, chain: 0.85,
  cleave: 0.8, quick: 0.8, lightstep: 0.5, entrance: 0.7, overkill: 0.7, tithe: 0.6, concussion: 0.5, carto: 0.45,
  vamp: 0.4, executioner: 0.4, retaliate: 0.35, robber: 0.35, legion: 0, skewer: 0.2, ricochet: 0.3,
  volley: 0.4, knell: 0.5, standfast: 1.0, masque: 0.5, misdirect: 0.75, spite: 0.8, payload: 0.1,
  // the bot never leaps to a husk or sells a perk: worth little to it. Carrion (reworked 2026-12-14, the bot eats
  // now): PERKTEST=300 put it at -0.49 floors beside Hunger -0.28 and Restless +0.04, so it stays near Hunger
  carrion: 0.3, leap: 0.3,
  // curses, softened (2026-12): all mild for the bot now; kept negative, so a bargain is still weighed as a cost
  baresoul: -0.2, leaden: -0.1, heavy: -0.4, marked: -0.3, thinveil: -0.5, hollowbones: -0.3, hungryrot: -0.3, brittle: -0.7,
};
const parrying = () => !!process.env.BOTPARRY;
// TAGW=anchor:1.5,hopper:0.3 biases drafts and shrines toward (or away from) archetypes
const TAGW = {}; for (const kv of (process.env.TAGW || '').split(',').filter(Boolean)) { const [k, v] = kv.split(':'); TAGW[k] = +v; }

// The value of taking gift `id` now, for this run
function value(run, id) {
  const p = PZ.PERK_BY_ID[id];
  let v = PRIOR[id] !== undefined ? PRIOR[id] : p.rarity === 'rare' ? 1.2 : 0.8;
  if (p.parry && !parrying()) v = 0.05; // useless to a bot that never parries
  if (id === 'leaden' && parrying()) v = -0.5; // and a slow parry hurts only one that does
  // Black Tongue: worth what turns bolts back for you (parries, Riposte, a Warden's shield), and more in a body that shoots
  const shoots = run.carry && PZ.BODIES[run.carry.body] && PZ.BODIES[run.carry.body].attack && PZ.BODIES[run.carry.body].attack.kind === 'shot';
  if (id === 'tongue') v = 0.3 + (parrying() ? 1.0 : 0) + (run.perks.indexOf('riposte') >= 0 ? 1.5 : 0) + (run.carry && run.carry.body === 'warden' ? 1.0 : 0) + (shoots ? 1.0 : 0);
  const ri = PZ.Run.resonanceInfo(run, id);
  if (ri && !ri.awake) v += ri.completes ? 3 : ri.have === 1 ? 0.8 : 0.3; // resonances are the big payoffs
  if (p.kind) v *= PZ.Run.formFits(run, p) ? 1.3 : 0.6; // forms only matter in fitting bodies
  if (p.tag === 'economy') v *= Math.max(0.2, 1 - (run.floor - 1) / (run.bal.floors - 1)); // essence matters less late
  if (TAGW[p.tag] !== undefined) v *= TAGW[p.tag];
  return v;
}

// The value of raising an owned perk by one level: part of the perk's own worth (UPGRADE: measured, where known),
// with no resonance progress in it. A form still wants a fitting body.
const UPGRADE = {};
function upgradeValue(run, id) {
  const p = PZ.PERK_BY_ID[id];
  let v = UPGRADE[id] !== undefined ? UPGRADE[id] : 0.5 * (PRIOR[id] !== undefined ? PRIOR[id] : 0.8);
  if (p.kind) v *= PZ.Run.formFits(run, p) ? 1.3 : 0.6;
  if (p.tag === 'economy') v *= Math.max(0.2, 1 - (run.floor - 1) / (run.bal.floors - 1));
  return v;
}

function hostFrac(run) {
  const c = run.carry;
  return c && c.body && c.body !== 'spirit' ? c.hp / Math.max(1, c.maxHp) : 0;
}

const smart = {
  name: 'smart',
  draft(run, ids, kind) {
    let best = null, bv = -1e9;
    for (const id of ids) { const v = value(run, id); if (v > bv) { bv = v; best = id; } }
    // a weak hand: take the essence instead (never on relics)
    if (kind !== 'relic' && bv < 0.3) return null;
    return best;
  },
  door(run, doors) {
    const f = hostFrac(run), ess = run.essence;
    const perkCost = PZ.Run.shrinePrice(run, 'shrinePerk');
    const score = {
      combat: 1.0,
      elite: f >= 0.6 ? 1.2 : f > 0 ? 0.6 : 0.2, // a draft with a sure rare in it (and more essence), if you're fit for the fight
      shrine: (ess >= perkCost ? 0.6 + 0.12 * Math.floor(ess / perkCost) : 0.1) + (f > 0 && f < 0.6 ? 0.6 : 0) + (run.curses.length && ess >= PZ.Run.shrinePrice(run, 'shrinePurge') ? 0.5 : 0),
      pact: 1.0 - 0.15 * run.curses.length, // three bargains fitted to the build (one a relic), or essence to walk away
      // a light fight, a free heal and a level on a perk you own, instead of a new perk
      ossuary: 0.4 + 0.6 * Math.max(0, ...PZ.Run.upgradable(run).map((id) => upgradeValue(run, id))) + (f > 0 && f < 0.6 ? 0.5 : 0),
      boss: 99,
    };
    let best = doors[0], bs = -1e9;
    for (const d of doors) if ((score[d] || 0) > bs) { bs = score[d] || 0; best = d; }
    return best;
  },
  shrine(run, sh) {
    const f = hostFrac(run);
    if (f > 0 && f < 0.6) PZ.Run.shrineMend(run);
    // purge the worst curse if it really hurts
    const worst = run.curses.slice().sort((a, b) => value(run, a) - value(run, b))[0];
    if (worst && value(run, worst) <= -0.4) PZ.Run.shrinePurge(run, worst);
    // a poor offer: reroll while it's free (Second Look), or once with essence to spare
    const bestOffer = () => Math.max(...sh.stock.map((id) => (sh.bought[id] ? -9 : value(run, id))));
    while (sh.stock.length && bestOffer() < 1.0 && PZ.Run.shrinePrice(run, 'shrineReroll', sh) === 0) PZ.Run.shrineReroll(run, sh);
    if (sh.stock.length && bestOffer() < 1.0 && run.essence >= PZ.Run.shrinePrice(run, 'shrineReroll', sh) + PZ.Run.shrinePrice(run, 'shrinePerk')) PZ.Run.shrineReroll(run, sh);
    // buy what's worth it, best first
    for (const id of sh.stock.slice().sort((a, b) => value(run, b) - value(run, a))) if (value(run, id) >= 0.7) PZ.Run.shrineBuy(run, sh, id);
  },
  pact(run, offers) {
    let best = null, bv = 0.4; // only when clearly worth it
    for (const o of offers) { const v = value(run, o.perk) + value(run, o.curse); if (v > bv) { bv = v; best = o; } }
    return best;
  },
  ossuary(run, ids) { return ids.slice().sort((a, b) => upgradeValue(run, b) - upgradeValue(run, a))[0]; },
};

function randomPolicy(rng) {
  return {
    name: 'random',
    draft: (run, ids) => rng.pick(ids),
    door: (run, doors) => rng.pick(doors),
    shrine(run, sh) {
      if (run.carry && run.carry.body !== 'spirit' && run.carry.hp < run.carry.maxHp) PZ.Run.shrineMend(run);
      PZ.Run.shrineBuy(run, sh, sh.stock[0]);
      if (run.curses.length) PZ.Run.shrinePurge(run, run.curses[0]);
    },
    pact: (run, offers) => (offers.length && rng.chance(0.5) ? offers[0] : null),
    ossuary: (run, ids) => rng.pick(ids),
  };
}

module.exports = { smart, randomPolicy, value, upgradeValue, PRIOR, UPGRADE };
