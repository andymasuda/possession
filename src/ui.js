// DOM UI: HUD, banners, screens (title, tiers, draft, doors, shrine, pact, summary, settings, codex, pause).
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const B = PZ.BODIES;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ------------------------------------------------------------------ storage
  const KEY = 'possession.v1';
  const VERSION = 2;
  function defaults() {
    return {
      v: VERSION,
      settings: { palette: 'ink', shake: 1, reduceMotion: !!(globalThis.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches), fps: false, volume: 0.5, music: 0.5, taper: true, res: 'auto' },
      unlocked: 0, records: {}, codex: { bodies: {}, perks: {}, elites: {}, foes: {} }, runs: 0,
      // meta: deeds done/progress, rewards opened, best Grave won per nature, the waiting revenant,
      // your record in each body, bosses met and slain by act
      meta: { deeds: {}, open: {}, natureWins: {}, revenant: null, laidToRest: 0, lastNature: 'drifter', lastTier: 0, bodyStats: {}, bosses: {} },
    };
  }
  // Every object-valued default is merged one level deep, so keys added later survive old saves.
  function migrate(d) {
    const base = defaults();
    const out = Object.assign({}, base, d);
    for (const k in base) {
      const b = base[k];
      if (b && typeof b === 'object' && !Array.isArray(b)) out[k] = Object.assign(b, d[k] && typeof d[k] === 'object' ? d[k] : {});
    }
    if ((d.v || 1) < 2) {
      // v1 → v2: relics you have already met stay open when deed locks arrive
      for (const r of PZ.RELICS || []) if (out.codex.perks[r.id]) out.meta.open[r.id] = true;
    }
    // Black Bell was replaced by Death Knell (the Opposite Hours reward): whoever had the Bell opens the Knell
    if (out.meta.open.blackbell || out.codex.perks.blackbell) out.meta.open.knell = true;
    // the volume sliders became an audio taper (half way = the old 15%): old levels start over at half
    if (d.settings && !d.settings.taper) Object.assign(out.settings, { volume: 0.5, music: 0.5, taper: true });
    // a deed done before it had a reward (Skewered, Puppeteer's Feast, Untouched) opens that reward now
    for (const dd of PZ.DEEDS || []) if (dd.reward && out.meta.deeds[dd.id] && out.meta.deeds[dd.id].done) out.meta.open[dd.reward.id] = true;
    // renamed bodies (the Bomber is the Bomb, the Sapper the Bombardier): what you did with them carries over
    const M = out.meta, RENAMED = { bomber: 'bomb', sapper: 'bombardier' };
    for (const was in RENAMED) {
      for (const o of [out.codex.bodies, M.bodyStats]) if (was in o) { if (!(RENAMED[was] in o)) o[RENAMED[was]] = o[was]; delete o[was]; }
      if (M.revenant && M.revenant.body === was) M.revenant = Object.assign({}, M.revenant, { body: RENAMED[was] });
    }
    // a palette that was retired (Amber) falls back to the first one
    if (PZ.PALETTES && !PZ.PALETTES[out.settings.palette]) out.settings.palette = 'ink';
    delete out.settings.intros; // boss entrances lost their toggle: they always play
    out.v = VERSION;
    return out;
  }
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      return d ? migrate(d) : defaults();
    } catch (e) { return defaults(); }
  }
  function save(store) { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* private mode */ } }

  // ------------------------------------------------------------------ body icons (rendered from the rigs)
  const iconCache = {};
  function bodyIcon(body) {
    if (iconCache[body]) return iconCache[body];
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d', { willReadFrequently: true }); // (drawn once, then read back: keep it on the CPU)
    const def = B[body] || B.rat;
    const r = Math.min(26, 30 * 14 / Math.max(14, def.r * (body === 'lancer' || body === 'twin' ? 1.7 : 1.15)));
    const e = { id: -1, body, def, r, x: 48, y: 48, facing: 0, vx: 0, vy: 0, state: 'move', atk: null, dist: 0, speed: 1, st: 0 };
    const a = PZ.Rigs.createAnim(e);
    a.t = 1.3; a.facing.reset(body === 'lancer' || body === 'twin' ? -0.6 : -0.35); a.axis = 0;
    const x = body === 'lancer' || body === 'twin' ? 36 : 50;
    PZ.Rigs.updateAnim(a, e, x, 50, 0);
    a.facing.y = body === 'lancer' || body === 'twin' ? -0.6 : -0.35;
    if (a.chain) { for (let i = 0; i < 60; i++) PZ.Rigs.updateAnim(a, e, x, 50, 1 / 60); a.facing.y = body === 'lancer' || body === 'twin' ? -0.6 : -0.35; }
    a.stretch.y = 1; a.off.y = 0; a.lean.y = 0; a.pop.y = 1; a.bob = 0;
    PZ.Rigs.draw(ctx, a, e, { fill: '#fff', detail: '#000', outline: null, lw: 2 }, 1);
    // dark to transparent: the icon is used as a mask (one readback per body, then cached). Done on the finished
    // picture, so a line hidden under another part stays hidden.
    const img = ctx.getImageData(0, 0, 96, 96), d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i + 3] * d[i] / 255; d[i] = d[i + 1] = d[i + 2] = 255; }
    ctx.putImageData(img, 0, 0);
    iconCache[body] = c.toDataURL();
    return iconCache[body];
  }
  function glyphHTML(body, cls) {
    const u = bodyIcon(body);
    return `<span class="${cls || 'glyph'}" style="-webkit-mask-image:url(${u});mask-image:url(${u})"></span>`;
  }

  // ------------------------------------------------------------------ helpers
  const screen = () => $('screen');
  // 'deep' screens are text-heavy: the backdrop dims further so text never sits on bright pillar outlines
  function setScreen(html) { closePeek(); screen().innerHTML = html; PZ.UI.deep = html.indexOf('scr deep') >= 0; }
  function clear() { closePeek(); screen().innerHTML = ''; PZ.UI.deep = false; }

  // ------------------------------------------------------------------ build peek (Tab on non-combat screens)
  let peekOpen = false;
  function closePeek() { if (!peekOpen) return; peekOpen = false; $('peek').classList.add('hidden'); $('peek').innerHTML = ''; }
  function peek(app, on) {
    const want = on === undefined ? !peekOpen : on;
    if (!want || !app.run) { closePeek(); return; }
    const run = app.run, c = run.carry, el = $('peek');
    const host = c && c.body && c.body !== 'spirit'
      ? `${glyphHTML(c.body)}<b>${esc(B[c.body].name)}</b> ${c.hp} / ${c.maxHp} HP${c.elite ? ' · ' + esc(PZ.ELITES[c.elite].name) : ''}`
      : `${glyphHTML('spirit')}<b>Spirit</b> `;
    const facts = [`◆ ${run.essence}`, `floor ${run.floor}`];
    if (run.tier) facts.push('grave ' + run.tier);
    if (run.nature !== 'drifter') facts.push(esc(PZ.NATURE_BY_ID[run.nature].name.toLowerCase()));
    el.innerHTML = `<div class="scr deep peek-panel"><h2>Your build</h2>
      <div class="peek-host">${host}</div>
      <div class="sub dim">${facts.join(' · ')}</div>
      ${buildHTML(run, false) || '<div class="sub dim">no perks yet</div>'}
      ${parryLine(run)}
      <div class="sub dim">[Tab] close</div></div>`;
    el.classList.remove('hidden');
    el.onclick = (ev) => { if (!ev.target.closest('.peek-panel')) closePeek(); }; // click outside the panel to close
    peekOpen = true;
  }
  let hintOn = false;
  function peekHint(app, on) {
    if (on === hintOn) return;
    hintOn = on;
    const h = $('peek-hint');
    h.classList.toggle('hidden', !on);
    h.onclick = on ? () => peek(app, true) : null;
  }
  const ROMAN = ['', 'I', 'II', 'III'];
  const ROOM = {
    combat: { g: '✕', name: 'Combat', desc: 'Fight, then choose a perk.' },
    elite: { g: '✸', name: 'Elite', desc: 'A harder fight, then choose a perk. At least one is rare.' },
    shrine: { g: '△', name: 'Shrine', desc: 'Spend essence to buy perks, heal or remove curses.' },
    pact: { g: '☍', name: 'Pact', desc: 'Take a curse to gain a rare perk or a relic.' },
    ossuary: { g: '☠', name: 'Ossuary', desc: 'Upgrade a perk, fight a crowd, then choose a perk.' },
    boss: { g: '♛', name: 'Boss', desc: '' },
  };

  function bindKeys(handler) {
    const fn = (ev) => { if (handler(ev) === true) ev.preventDefault(); };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }
  // the number a key press means (by its place on the keyboard: AZERTY's number row types letters)
  function digit(ev) { const m = /^(?:Digit|Numpad)([1-9])$/.exec(ev.code || ''); return m ? +m[1] : parseInt(ev.key, 10); }
  // a screen's way out works once: a second press while it dissolves must not choose again
  function once(fn) { let done = false; return (...a) => { if (done) return; done = true; fn(...a); }; }
  let unbind = null;
  function keys(handler) { if (unbind) unbind(); unbind = handler ? bindKeys(handler) : null; }

  function tilt(el) {
    el.addEventListener('mousemove', (ev) => {
      const r = el.getBoundingClientRect();
      const x = (ev.clientX - r.left) / r.width - 0.5, y = (ev.clientY - r.top) / r.height - 0.5;
      el.style.transform = `perspective(700px) rotateY(${x * 14}deg) rotateX(${-y * 14}deg) translateY(-6px)`;
    });
    el.addEventListener('mouseleave', () => { el.style.transform = ''; });
  }

  // ------------------------------------------------------------------ HUD
  const hud = { hp: -1, max: -1, body: '', elite: '', ess: -1, status: '', floor: '', room: '', perks: '', dread: '', hint: '' };
  function showHUD(on) { $('hud').classList.toggle('hidden', !on); $('hint').classList.toggle('hidden', !on); if (!on) { $('bossbar').classList.add('hidden'); if (hud.bb) hud.bb.shown = false; } }
  function resetHUD() { lesson.until = 0; for (const k in hud) hud[k] = typeof hud[k] === 'number' ? -1 : ''; }

  // The rules the hint line teaches a newcomer as they come up (the first few runs): each once a run, for a few seconds
  const LESSONS = {
    possess: 'Kill the crowned Keyholder to open the portal',
    rot: 'Rot costs your host 1 HP every 9 s · swap to reset it',
    eject: 'Enemies now attack more often · reach a husk',
  };
  const lesson = { text: '', until: 0 };
  function teach(run, events) {
    const T = run.taught || (run.taught = {});
    for (const ev of events) {
      if (!LESSONS[ev.type] || T[ev.type]) continue;
      T[ev.type] = true;
      lesson.text = LESSONS[ev.type]; lesson.until = performance.now() + 7000;
    }
  }

  // canSkip: a boss's entrance is playing, and a press would end it. novice: one of your first runs (the controls show)
  function updateHUD(s, run, canSkip, novice) {
    const p = s.player;
    // body
    const body = p.body;
    if (hud.body !== body) {
      hud.body = body;
      $('hud-body').textContent = B[body].name.toUpperCase();
      const g = $('hud-glyph'); const u = bodyIcon(body);
      g.style.webkitMaskImage = g.style.maskImage = `url(${u})`;
    }
    const el = p.elite ? PZ.ELITES[p.elite].name : '';
    if (hud.elite !== el) { hud.elite = el; $('hud-elite').textContent = el; }
    // hp pips
    const hp = p.body === 'spirit' ? 1 : Math.max(0, p.hp), max = p.body === 'spirit' ? 1 : p.maxHp;
    if (hud.max !== max) {
      hud.max = max; hud.hp = -1;
      let h = '';
      for (let i = 0; i < max; i++) h += '<span class="pip"></span>';
      $('hud-hp').innerHTML = h;
    }
    if (hud.hp !== hp) {
      const pips = $('hud-hp').children;
      for (let i = 0; i < pips.length; i++) {
        const on = i < hp;
        const was = pips[i].classList.contains('on');
        pips[i].classList.toggle('on', on);
        if (on && !was && hud.hp >= 0) { pips[i].classList.remove('pop'); void pips[i].offsetWidth; pips[i].classList.add('pop'); }
        if (!on && was) { pips[i].classList.remove('lost'); void pips[i].offsetWidth; pips[i].classList.add('lost'); }
      }
      hud.hp = hp;
    }
    // status
    let st;
    if (p.body === 'spirit') st = s.startPhase ? 'choose a husk' : s.mods.calmDead ? 'one hit kills' : 'one hit kills · enemies attack more often';
    else if (s.mods.noSwap) st = 'can\'t swap' + (s.mods.carrion ? ' · E eats husks' : '');
    else st = s.swapCd > 0 ? `swap in ${Math.ceil(s.swapCd)} s` + (s.mods.carrion ? ' · E eats husks' : '') : 'swap ready'; // (Carrion: while it recharges, E on a husk eats it)
    if (hud.status !== st) { hud.status = st; $('hud-status').textContent = st; }
    // floor
    const fl = `FLOOR ${run.floor} / ${run.bal.floors} · ACT ${ROMAN[s.act]}`;
    if (hud.floor !== fl) { hud.floor = fl; $('hud-floor').textContent = fl; }
    const room = (s.boss ? (s.bossName || 'boss') + PZ.Bosses.label(s) : ROOM[s.type].name) + (run.tier ? ` · GRAVE ${run.tier}` : '') + (run.nature !== 'drifter' ? ' · ' + PZ.NATURE_BY_ID[run.nature].name.toUpperCase() : '');
    if (hud.room !== room) { hud.room = room; const h = $('hud-room'); h.textContent = room; h.classList.toggle('dim', !s.boss); } // (a boss's phase is told here, in full strength)
    // essence
    const ess = run.essence + s.stats.essence;
    if (hud.ess !== ess) { hud.ess = ess; $('hud-essence').textContent = '◆ ' + ess; }
    // dread
    let dr = '';
    if (!s.boss && !s.startPhase) {
      const delay = s.bal.dreadDelay + s.mods.dreadDelayAdd;
      if (s.dreadTolled) dr = '♪ SHADES';
      else { const left = Math.ceil(delay - s.floorTime); dr = left <= 20 ? `♪ ${left}` : ''; }
    }
    if (hud.dread !== dr) { hud.dread = dr; const d = $('hud-dread'); d.textContent = dr; d.classList.toggle('tolling', s.dreadTolled); }
    // perks
    if (hud.perks !== run.mods) { // (a new object whenever a perk, level, relic or curse changes)
      hud.perks = run.mods;
      let h = '';
      for (const t in PZ.RESONANCE) {
        const n = run.mods.tags[t] || 0;
        if (!n) continue;
        const R = PZ.RESONANCE[t], awake = n >= PZ.RES_AT;
        h += `<span class="res-chip${awake ? ' awake' : ''}" title="${PZ.TAG_NAME[t]} ${Math.min(n, PZ.RES_AT)}/${PZ.RES_AT} — ${esc(R.name)}: ${esc(R.desc)}">${PZ.TAG_GLYPH[t]}<b>${awake ? esc(R.name) : n + '/' + PZ.RES_AT}</b></span>`;
      }
      for (const id of run.relics) h += perkIco(id, 'relic');
      for (const id of run.perks) h += perkIco(id, '', PZ.Run.perkLevel(run, id));
      for (const id of run.curses) h += perkIco(id, 'curse');
      $('hud-perks').innerHTML = h;
    }
    // boss bar
    // (written only when something changes: DOM writes every frame cost style and layout work)
    const bb = $('bossbar');
    const BB = hud.bb || (hud.bb = { name: bb.querySelector('.boss-name'), fill: bb.querySelector('.boss-fill'), track: bb.querySelector('.boss-track'), cores: bb.querySelector('.boss-cores'), shown: null, label: null, w: null });
    if (s.boss) {
      if (BB.shown !== true) { bb.classList.remove('hidden'); BB.track.style.display = ''; BB.cores.innerHTML = ''; BB.shown = true; }
      const label = (s.bossName || '') + PZ.Bosses.label(s);
      if (label !== BB.label) { BB.name.textContent = label; BB.label = label; }
      const [hp, mx] = PZ.Bosses.bar(s);
      const w = (100 * hp / Math.max(1, mx)).toFixed(1) + '%';
      if (w !== BB.w) { BB.fill.style.width = w; BB.w = w; }
    } else if (BB.shown !== false) { bb.classList.add('hidden'); BB.shown = false; }
    // hint
    const spirit = p.body === 'spirit', bossOn = s.boss && !PZ.Bosses.allDead(s);
    let hint;
    if (s.intro) hint = canSkip ? '<kbd>Space</kbd> skip' : '';
    else if (s.startPhase) hint = novice ? 'Touch a husk to possess it · time moves only when you move' : '';
    else if (lesson.text && performance.now() < lesson.until && !bossOn) hint = lesson.text;
    else if (bossOn) {
      hint = s.act === 1 ? 'Her Rats leave husks' : s.act === 2 ? 'The Widow moves when you stand still or aim away from her' : PZ.Bosses.hint(s);
    } else if (s.portalOpen) hint = 'The portal is open';
    else if (s.dreadTolled) hint = 'Shades can\'t be killed · kill the Keyholder and leave';
    else if (!novice) hint = ''; // (the controls are in the pause menu)
    else if (spirit) hint = 'Touch a husk · <kbd>Right-click</kbd> parry';
    else hint = `<kbd>WASD</kbd> move · <kbd>Click</kbd> attack${s.bal.parryHost ? ' · <kbd>Right-click</kbd> parry' : ''}${s.mods.noSwap ? '' : ' · <kbd>E</kbd> swap'} · <kbd>Space</kbd> pass time`;
    if (hud.hint !== hint) { hud.hint = hint; $('hint').innerHTML = hint; $('hint').classList.toggle('over', !!s.intro); } // (over the letterbox)
  }
  function resTxt(run, id) {
    const ri = PZ.Run.resonanceInfo(run, id);
    if (!ri) return '';
    // what you have now, and what you would have: matches the HUD's count and the draft card's pips
    const tag = PZ.TAG_NAME[ri.tag].toLowerCase();
    if (ri.awake) return ` · ${tag}`;
    return ` · ${tag} ${ri.have}/${ri.need} → ${ri.have + 1}/${ri.need}${ri.completes ? ' · unlocks ' + esc(PZ.RESONANCE[ri.tag].name) : ''}`;
  }
  // a perk's name with its level (from the second up)
  const lvName = (id, lv) => esc(PZ.PERK_BY_ID[id].name) + (lv > 1 ? ' ' + ROMAN[lv] : '');
  // a perk that has levels: its level, and a mark for each one it can reach
  function levelHTML(id, lv) {
    const max = PZ.perkMax(id);
    if (max < 2) return '';
    let pips = '';
    for (let k = 1; k <= max; k++) pips += `<i class="${k <= lv ? 'on' : ''}"></i>`;
    return `<span class="b-lv" title="level ${lv} of ${max}">${ROMAN[lv]}<span class="res-pips">${pips}</span></span>`;
  }
  function perkIco(id, cls, lv) {
    const p = PZ.PERK_BY_ID[id];
    return `<span class="perk-ico ${cls}${lv > 1 ? ' lv' + lv : ''}" title="${lvName(id, lv)} — ${esc(PZ.perkDesc(id, lv))}${PZ.perkMax(id) > 1 ? ` (level ${lv || 1} of ${PZ.perkMax(id)})` : ''}">${PZ.TAG_GLYPH[p.tag] || '·'}</span>`;
  }
  function bumpEssence() {
    const e = $('hud-essence');
    e.classList.add('bump');
    requestAnimationFrame(() => requestAnimationFrame(() => e.classList.remove('bump')));
  }
  function essenceTarget() {
    const r = $('hud-essence').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  // ------------------------------------------------------------------ banners
  let bannerT = null;
  function banner(title, sub) {
    if (!title) return;
    const b = $('banner');
    b.querySelector('.b-title').textContent = title;
    b.querySelector('.b-sub').textContent = sub || '';
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    clearTimeout(bannerT);
    bannerT = setTimeout(() => b.classList.remove('show'), 2500);
  }
  function letterbox(on) { $('letterbox').classList.toggle('on', !!on); }

  // ------------------------------------------------------------------ screens
  function title(app) {
    const st = app.store;
    const hasDaily = true;
    setScreen(`
      <div class="scr title-wrap">
        <div class="logo">POSSESSION<span class="echo" aria-hidden="true">POSSESSION</span></div>
        <div class="tagline dim">every body is borrowed</div>
        <div class="menu">
          <button class="btn" data-a="begin">Descend</button>
          ${hasDaily ? '<button class="btn ghost" data-a="daily">Daily run</button>' : ''}
          <div class="seed-row"><input id="seed-in" maxlength="24" placeholder="seed (optional)" spellcheck="false" /><button class="btn ghost" data-a="seed">Go</button></div>
          <button class="btn ghost" data-a="codex">Codex</button>
          <button class="btn ghost" data-a="settings">Settings</button>
        </div>
      </div>
      <div class="foot dim">${st.runs} runs · ${Object.values(st.records).reduce((a, r) => a + (r.wins || 0), 0)} wins${st.unlocked ? ' · grave ' + st.unlocked + ' unlocked' : ''}${st.meta.revenant ? ` · revenant near floor ${PZ.Meta.revenantFloor(st.meta.revenant)}` : ''}</div>`);
    // first-time players go straight in; once there's a choice to make, the prepare screen asks it
    const go = (seed) => {
      const choice = st.unlocked > 0 || PZ.NATURES.some((n) => n.id !== 'drifter' && PZ.Meta.metaOpen(st.meta, n.id));
      if (choice) prepare(app, (tier, nature) => app.startRun(seed, tier, { nature }));
      else app.startRun(seed, 0, { nature: 'drifter' });
    };
    screen().onclick = (ev) => {
      const a = ev.target.closest('[data-a]'); if (!a) return;
      const act = a.dataset.a;
      if (act === 'begin') go(null);
      if (act === 'daily') app.startRun(PZ.dailySeed(), 0, { nature: 'drifter' });
      if (act === 'seed') go(($('seed-in').value || '').trim() || null);
      if (act === 'codex') codex(app);
      if (act === 'settings') settings(app, () => title(app));
    };
    $('seed-in').addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') go(($('seed-in').value || '').trim() || null); });
    keys((ev) => { if (ev.key === 'Enter' && document.activeElement.tagName !== 'INPUT') { go(null); return true; } });
  }

  // Prepare: choose a nature and a grave (both remembered), then Descend
  function prepare(app, onPick) {
    const st = app.store, meta = st.meta;
    let nature = PZ.Meta.metaOpen(meta, meta.lastNature) ? meta.lastNature : 'drifter';
    let tier = Math.min(meta.lastTier || 0, st.unlocked || 0);
    let nh = '';
    for (const n of PZ.NATURES) {
      const open = PZ.Meta.metaOpen(meta, n.id);
      const won = meta.natureWins[n.id];
      if (open) {
        nh += `<button class="nature ${n.id === nature ? 'on' : ''}" data-n="${n.id}"><span class="n-glyph">${n.glyph}</span><b>${esc(n.name)}</b><span>${esc(n.desc)}</span>${won !== undefined ? `<em>won at grave ${won}</em>` : ''}</button>`;
      } else {
        const d = PZ.Meta.LOCKED[n.id], m = meta.deeds[d.id];
        nh += `<div class="nature locked"><span class="n-glyph dim">${n.glyph}</span><b>locked</b><span>${esc(d.hint)}.${d.goal > 1 ? ` (${m ? m.best : 0}/${d.goal})` : ''}</span></div>`;
      }
    }
    let h = '';
    for (let i = 0; i < PZ.TIERS.length; i++) {
      const t = PZ.TIERS[i];
      const locked = i > st.unlocked;
      const rec = st.records[i];
      h += `<button class="tier ${locked ? 'locked' : i === tier ? 'on' : ''}" data-t="${i}" ${locked ? 'disabled' : ''}><b>${t.name.toUpperCase()}</b><span>${locked ? 'locked' : esc(t.desc)}${rec ? `<br>best floor ${rec.best || 0}${rec.score ? ' · ' + rec.score + ' pts' : ''}${rec.wins ? ' · ' + rec.wins + ' wins' : ''}${rec.fastest ? ' · ' + fmtTime(rec.fastest) : ''}` : ''}</span></button>`;
    }
    setScreen(`<div class="scr deep"><h2>Nature</h2><div class="natures">${nh}</div>
      <h2>Grave</h2><div class="sub dim">each includes the ones before it</div><div class="tiers">${h}</div>
      <div class="menu"><button class="btn big" data-a="descend">Descend</button><button class="btn ghost" data-a="back">Back</button></div></div>`);
    screen().onclick = (ev) => {
      const n = ev.target.closest('[data-n]');
      if (n) {
        nature = n.dataset.n; meta.lastNature = nature; save(st);
        screen().querySelectorAll('.nature[data-n]').forEach((el) => el.classList.toggle('on', el.dataset.n === nature));
      }
      const t = ev.target.closest('[data-t]');
      if (t && !t.disabled) {
        tier = parseInt(t.dataset.t, 10); meta.lastTier = tier; save(st);
        screen().querySelectorAll('.tier[data-t]').forEach((el) => el.classList.toggle('on', +el.dataset.t === tier));
      }
      if (ev.target.closest('[data-a="descend"]')) onPick(tier, nature);
      if (ev.target.closest('[data-a="back"]')) title(app);
    };
    keys((ev) => {
      if (ev.key === 'Escape') { title(app); return true; }
      if (ev.key === 'Enter') { onPick(tier, nature); return true; }
    });
  }

  // Build info for a perk: progress toward its archetype's resonance, and which bodies a form fits
  function synergyHTML(run, id) {
    const p = PZ.PERK_BY_ID[id];
    let h = '';
    const ri = run ? PZ.Run.resonanceInfo(run, id) : null;
    if (ri) {
      const R = PZ.RESONANCE[ri.tag];
      let pips = '';
      for (let k = 0; k < ri.need; k++) pips += `<i class="${k < ri.have ? 'on' : k === ri.have && !ri.awake ? 'next' : ''}"></i>`;
      h += `<div class="c-res${ri.completes ? ' completes' : ''}" title="${esc(R.desc)}"><div class="c-res-row"><span>${esc(R.name)}${ri.awake ? '' : ` ${ri.have}/${ri.need}`}</span><span class="res-pips">${pips}</span></div>`;
      if (ri.completes) h += `<div class="c-res-desc">${esc(R.desc)}</div>`;
      h += '</div>';
    }
    if (p.kind) {
      const bodies = PZ.formBodies(p.kind);
      h += `<div class="c-bodies"><span>${p.kind === 'small' ? 'small bodies' : p.kind + ' bodies'}</span><div>${bodies.map((b) => `<span title="${esc(B[b].name)}">${glyphHTML(b)}</span>`).join('')}</div><em>${bodies.map((b) => esc(B[b].name)).join(' · ')}</em></div>`;
    }
    return h;
  }

  function cardHTML(id, i, extra, run) {
    const p = PZ.PERK_BY_ID[id];
    const ri = run ? PZ.Run.resonanceInfo(run, id) : null;
    return `<button class="card ${p.rarity}${ri && ri.completes ? ' resonant' : ''}" data-i="${i}" style="animation-delay:${i * 90}ms">
      <div class="c-glyph ${p.rarity === 'common' ? 'd' : ''}">${PZ.TAG_GLYPH[p.tag] || '·'}</div>
      <div class="c-name">${esc(p.name)}</div>
      <div class="c-meta"><span>${p.rarity}${p.parry ? ' · parry' : ''}</span><span>${p.rarity === p.tag ? '' : PZ.TAG_NAME[p.tag] || p.tag}</span></div>
      <div class="c-desc">${esc(p.desc)}</div>
      ${synergyHTML(run, id)}
      ${extra || ''}
    </button>`;
  }

  function draft(app, ids, kind, onPick, onSkip) {
    const relic = kind === 'relic';
    let done = false; // (one choice: a card, or the skip)
    const titleTxt = relic ? 'Choose a relic' : 'Choose a perk';
    setScreen(`<div class="scr"><h2>${titleTxt}</h2>
      ${app.run.lastClean ? `<div class="sub">all enemies killed · +${app.run.lastClean} ◆</div>` : ''}
      <div class="row">${ids.map((id, i) => cardHTML(id, i, `<div class="c-key dim">[${i + 1}]${PZ.perkMax(id) > 1 ? ` · ${PZ.perkMax(id)} levels` : ''}${app.run.revenant && app.run.revenant.gift === id ? ' · ' + esc(app.run.revenant.name) + '\'s perk' : ''}</div>`, app.run)).join('')}</div>
      <div class="draft-btns">${relic ? '' : `<button class="btn ghost" data-a="skip">Skip · +${PZ.Run.refuseEssence(app.run, 'skipDraftEssence')} ◆</button>`}</div></div>`);
    screen().querySelectorAll('.card').forEach(tilt);
    const pick = (i) => {
      const c = screen().querySelector(`.card[data-i="${i}"]`);
      if (!c || done) return;
      done = true; c.classList.add('taken');
      setTimeout(() => onPick(ids[i]), 260);
    };
    screen().onclick = (ev) => {
      const c = ev.target.closest('.card'); if (c) pick(parseInt(c.dataset.i, 10));
      if (ev.target.closest('[data-a="skip"]') && onSkip && !done) { done = true; onSkip(); }
    };
    keys((ev) => {
      const n = digit(ev); if (n >= 1 && n <= ids.length) { pick(n - 1); return true; }
    });
  }

  // on an ossuary's door: how many of your perks could go up, or that none can
  function raiseNote(run) {
    const up = PZ.Run.upgradable(run), n = up.length;
    return n ? `<div class="d-note" title="${up.map((id) => lvName(id, PZ.Run.perkLevel(run, id))).join(', ')}">${n} upgradable perk${n > 1 ? 's' : ''}</div>` : '<div class="d-note none">no upgradable perks</div>';
  }

  function doors(app, types, choose) {
    const run = app.run, onPick = once(choose);
    const next = run.floor + 1;
    const act = PZ.Run.actOf(next);
    let h = '';
    types.forEach((t, i) => {
      const R = ROOM[t];
      const name = t === 'boss' ? PZ.Bosses.NAMES[act] : R.name;
      const desc = t === 'boss' ? PZ.Bosses.SUBTITLES[act] : R.desc;
      // a shrine's cheapest perk, at the prices of the floor it is on
      const note = t === 'ossuary' ? raiseNote(run) : t === 'shrine' ? `<div class="d-note">perks from ${PZ.Run.shrinePrice(Object.assign({}, run, { floor: next }), 'shrinePerk')} ◆</div>` : '';
      h += `<button class="door ${t === 'boss' ? t : ''}${note ? ' noted' : ''}" data-i="${i}" style="animation-delay:${i * 110}ms"><div class="d-glyph">${R.g}</div>${note}<div class="d-name">${esc(name)}</div><div class="d-desc">${esc(desc)}</div></button>`;
    });
    setScreen(`<div class="scr"><h2>Floor ${next}${PZ.Run.isBossFloor(next) ? '' : ' · choose a door'}</h2><div class="sub"><span class="dim">act ${ROMAN[act]} · ◆ ${run.essence} essence</span></div><div class="row">${h}</div></div>`);
    screen().querySelectorAll('.door').forEach(tilt);
    screen().onclick = (ev) => { const d = ev.target.closest('.door'); if (d) onPick(types[parseInt(d.dataset.i, 10)]); };
    keys((ev) => { const n = digit(ev); if (n >= 1 && n <= types.length) { onPick(types[n - 1]); return true; } if (ev.key === 'Enter' && types.length === 1) { onPick(types[0]); return true; } });
  }

  function shrine(app, sh, leave) {
    const run = app.run, bal = run.bal, onLeave = once(leave);
    const render = () => {
      const price = (k, id) => PZ.Run.shrinePrice(run, k, sh, id);
      let h = '';
      sh.stock.forEach((id, i) => {
        const p = PZ.PERK_BY_ID[id];
        const bought = sh.bought[id];
        h += `<button class="offer" data-buy="${id}" ${bought || run.essence < price('shrinePerk', id) ? 'disabled' : ''} style="animation-delay:${i * 70}ms"><span class="o-glyph">${PZ.TAG_GLYPH[p.tag]}</span><span class="o-body"><div class="o-name">${esc(p.name)} <span class="dim">· ${p.rarity}${resTxt(run, id)}</span></div><div class="o-desc">${esc(p.desc)}</div></span><span class="o-cost">${bought ? 'TAKEN' : price('shrinePerk', id) + ' ◆'}</span></button>`;
      });
      const c = run.carry;
      const canMend = c && c.body !== 'spirit' && c.hp < c.maxHp;
      h += `<button class="offer" data-a="mend" ${canMend && run.essence >= price('shrineMend') ? '' : 'disabled'}><span class="o-glyph">✚</span><span class="o-body"><div class="o-name">Heal host</div><div class="o-desc">${c && c.body !== 'spirit' ? `${B[c.body].name}: ${c.hp} / ${c.maxHp} HP → +2` : 'No host'}</div></span><span class="o-cost">${price('shrineMend')} ◆</span></button>`;
      for (const id of run.curses) {
        const p = PZ.PERK_BY_ID[id];
        h += `<button class="offer" data-purge="${id}" ${run.essence >= price('shrinePurge') ? '' : 'disabled'}><span class="o-glyph">☍</span><span class="o-body"><div class="o-name">Remove ${esc(p.name)}</div><div class="o-desc">${esc(p.desc)}</div></span><span class="o-cost">${price('shrinePurge')} ◆</span></button>`;
      }
      const rp = price('shrineReroll'), freeLeft = run.mods.secondLook ? Math.max(0, bal.secondLookRerolls - sh.rolls) : 0;
      const rdesc = freeLeft ? `${freeLeft} free left` : 'Costs more each time.';
      h += `<button class="offer" data-a="reroll" ${run.essence >= rp ? '' : 'disabled'}><span class="o-glyph">⟳</span><span class="o-body"><div class="o-name">Reroll perks</div><div class="o-desc">${rdesc}</div></span><span class="o-cost">${rp ? rp + ' ◆' : 'free'}</span></button>`;
      setScreen(`<div class="scr deep"><h2>Shrine</h2><div class="sub">◆ ${run.essence} essence</div><div class="pact">${h}</div><button class="btn" data-a="leave">Leave <span class="dim">[Esc]</span></button></div>`);
      // each offer's number key
      screen().querySelectorAll('.offer').forEach((b, i) => { if (i < 9) b.querySelector('.o-cost').insertAdjacentHTML('beforeend', ` <span class="o-key">[${i + 1}]</span>`); });
    };
    render();
    screen().onclick = (ev) => {
      const t = ev.target.closest('button'); if (!t || t.disabled) return;
      if (t.dataset.buy) { PZ.Run.shrineBuy(run, sh, t.dataset.buy); app.codexPerk(t.dataset.buy); render(); }
      else if (t.dataset.purge) { PZ.Run.shrinePurge(run, t.dataset.purge); render(); }
      else if (t.dataset.a === 'mend') { PZ.Run.shrineMend(run); render(); }
      else if (t.dataset.a === 'reroll') { PZ.Run.shrineReroll(run, sh); render(); }
      else if (t.dataset.a === 'leave') onLeave();
    };
    // (Enter doesn't leave: it is too easily pressed to buy)
    keys((ev) => {
      const b = screen().querySelectorAll('.offer')[digit(ev) - 1];
      if (b) { if (!ev.repeat) b.click(); return true; }
      if (ev.key === 'Escape') { onLeave(); return true; }
    });
  }

  function pact(app, offers, take, refuse) {
    let h = '';
    const out = once((fn, ...a) => fn(...a)), onPick = (o) => out(take, o), onLeave = () => out(refuse);
    offers.forEach((o, i) => {
      const c = PZ.PERK_BY_ID[o.curse], p = PZ.PERK_BY_ID[o.perk];
      h += `<div class="pact" style="animation-delay:${i * 100}ms">
        <button class="offer" data-i="${i}"><span class="o-glyph">${PZ.TAG_GLYPH[p.tag]}</span><span class="o-body"><div class="o-name">${esc(p.name)} <span class="dim">· ${p.rarity}${resTxt(app.run, p.id)}</span></div><div class="o-desc">${esc(p.desc)}</div></span><span class="o-cost">[${i + 1}]</span></button>
        <button class="offer" data-i="${i}" style="border-style:dashed"><span class="o-glyph">☍</span><span class="o-body"><div class="o-name">${esc(c.name)}</div><div class="o-desc">${esc(c.desc)}</div></span><span class="o-cost">curse</span></button>
      </div>`;
    });
    setScreen(`<div class="scr deep"><h2>Choose a pact</h2>${h}<button class="btn ghost" data-a="leave">Refuse · +${PZ.Run.refuseEssence(app.run, 'pactRefuseEssence')} ◆</button></div>`);
    screen().onclick = (ev) => {
      const t = ev.target.closest('[data-i]'); if (t) onPick(offers[parseInt(t.dataset.i, 10)]);
      if (ev.target.closest('[data-a="leave"]')) onLeave();
    };
    keys((ev) => { const n = digit(ev); if (n >= 1 && n <= offers.length) { onPick(offers[n - 1]); return true; } if (ev.key === 'Escape') { onLeave(); return true; } });
  }

  // before an ossuary's crowd. ids: the perks on offer (at least one)
  function ossuary(app, ids, onPick) {
    const run = app.run;
    setScreen(`<div class="scr"><h2>Ossuary</h2><div class="sub dim">upgrade a perk</div>
      <div class="raises">${ids.map((id, i) => raiseHTML(run, id, i)).join('')}</div></div>`);
    let done = false;
    const pick = (i) => { const el = screen().querySelector(`.raise[data-i="${i}"]`); if (!el || done) return; done = true; el.classList.add('taken'); setTimeout(() => onPick(ids[i]), 260); };
    screen().onclick = (ev) => {
      const el = ev.target.closest('.raise'); if (el) pick(parseInt(el.dataset.i, 10));
    };
    keys((ev) => { const n = digit(ev); if (n >= 1 && n <= ids.length) { pick(n - 1); return true; } });
  }
  // an owned perk: what it does now, and what it would do a level up
  function raiseHTML(run, id, i) {
    const p = PZ.PERK_BY_ID[id], lv = PZ.Run.perkLevel(run, id), g = PZ.TAG_GLYPH[p.tag] || '·';
    const was = PZ.perkDesc(id, lv), now = PZ.perkDesc(id, lv + 1);
    return `<button class="raise" data-i="${i}" style="animation-delay:${i * 90}ms">
      <div class="r-old"><b>${g} ${esc(p.name)} ${ROMAN[lv]}</b><p>${esc(was)}</p></div>
      <div class="r-arr">→</div>
      <div class="r-new"><span class="r-key">[${i + 1}]</span><b>${g} ${esc(p.name)} ${ROMAN[lv + 1]}</b><p>${changeHTML(was, now)}</p></div>
    </button>`;
  }
  // two texts that differ in one place: the new one as [before, the words that changed, after]
  function wordDiff(was, now) {
    const a = was.split(' '), b = now.split(' ');
    let s = 0, e = 0;
    while (s < b.length && a[s] === b[s]) s++;
    while (e < b.length - s && e < a.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    return [b.slice(0, s), b.slice(s, b.length - e), b.slice(b.length - e)].map((w) => w.join(' '));
  }
  function changeHTML(was, now) {
    const [pre, mid, post] = wordDiff(was, now);
    return `${esc(pre)} <strong>${esc(mid)}</strong> ${esc(post)}`;
  }
  // codex: the first level's text, then what each later level changes in it
  function levelsHTML(p) {
    if (!p.levels) return esc(p.desc);
    return esc(p.desc) + '<br>' + p.levels.slice(1).map((l, i) => `<strong>${ROMAN[i + 2]}</strong> ${esc(wordDiff(p.desc, l.desc)[1].replace(/[:.,]$/, ''))}`).join(' · ');
  }

  // Parries landed, of those tried
  function parryLine(run) {
    const P = run && run.parry;
    if (!P || !P.press) return '';
    return `<div class="sub dim">parries ${P.ok} / ${P.press}</div>`;
  }

  // The build at a glance: resonance progress + every perk, relic, curse with its text
  function buildHTML(run, compact) {
    const m = run.mods;
    let res = '';
    for (const t in PZ.RESONANCE) {
      const n = m.tags[t] || 0;
      if (!n) continue;
      const R = PZ.RESONANCE[t], awake = n >= PZ.RES_AT;
      let pips = '';
      for (let k = 0; k < PZ.RES_AT; k++) pips += `<i class="${k < n ? 'on' : ''}"></i>`;
      res += `<div class="b-res${awake ? ' awake' : ''}"><span>${PZ.TAG_GLYPH[t]} ${PZ.TAG_NAME[t]}</span><span class="res-pips">${pips}</span><b>${esc(R.name)}</b>${compact ? '' : `<em>${esc(R.desc)}</em>`}</div>`;
    }
    const ids = run.relics.concat(run.perks, run.curses);
    if (!ids.length && !res) return '';
    let list = '';
    for (const id of ids) {
      const p = PZ.PERK_BY_ID[id], lv = PZ.Run.perkLevel(run, id);
      list += `<div class="b-perk ${p.rarity}"><span class="perk-ico ${p.rarity === 'relic' ? 'relic' : p.rarity === 'curse' ? 'curse' : ''}${lv > 1 ? ' lv' + lv : ''}">${PZ.TAG_GLYPH[p.tag]}</span><b>${esc(p.name)}${levelHTML(id, lv)}</b>${compact ? '' : `<em>${esc(PZ.perkDesc(id, lv))}</em>`}</div>`;
    }
    return `<div class="build${compact ? ' compact' : ''}">${res ? `<div class="b-resos">${res}</div>` : ''}<div class="b-list">${list}</div></div>`;
  }

  const fmtTime = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

  // The host chain, compressed: repeats fold into "×n", and only the last few bodies show
  const CHAIN_SHOW = 8;
  function chainHTML(run, win) {
    const toks = []; // { b, n, x: host died after it }
    for (const b of run.chain) {
      if (b === '✕') { if (toks.length) toks[toks.length - 1].x = true; continue; }
      const last = toks[toks.length - 1];
      if (last && last.b === b && !last.x) last.n++; else toks.push({ b, n: 1, x: false });
    }
    const hidden = Math.max(0, toks.length - CHAIN_SHOW);
    let h = hidden ? `<span class="lnk dim">+${hidden} earlier</span>` : `<span class="lnk">${glyphHTML('spirit')}</span>`;
    toks.slice(hidden).forEach((k, i) => {
      h += `<span class="lnk" style="animation-delay:${i * 50}ms"><span class="arrow dim">→</span>${glyphHTML(k.b)}${k.n > 1 ? `<b>×${k.n}</b>` : ''}</span>`;
      if (k.x) h += `<span class="lnk x">✕</span>`;
    });
    if (!win) h += `<span class="lnk x">☠</span>`;
    return h;
  }

  // What is worth reading: a new deed or grave, a revenant laid to rest, else the closest near miss
  function hookHTML(app, run, snap, prev, unlockedTier) {
    const fresh = run.deedsNew || [];
    if (unlockedTier) return `<div class="hook big">grave ${unlockedTier} unlocked</div>`;
    if (fresh.length) {
      const d = PZ.DEED_BY_ID[fresh[0]];
      const more = fresh.length > 1 ? ` · +${fresh.length - 1} more` : '';
      return `<div class="hook big">deed · ${esc(d.name)}${d.reward ? ' · ' + esc(PZ.Meta.rewardText(d)) : ''}${more}</div>`;
    }
    if (run.revenant && run.revenant.slain) return `<div class="hook">revenant killed</div>`;
    const m = PZ.Autopsy.nearMisses(run, snap, prev, app.deedMisses ? app.deedMisses(run) : []);
    return m.length ? `<div class="hook">${esc(m[0])}</div>` : '';
  }

  // The build as a row of icons (names on hover)
  function buildIcons(run) {
    let h = '';
    for (const t in PZ.RESONANCE) if (run.mods.resonant[t]) h += `<span class="res-chip awake" title="${esc(PZ.RESONANCE[t].desc)}">${PZ.TAG_GLYPH[t]}<b>${esc(PZ.RESONANCE[t].name)}</b></span>`;
    for (const id of run.relics) h += perkIco(id, 'relic');
    for (const id of run.perks) h += perkIco(id, '', PZ.Run.perkLevel(run, id));
    for (const id of run.curses) h += perkIco(id, 'curse');
    return h ? `<div class="sum-build">${h}</div>` : '';
  }

  // prev: this Grave's record before the run ended (for "best" marks and near misses)
  function summary(app, run, newRecord, unlockedTier, prev) {
    const win = run.outcome === 'victory';
    const A = PZ.Autopsy, snap = run.autopsy || null;
    prev = prev || {};
    const score = PZ.Run.score(run);
    const best = (b, isNew) => (isNew && b ? '✦ new best' : b ? 'best ' + b : '');
    // three numbers: how far (or how fast, on a win), how many, and the score, each with its record
    let first;
    if (win) {
      const fast = !prev.fastest || run.stats.time < prev.fastest;
      first = [fmtTime(run.stats.time), 'time', best(prev.fastest ? fmtTime(prev.fastest) : 0, fast)];
    } else first = [run.deathFloor, 'floor', best(prev.best, run.deathFloor > (prev.best || 0))];
    const cells = [first, [run.stats.kills, 'kills', ''], [score, 'score', best(prev.score, newRecord)]];
    const foot = ['seed ' + esc(run.seed)];
    if (!win) foot.push(fmtTime(run.stats.time));
    if (run.tier) foot.push('grave ' + run.tier);
    if (run.nature !== 'drifter') foot.push(esc(PZ.NATURE_BY_ID[run.nature].name.toLowerCase()));
    const morgue = A.morgue(run);
    setScreen(`<div class="scr deep sum">
      <div class="sum-title">${win ? 'Ascended' : 'You died'}</div>
      <div class="epitaph">${esc(A.epitaph(run, snap))}</div>
      <div class="chain">${chainHTML(run, win)}</div>
      ${hookHTML(app, run, snap, prev, unlockedTier)}
      ${A.tip(run, snap) ? `<div class="tip">${esc(A.tip(run, snap))}</div>` : ''}
      <div class="stats three">${cells.map(([v, l, b]) => `<div><b>${v}</b><span>${l}${b ? ' · ' + b : ''}</span></div>`).join('')}</div>
      ${buildIcons(run)}
      <button class="btn" data-a="again">New run <span class="dim">[R]</span></button>
      <div class="sum-foot"><span><button class="lnkbtn" data-a="seed">same seed</button> · <button class="lnkbtn" data-a="copy">copy</button> · <button class="lnkbtn" data-a="title">title</button></span><span class="dim">${foot.join(' · ')}</span></div>
      <input class="morgue hidden" readonly value="${esc(morgue)}" />
    </div>`);
    const copy = (btn) => {
      const done = () => { btn.textContent = 'copied'; };
      const fallback = () => { const m = screen().querySelector('.morgue'); m.classList.remove('hidden'); m.focus(); m.select(); btn.textContent = 'ctrl+c'; };
      try { navigator.clipboard.writeText(morgue).then(done, fallback); } catch (e) { fallback(); }
    };
    screen().onclick = (ev) => {
      const a = ev.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'again') app.startRun(null, run.tier, { nature: run.nature });
      if (a.dataset.a === 'seed') app.startRun(run.seed, run.tier, { nature: run.nature });
      if (a.dataset.a === 'copy') copy(a);
      if (a.dataset.a === 'title') app.toTitle();
    };
    // Space is held during play: ignore restart keys for a moment so a death never skips its own screen
    const t0 = performance.now();
    const RESTART = { Enter: 1, ' ': 1, r: 1, R: 1 };
    keys((ev) => {
      if (ev.target && ev.target.tagName === 'INPUT') return;
      if (ev.key === 'Escape') { app.toTitle(); return true; }
      if (performance.now() - t0 < 800 || ev.repeat) return;
      if (RESTART[ev.key]) { app.startRun(null, run.tier, { nature: run.nature }); return true; }
    });
  }

  function settings(app, onBack) {
    const st = app.store.settings;
    const render = () => {
      const sw = Object.keys(PZ.PALETTES).map((k) => {
        const p = PZ.PALETTES[k];
        if (!PZ.Meta.metaOpen(app.store.meta, k)) {
          const d = PZ.Meta.LOCKED[k];
          return `<button class="sw sealed" disabled title="Locked · ${esc(d.hint)}">?</button>`;
        }
        return `<button class="sw ${st.palette === k ? 'on' : ''}" data-pal="${k}" title="${p.name}" style="background:${p.bg};border-color:${p.fg}"><i style="background:${p.fg};clip-path:polygon(0 0,100% 0,0 100%)"></i></button>`;
      }).join('');
      const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-set="${key}" data-v="${v}" class="${String(st[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
      const pct = (v) => (v > 0 ? Math.round(v * 100) + '%' : 'off');
      const slider = (key) => `<div class="vol"><input type="range" data-vol="${key}" min="0" max="1" step="0.05" value="${st[key]}" style="--p:${st[key] * 100}%" aria-label="${key}"><span>${pct(st[key])}</span></div>`;
      setScreen(`<div class="scr deep"><h2>Settings</h2><div class="set">
        <div class="line"><span>Palette <span class="dim">${esc(PZ.PALETTES[st.palette].name)}</span></span><div class="swatches">${sw}</div></div>
        <div class="line"><span>Sound</span>${slider('volume')}</div>
        <div class="line"><span>Music</span>${slider('music')}</div>
        <div class="line"><span>Screen shake</span>${seg('shake', [[0, 'off'], [0.5, 'low'], [1, 'full']])}</div>
        <div class="line"><span>Reduce motion</span>${seg('reduceMotion', [[false, 'off'], [true, 'on']])}</div>
        <div class="line"><span>FPS counter</span>${seg('fps', [[false, 'off'], [true, 'on']])}</div>
      </div><button class="btn" data-a="back">Back</button></div>`);
    };
    render();
    // the volume sliders: heard live while dragging, saved on release (a sound blip lets you judge the level)
    screen().oninput = (ev) => {
      const t = ev.target; if (!t.dataset || !t.dataset.vol) return;
      const v = parseFloat(t.value); st[t.dataset.vol] = v;
      t.style.setProperty('--p', v * 100 + '%'); t.nextElementSibling.textContent = v > 0 ? Math.round(v * 100) + '%' : 'off';
      if (t.dataset.vol === 'volume') PZ.Audio.setVolume(v); else PZ.Music.setVolume(v);
    };
    screen().onchange = (ev) => {
      const t = ev.target; if (!t.dataset || !t.dataset.vol) return;
      app.applySettings();
      if (t.dataset.vol === 'volume' && PZ.Audio.ok) PZ.Audio.mark();
    };
    screen().onclick = (ev) => {
      const t = ev.target.closest('button'); if (!t) return;
      if (t.dataset.pal) { st.palette = t.dataset.pal; app.applySettings(); render(); }
      else if (t.dataset.set) {
        const v = t.dataset.v; st[t.dataset.set] = v === 'true' ? true : v === 'false' ? false : isNaN(parseFloat(v)) ? v : parseFloat(v);
        app.applySettings(); render();
      } else if (t.dataset.a === 'back') onBack();
    };
    keys((ev) => { if (ev.key === 'Escape') { onBack(); return true; } });
  }

  // Codex: four tabs. Deeds (what to chase), Bodies (with your record in each), Foes, Gifts.
  const CODEX_TABS = [['deeds', 'Deeds'], ['bodies', 'Bodies'], ['foes', 'Foes'], ['gifts', 'Perks']];
  let codexTab = 'deeds';
  const SHAPE = { arc: 'arc', dash: 'dash', shot: 'shot', detonate: 'blast', blast: 'blast' }; // (the words Form perks use)
  function codex(app) {
    const cx = app.store.codex, meta = app.store.meta;
    const card = (glyph, name, text, note, cls) => `<div class="cx ${cls || ''}">${glyph}<b>${esc(name)}</b><span>${text}</span>${note ? `<em>${note}</em>` : ''}</div>`;
    const big = (g) => `<span style="font-size:20px">${g}</span>`;
    const unk = '<div class="cx unk">?</div>';
    const tabs = {
      deeds() {
        let h = '', n = 0;
        for (const d of PZ.DEEDS) {
          const m = meta.deeds[d.id] || { best: 0, done: false };
          if (m.done) n++;
          // the reward is part of the text (what it opens), not a line underneath
          const text = esc(d.hint) + '.' + (!m.done && d.goal > 1 ? ` ${m.best}/${d.goal}` : '') + (d.reward ? ' · ' + esc(PZ.Meta.rewardText(d)) : '');
          h += card(big(m.done ? '✦' : '◇'), d.name, text, '', 'deed' + (m.done ? ' done' : ''));
        }
        for (const nt of PZ.NATURES) {
          h += PZ.Meta.metaOpen(meta, nt.id) ? card(big(nt.glyph), nt.name, 'nature · ' + esc(nt.desc), '', 'res') : unk;
        }
        return [h, `${n} / ${PZ.DEEDS.length} deeds`];
      },
      bodies() {
        let h = '', n = 0;
        for (const b of PZ.ROSTER) {
          if (!cx.bodies[b]) { h += unk; continue; }
          n++;
          h += card(glyphHTML(b), B[b].name, `${B[b].hp} HP · ${SHAPE[B[b].attack.kind] ? SHAPE[B[b].attack.kind] + ' · ' : ''}act ${ROMAN[B[b].act]}<br>${esc(B[b].desc)}`, '');
        }
        return [h, `${n} / ${PZ.ROSTER.length} bodies met`];
      },
      foes() {
        let h = '', n = 0, total = 0;
        h += card(big('♛'), 'The Keyholder', 'The crowned enemy on each floor. Kill it to open the portal.', '');
        // (a rule, not a discovery: always shown)
        total++; n++;
        h += card(big('♪'), 'Shades', `Appear after ${PZ.BALANCE_BASE.dreadDelay} s on a floor, then every ${PZ.BALANCE_BASE.shadeInterval} s. They can't be killed.`, '');
        total++; if (cx.foes.revenant) n++;
        h += cx.foes.revenant ? card(big('◌'), 'Revenants', 'Your host from a past run. Kill it, and one of its perks joins your next draft.', '') : unk;
        for (const a of [1, 2, 3]) {
          total++;
          const m = meta.bosses[a];
          if (!m || !m.met) { h += unk; continue; }
          n++;
          h += card(big('♛'), PZ.Bosses.NAMES[a], `act ${ROMAN[a]}<br>${esc(PZ.Bosses.DESCS[a])}`, '', 'res');
        }
        for (const k of PZ.ELITE_KEYS) {
          total++;
          if (!cx.elites[k]) { h += unk; continue; }
          n++;
          h += card(big('✸'), PZ.ELITES[k].name, 'elite · ' + esc(PZ.ELITES[k].desc), '');
        }
        return [h, `${n} / ${total} foes known`];
      },
      gifts() {
        // grouped: each archetype (its resonance first), then forms, economy, relics, curses; rares before commons in each
        let h = '', n = 0;
        const all = PZ.PERKS.concat(PZ.RELICS, PZ.CURSES);
        const group = (title, list, res) => {
          const seen = list.filter((p) => cx.perks[p.id]).length;
          n += seen;
          h += `<div class="cx-head">${esc(title)}<span>${seen} / ${list.length}</span></div>`;
          if (res) h += card(big(PZ.TAG_GLYPH[res.tag]), res.R.name, esc(res.R.desc), `resonance · at ${PZ.RES_AT}`, 'res');
          for (const p of list.slice().sort((x, y) => (y.rarity === 'rare') - (x.rarity === 'rare'))) {
            if (!cx.perks[p.id]) { h += unk; continue; }
            h += card(big(PZ.TAG_GLYPH[p.tag]), p.name, levelsHTML(p), (p.rarity === 'relic' || p.rarity === 'curse' ? '' : p.rarity) + (p.parry ? (p.rarity === 'relic' ? 'parry' : ' · parry') : ''), p.rarity === 'rare' ? 'rare' : '');
          }
        };
        for (const t in PZ.RESONANCE) group(PZ.TAG_NAME[t], PZ.PERKS.filter((p) => p.tag === t), { tag: t, R: PZ.RESONANCE[t] });
        group('Forms', PZ.PERKS.filter((p) => p.tag === 'form'));
        group('Economy', PZ.PERKS.filter((p) => p.tag === 'economy'));
        group('Relics', PZ.RELICS);
        group('Curses', PZ.CURSES);
        return [h, `${n} / ${all.length} seen`];
      },
    };
    const render = () => {
      const [h, count] = tabs[codexTab]();
      const row = CODEX_TABS.map(([k, l]) => `<button class="tab ${k === codexTab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('');
      setScreen(`<div class="scr deep"><h2>Codex</h2><div class="tabs">${row}</div><div class="sub dim">${count}</div><div class="codex">${h}</div><button class="btn" data-a="back">Back</button></div>`);
    };
    render();
    screen().onclick = (ev) => {
      const t = ev.target.closest('[data-tab]');
      if (t) { codexTab = t.dataset.tab; render(); }
      if (ev.target.closest('[data-a="back"]')) title(app);
    };
    keys((ev) => {
      if (ev.key === 'Escape') { title(app); return true; }
      const i = CODEX_TABS.findIndex(([k]) => k === codexTab);
      const j = ev.key === 'ArrowRight' ? (i + 1) % CODEX_TABS.length : ev.key === 'ArrowLeft' ? (i + CODEX_TABS.length - 1) % CODEX_TABS.length : -1;
      if (j >= 0) { codexTab = CODEX_TABS[j][0]; render(); return true; }
    });
  }

  function pause(app) {
    setScreen(`<div class="scr deep"><h2>Paused</h2>
      <div class="pause-help">
        <kbd>WASD</kbd> move · <kbd>Mouse</kbd> aim · <kbd>Click</kbd> / <kbd>J</kbd> attack<br>
        <kbd>Right-click</kbd> / <kbd>K</kbd> parry · <kbd>E</kbd> swap · <kbd>Space</kbd> pass time${app.run && app.run.mods.legion ? ' · <kbd>Q</kbd> Legion' : ''}
        <ul>
          <li>Time moves only while you move or hold <kbd>Space</kbd>.</li>
          <li>Kill the crowned Keyholder to open the portal.</li>
          <li>Enemies glint just before they hit. Parry then to stun them and reset your attack cooldown. You can't parry while time is stopped.</li>
          <li>The more a husk has faded, the less HP your host starts with.</li>
          <li>Your Rats, Bombs and other allies have your perks too, as if each were your host.</li>
          <li>Rot costs your host 1 HP every 9 s. Swapping resets it.</li>
          <li>Your spirit dies in one hit. While you are a spirit, enemy cooldowns run ${PZ.BALANCE_BASE.spiritCdRate} times as fast and ${PZ.BALANCE_BASE.spiritAttackers} more enemies can attack at once.</li>
          <li>After ${app.run ? app.run.bal.dreadDelay : PZ.BALANCE_BASE.dreadDelay} s on a floor, Shades appear. They can't be killed.</li>
        </ul>
      </div>
      ${app.run ? parryLine(app.run) + buildHTML(app.run, false) : ''}
      <div class="menu"><button class="btn" data-a="resume">Resume</button><button class="btn ghost" data-a="settings">Settings</button><button class="btn ghost" data-a="abandon">Abandon run</button></div></div>`);
    screen().onclick = (ev) => {
      const a = ev.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'resume') app.resume();
      if (a.dataset.a === 'settings') settings(app, () => pause(app));
      if (a.dataset.a === 'abandon') { if (a.dataset.sure) app.abandon(); else { a.dataset.sure = '1'; a.textContent = 'Really abandon?'; } } // (a run is long: ask once)
    };
    keys((ev) => { if (ev.key === 'Escape') { app.resume(); return true; } });
  }

  PZ.UI = {
    load, save, clear, keys, showHUD, resetHUD, updateHUD, teach, bumpEssence, essenceTarget, banner, letterbox,
    title, prepare, draft, doors, shrine, pact, ossuary, summary, settings, codex, pause, bodyIcon, glyphHTML, ROOM,
    peek, closePeek, peekHint, peekOpen: () => peekOpen,
  };
})();
