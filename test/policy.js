// Between-floor decision policy for the sim bot: drafts, doors, shrines, pacts, ossuary.
// BOTPICK=random keeps the old coin-flip behaviour; the default is this "smart" policy, which builds the
// way a thoughtful player does: chase resonances, fit forms to the bodies in use, mend when hurt, spend
// essence, take pacts only when the gift outweighs the curse.
const PZ = globalThis.PZ;

// Prior strength of each gift: floors gained when granted from the start (regular bot, Grave 0), times PSCALE so the
// thresholds below (skip 0.3, buy 0.7, pact 0.4) keep their meaning. Curses negative.
const PSCALE = 2;
const PRIOR = {
  // draftable perks: 2026-12-15, 3,600 runs with 6 to 8 random perks each (900 more for Overkill, Soul Leap, Chain Husk,
  // Gorge and Afterimage after they changed), shrunk toward the mean. Carrion is the old figure: the bot used to eat
  // every husk with it.
  clock: 1.46, secondskin: 0.84, swift: 0.82, masque: 0.82, ecto: 0.82, afterimage: 0.81, mercies: 0.81,
  wraith: 0.79, overkill: 0.75, ossify: 0.74, discord: 0.73, provoke: 0.73, bulwark: 0.72, freshblood: 0.71,
  executioner: 0.7, quick: 0.7, reach: 0.67, lingering: 0.64, juggernaut: 0.64, haunt: 0.63, spite: 0.6,
  lightstep: 0.6, retaliate: 0.6, ventriloquy: 0.58, riposte: 0.56, bloom: 0.53, momentum: 0.52, calm: 0.52,
  cleave: 0.51, tongue: 0.51, grudge: 0.5, pyre: 0.49, hunger: 0.47, skewer: 0.44, concussion: 0.44, pain: 0.43,
  carto: 0.43, lure: 0.42, leap: 0.41, payload: 0.4, ricochet: 0.4, carrion: 0.38, tithe: 0.37, standfast: 0.37,
  secondlook: 0.35, misdirect: 0.35, chain: 0.34, gore: 0.33, shrapnel: 0.33, volley: 0.33, embalm: 0.32,
  robber: 0.3, headhunter: 0.3, fresh: 0.29, vamp: 0.28, entrance: 0.19, restless: -0.05,
  // relics: the older measurement, each granted alone
  eternal: 1.82, lantern: 1.04, mirror: 0.94, throes: 0.93, heart: 0.89, thorns: 0.87, millstone: 0.66,
  knell: 0.57, pallbearer: 0.46, echo: 0.31, legion: 0.1,
  deadhands: 0.9, opengrave: 0.8, // (guesses: not measured yet)
  // curses: all mild for the bot; kept negative, so a bargain is still weighed as a cost
  marked: -0.1, leaden: -0.1, hollowbones: -0.1, baresoul: -0.1, hungryrot: -0.13, heavy: -0.24, brittle: -0.26,
  thinveil: -0.35,
};
for (const k in PRIOR) PRIOR[k] *= PSCALE;
// how much the bot parries, 0..1 (test/bot.js sets it from its persona; the legacy bot: BOTPARRY)
const parryUse = () => (globalThis.PZ_BOT ? globalThis.PZ_BOT.parryUse : process.env.BOTPARRY ? 1 : 0);
const parrying = () => parryUse() >= 0.5;
// TAGW=anchor:1.5,hopper:0.3 biases drafts and shrines toward (or away from) archetypes
const TAGW = {}; for (const kv of (process.env.TAGW || '').split(',').filter(Boolean)) { const [k, v] = kv.split(':'); TAGW[k] = +v; }

// The value of taking gift `id` now, for this run
function value(run, id) {
  const p = PZ.PERK_BY_ID[id];
  let v = PRIOR[id] !== undefined ? PRIOR[id] : p.rarity === 'rare' ? 1.2 : 0.8;
  if (p.parry && parryUse() === 0) v = 0.05; // nothing to a bot that never parries (the table was measured with one that does)
  if (id === 'leaden' && parrying()) v = -0.5; // and a slow parry hurts only one that does
  // Black Tongue: worth what turns bolts back for you (parries, Riposte, a Warden's shield), and more in a body that shoots
  const shoots = run.carry && PZ.BODIES[run.carry.body] && PZ.BODIES[run.carry.body].attack && PZ.BODIES[run.carry.body].attack.kind === 'shot';
  if (id === 'tongue') v = 0.3 + (parrying() ? 1.0 : 0) + (run.perks.indexOf('riposte') >= 0 ? 1.5 : 0) + (run.carry && run.carry.body === 'warden' ? 1.0 : 0) + (shoots ? 1.0 : 0);
  const ri = PZ.Run.resonanceInfo(run, id);
  if (ri && !ri.awake) v += ri.completes ? 3 : ri.have === 1 ? 0.8 : 0.3; // resonances are the big payoffs
  if (p.kind && id !== 'tongue') v *= PZ.Run.formFits(run, p) ? 1.3 : 0.6; // forms only matter in fitting bodies (Black Tongue: weighed above)
  if (p.tag === 'economy') v *= Math.max(0.2, 1 - (run.floor - 1) / (run.bal.floors - 1)); // essence matters less late
  if (TAGW[p.tag] !== undefined) v *= TAGW[p.tag];
  return v;
}

// The value of raising an owned perk by one level: part of the perk's own worth (UPGRADE: measured, where known),
// with no resonance progress in it. A form still wants a fitting body.
// Measured: one more level is worth about a tenth of the perk itself (haunt 1->2 +0.20, lingering +0.04, ricochet +0.07).
const UPGRADE = {
  lingering: 0.05, entrance: 0.05, masque: 0.05, bulwark: 0.07, haunt: 0.2, provoke: 0.05, ecto: 0.07,
  afterimage: 0.09, reach: 0.08, quick: 0.1, lightstep: 0.05, concussion: 0.05, executioner: 0.05, pyre: 0.05,
  cleave: 0.06, ricochet: 0.05, payload: 0.05, robber: 0.06,
};
for (const k in UPGRADE) UPGRADE[k] *= PSCALE;
function upgradeValue(run, id) {
  const p = PZ.PERK_BY_ID[id];
  let v = UPGRADE[id] !== undefined ? UPGRADE[id] : 0.1 * (PRIOR[id] !== undefined ? PRIOR[id] : 0.8);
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
      pact: 1.0 - 0.15 * run.curses.length, // three bargains (rare perks, now and then a relic), or essence to walk away
      // a crowd and its essence, a level on a perk you own, then a draft of 2 instead of 3; not for a hurt host
      ossuary: (f >= 0.6 ? 1.1 : f > 0 ? 0.6 : 0.2) + 0.6 * Math.max(0, ...PZ.Run.upgradable(run).map((id) => upgradeValue(run, id))),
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
