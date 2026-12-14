// Mockup only (tools/, not the game): the bone beast's motion system and the three looks first drawn
// for tools/beast-preview.html, shared with tools/steed-preview.html. Written as it would go into rigs.js.
(function () {
  const PZ = globalThis.PZ;
  const TAU = Math.PI * 2;
  const G = PZ.Rigs.G;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (u) => u * u * (3 - 2 * u);
  // =====================================================================================================
  // THE MOTION SYSTEM (written as it would go into rigs.js: it reads the entity, keeps its state on a.bk)
  // =====================================================================================================
  function stateProgress(e) {
    if (!e.atk) return 0;
    if (e.state === 'windup') return clamp(e.st / Math.max(0.01, e.atk.windup * (e.wmul || 1)), 0, 1);
    if (e.state === 'strike') return clamp(e.st / Math.max(0.01, e.atk.strike), 0, 1);
    if (e.state === 'recover') return clamp(e.st / Math.max(0.01, e.atk.recover), 0, 1);
    return 0;
  }
  // a damped spring per pose channel: f its frequency (Hz), z its damping (1 = no overshoot)
  function spring(ch, key, target, f, z, dt) {
    let s = ch[key];
    if (!s) s = ch[key] = { x: target, v: 0 };
    const w = TAU * f, n = Math.ceil(dt * 240), h = n ? dt / n : 0;
    for (let i = 0; i < n; i++) { s.v += (w * w * (target - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; }
    return s.x;
  }
  // what the beast is trying to do: pose targets; the springs ease it there
  function targets(e) {
    const T = { crouch: 0, rear: 0, leap: 0, head: 0, jaw: 0, slam: 0, gallop: -1, daze: 0, shake: 0, wiggle: 0, scrape: 0, rise: 0 };
    if (e.scriptMove) { T.crouch = 0.8; T.head = 0.45; T.jaw = 0.3; return T; } // crawling for its crown
    if (e.dazed) { T.crouch = 0.45; T.head = 0.65; T.jaw = 0.45; T.daze = 1; return T; }
    if (e.stunT > 0 && e.state === 'move') { T.head = -0.85; T.jaw = 1; T.shake = 1; T.rise = 1; return T; } // a phase turn: it shrieks
    if (!e.atk || e.state === 'move') return T;
    const k = stateProgress(e), st = e.state, pat = e.pattern;
    if (pat === 'pounce' || pat === 'pounce2') {
      if (st === 'windup') { T.crouch = 1; T.head = 0.2; T.wiggle = k; T.jaw = 0.25; }
      else if (st === 'strike') { T.leap = 1; T.jaw = 0.95; T.head = -0.2; }
      else { T.crouch = 0.75; T.jaw = 0.3; T.head = 0.15; }
    } else if (pat === 'maul') {
      if (st === 'windup') { T.rear = 1; T.jaw = 0.8; T.head = -0.35; }
      else if (st === 'strike') { T.slam = 1; T.crouch = 0.5; T.jaw = 1; T.head = 0.35; }
      else { T.slam = 1 - k; T.crouch = 0.3 * (1 - k); T.jaw = 0.5 * (1 - k); T.head = 0.2 * (1 - k); }
    } else if (pat === 'charge') {
      if (st === 'windup') { T.crouch = 0.55; T.head = 0.5; T.scrape = 1; T.jaw = 0.2; }
      else if (st === 'strike') { T.crouch = 0.3; T.head = 0.45; T.gallop = 1; T.jaw = 0.55; }
      else { T.crouch = 0.25; T.head = 0.2; }
    } else if (pat === 'storm') {
      if (st === 'windup') { T.head = -0.9 * Math.min(1, k * 1.5); T.jaw = k; T.rise = 1; T.shake = k > 0.7 ? 1 : 0; }
      else if (st === 'strike') { T.head = -0.95; T.jaw = 1; T.rise = 1; T.shake = 1; }
      else { T.head = -0.3; T.jaw = 0.4; T.rise = 0.4; }
    }
    return T;
  }
  // a foot's path through its step: planted (sliding back under the body as it walks), then lifted forward
  function footPath(p, beta, S, lift) {
    if (p < beta) return [S * (0.5 - p / beta), 0];
    const u = (p - beta) / (1 - beta);
    return [S * (-0.5 + smooth(u)), -lift * Math.sin(Math.PI * u)];
  }
  // two bones from a to the target t: the joint bends to the +x side (bend 1: knees) or -x (bend -1: elbows)
  function ik(a, t, l1, l2, bend) {
    let dx = t[0] - a[0], dy = t[1] - a[1], d = Math.hypot(dx, dy) || 1;
    const dmax = (l1 + l2) * 0.999, dmin = Math.abs(l1 - l2) + 1;
    const dc = clamp(d, dmin, dmax);
    const th = Math.atan2(dy, dx), al = Math.acos(clamp((l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc), -1, 1));
    const kn = [a[0] + Math.cos(th - bend * al) * l1, a[1] + Math.sin(th - bend * al) * l1];
    return [kn, [a[0] + dx / d * dc, a[1] + dy / d * dc]];
  }
  // leg order: hind far, fore far, hind near, fore near. Walk: a four-beat lateral walk; gallop: a rotary gallop
  const LEGS = [[1, 1, 0], [0, 1, 0.25], [1, 0, 0.5], [0, 0, 0.75]], GALLOP = [0, 0.5, 0.1, 0.62];
  function solve(a, e, L) {
    const r = a.r, t = a.t;
    const bk = a.bk || (a.bk = { lt: t, ch: {}, ph: 0, ld: e.dist || 0, tail: null });
    const dt = clamp(t - bk.lt, 0, 0.05); bk.lt = t;
    const ch = bk.ch, T = targets(e);
    const S = (k, v, f, z) => spring(ch, k, v, f, z, dt);
    // the gait, driven by the distance it covers: its feet never skate
    const vsp = Math.hypot(e.vx, e.vy) / Math.max(1, e.speed);
    const run = S('run', Math.min(1, vsp * 1.4), 3, 1);
    const gal = S('gal', T.gallop >= 0 ? T.gallop : clamp((vsp - 1.3) / 1.2, 0, 1), 4, 1);
    const cyc = r * (L.cycle + 3.5 * gal);
    let dd = (e.dist || 0) - bk.ld; bk.ld = e.dist || 0; if (!(dd >= 0) || dd > 400) dd = 0;
    bk.ph = (bk.ph + dd / cyc) % 1;
    const ph = bk.ph;
    // the pose channels (faster on the way down: a slam lands hard)
    const cr = S('cr', T.crouch, 5, 0.6);
    const re = S('re', T.rear, ch.re && T.rear < ch.re.x ? 8 : 3.8, 0.55);
    const lp = S('lp', T.leap, 6, 0.7), sl = S('sl', T.slam, 9, 0.5);
    const hd = S('hd', T.head, 3.2, 0.5), jw = S('jw', T.jaw, 9, 0.6);
    const dz = S('dz', T.daze, 2.5, 0.8), sh = S('sh', T.shake, 6, 1), wg = S('wg', T.wiggle, 4, 1);
    const sc = S('sc', T.scrape, 4, 1), ri = S('ri', T.rise, 4, 0.6);
    // the body: breathing at rest, a dip at each footfall walking, a rocking-horse arc galloping
    const breath = Math.sin(t * 1.8) * (1 - run);
    const walkBob = -Math.cos(ph * TAU * 2) * 0.03 * r * run * (1 - gal);
    const galRock = Math.sin(ph * TAU) * gal;
    const pitch = -re * L.rearPitch - lp * 0.12 + cr * 0.06 + sl * 0.12 + galRock * 0.12 + dz * Math.sin(t * 2.6) * 0.05 - ri * 0.12;
    const lift = cr * L.crouchDrop * r - lp * 0.55 * r + walkBob - Math.max(0, Math.sin(ph * TAU + 0.6)) * 0.1 * r * gal
      + re * 0.06 * r + sl * 0.05 * r + breath * 0.012 * r + Math.sin(t * 17) * 0.025 * r * wg;
    const shx = Math.sin(t * 55) * 0.02 * r * sh;
    const c = Math.cos(pitch), s = Math.sin(pitch);
    const rv = (x, y) => [x * c - y * s, x * s + y * c];
    const at = (o, v) => [o[0] + v[0], o[1] + v[1]];
    const pel = [L.pel[0] * r + shx, L.pel[1] * r + lift];
    const dX = (L.sho[0] - L.pel[0]) * r, dY = (L.sho[1] - L.pel[1]) * r;
    const arch = L.arch * r * (1 + cr * 0.35 + breath * 0.05) - re * 0.06 * r;
    const sho = at(pel, rv(dX, dY)), mid = at(pel, rv(dX / 2, dY / 2 - arch));
    const hipJ = at(pel, rv(0.04 * r, 0.1 * r)), shJ = at(sho, rv(0, 0.12 * r));
    // the legs
    const gy = L.gy * r, beta = lerp(0.62, 0.4, gal);
    const stride = Math.min(L.maxStride * r, beta * cyc) * run, liftH = r * (0.16 + 0.14 * gal) * Math.min(1, run * 1.5);
    const FAR = [0.07 * r, -0.05 * r];
    const legs = [];
    for (let i = 0; i < 4; i++) {
      const hind = LEGS[i][0], far = LEGS[i][1];
      const p = (ph + lerp(LEGS[i][2], GALLOP[i], gal) + 1) % 1;
      const fp = footPath(p, beta, stride, liftH);
      const root = hind ? hipJ : shJ;
      let tx = (hind ? L.pel[0] + L.hFoot : L.sho[0] + L.fFoot) * r + fp[0], ty = gy + fp[1];
      tx += hind ? (0.08 * cr - 0.12 * dz - 0.06 * ri) * r : (0.14 * cr + 0.16 * dz + 0.22 * sl + 0.2 * ri) * r; // (shrieking, it braces)
      // before a charge the near forefoot scrapes the floor, like a bull
      if (!hind && !far && sc > 0.01) {
        const q = (t * 2.6) % 1, back = q < 0.55, u = back ? q / 0.55 : (q - 0.55) / 0.45;
        tx += sc * r * (back ? 0.25 - 0.5 * u : -0.25 + 0.5 * smooth(u));
        if (!back) ty -= sc * r * 0.14 * Math.sin(Math.PI * u);
      }
      // airborne, the forelegs reach and the hind legs push away; reared, the forelegs paw the air
      if (hind) { const q = at(root, rv(-0.75 * r, 0.42 * r)); tx = lerp(tx, q[0], lp); ty = lerp(ty, q[1], lp); }
      else {
        const q = at(root, rv(0.55 * r, 0.42 * r)); tx = lerp(tx, q[0], lp); ty = lerp(ty, q[1], lp);
        const pa = t * 8 + (far ? Math.PI : 0), w = Math.min(1, re * 1.3);
        const q2 = at(root, rv((L.paw[0] + 0.12 * Math.cos(pa)) * r, (L.paw[1] + 0.12 * Math.sin(pa)) * r));
        tx = lerp(tx, q2[0], w); ty = lerp(ty, q2[1], w);
      }
      ty = Math.min(ty, gy);
      const len = hind ? L.hind : L.fore;
      const ao = hind ? [-0.12 * r, -len[2] * r] : [-0.03 * r, -len[2] * r];
      const R0 = far ? [root[0] + FAR[0], root[1] + FAR[1]] : root;
      const tgt = [tx + (far ? FAR[0] : 0) + ao[0], ty + (far ? FAR[1] : 0) + ao[1]];
      const [knee, ank] = ik(R0, tgt, len[0] * r, len[1] * r, hind ? 1 : -1);
      legs.push({ hind, far, root: R0, knee, ank, toe: [ank[0] - ao[0], ank[1] - ao[1]], swing: p >= beta ? Math.sin(Math.PI * (p - beta) / (1 - beta)) * run : 0 });
    }
    // the neck and head: the head nods with the walk and lags its body
    const nb = at(sho, rv(L.neckBase[0] * r, L.neckBase[1] * r));
    const na = L.neckAng + pitch * 0.5 + hd * 0.4;
    const head = [nb[0] + Math.cos(na) * L.neckLen * r, nb[1] + Math.sin(na) * L.neckLen * r];
    const headAng = hd + pitch * 0.4 + Math.sin(ph * TAU * 2 + 0.8) * 0.05 * run + breath * 0.03 + Math.sin(t * 61) * 0.03 * sh;
    // the tail: each joint chases the one before it, so a turn of the hips runs down it like a whip
    const tb = at(pel, rv(L.tailRoot[0] * r, L.tailRoot[1] * r));
    const n = L.tailN;
    if (!bk.tail) { bk.tail = []; for (let i = 0; i < n; i++) bk.tail.push({ x: L.tailAng + pitch, v: 0 }); }
    const tail = [tb];
    let prev = L.tailAng + pitch + 0.45 * Math.max(gal, lp) + 0.12 * run;
    for (let i = 0; i < n; i++) {
      const tg = prev + L.tailCurl + Math.sin(t * 2.2 - i * 0.8) * 0.1 * (1 - 0.6 * gal);
      const sg = bk.tail[i], w = TAU * (5 - i * 0.3), z = 0.45, h = dt / 4;
      for (let k = 0; k < 4; k++) { sg.v += (w * w * (tg - sg.x) - 2 * z * w * sg.v) * h; sg.x += sg.v * h; }
      prev = sg.x;
      const q = tail[tail.length - 1], ln = L.tailSeg * r * (1 - i * 0.05);
      tail.push([q[0] + Math.cos(sg.x) * ln, q[1] + Math.sin(sg.x) * ln]);
    }
    // cloth trails: it streams back at speed and lifts in the air
    const hem = S('hem', (-run * 0.15 - gal * 0.3 - lp * 0.25 + re * 0.1) * r, 2.2, 0.45);
    const hemLift = S('hl', (lp * 0.25 + gal * 0.12 + re * 0.1) * r, 3, 0.5);
    return { r, t, pel, sho, mid, pitch, rv, at, legs, nb, head, headAng, jaw: jw, tail, run, gal, cr, re, lp, sl, dz, ph, hem, hemLift, breath, gy };
  }
  // the rig: drawn standing up, mirrored to face its side (upright), on the game's own transform
  function rigBeast(ctx, r, P, a, e, L) {
    ctx.rotate(-(a.facing.y + a.lean.y)); ctx.scale(a.sx === undefined ? 1 : a.sx, 1);
    ctx.translate(0, -(a.bob || 0)); // it carries its own gait
    const sk = solve(a, e, L);
    L.draw(ctx, r, P, sk, e);
    if (sk.dz > 0.3) daze(ctx, P, sk.head[0] + 0.2 * r, sk.head[1] - 0.55 * r, r, sk.t, sk.dz);
  }

  // ---- drawing helpers
  function circle(ctx, x, y, rr) { ctx.moveTo(x + rr, y); ctx.arc(x, y, rr, 0, TAU); }
  function line(ctx, pts) { ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); }
  function inked(ctx, fill, ink, lw) { ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke(); }
  // a leg: all the ink first, then the bone, so the joints read as one piece; the thigh heavier than the shin
  function legBones(ctx, l, col, ink, w) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = w * 1.3 + w * 0.65; ctx.beginPath(); line(ctx, [l.root, l.knee]); ctx.stroke();
    ctx.lineWidth = w * 1.6; ctx.beginPath(); line(ctx, [l.knee, l.ank, l.toe]); ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = w * 1.3; ctx.beginPath(); line(ctx, [l.root, l.knee]); ctx.stroke();
    ctx.lineWidth = w; ctx.beginPath(); line(ctx, [l.knee, l.ank, l.toe]); ctx.stroke();
  }
  function bonesPath(ctx, col, ink, w, pts) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); line(ctx, pts);
    ctx.strokeStyle = ink; ctx.lineWidth = w * 1.6; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
  }
  function quadPt(a, c, b, u) { const v = 1 - u; return [v * v * a[0] + 2 * v * u * c[0] + u * u * b[0], v * v * a[1] + 2 * v * u * c[1] + u * u * b[1]]; }
  function quadNorm(a, c, b, u) { const dx = 2 * (1 - u) * (c[0] - a[0]) + 2 * u * (b[0] - c[0]), dy = 2 * (1 - u) * (c[1] - a[1]) + 2 * u * (b[1] - c[1]), l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; }
  // spines along a curve, pointing out of its top
  function ridge(ctx, col, ink, a, c, b, n, u0, u1, h, r) {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const u = lerp(u0, u1, i / (n - 1)), q = quadPt(a, c, b, u), nn = quadNorm(a, c, b, u), tx = -nn[1], ty = nn[0];
      const hh = h * (0.65 + 0.35 * Math.sin(Math.PI * i / (n - 1)));
      ctx.moveTo(q[0] - tx * 0.06 * r, q[1] - ty * 0.06 * r);
      ctx.lineTo(q[0] + nn[0] * hh - tx * 0.05 * r, q[1] + nn[1] * hh - ty * 0.05 * r);
      ctx.lineTo(q[0] + tx * 0.06 * r, q[1] + ty * 0.06 * r); ctx.closePath();
    }
    inked(ctx, col, ink, 0.03 * r);
  }
  function daze(ctx, P, x, y, r, t, k) {
    ctx.fillStyle = P.fill; ctx.beginPath();
    for (let i = 0; i < 4; i++) { const an = t * 3 + i * TAU / 4, px = x + Math.cos(an) * 0.4 * r, py = y + Math.sin(an) * 0.11 * r, s = 0.08 * r * k; ctx.moveTo(px, py - s); ctx.lineTo(px + s * 0.4, py); ctx.lineTo(px, py + s); ctx.lineTo(px - s * 0.4, py); ctx.closePath(); }
    ctx.fill();
  }
  function crown(ctx, ink, bone, x, y, R) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.12);
    ctx.beginPath(); ctx.moveTo(-0.6 * R, 0.12 * R); ctx.lineTo(0.6 * R, 0.12 * R); ctx.lineTo(0.62 * R, -0.18 * R);
    for (let i = 3; i >= 0; i--) { const tx = (-0.6 + i * 0.4) * R; ctx.lineTo(tx + 0.2 * R, -0.18 * R); ctx.lineTo(tx, (i % 2 ? -0.5 : -0.72) * R); ctx.lineTo(tx - 0.2 * R, -0.18 * R); }
    ctx.closePath(); inked(ctx, bone, ink, 0.08 * R); ctx.restore();
  }
  // a jaw hinged at (hx, hy) in skull space, opened by ang: path(ctx) draws it in hinge space
  function jawAt(ctx, hx, hy, ang, fn) { ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang); fn(); ctx.restore(); }

  // ---- (a) THE GRAVE HOUND
  function wolfSkull(ctx, ink, bone, R, jaw, crowned) {
    jawAt(ctx, -0.15 * R, 0.3 * R, 0.06 + jaw * 0.72, () => {
      ctx.beginPath(); ctx.moveTo(1.12 * R, 0.0); ctx.lineTo(1.2 * R, -0.26 * R); ctx.lineTo(1.28 * R, 0.0); ctx.closePath(); inked(ctx, bone, ink, 0.06 * R);
      ctx.beginPath(); ctx.moveTo(-0.15 * R, -0.06 * R); ctx.lineTo(1.5 * R, -0.02 * R); ctx.lineTo(1.46 * R, 0.12 * R);
      ctx.quadraticCurveTo(0.6 * R, 0.36 * R, 0.0, 0.26 * R); ctx.closePath(); inked(ctx, bone, ink, 0.08 * R);
    });
    ctx.beginPath(); ctx.moveTo(1.22 * R, 0.17 * R); ctx.lineTo(1.3 * R, 0.47 * R); ctx.lineTo(1.4 * R, 0.15 * R); ctx.closePath(); inked(ctx, bone, ink, 0.06 * R);
    ctx.beginPath();
    ctx.moveTo(-0.6 * R, 0.15 * R);
    ctx.quadraticCurveTo(-0.66 * R, -0.55 * R, 0.0, -0.6 * R);
    ctx.quadraticCurveTo(0.45 * R, -0.63 * R, 0.72 * R, -0.36 * R);
    ctx.lineTo(1.55 * R, -0.1 * R);
    ctx.quadraticCurveTo(1.76 * R, -0.05 * R, 1.7 * R, 0.13 * R);
    ctx.lineTo(0.55 * R, 0.28 * R);
    ctx.quadraticCurveTo(0.1 * R, 0.46 * R, -0.3 * R, 0.4 * R);
    ctx.closePath(); inked(ctx, bone, ink, 0.09 * R);
    ctx.fillStyle = ink; ctx.beginPath(); ctx.ellipse(0.42 * R, -0.2 * R, 0.24 * R, 0.15 * R, -0.35, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(1.52 * R, 0.0, 0.09 * R, 0.05 * R, -0.25, 0, TAU); ctx.fill();
    ctx.fillStyle = G(0.8); ctx.beginPath(); circle(ctx, 0.52 * R, -0.21 * R, 0.055 * R); ctx.fill(); // the spark he put in it
    ctx.strokeStyle = ink; ctx.lineWidth = 0.05 * R; ctx.beginPath();
    for (let i = 0; i < 4; i++) { const x = (0.7 + i * 0.12) * R, y = 0.26 * R - i * 0.016 * R; ctx.moveTo(x, y - 0.1 * R); ctx.lineTo(x, y); }
    ctx.moveTo(-0.05 * R, -0.42 * R); ctx.quadraticCurveTo(0.25 * R, -0.5 * R, 0.55 * R, -0.42 * R); // the brow
    ctx.stroke();
    if (crowned) crown(ctx, ink, bone, 0.05 * R, -0.72 * R, R);
  }
  function drawHound(ctx, r, P, sk, e) {
    const ink = P.detail, bone = P.fill, dim = G(0.6), t = sk.t, { pel, sho, mid, rv, at } = sk;
    // the tail of vertebrae
    bonesPath(ctx, bone, ink, 0.06 * r, sk.tail);
    ctx.beginPath(); for (let i = 1; i < sk.tail.length; i++) circle(ctx, sk.tail[i][0], sk.tail[i][1], 0.065 * r * (1 - i / 11)); inked(ctx, bone, ink, 0.025 * r);
    // the far legs, in shadow
    for (const l of sk.legs) if (l.far) { legBones(ctx, l, dim, ink, 0.11 * r); paw(ctx, l, dim, ink, r); }
    // the shroud, thrown over its back: dark, torn, edged in bone
    const back = at(pel, rv(-0.34 * r, 0.06 * r)), front = at(sho, rv(0.2 * r, 0.0)), top = at(mid, rv(0, -0.16 * r));
    ctx.beginPath(); ctx.moveTo(back[0], back[1]); ctx.quadraticCurveTo(top[0], top[1], front[0], front[1]);
    const fr = at(sho, rv(0.3 * r, 0.3 * r)); ctx.lineTo(fr[0], fr[1]);
    const N = 10;
    for (let i = 0; i <= N; i++) {
      const u = i / N, base = [lerp(sho[0] + 0.26 * r, pel[0] - 0.38 * r, u), lerp(sho[1], pel[1], u) + lerp(0.6, 0.5, u) * r - Math.sin(Math.PI * u) * 0.06 * r];
      const tatter = (i % 2 ? 0.14 : 0) * r * (0.6 + 0.4 * Math.sin(i * 2.3));
      ctx.lineTo(base[0] + sk.hem * (0.4 + 0.6 * u) + Math.sin(t * 2.6 + i * 1.4) * 0.02 * r, base[1] + tatter - sk.hemLift * u + Math.sin(t * 3.1 + i) * 0.015 * r);
    }
    ctx.closePath(); ctx.fillStyle = G(0.2); ctx.fill(); ctx.strokeStyle = bone; ctx.lineWidth = 0.045 * r; ctx.stroke();
    // folds in the cloth, and the ridge of spines through it
    ctx.strokeStyle = G(0.36); ctx.lineWidth = 0.05 * r; ctx.beginPath();
    for (let i = 0; i < 3; i++) { const u = 0.25 + i * 0.25, q = quadPt(back, top, front, u); ctx.moveTo(q[0], q[1] + 0.14 * r); ctx.quadraticCurveTo(q[0] - 0.06 * r + sk.hem * 0.3, q[1] + 0.35 * r, q[0] - 0.02 * r + sk.hem * 0.6, q[1] + 0.55 * r); }
    ctx.stroke();
    ridge(ctx, bone, ink, back, top, front, 9, 0.06, 0.92, 0.19 * r, r);
    // the hip and the shoulder blade, where the near legs hang
    ctx.beginPath(); ctx.ellipse(pel[0], pel[1] + 0.02 * r, 0.24 * r, 0.14 * r, sk.pitch + 0.35, 0, TAU); inked(ctx, bone, ink, 0.04 * r);
    ctx.beginPath(); ctx.ellipse(sho[0] - 0.02 * r, sho[1] + 0.02 * r, 0.2 * r, 0.12 * r, sk.pitch - 1.1, 0, TAU); inked(ctx, bone, ink, 0.04 * r);
    for (const l of sk.legs) if (!l.far) { legBones(ctx, l, bone, ink, 0.12 * r); paw(ctx, l, bone, ink, r); }
    // the neck, then the skull
    const hb = sk.head;
    bonesPath(ctx, bone, ink, 0.18 * r, [sk.nb, [lerp(sk.nb[0], hb[0], 0.5), lerp(sk.nb[1], hb[1], 0.5) - 0.04 * r], hb]);
    ctx.beginPath(); for (let i = 1; i < 4; i++) { const u = i / 4; circle(ctx, lerp(sk.nb[0], hb[0], u), lerp(sk.nb[1], hb[1], u) - 0.08 * r, 0.05 * r); } inked(ctx, bone, ink, 0.025 * r);
    ctx.save(); ctx.translate(hb[0], hb[1]); ctx.rotate(sk.headAng); ctx.translate(0.12 * r, -0.1 * r);
    wolfSkull(ctx, ink, bone, 0.4 * r, sk.jaw, e.recrowned); ctx.restore();
  }
  function paw(ctx, l, col, ink, r) {
    const x = l.toe[0], y = l.toe[1];
    ctx.beginPath(); ctx.ellipse(x + 0.05 * r, y - 0.02 * r, 0.11 * r, 0.05 * r, 0, 0, TAU); inked(ctx, col, ink, 0.03 * r);
    ctx.strokeStyle = ink; ctx.lineWidth = 0.035 * r; ctx.beginPath();
    for (let k = 0; k < 2; k++) { ctx.moveTo(x + (0.1 + k * 0.05) * r, y - 0.03 * r); ctx.lineTo(x + (0.15 + k * 0.05) * r, y + 0.02 * r); }
    ctx.stroke();
  }

  // ---- (b) THE OSSUARY BRUTE
  function hornSkull(ctx, ink, bone, R, jaw, crowned) {
    jawAt(ctx, -0.1 * R, 0.35 * R, 0.05 + jaw * 0.6, () => {
      ctx.beginPath(); ctx.moveTo(0.72 * R, 0.0); ctx.quadraticCurveTo(0.95 * R, -0.12 * R, 0.92 * R, -0.5 * R); ctx.lineTo(1.04 * R, 0.0); ctx.closePath(); inked(ctx, bone, ink, 0.07 * R);
      ctx.beginPath(); ctx.moveTo(-0.2 * R, -0.06 * R); ctx.lineTo(1.06 * R, -0.02 * R); ctx.lineTo(1.04 * R, 0.2 * R);
      ctx.quadraticCurveTo(0.4 * R, 0.46 * R, -0.1 * R, 0.3 * R); ctx.closePath(); inked(ctx, bone, ink, 0.08 * R);
    });
    // the horn, swept back then hooked forward
    ctx.beginPath(); ctx.moveTo(-0.3 * R, -0.42 * R); ctx.quadraticCurveTo(-0.85 * R, -1.15 * R, 0.3 * R, -1.38 * R);
    ctx.quadraticCurveTo(-0.3 * R, -1.02 * R, 0.15 * R, -0.52 * R); ctx.closePath(); inked(ctx, bone, ink, 0.08 * R);
    ctx.strokeStyle = ink; ctx.lineWidth = 0.05 * R; ctx.beginPath();
    ctx.moveTo(-0.42 * R, -0.62 * R); ctx.lineTo(-0.08 * R, -0.66 * R); ctx.moveTo(-0.42 * R, -0.92 * R); ctx.lineTo(-0.12 * R, -0.9 * R); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-0.55 * R, 0.25 * R);
    ctx.quadraticCurveTo(-0.72 * R, -0.6 * R, 0.05 * R, -0.62 * R);
    ctx.quadraticCurveTo(0.72 * R, -0.62 * R, 0.86 * R, -0.15 * R);
    ctx.lineTo(1.06 * R, 0.05 * R);
    ctx.quadraticCurveTo(1.12 * R, 0.3 * R, 0.96 * R, 0.36 * R);
    ctx.lineTo(0.2 * R, 0.42 * R);
    ctx.quadraticCurveTo(-0.2 * R, 0.5 * R, -0.55 * R, 0.25 * R);
    ctx.closePath(); inked(ctx, bone, ink, 0.09 * R);
    ctx.fillStyle = ink; ctx.beginPath(); ctx.ellipse(0.45 * R, -0.12 * R, 0.22 * R, 0.19 * R, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0.92 * R, 0.0); ctx.lineTo(1.02 * R, 0.16 * R); ctx.lineTo(0.86 * R, 0.17 * R); ctx.closePath(); ctx.fill();
    ctx.fillStyle = G(0.8); ctx.beginPath(); circle(ctx, 0.53 * R, -0.12 * R, 0.06 * R); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 0.09 * R; ctx.beginPath(); ctx.moveTo(0.15 * R, -0.36 * R); ctx.lineTo(0.75 * R, -0.3 * R); ctx.stroke(); // the heavy brow
    ctx.lineWidth = 0.05 * R; ctx.beginPath(); for (let i = 0; i < 4; i++) { const x = (0.35 + i * 0.15) * R; ctx.moveTo(x, 0.3 * R); ctx.lineTo(x, 0.41 * R); } ctx.stroke();
    if (crowned) crown(ctx, ink, bone, 0.1 * R, -0.72 * R, R * 0.9);
  }
  function smallSkull(ctx, ink, x, y, s, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = ink; ctx.beginPath();
    ctx.ellipse(-0.42 * s, 0, 0.3 * s, 0.34 * s, 0, 0, TAU); ctx.moveTo(0.72 * s, 0); ctx.ellipse(0.42 * s, 0, 0.3 * s, 0.34 * s, 0, 0, TAU);
    ctx.moveTo(0, 0.38 * s); ctx.lineTo(0.13 * s, 0.62 * s); ctx.lineTo(-0.13 * s, 0.62 * s); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 0.12 * s; ctx.beginPath(); ctx.moveTo(-0.85 * s, -0.45 * s); ctx.quadraticCurveTo(0, -1.25 * s, 0.85 * s, -0.45 * s);
    ctx.moveTo(-0.45 * s, 0.95 * s); ctx.lineTo(0.45 * s, 0.95 * s); ctx.stroke();
    ctx.restore();
  }
  function fist(ctx, l, col, ink, r) {
    const x = l.toe[0], y = l.toe[1];
    ctx.beginPath(); ctx.ellipse(x + 0.04 * r, y - 0.07 * r, 0.15 * r, 0.1 * r, 0, 0, TAU); inked(ctx, col, ink, 0.035 * r);
    ctx.beginPath();
    for (let k = 0; k < 3; k++) { const cx = x + (0.06 + k * 0.08) * r; ctx.moveTo(cx - 0.035 * r, y - 0.02 * r); ctx.quadraticCurveTo(cx + 0.06 * r, y - 0.02 * r, cx + 0.07 * r, y + 0.05 * r); ctx.lineTo(cx + 0.02 * r, y - 0.01 * r); ctx.closePath(); }
    inked(ctx, col, ink, 0.025 * r);
  }
  function hoofSmall(ctx, l, col, ink, r) {
    const x = l.toe[0], y = l.toe[1];
    ctx.beginPath(); ctx.moveTo(x - 0.08 * r, y + 0.02 * r); ctx.lineTo(x + 0.16 * r, y + 0.02 * r); ctx.lineTo(x + 0.05 * r, y - 0.1 * r); ctx.closePath(); inked(ctx, col, ink, 0.03 * r);
  }
  function drawBrute(ctx, r, P, sk, e) {
    const ink = P.detail, bone = P.fill, dim = G(0.6), { pel, sho, rv, at } = sk;
    bonesPath(ctx, bone, ink, 0.08 * r, sk.tail);
    for (const l of sk.legs) if (l.far) { legBones(ctx, l, dim, ink, l.hind ? 0.14 * r : 0.16 * r); (l.hind ? hoofSmall : fist)(ctx, l, dim, ink, r); }
    // the mass: a hump of packed bones, high at the shoulders, low at the rump
    const P_ = (x, y) => at(pel, rv(x * r, y * r)), S_ = (x, y) => at(sho, rv(x * r, y * r));
    const b = 0.03 * sk.breath;
    const a0 = P_(-0.15, 0.34), a1 = P_(-0.55, -0.15), a2 = P_(0.05, -0.38), hc = S_(-0.45, -0.95 - b), a3 = S_(0.42, -0.12), c1 = S_(0.62, 0.32), a4 = S_(0.18, 0.55), bc = at(sk.mid, rv(0, (0.75 + b) * r));
    ctx.beginPath(); ctx.moveTo(a0[0], a0[1]);
    ctx.quadraticCurveTo(a1[0], a1[1], a2[0], a2[1]); ctx.quadraticCurveTo(hc[0], hc[1], a3[0], a3[1]);
    ctx.quadraticCurveTo(c1[0], c1[1], a4[0], a4[1]); ctx.quadraticCurveTo(bc[0], bc[1], a0[0], a0[1]);
    ctx.closePath(); inked(ctx, bone, ink, 0.06 * r);
    // ribs down its flank and the skulls packed into it
    ctx.strokeStyle = ink; ctx.lineWidth = 0.045 * r; ctx.beginPath();
    for (let i = 0; i < 4; i++) { const u = 0.3 + i * 0.13, q = quadPt(a2, hc, a3, u); ctx.moveTo(q[0], q[1] + 0.12 * r); ctx.quadraticCurveTo(q[0] + 0.14 * r, q[1] + 0.32 * r, q[0] + 0.02 * r, q[1] + 0.5 * r); }
    ctx.stroke();
    let q = P_(-0.1, 0.0); smallSkull(ctx, ink, q[0], q[1], 0.15 * r, sk.pitch + 0.3);
    q = S_(0.12, 0.25); smallSkull(ctx, ink, q[0], q[1], 0.14 * r, sk.pitch - 0.2);
    ridge(ctx, bone, ink, a2, hc, a3, 7, 0.12, 0.8, 0.2 * r, r);
    for (const l of sk.legs) if (!l.far) { legBones(ctx, l, bone, ink, l.hind ? 0.15 * r : 0.18 * r); (l.hind ? hoofSmall : fist)(ctx, l, bone, ink, r); }
    for (const l of sk.legs) if (!l.far && !l.hind) { ctx.beginPath(); circle(ctx, l.knee[0], l.knee[1], 0.09 * r); inked(ctx, bone, ink, 0.03 * r); }
    // the horned skull, carried low before the hump
    bonesPath(ctx, bone, ink, 0.17 * r, [sk.nb, sk.head]);
    ctx.save(); ctx.translate(sk.head[0], sk.head[1]); ctx.rotate(sk.headAng); ctx.translate(0.12 * r, 0.0);
    hornSkull(ctx, ink, bone, 0.36 * r, sk.jaw, e.recrowned); ctx.restore();
  }

  // ---- (c) THE KING'S STEED
  function horseSkull(ctx, ink, bone, R, jaw, crowned) {
    jawAt(ctx, 0.0, 0.42 * R, 0.04 + jaw * 0.42, () => {
      ctx.beginPath(); ctx.moveTo(0.5 * R, -0.12 * R); ctx.lineTo(2.02 * R, -0.16 * R); ctx.lineTo(1.98 * R, 0.02 * R);
      ctx.lineTo(0.95 * R, 0.1 * R); ctx.quadraticCurveTo(0.25 * R, 0.38 * R, -0.1 * R, 0.0); ctx.closePath(); inked(ctx, bone, ink, 0.08 * R);
      ctx.strokeStyle = ink; ctx.lineWidth = 0.05 * R; ctx.beginPath(); for (let i = 0; i < 3; i++) { const x = (1.7 + i * 0.1) * R; ctx.moveTo(x, -0.15 * R); ctx.lineTo(x, -0.05 * R); } ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(-0.45 * R, 0.1 * R);
    ctx.quadraticCurveTo(-0.5 * R, -0.5 * R, 0.05 * R, -0.5 * R);
    ctx.quadraticCurveTo(0.45 * R, -0.5 * R, 0.75 * R, -0.34 * R);
    ctx.lineTo(2.0 * R, -0.06 * R);
    ctx.quadraticCurveTo(2.2 * R, 0.04 * R, 2.1 * R, 0.24 * R);
    ctx.lineTo(0.75 * R, 0.33 * R);
    ctx.quadraticCurveTo(0.35 * R, 0.72 * R, -0.1 * R, 0.55 * R);
    ctx.quadraticCurveTo(-0.36 * R, 0.4 * R, -0.45 * R, 0.1 * R);
    ctx.closePath(); inked(ctx, bone, ink, 0.09 * R);
    ctx.fillStyle = ink; ctx.beginPath(); ctx.ellipse(0.36 * R, -0.18 * R, 0.21 * R, 0.16 * R, -0.25, 0, TAU); ctx.fill();
    ctx.fillStyle = G(0.8); ctx.beginPath(); circle(ctx, 0.45 * R, -0.18 * R, 0.055 * R); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 0.07 * R; ctx.beginPath(); ctx.moveTo(1.3 * R, 0.02 * R); ctx.lineTo(1.95 * R, 0.08 * R); ctx.stroke();
    ctx.lineWidth = 0.05 * R; ctx.beginPath(); for (let i = 0; i < 3; i++) { const x = (1.75 + i * 0.1) * R; ctx.moveTo(x, 0.16 * R); ctx.lineTo(x, 0.27 * R); } ctx.stroke();
    if (crowned) crown(ctx, ink, bone, 0.05 * R, -0.62 * R, R);
  }
  function hoof(ctx, l, col, ink, r) {
    const x = l.toe[0], y = l.toe[1];
    ctx.beginPath(); ctx.moveTo(x - 0.07 * r, y - 0.1 * r); ctx.lineTo(x + 0.08 * r, y - 0.1 * r); ctx.lineTo(x + 0.12 * r, y + 0.02 * r); ctx.lineTo(x - 0.09 * r, y + 0.02 * r); ctx.closePath();
    ctx.fillStyle = ink; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.03 * r; ctx.stroke();
  }
  // a strip of rag hanging from (x, y) by len, blown back by sway
  function rag(ctx, x, y, len, w, sway) {
    ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x - w + sway * 0.4, y + len * 0.6, x + sway, y + len); ctx.quadraticCurveTo(x + w + sway * 0.4, y + len * 0.5, x + w, y);
  }
  function drawSteed(ctx, r, P, sk, e) {
    const ink = P.detail, bone = P.fill, dim = G(0.6), t = sk.t, { pel, sho, mid, rv, at } = sk;
    // the tail: rags on a string of vertebrae
    ctx.beginPath();
    for (let i = 1; i < sk.tail.length; i++) { const q = sk.tail[i], p0 = sk.tail[i - 1]; rag(ctx, p0[0], p0[1], 0.32 * r * (0.6 + i * 0.12), 0.05 * r, (q[0] - p0[0]) * 1.4 + sk.hem * 0.6); }
    ctx.fillStyle = G(0.2); ctx.fill(); ctx.strokeStyle = bone; ctx.lineWidth = 0.03 * r; ctx.stroke();
    bonesPath(ctx, bone, ink, 0.05 * r, sk.tail);
    for (const l of sk.legs) if (l.far) { legBones(ctx, l, dim, ink, 0.09 * r); hoof(ctx, l, dim, ink, r); }
    for (const l of sk.legs) if (!l.far) { legBones(ctx, l, bone, ink, 0.1 * r); hoof(ctx, l, bone, ink, r); ctx.beginPath(); circle(ctx, l.knee[0], l.knee[1], 0.07 * r); inked(ctx, bone, ink, 0.03 * r); }
    // the neck, under its mane
    const hb = sk.head, nm = [lerp(sk.nb[0], hb[0], 0.5) - 0.06 * r, lerp(sk.nb[1], hb[1], 0.5) - 0.02 * r];
    bonesPath(ctx, bone, ink, 0.22 * r, [sk.nb, nm, hb]);
    // the barding, over the barrel: dark, torn, edged in bone, the crown on its flank
    const back = at(pel, rv(-0.3 * r, 0.0)), front = at(sho, rv(0.22 * r, -0.12 * r)), top = at(mid, rv(0, -0.2 * r));
    ctx.beginPath(); ctx.moveTo(back[0], back[1]); ctx.quadraticCurveTo(top[0], top[1], front[0], front[1]);
    const ch1 = at(sho, rv(0.48 * r, 0.12 * r)), ch2 = at(sho, rv(0.34 * r, 0.42 * r)); ctx.quadraticCurveTo(ch1[0], ch1[1], ch2[0], ch2[1]); // round the chest
    const N = 11;
    for (let i = 0; i <= N; i++) {
      const u = i / N, base = [lerp(sho[0] + 0.3 * r, pel[0] - 0.4 * r, u), lerp(sho[1], pel[1], u) + (0.5 - 0.16 * Math.sin(Math.PI * u) + 0.04 * u) * r];
      const tatter = (i % 2 ? 0.13 : 0) * r * (0.6 + 0.4 * Math.sin(i * 1.7));
      ctx.lineTo(base[0] + sk.hem * (0.5 + 0.5 * u) + Math.sin(t * 2.4 + i * 1.3) * 0.02 * r, base[1] + tatter - sk.hemLift * (0.4 + u) + Math.sin(t * 3 + i) * 0.015 * r);
    }
    ctx.closePath(); ctx.fillStyle = G(0.2); ctx.fill(); ctx.strokeStyle = bone; ctx.lineWidth = 0.05 * r; ctx.stroke();
    ctx.lineWidth = 0.03 * r; ctx.beginPath();
    for (let i = 0; i <= 12; i++) { const q = quadPt(back, top, front, i / 12); if (i) ctx.lineTo(q[0], q[1] + 0.12 * r); else ctx.moveTo(q[0], q[1] + 0.12 * r); }
    ctx.stroke();
    const em = at(mid, rv(0.0, 0.28 * r));
    ctx.save(); ctx.translate(em[0], em[1]); ctx.rotate(sk.pitch); PZ.Rigs.drawCrown(ctx, 0, 0, 0.34 * r, bone, null, 0); ctx.restore();
    ridge(ctx, bone, ink, back, top, front, 4, 0.78, 0.98, 0.14 * r, r);
    // the mane: rags along the crest, streaming back
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const u = 0.05 + i * 0.17, q = quadPt(sk.nb, nm, hb, u); rag(ctx, q[0] - 0.1 * r, q[1] - 0.12 * r, 0.38 * r * (1 - u * 0.35), 0.075 * r, sk.hem * 0.9 - 0.16 * r + Math.sin(t * 3 + i) * 0.03 * r); }
    ctx.fillStyle = G(0.2); ctx.fill(); ctx.strokeStyle = bone; ctx.lineWidth = 0.03 * r; ctx.stroke();
    ctx.save(); ctx.translate(hb[0], hb[1]); ctx.rotate(sk.headAng); ctx.translate(0.12 * r, -0.06 * r);
    horseSkull(ctx, ink, bone, 0.36 * r, sk.jaw, e.recrowned); ctx.restore();
  }

  // proportions (×r), facing +x, feet at gy
  const LOOKS = {
    a: { name: 'the grave hound', draw: drawHound, pel: [-0.8, -0.42], sho: [0.55, -0.5], arch: 0.28, gy: 0.95, cycle: 2.6, maxStride: 1.0,
      hind: [0.56, 0.6, 0.3], fore: [0.62, 0.66, 0.15], hFoot: 0.05, fFoot: 0.05, paw: [0.45, 0.42], rearPitch: 0.5, crouchDrop: 0.24,
      neckBase: [0.1, -0.06], neckAng: -0.4, neckLen: 0.4, tailRoot: [-0.2, -0.04], tailAng: Math.PI - 0.55, tailSeg: 0.2, tailN: 7, tailCurl: 0.06 },
    b: { name: 'the ossuary brute', draw: drawBrute, pel: [-0.75, -0.3], sho: [0.4, -0.72], arch: 0.15, gy: 0.95, cycle: 2.4, maxStride: 0.85,
      hind: [0.52, 0.55, 0.2], fore: [0.78, 0.78, 0.12], hFoot: 0.1, fFoot: 0.28, paw: [0.6, 0.15], rearPitch: 0.48, crouchDrop: 0.2,
      neckBase: [0.32, 0.02], neckAng: 0.15, neckLen: 0.32, tailRoot: [-0.3, 0.05], tailAng: Math.PI - 0.9, tailSeg: 0.16, tailN: 4, tailCurl: 0.12 },
    c: { name: "the King's steed", draw: drawSteed, pel: [-0.8, -0.7], sho: [0.55, -0.76], arch: 0.1, gy: 0.95, cycle: 3.0, maxStride: 1.1,
      hind: [0.68, 0.68, 0.34], fore: [0.68, 0.66, 0.3], hFoot: 0.05, fFoot: 0.0, paw: [0.55, 0.35], rearPitch: 0.45, crouchDrop: 0.18,
      neckBase: [0.25, -0.1], neckAng: -0.95, neckLen: 0.66, tailRoot: [-0.25, -0.05], tailAng: Math.PI - 1.0, tailSeg: 0.17, tailN: 5, tailCurl: -0.03 },
  };

  PZ.BeastMock = { solve, rigBeast, LOOKS, spring, stateProgress, ik, footPath, legBones, bonesPath, inked, circle, line, ridge, daze, crown, jawAt, quadPt, quadNorm, wolfSkull, paw, clamp, lerp, smooth };
})();
