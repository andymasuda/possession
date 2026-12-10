// Short Verlet chains for tails, pennants, fuses, wisps. Fixed-size, allocation-free.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  class Chain {
    constructor(n, seg, x, y) {
      this.n = n; this.seg = seg;
      this.x = new Float32Array(n); this.y = new Float32Array(n);
      this.ox = new Float32Array(n); this.oy = new Float32Array(n);
      this.reset(x, y);
    }
    reset(x, y) {
      for (let i = 0; i < this.n; i++) { this.x[i] = this.ox[i] = x; this.y[i] = this.oy[i] = y + i * 0.01; }
    }
    // anchor: root position; (dx,dy): rest direction the chain hangs toward; dt: seconds
    update(dt, ax, ay, dx, dy, damping, stiffness) {
      if (dt <= 0) return;
      const n = this.n, X = this.x, Y = this.y, OX = this.ox, OY = this.oy;
      const damp = Math.pow(damping, dt * 60);
      X[0] = ax; Y[0] = ay; OX[0] = ax; OY[0] = ay;
      for (let i = 1; i < n; i++) {
        const vx = (X[i] - OX[i]) * damp, vy = (Y[i] - OY[i]) * damp;
        OX[i] = X[i]; OY[i] = Y[i];
        // gentle pull toward rest pose
        const rx = X[i - 1] + dx * this.seg, ry = Y[i - 1] + dy * this.seg;
        X[i] += vx + (rx - X[i]) * stiffness * dt * 60;
        Y[i] += vy + (ry - Y[i]) * stiffness * dt * 60;
      }
      // distance constraints
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < n; i++) {
          const ddx = X[i] - X[i - 1], ddy = Y[i] - Y[i - 1];
          const d = Math.sqrt(ddx * ddx + ddy * ddy) || 1e-6;
          const k = (d - this.seg) / d;
          X[i] -= ddx * k; Y[i] -= ddy * k;
        }
      }
    }
  }

  PZ.Chain = Chain;
})();
