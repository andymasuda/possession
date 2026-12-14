// Spring camera: gentle lead toward motion/aim, zoom punches, trauma shake, directional kick.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  class Camera {
    constructor() {
      this.x = new PZ.Spring(1.1, 1.0, 0, 640);
      this.y = new PZ.Spring(1.1, 1.0, 0, 400);
      this.zoom = new PZ.Spring(2.2, 0.55, 0, 1);
      this.kx = new PZ.Spring(6, 0.35, 0, 0);
      this.ky = new PZ.Spring(6, 0.35, 0, 0);
      this.trauma = 0;
      this.t = 0;
      this.zoomPunch = 0;
      this.zoomBase = 1; // a cinematic's framing (the Necromancer's end)
      this.scale = 1; // device px per world unit (before zoom)
      this.cw = 1; this.ch = 1;
      this.cx = 640; this.cy = 400; this.z = 1; this.sx = 0; this.sy = 0;
      this.shakeMul = 1;
      this.topPad = 0; this.botPad = 0;
    }
    resize(cw, ch, W, H, dpr) {
      this.cw = cw; this.ch = ch;
      this.topPad = 66 * dpr; this.botPad = 38 * dpr;
      const availH = ch - this.topPad - this.botPad;
      this.scale = Math.min(cw / (W + 50), availH / (H + 34));
    }
    snap(x, y) { this.x.reset(x); this.y.reset(y); this.zoom.reset(1); }
    addTrauma(v) { this.trauma = Math.min(1, this.trauma + v); }
    kick(dx, dy, amt) { this.kx.kick(dx * amt * 60); this.ky.kick(dy * amt * 60); }
    punch(z) { this.zoomPunch = Math.max(this.zoomPunch, z); }
    update(dt, tx, ty) {
      this.t += dt;
      this.cx = this.x.update(dt, tx);
      this.cy = this.y.update(dt, ty);
      this.zoomPunch *= Math.exp(-dt * 7);
      this.z = this.zoom.update(dt, this.zoomBase + this.zoomPunch);
      this.trauma = Math.max(0, this.trauma - dt * 1.7);
      const sh = this.trauma * this.trauma * 14 * this.shakeMul;
      this.sx = sh * PZ.noise1(this.t * 26) + this.kx.update(dt, 0);
      this.sy = sh * PZ.noise1(this.t * 26 + 91.7) + this.ky.update(dt, 0);
      this.rot = this.trauma * this.trauma * 0.012 * this.shakeMul * PZ.noise1(this.t * 19 + 33);
    }
    // world -> device px
    k() { return this.scale * this.z; }
    ox() { return this.cw / 2 + (this.topPad - this.botPad) * 0; }
    toScreenX(wx) { return (wx - this.cx - this.sx) * this.k() + this.cw / 2; }
    toScreenY(wy) { return (wy - this.cy - this.sy) * this.k() + (this.ch + this.topPad - this.botPad) / 2; }
    toWorldX(px) { return (px - this.cw / 2) / this.k() + this.cx + this.sx; }
    toWorldY(py) { return (py - (this.ch + this.topPad - this.botPad) / 2) / this.k() + this.cy + this.sy; }
    apply(ctx) {
      const k = this.k();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.translate(this.cw / 2, (this.ch + this.topPad - this.botPad) / 2);
      ctx.rotate(this.rot || 0);
      ctx.scale(k, k);
      ctx.translate(-this.cx - this.sx, -this.cy - this.sy);
    }
  }

  PZ.Camera = Camera;
})();
