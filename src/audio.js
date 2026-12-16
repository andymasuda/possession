// Procedural sound. Every effect is synthesized with WebAudio (no asset files).
// World sounds run through a low-pass tied to the time scale: when you stand still the
// world is muffled and a low drone hums; when you move, the sound opens up.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];
  const semis = (n) => Math.pow(2, n / 12);

  const A = {
    ctx: null, ok: false, vol: 0.7, voices: 0, last: {},
    essN: 0, essT: 0,

    init(vol) {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.master = ctx.createGain();
      const comp = (this.comp = ctx.createDynamicsCompressor()); // music joins here, after the sound volume
      comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.15;
      this.master.connect(comp); comp.connect(ctx.destination);
      // world bus: muffled by frozen time
      this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 18000; this.lp.Q.value = 0.6;
      this.world = ctx.createGain(); this.world.connect(this.lp); this.lp.connect(this.master);
      // ui bus
      this.ui = ctx.createGain(); this.ui.gain.value = 0.7; this.ui.connect(this.master);
      // noise
      const len = ctx.sampleRate;
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // frozen-time drone
      this.drone = ctx.createGain(); this.drone.gain.value = 0; this.drone.connect(this.master);
      const dl = ctx.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 420; dl.connect(this.drone);
      for (const [f, type, g] of [[55, 'sine', 0.5], [55.4, 'triangle', 0.25], [82.6, 'sine', 0.18]]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
        const og = ctx.createGain(); og.gain.value = g; o.connect(og); og.connect(dl); o.start();
      }
      const nz = ctx.createBufferSource(); nz.buffer = this.noiseBuf; nz.loop = true;
      const nb = ctx.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = 260; nb.Q.value = 1.4;
      const ng = ctx.createGain(); ng.gain.value = 0.12; nz.connect(nb); nb.connect(ng); ng.connect(dl); nz.start();
      this.ok = true;
      this.setVolume(vol === undefined ? this.vol : vol);
    },

    // the volume sliders are an audio taper: half way is 15% of full (what sounded right), and the ear
    // hears equal steps either side of it. Music uses it too.
    taper(v) { return Math.pow(Math.max(0, Math.min(1, v)), 2.737); },
    setVolume(v) {
      this.vol = v;
      if (this.ok) this.master.gain.setTargetAtTime(this.taper(v) * 0.9, this.ctx.currentTime, 0.05);
    },

    // ts: world time scale (0..1); playing: whether a floor is live (drone only then)
    setTimeScale(ts, playing) {
      if (!this.ok) return;
      const t = this.ctx.currentTime;
      const f = 380 + 17600 * Math.pow(Math.max(0, Math.min(1, ts)), 1.6);
      this.lp.frequency.setTargetAtTime(f, t, 0.04);
      this.drone.gain.setTargetAtTime(playing ? 0.05 * (1 - ts) : 0, t, 0.15);
    },

    // ---------------------------------------------------------------- primitives
    gate(key, minGap) {
      if (!this.ok || this.vol <= 0) return false;
      const now = this.ctx.currentTime;
      if (this.last[key] !== undefined && now - this.last[key] < minGap) return false;
      this.last[key] = now;
      return this.voices < 48;
    },
    _track(node, end) {
      this.voices++;
      node.onended = () => { this.voices--; };
      node.stop(end + 0.05);
    },
    tone(f0, f1, dur, type, peak, bus, delay, attack) {
      const ctx = this.ctx, t = ctx.currentTime + (delay || 0);
      const o = ctx.createOscillator(); o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      const g = ctx.createGain();
      const at = attack || 0.003;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + at);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      o.connect(g); g.connect(bus || this.world);
      o.start(t); this._track(o, t + at + dur);
    },
    noise(dur, ftype, f0, f1, q, peak, bus, delay, attack) {
      const ctx = this.ctx, t = ctx.currentTime + (delay || 0);
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
      const fl = ctx.createBiquadFilter(); fl.type = ftype; fl.Q.value = q || 0.8;
      fl.frequency.setValueAtTime(f0, t);
      if (f1 && f1 !== f0) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      const g = ctx.createGain();
      const at = attack || 0.002;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + at);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      src.connect(fl); fl.connect(g); g.connect(bus || this.world);
      src.start(t, Math.random() * 0.8); this._track(src, t + at + dur);
    },
    bell(f, peak, len, bus, delay) {
      const parts = [[1, 1, 1], [2.0, 0.55, 0.7], [2.76, 0.45, 0.55], [5.4, 0.2, 0.3], [8.93, 0.1, 0.18]];
      for (const [m, a, l] of parts) this.tone(f * m, f * m * 0.998, len * l, 'sine', peak * a, bus, delay, 0.004);
    },
    jit(x, amt) { return x * (1 + (Math.random() - 0.5) * 2 * (amt || 0.06)); },

    // ---------------------------------------------------------------- effects
    // A hit on an enemy. power = damage dealt; ff = enemy-on-enemy; bonus = perk damage
    hit(power, ff, bonus, r) {
      if (!this.gate('hit', 0.025)) return;
      const k = ff ? 0.55 : 1;
      const p = Math.min(4, power);
      const body = Math.max(0.6, Math.min(1.5, 15 / (r || 15))); // big bodies thud lower
      this.tone(this.jit((170 - p * 12) * body), 42, 0.11 + p * 0.03, 'sine', 0.55 * k, null);
      this.noise(0.06 + p * 0.012, 'bandpass', this.jit(2600), 800, 1.1, 0.34 * k, null);
      this.tone(this.jit(420), 160, 0.05, 'square', 0.05 * k, null);
      if (bonus > 0) { this.tone(1320, 1320, 0.09, 'triangle', 0.1, null, 0.01); this.tone(1980, 1980, 0.12, 'sine', 0.06, null, 0.03); }
    },
    // An enemy dies. combo = multi-kill count; you = by your hand
    kill(combo, you) {
      if (!this.gate('kill', 0.03)) return;
      const k = you ? 1 : 0.6;
      this.tone(this.jit(120), 28, 0.34, 'sine', 0.7 * k, null);
      this.noise(0.2, 'lowpass', 3200, 300, 0.7, 0.42 * k, null);
      this.noise(0.05, 'highpass', 5000, 5000, 0.7, 0.18 * k, null);
      if (you) {
        const n = PENTA[Math.min(PENTA.length - 1, Math.max(0, combo - 1))];
        this.tone(660 * semis(n), 660 * semis(n), 0.16, 'triangle', 0.1, null, 0.015);
      }
    },
    hurt() {
      if (!this.gate('hurt', 0.05)) return;
      this.tone(100, 36, 0.32, 'sine', 0.85, this.master);
      this.noise(0.22, 'bandpass', 700, 300, 0.9, 0.5, this.master);
      this.tone(230, 110, 0.16, 'square', 0.08, this.master);
      this.tone(3100, 2900, 0.35, 'sine', 0.035, this.master, 0.02);
    },
    swing(kind, ghost) {
      if (!this.gate('swing', 0.04)) return;
      const k = ghost ? 0.4 : 1;
      if (kind === 'arc') { this.noise(0.12, 'bandpass', 500, 2800, 2.2, 0.22 * k, null); this.tone(this.jit(240), 120, 0.08, 'triangle', 0.05 * k, null); }
      else if (kind === 'dash') { this.noise(0.22, 'bandpass', 260, 2000, 1.6, 0.26 * k, null); this.tone(180, 520, 0.18, 'sine', 0.08 * k, null); }
      else if (kind === 'hook') { this.noise(0.2, 'bandpass', 1800, 700, 2.5, 0.16 * k, null); this.tone(this.jit(520), 260, 0.12, 'triangle', 0.07 * k, null); } // a chain paying out
      else if (kind === 'shot') { this.tone(this.jit(1500), 420, 0.08, 'triangle', 0.16 * k, null); this.noise(0.03, 'highpass', 4000, 4000, 0.7, 0.12 * k, null); }
      else if (kind === 'lob') { this.noise(0.18, 'bandpass', 300, 1100, 1.4, 0.2 * k, null); this.tone(this.jit(150), 320, 0.16, 'sine', 0.12 * k, null); } // a heave
      else if (kind === 'summon') { this.tone(300, 900, 0.25, 'sine', 0.08, null); this.noise(0.25, 'bandpass', 400, 1600, 3, 0.08, null); }
    },
    boom(R, small, shock) {
      if (!this.gate(small ? 'pop' : 'boom', small ? 0.035 : 0.05)) return;
      if (shock) { this.tone(95, 38, 0.3, 'sine', 0.55, null); this.noise(0.25, 'lowpass', 900, 120, 0.7, 0.3, null); return; }
      if (small) { this.tone(this.jit(210), 60, 0.14, 'sine', 0.45, null); this.noise(0.1, 'lowpass', 2600, 400, 0.8, 0.3, null); return; }
      const sz = Math.min(1.6, R / 110);
      this.tone(78, 26, 0.5 * sz + 0.15, 'sine', 0.85, null);
      this.noise(0.45 * sz + 0.1, 'lowpass', 1600, 120, 0.7, 0.7, null);
      this.noise(0.08, 'highpass', 2500, 2500, 0.7, 0.25, null);
    },
    // a raise ring scored into the floor: a low grinding scrape (soft: the whole floor rising at once)
    // a thrown Bomb comes down: iron on stone
    bombland() { if (this.gate('bombland', 0.06)) { this.tone(this.jit(130), 55, 0.16, 'sine', 0.4, null); this.tone(this.jit(760), 610, 0.14, 'triangle', 0.07, null); this.noise(0.06, 'lowpass', 1400, 400, 0.8, 0.22, null); } },
    scrape(soft) {
      if (!this.gate('scrape', 0.09)) return;
      const k = soft ? 0.6 : 1;
      this.noise(0.32, 'bandpass', 900, 180, 4, 0.11 * k, null);
      this.tone(this.jit(70), 46, 0.3, 'triangle', 0.06 * k, null);
    },
    slam() {
      if (!this.gate('slam', 0.04)) return;
      this.tone(95, 34, 0.22, 'sine', 0.65, null);
      this.noise(0.12, 'lowpass', 1100, 200, 0.8, 0.45, null);
      this.noise(0.025, 'highpass', 3000, 3000, 0.7, 0.2, null);
    },
    clang() {
      if (!this.gate('clang', 0.05)) return;
      this.tone(this.jit(1250, 0.03), 1200, 0.22, 'square', 0.05, null);
      this.tone(this.jit(1870, 0.03), 1800, 0.18, 'sine', 0.09, null);
      this.noise(0.03, 'highpass', 4000, 4000, 0.7, 0.18, null);
    },
    possess() {
      if (!this.gate('possess', 0.08)) return;
      this.noise(0.28, 'bandpass', 220, 3200, 2, 0.2, this.master, 0, 0.22);
      this.tone(220, 880, 0.3, 'sine', 0.12, this.master, 0, 0.2);
      this.tone(880, 880, 0.6, 'sine', 0.1, this.master, 0.32);
      this.tone(1320, 1320, 0.5, 'triangle', 0.05, this.master, 0.34);
      this.tone(70, 40, 0.3, 'sine', 0.4, this.master, 0.3);
    },
    eject() {
      if (!this.gate('eject', 0.1)) return;
      for (let i = 0; i < 7; i++) this.tone(2000 + Math.random() * 3200, 0, 0.05 + Math.random() * 0.16, 'sine', 0.07, this.master, Math.random() * 0.07);
      this.noise(0.25, 'highpass', 2600, 2600, 0.7, 0.32, this.master);
      this.tone(320, 55, 0.45, 'sine', 0.4, this.master);
    },
    death() {
      if (!this.gate('death', 0.3)) return;
      const v = 0.7; // death sat too loud against the rest of the mix
      this.tone(130, 22, 1.4, 'sine', 0.9 * v, this.master);
      this.noise(1.2, 'lowpass', 2400, 80, 0.7, 0.55 * v, this.master);
      this.bell(98, 0.18 * v, 3, this.master, 0.05);
      this.bell(103.6, 0.12 * v, 3, this.master, 0.06);
    },
    knell() { if (this.gate('knell', 0.3)) { this.bell(165, 0.2, 2.2, null); this.noise(0.04, 'bandpass', 1400, 1400, 2, 0.12, null); } }, // Death Knell: a smaller bell than the Dread's
    toll() { if (this.gate('toll', 1)) { this.bell(110, 0.28, 4.5, this.master); this.noise(0.05, 'bandpass', 1800, 1800, 2, 0.15, this.master); } },
    bellPulse() { if (this.gate('bellp', 0.2)) this.bell(330, 0.1, 1.4, null); },
    portal() {
      if (!this.gate('portal', 0.5)) return;
      [440, 554.4, 659.3, 880].forEach((f, i) => this.tone(f, f, 1.1, 'sine', 0.07, this.master, i * 0.07, 0.01));
      this.noise(0.9, 'highpass', 3000, 7000, 0.7, 0.06, this.master, 0, 0.3);
    },
    multikill(n) {
      if (!this.gate('multi', 0.06)) return;
      const r = 220 * semis(PENTA[Math.min(PENTA.length - 1, n)]);
      for (const m of [1, 1.5, 2]) this.tone(r * m, r * m, 0.35, 'triangle', 0.07, this.master, 0.03);
      this.noise(0.12, 'bandpass', 3000, 6000, 1.5, 0.12, this.master, 0.03);
    },
    reaper() { if (this.gate('reaper', 0.05)) { this.noise(0.07, 'bandpass', 5200, 5200, 4, 0.14, null); this.tone(2640, 2640, 0.12, 'sine', 0.05, null); } },
    // Parry: contact click, a ringing steel note and bell that climb a semitone per chained parry,
    // a body thump and a deep drop, with a shimmer of air after.
    parry(n) {
      if (!this.gate('parry', 0.04)) return;
      const k = Math.pow(2, Math.min(7, (n || 1) - 1) / 12);
      const v = 0.7; // sat too loud in the mix
      this.noise(0.025, 'highpass', 5000, 5000, 0.7, 0.32 * v, this.master);
      this.tone(2400 * k, 2330 * k, 0.4, 'sine', 0.12 * v, this.master, 0, 0.002);
      this.tone(3610 * k, 3520 * k, 0.28, 'sine', 0.05 * v, this.master, 0, 0.002);
      this.tone(150, 48, 0.2, 'sine', 0.5 * v, this.master);
      this.bell(1046.5 * k, 0.1 * v, 1.6, this.master, 0.02);
      this.tone(78, 30, 0.38, 'sine', 0.45 * v, this.master, 0.01);
      this.noise(0.45, 'bandpass', 6000, 1500, 3, 0.06 * v, this.master, 0.02, 0.01);
    },
    // The Bone King
    // a decree: a low organ chord under a dry rattle of bone
    decree() {
      if (!this.gate('decree', 0.5)) return;
      for (const f of [55, 82.4, 110, 130.8]) this.tone(f, f, 1.1, 'sawtooth', 0.035, this.master, 0, 0.12);
      this.noise(0.5, 'bandpass', 900, 600, 3, 0.1, this.master, 0.05, 0.1);
    },
    // the spikes coming up through the flagstones
    spikes() { if (this.gate('spikes', 0.08)) { this.noise(0.14, 'bandpass', 1400, 500, 2, 0.35, null); this.tone(140, 60, 0.18, 'square', 0.1, null); } },
    // KNEEL: a great bell, struck flat
    kneelToll() { if (this.gate('kneel', 0.8)) { this.bell(65.4, 0.32, 5, this.master); this.bell(69.3, 0.18, 4, this.master, 0.02); this.tone(40, 26, 1.6, 'sine', 0.5, this.master); } },
    // the Necromancer's lantern blazing up (the King's burrow): a breath of flame, and a rising hum under it
    lantern() { if (this.gate('lantern', 0.5)) { this.noise(0.8, 'bandpass', 500, 2400, 1.6, 0.16, this.master, 0, 0.3); this.tone(130, 392, 0.9, 'sine', 0.12, this.master, 0, 0.3); this.tone(196, 588, 0.9, 'triangle', 0.04, this.master, 0.05, 0.3); } },
    // the greatsword: steel on the air
    sword() { if (this.gate('sword', 0.1)) { this.noise(0.22, 'bandpass', 2600, 700, 2.5, 0.22, null); this.tone(620, 380, 0.25, 'triangle', 0.05, null); } },
    // the beast's shriek
    shriek() { if (this.gate('shriek', 0.5)) { this.tone(900, 1500, 0.55, 'sawtooth', 0.06, this.master); this.tone(1340, 2100, 0.5, 'sawtooth', 0.04, this.master, 0.03); this.noise(0.6, 'bandpass', 2200, 3800, 4, 0.12, this.master); } },
    // the crown: a clear chime, falling or found
    crown(up) {
      if (!this.gate('crown', 0.4)) return;
      const fs = up ? [784, 988, 1175, 1568] : [1568, 1175, 988, 784];
      fs.forEach((f, i) => this.bell(f, 0.08, 2.2, this.master, i * 0.09));
    },

    phaseTurn(phase) {
      if (!this.gate('phaseturn', 1)) return;
      this.bell(phase === 3 ? 73.4 : 98, 0.3, 5, this.master);
      this.tone(55, 28, 1.4, 'sine', 0.55, this.master);
      this.noise(1.2, 'lowpass', 1800, 120, 0.7, 0.25, this.master);
    },
    // the Still: stone grinding as it creeps, and the snap of its hands
    creep() { if (this.gate('creep', 0.3)) this.noise(0.35, 'lowpass', 420, 160, 0.7, 0.16, this.master); },
    stone() { if (this.gate('stone', 0.3)) { this.tone(82, 38, 0.3, 'sine', 0.5, this.master); this.noise(0.18, 'bandpass', 1300, 380, 2, 0.3, this.master); this.noise(0.03, 'highpass', 3200, 3200, 0.7, 0.16, this.master); } }, // her entrance: turned to stone in your sight
    grab() { if (this.gate('grab', 0.2)) { this.noise(0.08, 'bandpass', 900, 400, 2, 0.4, this.master); this.tone(110, 45, 0.25, 'square', 0.12, this.master); } },
    blinkTell() { if (this.gate('blinkt', 0.3)) this.tone(1800, 2400, 0.3, 'sine', 0.03, this.master, 0, 0.25); },
    blink() { if (this.gate('blink', 0.3)) { this.noise(0.06, 'highpass', 3000, 3000, 0.7, 0.5, this.master); this.tone(90, 40, 0.5, 'sawtooth', 0.12, this.master); } },
    exchange() { if (this.gate('exch', 0.5)) { this.noise(0.4, 'bandpass', 300, 2400, 3, 0.2, this.master); this.tone(440, 110, 0.4, 'triangle', 0.06, this.master); } },
    // the glint before a blow you could parry: tiny and high, readable through a busy fight
    tink() { if (this.gate('tink', 0.06)) this.tone(3300, 3250, 0.07, 'sine', 0.04, this.master, 0, 0.001); },
    reflect() { if (this.gate('reflect', 0.05)) { this.tone(1760, 2200, 0.12, 'triangle', 0.12, null); this.noise(0.04, 'highpass', 3500, 3500, 0.7, 0.2, null); } },
    mark() { if (this.gate('mark', 0.08)) this.tone(160, 120, 0.22, 'sine', 0.16, null); },
    echo(kind) { if (this.gate('echo', 0.05)) { this.swing(kind, true); this.tone(this.jit(520), 300, 0.18, 'triangle', 0.04, null); } },
    rot() { if (this.gate('rot', 0.2)) { this.tone(72, 40, 0.16, 'sine', 0.35, null); this.noise(0.12, 'lowpass', 500, 150, 0.7, 0.15, null); } },
    heal() { if (this.gate('heal', 0.1)) { this.tone(523, 523, 0.14, 'sine', 0.07, this.master); this.tone(784, 784, 0.2, 'sine', 0.07, this.master, 0.08); } },
    fall() { if (this.gate('fall', 0.1)) this.tone(900, 90, 0.55, 'sine', 0.08, null); },
    ward() { if (this.gate('ward', 0.1)) { this.tone(990, 990, 0.4, 'sine', 0.1, this.master); this.tone(1485, 1485, 0.3, 'sine', 0.06, this.master, 0.02); } },
    essence() {
      if (!this.gate('ess', 0.03)) return;
      const now = this.ctx.currentTime;
      this.essN = now - this.essT < 0.6 ? this.essN + 1 : 0;
      this.essT = now;
      const f = 1046.5 * semis(PENTA[this.essN % 10]);
      this.tone(f, f, 0.12, 'sine', 0.045, this.ui);
    },
    ui_(kind) {
      if (!this.gate('ui' + kind, 0.03)) return;
      if (kind === 'hover') this.tone(1900, 1900, 0.025, 'sine', 0.02, this.ui);
      else if (kind === 'click') { this.tone(880, 590, 0.05, 'triangle', 0.08, this.ui); this.noise(0.015, 'highpass', 5000, 5000, 0.7, 0.05, this.ui); }
      else if (kind === 'pick') { this.tone(660, 660, 0.12, 'triangle', 0.08, this.ui); this.tone(990, 990, 0.25, 'triangle', 0.08, this.ui, 0.07); }
      else if (kind === 'wipe') this.noise(0.4, 'bandpass', 300, 2400, 1.5, 0.06, this.ui, 0, 0.15);
      else if (kind === 'resonance') { [0, 4, 7, 12].forEach((n, i) => this.tone(330 * semis(n), 330 * semis(n), 1.2, 'triangle', 0.06, this.ui, i * 0.06, 0.01)); this.bell(165, 0.12, 2.5, this.ui, 0.1); }
    },
  };
  A.uiSound = (k) => A.ui_(k);

  PZ.Audio = A;
})();
