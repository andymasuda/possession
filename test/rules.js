// Scripted scenarios for the rules around a fight: glints, held parries, frenzy, named deaths, the numbers of the
// perks that were raised together, the ossuary's draft, the Graves. Usage: node test/rules.js
const { PZ, G, STEP, setup, enemy, run, remaining, has, check, grant, summary } = require('./harness');
const V = PZ.V, BASE = PZ.BALANCE_BASE;
const ids = (evs, type, id) => evs.filter((e) => e.type === type && (id === undefined || e.id === id));
const bossFloor = (floor, body) => {
  const r = PZ.Run.newRun('rules-' + floor, 0);
  r.floor = floor; r.nextType = 'boss'; if (body !== 'spirit') r.carry = { body, hp: 9, maxHp: 9, elite: null, rot: 0 };
  const s = PZ.Run.beginFloor(r);
  s.startPhase = false; if (body === 'spirit') s.husks.length = 0;
  return s;
};

// ---------------------------------------------------------------- glints
{
  // a bolt glints as it comes due, wherever it was loosed from
  const s = setup('brute'), a = enemy(s, 'archer', 420, 0), evs = [];
  G.beginAttack(s, a, Math.PI);
  let at = null;
  run(s, () => ({}), () => { if (at === null && has(evs, 'glint')) at = s.t; return s.player.hp < s.player.maxHp; }, 900, evs);
  const g = ids(evs, 'glint');
  check('a bolt from across the room glints once, in flight', g.length === 1 && g[0].bolt === true, g.length + ' glints');
  check('  ' + BASE.parryCueLead + ' s before it lands', at !== null && Math.abs(s.t - at - BASE.parryCueLead) < 0.04, (s.t - at).toFixed(3) + ' s');
}
{
  // point-blank, the archer itself glints, and its bolt doesn't glint again
  const s = setup('brute'), a = enemy(s, 'archer', 70, 0), evs = [];
  G.beginAttack(s, a, Math.PI);
  run(s, null, () => s.player.hp < s.player.maxHp, 900, evs);
  check('  from close by the archer glints instead, once', ids(evs, 'glint', a.id).length === 1 && ids(evs, 'glint').length === 1, ids(evs, 'glint').length + ' glints');
}
{
  const s = setup('brute'), a = enemy(s, 'archer', 420, 0), evs = [];
  G.spawnProj(s, a.x, a.y + 60, Math.PI, 420, 5, 1, 'enemy', a.id); // (it passes 60 px below you)
  run(s, null, () => s.t > 1.5, 900, evs);
  check('  one that will miss you does not', !has(evs, 'glint'));
}
{
  const s = setup('brute'), d = enemy(s, 'digger', 200, 0), evs = [];
  G.beginAttack(s, d, Math.PI);
  run(s, null, () => has(evs, 'hooked'), 900, evs);
  check('a Gravedigger\'s hook glints', ids(evs, 'glint').length === 1);
}
{
  // a glint answered in a person's time is a parry: click 0.2 s after it
  const s = setup('spirit'), a = enemy(s, 'archer', 420, 0), evs = [];
  G.beginAttack(s, a, Math.PI);
  let at = null;
  run(s, () => { if (at === null && has(evs, 'glint')) at = s.realT; return at !== null && s.realT - at >= 0.2 && s.realT - at < 0.21 ? { parry: true } : {}; }, () => has(evs, 'deflect') || s.outcome, 900, evs);
  check('  clicking 0.2 s after the glint parries it', has(evs, 'deflect') && !s.outcome);
}
{
  // the King's cleave: a line fixed at its start
  const at = (y) => {
    const s = bossFloor(12, 'brute'); s.entities = s.entities.filter((e) => e.isPlayer || e.body === 'necro'); s.arena.obstacles.length = 0;
    const h = G.makeEntity(s, 'kingRisen', 300, 400, 'enemy'), evs = []; h.scripted = true; h.cd = 99;
    const p = s.player; p.x = p.px = 520; p.y = p.py = 400;
    PZ.Bosses.kingBegin(s, h, 'cleave'); p.y = p.py = 400 + y;
    run(s, () => { p.invuln = 1; s.necro.boltT = s.necro.crowdT = 99; return {}; }, () => h.state !== 'windup', 900, evs);
    return ids(evs, 'glint', h.id).length;
  };
  check('the King\'s cleave glints if you stand in its line', at(0) === 1 && at(200) === 0, 'in it ' + at(0) + ', out of it ' + at(200));
}
{
  // the Widow's hands
  const s = bossFloor(8, 'brute'), [wk, st] = s.bossUnits, p = s.player, evs = [];
  wk.alive = false; st.wakeIn = 0; st.grabCd = 0; st.x = st.px = p.x + p.r + st.r + 20; st.y = st.py = p.y;
  run(s, null, () => has(evs, 'glint') || has(evs, 'grab'), 900, evs);
  check('the Widow\'s hands glint before they close', ids(evs, 'glint', st.id).length === 1 && !has(evs, 'grab'));
  run(s, (q, i) => (i === Math.round(0.2 / STEP) ? { parry: true } : {}), () => has(evs, 'grab'), 400, evs);
  check('  and a parry refuses them', has(evs, 'deflect') && p.alive && p.body === 'brute', 'body ' + s.player.body);
}

// ---------------------------------------------------------------- a parry pressed in frozen time
{
  const still = (s) => run(s, () => ({ wait: false }), () => s.timeScale < 0.01, 400);
  const s = setup('spirit'), evs = [];
  still(s);
  run(s, (q, i) => (i === 0 ? { wait: false, parry: true } : { wait: i > 12 }), () => has(evs, 'parry'), 60, evs);
  check('a parry pressed in frozen time waits, and goes live as the world moves', has(evs, 'parry') && !has(evs, 'toostill'));
  const s2 = setup('spirit'), ev2 = [];
  still(s2);
  run(s2, (q, i) => ({ wait: false, parry: i === 0 }), null, Math.round((BASE.parryHold + 0.2) / STEP), ev2);
  run(s2, null, null, 60, ev2);
  check('  but not for long: after ' + BASE.parryHold + ' s it is refused', has(ev2, 'toostill') && !has(ev2, 'parry'));
}

// ---------------------------------------------------------------- frenzy: a spirit is attacked more often, never faster
{
  // world seconds from the start of a wind-up (chosen by the enemy itself) to its strike
  const wind = (who, body, dx, act) => {
    const s = setup(who); s.act = act;
    const e = enemy(s, body, dx, 0), evs = []; e.cd = 0;
    let from = null, to = null;
    run(s, () => { s.player.invuln = 1; return {}; }, () => { if (from === null && e.state === 'windup') from = s.t; if (from !== null && e.state !== 'windup') to = s.t; return to !== null; }, 900, evs);
    return to === null ? NaN : to - from;
  };
  for (const [body, dx] of [['rat', 45], ['hound', 120], ['archer', 300], ['brute', 80]]) {
    const r = [1, 2, 3].map((act) => [wind('brute', body, dx, act), wind('spirit', body, dx, act)]);
    check('the ' + body + ' winds up for as long against a spirit as against a host', r.every(([h, sp]) => Math.abs(h - sp) < 0.02), r.map((x) => x.map((v) => v.toFixed(2)).join('/')).join('  '));
  }
  const boss = (who, floor, start) => { const s = bossFloor(floor, who), e = start(s); return e.atk.windup * e.wmul; };
  const king = (s) => { const h = G.makeEntity(s, 'kingRisen', 300, 400, 'enemy'); h.scripted = true; PZ.Bosses.kingBegin(s, h, 'cleave'); return h; };
  const reap = (s) => { const w = s.bossUnits.find((u) => u.body === 'waking'); w.enraged = true; PZ.Bosses.wakingBegin(s, w, 'reap'); return w; };
  check('  the Reaper\'s spin always outlasts the glint, even enraged', boss('spirit', 8, reap) > BASE.parryCueLead, boss('spirit', 8, reap).toFixed(2) + ' s');
  check('  so does a boss', boss('brute', 12, king) === boss('spirit', 12, king), boss('spirit', 12, king).toFixed(2) + ' s');
}
{
  // how much of a cooldown runs off in a world second
  const rate = (who, body, perk) => {
    const s = setup(who); if (perk) grant(s, perk);
    const e = enemy(s, body, 500, 0), t0 = s.t;
    run(s, null, () => s.t - t0 >= 1, 600);
    return (99 - e.cd) / (s.t - t0);
  };
  const near = (a, b) => Math.abs(a - b) < 0.01;
  check('while you are a spirit, enemy cooldowns run ' + BASE.spiritCdRate + ' times as fast', near(rate('brute', 'hound'), 1) && near(rate('spirit', 'hound'), BASE.spiritCdRate), rate('spirit', 'hound').toFixed(2));
  check('  (a Caller\'s doesn\'t: its Rats keep their pace)', near(rate('spirit', 'caller'), 1));
  check('  nor any, with Calm Dead', near(rate('spirit', 'hound', 'calm'), 1));
  // attackers at once: a ring of Brutes, all ready
  const most = (who, perk) => {
    const s = setup(who); if (perk) grant(s, perk);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, e = enemy(s, 'brute', Math.cos(a) * 95, Math.sin(a) * 95); e.cd = 0; }
    let n = 0;
    run(s, () => { s.player.invuln = 1; return {}; }, () => { n = Math.max(n, s.entities.filter((e) => e.alive && e.team === 'enemy' && (e.state === 'windup' || e.state === 'strike')).length); return s.t > 0.6; }, 600);
    return n;
  };
  const cap = BASE.maxAttackersBase + 1;
  check(BASE.spiritAttackers + ' more enemies attack a spirit at once; not with Calm Dead', most('brute') === cap && most('spirit') === cap + BASE.spiritAttackers && most('spirit', 'calm') === cap, [most('brute'), most('spirit'), most('spirit', 'calm')].join(' / '));
}

// ---------------------------------------------------------------- deaths with a name
{
  const dead = (floor, hit) => {
    const s = bossFloor(floor, 'spirit'); s.player.invuln = 0; hit(s);
    const run = s.run; run.outcome = 'dead'; run.autopsy = PZ.Autopsy.snapshot(s);
    return { run, s, text: PZ.Autopsy.epitaph(run, run.autopsy) };
  };
  const necro = (s) => s.necro.unit;
  const hands = dead(12, (s) => G.damage(s, s.player, 1, necro(s), 0, 1, 0, { cause: 'the grave\'s hands' }));
  check('the grave hands are named on the death screen', /by the Necromancer's grave hands/.test(hands.text), hands.text);
  const beam = dead(12, (s) => G.damage(s, s.player, 1, necro(s), 0, 1, 0, { cause: 'his lantern' }));
  check('  his lantern too', /the Necromancer's lantern/.test(beam.text), beam.text);
  const widow = dead(8, (s) => G.damage(s, s.player, 1, s.bossUnits[1], 0, 1, 0, { cause: 'the Widow' }));
  check('  and the Widow', /by the Widow/.test(widow.text), widow.text);
  const steed = dead(12, (s) => G.damage(s, s.player, 1, G.makeEntity(s, 'kingBeast', 300, 300, 'enemy'), 0, 1, 0, { atk: true }));
  check('  the steed is the King\'s Steed, not the King', /by the King's Steed/.test(steed.text) && steed.s.deathCause === 'The King\'s Steed', steed.text);
  check('  (in the old fight that body is the King)', G.nameOf({ finalBoss: 'king' }, 'kingBeast') === 'The Bone King');
  const own = dead(4, (s) => G.damage(s, s.player, 1, G.makeEntity(s, 'rat', 300, 300, 'ally'), 0, 1, 0, { atk: true }));
  check('  a blow from your own ally says so', /by your own Rat/.test(own.text), own.text);
  const meta = { bodyStats: {} };
  PZ.Meta.recordBodies(meta, own.run);
  check('    and is not counted as a death to Rats', !meta.bodyStats.rat || !meta.bodyStats.rat.killedBy);
}
{
  // a vengeful body's last bolts are its own, though it is gone
  const s = setup('spirit'), v = enemy(s, 'hound', 120, 0, 'vengeful');
  G.kill(s, v, null);
  check('a dead enemy\'s bolts remember whose they were', s.projs.length === 8 && s.projs.every((pr) => pr.srcBody === 'hound'), s.projs.map((pr) => pr.srcBody).join(','));
}

// ---------------------------------------------------------------- perks raised together
{
  const s = setup('brute'); grant(s, 'vamp'); s.player.hp = 1;
  const hp = [];
  for (let i = 0; i < 4; i++) { G.kill(s, enemy(s, 'rat', 300, 100 * i - 150), s.player); hp.push(s.player.hp); }
  check('Gorge: each kill of your host\'s heals it 1', hp.join() === '2,3,4,5', hp.join());
}
{
  const left = (hp, dx) => {
    const s = setup('spirit'); grant(s, 'chain');
    const e = enemy(s, 'brute', dx, 0); e.hp = hp;
    s.husks.push({ id: 900, body: 'rat', elite: null, x: 640, y: 400, facing: 0, r: 11, t: 2, max: 2 });
    G.possess(s, s.husks[0]);
    return e.alive;
  };
  check('Chain Husk kills an enemy with 3 HP, not 4, and only close by', !left(3, 150) && left(4, 150) && left(3, 400));
}
{
  const s = setup('spirit'); grant(s, 'swift', 'fresh');
  s.husks.push({ id: 900, body: 'rat', elite: null, x: 640, y: 400, facing: 0, r: 11, t: 2, max: 2 });
  G.possess(s, s.husks[0]);
  check('Swift Possession: ' + BASE.swiftGrace + ' s of grace; Fresh Start: ' + BASE.freshPause + ' s without rot', s.player.invuln === BASE.swiftGrace && s.player.rotPause === BASE.freshPause);
}
{
  // Stand Fast and Misdirect, off one parry
  const s = setup('brute'); grant(s, 'standfast', 'misdirect');
  const b = enemy(s, 'brute', 70, 0), p = s.player, o = enemy(s, 'brute', 70, 130); o.asleep = true;
  p.hp = 2; p.rot = 5; G.beginAttack(s, b, Math.PI);
  const evs = run(s, () => (remaining(b) < 0.06 ? { parry: true } : {}), () => p.parryHit, 600);
  check('Stand Fast: a host\'s parry heals it and starts its rot over', has(evs, 'deflect') && p.hp === 2 + BASE.standFastHeal && p.rot < 0.1, 'hp ' + p.hp + ' rot ' + p.rot.toFixed(2));
  check('Misdirect: what you parry fights its own for ' + BASE.misdirectTime + ' s', b.misdirected && Math.abs(b.provokeT - BASE.misdirectTime - BASE.parryStagger) < 0.1, 'provokeT ' + b.provokeT.toFixed(1));
  o.hp = o.maxHp; const hp0 = o.hp; G.damage(s, o, 1, b, 1, 0, 0, { atk: true });
  check('  with +' + BASE.misdirectDmg + ' damage', hp0 - o.hp === 1 + BASE.misdirectDmg, 'took ' + (hp0 - o.hp));
}
{
  const s = setup('brute'); grant(s, 'echo');
  const e = enemy(s, 'brute', 90, 0); e.maxHp = e.hp = 40; e.stunT = 99; e.anchored = true;
  run(s, (q, i) => ({ attack: i === 1, ax: 800, ay: 400 }), () => s.t > 1.5, 600);
  const lost = 40 - e.hp, own = s.player.atk.dmg;
  check('Echo: the ghost deals ' + BASE.echoDmg, lost === own + BASE.echoDmg, 'lost ' + lost + ' (your blow ' + own + ')');
}
{
  const r = PZ.Run.newRun('marked', 0), P = PZ.PERK_BY_ID, is = (id, tag, rarity) => P[id].tag === tag && P[id].rarity === rarity && (rarity === 'relic' ? PZ.RELICS : PZ.PERKS).indexOf(P[id]) >= 0;
  check('Momentum is a common Carnage perk, Black Tongue a rare Form perk for shots', is('momentum', 'carnage', 'common') && is('tongue', 'form', 'rare') && P.tongue.kind === 'shot');
  check('Gore is a rare Form perk for dashes, Long Reach a common one for every attack', is('gore', 'form', 'rare') && P.gore.kind === 'dash' && is('reach', 'form', 'common') && !P.reach.kind);
  const three = (...ids) => { const x = PZ.Run.newRun('res', 0); ids.forEach((id) => PZ.Run.takePerk(x, id)); return !!x.mods.resonant.carnage; };
  check('  so neither counts toward Reaper\'s Rhythm', three('executioner', 'quick', 'momentum') && !three('gore', 'quick', 'momentum') && !three('reach', 'quick', 'momentum'));
  check('Small Mercies is a rare Form perk, Riposte a common one', is('mercies', 'form', 'rare') && is('riposte', 'form', 'common'));
  check('Swift Possession is a common Hopper perk, Grand Entrance a rare one', is('swift', 'hopper', 'common') && is('entrance', 'hopper', 'rare'));
  {
    const s = setup('spirit'); grant(s, 'entrance'); const e = enemy(s, 'brute', 80, 0), hp = e.hp;
    s.husks.push({ id: 901, body: 'hound', elite: null, x: 640, y: 400, facing: 0, r: 14, t: 2, max: 2 });
    G.possess(s, s.husks[s.husks.length - 1]);
    check('  its shockwave deals 1 damage, and it has no levels', hp - e.hp === 1 && PZ.PERK_BY_ID.entrance.desc.indexOf('1 damage') > 0 && PZ.perkMax('entrance') === 1, 'dealt ' + (hp - e.hp));
  }
  check('Death Throes is a relic', is('throes', 'relic', 'relic'));
  check('Ossify and Stopped Clock are rares, Retaliate a common', is('ossify', 'anchor', 'rare') && is('clock', 'wraith', 'rare') && is('retaliate', 'anchor', 'common'));
  check('Ward and Quicksilver are gone', !P.ward && !P.quicksilver);
  const size = {}; for (const p of PZ.PERKS) if (PZ.RESONANCE[p.tag]) size[p.tag] = (size[p.tag] || 0) + 1;
  check('every archetype has 8 or 9 perks, so each resonance is about as easy to reach', Object.keys(PZ.RESONANCE).every((k) => size[k] === 8 || size[k] === 9), JSON.stringify(size));
  const rares = {}; for (const p of PZ.PERKS) if (p.rarity === 'rare') rares[p.tag] = (rares[p.tag] || 0) + 1;
  check('every archetype has 2 to 4 rares: none has most of them', Object.keys(PZ.RESONANCE).every((k) => rares[k] >= 2 && rares[k] <= 4), JSON.stringify(rares));
  check('Fresh Blood is Carnage, Concussion Wraith, Light Step Anchor', P.freshblood.tag === 'carnage' && P.concussion.tag === 'wraith' && P.lightstep.tag === 'anchor');
  PZ.Run.takePerk(r, 'marked');
  check('Marked adds 2 elites; Thin Veil takes 1.25 s off husks', r.mods.extraElites === 2 && (PZ.Run.takePerk(r, 'thinveil'), r.mods.huskTimeAdd === -1.25));
}

// ---------------------------------------------------------------- the ossuary
{
  const r = PZ.Run.newRun('oss', 0), d = PZ.Run.makeDraft(r, 'ossuary');
  check('an ossuary is followed by a draft of ' + BASE.ossuaryDraft, d.length === BASE.ossuaryDraft && new Set(d).size === d.length, d.join());
  check('  (the same one if asked again)', PZ.Run.makeDraft(r, 'ossuary').join() === d.join());
}

// ---------------------------------------------------------------- the Graves
{
  const b = (t) => PZ.balanceFor(t);
  check('Graves: husks first, then fewer bodies, then rot', b(1).huskTime === 1.8 && b(1).rotMul === 1 && b(2).startHusks === 2 && b(2).rotMul === 1 && b(3).rotMul === 1.25);
  const w = (t, k) => (k === 'act' ? b(t).windupMulByAct[2] / BASE.windupMulByAct[2] : b(t)[k] / BASE[k]);
  const all = (t, x) => ['act', 'kingWindupMul', 'reaperWindupMul'].every((k) => Math.abs(w(t, k) - x) < 1e-9);
  check('  wind-ups shorten in two steps: 8% at Grave 5, 15% from Grave 8, bosses and all', all(4, 1) && all(5, 0.92) && all(7, 0.92) && all(8, 0.85) && all(10, 0.85), w(10, 'act').toFixed(3));
  check('  every Grave changes something, and keeps what came before', PZ.TIERS.every((t, i) => !i || JSON.stringify(Object.assign(b(i), { tier: 0 })) !== JSON.stringify(Object.assign(b(i - 1), { tier: 0 }))) && b(10).draftSize === 2 && b(10).dreadDelay === 20 && b(10).finalHpMul === 1.25);
}

// ---------------------------------------------------------------- the words on screen: one term for each thing
{
  const texts = [];
  const add = (from, list, get) => { for (const o of list) for (const x of [].concat(get(o))) if (x) texts.push([from + ' ' + (o.id || o.name || ''), x]); };
  add('perk', PZ.PERKS.concat(PZ.RELICS, PZ.CURSES), (p) => (p.levels ? p.levels.map((l) => l.desc) : p.desc));
  add('resonance', Object.values(PZ.RESONANCE), (r) => r.desc);
  add('nature', PZ.NATURES, (n) => n.desc);
  add('deed', PZ.DEEDS, (d) => d.hint);
  add('grave', PZ.TIERS, (g) => g.desc);
  add('elite', Object.values(PZ.ELITES), (e) => e.desc);
  add('body', PZ.ROSTER.map((b) => PZ.BODIES[b]), (b) => b.desc);
  add('boss', [1, 2, 3].map((a) => ({ name: PZ.Bosses.NAMES[a], d: PZ.Bosses.DESCS[a] })), (b) => b.d);
  const USE = [ // [a word that drifted, the one to use]
    [/\bstrikes?\b|\bstruck\b/i, 'attack / hit'], [/\bbursts?\b/i, 'explode'], [/\bhurt\b(?! the Bone King| him)|\bsafe\b|\bgrace\b/i, 'hit / invulnerable'],
    [/\bslay|\bslain\b|\bfalls\b(?!, reach)/i, 'kill'], [/\bmend|\bpurge/i, 'heal / remove'], [/\bbare spirit|\bghost\b/i, 'spirit'], [/\brecharge/i, 'cooldown'],
    [/\bthe way\b/i, 'portal'], [/\bejects?\b|\bejection\b/i, 'your host dies'], [/\bfurther\b/i, 'farther'], [/\bsealed\b/i, 'locked'], [/—/, 'a full stop'],
  ];
  const bad = [];
  for (const [from, x] of texts) for (const [re, use] of USE) if (re.test(x)) bad.push(from + ': "' + x + '" (use ' + use + ')');
  check('descriptions use one term for each thing (' + texts.length + ' texts)', !bad.length, bad.join(' | '));
  const long = texts.filter(([, x]) => x.length > 150).map(([from, x]) => from + ' ' + x.length);
  check('  and none is longer than 150 letters', !long.length, long.join(', '));
}

{
  // Eternal Flame: the spirit survives one hit, then is invulnerable for 2 s; the next hit after that kills
  const s = setup('spirit'); grant(s, 'eternal');
  const e = enemy(s, 'rat', 60, 0), hit = () => G.damage(s, s.player, 1, e, -1, 0, 0, { atk: true });
  hit();
  check('Eternal Flame: your spirit survives a hit, and is invulnerable for 2 s', s.player.alive && s.player.invuln === 2 && s.outcome !== 'dead');
  hit();
  check('  a second hit inside those 2 s does nothing', s.player.alive);
  s.player.invuln = 0; hit();
  check('  once per run: the next one kills', !s.player.alive && s.outcome === 'dead');
  const b = setup('spirit'); G.damage(b, b.player, 1, enemy(b, 'rat', 60, 0), -1, 0, 0, { atk: true });
  check('  without it, the first hit kills', b.outcome === 'dead');
}

summary('rule scenarios');
