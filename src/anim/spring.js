// Second-order dynamics (frequency f, damping z, response r) for procedural motion.
// y'' driven toward x: k2*y'' + k1*y' + y = x + k3*x'
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  class Spring {
    constructor(f, z, r, x0) {
      this.set(f, z, r);
      this.xp = x0 || 0;
      this.y = x0 || 0;
      this.yd = 0;
    }
    set(f, z, r) {
      this.k1 = z / (Math.PI * f);
      this.k2 = 1 / ((2 * Math.PI * f) * (2 * Math.PI * f));
      this.k3 = (r * z) / (2 * Math.PI * f);
      return this;
    }
    reset(x) { this.xp = x; this.y = x; this.yd = 0; }
    update(T, x) {
      if (T <= 0) return this.y;
      const xd = (x - this.xp) / T;
      this.xp = x;
      const k2 = Math.max(this.k2, (T * T) / 2 + (T * this.k1) / 2, T * this.k1);
      this.y += T * this.yd;
      this.yd += (T * (x + this.k3 * xd - this.y - this.k1 * this.yd)) / k2;
      return this.y;
    }
    // add an impulse to velocity (kicks, pops)
    kick(v) { this.yd += v; }
  }

  // Angular spring: unwraps target to stay continuous
  class AngleSpring extends Spring {
    update(T, x) {
      let d = x - this.xp;
      while (d > Math.PI) { x -= Math.PI * 2; d -= Math.PI * 2; }
      while (d < -Math.PI) { x += Math.PI * 2; d += Math.PI * 2; }
      return super.update(T, x);
    }
  }

  // Smooth value noise (1D) for shake etc.
  function hash1(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }
  function noise1(x) {
    const i = Math.floor(x), f = x - i;
    const u = f * f * (3 - 2 * f);
    return (hash1(i) * (1 - u) + hash1(i + 1) * u) * 2 - 1;
  }

  PZ.Spring = Spring;
  PZ.AngleSpring = AngleSpring;
  PZ.noise1 = noise1;
  PZ.hash1 = hash1;
})();
