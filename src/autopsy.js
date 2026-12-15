// Autopsy: what the death screen says. Pure functions of run + a snapshot taken at the moment of death,
// so the sim can run them too.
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
        // (the Necromancer's fight: whoever you were fighting; between two of them, no one was close to falling)
        const N = s.necro, h = N && (N.champ && N.champ.alive ? N.champ : N.phase >= 4 ? N.unit : null);
        if (!N || h) snap.bossLeft = { name: h ? B[h.body].name : s.bossName, frac: hp / Math.max(1, mx) };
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
  const steps = (d) => Math.max(1, Math.round(d / STEP_PX));

  // blows with a name of their own
  const NAMED = { 'the grave\'s hands': 'the Necromancer\'s grave hands', 'his lantern': 'the Necromancer\'s lantern' };

  function killerName(run, snap) {
    const k = snap.killer;
    if (k && k.revenant) return k.revenant + ', your revenant';
    if (k && k.how && NAMED[k.how]) return NAMED[k.how];
    if (k && k.how === 'the Widow') return 'the Widow';
    if (k && B[k.body]) {
      const bn = PZ.Game.nameOf(run.bal, k.body);
      if (B[k.body].boss) return 'the ' + bn.replace(/^The /, '');
      return k.own ? 'your own ' + eliteName(k.elite) + bn : an(eliteName(k.elite) + bn);
    }
    return snap.cause || 'the dark';
  }

  // the first line of the end screen: what killed you, and where
  function epitaph(run, snap) {
    if (run.outcome === 'victory') { const n = run.stats.possessions; return `You used ${n} host${n === 1 ? '' : 's'}.`; }
    if (!snap) return '';
    if (snap.cause === 'surrender') return `Abandoned on floor ${snap.floor}.`;
    return `Killed by ${killerName(run, snap)} on floor ${snap.floor}.`;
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
      if (snap.portal) { const n = steps(snap.portal.d); out.push([9, `The portal was open, ${n} step${n > 1 ? 's' : ''} away.`]); }
      if (snap.husk && snap.husk.d < 4 * STEP_PX) {
        const h = snap.husk, where = h.d < 25 ? 'within reach' : `${steps(h.d)} step${steps(h.d) > 1 ? 's' : ''} away`;
        out.push([8 - h.d / 60, `${an(bodyName(h.body))} husk was ${where}${h.left !== null ? `, with ${h.left.toFixed(1)} s left` : ''}.`]);
      }
    }
    if (run.outcome !== 'victory' && prev) {
      if (prev.best && run.deathFloor > prev.best) out.push([7, `Your deepest floor on this Grave.`]);
      else if (prev.best && run.deathFloor === prev.best - 1) out.push([6, `One floor short of your best (floor ${prev.best}).`]);
    }
    for (const e of extra || []) out.push(e);
    out.sort((a, b) => b[0] - a[0]);
    return out.slice(0, 3).map((x) => x[1][0].toUpperCase() + x[1].slice(1));
  }

  // What to try next time, by what killed you (one line for the death screen; '' when there is nothing to say)
  function tip(run, snap) {
    if (!snap || run.outcome === 'victory' || snap.cause === 'surrender') return '';
    const k = snap.killer, b = run.bal, P = run.parry;
    if (k && k.body === 'shade') return `Shades appear after ${b.dreadDelay} s. Kill the Keyholder sooner.`;
    if (k && k.how === 'the Widow') return 'The Widow moves when you stand still or aim away from her.';
    if (k && k.how === 'the grave\'s hands') return 'Grave hands strike only while time moves. Leave the rings first.';
    if (k && k.how === 'his lantern') return 'Pillars block the lantern\'s beam.';
    const kind = k && B[k.body] && B[k.body].attack ? B[k.body].attack.kind : '';
    if (kind === 'shot') return 'Parry a bolt as it glints to reflect it.';
    if (snap.husk && snap.husk.d < 2 * STEP_PX) return `Husks last ${b.huskTime} s. Stay near one when your host is low.`;
    if (!k) return '';
    if (P && P.press >= 4 && P.ok / P.press < 0.5) return `You landed ${P.ok} of ${P.press} parries. Press when the attacker glints.`;
    return '';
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

  PZ.Autopsy = { snapshot, epitaph, nearMisses, tip, morgue, chainText };
})();
