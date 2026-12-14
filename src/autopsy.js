// Autopsy: what the death screen says. Pure functions of run + a snapshot taken at the moment of death,
// so the sim can run them too. Variants are picked from the seed, never Math.random.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const B = PZ.BODIES;
  const STEP_PX = 60; // one "step" in near-miss text

  // Taken in App.finishFloor while the dead floor is still in memory
  function snapshot(s) {
    const p = s.player;
    const snap = {
      floor: s.floor, type: s.type, boss: s.boss, cause: s.deathCause, killer: s.killer || null,
      host: s.prevBody || null, hostElite: s.prevElite || null,
      tolled: s.dreadTolled, keyholder: null, bossLeft: null, portal: null, husk: null,
    };
    for (const e of s.entities) {
      if (e.alive && e.keyholder && !e.def.boss) snap.keyholder = { hp: e.hp, maxHp: e.maxHp, body: e.body };
    }
    if (s.boss) {
      if (s.bossUnits && s.bossUnits.length) {
        let hp = 0, mx = 0;
        [hp, mx] = PZ.Bosses.bar(s);
        snap.bossLeft = { name: s.bossName, frac: hp / Math.max(1, mx) };
      }
    }
    if (s.portalOpen) snap.portal = { d: V.dist(p.x, p.y, s.arena.portal.x, s.arena.portal.y) };
    let best = null, bd = 1e9;
    for (const h of s.husks) { const d = V.dist(h.x, h.y, p.x, p.y); if (d < bd) { bd = d; best = h; } }
    if (best) snap.husk = { body: best.body, d: Math.max(0, bd - best.r - p.r), left: best.infinite || best.marked ? null : Math.max(0, best.t) };
    return snap;
  }

  const an = (w) => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
  const bodyName = (b) => (B[b] ? B[b].name : b);
  const eliteName = (el) => (el && PZ.ELITES[el] ? PZ.ELITES[el].name + ' ' : '');
  const pickV = (run, salt, arr) => arr[PZ.hashString(run.seed + '|' + salt) % arr.length];
  const steps = (d) => Math.max(1, Math.round(d / STEP_PX));

  const VERBS = {
    arc: ['cut down', 'struck down', 'torn apart'],
    dash: ['run through', 'skewered', 'caught mid-charge'],
    shot: ['shot down', 'pierced', 'picked off'],
    detonate: ['blown apart', 'scattered'],
    blast: ['crushed', 'flattened'],
    summon: ['overrun', 'swarmed'],
  };

  function killerPhrase(run, snap) {
    const k = snap.killer;
    if (k && k.revenant) return 'slain by the ghost of ' + k.revenant;
    if (k && k.body === 'shade') return pickV(run, 'shade' + snap.floor, ['caught by a Shade', 'found by a Shade', 'taken by a Shade']);
    if (k && B[k.body]) {
      const kind = B[k.body].attack ? B[k.body].attack.kind : 'arc';
      const verb = pickV(run, 'verb' + snap.floor, VERBS[kind] || VERBS.arc);
      const bn = bodyName(k.body);
      const who = B[k.body].boss ? (/^The /.test(bn) ? bn : 'the ' + bn) : an(eliteName(k.elite) + bn);
      return verb + ' by ' + who;
    }
    const c = snap.cause || 'the dark';
    if (c === 'surrender') return 'let go';
    return 'taken by ' + c;
  }

  function epitaph(run, snap) {
    if (run.outcome === 'victory') {
      const n = run.stats.possessions;
      return pickV(run, 'win', [
        `Walked out of the dark in ${n} borrowed bodies.`,
        `${n} bodies worn, and not one of them was yours.`,
        `Climbed out through ${n} bodies and left them all behind.`,
      ]);
    }
    if (!snap) return '';
    if (snap.cause === 'surrender') return `Let go on floor ${snap.floor}.`;
    let head = snap.host ? `Ejected from ${an(eliteName(snap.hostElite) + bodyName(snap.host))}` : 'Never found a body';
    head += ` on floor ${snap.floor}, and ${killerPhrase(run, snap)}`;
    let tail = '';
    if (snap.husk && snap.husk.d < 4 * STEP_PX) tail = ` while reaching for ${an(bodyName(snap.husk.body))}`;
    else if (snap.portal) tail = ' with the way already open';
    else if (snap.keyholder && snap.keyholder.hp <= 1) tail = ' one blow from killing the Keyholder';
    return head + tail + '.';
  }

  // Up to 3 "you were this close" lines, only from recorded data. prev = this Grave's record before this run.
  function nearMisses(run, snap, prev, extra) {
    const out = [];
    if (snap) {
      if (snap.keyholder && snap.keyholder.hp <= 2) out.push([10 - snap.keyholder.hp * 2, `The Keyholder had ${snap.keyholder.hp} HP left.`]);
      if (snap.bossLeft) {
        const b = snap.bossLeft;
        if (b.frac !== undefined && b.frac <= 0.3) out.push([9 - b.frac * 10, `${b.name} ${/^The .+s$|&/.test(b.name) ? 'were' : 'was'} at ${Math.max(1, Math.round(b.frac * 100))}%.`]);
      }
      if (snap.portal) { const n = steps(snap.portal.d); out.push([9, `The way was open, ${n} step${n > 1 ? 's' : ''} away.`]); }
      if (snap.husk && snap.husk.d < 4 * STEP_PX) {
        const h = snap.husk, where = h.d < 25 ? 'within reach' : `${steps(h.d)} step${steps(h.d) > 1 ? 's' : ''} away`;
        out.push([8 - h.d / 60, `${an(bodyName(h.body))} husk lay ${where}${h.left !== null ? `, with ${h.left.toFixed(1)} s left` : ''}.`]);
      }
    }
    if (run.outcome !== 'victory' && prev) {
      if (prev.best && run.deathFloor > prev.best) out.push([7, `Your deepest descent at this Grave.`]);
      else if (prev.best && run.deathFloor === prev.best - 1) out.push([6, `One floor short of your best (floor ${prev.best}).`]);
    }
    for (const e of extra || []) out.push(e);
    out.sort((a, b) => b[0] - a[0]);
    return out.slice(0, 3).map((x) => x[1][0].toUpperCase() + x[1].slice(1));
  }

  // After the final boss: one line of what follows (the Necromancer's, or the Bone King's with ?finalBoss=king)
  function epilogue(run) {
    if (run.bal.finalBoss === 'necro') return pickV(run, 'epilogue', [
      'His last breath was yours. You walk out in the only living body down here.',
      'The dead lie down for good. You walk out wearing the one who raised them.',
      'No one raises the dead now. You took the hand that did.',
    ]);
    return pickV(run, 'epilogue', [
      'The crown lies where it fell. No one kneels now.',
      'The dead got up, and did not kneel again.',
      'The bodies are returned. The spirit walks out alone.',
    ]);
  }

  function chainText(run) {
    const parts = run.chain.map((b) => (b === '✕' ? '✕' : bodyName(b).toLowerCase()));
    let txt = '';
    for (let i = 0; i < parts.length; i++) txt += parts[i] === '✕' ? '✕' : (i && parts[i - 1] !== '✕' ? '>' : '') + parts[i];
    return txt.length > 70 ? '…' + txt.slice(-69) : txt || 'spirit';
  }

  function morgue(run) {
    const end = run.outcome === 'victory' ? 'ascended' : 'floor ' + run.deathFloor + ' · ' + (run.deathCause || 'the dark');
    return ['POSSESSION', 'G' + run.tier, end, PZ.Run.score(run) + ' pts', chainText(run), 'seed ' + run.seed].join(' · ');
  }

  PZ.Autopsy = { snapshot, epitaph, nearMisses, morgue, chainText, epilogue };
})();
