// The Bone King's entrance (see scene.js, boss entrances): take A, "Audience", of tools/king-intro-preview.html.
// You stand at the foot of the runner; the camera climbs the hall past the four royals, standing, crowns glinting,
// and they kneel as one, the outside seats first. At the dais the King sits slumped: his skull sunk into his
// mantle, his crown's tines short and dark. He lifts his skull (bone grinds, the tines grow, his sockets light),
// raises the scepter and brings it down: K N E E L. The wave rolls out of the throne and presses you to the floor
// (the kneel ring, a kick). Pull back to the fight; the title; the two royals who will fight you rise, and your
// ring breaks. The sim holds the floor still all the while; nothing here writes to it.
// The repeat cut (INTRO.king.from) is the mockup's: the same scene, cut. It starts at the dais as he lifts his skull,
// and REPEAT maps its clock onto the full cut's (all times below are the full cut's).
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  PZ.Intros = PZ.Intros || {};
  const TAU = Math.PI * 2, G = PZ.Rigs.G;
  const NOSOUND = new Proxy({}, { get: () => () => {} });
  const A = new Proxy({}, { get: (_, k) => (PZ.Audio && PZ.Audio.ok ? PZ.Audio[k].bind(PZ.Audio) : NOSOUND[k]) });
  const FONT = '"Cascadia Mono", "JetBrains Mono", Consolas, "SF Mono", Menlo, monospace';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (u) => u * u * (3 - 2 * u), easeOut = (u) => 1 - (1 - u) * (1 - u);
  const easeOutBack = (u, c) => 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
  const seg = (T, a, b) => clamp((T - a) / (b - a), 0, 1);
  const pulse = (T, t0, w) => Math.exp(-Math.pow((T - t0) / w, 2));

  const KNEEL_AT = [1.4, 1.52, 1.52, 1.4]; // by seat: the outside seats kneel first
  const RISE_AT = [4.3, 4.4]; // the royals standing at the fight's start rise (in seat order)
  const WAVE = 3.15, WV = 2300, WAVE_R = 950, BAND = 48; // KNEEL: when, how fast its front runs, how far it is drawn
  const PRESS = 3.4, TITLE = 3.9; // (you're held down until the ring breaks at RISE_AT[0])
  const LEAD = 0.25, ZLEAD = 0.08; // the camera's springs lag their target: the shot is aimed this far ahead
  const REPEAT = [[0, 2.5], [1.8, 4.3], [2.6, 5.2]]; // the repeat cut: its own clock (from INTRO.king.from) -> the full cut's
  const PRE = 2; // the KNEEL card is rendered at twice its size, once

  // the full cut's time at entrance clock c
  function takeT(I, c) {
    if (!(I.t0 > 0)) return c;
    const u = c - I.t0, M = REPEAT;
    if (u <= M[0][0]) return M[0][1];
    for (let i = 1; i < M.length; i++) if (u <= M[i][0]) { const a = M[i - 1], b = M[i]; return lerp(a[1], b[1], (u - a[0]) / (b[0] - a[0])); }
    const z = M[M.length - 1];
    return z[1] + (u - z[0]);
  }
  function camKey(C, T, j) {
    let i = 0;
    while (i < C.length - 2 && C[i + 1][0] <= T) i++;
    const a = C[i], b = C[i + 1];
    return lerp(a[j], b[j], smooth(seg(T, a[0], b[0])));
  }
  // the scepter over time: raised over a..b, held trembling, brought down at c past rest, settling
  function scepter(T, a, b, c) {
    if (T < a) return 0;
    if (T < b) return easeOut(seg(T, a, b));
    if (T < c) return 1 + 0.08 * seg(T, b, c);
    const u = T - c;
    if (u < 0.05) return lerp(1.08, -0.5, u / 0.05);
    if (u > 1.2) return 0;
    return -0.5 * Math.exp(-(u - 0.05) * 7) * Math.cos((u - 0.05) * 9);
  }

  // ---- once per entrance: who is where, the shot, the beats
  function init(R, s, X) {
    const st = X.st;
    if (st.ok) return st;
    st.ok = true;
    const h = s.bossUnits[0], p = s.player, W = s.arena.W;
    st.king = h; st.host = p;
    st.court = []; st.byId = new Map();
    let n = 0;
    const seats = (s.king && s.king.seats) || [];
    for (let i = 0; i < seats.length; i++) {
      const e = seats[i].unit;
      if (!e || !e.alive) continue;
      const c = { e, i, kneelAt: KNEEL_AT[i] !== undefined ? KNEEL_AT[i] : 1.4, riseAt: Infinity, waveAt: WAVE + Math.hypot(e.x - h.x, e.y - h.y) / WV };
      if (!e.kneel) c.riseAt = RISE_AT[Math.min(n++, RISE_AT.length - 1)];
      st.court.push(c); st.byId.set(e.id, c);
    }
    st.hostAt = WAVE + Math.hypot(p.x - h.x, p.y - h.y) / WV;
    const F = R.fightFrame(s), mx = W / 2;
    // [t, x, y, zoom]: up the runner from you, past the court, to the dais; held; back to the fight's own framing
    st.cam = [[0, p.x, p.y - 40, 1.55], [0.3, p.x, p.y - 40, 1.55], [1.4, mx, 420, 1.45], [1.6, mx, 420, 1.45],
      [2.4, h.x, h.y + 68, 1.8], [3.55, h.x, h.y + 68, 1.8], [4.05, F[0], F[1], F[2]], [X.I.len, F[0], F[1], F[2]]];
    st.f = [0, 0, 1];
    const B = st.beats = [];
    for (const c of st.court) { B.push([c.kneelAt, 'kneel', c], [c.waveAt, 'flinch', c]); if (c.riseAt < Infinity) B.push([c.riseAt, 'rise', c]); }
    B.push([2.5, 'grind', null], [2.86, 'eyes', null], [WAVE, 'wave', null], [st.hostAt, 'press', null], [TITLE, 'title', null], [RISE_AT[0] - 1e-4, 'break', null]);
    B.sort((a, b) => a[0] - b[0]);
    st.prev = takeT(X.I, X.last) - 1e-6;
    st.kc = { bow: 1, tine: 0, tineDim: 1, eyes: 0, lift: 0, glow: R.lightSmall || null }; // his a.cine
    st.PK = { fill: G(0.42), detail: G(0), outline: G(0.8), lw: 1.4 }; // the court, kneeling (drawEntity's)
    st.PE = { fill: G(1), detail: G(0), outline: null, lw: 2 }; // standing
    st.PH = { fill: G(0), detail: G(1), outline: G(1), lw: 2.4, scale: 1, trail: null }; // you, pressed down
    st.T = takeT(X.I, X.T);
    pose(st, st.T);
    return st;
  }
  // what the take shows at time T (the full cut's)
  function pose(st, T) {
    const c = st.kc;
    c.bow = T < 2.5 ? 1 : Math.max(-0.12, 1 - easeOutBack(seg(T, 2.5, 2.95), 1.5));
    c.tine = T < 2.55 ? 0 : easeOutBack(seg(T, 2.55, 3.0), 1.8);
    c.tineDim = 1 - seg(T, 2.55, 2.95);
    c.eyes = T < 2.82 ? 0 : (1 + 1.6 * pulse(T, 2.88, 0.07)) * (1 - seg(T, 4.4, 5.0));
    c.lift = scepter(T, 2.95, 3.1, WAVE);
    st.glint = T < KNEEL_AT[0] ? 1 : 0;
    st.press = T >= PRESS && T < RISE_AT[0] ? 1 : T >= RISE_AT[0] ? 1 - seg(T, RISE_AT[0], RISE_AT[0] + 0.2) : 0;
    st.ring = T >= PRESS && T < RISE_AT[0] ? 1 - 0.65 * seg(T, PRESS, RISE_AT[0]) : 0;
    st.waveR = T >= WAVE && T < TITLE ? (T - WAVE) * WV : 0;
    st.waveA = 1 - seg(T, 3.45, 3.9);
    st.kn = seg(T, WAVE, WAVE + 0.05) * (1 - seg(T, 3.85, 4.15));
    st.knS = 1.3 - 0.3 * easeOut(seg(T, WAVE, 3.35));
  }
  const kneeling = (c, T) => T >= c.kneelAt && T < c.riseAt;
  // a point of the King's body (his local space: facing +x) in the hall
  function kingAt(st, lx, ly, out) {
    const h = st.king, f = h.facing, cs = Math.cos(f), sn = Math.sin(f);
    out[0] = h.x + cs * lx - sn * ly; out[1] = h.y + sn * lx + cs * ly;
    return out;
  }
  const PT = [0, 0];

  // ---- the beats (one-shot fx and sounds; the floor's own 'courtkneel' / 'courtrise' are held back and replayed here)
  function trauma(cam, v) { cam.trauma = Math.max(cam.trauma, v); }
  function fire(R, s, X, st, kind, c) {
    const fx = R.fx, cam = R.camera, h = st.king, p = st.host;
    const an = c && R.anims.get(c.e.id);
    switch (kind) {
      case 'kneel': { // the court kneels, the outside seats first: a thud, a squash, the dust ring closing in
        const e = c.e;
        if (an) an.pop.kick(-5);
        fx.burst(e.x, e.y + e.r * 0.6, 8, 90, 0.45, 2.2, 0.55, { drag: 4 });
        fx.ring(e.x, e.y, 46, 8, 0.45, 2, 0.8);
        trauma(cam, 0.14);
        A.slam();
        break;
      }
      case 'grind': // he lifts his skull: bone grinds on bone
        fx.burst(h.x, h.y + 10, 8, 50, 0.6, 1.8, 0.5, { drag: 3, grav: -40 });
        A.scrape();
        break;
      case 'eyes': { // his sockets light
        kingAt(st, 0.06 * h.r, 0, PT);
        fx.invert(PT[0], PT[1], 34, 0.25, 1);
        fx.burst(PT[0], PT[1] + 8, 10, 120, 0.35, 1.6, 1, { drag: 5 });
        A.crown(true);
        break;
      }
      case 'wave': { // the scepter comes down: K N E E L
        const r = h.r, sa = 0.35 + 0.25, SL = 1.125 * r; // (the scepter at lift -0.5)
        kingAt(st, 0.3 * r + Math.cos(sa) * SL, 0.78 * r + Math.sin(sa) * SL, PT);
        trauma(cam, 0.45); cam.punch(0.05 * cam.zoomBase);
        const ka = R.anims.get(h.id);
        if (ka) ka.pop.kick(-1.2);
        fx.ring(PT[0], PT[1], 6, 90, 0.4, 3, 1);
        fx.burst(PT[0], PT[1], 18, 220, 0.6, 2.5, 0.85, { kind: 1, drag: 4 });
        fx.wave(h.x, h.y, WV, 14, 0.7);
        A.kneelToll(); A.boom(200, false, true);
        break;
      }
      case 'flinch': { // the wave passes a royal
        const e = c.e;
        if (an) an.pop.kick(-2);
        fx.burst(e.x, e.y + 10, 6, 90, 0.4, 2, 0.5, { drag: 4 });
        break;
      }
      case 'press': { // it reaches you: pressed to the floor
        const ha = R.anims.get(p.id);
        if (ha) ha.pop.kick(-7);
        trauma(cam, 0.65); cam.punch(0.07 * cam.zoomBase); cam.kick(0, 1, 5);
        fx.ring(p.x, p.y, 8, 70, 0.4, 3, 1);
        fx.burst(p.x, p.y + 6, 14, 150, 0.5, 2.2, 0.6, { drag: 4 });
        A.slam();
        break;
      }
      case 'title':
        R.introTitle(s, X);
        break;
      case 'break': { // your ring breaks
        const RR = p.r + 8 + 16 * 0.35;
        for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; fx.burst(p.x + Math.cos(a) * RR, p.y + Math.sin(a) * RR, 1, 160, 0.5, 3, 1, { kind: 1, ang: a, spread: 0.4, drag: 3 }); }
        fx.ring(p.x, p.y, RR, RR + 40, 0.35, 2.5, 1);
        A.clang();
        break;
      }
      case 'rise': { // a royal who will fight you stands
        const e = c.e;
        if (an) an.pop.kick(4.5);
        fx.burst(e.x, e.y, 10, 120, 0.5, 2.2, 0.7, { kind: 1, drag: 4 });
        fx.ring(e.x, e.y, e.r, e.r * 2.4, 0.4, 2, 0.8);
        A.slam();
        break;
      }
    }
  }

  // ---- drawing
  // the elite halo, its dashes laid by hand (drawEntity's [3, 4] css px, running at 20 px/s): no setLineDash
  function halo(ctx, x, y, r, t, U) {
    const d = 3 * U, per = 7 * U, C = TAU * r, off = (((-t * 20 * U) % per) + per) % per;
    ctx.strokeStyle = G(0.9); ctx.lineWidth = 1.4 * U; ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let s0 = -off; s0 < C; s0 += per) {
      const a0 = Math.max(0, s0), a1 = Math.min(C, s0 + d);
      if (a1 - a0 < 0.75 * U) continue; // (no sliver of a dash where the pattern wraps)
      ctx.moveTo(x + Math.cos(a0 / r) * r, y + Math.sin(a0 / r) * r); ctx.arc(x, y, r, a0 / r, a1 / r);
    }
    ctx.stroke();
  }
  function sparkle(ctx, x, y, sz) {
    ctx.fillStyle = G(1); ctx.beginPath();
    ctx.moveTo(x, y - sz); ctx.lineTo(x + sz * 0.22, y); ctx.lineTo(x, y + sz); ctx.lineTo(x - sz * 0.22, y); ctx.closePath();
    ctx.moveTo(x - sz * 0.7, y); ctx.lineTo(x, y + sz * 0.16); ctx.lineTo(x + sz * 0.7, y); ctx.lineTo(x, y - sz * 0.16); ctx.closePath();
    ctx.fill();
  }
  // a royal of the court, kneeling or standing by the entrance's clock (as drawEntity draws them, from e.kneel)
  function drawRoyal(R, ctx, st, c, e, a, U, T) {
    const t = R.time, kn = kneeling(c, T);
    if (e.elite) halo(ctx, a.x, a.y, e.r * 1.6 + 4, t, U);
    const P = kn ? st.PK : st.PE;
    P.lw = (kn ? 1.4 : 2) * U;
    PZ.Rigs.draw(ctx, a, e, P, U);
    const cy = a.y - e.r - 14 + Math.sin(t * 3 + e.id) * 1.5;
    PZ.Rigs.drawCrown(ctx, a.x, cy, 15, G(1), G(0), 1.5 * U);
    if (st.glint > 0) { const ph = (t * 0.8 + c.i * 0.29) % 1.1, sz = 9 * st.glint * pulse(ph, 0.12, 0.07); if (sz > 0.6) sparkle(ctx, a.x + 3, cy - 6, sz); }
    // asleep at the fight's start (drawEntity's marks), faded in once the court has settled
    const zk = e.asleep ? seg(T, 4.6, 5.0) : 0;
    if (zk > 0.02) {
      ctx.fillStyle = G(0.6 * zk);
      for (let i = 0; i < 3; i++) { const ph = (t * 0.6 + i / 3) % 1, sz = (2 + i) * U; ctx.fillRect(a.x + e.r * 0.6 + ph * 10, a.y - e.r - 6 - ph * 16, sz, sz); }
    }
  }
  // you, pressed to the floor (drawEntity's palette for you, smaller)
  function drawHost(R, ctx, s, st, e, a, U) {
    const t = R.time, P = st.PH, blink = e.invuln > 0 && !s.cine && Math.floor(t * 18) % 2 === 0;
    if (e.body === 'spirit') { P.fill = G(blink ? 0.45 : 1); P.detail = G(0); P.outline = blink ? G(1) : null; P.lw = (blink ? 1.5 : 2) * U; P.trail = G(blink ? 0.3 : 0.6); }
    else { P.fill = G(0); P.detail = G(1); P.outline = G(blink ? 0.45 : 1); P.lw = 2.4 * U; P.trail = null; }
    P.scale = 1 - 0.12 * st.press;
    PZ.Rigs.draw(ctx, a, e, P, U);
    if (e.royal) PZ.Rigs.drawCrown(ctx, a.x, a.y - e.r - 32 + Math.sin(t * 3 + e.id) * 1.5, 15, G(1), G(0), 1.5 * U);
  }
  // the KNEEL wave out of the throne (drawKing's: a hatched band, a white front, a gray back edge), as short arcs,
  // each its own small path, only those in view: one hall-wide circle is a path Firefox draws on the CPU
  function drawWave(R, ctx, x, y, r1, al, U) {
    if (r1 < 12 || al <= 0.01) return;
    const cam = R.camera, k = cam.k(), vx = cam.cx + cam.sx, vy = cam.cy + cam.sy, hw = cam.cw / 2 / k + 90, hh = cam.ch / 2 / k + 90;
    const r0 = Math.max(0, r1 - BAND), A0 = -0.3, A1 = Math.PI + 0.3, n = Math.max(4, Math.ceil(r1 * (A1 - A0) / 100)), rm = (r0 + r1) / 2;
    ctx.lineCap = 'butt';
    for (let pass = 0; pass < 3; pass++) {
      if (pass === 0) { ctx.fillStyle = R.hatchPattern(true); ctx.globalAlpha = al; }
      else if (pass === 1) { ctx.globalAlpha = 1; ctx.strokeStyle = G(al); ctx.lineWidth = 3.5 * U; }
      else { if (r0 <= 4) break; ctx.strokeStyle = G(0.55 * al); ctx.lineWidth = 1.5 * U; }
      for (let i = 0; i < n; i++) {
        const a0 = A0 + (A1 - A0) * i / n, a1 = A0 + (A1 - A0) * (i + 1) / n, am = (a0 + a1) / 2;
        if (Math.abs(x + Math.cos(am) * rm - vx) > hw || Math.abs(y + Math.sin(am) * rm - vy) > hh) continue;
        ctx.beginPath();
        if (pass === 0) {
          if (r1 - r0 <= 2) continue;
          ctx.moveTo(x + Math.cos(a0) * r1, y + Math.sin(a0) * r1); ctx.arc(x, y, r1, a0, a1); ctx.arc(x, y, Math.max(1, r0), a1, a0, true); ctx.closePath();
          ctx.fill();
        } else {
          const rr = pass === 1 ? r1 : r0;
          ctx.moveTo(x + Math.cos(a0) * rr, y + Math.sin(a0) * rr); ctx.arc(x, y, rr, a0, a1);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  // K N E E L, rendered once
  let WORD = null;
  function word() {
    if (WORD) return WORD;
    const c = document.createElement('canvas'), g = c.getContext('2d'), txt = 'K N E E L', px = 56 * PRE, edge = 9 * PRE;
    g.font = 'bold ' + px + 'px ' + FONT;
    const w = Math.ceil(Math.max(g.measureText(txt).width || 0, txt.length * px * 0.62)) + edge * 2 + 8;
    c.width = w; c.height = Math.ceil(px * 1.45) + edge * 2;
    g.font = 'bold ' + px + 'px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = edge; g.strokeStyle = '#000'; g.strokeText(txt, c.width / 2, c.height / 2);
    g.fillStyle = G(1); g.fillText(txt, c.width / 2, c.height / 2);
    return (WORD = c);
  }

  PZ.Intros.king = {
    cam(R, s, X) {
      const st = init(R, s, X), I = X.I;
      st.T = takeT(I, X.T);
      pose(st, st.T);
      const Tc = takeT(I, Math.min(I.len, X.T + LEAD)), Tz = takeT(I, Math.min(I.len, X.T + ZLEAD)), f = st.f;
      f[0] = camKey(st.cam, Tc, 1); f[1] = camKey(st.cam, Tc, 2); f[2] = camKey(st.cam, Tz, 3);
      return f;
    },
    beats(R, s, X) {
      const st = init(R, s, X), T = st.T, B = st.beats;
      for (let i = 0; i < B.length; i++) if (st.prev < B[i][0] && T >= B[i][0]) fire(R, s, X, st, B[i][1], B[i][2]);
      st.prev = T;
    },
    // the floor's arrival (the court climbing out of its rings, kneeling, two of it rising) is the entrance's own
    // beat: the court is in its places from the first frame
    event(R, s, X, ev) { return ev.type === 'courtkneel' || ev.type === 'courtrise' || ev.type === 'rise'; },
    entity(R, ctx, s, X, e, a, U) {
      const st = init(R, s, X);
      if (e === st.king) { a.cine = st.kc; return false; } // posed through his rig's inputs
      const c = st.byId.get(e.id);
      if (c) { drawRoyal(R, ctx, st, c, e, a, U, st.T); return true; }
      if (e === st.host && st.press > 0.001) { drawHost(R, ctx, s, st, e, a, U); return true; }
      return false;
    },
    under(R, ctx, s, X, U) {
      const st = init(R, s, X);
      if (st.waveR > 0 && st.waveR < WAVE_R) drawWave(R, ctx, st.king.x, st.king.y, st.waveR, st.waveA, U);
    },
    over(R, ctx, s, X, U) {
      const st = init(R, s, X), p = st.host;
      // your kneel ring (drawKingTop's), bearing down until it breaks
      if (st.ring > 0 && p.alive) {
        const x = p.x, y = p.y, RR = p.r + 8 + 16 * st.ring;
        ctx.strokeStyle = G(1); ctx.lineWidth = 3 * U; ctx.lineCap = 'butt';
        ctx.beginPath(); ctx.moveTo(x + RR, y); ctx.arc(x, y, RR, 0, TAU);
        for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2 + Math.PI / 4, c = Math.cos(an), sn = Math.sin(an); ctx.moveTo(x + c * (RR + 4), y + sn * (RR + 4)); ctx.lineTo(x + c * (RR + 16), y + sn * (RR + 16)); }
        ctx.stroke();
      }
      // K N E E L, on the screen
      if (st.kn > 0.01) {
        const spr = word(), cv = R.scene, dpr = R.dpr || 1;
        const k = clamp(cv.width / dpr / 960, 0.9, 2) * dpr / PRE * st.knS, w = spr.width * k, h = spr.height * k;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = true; // (scaled, and scaling in: smoothed, not shimmering; restore() puts it back)
        ctx.globalAlpha = Math.min(1, st.kn);
        ctx.drawImage(spr, cv.width / 2 - w / 2, cv.height * 0.7 - h / 2, w, h);
        ctx.restore();
      }
    },
    // the letterbox: in with the shot (a repeat's at once), out as the fight begins
    bars(R, X) {
      const st = X.st, T = st.ok ? st.T : X.T;
      return (X.I.t0 > 0 ? seg(X.T - X.I.t0, 0, 0.2) : seg(T, 0, 0.35)) * (1 - seg(T, 4.75, 5.2));
    },
    // the fight's first frame: the court as the sim has it (drawEntity takes over), everyone at rest, no ring left
    end(R, s, X, skipped) {
      const st = X.st;
      if (!st.ok) return;
      for (const c of st.court) { const a = R.anims.get(c.e.id); if (a) a.pop.reset(1); }
      for (const e of [st.king, st.host]) { const a = e && R.anims.get(e.id); if (a) a.pop.reset(1); }
      if (skipped) {
        const f = R.fightFrame(s), cam = R.camera;
        cam.x.reset(f[0]); cam.y.reset(f[1]); cam.zoom.reset(f[2]); cam.zoomBase = f[2]; cam.zoomPunch = 0;
        cam.trauma = 0; cam.kx.reset(0); cam.ky.reset(0);
      }
    },
  };
})();
