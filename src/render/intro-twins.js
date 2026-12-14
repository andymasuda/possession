// The Reaper & the Widow's entrance: take A, "the held breath", of tools/twins-intro-preview.html (see scene.js,
// boss entrances). The world is frozen: the Widow a statue 50 px back from her post, the Reaper's post empty. Space
// is held and time flows: the Reaper drifts down out of the dark, lifts its hood (its skull catches the light) and
// rears its scythe, while the Widow stays stone. Time stops: the Reaper hangs mid-rear. You look past it, so she is
// out of your sight: her hands come down, her mask shows, and she glides onto her post as the dark closes in. You
// turn on her and step (time flows), and in your sight she is stone. The title comes as she proves it, and the
// camera eases out to the fight. A repeat sighting starts at INTRO.twins.from (2.2 s).
// The rules it keeps: everything of the Reaper runs on the fake world clock (ts, and W, its integral), so not a hair
// of it moves while the world is frozen; the Widow moves only on her own clock (her: frozen and unseen); each look
// is paired with a step that lets time flow. It only draws: the sim holds the floor still (game.js introStep) with
// everyone at their fight-start spots, and the module poses the bodies (a.cine, offsets on the drawn spot).
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  PZ.Intros = PZ.Intros || {};
  const NOSOUND = new Proxy({}, { get: () => () => {} });
  const A = new Proxy({}, { get: (_, k) => (PZ.Audio && PZ.Audio.ok && PZ.Audio[k] ? PZ.Audio[k].bind(PZ.Audio) : NOSOUND[k]) });
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (u) => u * u * (3 - 2 * u), easeOut = (u) => 1 - (1 - u) * (1 - u), outCubic = (u) => 1 - (1 - u) * (1 - u) * (1 - u);
  const inOutCubic = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const seg = (T, a, b) => clamp((T - a) / (b - a), 0, 1);
  const angTo = (d) => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const FONT = '"Cascadia Mono", "JetBrains Mono", Consolas, "SF Mono", Menlo, monospace';

  // ---- the timeline
  // the world's fake time rate: steps with short ramps (exactly 0 once frozen); her clock; the Space key's showing
  const RATE = [[0, 0], [0.9, 1], [2.2, 0], [3.4, 1]], RAMP = 0.06;
  const HER0 = 2.26, HER1 = 3.4; // she wakes once the world has stopped (its ramp ends at 2.26), until your look
  const SPACE = [[0.85, 2.2], [3.55, 99]];
  const T_WAKE = 0.9, T_REAR = 1.7, T_STONE = 3.4, T_LOWER = 3.5, T_TITLE = 3.5;
  const CREEPS = [2.36, 2.81, 3.26];
  const REAR_WINDUP = 1.2, LOWER_RATE = 0.9; // the rear: a wind-up this long (held part way), lowered at this share of world time
  const BACK = 50; // her statue stands this far behind her post (away from you)
  // the shot: [t, x, y, zoom]; the last key is the fight's own framing (R.fightFrame), at INTRO len
  const CAM = [[0, 640, 640, 1.25], [0.9, 640, 640, 1.25], [1.5, 545, 228, 1.55], [2.2, 545, 228, 1.55], [2.55, 700, 440, 1.12], [3.0, 852, 236, 1.6], [3.4, 862, 226, 1.6], [3.5, 862, 226, 1.6], [4.6, 0, 0, 1]];

  function tsAt(T) {
    let i = 0;
    while (i < RATE.length - 1 && RATE[i + 1][0] <= T) i++;
    if (i === 0) return RATE[0][1];
    return lerp(RATE[i - 1][1], RATE[i][1], clamp((T - RATE[i][0]) / RAMP, 0, 1));
  }
  // W: world time passed by T (the integral of ts), so everything in world time is a function of the clock alone
  // (the same frame for the same T, whatever the frame rate, from the top or from the repeat cut)
  function wAt(T) {
    let w = RATE[0][1] * Math.min(T, RATE[1][0]);
    for (let i = 1; i < RATE.length; i++) {
      const t0 = RATE[i][0];
      if (T <= t0) break;
      const t1 = i + 1 < RATE.length ? RATE[i + 1][0] : Infinity, a = RATE[i - 1][1], b = RATE[i][1];
      const span = Math.min(T, t1) - t0, u = Math.min(span, RAMP);
      w += a * u + (b - a) * u * u / (2 * RAMP);
      if (span > RAMP) w += b * (span - RAMP);
    }
    return w;
  }
  const herAt = (T) => (T >= HER0 && T < HER1 ? 1 : 0);
  const W_WAKE = wAt(T_WAKE), W_REAR = wAt(T_REAR), W_LOWER = wAt(T_LOWER);
  const ST_HELD = W_LOWER - W_REAR; // how far into its wind-up the rear is when it starts to lower
  // when the hood is off and the skull shows (0.8 s of world time after it wakes)
  const T_SKULL = (() => { let lo = T_WAKE, hi = 3.4; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (wAt(m) - W_WAKE < 0.8) lo = m; else hi = m; } return hi; })();
  // the rear, 0..1 of its wind-up, in world time: it rises from T_REAR, holds while the world does, and lowers
  function rearAt(w, T) {
    if (T < T_REAR) return 0;
    const st = T < T_LOWER ? w - W_REAR : ST_HELD - LOWER_RATE * (w - W_LOWER);
    return clamp(st / REAR_WINDUP, 0, 1);
  }
  function softIn(list, T, w) { let v = 0; for (let i = 0; i < list.length; i++) { const a = list[i][0], b = list[i][1]; v = Math.max(v, seg(T, a, a + w) * (1 - seg(T, b, b + w))); } return v; }

  // ---- set up once per entrance (X.st): who is who, where they stand, the angles between them, scratch objects
  function init(R, s, X) {
    const S = X.st;
    if (S.ok) return S;
    S.ok = true;
    const p = s.player, wk = s.bossUnits[0], wd = s.bossUnits[1];
    S.p = p; S.wk = wk; S.wd = wd;
    S.aWH = Math.atan2(p.y - wd.y, p.x - wd.x); // her, toward you
    S.aHR = Math.atan2(wk.y - p.y, wk.x - p.x); // you, toward the Reaper
    S.aHW = Math.atan2(wd.y - p.y, wd.x - p.x); // you, toward her
    S.aRH = Math.atan2(p.y - wk.y, p.x - wk.x); // the Reaper, toward you (its rear pulls back from this)
    S.wsx = wd.x - Math.cos(S.aWH) * BACK; S.wsy = wd.y - Math.sin(S.aWH) * BACK;
    S.sideYou = Math.cos(S.aWH) > 0 ? 1 : -1; // her mirror facing you
    const c = Math.cos(wd.facing); S.sideFight = Math.abs(c) > 0.25 ? (c > 0 ? 1 : -1) : 1; // and the fight's (updateAnim, from her setup facing)
    S.FF = R.fightFrame(s);
    S.f = [0, 0, 1];
    S.P = { fill: null, detail: null, outline: null, lw: 1 };
    S.dAt = { x: 0, y: 0 }; S.dR = [0, 0];
    return S;
  }

  // the Space key, held: time flows (drawn once per scene resolution; the post pass tints it)
  let keyCv = null, keyQ = 0;
  function keycap(q) {
    if (keyCv && keyQ === q) return keyCv;
    keyQ = q;
    const w = 108, h = 50, c = keyCv || (keyCv = document.createElement('canvas'));
    c.width = Math.ceil(w * q); c.height = Math.ceil(h * q);
    const x = c.getContext('2d'), G = PZ.Rigs.G;
    x.setTransform(q, 0, 0, q, 0, 0); x.clearRect(0, 0, w, h);
    const rr = (x0, y0, w0, h0, r0) => { x.beginPath(); x.moveTo(x0 + r0, y0); x.arcTo(x0 + w0, y0, x0 + w0, y0 + h0, r0); x.arcTo(x0 + w0, y0 + h0, x0, y0 + h0, r0); x.arcTo(x0, y0 + h0, x0, y0, r0); x.arcTo(x0, y0, x0 + w0, y0, r0); x.closePath(); };
    rr(6, 7, w - 12, 28, 6); x.fillStyle = G(0.35); x.fill();
    rr(6, 5, w - 12, 28, 6); x.fillStyle = G(0.95); x.fill();
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = 'bold 13px ' + FONT; x.fillStyle = G(0.08); x.fillText('S P A C E', w / 2, 20);
    x.font = '11px ' + FONT; x.fillStyle = G(0.85); x.fillText('held: time flows', w / 2, 43);
    return c;
  }

  // the look: still (your aim), then past the Reaper as the world stops (she leaves your sight), then on her with a
  // step (time flows: she is stone), then back to your aim before the fight; each turn eased over 0.2 s
  function lookAt(S, T) {
    const f0 = S.p.facing, t1 = S.aHR - 0.3;
    if (T < 2.2) return f0;
    if (T < T_STONE) return f0 + angTo(t1 - f0) * smooth(seg(T, 2.2, 2.4));
    if (T < 4.0) return t1 + angTo(S.aHW - t1) * smooth(seg(T, T_STONE, T_STONE + 0.16));
    return S.aHW + angTo(f0 - S.aHW) * smooth(seg(T, 4.0, 4.3));
  }
  // where she stands: her statue, the glide onto her post (in her time), her post
  function widowAt(S, T, out) {
    const u = T < HER0 ? 0 : T < HER1 ? inOutCubic(seg(T, HER0, 3.35)) : 1;
    out[0] = lerp(S.wsx, S.wd.x, u); out[1] = lerp(S.wsy, S.wd.y, u);
    return out;
  }
  const WPOS = [0, 0];

  PZ.Intros.twins = {
    clock: { ts: tsAt, her: herAt, w: wAt }, // (for the frame-by-frame checker)

    cam(R, s, X) {
      const S = init(R, s, X), T = X.T, C = CAM, last = C.length - 1;
      X.vig = 1 - tsAt(T); // the frozen world's vignette follows the fake time rate
      let i = 0;
      while (i < last - 1 && C[i + 1][0] <= T) i++;
      const a = C[i], b = C[i + 1], tb = i + 1 === last ? X.I.len : b[0], u = smooth(seg(T, a[0], tb));
      const bx = i + 1 === last ? S.FF[0] : b[1], by = i + 1 === last ? S.FF[1] : b[2], bz = i + 1 === last ? S.FF[2] : b[3];
      let z = lerp(a[3], bz, u);
      if (T >= T_STONE) z *= 1 + 0.09 * Math.exp(-(T - T_STONE) * 7); // the punch as she turns to stone
      const f = S.f;
      f[0] = lerp(a[1], bx, u); f[1] = lerp(a[2], by, u); f[2] = z;
      // the shot is cut to the keys (smoothstep between them, as in the mockup), not chased by the camera's springs
      const cam = R.camera;
      cam.x.reset(f[0]); cam.y.reset(f[1]);
      cam.zoom.reset((R.settings.reduceMotion ? Math.min(1.25, z) : z) + cam.zoomPunch);
      return f;
    },

    beats(R, s, X) {
      const S = init(R, s, X), fx = R.fx, cam = R.camera, at = R.introAt;
      if (at(X, T_WAKE)) A.exchange(); // time flows: a breath drawn, and the Reaper comes down out of the dark
      if (at(X, T_SKULL)) {
        const ra = R.anims.get(S.wk.id), sk = ra && ra.cine && ra.cine.skull;
        if (sk) fx.ring(sk[0], sk[1], 2, 24, 0.5, 1.6, 1);
        A.blinkTell();
      }
      for (let k = 0; k < CREEPS.length; k++) if (at(X, CREEPS[k])) {
        const p = widowAt(S, CREEPS[k], WPOS);
        fx.burst(p[0], p[1] + S.wd.r * 0.9, 4, 40, 0.5, 2, 0.45, { drag: 3 });
        A.creep();
      }
      if (at(X, T_STONE)) {
        // in your sight, with time flowing: stone (her mirror turns to the fight's under the flash)
        const x = S.wd.x, y = S.wd.y - 30;
        fx.invert(x, y, 75, 0.14, 1);
        fx.ring(x, y, 8, 70, 0.5, 3, 0.9);
        fx.burst(x, S.wd.y - 20, 18, 220, 0.6, 3, 0.7, { drag: 3 });
        cam.addTrauma(0.35);
        A.stone();
      }
      if (at(X, T_TITLE)) R.introTitle(s, X);
    },

    // the Reaper's animation runs on the fake world time, hers on her own clock, yours on real time
    animDt(R, s, X, e, dtP) {
      const S = init(R, s, X);
      if (e === S.wk) return dtP * tsAt(X.T);
      if (e === S.wd) return dtP * herAt(X.T);
      return dtP;
    },

    entity(R, ctx, s, X, e, a, U) {
      const S = init(R, s, X), T = X.T, G = PZ.Rigs.G;
      if (e === S.wk) {
        if (T < T_WAKE) return true; // its post is empty: it is not here yet
        const w = wAt(T), d = w - W_WAKE, u = clamp(d / 0.75, 0, 1), rear = rearAt(w, T), ep = outCubic(rear);
        // down out of the dark, and leaning back from you as it rears (its wind-up's pull, without an attack)
        a.y -= 70 * (1 - easeOut(u));
        a.x -= Math.cos(S.aRH) * 0.32 * e.r * ep; a.y -= Math.sin(S.aRH) * 0.32 * e.r * ep;
        const c = a.cine || (a.cine = {});
        c.sp = Math.min(1, (140 * (1 - u)) / 0.75 / Math.max(1, e.speed));
        c.rear = rear;
        c.hood = 1 - smooth(clamp((d - 0.45) / 0.3, 0, 1));
        const P = S.P, fade = smooth(clamp(d / 0.6, 0, 1));
        P.fill = G(0.1 + 0.9 * fade); P.detail = G(0); P.outline = null; P.lw = 2 * U; // rising out of the dark: floor grey to bone
        PZ.Rigs.draw(ctx, a, e, P, U);
        return true;
      }
      if (e === S.wd) {
        const p = widowAt(S, T, WPOS), awake = herAt(T) > 0;
        a.x += p[0] - e.x; a.y += p[1] - e.y;
        const c = a.cine || (a.cine = {});
        c.stone = awake ? 1 - smooth(seg(T, HER0, HER0 + 0.22)) : 1; // her hands come down, her mask shows
        c.reach = awake ? Math.min(1, (0.2 * seg(T, 2.95, HER1)) / 0.55) : 0;
        c.facing = S.aWH;
        // her setup facing (pi/2) mirrors her away from you: in the entrance she faces you, and turns to the fight's
        // mirror under the flash as she turns to stone (so the fight starts as it would have without the entrance)
        a.side = a.sx = T < T_STONE ? S.sideYou : S.sideFight;
        const P = S.P;
        if (awake) { P.fill = G(1); P.detail = G(0); P.outline = null; P.lw = 2 * U; }
        else { P.fill = R.hatchPattern(false); P.detail = G(0); P.outline = G(1); P.lw = 2.4 * U; } // stone
        PZ.Rigs.draw(ctx, a, e, P, U);
        return true;
      }
      if (e === S.p) {
        // your look (the whole host turns, as in the mockup), and your step onto your spot as time flows
        const f = lookAt(S, T);
        a.facing.reset(f); a.prevFacing = f;
        a.y += 8 * (1 - smooth(seg(T, T_STONE, T_STONE + 0.16)));
      }
      return false;
    },

    over(R, ctx, s, X, U) {
      const S = init(R, s, X), T = X.T;
      // the glint on its skull as its hood comes off
      if (T >= T_SKULL && T < T_SKULL + 0.7) {
        const ra = R.anims.get(S.wk.id), sk = ra && ra.cine && ra.cine.skull;
        if (sk) {
          ctx.globalAlpha = 0.45 * (1 - (T - T_SKULL) / 0.7);
          ctx.drawImage(R.lightSprite, sk[0] - 44, sk[1] - 44, 88, 88);
          ctx.globalAlpha = 1;
        }
      }
      // the Space key while it is held (time flows), under you, kept on screen: drawn in screen px from its sprite
      const ka = softIn(SPACE, T, 0.12) * (1 - seg(T, X.I.len - 0.35, X.I.len));
      if (ka > 0.01) {
        const cam = R.camera, q = R.dpr, img = keycap(q), p = S.p;
        const px = clamp(cam.toScreenX(p.x), 70 * q, cam.cw - 70 * q);
        const py = clamp(cam.toScreenY(p.y + p.r) + 30 * q, cam.topPad + 60 * q, cam.ch - cam.botPad - 60 * q);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = ka * (0.25 + 0.1 * Math.sin(R.time * 6));
        ctx.drawImage(R.lightSprite, px - 80 * q, py - 40 * q, 160 * q, 80 * q);
        ctx.globalAlpha = ka;
        ctx.drawImage(img, Math.round(px - img.width / 2), Math.round(py - img.height / 2));
        ctx.restore();
      }
    },

    // the light closes in while she moves (as in the fight: the post pass's spotlight), on the shot's middle
    dark(R, s, X) {
      const S = init(R, s, X), T = X.T;
      if (!(T >= HER0 && T < HER1)) return;
      const cam = R.camera, dk = Math.min(1, 0.8 * (T - HER0)), r1 = lerp(0.95, 0.42, smooth(dk)) * (cam.cw / cam.k());
      S.dAt.x = cam.cx; S.dAt.y = cam.cy; S.dR[0] = 0.25 * r1; S.dR[1] = 0.96 * r1;
      R.darkT = dk; R.darkAt = S.dAt; R.darkR = S.dR; R.darkK = 0.82;
    },

    // played out or skipped, the bodies are left as the fight starts them (the scene clears a.cine)
    end(R, s, X, skipped) {
      const S = X.st;
      if (!S || !S.ok) return;
      const wa = R.anims.get(S.wd.id);
      if (wa) wa.side = wa.sx = S.sideFight;
      const pa = R.anims.get(S.p.id);
      if (pa && pa.facing) { pa.facing.reset(S.p.facing); pa.prevFacing = S.p.facing; }
    },
  };
})();
