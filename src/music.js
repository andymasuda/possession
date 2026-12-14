// Music: recorded tracks (audio/music/), mixed by the state of the game.
// One bed plays at a time (title, rest, an act, a boss), crossfading as you move between them, and
// each bed resumes where it left off. Three layers sit on top of a floor's bed: spirit (no host),
// tension (enemies striking), dread (the bell has tolled). When time freezes the music is muffled and
// drawn back; death and victory each have a sting.
// Tracks stream through <audio> elements (decoded whole, the set would take hundreds of MB), routed
// through WebAudio for the filter. A looping track crossfades into its own start on a second element,
// so a seam in the file is never heard.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const XF = 4; // loop crossfade, seconds

  // gain: level trim per track (1 = as delivered). bed: one of these plays at a time.
  // start: a boss bed begins every fight at this second of its track (not where it left off), struck in by a
  // bell. Chosen by ear; for reference, the fights' turns (sim, BOSSTIME=1, 300 runs, real s, median):
  //  boss1: she screams at 34, falls at 65 · boss2: hungers 31, stirs 61, one falls ~75, both 86 ·
  //  boss3: the procession falls 17, the King rises 43, his last breath 58, he falls 72
  const TRACKS = {
    title: { bed: true, gain: 1 },
    rest: { bed: true, gain: 1 },
    act1: { bed: true, gain: 1 },
    act2: { bed: true, gain: 1 },
    act3: { bed: true, gain: 1 },
    boss1: { bed: true, gain: 1, start: 47 },
    boss2: { bed: true, gain: 1, start: 55 },
    boss3: { bed: true, gain: 1, start: 0 },
    spirit: { gain: 1 },
    tension: { gain: 1 },
    dread: { gain: 1 },
    death: { once: true, gain: 1 },
    victory: { once: true, gain: 1 },
  };

  const play = (el) => { const p = el.play(); if (p && p.catch) p.catch(() => {}); };

  class Track {
    constructor(M, name, def) {
      this.M = M; this.name = name; this.def = def;
      this.els = null; this.cur = 0; this.xf = false;
      this.v = 0; this.target = 0; this.playing = false; this.pos = 0; this.dead = false;
    }
    // elements are made on first use, so a track never needed is never fetched
    make() {
      if (this.els) return;
      const M = this.M, n = this.def.once ? 1 : 2;
      this.els = []; this.gains = [];
      for (let i = 0; i < n; i++) {
        const el = new Audio();
        el.preload = 'auto';
        el.src = M.base + this.name + '.mp3';
        el.addEventListener('error', () => { this.dead = true; this.playing = false; });
        if (this.def.once) el.addEventListener('ended', () => { this.playing = false; this.target = this.v = 0; });
        let g = null;
        if (M.routed) {
          g = M.ctx.createGain(); g.gain.value = 0;
          M.ctx.createMediaElementSource(el).connect(g); g.connect(M.bus);
        } else el.volume = 0;
        this.els.push(el); this.gains.push(g);
      }
    }
    seek(el, t) {
      if (el.readyState >= 1) el.currentTime = t;
      else el.addEventListener('loadedmetadata', () => { el.currentTime = t; }, { once: true });
    }
    start(from) {
      this.make();
      if (this.dead) return;
      const el = this.els[this.cur];
      this.seek(el, from);
      play(el);
      this.playing = true; this.xf = false;
    }
    stop() {
      if (!this.els) return;
      this.pos = this.els[this.cur].currentTime || 0;
      for (const e of this.els) e.pause();
      this.playing = false; this.xf = false;
    }
    setOut(i, x) {
      if (this.gains[i]) this.gains[i].gain.setTargetAtTime(x, this.M.ctx.currentTime, 0.03);
      else this.els[i].volume = Math.max(0, Math.min(1, x));
    }
    // dt: real seconds; tau: fade time constant toward the target; master: the overall level
    tick(dt, tau, master) {
      this.v += (this.target - this.v) * (1 - Math.exp(-dt / tau));
      if (this.target === 0 && this.v < 0.002) this.v = 0;
      if (!this.playing) {
        if (this.target > 0 && !this.dead && !this.def.once) this.start(this.pos);
        return;
      }
      const out = this.v * this.def.gain * master;
      if (this.def.once) { this.setOut(0, out); return; }
      if (this.v === 0) { this.setOut(0, 0); this.setOut(1, 0); this.stop(); return; }
      // the loop: near the end, the other element starts from the top and the two crossfade (equal power)
      const a = this.els[this.cur], b = this.els[1 - this.cur], D = a.duration;
      let k = 0;
      if (D > XF * 3) {
        if (!this.xf && a.currentTime >= D - XF) { b.currentTime = 0; play(b); this.xf = true; }
        if (this.xf) {
          k = a.ended ? 1 : Math.min(1, (a.currentTime - (D - XF)) / XF);
          if (k >= 1) { a.pause(); this.setOut(this.cur, 0); this.cur = 1 - this.cur; this.xf = false; k = 0; }
        }
      } else if (a.ended) { a.currentTime = 0; play(a); }
      this.setOut(this.cur, out * Math.cos(k * Math.PI / 2));
      this.setOut(1 - this.cur, out * Math.sin(k * Math.PI / 2));
    }
  }

  const M = {
    ok: false, vol: 0.15, base: 'audio/music/', bed: null, outcome: null, bossUp: false, warm: 0, duck: 1, tracks: {},

    init() {
      const a = PZ.Audio;
      if (!a || !a.ok || this.ok || typeof Audio === 'undefined') return;
      this.ctx = a.ctx;
      // a page opened from file:// can't route media through WebAudio (it plays silence): there the
      // elements play straight out, without the frozen-time filter
      this.routed = !(typeof location !== 'undefined' && location.protocol === 'file:');
      if (this.routed) {
        // tracks -> bus -> tone (closes as time stops) -> the compressor (past the sound volume, which is the effects')
        this.tone = this.ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 18000; this.tone.Q.value = 0.5;
        this.tone.connect(a.comp);
        this.bus = this.ctx.createGain(); this.bus.connect(this.tone);
        this.bellBus = this.ctx.createGain(); this.bellBus.gain.value = 0; this.bellBus.connect(this.bus); // the boss bell, at the music's volume
      }
      for (const n in TRACKS) this.tracks[n] = new Track(this, n, TRACKS[n]);
      this.tracks.title.make(); this.tracks.rest.make();
      // a hidden tab gets no frames to mix with: hush until it's back
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
        if (document.hidden) for (const n in this.tracks) { const t = this.tracks[n]; if (t.playing) { t.stop(); t.v = 0; } }
      });
      this.ok = true;
    },

    setVolume(v) { this.vol = PZ.Audio.taper(v); },

    // a boss fight begins: a great bell strikes the track in (on the music's bus: the music volume, muffled by frozen time)
    bossBell() {
      const A = PZ.Audio;
      if (!A || !A.ok || !A.bell) return;
      let bus = A.master;
      if (this.bellBus) { this.bellBus.gain.setValueAtTime(this.vol * 0.45, this.ctx.currentTime); bus = this.bellBus; }
      A.bell(82.4, 0.34, 6, bus); A.bell(87.0, 0.16, 5, bus, 0.015); // two bronzes a little apart: it beats as it rings
      A.tone(41.2, 30, 2.2, 'sine', 0.45, bus);
      A.noise(0.06, 'bandpass', 1500, 1500, 2, 0.18, bus);
    },

    // a sting plays once, over everything
    sting(t) {
      if (t.dead) return;
      t.make(); t.target = t.v = 1; t.els[0].currentTime = 0; t.playing = true; play(t.els[0]);
    },

    // Called every frame. st: { state, act, bossFloor, boss (alive), intro (its entrance is playing), ts, spirit, attackers, tolled, outcome }
    update(dt, st) {
      if (!this.ok) { this.init(); if (!this.ok) return; }
      dt = Math.min(dt, 0.1);
      const T = this.tracks, live = st.state === 'play' || st.state === 'pause';
      const act = Math.max(1, Math.min(3, st.act || 1));
      const want = { spirit: 0, tension: 0, dread: 0 };
      let bed = 'rest', bedLevel = 1;
      if (st.state === 'title') bed = 'title';
      else if (live) {
        bed = (st.boss && !st.intro ? 'boss' : 'act') + act; // (through a boss's entrance the act's own bed, low: the boss's bell strikes as the fight begins)
        // the King falls: the victory sting, and the throne room goes quiet
        const kingDown = act === 3 && st.bossFloor && !st.boss;
        if (kingDown && this.bossUp) this.sting(T.victory);
        this.bossUp = !!st.boss;
        if (st.outcome || kingDown) bedLevel = 0;
        else if (st.intro) bedLevel = 0.3;
        else {
          if (st.spirit) { want.spirit = st.boss ? 0.7 : 0.9; bedLevel = st.boss ? 0.6 : 0.45; }
          if (!st.boss) {
            want.tension = 0.8 * Math.min(1, (st.attackers || 0) / 3);
            if (st.tolled) { want.dread = 0.9; bedLevel = Math.min(bedLevel, 0.6); }
          }
        }
        // fetch what this act may need next
        if (this.warm !== act) { this.warm = act; for (const n of ['act' + act, 'boss' + act, 'spirit', 'tension', 'dread']) T[n].make(); }
      }
      // death: everything falls away under the sting
      if (live && st.outcome === 'dead' && this.outcome !== 'dead') this.sting(T.death);
      this.outcome = live ? st.outcome || null : null;
      if (this.bed !== bed) {
        if (this.bed) T[this.bed].target = 0;
        this.bed = bed;
        if (T[bed].def.start !== undefined && !T[bed].playing) { T[bed].pos = T[bed].def.start; this.bossBell(); } // a boss fight: a bell, then its track from its cue
      }
      T[bed].target = bedLevel;
      for (const n in want) T[n].target = live ? want[n] : 0;

      // frozen time: muffled and drawn back. Paused: further still.
      const rate = st.state === 'pause' ? 0 : live ? Math.max(0, Math.min(1, st.ts)) : 1;
      const duck = st.state === 'pause' ? 0.55 : 0.7 + 0.3 * rate;
      this.duck += (duck - this.duck) * (1 - Math.exp(-dt / 0.25));
      if (this.routed) {
        const cutoff = st.state === 'pause' ? 900 : 700 + 17300 * Math.pow(rate, 1.5);
        this.tone.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.12);
      }
      const master = this.vol * 0.5 * this.duck; // (the sound volume no longer scales music: 0.5 keeps it where it sat)
      for (const n in T) {
        const t = T[n];
        // beds crossfade slowly, layers come in a little quicker; a floor that ends drops fast
        const tau = live && st.outcome && !t.def.once ? 0.5 : t.def.bed ? 1.2 : t.target > t.v ? 0.6 : 1.0;
        t.tick(dt, tau, master);
      }
    },
  };

  PZ.Music = M;
})();
