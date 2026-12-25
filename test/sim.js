// Headless simulator: seeded bot runs, invariant checks, balance report.
// Usage: node test/sim.js [runs=150] [tier=0]
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FILES = [
  'src/rng.js', 'src/vec.js', 'src/balance.js', 'src/data/bodies.js', 'src/data/perks.js', 'src/data/natures.js',
  'src/arena.js', 'src/physics.js', 'src/game.js', 'src/ai.js', 'src/data/bosses.js', 'src/data/necromancer.js', 'src/run.js',
  'src/autopsy.js', 'src/meta.js',
];
for (const f of FILES) vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
const PZ = globalThis.PZ;
const V = PZ.V;
const POLICY = require('./policy');
// tuning: BAL_<key>=<json> overrides any balance number (BAL_windupMulByAct=[0,1,0.75,0.5])
for (const k in process.env) if (k.startsWith('BAL_') && k.slice(4) in PZ.BALANCE_BASE) PZ.BALANCE_BASE[k.slice(4)] = JSON.parse(process.env[k]);
// KING_<key>=<json> overrides the Bone King's numbers (KING_crawl='{"speed":140,"revive":0.3}')
for (const k in process.env) if (k.startsWith('KING_') && k.slice(5) in PZ.Bosses.KING) PZ.Bosses.KING[k.slice(5)] = JSON.parse(process.env[k]);
// NECRO_<key>=<json> overrides the Necromancer's numbers (NECRO_knightHp=12)
for (const k in process.env) if (k.startsWith('NECRO_') && k.slice(6) in PZ.Necro.NECRO) PZ.Necro.NECRO[k.slice(6)] = JSON.parse(process.env[k]);
// WATCH_<key>=<json> overrides the Still's watching rule (WATCH_pace=0.5)
for (const k in process.env) if (k.startsWith('WATCH_') && k.slice(6) in PZ.Bosses.WATCH) PZ.Bosses.WATCH[k.slice(6)] = JSON.parse(process.env[k]);
// GRAB_<key> / BLINK_<key>=<json> override the Widow's reach and her flicker (GRAB_reach=24)
for (const k in process.env) if (k.startsWith('GRAB_') && k.slice(5) in PZ.Bosses.GRAB) PZ.Bosses.GRAB[k.slice(5)] = JSON.parse(process.env[k]);
for (const k in process.env) if (k.startsWith('BLINK_') && k.slice(6) in PZ.Bosses.BLINK) PZ.Bosses.BLINK[k.slice(6)] = JSON.parse(process.env[k]);
// BODY_<body>_<key>=<json> overrides a number of a body (BODY_mother_hp=55, BODY_brute_speed=140); BODY_<body>_atk_<key>
// one of its attack (BODY_rat_atk_windup=0.6)
for (const k in process.env) { const m = /^BODY_([A-Za-z]+)_(atk_)?([A-Za-z]+)$/.exec(k); if (m && PZ.BODIES[m[1]]) { const o = m[2] ? PZ.BODIES[m[1]].attack : PZ.BODIES[m[1]]; if (o && m[3] in o) o[m[3]] = JSON.parse(process.env[k]); } }
// SUMMARY=1: one JSON line at the end for test/lab.js (with the Necromancer's phases and the boss fight lengths)
if (process.env.SUMMARY) { process.env.NECROSTAT = process.env.NECROSTAT || '1'; process.env.BOSSTIME = process.env.BOSSTIME || '1'; }
// LV_<perk>=<number> sets that perk's number at every level (LV_reach=1.5), to try values: test/sweep.js uses it
for (const k in process.env) if (k.startsWith('LV_') && (PZ.PERK_BY_ID[k.slice(3)] || {}).levels) for (const l of PZ.PERK_BY_ID[k.slice(3)].levels) l.v = parseFloat(process.env[k]);
// same overrides as the ?parry...= URL params, from the environment (parryHost=false node test/sim.js)
for (const k in process.env) if (/^parry[A-Za-z]+$/.test(k) && k in PZ.BALANCE_BASE) { const v = process.env[k]; PZ.BALANCE_BASE[k] = v === 'true' ? true : v === 'false' ? false : parseFloat(v); }

const RUNS = parseInt(process.argv[2] || '150', 10);
const TIER = parseInt(process.argv[3] || '0', 10);
const STEP = PZ.BALANCE_BASE.step;
const FLOOR_LIMIT = 240; // world seconds before we call the bot stuck
const L = PZ.BALANCE_BASE.actLen, FLOORS = 3 * L; // floors per act (BAL_actLen=5 to try longer acts)

// ------------------------------------------------------------------ bot (test/bot.js)
const { makeBot } = require('./bot');

// ------------------------------------------------------------------ invariants
function checkInvariants(s, errors) {
  for (const e of s.entities) {
    if (!e.alive) continue;
    if (!isFinite(e.x) || !isFinite(e.y)) { errors.push('NaN position ' + e.body); continue; }
    if (e.x < -5 || e.y < -5 || e.x > s.arena.W + 5 || e.y > s.arena.H + 5) errors.push('out of bounds ' + e.body + ' ' + e.x.toFixed(0) + ',' + e.y.toFixed(0));
    if (!PZ.Physics.passesPillars(e)) {
      for (const ob of s.arena.obstacles) {
        if (ob.border) continue;
        if (V.pointInObstacle(ob, e.x, e.y, -3)) { errors.push('inside pillar ' + e.body); break; }
      }
    }
  }
}

// ------------------------------------------------------------------ run
// GRANT: perk ids granted at the start of every run (env PERKS=a,b or BUILD=<tag>); PERKS=quick:3 grants level 3
const GRANT = (process.env.PERKS ? process.env.PERKS.split(',') : []).concat(
  process.env.BUILD ? PZ.PERKS.filter((p) => p.tag === process.env.BUILD).map((p) => p.id) : []);
const EVC = {}; // event counters (do chain effects actually fire?)
const STILLC = {}; // STILLSTAT=1: the Still's grabs (by outcome and how it got close), damage to each twin by source, which falls first
const DEEDC = {}; // runs in which each deed was completed (catches unreachable deeds)
const DEEDH = {}; // DEEDHIST=1: best progress reached per run, per deed
const REV = { met: 0, slain: 0, gift: 0 };
const DOORC = {}; // doors taken
const UPC = { n: 0, seen: 0 }; // perks raised at ossuaries ("reach 2": times), their total, and ossuary doors seen
const HST = {};
const NST = {};
const BT = {}; // BOSSTIME: per act, boss fight lengths and phase turns in real seconds
let maxCombo = 0;
const SUM = { deep: [], realS: 0, essLeft: 0, offered: {}, taken: {}, perkRuns: {}, perkWins: {}, floorCauses: {} };
// TRACE=1: a hash of the floor every 120 steps (tools/watch.html?trace=1 prints the same, to find where two engines part)
function traceHash(s) { let h = 0; for (const e of s.entities) if (e.alive) h = (h * 31 + Math.round(e.x * 100) + Math.round(e.y * 100) * 7 + e.hp) | 0; return h; }
function playRun(seed, tier, opts) {
  opts = opts || {};
  // REVENANT=1: every run meets a fixed revenant (spawn, kill reward and draft gift coverage)
  const revenant = process.env.REVENANT ? { name: 'Testa', body: 'brute', elite: 'armored', floor: 3, perks: ['bloom', 'swift', 'quick'], runNo: 1, tier } : null;
  const run = PZ.Run.newRun(seed, tier, { nature: opts.nature || process.env.NATURE, revenant });
  for (const g of (opts.grant || GRANT)) {
    const [id, lv] = g.split(':');
    if (PZ.PERK_BY_ID[id] && run.perks.indexOf(id) < 0 && run.relics.indexOf(id) < 0) PZ.Run.takePerk(run, id);
    for (let k = 1; k < (lv || 1); k++) PZ.Run.upgradePerk(run, id);
  }
  const rng = new PZ.RNG(PZ.hashString(seed + '|bot'));
  // between-floor decisions: smart by default, BOTPICK=random for coin flips. DOORPREF=<type>: always take it.
  const pol = process.env.BOTPICK === 'random' ? POLICY.randomPolicy(rng) : POLICY.smart;
  // RELIC1=<id>: the relic taken after the first boss, whatever is offered (a fairer test of a relic than PERKS, from floor 1)
  let relic1 = process.env.RELIC1;
  if (relic1 && !(PZ.PERK_BY_ID[relic1] && PZ.PERK_BY_ID[relic1].rarity === 'relic')) throw new Error('RELIC1: no relic ' + relic1);
  const takeDraft = (kind) => {
    const d = PZ.Run.makeDraft(run, kind);
    if (!d.length) return;
    let id = pol.draft(run, d, kind);
    if (relic1 && kind === 'relic') { if (run.relics.indexOf(relic1) < 0) id = relic1; relic1 = null; }
    for (const o of d) SUM.offered[o] = (SUM.offered[o] || 0) + 1;
    if (id) SUM.taken[id] = (SUM.taken[id] || 0) + 1;
    if (id) PZ.Run.takePerk(run, id); else PZ.Run.skipDraft(run);
  };
  // STARTFLOOR=N: draft a build for floors 1..N-1 (relics on boss floors), then begin at floor N in a fresh host
  // STARTDRAFTS=k: k drafts per regular floor instead of 1 (a build stronger than it should be by then)
  if (process.env.STARTFLOOR) {
    const N = parseInt(process.env.STARTFLOOR, 10), K = parseInt(process.env.STARTDRAFTS || '1', 10);
    for (let fl = 1; fl < N; fl++) {
      run.floor = fl;
      if (PZ.Run.isBossFloor(fl)) takeDraft('relic'); else for (let k = 0; k < K; k++) takeDraft('draft');
      run.chain.push(rng.pick(PZ.ROSTER));
    }
    run.floor = N;
    const body = rng.pick(['brute', 'hound', 'archer', 'leech', 'lancer', 'warden']);
    run.carry = { body, hp: PZ.BODIES[body].hp, maxHp: PZ.BODIES[body].hp, elite: null, rot: 0 };
  }
  const errors = [];
  const log = { floors: [], hash: 0 };
  let guard = 0;
  while (!run.outcome && guard++ < 40) {
    // what a build looks like when it walks into each act (perks, relics)
    if ((run.floor === L + 1 || run.floor === 2 * L + 1 || run.floor === FLOORS) && !log['in' + run.floor]) { log['in' + run.floor] = 1; const B = BUILDIN[run.floor] || (BUILDIN[run.floor] = { n: 0, perks: 0, rares: 0, relics: 0, res: 0 }); B.n++; B.perks += run.perks.length; B.rares += run.perks.filter((id) => PZ.PERK_BY_ID[id].rarity === 'rare').length; B.relics += run.relics.length; B.res += Object.keys(PZ.buildMods(run.perks, run.relics, run.curses, run.nature).resonant).length; }
    const type = PZ.Run.isBossFloor(run.floor) ? 'boss' : run.nextType;
    if (type === 'shrine') {
      pol.shrine(run, PZ.Run.makeShrine(run));
      PZ.Run.finishRestRoom(run);
    } else if (type === 'pact') {
      const o = pol.pact(run, PZ.Run.makePact(run));
      if (o) PZ.Run.takePact(run, o); else PZ.Run.refusePact(run);
      PZ.Run.finishRestRoom(run);
    } else {
      if (type === 'ossuary') { // (its level comes before its crowd)
        const up = PZ.Run.makeOssuary(run);
        if (up.length) { const id = pol.ossuary(run, up); PZ.Run.upgradePerk(run, id); const k = id + ' ' + PZ.Run.perkLevel(run, id); UPC[k] = (UPC[k] || 0) + 1; UPC.n++; }
      }
      const s = PZ.Run.beginFloor(run);
      const bot = makeBot(s);
      let steps = 0;
      while (!s.outcome) {
        PZ.Game.step(s, bot(), STEP);
        PZ.Meta.observe(run, s, s.events);
        let hazard = false;
        for (const ev of s.events) { if (ev.type === 'spikes' || ev.type === 'crackburst') hazard = true; else if (ev.type === 'slam' && ev.id === s.player.id && !hazard) hazard = 'slam'; else if (ev.type === 'rot' && !hazard) hazard = 'rot'; }
        if (process.env.STILLSTAT && s.boss && s.act === 2) for (const ev of s.events) {
          if (ev.type === 'hit' && !ev.player) {
            const u = s.bossUnits.find((b) => b.id === ev.id);
            if (u) { const k = u.body + (ev.ff ? '<-enemy' : ev.byPlayer ? '<-you' : '<-other'); STILLC[k] = (STILLC[k] || 0) + ev.amount; }
          }
          if (!s.twinFirst && (!s.bossUnits[0].alive || !s.bossUnits[1].alive)) { s.twinFirst = true; const k = 'first down: ' + (!s.bossUnits[0].alive ? 'waking' : 'still'); STILLC[k] = (STILLC[k] || 0) + 1; }
          if (ev.type !== 'grab') continue;
          const st = s.bossUnits[1], k = (ev.torn ? 'torn' : 'miss') + (st.unseen ? '-unseen' : '-seen') + (s.timeScale < 0.3 ? '-still' : '-moving');
          STILLC[k] = (STILLC[k] || 0) + 1;
        }
        // NECROSTAT=1: when each of his phases begins (real s), and the damage you take in each
        if (s.necro && process.env.NECROSTAT) {
          const ns = s.nst || (s.nst = { at: { 1: 0 }, dmg: {} }), ph = Math.floor(s.necro.phase);
          for (const ev of s.events) {
            if (ev.type === 'bossphase' && !(ev.phase in ns.at)) { ns.at[ev.phase] = s.realT; if (ev.phase === 2) ns.reraised = s.necro.reraised || 0; }
            if (ev.type === 'hit' && ev.player) ns.dmg[ph] = (ns.dmg[ph] || 0) + ev.amount;
            // his carriers in the procession: who kills them (you, or his own dead and his soul-fire)
            if (ev.type === 'death' && ph === 1) { const c = s.entities.find((o) => o.id === ev.id); if (c && c.carrier !== undefined) { const k = ev.byPlayer ? 'you' : ev.byEnemy ? 'enemy' : 'other'; NST.carrierKills = NST.carrierKills || {}; NST.carrierKills[k] = (NST.carrierKills[k] || 0) + 1; } }
          }
        }
        // BOSSTIME=1: when each boss phase turns and when the boss falls, in real seconds from the floor's start
        if (process.env.BOSSTIME && s.boss) {
          const bt = s.bt || (s.bt = { ph: [], end: null });
          for (const ev of s.events) if (ev.type === 'bossphase') bt.ph.push([ev.title, s.realT]);
          if (bt.end === null && s.bossUnits && s.bossUnits.length && PZ.Bosses.allDead(s)) bt.end = s.realT;
        }
        for (const ev of s.events) {
          if (ev.type === 'eject') {
            let nd = 1e9; for (const h of s.husks) nd = Math.min(nd, V.dist(h.x, h.y, ev.x, ev.y));
            EJ.n++; EJ.nearSum += Math.min(nd, 1500); if (nd > 1400) EJ.none++;
            EJ.pending = s.t;
          } else if (ev.type === 'possess' && EJ.pending !== null && !ev.enemy) { EJ.recSum += s.t - EJ.pending; EJ.rec++; EJ.pending = null; }
          else if (ev.type === 'spiritdeath') { EJ.deaths++; EJ.pending = null; }
          else if (ev.type === 'hit' && ev.player) EJ.hitsTaken++;
          else if (ev.type === 'rot') EJ.rot++;
          if (ev.type === 'deflect' || ev.type === 'parry') EVC[ev.type] = (EVC[ev.type] || 0) + 1;
          // KINGSTAT=1: when each form of the Bone King begins, how he falls, and how the fight goes
          if (s.king) {
            if (ev.type === 'bossphase') HST['p' + ev.phase] = (HST['p' + ev.phase] || []).concat(s.t);
            if (ev.type === 'kingdeath') HST.end = (HST.end || []).concat(s.t);
            if (['guardbreak', 'poise', 'kneel', 'refuse', 'pillarbreak', 'beastdazed', 'crowned', 'crownrise', 'decree', 'kneelwave'].indexOf(ev.type) >= 0) HST[ev.type] = (HST[ev.type] || 0) + 1;
            if (ev.type === 'clang' && ev.ward) HST.ward = (HST.ward || 0) + 1;
            if (ev.type === 'possess' && s.player.royal) HST.royal = (HST.royal || 0) + 1;
            if (ev.type === 'hit' && ev.player) {
              HST.hits = (HST.hits || 0) + 1;
              // what hurt you, in which form (a bolt counts as its owner's current pattern; no source: a decree or crack)
              const hb = PZ.Game.entityById(s, ev.id, false) || s.player, src = hb.lastHitBy, f = 'f' + (s.king.crawl ? 4 : s.king.form);
              const key = !src ? (hazard === true ? 'decree/crack' : hazard || 'other') : src.bossUnit ? 'king:' + (src.pattern || '?') : src.royal ? 'royal' : src.levy ? 'levy' : src.body;
              const D = HST.dmg || (HST.dmg = {}), Df = D[f] || (D[f] = {});
              Df[key] = (Df[key] || 0) + ev.amount;
            }
          }
          if (ev.type === 'multikill' || ev.type === 'leap' || ev.type === 'reflect' || ev.type === 'echo' || ev.type === 'mark' || ev.type === 'reaper' || ev.type === 'knell' || (ev.type === 'blast' && ev.player)) EVC[ev.type] = (EVC[ev.type] || 0) + 1;
          if (ev.type === 'multikill' && ev.n > maxCombo) maxCombo = ev.n;
        }
        s.events.length = 0;
        steps++;
        if (process.env.TRACE && steps % 120 === 0) console.log('TRACE', run.floor, steps, traceHash(s));
        if (steps % 30 === 0) checkInvariants(s, errors);
        if (s.t > FLOOR_LIMIT || steps > FLOOR_LIMIT * 120 * 3) {
          if (process.env.DEBUG) {
            const p = s.player, inp = bot();
            const kh = s.king && s.bossUnits[0]; if (kh) console.log('KING', 't', s.t, 'realT', s.realT, 'hitStop', s.hitStop, 'slowmo', s.slowmoT, 'kneelT', s.kneelT, 'phaseT', s.phaseT, 'graceT', s.graceT, 'form', s.king.form, 'hp', kh.hp, '/', kh.maxHp, 'crawl', s.king.crawl, 'revived', s.king.revived, 'lastStand', kh.lastStand, 'hpFloor', kh.hpFloor, 'state', kh.state, kh.pattern, 'stun', kh.stunT, 'x', kh.x | 0, kh.y | 0, 'crown', JSON.stringify(s.king.crown));
            console.log('TIMEOUT', seed, 'floor', run.floor, type, p.body, p.x.toFixed(0), p.y.toFixed(0), 'v', p.vx.toFixed(1), p.vy.toFixed(1), 'ts', s.timeScale.toFixed(3), 'state', p.state, 'inp', JSON.stringify(inp), 'husks', s.husks.length, 'portal', s.portalOpen, 'husk', JSON.stringify(s.husks.map(h=>[h.body,h.x|0,h.y|0,h.t.toFixed(2),h.marked,h.infinite])), 'possT', s.possessT, 'enemies', s.entities.filter((e) => e.alive && e.team === 'enemy').map((e) => e.body + (e.asleep ? 'z' : '') + (e.keyholder ? 'K' : '')).join(','));
          }
          s.outcome = 'dead'; s.deathCause = 'TIMEOUT'; break;
        }
      }
      for (const e of s.entities) if (e.alive) log.hash = (log.hash * 31 + Math.round(e.x * 10) + Math.round(e.y * 10)) | 0;
      log.floors.push({ floor: run.floor, type, t: s.t, outcome: s.outcome });
      SUM.realS += s.realT;
      const fs_ = FS[run.floor] || (FS[run.floor] = { n: 0, t: 0, ej: 0, dmg: 0, enemies: 0, kills: 0, toll: 0 });
      fs_.n++; fs_.t += s.t; fs_.ej += s.stats.ejections; fs_.dmg += s.stats.damageTaken; fs_.kills += s.stats.kills; fs_.toll += s.dreadTolled ? 1 : 0;
      if (s.outcome === 'dead') run.autopsy = PZ.Autopsy.snapshot(s);
      // NECROSTAT=1: where the Necromancer's fights end (the phase you died, timed out or won in, and when)
      if (s.necro && process.env.NECROSTAT) {
        const k = (s.deathCause === 'TIMEOUT' ? 'timeout' : s.outcome === 'dead' ? 'died' : 'won') + ' in ' + Math.floor(s.necro.phase);
        NST[k] = (NST[k] || 0) + 1; NST.t = (NST.t || []).concat(s.t);
        const ns = s.nst, P = NST.ph || (NST.ph = { 1: [], 2: [], 3: [], 4: [], dmg: { 1: 0, 2: 0, 3: 0, 4: 0 }, n: 0, reraised: [] });
        if (ns) {
          P.n++;
          for (let ph = 1; ph <= 4; ph++) if (ns.at[ph + 1] !== undefined || (ph === 4 && s.outcome === 'exit')) P[ph].push((ns.at[ph + 1] !== undefined ? ns.at[ph + 1] : s.realT) - ns.at[ph]);
          for (const ph in ns.dmg) if (P.dmg[ph] !== undefined) P.dmg[ph] += ns.dmg[ph];
          if (ns.reraised !== undefined) P.reraised.push(ns.reraised);
        }
        if (s.deathCause === 'TIMEOUT') console.log('NECRO TIMEOUT phase', s.necro.phase, 'carriers', PZ.Necro.carriersAlive(s.necro), 'champ', s.necro.champ && s.necro.champ.body, s.necro.champ && s.necro.champ.hp, 'necro hp', s.necro.unit.hp, 'player', s.player.body, s.player.x | 0, s.player.y | 0, 'necro at', s.necro.unit.x | 0, s.necro.unit.y | 0);
      }
      if (process.env.BOSSTIME && s.boss && s.bt && s.deathCause !== 'TIMEOUT') {
        const A = BT[s.act] || (BT[s.act] = { won: [], died: [], ph: {}, order: [] }), won = s.bt.end !== null;
        (won ? A.won : A.died).push(won ? s.bt.end : s.realT);
        if (won) for (const [title, t] of s.bt.ph) { if (!A.ph[title]) { A.ph[title] = []; A.order.push(title); } A.ph[title].push(t); }
      }
      const r = PZ.Run.endFloor(run, s);
      if (r === 'dead' || r === 'victory') break;
      if (r === 'draft' || r === 'draft-rare' || r === 'relic' || r === 'ossuary') takeDraft(r); // (an ossuary: a smaller hand)
    }
    const doors = PZ.Run.makeDoors(run);
    const pref = process.env.DOORPREF;
    if (doors.indexOf('ossuary') >= 0) UPC.seen++;
    const door = pref && doors.indexOf(pref) >= 0 ? pref : pol.door(run, doors);
    DOORC[door] = (DOORC[door] || 0) + 1;
    PZ.Run.chooseDoor(run, door);
  }
  for (const id in run.deeds.done) DEEDC[id] = (DEEDC[id] || 0) + 1;
  if (run.revenant) { REV.met += run.revenant.pending ? 0 : 1; REV.slain += run.revenant.slain ? 1 : 0; REV.gift += run.revenant.gift && run.revenant.gift !== 'none' && run.perks.indexOf(run.revenant.gift) >= 0 ? 1 : 0; }
  if (process.env.DEEDHIST) for (const id in run.deeds.prog) { const h = DEEDH[id] || (DEEDH[id] = {}); const v = run.deeds.prog[id]; h[v] = (h[v] || 0) + 1; }
  // the death screen's text must build for every outcome
  const misses = PZ.Autopsy.nearMisses(run, run.autopsy, { best: 6, score: 1 }, []);
  log.autopsy = PZ.Autopsy.epitaph(run, run.autopsy) + (misses.length ? '  | ' + misses.join(' | ') : '');
  log.morgue = PZ.Autopsy.morgue(run);
  if (!log.autopsy || /undefined|NaN/.test(log.autopsy + log.morgue + PZ.Autopsy.tip(run, run.autopsy))) errors.push('autopsy text: ' + log.autopsy + ' / ' + log.morgue);
  return { run, errors, log };
}

const FS = {};
const BUILDIN = {};
const ACTS = { 1: { reach: 0, clear: 0 }, 2: { reach: 0, clear: 0 }, 3: { reach: 0, clear: 0 } };
const EJ = { n: 0, nearSum: 0, none: 0, pending: null, recSum: 0, rec: 0, deaths: 0, hitsTaken: 0, rot: 0 };
// determinism check (NODETERM=1 skips it)
if (!process.env.NODETERM) {
  const a = playRun('determinism-check', 0);
  const b = playRun('determinism-check', 0);
  const same = a.log.hash === b.log.hash && a.run.floor === b.run.floor && a.run.stats.kills === b.run.stats.kills;
  console.log('determinism:', same ? 'OK' : 'MISMATCH', a.log.hash, b.log.hash);
  if (!same) process.exitCode = 1;
}

// MEASURE=from:count (with SEEDBASE): play exactly those runs and print one JSON line: how deep each got (a win
// counts as one floor past the last). test/sweep.js splits big measurements into these.
// MIX=4-8 with MIXVALUES={"reach":[1.2,1.3,1.4],...}: each run starts with 4 to 8 of those perks, each at a random level.
if (process.env.MEASURE) {
  const [from, count] = process.env.MEASURE.split(':').map(Number), deep = [], mix = [];
  const VALS = process.env.MIX ? JSON.parse(process.env.MIXVALUES) : null;
  for (const id in VALS) PZ.PERK_BY_ID[id].levels = VALS[id].map((v) => ({ v, desc: '' }));
  let bad = 0;
  for (let i = from; i < from + count; i++) {
    const seed = 'm-' + (process.env.SEEDBASE || 'a') + '-' + i, opts = {};
    if (VALS) {
      const rng = new PZ.RNG(PZ.hashString(seed + '|mix')), ids = Object.keys(VALS);
      rng.shuffle(ids);
      opts.grant = ids.slice(0, rng.int(...process.env.MIX.split('-').map(Number))).map((id) => id + ':' + rng.int(1, VALS[id].length));
      mix.push(opts.grant.join(','));
    }
    const { run, errors } = playRun(seed, TIER, opts);
    deep.push(run.outcome === 'victory' ? FLOORS + 1 : run.deathFloor);
    if (errors.length || run.deathCause === 'TIMEOUT') bad++;
  }
  console.log('MEASURE ' + JSON.stringify({ deep, mix, bad, ups: UPC.n, seen: UPC.seen }));
  process.exit();
}

// PERKTEST=K: for every perk, K runs with it granted from the start vs K baseline runs
if (process.env.PERKTEST) {
  const K = parseInt(process.env.PERKTEST, 10);
  const measure = (grant) => {
    let floors = 0, sq = 0, wins = 0;
    for (let i = 0; i < K; i++) {
      try { const r = playRun('perk-' + i, TIER, { grant }).run, f = r.outcome === 'victory' ? FLOORS + 1 : r.deathFloor; floors += f; sq += f * f; if (r.outcome === 'victory') wins++; }
      catch (err) { console.log('CRASH', grant.join(','), err.stack.split('\n').slice(0, 3).join(' | ')); process.exitCode = 1; }
    }
    return { floor: floors / K, se: Math.sqrt(Math.max(0, sq / K - (floors / K) ** 2) / K), win: (100 * wins) / K };
  };
  const base = measure([]);
  console.log(`baseline: floor ${base.floor.toFixed(2)}  win ${base.win.toFixed(0)}%`);
  const rows = [];
  // PERKTEST_IDS=a,b limits the list (e.g. parry perks with BOTPARRY=1)
  const only = process.env.PERKTEST_IDS ? process.env.PERKTEST_IDS.split(',') : null;
  // (an id may name a level: PERKTEST_IDS=quick,quick:2,quick:3)
  for (const g of only || PZ.PERKS.concat(PZ.RELICS, PZ.CURSES).map((p) => p.id)) { const p = PZ.PERK_BY_ID[g.split(':')[0]]; if (!p) continue; const m = measure([g]); rows.push([g, p.tag, m.floor - base.floor, m.win, m.se]); }
  if (!only) for (const t in PZ.RESONANCE) { const ids = PZ.PERKS.filter((p) => p.tag === t).map((p) => p.id); const m = measure(ids); rows.push(['ALL ' + t, 'build', m.floor - base.floor, m.win, m.se]); }
  rows.sort((a, b) => b[2] - a[2]);
  for (const r of rows) console.log(`  ${r[0].padEnd(16)} ${r[1].padEnd(10)} ${(r[2] >= 0 ? '+' : '') + r[2].toFixed(2)} ±${(1.96 * Math.hypot(r[4], base.se)).toFixed(2)} floors   win ${r[3].toFixed(0)}%`);
  process.exit();
}

const t0 = Date.now();
const deaths = {}, causes = {}, byType = {};
const autopsySamples = [];
let wins = 0, possessions = 0, ejections = 0, essence = 0, errCount = 0, timeouts = 0, floorTime = 0, floorsPlayed = 0;
const errSamples = new Set();
for (let i = 0; i < RUNS; i++) {
  let res;
  // SEEDBASE: a different seed set; SEEDS=a,b: exactly these seeds (RUNS is then their count)
  const seed = process.env.SEEDS ? process.env.SEEDS.split(',')[i] : 'sim-' + (process.env.SEEDBASE ? process.env.SEEDBASE + '-' : '') + i;
  if (!seed) break;
  try { res = playRun(seed, TIER); }
  catch (err) { errCount++; errSamples.add('CRASH ' + err.stack.split('\n').slice(0, 3).join(' | ')); continue; }
  const { run, errors, log } = res;
  for (const e of errors) { errCount++; errSamples.add(e); }
  SUM.deep.push(run.outcome === 'victory' ? FLOORS + 1 : run.deathFloor);
  SUM.essLeft += run.essence || 0;
  for (const id of run.perks.concat(run.relics)) { SUM.perkRuns[id] = (SUM.perkRuns[id] || 0) + 1; if (run.outcome === 'victory') SUM.perkWins[id] = (SUM.perkWins[id] || 0) + 1; }
  if (run.outcome !== 'victory') { const fc = SUM.floorCauses[run.deathFloor] || (SUM.floorCauses[run.deathFloor] = {}); fc[run.deathCause] = (fc[run.deathCause] || 0) + 1; }
  // per act: runs that entered it, and runs that beat its boss (acts skipped by STARTFLOOR don't count)
  for (let a = 1; a <= 3; a++) {
    if (L * a < parseInt(process.env.STARTFLOOR || '1', 10)) continue;
    if (run.outcome === 'victory' || run.deathFloor >= L * a - L + 1) { ACTS[a].reach++; if (run.outcome === 'victory' || run.deathFloor > L * a) ACTS[a].clear++; }
  }
  if (run.outcome === 'victory') {
    wins++;
    // LISTWINS=1: the winning seeds (watch one: tools/watch.html?seed=<seed>, with the same NATURE and tier)
    if (process.env.LISTWINS) console.log('WIN', seed, 'perks:', run.perks.join(','), 'relics:', run.relics.join(','), 'possessions:', run.stats.possessions, 'kills:', run.stats.kills);
  } else {
    deaths[run.deathFloor] = (deaths[run.deathFloor] || 0) + 1;
    causes[run.deathCause] = (causes[run.deathCause] || 0) + 1;
    if (run.deathCause === 'TIMEOUT') timeouts++;
  }
  possessions += run.stats.possessions; ejections += run.stats.ejections; essence += run.stats.essence;
  for (const f of log.floors) { floorTime += f.t; floorsPlayed++; byType[f.type] = (byType[f.type] || 0) + 1; }
  if (i < 6) autopsySamples.push(log.autopsy, '    ' + log.morgue);
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\n${RUNS} runs at Grave ${TIER}${process.env.NATURE ? ' as ' + process.env.NATURE : ''} in ${secs}s`);
console.log('wins:', wins, `(${(100 * wins / RUNS).toFixed(1)}%)`, ' timeouts:', timeouts);
console.log('per act (cleared / entered):', [1, 2, 3].filter((a) => ACTS[a].reach).map((a) => `act ${a} ${ACTS[a].clear}/${ACTS[a].reach} (${(100 * ACTS[a].clear / ACTS[a].reach).toFixed(1)}%)`).join('  '));
for (const f in BUILDIN) { const B = BUILDIN[f]; console.log(`  build entering floor ${f}: ${(B.perks / B.n).toFixed(1)} perks (${((B.perks - B.rares) / B.n).toFixed(1)} common, ${(B.rares / B.n).toFixed(1)} rare), ${(B.relics / B.n).toFixed(1)} relics, ${(B.res / B.n).toFixed(2)} resonances (${B.n} runs)`); }
console.log('ACTS ' + JSON.stringify({ ACTS, BUILDIN, wins, runs: RUNS }));
console.log('death floor histogram:');
for (let f = 1; f <= FLOORS; f++) if (deaths[f]) console.log(`  floor ${String(f).padStart(2)}: ${'#'.repeat(Math.ceil(deaths[f] * 60 / RUNS))} ${deaths[f]}`);
const avgFloor = Object.entries(deaths).reduce((a, [f, n]) => a + f * n, 0) / Math.max(1, RUNS - wins);
console.log('avg death floor:', avgFloor.toFixed(2));
console.log('causes:', Object.entries(causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  '));
console.log('per run: possessions', (possessions / RUNS).toFixed(1), ' ejections', (ejections / RUNS).toFixed(1), ' essence', (essence / RUNS).toFixed(1));
console.log('avg floor world-time:', (floorTime / Math.max(1, floorsPlayed)).toFixed(1) + 's', ' rooms:', JSON.stringify(byType));
console.log(`ejections: ${EJ.n}  avg nearest husk ${(EJ.nearSum / Math.max(1, EJ.n)).toFixed(0)}  none-nearby ${EJ.none}  recovered ${EJ.rec} (avg ${(EJ.recSum / Math.max(1, EJ.rec)).toFixed(2)}s)  spirit deaths ${EJ.deaths}  hits taken ${EJ.hitsTaken}  rot ticks ${EJ.rot}`);
console.log('per floor: n  time  ejections  dmg  kills  tolled%');
for (let f = 1; f <= FLOORS; f++) { const x = FS[f]; if (!x) continue; console.log(`  ${String(f).padStart(2)}: ${String(x.n).padStart(3)}  ${(x.t / x.n).toFixed(1).padStart(5)}s  ${(x.ej / x.n).toFixed(2)}  ${(x.dmg / x.n).toFixed(1)}  ${(x.kills / x.n).toFixed(1)}  ${(100 * x.toll / x.n).toFixed(0)}%`); }
console.log('chain events:', JSON.stringify(EVC), ' best multi-kill:', maxCombo);
console.log('ossuaries: doors seen', UPC.seen, ' perks raised', UPC.n, `(${(UPC.n / RUNS).toFixed(2)} a run)`, ' ', Object.entries(UPC).filter(([k]) => k !== 'n' && k !== 'seen').sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => k + ': ' + v).join('  '));
console.log('doors taken:', Object.entries(DOORC).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join('  '), ' policy:', process.env.BOTPICK === 'random' ? 'random' : 'smart');
console.log('deeds (runs completing):', PZ.DEEDS.map((d) => `${d.id}:${DEEDC[d.id] || 0}`).join('  '));
if (process.env.NECROSTAT) {
  console.log('necro:', JSON.stringify(Object.assign({}, NST, { t: undefined, ph: undefined })), ' avg fight', (NST.t || []).reduce((a, b) => a + b, 0) / Math.max(1, (NST.t || []).length));
  const P = NST.ph;
  if (P) {
    const q = (a, f) => { if (!a.length) return '-'; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(f * b.length))].toFixed(1); };
    for (let ph = 1; ph <= 4; ph++) console.log(`  phase ${ph}: real s median ${q(P[ph], 0.5)}  p90 ${q(P[ph], 0.9)}  (${P[ph].length} cleared)  hp lost ${(P.dmg[ph] / Math.max(1, P.n)).toFixed(1)}/fight`);
    if (P.reraised.length) console.log('  carriers re-raised in the procession:', (P.reraised.reduce((a, b) => a + b, 0) / P.reraised.length).toFixed(2), 'per fight');
  }
}
if (process.env.KINGSTAT) {
  const avg = (a) => (a && a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) + 's (' + a.length + ')' : '-');
  console.log('king: risen at', avg(HST.p2), ' unthroned at', avg(HST.p3), ' crawls at', avg(HST.p4), ' falls at', avg(HST.end));
  console.log('  royal possessions', HST.royal || 0, ' ward clangs', HST.ward || 0, ' decrees', HST.decree || 0, ' KNEEL waves', HST.kneelwave || 0, ' knelt', HST.kneel || 0, ' refused', HST.refuse || 0);
  for (const f in HST.dmg || {}) console.log('  damage taken in ' + f + ':', Object.entries(HST.dmg[f]).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join('  '));
  console.log('  guard breaks', HST.guardbreak || 0, ' poise cracks', HST.poise || 0, ' pillars broken', HST.pillarbreak || 0, ' wall dazes', HST.beastdazed || 0, ' crown taken', HST.crowned || 0, ' crowned again', HST.crownrise || 0, ' hits taken', HST.hits || 0);
}
if (process.env.BOSSTIME) {
  const q = (a, f) => { if (!a.length) return '-'; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(f * b.length))].toFixed(0); };
  for (const act in BT) {
    const A = BT[act];
    console.log(`boss ${act}: won ${A.won.length}  length real s: p25 ${q(A.won, 0.25)}  median ${q(A.won, 0.5)}  p75 ${q(A.won, 0.75)}  |  died ${A.died.length}, median ${q(A.died, 0.5)}`);
    for (const title of A.order) console.log(`    ${title.padEnd(22)} at p25 ${q(A.ph[title], 0.25)}  median ${q(A.ph[title], 0.5)}  p75 ${q(A.ph[title], 0.75)}  (${A.ph[title].length} of ${A.won.length} wins)`);
  }
}
if (process.env.STILLSTAT) console.log('still grabs:', JSON.stringify(STILLC), ' ejections on the twins floor:', FS[8] ? (FS[8].ej / FS[8].n).toFixed(2) : '-');
if (process.env.REVENANT) console.log('revenant: met', REV.met, ' slain', REV.slain, ' gift taken', REV.gift);
if (process.env.DEEDHIST) for (const id in DEEDH) console.log('  ' + id.padEnd(10), JSON.stringify(DEEDH[id]));
console.log('autopsy samples:');
for (const a of autopsySamples) console.log('  ', a);
if (process.env.SUMMARY) {
  const reach = {}; for (const f in FS) reach[f] = FS[f].n;
  const necro = { fights: 0, died: {}, len: {} };
  for (const k in NST) { const m = /^(died|timeout|won) in (\d)$/.exec(k); if (!m) continue; necro.fights += NST[k]; if (m[1] !== 'won') necro.died[m[2]] = (necro.died[m[2]] || 0) + NST[k]; }
  if (NST.ph) for (let ph = 1; ph <= 4; ph++) necro.len[ph] = NST.ph[ph].map((x) => +x.toFixed(1));
  const bossT = {}; for (const a in BT) bossT[a] = BT[a].won.map((x) => +x.toFixed(0));
  console.log('SUMMARY ' + JSON.stringify({ runs: SUM.deep.length, wins, bad: errCount + timeouts, deep: SUM.deep, deaths, reach, causes, floorCauses: SUM.floorCauses, necro: necro.fights ? necro : undefined, bossT,
    realMin: +(SUM.realS / 60).toFixed(2), essLeft: SUM.essLeft, offered: SUM.offered, taken: SUM.taken, perkRuns: SUM.perkRuns, perkWins: SUM.perkWins }));
}
console.log('invariant errors:', errCount);
for (const e of [...errSamples].slice(0, 8)) console.log('  ', e);
if (errCount) process.exitCode = 1;
