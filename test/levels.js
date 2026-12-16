// Scripted scenarios for perk levels and the ossuary that raises them. Usage: node test/levels.js
// The numbers are read from data/perks.js, so tuning them doesn't break these.
const { PZ, G, setup, enemy, run, has, check, grant, summary } = require('./harness');
const R = PZ.Run, P = PZ.PERK_BY_ID;
const near = (a, b) => Math.abs(a - b) < 1e-6;
const val = (id, lv) => P[id].levels[lv - 1].v;
const raise = (s, id, lv) => { grant(s, id); for (let k = 1; k < lv; k++) R.upgradePerk(s.run, id); s.mods = s.run.mods; if (s.player.body !== 'spirit') G.computeAtk(s, s.player); };
const LEVELLED = PZ.PERKS.filter((p) => p.levels);
const newRun = (seed, perks) => { const r = R.newRun(seed, 0); for (const id of perks || []) R.takePerk(r, id); return r; };

// ---------------------------------------------------------------- the rules
{
  check('only commons have levels, 2 or 3 of them', LEVELLED.length > 0 && LEVELLED.every((p) => p.rarity === 'common' && p.levels.length >= 2 && p.levels.length <= 3), LEVELLED.length + ' perks');
  check('  each level has its own number and text', LEVELLED.every((p) => new Set(p.levels.map((l) => l.v)).size === p.levels.length && new Set(p.levels.map((l) => l.desc)).size === p.levels.length));
  check('  a perk\'s plain text is its level 1 text', LEVELLED.every((p) => p.desc === p.levels[0].desc && PZ.perkDesc(p.id, 2) === p.levels[1].desc));
}
{
  const r = newRun('lv', ['reach']);
  const m1 = r.mods.rangeMul, up = R.upgradePerk(r, 'reach');
  check('Long Reach II replaces I: its own number, not both', up && near(m1, val('reach', 1)) && near(r.mods.rangeMul, val('reach', 2)), m1 + ' -> ' + r.mods.rangeMul);
  check('  still one perk, and one step of resonance', r.perks.length === 1 && r.mods.tags.carnage === 1);
  for (let k = 2; k < PZ.perkMax('reach'); k++) R.upgradePerk(r, 'reach');
  check('  at its highest level it goes no further', !R.upgradePerk(r, 'reach') && R.perkLevel(r, 'reach') === PZ.perkMax('reach') && near(r.mods.rangeMul, val('reach', PZ.perkMax('reach'))));
  check('a perk you don\'t own can\'t be raised', !R.upgradePerk(r, 'quick') && r.perks.indexOf('quick') < 0 && near(r.mods.cdMul, 1));
  check('a perk without levels can\'t be raised', (() => { const x = newRun('lv', ['hunger']); return !R.upgradePerk(x, 'hunger') && R.upgradable(x).length === 0; })());
}

// ---------------------------------------------------------------- the ossuary
{
  const own = ['reach', 'quick', 'lingering', 'haunt', 'cleave', 'hunger', 'swift'];
  const a = newRun('oss', own), b = newRun('oss', own);
  a.floor = b.floor = 6;
  const o = R.makeOssuary(a), o2 = R.makeOssuary(b);
  check('an ossuary offers 3 of your perks that can rise', o.length === 3 && new Set(o).size === 3 && o.every((id) => own.indexOf(id) >= 0 && P[id].levels), o.join(','));
  check('  the same 3 for the same seed and picks', o.join() === o2.join());
  let seen = {};
  for (let i = 0; i < 40; i++) { const x = newRun('oss' + i, own); x.floor = 6; for (const id of R.makeOssuary(x)) seen[id] = 1; }
  check('  which 3 varies with the seed, never a perk without levels', Object.keys(seen).length === 5, Object.keys(seen).join(','));
  const one = newRun('oss', ['haunt', 'hunger']);
  check('  with one perk that can rise, it offers one', R.makeOssuary(one).join() === 'haunt');
  for (let k = 1; k < PZ.perkMax('haunt'); k++) R.upgradePerk(one, 'haunt');
  check('  and none once it is at its highest', R.makeOssuary(one).length === 0);
}
{
  // an ossuary is a crowd: more bodies than a combat floor, and more essence in them (averaged over 40 seeds)
  for (const floor of [2, 6, 10]) {
    const of = (type) => {
      let n = 0, ess = 0;
      for (let i = 0; i < 40; i++) {
        const r = newRun('crowd' + i, []); r.floor = floor; r.carry = { body: 'brute', hp: 3, maxHp: 5 };
        const s = PZ.Game.createFloor(r, type, r.carry);
        for (const e of s.entities) if (e.team === 'enemy') { n++; ess += e.elite ? s.bal.essenceElite : s.bal.essenceNormal; }
      }
      return [n / 40, ess / 40];
    };
    const c = of('combat'), o = of('ossuary'), el = of('elite');
    check('floor ' + floor + ': an ossuary is a crowd, worth more essence', o[0] > c[0] * 1.5 && o[1] > c[1] * 1.3, 'bodies ' + o[0].toFixed(1) + ' (combat ' + c[0].toFixed(1) + ', elite ' + el[0].toFixed(1) + '), essence ' + o[1].toFixed(1) + ' (' + c[1].toFixed(1) + ', ' + el[1].toFixed(1) + ')');
  }
  const r = newRun('hurt', ['reach']); r.floor = 6; r.currentType = 'ossuary'; r.carry = { body: 'brute', hp: 2, maxHp: 5 };
  const s = PZ.Game.createFloor(r, 'ossuary', r.carry); s.outcome = 'exit';
  check('  and it no longer heals your host', R.endFloor(r, s) === 'ossuary' && r.carry.hp === 2, r.carry.hp + '/5');
}
{
  // the perk is raised before the crowd: the fight has it, and the crowd is the same whatever you raise
  const enter = (id) => {
    const r = newRun('armed', ['quick', 'reach']); r.floor = 5; r.nextType = 'ossuary'; r.carry = { body: 'brute', hp: 5, maxHp: 5 };
    if (id) R.upgradePerk(r, id);
    const s = R.beginFloor(r);
    return { r, s, crowd: s.entities.filter((e) => e.team === 'enemy').map((e) => e.body + e.x + e.y).join() };
  };
  const plain = enter(null), q = enter('quick');
  check('a perk raised at the door is already stronger in the fight', q.s.type === 'ossuary' && q.s.mods.cdMul < plain.s.mods.cdMul, plain.s.mods.cdMul + ' -> ' + q.s.mods.cdMul);
  check('  and the crowd is the same whichever you raise', q.crowd === plain.crowd && plain.crowd === enter('reach').crowd);
  q.s.outcome = 'exit';
  check('  after it, a draft of 2 and no second level', R.endFloor(q.r, q.s) === 'ossuary' && R.makeDraft(q.r, 'ossuary').length === 2 && R.perkLevel(q.r, 'quick') === 2);
}
{
  const doorsSeen = (perks) => { let n = 0; for (let i = 0; i < 300; i++) { const r = newRun('door' + i, perks); r.floor = 5; if (R.makeDoors(r).indexOf('ossuary') >= 0) n++; } return n; };
  const none = doorsSeen([]), some = doorsSeen(['reach']);
  check('about a third of door choices have an ossuary, whatever you own (its door says if nothing can rise)', none > 70 && none < 130 && some > 70 && some < 130, none + ' and ' + some + ' of 300');
}
{
  // drafts, shrines and pacts offer new perks only
  const own = LEVELLED.map((p) => p.id);
  let bad = 0;
  for (let i = 0; i < 60; i++) {
    const r = newRun('new' + i, own); r.floor = 1 + (i % 11);
    const ids = R.makeDraft(r, 'draft').concat(R.makeDraft(r, 'draft-rare'), R.makeShrine(r).stock, R.makePact(r).map((o) => o.perk));
    bad += ids.filter((id) => own.indexOf(id) >= 0).length;
  }
  check('drafts, shrines and pacts never offer a perk you own', bad === 0, bad + ' offered');
}

// ---------------------------------------------------------------- the numbers, in play
{
  const atk = (body, id, lv) => { const s = setup(body); if (lv) raise(s, id, lv); return s.player.atk; };
  const b0 = atk('brute'), top = PZ.perkMax('reach');
  check('Long Reach: a brute\'s swing reaches further at each level', near(atk('brute', 'reach', 1).R, b0.R * val('reach', 1)) && near(atk('brute', 'reach', top).R, b0.R * val('reach', top)), b0.R + ' -> ' + atk('brute', 'reach', top).R.toFixed(0));
  check('Quickening: it recovers faster at each level', near(atk('brute', 'quick', 2).cd, b0.cd * val('quick', 2)), b0.cd + ' -> ' + atk('brute', 'quick', 2).cd.toFixed(2));
  check('Cleave: its arc widens', near(atk('brute', 'cleave', 2).half, Math.min(Math.PI * 0.95, b0.half * val('cleave', 2))));
  check('Payload: a bomb\'s blast widens', near(atk('bomb', 'payload', 2).R, atk('bomb').R * val('payload', 2)));
}
{
  const hit = (lv) => { const s = setup('rat'); if (lv) raise(s, 'executioner', lv); const br = enemy(s, 'brute', 60, 0); br.maxHp = 20; br.hp = 9; G.damage(s, br, 1, s.player, 1, 0, 0, { atk: true }); return 9 - br.hp; };
  check('Executioner: the bonus is the level\'s', hit(1) === 1 + val('executioner', 1) && hit(2) === 1 + val('executioner', 2), hit(0) + ' / ' + hit(1) + ' / ' + hit(2));
}
{
  const garde = (lv) => { const s = setup('rat'); raise(s, 'spite', lv); s.spiteReady = true; G.beginAttack(s, s.player, 0); return s.player.strikeBonus; };
  check('En Garde: the bonus is the level\'s, +2 then +3', garde(1) === 2 && garde(2) === 3, garde(1) + ', ' + garde(2));
}
{
  const provoke = (lv) => { const s = setup('rat'); raise(s, 'provoke', lv); const br = enemy(s, 'brute', 60, 0); G.damage(s, br, 1, s.player, 1, 0, 0, { atk: true }); return br.provokeT; };
  check('Provoke: the enemy turns for the level\'s time', near(provoke(1), val('provoke', 1)) && near(provoke(2), val('provoke', 2)), provoke(1) + ' s, ' + provoke(2) + ' s');
}
const huskAt = (s, body, dx, dy) => { const e = enemy(s, body, dx, dy || 0); G.kill(s, e, s.player); return s.husks[s.husks.length - 1]; };
{
  const swap = (id, lv, dy) => {
    const s = setup('brute'); raise(s, id, lv);
    huskAt(s, 'rat', 12);
    const br = enemy(s, 'brute', 0, dy); br.speed = 0; br.maxHp = br.hp = 20;
    run(s, (s, i) => (i === 1 ? { possess: true } : {}), () => s.player.body === 'rat', 20);
    return { lost: 20 - br.hp, p: s.player };
  };
  const h1 = swap('haunt', 1, 60), h2 = swap('haunt', 2, 60);
  check('Haunt: the host you leave explodes for the level\'s damage', h1.p.body === 'rat' && h1.lost === val('haunt', 1) && h2.lost === val('haunt', 2), h1.lost + ', ' + h2.lost);
  const e1 = swap('entrance', 1, 60), e2 = swap('entrance', 2, 60);
  check('Grand Entrance: the shockwave deals the level\'s damage', e1.lost === val('entrance', 1) && e2.lost === val('entrance', 2), e1.lost + ', ' + e2.lost);
  const m1 = swap('masque', 1, 300), m2 = swap('masque', 2, 300);
  check('Masquerade: the disguise lasts the level\'s time', Math.abs(m1.p.maskT - val('masque', 1)) < 0.1 && Math.abs(m2.p.maskT - val('masque', 2)) < 0.1, m1.p.maskT.toFixed(2) + ' s, ' + m2.p.maskT.toFixed(2) + ' s');
}
{
  const life = (lv) => { const s = setup('brute'); if (lv) raise(s, 'lingering', lv); return huskAt(s, 'rat', 300).max; };
  check('Lingering: husks last the level\'s time longer', near(life(1) - life(0), val('lingering', 1)) && near(life(2) - life(0), val('lingering', 2)), life(0) + ' / ' + life(1) + ' / ' + life(2) + ' s');
  const burn = (lv) => { const s = setup('brute'); raise(s, 'pyre', lv); huskAt(s, 'rat', 300); const br = enemy(s, 'brute', 300, 50); br.speed = 0; br.hp = br.maxHp = 20; run(s, null, () => s.t > s.bal.huskTime + 0.5, 2000); return 20 - br.hp; };
  check('Pyre: a fading husk bursts for the level\'s damage', burn(1) === val('pyre', 1) && burn(2) === val('pyre', 2), burn(1) + ', ' + burn(2));
}
{
  const bolt = (lv) => { const s = setup('archer'); raise(s, 'ricochet', lv); run(s, (s, i) => (i === 1 ? { attack: true, ax: 1000, ay: 400 } : { ax: 1000, ay: 400 }), () => s.projs.length > 0, 300); return s.projs[0] && s.projs[0].bounces; };
  // how far a bolt flies over open ground (the walls moved out of the way)
  const flight = (body, lv) => {
    const s = setup(body); if (lv) raise(s, 'ricochet', lv);
    s.arena.obstacles.length = 0;
    let pr = null, x0 = 0, far = 0;
    run(s, (s, i) => ({ ax: 5000, ay: 400, attack: i === 1 }), () => { if (!pr && s.projs.length) { pr = s.projs[Math.floor(s.projs.length / 2)]; x0 = pr.x; } if (pr) far = Math.max(far, pr.x - x0); return pr && !pr.alive; }, 4000);
    return far;
  };
  const share = (body, lv) => flight(body, lv) / flight(body, 0);
  check('  and a Hydra\'s quills fly 20%, 60%, then 100% further', [1.2, 1.6, 2].every((x, i) => Math.abs(share('quillback', i + 1) - x) < 0.03), [1, 2, 3].map((lv) => share('quillback', lv).toFixed(2)).join(' / '));
  check('  arrows too', Math.abs(share('archer', 1) - 1.2) < 0.03 && Math.abs(share('archer', 3) - 2) < 0.03, share('archer', 1).toFixed(2) + ' / ' + share('archer', 3).toFixed(2));
  check('  but not a Gravedigger\'s hook', Math.abs(share('digger', 3) - 1) < 0.01, share('digger', 3).toFixed(2));
  check('Ricochet: an arrow carries the level\'s bounces', bolt(1) === val('ricochet', 1) && bolt(2) === val('ricochet', 2), bolt(1) + ', ' + bolt(2));
}
{
  // (a body takes its speed when you enter it: raised between floors, as in play)
  const speed = (lv) => { const s = setup('brute'); if (lv) raise(s, 'lightstep', lv); huskAt(s, 'rat', 12); run(s, (s, i) => (i === 1 ? { possess: true } : {}), () => s.player.body === 'rat', 20); return s.player.speed; };
  check('Light Step: a host moves the level\'s share faster', near(speed(1), speed(0) * val('lightstep', 1)) && near(speed(2), speed(0) * val('lightstep', 2)), speed(0) + ' / ' + speed(1).toFixed(0) + ' / ' + speed(2).toFixed(0));
  const g = (lv) => { const s = setup('brute'); raise(s, 'afterimage', lv); G.kill(s, s.player, null, 'rot'); return s.player.invuln; };
  check('Afterimage: the grace lasts the level\'s time', near(g(1), val('afterimage', 1)) && near(g(2), val('afterimage', 2)), g(1) + ' s, ' + g(2) + ' s');
  const ec = (lv) => { const r = newRun('e', ['ecto']); for (let k = 1; k < lv; k++) R.upgradePerk(r, 'ecto'); return r.mods.spiritSpeedMul; };
  check('Ectoplasm: the spirit\'s speed is the level\'s', near(ec(1), val('ecto', 1)) && near(ec(2), val('ecto', 2)));
}
{
  const s = setup('brute'); raise(s, 'knell', 1); raise(s, 'concussion', 2);
  const rats = [0, 1, 2].map((i) => enemy(s, 'rat', 200, -60 + 60 * i)), far = enemy(s, 'hound', 120, 0);
  for (const r of rats) G.kill(s, r, s.player);
  check('Concussion: a stun lasts the level\'s time longer', Math.abs(far.stunT - s.bal.knellStun - val('concussion', 2)) < 0.01, (far.stunT || 0).toFixed(2) + ' s');
}
{
  const floor = (id, lv) => { const s = setup('brute'); raise(s, id, lv); s.player.hp = 1; s.outcome = 'exit'; R.endFloor(s.run, s); return s.run.carry; };
  const b1 = floor('bulwark', 1), b2 = floor('bulwark', 2);
  check('Bulwark: +1 max HP, and heals the level\'s amount', b1.maxHp === 6 && b1.hp === 1 + val('bulwark', 1) && b2.maxHp === 6 && b2.hp === 1 + val('bulwark', 2), b1.hp + '/' + b1.maxHp + ', ' + b2.hp + '/' + b2.maxHp);
  const pay = (lv) => { const s = setup('brute'); if (lv) raise(s, 'robber', lv); const e = enemy(s, 'rat', 60, 0, 'armored'), e0 = s.stats.essence; G.kill(s, e, s.player); return s.stats.essence - e0; };
  check('Grave Robber: an elite pays the level\'s essence more', pay(1) - pay(0) === val('robber', 1) && pay(2) - pay(0) === val('robber', 2), pay(0) + ' / ' + pay(1) + ' / ' + pay(2));
}
summary('perk level scenarios');
