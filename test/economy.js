// Economy scenarios (headless): shrine prices by act, escalating rerolls, no boss-floor essence farms.
// Usage: node test/economy.js
const { PZ, G, setup, enemy, run, check, summary } = require('./harness');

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

// ---------------------------------------------------------------- rares are rare, and cost more
{
  const r = PZ.Run.newRun('econ-rare', 0);
  r.floor = 2;
  check('in a shrine, a rare costs half again a common (act 1: 9 vs 6)', PZ.Run.shrinePrice(r, 'shrinePerk', null, 'entrance') === 9 && PZ.Run.shrinePrice(r, 'shrinePerk', null, 'hunger') === 6);
  let rare = 0, n = 0;
  for (let i = 0; i < 1500; i++) {
    const x = PZ.Run.newRun('rr' + i, 0);
    for (let fl = 1; fl <= 11; fl++) { x.floor = fl; for (const id of PZ.Run.makeDraft(x, 'draft')) { n++; if (PZ.PERK_BY_ID[id].rarity === 'rare') rare++; } }
  }
  check('about one draft card in ten is rare', rare / n > 0.06 && rare / n < 0.14, (100 * rare / n).toFixed(1) + '%');
  r.floor = 3;
  let sure = 0, extra = 0, m = 0;
  for (let i = 0; i < 300; i++) {
    const x = PZ.Run.newRun('econ-elite-' + i, 0);
    x.floor = 1 + (i % 11);
    const d = PZ.Run.makeDraft(x, 'draft-rare'), rares = d.filter((id) => PZ.PERK_BY_ID[id].rarity === 'rare').length;
    if (d.length === 3 && rares >= 1) sure++;
    extra += rares - 1; m += d.length - 1;
  }
  check('an elite floor offers a full draft, one card sure to be rare', sure === 300, sure + '/300');
  check("  its other cards are a normal draft's (mostly common)", extra / m < 0.15, (100 * extra / m).toFixed(1) + '% rare');
  const g7 = PZ.Run.newRun('econ-elite-g7', 7);
  const d7 = PZ.Run.makeDraft(g7, 'draft-rare');
  check('  at Grave 7 (drafts of 2): one rare and one more', d7.length === 2 && d7.some((id) => PZ.PERK_BY_ID[id].rarity === 'rare'), d7.join(','));
  const own = PZ.Run.newRun('econ-elite-own', 0);
  for (const p of PZ.PERKS) if (p.rarity === 'rare') PZ.Run.takePerk(own, p.id);
  check('  with every rare owned, it is still a full draft', PZ.Run.makeDraft(own, 'draft-rare').length === 3);
}
// ---------------------------------------------------------------- pacts
{
  const r = PZ.Run.newRun('econ-pact', 0);
  r.floor = 5;
  const offers = PZ.Run.makePact(r);
  check('a pact offers three bargains, each for a rare perk or a relic', offers.length === 3 && new Set(offers.map((o) => o.perk)).size === 3 && offers.every((o) => ['rare', 'relic'].includes(PZ.PERK_BY_ID[o.perk].rarity)), offers.map((o) => o.perk + '+' + o.curse).join(' '));
  let relics = 0, any = 0; const N = 3000, at = [0, 0, 0];
  for (let i = 0; i < N; i++) { const x = PZ.Run.newRun('econ-pact-' + i, 0); x.floor = 5; let k = 0; PZ.Run.makePact(x).forEach((o, j) => { if (PZ.PERK_BY_ID[o.perk].rarity === 'relic') { k++; at[j]++; } }); relics += k; if (k) any++; }
  check('  one in six is for a relic, in any place', Math.abs(relics / N / 3 - 1 / 6) < 0.02 && at.every((n) => Math.abs(n / N - 1 / 6) < 0.03), (100 * relics / N / 3).toFixed(1) + '% (' + at.join('/') + '), a pact with one or more ' + (100 * any / N).toFixed(0) + '%');
  const own = (list) => { const x = PZ.Run.newRun('econ-pact-own', 0); x.floor = 5; for (const p of list) PZ.Run.takePerk(x, p.id); return PZ.Run.makePact(x).map((o) => PZ.PERK_BY_ID[o.perk].rarity); };
  const noRelic = own(PZ.RELICS), noRare = own(PZ.PERKS.filter((p) => p.rarity === 'rare'));
  check('  with none of one kind left, the other fills in', noRelic.join() === 'rare,rare,rare' && noRare.join() === 'relic,relic,relic', noRelic.join() + ' | ' + noRare.join());
  check('  each bargain carries a different curse', new Set(offers.map((o) => o.curse)).size === offers.length);
  const e0 = r.essence; PZ.Run.refusePact(r);
  check('  refusing pays a little essence', r.essence === e0 + PZ.Run.refuseEssence(r, 'pactRefuseEssence') && r.essence > e0);
  const paid = (fn) => [1, 5, 9, 11].map((f) => { const x = PZ.Run.newRun('econ-refuse', 0); x.floor = f; const e = x.essence; PZ.Run[fn](x); return x.essence - e; }).join('/');
  check('refusing a pact or skipping a draft pays more each act (3, 5, 6)', paid('refusePact') === '3/5/6/6' && paid('skipDraft') === '3/5/6/6', paid('refusePact') + ' ' + paid('skipDraft'));
}
// ---------------------------------------------------------------- a shrine on floor 2
{
  // the essence in hand after floor 1, cleared or with one enemy left, against a common's price on floor 2
  let cleared = 0, left1 = 0, least = 99; const N = 300;
  for (let i = 0; i < N; i++) {
    const r = PZ.Run.newRun('econ-f2-' + i, 0), s = PZ.Run.beginFloor(r), b = r.bal;
    const kills = s.entities.filter((e) => e.team === 'enemy').length * b.essenceNormal, price = PZ.Run.shrinePrice(Object.assign({}, r, { floor: 2 }), 'shrinePerk');
    const all = r.essence + kills + b.cleanBonus; least = Math.min(least, all);
    if (all >= price) cleared++;
    if (r.essence + kills - b.essenceNormal >= price) left1++;
  }
  check('clear floor 1 and a floor 2 shrine always has a common in reach', cleared === N, cleared + '/' + N + ', least ' + least + ' essence');
  console.log('      (with one enemy left alive: ' + left1 + '/' + N + ')');
}

// ---------------------------------------------------------------- no essence from anything that keeps coming
{
  // Tithe used to pay for multi-kills of summoned rats (a caller farm)
  const s = setup('brute');
  PZ.Run.takePerk(s.run, 'tithe'); s.mods = s.run.mods;
  const caller = enemy(s, 'caller', 300, 0);
  const rats = [];
  for (let i = 0; i < 3; i++) rats.push(G.landRaise(s, G.summonRat(s, 700 + i * 10, 400, 'enemy', caller)));
  const e0 = s.stats.essence;
  for (const r of rats) G.kill(s, r, s.player);
  check('killing a caller\'s rats pays no essence, even with Tithe', s.stats.essence === e0, 'essence +' + (s.stats.essence - e0));
}
{
  const r = PZ.Run.newRun('mother', 0);
  r.floor = 4; r.carry = { body: 'brute', hp: 99, maxHp: 99, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  s.player.invuln = 1e9;
  const brood = () => s.entities.filter((e) => e.alive && e.body === 'rat');
  run(s, () => ({ wait: true }), () => s.t > 4 && brood().length > 0, 4000); // (a brood she raised: her own attacks can kill them)
  const rats = brood();
  const e0 = s.stats.essence;
  for (const x of rats) G.kill(s, x, s.player);
  check('the Ossuary Mother\'s rats leave husks but pay no essence', rats.length > 0 && s.stats.essence === e0 && s.husks.length >= rats.length, 'rats=' + rats.length + ' essence +' + (s.stats.essence - e0));
}

{
  // saves: whoever unlocked Black Bell (since replaced) finds Death Knell open
  const store = { 'possession.v1': JSON.stringify({ v: 2, meta: { open: { blackbell: true } }, codex: { perks: {} } }) };
  globalThis.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } };
  globalThis.document = globalThis.document || { getElementById: () => null };
  require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'src/ui.js'), 'utf8'), { filename: 'src/ui.js' });
  const d = PZ.UI.load();
  check('save migration: an unlocked Black Bell opens Death Knell', d.meta.open.knell === true && PZ.Meta.isOpen({ unlocks: d.meta.open }, 'knell'));
  // the volume sliders became a taper: old levels start over at half; once moved, they stay put
  store['possession.v1'] = JSON.stringify({ v: 2, settings: { volume: 1, music: 0.25 } });
  const d2 = PZ.UI.load();
  store['possession.v1'] = JSON.stringify({ v: 2, settings: { volume: 0.8, music: 0.3, taper: true } });
  const d3 = PZ.UI.load();
  check('save migration: old volumes reset to the new half-way, tapered ones kept', d2.settings.volume === 0.5 && d2.settings.music === 0.5 && d3.settings.volume === 0.8 && d3.settings.music === 0.3, JSON.stringify([d2.settings, d3.settings]));
}

{
  // every act's doors offer a shrine at least once, whatever doors you take
  let missing = 0, unstable = 0, badBoss = 0, owed = 0, walks = 0;
  for (const tier of [0, 1]) for (let i = 0; i < 300; i++) {
    const r = PZ.Run.newRun('doors-' + i, tier);
    const pick = new PZ.RNG('pick-' + tier + '-' + i);
    const offered = {};
    for (let f = 1; f < 12; f++) {
      r.lastType = PZ.Run.isBossFloor(f) ? 'boss' : r.nextType; // what endFloor/finishRestRoom leave behind
      const doors = PZ.Run.makeDoors(r);
      if (doors.join() !== PZ.Run.makeDoors(r).join()) unstable++;
      const next = f + 1;
      if (PZ.Run.isBossFloor(next) && doors.join() !== 'boss') badBoss++;
      if (doors.indexOf('shrine') >= 0) {
        if (PZ.Run.isBossFloor(next + 1) && !offered[PZ.Run.actOf(next)]) owed++;
        offered[PZ.Run.actOf(next)] = true;
      }
      PZ.Run.chooseDoor(r, pick.pick(doors));
    }
    for (const a of [1, 2, 3]) if (!offered[a]) missing++;
    walks++;
  }
  check('every act offers a shrine door at least once', missing === 0, missing + ' acts without one in ' + walks + ' runs');
  check('  the same floor always shows the same doors', unstable === 0, unstable + ' differed');
  check('  the floor before a boss still offers only the boss', badBoss === 0);
  check('  the guarantee steps in only sometimes', owed > 0 && owed < walks * 3, 'owed in ' + owed + ' of ' + walks * 3 + ' acts');
}

// ---------------------------------------------------------------- Second Look: the first 2 rerolls at each shrine are free
{
  const r = PZ.Run.newRun('econ-look', 0);
  r.floor = 2; r.essence = 100;
  PZ.Run.takePerk(r, 'secondlook');
  const sh = PZ.Run.makeShrine(r), paid = [];
  for (let i = 0; i < 5; i++) { const before = r.essence, stock = sh.stock.join(); PZ.Run.shrineReroll(r, sh); paid.push(before - r.essence); if (sh.stock.join() === stock) paid.push('same'); }
  check('Second Look: two free rerolls at a shrine, then the usual climb from its first price', paid.join(',') === '0,0,2,4,6', 'paid ' + paid.join(','));
  const next = PZ.Run.makeShrine(r);
  check('  the next shrine gives two free again', PZ.Run.shrinePrice(r, 'shrineReroll', next) === 0);
  const z = PZ.Run.newRun('econ-look-0', 0); z.floor = 2; z.essence = 0;
  PZ.Run.takePerk(z, 'secondlook');
  check('  free means free: with no essence at all', PZ.Run.shrineReroll(z, PZ.Run.makeShrine(z)) && z.essence === 0);
}
check('Bulwark is a common now', PZ.PERK_BY_ID.bulwark.rarity === 'common');

summary('economy scenarios');
