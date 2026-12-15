// Movement, collision with sliding, pits, separation, projectiles.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const tmp = { x: 0, y: 0, nx: 0, ny: 0, hit: false };

  // Is this entity blocked by pillars? (ghosts pass through)
  function passesPillars(e) { return !!(e.def.ghost || e.ghost); }
  // Does this entity float over pits?
  function floats(e) { return e.body === 'spirit' || e.body === 'hollow' || !!e.def.ghost; }

  // Move with collision resolution. Returns collision normal info in e.col {hit,nx,ny}.
  function move(s, e, dx, dy) {
    e.x += dx; e.y += dy;
    e.colHit = false;
    const obs = s.arena.obstacles;
    const ghost = passesPillars(e);
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (let i = 0; i < obs.length; i++) {
        const ob = obs[i];
        if (ghost && !ob.border) continue;
        V.pushOutOf(ob, e.x, e.y, e.r, tmp);
        if (tmp.hit) {
          e.x += tmp.x; e.y += tmp.y; any = true;
          e.colHit = true; e.colNx = tmp.nx; e.colNy = tmp.ny;
          // remove velocity into the wall (sliding)
          const vn = e.vx * tmp.nx + e.vy * tmp.ny;
          if (vn < 0) { e.vx -= vn * tmp.nx; e.vy -= vn * tmp.ny; }
          const kn = e.kx * tmp.nx + e.ky * tmp.ny;
          if (kn < 0) { e.wallImpact = Math.max(e.wallImpact || 0, -kn); e.kx -= kn * tmp.nx * 1.4; e.ky -= kn * tmp.ny * 1.4; }
        }
      }
      // pits block walkers unless being knocked
      if (!floats(e) && e.knockT <= 0 && !e.tether) {
        const pits = s.arena.pits;
        for (let i = 0; i < pits.length; i++) {
          V.pushOutOf(pits[i], e.x, e.y, e.r * 0.6, tmp);
          if (tmp.hit) {
            e.x += tmp.x; e.y += tmp.y; any = true;
            const vn = e.vx * tmp.nx + e.vy * tmp.ny;
            if (vn < 0) { e.vx -= vn * tmp.nx; e.vy -= vn * tmp.ny; }
          }
        }
      }
      if (!any) break;
    }
    // hard clamp to the arena (corner of two border walls can ping-pong)
    const W = s.arena.W, H = s.arena.H;
    if (e.x < e.r) { e.x = e.r; if (e.vx < 0) e.vx = 0; e.colHit = true; e.colNx = 1; e.colNy = 0; }
    else if (e.x > W - e.r) { e.x = W - e.r; if (e.vx > 0) e.vx = 0; e.colHit = true; e.colNx = -1; e.colNy = 0; }
    if (e.y < e.r) { e.y = e.r; if (e.vy < 0) e.vy = 0; e.colHit = true; e.colNx = 0; e.colNy = 1; }
    else if (e.y > H - e.r) { e.y = H - e.r; if (e.vy > 0) e.vy = 0; e.colHit = true; e.colNx = 0; e.colNy = -1; }
  }

  function overPit(s, e) {
    if (floats(e) || e.tether) return false; // (hauled along its chain, a Gravedigger clears them)
    const pits = s.arena.pits;
    for (let i = 0; i < pits.length; i++) if (V.pointInObstacle(pits[i], e.x, e.y, -2)) return true;
    return false;
  }

  // Soft separation between bodies (mass ~ r^2)
  function separate(s) {
    const es = s.entities;
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      if (!a.alive || a.under || a.body === 'spirit' || a.body === 'hollow') continue;
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        if (!b.alive || b.under || b.body === 'spirit' || b.body === 'hollow') continue;
        if ((a.def.ghost || b.def.ghost) && a.team === b.team) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const m = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= m * m || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const over = (m - d) * 0.5;
        const nx = dx / d, ny = dy / d;
        const ma = a.r * a.r, mb = b.r * b.r;
        // dashing entities plough through; anchored ones hold (a king on his throne does not budge)
        let wa = a.state === 'strike' ? 0.15 : mb / (ma + mb);
        let wb = b.state === 'strike' ? 0.15 : ma / (ma + mb);
        if (a.anchored) { wa = 0; wb = 1; } else if (b.anchored) { wb = 0; wa = 1; }
        a.x -= nx * over * 2 * wa * 0.8; a.y -= ny * over * 2 * wa * 0.8;
        b.x += nx * over * 2 * wb * 0.8; b.y += ny * over * 2 * wb * 0.8;
      }
    }
  }

  PZ.Physics = { move, overPit, separate, floats, passesPillars };
})();
