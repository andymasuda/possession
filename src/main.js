// Boot, app state machine, fixed-step loop with render interpolation, input, transitions.
(function () {
  const PZ = globalThis.PZ;
  const V = PZ.V;
  const UI = PZ.UI;
  const STEP = PZ.BALANCE_BASE.step;
  const DEBUG = /[?&]debug=1/.test(location.search);
  let PERF = /[?&]perf=1/.test(location.search); // the frame breakdown (F3 toggles it)
  // playtest tuning: ?parryWindow=0.18&parryStagger=1.2 overrides any parry* balance number
  for (const [k, v] of new URLSearchParams(location.search)) {
    if ((/^parry[A-Za-z]+$/.test(k) || k === 'actLen') && k in PZ.BALANCE_BASE) PZ.BALANCE_BASE[k] = v === 'true' ? true : v === 'false' ? false : parseFloat(v);
    if (k === 'finalBoss') PZ.BALANCE_BASE.finalBoss = v; // ?finalBoss=king: the Bone King's old fight instead of the Necromancer
  }

  // ------------------------------------------------------------------ input
  const input = {
    keys: Object.create(null), mx: 0, my: 0, mouseDown: false, rightDown: false,
    attackBuf: 0, altBuf: 0, parryBuf: 0, possessBuf: 0, lastMouse: 0, kbAim: false,
    skip: false, // (end the boss's entrance: see App.canSkip)
  };
  const inp = { mx: 0, my: 0, ax: 0, ay: 0, attack: false, alt: false, parry: false, possess: false, wait: false, skip: false };
  const MOVE = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

  // audio may only start after a user gesture
  const unlockAudio = () => { if (App.store) PZ.Audio.init(App.store.settings.volume); };
  window.addEventListener('pointerdown', unlockAudio, true);
  window.addEventListener('keydown', unlockAudio, true);
  window.addEventListener('keydown', (ev) => {
    if (ev.target && ev.target.tagName === 'INPUT') return;
    input.keys[ev.code] = true;
    if (ev.code === 'F3') { PERF = !PERF; document.getElementById('fps').classList.toggle('hidden', !PERF && !App.store.settings.fps); document.getElementById('fps').classList.toggle('perf', PERF); ev.preventDefault(); }
    if (App.state === 'play') {
      if (!ev.repeat && App.canSkip() && (ev.code === 'Space' || ev.code === 'Enter' || ev.code === 'NumpadEnter' || ev.code === 'KeyE')) input.skip = true;
      if (ev.code === 'KeyE') input.possessBuf = 0.12;
      if (ev.code === 'KeyJ') { input.attackBuf = 0.12; input.kbAim = performance.now() - input.lastMouse > 1500; }
      if (ev.code === 'KeyK') input.parryBuf = 0.12;
      if (ev.code === 'KeyQ') input.altBuf = 0.12;
      if (ev.code === 'Escape') { App.pause(); ev.preventDefault(); }
      if (MOVE[ev.code] || ev.code === 'Space') ev.preventDefault();
      if (DEBUG) debugKey(ev.code);
    }
  });
  window.addEventListener('keyup', (ev) => { input.keys[ev.code] = false; });
  // Tab on any non-combat screen (drafts, doors, shrine, pact, ossuary) shows your build. Capture phase:
  // while it is open, keys never reach the screen underneath.
  window.addEventListener('keydown', (ev) => {
    if (App.state !== 'menu' || !App.run) { if (UI.peekOpen()) UI.closePeek(); return; }
    if (ev.key === 'Tab') { ev.preventDefault(); ev.stopImmediatePropagation(); UI.peek(App); return; }
    if (UI.peekOpen()) { ev.preventDefault(); ev.stopImmediatePropagation(); if (ev.key === 'Escape') UI.closePeek(); }
  }, true);
  window.addEventListener('mousemove', (ev) => { input.mx = ev.clientX; input.my = ev.clientY; input.lastMouse = performance.now(); input.kbAim = false; });
  window.addEventListener('mousedown', (ev) => {
    if (App.state !== 'play') return;
    if (ev.button === 0) { if (App.canSkip()) input.skip = true; input.mouseDown = true; input.attackBuf = 0.12; }
    if (ev.button === 1) { input.altBuf = 0.12; ev.preventDefault(); }
    if (ev.button === 2) { input.rightDown = true; input.parryBuf = 0.12; }
  });
  window.addEventListener('mouseup', (ev) => { if (ev.button === 0) input.mouseDown = false; if (ev.button === 2) input.rightDown = false; });
  window.addEventListener('contextmenu', (ev) => ev.preventDefault());
  window.addEventListener('blur', () => { for (const k in input.keys) input.keys[k] = false; input.mouseDown = false; if (App.state === 'play') App.pause(); });

  function buildInput(s) {
    let mx = 0, my = 0;
    for (const code in MOVE) if (input.keys[code]) { mx += MOVE[code][0]; my += MOVE[code][1]; }
    const l = Math.sqrt(mx * mx + my * my);
    inp.mx = l ? mx / l : 0; inp.my = l ? my / l : 0;
    const cam = App.renderer.camera, dpr = App.renderer.dpr;
    const p = s.player;
    if (input.kbAim) {
      const f = l ? Math.atan2(inp.my, inp.mx) : p.facing;
      inp.ax = p.x + Math.cos(f) * 100; inp.ay = p.y + Math.sin(f) * 100;
    } else {
      inp.ax = cam.toWorldX(input.mx * dpr); inp.ay = cam.toWorldY(input.my * dpr);
    }
    if (input.mouseDown) input.attackBuf = Math.max(input.attackBuf, STEP * 1.5);
    inp.attack = input.attackBuf > 0;
    inp.alt = input.altBuf > 0;
    inp.parry = input.parryBuf > 0;
    inp.possess = input.possessBuf > 0;
    inp.wait = !!input.keys.Space;
    inp.skip = input.skip; input.skip = false;
    return inp;
  }
  function consumeInput(s) {
    if (s.consumed.attack) input.attackBuf = 0;
    if (s.consumed.alt) input.altBuf = 0;
    if (s.consumed.parry) input.parryBuf = 0;
    if (s.consumed.possess) input.possessBuf = 0;
    // the sim ignores input during hit-stop: a press made in a freeze (the counter after a parry) waits it out
    if (s.hitStop > 0) return;
    input.parryBuf = Math.max(0, input.parryBuf - STEP);
    input.attackBuf = Math.max(0, input.attackBuf - STEP);
    input.altBuf = Math.max(0, input.altBuf - STEP);
    // an E pressed mid-swing waits for the swing to end (a swap can cut the recovery short, not the blow)
    const p = s.player;
    if (!(p && p.alive && (p.state === 'windup' || p.state === 'strike'))) input.possessBuf = Math.max(0, input.possessBuf - STEP);
  }

  // ------------------------------------------------------------------ app
  const App = {
    state: 'boot', store: null, renderer: null, run: null, s: null,
    demo: null, acc: 0, endT: 0, transitioning: false, godMode: false,

    init() {
      this.store = UI.load();
      this.renderer = new PZ.Renderer(document.getElementById('view'), this.store.settings);
      this.renderer.onBanner = (t, sub) => { if (this.s && t === this.s.bossName) this.introTitled = true; UI.banner(t, sub); };
      this.renderer.onEssence = () => UI.bumpEssence();
      // a boss phase turn: letterbox for the beat it rears
      this.renderer.onPhase = () => { UI.letterbox(true); clearTimeout(this.phaseLb); this.phaseLb = setTimeout(() => UI.letterbox(false), 1500); };
      window.addEventListener('resize', () => { this.renderer.resize(); this.renderer.essenceTarget = UI.essenceTarget(); });
      document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play') this.pause(); });
      this.applySettings();
      // menu sounds
      const scr = document.getElementById('screen');
      let lastHover = null;
      scr.addEventListener('pointerover', (ev) => { const b = ev.target.closest('button'); if (b && b !== lastHover && !b.disabled) PZ.Audio.uiSound('hover'); lastHover = b; });
      scr.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b && !b.disabled) PZ.Audio.uiSound(b.classList.contains('card') || b.classList.contains('door') ? 'pick' : 'click'); }, true);
      if (DEBUG) { document.getElementById('frametime').classList.remove('hidden'); }
      this.toTitle(true);
      // test hooks: ?autostart=SEED&floor=N&auto=1
      const qs = new URLSearchParams(location.search);
      if (qs.get('autostart')) {
        const fl = parseInt(qs.get('floor') || '1', 10);
        this.run = PZ.Run.newRun(qs.get('autostart'), parseInt(qs.get('tier') || '0', 10));
        if (fl > 1) { this.run.floor = fl; this.run.nextType = qs.get('type') || 'combat'; this.run.carry = { body: qs.get('body') || 'brute', hp: 5, maxHp: 5, elite: null, rot: 0 }; }
        UI.clear();
        this.beginFloor();
        this.autopilot = qs.get('auto') === '1';
      }
      let last = performance.now();
      const frame = (now) => {
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
        last = now;
        this.frame(dt, now);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    },

    applySettings() {
      const st = this.store.settings;
      document.body.className = 'pal-' + st.palette + (st.reduceMotion ? ' rm' : '');
      document.getElementById('fps').classList.toggle('hidden', !st.fps && !PERF);
      document.getElementById('fps').classList.toggle('perf', PERF);
      PZ.Audio.setVolume(st.volume);
      PZ.Music.setVolume(st.music);
      st.res = 'auto'; // detail is always auto now (its setting is gone; older saves said 'sharp', 'fast' or 'balanced')
      const r = this.renderer;
      if (r) {
        if (r.res !== st.res) { r.res = st.res; r.autoScale = 1; this.gov = null; r.resize(); } // detail: the scene's resolution
        r.dirty = true; // a palette change shows on a held menu frame
      }
      UI.save(this.store);
    },

    // Auto detail: while frames run slow in play (under 50 a second, two seconds running), the scene is drawn a
    // step coarser; the dither hides most of it. Now and then it tries a step finer again, and if that runs slow
    // it steps back and waits twice as long before the next try (a 60 Hz display never shows its headroom).
    govern(dt, mode) {
      const r = this.renderer, LV = [1, 0.85, 0.72, 0.6, 0.5];
      if (this.store.settings.res !== 'auto' || mode !== 'play' || this.transitioning || document.hidden) { if (this.gov) this.gov.acc = this.gov.n = 0; return; }
      const g = this.gov || (this.gov = { acc: 0, n: 0, slow: 0, good: 0, level: 0, wait: 20, next: 20, probing: false });
      if (dt > 0.25) { g.acc = g.n = 0; return; } // a hitch (a cache rebuilt, a tab switch), not a frame rate
      g.acc += dt; g.n++;
      if (g.acc < 1) return;
      const fps = g.n / g.acc; g.acc = g.n = 0;
      let to = g.level;
      if (fps < 50) {
        g.good = 0;
        if (++g.slow >= (g.probing ? 1 : 2) && g.level < LV.length - 1) {
          to = g.level + 1; g.slow = 0;
          if (g.probing) { g.wait = Math.min(160, g.wait * 2); g.probing = false; }
          g.next = g.wait;
        }
      } else {
        g.slow = 0;
        if (g.probing && ++g.good >= 5) g.probing = false;
        if (g.level > 0 && !g.probing && --g.next <= 0) { to = g.level - 1; g.probing = true; g.good = 0; g.next = g.wait; }
      }
      if (to !== g.level) { g.level = to; r.autoScale = LV[to]; r.resize(); }
    },

    // ---- transitions: dissolve to the background color, swap, dissolve back
    // While the old screen dissolves a second request is dropped (a double press); while the new one appears it
    // waits its turn, so a fast choice is never lost.
    transition(fn, outT, inT) {
      const T = this.trans;
      if (T) { if (T.done && !this.transNext) this.transNext = [fn, outT, inT]; return; }
      this.transitioning = true;
      this.trans = { fn, outT: outT || 0.32, inT: inT || 0.45, t0: performance.now(), done: false };
    },
    // once a frame, before it is drawn
    stepTransition() {
      const T = this.trans, r = this.renderer;
      if (!T) return;
      const t = (performance.now() - T.t0) / 1000;
      if (t < T.outT) { r.wipe = V.ease.inQuad(t / T.outT); return; }
      if (!T.done) { T.done = true; r.wipe = 1; T.fn(); PZ.Audio.uiSound('wipe'); } // (done first: fn may ask for the next one)
      const u = (t - T.outT) / T.inT;
      if (u < 1) { r.wipe = 1 - V.ease.outCubic(u); return; }
      r.wipe = 0; this.trans = null; this.transitioning = false;
      const next = this.transNext;
      if (next) { this.transNext = null; this.transition(next[0], next[1], next[2]); }
    },
    // A boss's entrance plays in full the first time you meet it; after that a press ends it
    canSkip() { const s = this.s; return !!(this.state === 'play' && s && s.intro && this.run && this.run.introSeen && this.run.introSeen[s.intro.id]); },
    // The first runs: the parry's button, named as a blow glints
    teachParry(s) {
      if (this.store.runs > 3 || (this.run.parryTaught || 0) >= 6 || this.renderer.flashText) return;
      for (const ev of s.events) if (ev.type === 'glint') {
        this.run.parryTaught = (this.run.parryTaught || 0) + 1;
        this.renderer.flashText = { text: 'RIGHT-CLICK TO PARRY', t: 0.8 };
        return;
      }
    },

    // ---- title with a living background
    toTitle(first) {
      const go = () => {
        this.state = 'title';
        this.run = null; this.s = null;
        UI.showHUD(false); UI.letterbox(false);
        this.makeDemo();
        UI.title(this);
      };
      if (first) go(); else this.transition(go);
    },
    makeDemo() {
      const run = PZ.Run.newRun('title-' + (Date.now() % 1e6), 0);
      run.floor = 1 + Math.floor(Math.random() * 3) * run.bal.actLen + 1;
      const s = PZ.Run.beginFloor(run);
      s.entities = s.entities.filter((e) => e.isPlayer);
      s.husks.length = 0;
      s.startPhase = false;
      s.portalOpen = true;
      // a quiet hall: no bells, no King's decrees (the pits stay: they are only ground it floats over)
      s.hall = null;
      s.arena.bells.length = 0;
      s.arena.obstacles = s.arena.obstacles.filter((o) => !o.bell);
      s.arena.version = (s.arena.version || 0) + 1;
      this.demoHead = this.demoGo = undefined; this.demoSide = 1;
      s.demo = true; // the spirit can't die or leave, and the dread never tolls: it drifts forever
      this.demo = s;
      this.renderer.reset();
      this.renderer.camera.snap(640, 400);
    },
    demoInput(s, t) {
      const p = s.player;
      const tx = 640 + Math.cos(t * 0.37) * 420, ty = 400 + Math.sin(t * 0.61) * 230;
      const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy) || 1;
      const want = Math.atan2(dy, dx);
      // feel ahead for walls and pillars (every few steps): the first clear heading near the one it wants,
      // fanning out to the side it last chose, so it curves around an obstacle instead of dithering at it
      if (this.demoGo === undefined || s.realT - (this.demoFeltT || 0) > 0.05) {
        this.demoFeltT = s.realT;
        const obs = s.arena.obstacles, look = 80 + p.r, pad = p.r + 8, side = this.demoSide || 1;
        let go = want, clear = false;
        for (let i = 0; i < 15 && !clear; i++) {
          const a = want + (i % 2 ? side : -side) * Math.ceil(i / 2) * 0.28;
          if (!V.segmentBlocked(obs, p.x, p.y, p.x + Math.cos(a) * look, p.y + Math.sin(a) * look, pad)) {
            go = a; clear = true;
            if (i) this.demoSide = i % 2 ? side : -side;
          }
        }
        this.demoGo = go;
      }
      // turn toward it at a spirit's pace, so the path stays a smooth curve
      if (this.demoHead === undefined) this.demoHead = this.demoGo;
      const turn = 4.0 * STEP, da = V.angDiff(this.demoHead, this.demoGo);
      this.demoHead += Math.max(-turn, Math.min(turn, da));
      // arrive steering: ease off as it nears its moving target, so it glides instead of stop-starting
      const k = Math.min(1, l / 160);
      inp.mx = Math.cos(this.demoHead) * k; inp.my = Math.sin(this.demoHead) * k;
      inp.ax = tx; inp.ay = ty; inp.attack = false; inp.alt = false; inp.parry = false; inp.possess = false; inp.wait = true;
      return inp;
    },

    // ---- runs
    // opts: { nature }. A chosen seed (custom, daily, same-seed) ignores deed locks so shared seeds match.
    startRun(seed, tier, opts) {
      opts = opts || {};
      const custom = !!seed;
      seed = seed || Math.random().toString(36).slice(2, 8).toUpperCase();
      const meta = this.store.meta;
      const nature = opts.nature && PZ.Meta.metaOpen(meta, opts.nature) ? opts.nature : 'drifter';
      UI.keys(null);
      this.transition(() => {
        this.run = PZ.Run.newRun(seed, tier || 0, {
          nature,
          unlocks: custom ? null : Object.assign({}, meta.open),
          deedsDone: PZ.Meta.knownDone(meta),
          revenant: custom ? null : meta.revenant,
        });
        this.run.perks.forEach((id) => this.codexPerk(id)); // (Tether starts with one)
        this.store.runs++;
        UI.save(this.store);
        this.beginFloor();
      }, 0.4, 0.6);
    },
    deedMisses(run) { return PZ.Meta.nearest(this.store.meta, run); },
    // armed: an ossuary's perk is already raised
    beginFloor(armed) {
      const run = this.run;
      const type = PZ.Run.isBossFloor(run.floor) ? 'boss' : run.nextType;
      UI.clear(); UI.keys(null);
      if (type === 'shrine') { this.state = 'menu'; this.showShrine(); return; }
      if (type === 'pact') { this.state = 'menu'; this.showPact(); return; }
      if (type === 'ossuary' && !armed && this.showOssuary()) return;
      // a boss's entrance: the whole cut, every time (skippable once you have seen it)
      run.intro = 'full'; run.introSeen = PZ.Meta.introSeen(this.store.meta);
      this.s = PZ.Run.beginFloor(run);
      this.renderer.reset();
      input.skip = false; this.introTitled = false;
      const p = this.s.player;
      this.renderer.camera.snap(640 + (p.x - 640) * 0.1, 400 + (p.y - 400) * 0.1);
      this.acc = 0; this.endT = 0;
      input.attackBuf = input.altBuf = input.parryBuf = input.possessBuf = 0;
      UI.resetHUD(); UI.showHUD(true);
      this.state = 'play';
      setTimeout(() => { this.renderer.essenceTarget = UI.essenceTarget(); }, 50);
      const s = this.s;
      const cx = this.store.codex, meta = this.store.meta;
      for (const b of PZ.ROSTER) if (run.seen[b]) cx.bodies[b] = true;
      // foes met: elites on this floor, the boss, your revenant
      for (const e of s.entities) if (e.elite && e.team === 'enemy') cx.elites[e.elite] = true;
      if (s.boss) { const m = meta.bosses[s.act] || (meta.bosses[s.act] = { met: 0, slain: 0 }); m.met++; }
      if (s.revenant) cx.foes.revenant = true;
      if (s.revenant) {
        const rv = run.revenant;
        UI.banner(rv.name, `revenant · your ${PZ.BODIES[rv.body].name} from run ${rv.runNo}`);
        PZ.Audio.uiSound('resonance');
      } else if (s.boss && s.intro) {
        // its entrance shows the title on its own beat (renderer.onBanner), or when it ends if skipped before that
      } else if (s.boss) {
        UI.letterbox(true);
        setTimeout(() => UI.banner(s.bossName, s.bossSub), 350);
        setTimeout(() => UI.letterbox(false), 2600);
        this.renderer.camera.punch(0.06);
      } else if (run.floor === 1) {
        UI.banner('Floor 1', s.player.body === 'spirit' ? 'choose a husk' : 'your host is a ' + PZ.BODIES[s.player.body].name);
      } else {
        UI.banner('Floor ' + run.floor, UI.ROOM[s.type].name);
      }
    },

    finishFloor() {
      const run = this.run, s = this.s;
      if (s.outcome === 'dead') run.autopsy = PZ.Autopsy.snapshot(s);
      const r = PZ.Run.endFloor(run, s);
      run.deedsNew = (run.deedsNew || []).concat(PZ.Meta.settle(this.store.meta, run));
      if (s.boss && s.outcome === 'exit' && this.store.meta.bosses[s.act]) this.store.meta.bosses[s.act].slain++;
      if (s.dreadTolled) this.store.codex.foes.dread = true;
      const rv = run.revenant, mr = this.store.meta.revenant;
      if (rv && rv.slain && !rv.rested) {
        rv.rested = true;
        this.store.meta.laidToRest++;
        if (mr && mr.runNo === rv.runNo && mr.name === rv.name) this.store.meta.revenant = null;
      }
      for (const b of PZ.ROSTER) if (run.seen[b]) this.store.codex.bodies[b] = true;
      if (r === 'dead' || r === 'victory') { this.endRun(); return; }
      UI.save(this.store);
      this.transition(() => {
        UI.showHUD(false);
        this.state = 'menu';
        if (r === 'draft' || r === 'draft-rare' || r === 'relic' || r === 'ossuary') this.showDraft(r);
        else this.showDoors();
      });
    },
    showDraft(kind) {
      const run = this.run, ids = PZ.Run.makeDraft(run, kind);
      ids.forEach((id) => this.codexPerk(id));
      if (!ids.length) { this.showDoors(); return; }
      const on = () => this.transition(() => this.showDoors(), 0.25, 0.35);
      UI.draft(this, ids, kind, (id) => { PZ.Run.takePerk(run, id); on(); }, () => { PZ.Run.skipDraft(run); on(); });
    },
    showDoors() {
      const run = this.run;
      const types = PZ.Run.makeDoors(run);
      UI.doors(this, types, (t) => {
        UI.keys(null);
        PZ.Run.chooseDoor(run, t);
        this.transition(() => this.beginFloor(), 0.35, 0.55);
      });
    },
    // an ossuary raises a perk before its crowd (false: none can rise, so straight to the fight)
    showOssuary() {
      const run = this.run, ids = PZ.Run.makeOssuary(run);
      if (!ids.length) return false;
      this.state = 'menu';
      UI.showHUD(false);
      UI.ossuary(this, ids, (id) => { UI.keys(null); PZ.Run.upgradePerk(run, id); this.transition(() => this.beginFloor(true), 0.35, 0.55); });
      return true;
    },
    showShrine() {
      const run = this.run;
      const sh = PZ.Run.makeShrine(run);
      sh.stock.forEach((id) => this.codexPerk(id));
      UI.showHUD(false);
      UI.shrine(this, sh, () => { PZ.Run.finishRestRoom(run); this.transition(() => this.showDoors(), 0.25, 0.35); });
    },
    showPact() {
      const run = this.run;
      const offers = PZ.Run.makePact(run);
      UI.showHUD(false);
      const leave = () => { PZ.Run.finishRestRoom(run); this.transition(() => this.showDoors(), 0.25, 0.35); };
      if (!offers.length) { leave(); return; }
      UI.pact(this, offers, (o) => { PZ.Run.takePact(run, o); this.codexPerk(o.curse); this.codexPerk(o.perk); leave(); }, () => { PZ.Run.refusePact(run); leave(); });
    },
    codexPerk(id) { this.store.codex.perks[id] = true; },

    endRun() {
      const run = this.run;
      const st = this.store;
      const rec = st.records[run.tier] || (st.records[run.tier] = { best: 0, wins: 0, fastest: 0, score: 0 });
      const prev = Object.assign({}, rec);
      const floor = run.outcome === 'victory' ? run.bal.floors : run.deathFloor;
      rec.best = Math.max(rec.best || 0, floor);
      PZ.Meta.recordBodies(st.meta, run);
      const ghost = PZ.Meta.makeRevenant(run, st.runs);
      if (ghost) st.meta.revenant = ghost;
      const score = PZ.Run.score(run);
      const newRecord = score > (rec.score || 0);
      rec.score = Math.max(rec.score || 0, score);
      let unlocked = 0;
      if (run.outcome === 'victory') {
        rec.wins = (rec.wins || 0) + 1;
        const nw = st.meta.natureWins;
        nw[run.nature] = Math.max(nw[run.nature] === undefined ? -1 : nw[run.nature], run.tier);
        if (!rec.fastest || run.stats.time < rec.fastest) rec.fastest = run.stats.time;
        if (run.tier >= st.unlocked && run.tier < PZ.TIERS.length - 1) { st.unlocked = run.tier + 1; unlocked = st.unlocked; }
      }
      UI.save(st);
      this.transition(() => {
        this.state = 'summary';
        UI.showHUD(false); UI.letterbox(false);
        UI.summary(this, run, newRecord, unlocked, prev);
      }, 0.6, 0.6);
    },

    pause() {
      if (this.state !== 'play') return;
      this.state = 'pause';
      UI.pause(this);
    },
    resume() {
      if (this.state !== 'pause') return;
      UI.clear(); UI.keys(null);
      this.state = 'play';
      for (const k in input.keys) input.keys[k] = false;
    },
    abandon() {
      if (!this.run) return this.toTitle();
      this.s.outcome = 'dead'; this.s.deathCause = 'surrender';
      this.state = 'play';
      UI.clear();
      this.endT = 0.01;
    },

    // ---- frame
    frame(dt, now) {
      const t0 = performance.now();
      const r = this.renderer;
      this.stepTransition();
      let s = null, alpha = 1, mode = 'menu';
      if (this.state === 'title' && this.demo) {
        s = this.demo; mode = 'title';
        this.acc += dt;
        while (this.acc >= STEP) { PZ.Game.step(s, this.demoInput(s, s.realT), STEP); s.events.length = 0; this.acc -= STEP; }
        alpha = this.acc / STEP;
        r.aimX = undefined;
      } else if (this.state === 'play' && this.s) {
        s = this.s; mode = 'play';
        this.acc += dt;
        let n = 0;
        const tSim = performance.now();
        while (this.acc >= STEP && n < 24) {
          if (this.godMode) { s.player.invuln = Math.max(s.player.invuln, 0.2); }
          PZ.Game.step(s, this.autopilot ? autoInput(s) : buildInput(s), STEP);
          consumeInput(s);
          this.acc -= STEP; n++;
        }
        this.simMs = performance.now() - tSim; this.simSteps = n;
        PZ.Meta.observe(this.run, s, s.events); // before the renderer consumes (and clears) them
        for (const ev of s.events) if (ev.type === 'introend') {
          PZ.Meta.markIntro(this.store.meta, ev.id);
          input.attackBuf = input.altBuf = input.parryBuf = input.possessBuf = 0; input.mouseDown = false; // (a press made while it played is not a blow)
          if (!this.introTitled) UI.banner(s.bossName, s.bossSub);
        }
        if (n >= 24) this.acc = 0;
        alpha = this.acc / STEP;
        const cam = r.camera;
        if (!input.kbAim) { r.aimX = cam.toWorldX(input.mx * r.dpr); r.aimY = cam.toWorldY(input.my * r.dpr); }
        else { r.aimX = inp.ax; r.aimY = inp.ay; }
        if (this.store.runs <= 3) { UI.teach(this.run, s.events); this.teachParry(s); }
        r.consume(s);
        UI.updateHUD(s, this.run, !!s.intro && this.canSkip(), this.store.runs <= 3);
        // floor end
        if (s.outcome && !this.transitioning) {
          this.endT += dt;
          const wait = s.outcome === 'exit' ? 0.55 : 1.7;
          if (this.endT >= wait && this.endT - dt < wait) this.finishFloor();
        }
      } else if (this.s && (this.state === 'pause' || this.state === 'menu' || this.state === 'summary')) {
        s = this.s; alpha = 1; mode = this.state;
      } else if (this.demo) { s = this.demo; mode = this.state; }
      // backdrop dimming for menus (dithered dissolve toward the background)
      const dimT = PZ.UI.deep ? 0.86 : this.state === 'play' ? 0 : this.state === 'title' ? 0.3 : this.state === 'pause' ? 0.5 : 0.62;
      r.dim = (r.dim || 0) + (dimT - (r.dim || 0)) * (1 - Math.exp(-dt * 8));
      UI.peekHint(this, this.state === 'menu' && !!this.run && !this.transitioning);
      if (this.run && this.run.pendingResonance && this.state === 'play' && this.s && this.s.realT > 1.8 && !this.transitioning) {
        const t = this.run.pendingResonance; this.run.pendingResonance = null;
        const R = PZ.RESONANCE[t];
        UI.banner('RESONANCE · ' + R.name.toUpperCase(), R.desc);
        PZ.Audio.uiSound('resonance');
        this.bannerAt = performance.now();
      }
      // deeds completed mid-run: one banner at a time, never over a resonance
      const dq = this.run && this.run.deeds && this.run.deeds.queue;
      if (dq && dq.length && this.state === 'play' && !this.transitioning && performance.now() - (this.bannerAt || 0) > 2800) {
        const d = PZ.DEED_BY_ID[dq.shift()];
        UI.banner('DEED · ' + d.name.toUpperCase(), d.reward ? 'unlocked · ' + PZ.Meta.rewardText(d) : d.hint);
        PZ.Audio.uiSound('resonance');
        this.bannerAt = performance.now();
      }
      // Behind a menu the world is frozen: once the dim has settled, the last frame stays on screen and the scene
      // is not drawn again (each frame would cost a full upload into WebGL for no change). Under the build peek,
      // which covers it all, it stops at once. A resize or a palette change draws it again.
      const still = mode !== 'play' && mode !== 'title' && !this.transitioning;
      const covered = still && UI.peekOpen();
      const hold = still && !r.dirty && (covered || Math.abs(dimT - r.dim) < 0.004) ? (covered ? 2 : 1) : 0;
      const tDraw = performance.now();
      if (!hold || r.held !== hold) { r.render(s, alpha, dt, mode); r.dirty = false; }
      else r.postMs = 0;
      r.held = hold;
      this.drawMs = performance.now() - tDraw;
      this.govern(dt, mode);
      PZ.Audio.setTimeScale(mode === 'play' && s ? s.timeScale : 1, mode === 'play' && !!s && !s.outcome);
      // the score follows the floor: its clock is world time, its layers the state of the fight
      const live = (this.state === 'play' || this.state === 'pause') && this.s ? this.s : null;
      PZ.Music.update(dt, {
        state: this.state, act: live && live.act, bossFloor: !!(live && live.boss), boss: !!(live && live.boss && !PZ.Bosses.allDead(live)), intro: !!(live && live.intro), ts: live ? live.timeScale : 1,
        spirit: !!(live && live.player && live.player.body === 'spirit'), attackers: live ? live.attackers : 0,
        tolled: !!(live && live.dreadTolled), outcome: live ? live.outcome : null,
      });
      const ms = performance.now() - t0;
      this.perf(dt, ms, s);
    },

    // FPS counter (settings), and with ?perf=1 or F3 a breakdown: where each frame's milliseconds go
    perf(dt, ms, s) {
      const fps = document.getElementById('fps');
      this.fpsAcc = (this.fpsAcc || 0) + dt; this.fpsN = (this.fpsN || 0) + 1;
      const P = this.pf || (this.pf = { sim: 0, steps: 0, draw: 0, post: 0, cpu: 0, worst: 0 });
      P.sim += this.simMs || 0; P.steps += this.simSteps || 0; P.draw += (this.drawMs || 0) - (this.renderer.postMs || 0); P.post += this.renderer.postMs || 0; P.cpu += ms;
      P.worst = Math.max(P.worst, dt * 1000);
      if (PERF) this.renderer.prof = this.renderer.prof || {}; else this.renderer.prof = null;
      this.simMs = 0; this.simSteps = 0;
      if (this.fpsAcc > 0.5) {
        const n = this.fpsN, f = Math.round(n / this.fpsAcc);
        if (PERF) {
          const r = this.renderer;
          let parts = 0;
          for (const q of r.fx.parts) if (q.on) parts++;
          fps.textContent = `${f} FPS · worst ${P.worst.toFixed(0)} ms\n` +
            `cpu ${(P.cpu / n).toFixed(1)} ms: sim ${(P.sim / n).toFixed(1)} (${(P.steps / n).toFixed(1)} steps) · draw ${(P.draw / n).toFixed(1)} · post ${(P.post / n).toFixed(1)}\n` +
            `scene ${r.scene.width}×${r.scene.height} → ${r.glCanvas.width}×${r.glCanvas.height} · detail ${this.store.settings.res}${this.store.settings.res === 'auto' ? ' ×' + (r.autoScale || 1) : ''}${r.held ? ' · held' : ''}` +
            (s ? `\nents ${s.entities.length} · bolts ${s.projs.length} · fx ${parts} · voices ${PZ.Audio.voices}` : '') +
            (r.prof ? '\n' + Object.entries(r.prof).map(([k, v]) => k + ' ' + (v / n).toFixed(1)).join(' · ') : '');
          if (r.prof) for (const k in r.prof) r.prof[k] = 0;
        } else if (this.store.settings.fps) fps.textContent = f + ' FPS';
        this.fpsAcc = 0; this.fpsN = 0;
        this.pf = null;
      }
      if (!DEBUG) return;
      const c = document.getElementById('frametime');
      const g = c.getContext('2d');
      this.ft = this.ft || new Float32Array(240); this.ftI = ((this.ftI || 0) + 1) % 240;
      this.ft[this.ftI] = ms; this.dtHist = this.dtHist || new Float32Array(240); this.dtHist[this.ftI] = dt * 1000;
      const fg = getComputedStyle(document.body).getPropertyValue('--fg'), bg = getComputedStyle(document.body).getPropertyValue('--bg');
      g.fillStyle = bg; g.fillRect(0, 0, 240, 70);
      g.strokeStyle = fg; g.globalAlpha = 0.4; g.beginPath(); g.moveTo(0, 70 - 16.7 * 2); g.lineTo(240, 70 - 16.7 * 2); g.stroke(); g.globalAlpha = 1;
      g.fillStyle = fg;
      for (let i = 0; i < 240; i++) { const j = (this.ftI + 1 + i) % 240; const h = Math.min(70, this.ft[j] * 2); g.fillRect(i, 70 - h, 1, h); const d = Math.min(70, this.dtHist[j] * 2); g.fillRect(i, 70 - d, 1, 1); }
      g.font = '10px monospace'; g.fillText('cpu ' + ms.toFixed(1) + 'ms  frame ' + (dt * 1000).toFixed(1) + 'ms', 4, 11);
    },
  };

  // simple autopilot for visual testing
  function autoInput(s) {
    const p = s.player;
    let tx = p.x, ty = p.y, best = 1e9;
    if (p.body === 'spirit') {
      for (const h of s.husks) { const d = V.dist(h.x, h.y, p.x, p.y); if (d < best) { best = d; tx = h.x; ty = h.y; } }
    } else {
      for (const e of s.entities) { if (!e.alive || e.team !== 'enemy') continue; const d = V.dist(e.x, e.y, p.x, p.y); if (d < best) { best = d; tx = e.x; ty = e.y; } }
      if (s.portalOpen) { tx = s.arena.portal.x; ty = s.arena.portal.y; }
    }
    const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy) || 1;
    const orbit = l < 90 && p.body !== 'spirit' ? 1 : 0;
    inp.mx = (dx / l) * (1 - orbit) + (-dy / l) * orbit; inp.my = (dy / l) * (1 - orbit) + (dx / l) * orbit;
    inp.ax = tx; inp.ay = ty;
    inp.attack = p.atk && l < 140;
    inp.alt = false; inp.parry = false; inp.possess = false; inp.wait = false;
    return inp;
  }

  function debugKey(code) {
    const s = App.s; if (!s) return;
    if (code === 'KeyG') { App.godMode = !App.godMode; UI.banner(App.godMode ? 'god mode' : 'mortal', ''); }
    if (code === 'KeyN') { s.portalOpen = true; s.outcome = 'exit'; }
    if (code === 'KeyL') { for (const e of s.entities) if (e.alive && e.team === 'enemy' && !e.def.unkillable) PZ.Game.kill(s, e, s.player); }
    if (code === 'KeyH' && s.player.body !== 'spirit') s.player.hp = s.player.maxHp;
    if (code === 'KeyB') {
      const body = PZ.ROSTER[Math.floor(Math.random() * PZ.ROSTER.length)];
      const cam = App.renderer.camera;
      const e = PZ.Game.makeEntity(s, body, cam.toWorldX(input.mx * App.renderer.dpr), cam.toWorldY(input.my * App.renderer.dpr), 'enemy');
      PZ.Game.computeAtk(s, e);
    }
    if (code === 'KeyP') {
      // stress test: particles + enemies
      for (let i = 0; i < 300; i++) App.renderer.fx.particle(640 + (Math.random() - 0.5) * 900, 400 + (Math.random() - 0.5) * 500, (Math.random() - 0.5) * 400, (Math.random() - 0.5) * 400, 3, 3, 1, 1, false, 0.5);
      for (let i = 0; i < 20; i++) { const c = s.arena.spawnCells[Math.floor(Math.random() * s.arena.spawnCells.length)]; const e = PZ.Game.makeEntity(s, PZ.ROSTER[i % 10], c.x, c.y, 'enemy'); PZ.Game.computeAtk(s, e); }
    }
  }

  PZ.App = App;
  window.addEventListener('load', () => App.init());
})();
