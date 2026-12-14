// The Necromancer's entrance: take B, "the only living thing" (tools/necro-intro-preview.html). It rhymes with his
// end: there your soul relit his lantern and its spark ran down the crook into his hand; here his own spark climbs
// the crook and lights it. The fight's first picture, held in the dark: his six dead bowed and dim, the palanquin
// resting on the floor with its candles out, him kneeling on it asleep. A spotlight holds you; two heartbeats. The
// camera glides to him. His eyes open; he stands and breathes out. His spark climbs into the lantern, the flame
// catches and the light jumps to him; the candles catch from it one by one; his dead wake, front to back. HEAVE: the
// poles jump, he lifts the lantern, its light floods the hall, the title. The camera pulls back to you.
// The dark is the post pass's spotlight (one light: R.darkAt, darkR, darkK), so it follows one thing at a time: you,
// the glint of his eyes, the spark up the crook, then the lantern, whose radius grows into the flood.
// What it gives the scene: X.st.lift (px the palanquin and he sit lower while it rests) and X.st.cand (each candle's
// flame), read by drawProcession; his pose through a.cine (RIG.necro: pose, kneelF, bow, eyes, still, breathPh,
// flame, sparkUp). His carriers (dim, bowed, waking) and he himself (lowered with the palanquin) it draws itself.
// It never writes sim state: everything here is the renderer's, over the floor the sim holds still.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  PZ.Intros = PZ.Intros || {};
  const G = PZ.Rigs.G, TAU = Math.PI * 2;
  const NOSOUND = new Proxy({}, { get: () => () => {} });
  const A = new Proxy({}, { get: (_, k) => (PZ.Audio && PZ.Audio.ok ? PZ.Audio[k].bind(PZ.Audio) : NOSOUND[k]) });

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (u) => u * u * (3 - 2 * u), easeIn = (u) => u * u;
  const easeOutBack = (u, c) => 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
  const seg = (T, a, b) => clamp((T - a) / (b - a), 0, 1);
  const pulse = (T, t0, w) => Math.exp(-((T - t0) / w) * ((T - t0) / w));
  const catchCurve = (u) => (u <= 0 ? 0 : u < 0.12 ? 1.6 * smooth(u / 0.12) : 1 + 0.6 * Math.exp(-(u - 0.12) * 5)); // a flame catching: 0 -> 1.6 -> 1

  // its beats, in s on its clock (a repeat sighting starts at INTRO.necro.from, 2.3: the spark)
  const B = { beat1: 0.3, beat2: 0.65, glide: 0.6, eyes: 1.6, stand: 1.9, spark: 2.3, lit: 2.75, cand: 3.0, candGap: 0.15,
    wake: 3.6, wakeGap: 0.12, heave: 4.4, title: 4.45, raiseEnd: 5.05, barsOut: 5.2 };
  const LIFT = 16; // px lower the palanquin (and he on it) sit while it rests on the floor; its shadow stays put
  const WAKE = [2, 5, 1, 4, 0, 3]; // his carriers' slots, front to back
  const WAKE_J = []; WAKE.forEach((sl, j) => { WAKE_J[sl] = j; });
  const CATCH_R = [0, 2, 1, 3], CATCH_L = [2, 0, 3, 1]; // the candles, nearest his lantern first (it hangs at his right / left)
  const DARK = 0.8; // the dark's depth: the still picture only just reads

  function snd(k) {
    if (!A.gate('necroIn' + k, 0.06)) return;
    switch (k) {
      case 'heart': // lub-dub
        A.tone(62, 40, 0.16, 'sine', 0.6, null); A.noise(0.06, 'lowpass', 300, 120, 0.7, 0.22, null);
        A.tone(55, 36, 0.14, 'sine', 0.42, null, 0.17); A.noise(0.05, 'lowpass', 260, 110, 0.7, 0.16, null, 0.17);
        break;
      case 'eyes': A.tone(1320, 1480, 0.35, 'sine', 0.025, null, 0, 0.12); break;
      case 'breath': A.noise(0.9, 'bandpass', 700, 380, 0.9, 0.07, null, 0, 0.25); break;
      case 'spark': A.tone(520, 1900, 0.45, 'triangle', 0.035, null); A.noise(0.45, 'bandpass', 2000, 5000, 3, 0.05, null); break;
      case 'catch':
        A.noise(0.4, 'bandpass', 300, 2600, 1.2, 0.3, null); A.tone(150, 75, 0.45, 'sine', 0.35, null);
        A.noise(0.05, 'highpass', 3000, 3000, 0.7, 0.15, null);
        break;
      case 'candle': A.tone(1900, 1500, 0.06, 'sine', 0.03, null); A.noise(0.08, 'bandpass', 2400, 1200, 2, 0.06, null); break;
      case 'wake': A.tone(80, 50, 0.22, 'triangle', 0.09, null); A.noise(0.12, 'lowpass', 600, 200, 0.7, 0.08, null); break;
      case 'heave':
        A.tone(95, 38, 0.3, 'sine', 0.55, null); A.noise(0.25, 'lowpass', 900, 120, 0.7, 0.3, null);
        A.bell(98, 0.16, 2.6, null, 0.02); A.slam();
        break;
    }
  }

  function init(R, s, X) {
    const st = X.st, N = s.necro, p = s.player, pal = N.pal, ff = R.fightFrame(s);
    st.ok = true;
    // the shot: on you, the glide to him, a slow push in on him, back to the fight's own framing
    st.cam = [[0, p.x, p.y, 1], [B.glide, p.x, p.y, 1], [B.eyes, pal.x, pal.y - 22, 1.7], [B.spark, pal.x + 4, pal.y - 28, 1.72],
      [B.heave, pal.x, pal.y - 18, 1.62], [X.I.len, ff[0], ff[1], ff[2]]];
    st.f = [0, 0, 1];
    st.lift = LIFT; st.cand = [0, 0, 0, 0];
    st.cine = {};
    st.P = { fill: G(1), detail: G(0), outline: null, lw: 2 }; // (his, as the scene draws him)
    st.CP = { fill: G(1), detail: G(0), outline: null, lw: 2, scale: 1 }; // (a carrier's)
    st.dAt = { x: 0, y: 0 }; st.dR = [0, 0];
    st.q = [0, 0]; st.L = [0, 0];
    st.nA = null; // his anim, once drawn
    st.bt = X.I.t - 1e-6; // the beats' own clock (like X.last, but it only moves once he has been drawn)
  }
  // a beat at t is crossed this frame
  function at(st, X, t) { return st.bt < t && X.T >= t; }
  // the moment's palanquin: resting on the floor until the heave, when its poles jump up (overshooting); its candles
  function update(s, X) {
    const st = X.st, T = X.T;
    const hv = T < B.heave ? 0 : easeOutBack(seg(T, B.heave, B.heave + 0.35), 2.2);
    st.lift = LIFT * (1 - hv);
    const ord = st.nA && st.nA.sx < 0 ? CATCH_L : CATCH_R;
    for (let j = 0; j < 4; j++) st.cand[ord[j]] = catchCurve(T - (B.cand + B.candGap * j));
  }
  // his pose (RIG.necro reads a.cine): asleep on his knees, his eyes open, he stands and breathes; his spark; the
  // flame; the lantern lifted at the heave
  function pose(st, a, T) {
    const c = st.cine;
    c.pose = T < B.stand ? 'kneel' : T >= B.heave && T < B.raiseEnd ? 'raise' : null;
    c.kneelF = 1.4; // (he stands slower than he kneels)
    c.bow = T < B.stand ? 0.14 : 0;
    c.eyes = T < B.eyes ? 0 : 0.25 + 0.75 * seg(T, B.eyes, B.eyes + 0.12); // (from a slit: never a near-flat ellipse)
    c.still = T < B.stand;
    c.breathPh = T < B.stand ? undefined : ((T - B.stand) % 2.4) / 2.4; // (the first puff leaves as he stands)
    const ra = a.nk && a.nk.ch.ra ? clamp(a.nk.ch.ra.x, 0, 1) : 0;
    const fl = catchCurve(T - B.lit);
    c.flame = (fl > 0 ? Math.max(0.15, fl) : 0) * (1 + 0.6 * ra); // (lifted, it burns brighter, as in the fight; no sub-pixel flame as it catches)
    c.sparkUp = T >= B.spark && T < B.lit + 0.05 ? seg(T, B.spark, B.lit) : -1;
  }
  // world points of him (the rig's own frame, then lowered with the palanquin)
  function rigPt(R, st, q, out) { R.rigAt(st.nA, q, out); out[1] += st.lift; return out; }
  function lanternAt(R, st, out) { const L = R.lantAt(st.nA); out[0] = L[0]; out[1] = L[1] + st.lift; return out; }
  function hoodAt(R, st, out) {
    const a = st.nA;
    if (a.hood) return rigPt(R, st, a.hood, out);
    out[0] = a.x; out[1] = a.y - 1.6 * a.r + st.lift; return out;
  }
  function candleAt(s, st, ci, out) {
    const pal = s.necro.pal, h = pal.h + pal.tilt, c = Math.cos(h), sn = Math.sin(h), cx = ci & 1 ? 66 : -66, cy = ci & 2 ? 38 : -38;
    out[0] = pal.x + c * cx - sn * cy; out[1] = pal.y - 10 + st.lift + sn * cx + c * cy;
    return out;
  }

  PZ.Intros.necro = {
    cam(R, s, X) {
      if (!s.necro) return R.fightFrame(s);
      const st = X.st;
      if (!st.ok) init(R, s, X);
      update(s, X);
      const C = st.cam, T = X.T;
      let i = 0;
      while (i < C.length - 2 && C[i + 1][0] <= T) i++;
      const a = C[i], b = C[i + 1], u = smooth(seg(T, a[0], b[0])), f = st.f;
      f[0] = lerp(a[1], b[1], u); f[1] = lerp(a[2], b[2], u); f[2] = lerp(a[3], b[3], u);
      return f;
    },

    beats(R, s, X) {
      const st = X.st, N = s.necro, fx = R.fx, cam = R.camera, a = st.nA, q = st.q;
      if (!N || !st.ok || !a) return; // (held until he has been drawn once: a repeat's first frame still fires its spark)
      const p = s.player;
      if (at(st, X, B.beat1) || at(st, X, B.beat2)) { fx.ring(p.x, p.y - 4, 30, 80, 0.45, 2, 0.3); snd('heart'); }
      if (at(st, X, B.eyes)) { hoodAt(R, st, q); fx.burst(q[0], q[1], 4, 40, 0.35, 1.2, 0.8); snd('eyes'); }
      if (at(st, X, B.stand)) snd('breath');
      if (at(st, X, B.spark)) { rigPt(R, st, a.grip || [0.9 * a.r, -1.8 * a.r], q); fx.burst(q[0], q[1], 6, 70, 0.3, 1.5, 1); snd('spark'); }
      if (at(st, X, B.lit)) {
        // the flame catches
        lanternAt(R, st, q);
        fx.invert(q[0], q[1], 46, 0.3); fx.ring(q[0], q[1], 6, 90, 0.5, 2.5, 1); fx.burst(q[0], q[1], 16, 200, 0.5, 2, 1);
        cam.addTrauma(0.15); snd('catch');
      }
      const ord = a.sx < 0 ? CATCH_L : CATCH_R;
      for (let j = 0; j < 4; j++) {
        if (!at(st, X, B.cand + B.candGap * j)) continue;
        candleAt(s, st, ord[j], q);
        fx.burst(q[0], q[1] - 6, 6, 90, 0.35, 1.5, 1, { ang: -Math.PI / 2, spread: 2.4 }); fx.ring(q[0], q[1] - 6, 3, 22, 0.3, 1.5, 0.9);
        snd('candle');
      }
      for (let j = 0; j < 6; j++) {
        if (!at(st, X, B.wake + B.wakeGap * j)) continue;
        const e = N.slots[WAKE[j]].unit;
        if (!e || !e.alive) continue;
        const an = R.anims.get(e.id);
        if (an) an.pop.reset(1.22);
        fx.ring(e.x, e.y, 8, 36, 0.35, 2, 0.8); fx.burst(e.x, e.y, 5, 60, 0.3, 1.2, 0.9);
        snd('wake');
      }
      if (at(st, X, B.heave)) {
        // HEAVE: the poles jump, he lifts the lantern, its light goes out over the hall (the flood is the dark's radius)
        lanternAt(R, st, q);
        fx.ring(q[0], q[1], 6, 110, 0.6, 3, 1); fx.burst(q[0], q[1], 24, 300, 0.8, 2.5, 1, { drag: 2.5 });
        fx.wave(q[0], q[1], 1100, 10, 0.8);
        fx.ring(N.pal.x, N.pal.y, 30, 110, 0.8, 5, 0.45);
        for (const sl of N.slots) { const e = sl.unit; if (e && e.alive) fx.burst(e.x, e.y + 8, 8, 140, 0.6, 3, 0.55, { drag: 3 }); }
        cam.addTrauma(0.5); cam.punch(0.05);
        snd('heave');
      }
      if (at(st, X, B.title)) R.introTitle(s, X);
      st.bt = X.T;
    },

    entity(R, ctx, s, X, e, a, U) {
      const N = s.necro, st = X.st, T = X.T;
      if (!N || !st.ok) return false;
      if (e === N.unit) {
        if (st.nA !== a) { st.nA = a; a.nk = null; } // (his rig's springs restart in this moment's pose: on his knees, or already up on a repeat)
        pose(st, a, T);
        a.cine = st.cine;
        const P = st.P; P.lw = 2 * U;
        if (st.lift) { ctx.save(); ctx.translate(0, st.lift); PZ.Rigs.draw(ctx, a, e, P, U); ctx.restore(); } else PZ.Rigs.draw(ctx, a, e, P, U);
        return true;
      }
      if (e.carrier === undefined) return false;
      // a carrier: bowed and dim until it wakes (front to back); it straightens under the poles at the heave
      const j = WAKE_J[e.carrier], tw = B.wake + B.wakeGap * (j === undefined ? 0 : j), w = smooth(seg(T, tw, tw + 0.2)), P = st.CP;
      P.fill = G(0.4 + 0.6 * w); P.lw = 2 * U;
      P.scale = T < B.heave ? 0.86 : lerp(0.86, 1, easeOutBack(seg(T, B.heave, B.heave + 0.35), 2));
      PZ.Rigs.draw(ctx, a, e, P, U);
      // its eyes kindle as it wakes: a glint
      const k = w > 0 ? pulse(T, tw + 0.12, 0.22) : 0;
      if (k > 0.03) {
        const r = a.r, sc = a.pop.y * P.scale, ex = (e.body === 'brute' ? 0.4 : 0.29) * r, ey = (e.body === 'brute' ? 0.2 : 0.22) * r, rr = (0.06 + 0.06 * k) * r;
        ctx.save();
        ctx.translate(a.x + (a.rx ? a.rx.y : 0), a.y + (a.bob || 0) + (a.ry ? a.ry.y : 0)); ctx.rotate(a.facing.y + a.lean.y); ctx.scale(sc, sc);
        ctx.globalAlpha = k; ctx.fillStyle = G(1); ctx.beginPath();
        ctx.moveTo(ex + rr, -ey); ctx.arc(ex, -ey, rr, 0, TAU); ctx.moveTo(ex + rr, ey); ctx.arc(ex, ey, rr, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      return true;
    },

    // a spark flies from his lantern to each candle over the moment before it catches
    over(R, ctx, s, X, U) {
      const st = X.st, T = X.T, a = st.nA;
      if (!a || !s.necro || T < B.cand - 0.15 || T > B.cand + 3 * B.candGap) return;
      const L = lanternAt(R, st, st.L), q = st.q, ord = a.sx < 0 ? CATCH_L : CATCH_R;
      for (let j = 0; j < 4; j++) {
        const tc = B.cand + B.candGap * j;
        if (T <= tc - 0.14 || T >= tc) continue;
        const u = seg(T, tc - 0.14, tc);
        candleAt(s, st, ord[j], q);
        for (let k = 0; k < 4; k++) {
          const v = clamp(u - k * 0.06, 0, 1), x = lerp(L[0], q[0], v), y = lerp(L[1], q[1] - 6, v) - 18 * Math.sin(Math.PI * v), rr = 2.6 - k * 0.5;
          ctx.fillStyle = G(1 - k * 0.2); ctx.beginPath(); ctx.moveTo(x + rr, y); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
        }
      }
    },

    // the post pass's spotlight: on you (two heartbeats), gone as the camera leaves you, his eyes' glint, the spark up
    // the crook, the lantern catching, and at the heave its radius grows over the hall as the dark lifts
    dark(R, s, X) {
      const st = X.st, T = X.T, a = st.nA;
      if (!st.ok) return;
      const fade = 1 - smooth(seg(T, 4.5, 5.25));
      if (fade <= 0.001) return;
      const q = st.q;
      let x, y, rad, inner = 0.42;
      if (T < 1.45 || !a) {
        const beat = 0.14 * (pulse(T, B.beat1, 0.06) + pulse(T, B.beat2, 0.06));
        x = s.player.x; y = s.player.y - 6; rad = 125 * (1 + beat) * (1 - smooth(seg(T, 1.1, 1.45)));
      } else if (T < B.lit) {
        hoodAt(R, st, q);
        x = q[0]; y = q[1];
        // as the spark sets off, the light leaves his eyes for it
        const m = smooth(seg(T, 2.15, 2.32)), sp = T >= B.spark && a.sparkAt ? a.sparkAt : a.grip;
        if (m > 0 && sp) { rigPt(R, st, sp, q); x = lerp(x, q[0], m); y = lerp(y, q[1], m); }
        rad = 26 * smooth(seg(T, B.eyes, B.eyes + 0.15)) * (1 + 0.06 * Math.sin(T * 23)) * (1 - 0.15 * m); inner = 0.2;
      } else {
        lanternAt(R, st, q);
        x = q[0]; y = q[1];
        rad = lerp(22, 185 * (0.75 + 0.25 * Math.min(1.6, catchCurve(T - B.lit))), smooth(seg(T, B.lit, B.lit + 0.11)));
        rad = lerp(rad, 1800, easeIn(seg(T, B.heave, B.heave + 0.7)));
      }
      st.dAt.x = x; st.dAt.y = y; st.dR[0] = rad * inner; st.dR[1] = rad;
      R.darkT = fade; R.darkK = DARK; R.darkAt = st.dAt; R.darkR = st.dR;
    },

    // the letterbox goes as the camera settles on the fight
    bars(R, X) { return 1 - smooth(seg(X.T, B.barsOut, X.I.len)); },

    // the floor's own arrival (his carriers climbing out of their rings) would spoil the held picture: they are there
    event(R, s, X, ev) { return ev.type === 'rise'; },

    end(R, s, X, skipped) {
      const a = X.st.nA;
      if (!a) return;
      a.cine = null;
      if (skipped) a.nk = null; // (a skip snaps his springs to the fight's pose: up, idle, the lantern still)
    },
  };
})();
