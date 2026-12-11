// Pooled effects: particles, shards, rings, smears, afterimages, inversion circles, shockwaves.
// All pools are preallocated; nothing is allocated per frame.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const TAU = Math.PI * 2;

  function pool(n, make) { const a = new Array(n); for (let i = 0; i < n; i++) { a[i] = make(); a[i].on = false; } return a; }
  function take(arr, cursor) {
    // round-robin; reuse oldest if all busy
    for (let k = 0; k < arr.length; k++) {
      const i = (cursor.i + k) % arr.length;
      if (!arr[i].on) { cursor.i = (i + 1) % arr.length; return arr[i]; }
    }
    const it = arr[cursor.i]; cursor.i = (cursor.i + 1) % arr.length; return it;
  }

  class FX {
    constructor() {
      this.parts = pool(1100, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, g: 1, kind: 0, drag: 0, grav: 0, world: true, tx: 0, ty: 0 }));
      this.shards = pool(220, () => ({ x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0, p: new Float32Array(6), life: 0, max: 1, tx: 0, ty: 0, g: 1, gather: false, gx: 0, gy: 0 }));
      this.rings = pool(64, () => ({ x: 0, y: 0, r0: 0, r1: 0, life: 0, max: 1, w: 2, g: 1, world: true, fill: false }));
      this.ghosts = pool(90, () => ({
        kind: 'rig', life: 0, max: 1, g: 0.5, ang: 0, R: 0, half: 0, x: 0, y: 0, r0: 0, world: true,
        a: { x: 0, y: 0, r: 10, axis: 0, stretch: { y: 1 }, off: { y: 0 }, facing: { y: 0 }, lean: { y: 0 }, pop: { y: 1 }, bob: 0, t: 0, chain: null, spin: 0, swell: 0 },
        e: { body: 'rat', def: null, state: 'move', atk: null, vx: 0, vy: 0, st: 0, wmul: 1, dist: 0 },
      }));
      this.invs = pool(10, () => ({ x: 0, y: 0, r: 0, rmax: 0, life: 0, max: 1, world: true, mode: 0 }));
      this.waves = pool(8, () => ({ x: 0, y: 0, r: 0, speed: 0, amp: 0, life: 0, max: 1 }));
      // floating text: damage numbers, multi-kill callouts (real time)
      this.nums = pool(48, () => ({ x: 0, y: 0, vx: 0, text: '', size: 12, life: 0, max: 1, g: 1, boxed: false, rise: 24 }));
      this.cur = { p: { i: 0 }, s: { i: 0 }, r: { i: 0 }, g: { i: 0 }, v: { i: 0 }, w: { i: 0 }, n: { i: 0 } };
      this.fonts = [];
      this.reduceMotion = false;
    }

    clear() { for (const arr of [this.parts, this.shards, this.rings, this.ghosts, this.invs, this.waves, this.nums]) for (const it of arr) it.on = false; }

    // ---- emitters
    particle(x, y, vx, vy, life, size, g, kind, world, drag, grav) {
      const p = take(this.parts, this.cur.p);
      p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.size = size; p.g = g;
      p.kind = kind || 0; p.world = world !== false; p.drag = drag === undefined ? 3 : drag; p.grav = grav || 0;
      return p;
    }
    burst(x, y, n, speed, life, size, g, opts) {
      opts = opts || {};
      for (let i = 0; i < n; i++) {
        const a = opts.ang !== undefined ? opts.ang + (Math.random() - 0.5) * (opts.spread || 1) : Math.random() * TAU;
        const sp = speed * (0.35 + Math.random() * 0.65);
        this.particle(x + (opts.jitter ? (Math.random() - 0.5) * opts.jitter : 0), y + (opts.jitter ? (Math.random() - 0.5) * opts.jitter : 0),
          Math.cos(a) * sp, Math.sin(a) * sp, life * (0.6 + Math.random() * 0.4), size * (0.6 + Math.random() * 0.6), g, opts.kind || 0, opts.world, opts.drag, opts.grav);
      }
    }
    ring(x, y, r0, r1, life, w, g, world, fill) {
      const r = take(this.rings, this.cur.r);
      r.on = true; r.x = x; r.y = y; r.r0 = r0; r.r1 = r1; r.life = r.max = life; r.w = w; r.g = g; r.world = world !== false; r.fill = !!fill;
    }
    // Shatter a body silhouette into triangle shards, then gather them at (gx,gy) to form the husk.
    shatter(x, y, r, dirx, diry, gather, n) {
      n = n || 9;
      const base = Math.random() * TAU;
      for (let i = 0; i < n; i++) {
        const s = take(this.shards, this.cur.s);
        const a0 = base + (i / n) * TAU, a1 = base + ((i + 1) / n) * TAU;
        const rr = r * (0.85 + Math.random() * 0.35);
        s.p[0] = 0; s.p[1] = 0;
        s.p[2] = Math.cos(a0) * rr; s.p[3] = Math.sin(a0) * rr;
        s.p[4] = Math.cos(a1) * rr; s.p[5] = Math.sin(a1) * rr;
        const mid = (a0 + a1) / 2;
        const sp = 140 + Math.random() * 220;
        s.on = true; s.x = x; s.y = y;
        s.vx = Math.cos(mid) * sp + dirx * 260; s.vy = Math.sin(mid) * sp + diry * 260;
        s.rot = 0; s.vr = (Math.random() - 0.5) * 22;
        s.life = s.max = gather ? 0.55 : 0.7 + Math.random() * 0.3;
        s.gather = !!gather; s.gx = x; s.gy = y; s.g = 1;
      }
    }
    smear(x, y, ang, R, half, life, g) {
      const s = take(this.ghosts, this.cur.g);
      s.on = true; s.kind = 'smear'; s.x = x; s.y = y; s.ang = ang; s.R = R; s.half = half; s.life = s.max = life; s.g = g; s.world = true;
    }
    stamp(anim, e, life, g) {
      const s = take(this.ghosts, this.cur.g);
      s.on = true; s.kind = 'rig'; s.life = s.max = life; s.g = g; s.world = true;
      const a = s.a;
      a.x = anim.x; a.y = anim.y; a.r = anim.r; a.axis = anim.axis; a.stretch.y = anim.stretch.y; a.off.y = anim.off.y;
      a.facing.y = anim.facing.y; a.lean.y = anim.lean.y; a.pop.y = anim.pop.y; a.bob = anim.bob || 0; a.t = anim.t; a.spin = anim.spin; a.swell = anim.swell;
      a.chain = null;
      s.e.body = e.body; s.e.def = e.def; s.e.state = 'strike'; s.e.atk = e.atk; s.e.vx = e.vx; s.e.vy = e.vy;
    }
    // 4-point impact star at a contact point (real time: it flashes during hit-stop)
    star(x, y, size, ang, life, g) {
      const s = take(this.ghosts, this.cur.g);
      s.on = true; s.kind = 'star'; s.x = x; s.y = y; s.R = size; s.ang = ang; s.life = s.max = life; s.g = g === undefined ? 1 : g; s.world = false;
    }
    // a thin bright slash through a body (kills)
    cut(x, y, ang, len, life) {
      const s = take(this.ghosts, this.cur.g);
      s.on = true; s.kind = 'cut'; s.x = x; s.y = y; s.R = len; s.ang = ang; s.life = s.max = life; s.g = 1; s.world = false;
    }
    // a ghostly capsule (echo of a dash)
    line(x, y, x1, y1, w, life, g) {
      const s = take(this.ghosts, this.cur.g);
      s.on = true; s.kind = 'line'; s.x = x; s.y = y; s.r0 = x1; s.half = y1; s.R = w; s.life = s.max = life; s.g = g; s.world = true;
    }
    num(x, y, text, size, g, boxed, life, rise) {
      const n = take(this.nums, this.cur.n);
      n.on = true; n.x = x; n.y = y; n.vx = (Math.random() - 0.5) * 30; n.text = text; n.size = size; n.g = g === undefined ? 1 : g;
      n.boxed = !!boxed; n.life = n.max = life || 0.8; n.rise = rise === undefined ? 26 : rise; n.streak = 0;
      return n;
    }
    invert(x, y, rmax, life, mode, world) {
      if (this.reduceMotion) { rmax = Math.min(rmax, 60); life *= 0.6; }
      const v = take(this.invs, this.cur.v);
      v.on = true; v.x = x; v.y = y; v.r = 0; v.rmax = rmax; v.life = v.max = life; v.mode = mode || 0; v.world = world !== false;
    }
    wave(x, y, speed, amp, life) {
      if (this.reduceMotion) return;
      const w = take(this.waves, this.cur.w);
      w.on = true; w.x = x; w.y = y; w.r = 0; w.speed = speed; w.amp = amp; w.life = w.max = life;
    }

    // ---- update
    update(dtReal, dtWorld) {
      for (const p of this.parts) {
        if (!p.on) continue;
        const dt = p.world ? dtWorld : dtReal;
        if (dt <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) { p.on = false; continue; }
        const d = Math.exp(-p.drag * dt);
        p.vx *= d; p.vy *= d; p.vy += p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      for (const s of this.shards) {
        if (!s.on) continue;
        const dt = dtWorld > 0 ? dtWorld : 0;
        if (dt <= 0) continue;
        s.life -= dt;
        if (s.life <= 0) { s.on = false; continue; }
        const t = 1 - s.life / s.max;
        if (s.gather && t > 0.45) {
          // pulled back to the husk
          const k = 1 - Math.exp(-dt * 18);
          s.x += (s.gx - s.x) * k; s.y += (s.gy - s.y) * k;
          s.rot += (0 - s.rot) * k;
          s.vx = s.vy = 0;
        } else {
          const d = Math.exp(-5 * dt);
          s.vx *= d; s.vy *= d;
          s.x += s.vx * dt; s.y += s.vy * dt; s.rot += s.vr * dt; s.vr *= d;
        }
      }
      for (const r of this.rings) { if (!r.on) continue; r.life -= r.world ? dtWorld : dtReal; if (r.life <= 0) r.on = false; }
      for (const g of this.ghosts) { if (!g.on) continue; g.life -= g.world ? Math.max(dtWorld, dtReal * 0.15) : dtReal; if (g.life <= 0) g.on = false; }
      for (const v of this.invs) {
        if (!v.on) continue;
        v.life -= dtReal;
        if (v.life <= 0) { v.on = false; continue; }
        const t = 1 - v.life / v.max;
        v.r = v.mode === 1 ? v.rmax : v.rmax * V.ease.outCubic(t);
      }
      for (const n of this.nums) {
        if (!n.on) continue;
        n.life -= dtReal;
        if (n.life <= 0) { n.on = false; continue; }
        n.x += n.vx * dtReal; n.vx *= Math.exp(-dtReal * 4);
      }
      for (const w of this.waves) {
        if (!w.on) continue;
        w.life -= dtReal;
        if (w.life <= 0) { w.on = false; continue; }
        w.r += w.speed * dtReal;
      }
    }

    // ---- draw (world-space transform already applied)
    drawUnder(ctx, U) {
      for (const r of this.rings) {
        if (!r.on || !r.fill) continue;
        const t = 1 - r.life / r.max;
        const rad = r.r0 + (r.r1 - r.r0) * V.ease.outCubic(t);
        ctx.fillStyle = PZ.Rigs.G(r.g * (1 - t));
        ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, TAU); ctx.fill();
      }
    }
    drawOver(ctx, U) {
      const G = PZ.Rigs.G;
      // smears + afterimages
      for (const g of this.ghosts) {
        if (!g.on) continue;
        const t = 1 - g.life / g.max;
        const lum = g.g * (1 - t);
        if (g.kind === 'star') {
          // grows fast, collapses: a sharp four-point glint
          const k = t < 0.25 ? V.ease.outCubic(t / 0.25) : 1 - V.ease.inCubic((t - 0.25) / 0.75);
          const L = g.R * k, w = g.R * 0.16 * k;
          ctx.fillStyle = G(g.g);
          ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.ang);
          ctx.beginPath();
          ctx.moveTo(L, 0); ctx.lineTo(w, w); ctx.lineTo(0, L * 0.62); ctx.lineTo(-w, w); ctx.lineTo(-L, 0); ctx.lineTo(-w, -w); ctx.lineTo(0, -L * 0.62); ctx.lineTo(w, -w);
          ctx.closePath(); ctx.fill();
          ctx.restore();
          continue;
        }
        if (g.kind === 'cut') {
          const k = 1 - t;
          const L = g.R * (0.6 + 0.4 * V.ease.outCubic(Math.min(1, t * 4)));
          ctx.strokeStyle = G(k); ctx.lineWidth = Math.max(U, 4 * U * k); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(g.x - Math.cos(g.ang) * L, g.y - Math.sin(g.ang) * L); ctx.lineTo(g.x + Math.cos(g.ang) * L, g.y + Math.sin(g.ang) * L); ctx.stroke();
          continue;
        }
        if (g.kind === 'line') {
          ctx.strokeStyle = G(lum); ctx.lineWidth = g.R * 2 * (1 - t * 0.5); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(g.r0, g.half); ctx.stroke();
          continue;
        }
        if (g.kind === 'smear') {
          const R = g.R, inner = R * (0.35 + 0.4 * t);
          const a0 = g.ang - g.half * (0.6 + 0.4 * t), a1 = g.ang + g.half * (0.6 + 0.4 * t);
          ctx.fillStyle = G(lum);
          ctx.beginPath();
          ctx.arc(g.x, g.y, R, a0, a1);
          ctx.arc(g.x, g.y, inner, a1, a0, true);
          ctx.closePath();
          ctx.fill();
        } else {
          PZ.Rigs.draw(ctx, g.a, g.e, { fill: G(lum), detail: G(0), outline: null, lw: U }, U);
        }
      }
      // shards
      for (const s of this.shards) {
        if (!s.on) continue;
        const t = 1 - s.life / s.max;
        ctx.save();
        ctx.translate(s.x, s.y); ctx.rotate(s.rot);
        const sc = s.gather && t > 0.45 ? 1 - (t - 0.45) / 0.55 * 0.6 : 1;
        ctx.scale(sc, sc);
        ctx.fillStyle = G(s.gather ? 1 - t * 0.5 : 1 - t * t);
        ctx.beginPath(); ctx.moveTo(s.p[0], s.p[1]); ctx.lineTo(s.p[2], s.p[3]); ctx.lineTo(s.p[4], s.p[5]); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      // particles: batched into one path per brightness (and, for streaks, per width), not one draw call
      // each. The output is 1-bit dither, so 32 brightness levels are indistinguishable from more.
      this.drawParts(ctx);
      this.drawNums(ctx, U);
      // rings
      for (const r of this.rings) {
        if (!r.on || r.fill) continue;
        const t = 1 - r.life / r.max;
        const rad = r.r0 + (r.r1 - r.r0) * V.ease.outCubic(t);
        ctx.strokeStyle = G(r.g * (1 - t));
        ctx.lineWidth = r.w * (1 - t * 0.6) * U;
        ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, TAU); ctx.stroke();
      }
    }
  }

  // keys: squares 0..31 (brightness); streaks 32 + level * 16 + width (half-px steps). A counting sort by key,
  // then one path per key.
  const NKEY = 32 + 32 * 16;
  FX.prototype.drawParts = function (ctx) {
    const G = PZ.Rigs.G, P = this.parts, N = P.length;
    if (!this.pkey) { this.pkey = new Int16Array(N); this.porder = new Int16Array(N); this.pcount = new Int32Array(NKEY + 1); }
    const key = this.pkey, order = this.porder, cnt = this.pcount;
    cnt.fill(0);
    let any = 0;
    for (let i = 0; i < N; i++) {
      const p = P[i];
      if (!p.on) { key[i] = -1; continue; }
      const t = p.life / p.max;
      const lum = p.g * (p.kind === 2 ? Math.sin(t * Math.PI) : t);
      const lv = Math.max(0, Math.min(31, Math.round(lum * 31)));
      if (lv === 0) { key[i] = -1; continue; } // too dim to show
      const k = p.kind === 1 ? 32 + lv * 16 + Math.max(1, Math.min(15, Math.round(p.size * 2))) : lv;
      key[i] = k; cnt[k + 1]++; any++;
    }
    if (!any) return;
    for (let k = 1; k <= NKEY; k++) cnt[k] += cnt[k - 1]; // cnt[k] = start of key k
    const end = this.pend || (this.pend = new Int32Array(NKEY));
    for (let k = 0; k < NKEY; k++) end[k] = cnt[k];
    for (let i = 0; i < N; i++) if (key[i] >= 0) order[end[key[i]]++] = i;
    ctx.lineCap = 'round';
    for (let k = 0; k < NKEY; k++) {
      const a = cnt[k], b = end[k];
      if (a === b) continue;
      ctx.beginPath();
      if (k < 32) {
        for (let j = a; j < b; j++) {
          const p = P[order[j]], t = p.life / p.max;
          const s = p.size * (p.kind === 2 ? 1 : 0.5 + 0.5 * t);
          ctx.rect(p.x - s / 2, p.y - s / 2, s, s);
        }
        ctx.fillStyle = G(k / 31); ctx.fill();
      } else {
        for (let j = a; j < b; j++) { const p = P[order[j]]; ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); }
        ctx.strokeStyle = G(((k - 32) >> 4) / 31); ctx.lineWidth = ((k - 32) & 15) / 2; ctx.stroke();
      }
    }
  };

  // Damage numbers / callouts: pop in with overshoot, rise, dissolve
  FX.prototype.drawNums = function (ctx, U) {
    const G = PZ.Rigs.G;
    const FONT = PZ.FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    let lastFont = null;
    for (const n of this.nums) {
      if (!n.on) continue;
      const t = 1 - n.life / n.max;
      const pop = t < 0.14 ? 0.4 + 0.9 * V.ease.outBack(t / 0.14) : 1.3 - 0.3 * Math.min(1, (t - 0.14) / 0.2);
      const y = n.y - n.rise * V.ease.outCubic(Math.min(1, t * 1.6));
      const lum = n.g * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
      const sz = Math.round(n.size * pop * U * 2) / 2; // half-px steps: font strings are cached and reused
      const fk = sz * 2 | 0;
      const font = this.fonts[fk] || (this.fonts[fk] = `800 ${sz}px ${FONT}`);
      if (lastFont !== font) { ctx.font = font; lastFont = font; }
      if (n.boxed) {
        const w = ctx.measureText(n.text).width + sz * 0.5;
        ctx.fillStyle = G(lum); ctx.fillRect(n.x - w / 2, y - sz * 0.62, w, sz * 1.2);
        ctx.fillStyle = '#000'; ctx.fillText(n.text, n.x, y + sz * 0.04);
      } else {
        ctx.strokeStyle = '#000'; ctx.lineWidth = 3.5 * U; ctx.strokeText(n.text, n.x, y);
        ctx.fillStyle = G(lum); ctx.fillText(n.text, n.x, y);
      }
    }
    ctx.textBaseline = 'alphabetic';
  };

  PZ.FX = FX;
})();
