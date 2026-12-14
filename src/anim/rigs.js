// Procedural vector rigs. Every body is a few shapes animated by springs:
// squash & stretch along motion, anticipation / strike / follow-through, lean, distance-driven bob,
// and Verlet secondary motion for tails, pennants, fuses and wisps.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const TAU = Math.PI * 2;
  const BOMB_NECK = 0.38; // the bomber's neck leans this far right of straight up (rad)
  const UPRIGHT = { waking: true, still: true, kingRisen: true, kingBeast: true, necro: true }; // drawn standing up on screen, mirrored to face left or right

  const GRAY = [];
  for (let i = 0; i <= 255; i++) GRAY.push('rgb(' + i + ',' + i + ',' + i + ')');
  const G = (v) => GRAY[Math.max(0, Math.min(255, (v * 255) | 0))];

  // chain configuration per body: [count, segment (×r), root offset x (×r), damping, stiffness, width]
  const CHAINS = {
    rat: [6, 0.42, -1.05, 0.9, 0.06, 0.16],
    hound: [4, 0.4, -1.2, 0.88, 0.12, 0.2],
    lancer: [5, 0.38, -0.55, 0.86, 0.05, 0.5],
    bomber: [5, 0.26, -0.8, 0.7, 0.55, 0.1], // a stiff fuse cord: it sways a little, never wags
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
    if (e.state === 'windup') {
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
    if (e.body === 'bomber' && e.state === 'windup') a.swell = p; else a.swell *= Math.exp(-dt * 8);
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
    a.bob = Math.sin((e.dist / (r * 2.4)) * Math.PI) * 0.07 * r * Math.min(1, frac);
    if (a.flash > 0) a.flash -= dt;
    if (a.chain) {
      const c = CHAINS[e.body];
      const fa = a.facing.y;
      const ca = Math.cos(fa), sa = Math.sin(fa);
      let rx = x + ca * c[2] * r, ry = y + sa * c[2] * r;
      let dx = -ca, dy = -sa;
      if (e.body === 'bomber') { // the fuse leaves the bomb's neck (upright on screen) and curls up and away from its heading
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

  // The bomber's fuse: a thick rope with its twist marked along it, burning down toward the bomb as it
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
  RIG.bomber = (ctx, r, P, a, e) => {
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
    for (const sx of [-1, 1]) { // slanted, glaring sockets
      ctx.moveTo(sx * 0.05 * r, 0); ctx.lineTo(sx * 0.38 * r, -0.2 * r);
      ctx.quadraticCurveTo(sx * 0.4 * r, 0.14 * r, sx * 0.21 * r, 0.15 * r);
      ctx.quadraticCurveTo(sx * 0.05 * r, 0.14 * r, sx * 0.05 * r, 0);
    }
    ctx.moveTo(0, 0.17 * r); ctx.lineTo(-0.06 * r, 0.28 * r); ctx.lineTo(0.06 * r, 0.28 * r); ctx.closePath();
    for (const x of [-0.1, 0.1]) ctx.rect(x * r - 0.03 * r, 0.38 * r, 0.06 * r, 0.16 * r);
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
  // Both are drawn upright on screen (like the bomber) and mirrored to face left or right: a reaper reads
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
  RIG.waking = (ctx, r, P, a, e) => {
    upright(ctx, a);
    const ink = P.detail, bone = P.outline || P.fill, t = a.t;
    const hole = ink === G(1) ? G(0) : ink; // a face's dark stays dark, even in inverted colours
    const sp = Math.min(1, Math.hypot(e.vx, e.vy) / Math.max(1, e.speed));
    // the pose: idle, reared, swung, and back
    let pose = REAP_IDLE, tilt = 0.06 * sp;
    if (e.atk && e.state === 'windup') { const k = V.ease.outCubic(attackProgress(e)); pose = lerpPose(REAP_IDLE, REAP_RAISED, k); tilt = -0.12 * k; }
    else if (e.atk && e.state === 'strike') { pose = REAP_SWUNG; tilt = 0.16; }
    else if (e.atk && e.state === 'recover') { const k = V.ease.outCubic(V.clamp(e.st / Math.max(0.01, e.atk.recover), 0, 1)); pose = lerpPose(REAP_SWUNG, REAP_IDLE, k); tilt = 0.16 * (1 - k); }
    if (e.state === 'strike' && e.atk && e.atk.kind === 'arc' && e.atk.half > 3) ctx.scale(Math.cos(t * 30), 1); // the reap: it whirls
    // it floats: a slow hover, and it leans into its blows from the hem
    ctx.translate(0, Math.sin(t * 2.4) * 0.06 * r - 0.1 * r);
    ctx.translate(0, 1.1 * r); ctx.rotate(tilt); ctx.translate(0, -1.1 * r);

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
  RIG.still = (ctx, r, P, a, e) => {
    upright(ctx, a);
    const ink = P.detail, bone = P.outline || P.fill, stone = !!e.frozen;
    const hole = ink === G(1) ? G(0) : ink;
    const reach = e.grabT > 0 ? Math.min(1, e.grabT / 0.55) : 0;
    // which way the hands go, in this mirrored space: toward you, tipped up or down the screen
    const fy = Math.sin(e.facing), fx = Math.abs(Math.cos(e.facing));
    const aim = V.clamp(Math.atan2(fy, fx), -1.0, 1.0);
    ctx.translate(0, -0.12 * r);
    const arm = (sx, sy, ext, lift) => {
      const L = (1.1 + 0.8 * ext) * r, an = aim + lift;
      const ex = sx + Math.cos(an) * L * 0.48, ey = sy + Math.sin(an) * L * 0.48 + 0.1 * r;
      const hx = sx + Math.cos(an) * L, hy = sy + Math.sin(an) * L;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); limb(ctx, P, 0.15 * r, ink);
      claws(ctx, P, ink, r, hx, hy, Math.atan2(hy - ey, hx - ex), 0.14 + 0.2 * reach, (0.5 + 0.12 * reach) * r, 0.5 - 0.4 * reach);
    };
    if (!stone) arm(0.08 * r, -0.92 * r, reach * 0.9, -0.14); // the far arm, behind the veil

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
      arm(0.02 * r, -0.78 * r, reach, 0.1); // the near arm
    } else {
      // both hands pressed over the face, the long fingers up over the brow
      for (const [sx, sy, hx, hy] of [[0.12, -0.9, 0.22, -1.24], [-0.02, -0.78, 0.38, -1.2]]) {
        ctx.beginPath(); ctx.moveTo(sx * r, sy * r); ctx.lineTo(0.5 * r, -0.72 * r); ctx.lineTo(hx * r, hy * r); limb(ctx, P, 0.15 * r, ink);
        claws(ctx, P, ink, r, hx * r, hy * r, -Math.PI / 2 - 0.15, 0.12, 0.42 * r, -0.25);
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

  RIG.mother = (ctx, r, P, a, e) => {
    ctx.beginPath(); circle(ctx, 0, 0, r); paint(ctx, P);
    // crown of bone spikes
    ctx.beginPath();
    const n = 11;
    for (let i = 0; i < n; i++) {
      const an = Math.PI * 0.5 + (i / (n - 1) - 0.5) * Math.PI * 1.4 + Math.PI / 2;
      const b = 0.92 * r;
      ctx.moveTo(Math.cos(an - 0.09) * b, Math.sin(an - 0.09) * b);
      ctx.lineTo(Math.cos(an) * (1.38 + 0.1 * Math.sin(a.t * 3 + i)) * r, Math.sin(an) * (1.38 + 0.1 * Math.sin(a.t * 3 + i)) * r);
      ctx.lineTo(Math.cos(an + 0.09) * b, Math.sin(an + 0.09) * b);
    }
    paint(ctx, P);
    // ribs
    ctx.strokeStyle = P.detail; ctx.lineWidth = 0.07 * r; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) { const yy = i * 0.22 * r; ctx.moveTo(-0.55 * r, yy); ctx.quadraticCurveTo(0, yy + 0.14 * r * Math.sign(i || 1), 0.55 * r, yy); }
    ctx.moveTo(-0.62 * r, 0); ctx.lineTo(0.62 * r, 0);
    ctx.stroke();
    ctx.fillStyle = P.detail; ctx.beginPath(); circle(ctx, 0.62 * r, -0.36 * r, 0.12 * r); circle(ctx, 0.62 * r, 0.36 * r, 0.12 * r); ctx.fill();
  };

  // ---------------------------------------------------------------- the Bone King
  // Three bodies, one skull. Each is a handful of batched paths (no nested rigs, no gradients): the final
  // fight draws them every frame alongside a full court, so they stay as cheap as a brute.
  // a skull seen from above, crowned: (hx, 0) is its centre, R its radius, facing +x
  function kingSkull(ctx, hx, R, P, a, crowned) {
    ctx.beginPath(); circle(ctx, hx, 0, R); paint(ctx, P);
    ctx.fillStyle = P.detail;
    ctx.beginPath();
    ellipse(ctx, hx + 0.5 * R, -0.36 * R, 0.24 * R, 0.2 * R, 0.3); ellipse(ctx, hx + 0.5 * R, 0.36 * R, 0.24 * R, 0.2 * R, -0.3);
    ctx.moveTo(hx + 0.82 * R, 0); ctx.lineTo(hx + 0.98 * R, -0.08 * R); ctx.lineTo(hx + 0.98 * R, 0.08 * R); ctx.closePath();
    ctx.fill();
    if (!crowned) return;
    // the crown: a band of bone and seven tines, seen from above
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const an = (i / 7) * TAU + 0.2, b = 0.95 * R, tip = (1.5 + 0.06 * Math.sin(a.t * 2 + i)) * R;
      ctx.moveTo(hx + Math.cos(an - 0.2) * b, Math.sin(an - 0.2) * b);
      ctx.lineTo(hx + Math.cos(an) * tip, Math.sin(an) * tip);
      ctx.lineTo(hx + Math.cos(an + 0.2) * b, Math.sin(an + 0.2) * b);
    }
    ctx.fillStyle = P.outline || P.fill; ctx.fill();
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
    // the scepter: raised and burning while he casts
    const cast = kind === 'cast' ? prog : 0;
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
    kingSkull(ctx, -0.12 * r, 0.36 * r, P, a, true);
  };

  // ---- the King standing: the bone knight (risen) and the beast of bone, drawn side-on like the twins
  // a run of bones through pts (x0, y0, x1, y1, ...): the ink under, the bone over
  function bones(ctx, P, ink, w, pts) {
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = ink; ctx.lineWidth = w * 1.6; ctx.stroke();
    ctx.strokeStyle = P.fill; ctx.lineWidth = w; ctx.stroke();
  }
  function inked(ctx, P, ink, lw) { ctx.fillStyle = P.fill; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke(); }
  // a skull side-on, facing +x, (x, y) the cranium's centre. jaw: 0 shut .. 1 wide; crown: 0 none, 1 worn, 2 askew
  function sideSkull(ctx, P, ink, x, y, R, jaw, crown, long) {
    const L = long ? 1.6 : 1;
    ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.9, 0, 0, TAU);
    ctx.moveTo(x + 0.2 * R, y + 0.25 * R); ctx.lineTo(x + 0.95 * R * L, y + 0.3 * R); ctx.lineTo(x + 0.92 * R * L, y + 0.68 * R); ctx.lineTo(x + 0.2 * R, y + 0.72 * R); ctx.closePath();
    inked(ctx, P, ink, 0.08 * R);
    ctx.fillStyle = P.fill; ctx.beginPath(); ctx.ellipse(x, y, R * 0.94, R * 0.84, 0, 0, TAU); ctx.fill(); // hides the seam
    ctx.fillStyle = ink; ctx.beginPath(); ctx.ellipse(x + 0.42 * R * (long ? 1.25 : 1), y + 0.02 * R, 0.26 * R, 0.3 * R, -0.15, 0, TAU);
    ctx.moveTo(x + 0.82 * R * L, y + 0.32 * R); ctx.lineTo(x + 0.95 * R * L, y + 0.48 * R); ctx.lineTo(x + 0.78 * R * L, y + 0.5 * R); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 0.05 * R; ctx.beginPath();
    for (let i = 0; i < 5; i++) { const tx = x + (0.35 + i * 0.13) * R * L; ctx.moveTo(tx, y + 0.6 * R); ctx.lineTo(tx, y + 0.72 * R); }
    ctx.stroke();
    // the jaw, hinged under the ear
    const ja = 0.08 + jaw * 0.75, hx = x - 0.05 * R, hy = y + 0.6 * R, c = Math.cos(ja), sn = Math.sin(ja);
    const J = (u, v) => [hx + u * c - v * sn, hy + u * sn + v * c];
    let q;
    ctx.beginPath();
    q = J(-0.1 * R, -0.1 * R); ctx.moveTo(q[0], q[1]); q = J(0.95 * R * L, 0.05 * R); ctx.lineTo(q[0], q[1]);
    q = J(0.9 * R * L, 0.3 * R); ctx.lineTo(q[0], q[1]); q = J(0.05 * R, 0.32 * R); ctx.lineTo(q[0], q[1]); ctx.closePath();
    inked(ctx, P, ink, 0.08 * R);
    ctx.lineWidth = 0.05 * R; ctx.beginPath();
    for (let i = 0; i < 5; i++) { const tx = (0.35 + i * 0.13) * R * L; q = J(tx, 0.02 * R); ctx.moveTo(q[0], q[1]); q = J(tx, 0.13 * R); ctx.lineTo(q[0], q[1]); }
    ctx.stroke();
    if (!crown) return;
    ctx.save(); ctx.translate(x - 0.05 * R, y - 0.62 * R); ctx.rotate(crown === 2 ? -0.5 : -0.08);
    if (crown === 2) ctx.translate(-0.3 * R, -0.1 * R);
    ctx.beginPath();
    ctx.moveTo(-0.72 * R, 0.12 * R); ctx.lineTo(0.72 * R, 0.12 * R); ctx.lineTo(0.72 * R, -0.16 * R);
    for (let i = 4; i >= 0; i--) { const tx = (-0.72 + i * 0.36) * R; ctx.lineTo(tx + 0.18 * R, -0.16 * R); ctx.lineTo(tx, (i % 2 ? -0.6 : -0.82) * R); ctx.lineTo(tx - 0.18 * R, -0.16 * R); }
    ctx.lineTo(-0.72 * R, -0.16 * R); ctx.closePath();
    inked(ctx, P, ink, 0.08 * R);
    ctx.lineWidth = 0.06 * R; ctx.beginPath(); ctx.moveTo(-0.7 * R, -0.03 * R); ctx.lineTo(0.7 * R, -0.03 * R); ctx.stroke();
    ctx.restore();
  }
  // a greatsword side-on from a hilt at (x, y), the blade along th
  function sideSword(ctx, P, ink, r, x, y, th, L) {
    const c = Math.cos(th), s = Math.sin(th), nx = -s, ny = c, w = 0.1 * r;
    bones(ctx, P, ink, 0.07 * r, [x - c * 0.42 * r, y - s * 0.42 * r, x, y]);
    ctx.beginPath(); circle(ctx, x - c * 0.46 * r, y - s * 0.46 * r, 0.08 * r); inked(ctx, P, ink, 0.03 * r);
    ctx.beginPath();
    ctx.moveTo(x + nx * w, y + ny * w);
    ctx.lineTo(x + c * L * 0.85 + nx * w * 0.8, y + s * L * 0.85 + ny * w * 0.8);
    ctx.lineTo(x + c * L, y + s * L);
    ctx.lineTo(x + c * L * 0.85 - nx * w * 0.8, y + s * L * 0.85 - ny * w * 0.8);
    ctx.lineTo(x - nx * w, y - ny * w); ctx.closePath();
    inked(ctx, P, ink, 0.04 * r);
    ctx.lineWidth = 0.03 * r; ctx.beginPath(); ctx.moveTo(x + c * 0.15 * r, y + s * 0.15 * r); ctx.lineTo(x + c * L * 0.7, y + s * L * 0.7); ctx.stroke();
    bones(ctx, P, ink, 0.09 * r, [x + nx * 0.32 * r, y + ny * 0.32 * r, x - nx * 0.32 * r, y - ny * 0.32 * r]);
  }
  // an arm from the shoulder to the grip, the elbow bent down and out
  function sideArm(ctx, P, ink, r, sx, sy, hx, hy, w, bend) {
    const mx = (sx + hx) / 2, my = (sy + hy) / 2, dx = hx - sx, dy = hy - sy, L = Math.hypot(dx, dy) || 1;
    const k = Math.max(0, 0.95 * r - L * 0.5) * (bend || 1);
    bones(ctx, P, ink, w, [sx, sy, mx - dy / L * k * 0.2 + 0.05 * r, my + Math.abs(dx / L) * k * 0.5, hx, hy]);
  }
  function lerpN(A, B, k) { const o = []; for (let i = 0; i < A.length; i++) o.push(A[i] + (B[i] - A[i]) * k); return o; }
  // how far through its current state an attacker is (0..1)
  function stateProgress(e) {
    if (!e.atk) return 0;
    if (e.state === 'windup') return attackProgress(e);
    if (e.state === 'strike') return V.clamp(e.st / Math.max(0.01, e.atk.strike), 0, 1);
    if (e.state === 'recover') return V.clamp(e.st / Math.max(0.01, e.atk.recover), 0, 1);
    return 0;
  }

  // RISEN: the bone knight. Plate over bone, spiked pauldrons, a dark torn cape, a crowned skull, and the
  // greatsword that writes his sentence. Poses: [grip x, grip y, blade angle, lean, step, jaw] (×r; angle
  // 0 = the way he faces, +π/2 = down the screen)
  const KP = {
    idle: [0.5, -0.15, 1.05, 0, 0, 0], cutUp: [-0.15, -1.05, -2.3, -0.08, 0, 0.3], cutDown: [0.75, -0.3, 0.55, 0.12, 1, 0],
    ctrLow: [-0.25, 0.15, 2.5, 0.05, 0, 0], ctrUp: [0.75, -0.95, -0.7, -0.06, 0.6, 0], cleaveUp: [0.05, -1.35, -1.55, -0.12, 0, 0.5],
    cleaveDown: [0.85, -0.15, 0.35, 0.2, 1, 0], thrustBack: [-0.35, -0.55, 0.05, -0.1, 0, 0.2], thrustOut: [0.95, -0.55, 0.0, 0.15, 1.2, 0],
    plant: [0.6, -0.35, 1.5, -0.1, 0, 0.8], broken: [0.35, 0.15, 1.35, -0.18, 0, 0.6],
  };
  // each pattern: [pose it winds up from, pose it winds up to, pose it strikes to]
  const KSEQ = {
    cut: ['idle', 'cutUp', 'cutDown'], counter: ['cutDown', 'ctrLow', 'ctrUp'], cleave: ['ctrUp', 'cleaveUp', 'cleaveDown'],
    thrust: ['idle', 'thrustBack', 'thrustOut'], blades: ['idle', 'plant', 'plant'], decree: ['idle', 'plant', 'plant'],
  };
  function risenPose(e) {
    if (e.stunT > 0 && e.vulnT > 0) return { g: KP.broken, broken: true };
    if (e.stunT > 0 && e.state === 'move') return { g: KP.plant, roar: true }; // a phase turn: he roars
    const seq = e.atk && e.state !== 'move' ? KSEQ[e.pattern] || KSEQ.cut : null;
    if (!seq) return { g: KP.idle };
    const k = stateProgress(e);
    if (e.state === 'windup') return { g: lerpN(KP[seq[0]], KP[seq[1]], V.ease.outCubic(k)) };
    if (e.state === 'strike') return { g: lerpN(KP[seq[1]], KP[seq[2]], 1 - Math.pow(1 - k, 4)) };
    return { g: lerpN(KP[seq[2]], KP.idle, V.ease.outCubic(k)) };
  }
  RIG.kingRisen = (ctx, r, P, a, e) => {
    upright(ctx, a);
    const ink = P.detail, t = a.t, pose = risenPose(e), g = pose.g;
    const sp = Math.min(1, Math.hypot(e.vx, e.vy) / Math.max(1, e.speed));
    const walk = Math.sin(e.dist / (0.9 * r)) * sp;
    const step = g[4] || walk * 0.6, lean = g[3] + (pose.roar ? -0.1 : 0), jaw = pose.roar ? 0.9 : g[5];
    const hx = g[0] * r, hy = g[1] * r, th = g[2], c = Math.cos(th), s = Math.sin(th);
    ctx.translate(0, -0.05 * r);
    ctx.translate(0, 1.25 * r); ctx.rotate(lean); ctx.translate(0, -1.25 * r);
    // the cape, behind: dark, edged in bone, torn
    const sw = Math.sin(t * 2.2) * 0.08 * r - sp * 0.15 * r;
    ctx.beginPath(); ctx.moveTo(-0.2 * r, -0.98 * r);
    ctx.quadraticCurveTo(-0.85 * r, -0.4 * r, -1.0 * r + sw, 1.15 * r);
    for (let i = 1; i <= 7; i++) { const u = i / 7; ctx.lineTo((-1.0 + u) * r + sw * (1 - u), (i % 2 ? 1.3 : 1.05) * r + Math.sin(t * 4 + i) * 0.04 * r); }
    ctx.lineTo(0.05 * r, -0.4 * r); ctx.closePath();
    ctx.fillStyle = G(0.28); ctx.fill(); ctx.strokeStyle = P.fill; ctx.lineWidth = 0.05 * r; ctx.stroke();
    // legs (the far one first) and sabatons; a knee cop on the near one
    bones(ctx, P, ink, 0.15 * r, [-0.05 * r, 0.25 * r, (-0.05 - 0.1 * step) * r, 0.72 * r, (-0.3 - 0.25 * step) * r, 1.2 * r]);
    ctx.beginPath(); ctx.moveTo((-0.42 - 0.25 * step) * r, 1.25 * r); ctx.lineTo((-0.1 - 0.25 * step) * r, 1.25 * r); ctx.lineTo((-0.2 - 0.25 * step) * r, 1.1 * r); ctx.closePath(); inked(ctx, P, ink, 0.04 * r);
    bones(ctx, P, ink, 0.16 * r, [0.1 * r, 0.25 * r, (0.3 + 0.12 * step) * r, 0.7 * r, (0.3 + 0.3 * step) * r, 1.2 * r]);
    ctx.beginPath(); ctx.moveTo((0.22 + 0.3 * step) * r, 1.25 * r); ctx.lineTo((0.6 + 0.3 * step) * r, 1.25 * r); ctx.lineTo((0.36 + 0.3 * step) * r, 1.08 * r); ctx.closePath(); inked(ctx, P, ink, 0.04 * r);
    ctx.beginPath(); circle(ctx, (0.3 + 0.12 * step) * r, 0.7 * r, 0.12 * r); inked(ctx, P, ink, 0.04 * r);
    // the far arm, behind the body
    sideArm(ctx, P, ink, r, -0.18 * r, -0.82 * r, hx - c * 0.18 * r, hy - s * 0.18 * r, 0.12 * r, 0.6);
    // tassets, then the cuirass and its ribbing
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.roundRect((-0.38 + i * 0.05) * r, (0.0 + i * 0.16) * r, (0.8 - i * 0.06) * r, 0.24 * r, 0.06 * r); inked(ctx, P, ink, 0.04 * r); }
    ctx.beginPath(); ctx.moveTo(-0.36 * r, -0.98 * r); ctx.quadraticCurveTo(0.2 * r, -1.08 * r, 0.42 * r, -0.85 * r);
    ctx.quadraticCurveTo(0.6 * r, -0.4 * r, 0.38 * r, 0.05 * r); ctx.lineTo(-0.34 * r, 0.05 * r); ctx.quadraticCurveTo(-0.46 * r, -0.5 * r, -0.36 * r, -0.98 * r);
    inked(ctx, P, ink, 0.05 * r);
    ctx.lineWidth = 0.045 * r; ctx.beginPath();
    for (let i = 0; i < 4; i++) { const y = (-0.7 + i * 0.18) * r; ctx.moveTo(-0.05 * r, y); ctx.quadraticCurveTo(0.3 * r, y - 0.05 * r, 0.48 * r - i * 0.03 * r, y + 0.08 * r); }
    ctx.moveTo(-0.1 * r, -0.9 * r); ctx.lineTo(-0.1 * r, 0.0); ctx.stroke();
    // the sword, then the near arm and the spiked pauldron over it
    sideSword(ctx, P, ink, r, hx, hy, th, 2.4 * r);
    sideArm(ctx, P, ink, r, 0.08 * r, -0.85 * r, hx, hy, 0.13 * r, 1);
    ctx.beginPath(); circle(ctx, hx, hy, 0.1 * r); inked(ctx, P, ink, 0.04 * r);
    ctx.beginPath(); ctx.arc(0.04 * r, -0.86 * r, 0.3 * r, Math.PI * 0.95, Math.PI * 2.1); ctx.closePath(); inked(ctx, P, ink, 0.05 * r);
    ctx.beginPath();
    for (let i = 0; i < 3; i++) { const an = -Math.PI * (0.8 - i * 0.3), bx = 0.04 * r + Math.cos(an) * 0.28 * r, by = -0.86 * r + Math.sin(an) * 0.28 * r; ctx.moveTo(bx - 0.06 * r, by); ctx.lineTo(0.04 * r + Math.cos(an) * 0.55 * r, -0.86 * r + Math.sin(an) * 0.55 * r); ctx.lineTo(bx + 0.06 * r, by + 0.03 * r); }
    inked(ctx, P, ink, 0.04 * r);
    // the neck and the crowned skull
    bones(ctx, P, ink, 0.1 * r, [0.05 * r, -1.0 * r, 0.12 * r, -1.2 * r]);
    ctx.save(); ctx.translate(0.15 * r, -1.42 * r); ctx.rotate((pose.broken ? 0.35 : 0) + (pose.roar ? -0.3 : 0));
    sideSkull(ctx, P, ink, 0, 0, 0.3 * r, jaw, 1); ctx.restore();
  };

  // UNTHRONED: a beast of bone, a hound's skeleton grown huge: a long skull, a ridged spine, a tail of
  // vertebrae. Pose: { crouch, rear, leap, head (angle), jaw, stride, daze }
  function beastPose(e) {
    if (e.scriptMove) return { crouch: 1, head: 0.4, jaw: 0.3, stride: 0.6 }; // crawling for its crown
    if (e.dazed) return { crouch: 0.6, head: 0.5, daze: true };
    if (e.stunT > 0 && e.state === 'move') return { head: -0.75, jaw: 1 }; // a phase turn: it shrieks
    const sp = Math.min(1, Math.hypot(e.vx, e.vy) / Math.max(1, e.speed));
    if (!e.atk || e.state === 'move') return { stride: sp };
    const k = stateProgress(e), w = V.ease.outCubic(k), pat = e.pattern;
    const st = e.state;
    if (pat === 'pounce' || pat === 'pounce2') {
      if (st === 'windup') return { crouch: w, head: 0.15 * w };
      if (st === 'strike') return { leap: 1, jaw: 0.9, head: -0.1 };
      return { leap: 1 - w, crouch: 0.4 * (1 - w), jaw: 0.9 * (1 - w) };
    }
    if (pat === 'maul') {
      if (st === 'windup') return { rear: w, jaw: 0.7 * w, head: -0.3 * w };
      if (st === 'strike') return { crouch: 0.3, jaw: 1, head: 0.25 };
      return { crouch: 0.3 * (1 - w), jaw: 1 - w, head: 0.25 * (1 - w) };
    }
    if (pat === 'charge') {
      if (st === 'windup') return { crouch: 0.5 * w, head: 0.35 * w };
      if (st === 'strike') return { crouch: 0.5, head: 0.35, stride: 1, fast: true };
      return { crouch: 0.5 * (1 - w), head: 0.35 * (1 - w) };
    }
    if (pat === 'storm') {
      if (st === 'windup') return { head: -0.75 * w, jaw: w };
      if (st === 'strike') return { head: -0.75, jaw: 1 };
      return { head: -0.75 * (1 - w), jaw: 1 - w };
    }
    return { stride: sp };
  }
  RIG.kingBeast = (ctx, r, P, a, e) => {
    upright(ctx, a);
    const ink = P.detail, t = a.t, pose = beastPose(e);
    const cr = pose.crouch || 0, re = pose.rear || 0, lp = pose.leap || 0;
    const gy = 0.95 * r, sw = Math.sin(e.dist / (0.42 * r) + (pose.fast ? t * 8 : 0)) * (pose.stride || 0) * 0.18 * r;
    ctx.translate(0.15 * r, -0.2 * r);
    ctx.translate(0, cr * 0.25 * r - lp * 0.35 * r);
    ctx.translate(-0.9 * r, 0.3 * r); ctx.rotate(-re * 0.5 + lp * -0.12); ctx.translate(0.9 * r, -0.3 * r);
    // the tail of vertebrae
    const tail = [];
    for (let i = 0; i < 7; i++) { const u = i / 6; tail.push(-1.2 * r - u * 0.9 * r, -0.45 * r + Math.sin(u * 2.2 + t * 2) * 0.25 * r * u + u * 0.35 * r); }
    bones(ctx, P, ink, 0.06 * r, tail);
    ctx.beginPath(); for (let i = 2; i < tail.length; i += 2) circle(ctx, tail[i], tail[i + 1], 0.07 * r * (1 - i / 16)); inked(ctx, P, ink, 0.025 * r);
    const leg = (hx, hy, kx, ky, ax, ay, px, py, w) => {
      bones(ctx, P, ink, w, [hx, hy, kx, ky, ax, ay, px, py]);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + 0.18 * r, py + 0.04 * r); ctx.lineTo(px + 0.05 * r, py - 0.08 * r); ctx.closePath(); inked(ctx, P, ink, 0.03 * r);
    };
    // the far legs
    leg(-0.95 * r, -0.4 * r, -0.75 * r, 0.05 * r, (-1.1 - lp * 0.3) * r, (0.5 - cr * 0.1) * r, (-0.95 - lp * 0.5) * r - sw, gy - cr * 0.2 * r - lp * 0.2 * r, 0.1 * r);
    leg(0.45 * r, -0.5 * r, 0.6 * r, (-0.05 - re * 0.4) * r, (0.55 + re * 0.4 + lp * 0.4) * r, (0.4 - re * 0.8) * r, (0.6 + re * 0.6 + lp * 0.7) * r + sw, gy - re * 1.1 * r - lp * 0.3 * r, 0.1 * r);
    // the spine, its ridge, the ribs, the pelvis
    ctx.beginPath(); ctx.moveTo(-1.2 * r, -0.45 * r); ctx.quadraticCurveTo(-0.3 * r, -1.05 * r + cr * 0.15 * r, 0.75 * r, -0.62 * r);
    ctx.lineCap = 'round'; ctx.strokeStyle = ink; ctx.lineWidth = 0.2 * r; ctx.stroke(); ctx.strokeStyle = P.fill; ctx.lineWidth = 0.13 * r; ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 9; i++) { const u = i / 8, x = (-1.15 + 1.85 * u) * r, y = -0.45 * r - Math.sin(u * Math.PI) * (0.45 - cr * 0.1) * r - u * 0.17 * r; ctx.moveTo(x - 0.04 * r, y); ctx.lineTo(x + 0.02 * r, y - 0.16 * r); ctx.lineTo(x + 0.07 * r, y); ctx.closePath(); }
    inked(ctx, P, ink, 0.025 * r);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const u = i / 5, x0 = (-0.55 + u) * r, y0 = -0.72 * r - Math.sin((0.35 + u * 0.55) * Math.PI) * 0.12 * r;
      ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 + 0.25 * r, y0 + 0.35 * r, x0 + 0.05 * r, (-0.1 - Math.sin(u * Math.PI) * 0.12 + cr * 0.05) * r);
    }
    ctx.strokeStyle = ink; ctx.lineWidth = 0.11 * r; ctx.stroke(); ctx.strokeStyle = P.fill; ctx.lineWidth = 0.065 * r; ctx.stroke();
    ctx.beginPath(); ellipse(ctx, -0.98 * r, -0.42 * r, 0.26 * r, 0.18 * r, 0.4); inked(ctx, P, ink, 0.04 * r);
    // the near legs
    leg(-0.9 * r, -0.4 * r, (-0.65 + lp * 0.1) * r, 0.1 * r, (-1.0 - lp * 0.5) * r, (0.55 - cr * 0.15) * r, (-0.85 - lp * 0.8) * r + sw, gy - cr * 0.2 * r - lp * 0.1 * r, 0.12 * r);
    leg(0.5 * r, -0.5 * r, (0.7 + lp * 0.3) * r, (0.0 - re * 0.4) * r, (0.6 + re * 0.5 + lp * 0.6) * r, (0.45 - re * 0.9) * r, (0.75 + re * 0.7 + lp * 0.9) * r - sw, gy - re * 1.2 * r - lp * 0.25 * r, 0.12 * r);
    // the neck and the long skull (crowned again, if it got there first)
    bones(ctx, P, ink, 0.12 * r, [0.7 * r, -0.62 * r, 0.95 * r, (-0.62 + cr * 0.2) * r]);
    ctx.save(); ctx.translate(1.15 * r, (-0.58 + cr * 0.25) * r); ctx.rotate(pose.head || 0);
    sideSkull(ctx, P, ink, 0, 0, 0.3 * r, pose.jaw || 0, e.recrowned ? 1 : 0, true); ctx.restore();
    if (pose.daze) {
      ctx.fillStyle = P.fill; ctx.beginPath();
      for (let i = 0; i < 4; i++) { const an = t * 3 + i * TAU / 4, px = 1.15 * r + Math.cos(an) * 0.35 * r, py = -1.05 * r + Math.sin(an) * 0.1 * r; ctx.moveTo(px, py - 0.07 * r); ctx.lineTo(px + 0.03 * r, py); ctx.lineTo(px, py + 0.07 * r); ctx.lineTo(px - 0.03 * r, py); ctx.closePath(); }
      ctx.fill();
    }
  };

  // ---------------------------------------------------------------- the Necromancer
  // The lantern-bearer: a deep hood with living eyes in its dark, a long robe, a crook with a lantern
  // hung from it. He breathes (the only thing down here that does): a few puffs leave the hood now and
  // then. Poses (e.pose, set by necromancer.js): idle, walk, cast (the free hand out, a ring at its
  // palm), raise (the lantern high, the hand up), kneel. Drawn with his feet at +r.
  function smallFlame(ctx, x, y, sz, t, k, col) {
    const f = 1 + 0.18 * Math.sin(t * 13 + (k || 0)) + 0.1 * Math.sin(t * 7.3 + (k || 0) * 2);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(x, y - sz * 1.9 * f); ctx.quadraticCurveTo(x + sz * 0.9, y - sz * 0.4, x, y); ctx.quadraticCurveTo(x - sz * 0.9, y - sz * 0.4, x, y - sz * 1.9 * f); ctx.fill();
  }
  function lanternCage(ctx, bone, ink, x, y, r, t, glow) {
    ctx.fillStyle = ink; ctx.strokeStyle = bone; ctx.lineWidth = 0.06 * r;
    ctx.beginPath(); ctx.rect(x - 0.2 * r, y - 0.25 * r, 0.4 * r, 0.5 * r); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y - 0.25 * r); ctx.lineTo(x, y + 0.25 * r); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 0.26 * r, y - 0.28 * r); ctx.lineTo(x, y - 0.42 * r); ctx.lineTo(x + 0.26 * r, y - 0.28 * r); ctx.closePath(); ctx.fillStyle = bone; ctx.fill();
    smallFlame(ctx, x, y + 0.18 * r, 0.14 * r * glow, t, 0, bone);
    if (glow > 0.5) { ctx.strokeStyle = G(0.5); ctx.lineWidth = 0.04 * r; ctx.beginPath(); ctx.arc(x, y, 0.55 * r * glow, 0, TAU); ctx.stroke(); }
  }
  RIG.necro = (ctx, r, P, a, e) => {
    upright(ctx, a);
    const ink = P.detail, bone = P.outline || P.fill, t = a.t, pose = e.pose || 'idle';
    const kneel = pose === 'kneel', sy = kneel ? 0.66 : 1;
    const walk = pose === 'walk' ? Math.sin(e.dist / (0.5 * r)) : 0;
    const sway = Math.sin(t * 1.3) * 0.04 * r + walk * 0.03 * r;
    ctx.translate(0, 1.0 * r - Math.abs(walk) * 0.04 * r);
    // the robe: from the hood's peak down the front, a ragged hem, up the back
    const hood = [-0.15, -3.15];
    ctx.beginPath();
    ctx.moveTo(hood[0] * r + sway, hood[1] * r * sy);
    ctx.quadraticCurveTo(0.75 * r + sway, (hood[1] + 0.35) * r * sy, 0.55 * r, -2.0 * r * sy);
    ctx.quadraticCurveTo(0.7 * r, -0.9 * r * sy, (0.95 + walk * 0.08) * r, 0);
    for (let i = 1; i <= 7; i++) { const u = i / 7; ctx.lineTo((0.95 - 1.9 * u) * r, (i % 2 ? 0.14 : 0) * r); }
    ctx.quadraticCurveTo(-0.75 * r, -1.0 * r * sy, -0.6 * r, -2.1 * r * sy);
    ctx.quadraticCurveTo(-0.55 * r, (hood[1] + 0.2) * r * sy, hood[0] * r + sway, hood[1] * r * sy);
    ctx.closePath();
    ctx.fillStyle = P.fill; ctx.fill();
    if (P.outline) { ctx.strokeStyle = P.outline; ctx.lineWidth = P.lw; ctx.stroke(); }
    // folds
    ctx.strokeStyle = G(0.6); ctx.lineWidth = 0.07 * r; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-0.2 * r, -1.6 * r * sy); ctx.quadraticCurveTo(-0.3 * r, -0.7 * r * sy, -0.45 * r, 0); ctx.moveTo(0.25 * r, -1.5 * r * sy); ctx.lineTo(0.35 * r, -0.1 * r); ctx.stroke();
    // the hood's dark, and his eyes: living, they glint (and close, now and then)
    const hx = 0.28 * r + sway, hy = -2.45 * r * sy;
    const hole = ink === G(1) ? G(0) : ink;
    ctx.fillStyle = hole; ctx.beginPath(); ctx.ellipse(hx, hy, 0.3 * r, 0.36 * r * sy, 0.2, 0, TAU); ctx.fill();
    const blink = (t % 4.3) < 0.12 ? 0.25 : 1;
    ctx.fillStyle = e.dying ? G(0.5) : G(1); ctx.beginPath();
    ellipse(ctx, hx + 0.12 * r, hy - 0.04 * r, 0.05 * r, 0.05 * r * blink, 0); ellipse(ctx, hx - 0.06 * r, hy - 0.02 * r, 0.05 * r, 0.05 * r * blink, 0);
    ctx.fill();
    // the crook and its lantern (held high to raise)
    const raise = pose === 'raise' ? 1 : pose === 'cast' ? 0.45 : 0;
    const bx = (0.95 + 0.1 * raise) * r, by0 = (0.05 - 0.9 * raise) * r, by1 = (-3.6 - 1.0 * raise) * r * (kneel ? 0.8 : 1);
    ctx.strokeStyle = bone; ctx.lineWidth = 0.12 * r;
    ctx.beginPath(); ctx.moveTo(bx, by0); ctx.lineTo(bx, by1); ctx.quadraticCurveTo(bx + 0.1 * r, by1 - 0.5 * r, bx + 0.5 * r, by1 - 0.25 * r); ctx.stroke();
    const lx = bx + 0.5 * r + Math.sin(t * 2.2) * 0.06 * r, ly = by1 + 0.25 * r;
    ctx.lineWidth = 0.05 * r; ctx.beginPath(); ctx.moveTo(bx + 0.5 * r, by1 - 0.25 * r); ctx.lineTo(lx, ly - 0.25 * r); ctx.stroke();
    lanternCage(ctx, bone, hole, lx, ly, r, t, e.dying ? 0.3 : 1 + raise * 0.6);
    // the hand on the crook, and (casting, raising) the other hand out, a ring at its palm
    ctx.strokeStyle = bone; ctx.lineWidth = 0.26 * r;
    ctx.beginPath(); ctx.moveTo(0.4 * r, -1.95 * r * sy); ctx.lineTo(bx - 0.05 * r, by0 + (by1 - by0) * 0.45); ctx.stroke();
    if (pose === 'cast' || pose === 'raise') {
      const ax = pose === 'raise' ? -0.45 * r : 1.25 * r, ay = pose === 'raise' ? -3.6 * r * sy : -2.0 * r * sy;
      ctx.beginPath(); ctx.moveTo(-0.1 * r, -2.0 * r * sy); ctx.lineTo(ax, ay); ctx.stroke();
      ctx.strokeStyle = G(0.85); ctx.lineWidth = 0.05 * r;
      ctx.beginPath(); ctx.arc(ax, ay, (0.3 + 0.06 * Math.sin(t * 20)) * r, 0, TAU); ctx.stroke();
    }
    // his breath: a few puffs leaving the hood every couple of seconds, drifting up and away
    const ph = (t % 2.4) / 2.4;
    if (ph < 0.55) {
      const u = ph / 0.55, mx = hx + 0.3 * r, my = hy + 0.15 * r;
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
        if (body === 'bomber') drawFuse(ctx, a, P, r, col);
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
    if (body !== 'bomber' && !UPRIGHT[body]) ctx.scale(s, 1 / Math.max(0.6, s)); // bone (and a standing figure) doesn't stretch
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
        const k = 1 - i / ch.n;
        ctx.beginPath(); circle(ctx, ch.x[i], ch.y[i], r * 0.55 * k * k); ctx.fill();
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

  PZ.Rigs = { createAnim, updateAnim, draw, drawSoul, drawCrown, G, GRAY, attackProgress, CHAINS, flamePath, heavyChain, grapnel, diggerHand };
})();
