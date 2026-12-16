// Procedural vector rigs. Every body is a few shapes animated by springs:
// squash & stretch along motion, anticipation / strike / follow-through, lean, distance-driven bob,
// and Verlet secondary motion for tails, pennants, fuses and wisps.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const TAU = Math.PI * 2;
  const BOMB_NECK = 0.38; // the bomb's neck leans this far right of straight up (rad)
  const UPRIGHT = { waking: true, still: true, kingRisen: true, kingBeast: true, necro: true }; // drawn standing up on screen, mirrored to face left or right

  const GRAY = [];
  for (let i = 0; i <= 255; i++) GRAY.push('rgb(' + i + ',' + i + ',' + i + ')');
  const G = (v) => GRAY[Math.max(0, Math.min(255, (v * 255) | 0))];

  // chain configuration per body: [count, segment (×r), root offset x (×r), damping, stiffness, width]
  const CHAINS = {
    rat: [6, 0.42, -1.05, 0.9, 0.06, 0.16],
    hound: [4, 0.4, -1.2, 0.88, 0.12, 0.2],
    lancer: [5, 0.38, -0.55, 0.86, 0.05, 0.5],
    bomb: [5, 0.26, -0.8, 0.7, 0.55, 0.1], // a stiff fuse cord: it sways a little, never wags
    phantom: [6, 0.5, -0.6, 0.93, 0.03, 0.7],
    leech: [4, 0.78, -0.55, 0.8, 0.15, 0.82],
    spirit: [9, 0.85, 0, 0.88, 0.0, 1],
    hollow: [9, 0.85, 0, 0.88, 0.0, 1],
    twin: [5, 0.4, -0.55, 0.86, 0.05, 0.5],
    shade: [5, 0.55, -0.5, 0.92, 0.04, 0.6],
  };

  function createAnim(e) {
    const sp = e.def.spring || { f: 3, z: 0.5, r: 1 };
    const a = {
      id: e.id, body: e.body, r: e.r, x: e.x, y: e.y,
      facing: new PZ.AngleSpring(sp.f * 1.6, 0.75, 0, e.facing),
      stretch: new PZ.Spring(sp.f, sp.z, sp.r, 1),
      off: new PZ.Spring(sp.f * 1.3, sp.z + 0.1, sp.r, 0),
      lean: new PZ.Spring(sp.f, 0.5, 0, 0),
      pop: new PZ.Spring(3.5, 0.35, 0, 1),
      // hit recoil: kicked along the hit direction, springs back with a little wobble
      rx: new PZ.Spring(6.5, 0.32, 0, 0), ry: new PZ.Spring(6.5, 0.32, 0, 0),
      axis: e.facing, flash: 0, t: Math.random() * 10, prevFacing: e.facing,
      chain: null, alive: true, stampT: 0, spin: 0, swell: 0,
    };
    const c = CHAINS[e.body];
    if (c) a.chain = new PZ.Chain(c[0], c[1] * e.r, e.x, e.y);
    return a;
  }

  function attackProgress(e) {
    if (!e.atk || e.state === 'move') return 0;
    if (e.state === 'windup') return V.clamp(e.st / (e.atk.windup * (e.wmul || 1)), 0, 1);
    return 1;
  }

  function updateAnim(a, e, x, y, dt) {
    a.x = x; a.y = y; a.r = e.r;
    a.t += dt;
    const r = e.r;
    const sp = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
    const frac = V.clamp(sp / Math.max(1, e.speed), 0, 1.6);
    let stretchT = 1 + 0.16 * frac;
    let offT = 0;
    let axis = sp > 8 ? Math.atan2(e.vy, e.vx) : a.axis;
    const p = attackProgress(e);
    if (e.pattern === 'burrow' && e.state !== 'move') { /* the King going under: he sinks and climbs out straight, with no lunge */ }
    else if (e.state === 'windup') {
      const ep = V.ease.outCubic(p);
      stretchT = 1 - 0.22 * ep;
      offT = -0.32 * r * ep;
      axis = e.adir;
      // pre-strike tremble
      if (p > 0.82) offT += Math.sin(a.t * 90) * 0.04 * r;
    } else if (e.state === 'strike') {
      stretchT = 1.32; offT = 0.38 * r; axis = e.adir;
    } else if (e.state === 'recover') {
      stretchT = 0.94; offT = 0.1 * r;
    }
    if (e.body === 'mother') { stretchT = 1; offT = 0; } // her own rig moves her (RIG.mother), and keeps her over her hitbox
    if (e.body === 'bomb' && e.state === 'windup') a.swell = p; else a.swell *= Math.exp(-dt * 8);
    if (UPRIGHT[e.body]) {
      // upright figures turn by mirroring: to the side they face (or strike toward), keeping it while
      // they face up or down the screen; the flip itself takes a moment, like a page turning
      const c = Math.cos(e.state === 'windup' || e.state === 'strike' ? e.adir : e.facing);
      if (Math.abs(c) > 0.25) a.side = c > 0 ? 1 : -1; else if (!a.side) a.side = 1;
      a.sx = a.sx === undefined ? a.side : a.sx + (a.side - a.sx) * (1 - Math.exp(-dt * 16));
    }
    a.axis = axis;
    a.stretch.update(dt, stretchT);
    a.off.update(dt, offT);
    const f = a.facing.update(dt, e.facing);
    const turn = dt > 0 ? V.angDiff(a.prevFacing, f) / dt : 0;
    a.prevFacing = f;
    a.lean.update(dt, V.clamp(turn * 0.03, -0.35, 0.35));
    a.pop.update(dt, 1);
    a.rx.update(dt, 0); a.ry.update(dt, 0);
    a.bob = e.body === 'mother' ? 0 : Math.sin((e.dist / (r * 2.4)) * Math.PI) * 0.07 * r * Math.min(1, frac);
    if (a.flash > 0) a.flash -= dt;
    if (a.chain) {
      const c = CHAINS[e.body];
      const fa = a.facing.y;
      const ca = Math.cos(fa), sa = Math.sin(fa);
      let rx = x + ca * c[2] * r, ry = y + sa * c[2] * r;
      let dx = -ca, dy = -sa;
      if (e.body === 'bomb') { // the fuse leaves the bomb's neck (upright on screen) and curls up and away from its heading
        rx = x + Math.cos(a.axis) * a.off.y + Math.sin(BOMB_NECK) * 1.2 * r;
        ry = y + a.bob + Math.sin(a.axis) * a.off.y - Math.cos(BOMB_NECK) * 1.2 * r;
        dx = 0.45 - ca * 0.2; dy = -0.88;
      }
      a.chain.update(dt, rx, ry, dx, dy, c[3], c[4]);
    }
    a.spin += dt * (e.state === 'windup' ? 6 : 1.2);
  }

  // ---------------------------------------------------------------- drawing helpers
  function circle(ctx, x, y, r) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }
  function ellipse(ctx, x, y, rx, ry, rot) { ctx.moveTo(x + rx * Math.cos(rot), y + rx * Math.sin(rot)); ctx.ellipse(x, y, rx, ry, rot, 0, TAU); }

  function paint(ctx, P) {
    if (P.fill) { ctx.fillStyle = P.fill; ctx.fill(); }
    if (P.outline) { ctx.strokeStyle = P.outline; ctx.lineWidth = P.lw; ctx.stroke(); }
  }

  // Chain drawn as tapering strokes (world coordinates)
  function drawChain(ctx, a, P, w0, w1, color) {
    const c = a.chain; if (!c) return;
    ctx.strokeStyle = color || P.outline || P.fill;
    ctx.lineCap = 'round';
    for (let i = 1; i < c.n; i++) {
      const t = i / (c.n - 1);
      const dx = c.x[i] - c.x[i - 1], dy = c.y[i] - c.y[i - 1];
      if (dx * dx + dy * dy < 0.25) continue; // a collapsed link (a body just risen): no round-capped dot
      ctx.lineWidth = Math.max(0.5, w0 + (w1 - w0) * t);
      ctx.beginPath();
      ctx.moveTo(c.x[i - 1], c.y[i - 1]);
      ctx.lineTo(c.x[i], c.y[i]);
      ctx.stroke();
    }
  }

  // The bomb's fuse: a thick rope with its twist marked along it, burning down toward the bomb as it
  // winds up (the spark rides the burning end, brighter and wilder as it nears the powder)
  function drawFuse(ctx, a, P, r, col) {
    const c = a.chain, n = c.n;
    let L = 0; for (let i = 1; i < n; i++) L += Math.hypot(c.x[i] - c.x[i - 1], c.y[i] - c.y[i - 1]);
    const keep = L * (1 - 0.8 * a.swell);
    // walk the cord to the burning end (a cord collapsed to a point, on a body just risen, is not stroked:
    // a zero-length round-capped line is a slow path in Firefox)
    ctx.strokeStyle = col; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 0.26 * r;
    let ex = c.x[0], ey = c.y[0], run = 0, dx = 0, dy = -1;
    if (keep > 0.5) {
      ctx.beginPath(); ctx.moveTo(c.x[0], c.y[0]);
      for (let i = 1; i < n && run < keep; i++) {
        const sx = c.x[i] - c.x[i - 1], sy = c.y[i] - c.y[i - 1], d = Math.hypot(sx, sy) || 1e-6;
        const u = Math.min(1, (keep - run) / d);
        ex = c.x[i - 1] + sx * u; ey = c.y[i - 1] + sy * u; dx = sx / d; dy = sy / d;
        ctx.lineTo(ex, ey); run += d;
      }
      ctx.stroke();
    }
    // the twist: short slanted marks along the cord
    if (P.detail && keep > 0.22 * r) { // the first mark sits 0.12 r in and needs 0.1 r beyond it
      ctx.strokeStyle = P.detail; ctx.lineWidth = 0.05 * r; ctx.beginPath();
      let acc = 0;
      for (let i = 1; i < n; i++) {
        const sx = c.x[i] - c.x[i - 1], sy = c.y[i] - c.y[i - 1], d = Math.hypot(sx, sy) || 1e-6, ux = sx / d, uy = sy / d;
        for (let s = 0.12 * r + Math.ceil((acc - 0.12 * r) / (0.26 * r)) * 0.26 * r - acc; s < d; s += 0.26 * r) { // marks every 0.26 r along the whole cord
          if (acc + s > keep - 0.1 * r) break;
          const px = c.x[i - 1] + ux * s, py = c.y[i - 1] + uy * s, w = 0.117 * r;
          ctx.moveTo(px - uy * w - ux * w * 0.7, py + ux * w - uy * w * 0.7); ctx.lineTo(px + uy * w + ux * w * 0.7, py - ux * w + uy * w * 0.7);
        }
        acc += d;
      }
      ctx.stroke();
    }
    // the spark: a flickering star of rays, its center a hot dot
    const hot = a.swell, rays = 5, R = r * (0.2 + 0.18 * hot) * 1.35;
    ctx.strokeStyle = col; ctx.lineWidth = 0.0675 * r * (1 + hot); ctx.beginPath();
    for (let k = 0; k < rays; k++) {
      const an = a.t * (3 + 9 * hot) + (k / rays) * TAU, len = R * (0.55 + 0.45 * Math.abs(Math.sin(a.t * 37 + k * 2.1)));
      ctx.moveTo(ex + Math.cos(an) * R * 0.25, ey + Math.sin(an) * R * 0.25); ctx.lineTo(ex + Math.cos(an) * len, ey + Math.sin(an) * len);
    }
    ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); circle(ctx, ex + dx * 0.02 * r, ey + dy * 0.02 * r, r * (0.09 + 0.05 * hot + 0.03 * Math.sin(a.t * 45)) * 1.35); ctx.fill();
  }

  // ---------------------------------------------------------------- rigs (local space, facing +x)
  const RIG = {};

  RIG.rat = (ctx, r, P, a, e) => {
    ctx.beginPath();
    ellipse(ctx, -0.1 * r, 0, 1.2 * r, 0.82 * r, 0);
    ctx.moveTo(0.7 * r, -0.55 * r); ctx.lineTo(1.55 * r, 0); ctx.lineTo(0.7 * r, 0.55 * r);
    paint(ctx, P);
    ctx.beginPath(); circle(ctx, 0.35 * r, -0.72 * r, 0.36 * r); circle(ctx, 0.35 * r, 0.72 * r, 0.36 * r); paint(ctx, P);
    ctx.fillStyle = P.detail;
    ctx.beginPath(); circle(ctx, 0.95 * r, -0.28 * r, 0.13 * r); circle(ctx, 0.95 * r, 0.28 * r, 0.13 * r); ctx.fill();
  };

  // A hound: the lean wedge; its ears pin flat back as it winds up to pounce
  RIG.hound = (ctx, r, P, a, e) => {
    const pin = e.state === 'windup' ? V.ease.outCubic(attackProgress(e)) : 0;
    ctx.beginPath();
    ctx.moveTo(1.7 * r, 0);
    ctx.lineTo(0.9 * r, -0.62 * r);
    ctx.quadraticCurveTo(-0.6 * r, -0.95 * r, -1.25 * r, -0.4 * r);
    ctx.lineTo(-1.25 * r, 0.4 * r);
    ctx.quadraticCurveTo(-0.6 * r, 0.95 * r, 0.9 * r, 0.62 * r);
    ctx.closePath();
    paint(ctx, P);
    const tx = (0.05 - 0.5 * pin) * r, ty = (1.35 - 0.4 * pin) * r;
    ctx.beginPath();
    ctx.moveTo(0.35 * r, -0.62 * r); ctx.lineTo(tx, -ty); ctx.lineTo(0.75 * r, -0.72 * r);
    ctx.moveTo(0.35 * r, 0.62 * r); ctx.lineTo(tx, ty); ctx.lineTo(0.75 * r, 0.72 * r);
    paint(ctx, P);
    ctx.strokeStyle = P.detail; ctx.lineWidth = 0.16 * r; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0.85 * r, -0.3 * r); ctx.lineTo(1.2 * r, -0.18 * r); ctx.moveTo(0.85 * r, 0.3 * r); ctx.lineTo(1.2 * r, 0.18 * r); ctx.stroke();
  };

  // An archer: the plain wedge, its cloak split into two tails behind, a void under its hood; horned bow tips
  RIG.archer = (ctx, r, P, a, e) => {
    ctx.beginPath();
    ctx.moveTo(1.15 * r, 0);
    ctx.lineTo(-0.55 * r, -1.0 * r);
    ctx.quadraticCurveTo(-1.0 * r, -0.7 * r, -1.2 * r, -0.32 * r);
    ctx.lineTo(-0.78 * r, 0);
    ctx.lineTo(-1.2 * r, 0.32 * r);
    ctx.quadraticCurveTo(-1.0 * r, 0.7 * r, -0.55 * r, 1.0 * r);
    ctx.closePath();
    paint(ctx, P);
    ctx.fillStyle = P.detail;
    ctx.beginPath(); circle(ctx, 0.25 * r, 0, 0.27 * r); ctx.fill();
    const pull = e.state === 'windup' ? V.ease.outCubic(attackProgress(e)) : 0;
    const bx = 1.0 * r, br = 1.15 * r;
    ctx.strokeStyle = P.outline || P.fill; ctx.lineWidth = 0.22 * r; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(bx - br, 0, br, -1.0, 1.0); ctx.stroke();
    const ex = bx - br + Math.cos(1.0) * br, ey = Math.sin(1.0) * br;
    ctx.lineWidth = 0.13 * r;
    ctx.beginPath(); ctx.moveTo(ex, -ey); ctx.lineTo(ex + 0.3 * r, -ey - 0.12 * r); ctx.moveTo(ex, ey); ctx.lineTo(ex + 0.3 * r, ey + 0.12 * r); ctx.stroke();
    const sx = ex - pull * 0.9 * r;
    ctx.lineWidth = 0.07 * r;
    ctx.beginPath(); ctx.moveTo(ex, -ey); ctx.lineTo(sx, 0); ctx.lineTo(ex, ey); ctx.stroke();
    if (pull > 0.05) { ctx.lineWidth = 0.1 * r; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx + 1.6 * r, 0); ctx.stroke(); }
  };

  // A hydra: three snakes. Each neck runs back into its own body, and the three braid into one tail that sways as
  // it crawls; the necks rear back through the wind-up and strike out as it looses. (tools/hydra-preview.html, C)
  // Each strand is one filled ribbon with a rim, so the three stay apart at game size (no per-segment strokes,
  // and the points go in shared buffers: this runs every frame for every hydra)
  const BRAID_N = 9, BX = new Float64Array(BRAID_N + 1), BY = new Float64Array(BRAID_N + 1);
  const HX = new Float64Array(3), HY = new Float64Array(3), HA = new Float64Array(3); // its three heads
  function braidStrand(ctx, r, P, k, t, sway) {
    for (let i = 0; i <= BRAID_N; i++) {
      BX[i] = 0.2 * r - i * 0.235 * r;
      BY[i] = k * 0.3 * r * Math.cos(i * 0.9 + t * 2.5 * Math.min(1, i / 2)) + Math.sin(t * 4 - i * 0.6) * 0.3 * r * (i / BRAID_N) * sway; // (rooted where its neck is)
    }
    // the rim is a wider fill under it, not a stroke: Firefox draws fills far more cheaply than round-joined strokes
    const rim = P.outline ? P.lw : 0.05 * r;
    ribbon(ctx, r, rim); ctx.fillStyle = P.outline || P.detail; ctx.fill();
    ribbon(ctx, r, 0); ctx.fillStyle = P.fill; ctx.fill();
  }
  // the ribbon along BX/BY: down one side, round the pointed tail, back up the other (half-width 0.24 r tapering
  // to 0.05 r, plus `grow`)
  function ribbon(ctx, r, grow) {
    ctx.beginPath();
    for (let side = 1; side >= -1; side -= 2) {
      for (let j = 0; j <= BRAID_N; j++) {
        const i = side > 0 ? j : BRAID_N - j, a = Math.max(0, i - 1), b = Math.min(BRAID_N, i + 1);
        const dx = BX[b] - BX[a], dy = BY[b] - BY[a], l = Math.hypot(dx, dy) || 1, w = ((0.24 - 0.19 * (i / BRAID_N)) * r + grow) * side;
        const x = BX[i] - dy / l * w, y = BY[i] + dx / l * w;
        if (side > 0 && j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
  }
  RIG.quillback = (ctx, r, P, a, e) => {
    const prog = e.state === 'windup' ? V.ease.outCubic(attackProgress(e)) : 0;
    const spent = e.state === 'strike' || e.state === 'recover';
    const L = r * (spent ? 1.25 : 0.95 - 0.35 * prog);
    const sway = 0.4 + 0.6 * V.clamp(Math.hypot(e.vx || 0, e.vy || 0) / Math.max(1, e.speed || 1), 0, 1);
    braidStrand(ctx, r, P, -1, a.t, sway); braidStrand(ctx, r, P, 1, a.t, sway); braidStrand(ctx, r, P, 0, a.t, sway);
    ctx.strokeStyle = P.outline || P.fill; ctx.lineWidth = 0.28 * r; ctx.lineCap = 'round';
    for (let k = -1; k <= 1; k++) {
      const an = k * (0.55 + 0.15 * prog) + Math.sin(a.t * 3 + k * 2) * 0.06;
      const bx = 0.2 * r, by = k * 0.3 * r;
      const hx = bx + Math.cos(an) * L, hy = by + Math.sin(an) * L;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + Math.cos(an) * L * 0.5 + Math.sin(an) * 0.2 * r, by + Math.sin(an) * L * 0.5, hx, hy); ctx.stroke();
      HX[k + 1] = hx; HY[k + 1] = hy; HA[k + 1] = an;
    }
    ctx.beginPath();
    for (let j = 0; j < 3; j++) {
      const hx = HX[j], hy = HY[j], an = HA[j];
      ellipse(ctx, hx, hy, 0.3 * r, 0.22 * r, an);
      ctx.moveTo(hx + Math.cos(an) * 0.2 * r - Math.sin(an) * 0.16 * r, hy + Math.sin(an) * 0.2 * r + Math.cos(an) * 0.16 * r);
      ctx.lineTo(hx + Math.cos(an) * 0.52 * r, hy + Math.sin(an) * 0.52 * r);
      ctx.lineTo(hx + Math.cos(an) * 0.2 * r + Math.sin(an) * 0.16 * r, hy + Math.sin(an) * 0.2 * r - Math.cos(an) * 0.16 * r);
    }
    paint(ctx, P);
    ctx.fillStyle = P.detail; ctx.beginPath();
    for (let j = 0; j < 3; j++) circle(ctx, HX[j] + Math.cos(HA[j]) * 0.08 * r, HY[j] + Math.sin(HA[j]) * 0.08 * r, 0.08 * r);
    ctx.fill();
  };

  // A powder bomb: a ball with a raised neck, a glint, and a glaring skull emblem. The whole bomb stays
  // upright on screen (only the fuse sways); iron doesn't stretch: as the fuse burns down it cracks and
  // rattles, rigid, on the spot.
  RIG.bomb = (ctx, r, P, a, e) => {
    ctx.rotate(-(a.facing.y + a.lean.y));
    if (a.swell > 0.35) { const k = (a.swell - 0.35) / 0.65; ctx.translate(Math.sin(a.t * 71) * 0.06 * r * k, Math.sin(a.t * 57 + 1.3) * 0.06 * r * k); ctx.rotate(Math.sin(a.t * 43) * 0.08 * k); }
    // the neck (under the ball's rim), then the ball
    ctx.save(); ctx.rotate(BOMB_NECK);
    ctx.beginPath(); ctx.roundRect(-0.27 * r, -1.2 * r, 0.54 * r, 0.44 * r, 0.07 * r); paint(ctx, P);
    ctx.restore();
    ctx.beginPath(); circle(ctx, 0, 0, r); paint(ctx, P);
    ctx.strokeStyle = P.fill === G(1) ? G(0.6) : G(0.5); ctx.lineWidth = 0.1 * r; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 0.76 * r, Math.PI + 0.5, Math.PI + 1.05); ctx.stroke();
    // the skull: cranium and jaw in the detail ink, the sockets, nose and teeth notches cut back to the ball
    const ink = P.detail, hole = P.fill, s = 1.05;
    ctx.save(); ctx.translate(0, 0.04 * r); ctx.scale(s, s);
    ctx.fillStyle = ink; ctx.beginPath();
    circle(ctx, 0, -0.08 * r, 0.5 * r);
    ctx.roundRect(-0.3 * r, 0.14 * r, 0.6 * r, 0.38 * r, 0.12 * r);
    ctx.fill();
    ctx.fillStyle = hole; ctx.beginPath();
    for (let sx = -1; sx <= 1; sx += 2) { // slanted, glaring sockets
      ctx.moveTo(sx * 0.05 * r, 0); ctx.lineTo(sx * 0.38 * r, -0.2 * r);
      ctx.quadraticCurveTo(sx * 0.4 * r, 0.14 * r, sx * 0.21 * r, 0.15 * r);
      ctx.quadraticCurveTo(sx * 0.05 * r, 0.14 * r, sx * 0.05 * r, 0);
    }
    ctx.moveTo(0, 0.17 * r); ctx.lineTo(-0.06 * r, 0.28 * r); ctx.lineTo(0.06 * r, 0.28 * r); ctx.closePath();
    for (let i = -1; i <= 1; i += 2) ctx.rect(i * 0.1 * r - 0.03 * r, 0.38 * r, 0.06 * r, 0.16 * r);
    ctx.fill();
    ctx.restore();
    if (a.swell > 0.15) {
      ctx.strokeStyle = P.detail; ctx.lineWidth = 0.08 * r; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const an = Math.PI + (i - 1) * 0.9, k = a.swell;
        ctx.moveTo(Math.cos(an) * 1.0 * r, Math.sin(an) * 1.0 * r);
        ctx.lineTo(Math.cos(an + 0.2) * (1 - 0.3 * k) * r, Math.sin(an + 0.2) * (1 - 0.3 * k) * r);
        ctx.lineTo(Math.cos(an - 0.1) * (1 - 0.6 * k) * r, Math.sin(an - 0.1) * (1 - 0.6 * k) * r);
      }
      ctx.stroke();
    }
  };

  // A Bomb on its own at (x, y), upright, turned by rot: in a Bombardier's hands, and in the air (scene.js drawThrown).
  // rim: a dark line round it, so a light one reads on a light body. burn: how far its short fuse has burned down
  // (0..1; left out: no fuse), its spark lit from the start of the burn; t: seconds, for the flicker.
  const BOMB_POSE = { facing: { y: 0 }, lean: { y: 0 }, swell: 0, t: 0 };
  function bomb(ctx, x, y, r, P, rot, rim, burn, t) {
    const fuse = burn !== undefined, col = P.outline || P.fill, k = fuse ? 1 - 0.55 * burn : 0, x0 = 0.44 * r, y0 = -1.12 * r, x1 = x0 + 0.62 * r * k, y1 = y0 - 0.42 * r * k;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rot);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (fuse) {
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 + 0.1 * r, y1, x1, y1);
      if (rim) { ctx.strokeStyle = P.detail; ctx.lineWidth = 0.46 * r; ctx.stroke(); }
      ctx.strokeStyle = col; ctx.lineWidth = 0.2 * r; ctx.stroke();
    }
    if (rim) { ctx.fillStyle = P.detail; ctx.beginPath(); circle(ctx, 0, 0, 1.26 * r); ctx.fill(); }
    RIG.bomb(ctx, r, P, BOMB_POSE, null);
    if (burn > 0) {
      ctx.strokeStyle = col; ctx.lineWidth = 0.11 * r; ctx.lineCap = 'round'; ctx.beginPath();
      for (let i = 0; i < 6; i++) { const an = t * 9 + i / 6 * TAU, c = Math.cos(an), s = Math.sin(an), l = r * (0.42 + 0.22 * Math.abs(Math.sin(t * 37 + i * 2.1))); ctx.moveTo(x1 + c * 0.16 * r, y1 + s * 0.16 * r); ctx.lineTo(x1 + c * l, y1 + s * l); }
      ctx.stroke();
    }
    ctx.restore();
  }

  // A Bombardier: a hooded figure, a powder keg strapped across its back, hugging a Bomb nearly its own size. It heaves
  // the Bomb over its head and hurls it, then reaches back to the keg for the next while its cooldown runs: empty hands
  // can't throw. (tools/bombardier-preview.html: the keg of B, the bomb of C)
  // The current path as one part over another: a light body gets a dark line round each part, a dark one its light outline.
  function part(ctx, P, r) {
    const lined = P.outline && P.outline !== P.fill;
    if (!lined) { ctx.strokeStyle = P.detail; ctx.lineWidth = 0.2 * r; ctx.stroke(); }
    ctx.fillStyle = P.fill; ctx.fill();
    if (lined) { ctx.strokeStyle = P.outline; ctx.lineWidth = P.lw; ctx.stroke(); }
  }
  const LOAD = { x: 0, y: 0, bomb: 1, p: 0 }; // its hands (±y) and its Bomb's size (0: none), ×r (one object, reused: it runs every frame)
  function bombardierLoad(e) {
    const grip = 0.74, idle = 1.16, L = LOAD;
    L.p = 0; L.x = idle; L.y = grip; L.bomb = 1;
    if (e.state === 'windup') { const p = L.p = V.ease.outCubic(attackProgress(e)); L.x = idle * (1 - p); L.bomb = 1 + 0.25 * p; L.y = grip * L.bomb; return L; }
    if (e.state === 'strike' || e.state === 'recover') { L.x = 1.2; L.y = 0.45; L.bomb = 0; return L; }
    const cd = e.cd > 0 && e.atk ? Math.min(1, e.cd / e.atk.cd) : 0, got = Math.min(1, (1 - cd) * 1.6); // its next Bomb, 0..1: at half way it lifts one out of the keg
    if (got < 1) {
      const k = Math.sin(got * Math.PI), kk = k * k;
      L.x = (1.2 + (idle - 1.2) * got) * (1 - kk) - 0.8 * kk; L.y = (0.45 + (grip - 0.45) * got) * (1 - k) + 0.95 * k;
      L.bomb = got > 0.5 ? 0.1 + 0.9 * got : 0;
    }
    return L;
  }
  RIG.bombardier = (ctx, r, P, a, e) => {
    const L = bombardierLoad(e), lined = P.outline && P.outline !== P.fill, black = P.fill === G(0);
    // the keg, lagging behind a turn and rocking as it walks: its hoops, and a seam between two staves
    ctx.save();
    ctx.rotate(V.clamp(-a.lean.y * 0.9, -0.3, 0.3) + Math.sin((e.dist || 0) / (r * 1.4)) * 0.05); ctx.translate(-1.05 * r, 0);
    ctx.beginPath(); ctx.moveTo(-0.42 * r, -1.1 * r); ctx.quadraticCurveTo(-0.86 * r, 0, -0.42 * r, 1.1 * r); ctx.lineTo(0.42 * r, 1.1 * r); ctx.quadraticCurveTo(0.86 * r, 0, 0.42 * r, -1.1 * r); ctx.closePath(); part(ctx, P, r);
    ctx.strokeStyle = P.detail; ctx.lineCap = 'butt'; ctx.lineWidth = 0.13 * r;
    ctx.beginPath(); ctx.moveTo(-0.54 * r, -0.66 * r); ctx.lineTo(0.54 * r, -0.66 * r); ctx.moveTo(-0.54 * r, 0.66 * r); ctx.lineTo(0.54 * r, 0.66 * r); ctx.stroke();
    ctx.lineWidth = 0.06 * r; ctx.beginPath(); ctx.moveTo(-0.16 * r, -1.02 * r); ctx.quadraticCurveTo(-0.32 * r, 0, -0.16 * r, 1.02 * r); ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ellipse(ctx, -0.18 * r, 0, 0.46 * r, 0.84 * r, 0); part(ctx, P, r); // its shoulders
    // the hood, its peak over the keg; dark under it whatever its colours, with two slanted eyes
    const h = 0.86 * r;
    ctx.save(); ctx.translate((-0.2 - 0.12 * L.p) * r, 0);
    ctx.beginPath(); ctx.moveTo(0.82 * h, 0);
    ctx.bezierCurveTo(0.82 * h, -0.5 * h, 0.4 * h, -0.72 * h, 0, -0.6 * h); ctx.quadraticCurveTo(-0.5 * h, -0.42 * h, -1.0 * h, 0);
    ctx.quadraticCurveTo(-0.5 * h, 0.42 * h, 0, 0.6 * h); ctx.bezierCurveTo(0.4 * h, 0.72 * h, 0.82 * h, 0.5 * h, 0.82 * h, 0); ctx.closePath(); part(ctx, P, r);
    ctx.beginPath(); ctx.moveTo(0.7 * h, 0);
    ctx.quadraticCurveTo(0.66 * h, -0.46 * h, 0.22 * h, -0.44 * h); ctx.quadraticCurveTo(0.02 * h, -0.2 * h, 0.02 * h, 0);
    ctx.quadraticCurveTo(0.02 * h, 0.2 * h, 0.22 * h, 0.44 * h); ctx.quadraticCurveTo(0.66 * h, 0.46 * h, 0.7 * h, 0); ctx.closePath();
    if (black) { ctx.strokeStyle = P.detail; ctx.lineWidth = P.lw * 0.7; ctx.stroke(); } else { ctx.fillStyle = P.detail; ctx.fill(); }
    ctx.fillStyle = black ? P.detail : P.fill; ctx.beginPath(); ellipse(ctx, 0.42 * h, -0.2 * h, 0.155 * h, 0.085 * h, 1.1); ellipse(ctx, 0.42 * h, 0.2 * h, 0.155 * h, 0.085 * h, -1.1); ctx.fill();
    ctx.restore();
    // its arms, the elbows out; the Bomb; its hands on the Bomb
    ctx.lineCap = 'round'; ctx.beginPath();
    for (let s = -1; s <= 1; s += 2) { ctx.moveTo(-0.1 * r, s * 0.76 * r); ctx.quadraticCurveTo((L.x - 0.1) / 2 * r, s * (Math.max(0.76, L.y) + 0.22) * r, L.x * r, s * L.y * r); }
    ctx.strokeStyle = lined ? P.outline : P.detail; ctx.lineWidth = 0.24 * r + (lined ? 2 * P.lw : 0.2 * r); ctx.stroke();
    ctx.strokeStyle = P.fill; ctx.lineWidth = 0.24 * r; ctx.stroke();
    if (L.bomb) { // iron doesn't stretch: draw()'s squash is undone round it
      const s = a.stretch.y;
      ctx.save(); ctx.translate(L.x * r, 0);
      ctx.rotate(a.axis - a.facing.y - a.lean.y); ctx.scale(1 / s, Math.max(0.6, s)); ctx.rotate(-a.axis);
      bomb(ctx, 0, 0, 0.74 * L.bomb * r, P, 0, !lined, L.p, a.t);
      ctx.restore();
    }
    ctx.beginPath(); ellipse(ctx, L.x * r, -L.y * r, 0.26 * r, 0.22 * r, 0); ellipse(ctx, L.x * r, L.y * r, 0.26 * r, 0.22 * r, 0); part(ctx, P, r);
  };

  // An executioner: broad, hooded in black, iron-studded fists
  RIG.brute = (ctx, r, P, a, e) => {
    const p = attackProgress(e);
    let fx = 0.55 * r, sw = 0;
    if (e.state === 'windup') { fx = 0.55 * r - 0.55 * r * V.ease.outCubic(p); sw = -0.5 * p; }
    else if (e.state === 'strike') { fx = 1.2 * r; sw = 0.6; }
    ctx.beginPath();
    ctx.roundRect(-0.9 * r, -0.9 * r, 1.75 * r, 1.8 * r, 0.42 * r);
    paint(ctx, P);
    ctx.beginPath();
    for (const sy of [-1, 1]) {
      const cx = fx + sy * Math.sin(sw) * 0.3 * r, cy = sy * 1.1 * r;
      circle(ctx, cx, cy, 0.46 * r);
      for (let k = -1; k <= 1; k++) { const an = k * 0.7; ctx.moveTo(cx + Math.cos(an - 0.25) * 0.4 * r, cy + Math.sin(an - 0.25) * 0.4 * r); ctx.lineTo(cx + Math.cos(an) * 0.72 * r, cy + Math.sin(an) * 0.72 * r); ctx.lineTo(cx + Math.cos(an + 0.25) * 0.4 * r, cy + Math.sin(an + 0.25) * 0.4 * r); }
    }
    paint(ctx, P);
    ctx.fillStyle = P.detail;
    ctx.beginPath();
    ctx.moveTo(0.72 * r, 0);
    ctx.quadraticCurveTo(0.6 * r, -0.62 * r, -0.05 * r, -0.5 * r);
    ctx.lineTo(-0.7 * r, 0);
    ctx.lineTo(-0.05 * r, 0.5 * r);
    ctx.quadraticCurveTo(0.6 * r, 0.62 * r, 0.72 * r, 0);
    ctx.fill();
    ctx.fillStyle = P.outline || P.fill;
    ctx.beginPath(); ellipse(ctx, 0.4 * r, -0.2 * r, 0.12 * r, 0.07 * r, 0.4); ellipse(ctx, 0.4 * r, 0.2 * r, 0.12 * r, 0.07 * r, -0.4); ctx.fill();
  };

  // A revenant knight: a helm's brow cut into its plate, spiked pauldrons, a winged spearhead
  RIG.lancer = (ctx, r, P, a, e) => {
    ctx.strokeStyle = P.outline || P.fill; ctx.lineCap = 'round';
    ctx.lineWidth = 0.24 * r;
    ctx.beginPath(); ctx.moveTo(-0.6 * r, 0); ctx.lineTo(2.35 * r, 0); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(3.0 * r, 0); ctx.lineTo(2.25 * r, -0.26 * r); ctx.lineTo(2.25 * r, 0.26 * r); ctx.closePath();
    ctx.moveTo(2.3 * r, -0.1 * r); ctx.lineTo(2.05 * r, -0.5 * r); ctx.lineTo(1.98 * r, -0.08 * r);
    ctx.moveTo(2.3 * r, 0.1 * r); ctx.lineTo(2.05 * r, 0.5 * r); ctx.lineTo(1.98 * r, 0.08 * r);
    paint(ctx, P);
    ctx.beginPath(); ctx.moveTo(1.05 * r, 0); ctx.lineTo(0, -0.95 * r); ctx.lineTo(-0.95 * r, 0); ctx.lineTo(0, 0.95 * r); ctx.closePath();
    ctx.moveTo(0.15 * r, -0.8 * r); ctx.lineTo(-0.1 * r, -1.3 * r); ctx.lineTo(-0.35 * r, -0.6 * r);
    ctx.moveTo(0.15 * r, 0.8 * r); ctx.lineTo(-0.1 * r, 1.3 * r); ctx.lineTo(-0.35 * r, 0.6 * r);
    paint(ctx, P);
    ctx.fillStyle = P.detail; ctx.beginPath();
    ctx.moveTo(0.62 * r, 0); ctx.lineTo(0.0, -0.5 * r); ctx.lineTo(0.0, -0.28 * r); ctx.lineTo(0.34 * r, 0); ctx.lineTo(0.0, 0.28 * r); ctx.lineTo(0.0, 0.5 * r); ctx.closePath();
    ctx.fill();
  };
  RIG.twin = (ctx, r, P, a, e) => {
    RIG.lancer(ctx, r, P, a, e);
    ctx.beginPath(); ctx.moveTo(-0.2 * r, -0.6 * r); ctx.lineTo(-0.9 * r, -1.3 * r); ctx.lineTo(-0.5 * r, -0.4 * r);
    ctx.moveTo(-0.2 * r, 0.6 * r); ctx.lineTo(-0.9 * r, 1.3 * r); ctx.lineTo(-0.5 * r, 0.4 * r); paint(ctx, P);
  };

  // ---------------------------------------------------------------- the twins: standing figures
  // Both are drawn upright on screen (like the bomb) and mirrored to face left or right: a reaper reads
  // as a reaper side-on, not from above. Local space here: +x is the way it faces, +y is down the screen.
  function upright(ctx, a) {
    ctx.rotate(-(a.facing.y + a.lean.y));
    ctx.scale(a.sx === undefined ? 1 : a.sx, 1);
  }
  // the current path as a thick limb or haft with an inked edge: the ink stroke under, the body stroke over
  function limb(ctx, P, w, ink) {
    ctx.strokeStyle = ink; ctx.lineWidth = w * 1.6; ctx.stroke();
    ctx.strokeStyle = P.fill; ctx.lineWidth = w; ctx.stroke();
  }
  // a robe's sleeve from the shoulder (sx, sy) to the cuff at (cx, cy): its upper edge follows the arm,
  // its cloth sags below it and hangs from the cuff, which is dark inside
  function sleeve(ctx, P, ink, lw, sx, sy, cx, cy, w, drop) {
    const mx = (sx + cx) / 2, my = (sy + cy) / 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy - w);
    ctx.quadraticCurveTo(mx, my - w * 1.1, cx, cy - w * 0.5);
    ctx.lineTo(cx - w * 0.25, cy + w + drop);
    ctx.quadraticCurveTo(mx, my + w + drop * 1.3, sx - w * 0.3, sy + w);
    ctx.closePath();
    ctx.fillStyle = P.fill; ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke();
    ctx.lineWidth = lw * 1.8; ctx.beginPath(); ctx.moveTo(cx - w * 0.05, cy - w * 0.3); ctx.lineTo(cx - w * 0.22, cy + w * 0.6 + drop * 0.8); ctx.stroke();
  }
  // bony fingers from (hx, hy) along `an`, curling at the tips: the ink under, the bone over
  function claws(ctx, P, ink, r, hx, hy, an, spread, L, curl) {
    ctx.beginPath();
    for (let f = -1.5; f <= 1.5; f += 1) {
      const a0 = an + f * spread, mx = hx + Math.cos(a0) * L * 0.6, my = hy + Math.sin(a0) * L * 0.6;
      ctx.moveTo(hx, hy); ctx.quadraticCurveTo(mx, my, mx + Math.cos(a0 + curl) * L * 0.45, my + Math.sin(a0 + curl) * L * 0.45);
    }
    ctx.strokeStyle = ink; ctx.lineWidth = 0.11 * r; ctx.stroke();
    ctx.strokeStyle = P.fill; ctx.lineWidth = 0.055 * r; ctx.stroke();
  }
  // the reaper's poses: [hand x, hand y, haft angle] (×r; angle of the haft's top end, 0 = facing, -π/2 = up)
  const REAP_IDLE = [0.52, -0.28, -Math.PI / 2 + 0.22];
  const REAP_RAISED = [0.1, -0.98, -Math.PI / 2 - 0.85];
  const REAP_SWUNG = [0.8, -0.12, -Math.PI / 2 + 2.1];
  function lerpPose(A, B, k) { return [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k]; }

  // The Waking: a reaper. A drooping hood with a skull glaring out of its dark, a robe open down the front
  // over nothing, its hem torn into tatters that stream behind it as it floats, and a scythe in a bony
  // hand: reared back over its head through the wind-up, swept down through the blow, and (reaping)
  // whirled all the way round.
  // its entrance (scene.js, boss entrances; render/intro-twins.js) sets a.cine: sp (its drift, 0..1, for the lean
  // and the hem), rear (0..1: its scythe reared back, not an attack), hood (0..1: the hood's dark pulled low over
  // the skull). With a.cine set the rig leaves cine.skull: where the skull is, in world space (for a glint).
  const REAP_CINE = [0, 0, 0];
  RIG.waking = (ctx, r, P, a, e) => {
    upright(ctx, a);
    const ink = P.detail, bone = P.outline || P.fill, t = a.t, cine = a.cine;
    const hole = ink === G(1) ? G(0) : ink; // a face's dark stays dark, even in inverted colours
    const sp = cine && cine.sp !== undefined ? cine.sp : Math.min(1, Math.hypot(e.vx, e.vy) / Math.max(1, e.speed));
    // the pose: idle, reared, swung, and back
    let pose = REAP_IDLE, tilt = 0.06 * sp;
    if (e.atk && e.state === 'windup') { const k = V.ease.outCubic(attackProgress(e)); pose = lerpPose(REAP_IDLE, REAP_RAISED, k); tilt = -0.12 * k; }
    else if (e.atk && e.state === 'strike') { pose = REAP_SWUNG; tilt = 0.16; }
    else if (e.atk && e.state === 'recover') { const k = V.ease.outCubic(V.clamp(e.st / Math.max(0.01, e.atk.recover), 0, 1)); pose = lerpPose(REAP_SWUNG, REAP_IDLE, k); tilt = 0.16 * (1 - k); }
    else if (cine && cine.rear > 0) {
      const k = V.ease.outCubic(Math.min(1, cine.rear));
      for (let i = 0; i < 3; i++) REAP_CINE[i] = REAP_IDLE[i] + (REAP_RAISED[i] - REAP_IDLE[i]) * k;
      pose = REAP_CINE; tilt = -0.12 * k;
    }
    const whirl = e.state === 'strike' && e.atk && e.atk.kind === 'arc' && e.atk.half > 3 ? Math.cos(t * 30) : 1;
    if (whirl !== 1) ctx.scale(whirl, 1); // the reap: it whirls
    // it floats: a slow hover, and it leans into its blows from the hem
    const hov = Math.sin(t * 2.4) * 0.06 * r - 0.1 * r;
    ctx.translate(0, hov);
    ctx.translate(0, 1.1 * r); ctx.rotate(tilt); ctx.translate(0, -1.1 * r);
    if (cine) {
      // the skull's centre (0.38r, -1.03r) through the transform above and draw()'s (a uniform scale and the mirror)
      const lx = 0.38 * r, y0 = -1.03 * r - 1.1 * r, cs = Math.cos(tilt), sn = Math.sin(tilt), k = a.pop.y * (P.scale || 1);
      const qx = lx * cs - y0 * sn, qy = lx * sn + y0 * cs + 1.1 * r + hov, mx = (a.sx === undefined ? 1 : a.sx) * whirl;
      const S = cine.skull || (cine.skull = [0, 0]);
      S[0] = a.x + a.rx.y + Math.cos(a.axis) * a.off.y + qx * mx * k;
      S[1] = a.y + (a.bob || 0) + a.ry.y + Math.sin(a.axis) * a.off.y + qy * k;
    }

    // the robe: a hood drooping forward to a peak at the back, narrow shoulders, flaring to the torn hem
    const back = -1.0 - 0.25 * sp;
    ctx.beginPath();
    ctx.moveTo(0.56 * r, -0.86 * r);
    ctx.quadraticCurveTo(0.62 * r, -1.4 * r, 0.18 * r, -1.68 * r);
    ctx.quadraticCurveTo(-0.1 * r, -1.86 * r, -0.54 * r, -1.76 * r);
    ctx.quadraticCurveTo(-0.44 * r, -1.46 * r, -0.5 * r, -1.15 * r);
    ctx.quadraticCurveTo(-0.62 * r, -0.95 * r, -0.58 * r, -0.7 * r);
    ctx.quadraticCurveTo(-0.76 * r, 0.2 * r, back * r, 1.12 * r);
    const n = 8;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const x = (back + (0.72 - back) * u) * r - sp * 0.12 * (1 - u) * r;
      const y = (i % 2 ? 1.38 - 0.12 * (i % 4 === 1) : 1.08) * r + Math.sin(t * 5 + i * 1.3) * 0.05 * (1 + sp) * r;
      ctx.lineTo(x, y);
    }
    ctx.quadraticCurveTo(0.66 * r, 0.3 * r, 0.4 * r, -0.45 * r);
    ctx.lineTo(0.42 * r, -0.76 * r);
    ctx.closePath();
    paint(ctx, P);
    // open down the front: only dark inside
    ctx.fillStyle = ink; ctx.beginPath();
    ctx.moveTo(0.36 * r, -0.62 * r);
    ctx.quadraticCurveTo(0.2 * r, 0.3 * r, 0.16 * r, 1.12 * r);
    ctx.lineTo(0.36 * r, 1.0 * r); ctx.lineTo(0.52 * r, 1.14 * r);
    ctx.quadraticCurveTo(0.56 * r, 0.3 * r, 0.36 * r, -0.62 * r);
    ctx.fill();
    // a fold down the back, and the cord across the chest
    ctx.strokeStyle = ink; ctx.lineWidth = 0.06 * r; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-0.3 * r, -0.3 * r); ctx.quadraticCurveTo(-0.42 * r, 0.5 * r, (-0.55 - 0.1 * sp) * r, 1.2 * r);
    ctx.moveTo(-0.52 * r, -0.55 * r); ctx.lineTo(0.42 * r, -0.2 * r);
    ctx.stroke();
    // the hood's dark, and the skull in it, the brim's shadow across its brow; slanted sockets, bared teeth
    ctx.fillStyle = hole; ctx.beginPath(); ellipse(ctx, 0.32 * r, -1.1 * r, 0.25 * r, 0.33 * r, 0.2); ctx.fill();
    ctx.fillStyle = bone; ctx.beginPath(); ellipse(ctx, 0.38 * r, -1.03 * r, 0.15 * r, 0.18 * r, 0.1); ctx.fill();
    ctx.fillStyle = hole; ctx.beginPath();
    ctx.moveTo(0.1 * r, -1.22 * r); ctx.quadraticCurveTo(0.34 * r, -1.5 * r, 0.58 * r, -1.16 * r); ctx.quadraticCurveTo(0.36 * r, -1.1 * r, 0.1 * r, -1.22 * r);
    ctx.moveTo(0.25 * r, -1.1 * r); ctx.lineTo(0.35 * r, -1.06 * r); ctx.lineTo(0.28 * r, -1.0 * r); ctx.closePath();
    ctx.moveTo(0.42 * r, -1.06 * r); ctx.lineTo(0.51 * r, -1.1 * r); ctx.lineTo(0.49 * r, -1.0 * r); ctx.closePath();
    ctx.moveTo(0.43 * r, -0.98 * r); ctx.lineTo(0.4 * r, -0.94 * r); ctx.lineTo(0.46 * r, -0.94 * r); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = hole; ctx.lineWidth = 0.025 * r; ctx.beginPath();
    for (let i = 0; i < 4; i++) { const x = (0.31 + i * 0.045) * r; ctx.moveTo(x, -0.91 * r); ctx.lineTo(x, -0.86 * r); }
    ctx.stroke();
    if (cine && cine.hood > 0.01) {
      // the hood pulled low: its dark over the skull
      const ga = ctx.globalAlpha;
      ctx.globalAlpha = ga * Math.min(1, cine.hood);
      ctx.fillStyle = hole; ctx.beginPath(); ellipse(ctx, 0.34 * r, -1.06 * r, 0.22 * r, 0.27 * r, 0.15); ctx.fill();
      ctx.globalAlpha = ga;
    }

    // the scythe: the haft through the hand, the blade off its top, curving forward and down
    const hx = pose[0] * r, hy = pose[1] * r, th = pose[2];
    const ux = Math.cos(th), uy = Math.sin(th), nx = -uy, ny = ux, L = 3.0 * r;
    const bx = hx - ux * L * 0.42, by = hy - uy * L * 0.42, tx = hx + ux * L * 0.58, ty = hy + uy * L * 0.58;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); limb(ctx, P, 0.1 * r, ink);
    ctx.beginPath();
    ctx.moveTo(tx + ux * 0.1 * r, ty + uy * 0.1 * r);
    ctx.quadraticCurveTo(tx + nx * 1.1 * r + ux * 0.45 * r, ty + ny * 1.1 * r + uy * 0.45 * r, tx + nx * 1.75 * r - ux * 0.65 * r, ty + ny * 1.75 * r - uy * 0.65 * r);
    ctx.quadraticCurveTo(tx + nx * 0.9 * r + ux * 0.02 * r, ty + ny * 0.9 * r + uy * 0.02 * r, tx - ux * 0.14 * r, ty - uy * 0.14 * r);
    ctx.closePath();
    ctx.fillStyle = bone; ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 0.05 * r; ctx.stroke();
    // the sleeve from the shoulder, and the bony hand closed on the haft
    const shx = -0.08 * r, shy = -0.66 * r, cx = hx + (shx - hx) * 0.2, cy = hy + (shy - hy) * 0.2;
    sleeve(ctx, P, ink, 0.05 * r, shx, shy, cx, cy, 0.13 * r, 0.22 * r);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(hx, hy); limb(ctx, P, 0.08 * r, ink);
    ctx.beginPath(); circle(ctx, hx, hy, 0.1 * r);
    ctx.fillStyle = bone; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 0.045 * r; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx - nx * 0.1 * r, hy - ny * 0.1 * r); ctx.lineTo(hx + nx * 0.1 * r, hy + ny * 0.1 * r); ctx.stroke();
  };

  // The Still: the Waking's twin, a tall veiled mourner. While it is stone (hatched) its hands cover its
  // face; while it moves they come down and reach for you (toward you, even up or down the screen), long
  // fingers curling, and under the veil there is a pale weeping mask, its mouth open. No scythe: its
  // hands are enough.
  // Its entrance (render/intro-twins.js) sets a.cine: stone (0..1, apart from e.frozen: how far her hands are up
  // over her face, 1 = the stone pose; between, they are lowering and the mask fades in), reach (0..1, apart from
  // e.grabT) and facing (which way the hands go, apart from e.facing).
  const STILL_FACE_FAR = [0.12, -0.9, 0.22, -1.24], STILL_FACE_NEAR = [-0.02, -0.78, 0.38, -1.2];
  RIG.still = (ctx, r, P, a, e) => {
    upright(ctx, a);
    const cine = a.cine, cv = cine && cine.stone !== undefined ? V.clamp(cine.stone, 0, 1) : e.frozen ? 1 : 0;
    const ink = P.detail, bone = P.outline || P.fill, stone = cv >= 1;
    const hole = ink === G(1) ? G(0) : ink;
    const reach = cine && cine.reach !== undefined ? cine.reach : e.grabT > 0 ? Math.min(1, e.grabT / 0.55) : 0;
    // which way the hands go, in this mirrored space: toward you, tipped up or down the screen
    const fa = cine && cine.facing !== undefined ? cine.facing : e.facing;
    const fy = Math.sin(fa), fx = Math.abs(Math.cos(fa));
    const aim = V.clamp(Math.atan2(fy, fx), -1.0, 1.0);
    ctx.translate(0, -0.12 * r);
    const arm = (sx, sy, ext, lift, F) => {
      const L = (1.1 + 0.8 * ext) * r, an = aim + lift;
      let ex = sx + Math.cos(an) * L * 0.48, ey = sy + Math.sin(an) * L * 0.48 + 0.1 * r;
      let hx = sx + Math.cos(an) * L, hy = sy + Math.sin(an) * L;
      let ca = Math.atan2(hy - ey, hx - ex), spread = 0.14 + 0.2 * reach, cl = (0.5 + 0.12 * reach) * r, curl = 0.5 - 0.4 * reach;
      if (cv > 0) {
        // part way between reaching and the stone pose (her hands over her face)
        sx += (F[0] * r - sx) * cv; sy += (F[1] * r - sy) * cv;
        ex += (0.5 * r - ex) * cv; ey += (-0.72 * r - ey) * cv;
        hx += (F[2] * r - hx) * cv; hy += (F[3] * r - hy) * cv;
        ca += V.angDiff(ca, -Math.PI / 2 - 0.15) * cv; spread += (0.12 - spread) * cv; cl += (0.42 * r - cl) * cv; curl += (-0.25 - curl) * cv;
      }
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); limb(ctx, P, 0.15 * r, ink);
      claws(ctx, P, ink, r, hx, hy, ca, spread, cl, curl);
    };
    if (!stone && cv < 0.5) arm(0.08 * r, -0.92 * r, reach * 0.9, -0.14, STILL_FACE_FAR); // the far arm, behind the veil

    // the veil: a tall hood over a hunched head, falling straight to a heavy hem (stone does not flutter)
    ctx.beginPath();
    ctx.moveTo(0.46 * r, -0.95 * r);
    ctx.quadraticCurveTo(0.64 * r, -1.42 * r, 0.26 * r, -1.86 * r);
    ctx.quadraticCurveTo(-0.04 * r, -2.06 * r, -0.32 * r, -1.82 * r);
    ctx.quadraticCurveTo(-0.5 * r, -1.5 * r, -0.44 * r, -1.0 * r);
    ctx.quadraticCurveTo(-0.7 * r, 0.2 * r, -0.86 * r, 1.25 * r);
    ctx.lineTo(-0.56 * r, 1.18 * r); ctx.lineTo(-0.26 * r, 1.3 * r); ctx.lineTo(0.08 * r, 1.2 * r); ctx.lineTo(0.4 * r, 1.3 * r); ctx.lineTo(0.7 * r, 1.22 * r);
    ctx.quadraticCurveTo(0.56 * r, 0.1 * r, 0.46 * r, -0.95 * r);
    ctx.closePath();
    paint(ctx, P);
    // long folds of the veil, and where it falls over the shoulders
    ctx.strokeStyle = ink; ctx.lineWidth = 0.05 * r; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-0.28 * r, -0.7 * r); ctx.quadraticCurveTo(-0.42 * r, 0.3 * r, -0.52 * r, 1.2 * r);
    ctx.moveTo(0.06 * r, -0.55 * r); ctx.quadraticCurveTo(0.0, 0.4 * r, 0.04 * r, 1.22 * r);
    ctx.moveTo(0.34 * r, -0.5 * r); ctx.quadraticCurveTo(0.4 * r, 0.4 * r, 0.52 * r, 1.24 * r);
    ctx.moveTo(-0.44 * r, -1.0 * r); ctx.quadraticCurveTo(0.0, -0.78 * r, 0.46 * r, -0.95 * r);
    ctx.stroke();
    // the face under the veil: dark; while it moves, a pale mask weeping dark from long eyes, mouth open
    ctx.fillStyle = hole; ctx.beginPath(); ellipse(ctx, 0.28 * r, -1.36 * r, 0.23 * r, 0.31 * r, 0.12); ctx.fill();
    if (!stone) {
      const ga = ctx.globalAlpha;
      if (cv > 0) ctx.globalAlpha = ga * (1 - cv); // (the mask fading in as her hands come down)
      ctx.fillStyle = bone; ctx.beginPath(); ellipse(ctx, 0.33 * r, -1.33 * r, 0.14 * r, 0.23 * r, 0.06); ctx.fill();
      ctx.fillStyle = hole; ctx.beginPath();
      ellipse(ctx, 0.28 * r, -1.41 * r, 0.03 * r, 0.075 * r, 0); ellipse(ctx, 0.4 * r, -1.4 * r, 0.026 * r, 0.07 * r, 0);
      ellipse(ctx, 0.35 * r, -1.2 * r, 0.035 * r, 0.06 * r, 0);
      ctx.fill();
      ctx.strokeStyle = hole; ctx.lineWidth = 0.025 * r; ctx.beginPath();
      ctx.moveTo(0.28 * r, -1.35 * r); ctx.quadraticCurveTo(0.27 * r, -1.25 * r, 0.29 * r, -1.14 * r);
      ctx.moveTo(0.4 * r, -1.34 * r); ctx.quadraticCurveTo(0.41 * r, -1.26 * r, 0.4 * r, -1.17 * r);
      ctx.stroke();
      ctx.fillStyle = bone; ctx.beginPath(); circle(ctx, 0.28 * r, -1.42 * r, 0.014 * r); circle(ctx, 0.4 * r, -1.41 * r, 0.012 * r); ctx.fill();
      if (cv > 0) ctx.globalAlpha = ga;
      if (cv >= 0.5) arm(0.08 * r, -0.92 * r, reach * 0.9, -0.14, STILL_FACE_FAR); // (the far arm still up at her face: over the veil)
      arm(0.02 * r, -0.78 * r, reach, 0.1, STILL_FACE_NEAR); // the near arm
    } else {
      // both hands pressed over the face, the long fingers up over the brow
      for (let i = 0; i < 2; i++) {
        const F = i ? STILL_FACE_NEAR : STILL_FACE_FAR; // (no arrays made per frame: she is stone most of the time)
        ctx.beginPath(); ctx.moveTo(F[0] * r, F[1] * r); ctx.lineTo(0.5 * r, -0.72 * r); ctx.lineTo(F[2] * r, F[3] * r); limb(ctx, P, 0.15 * r, ink);
        claws(ctx, P, ink, r, F[2] * r, F[3] * r, -Math.PI / 2 - 0.15, 0.12, 0.42 * r, -0.25);
      }
    }
  };

  // A weeping shroud: a torn hem, hollow eyes that run, a mouth open in a scream
  RIG.phantom = (ctx, r, P, a, e) => {
    ctx.beginPath();
    ctx.arc(0.25 * r, 0, r, -Math.PI / 2, Math.PI / 2);
    const n = 5;
    for (let i = 0; i <= n; i++) {
      const yy = r - (2 * r * i) / n;
      const xx = (i % 2 ? -0.75 : -1.25) * r + Math.sin(a.t * 6 + i * 1.7) * 0.22 * r;
      ctx.lineTo(xx, yy);
    }
    ctx.closePath();
    paint(ctx, P);
    ctx.fillStyle = P.detail;
    ctx.beginPath();
    for (const sy of [-1, 1]) {
      ellipse(ctx, 0.62 * r, sy * 0.36 * r, 0.15 * r, 0.22 * r, 0);
      ctx.moveTo(0.6 * r, sy * 0.24 * r); ctx.lineTo(-0.05 * r, sy * 0.4 * r + Math.sin(a.t * 5 + sy) * 0.05 * r); ctx.lineTo(0.6 * r, sy * 0.48 * r); ctx.closePath();
    }
    ellipse(ctx, 0.95 * r, 0, 0.12 * r, 0.2 * r, 0);
    ctx.fill();
  };

  // A lamprey: a round maw set with a ring of hooked fangs
  RIG.leech = (ctx, r, P, a, e) => {
    ctx.beginPath(); circle(ctx, 0, 0, r); paint(ctx, P);
    ctx.fillStyle = P.detail; ctx.beginPath(); circle(ctx, 0.42 * r, 0, 0.48 * r); ctx.fill();
    ctx.fillStyle = P.outline || P.fill; ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const an = (i / 7) * TAU + a.spin * 0.5, R = 0.5 * r;
      ctx.moveTo(0.42 * r + Math.cos(an - 0.24) * R * 0.86, Math.sin(an - 0.24) * R * 0.86);
      ctx.lineTo(0.42 * r + Math.cos(an) * R * 0.42, Math.sin(an) * R * 0.42);
      ctx.lineTo(0.42 * r + Math.cos(an + 0.24) * R * 0.86, Math.sin(an + 0.24) * R * 0.86);
    }
    ctx.fill();
  };

  RIG.warden = (ctx, r, P, a, e) => {
    ctx.beginPath(); circle(ctx, 0, 0, r); paint(ctx, P);
    ctx.fillStyle = P.detail; ctx.beginPath(); ctx.rect(0.2 * r, -0.5 * r, 0.18 * r, r); ctx.fill();
    ctx.strokeStyle = P.outline || P.fill; ctx.lineWidth = 0.42 * r; ctx.lineCap = 'butt';
    const sh = e.def.shield || 1;
    if (e.shieldHp <= 0) {
      // shattered: a faint arc grows back over the window before it is whole again
      const k = 1 - Math.max(0, e.shieldT || 0) / (e.shieldDur || 1);
      if (sh * k * 1.38 * r > 1.5) { // (never a zero-length arc: Firefox draws those off the GPU)
        ctx.globalAlpha *= 0.4; ctx.lineWidth = 0.14 * r;
        ctx.beginPath(); ctx.arc(0, 0, 1.38 * r, -sh * k, sh * k); ctx.stroke();
        ctx.globalAlpha /= 0.4;
      }
    } else {
      // whole, or cracked: one gap for every block it has taken
      const cracks = e.shieldMax ? e.shieldMax - e.shieldHp : 0, gap = 0.16, seg = (2 * sh - gap * cracks) / (cracks + 1);
      ctx.beginPath();
      for (let i = 0, a0 = -sh; i <= cracks; i++, a0 += seg + gap) { ctx.moveTo(Math.cos(a0) * 1.38 * r, Math.sin(a0) * 1.38 * r); ctx.arc(0, 0, 1.38 * r, a0, a0 + seg); }
      ctx.stroke();
    }
  };

  // A shepherd in a fleece: a ragged sheepskin mantle over its shoulders, a deep hood; it raises the crook to call
  RIG.caller = (ctx, r, P, a, e) => {
    const p = e.state === 'windup' ? V.ease.outCubic(attackProgress(e)) : 0;
    ctx.beginPath();
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const an = (i / n) * TAU, pa = ((i - 0.5) / n) * TAU;
      const x = Math.cos(an) * 0.95 * r - 0.15 * r, y = Math.sin(an) * 0.95 * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.quadraticCurveTo(Math.cos(pa) * 1.3 * r - 0.15 * r, Math.sin(pa) * 1.3 * r, x, y);
    }
    paint(ctx, P);
    ctx.fillStyle = P.detail; ctx.beginPath(); ellipse(ctx, 0.35 * r, 0, 0.32 * r, 0.36 * r, 0); ctx.fill();
    const ang = 0.5 - 0.42 * p, L = (1.35 + 0.35 * p) * r, hx = 0.1 * r, hy = 0.72 * r;
    const ex = hx + Math.cos(ang) * L, ey = hy + Math.sin(ang) * L;
    ctx.strokeStyle = P.outline || P.fill; ctx.lineWidth = 0.13 * r; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(ex, ey);
    const nx = Math.sin(ang), ny = -Math.cos(ang), R = 0.3 * r, cx = ex + nx * R, cy = ey + ny * R, a0 = Math.atan2(-ny, -nx);
    ctx.arc(cx, cy, R, a0, a0 + Math.PI * 1.25);
    ctx.stroke();
  };

  // A Gravedigger, the chained ghoul: broad, a bandolier of heavy chain across it, a grapnel in its fist.
  // Its fist draws back through the wind-up and flings forward; while the grapnel flies (e.hookOut) the scene
  // draws it and its chain (scene.js drawProjectiles), and the fist is empty.
  // (written into one shared point, not a fresh array: it runs every frame for every Gravedigger)
  const HAND = { x: 0, y: 0 };
  function diggerHand(e, r) {
    if (e.state === 'windup') { const p = V.ease.outCubic(attackProgress(e)); HAND.x = 0.5 * r - 0.9 * r * p; HAND.y = 0.85 * r + 0.15 * r * p; }
    else if (e.state === 'strike' || e.hookOut) { HAND.x = 1.05 * r; HAND.y = 0.6 * r; }
    else { HAND.x = 0.5 * r; HAND.y = 0.85 * r; }
    return HAND;
  }
  // a heavy chain: two rails and rungs (no dashes: Firefox). Stroked in short pieces of five links each: one path
  // as long as a throw (300 px) is wider than a quarter of the view, which Firefox rasterizes on the CPU.
  function heavyChain(ctx, x0, y0, x1, y1, r, col) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
    if (L < 1) return;
    const ux = dx / L, uy = dy / L, w = 0.1 * r, nx = -uy * w, ny = ux * w, link = 0.38 * r, piece = 5 * link;
    ctx.strokeStyle = col; ctx.lineCap = 'butt'; ctx.lineWidth = 0.07 * r;
    for (let a = 0; a < L; a += piece) {
      const b = Math.min(L, a + piece), ax = x0 + ux * a, ay = y0 + uy * a, bx = x0 + ux * b, by = y0 + uy * b;
      ctx.beginPath();
      ctx.moveTo(ax + nx, ay + ny); ctx.lineTo(bx + nx, by + ny); ctx.moveTo(ax - nx, ay - ny); ctx.lineTo(bx - nx, by - ny);
      for (let s = a + 0.3 * r; s < b && s < L - 0.2 * r; s += link) { const x = x0 + ux * s, y = y0 + uy * s; ctx.moveTo(x - nx, y - ny); ctx.lineTo(x + nx, y + ny); }
      ctx.stroke();
    }
  }
  // a grapnel at (x, y) pointing +x: a shank and three hooked prongs
  function grapnel(ctx, x, y, r, col) {
    ctx.strokeStyle = col; ctx.lineWidth = 0.13 * r; ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(x - 0.25 * r, y); ctx.lineTo(x + 0.3 * r, y);
    for (let k = -1; k <= 1; k++) {
      const an = k * 1.0, ex = x + 0.3 * r + Math.cos(an) * 0.32 * r, ey = y + Math.sin(an) * 0.32 * r, bk = an - 0.9 * (k < 0 ? -1 : 1);
      ctx.moveTo(x + 0.3 * r, y); ctx.lineTo(ex, ey); ctx.lineTo(ex - Math.cos(bk) * 0.15 * r, ey - Math.sin(bk) * 0.15 * r);
    }
    ctx.stroke();
  }
  RIG.digger = (ctx, r, P, a, e) => {
    const col = P.outline || P.fill;
    ctx.beginPath(); ctx.roundRect(-0.95 * r, -0.95 * r, 1.8 * r, 1.9 * r, 0.5 * r); paint(ctx, P);
    heavyChain(ctx, -0.75 * r, -0.85 * r, 0.35 * r, 0.9 * r, r, P.detail);
    heavyChain(ctx, -0.95 * r, -0.2 * r, -0.15 * r, 0.95 * r, r, P.detail);
    ctx.fillStyle = P.detail; ctx.beginPath(); circle(ctx, 0.5 * r, -0.05 * r, 0.32 * r); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); circle(ctx, 0.62 * r, -0.17 * r, 0.07 * r); circle(ctx, 0.62 * r, 0.07 * r, 0.07 * r); ctx.fill();
    const h = diggerHand(e, r), hx = h.x, hy = h.y;
    ctx.beginPath(); circle(ctx, hx, hy, 0.26 * r); paint(ctx, P);
    if (!e.hookOut) grapnel(ctx, hx + 0.35 * r, hy, r, col);
  };

  RIG.shade = (ctx, r, P, a, e) => {
    ctx.beginPath();
    const n = 9;
    for (let i = 0; i <= n * 2; i++) {
      const an = (i / (n * 2)) * TAU + a.spin * 0.6;
      const rr = (i % 2 ? 0.78 : 1.28 + Math.sin(a.t * 7 + i) * 0.08) * r;
      if (i === 0) ctx.moveTo(Math.cos(an) * rr, Math.sin(an) * rr); else ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr);
    }
    ctx.closePath();
    paint(ctx, P);
    ctx.fillStyle = P.eye || P.detail;
    ctx.beginPath(); ellipse(ctx, 0.45 * r, -0.3 * r, 0.22 * r, 0.12 * r, 0.3); ellipse(ctx, 0.45 * r, 0.3 * r, 0.22 * r, 0.12 * r, -0.3); ctx.fill();
  };

  // ---- the Ossuary Mother: a sack of bone with a crown of spikes, ribs and two eyes (tools/mother-preview.html)
  // Every pose comes from her attack state, so it keeps the fight's timing: a wind-up's pose completes as the
  // wind-up ends (trembling over its last 18%, as the telegraph flashes), and the frame a blast or ring lands,
  // the frame the game deals it, her pose snaps to the blow. Her own motion stands in for the generic squash
  // and lunge (updateAnim), so her body stays over her hitbox. It lives on a.mo and runs on a.t: frozen time
  // holds her.
  const MO_N = 11; // spikes in her crown
  const MO_HEAVE = 0.6; // world s before a brood that her flanks swell
  const MO_BIRTH = 0.8; // s her flanks stay split as the rats rise (their raise rings take bal.raiseDelay, 0.45 s)
  // what she is trying to do: pose targets, and the spring (f, z) that takes her there
  function motherTargets(e, mo) {
    const T = { size: 0, spk: 0, fan: 0, rib: 0, eye: 0, maw: 0, shake: 0, lunge: 0, str: 0, heave: 0, f: 2.6, z: 0.7 };
    const reel = e.stunT > 0 && e.state === 'move';
    if (reel && mo.scream) { T.size = 0.07; T.spk = 0.35; T.fan = 0.2; T.maw = 1; T.shake = 1; T.eye = 0.5; T.rib = 0.4; T.f = 5; T.z = 0.5; return T; } // her phase turn
    if (reel) { T.size = -0.03; T.spk = -0.25; T.fan = -0.06; T.eye = -0.8; T.f = 3; T.z = 0.45; return T; } // a parry: she sags and squints
    const st = e.state;
    if (st === 'move' || !e.atk) {
      if (mo.birthT > 0) { T.heave = 0.5 * mo.birthT / MO_BIRTH; T.maw = 0.25; T.f = 4; T.z = 0.6; }
      else if (e.summonT !== undefined && e.summonT < MO_HEAVE) { const h = smoothstep(1 - Math.max(0, e.summonT) / MO_HEAVE); T.heave = h; T.size = 0.04 * h; T.eye = 0.2 * h; T.f = 4; T.z = 0.8; }
      return T;
    }
    const k = stateProgress(e), ep = V.ease.outCubic(k), late = st === 'windup' && k > 0.82 ? 1 : 0;
    if (e.atk.kind === 'blast') {
      // she draws in (the crown folds, the ribs tighten), then bursts
      if (st === 'windup') { T.size = -0.15 * ep; T.spk = -0.4 * ep; T.fan = -0.1 * ep; T.rib = -0.6 * ep; T.eye = 0.5 * ep; T.shake = late; T.f = 7; T.z = 0.9; }
      else if (st === 'strike') { T.size = 0.2; T.spk = 0.5; T.fan = 0.12; T.rib = 0.9; T.maw = 1; T.eye = 0.7; T.f = 14; T.z = 0.6; }
      else { T.maw = 0.4 * (1 - k); T.f = 3.4; T.z = 0.35; }
    } else if (e.atk.kind === 'ring') {
      // she rears up (larger, her chest swelling) with her crown laid flat, then slams down; her spikes stay
      // in, so nothing of her reaches into the ring's safe middle
      if (st === 'windup') { T.size = 0.1 * ep; T.spk = -0.35 * ep; T.fan = -0.12 * ep; T.rib = 0.3 * ep; T.eye = 0.4 * ep; T.shake = late; T.f = 7; T.z = 0.9; }
      else if (st === 'strike') { T.size = -0.08; T.spk = -0.3; T.fan = -0.12; T.rib = -0.3; T.maw = 0.7; T.f = 16; T.z = 0.6; }
      else { T.f = 3.4; T.z = 0.65; }
    } else {
      // the lurch: she sinks back with her crown flattened like hackles, then throws herself along the line
      if (st === 'windup') { T.lunge = -0.22 * ep; T.str = -0.16 * ep; T.spk = -0.15 * ep; T.fan = -0.28 * ep; T.eye = 0.6 * ep; T.shake = late; T.f = 7; T.z = 0.9; }
      else if (st === 'strike') { T.lunge = 0.15; T.str = 0.28; T.fan = -0.32; T.spk = 0.1; T.maw = 1; T.f = 12; T.z = 0.6; }
      else { T.lunge = 0.06 * (1 - k); T.str = -0.1 * (1 - smoothstep(k)); T.fan = -0.1 * (1 - k); T.f = 3.2; T.z = 0.45; }
    }
    return T;
  }
  const MO_SACK = new Float64Array(60); // her outline: 30 points
  const MO_KEYS = []; for (let i = 0; i < MO_N; i++) MO_KEYS.push('k' + i); // (spike spring keys, built once)
  const MO_NOBIRTH = { birthT: 0 };
  const MO_STILL = { size: 1, fan: 0, rib: 0, eye: 0, maw: 0, shake: 0, lunge: 0, str: 0, heave: 0, open: 0, hL: 0, hR: 0, oL: 0, oR: 0, shut: 0, spk: [] };
  // Her entrance (src/render/intro-mother.js) poses her through a.cine (null: she is exactly as in the fight):
  //   e         a fake attack state to pose from in place of her own (her ring wind-up and slam keep the fight's poses)
  //   size, fan, rib, eye, maw, shake   added to her targets (size may go far below her attack range: -0.75 is a
  //             body a quarter her size, curled under her heap); sf, sz: the size spring's rate and damping
  //   hL, hR    each flank's heave, added (her left is her +1.1 side, where a brood's first rat rises); up to ~2
  //   oL, oR    each flank slit's opening, 0..2 (past 1 the slit is wider and longer than the brood tell's)
  //   shut      eyes shut, 0..1;  spk: each spike's share of its length (0: under the surface), spkF: the crown's rate
  //   br        her breath (a fraction of her radius) in place of the 1.5% she breathes in the fight
  function solveMother(a, e) {
    const r = a.r, t = a.t;
    // a dash afterimage (fx.stamp) has no springs of its own: it holds the pose her targets name
    if (!a.rx) {
      const T = motherTargets(e, MO_NOBIRTH), M = MO_STILL;
      M.size = 1 + T.size; M.fan = T.fan; M.rib = T.rib; M.eye = T.eye; M.maw = T.maw; M.lunge = T.lunge; M.str = T.str;
      for (let i = 0; i < MO_N; i++) M.spk[i] = 1 + T.spk;
      return M;
    }
    const mo = a.mo || (a.mo = { lt: t, ch: {}, phase: e.phase, scream: false, birthT: 0, brood: e.broodN || 0, flash: 0, ld: e.dist || 0, ph: 0, was: e.state, M: { spk: [] } });
    const dt = V.clamp(t - mo.lt, 0, 0.05); mo.lt = t;
    if (e.phase !== mo.phase) { mo.phase = e.phase; mo.scream = true; } // she screams for as long as her phase turn holds her
    else if (!(e.stunT > 0)) mo.scream = false;
    if ((e.broodN || 0) > mo.brood) mo.birthT = MO_BIRTH; // rats rising (bosses.js counts the ones it raises)
    mo.brood = e.broodN || 0;
    if (mo.birthT > 0) mo.birthT -= dt;
    const c = a.cine, ce = c && c.e ? c.e : e; // (her entrance's pose, if one is playing)
    const T = motherTargets(ce, mo), ch = mo.ch;
    const snap = ce.state === 'strike' && mo.was !== 'strike' && ce.atk && (ce.atk.kind === 'blast' || ce.atk.kind === 'ring');
    mo.was = ce.state;
    const S = (key, v, f, z) => { if (snap && ch[key]) { ch[key].x = v; ch[key].v = 0; } return stSpring(ch, key, v, f || T.f, z || T.z, dt); };
    // a hit taken rattles her crown (presentation only, so Math.random)
    if ((a.flash || 0) > mo.flash + 0.01) { for (let i = 0; i < MO_N; i++) { const c = ch[MO_KEYS[i]]; if (c) c.v += (Math.random() - 0.3) * 6; } if (ch.size) ch.size.v -= 1.4; }
    mo.flash = a.flash || 0;
    // crawling: a heave per stride, driven by the ground she covers
    const vsp = Math.hypot(e.vx || 0, e.vy || 0) / Math.max(1, e.speed || 1);
    const run = stSpring(ch, 'run', e.state === 'move' ? Math.min(1, vsp) : 0, 3, 1, dt);
    let dd = (e.dist || 0) - mo.ld; mo.ld = e.dist || 0; if (!(dd >= 0) || dd > 200) dd = 0;
    mo.ph = (mo.ph + dd / (2.2 * r)) % 1;
    const P2 = mo.ph * TAU, M = mo.M;
    if (!c) {
      M.size = 1 + S('size', T.size);
      M.fan = S('fan', T.fan); M.rib = S('rib', T.rib); M.eye = S('eye', T.eye);
      M.maw = Math.max(0, S('maw', T.maw)); M.shake = S('shake', T.shake, 8, 1);
    } else {
      M.size = Math.max(0.05, 1 + S('size', T.size + (c.size || 0), c.sf, c.sz));
      M.fan = S('fan', T.fan + (c.fan || 0)); M.rib = S('rib', T.rib + (c.rib || 0)); M.eye = S('eye', T.eye + (c.eye || 0));
      M.maw = Math.max(0, S('maw', T.maw + (c.maw || 0))); M.shake = S('shake', T.shake + (c.shake || 0), 8, 1);
    }
    M.lunge = S('lunge', T.lunge) + Math.sin(P2) * 0.06 * run;
    M.str = S('str', T.str) + Math.cos(P2) * 0.04 * run;
    const hv = S('heave', T.heave, 4, 0.6);
    M.heave = Math.max(0, hv);
    M.open = mo.birthT > 0 ? Math.sin(Math.PI * Math.min(1, (1 - mo.birthT / MO_BIRTH) * 1.6)) : 0;
    if (!c) { M.hL = M.hR = M.heave; M.oL = M.oR = M.open; M.shut = 0; }
    else {
      M.hL = Math.max(0, hv + S('hL', c.hL || 0, 4, 0.6)); M.hR = Math.max(0, hv + S('hR', c.hR || 0, 4, 0.6));
      M.oL = Math.max(M.open, c.oL || 0); M.oR = Math.max(M.open, c.oR || 0);
      M.shut = V.clamp(S('shut', c.shut || 0, 7, 1), 0, 1);
    }
    // each spike on its own spring (a little out of step, so they rattle), a ripple running through them as she crawls
    const kf = c && c.spkF ? c.spkF : 1;
    for (let i = 0; i < MO_N; i++) {
      let tg = 1 + T.spk + Math.sin(P2 - i * 0.7) * 0.09 * run;
      if (c && c.spk) tg *= c.spk[i];
      M.spk[i] = S(MO_KEYS[i], tg, T.f * (0.75 + 0.12 * (i % 3)) * kf, T.z * 0.75);
      if (c) M.spk[i] = Math.max(0, M.spk[i]);
    }
    return M;
  }
  RIG.mother = (ctx, r, P, a, e) => {
    const M = solveMother(a, e), t = a.t;
    const ink = P.detail;
    const jx = Math.sin(t * 91) * 0.035 * r * M.shake, jy = Math.cos(t * 77) * 0.035 * r * M.shake;
    ctx.save();
    ctx.translate(M.lunge * r + jx, jy);
    ctx.scale(M.size * (1 + M.str), M.size * (1 - 0.5 * M.str));
    // her body: a sack that breathes, and swells at the flanks before a brood
    const cine = a.cine, hL = M.hL, hR = M.hR; // (her entrance: see solveMother)
    const N = MO_SACK.length / 2, br = cine && cine.br !== undefined ? cine.br : 0.015 * Math.sin(t * 1.6), Q = MO_SACK, ghost = !a.rx;
    ctx.beginPath();
    if (hL < 0.002 && hR < 0.002) circle(ctx, 0, 0, r * (1 + br)); // (no swell: just a circle, as every afterimage is)
    else {
      for (let i = 0; i < N; i++) {
        const th = (i / N) * TAU, d1 = V.angDiff(th, 1.1) / 0.36, d2 = V.angDiff(th, -1.1) / 0.36;
        const R = r * (1 + br + (hL === hR ? hL * 0.18 * (Math.exp(-d1 * d1) + Math.exp(-d2 * d2)) : 0.18 * (hL * Math.exp(-d1 * d1) + hR * Math.exp(-d2 * d2))));
        Q[2 * i] = Math.cos(th) * R; Q[2 * i + 1] = Math.sin(th) * R;
      }
      // a smooth loop through the midpoints (each point the control of its curve)
      ctx.moveTo((Q[2 * N - 2] + Q[0]) / 2, (Q[2 * N - 1] + Q[1]) / 2);
      for (let i = 0; i < N; i++) { const j = (i + 1) % N; ctx.quadraticCurveTo(Q[2 * i], Q[2 * i + 1], (Q[2 * i] + Q[2 * j]) / 2, (Q[2 * i + 1] + Q[2 * j + 1]) / 2); }
      ctx.closePath();
    }
    paint(ctx, P);
    // crown of bone spikes: the fan folds in, or sweeps back
    ctx.beginPath();
    const fanH = V.clamp(0.7 + M.fan, 0.3, 0.94) * Math.PI;
    let spikes = 0;
    for (let i = 0; i < MO_N; i++) {
      const an = Math.PI + (i / (MO_N - 1) - 0.5) * 2 * fanH, b = 0.92 * r;
      const L = (1.38 + 0.06 * Math.sin(t * 3 + i)) * M.spk[i] * r;
      if (cine && L < b + 0.06 * r) continue; // (in her entrance a spike shorter than its base is under the surface)
      ctx.moveTo(Math.cos(an - 0.09) * b, Math.sin(an - 0.09) * b);
      ctx.lineTo(Math.cos(an) * L, Math.sin(an) * L);
      ctx.lineTo(Math.cos(an + 0.09) * b, Math.sin(an + 0.09) * b);
      spikes++;
    }
    if (spikes) paint(ctx, P);
    if (ghost) { ctx.restore(); return; } // a faint afterimage is her silhouette alone
    // ribs: they tighten as she draws in, and spring wide with the blast; her flanks split as the rats come
    ctx.strokeStyle = ink; ctx.lineWidth = 0.07 * r; ctx.lineCap = 'round';
    ctx.beginPath();
    const bow = 0.14 * r * (1 + 0.9 * M.rib), gap = 0.22 * r * (1 + 0.15 * M.rib + br * 2);
    for (let i = -2; i <= 2; i++) { const yy = i * gap; ctx.moveTo(-0.55 * r, yy); ctx.quadraticCurveTo(0, yy + bow * Math.sign(i || 1), 0.55 * r, yy); }
    ctx.moveTo(-0.62 * r, 0); ctx.lineTo(0.62 * r, 0);
    ctx.stroke();
    ctx.fillStyle = ink; ctx.beginPath();
    if (M.oL > 0.1 || M.oR > 0.1) { // (each slit at least ~1.5 px wide: no slivers; past 1 (her entrance) longer too)
      const cx = Math.cos(1.1) * 0.84 * r, cy = Math.sin(1.1) * 0.84 * r;
      if (M.oL > 0.1) ellipse(ctx, cx, cy, 0.06 * r * M.oL + 0.025 * r, M.oL > 1 ? 0.21 * r * (1 + 0.3 * (M.oL - 1)) : 0.21 * r, 1.1);
      if (M.oR > 0.1) ellipse(ctx, cx, -cy, 0.06 * r * M.oR + 0.025 * r, M.oR > 1 ? 0.21 * r * (1 + 0.3 * (M.oR - 1)) : 0.21 * r, -1.1);
    }
    // eyes: they blink, widen as she winds up, squint when she reels (and stay shut while her entrance has her asleep)
    const bp = (t + (e.id || 0) * 1.3) % 3.7, blink = M.eye < 0.25 && bp < 0.16 ? Math.sin((Math.PI * bp) / 0.16) : 0;
    const er = 0.12 * r * (1 + 0.45 * Math.max(0, M.eye)), ery = er * (1 - 0.9 * blink) * (M.eye < 0 ? Math.max(0, 1 + M.eye * 0.85) : 1) * (cine ? 1 - M.shut : 1);
    // a shut eye is a flat bar (an ellipse that thin is a slow path in Firefox)
    if (ery < 0.04 * r) { ctx.rect(0.62 * r - er, -0.375 * r, 2 * er, 0.03 * r); ctx.rect(0.62 * r - er, 0.345 * r, 2 * er, 0.03 * r); }
    else { ellipse(ctx, 0.62 * r, -0.36 * r, er, ery, 0); ellipse(ctx, 0.62 * r, 0.36 * r, er, ery, 0); }
    // the maw, at her front edge: open as she bursts, slams, lurches or screams
    if (M.maw > 0.12) ellipse(ctx, 0.8 * r, 0, 0.11 * r * (0.6 + 0.4 * M.maw), 0.24 * r * M.maw, 0);
    ctx.fill();
    // once she has screamed, a pinprick of light in each eye
    if (e.angry && ery > 0.05 * r) { ctx.fillStyle = P.fill; ctx.beginPath(); circle(ctx, 0.64 * r, -0.36 * r, 0.035 * r); circle(ctx, 0.64 * r, 0.36 * r, 0.035 * r); ctx.fill(); }
    ctx.restore();
  };

  // ---------------------------------------------------------------- the Bone King
  // Three bodies, one skull. Each is a handful of batched paths (no nested rigs, no gradients): the final
  // fight draws them every frame alongside a full court, so they stay as cheap as a brute.
  // a skull seen from above, crowned: (hx, 0) is its centre, R its radius, facing +x
  // c: his entrance's inputs (a.cine, see RIG.king), or none
  function kingSkull(ctx, hx, R, P, a, crowned, c) {
    ctx.beginPath(); circle(ctx, hx, 0, R); paint(ctx, P);
    ctx.fillStyle = P.detail;
    ctx.beginPath();
    ellipse(ctx, hx + 0.5 * R, -0.36 * R, 0.24 * R, 0.2 * R, 0.3); ellipse(ctx, hx + 0.5 * R, 0.36 * R, 0.24 * R, 0.2 * R, -0.3);
    ctx.moveTo(hx + 0.82 * R, 0); ctx.lineTo(hx + 0.98 * R, -0.08 * R); ctx.lineTo(hx + 0.98 * R, 0.08 * R); ctx.closePath();
    ctx.fill();
    // a light in each socket (his entrance): a soft glow (c.glow, a sprite) and a bright point
    if (c && c.eyes > 0.01) {
      const ev = c.eyes, ex = hx + 0.52 * R, ey = 0.36 * R;
      const L = 1.3 * R * Math.min(1.6, ev);
      if (c.glow && L >= 1) {
        ctx.globalAlpha = Math.min(1, 0.55 * ev);
        ctx.drawImage(c.glow, ex - L / 2, -ey - L / 2, L, L); ctx.drawImage(c.glow, ex - L / 2, ey - L / 2, L, L);
        ctx.globalAlpha = 1;
      }
      const d = 0.085 * R * Math.min(1.7, ev);
      if (d > 0.6) { ctx.fillStyle = G(1); ctx.beginPath(); circle(ctx, ex, -ey, d); circle(ctx, ex, ey, d); ctx.fill(); }
    }
    if (!crowned) return;
    // the crown: a band of bone and seven tines, seen from above (c.tine: their length, 0 short; c.tineDim: dark)
    const t0 = c ? 1.08 + 0.42 * c.tine : 1.5, tw = c ? Math.max(0, Math.min(1, c.tine)) : 1;
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const an = (i / 7) * TAU + 0.2, b = 0.95 * R, tip = (t0 + 0.06 * Math.sin(a.t * 2 + i) * tw) * R;
      ctx.moveTo(hx + Math.cos(an - 0.2) * b, Math.sin(an - 0.2) * b);
      ctx.lineTo(hx + Math.cos(an) * tip, Math.sin(an) * tip);
      ctx.lineTo(hx + Math.cos(an + 0.2) * b, Math.sin(an + 0.2) * b);
    }
    ctx.fillStyle = c && c.tineDim > 0.001 ? G(1 - 0.7 * Math.min(1, c.tineDim)) : P.outline || P.fill; ctx.fill();
    ctx.strokeStyle = P.detail; ctx.lineWidth = 0.1 * R; ctx.stroke();
    ctx.beginPath(); ctx.arc(hx, 0, 1.02 * R, 0, TAU); ctx.stroke();
  }
  // a greatsword from a hilt at (x, y), pointing along `an`
  function kingBlade(ctx, x, y, an, L, w, P) {
    const c = Math.cos(an), s = Math.sin(an), nx = -s, ny = c;
    ctx.beginPath();
    ctx.moveTo(x + nx * w, y + ny * w);
    ctx.lineTo(x + c * L * 0.86 + nx * w * 0.8, y + s * L * 0.86 + ny * w * 0.8);
    ctx.lineTo(x + c * L, y + s * L);
    ctx.lineTo(x + c * L * 0.86 - nx * w * 0.8, y + s * L * 0.86 - ny * w * 0.8);
    ctx.lineTo(x - nx * w, y - ny * w);
    ctx.closePath();
    // the crossguard
    ctx.moveTo(x + nx * w * 3.2, y + ny * w * 3.2); ctx.lineTo(x + nx * w * 3.2 + c * w, y + ny * w * 3.2 + s * w);
    ctx.lineTo(x - nx * w * 3.2 + c * w, y - ny * w * 3.2 + s * w); ctx.lineTo(x - nx * w * 3.2, y - ny * w * 3.2); ctx.closePath();
    ctx.fillStyle = P.outline || P.fill; ctx.fill();
    ctx.strokeStyle = P.detail; ctx.lineWidth = w * 0.45; ctx.stroke();
    // the fuller
    ctx.beginPath(); ctx.moveTo(x + c * w * 2, y + s * w * 2); ctx.lineTo(x + c * L * 0.7, y + s * L * 0.7); ctx.stroke();
  }

  // ENTHRONED: seated, the mantle spilling back over the throne, the scepter in his right hand, a lance in his left
  RIG.king = (ctx, r, P, a, e) => {
    const prog = e.state === 'windup' ? V.ease.outCubic(attackProgress(e)) : 0;
    const kind = e.atk && e.state !== 'move' ? e.atk.kind : '';
    ctx.beginPath();
    ctx.moveTo(0.95 * r, -0.5 * r);
    ctx.quadraticCurveTo(1.08 * r, 0, 0.95 * r, 0.5 * r);
    ctx.lineTo(0.2 * r, 0.98 * r);
    ctx.quadraticCurveTo(-0.6 * r, 1.25 * r, -1.12 * r, 0.78 * r);
    ctx.lineTo(-1.12 * r, -0.78 * r);
    ctx.quadraticCurveTo(-0.6 * r, -1.25 * r, 0.2 * r, -0.98 * r);
    ctx.closePath();
    paint(ctx, P);
    // folds of the mantle, the line of the lap, the ribs under the collar
    ctx.strokeStyle = P.detail; ctx.lineWidth = 0.05 * r; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.25 * r, -0.62 * r); ctx.lineTo(0.88 * r, -0.28 * r);
    ctx.moveTo(0.25 * r, 0.62 * r); ctx.lineTo(0.88 * r, 0.28 * r);
    ctx.moveTo(0.35 * r, 0); ctx.lineTo(0.95 * r, 0);
    for (let i = -2; i <= 2; i++) { const y = i * 0.32 * r; ctx.moveTo(-0.7 * r, y); ctx.lineTo(-1.08 * r, y * 1.15); }
    ctx.moveTo(-0.15 * r + Math.cos(-1.1) * 0.62 * r, Math.sin(-1.1) * 0.62 * r); ctx.arc(-0.15 * r, 0, 0.62 * r, -1.1, 1.1);
    ctx.moveTo(-0.15 * r + Math.cos(-1.0) * 0.48 * r, Math.sin(-1.0) * 0.48 * r); ctx.arc(-0.15 * r, 0, 0.48 * r, -1.0, 1.0);
    ctx.stroke();
    // the scepter: raised and burning while he casts (his entrance: c.lift, 1 raised, negative brought down past rest)
    const c = a.cine;
    const cast = c ? c.lift : kind === 'cast' ? prog : 0;
    const sx = 0.3 * r, sy = 0.78 * r, sa = 0.35 - cast * 0.5, SL = (1.25 + 0.25 * cast) * r;
    const ox = sx + Math.cos(sa) * SL, oy = sy + Math.sin(sa) * SL;
    ctx.strokeStyle = P.outline || P.fill; ctx.lineWidth = 0.1 * r;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ox, oy); ctx.stroke();
    ctx.beginPath(); circle(ctx, ox, oy, (0.17 + 0.12 * cast + (cast > 0.8 ? 0.04 * Math.sin(a.t * 60) : 0)) * r);
    ctx.fillStyle = P.outline || P.fill; ctx.fill();
    ctx.strokeStyle = P.detail; ctx.lineWidth = 0.05 * r; ctx.stroke();
    // the lance, drawn back along his left arm as he takes aim
    if (kind === 'shot' && e.state === 'windup') {
      const lx = (0.4 - 0.7 * prog) * r, ly = -0.82 * r;
      ctx.strokeStyle = P.outline || P.fill; ctx.lineWidth = 0.12 * r;
      ctx.beginPath(); ctx.moveTo(lx - 0.9 * r, ly); ctx.lineTo(lx + 1.3 * r, ly); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(lx + 1.3 * r, ly - 0.14 * r); ctx.lineTo(lx + 1.75 * r, ly); ctx.lineTo(lx + 1.3 * r, ly + 0.14 * r); ctx.closePath();
      ctx.fillStyle = P.outline || P.fill; ctx.fill();
    }
    // his entrance (intro-king.js sets a.cine): bow 0..1 (the skull drawn back and down into the mantle), tine
    // 0..1 (the crown's tines, short at 0) and tineDim 0..1 (their shade, dark at 1), eyes 0..2 (a light in each
    // socket, 2 the flare; glow: its sprite), lift (the scepter). With no a.cine he draws as always.
    if (c) kingSkull(ctx, -0.12 * r - 0.3 * r * c.bow, 0.36 * r * (1 - 0.2 * c.bow), P, a, true, c);
    else kingSkull(ctx, -0.12 * r, 0.36 * r, P, a, true);
  };

  // ---- the King standing: the hollow crown (risen) and his steed (unthroned), drawn side-on like the twins
  // how far through its current state an attacker is (0..1)
  function stateProgress(e) {
    if (!e.atk) return 0;
    if (e.state === 'windup') return attackProgress(e);
    if (e.state === 'strike') return V.clamp(e.st / Math.max(0.01, e.atk.strike), 0, 1);
    if (e.state === 'recover') return V.clamp(e.st / Math.max(0.01, e.atk.recover), 0, 1);
    return 0;
  }

  // RISEN: the hollow crown. Almost nothing is left of the King: a see-through ribcage like his steed's, the
  // rags of a mantle, a chain of office swinging over his ribs, a rusted greatsword, and the crown grown
  // into his skull as thorns. Ash rises off him, and each blow shakes flakes of him loose.
  // His motion: every pose eases in on springs. A windup follows its progress closely (it is the parry's
  // tell, so it keeps the fight's timing); a blow is a fast spring that whips past its mark, the blade
  // smearing behind it, and settles; a recovery eases back. His feet step instead of sliding; the cloth
  // hangs from him with its own weight. All of it lives on a.kb and runs on a.t, so frozen time holds him.
  // Poses: [grip x, grip y, blade angle, lean, step, jaw] (×r; angle 0 = the way he faces, +π/2 = down)
  const KP = {
    idle: [0.5, -0.15, 1.05, 0, 0, 0], cutUp: [-0.15, -1.05, -2.3, -0.08, 0, 0.3], cutDown: [0.75, -0.3, 0.55, 0.12, 1, 0],
    ctrLow: [-0.25, 0.15, 2.5, 0.05, 0, 0], ctrUp: [0.75, -0.95, -0.7, -0.06, 0.6, 0], cleaveUp: [0.05, -1.35, -1.55, -0.12, 0, 0.5],
    cleaveDown: [0.85, -0.15, 0.35, 0.2, 1, 0], thrustBack: [-0.35, -0.55, 0.05, -0.1, -0.2, 0.2], thrustOut: [0.95, -0.55, 0.0, 0.15, 1.2, 0],
    bladesUp: [0.32, -1.5, 1.5, -0.1, 0, 0.5], bladesDown: [0.62, -0.98, 1.45, 0.12, 0.45, 0.85],
    broken: [0.45, 0.05, 1.3, -0.16, -0.3, 0.6], roar: [0.62, -0.98, 1.45, -0.14, 0.2, 0.95],
  };
  // each pattern: [pose it winds up from, pose it winds up to, pose it strikes to]
  const KSEQ = {
    cut: ['idle', 'cutUp', 'cutDown'], counter: ['cutDown', 'ctrLow', 'ctrUp'], cleave: ['ctrUp', 'cleaveUp', 'cleaveDown'],
    thrust: ['idle', 'thrustBack', 'thrustOut'], blades: ['idle', 'bladesUp', 'bladesDown'], decree: ['idle', 'bladesUp', 'bladesDown'],
  };
  const KING_BLADE = 2.5;
  function lerpN(A, B, k) { const o = []; for (let i = 0; i < A.length; i++) o.push(A[i] + (B[i] - A[i]) * k); return o; }
  // where he is headed, and how hard the springs pull him there (f, z)
  function kingTarget(e, t) {
    if (e.stunT > 0 && e.vulnT > 0) return { g: KP.broken, f: 3.2, z: 0.6, crouch: 0.6, head: 0.4 + Math.sin(t * 1.7) * 0.12, broken: 1 };
    if (e.stunT > 0 && e.state === 'move') return { g: KP.roar, f: 4, z: 0.7, head: -0.45, roar: 1 }; // a phase turn: he roars
    if (e.pattern === 'burrow' && e.state !== 'move') {
      // his burrow: the sword raised point-down, then driven into the floor as he goes under; he climbs out on guard
      if (e.state !== 'windup') return { g: KP.idle, f: 3, z: 0.85 };
      const up = e.atk.windup * (e.wmul || 1) - PZ.Necro.burrowSink(e);
      if (e.st < up) return { g: lerpN(KP.idle, KP.bladesUp, V.ease.outCubic(e.st / up)), f: 8, z: 0.9, crouch: 0.25 * e.st / up };
      return { g: KP.bladesDown, f: 11, z: 0.55, crouch: 0.2 };
    }
    const seq = e.atk && e.state !== 'move' ? KSEQ[e.pattern] || KSEQ.cut : null;
    if (!seq) return { g: KP.idle, f: 3, z: 0.85 };
    const k = stateProgress(e);
    if (e.state === 'windup') return { g: lerpN(KP[seq[0]], KP[seq[1]], V.ease.outCubic(k)), f: 8, z: 0.9, tremble: k > 0.8, crouch: 0.25 * k };
    if (e.state === 'strike') return { g: KP[seq[2]], f: 11, z: 0.55, crouch: 0.2 };
    return { g: lerpN(KP[seq[2]], KP.idle, V.ease.inOutCubic(k)), f: 4.5, z: 0.9 };
  }
  // two bones from a toward t (l1, l2 long): the joint bends to one side (bend 1), or hangs low (bend 0)
  function ik2(a, t, l1, l2, bend) {
    const dx = t[0] - a[0], dy = t[1] - a[1], d = Math.hypot(dx, dy) || 1;
    const dc = V.clamp(d, Math.abs(l1 - l2) + 1, (l1 + l2) * 0.999);
    const th = Math.atan2(dy, dx), al = Math.acos(V.clamp((l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc), -1, 1));
    let an = th - bend * al;
    if (bend === 0) { const a1 = th - al, a2 = th + al; an = Math.sin(a1) > Math.sin(a2) ? a1 : a2; }
    return [[a[0] + Math.cos(an) * l1, a[1] + Math.sin(an) * l1], [a[0] + dx / d * dc, a[1] + dy / d * dc]];
  }
  const GKEY = ['g0', 'g1', 'g2', 'g3', 'g4', 'g5'];
  function solveKing(a, e) {
    const r = a.r, t = a.t;
    const kb = a.kb || (a.kb = { lt: t, ch: {}, ld: e.dist || 0, feet: null, trail: [], flakes: [], lag: {}, wasStrike: false, ashT: 0, wx: a.x, wy: a.y });
    const dt = V.clamp(t - kb.lt, 0, 0.05); kb.lt = t;
    const ch = kb.ch, T = kingTarget(e, t);
    const g = [];
    for (let i = 0; i < 6; i++) g.push(stSpring(ch, GKEY[i], T.g[i], T.f, T.z, dt));
    const gx = g[0], gy = g[1], lean0 = g[3], step = g[4], jaw = g[5];
    const crouch = stSpring(ch, 'cr', T.crouch || 0, 4, 0.75, dt), headT = stSpring(ch, 'hd', T.head || 0, 4, 0.55, dt);
    const spd = e.speed || 1, vsp = Math.hypot(e.vx || 0, e.vy || 0) / Math.max(1, spd);
    const dash = e.state === 'strike' && e.atk && e.atk.kind === 'dash';
    const run = stSpring(ch, 'run', dash ? 0 : Math.min(1, vsp), 3, 1, dt);
    let dd = (e.dist || 0) - kb.ld; kb.ld = e.dist || 0; if (!(dd >= 0) || dd > 400 || dash) dd = 0; // (lunging, he skids on planted feet)
    const breath = Math.sin(t * 1.5) * (1 - run);
    const ba = g[2] + (T.tremble ? Math.sin(t * 70) * 0.03 : 0);
    // the feet: each stays planted where it stood until it falls too far behind where it should be, then
    // steps there in an arc (one foot at a time). Walking, they take turns; striking, the front foot steps
    // into the blow; after, the stance resettles
    const gyF = 1.25 * r, lead = Math.min(0.3 * r, vsp * spd * 0.12), walking = run > 0.2;
    const rest0 = (-0.28 - 0.08 * step) * r + lead, rest1 = (0.26 + 0.45 * step) * r + lead; // far (back), near (front)
    if (!kb.feet) kb.feet = [rest0, rest1].map((x) => ({ x, y: gyF, s: -1, x0: x, cx: x, dur: 0.2, lift: 0 }));
    const F = kb.feet;
    let stepping = false;
    for (let i = 0; i < 2; i++) {
      const f = F[i];
      if (f.s < 0) { f.x -= dd; continue; }
      stepping = true;
      f.s += dt / f.dur;
      const tx = (i ? rest1 : rest0) + (walking ? 0.18 * r : 0);
      if (f.s >= 1) { f.s = -1; f.x = tx; f.y = gyF; continue; }
      f.cx = lerp(f.x0, tx, smoothstep(f.s)); f.y = gyF - f.lift * Math.sin(Math.PI * f.s);
    }
    if (!stepping) {
      let best = -1, bd = walking ? 0.36 * r : 0.07 * r;
      for (let i = 0; i < 2; i++) { const d = Math.abs(F[i].x - (i ? rest1 : rest0)); if (d > bd) { bd = d; best = i; } }
      if (best >= 0) { const f = F[best]; f.s = 0; f.x0 = f.x; f.cx = f.x; f.dur = walking ? 0.26 : 0.15; f.lift = (walking ? 0.15 : 0.1) * r * Math.min(1, bd / (0.25 * r)); }
    }
    const footF = F[0].s >= 0 ? [F[0].cx, F[0].y] : [F[0].x, gyF], footN = F[1].s >= 0 ? [F[1].cx, F[1].y] : [F[1].x, gyF];
    const inAir = Math.max(F[0].s >= 0 ? Math.sin(Math.PI * F[0].s) : 0, F[1].s >= 0 ? Math.sin(Math.PI * F[1].s) : 0);
    // the body: lean rotates him about his feet; the hips drop as his stance widens
    const lean = lean0 + Math.sin(t * 1.1) * 0.01 + (walking ? Math.sin(t * 6) * 0.015 : 0);
    const spread = Math.abs(footN[0] - footF[0]);
    const ox = step * 0.1 * r, oy = crouch * 0.16 * r + Math.max(0, spread - 0.7 * r) * 0.35 - inAir * 0.03 * r + breath * 0.012 * r;
    const lc = Math.cos(lean), ls = Math.sin(lean);
    const U = (x, y) => { const px = x * r, py = y * r - 1.25 * r; return [px * lc - py * ls + ox, px * ls + py * lc + 1.25 * r + oy]; };
    const hip = U(0, 0.25), hipN = [hip[0] + 0.08 * r, hip[1]], hipF = [hip[0] - 0.08 * r, hip[1] - 0.02 * r];
    const legN = ik2(hipN, [footN[0] - 0.04 * r, footN[1] - 0.09 * r], 0.55 * r, 0.55 * r, 1);
    const legF = ik2(hipF, [footF[0] - 0.04 * r, footF[1] - 0.09 * r], 0.55 * r, 0.55 * r, 1);
    // the arms on the grip: the near hand at the grip, the far hand lower on the hilt
    const bang = ba + lean, bc = Math.cos(bang), bs = Math.sin(bang);
    const grip = U(gx, gy), handF = [grip[0] - bc * 0.2 * r, grip[1] - bs * 0.2 * r];
    const shN = U(0.08, -0.85), shF = U(-0.18, -0.82);
    const armN = ik2(shN, grip, 0.52 * r, 0.5 * r, 0), armF = ik2(shF, handF, 0.52 * r, 0.5 * r, 0);
    const head = U(0.15, -1.42), headAng = lean + headT + (T.broken ? 0.35 : 0) + Math.sin(t * 61) * 0.02 * (T.roar || 0);
    // the smear: the grip and the blade's angle over the last few frames of a blow
    const L = KING_BLADE * r;
    const swinging = e.state === 'strike' || (e.state === 'recover' && e.st < 0.08);
    if (dt > 0) {
      if (swinging && !dash) { kb.trail.push([grip[0], grip[1], bang]); if (kb.trail.length > 8) kb.trail.shift(); }
      else if (kb.trail.length) kb.trail.shift();
    }
    // flakes of him (presentation only, so Math.random): a scatter shaken off as each blow lands, and ash
    // rising off him. They live in the world: his own motion is taken back out of them
    const sx = a.sx === undefined ? 1 : a.sx, mx = (a.x - kb.wx) * sx, my = a.y - kb.wy; kb.wx = a.x; kb.wy = a.y;
    let live = 0;
    for (const f of kb.flakes) {
      f.x -= mx; f.y -= my; f.vy -= 30 * dt; f.vx *= Math.exp(-dt * 1.5); f.x += f.vx * dt; f.y += f.vy * dt; f.life -= dt;
      if (f.life > 0) kb.flakes[live++] = f;
    }
    kb.flakes.length = live;
    if (dt > 0) {
      if (e.state === 'strike' && !kb.wasStrike) for (let i = 0; i < 7; i++) { const u = 0.2 + i * 0.12; kb.flakes.push({ x: grip[0] + bc * L * u, y: grip[1] + bs * L * u, vx: (Math.random() - 0.5) * 60 - bc * 40, vy: -Math.random() * 50, life: 0.8 + Math.random() * 0.6, s: 0.03 + Math.random() * 0.025 }); }
      kb.ashT -= dt;
      if (kb.ashT < 0) { kb.ashT = 0.09; const q = U(-0.1 + Math.random() * 0.5, -0.9 + Math.random()); kb.flakes.push({ x: q[0], y: q[1], vx: -10 - Math.random() * 20, vy: -20, life: 1.4, s: 0.02 + Math.random() * 0.02 }); }
      if (kb.flakes.length > 40) kb.flakes.splice(0, kb.flakes.length - 40);
    }
    kb.wasStrike = e.state === 'strike';
    const stepV = ch.g4 ? ch.g4.v : 0;
    const wind = [-(run * 0.18 + Math.max(0, stepV) * 0.06) * r, 0];
    return { r, t, dt, bk: kb, U, lean, hipN, hipF, legN, legF, footN, footF, grip, shN, shF, armN, armF, bang, L, head, headAng, jaw, wind,
      trail: kb.trail, flakes: kb.flakes };
  }
  // strips of cloth hanging from anchors: a chain of lagging points each, so they swing and trail. flare:
  // how far back the rearmost strip falls per segment (a cape fans back from his shoulders, so it reads side-on)
  function kingStrips(K, key, anchors, segs, segLen, f, z, flare) {
    const out = [], n = anchors.length, fl = flare || 0;
    for (let i = 0; i < n; i++) out.push([anchors[i]]);
    let prev = anchors;
    for (let l = 1; l <= segs; l++) {
      const rest = [];
      for (let i = 0; i < n; i++) {
        const p = prev[i], back = fl * (n > 1 ? 1 - i / (n - 1) : 1);
        rest.push([p[0] - (0.12 + back) * segLen[i] + Math.sin(K.t * 2 + i + l) * 0.01 * K.r, p[1] + segLen[i] * (1 - 0.3 * back)]);
      }
      prev = stLag(K, key + l, rest, f - l * 0.35, z, () => l / segs);
      for (let i = 0; i < n; i++) out[i].push(prev[i]);
    }
    return out;
  }
  // a hanging sheet of cloth from columns of lagging points (kingStrips), its hem torn: between each pair of
  // columns a slit runs up (depth: a fraction of the length), leaving tongues that swing apart
  function tatter(ctx, S, depth, fill, edge, lw) {
    const n = S.length, m = S[0].length - 1;
    ctx.beginPath(); ctx.moveTo(S[0][0][0], S[0][0][1]);
    for (let i = 1; i < n; i++) ctx.lineTo(S[i][0][0], S[i][0][1]);
    for (let k = 1; k <= m; k++) ctx.lineTo(S[n - 1][k][0], S[n - 1][k][1]);
    for (let i = n - 1; i > 0; i--) {
      const kk = Math.max(0, m * (1 - depth[i])), k0 = Math.floor(kk), f = kk - k0, k1 = Math.min(m, k0 + 1), p = S[i], q = S[i - 1];
      ctx.lineTo((lerp(p[k0][0], p[k1][0], f) + lerp(q[k0][0], q[k1][0], f)) / 2, (lerp(p[k0][1], p[k1][1], f) + lerp(q[k0][1], q[k1][1], f)) / 2);
      ctx.lineTo(q[m][0], q[m][1]);
    }
    for (let k = m - 1; k >= 1; k--) ctx.lineTo(S[0][k][0], S[0][k][1]);
    ctx.closePath(); fillInk(ctx, fill, edge, lw);
  }
  // the blade's smear: the sweep its edge made over the last few frames, the angle eased between samples so
  // it curves with the swing; widest at the blade, thinning behind
  function kingSmear(ctx, K) {
    const tr = K.trail, n = tr.length, L = K.L;
    const ring = (gx, gy, an, k) => [gx + Math.cos(an) * L * k, gy + Math.sin(an) * L * k];
    const out = [], inn = [];
    for (let i = 0; i < n - 1; i++) {
      const A = tr[i], B = tr[i + 1];
      let da = B[2] - A[2]; da -= Math.round(da / TAU) * TAU;
      for (let j = 0; j < 4; j++) {
        const u = j / 4, gx = lerp(A[0], B[0], u), gy = lerp(A[1], B[1], u), an = A[2] + da * u;
        out.push(ring(gx, gy, an, 1.02)); inn.push(ring(gx, gy, an, lerp(0.95, 0.35, (i + u) / (n - 1))));
      }
    }
    const Z = tr[n - 1]; out.push(ring(Z[0], Z[1], Z[2], 1.02)); inn.push(ring(Z[0], Z[1], Z[2], 0.35));
    ctx.beginPath(); polyline(ctx, out);
    for (let i = inn.length - 1; i >= 0; i--) ctx.lineTo(inn[i][0], inn[i][1]);
    ctx.closePath(); ctx.globalAlpha = 0.32; ctx.fillStyle = G(0.9); ctx.fill(); ctx.globalAlpha = 1;
  }
  // the rusted greatsword from the grip, its guard broken
  function kingSword(ctx, K, ink, bone) {
    const r = K.r, g = K.grip, c = Math.cos(K.bang), s = Math.sin(K.bang), nx = -s, ny = c, w = 0.1 * r, L = K.L;
    const Q = (u, v) => [g[0] + c * u + nx * v, g[1] + s * u + ny * v];
    boneRun(ctx, G(0.35), ink, 0.07 * r, [Q(-0.42 * r, 0), g]);
    let q = Q(-0.47 * r, 0);
    ctx.beginPath(); circle(ctx, q[0], q[1], 0.08 * r); fillInk(ctx, bone, ink, 0.03 * r);
    ctx.beginPath();
    q = Q(0, w); ctx.moveTo(q[0], q[1]); q = Q(L * 0.85, w * 0.8); ctx.lineTo(q[0], q[1]); q = Q(L, 0); ctx.lineTo(q[0], q[1]);
    q = Q(L * 0.85, -w * 0.8); ctx.lineTo(q[0], q[1]); q = Q(0, -w); ctx.lineTo(q[0], q[1]); ctx.closePath();
    fillInk(ctx, bone, ink, 0.04 * r);
    ctx.lineWidth = 0.03 * r; ctx.beginPath(); q = Q(0.15 * r, 0); ctx.moveTo(q[0], q[1]); q = Q(L * 0.66, 0); ctx.lineTo(q[0], q[1]); ctx.stroke();
    ctx.fillStyle = G(0.5); ctx.beginPath();
    for (let i = 0; i < 7; i++) { q = Q(L * (0.15 + i * 0.1), (i % 2 ? 0.45 : -0.4) * w); circle(ctx, q[0], q[1], (0.018 + (i % 3) * 0.008) * r); }
    ctx.fill();
    boneRun(ctx, bone, ink, 0.09 * r, [Q(0, 0.32 * r), Q(-0.02 * r, -0.1 * r), Q(0.08 * r, -0.16 * r)]);
    ctx.beginPath(); circle(ctx, g[0], g[1], 0.1 * r); fillInk(ctx, bone, ink, 0.04 * r);
  }
  // his skull side-on, facing +x, (0, 0) the cranium's centre, cracked; the crown grown into it: a band of
  // bone across the brow, thorns of it swept back, two snapped short
  const KING_THORNS = [[-0.66, 0.8, -0.85], [-0.36, 1.45, -0.62], [-0.06, 0.55, -0.45], [0.24, 1.6, -0.34], [0.52, 0.9, -0.18]];
  function hollowSkull(ctx, ink, bone, R, jaw) {
    ctx.save(); ctx.translate(-0.05 * R, 0.6 * R); ctx.rotate(0.08 + jaw * 0.75);
    ctx.beginPath(); ctx.moveTo(-0.1 * R, -0.1 * R); ctx.lineTo(0.95 * R, 0.05 * R); ctx.lineTo(0.9 * R, 0.3 * R); ctx.lineTo(0.05 * R, 0.32 * R); ctx.closePath(); fillInk(ctx, bone, ink, 0.08 * R);
    ctx.lineWidth = 0.05 * R; ctx.beginPath(); for (let i = 0; i < 5; i++) { const tx = (0.35 + i * 0.13) * R; ctx.moveTo(tx, 0.02 * R); ctx.lineTo(tx, 0.13 * R); } ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(0, 0, R, R * 0.9, 0, 0, TAU);
    ctx.moveTo(0.2 * R, 0.25 * R); ctx.lineTo(0.95 * R, 0.3 * R); ctx.lineTo(0.92 * R, 0.68 * R); ctx.lineTo(0.2 * R, 0.72 * R); ctx.closePath();
    fillInk(ctx, bone, ink, 0.08 * R);
    ctx.fillStyle = bone; ctx.beginPath(); ctx.ellipse(0, 0, R * 0.94, R * 0.84, 0, 0, TAU); ctx.fill(); // hides the seam
    ctx.fillStyle = ink; ctx.beginPath();
    ctx.moveTo(0.14 * R, -0.24 * R); ctx.lineTo(0.74 * R, -0.04 * R); ctx.lineTo(0.64 * R, 0.3 * R); ctx.lineTo(0.38 * R, 0.36 * R); ctx.lineTo(0.18 * R, 0.16 * R); ctx.closePath();
    ctx.moveTo(0.82 * R, 0.32 * R); ctx.lineTo(0.95 * R, 0.48 * R); ctx.lineTo(0.78 * R, 0.5 * R); ctx.closePath(); ctx.fill();
    ctx.fillStyle = G(0.85); ctx.beginPath(); circle(ctx, 0.47 * R, 0.1 * R, 0.065 * R); ctx.fill(); // the spark the Necromancer put in it
    ctx.strokeStyle = ink; ctx.lineWidth = 0.05 * R; ctx.beginPath();
    for (let i = 0; i < 5; i++) { const tx = (0.35 + i * 0.13) * R; ctx.moveTo(tx, 0.6 * R); ctx.lineTo(tx, 0.72 * R); }
    ctx.moveTo(-0.2 * R, -0.88 * R); ctx.lineTo(-0.05 * R, -0.6 * R); ctx.lineTo(-0.22 * R, -0.42 * R); ctx.lineTo(-0.08 * R, -0.18 * R); ctx.moveTo(-0.05 * R, -0.6 * R); ctx.lineTo(0.15 * R, -0.55 * R);
    ctx.stroke();
    ctx.beginPath();
    for (const [bx0, hh0, sw] of KING_THORNS) {
      const bx = bx0 * R, by = -0.72 * R - (0.3 - Math.abs(bx0) * 0.4) * R * 0.3, hh = hh0 * R, tx = bx + Math.sin(sw) * hh, ty = by - Math.cos(sw) * hh;
      ctx.moveTo(bx - 0.12 * R, by + 0.04 * R); ctx.quadraticCurveTo(bx - 0.06 * R + (tx - bx) * 0.3, by + (ty - by) * 0.55, tx, ty);
      ctx.quadraticCurveTo(bx + 0.05 * R + (tx - bx) * 0.15, by + (ty - by) * 0.4, bx + 0.12 * R, by + 0.04 * R); ctx.closePath();
    }
    ctx.moveTo(-0.85 * R, -0.5 * R); ctx.quadraticCurveTo(0, -0.98 * R, 0.72 * R, -0.62 * R); ctx.lineTo(0.7 * R, -0.46 * R); ctx.quadraticCurveTo(0, -0.8 * R, -0.82 * R, -0.34 * R); ctx.closePath();
    fillInk(ctx, G(0.78), ink, 0.07 * R);
  }
  const KING_MANTLE_TEAR = [0, 0.65, 0.5, 0.75, 0.6], KING_RAG_TEAR = [0, 0.45, 0.7], KING_RAGB_TEAR = [0, 0.5];
  RIG.kingRisen = (ctx, r, P, a, e) => {
    upright(ctx, a);
    ctx.translate(0, -(a.bob || 0) - 0.05 * r); // his feet step for themselves: no bob
    const K = solveKing(a, e), U = K.U, ink = P.detail, bone = P.fill, dim = G(0.6);
    // the rags of a mantle, fanned back from his shoulders
    const anc = []; for (let i = 0; i < 5; i++) anc.push(U(-0.36 + i * 0.08, -0.96));
    const mlen = []; for (let i = 0; i < 5; i++) mlen.push((0.7 + 0.2 * Math.sin(i * 2.7)) * r);
    tatter(ctx, kingStrips(K, 'mantle', anc, 3, mlen, 2.3, 0.33, 0.55), KING_MANTLE_TEAR, G(0.2), bone, 0.035 * r);
    // the far leg and arm, dim; the near leg
    boneRun(ctx, dim, ink, 0.121 * r, [K.hipF, K.legF[0]]); boneRun(ctx, dim, ink, 0.11 * r, [K.legF[0], K.legF[1]]);
    boneRun(ctx, dim, ink, 0.09 * r, [K.shF, K.armF[0], K.armF[1]]);
    boneRun(ctx, bone, ink, 0.132 * r, [K.hipN, K.legN[0]]); boneRun(ctx, bone, ink, 0.12 * r, [K.legN[0], K.legN[1]]);
    // the feet (the far one dim), then the near knee
    for (let i = 0; i < 2; i++) {
      const ft = i ? K.footN : K.footF, x = ft[0], y = ft[1];
      ctx.beginPath(); ctx.moveTo(x - 0.16 * r, y); ctx.lineTo(x + 0.26 * r, y); ctx.quadraticCurveTo(x + 0.12 * r, y - 0.16 * r, x - 0.08 * r, y - 0.15 * r); ctx.closePath();
      fillInk(ctx, i ? bone : dim, ink, 0.03 * r);
    }
    ctx.beginPath(); circle(ctx, K.legN[0][0], K.legN[0][1], 0.08 * r); fillInk(ctx, bone, ink, 0.03 * r);
    // the ribcage in his lean: dark inside, the spine, ribs, breastbone and collarbone; the pelvis below
    const o = U(0, 1.25);
    ctx.save(); ctx.translate(o[0], o[1]); ctx.rotate(K.lean); ctx.translate(0, -1.25 * r);
    ctx.beginPath(); ctx.moveTo(-0.3 * r, -0.92 * r); ctx.quadraticCurveTo(0.15 * r, -1.02 * r, 0.38 * r, -0.85 * r); ctx.quadraticCurveTo(0.52 * r, -0.45 * r, 0.32 * r, -0.2 * r);
    ctx.quadraticCurveTo(0.0, -0.1 * r, -0.28 * r, -0.25 * r); ctx.quadraticCurveTo(-0.4 * r, -0.6 * r, -0.3 * r, -0.92 * r); ctx.closePath();
    ctx.fillStyle = G(0.14); ctx.fill();
    boneRun(ctx, bone, ink, 0.09 * r, [[-0.22 * r, -0.95 * r], [-0.28 * r, -0.6 * r], [-0.2 * r, -0.2 * r], [-0.12 * r, 0.1 * r]]);
    ctx.beginPath();
    for (let i = 0; i < 5; i++) { const y = (-0.85 + i * 0.13) * r; ctx.moveTo(-0.24 * r, y); ctx.quadraticCurveTo(0.25 * r, y - 0.08 * r, 0.32 * r - i * 0.02 * r, y + 0.14 * r); }
    ctx.strokeStyle = ink; ctx.lineWidth = 0.09 * r; ctx.stroke(); ctx.strokeStyle = bone; ctx.lineWidth = 0.05 * r; ctx.stroke();
    boneRun(ctx, bone, ink, 0.05 * r, [[0.3 * r, -0.86 * r], [0.34 * r, -0.45 * r]]);
    boneRun(ctx, bone, ink, 0.06 * r, [[-0.28 * r, -0.95 * r], [0.05 * r, -0.98 * r], [0.32 * r, -0.9 * r]]);
    ctx.beginPath(); ctx.ellipse(-0.02 * r, 0.12 * r, 0.3 * r, 0.12 * r, 0.1, 0, TAU); fillInk(ctx, bone, ink, 0.04 * r);
    ctx.fillStyle = ink; ctx.beginPath(); ctx.ellipse(0.06 * r, 0.14 * r, 0.08 * r, 0.05 * r, 0, 0, TAU); ctx.fill();
    ctx.restore();
    // rags from his belt: one before him, one from the far hip; his legs stay bare bone
    tatter(ctx, kingStrips(K, 'rags', [U(0.06, 0.1), U(0.17, 0.11), U(0.28, 0.1)], 3, [0.5 * r, 0.62 * r, 0.44 * r], 2.6, 0.35), KING_RAG_TEAR, G(0.3), bone, 0.03 * r);
    tatter(ctx, kingStrips(K, 'ragb', [U(-0.3, 0.06), U(-0.2, 0.08)], 3, [0.34 * r, 0.44 * r], 2.4, 0.35), KING_RAGB_TEAR, G(0.2), bone, 0.03 * r);
    // the chain of office, swinging across his ribs, its crowned medallion at the bottom
    const c0 = U(-0.22, -0.92), c1 = U(0.32, -0.88);
    const sag = stLag(K, 'chain', [[(c0[0] + c1[0]) / 2 + 0.02 * r, Math.max(c0[1], c1[1]) + 0.45 * r]], 2.0, 0.25, () => 0.8)[0];
    ctx.beginPath();
    for (let i = 1; i < 9; i++) { const q = quadPt(c0, sag, c1, i / 9); circle(ctx, q[0], q[1], 0.035 * r); }
    ctx.strokeStyle = bone; ctx.lineWidth = 0.025 * r; ctx.stroke();
    const md = quadPt(c0, sag, c1, 0.5);
    ctx.beginPath(); circle(ctx, md[0], md[1] + 0.06 * r, 0.08 * r); fillInk(ctx, bone, ink, 0.03 * r);
    drawCrown(ctx, md[0], md[1] + 0.06 * r, 0.09 * r, ink, null, 0);
    // the sword, a rag tied at its pommel, then the near arm over it
    kingSword(ctx, K, ink, bone);
    const pm = [K.grip[0] - Math.cos(K.bang) * 0.47 * r, K.grip[1] - Math.sin(K.bang) * 0.47 * r];
    const pS = kingStrips(K, 'pommel', [pm], 3, [0.12 * r], 3.0, 0.3);
    ctx.beginPath(); ribbonPath(ctx, pS[0], 0.07 * r, 0.02 * r); fillInk(ctx, G(0.22), bone, 0.025 * r);
    boneRun(ctx, bone, ink, 0.09 * r, [K.shN, K.armN[0], K.armN[1]]);
    ctx.beginPath(); circle(ctx, K.shN[0], K.shN[1], 0.08 * r); circle(ctx, K.armN[1][0], K.armN[1][1], 0.09 * r); fillInk(ctx, bone, ink, 0.035 * r);
    // the neck and the skull
    boneRun(ctx, bone, ink, 0.08 * r, [U(0.05, -1.0), U(0.1, -1.12), U(0.12, -1.2)]);
    ctx.save(); ctx.translate(K.head[0], K.head[1]); ctx.rotate(K.headAng); hollowSkull(ctx, ink, bone, 0.31 * r, K.jaw); ctx.restore();
    // the smear of a blow, then the flakes
    if (K.trail.length > 1) kingSmear(ctx, K);
    if (K.flakes.length) {
      ctx.fillStyle = G(0.62); ctx.beginPath();
      for (const f of K.flakes) { const s = f.s * r * Math.min(1, f.life * 2); ctx.moveTo(f.x, f.y - s); ctx.lineTo(f.x + s * 0.7, f.y); ctx.lineTo(f.x, f.y + s); ctx.lineTo(f.x - s * 0.7, f.y); ctx.closePath(); }
      ctx.fill();
    }
  };

  // UNTHRONED: the King's steed, the empty saddle. A warhorse's skeleton, the dark showing between its ribs,
  // the King's saddle on its back and his torn cape over its croup; the stirrup and the reins swing loose.
  // Its rider is gone: when it falls, he stands up. It has its own motion: a horse's joints (the stifle
  // and hock behind, a knee before that folds the hoof back as it lifts); it walks, trots and gallops by
  // speed, its hooves planted by the ground it covers; every pose eases in and out on springs, and the
  // cloth, mane, stirrup and reins hang from it with their own weight. All of it lives on a.bk and runs on
  // a.t, so frozen time holds it mid-stride with the rest of his dead.
  const STEED = {
    pel: [-0.8, -0.62], sho: [0.55, -0.68], arch: 0.08, gy: 0.95, stride: 0.92,
    hind: [0.44, 0.5, 0.4, 0.13], fore: [0.42, 0.56, 0.34, 0.13], hoofH: 0.09, hFoot: 0.02, fFoot: 0.05, rearPitch: 0.62,
    neckBase: [0.3, 0.0], neckAng: -0.98, neckLen: 0.72, tailRoot: [-0.28, -0.08], tailAng: Math.PI - 1.05, tailSeg: 0.17, tailN: 6, tailCurl: -0.02,
    skull: 0.36,
  };
  // the gaits (walk, trot, gallop). Legs: far hind, far fore, near hind, near fore. Phase offsets; how long
  // a hoof stays down (duty); stride; hoof lift; how far the knees fold
  const ST_OFFS = [[0, 0.25, 0.5, 0.75], [0, 0.5, 0.5, 1.0], [0, 0.5, 0.1, 0.6]];
  const ST_DUTY = [0.65, 0.45, 0.36], ST_STRIDE = [0.8, 1.0, 1.3], ST_LIFT = [0.1, 0.22, 0.3], ST_FOLD = [0.9, 1.4, 1.6];
  const mix3 = (arr, g) => (g <= 1 ? arr[0] + (arr[1] - arr[0]) * g : arr[1] + (arr[2] - arr[1]) * (g - 1));
  const smoothstep = (u) => u * u * (3 - 2 * u);
  const lerp = (a, b, k) => a + (b - a) * k;
  const polar = (o, an, l) => [o[0] + Math.cos(an) * l, o[1] + Math.sin(an) * l];
  // a damped spring per pose channel: f its frequency (Hz), z its damping (1 = no overshoot)
  function stSpring(ch, key, target, f, z, dt) {
    let s = ch[key];
    if (!s) s = ch[key] = { x: target, v: 0 };
    const w = TAU * f, n = Math.ceil(dt * 240), h = n ? dt / n : 0;
    for (let i = 0; i < n; i++) { s.v += (w * w * (target - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; }
    return s.x;
  }
  // what it is trying to do: pose targets; the springs ease it there
  function steedTargets(e) {
    const T = { gather: 0, rear: 0, leap: 0, land: 0, slam: 0, head: 0, jaw: 0, gallop: 0, daze: 0, shake: 0, scrape: 0, rise: 0, toss: 0 };
    if (e.scriptMove) { T.gather = 0.6; T.head = 0.6; T.jaw = 0.3; return T; } // crawling for its crown
    if (e.dazed) { T.head = 0.9; T.jaw = 0.45; T.daze = 1; return T; }
    if (e.stunT > 0 && e.state === 'move') { T.head = -0.75; T.jaw = 1; T.shake = 1; T.rise = 1; return T; } // a phase turn: it screams
    if (!e.atk || e.state === 'move') return T;
    const k = stateProgress(e), st = e.state, pat = e.pattern;
    if (pat === 'pounce' || pat === 'pounce2') {
      if (st === 'windup') { T.gather = 1; T.head = -0.2; T.jaw = 0.2; }
      else if (st === 'strike') { T.leap = 1; T.head = 0.15; T.jaw = 0.9; }
      else { T.land = 1; T.jaw = 0.3; T.head = 0.2; }
    } else if (pat === 'maul') {
      if (st === 'windup') { T.rear = 1; T.jaw = 0.8; T.head = -0.15; }
      else if (st === 'strike') { T.slam = 1; T.jaw = 1; T.head = 0.5; }
      else { T.slam = 1 - k; T.jaw = 0.5 * (1 - k); T.head = 0.25 * (1 - k); }
    } else if (pat === 'charge') {
      if (st === 'windup') { T.scrape = 1; T.toss = 1; T.head = 0.25; T.jaw = 0.2; }
      else if (st === 'strike') { T.gallop = 1; T.head = 0.45; T.jaw = 0.6; }
      else { T.head = 0.15; T.land = 0.4; }
    } else if (pat === 'storm') {
      if (st === 'windup') { T.rise = 1; T.head = -0.7 * Math.min(1, k * 1.5); T.jaw = k; T.shake = k > 0.7 ? 1 : 0; }
      else if (st === 'strike') { T.rise = 1; T.head = -0.75; T.jaw = 1; T.shake = 1; }
      else { T.rise = 0.3; T.head = -0.3; T.jaw = 0.4; }
    }
    return T;
  }
  // two bones from a toward t: the joint bends to the +x side (bend 1: the stifle) or -x (bend -1: the elbow).
  // Returns the joint and where the end lands (short of t if t is out of reach)
  function stIk(a, t, l1, l2, bend) {
    const dx = t[0] - a[0], dy = t[1] - a[1], d = Math.hypot(dx, dy) || 1;
    const dc = V.clamp(d, Math.abs(l1 - l2) + 1, (l1 + l2) * 0.999);
    const th = Math.atan2(dy, dx), al = Math.acos(V.clamp((l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc), -1, 1));
    return [[a[0] + Math.cos(th - bend * al) * l1, a[1] + Math.sin(th - bend * al) * l1], [a[0] + dx / d * dc, a[1] + dy / d * dc]];
  }
  function solveSteed(a, e) {
    const L = STEED, r = a.r, t = a.t;
    const bk = a.bk || (a.bk = { lt: t, ch: {}, ph: 0, ld: e.dist || 0, tail: null, lag: {} });
    const dt = V.clamp(t - bk.lt, 0, 0.05); bk.lt = t;
    const ch = bk.ch, T = steedTargets(e);
    const S = (k, v, f, z) => stSpring(ch, k, v, f, z, dt);
    // the gait, picked by speed and driven by the ground it covers
    const vsp = Math.hypot(e.vx || 0, e.vy || 0) / Math.max(1, e.speed || 1);
    const run = S('run', Math.min(1, vsp * 2.5), 3, 1);
    const g = S('g', T.gallop ? 2 : vsp < 0.4 ? 0 : vsp < 1.3 ? 1 : 2, 2.2, 1);
    const wW = V.clamp(1 - g, 0, 1), wG = V.clamp(g - 1, 0, 1), wT = 1 - wW - wG;
    const duty = mix3(ST_DUTY, g), strideL = mix3(ST_STRIDE, g) * L.stride * r, cyc = strideL / duty;
    let dd = (e.dist || 0) - bk.ld; bk.ld = e.dist || 0; if (!(dd >= 0) || dd > 400) dd = 0;
    bk.ph = (bk.ph + Math.min(dd / cyc, 5 * dt)) % 1; // (at a charge's speed: five strides a second)
    const ph = bk.ph, P2 = ph * TAU;
    // the pose channels (faster on the way down: a stamp lands hard)
    const ga = S('ga', T.gather, 5, 0.65), re = S('re', T.rear, ch.re && T.rear < ch.re.x ? 7 : 3.2, 0.5);
    const lp = S('lp', T.leap, 6, 0.75), ld = S('ld', T.land, 7, 0.5), sl = S('sl', T.slam, 10, 0.45);
    const hd = S('hd', T.head, 3, 0.45), jw = S('jw', T.jaw, 9, 0.6), dz = S('dz', T.daze, 2.2, 0.8);
    const sh = S('sh', T.shake, 6, 1), sc = S('sc', T.scrape, 4, 1), ri = S('ri', T.rise, 3.5, 0.55), ts = S('ts', T.toss, 3, 1);
    const idle = (1 - run) * (1 - Math.min(1, ga + re + lp + sl + ld + dz + ri + sc));
    // the body: breathing at rest; a dip at each footfall walking; lifted in the trot's moment of flight;
    // rocking fore and aft at the gallop
    const breath = Math.sin(t * 1.6) * (1 - run);
    const bob = (-Math.cos(2 * P2) * 0.02 * wW - Math.cos(2 * P2) * 0.045 * wT - Math.max(0, Math.sin(P2 + 0.6)) * 0.12 * wG) * r * run;
    const rock = Math.sin(P2) * wG * run;
    const pitch = -re * L.rearPitch - ri * 0.16 - ga * 0.1 + sl * 0.14 + ld * 0.12 - lp * 0.04 + rock * 0.1
      + dz * Math.sin(t * 2.3) * 0.05 + Math.sin(2 * P2) * 0.015 * wT * run;
    const lift = (ga * 0.22 + re * 0.16 - lp * 0.62 + ld * 0.1 + sl * 0.08 + ri * 0.05 + dz * (0.08 + Math.sin(t * 2.3) * 0.03)) * r + bob + breath * 0.012 * r;
    const shx = Math.sin(t * 55) * 0.02 * r * sh;
    const c = Math.cos(pitch), s = Math.sin(pitch);
    const rv = (x, y) => [x * c - y * s, x * s + y * c];
    const at = (o, v) => [o[0] + v[0], o[1] + v[1]];
    const pel = [L.pel[0] * r + shx, L.pel[1] * r + lift];
    const dX = (L.sho[0] - L.pel[0]) * r, dY = (L.sho[1] - L.pel[1]) * r;
    const sho = at(pel, rv(dX, dY)), mid = at(pel, rv(dX / 2, dY / 2 - L.arch * r * (1 + breath * 0.05)));
    const hipJ = at(pel, rv(0.02 * r, 0.12 * r)), shJ = at(sho, rv(0.14 * r, 0.16 * r));
    // the legs
    const gy = L.gy * r, FAR = [0.08 * r, -0.05 * r];
    const amp = Math.min(1, run * 1.5), lift0 = mix3(ST_LIFT, g) * r * amp, foldA = mix3(ST_FOLD, g) * amp, Sa = strideL * run;
    const legs = [];
    for (let i = 0; i < 4; i++) {
      const hind = i % 2 === 0, far = i < 2;
      const off = mix3([ST_OFFS[0][i], ST_OFFS[1][i], ST_OFFS[2][i]], g);
      const p = (ph + off + 2) % 1, stance = p < duty, u = stance ? p / duty : (p - duty) / (1 - duty);
      let hx = (hind ? L.pel[0] + L.hFoot : L.sho[0] + L.fFoot) * r, hy = gy, fold, flex;
      if (stance) {
        hx += Sa * (0.5 - u);
        const ue = lerp(0.5, u, Math.min(1, run * 2));
        fold = hind ? lerp(-0.05, 0.3, ue) : lerp(-0.1, 0.12, ue);
        flex = Math.max(0, ue - 0.72) * 1.4 * Math.min(1, run * 2); // the heel lifts as it pushes off
      } else {
        hx += Sa * (-0.5 + smoothstep(u)); hy -= lift0 * Math.sin(Math.PI * u);
        fold = hind ? lerp(0.3, -0.05, smoothstep(u)) + foldA * 0.5 * Math.sin(Math.PI * u) : foldA * Math.sin(Math.PI * Math.pow(u, 0.7)) - 0.12 * u;
        flex = (hind ? 1.0 : 1.3) * Math.sin(Math.PI * Math.pow(u, 0.8)) * amp; // the hoof flips back
      }
      // gathered, reared: the hind hooves come under it; stamping, landing, dazed: the forelegs brace out ahead
      if (hind) hx += (ga * 0.3 + re * 0.25 - dz * 0.15) * r;
      else {
        hx += (sl * 0.35 + ld * 0.25 + dz * 0.2 + ri * 0.12) * r;
        const br = Math.max(sl, ld); fold = lerp(fold, -0.15, br); flex = lerp(flex, 0, br);
      }
      // before a charge, the near forehoof paws the floor: knee up, reach, drag back
      if (!hind && !far && sc > 0.01) {
        const q = (t * 2.0) % 1; let px, py, pf;
        if (q < 0.45) { const v = q / 0.45; px = lerp(-0.15, 0.4, smoothstep(v)); py = -0.32 * Math.sin(Math.PI * v); pf = 1.7 * Math.sin(Math.PI * Math.min(1, v * 1.2)); }
        else { px = lerp(0.4, -0.15, (q - 0.45) / 0.55); py = 0; pf = 0; }
        hx = lerp(hx, (L.sho[0] + L.fFoot + px) * r, sc); hy = lerp(hy, gy + py * r, sc); fold = lerp(fold, pf, sc); flex = lerp(flex, pf * 0.7, sc);
      }
      // standing, now and then it stamps a forehoof
      if (!hind && !far && idle > 0.01) { const q = (t % 2.9) / 0.5; if (q < 1) { const k = Math.sin(Math.PI * q) * idle; hy -= 0.16 * r * k; fold += 1.1 * k; flex += 0.8 * k; } }
      // dazed, it stumbles: a forehoof steps out now and then
      if (!hind && dz > 0.01) { const q = ((t + (far ? 0.65 : 0)) % 1.3) / 0.35; if (q < 1) { const k = Math.sin(Math.PI * q) * dz; hy -= 0.12 * r * k; fold += 0.8 * k; hx += 0.1 * r * k; } }
      // airborne: the forelegs folded tight, the hind legs stretched out behind
      if (lp > 0.001) {
        const q = hind ? at(hipJ, rv(-0.95 * r, 0.75 * r)) : at(shJ, rv(0.35 * r, 0.55 * r));
        hx = lerp(hx, q[0], lp); hy = lerp(hy, q[1], lp); fold = lerp(fold, hind ? -0.25 : 2.2, lp); flex = lerp(flex, hind ? 0.9 : 1.4, lp);
      }
      // reared: the forelegs strike at the air, one then the other
      if (!hind && re > 0.001) {
        const pa = t * 6.5 + (far ? Math.PI : 0), w = Math.min(1, re * 1.25);
        const q = at(shJ, rv((0.45 + 0.18 * Math.cos(pa)) * r, (0.62 + 0.1 * Math.sin(pa)) * r));
        hx = lerp(hx, q[0], w); hy = lerp(hy, q[1], w); fold = lerp(fold, 1.3 + 0.7 * Math.sin(pa), w); flex = lerp(flex, 1.0, w);
      }
      hy = Math.min(hy, gy);
      // the chain up from the hoof: hoof, pastern, cannon; then the two long bones to the hip or shoulder
      const len = hind ? L.hind : L.fore, root0 = hind ? hipJ : shJ;
      const root = far ? [root0[0] + FAR[0], root0[1] + FAR[1]] : root0;
      let H = [hx + (far ? FAR[0] : 0), hy + (far ? FAR[1] : 0)];
      let top = polar(H, -Math.PI / 2 + flex * 0.9, L.hoofH * r);
      let fet = polar(top, -Math.PI / 2 - 0.6 + flex, len[3] * r);
      const kT = polar(fet, -Math.PI / 2 + fold, len[2] * r);
      const [knee, k2] = stIk(root, kT, len[0] * r, len[1] * r, hind ? 1 : -1);
      const ox = k2[0] - kT[0], oy = k2[1] - kT[1]; // out of reach: the hoof lifts with it
      H = [H[0] + ox, H[1] + oy]; top = [top[0] + ox, top[1] + oy]; fet = [fet[0] + ox, fet[1] + oy];
      legs.push({ hind, far, root, knee, ank: k2, fet, top, toe: H, flex });
    }
    // the neck and head: the neck swings with the gallop's stride and nods with the walk
    const nb = at(sho, rv(L.neckBase[0] * r, L.neckBase[1] * r));
    const swing = (Math.sin(P2 + 2.2) * 0.16 * wG + Math.sin(2 * P2) * 0.06 * wW + Math.sin(2 * P2 + 1) * 0.03 * wT) * run;
    const na = L.neckAng + pitch * 0.5 + hd * (hd < 0 ? 0.25 : 0.45) + swing + lp * 0.35 + wG * 0.3 * run;
    const head = polar(nb, na, L.neckLen * r);
    const neckCtl = [(nb[0] + head[0]) / 2 + Math.sin(na) * 0.1 * r, (nb[1] + head[1]) / 2 - Math.cos(na) * 0.1 * r];
    const headAng = hd + pitch * 0.35 + swing * 0.8 + breath * 0.03 + ts * Math.sin(t * 8) * 0.3 + Math.sin(t * 61) * 0.03 * sh;
    // the tail: each joint chases the one before it, so a turn of the hips runs down it like a whip
    const tb = at(pel, rv(L.tailRoot[0] * r, L.tailRoot[1] * r)), n = L.tailN;
    if (!bk.tail) { bk.tail = []; for (let i = 0; i < n; i++) bk.tail.push({ x: L.tailAng + pitch, v: 0 }); }
    const tail = [tb];
    let prev = L.tailAng + pitch + 0.75 * Math.max(wG * run, lp) + 0.15 * run + Math.sin(t * 1.3) * 0.12 * idle;
    for (let i = 0; i < n; i++) {
      const tg = prev + L.tailCurl + Math.sin(t * 2.2 - i * 0.8) * 0.08 * (1 - 0.6 * wG);
      const sg = bk.tail[i], w = TAU * (4.5 - i * 0.3), h = dt / 4;
      for (let k = 0; k < 4; k++) { sg.v += (w * w * (tg - sg.x) - 0.9 * w * sg.v) * h; sg.x += sg.v * h; }
      prev = sg.x;
      tail.push(polar(tail[tail.length - 1], sg.x, L.tailSeg * r * (1 - i * 0.05)));
    }
    // the wind of its own motion, for the cloth, mane and straps
    const wind = [-(run * 0.12 + wG * run * 0.22 + lp * 0.3) * r, -(lp * 0.15 + wG * run * 0.06) * r];
    return { r, t, dt, bk, pel, sho, mid, pitch, rv, at, legs, nb, head, neckCtl, headAng, jaw: jw, tail, dz, wind };
  }
  // points that hang from anchors on the body: they keep their place in space as the body moves, then
  // spring back (each at its own rate, so the cloth ripples), blown back by the wind. What it returns is kept and
  // rewritten on the next call with the same key: use it within the frame.
  function stLag(sk, key, A, f, z, wk) {
    const r = sk.r, dt = sk.dt;
    let st = sk.bk.lag[key];
    if (!st || st.length !== A.length) { st = sk.bk.lag[key] = A.map((p) => ({ x: 0, y: 0, vx: 0, vy: 0, ax: p[0], ay: p[1] })); st.out = A.map(() => [0, 0]); }
    const out = st.out, nn = Math.ceil(dt * 240), h = nn ? dt / nn : 0, lim = 0.55 * r;
    for (let i = 0; i < A.length; i++) {
      const s = st[i], p = A[i], k = wk ? wk(i) : 1;
      s.x -= p[0] - s.ax; s.y -= p[1] - s.ay; s.ax = p[0]; s.ay = p[1];
      const w = TAU * (f + (i % 3) * 0.35), tx = sk.wind[0] * k, ty = sk.wind[1] * k;
      for (let j = 0; j < nn; j++) {
        s.vx += (w * w * (tx - s.x) - 2 * z * w * s.vx) * h; s.vy += (w * w * (ty - s.y) - 2 * z * w * s.vy) * h;
        s.x += s.vx * h; s.y += s.vy * h;
      }
      s.x = V.clamp(s.x, -lim, lim); s.y = V.clamp(s.y, -lim, lim);
      out[i][0] = p[0] + s.x; out[i][1] = p[1] + s.y;
    }
    return out;
  }
  function quadPt(a, c, b, u) { const v = 1 - u; return [v * v * a[0] + 2 * v * u * c[0] + u * u * b[0], v * v * a[1] + 2 * v * u * c[1] + u * u * b[1]]; }
  function quadNorm(a, c, b, u) { const dx = 2 * (1 - u) * (c[0] - a[0]) + 2 * u * (b[0] - c[0]), dy = 2 * (1 - u) * (c[1] - a[1]) + 2 * u * (b[1] - c[1]), l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; }
  function polyline(ctx, pts) { ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); }
  // a run of bones in col: the ink under, the bone over
  function boneRun(ctx, col, ink, w, pts) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); polyline(ctx, pts);
    ctx.strokeStyle = ink; ctx.lineWidth = w * 1.6; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
  }
  function fillInk(ctx, fill, ink, lw) { ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke(); }
  // a ribbon along pts, w0 wide at the start, w1 at the end (added to the current path)
  function ribbonPath(ctx, pts, w0, w1) {
    const n = pts.length, A = [], Bp = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      const w = lerp(w0, w1, i / (n - 1)) / 2, nx = -dy / l * w, ny = dx / l * w;
      A.push([pts[i][0] + nx, pts[i][1] + ny]); Bp.push([pts[i][0] - nx, pts[i][1] - ny]);
    }
    ctx.moveTo(A[0][0], A[0][1]); for (let i = 1; i < n; i++) ctx.lineTo(A[i][0], A[i][1]);
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(Bp[i][0], Bp[i][1]); ctx.closePath();
  }
  // spines along a curve, pointing out of its top
  function spines(ctx, col, ink, a, c, b, n, u0, u1, h, r) {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const u = lerp(u0, u1, i / (n - 1)), q = quadPt(a, c, b, u), nn = quadNorm(a, c, b, u), tx = -nn[1], ty = nn[0];
      const hh = h * (0.65 + 0.35 * Math.sin(Math.PI * i / (n - 1)));
      ctx.moveTo(q[0] - tx * 0.06 * r, q[1] - ty * 0.06 * r);
      ctx.lineTo(q[0] + nn[0] * hh - tx * 0.05 * r, q[1] + nn[1] * hh - ty * 0.05 * r);
      ctx.lineTo(q[0] + tx * 0.06 * r, q[1] + ty * 0.06 * r); ctx.closePath();
    }
    fillInk(ctx, col, ink, 0.03 * r);
  }
  // a pair of horse's legs (the far pair or the near): the two long bones heavy, the cannon and pastern
  // lighter; knobs at the knee (or hock) and the fetlock; the hooves dark, tipped by the pastern's flex.
  // Both legs go in each path, so a pair costs what one leg did
  const LEG_SEGS = [['root', 'knee', null, 1.3], ['knee', 'ank', null, 1.05], ['ank', 'fet', 'top', 0.8]];
  function hoofLegs(ctx, legs, far, col, ink, w, r) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? col : ink;
      for (const [k0, k1, k2, m] of LEG_SEGS) {
        ctx.lineWidth = pass ? w * m : w * m + w * 0.6; ctx.beginPath();
        for (const l of legs) {
          if (l.far !== far) continue;
          ctx.moveTo(l[k0][0], l[k0][1]); ctx.lineTo(l[k1][0], l[k1][1]); if (k2) ctx.lineTo(l[k2][0], l[k2][1]);
        }
        ctx.stroke();
      }
    }
    ctx.beginPath();
    for (const l of legs) if (l.far === far) { circle(ctx, l.ank[0], l.ank[1], w * 0.75); circle(ctx, l.fet[0], l.fet[1], w * 0.55); }
    fillInk(ctx, col, ink, w * 0.28);
    ctx.beginPath();
    for (const l of legs) {
      if (l.far !== far) continue;
      const c = Math.cos(l.flex * 0.9), s = Math.sin(l.flex * 0.9), x = l.toe[0], y = l.toe[1];
      ctx.moveTo(x - 0.08 * r * c, y - 0.08 * r * s); ctx.lineTo(x + 0.11 * r * c, y + 0.11 * r * s);
      ctx.lineTo(x + 0.06 * r * c + 0.11 * r * s, y + 0.06 * r * s - 0.11 * r * c); ctx.lineTo(x - 0.06 * r * c + 0.11 * r * s, y - 0.06 * r * s - 0.11 * r * c); ctx.closePath();
    }
    ctx.fillStyle = ink; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.03 * r; ctx.stroke();
  }
  // the long skull, facing +x, the cranium at (0, 0), in its bridle: noseband, cheek strap, the ring of the bit
  function horseSkull(ctx, ink, bone, R, jaw) {
    ctx.save(); ctx.translate(0, 0.42 * R); ctx.rotate(0.04 + jaw * 0.42);
    ctx.beginPath(); ctx.moveTo(0.5 * R, -0.12 * R); ctx.lineTo(2.02 * R, -0.16 * R); ctx.lineTo(1.98 * R, 0.02 * R);
    ctx.lineTo(0.95 * R, 0.1 * R); ctx.quadraticCurveTo(0.25 * R, 0.38 * R, -0.1 * R, 0.0); ctx.closePath(); fillInk(ctx, bone, ink, 0.08 * R);
    ctx.lineWidth = 0.05 * R; ctx.beginPath(); for (let i = 0; i < 3; i++) { const x = (1.7 + i * 0.1) * R; ctx.moveTo(x, -0.15 * R); ctx.lineTo(x, -0.05 * R); } ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(-0.45 * R, 0.1 * R);
    ctx.quadraticCurveTo(-0.5 * R, -0.5 * R, 0.05 * R, -0.5 * R);
    ctx.quadraticCurveTo(0.45 * R, -0.5 * R, 0.75 * R, -0.34 * R);
    ctx.lineTo(2.0 * R, -0.06 * R);
    ctx.quadraticCurveTo(2.2 * R, 0.04 * R, 2.1 * R, 0.24 * R);
    ctx.lineTo(0.75 * R, 0.33 * R);
    ctx.quadraticCurveTo(0.35 * R, 0.72 * R, -0.1 * R, 0.55 * R);
    ctx.quadraticCurveTo(-0.36 * R, 0.4 * R, -0.45 * R, 0.1 * R);
    ctx.closePath(); fillInk(ctx, bone, ink, 0.09 * R);
    ctx.fillStyle = ink; ctx.beginPath(); ellipse(ctx, 0.36 * R, -0.18 * R, 0.21 * R, 0.16 * R, -0.25); ctx.fill();
    ctx.fillStyle = G(0.8); ctx.beginPath(); circle(ctx, 0.45 * R, -0.18 * R, 0.055 * R); ctx.fill(); // the spark he put in it
    ctx.strokeStyle = ink; ctx.lineWidth = 0.07 * R; ctx.beginPath(); ctx.moveTo(1.3 * R, 0.02 * R); ctx.lineTo(1.95 * R, 0.08 * R); ctx.stroke();
    ctx.lineWidth = 0.05 * R; ctx.beginPath(); for (let i = 0; i < 3; i++) { const x = (1.75 + i * 0.1) * R; ctx.moveTo(x, 0.16 * R); ctx.lineTo(x, 0.27 * R); } ctx.stroke();
    ctx.beginPath(); ctx.moveTo(1.45 * R, -0.2 * R); ctx.lineTo(1.4 * R, 0.36 * R); ctx.moveTo(0.05 * R, -0.5 * R); ctx.lineTo(0.0, 0.5 * R);
    ctx.strokeStyle = ink; ctx.lineWidth = 0.14 * R; ctx.stroke(); ctx.strokeStyle = bone; ctx.lineWidth = 0.05 * R; ctx.stroke();
    ctx.beginPath(); circle(ctx, 1.6 * R, 0.38 * R, 0.1 * R); ctx.strokeStyle = ink; ctx.lineWidth = 0.09 * R; ctx.stroke(); ctx.strokeStyle = bone; ctx.lineWidth = 0.04 * R; ctx.stroke();
  }
  RIG.kingBeast = (ctx, r, P, a, e) => {
    upright(ctx, a);
    ctx.translate(0, -(a.bob || 0)); // it carries its own gait
    const sk = solveSteed(a, e), ink = P.detail, bone = P.fill, dim = G(0.6), t = sk.t, { pel, sho, mid, rv, at } = sk;
    // the tail: three strands of hair along its vertebrae, fanning out
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const pts = sk.tail.map((p, i) => { const u = i / (sk.tail.length - 1); return [p[0] + (k - 1) * 0.04 * r * u, p[1] + (k - 1) * 0.09 * r * u + Math.sin(t * 3 + k * 2 + i) * 0.025 * r * u]; });
      const end = pts[pts.length - 1], pr = pts[pts.length - 2];
      pts.push([end[0] + (end[0] - pr[0]) * (0.6 + 0.2 * k), end[1] + (end[1] - pr[1]) * (0.6 + 0.2 * k) + 0.08 * r]);
      ribbonPath(ctx, pts, 0.11 * r, 0.02 * r);
    }
    ctx.fillStyle = G(0.24); ctx.fill(); ctx.strokeStyle = bone; ctx.lineWidth = 0.025 * r; ctx.stroke();
    hoofLegs(ctx, sk.legs, true, dim, ink, 0.085 * r, r);
    // the barrel: dark inside, the ribs over it, the spine along its top, the breastbone below
    const back = at(pel, rv(-0.25 * r, -0.04 * r)), top = at(mid, rv(0, -0.14 * r)), front = at(sho, rv(0.12 * r, -0.08 * r));
    const ch1 = at(sho, rv(0.44 * r, 0.12 * r)), ch2 = at(sho, rv(0.3 * r, 0.52 * r)), be = at(mid, rv(0, 0.8 * r)), fl = at(pel, rv(0.1 * r, 0.42 * r)), fc = at(pel, rv(-0.32 * r, 0.3 * r));
    ctx.beginPath(); ctx.moveTo(back[0], back[1]); ctx.quadraticCurveTo(top[0], top[1], front[0], front[1]); ctx.quadraticCurveTo(ch1[0], ch1[1], ch2[0], ch2[1]);
    ctx.quadraticCurveTo(be[0], be[1], fl[0], fl[1]); ctx.quadraticCurveTo(fc[0], fc[1], back[0], back[1]); ctx.closePath();
    ctx.fillStyle = G(0.14); ctx.fill();
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const q = quadPt(back, top, front, 0.28 + i * 0.085), k = Math.sin(Math.PI * (0.25 + i / 9));
      const cq = at(q, rv(0.16 * r, 0.3 * r * k)), eq = at(q, rv((-0.06 + i * 0.03) * r, (0.38 + 0.22 * k) * r));
      ctx.moveTo(q[0], q[1]); ctx.quadraticCurveTo(cq[0], cq[1], eq[0], eq[1]);
    }
    ctx.strokeStyle = ink; ctx.lineWidth = 0.1 * r; ctx.stroke(); ctx.strokeStyle = bone; ctx.lineWidth = 0.055 * r; ctx.stroke();
    const sp = []; for (let i = 0; i <= 8; i++) sp.push(quadPt(back, top, front, i / 8));
    boneRun(ctx, bone, ink, 0.1 * r, sp);
    spines(ctx, bone, ink, back, top, front, 8, 0.1, 0.95, 0.1 * r, r);
    boneRun(ctx, bone, ink, 0.06 * r, [ch2, quadPt(ch2, be, fl, 0.3), quadPt(ch2, be, fl, 0.55)]);
    // the pelvis and the shoulder blade
    const pv = at(pel, rv(-0.04 * r, 0.0));
    ctx.beginPath(); ellipse(ctx, pv[0], pv[1], 0.3 * r, 0.13 * r, sk.pitch + 0.45); fillInk(ctx, bone, ink, 0.04 * r);
    ctx.fillStyle = ink; ctx.beginPath(); ellipse(ctx, pv[0] + 0.03 * r, pv[1] + 0.03 * r, 0.08 * r, 0.05 * r, sk.pitch + 0.45); ctx.fill();
    const sb = at(sho, rv(0.06 * r, 0.04 * r));
    ctx.beginPath(); ellipse(ctx, sb[0], sb[1], 0.28 * r, 0.1 * r, sk.pitch + 1.2); fillInk(ctx, bone, ink, 0.04 * r);
    hoofLegs(ctx, sk.legs, false, bone, ink, 0.1 * r, r);
    // the neck: dark, broad at the chest, its vertebrae along it, a thin mane of hair from the crest
    const A0 = sk.nb, C0 = sk.neckCtl, B0 = sk.head, crestW = (u) => lerp(0.46, 0.17, u) * r;
    const crest = (u) => { const q = quadPt(A0, C0, B0, u), nn = quadNorm(A0, C0, B0, u), w = crestW(u) * 0.4; return [q[0] + nn[0] * w, q[1] + nn[1] * w]; };
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) { const q = crest(i / 8); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
    for (let i = 8; i >= 0; i--) { const u = i / 8, q = quadPt(A0, C0, B0, u), nn = quadNorm(A0, C0, B0, u), w = crestW(u) * (0.6 + 0.5 * (1 - u)); ctx.lineTo(q[0] - nn[0] * w, q[1] - nn[1] * w); }
    ctx.closePath(); fillInk(ctx, G(0.14), bone, 0.05 * r);
    const nk = []; for (let i = 0; i <= 6; i++) nk.push(quadPt(A0, C0, B0, i / 6));
    boneRun(ctx, bone, ink, 0.11 * r, nk);
    ctx.beginPath(); for (let i = 1; i < 6; i++) circle(ctx, nk[i][0], nk[i][1], 0.07 * r); fillInk(ctx, bone, ink, 0.025 * r);
    const mane = []; for (let i = 0; i < 5; i++) { const q = crest(0.1 + i * 0.2); mane.push([q[0] - 0.14 * r, q[1] + 0.22 * r]); }
    const mt = stLag(sk, 'mane', mane, 2.6, 0.35, () => 0.9);
    ctx.beginPath(); for (let i = 0; i < 5; i++) { const q = crest(0.1 + i * 0.2); ribbonPath(ctx, [q, [lerp(q[0], mt[i][0], 0.5) - 0.02 * r, lerp(q[1], mt[i][1], 0.5)], mt[i]], 0.07 * r, 0.015 * r); }
    ctx.fillStyle = G(0.24); ctx.fill();
    // the King's torn cape over the croup, behind his saddle
    const cape = []; for (let i = 0; i <= 7; i++) { const u = i / 7, q = quadPt(back, top, front, lerp(0.52, 0.02, u)); cape.push([q[0] - 0.04 * r * u, q[1] + (0.5 + (i % 2) * 0.12 + 0.1 * Math.sin(u * 3)) * r]); }
    const ch = stLag(sk, 'cape', cape, 2.0, 0.3, (i) => 0.5 + 0.7 * i / 7);
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) { const q = quadPt(back, top, front, lerp(0.54, 0.0, i / 8)); if (i) ctx.lineTo(q[0], q[1] - 0.04 * r); else ctx.moveTo(q[0], q[1] - 0.04 * r); }
    for (let i = ch.length - 1; i >= 0; i--) ctx.lineTo(ch[i][0], ch[i][1]);
    ctx.closePath(); ctx.fillStyle = G(0.28); ctx.fill(); ctx.strokeStyle = bone; ctx.lineWidth = 0.04 * r; ctx.stroke();
    // the saddle cloth and the saddle, high at the cantle and the horn
    const sc0 = quadPt(back, top, front, 0.6);
    ctx.save(); ctx.translate(sc0[0], sc0[1]); ctx.rotate(sk.pitch);
    ctx.beginPath(); ctx.moveTo(-0.32 * r, 0.0); ctx.lineTo(0.34 * r, 0.0); ctx.lineTo(0.32 * r, 0.36 * r); ctx.lineTo(-0.3 * r, 0.36 * r); ctx.closePath();
    ctx.fillStyle = G(0.2); ctx.fill(); ctx.strokeStyle = bone; ctx.lineWidth = 0.035 * r; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.26 * r, 0.3 * r); ctx.lineTo(0.26 * r, 0.3 * r); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.36 * r, 0.04 * r); ctx.quadraticCurveTo(-0.42 * r, -0.22 * r, -0.3 * r, -0.22 * r); ctx.quadraticCurveTo(-0.05 * r, -0.04 * r, 0.22 * r, -0.08 * r);
    ctx.quadraticCurveTo(0.3 * r, -0.28 * r, 0.38 * r, -0.2 * r); ctx.lineTo(0.36 * r, 0.05 * r); ctx.closePath(); fillInk(ctx, bone, ink, 0.04 * r);
    ctx.restore();
    // the stirrup, hanging empty
    const sa = at(sc0, rv(0.02 * r, 0.06 * r)), sl0 = stLag(sk, 'stirrup', [at(sc0, rv(0.02 * r, 0.62 * r))], 1.6, 0.18, () => 1.2)[0];
    const sdx = sl0[0] - sa[0], sdy = Math.max(0.1 * r, sl0[1] - sa[1]), sd = Math.hypot(sdx, sdy), st = [sa[0] + sdx / sd * 0.56 * r, sa[1] + sdy / sd * 0.56 * r]; // (a strap of fixed length: never above its buckle)
    boneRun(ctx, G(0.3), ink, 0.04 * r, [sa, st]);
    ctx.beginPath(); ctx.moveTo(st[0] - 0.08 * r, st[1] + 0.1 * r); ctx.lineTo(st[0] + 0.08 * r, st[1] + 0.1 * r); ctx.lineTo(st[0], st[1]); ctx.closePath();
    ctx.strokeStyle = ink; ctx.lineWidth = 0.06 * r; ctx.stroke(); ctx.strokeStyle = bone; ctx.lineWidth = 0.03 * r; ctx.stroke();
    // the skull, and the reins loose from its bit to the saddle's horn
    const R = STEED.skull * r, hc = Math.cos(sk.headAng), hs = Math.sin(sk.headAng);
    const bx = 0.1 * r + 1.6 * R, by = -0.02 * r + 0.38 * R, bit = [sk.head[0] + bx * hc - by * hs, sk.head[1] + bx * hs + by * hc];
    const horn = at(sc0, rv(0.34 * r, -0.22 * r));
    const sag = stLag(sk, 'reins', [[(bit[0] + horn[0]) / 2, Math.max(bit[1], horn[1]) + 0.35 * r]], 1.8, 0.25, () => 1)[0];
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? bone : ink; ctx.lineWidth = (pass ? 0.025 : 0.06) * r;
      ctx.beginPath(); ctx.moveTo(bit[0], bit[1]); ctx.quadraticCurveTo(sag[0], sag[1], horn[0], horn[1]); ctx.stroke();
    }
    ctx.save(); ctx.translate(sk.head[0], sk.head[1]); ctx.rotate(sk.headAng); ctx.translate(0.1 * r, -0.02 * r);
    horseSkull(ctx, ink, bone, R, sk.jaw); ctx.restore();
    // crowned again (if it reached its crown first): the crown hangs on the saddle's horn
    if (e.recrowned) drawCrown(ctx, horn[0], horn[1] - 0.12 * r, 0.32 * r, bone, ink, 0.03 * r);
    if (sk.dz > 0.3) {
      ctx.fillStyle = bone; ctx.beginPath();
      for (let i = 0; i < 4; i++) { const an = t * 3 + i * TAU / 4, px = sk.head[0] + 0.3 * r + Math.cos(an) * 0.4 * r, py = sk.head[1] - 0.5 * r + Math.sin(an) * 0.11 * r, z = 0.08 * r * sk.dz; ctx.moveTo(px, py - z); ctx.lineTo(px + z * 0.4, py); ctx.lineTo(px, py + z); ctx.lineTo(px - z * 0.4, py); ctx.closePath(); }
      ctx.fill();
    }
  };

  // ---------------------------------------------------------------- the Necromancer
  // The lantern-bearer: a deep hood with living eyes in its dark, a long robe, a crook with a lantern
  // hung from it. He breathes (the only thing down here that does): a few puffs leave the hood now and
  // then. Poses (e.pose, set by necromancer.js): idle, walk, cast (the free hand out, a ring at its
  // palm), raise (the lantern high, the hand up), kneel; e.dying for his last breath. Drawn with his feet
  // at +r. Every pose eases in on springs; his hood's point and his ragged hem trail behind his motion,
  // and the lantern swings from its hook. The state lives on a.nk and runs on a.t.
  // His end (scene.js sets a.cine): flame (the lantern's flame, 0 = out), mine (it burns with your soul),
  // eyes (0..1 open), bow (his head sinks: extra lean), spark (0..1: your fire running down cord and crook
  // into his hand), still (no breath). His entrance (render/intro-necro.js) adds: pose (overrides e.pose),
  // kneelF (the kneel spring's Hz: he stands slower), sparkUp (0..1: his own fire climbing hand -> crook -> hook ->
  // lantern), breathPh (0..1: where his breath's cycle is; the cycle keeps that offset after). The rig leaves a.lant,
  // a.grip, a.hood and (while sparkUp runs) a.sparkAt: where the lantern hangs, where his hand holds the crook, his
  // hood's dark and the spark's head (local: feet at +r, before mirroring).
  function solveNecro(a, e) {
    const r = a.r, t = a.t;
    const nk = a.nk || (a.nk = { lt: t, ch: {}, lag: {} });
    const dt = V.clamp(t - nk.lt, 0, 0.05); nk.lt = t;
    const ch = nk.ch, cine = a.cine, pose = (cine && cine.pose) || e.pose || 'idle';
    const raise = stSpring(ch, 'ra', pose === 'raise' ? 1 : 0, 2.6, 0.7, dt), cast = stSpring(ch, 'ca', pose === 'cast' ? 1 : 0, 3.6, 0.62, dt);
    const kneel = stSpring(ch, 'kn', pose === 'kneel' ? 1 : 0, (cine && cine.kneelF) || 2.2, 0.85, dt), walk = stSpring(ch, 'wa', pose === 'walk' ? 1 : 0, 3, 1, dt);
    const dy = stSpring(ch, 'dy', e.dying ? 1 : 0, 1.2, 1, dt);
    const ph = (e.dist || 0) / (0.5 * r);
    const bob = Math.abs(Math.sin(ph)) * 0.05 * r * walk;
    const sway = Math.sin(t * 1.3) * 0.05 * r + Math.sin(ph) * 0.04 * r * walk;
    const bow = stSpring(ch, 'bw', cine ? cine.bow || 0 : 0, 2.4, 0.6, dt);
    const lean = 0.16 * walk + 0.12 * cast - 0.1 * raise + 0.25 * dy + 0.08 * kneel + bow;
    const sy = 1 - 0.3 * kneel - 0.06 * dy;
    // a point of him (×r, feet at 0): squashed as he kneels, sheared by his lean, swaying
    const Bp = (x, y) => { const hy = -y * sy; return [x * r + hy * r * lean * 0.3 + sway * hy / 3.2, y * r * sy - bob]; };
    // the crook: planted beside him; lifted high to raise; his hand on it at its middle
    const cb = Bp(0.95 + 0.1 * raise + 0.08 * cast, 0.02 - 0.95 * raise - 0.2 * cast);
    const ctop = [cb[0] + 0.05 * r * raise, cb[1] - (3.7 - 0.9 * kneel) * r];
    const grip = [lerp(cb[0], ctop[0], 0.48), lerp(cb[1], ctop[1], 0.48)];
    // the free hand: tucked at his side; out before him to cast; up high to raise
    const k1 = V.clamp(cast, 0, 1.2), k2 = V.clamp(raise, 0, 1.2), idleH = Bp(0.18, -1.25), castH = Bp(1.35, -2.1), raiseH = Bp(-0.35, -3.55);
    let hx = lerp(idleH[0], castH[0], k1), hy = lerp(idleH[1], castH[1], k1);
    hx = lerp(hx, raiseH[0], k2); hy = lerp(hy, raiseH[1], k2);
    const glow = cine && cine.flame !== undefined ? cine.flame : (1 + 0.6 * V.clamp(raise, 0, 1) + 0.3 * V.clamp(cast, 0, 1)) * (1 - 0.7 * dy) + 1.1 * (a.blaze || 0); // (a.blaze 0..1: scene.js, the King's burrow)
    const wind = [-(0.3 * walk + 0.06 * cast) * r, (-0.12 * raise + 0.04 * kneel) * r];
    const blink = ((t % 4.3) < 0.12 || (dy > 0.6 && !cine) ? 0.2 : 1) * (cine && cine.eyes !== undefined ? cine.eyes : 1);
    return { r, t, dt, bk: nk, Bp, cb, ctop, grip, hand: [hx, hy], raise, cast, dy, glow, wind, blink, sway, sy, cine };
  }
  RIG.necro = (ctx, r, P, a, e) => {
    upright(ctx, a);
    ctx.translate(0, r - (a.bob || 0)); // (his own bob: a.bob is cancelled)
    const K = solveNecro(a, e), Bp = K.Bp, t = K.t;
    const ink = P.detail, bone = P.outline || P.fill, hole = ink === G(1) ? G(0) : ink;
    let c, q;
    // the hood's point sways behind his motion; the hem's points trail and flutter
    const peak = stLag(K, 'peak', [Bp(-0.15, -3.15)], 2.4, 0.45, () => 0.35)[0];
    const hemA = [];
    for (let i = 0; i <= 7; i++) { const b = Bp(0.95 - 1.9 * i / 7, 0); hemA.push([b[0], b[1] + (i % 2 ? 0.14 : 0) * r]); }
    const hem = stLag(K, 'hem', hemA, 2.3, 0.35, () => 0.55);
    // the robe: from the hood's peak down the front, the ragged hem, up the back
    ctx.beginPath(); ctx.moveTo(peak[0], peak[1]);
    c = Bp(0.75, -2.8); q = Bp(0.55, -2.0); ctx.quadraticCurveTo(c[0], c[1], q[0], q[1]);
    c = Bp(0.7, -0.9); ctx.quadraticCurveTo(c[0], c[1], hem[0][0], hem[0][1]);
    for (let i = 1; i <= 7; i++) ctx.lineTo(hem[i][0], hem[i][1]);
    c = Bp(-0.75, -1.0); q = Bp(-0.6, -2.1); ctx.quadraticCurveTo(c[0], c[1], q[0], q[1]);
    c = Bp(-0.55, -2.95); ctx.quadraticCurveTo(c[0], c[1], peak[0], peak[1]);
    ctx.closePath();
    ctx.fillStyle = P.fill; ctx.fill();
    if (P.outline) { ctx.strokeStyle = P.outline; ctx.lineWidth = P.lw; ctx.stroke(); }
    // folds
    ctx.strokeStyle = G(0.6); ctx.lineWidth = 0.07 * r; ctx.lineCap = 'round'; ctx.beginPath();
    q = Bp(-0.2, -1.6); ctx.moveTo(q[0], q[1]); c = Bp(-0.3, -0.7); ctx.quadraticCurveTo(c[0], c[1], (hem[6][0] + hem[5][0]) / 2, hem[6][1] - 0.12 * r);
    q = Bp(0.25, -1.5); ctx.moveTo(q[0], q[1]); q = Bp(0.35, -0.1); ctx.lineTo(q[0], q[1]); ctx.stroke();
    // the hood's dark, and his eyes: living, they glint (and close, now and then)
    const hc = Bp(0.28, -2.45), look = K.sway * 0.3, er = 0.05 * r, b = K.blink;
    a.hood = hc;
    ctx.fillStyle = hole; ctx.beginPath(); ctx.ellipse(hc[0], hc[1], 0.3 * r, 0.36 * r * K.sy, 0.2, 0, TAU); ctx.fill();
    if (b > 0.05) {
      ctx.fillStyle = K.dy > 0.5 ? G(0.5) : G(1); ctx.beginPath();
      // (nearly shut, each is a flat bar: an ellipse that thin is a slow path in Firefox)
      if (b < 0.6) { const h = Math.max(0.02 * r, er * b * 1.6); ctx.rect(hc[0] + 0.12 * r + look - er, hc[1] - 0.04 * r - h / 2, 2 * er, h); ctx.rect(hc[0] - 0.06 * r + look - er, hc[1] - 0.02 * r - h / 2, 2 * er, h); }
      else { ellipse(ctx, hc[0] + 0.12 * r + look, hc[1] - 0.04 * r, er, er * b, 0); ellipse(ctx, hc[0] - 0.06 * r + look, hc[1] - 0.02 * r, er, er * b, 0); }
      ctx.fill();
    }
    // the crook and its hook; the lantern swings from it
    const top = K.ctop, hk = [top[0] + 0.5 * r, top[1] - 0.25 * r];
    ctx.strokeStyle = bone; ctx.lineWidth = 0.12 * r;
    ctx.beginPath(); ctx.moveTo(K.cb[0], K.cb[1]); ctx.lineTo(top[0], top[1]); ctx.quadraticCurveTo(top[0] + 0.1 * r, top[1] - 0.5 * r, hk[0], hk[1]); ctx.stroke();
    const L = stLag(K, 'lant', [[hk[0], hk[1] + 0.5 * r]], 1.3, 0.12, () => 1.4)[0];
    const ldx = L[0] - hk[0], ldy = Math.max(0.1 * r, L[1] - hk[1]), ld = Math.hypot(ldx, ldy), lx = hk[0] + ldx / ld * 0.5 * r, ly = hk[1] + ldy / ld * 0.5 * r; // (a fixed cord: it swings)
    ctx.lineWidth = 0.05 * r; ctx.beginPath(); ctx.moveTo(hk[0], hk[1]); ctx.lineTo(lx, ly - 0.25 * r); ctx.stroke();
    // the lantern: a dark cage, its roof, its flame, and a ring of its light
    ctx.fillStyle = hole; ctx.lineWidth = 0.06 * r;
    ctx.beginPath(); ctx.rect(lx - 0.2 * r, ly - 0.25 * r, 0.4 * r, 0.5 * r); ctx.fill(); ctx.moveTo(lx, ly - 0.25 * r); ctx.lineTo(lx, ly + 0.25 * r); ctx.stroke();
    const g = K.glow, f = 1 + 0.18 * Math.sin(t * 13) + 0.1 * Math.sin(t * 7.3), sz = 0.14 * r * Math.min(1.5, g), fy = ly + 0.18 * r;
    const al = a.lant || (a.lant = [0, 0]); al[0] = lx; al[1] = ly; a.grip = K.grip;
    const mine = K.cine && K.cine.mine;
    ctx.fillStyle = bone; ctx.beginPath();
    ctx.moveTo(lx - 0.26 * r, ly - 0.28 * r); ctx.lineTo(lx, ly - 0.42 * r); ctx.lineTo(lx + 0.26 * r, ly - 0.28 * r); ctx.closePath();
    if (g > 0.03 && !mine) { ctx.moveTo(lx, fy - sz * 1.9 * f); ctx.quadraticCurveTo(lx + sz * 0.9, fy - sz * 0.4, lx, fy); ctx.quadraticCurveTo(lx - sz * 0.9, fy - sz * 0.4, lx, fy - sz * 1.9 * f); }
    ctx.fill();
    if (mine && g > 0.03) {
      // your soul in his lantern: the spirit's own flame, small (light outer, dark inner, light core)
      const fs = 0.016 * r * Math.min(2.2, g);
      ctx.save(); ctx.translate(lx, ly + 0.05 * r); ctx.scale(fs, fs);
      flamePath(ctx, 10, a, 0, 0, t); ctx.fillStyle = bone; ctx.fill();
      ctx.scale(0.55, 0.55); flamePath(ctx, 10, a, 0, 0, t + 3.3); ctx.fillStyle = hole; ctx.fill();
      ctx.fillStyle = bone; ctx.beginPath(); circle(ctx, 0, 0, 4.2 * (1 + 0.15 * Math.sin(t * 9))); ctx.fill();
      ctx.restore();
    }
    if (g > 0.5) { ctx.strokeStyle = G(0.5); ctx.lineWidth = 0.04 * r; ctx.beginPath(); circle(ctx, lx, ly, 0.55 * r * g); ctx.stroke(); }
    // your fire runs down the cord and the crook into his hand
    const spk = K.cine ? K.cine.spark : -1;
    if (spk >= 0 && spk <= 1) {
      const pts = [[lx, ly], hk, top, K.grip], L = [0];
      for (let i = 1; i < 4; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      ctx.fillStyle = bone; ctx.beginPath();
      for (let j = 0; j < 5; j++) {
        const d = V.clamp(spk * L[3] - j * 3, 0, L[3]);
        let i = 1; while (i < 3 && L[i] < d) i++;
        const k = (d - L[i - 1]) / ((L[i] - L[i - 1]) || 1), px = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, py = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k;
        circle(ctx, px, py, r * (0.16 - j * 0.025));
      }
      ctx.fill();
    }
    // his entrance: his own fire climbs the other way, up from his hand, the crook, round the hook, down the cord
    const spu = K.cine ? K.cine.sparkUp : -1;
    if (spu >= 0 && spu <= 1) {
      const pts = [K.grip, top, hk, [lx, ly]], L = [0];
      for (let i = 1; i < 4; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const sa = a.sparkAt || (a.sparkAt = [0, 0]);
      ctx.fillStyle = bone; ctx.beginPath();
      for (let j = 0; j < 5; j++) {
        const d = V.clamp(spu * L[3] - j * 3, 0, L[3]);
        let i = 1; while (i < 3 && L[i] < d) i++;
        const k = (d - L[i - 1]) / ((L[i] - L[i - 1]) || 1), px = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, py = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k;
        if (!j) { sa[0] = px; sa[1] = py; }
        circle(ctx, px, py, r * (0.16 - j * 0.025));
      }
      ctx.fill();
    }
    // the hand on the crook, and (casting, raising) the other hand out, a ring at its palm
    ctx.strokeStyle = bone; ctx.lineWidth = 0.26 * r; ctx.lineCap = 'round';
    q = Bp(0.4, -1.95); ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(K.grip[0], K.grip[1]); ctx.stroke();
    const out = Math.min(1, Math.max(V.clamp(K.cast, 0, 1), V.clamp(K.raise, 0, 1)));
    if (out > 0.15) {
      q = Bp(-0.1, -2.0);
      const ex = lerp(q[0], K.hand[0], out), ey = lerp(q[1], K.hand[1], out);
      if (Math.hypot(ex - q[0], ey - q[1]) > 1.5) { ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(ex, ey); ctx.stroke(); }   // never a near-zero round-capped line
      if (out > 0.4) { ctx.strokeStyle = G(0.85); ctx.lineWidth = 0.05 * r; ctx.beginPath(); circle(ctx, K.hand[0], K.hand[1], Math.round((0.3 + 0.06 * Math.sin(t * 20)) * r * out * 2) / 2); ctx.stroke(); }
    }
    // his breath: a few puffs leaving the hood every couple of seconds, drifting up and away
    // (his entrance sets where the cycle is, cine.breathPh, so his first puff leaves as he stands; it keeps the offset)
    if (K.cine && K.cine.breathPh !== undefined) K.bk.bo = K.cine.breathPh * 2.4 - t;
    const bo = K.bk.bo, ph = bo === undefined ? (t % 2.4) / 2.4 : ((((t + bo) % 2.4) + 2.4) % 2.4) / 2.4;
    if (ph < 0.55 && !(K.cine && K.cine.still)) {
      const u = ph / 0.55, mx = hc[0] + 0.3 * r, my = hc[1] + 0.15 * r;
      for (let i = 0; i < 3; i++) {
        const k = u - i * 0.12; if (k <= 0) continue;
        ctx.fillStyle = G((e.dying ? 0.45 : 0.75) * (1 - k));
        ctx.beginPath(); circle(ctx, mx + (0.3 + k * 1.1) * r, my - k * 0.8 * r, (0.1 + k * 0.25) * r); ctx.fill();
      }
    }
  };

  // a crown glyph, upright on screen (over a royal's head, on a royal husk, and the King's fallen crown)
  function drawCrown(ctx, x, y, w, fill, line, lw) {
    const h = w * 0.62;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y + h / 2);
    ctx.lineTo(x - w / 2, y - h / 2);
    ctx.lineTo(x - w / 4, y);
    ctx.lineTo(x, y - h * 0.7);
    ctx.lineTo(x + w / 4, y);
    ctx.lineTo(x + w / 2, y - h / 2);
    ctx.lineTo(x + w / 2, y + h / 2);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (line) { ctx.strokeStyle = line; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
  }

  // flame for spirit / hollow: noise-displaced, stretched against velocity
  function flamePath(ctx, r, a, vx, vy, t) {
    const n = 14;
    const sp = Math.sqrt(vx * vx + vy * vy);
    const ang = sp > 5 ? Math.atan2(-vy, -vx) : -Math.PI / 2; // tail points opposite to motion (or up when still)
    const stretch = 1.5 + Math.min(1.6, sp / 220);
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * TAU;
      const d = Math.cos(th - ang);
      let rr = r * (1 + Math.max(0, d) * Math.max(0, d) * (stretch - 1));
      rr *= 1 + 0.14 * PZ.noise1(t * 7 + i * 3.1) * (0.4 + Math.max(0, d));
      const x = Math.cos(th) * rr, y = Math.sin(th) * rr;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  // ---------------------------------------------------------------- main draw
  // style: { fill, detail, outline, lw, glyphScale }
  function draw(ctx, a, e, P, U) {
    const r = a.r;
    const body = e.body;
    // secondary chains first (world space, behind body)
    if (a.chain && body !== 'spirit' && body !== 'hollow') {
      const c = CHAINS[body];
      const col = body === 'phantom' || body === 'shade' ? P.fill : (P.outline || P.fill);
      if (body === 'leech') {
        ctx.fillStyle = P.fill; if (P.outline) { ctx.strokeStyle = P.outline; ctx.lineWidth = P.lw; }
        for (let i = a.chain.n - 1; i >= 1; i--) {
          const rr = r * (0.9 - i * 0.14);
          ctx.beginPath(); circle(ctx, a.chain.x[i], a.chain.y[i], rr);
          ctx.fill(); if (P.outline) ctx.stroke();
        }
      } else if (body === 'lancer' || body === 'twin') {
        // pennant: filled ribbon
        ctx.fillStyle = col;
        ctx.beginPath();
        const ch = a.chain;
        ctx.moveTo(ch.x[0], ch.y[0]);
        for (let i = 1; i < ch.n; i++) ctx.lineTo(ch.x[i], ch.y[i] - (1 - i / ch.n) * r * 0.45);
        for (let i = ch.n - 1; i >= 0; i--) ctx.lineTo(ch.x[i], ch.y[i] + (1 - i / ch.n) * r * 0.2);
        ctx.fill();
      } else {
        if (body === 'bomb') drawFuse(ctx, a, P, r, col);
        else drawChain(ctx, a, P, c[5] * r * 1.2, c[5] * r * 0.3, col);
      }
    }

    if (body === 'spirit' || body === 'hollow') { drawFlame(ctx, a, e, P, U); return; }

    const rig = RIG[body];
    if (!rig) return;
    ctx.save();
    ctx.translate(a.x + (a.rx ? a.rx.y : 0), a.y + (a.bob || 0) + (a.ry ? a.ry.y : 0));
    const ax = a.axis;
    const s = a.stretch.y;
    ctx.rotate(ax);
    if (body !== 'bomb' && !UPRIGHT[body]) ctx.scale(s, 1 / Math.max(0.6, s)); // bone (and a standing figure) doesn't stretch
    ctx.translate(a.off.y, 0);
    ctx.rotate(-ax);
    ctx.rotate(a.facing.y + a.lean.y);
    const pop = a.pop.y * (P.scale || 1);
    ctx.scale(pop, pop);
    ctx.lineJoin = 'round';
    rig(ctx, r, P, a, e);
    ctx.restore();
  }

  function drawFlame(ctx, a, e, P, U) {
    const r = a.r;
    const ch = a.chain;
    // trail ribbon of shrinking circles
    if (ch) {
      ctx.fillStyle = P.trail || P.fill;
      for (let i = ch.n - 1; i >= 1; i--) {
        const k = 1 - i / ch.n, cr = r * 0.55 * k * k;
        if (cr < 0.5) continue; // (a speck of a circle is a slow path in Firefox)
        ctx.beginPath(); circle(ctx, ch.x[i], ch.y[i], cr); ctx.fill();
      }
    }
    ctx.save();
    ctx.translate(a.x + (a.rx ? a.rx.y : 0), a.y + (a.ry ? a.ry.y : 0));
    const s = a.pop.y * (P.scale || 1);
    ctx.scale(s, s);
    flamePath(ctx, r, a, e.vx, e.vy, a.t);
    ctx.fillStyle = P.fill; ctx.fill();
    if (P.outline) { ctx.strokeStyle = P.outline; ctx.lineWidth = P.lw; ctx.stroke(); }
    // inner flame + core
    ctx.scale(0.55, 0.55);
    flamePath(ctx, r, a, e.vx * 0.7, e.vy * 0.7, a.t + 3.3);
    ctx.fillStyle = P.detail; ctx.fill();
    ctx.fillStyle = P.fill;
    ctx.beginPath(); circle(ctx, 0, 0, r * 0.42 * (1 + 0.15 * Math.sin(a.t * 9))); ctx.fill();
    ctx.restore();
  }

  // Draw a small soul flame (used inside player hosts)
  function drawSoul(ctx, x, y, r, t, color) {
    ctx.save();
    ctx.translate(x, y);
    const a = { t };
    flamePath(ctx, r, a, 0, 0, t);
    ctx.fillStyle = color; ctx.fill();
    ctx.restore();
  }

  PZ.Rigs = { createAnim, updateAnim, draw, drawSoul, drawCrown, G, GRAY, attackProgress, CHAINS, flamePath, heavyChain, grapnel, diggerHand, bomb, UPRIGHT };
})();
