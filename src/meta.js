// Deeds: long-term goals that open natures, relics and palettes for future runs.
// observe() watches the floor's event stream (pure, sim-safe); settle() writes progress into the save.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  // reward kinds: nature | relic | palette (no reward = a mark in the codex)
  const DEEDS = [
    { id: 'crowded', name: 'Crowded House', hint: 'Possess 4 different bodies on one floor', goal: 4, reward: { kind: 'nature', id: 'wisp' } },
    { id: 'grudge', name: 'Old Grudge', hint: 'Finish 2 floors in a row in the same host', goal: 2, reward: { kind: 'nature', id: 'tether' } },
    { id: 'massacre', name: 'Massacre', hint: 'Kill 4 enemies yourself, each within 1.2 s of the last', goal: 4, reward: { kind: 'nature', id: 'gravebound' } },
    { id: 'mother', name: 'Broken Mother', hint: 'Kill the Ossuary Mother', goal: 1, reward: { kind: 'relic', id: 'echo' } },
    { id: 'lances', name: 'Opposite Hours', hint: 'Kill the Reaper and the Widow', goal: 1, reward: { kind: 'relic', id: 'knell' } },
    { id: 'gasp', name: 'Last Gasp', hint: 'Possess a husk with less than 0.25 s left', goal: 1, reward: { kind: 'palette', id: 'ash' } },
    { id: 'ascend', name: 'Ascension', hint: 'Kill the final boss', goal: 1, reward: { kind: 'palette', id: 'moss' } },
    { id: 'skewer', name: 'Skewered', hint: 'Kill 3 enemies with one dash attack', goal: 3, reward: { kind: 'palette', id: 'rust' } },
    { id: 'feast', name: "Puppeteer's Feast", hint: 'Have 8 enemies killed by other enemies on one floor', goal: 8, reward: { kind: 'palette', id: 'verdigris' } },
    { id: 'untouched', name: 'Untouched', hint: 'Finish an elite floor without being hit (rot doesn\'t count)', goal: 1, reward: { kind: 'palette', id: 'sepia' } },
    { id: 'rest', name: 'Laid to Rest', hint: 'Kill a revenant, a host from a past run', goal: 1, reward: { kind: 'palette', id: 'ecto' } },
    { id: 'guard', name: 'Unbroken Guard', hint: 'Parry 4 times in a row, each within 3 s of the last', goal: 4, reward: { kind: 'palette', id: 'phosphor' } },
  ];
  const DEED_BY_ID = {};
  const LOCKED = {}; // reward id -> deed
  for (const d of DEEDS) { DEED_BY_ID[d.id] = d; if (d.reward) LOCKED[d.reward.id] = d; }
  const GASP = 0.25;

  // run.deeds: progress this run. known: deeds already done in the save (no banner for those)
  function init(run, known) {
    run.deeds = { prog: {}, done: {}, queue: [], known: known || {} };
    run.bodyKills = {}; // kills made while wearing each body (codex record)
  }

  function progress(run, id, v) {
    const R = run.deeds, d = DEED_BY_ID[id];
    if (!(v > (R.prog[id] || 0))) return;
    R.prog[id] = v;
    if (v >= d.goal && !R.done[id]) { R.done[id] = true; if (!R.known[id]) R.queue.push(id); }
  }

  function observe(run, s, events) {
    if (!run || !run.deeds) return;
    const T = s.deedT || (s.deedT = { bodies: {}, n: 0, hit: false, kills: 0, lastKill: -99, puppet: 0 });
    for (const e of events) {
      switch (e.type) {
        case 'possess':
          if (!T.bodies[e.body]) { T.bodies[e.body] = true; T.n++; progress(run, 'crowded', T.n); }
          if (e.left !== null && e.left !== undefined && e.left < GASP) progress(run, 'gasp', 1);
          break;
        case 'land': if (e.player && e.kills) progress(run, 'skewer', e.kills); break;
        case 'hit': if (e.player) T.hit = true; break;
        case 'revenant': progress(run, 'rest', 1); break;
        case 'deflect': progress(run, 'guard', e.n); break; // n: the parry chain (each within 3 s of the last)
        case 'death':
          if (e.team !== 'enemy' || e.body === 'shade') break;
          // your own multi-kills, on the game's combo window (world time)
          if (e.byPlayer) {
            const host = s.player && s.player.body !== 'spirit' ? s.player.body : null;
            if (host) run.bodyKills[host] = (run.bodyKills[host] || 0) + 1;
            T.kills = s.t - T.lastKill <= s.bal.comboWindow ? T.kills + 1 : 1;
            T.lastKill = s.t;
            progress(run, 'massacre', T.kills);
          }
          if (e.byEnemy) progress(run, 'feast', ++T.puppet);
          break;
        case 'exit': {
          if (s.boss) progress(run, s.act === 1 ? 'mother' : s.act === 2 ? 'lances' : 'ascend', 1);
          if (s.type === 'elite' && !T.hit) progress(run, 'untouched', 1);
          const p = s.player;
          if (p && p.alive && p.body !== 'spirit') progress(run, 'grudge', s.hostFloors + 1);
          break;
        }
      }
    }
  }

  // Merge this run's progress into the save. Returns deeds newly completed (rewards opened).
  function settle(meta, run) {
    const fresh = [];
    if (!run.deeds) return fresh;
    for (const id in run.deeds.prog) {
      const d = DEED_BY_ID[id];
      const m = meta.deeds[id] || (meta.deeds[id] = { best: 0, done: false });
      m.best = Math.max(m.best || 0, Math.min(d.goal, run.deeds.prog[id]));
      if (!m.done && m.best >= d.goal) {
        m.done = true; fresh.push(id);
        if (d.reward) meta.open[d.reward.id] = true;
      }
    }
    return fresh;
  }

  // Your record in each body, kept across runs: worn, kills in it, deaths to it. Call once per finished run.
  function recordBodies(meta, run) {
    const st = meta.bodyStats;
    const get = (b) => st[b] || (st[b] = { possessed: 0, kills: 0, killedBy: 0 });
    for (const b of run.chain) if (PZ.BODIES[b] && b !== 'spirit') get(b).possessed++;
    for (const b in run.bodyKills || {}) get(b).kills += run.bodyKills[b];
    const k = run.outcome === 'dead' && run.autopsy && run.autopsy.killer;
    if (k && !k.own && PZ.ROSTER.indexOf(k.body) >= 0) get(k.body).killedBy++; // (not one of your own allies)
  }

  // Locks: run.unlocks null = everything open (daily and custom seeds)
  function isOpen(run, id) { return !LOCKED[id] || !run || !run.unlocks || !!run.unlocks[id]; }
  function metaOpen(meta, id) { return !LOCKED[id] || !!(meta && meta.open[id]); }
  function knownDone(meta) { const o = {}; for (const id in meta.deeds) if (meta.deeds[id].done) o[id] = true; return o; }

  function rewardText(d) {
    if (!d.reward) return '';
    const r = d.reward;
    if (r.kind === 'nature') return 'Nature: ' + PZ.NATURE_BY_ID[r.id].name;
    if (r.kind === 'relic') return 'Relic: ' + PZ.PERK_BY_ID[r.id].name;
    return 'Palette: ' + (PZ.PALETTES && PZ.PALETTES[r.id] ? PZ.PALETTES[r.id].name : r.id);
  }

  // Nearest unfinished multi-step deed, for the death screen: [score, text]
  function nearest(meta, run) {
    let best = null, bf = 0;
    for (const d of DEEDS) {
      if (d.goal < 2) continue;
      const m = meta.deeds[d.id];
      if (m && m.done) continue;
      const have = Math.max(m ? m.best : 0, run && run.deeds ? run.deeds.prog[d.id] || 0 : 0);
      if (have <= 0 || have >= d.goal) continue;
      const f = have / d.goal;
      if (f > bf) { bf = f; best = [5 + f, `${d.name}: ${have}/${d.goal}. ${d.hint}.`]; }
    }
    return best ? [best] : [];
  }

  // ------------------------------------------------------------------ revenants
  // Your last death returns as a crowned enemy on a later run. Recorded only for normal seeds.
  const SYL_A = ['Mo', 'Ve', 'I', 'Sa', 'Ka', 'Thu', 'O', 'Ne', 'Ri', 'Ash', 'Ul', 'Ce'];
  const SYL_B = ['ra', 'sk', 'lith', 'mne', 'dra', 'vel', 'ren', 'th', 'sa', 'gor', 'wen', 'mar'];
  function revenantName(seed) {
    const h = PZ.hashString(seed + '|revenant');
    return SYL_A[h % SYL_A.length] + SYL_B[(h >>> 8) % SYL_B.length];
  }
  function makeRevenant(run, runNo) {
    const a = run.autopsy;
    if (run.outcome !== 'dead' || !run.unlocks || run.deathFloor < 2 || !a || !a.host || a.cause === 'surrender') return null;
    const perks = run.perks.slice().sort((x, y) => (PZ.PERK_BY_ID[y].rarity === 'rare') - (PZ.PERK_BY_ID[x].rarity === 'rare')).slice(0, 3);
    return { name: revenantName(run.seed), body: a.host, elite: a.hostElite || null, floor: run.deathFloor, perks, runNo, tier: run.tier };
  }
  // The floor it walks: where you fell (never a boss floor, never floor 1), lingering 2 floors after
  function revenantFloor(rec) {
    let f = Math.max(2, rec.floor);
    if (PZ.Run.isBossFloor(f)) f -= 1;
    return f;
  }

  PZ.DEEDS = DEEDS;
  PZ.DEED_BY_ID = DEED_BY_ID;
  // boss entrances: how often each has played (the second sighting on gets the short cut)
  function introSeen(meta) { return Object.assign({}, meta.intros || {}); }
  function markIntro(meta, id) { const m = meta.intros || (meta.intros = {}); m[id] = (m[id] || 0) + 1; }

  PZ.Meta = { introSeen, markIntro, init, observe, settle, isOpen, metaOpen, knownDone, rewardText, nearest, LOCKED, makeRevenant, revenantFloor, revenantName, recordBodies };
})();
