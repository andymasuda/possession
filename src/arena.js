// Seeded arena generation + navigation grid / flow fields.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;

  const CELL = 20;

  function makeGrid(arena, pad, withPits) {
    const cols = Math.ceil(arena.W / CELL), rows = Math.ceil(arena.H / CELL);
    const blocked = new Uint8Array(cols * rows);
    const list = withPits ? arena.obstacles.concat(arena.pits) : arena.obstacles;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
        let b = x < pad || y < pad || x > arena.W - pad || y > arena.H - pad;
        if (!b) for (let k = 0; k < list.length; k++) if (V.pointInObstacle(list[k], x, y, pad)) { b = true; break; }
        blocked[r * cols + c] = b ? 1 : 0;
      }
    }
    return { cols, rows, cell: CELL, blocked, dist: new Int32Array(cols * rows), queue: new Int32Array(cols * rows) };
  }

  function cellOf(grid, x, y) {
    const c = V.clamp(Math.floor(x / grid.cell), 0, grid.cols - 1);
    const r = V.clamp(Math.floor(y / grid.cell), 0, grid.rows - 1);
    return r * grid.cols + c;
  }

  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

  // BFS flow field toward (tx,ty). dist = -1 unreachable. Writes grid.dist.
  function flow(grid, tx, ty) {
    const { cols, rows, blocked, dist, queue } = grid;
    dist.fill(-1);
    let start = cellOf(grid, tx, ty);
    if (blocked[start]) {
      // find nearest open cell
      let best = -1, bd = 1e9;
      const sc = start % cols, sr = (start / cols) | 0;
      for (let rr = -4; rr <= 4; rr++) for (let cc = -4; cc <= 4; cc++) {
        const c = sc + cc, r = sr + rr;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const i = r * cols + c;
        if (!blocked[i] && cc * cc + rr * rr < bd) { bd = cc * cc + rr * rr; best = i; }
      }
      if (best < 0) return;
      start = best;
    }
    let qh = 0, qt = 0;
    queue[qt++] = start; dist[start] = 0;
    while (qh < qt) {
      const i = queue[qh++];
      const c = i % cols, r = (i / cols) | 0;
      const nd = dist[i] + 1;
      for (let k = 0; k < 8; k++) {
        const nc = c + NB[k][0], nr = r + NB[k][1];
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const ni = nr * cols + nc;
        if (blocked[ni] || dist[ni] >= 0) continue;
        if (k >= 4 && (blocked[r * cols + nc] || blocked[nr * cols + c])) continue; // no corner cutting
        dist[ni] = nd;
        queue[qt++] = ni;
      }
    }
  }

  // Direction to step along flow field from (x,y). Writes into out {x,y}; returns false if none.
  function flowDir(grid, x, y, out) {
    const { cols, rows, dist } = grid;
    const i = cellOf(grid, x, y);
    const c = i % cols, r = (i / cols) | 0;
    let best = dist[i] >= 0 ? dist[i] : 1e9, bx = 0, by = 0, found = false;
    for (let k = 0; k < 8; k++) {
      const nc = c + NB[k][0], nr = r + NB[k][1];
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const d = dist[nr * cols + nc];
      if (d >= 0 && d < best) { best = d; bx = (nc + 0.5) * grid.cell - x; by = (nr + 0.5) * grid.cell - y; found = true; }
    }
    if (!found) return false;
    const l = Math.sqrt(bx * bx + by * by) || 1;
    out.x = bx / l; out.y = by / l;
    return true;
  }

  function overlapsAny(list, ob, gap) {
    for (const o of list) {
      if (o.border) continue;
      const a = bounds(o), b = bounds(ob);
      if (a.x1 + gap > b.x0 && b.x1 + gap > a.x0 && a.y1 + gap > b.y0 && b.y1 + gap > a.y0) return true;
    }
    return false;
  }
  function bounds(o) {
    if (o.kind === 'circle') return { x0: o.x - o.r, y0: o.y - o.r, x1: o.x + o.r, y1: o.y + o.r };
    return { x0: o.x, y0: o.y, x1: o.x + o.w, y1: o.y + o.h };
  }
  function nearPoint(ob, px, py, rad) {
    const b = bounds(ob);
    const qx = V.clamp(px, b.x0, b.x1), qy = V.clamp(py, b.y0, b.y1);
    return V.dist(px, py, qx, qy) < rad;
  }

  function randomShape(rng, W, H, big) {
    const m = 90;
    if (rng.chance(0.5)) {
      const r = rng.range(26, big ? 66 : 54);
      return { kind: 'circle', x: rng.range(m + r, W - m - r), y: rng.range(m + r, H - m - r), r };
    }
    const long = rng.chance(0.5);
    let w = long ? rng.range(110, 220) : rng.range(50, 110);
    let h = long ? rng.range(36, 56) : rng.range(50, 110);
    if (rng.chance(0.5)) { const t = w; w = h; h = t; }
    return { kind: 'rect', x: rng.range(m, W - m - w), y: rng.range(m, H - m - h), w, h };
  }

  // opts: { act, boss, type }
  function generate(rng, bal, opts) {
    const W = bal.arenaW, H = bal.arenaH;
    for (let attempt = 0; attempt < 60; attempt++) {
      const arena = {
        W, H, act: opts.act, boss: !!opts.boss,
        obstacles: [], pits: [], bells: [],
        start: { x: W / 2, y: H - 110 },
        portal: { x: W / 2, y: 100 },
      };
      if (!opts.boss) {
        arena.portal.x = rng.range(220, W - 220);
        arena.start.x = W - arena.portal.x + rng.range(-120, 120);
        arena.start.x = V.clamp(arena.start.x, 160, W - 160);
      }
      // border walls (not drawn as pillars)
      const T = 200;
      arena.obstacles.push({ kind: 'rect', x: -T, y: -T, w: W + 2 * T, h: T, border: true });
      arena.obstacles.push({ kind: 'rect', x: -T, y: H, w: W + 2 * T, h: T, border: true });
      arena.obstacles.push({ kind: 'rect', x: -T, y: 0, w: T, h: H, border: true });
      arena.obstacles.push({ kind: 'rect', x: W, y: 0, w: T, h: H, border: true });

      const keep = (ob) => !nearPoint(ob, arena.start.x, arena.start.y, 150) && !nearPoint(ob, arena.portal.x, arena.portal.y, 120);

      if (opts.boss && opts.act === 3) {
        // the Throne Room: the throne at the head of the hall (the King seated on it is the obstacle there,
        // anchored; the way opens where it stood), and two rows of pillars down the sides that the beast
        // can break. No bells, no pits.
        arena.throneRoom = true;
        if (opts.final !== 'necro') arena.throne = { x: W / 2, y: 104 }; // (the Necromancer's hall has no throne)
        for (const [x, y] of [[330, 330], [W - 330, 330], [330, 590], [W - 330, 590]]) arena.obstacles.push({ kind: 'circle', x, y, r: 36, breakable: true });
      } else if (opts.boss) {
        // symmetric, open
        const n = rng.int(2, 3);
        const dx = rng.range(240, 360), dy = rng.range(150, 220);
        const r = rng.range(30, 44);
        const pts = n === 2 ? [[-dx, 0], [dx, 0]] : [[-dx, -dy * 0.5], [dx, -dy * 0.5], [0, dy * 0.6]];
        for (const p of pts) arena.obstacles.push({ kind: 'circle', x: W / 2 + p[0], y: H / 2 + p[1] - 20, r });
      } else {
        const count = rng.int(5, 8);
        let tries = 0;
        while (arena.obstacles.length - 4 < count && tries++ < 200) {
          const ob = randomShape(rng, W, H, opts.act === 1);
          if (!keep(ob)) continue;
          if (overlapsAny(arena.obstacles, ob, 74)) continue;
          arena.obstacles.push(ob);
        }
        if (opts.act >= 2) {
          const pc = rng.int(2, 3);
          tries = 0;
          while (arena.pits.length < pc && tries++ < 200) {
            const ob = randomShape(rng, W, H, true);
            if (ob.kind === 'circle') ob.r = Math.max(ob.r, 44);
            if (!keep(ob)) continue;
            if (overlapsAny(arena.obstacles, ob, 70) || overlapsAny(arena.pits, ob, 70)) continue;
            arena.pits.push(ob);
          }
        }
        if (opts.act >= 3) {
          tries = 0;
          while (arena.bells.length < 2 && tries++ < 200) {
            const b = { kind: 'circle', x: rng.range(200, W - 200), y: rng.range(170, H - 170), r: 22 };
            if (!keep({ kind: 'circle', x: b.x, y: b.y, r: 120 })) continue;
            if (overlapsAny(arena.obstacles, { kind: 'circle', x: b.x, y: b.y, r: 60 }, 40)) continue;
            if (overlapsAny(arena.pits, { kind: 'circle', x: b.x, y: b.y, r: 60 }, 40)) continue;
            arena.bells.push({ x: b.x, y: b.y, r: 22, offset: arena.bells.length * 3 });
          }
        }
      }
      for (const b of arena.bells) arena.obstacles.push({ kind: 'circle', x: b.x, y: b.y, r: b.r, bell: true });

      // navigation grids
      arena.gridWalk = makeGrid(arena, 16, true); // walkers avoid pits
      arena.gridGhost = makeGrid({ W, H, obstacles: arena.obstacles.filter((o) => o.border), pits: [] }, 16, false);
      const check = makeGrid(arena, 23, true); // biggest body
      flow(check, arena.start.x, arena.start.y);
      const pc = cellOf(check, arena.portal.x, arena.portal.y);
      if (check.dist[pc] < 0) continue;
      // free cells reachable for spawning
      const free = [];
      let open = 0;
      for (let i = 0; i < check.dist.length; i++) {
        if (!check.blocked[i]) open++;
        if (check.dist[i] >= 0) free.push(i);
      }
      if (free.length < open * 0.85) continue;
      arena.spawnCells = free.map((i) => ({ x: (i % check.cols + 0.5) * CELL, y: (((i / check.cols) | 0) + 0.5) * CELL }));
      arena.seedVisual = rng.int(0, 1e9);
      return arena;
    }
    throw new Error('arena generation failed');
  }

  // An obstacle is destroyed (a pillar broken, the throne burst): drop it and rebuild the walking grid once.
  function removeObstacle(arena, ob) {
    const i = arena.obstacles.indexOf(ob);
    if (i < 0) return false;
    arena.obstacles.splice(i, 1);
    arena.gridWalk = makeGrid(arena, 16, true);
    arena.version = (arena.version || 0) + 1; // the renderer rebuilds its pillar cache when this changes
    return true;
  }

  PZ.Arena = { generate, makeGrid, flow, flowDir, cellOf, removeObstacle, CELL };
})();
