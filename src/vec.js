// 2D math + hit tests. Plain numbers, no allocations in hot paths.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const len = (x, y) => Math.sqrt(x * x + y * y);
  const dist = (ax, ay, bx, by) => len(bx - ax, by - ay);
  const dist2 = (ax, ay, bx, by) => (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
  function angDiff(a, b) {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }
  function lerpAngle(a, b, t) { return a + angDiff(a, b) * t; }

  // Circle (cx,cy,cr) intersects sector at (ox,oy), radius R, facing ang, half-angle half
  function circleInArc(cx, cy, cr, ox, oy, R, ang, half) {
    const dx = cx - ox, dy = cy - oy;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > R + cr) return false;
    if (d < cr + 2) return true;
    const a = Math.atan2(dy, dx);
    const slack = Math.asin(clamp(cr / d, 0, 1));
    return Math.abs(angDiff(ang, a)) <= half + slack;
  }
  function circleInCircle(cx, cy, cr, ox, oy, R) {
    return dist2(cx, cy, ox, oy) <= (R + cr) * (R + cr);
  }
  function circleInRing(cx, cy, cr, ox, oy, r0, r1) {
    const d = dist(cx, cy, ox, oy);
    return d + cr >= r0 && d - cr <= r1;
  }
  // distance from point to segment
  function pointSegDist(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay;
    const l2 = vx * vx + vy * vy;
    let t = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
    t = clamp(t, 0, 1);
    return dist(px, py, ax + vx * t, ay + vy * t);
  }
  // capsule (segment with half-width w) vs circle
  function circleInCapsule(cx, cy, cr, ax, ay, bx, by, w) {
    return pointSegDist(cx, cy, ax, ay, bx, by) <= w + cr;
  }

  // Obstacles: {kind:'circle', x,y,r} or {kind:'rect', x,y,w,h} (x,y = top-left)
  // Returns push-out vector into out {x,y,hit} for a circle at (px,py,pr).
  function pushOutOf(ob, px, py, pr, out) {
    out.hit = false;
    if (ob.kind === 'circle') {
      const dx = px - ob.x, dy = py - ob.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const m = ob.r + pr;
      if (d < m) {
        const nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
        out.x = nx * (m - d); out.y = ny * (m - d); out.nx = nx; out.ny = ny; out.hit = true;
      }
    } else {
      const qx = clamp(px, ob.x, ob.x + ob.w), qy = clamp(py, ob.y, ob.y + ob.h);
      let dx = px - qx, dy = py - qy;
      const d2 = dx * dx + dy * dy;
      if (d2 < pr * pr) {
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          out.nx = dx / d; out.ny = dy / d;
          out.x = out.nx * (pr - d); out.y = out.ny * (pr - d); out.hit = true;
        } else {
          // center inside rect: push out along smallest axis
          const l = px - ob.x, r = ob.x + ob.w - px, t = py - ob.y, b = ob.y + ob.h - py;
          const m = Math.min(l, r, t, b);
          if (m === l) { out.nx = -1; out.ny = 0; out.x = -(l + pr); out.y = 0; }
          else if (m === r) { out.nx = 1; out.ny = 0; out.x = r + pr; out.y = 0; }
          else if (m === t) { out.nx = 0; out.ny = -1; out.x = 0; out.y = -(t + pr); }
          else { out.nx = 0; out.ny = 1; out.x = 0; out.y = b + pr; }
          out.hit = true;
        }
      }
    }
    return out;
  }
  function pointInObstacle(ob, px, py, pad) {
    pad = pad || 0;
    if (ob.kind === 'circle') return dist2(px, py, ob.x, ob.y) < (ob.r + pad) * (ob.r + pad);
    return px > ob.x - pad && px < ob.x + ob.w + pad && py > ob.y - pad && py < ob.y + ob.h + pad;
  }
  // segment vs obstacle (for line of sight). Approximate by sampling.
  function segmentBlocked(obs, ax, ay, bx, by, pad) {
    const d = dist(ax, ay, bx, by);
    const n = Math.max(2, Math.ceil(d / 12));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      for (let k = 0; k < obs.length; k++) if (pointInObstacle(obs[k], x, y, pad)) return true;
    }
    return false;
  }

  // Easing
  const ease = {
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
    inCubic: (t) => t * t * t,
    inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    outBack: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    outQuad: (t) => 1 - (1 - t) * (1 - t),
    inQuad: (t) => t * t,
    smooth: (t) => t * t * (3 - 2 * t),
  };

  PZ.V = {
    TAU, clamp, lerp, len, dist, dist2, angDiff, lerpAngle,
    circleInArc, circleInCircle, circleInRing, circleInCapsule, pointSegDist,
    pushOutOf, pointInObstacle, segmentBlocked, ease,
  };
})();
