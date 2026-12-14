// The Ossuary Mother's entrance (floor 4): take A of tools/mother-intro-preview.html, "Out of the Ossuary". A heap of
// bones at the head of the hall and a low rumble; the camera drifts up to it and the bones shiver. Six of her brood
// burst out and scatter, then stop and turn back. Her crown breaks the surface spike by spike and the bones slide
// off her; she heaves up, her flanks swelling and splitting open, and her eyes snap open. She rears into her ring
// wind-up and SLAMS: the ring covers her real band (105 to 280 px), the four rats in it shatter, and the two in its
// safe middle creep back into her flank slits. She settles into her idle and the camera comes back to you. A repeat
// sighting starts as her crown breaks the surface (INTRO.mother.from, 1.9 s).
// Hooks (scene.js, boss entrances): cam; beats (fx, sounds, the title at the slam); under (the mound, a light at the
// head of the hall); entity (she, her heap and her brood, drawn together at her depth: under the bones while she is
// curled beneath them, over them once she is up); over (the slam's band); end. Everything is a function of the
// entrance's clock X.T but the springs (hers and the rats'), so a cut that starts mid-way looks right. Nothing here
// writes sim state: her pose goes to her rig through a.cine (rigs.js, solveMother), the rats are the scene's own.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  PZ.Intros = PZ.Intros || {};
  const TAU = Math.PI * 2, PI = Math.PI;
  const G = (v) => PZ.Rigs.G(v);
  const NOSOUND = new Proxy({}, { get: () => () => {} });
  const A = new Proxy({}, { get: (_, k) => (PZ.Audio && PZ.Audio.ok ? PZ.Audio[k].bind(PZ.Audio) : NOSOUND[k]) });
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (u) => u * u * (3 - 2 * u), easeOut = (u) => 1 - (1 - u) * (1 - u);
  const seg = (T, a, b) => clamp((T - a) / (b - a), 0, 1);
  const pulse = (T, t0, w) => Math.exp(-Math.pow((T - t0) / w, 2));
  const rng = (seed) => { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }; // (fixed seeds: the heap is the same every time)
  const at = (R, X, t) => R.introAt(X, t);

  // the beats, on the entrance's clock (s)
  const T_BROOD = 1.3, T_CROWN = 1.9, T_UP = 1.95, T_HEAVE = 2.4, T_REAR = 3.0, T_SLAM = 3.6, T_TITLE = 3.62, T_HOME = 3.85, T_BACK = 4.6;
  // her ring (her real band, 105 to 280 px), its wind-up cut to the shot's pace (the fight's is 1.35 s)
  const RING = { kind: 'ring', r0: 105, r1: 280, windup: 0.6, strike: 0.12, recover: 0.6 };
  const BAND_LIFE = 0.42;
  const MO_N = 11, RANK = []; // the crown breaks the surface from its middle out
  [5, 4, 6, 3, 7, 2, 8, 1, 9, 0, 10].forEach((k, j) => { RANK[k] = j; });
  // her brood: [angle off her facing, distance, survives]. The two in the ring's safe middle stand where a brood
  // rises (75 px out on either flank) and go home into her slits; the four in the band shatter.
  const RATS = [[1.1, 75, true], [-1.1, 75, true], [-0.35 - PI / 2, 124, false], [PI / 2 + 0.35, 132, false], [0.18, 141, false], [-2.0 - PI / 2, 118, false]];

  // ------------------------------------------------------------------ the bone heap
  // A low dark mound with 30 bones lying on it (long bones, ribs, three skulls), the back ones dimmer. Laid out once;
  // every bone is a sprite pre-rendered once and drawn as a turned quad, so a shivering heap is never new geometry.
  const HEAP_RX = 56, HEAP_RY = 42, BSS = 3, HEAP_GRAY = [0.58, 0.74, 0.9]; // (sprites at 3x: back, middle, top)
  const heapBreath = (T) => 1 + 0.014 * Math.sin(TAU * T * 0.42 - PI / 2) + 0.02 * smooth(seg(T, 1.6, 1.95));
  const HEAP = (() => {
    const rnd = rng(11), out = [];
    const put = (kind, layer, ring, n) => {
      for (let i = 0; i < n; i++) {
        const an = (i / n) * TAU + rnd() * (TAU / n) * 0.8, rr = ring * (0.85 + 0.25 * rnd());
        out.push({ kind, layer, x0: Math.cos(an) * rr * HEAP_RX, y0: Math.sin(an) * rr * HEAP_RY, dx: Math.cos(an), dy: Math.sin(an),
          a0: kind === 'skull' ? an + (rnd() - 0.5) * 1.2 : an + PI / 2 + (rnd() - 0.5) * 0.7, // lying along the mound's curve
          s: kind === 'skull' ? 0.95 + rnd() * 0.15 : 0.8 + rnd() * 0.4, ph: rnd() * TAU,
          spin: (rnd() < 0.5 ? -1 : 1) * (1 + rnd() * 2.2) * (kind === 'skull' ? 1.8 : 1), // a skull rolls
          far: 40 + rnd() * 62 + (2 - layer) * 10, ts: 1.9 + [0.22, 0.1, 0][layer] + rnd() * 0.16, fin: 0 }); // the top slides first
      }
    };
    put('long', 0, 0.84, 11); put('rib', 0, 0.92, 4);
    put('long', 1, 0.52, 6); put('rib', 1, 0.58, 3);
    put('long', 2, 0.2, 3); put('skull', 2, 0.3, 3);
    // where each has come to rest by the slam: the ones out in her band are smashed by it
    const b = heapBreath(T_SLAM);
    for (const h of out) h.fin = Math.hypot(h.x0 * b + h.dx * h.far, h.y0 * b + h.dy * h.far * 0.85);
    return out;
  })();
  // a bone at time T, into BP (its offset from her, its angle and its lift); false once the slam has smashed it
  const BP = { x: 0, y: 0, a: 0, sc: 1 };
  function boneAt(h, T, breath, amp) {
    if (T >= T_SLAM && h.fin > 100) return false;
    const u = seg(T, h.ts, h.ts + 0.62), j = amp * (1 - u);
    const e = 0.5 * smooth(u) + 0.5 * (1 - Math.pow(1 - u, 3)); // eases off the top, runs down the slope, stops
    BP.x = h.x0 * breath + Math.sin(T * 8.3 + h.ph) * 0.6 * j + h.dx * h.far * e;
    BP.y = h.y0 * breath + Math.cos(T * 6.7 + h.ph * 1.7) * 0.5 * j + h.dy * h.far * e * 0.85;
    BP.a = h.a0 + Math.sin(T * 7.1 + h.ph) * 0.02 * j + h.spin * e;
    BP.sc = 1 + 0.12 * Math.sin(PI * u); // lifting as it tumbles
    return true;
  }
  // its shiver: a pixel or two (never a jitter), harder as the brood bursts out and as she comes up
  const heapAmp = (T) => 0.3 + 0.8 * seg(T, 0.4, 1.4) + 1.2 * pulse(T, 1.33, 0.12) + 0.5 * seg(T, 1.6, 1.9);

  // the sprites, made once on first use: the bones, the mound, the slam's band
  let SPR = null;
  const circle = (x, cx, cy, r) => { x.moveTo(cx + r, cy); x.arc(cx, cy, r, 0, TAU); };
  const ellipse = (x, cx, cy, rx, ry, rot) => { x.moveTo(cx + rx * Math.cos(rot), cy + rx * Math.sin(rot)); x.ellipse(cx, cy, rx, ry, rot, 0, TAU); };
  function bonePath(x, cx, cy, a, L, w) {
    const c = Math.cos(a), s = Math.sin(a), hx = c * L / 2, hy = s * L / 2, nx = -s * w * 0.32, ny = c * w * 0.32, kr = w * 0.42;
    x.moveTo(cx - hx + nx, cy - hy + ny); x.lineTo(cx + hx + nx, cy + hy + ny); x.lineTo(cx + hx - nx, cy + hy - ny); x.lineTo(cx - hx - nx, cy - hy - ny); x.closePath();
    const ox = -s * w * 0.3, oy = c * w * 0.3;
    for (let k = -1; k <= 1; k += 2) { const ex = cx + hx * k, ey = cy + hy * k; circle(x, ex + ox, ey + oy, kr); circle(x, ex - ox, ey - oy, kr); }
  }
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function boneSprite(w, h, draw) {
    const c = canvas(Math.ceil(w * BSS), Math.ceil(h * BSS)), x = c.getContext('2d');
    x.setTransform(BSS, 0, 0, BSS, (w * BSS) / 2, (h * BSS) / 2); x.lineJoin = 'round'; x.lineCap = 'round';
    draw(x);
    return { c, w, h };
  }
  function sprites() {
    if (SPR) return SPR;
    // (each shape is stroked wide in ink, then filled: a thin outline outside only, so overlapping bones stay apart)
    const bones = HEAP_GRAY.map((g) => ({
      long: boneSprite(30, 11, (x) => {
        x.beginPath(); bonePath(x, 0, 0, 0, 22, 4.8);
        x.strokeStyle = G(0.05); x.lineWidth = 2.4; x.stroke(); x.fillStyle = G(g); x.fill();
        x.strokeStyle = G(g * 0.62); x.lineWidth = 0.7; x.beginPath(); x.moveTo(-6.5, 0.5); x.lineTo(6.5, 0.5); x.stroke();
      }),
      rib: boneSprite(26, 13, (x) => {
        x.beginPath(); x.arc(0, 9, 11, -PI / 2 - 0.85, -PI / 2 + 0.85);
        x.strokeStyle = G(0.05); x.lineWidth = 4.6; x.stroke(); x.strokeStyle = G(g); x.lineWidth = 2.4; x.stroke();
      }),
      skull: boneSprite(22, 20, (x) => {
        x.beginPath(); circle(x, -1.2, 0, 6.6); ellipse(x, 3.6, 0, 3.4, 3.9, 0);
        x.strokeStyle = G(0.05); x.lineWidth = 2.4; x.stroke(); x.fillStyle = G(g); x.fill();
        x.fillStyle = G(0.06); x.beginPath(); circle(x, 2.6, -2.2, 1.6); circle(x, 2.6, 2.2, 1.6);
        x.moveTo(5.4, 0); x.lineTo(4.2, -0.8); x.lineTo(4.2, 0.8); x.closePath(); x.fill();
        x.strokeStyle = G(g * 0.6); x.lineWidth = 0.6; x.beginPath(); x.moveTo(-6, 0); x.lineTo(-1.5, 0); x.stroke(); // the cranium's seam
      }),
    }));
    const mound = canvas(256, 256);
    {
      const x = mound.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128), rnd = rng(3);
      g.addColorStop(0, 'rgba(62,62,62,1)'); g.addColorStop(0.62, 'rgba(48,48,48,1)'); g.addColorStop(0.85, 'rgba(34,34,34,0.8)'); g.addColorStop(1, 'rgba(26,26,26,0)');
      x.fillStyle = g; x.fillRect(0, 0, 256, 256);
      x.fillStyle = G(0.3); // grit: bone chips on the mound
      for (let i = 0; i < 70; i++) { const a = rnd() * TAU, rr = Math.sqrt(rnd()) * 100, sz = 1.5 + rnd() * 2.5; x.fillRect(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr, sz, sz * 0.6); }
    }
    // her band as one image: drawn, never a path wider than a quarter of the view
    const band = canvas(256, 256); // (a smooth gradient: magnified with smoothing on it looks the same as a bigger one)
    {
      const x = band.getContext('2d'), ri = 128 * RING.r0 / RING.r1, g = x.createRadialGradient(128, 128, ri, 128, 128, 128);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.1, 'rgba(255,255,255,0.6)'); g.addColorStop(0.8, 'rgba(255,255,255,0.38)'); g.addColorStop(0.96, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(128, 128, 128, 0, TAU); x.moveTo(128 + ri, 128); x.arc(128, 128, ri, 0, TAU, true); x.fill();
    }
    return (SPR = { bones, mound, band });
  }
  // made ahead, once the page has loaded, so the entrance's first frame doesn't pay for them
  if (typeof document !== 'undefined' && document.createElement && typeof setTimeout === 'function') setTimeout(() => { try { sprites(); } catch (err) { SPR = null; } }, 0);
  // a square sprite, D world units a side, cropped to the arena (scene.js blitIn: the light must not spill outside)
  function blitIn(ctx, img, x, y, D, W, H) {
    const x0 = Math.max(x, 0), y0 = Math.max(y, 0), x1 = Math.min(x + D, W), y1 = Math.min(y + D, H);
    if (x1 <= x0 || y1 <= y0) return;
    const k = img.width / D;
    ctx.drawImage(img, (x0 - x) * k, (y0 - y) * k, (x1 - x0) * k, (y1 - y0) * k, x0, y0, x1 - x0, y1 - y0);
  }

  // ------------------------------------------------------------------ her pose (a.cine: rigs.js, solveMother)
  const IDLE = { state: 'move', atk: null, st: 0, stunT: 0, wmul: 1 }; // (no summonT: no brood heave of her own)
  function ringAt(st, T) {
    const u = T - T_REAR, E = st.atkE;
    if (u < 0 || u >= RING.windup + RING.strike + RING.recover) return IDLE;
    if (u < RING.windup) { E.state = 'windup'; E.st = u; }
    else if (u < RING.windup + RING.strike) { E.state = 'strike'; E.st = u - RING.windup; }
    else { E.state = 'recover'; E.st = u - RING.windup - RING.strike; }
    return E;
  }
  function poseMother(st, T, t) {
    const c = st.cine;
    c.e = IDLE; c.size = c.fan = c.rib = c.eye = c.maw = c.shake = 0; c.sf = c.sz = 0;
    c.hL = c.hR = c.oL = c.oR = 0; c.shut = 0; c.spk = null; c.spkF = 1; c.br = undefined;
    if (T < T_HEAVE) {
      // curled up under the heap, a quarter her size, asleep: a slow deep breath with the heap's, then her crown
      // breaks the surface one spike at a time and she starts to swell
      c.size = -0.75 + 0.22 * smooth(seg(T, T_CROWN, 2.35));
      c.shut = 1; c.fan = -0.15; c.spkF = 1.5;
      for (let i = 0; i < MO_N; i++) st.spk[i] = T >= T_CROWN + RANK[i] * 0.045 ? 1 : 0;
      c.spk = st.spk;
      c.shake = 0.5 * seg(T, 1.85, 2.0);
      c.br = lerp(0.05 * Math.sin(TAU * T * 0.42 - PI / 2), 0.015 * Math.sin(t * 1.6), seg(T, T_CROWN, T_HEAVE));
    } else if (T < T_REAR) {
      // she heaves up past her size and back, her flanks swelling and splitting open; her eyes snap open
      c.sf = 3.0; c.sz = 0.3;
      const h = seg(T, T_HEAVE, 2.52) * (1 - seg(T, 2.7, T_REAR));
      c.hL = c.hR = 1.7 * h;
      c.oL = c.oR = 2.0 * Math.sin(PI * seg(T, 2.44, T_REAR));
      c.shut = T < 2.46 ? 1 : 0;
      c.maw = 0.6 * seg(T, 2.45, 2.55) * (1 - seg(T, 2.7, 2.95)); c.eye = 0.4 * pulse(T, 2.55, 0.12);
    } else {
      // her ring, with the fight's own poses; then her slits part to take the two back
      c.e = ringAt(st, T);
      if (T >= 3.8 && T < T_BACK) c.oL = c.oR = 0.9 * Math.sin(PI * seg(T, 3.8, T_BACK));
    }
  }

  // ------------------------------------------------------------------ her brood: six of the game's rats, scene-owned
  function moveRat(d, x, y, dt, face) {
    const e = d.e, dx = x - e.x, dy = y - e.y;
    e.vx = dt > 0 ? dx / dt : 0; e.vy = dt > 0 ? dy / dt : 0;
    const sp = Math.hypot(e.vx, e.vy); if (sp > 1400) { e.vx *= 1400 / sp; e.vy *= 1400 / sp; }
    e.dist += Math.hypot(dx, dy); e.x = e.px = x; e.y = e.py = y; e.facing = face;
    PZ.Rigs.updateAnim(d.a, e, x, y, dt);
  }
  // out of the heap, scattered, turned back to her; they crouch as she rears; four shatter in her band, two go home
  function stepRats(st, T, dt, size) {
    const B = PZ.BODIES.rat, slit = 0.84 * st.r * size;
    for (const d of st.rats) {
      d.vis = false;
      const tb = T_BROOD + d.i * 0.035;
      if (T < tb || (!d.surv && T >= T_SLAM)) continue;
      const an = st.face + d.off, c = Math.cos(an), s = Math.sin(an), side = d.i % 2 ? 1 : -1, u = seg(T, tb, tb + 0.42);
      let rr = 8 + (d.dist - 8) * easeOut(u), wob = Math.sin(PI * u) * 14 * side, face = u < 1 ? an + side * 0.4 * Math.sin(PI * u) : an + PI;
      let scale = 1, alpha = 1;
      if (d.surv) {
        const u2 = seg(T, T_HOME + d.i * 0.08, T_HOME + d.i * 0.08 + 0.6);
        if (u2 >= 1) continue;
        if (u2 > 0) { // into the slit on its own side (it stands on the slit's line already)
          rr = lerp(d.dist, slit, smooth(u2)); wob = 0; face = an + PI;
          scale = 1 - 0.5 * clamp((u2 - 0.45) / 0.55, 0, 1); alpha = 1 - clamp((u2 - 0.6) / 0.4, 0, 1);
        }
      }
      const e = d.e, tc = T_REAR + d.i * 0.03;
      if (T >= tc && T < T_SLAM) { e.state = 'windup'; e.atk = B.attack; e.adir = an + PI; e.st = T - tc; } else { e.state = 'move'; e.atk = null; e.st = 0; }
      const x = st.mx + c * rr - s * wob, y = st.my + s * rr + c * wob;
      if (!d.a) { e.x = x; e.y = y; e.facing = face; d.a = PZ.Rigs.createAnim(e); moveRat(d, x, y, 0, face); } // (made where it first shows: a cut starting mid-way has no tail to whip)
      else moveRat(d, x, y, dt, face);
      d.vis = true; d.P.scale = scale; d.alpha = alpha;
    }
  }
  // a rat fading (not shrunk to nothing) as it goes, its tail hidden while it is small or fading
  function drawRats(ctx, st, U) {
    for (const d of st.rats) {
      if (!d.vis || d.alpha < 0.03) continue;
      const ch = d.a.chain;
      if (d.P.scale < 0.8 || d.alpha < 1) d.a.chain = null;
      if (d.alpha < 1) ctx.globalAlpha = d.alpha;
      d.P.lw = 2 * U;
      PZ.Rigs.draw(ctx, d.a, d.e, d.P, U);
      ctx.globalAlpha = 1; d.a.chain = ch;
    }
  }
  function drawBones(ctx, st, T) {
    const alpha = 1 - seg(T, 3.9, T_BACK);
    if (alpha <= 0.01) return;
    const S = sprites().bones, breath = heapBreath(T), amp = heapAmp(T);
    const m = ctx.getTransform(), a0 = m.a, b0 = m.b, c0 = m.c, d0 = m.d, e0 = m.e, f0 = m.f;
    ctx.globalAlpha = alpha;
    for (let i = 0; i < HEAP.length; i++) {
      const h = HEAP[i];
      if (!boneAt(h, T, breath, amp)) continue;
      const spr = S[h.layer][h.kind], sc = h.s * BP.sc, cs = Math.cos(BP.a) * sc, sn = Math.sin(BP.a) * sc, x = st.mx + BP.x, y = st.my + BP.y;
      ctx.setTransform(a0 * cs + c0 * sn, b0 * cs + d0 * sn, c0 * cs - a0 * sn, d0 * cs - b0 * sn, a0 * x + c0 * y + e0, b0 * x + d0 * y + f0);
      ctx.drawImage(spr.c, -spr.w / 2, -spr.h / 2, spr.w, spr.h);
    }
    ctx.setTransform(a0, b0, c0, d0, e0, f0);
    ctx.globalAlpha = 1;
  }
  // a burst thrown from a ring around (x, y) of radius r0 (the heave out of the heap, the dust off her band)
  function ringBurst(fx, x, y, n, speed, life, size, g, r0, kind, drag) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = speed * (0.35 + Math.random() * 0.65), rr = r0 * (0.7 + 0.3 * Math.random());
      fx.particle(x + Math.cos(a) * rr, y + Math.sin(a) * rr, Math.cos(a) * sp, Math.sin(a) * sp, life * (0.6 + Math.random() * 0.4), size * (0.6 + Math.random() * 0.6), g, kind, true, drag);
    }
  }
  // the light at the head of the hall: a dim pool, flaring as she heaves up and as she slams
  const flashAt = (T) => (T >= T_HEAVE ? Math.exp(-4 * (T - T_HEAVE)) : 0) + (T >= T_SLAM ? 1.2 * Math.exp(-4 * (T - T_SLAM)) : 0);

  function init(R, s, X) {
    const st = X.st;
    if (st.ok) return st;
    let m = null;
    for (const e of s.entities) if (e.body === 'mother') { m = e; break; }
    st.ok = true;
    st.mid = m ? m.id : -1; st.mx = m ? m.x : s.arena.W / 2; st.my = m ? m.y : s.arena.H / 2 - 150;
    st.face = m ? m.facing : PI / 2; st.r = m ? m.r : PZ.BODIES.mother.r;
    const F = R.fightFrame(s), mx = st.mx, my = st.my;
    st.keys = [[0, F[0], F[1], F[2]], [0.4, F[0], F[1], F[2]], [1.4, mx, my - 30, 1.35], [T_CROWN, mx, my - 28, 1.4], [T_HEAVE, mx, my - 18, 1.42],
      [T_REAR, mx, my - 8, 1.3], [T_SLAM, mx, my, 1.25], [T_BACK, mx, my, 1.2], [X.I.len, F[0], F[1], F[2]]];
    st.out = [F[0], F[1], F[2]];
    st.cine = { e: IDLE, size: 0, fan: 0, rib: 0, eye: 0, maw: 0, shake: 0, sf: 0, sz: 0, hL: 0, hR: 0, oL: 0, oR: 0, shut: 0, spk: null, spkF: 1, br: undefined };
    st.spk = new Float64Array(MO_N);
    st.atkE = { state: 'move', atk: RING, st: 0, stunT: 0, wmul: 1 };
    st.P = { fill: G(1), detail: G(0), outline: null, lw: 2 };
    st.size = 0.25; st.moReset = false;
    const B = PZ.BODIES.rat;
    st.rats = RATS.map((sp, i) => ({
      i, off: sp[0], dist: sp[1], surv: sp[2], a: null, vis: false, alpha: 1,
      e: { id: -900 - i, body: 'rat', def: B, r: B.r, speed: B.speed, team: 'enemy', alive: true, x: st.mx, y: st.my, px: st.mx, py: st.my, vx: 0, vy: 0, facing: 0, adir: 0, state: 'move', st: 0, atk: null, dist: 0 },
      P: { fill: G(1), detail: G(0), outline: null, lw: 2, scale: 1 },
    }));
    return st;
  }

  PZ.Intros.mother = {
    cam(R, s, X) {
      const st = init(R, s, X), T = X.T, C = st.keys, out = st.out;
      let i = 0;
      while (i < C.length - 2 && C[i + 1][0] <= T) i++;
      const a = C[i], b = C[i + 1], u = smooth(seg(T, a[0], b[0]));
      out[0] = lerp(a[1], b[1], u); out[1] = lerp(a[2], b[2], u); out[2] = lerp(a[3], b[3], u);
      X.vig = 0.45 * (1 - seg(T, T_BACK, X.I.len));
      return out;
    },
    beats(R, s, X) {
      const st = init(R, s, X), fx = R.fx, cam = R.camera, mx = st.mx, my = st.my;
      // a low rumble under the heap
      if (at(R, X, 0)) A.creep();
      if (at(R, X, 0.55)) A.creep();
      if (at(R, X, 1.1)) A.creep();
      if (at(R, X, T_BROOD)) { // her brood bursts out
        fx.burst(mx, my, 18, 160, 0.7, 3.4, 0.55, { drag: 2.5 });
        fx.ring(mx, my, 12, 60, 0.4, 2, 0.7);
        cam.addTrauma(0.22);
        A.swing('summon'); A.scrape(true);
      }
      if (at(R, X, T_CROWN)) { // her crown breaks the surface
        fx.burst(mx, my, 16, 260, 0.6, 3, 0.85, { kind: 1, drag: 3.5 });
        cam.addTrauma(0.2);
        A.scrape(true);
      }
      if (at(R, X, T_HEAVE)) { // she heaves up out of it
        ringBurst(fx, mx, my, 26, 380, 0.7, 3.2, 0.9, 30, 1, 3);
        ringBurst(fx, mx, my, 22, 200, 0.9, 3.6, 0.5, 40, 0, 2.5);
        fx.ring(mx, my, 40, 96, 0.45, 3, 0.9);
        cam.addTrauma(0.5); cam.punch(0.14);
        A.boom(160, false, true); A.scrape();
      }
      if (at(R, X, 2.65)) A.creep(); // bone grinding on bone
      if (at(R, X, T_REAR)) A.creep();
      if (at(R, X, T_SLAM)) { // SLAM: her band, its shockwave, the four in it smashed, the bones out in it too
        fx.wave(mx, my, 800, 12, 0.6);
        ringBurst(fx, mx, my, 40, 120, 0.8, 3.6, 0.55, 190, 0, 2.5);
        cam.addTrauma(0.8); cam.punch(0.075);
        for (const d of st.rats) {
          if (d.surv || !d.a) continue;
          const x = d.e.x, y = d.e.y, L = Math.hypot(x - mx, y - my) || 1;
          fx.shatter(x, y, d.e.r, (x - mx) / L, (y - my) / L, false, 7);
          fx.burst(x, y, 8, 140, 0.5, 3, 0.6, { drag: 3 });
          fx.ring(x, y, 4, 28, 0.35, 2, 0.8);
        }
        const breath = heapBreath(T_SLAM);
        for (const h of HEAP) if (h.fin > 100 && boneAt(h, T_SLAM - 1e-6, breath, 0)) fx.burst(mx + BP.x, my + BP.y, 4, 180, 0.5, 3, 0.85, { kind: 1, drag: 3 });
        A.boom(RING.r1, false, false); A.slam(); A.kill(3, false);
      }
      if (at(R, X, T_TITLE)) R.introTitle(s, X);
      for (let i = 0; i < 2; i++) { // the two survivors gone home into her slits
        if (!at(R, X, T_HOME + i * 0.08 + 0.6)) continue;
        const an = st.face + RATS[i][0], d = 0.84 * st.r * st.size;
        fx.burst(mx + Math.cos(an) * d, my + Math.sin(an) * d, 5, 50, 0.35, 2.4, 0.5, { drag: 2 });
      }
    },
    under(R, ctx, s, X, U) {
      const st = init(R, s, X), T = X.T, S = sprites();
      const la = clamp(0.09 * (1 - seg(T, T_BACK, X.I.len)) + 0.22 * flashAt(T), 0, 0.4);
      if (la > 0.005 && R.lightSprite) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = la;
        blitIn(ctx, R.lightSprite, st.mx - 260, st.my - 260, 520, s.arena.W, s.arena.H);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
      // the mound under the heap: it spreads and fades as she comes up through it
      const ma = 1 - seg(T, T_UP, 2.7);
      if (ma > 0.01) {
        const sc = heapBreath(T) * (1 + 0.25 * seg(T, T_CROWN, 2.7)), rx = HEAP_RX * 1.3 * sc, ry = HEAP_RY * 1.3 * sc;
        const sm = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true; ctx.globalAlpha = ma;
        ctx.drawImage(S.mound, st.mx - rx, st.my - ry + 2, 2 * rx, 2 * ry);
        ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = sm;
      }
    },
    entity(R, ctx, s, X, e, a, U) {
      if (e.body !== 'mother') return false;
      const st = init(R, s, X), T = X.T;
      if (!st.moReset) { a.mo = null; st.moReset = true; } // (her springs start from the entrance's first pose)
      poseMother(st, T, a.t);
      if (T < T_REAR) { // (her slits and maw wait until she has nearly her size: drawn smaller, they'd be slivers)
        const g = seg(st.size, 0.75, 0.9), c = st.cine;
        c.oL *= g; c.oR *= g; c.maw *= g;
      }
      a.cine = st.cine;
      stepRats(st, T, Math.min(0.05, R.dtReal || 0), st.size);
      st.P.lw = 2 * U;
      const sm = ctx.imageSmoothingEnabled;
      if (T < T_UP) { // curled up under her heap
        PZ.Rigs.draw(ctx, a, e, st.P, U);
        ctx.imageSmoothingEnabled = true; drawBones(ctx, st, T); ctx.imageSmoothingEnabled = sm;
      } else {
        ctx.imageSmoothingEnabled = true; drawBones(ctx, st, T); ctx.imageSmoothingEnabled = sm;
        PZ.Rigs.draw(ctx, a, e, st.P, U);
      }
      if (a.mo) st.size = a.mo.M.size;
      drawRats(ctx, st, U);
      return true;
    },
    over(R, ctx, s, X, U) {
      const st = init(R, s, X), u = (X.T - T_SLAM) / BAND_LIFE;
      if (u < 0 || u >= 1) return;
      const sz = RING.r1 * (0.97 + 0.03 * easeOut(u)), sm = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = true; ctx.globalAlpha = 0.95 * Math.pow(1 - u, 1.6);
      ctx.drawImage(sprites().band, st.mx - sz, st.my - sz, 2 * sz, 2 * sz);
      ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = sm;
    },
    // at the end, and on a skip: she is in her own idle at her own spot (a skip snaps her springs and the shot)
    end(R, s, X, skipped) {
      const st = X.st;
      if (!st.ok) return;
      const a = R.anims.get(st.mid);
      if (a) { a.cine = null; if (skipped) a.mo = null; }
      if (skipped) {
        const F = R.fightFrame(s), cam = R.camera;
        cam.x.reset(F[0]); cam.y.reset(F[1]); cam.zoom.reset(F[2]); cam.zoomBase = F[2]; cam.zoomPunch = 0; cam.trauma = 0;
        R.fx.clear();
      }
    },
  };
})();
