// Scene renderer: draws the world in grayscale to an offscreen canvas, then the 1-bit post pass
// maps it to two palette colors. Interpolates simulation state for perfectly smooth motion.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});
  const V = PZ.V;
  const TAU = Math.PI * 2;
  const BURROW_FEET = 50, BURROW_DEEP = 185; // the King's burrow: the floor line below his centre (1.25 r), and how far down hides him
  const RING_K = 1.25, RING_TICKS = 12, MAX_RINGS = 24, RISE_RING = 0.35; // raise rings (see drawRaiseRings)
  const G = PZ.Rigs.G;
  const NOSOUND = new Proxy({}, { get: () => () => {} });
  const A = new Proxy({}, { get: (_, k) => (PZ.Audio && PZ.Audio.ok ? PZ.Audio[k].bind(PZ.Audio) : NOSOUND[k]) });

  // the dark around your spirit: its clear radius as your host dies and once closed in (world px), the width of its
  // edge, how far a heartbeat draws it in, the world seconds it takes to close, and its strength
  const SPIRIT_DARK = { far: 330, near: 150, fade: 240, beat: 24, build: 4, k: 1.25 };

  const PALETTES = {
    ink: { name: 'Ink & Bone', fg: '#e8e0cc', bg: '#1a1a1a' },
    ice: { name: 'Ice on Navy', fg: '#bfeaf5', bg: '#0b1630' },
    blood: { name: 'Blood on Black', fg: '#e0303a', bg: '#0b0607' },
    ash: { name: 'Ash on Slate', fg: '#ece7de', bg: '#46423f' }, // deed: Last Gasp
    moss: { name: 'Moss on Loam', fg: '#c6d98a', bg: '#141a0f' }, // deed: Ascension
    rust: { name: 'Rust on Iron', fg: '#e0874c', bg: '#22262b' }, // deed: Skewered
    verdigris: { name: 'Verdigris', fg: '#7fe0c0', bg: '#0a1f1c' }, // deed: Puppeteer's Feast
    sepia: { name: 'Sepia', fg: '#f0d9b0', bg: '#4a3020' }, // deed: Untouched
    ecto: { name: 'Ectoplasm', fg: '#b8ffe0', bg: '#1b0f2e' }, // deed: Laid to Rest
    phosphor: { name: 'Phosphor', fg: '#39ff6a', bg: '#04140a' }, // deed: Unbroken Guard
  };
  // draw a square sprite at (x, y), D world units a side, cropped to the rect (0, 0)-(W, H): the part of a clip()
  // a frame can have for free (the crop is in world space, so the camera's roll does not matter)
  function blitIn(ctx, img, x, y, D, W, H) {
    const x0 = Math.max(x, 0), y0 = Math.max(y, 0), x1 = Math.min(x + D, W), y1 = Math.min(y + D, H);
    if (x1 <= x0 || y1 <= y0) return;
    const k = img.width / D;
    ctx.drawImage(img, (x0 - x) * k, (y0 - y) * k, (x1 - x0) * k, (y1 - y0) * k, x0, y0, x1 - x0, y1 - y0);
  }
  // Firefox draws every dashed stroke on the CPU and uploads it: a frame of telegraphs, halos and marked husks
  // spends milliseconds there. So in Firefox the scene context lays dashes itself: it keeps a polyline copy of the
  // path as it is built (arcs, curves and rects flattened finely enough not to show), and a dashed stroke() strokes
  // the dashes of that copy as plain paths (none wider than about 150 px), then puts the real path back for any fill() that follows. What it
  // cannot copy (arcTo, a Path2D, a transform changed part way through a path) is left to the browser's own dashes.
  function emulateDashes(c) {
    const N = {};
    for (const k of ['beginPath', 'moveTo', 'lineTo', 'closePath', 'arc', 'ellipse', 'rect', 'roundRect', 'quadraticCurveTo', 'bezierCurveTo', 'arcTo', 'stroke', 'setLineDash',
      'restore', 'setTransform', 'resetTransform', 'transform', 'translate', 'rotate', 'scale']) N[k] = c[k];
    // the path as flat numbers: an op code, then its arguments (cheap to keep; flattened only for a dashed stroke)
    const cmds = [];
    let ok = true, tv = 0, tv0 = 0;
    c.beginPath = function () { cmds.length = 0; ok = true; tv0 = tv; return N.beginPath.call(this); };
    c.moveTo = function (x, y) { cmds.push(0, x, y); return N.moveTo.call(this, x, y); };
    c.lineTo = function (x, y) { cmds.push(1, x, y); return N.lineTo.call(this, x, y); };
    c.closePath = function () { cmds.push(2); return N.closePath.call(this); };
    c.arc = function (x, y, r, a0, a1, ccw) { cmds.push(3, x, y, r, a0, a1, ccw ? 1 : 0); return N.arc.call(this, x, y, r, a0, a1, !!ccw); };
    c.ellipse = function (x, y, rx, ry, rot, a0, a1, ccw) { cmds.push(4, x, y, rx, ry, rot, a0, a1, ccw ? 1 : 0); return N.ellipse.call(this, x, y, rx, ry, rot, a0, a1, !!ccw); };
    c.rect = function (x, y, w, h) { cmds.push(5, x, y, w, h); return N.rect.call(this, x, y, w, h); };
    c.roundRect = function (x, y, w, h, r) {
      const rr = typeof r === 'number' ? r : Array.isArray(r) && r.length === 1 && typeof r[0] === 'number' ? r[0] : -1;
      if (rr < 0 || !(w > 0) || !(h > 0)) ok = false; else cmds.push(6, x, y, w, h, rr);
      return N.roundRect.call(this, x, y, w, h, r);
    };
    c.quadraticCurveTo = function (qx, qy, x, y) { cmds.push(7, qx, qy, x, y); return N.quadraticCurveTo.call(this, qx, qy, x, y); };
    c.bezierCurveTo = function (ax, ay, bx, by, x, y) { cmds.push(8, ax, ay, bx, by, x, y); return N.bezierCurveTo.call(this, ax, ay, bx, by, x, y); };
    c.arcTo = function (...a) { ok = false; return N.arcTo.apply(this, a); };
    // the copy is in the coordinates the path was built in: a transform changed part way makes it no copy
    for (const k of ['restore', 'setTransform', 'resetTransform', 'transform', 'translate', 'rotate', 'scale']) { const f = N[k]; c[k] = function (...a) { tv++; return f.apply(this, a); }; }
    const ARGS = [2, 2, 0, 6, 8, 4, 5, 4, 6];
    c.stroke = function (path) {
      if (path !== undefined) return N.stroke.call(this, path);
      const D0 = this.getLineDash();
      if (!D0.length || !ok || tv !== tv0) return N.stroke.call(this);
      const D = D0.length % 2 ? D0.concat(D0) : D0;
      let per = 0; for (const d of D) per += d;
      if (!(per > 0)) return N.stroke.call(this);
      const off = ((this.lineDashOffset % per) + per) % per;
      const subs = flattenPath(cmds);
      const m = this.getTransform();
      DB.n = 0; DB.max = 150 / (Math.hypot(m.a, m.b) || 1);
      N.setLineDash.call(this, []);
      N.beginPath.call(this);
      for (const sp of subs) if (sp.length >= 4) dashLine(this, N, sp, sp.closed, D, off);
      if (DB.n) N.stroke.call(this);
      N.setLineDash.call(this, D0);
      // the path as it was, for whatever is done with it next
      N.beginPath.call(this);
      for (let i = 0; i < cmds.length; ) {
        const op = cmds[i], a = cmds;
        switch (op) {
          case 0: N.moveTo.call(this, a[i + 1], a[i + 2]); break;
          case 1: N.lineTo.call(this, a[i + 1], a[i + 2]); break;
          case 2: N.closePath.call(this); break;
          case 3: N.arc.call(this, a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5], !!a[i + 6]); break;
          case 4: N.ellipse.call(this, a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5], a[i + 6], a[i + 7], !!a[i + 8]); break;
          case 5: N.rect.call(this, a[i + 1], a[i + 2], a[i + 3], a[i + 4]); break;
          case 6: N.roundRect.call(this, a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5]); break;
          case 7: N.quadraticCurveTo.call(this, a[i + 1], a[i + 2], a[i + 3], a[i + 4]); break;
          case 8: N.bezierCurveTo.call(this, a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5], a[i + 6]); break;
        }
        i += 1 + ARGS[op];
      }
    };
  }
  // The batch of dashes waiting to be stroked: how many, the box they cover, and how wide it may grow. A path wider
  // than a quarter of the view is drawn on the CPU, so a long dashed line is stroked a stretch at a time.
  const DB = { n: 0, x0: 0, y0: 0, x1: 0, y1: 0, max: 150 };
  function dashFits(x0, y0, x1, y1) {
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
    if (DB.n) {
      const nx0 = Math.min(DB.x0, ax), ny0 = Math.min(DB.y0, ay), nx1 = Math.max(DB.x1, bx), ny1 = Math.max(DB.y1, by);
      if (nx1 - nx0 > DB.max || ny1 - ny0 > DB.max) return false;
      DB.x0 = nx0; DB.y0 = ny0; DB.x1 = nx1; DB.y1 = ny1;
    } else { DB.x0 = ax; DB.y0 = ay; DB.x1 = bx; DB.y1 = by; }
    DB.n++;
    return true;
  }
  // the recorded path as subpaths of flat points (each with .closed), arcs and curves flattened finely enough
  // that a stroke along them cannot be told from the curve (the chord sags under a tenth of a unit)
  function flattenPath(a) {
    const subs = [];
    let cur = null;
    const start = (x, y) => { cur = [x, y]; cur.closed = false; subs.push(cur); };
    const to = (x, y) => { if (!cur) start(x, y); else cur.push(x, y); };
    const close = () => { if (cur) { cur.closed = true; const x = cur[0], y = cur[1]; start(x, y); } };
    const curve = (cx, cy, rx, ry, rot, a0, a1, ccw) => {
      let sw;
      if (!ccw) sw = a1 - a0 >= TAU ? TAU : ((a1 - a0) % TAU + TAU) % TAU;
      else sw = a0 - a1 >= TAU ? -TAU : -(((a0 - a1) % TAU + TAU) % TAU);
      const st = Math.min(0.3, Math.sqrt(0.8 / Math.max(rx, ry, 0.01)));
      const n = Math.max(1, Math.ceil(Math.abs(sw) / st)), cr = Math.cos(rot), sr = Math.sin(rot);
      for (let i = 0; i <= n; i++) {
        const t = a0 + (sw * i) / n, ex = Math.cos(t) * rx, ey = Math.sin(t) * ry;
        to(cx + ex * cr - ey * sr, cy + ex * sr + ey * cr);
      }
    };
    for (let i = 0; i < a.length; ) {
      switch (a[i]) {
        case 0: start(a[i + 1], a[i + 2]); i += 3; break;
        case 1: to(a[i + 1], a[i + 2]); i += 3; break;
        case 2: close(); i += 1; break;
        case 3: curve(a[i + 1], a[i + 2], a[i + 3], a[i + 3], 0, a[i + 4], a[i + 5], a[i + 6]); i += 7; break;
        case 4: curve(a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5], a[i + 6], a[i + 7], a[i + 8]); i += 9; break;
        case 5: { const x = a[i + 1], y = a[i + 2], w = a[i + 3], h = a[i + 4]; start(x, y); cur.push(x + w, y, x + w, y + h, x, y + h); close(); i += 5; break; }
        case 6: { const P = loopRoundRect(a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5]), m = P.length; start(P[m - 2], P[m - 1]); for (let k = 0; k < m - 2; k += 2) cur.push(P[k], P[k + 1]); cur.closed = true; /* from (x + r, y), as the browser lays it */ start(a[i + 1], a[i + 2]); i += 6; break; }
        case 7: {
          const qx = a[i + 1], qy = a[i + 2], x = a[i + 3], y = a[i + 4];
          if (!cur) start(qx, qy);
          const x0 = cur[cur.length - 2], y0 = cur[cur.length - 1];
          for (let k = 1; k <= 12; k++) { const t = k / 12, u = 1 - t; to(u * u * x0 + 2 * u * t * qx + t * t * x, u * u * y0 + 2 * u * t * qy + t * t * y); }
          i += 5; break;
        }
        case 8: {
          const ax = a[i + 1], ay = a[i + 2], bx = a[i + 3], by = a[i + 4], x = a[i + 5], y = a[i + 6];
          if (!cur) start(ax, ay);
          const x0 = cur[cur.length - 2], y0 = cur[cur.length - 1];
          for (let k = 1; k <= 16; k++) { const t = k / 16, u = 1 - t; to(u * u * u * x0 + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x, u * u * u * y0 + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y); }
          i += 7; break;
        }
        default: return subs;
      }
    }
    return subs;
  }
  // one subpath's dashes (flat points; dash array D of even length, starting `off` into it), drawn with the
  // context's own moveTo/lineTo (N): a dash that runs on past a vertex goes on as one line, joined like the browser's
  function dashLine(c, N, P, closed, D, off) {
    const n = P.length, segs = closed ? n / 2 : n / 2 - 1;
    let idx = 0, o = off;
    for (let g = 0; g < 2 * D.length && o >= D[idx]; g++) { o -= D[idx]; idx = (idx + 1) % D.length; }
    let rem = Math.max(0, D[idx] - o), pen = false;
    for (let k = 0; k < segs; k++) {
      const x0 = P[2 * k], y0 = P[2 * k + 1], x1 = P[(2 * k + 2) % n], y1 = P[(2 * k + 3) % n];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (!(L > 0)) continue;
      const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
      let d = 0;
      // each step ends a dash or a gap exactly on its boundary, or ends the segment: nothing for a float to stall on
      while (d < L) {
        const fin = L - d >= rem, e = fin ? d + rem : L;
        if (idx % 2 === 0 && e - d > 0.5) { // (a sliver of a dash is not drawn: a near-zero round-capped piece is a slow path)
          const sx = x0 + ux * d, sy = y0 + uy * d, ex = x0 + ux * e, ey = y0 + uy * e;
          if (!dashFits(sx, sy, ex, ey)) { N.stroke.call(c); N.beginPath.call(c); pen = false; DB.n = 0; dashFits(sx, sy, ex, ey); }
          if (!pen) { N.moveTo.call(c, sx, sy); pen = true; }
          N.lineTo.call(c, ex, ey);
        }
        if (fin) { idx = (idx + 1) % D.length; rem = D[idx]; pen = false; } else rem -= L - d;
        d = e;
      }
    }
  }
  // a closed outline (flat [x0, y0, x1, y1, ...]) as dash segments, laid from its first point the way setLineDash
  // would lay them: dashed strokes are drawn on the CPU in Firefox, plain segments are not. `p` takes moveTo/lineTo:
  // a context or a Path2D.
  function dashLoop(p, P, on, off) {
    const n = P.length;
    let ph = 0; // distance into the current on+off period
    for (let k = 0; k < n; k += 2) {
      const x0 = P[k], y0 = P[k + 1], x1 = P[(k + 2) % n], y1 = P[(k + 3) % n];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (!(L > 0)) continue;
      const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
      let d = 0;
      // each step ends a dash or a gap exactly on its boundary (no drift for a float to stall on), or ends the side
      while (d < L) {
        const inOn = ph < on, rem = (inOn ? on : on + off) - ph, e = Math.min(L, d + rem);
        const fresh = !(d === 0 && ph > 0), ends = d + rem <= L || k + 2 >= n;
        // a dash may turn the corner; a sliver of one that starts and ends on this side is left out (a near-zero
        // round-capped piece is a slow path in Firefox)
        if (inOn && !(fresh && ends && e - d < 0.5)) { if (fresh) p.moveTo(x0 + ux * d, y0 + uy * d); p.lineTo(x0 + ux * e, y0 + uy * e); }
        if (d + rem <= L) ph = inOn ? on : 0; else ph += e - d;
        d = e;
      }
    }
  }
  function dashRect(p, x, y, w, h, on, off) { dashLoop(p, [x, y, x + w, y, x + w, y + h, x, y + h], on, off); }
  // the outline of a circle, or of a rounded rect, as a closed polyline
  function loopCircle(x, y, r) { const P = [], n = 48; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * TAU; P.push(x + Math.cos(a) * r, y + Math.sin(a) * r); } return P; }
  function loopRoundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    const P = [], C = [[x + w - r, y + r, -Math.PI / 2], [x + w - r, y + h - r, 0], [x + r, y + h - r, Math.PI / 2], [x + r, y + r, Math.PI]];
    for (const [cx, cy, a0] of C) for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2); P.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    return P;
  }
  function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }

  class Renderer {
    constructor(glCanvas, settings) {
      this.glCanvas = glCanvas;
      this.settings = settings;
      this.gecko = typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent);
      this.newScene();
      this.post = new PZ.Post(glCanvas);
      if (!this.post.ok) {
        // fallback: plain 2D canvas, tinted
        const c2 = document.createElement('canvas');
        c2.id = glCanvas.id; c2.className = glCanvas.className;
        glCanvas.replaceWith(c2);
        this.glCanvas = c2;
        this.fallbackCtx = c2.getContext('2d');
      }
      this.camera = new PZ.Camera();
      this.fx = new PZ.FX(); this.fx.gecko = this.gecko;
      this.anims = new Map();
      this.pendingPop = new Map();
      this.riseAt = new Map(); // floor-start rise: id -> riseClock time its body climbs out of its ring
      this.handBursts = []; // the grave hands that just burst up: { x, y, r, t } (see drawArts)
      this.riseRings = []; // the floor-start rings themselves (visual only; mid-floor rings live on s.raises)
      this.riseClock = 0; // real time, held while the floor's wipe still covers the screen
      this.lastHitDir = new Map();
      this.drawList = [];
      this.cacheFloor = document.createElement('canvas');
      this.cachePillars = document.createElement('canvas');
      this.cacheEdges = document.createElement('canvas'); // the pillars' outlines alone: laid over the telegraphs
      this.cacheDecal = document.createElement('canvas');
      this.decals = []; this.decalArena = null;
      this.arenaKey = null;
      this.time = 0;
      this.vignette = 0;
      this.spDark = { k: 0, on: false, real: 0, world: 0, beat: 0, x: 0, y: 0 }; // see spiritDark
      this.wipe = 0;
      this.dust = [];
      for (let i = 0; i < 46; i++) this.dust.push({ x: Math.random() * 1280, y: Math.random() * 800, vx: (Math.random() - 0.5) * 8, vy: -4 - Math.random() * 8, s: 1 + Math.random() * 2, g: 0.18 + Math.random() * 0.25, ph: Math.random() * 10 });
      this.hullX = new Float32Array(64); this.hullY = new Float32Array(64); this.hullOut = new Int32Array(64);
      this.makeSprites();
      this.onBanner = null;
      this.onEssence = null;
      this.onShake = null;
      this.essenceTarget = { x: 0, y: 0 };
      this.resize();
    }

    makeSprites() {
      // radial light sprite
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.35, 'rgba(255,255,255,0.45)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
      this.lightSprite = c;
      // a small one for bolts: drawn ~120 units across, so a 256 px source is wasted minification
      const c2 = document.createElement('canvas');
      c2.width = c2.height = 64;
      c2.getContext('2d').drawImage(c, 0, 0, 64, 64);
      this.lightSmall = c2;
    }

    hatch(dense) {
      const key = dense ? '_hatchD' : '_hatchN';
      if (this[key]) return this[key];
      const n = dense ? 6 : 9;
      const c = document.createElement('canvas');
      c.width = c.height = n;
      const g = c.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
      g.strokeStyle = '#fff'; g.lineWidth = dense ? 2.2 : 2;
      g.beginPath();
      g.moveTo(-1, n + 1); g.lineTo(n + 1, -1);
      g.moveTo(-1, 1); g.lineTo(1, -1);
      g.moveTo(n - 1, n + 1); g.lineTo(n + 1, n - 1);
      g.stroke();
      this[key] = this.ctx.createPattern(c, 'repeat');
      return this[key];
    }

    // ---- Firefox keeps the scene canvas on the GPU only while its own profile allows. Each frame it counts the
    // draws: a frame fails when any draw falls back to the CPU, or when more than 66% of them are cache misses (a
    // shape it has not drawn before, which in a game of moving bodies is most of them). Once 30% of frames fail it
    // moves the canvas to the CPU for good, and every frame must then be read back for the WebGL pass: ~25 FPS at
    // 1440p in place of the display's own rate. So, in Firefox:
    //  - each frame is padded with one 1-px solid fill per two shapes drawn. A solid fill is an "uncached draw",
    //    never a miss, so the ratio stays under the line however busy the frame (in an unseen corner, over black);
    //  - if the canvas is moved to the CPU anyway (the JS side of a frame's drawing jumps from under a millisecond to
    //    many), it is replaced by a fresh canvas, which starts on the GPU again. A few times a session at most.
    // (No draw may stroke a zero-length arc, a zero-size ellipse, or a zero-length round-capped line either: those
    // fall back to the CPU, and fail the frame.)
    newScene() {
      const old = this.scene;
      this.scene = document.createElement('canvas');
      if (old) { this.scene.width = old.width; this.scene.height = old.height; }
      this.ctx = this.scene.getContext('2d', { alpha: false, willReadFrequently: false });
      this.shapes = 0;
      if (!this.gecko) return;
      const c = this.ctx, self = this, fill = c.fill, stroke = c.stroke, fillText = c.fillText, strokeText = c.strokeText;
      c.fill = function (a, b) { self.shapes++; return a === undefined ? fill.call(this) : fill.call(this, a, b); };
      c.stroke = function (a) { self.shapes++; return a === undefined ? stroke.call(this) : stroke.call(this, a); };
      c.fillText = function (t, x, y, w) { self.shapes++; return w === undefined ? fillText.call(this, t, x, y) : fillText.call(this, t, x, y, w); };
      c.strokeText = function (t, x, y, w) { self.shapes++; return w === undefined ? strokeText.call(this, t, x, y) : strokeText.call(this, t, x, y, w); };
      emulateDashes(c);
    }
    // the padding, last in a frame's drawing
    padForProfile() {
      if (!this.gecko) return;
      const n = Math.ceil(this.shapes * 0.6) + 16, c = this.ctx;
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.fillStyle = '#000';
      for (let i = 0; i < n; i++) c.fillRect(0, 0, 1, 1);
      this.shapes = 0;
    }
    // the watchdog: tJs = ms of JS spent drawing this frame, tPost = ms of its upload and post pass. A canvas moved to
    // the CPU can still draw quickly while its readback for the WebGL pass drags every frame (a steady ~60 FPS at
    // 1440p that never looked slow to the drawing time alone), so both count.
    watchScene(tJs, tPost) {
      if (!this.gecko || this.scene.width * this.scene.height < 1e6) return;
      const w = this.wd || (this.wd = { slow: 0, fast: 0, swaps: 0, at: -1e9 });
      tPost = tPost || 0;
      if (tJs < 2 && tPost < 3) { w.fast = Math.min(w.fast + 1, 600); w.slow = 0; return; }
      if (tJs + tPost > 6) w.slow++; else w.slow = 0;
      // on the GPU it ran fast for a while; now 20 frames running are slow: it was moved to the CPU
      if (w.slow >= 20 && w.fast >= 60 && w.swaps < 4 && this.time - w.at > 5) { w.swaps++; w.at = this.time; w.slow = w.fast = 0; this.newScene(); }
    }

    // The 2D scene is drawn at `dpr` scene px per CSS px; the post pass maps it onto the display canvas at the
    // device's own resolution, so the dither stays crisp however coarse the scene is. Every frame the scene is
    // uploaded into WebGL, and in some browsers (Firefox) that upload costs in proportion to its pixels: the Detail
    // setting trades them away. sharp: the device's resolution. fast: 0.6 px per CSS px. auto: 1 px per CSS px,
    // stepped coarser by the frame-rate governor (main.js) while frames run slow. this.dpr = scene px per CSS px.
    resize() {
      const dev = Math.min(2, window.devicePixelRatio || 1);
      const res = this.settings.res;
      const dpr = res === 'sharp' ? dev : res === 'fast' ? Math.min(dev, 0.6) : Math.min(dev, 1) * (this.autoScale || 1);
      this.dpr = dpr; this.devDpr = dev;
      const w = Math.floor(window.innerWidth * dpr), h = Math.floor(window.innerHeight * dpr);
      this.scene.width = w; this.scene.height = h;
      this.glCanvas.width = Math.floor(window.innerWidth * dev); this.glCanvas.height = Math.floor(window.innerHeight * dev);
      this.post.size(this.scene.width, this.scene.height);
      this.glCanvas.style.width = window.innerWidth + 'px';
      this.glCanvas.style.height = window.innerHeight + 'px';
      this.camera.resize(w, h, 1280, 800, dpr);
      this.arenaKey = null;
      this.dirty = true; // a held menu frame must be drawn again at the new size
    }

    reset() {
      this.anims.clear();
      this.pendingPop.clear();
      this.riseAt.clear(); this.riseRings.length = 0; this.riseClock = 0;
      this.lastHitDir.clear();
      this.fx.clear();
      this.handBursts.length = 0; this.sweepFan = null; this.snatchAt = -1;
      this.kingText = null; this.spikes = null; // no decree outlives its floor
      this.intro = null; this.barsK = 0;
      this.spDark.k = 0; this.spDark.on = false;
    }

    // ------------------------------------------------------------------ caches
    buildCaches(s) {
      const A = s.arena;
      const k = this.camera.scale;
      const w = Math.ceil(A.W * k) + 4, h = Math.ceil(A.H * k) + 4;
      for (const c of [this.cacheFloor, this.cachePillars, this.cacheDecal, this.cacheEdges]) { c.width = w; c.height = h; }
      const U = this.dpr / k;
      // ---- floor engraving (into cacheDecal, kept as the clean floor; cacheFloor is it plus the decals: one blit)
      let g = this.cacheDecal.getContext('2d');
      g.setTransform(k, 0, 0, k, 0, 0);
      g.fillStyle = '#000'; g.fillRect(0, 0, A.W, A.H);
      const rng = new PZ.RNG(A.seedVisual || 7);
      g.lineCap = 'round';
      if (s.act === 1) {
        // flagstones
        g.strokeStyle = G(0.16); g.lineWidth = 1.5 * U;
        const sz = 80;
        for (let y = 0; y < A.H; y += sz) {
          const off = ((y / sz) % 2) * sz * 0.5;
          g.beginPath(); g.moveTo(0, y); g.lineTo(A.W, y); g.stroke();
          for (let x = -off; x < A.W; x += sz * 1.5) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + sz); g.stroke(); }
        }
        // carved sigils
        g.strokeStyle = G(0.2);
        for (let i = 0; i < 4; i++) {
          const x = rng.range(150, A.W - 150), y = rng.range(150, A.H - 150), r = rng.range(30, 60);
          g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
          g.beginPath(); g.arc(x, y, r * 0.6, 0, TAU); g.stroke();
          for (let j = 0; j < 6; j++) { const a = j * TAU / 6; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); }
        }
      } else if (s.act === 2) {
        g.strokeStyle = G(0.15); g.lineWidth = 1.4 * U;
        for (let i = 0; i < 7; i++) {
          const x = rng.range(0, A.W), y = rng.range(0, A.H);
          for (let r = 20; r < 260; r += 26) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); }
        }
        g.strokeStyle = G(0.1);
        for (let y = 30; y < A.H; y += 46) {
          g.beginPath();
          for (let x = 0; x <= A.W; x += 20) { const yy = y + Math.sin(x * 0.02 + y) * 6; if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy); }
          g.stroke();
        }
      } else if (A.throneRoom) {
        // the Throne Room: the flagstones his decrees are read from (160 world units, 8 × 5), a runner to the dais
        const T = 160;
        g.strokeStyle = G(0.2); g.lineWidth = 1.6 * U;
        g.beginPath();
        for (let x = T; x < A.W; x += T) { g.moveTo(x, 0); g.lineTo(x, A.H); }
        for (let y = T; y < A.H; y += T) { g.moveTo(0, y); g.lineTo(A.W, y); }
        g.stroke();
        g.strokeStyle = G(0.08); g.lineWidth = 1 * U;
        g.beginPath();
        for (let y = 0; y < A.H; y += T) for (let x = 0; x < A.W; x += T) g.rect(x + 9, y + 9, T - 18, T - 18);
        g.stroke();
        const rx = A.W / 2;
        g.strokeStyle = G(0.14); g.lineWidth = 1.4 * U;
        g.beginPath();
        g.moveTo(rx - 74, 190); g.lineTo(rx - 74, A.H); g.moveTo(rx + 74, 190); g.lineTo(rx + 74, A.H);
        g.moveTo(rx - 62, 190); g.lineTo(rx - 62, A.H); g.moveTo(rx + 62, 190); g.lineTo(rx + 62, A.H);
        for (let y = 230; y < A.H; y += 56) { g.moveTo(rx - 40, y + 14); g.lineTo(rx, y); g.lineTo(rx + 40, y + 14); }
        g.stroke();
      } else {
        g.strokeStyle = G(0.15); g.lineWidth = 1.4 * U;
        const cx = A.W / 2, cy = A.H / 2;
        for (let i = 0; i < 32; i++) { const a = i * TAU / 32; g.beginPath(); g.moveTo(cx + Math.cos(a) * 60, cy + Math.sin(a) * 60); g.lineTo(cx + Math.cos(a) * 900, cy + Math.sin(a) * 900); g.stroke(); }
        for (let r = 80; r < 800; r += 70) {
          g.beginPath();
          for (let j = 0; j <= 8; j++) { const a = j * TAU / 8 + Math.PI / 8; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; if (j === 0) g.moveTo(x, y); else g.lineTo(x, y); }
          g.stroke();
        }
      }
      // grit
      g.fillStyle = G(0.22);
      for (let i = 0; i < 900; i++) { const x = rng.range(0, A.W), y = rng.range(0, A.H), sz = rng.range(1, 2.2) * U; g.fillRect(x, y, sz, sz); }
      this.cacheScale = k;
      this.buildPillars(s);
      if (this.decalArena !== s.arena) { this.decals = []; this.decalArena = s.arena; }
      this.redrawDecals();
    }

    // the static things that stand on the floor: pillars, and the King's throne (whole, or burst)
    buildPillars(s) {
      const A = s.arena, k = this.cacheScale, U = this.dpr / k;
      const w = this.cachePillars.width, h = this.cachePillars.height;
      const g = this.cachePillars.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      g.setTransform(k, 0, 0, k, 0, 0);
      const pat = g.createPattern(this.hatchTile(), 'repeat');
      pat.setTransform(new DOMMatrix().scale(1 / k, 1 / k));
      for (const ob of A.obstacles) {
        if (ob.border || ob.bell) continue;
        g.beginPath();
        if (ob.kind === 'circle') g.arc(ob.x, ob.y, ob.r, 0, TAU);
        else g.roundRect(ob.x, ob.y, ob.w, ob.h, 6);
        g.fillStyle = '#000'; g.fill();
        g.fillStyle = pat; g.fill();
        g.strokeStyle = G(1); g.lineWidth = 2.5 * U; g.stroke();
        // inner cap
        g.beginPath();
        const ins = 7;
        if (ob.kind === 'circle') g.arc(ob.x, ob.y, Math.max(2, ob.r - ins), 0, TAU);
        else g.roundRect(ob.x + ins, ob.y + ins, Math.max(2, ob.w - ins * 2), Math.max(2, ob.h - ins * 2), 3);
        g.fillStyle = '#000'; g.fill();
        g.strokeStyle = G(1); g.lineWidth = 1.2 * U; g.stroke();
      }
      if (A.throne) this.drawThrone(g, A.throne, !!(s.king && s.king.form > 1), pat, U);
      // their outlines and ring hatching, into their own layer: drawn again over the telegraphs, so an attack's area
      // never hides where the pillars stand. The outlines (a dark rule inside a light one, to read on a light fill as
      // on the floor) at 60%; the ring's "\" lines at full, crossing the telegraph's "/" (off a telegraph they land
      // on the pillar's own lines, and change nothing)
      const e = this.cacheEdges.getContext('2d');
      e.setTransform(1, 0, 0, 1, 0, 0);
      e.clearRect(0, 0, this.cacheEdges.width, this.cacheEdges.height);
      e.setTransform(k, 0, 0, k, 0, 0);
      for (const ob of A.obstacles) {
        if (ob.border || ob.bell) continue;
        e.beginPath(); // (one small path each: one path across the whole hall would be a slow path in Firefox)
        if (ob.kind === 'circle') e.arc(ob.x, ob.y, ob.r, 0, TAU);
        else e.roundRect(ob.x, ob.y, ob.w, ob.h, 6);
        // the light rule at 60%, then the dark one atop it (it takes the light rule's 60%, edges and all)
        e.globalAlpha = 0.6; e.strokeStyle = G(1); e.lineWidth = 2.5 * U; e.stroke();
        e.globalAlpha = 1; e.globalCompositeOperation = 'source-atop';
        e.strokeStyle = G(0); e.lineWidth = 0.9 * U; e.stroke();
        e.globalCompositeOperation = 'source-over';
      }
      const clear = e.createPattern(this.hatchTile(true), 'repeat');
      clear.setTransform(new DOMMatrix().scale(1 / k, 1 / k));
      e.fillStyle = clear;
      for (const ob of A.obstacles) {
        if (ob.border || ob.bell) continue;
        e.beginPath();
        if (ob.kind === 'circle') { e.arc(ob.x, ob.y, ob.r, 0, TAU); e.moveTo(ob.x + Math.max(2, ob.r - 7), ob.y); e.arc(ob.x, ob.y, Math.max(2, ob.r - 7), 0, TAU); }
        else { e.roundRect(ob.x, ob.y, ob.w, ob.h, 6); e.roundRect(ob.x + 7, ob.y + 7, Math.max(2, ob.w - 14), Math.max(2, ob.h - 14), 3); }
        e.fill('evenodd');
      }
    }

    // The throne on its dais: a high back of bone spires behind him, armrests ending in skulls. Burst, the
    // spires are stumps and the dais is strewn with them.
    drawThrone(g, T, broken, pat, U) {
      g.lineJoin = 'round'; g.lineCap = 'round';
      // the dais: three steps
      for (let i = 0; i < 3; i++) {
        const ins = i * 16;
        g.beginPath(); g.roundRect(T.x - 200 + ins, T.y - 74 + ins * 0.4, 400 - ins * 2, 160 - ins * 1.4, 10);
        g.fillStyle = '#000'; g.fill();
        g.strokeStyle = G(0.75 - i * 0.18); g.lineWidth = (2 - i * 0.4) * U; g.stroke();
      }
      // the back: seven spires, the middle tallest (or what is left of them)
      const rng = new PZ.RNG(31);
      g.beginPath();
      g.moveTo(T.x - 118, T.y - 6);
      for (let i = 0; i < 7; i++) {
        const cx = T.x - 102 + i * 34, tall = 40 + (3 - Math.abs(i - 3)) * 16;
        const top = T.y - 30 - (broken ? rng.range(6, 18) : tall);
        g.lineTo(cx - 12, T.y - 32);
        if (broken) { g.lineTo(cx - 8, top + 6); g.lineTo(cx - 2, top); g.lineTo(cx + 3, top + 8); g.lineTo(cx + 9, top + 2); }
        else g.lineTo(cx, top);
        g.lineTo(cx + 12, T.y - 32);
      }
      g.lineTo(T.x + 118, T.y - 6);
      g.closePath();
      g.fillStyle = '#000'; g.fill();
      g.fillStyle = pat; g.fill();
      g.strokeStyle = G(1); g.lineWidth = 2.4 * U; g.stroke();
      // the seat's rim and the armrests, each ending in a skull
      g.beginPath();
      g.moveTo(T.x - 84, T.y - 8); g.lineTo(T.x + 84, T.y - 8);
      g.roundRect(T.x - 96, T.y - 8, 24, 88, 6); g.roundRect(T.x + 72, T.y - 8, 24, 88, 6);
      g.fillStyle = '#000'; g.fill();
      g.strokeStyle = G(1); g.lineWidth = 2 * U; g.stroke();
      g.beginPath(); g.arc(T.x - 84, T.y + 88, 13, 0, TAU); g.moveTo(T.x + 97, T.y + 88); g.arc(T.x + 84, T.y + 88, 13, 0, TAU);
      g.fillStyle = G(0.9); g.fill();
      g.fillStyle = '#000';
      g.beginPath();
      for (const sx of [T.x - 84, T.x + 84]) { g.rect(sx - 7, T.y + 87, 5, 5); g.rect(sx + 2, T.y + 87, 5, 5); }
      g.fill();
      if (broken) {
        // shards of the spires, flung down the dais
        g.fillStyle = G(0.8);
        g.beginPath();
        for (let i = 0; i < 22; i++) {
          const x = T.x + rng.range(-190, 190), y = T.y + rng.range(10, 95), a = rng.range(0, TAU), L = rng.range(5, 13);
          g.moveTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.lineTo(x + Math.cos(a + 2.6) * L * 0.4, y + Math.sin(a + 2.6) * L * 0.4); g.lineTo(x + Math.cos(a - 2.6) * L * 0.4, y + Math.sin(a - 2.6) * L * 0.4);
        }
        g.fill();
      }
    }

    // ------------------------------------------------------------------ decals: the floor remembers
    addDecal(d) {
      d.seed = (Math.random() * 1e9) | 0;
      this.decals.push(d);
      if (this.decals.length > 240) { this.decals.shift(); this.redrawDecals(); } else this.drawDecal(d);
    }
    // the floor cache = the clean engraving (kept in cacheDecal) with every decal added on top
    redrawDecals() {
      const g = this.cacheFloor.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'copy';
      g.drawImage(this.cacheDecal, 0, 0);
      g.globalCompositeOperation = 'source-over';
      for (const d of this.decals) this.drawDecal(d);
    }
    drawDecal(d) {
      const g = this.cacheFloor.getContext('2d');
      const k = this.cacheScale || 1;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.globalCompositeOperation = 'lighter'; // as the decal layer used to be added over the floor
      const rng = new PZ.RNG(d.seed);
      const r = d.r;
      if (d.kind === 'splat') {
        g.fillStyle = G(0.2);
        g.beginPath();
        const n = 12;
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * TAU, rr = r * rng.range(0.22, 0.55);
          const x = d.x + Math.cos(a) * rr, y = d.y + Math.sin(a) * rr;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.fill();
        // droplets thrown along the killing blow
        g.fillStyle = G(0.26);
        const drops = 9 + Math.floor(rng.range(0, 7));
        for (let i = 0; i < drops; i++) {
          const dist = r * rng.range(0.6, 1.2 + 3.2 * Math.min(1, d.mag));
          const a = d.ang + rng.range(-0.5, 0.5) * (d.mag > 0.2 ? 1 : 6);
          const sz = Math.max(1.2, r * 0.22 * (1 - dist / (r * 4.8)));
          g.beginPath(); g.arc(d.x + Math.cos(a) * dist, d.y + Math.sin(a) * dist, sz, 0, TAU); g.fill();
        }
        g.fillStyle = G(0.24);
        for (let i = 0; i < 10; i++) { const a = rng.range(0, TAU), dd = rng.range(r, r * 2.4); g.fillRect(d.x + Math.cos(a) * dd, d.y + Math.sin(a) * dd, 2, 2); }
      } else if (d.kind === 'scorch') {
        g.strokeStyle = G(0.2); g.lineWidth = 2; g.lineCap = 'round';
        for (let i = 0; i < 22; i++) {
          const a = rng.range(0, TAU), r0 = r * rng.range(0.25, 0.5), r1 = r * rng.range(0.75, 1.25);
          g.beginPath(); g.moveTo(d.x + Math.cos(a) * r0, d.y + Math.sin(a) * r0); g.lineTo(d.x + Math.cos(a) * r1, d.y + Math.sin(a) * r1); g.stroke();
        }
        g.fillStyle = G(0.16); g.beginPath(); g.arc(d.x, d.y, r * 0.35, 0, TAU); g.fill();
      } else if (d.kind === 'crack') {
        g.strokeStyle = G(0.5); g.lineWidth = 1.6; g.lineJoin = 'miter';
        const branches = 4 + Math.floor(rng.range(0, 3));
        for (let b = 0; b < branches; b++) {
          let x = d.x, y = d.y, a = d.ang + rng.range(-1.25, 1.25);
          g.beginPath(); g.moveTo(x, y);
          const segs = 3 + Math.floor(rng.range(0, 2));
          for (let i = 0; i < segs; i++) { a += rng.range(-0.55, 0.55); const L = r * rng.range(0.25, 0.5); x += Math.cos(a) * L; y += Math.sin(a) * L; g.lineTo(x, y); }
          g.stroke();
        }
        g.fillStyle = G(0.4);
        for (let i = 0; i < 6; i++) { const a = d.ang + rng.range(-1.4, 1.4), dd = rng.range(4, r * 1.3); g.fillRect(d.x + Math.cos(a) * dd, d.y + Math.sin(a) * dd, 2.5, 2.5); }
      }
      g.globalCompositeOperation = 'source-over';
    }

    // HP pips knocked off an enemy fly away as little squares
    shatterPips(ev) {
      const U = this.U || 1;
      const n = Math.min(ev.maxHp, 12);
      const sz = 5 * U, gap = 2.5 * U;
      const w = n * sz + (n - 1) * gap;
      const y = ev.y + ev.r + 12;
      const before = Math.min(ev.maxHp, ev.hp + ev.amount);
      for (let i = ev.hp; i < before && i < n; i++) {
        const px = ev.x - w / 2 + i * (sz + gap) + sz / 2;
        this.fx.particle(px, y, (ev.dirx || 0) * 120 + (Math.random() - 0.5) * 140, -140 - Math.random() * 120, 0.6, sz * 1.15, 1, 0, false, 1.5, 700);
        this.fx.particle(px, y, (Math.random() - 0.5) * 260, -60 - Math.random() * 160, 0.4, sz * 0.5, 1, 0, false, 2, 500);
      }
    }
    // the hatching of the things that stand on the floor: it runs "\", across the telegraphs' "/", so where an
    // attack's area covers a pillar the two cross (clear: lines only, for the layer laid over the telegraphs)
    hatchTile(clear) {
      const key = clear ? '_tileC' : '_tileP';
      if (this[key]) return this[key];
      const n = 7;
      const c = document.createElement('canvas');
      c.width = c.height = n;
      const g = c.getContext('2d');
      if (!clear) { g.fillStyle = '#000'; g.fillRect(0, 0, n, n); }
      g.strokeStyle = '#fff'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(-1, -1); g.lineTo(n + 1, n + 1); g.moveTo(n - 1, -1); g.lineTo(n + 1, 1); g.moveTo(-1, n - 1); g.lineTo(1, n + 1); g.stroke();
      return (this[key] = c);
    }

    // ------------------------------------------------------------------ events -> choreography
    consume(s) {
      this.lastS = s;
      const fx = this.fx, cam = this.camera;
      const shake = this.settings.reduceMotion ? 0 : this.settings.shake;
      cam.shakeMul = shake;
      let X = this.introSync(s, 0);
      for (const ev of s.events) {
        if (ev.type === 'introend') { if (this.intro) this.introEnd(s, ev.skipped); X = null; continue; }
        if (X && X.M.event && X.M.event(this, s, X, ev)) continue; // (an entrance may hold the floor's arrival back for its own beats)
        switch (ev.type) {
          case 'hit': {
            const a = this.anims.get(ev.id);
            const dx = ev.dirx || 0, dy = ev.diry || 0, ang = Math.atan2(dy, dx);
            if (a) {
              a.flash = 0.1;
              // recoil + squash: the body is shoved and springs back
              const kick = (ev.player ? 260 : 230) + 90 * Math.min(4, ev.amount);
              a.rx.kick(dx * kick); a.ry.kick(dy * kick);
              a.stretch.kick(-2.4 - 0.7 * Math.min(4, ev.amount));
            }
            this.lastHitDir.set(ev.id, [dx, dy]);
            const r = ev.r || 14;
            const cx = ev.x - dx * r * 0.55, cy = ev.y - dy * r * 0.55;
            fx.burst(cx, cy, ev.big ? 16 : 9, ev.big ? 560 : 420, 0.28, 2.6, 1, { kind: 1, ang, spread: 1.4 });
            if (ev.player) {
              cam.addTrauma(0.5); cam.kick(dx, dy, 5);
              fx.invert(ev.x, ev.y, 70, 0.12, 1);
              fx.wave(ev.x, ev.y, 900, 7, 0.35);
              fx.star(cx, cy, 30, ang + Math.PI / 4, 0.16);
              fx.num(ev.x, ev.y - r - 14, '-' + ev.amount, 15, 1, true, 0.9);
              A.hurt();
            } else {
              const mine = ev.byPlayer;
              fx.star(cx, cy, (mine ? 20 : 13) + 7 * Math.min(4, ev.amount), ang + Math.PI / 4 + (Math.random() - 0.5) * 0.5, mine ? 0.14 : 0.1, mine ? 1 : 0.75);
              if (ev.amount > 0) {
                const sz = (mine ? 13 : 10) + 3 * Math.min(4, ev.amount) + (ev.bonus ? 2 : 0);
                fx.num(ev.x + dx * 10 + (Math.random() - 0.5) * 16, ev.y - r - 8, String(ev.amount), sz, mine ? 1 : 0.72, ev.bonus > 0, 0.75);
              }
              if (ev.pips) this.shatterPips(ev);
              if (mine) {
                cam.addTrauma(ev.big ? 0.32 : 0.18); cam.kick(dx, dy, ev.big ? 3 : 1.6);
                if (ev.big) fx.invert(ev.x, ev.y, 38, 0.07, 1);
              } else cam.addTrauma(0.08);
              A.hit(ev.amount, ev.ff, ev.bonus, ev.r);
            }
            break;
          }
          case 'death': {
            const d = this.lastHitDir.get(ev.id) || [0, 0];
            const enemyHusk = ev.team === 'enemy' && !ev.pit;
            const sp = ev.byPlayer ? 1.6 : 1;
            fx.shatter(ev.x, ev.y, ev.r * 1.1, d[0] * sp, d[1] * sp, enemyHusk, ev.r > 30 ? 16 : 9);
            fx.burst(ev.x, ev.y, 18, 300, 0.5, 3, 1, { drag: 4 });
            fx.ring(ev.x, ev.y, ev.r, ev.r * 3.2, 0.35, 2.5, 1);
            if (ev.elite) { fx.ring(ev.x, ev.y, ev.r, ev.r * 5, 0.5, 2, 1); cam.punch(0.025); }
            if (ev.team === 'enemy') {
              const hd = Math.atan2(d[1], d[0]);
              if (ev.byPlayer) {
                // impact frame: a hard inverted disc for a beat, then a slash through the body
                fx.invert(ev.x, ev.y, ev.r * 2.6 + 10, 0.07, 1);
                fx.cut(ev.x, ev.y, hd + Math.PI / 2 + (Math.random() - 0.5) * 0.6, ev.r * 2.4 + 16, 0.22);
                fx.burst(ev.x, ev.y, 14, 650, 0.35, 2.4, 1, { kind: 1, ang: hd, spread: 0.9 });
                cam.addTrauma(0.22); cam.kick(d[0], d[1], 3.5); cam.punch(0.006 * Math.min(5, ev.combo || 1));
              }
              if (!ev.pit) this.addDecal({ kind: 'splat', x: ev.x, y: ev.y, r: ev.r, ang: hd, mag: Math.hypot(d[0], d[1]) });
              if (ev.body !== 'shade') A.kill(ev.combo || 1, ev.byPlayer);
            }
            break;
          }
          case 'multikill': {
            const words = ['', '', 'DOUBLE', 'TRIPLE', 'QUADRA', 'MASSACRE'];
            const txt = spaced(ev.n < words.length ? words[ev.n] : 'MASSACRE ×' + ev.n);
            // one callout per streak: it re-pops and grows as the streak climbs
            const c = this.comboNum;
            const size = 14 + Math.min(6, ev.n) * 1.6;
            if (c && c.on && c.streak === this.streakId) {
              c.text = txt; c.size = size; c.boxed = ev.n >= 4; c.life = c.max = 1.3;
              c.x += (ev.x - c.x) * 0.3;
            } else {
              this.streakId = (this.streakId || 0) + 1;
              this.comboNum = fx.num(ev.x, ev.y - 50, txt, size, 1, ev.n >= 4, 1.3, 30);
              this.comboNum.streak = this.streakId;
            }
            cam.punch(0.008 * Math.min(6, ev.n));
            if (ev.n >= 3) fx.wave(ev.x, ev.y, 900, 6 + ev.n, 0.4);
            A.multikill(ev.n);
            break;
          }
          case 'leap':
            for (let i = 0; i < 16; i++) { const t = i / 16; fx.particle(ev.x0 + (ev.x1 - ev.x0) * t + (Math.random() - 0.5) * 10, ev.y0 + (ev.y1 - ev.y0) * t + (Math.random() - 0.5) * 10, 0, 0, 0.25, 3.5, 1, 2, false); }
            fx.star(ev.x1, ev.y1, 26, Math.random(), 0.14);
            A.reflect();
            break;
          case 'parry':
            A.swing('arc', true);
            fx.ring(ev.x, ev.y, 8, 34, 0.18, 2, 1, false);
            break;
          case 'deflect':
            A.parry(ev.n);
            fx.star(ev.x, ev.y, 48, ev.ang, 0.22, 1);
            fx.burst(ev.x, ev.y, 22, 580, 0.3, 2, 1, { kind: 1, ang: ev.ang, spread: 1.6 });
            fx.ring(ev.x, ev.y, 10, 130, 0.4, 3, 1);
            fx.invert(ev.x, ev.y, 130, 0.18, 1);
            fx.wave(ev.x, ev.y, 600, 10, 0.5);
            cam.punch(0.04);
            cam.addTrauma(0.42);
            cam.kick(Math.cos(ev.ang), Math.sin(ev.ang), 0.42);
            this.flashText = { text: ev.n > 1 ? `PARRIED ×${ev.n}` : 'PARRIED', t: 0.9 };
            break;
          case 'toostill':
            // refused: the world is too still to parry in
            A.mark();
            fx.ring(ev.x, ev.y, 18, 22, 0.25, 1, 0.6, false);
            this.flashText = { text: 'MOVE TO PARRY', t: 0.7 };
            break;
          case 'glint':
            A.tink();
            fx.star(ev.x, ev.y - ev.r * 0.6, 16, Math.PI / 4, 0.14, 1);
            break;
          case 'hooked': // the Gravedigger's grapnel bites (a body, or a husk you fish)
            fx.burst(ev.x, ev.y, 7, 160, 0.25, 2, 0.9, { kind: 1 });
            break;
          case 'anchor': // your grapnel bites a wall: chips fly back off it, and you go to it
            fx.burst(ev.x, ev.y, 12, 260, 0.35, 2.5, 1, { ang: ev.ang + Math.PI, spread: 1.6, kind: 1 });
            cam.kick(Math.cos(ev.ang), Math.sin(ev.ang), 3);
            A.clang();
            break;
          case 'tetherend': // set down against it
            fx.burst(ev.x, ev.y, 7, 110, 0.35, 2.5, 0.6, { drag: 3 });
            break;
          case 'hooksnap': // a parried grapnel: the chain snaps back
            fx.star(ev.x, ev.y, 24, 0, 0.16);
            fx.burst(ev.x, ev.y, 10, 240, 0.3, 2, 1, { kind: 1 });
            break;
          case 'reflect':
            fx.star(ev.x, ev.y, 28, ev.ang, 0.18);
            fx.ring(ev.x, ev.y, 4, 30, 0.2, 2, 1, false);
            A.reflect();
            break;
          case 'mark':
            fx.ring(ev.x, ev.y, 34, 10, 0.3, 2, 1, false);
            A.mark();
            break;
          case 'reaper': {
            const a = this.anims.get(ev.id);
            if (a) a.pop.kick(2.5);
            fx.ring(ev.x, ev.y, 14, 46, 0.22, 2, 1, false);
            A.reaper();
            break;
          }
          case 'echo': {
            if (ev.kind === 'arc') fx.smear(ev.x, ev.y, ev.ang, ev.R, ev.half, 0.22, 0.45);
            else if (ev.kind === 'dash') fx.line(ev.x, ev.y, ev.x1, ev.y1, ev.w * 0.6, 0.25, 0.45);
            else if (ev.kind === 'blast') fx.ring(ev.x, ev.y, 10, ev.R * 0.85, 0.3, 3, 0.6);
            A.echo(ev.kind);
            break;
          }
          case 'hostleft': // Open Grave: your old host lies down
            fx.ring(ev.x, ev.y, ev.r, ev.r + 22, 0.3, 2, 0.7, false);
            fx.burst(ev.x, ev.y, 8, 90, 0.5, 2.5, 0.5, { drag: 4 });
            A.clang();
            break;
          case 'crumble':
            A.clang();
            fx.shatter(ev.x, ev.y, ev.r, 0, 0, false, 8);
            fx.burst(ev.x, ev.y, 14, 160, 0.6, 2.5, 0.6, { drag: 3 });
            break;
          case 'soulleave':
            // your soul slips out of the body that falls away (it flies on to his lantern: drawSoulFlight)
            fx.invert(ev.x, ev.y, 60, 0.25, 0);
            fx.ring(ev.x, ev.y, 6, 60, 0.45, 2, 0.8);
            cam.addTrauma(0.2);
            break;
          case 'eject': {
            fx.shatter(ev.x, ev.y, 18, 0, 0, false, 12);
            fx.invert(ev.x, ev.y, 150, 0.4, 0);
            fx.wave(ev.x, ev.y, 1300, 14, 0.6);
            fx.ring(ev.x, ev.y, 10, 120, 0.5, 3, 1);
            fx.burst(ev.x, ev.y, 34, 520, 0.6, 3, 1, { kind: 1 });
            cam.addTrauma(0.7); cam.punch(0.05);
            this.flashText = { text: this.snatchAt === this.time ? 'SNATCHED' : 'HOST DIED', t: 0.9 }; // (the Necromancer's soul took it: see 'snatched')
            A.eject();
            break;
          }
          case 'possess': {
            if (ev.last) {
              // into his lantern: it blazes up with your fire. You wear him as he is: his rig carries over, mid-pose.
              const na = this.anims.get(s.necro.unit.id);
              if (na) this.anims.set(ev.id, na);
              const L = na ? this.lantAt(na) : [ev.x, ev.y - 55];
              fx.invert(L[0], L[1], 125, 0.45, 0);
              for (let i = 0; i < 26; i++) {
                const a = (i / 26) * TAU, R = 110 + Math.random() * 40;
                fx.particle(L[0] + Math.cos(a) * R, L[1] + Math.sin(a) * R, -Math.cos(a) * R * 3.2, -Math.sin(a) * R * 3.2, 0.3, 2.5, 1, 1, false, 2);
              }
              fx.ring(L[0], L[1], 8, 160, 0.6, 3, 1); fx.ring(L[0], L[1], 30, 230, 0.8, 8, 0.35);
              fx.burst(L[0], L[1], 20, 260, 0.6, 2.5, 1, { drag: 3 });
              fx.wave(L[0], L[1], 700, 9, 0.5);
              cam.addTrauma(0.35); cam.punch(0.05); A.possess();
              break;
            }
            this.pendingPop.set(ev.id, 0.35);
            fx.invert(ev.x, ev.y, ev.enemy ? 70 : 125, ev.swift ? 0.25 : 0.42, 0);
            fx.wave(ev.x, ev.y, 700, 9, 0.5);
            // converging rays
            for (let i = 0; i < 26; i++) {
              const a = (i / 26) * TAU;
              const R = 110 + Math.random() * 40;
              fx.particle(ev.x + Math.cos(a) * R, ev.y + Math.sin(a) * R, -Math.cos(a) * R * 3.2, -Math.sin(a) * R * 3.2, 0.3, 2.5, 1, 1, false, 2);
            }
            // spirit streak from where it came
            const n = 10;
            for (let i = 0; i < n; i++) {
              const t = i / n;
              fx.particle(ev.fromX + (ev.x - ev.fromX) * t, ev.fromY + (ev.y - ev.fromY) * t, 0, -20, 0.25 + t * 0.2, 5 * (0.4 + t), 1, 2, false);
            }
            if (!ev.enemy) { cam.punch(0.04); cam.addTrauma(0.2); A.possess(); }
            break;
          }
          case 'strike': {
            const a = this.anims.get(ev.id);
            if (ev.kind === 'arc') fx.smear(ev.x, ev.y, ev.ang, ev.R, ev.half, 0.16, 0.95);
            if (ev.kind === 'shot') fx.burst(ev.x + Math.cos(ev.ang) * 18, ev.y + Math.sin(ev.ang) * 18, 6, 260, 0.15, 2, 1, { ang: ev.ang, spread: 0.8, kind: 1 });
            if (ev.kind === 'dash' && a) a.dashing = true;
            if (ev.player) cam.kick(Math.cos(ev.ang), Math.sin(ev.ang), 1.2);
            if (ev.kind !== 'detonate' && ev.kind !== 'blast' && ev.kind !== 'ring') A.swing(ev.kind);
            break;
          }
          case 'land': {
            const a = this.anims.get(ev.id);
            if (a) a.dashing = false;
            fx.ring(ev.x, ev.y, 8, 40, 0.25, 2, 0.8);
            fx.burst(ev.x, ev.y, 8, 140, 0.35, 2, 0.6, { drag: 5 });
            break;
          }
          case 'blast':
            if (ev.shock) {
              fx.ring(ev.x, ev.y, 10, ev.R, 0.3, 5, 1);
              fx.ring(ev.x, ev.y, 10, ev.R * 0.7, 0.25, 2, 1);
              fx.wave(ev.x, ev.y, 900, 10, 0.4);
              cam.addTrauma(0.3);
            } else if (ev.small) {
              fx.ring(ev.x, ev.y, 0, ev.R, 0.16, 0, 0.8, true, true);
              fx.ring(ev.x, ev.y, ev.R * 0.3, ev.R, 0.3, 3, 1);
              fx.burst(ev.x, ev.y, 18, ev.R * 4, 0.4, 2.6, 1, { drag: 5, kind: 1 });
              fx.invert(ev.x, ev.y, ev.R * 0.45, 0.06, 1);
              cam.addTrauma(0.18);
            } else {
              fx.ring(ev.x, ev.y, 0, ev.R, 0.22, 0, 1, true, true);
              fx.ring(ev.x, ev.y, ev.R * 0.4, ev.R * 1.15, 0.45, 4, 1);
              fx.burst(ev.x, ev.y, 40, ev.R * 5, 0.6, 3.5, 1, { drag: 5, kind: 1 });
              fx.wave(ev.x, ev.y, 1100, 12, 0.5);
              fx.invert(ev.x, ev.y, ev.R * 0.55, 0.12, 1);
              cam.addTrauma(0.55); cam.punch(0.02);
              this.addDecal({ kind: 'scorch', x: ev.x, y: ev.y, r: ev.R * 0.55, ang: 0, mag: 0 });
            }
            A.boom(ev.R, ev.small, ev.shock);
            break;
          case 'ring':
            fx.ring(ev.x, ev.y, ev.r0, ev.r1, 0.35, 6, 1);
            fx.ring(ev.x, ev.y, ev.r1, ev.r1 + 20, 0.3, 3, 1);
            fx.wave(ev.x, ev.y, 900, 10, 0.45);
            cam.addTrauma(0.45);
            break;
          case 'bell':
            A.bellPulse();
            fx.ring(ev.x, ev.y, 34, 170, 0.4, 5, 1);
            fx.wave(ev.x, ev.y, 700, 8, 0.4);
            cam.addTrauma(0.15);
            break;
          case 'spark':
            fx.burst(ev.x, ev.y, 7, 220, 0.2, 2, 1, { ang: ev.ang + Math.PI, spread: 2.2, kind: 1 });
            break;
          case 'summon':
            A.swing('summon');
            fx.ring(ev.x, ev.y, 30, 4, 0.4, 2, 1);
            fx.burst(ev.x, ev.y, 12, 120, 0.5, 2.5, 0.8, { grav: -200 });
            this.pendingPop.set(ev.id, 0.2);
            if (ev.ring !== undefined) this.riseFx(ev.x, ev.y, ev.r);
            break;
          case 'bombland': // a thrown Bomb comes down
            A.bombland();
            fx.ring(ev.x, ev.y, 10, 30, 0.22, 2, 0.8);
            fx.burst(ev.x, ev.y, 8, 140, 0.3, 2, 0.7, { drag: 5, kind: 1 });
            this.pendingPop.set(ev.id, 0.75);
            break;
          case 'raisemark': // a ring marks where something will climb out (drawn from s.raises while it waits)
            A.scrape();
            break;
          case 'raisecancel':
            break;
          case 'rise': // floor start: every body on the floor climbs out of its own ring as the floor opens
            if (!this.riseRings.length) A.scrape(true);
            this.riseAt.set(ev.id, this.riseClock + RISE_RING + ev.delay);
            this.riseRings.push({ x: ev.x, y: ev.y, r: ev.r, t0: this.riseClock + ev.delay });
            break;
          case 'shieldbreak':
            // the shield shatters: a hard clang and a spray of shards
            A.clang(); A.clang();
            fx.star(ev.x, ev.y, 34, (ev.ang || 0) + Math.PI / 4, 0.16, 1);
            fx.burst(ev.x, ev.y, 22, 520, 0.4, 2.6, 1, { kind: 1, ang: ev.ang || 0, spread: 2.2 });
            fx.ring(ev.x, ev.y, 6, 44, 0.26, 2.5, 1);
            cam.addTrauma(0.12);
            break;
          case 'shieldup':
            fx.ring(ev.x, ev.y, ev.r * 0.8, ev.r * 1.7, 0.25, 1.5, 1);
            break;
          case 'block': case 'clang':
            A.clang();
            fx.star(ev.x, ev.y, 22, (ev.ang || 0) + Math.PI / 4, 0.12, 0.9);
            fx.burst(ev.x, ev.y, 10, 380, 0.22, 2, 1, { kind: 1, ang: ev.ang || 0, spread: 2.5 });
            fx.ring(ev.x, ev.y, 4, 26, 0.18, 2, 1);
            // the King's ward: say why, now and then
            if (ev.ward && this.time - (this.wardSaid || -99) > 4) {
              this.wardSaid = this.time;
              const N = this.lastS && this.lastS.necro;
              this.flashText = { text: !ev.necro ? 'ONLY ROYAL HOSTS CAN HURT HIM' : N && N.phase < 2 ? 'KILL HIS CARRIERS FIRST' : N && N.phase < 3 ? 'KILL THE STEED FIRST' : 'KILL THE KING FIRST', t: 1.6 };
            }
            break;
          case 'ward': case 'secondskin': case 'eternal':
            A.ward();
            fx.ring(ev.x, ev.y, 10, 60, 0.4, 3, 1);
            fx.ring(ev.x, ev.y, 20, 80, 0.5, 1.5, 1);
            fx.invert(ev.x, ev.y, 50, 0.15, 1);
            if (ev.type === 'eternal') this.flashText = { text: 'ETERNAL FLAME', t: 1.4 };
            if (ev.type === 'secondskin') this.flashText = { text: 'SECOND SKIN', t: 1.0 };
            break;
          case 'slam': {
            const ix = ev.x - (ev.nx || 0) * (ev.r || 14), iy = ev.y - (ev.ny || 0) * (ev.r || 14);
            fx.burst(ix, iy, 16, 340, 0.35, 3, 1, { kind: 1, ang: Math.atan2(ev.ny || 0, ev.nx || 0), spread: 2.2 });
            fx.burst(ix, iy, 10, 120, 0.7, 3, 0.6, { drag: 3 });
            fx.star(ix, iy, 34, Math.atan2(ev.ny || 0, ev.nx || 0) + Math.PI / 4, 0.16);
            fx.num(ev.x, ev.y - (ev.r || 14) - 26, spaced('SLAM'), 11, 1, true, 0.8, 18);
            cam.addTrauma(0.38); cam.kick(-(ev.nx || 0), -(ev.ny || 0), 3);
            this.addDecal({ kind: 'crack', x: ix, y: iy, r: ev.r || 14, ang: Math.atan2(ev.ny || 0, ev.nx || 0), mag: 1 });
            A.slam();
            break;
          }
          case 'revenant':
            fx.ring(ev.x, ev.y, 10, 160, 0.7, 3, 1);
            if (this.onBanner) this.onBanner('REVENANT KILLED', 'one of its perks joins your next draft');
            break;
          case 'heal':
            A.heal();
            fx.burst(ev.x, ev.y, 8, 60, 0.6, 3, 1, { grav: -160, drag: 1 });
            break;
          case 'toll':
            A.toll();
            fx.wave(s.player.x, s.player.y, 900, 10, 1.2);
            cam.addTrauma(0.3);
            if (this.onBanner) this.onBanner('SHADES', 'they can\'t be killed');
            this.tollFlash = 1;
            break;
          case 'shade':
            fx.ring(ev.x, ev.y, 60, 0, 0.5, 3, 1);
            fx.burst(ev.x, ev.y, 20, 200, 0.6, 3, 0.5);
            if (ev.ring !== undefined) this.riseFx(ev.x, ev.y, ev.r);
            break;
          case 'knell': // Death Knell: a ring of sound out to its reach
            A.knell();
            fx.ring(ev.x, ev.y, 20, ev.r, 0.45, 3, 1);
            fx.wave(ev.x, ev.y, ev.r * 2, 6, 0.5);
            cam.addTrauma(0.15);
            break;
          case 'portal':
            A.portal();
            fx.ring(ev.x, ev.y, 10, 200, 0.8, 4, 1);
            fx.ring(ev.x, ev.y, 10, 120, 0.6, 2, 1);
            fx.wave(ev.x, ev.y, 1000, 10, 0.9);
            if (this.onBanner && !s.boss) this.onBanner('PORTAL OPEN', '');
            break;
          case 'exit':
            fx.invert(ev.x, ev.y, 2600, 0.7, 0);
            fx.wave(ev.x, ev.y, 1600, 16, 0.6);
            if (ev.ascend && this.onBanner) this.onBanner('ASCENDED', '');
            break;
          case 'fall':
            A.fall();
            fx.ring(ev.x, ev.y, 26, 0, 0.45, 2, 1);
            fx.burst(ev.x, ev.y, 12, 90, 0.5, 2, 0.6);
            break;
          case 'rot':
            A.rot();
            fx.burst(ev.x, ev.y, 10, 70, 0.8, 2.5, 0.55, { grav: 160, drag: 2 });
            this.rotPulse = 1;
            break;
          case 'essence':
            for (let i = 0; i < Math.min(5, ev.amount * 2); i++) {
              const p = fx.particle(ev.x, ev.y, (Math.random() - 0.5) * 260, -120 - Math.random() * 160, 1.6, 3.5, 1, 3, false, 2.5);
              p.tx = -1;
            }
            break;
          case 'spiritdeath':
            A.death();
            fx.invert(ev.x, ev.y, 3000, 0.25, 1);
            fx.wave(ev.x, ev.y, 1200, 20, 1.0);
            fx.shatter(ev.x, ev.y, 14, ev.dirx || 0, ev.diry || 0, false, 14);
            fx.burst(ev.x, ev.y, 60, 700, 1.2, 3, 1, { kind: 1, drag: 2 });
            cam.addTrauma(1);
            break;
          case 'chain':
            for (let i = 0; i < 14; i++) { const t = i / 14; fx.particle(ev.x0 + (ev.x1 - ev.x0) * t, ev.y0 + (ev.y1 - ev.y0) * t, 0, 0, 0.3, 4, 1, 2, false); }
            break;


          // ---- the Bone King
          case 'decree':
            A.decree();
            this.kingText = { text: spaced(ev.title), t: 1.6 };
            cam.addTrauma(0.12);
            // the first time his decrees reach the halls above, say what they are
            if (ev.hall && !this.hallIntro && this.onBanner) { this.hallIntro = true; this.onBanner('THE KING DECREES', 'leave the marked tiles'); }
            break;
          case 'spikes':
            A.spikes();
            this.addSpikes(ev.tiles);
            cam.addTrauma(0.3);
            {
              const B = PZ.Bosses.KING;
              let n = 0;
              for (let i = 0; i < ev.tiles.length && n < 24; i++) if (ev.tiles[i]) { n++; fx.burst((i % B.cols + 0.5) * B.tile, (((i / B.cols) | 0) + 0.5) * B.tile, 3, 160, 0.35, 2.5, 0.8, { kind: 1, grav: 300 }); }
            }
            break;
          case 'crackburst': {
            A.spikes();
            const pts = [], dx = ev.x1 - ev.x0, dy = ev.y1 - ev.y0, n = Math.max(3, Math.round(Math.sqrt(dx * dx + dy * dy) / 26));
            for (let i = 0; i <= n; i++) pts.push(ev.x0 + dx * i / n + Math.sin(i * 5.1) * 8, ev.y0 + dy * i / n + 10, 18 + 10 * Math.abs(Math.sin(i * 2.7)));
            (this.spikes || (this.spikes = [])).push({ pts, t: 0.4 });
            for (let i = 0; i <= 6; i++) fx.burst(ev.x0 + dx * i / 6, ev.y0 + dy * i / 6, 2, 140, 0.3, 2, 0.8, { kind: 1, grav: 300 });
            cam.addTrauma(0.25);
            break;
          }
          case 'kneelwave':
            A.kneelToll();
            this.kingText = { text: spaced('KNEEL'), t: 1.6 };
            fx.wave(ev.x, ev.y, 1400, 14, 1.0);
            cam.addTrauma(0.4);
            break;
          case 'kneel':
            fx.ring(ev.x, ev.y, 60, 14, 0.35, 4, 1);
            fx.burst(ev.x, ev.y, 12, 160, 0.4, 2, 0.8, { kind: 1 });
            cam.addTrauma(0.45); cam.punch(0.05);
            this.flashText = { text: 'YOU KNEEL', t: 1.1 };
            break;
          case 'refuse':
            fx.invert(ev.x, ev.y, 160, 0.25, 1);
            fx.ring(ev.x, ev.y, 10, 120, 0.4, 4, 1);
            cam.addTrauma(0.4);
            this.flashText = { text: 'YOU DO NOT KNEEL', t: 1.4 };
            break;
          case 'courtkneel':
            fx.ring(ev.x, ev.y, 46, 8, 0.45, 2, 0.8);
            fx.burst(ev.x, ev.y, 8, 90, 0.5, 2, 0.6, { grav: -120 });
            break;
          case 'courtrise':
            A.slam();
            fx.ring(ev.x, ev.y, 8, 54, 0.35, 3, 1);
            fx.burst(ev.x, ev.y, 10, 160, 0.35, 2, 0.8, { kind: 1 });
            this.pendingPop.set(ev.id, 0.6);
            { const an = this.anims.get(ev.id); if (an) { an.pop.kick(-5); an.stretch.kick(3); } }
            break;
          // ---- the Necromancer
          case 'necrocast':
            if (ev.kind === 'crowd') { this.kingText = { text: spaced('RISE'), t: 1.8 }; A.scrape(); cam.addTrauma(0.15); fx.wave(ev.x, ev.y - 40, 900, 8, 0.8); }
            else if (ev.kind === 'flare') { fx.ring(ev.x, ev.y, ev.R || 115, 20, ev.tell, 2, 1); }
            else fx.ring(ev.x, ev.y - 40, 40, 6, ev.tell, 1.5, 0.9);
            if (ev.kind === 'sweep') A.lantern(); else if (ev.kind === 'snatch') A.blinkTell();
            break;
          // ---- his later arts (the rings, the beam and his soul are drawn from the sim's state: drawArts, drawProjectiles)
          case 'handsmark':
            A.mark();
            break;
          case 'hands':
            A.spikes();
            this.handBursts.push({ x: ev.x, y: ev.y, r: ev.r, t: 0 });
            fx.burst(ev.x, ev.y, 14, 160, 0.6, 2.5, 0.7);
            cam.addTrauma(0.12);
            break;
          case 'sweep':
            A.exchange();
            cam.addTrauma(0.15);
            break;
          case 'snatch':
            A.possess();
            fx.burst(ev.x, ev.y, 12, 200, 0.4, 2.5, 1);
            break;
          case 'snatched':
            this.snatchAt = this.time;
            fx.burst(ev.x, ev.y, 18, 220, 0.7, 2.5, 0.9);
            break;
          case 'soulfire':
            A.swing('shot');
            fx.burst(ev.x, ev.y, 10, 200, 0.3, 2.5, 1, { ang: ev.ang, spread: 1.2 });
            break;
          case 'crowdrise':
            cam.addTrauma(0.2);
            break;
          case 'palfall':
            A.boom(220, false, true); A.slam();
            fx.burst(ev.x, ev.y, 40, 520, 0.8, 3, 1, { kind: 1, drag: 2 });
            fx.wave(ev.x, ev.y, 1200, 14, 0.8);
            cam.addTrauma(0.7); cam.punch(0.06);
            break;
          case 'champmark':
            A.scrape(); A.kneelToll();
            this.kingText = { text: spaced(ev.body === 'kingBeast' ? 'RISE' : 'STAND'), t: 1.8 };
            fx.wave(ev.x, ev.y, 900, 10, 1.0);
            cam.addTrauma(0.25);
            break;
          // the King's burrow (what lasts is drawn from his state: see burrowSync)
          case 'burrowtell':
            A.lantern();
            break;
          case 'burrowdown':
            A.scrape(true); A.boom(90, false, true);
            fx.burst(ev.x, ev.y + BURROW_FEET, 14, 170, 0.5, 3, 0.9, { kind: 1, grav: 420 });
            cam.addTrauma(0.2);
            break;
          case 'burrowup':
            A.slam();
            this.anims.delete(ev.id); // (a fresh rig: his cloth and his feet did not cross the hall)
            fx.burst(ev.x, ev.y + BURROW_FEET, 24, 260, 0.6, 3, 1, { kind: 1, grav: 480 });
            cam.addTrauma(0.35);
            break;
          case 'champrise':
            A.boom(200, false, true); A.slam();
            this.pendingPop.set(ev.id, 0.3);
            fx.shatter(ev.x, ev.y, 60, 0, 1, false, 16);
            fx.burst(ev.x, ev.y, 34, 520, 0.7, 3, 1, { kind: 1, grav: 500 });
            cam.addTrauma(0.6); cam.punch(0.05);
            break;
          case 'champfall':
            A.boom(180, false, true);
            fx.burst(ev.x, ev.y, 40, 420, 0.9, 3, 1, { kind: 1, grav: 520 });
            fx.ring(ev.x, ev.y, 10, 140, 0.5, 3, 1);
            cam.addTrauma(0.5);
            break;
          case 'lastbreath':
            A.boom(260, false, true);
            fx.invert(ev.x, ev.y, 260, 0.6, 0);
            fx.wave(ev.x, ev.y, 1600, 16, 1.4);
            cam.addTrauma(0.6); cam.punch(0.08);
            this.kingText = null;
            this.flashText = { text: 'HIS LAST BREATH', t: 1.4 };
            break;
          case 'throneburst':
            A.boom(220, false, true); A.slam();
            fx.shatter(ev.x, ev.y - 20, 70, 0, 1, false, 24);
            fx.burst(ev.x, ev.y, 50, 700, 0.9, 3.5, 1, { kind: 1, drag: 2 });
            fx.wave(ev.x, ev.y, 1400, 16, 0.8);
            cam.addTrauma(0.9); cam.punch(0.08);
            break;
          case 'cleave':
            A.sword(); A.slam();
            for (let i = 0; i <= 8; i++) fx.burst(ev.x0 + (ev.x1 - ev.x0) * i / 8, ev.y0 + (ev.y1 - ev.y0) * i / 8, 2, 200, 0.3, 2.5, 1, { kind: 1 });
            fx.wave((ev.x0 + ev.x1) / 2, (ev.y0 + ev.y1) / 2, 900, 10, 0.4);
            { const ca = Math.atan2(ev.y1 - ev.y0, ev.x1 - ev.x0); cam.addTrauma(0.45); cam.kick(Math.cos(ca), Math.sin(ca), 2); }
            for (let i = 1; i <= 3; i++) this.addDecal({ kind: 'crack', x: ev.x0 + (ev.x1 - ev.x0) * i / 3.5, y: ev.y0 + (ev.y1 - ev.y0) * i / 3.5, r: 26, ang: Math.atan2(ev.y1 - ev.y0, ev.x1 - ev.x0), mag: 1 });
            break;
          case 'blades':
            A.sword();
            fx.ring(ev.x, ev.y, 20, 140, 0.35, 3, 1);
            cam.addTrauma(0.25);
            break;
          case 'shriek':
            A.shriek();
            fx.wave(ev.x, ev.y, 1300, 16, 0.7);
            fx.ring(ev.x, ev.y, 30, 260, 0.5, 4, 1);
            fx.ring(ev.x, ev.y, 30, 180, 0.4, 2, 1);
            cam.addTrauma(0.55);
            break;
          case 'beastland':
            cam.addTrauma(0.35);
            break;
          case 'pillarbreak':
            A.boom(ev.r * 3, false, false); A.slam();
            fx.shatter(ev.x, ev.y, ev.r, Math.cos(ev.ang || 0), Math.sin(ev.ang || 0), false, 20);
            fx.burst(ev.x, ev.y, 36, 600, 0.8, 3.5, 1, { kind: 1, drag: 2 });
            fx.invert(ev.x, ev.y, ev.r * 1.6, 0.12, 1);
            fx.wave(ev.x, ev.y, 1100, 14, 0.6);
            cam.addTrauma(0.85); cam.punch(0.06);
            this.addDecal({ kind: 'crack', x: ev.x, y: ev.y, r: ev.r * 1.5, ang: ev.ang || 0, mag: 1 });
            this.addDecal({ kind: 'scorch', x: ev.x, y: ev.y, r: ev.r * 1.2, ang: 0, mag: 0 });
            this.flashText = { text: 'STUNNED', t: 1.3 };
            break;
          case 'beastdazed':
            A.slam();
            fx.star(ev.x, ev.y, 36, 0.4, 0.16, 1);
            cam.addTrauma(0.4);
            break;
          case 'crownfall':
            A.crown(false);
            fx.burst(ev.x, ev.y, 24, 300, 0.6, 3, 1, { kind: 1 });
            fx.ring(ev.x, ev.y, 10, 90, 0.4, 3, 1);
            break;
          case 'crowned':
            A.crown(true);
            fx.ring(ev.x, ev.y, 10, 260, 0.7, 5, 1);
            break;
          case 'crownrise':
            A.crown(true);
            fx.burst(ev.x, ev.y, 30, 400, 0.6, 3, 1, { kind: 1, grav: -200 });
            break;
          case 'kingdeath':
            fx.invert(ev.x, ev.y, 3000, 1.4, 0);
            fx.wave(ev.x, ev.y, 1600, 28, 1.6);
            fx.burst(ev.x, ev.y, 100, 1000, 1.8, 3, 1, { kind: 1, drag: 1.5 });
            fx.shatter(ev.x, ev.y, ev.r || 40, 0, 0, false, 28);
            A.phaseTurn(3); A.kneelToll();
            cam.addTrauma(1); cam.punch(0.1);
            if (this.onBanner) this.onBanner('THE DEAD KNEEL', '');
            this.kingText = null; this.spikes = null;
            break;
          case 'bossphase': {
            // a new phase: the boss rears and roars (rings pulse out of it, roar lines, letterbox, banner)
            fx.invert(ev.x, ev.y, 2400, 0.9, 0);
            fx.wave(ev.x, ev.y, 1600, 20, 1.1);
            fx.burst(ev.x, ev.y, 40, 700, 1.0, 3, 1, { kind: 1, drag: 1.5 });
            A.phaseTurn(ev.phase);
            cam.addTrauma(0.9); cam.punch(0.09);
            const an = this.anims.get(ev.id);
            if (an) { an.pop.kick(-6); an.stretch.kick(4); }
            this.phaseFx = { id: ev.id, x: ev.x, y: ev.y, r: ev.r || 40, t: 0, rings: 0 };
            if (this.onPhase) this.onPhase();
            if (this.onBanner) this.onBanner(ev.title, ev.sub);
            break;
          }
          case 'creep':
            A.creep();
            break;
          case 'grabwindup':
            fx.ring(ev.x, ev.y, 70, 30, 0.5, 2, 1);
            break;
          case 'grab':
            A.grab();
            fx.star(ev.x, ev.y, 30, ev.ang, 0.18, 1);
            cam.addTrauma(ev.torn ? 0.8 : 0.35);
            if (ev.torn) { fx.invert(ev.x, ev.y, 160, 0.25, 1); this.flashText = { text: 'GRABBED', t: 1.2 }; }
            break;
          case 'blinkwindup':
            A.blinkTell();
            fx.ring(ev.x, ev.y, 60, 20, 0.35, 2, 1);
            break;
          case 'blink':
            // lights out: it was there, now it is behind you
            A.blink();
            fx.invert(ev.x, ev.y, 260, 0.35, 0);
            fx.burst(ev.x0, ev.y0, 18, 200, 0.4, 2, 1, { kind: 1 });
            cam.addTrauma(0.7); cam.punch(0.05);
            this.flashText = { text: 'BEHIND YOU', t: 1.0 };
            break;
          case 'exchange':
            A.exchange();
            fx.invert(ev.x0, ev.y0, 120, 0.25, 1); fx.invert(ev.x1, ev.y1, 120, 0.25, 1);
            fx.ring(ev.x0, ev.y0, 10, 90, 0.4, 3, 1); fx.ring(ev.x1, ev.y1, 10, 90, 0.4, 3, 1);
            cam.addTrauma(0.4);
            this.flashText = { text: 'THEY TRADE PLACES', t: 0.9 };
            break;
          case 'shed':
            // a body tears away from it and stands up
            fx.burst(ev.fromX + (ev.x - ev.fromX) * 0.6, ev.fromY + (ev.y - ev.fromY) * 0.6, 16, 300, 0.4, 2, 1, { kind: 1 });
            fx.ring(ev.x, ev.y, 6, 40, 0.3, 2, 1);
            A.slam();
            break;
          case 'poise':
            // its guard cracks: one fewer parry to break it
            fx.ring(ev.x, ev.y, 60, 120, 0.35, 3, 1);
            this.flashText = { text: ev.left === 1 ? 'ONE MORE PARRY' : ev.left + ' MORE PARRIES', t: 0.9 };
            break;
          case 'guardbreak':
            fx.invert(ev.x, ev.y, 220, 0.3, 1);
            fx.wave(ev.x, ev.y, 900, 14, 0.6);
            fx.ring(ev.x, ev.y, 40, 260, 0.6, 4, 1);
            A.phaseTurn(2); A.clang();
            cam.addTrauma(0.7); cam.punch(0.06);
            this.flashText = { text: 'GUARD BROKEN', t: 1.4 };
            break;
          case 'trample':
            fx.shatter(ev.x, ev.y, ev.r, 0, 0, false, 6);
            A.clang();
            break;
          case 'huskfade':
            fx.burst(ev.x, ev.y, 6, 40, 0.6, 2, 0.4, { grav: -40 });
            break;
          case 'devour': // Carrion: a bite takes time off the swap's recharge ("−3 s" rises over the husk it ate)
            fx.num(ev.x + 18, ev.y - 50, '\u2212' + s.bal.carrionCut + ' s', 11, 1, false, 0.9, 24);
            fx.burst(ev.x, ev.y, 10, 120, 0.4, 2.5, 0.8, { drag: 4 });
            break;
        }
      }
      s.events.length = 0;
    }

    // ------------------------------------------------------------------ main render
    // the perf overlay's breakdown: milliseconds of JS spent in each stage of the frame (this.prof set by main)
    mark(k) { if (!this.prof) return; const t = performance.now(); this.prof[k] = (this.prof[k] || 0) + t - this.profT; this.profT = t; }

    render(s, alpha, dtReal, mode) {
      if (this.prof) this.profT = performance.now();
      const tJs0 = performance.now();
      this.time += dtReal;
      if (!(this.wipe > 0.35)) this.riseClock += dtReal;
      const ctx = this.ctx;
      const cam = this.camera;
      const W = this.scene.width, H = this.scene.height;
      const dpr = this.dpr;

      if (s && this.arenaKey !== s.arena) { this.buildCaches(s); this.arenaKey = s.arena; this.pillarKey = -1; }
      if (s) {
        // a pillar broken, the throne burst: only the pillar layer is redrawn
        const pk = (s.arena.version || 0) * 2 + (s.king && s.king.form > 1 ? 1 : 0);
        if (this.pillarKey !== pk) { if (this.pillarKey !== -1) this.buildPillars(s); this.pillarKey = pk; }
      }
      this.dtReal = dtReal;

      const frozen = s && s.hitStop > 0;
      const ts = s ? s.timeScale : 1;
      const dtW = frozen ? 0 : dtReal * ts;
      const dtP = frozen ? 0 : dtReal;

      // camera target
      const NC = s && s.necro && s.necro.phase === 5 ? s.necro : null;
      const X = this.introSync(s, alpha);
      if (X) {
        // a boss's entrance: its module frames the shot and fires its beats
        const f = X.M.cam(this, s, X);
        if (!X.started) { X.started = true; cam.x.reset(f[0]); cam.y.reset(f[1]); cam.zoom.reset(f[2]); }
        cam.zoomBase = this.settings.reduceMotion ? Math.min(1.25, f[2]) : f[2];
        cam.update(dtReal, f[0], f[1]);
        if (X.M.beats) X.M.beats(this, s, X);
        X.last = X.T;
      } else if (NC) {
        // the Necromancer's end: the camera leaves you and frames him (and your soul on its way to him)
        const f = this.necroFrame(s, NC.endT);
        cam.zoomBase = this.settings.reduceMotion ? Math.min(1.25, f[2]) : f[2];
        cam.update(dtReal, f[0], f[1]);
        this.necroBeats(s, NC.endT);
      } else if (s) {
        cam.zoomBase = 1;
        const p = s.player;
        const px = V.lerp(p.px, p.x, alpha), py = V.lerp(p.py, p.y, alpha);
        const cx = s.arena.W / 2 + (px - s.arena.W / 2) * 0.1 + (this.aimX !== undefined ? (this.aimX - px) * 0.02 : 0);
        const cy = s.arena.H / 2 + (py - s.arena.H / 2) * 0.1 + (this.aimY !== undefined ? (this.aimY - py) * 0.02 : 0);
        cam.update(dtReal, cx, cy);
      } else cam.update(dtReal, 640, 400);

      this.fx.reduceMotion = !!this.settings.reduceMotion;
      this.fx.update(dtReal, frozen ? 0 : X ? dtReal : Math.max(dtW, 0));
      // vignette follows time scale
      const vt = X ? X.vig || 0 : s && mode === 'play' ? V.clamp(1 - ts, 0, 1) : 0;
      this.vignette += (vt - this.vignette) * (1 - Math.exp(-dtReal * 6));
      this.spiritDark(s, alpha, dtReal, dtW, mode, !!(X || NC));
      this.mark('setup');

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      if (!s) { this.padForProfile(); this.present(); return; }

      if (s.boss) cam.rot = 0; // boss floors shake hard: a rotated view turns every clip and blit into slow paths
      cam.apply(ctx);
      const k = cam.k();
      const U = dpr / k; // world units per css px
      this.U = U;
      ctx.imageSmoothingEnabled = false;

      const p = s.player;
      const plx = V.lerp(p.px, p.x, alpha), ply = V.lerp(p.py, p.y, alpha);

      // ---- lights, cropped to the arena. No clip() here or anywhere in a frame: in Firefox a clip (rotated by the
      // camera's roll, or any curved one) is a mask, and a frame that changes masks costs a whole frame on its own.
      // Outside the arena there is only black, so what needs keeping in is the light; shadows spill unseen.
      const AW = s.arena.W, AH = s.arena.H;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.2 + (this.tollFlash || 0) * 0.1;
      const LR = p.body === 'spirit' ? 280 : 340;
      blitIn(ctx, this.lightSprite, plx - LR, ply - LR, LR * 2, AW, AH);
      const NA = NC && this.necroEndA;
      if (NA && NA.cine && NA.cine.flame > 0.02) {
        const L = this.lantAt(NA);
        ctx.globalAlpha = Math.min(0.32, 0.13 * NA.cine.flame);
        blitIn(ctx, this.lightSprite, L[0] - 180, L[1] - 180, 360, AW, AH);
        ctx.globalAlpha = 0.2 + (this.tollFlash || 0) * 0.1;
      }
      const BU = this.burrowSync(s, dtW);
      if (BU && BU.blaze > 0.02) {
        const na = this.anims.get(s.necro.unit.id);
        if (na) { const L = this.lantAt(na), D = 380 + 160 * na.blaze; ctx.globalAlpha = 0.5 * na.blaze; blitIn(ctx, this.lightSprite, L[0] - D / 2, L[1] + 30 - D / 2, D, AW, AH); }
      }
      if (BU && BU.b > 0.02) { ctx.globalAlpha = 0.5 * BU.b * BU.pb; blitIn(ctx, this.lightSprite, BU.ex - 120, BU.ey - 120, 240, AW, AH); }
      ctx.globalAlpha = 0.2 + (this.tollFlash || 0) * 0.1;
      if (s.portalOpen) {
        ctx.globalAlpha = 0.28 + 0.05 * Math.sin(this.time * 4);
        blitIn(ctx, this.lightSprite, s.arena.portal.x - 220, s.arena.portal.y - 220, 440, AW, AH);
      }
      for (const b of s.arena.bells) if (b.charge > 0) { ctx.globalAlpha = b.charge * 0.25; blitIn(ctx, this.lightSprite, b.x - 200, b.y - 200, 400, AW, AH); }
      // bolts carry a little light: the nearest few (a volley of thirty lit bolts is thirty blended sprites)
      ctx.globalAlpha = 0.16;
      const LN = this.lightNear || (this.lightNear = { d: new Float32Array(8), i: new Int32Array(8) });
      let ln = 0;
      for (let i = 0; i < s.projs.length; i++) {
        const pr = s.projs[i];
        if (!pr.alive) continue;
        const d = (pr.x - plx) * (pr.x - plx) + (pr.y - ply) * (pr.y - ply);
        if (ln === 8 && d >= LN.d[7]) continue;
        let j = ln < 8 ? ln++ : 7;
        while (j > 0 && LN.d[j - 1] > d) { LN.d[j] = LN.d[j - 1]; LN.i[j] = LN.i[j - 1]; j--; }
        LN.d[j] = d; LN.i[j] = i;
      }
      for (let k2 = 0; k2 < ln; k2++) { const pr = s.projs[LN.i[k2]]; const x = V.lerp(pr.px, pr.x, alpha), y = V.lerp(pr.py, pr.y, alpha); blitIn(ctx, this.lightSmall, x - 60, y - 60, 120, AW, AH); }
      ctx.globalAlpha = 1;
      // ---- floor (decals are already in it)
      ctx.drawImage(this.cacheFloor, 0, 0, this.cacheFloor.width / this.cacheScale, this.cacheFloor.height / this.cacheScale);
      ctx.globalCompositeOperation = 'source-over';
      // ---- shadows
      this.drawShadows(ctx, s, plx, ply);
      this.mark('floor');
      // ---- arena border (double rule)
      ctx.strokeStyle = G(1); ctx.lineWidth = 2 * U;
      ctx.strokeRect(-U, -U, s.arena.W + 2 * U, s.arena.H + 2 * U);
      ctx.strokeStyle = G(0.55); ctx.lineWidth = 1 * U;
      ctx.strokeRect(-7, -7, s.arena.W + 14, s.arena.H + 14);
      // ---- pits
      this.drawPits(ctx, s, U);
      this.fx.drawUnder(ctx, U);
      // ---- portal
      this.drawPortal(ctx, s, U);
      // ---- pillars
      ctx.drawImage(this.cachePillars, 0, 0, this.cachePillars.width / this.cacheScale, this.cachePillars.height / this.cacheScale);
      this.drawBells(ctx, s, U);
      // ---- dust
      this.drawDust(ctx, dtW, U);
      // ---- husks
      this.drawHusks(ctx, s, alpha, U);
      if (s.raises.length || this.riseRings.length) this.drawRaiseRings(ctx, s, U);
      if (s.raises.length) this.drawThrown(ctx, s, alpha, U, true);
      if (s.necro) this.drawNecroUnder(ctx, s, alpha, U);
      if (X && X.M.under) X.M.under(this, ctx, s, X, U);
      this.mark('world');
      // ---- telegraphs
      this.drawTelegraphs(ctx, s, alpha, U);
      if (s.king && s.boss) this.drawKing(ctx, s, alpha, U);
      else if (s.hall) { ctx.save(); this.drawDecrees(ctx, s.hall.decrees, U); ctx.restore(); }
      if (s.necro) this.drawArts(ctx, s, s.hitStop > 0 ? 1 : alpha, U);
      // the pillars' outlines again, over the telegraphs (under the bodies): an attack's area never hides them
      ctx.drawImage(this.cacheEdges, 0, 0, this.cacheEdges.width / this.cacheScale, this.cacheEdges.height / this.cacheScale);
      if (!X) this.drawAimPreview(ctx, s, plx, ply, U);
      this.mark('tele');
      // ---- entities
      this.drawEntities(ctx, s, alpha, dtW, dtP, U);
      if (BU) this.drawBurrowMotes(ctx, s);
      if (NC) this.drawSoulFlight(ctx, s, dtP, U);
      this.mark('ents');
      // ---- projectiles
      this.drawProjectiles(ctx, s, alpha, U);
      if (s.raises.length) this.drawThrown(ctx, s, alpha, U, false);
      this.mark('bolts');
      // ---- fx
      this.updateMotes(dtReal);
      this.fx.drawOver(ctx, U);
      if (X && X.M.over) X.M.over(this, ctx, s, X, U);
      this.mark('fx');
      // ---- the light closes in while the Still is moving (drawn by the post pass: no full-screen fill here)
      const stillMoving = s && s.boss && s.act === 2 && s.bossUnits && s.bossUnits[1] && s.bossUnits[1].alive && !s.bossUnits[1].frozen && !(s.bossUnits[1].wakeIn > 0);
      if (stillMoving) {
        const p = s.player;
        this.darkT = Math.min(1, (this.darkT || 0) + dtReal * 0.8);
        this.darkAt = { x: V.lerp(p.px, p.x, alpha), y: V.lerp(p.py, p.y, alpha) };
      } else this.darkT = 0;
      this.darkR = null; this.darkK = 0;
      if (X && X.M.dark) X.M.dark(this, s, X); // (sets darkT, darkAt, and maybe darkR [inner, outer] and darkK, its depth)
      // ---- a boss's phase turn: rings pulse out of it, and roar lines burst around it
      if (this.phaseFx && s) {
        const F = this.phaseFx;
        F.t += dtReal;
        const e = s.entities.find((o) => o.id === F.id);
        if (e) { F.x = e.x; F.y = e.y; }
        while (F.rings < 3 && F.t >= F.rings * 0.22) { this.fx.ring(F.x, F.y, F.r, F.r + 320, 0.7, 4, 1); F.rings++; }
        if (F.t < 1.1) {
          const k = F.t / 1.1;
          ctx.strokeStyle = G(1 - k * 0.6); ctx.lineWidth = (4 - 2.5 * k) * U; ctx.lineCap = 'round';
          ctx.beginPath();
          for (let i = 0; i < 16; i++) {
            const a = (i / 16) * TAU + Math.sin(i * 7.1) * 0.15;
            const r0 = F.r + 14 + k * 90, r1 = r0 + 24 + 50 * Math.abs(Math.sin(i * 3.3 + F.t * 9));
            ctx.moveTo(F.x + Math.cos(a) * r0, F.y + Math.sin(a) * r0); ctx.lineTo(F.x + Math.cos(a) * r1, F.y + Math.sin(a) * r1);
          }
          ctx.stroke();
        } else if (F.t > 1.5) this.phaseFx = null;
      }
      // ---- overlays
      if (!X) this.drawOverlays(ctx, s, alpha, U);
      if (s.king && s.boss) this.drawKingTop(ctx, s, alpha, U);
      else if (s.hall) this.drawNamed(ctx, s.player, alpha, U);
      {
        // letterbox bars, while a boss's entrance or the Necromancer's end plays (they ease out after a skip)
        const tgt = X ? (X.M.bars ? X.M.bars(this, X) : 1 - smooth(segT(X.T, X.I.len - 0.6, X.I.len))) : NC ? smooth(segT(NC.endT, 0.15, 0.75)) : 0;
        this.barsK = (this.barsK || 0) + (tgt - (this.barsK || 0)) * (1 - Math.exp(-dtReal * 9));
        if (this.barsK < 0.002) this.barsK = 0;
        const bh = Math.round(56 * dpr * this.barsK);
        if (bh > 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - bh, W, bh); }
      }
      this.mark('over');

      if (this.tollFlash) this.tollFlash = Math.max(0, this.tollFlash - dtReal * 1.5);
      if (this.flashText) {
        this.flashText.t -= dtReal;
        if (this.flashText.t <= 0) this.flashText = null;
      }
      this.padForProfile();
      const tJs = performance.now() - tJs0;
      this.present();
      if (!this.wiping) this.watchScene(tJs, this.postMs || 0); // (after present: a canvas moved to the CPU shows its cost in the upload; not during his end's wipe, whose two small canvases are on the CPU by design)
      this.wiping = false;
    }

    // While you are a spirit the dark closes in on you (the post pass draws it). It closes over SPIRIT_DARK.build
    // seconds of world time, so standing still to think costs nothing; its heartbeat runs in real time.
    spiritDark(s, alpha, dtReal, dtW, mode, scene) {
      const S = this.spDark, p = s && s.player;
      if (mode !== 'play' || !s) { if (mode === 'title' || !s) S.k = 0; return; } // (held behind a menu)
      const on = !scene && p.alive && p.body === 'spirit' && !s.startPhase && !s.outcome;
      if (on) {
        if (!S.on) S.real = S.world = S.beat = 0;
        S.real += dtReal; S.world += dtW;
        S.x = V.lerp(p.px, p.x, alpha); S.y = V.lerp(p.py, p.y, alpha);
      }
      S.on = on;
      S.k += ((on ? 1 : 0) - S.k) * (1 - Math.exp(-dtReal * (on ? 14 : 9)));
      if (!on && S.k < 0.004) S.k = 0;
      S.beat = (S.beat + dtReal * (1 + 0.5 * Math.min(1, S.world / SPIRIT_DARK.build))) % 1; // 60 to 90 a minute
    }

    present() {
      const cam = this.camera;
      const fgbg = PALETTES[this.settings.palette] || PALETTES.ink;
      if (!this.post.ok) {
        const c = this.fallbackCtx;
        c.globalCompositeOperation = 'source-over';
        const cw = this.glCanvas.width, ch = this.glCanvas.height;
        c.imageSmoothingEnabled = false;
        c.drawImage(this.scene, 0, 0, cw, ch);
        c.globalCompositeOperation = 'multiply'; c.fillStyle = fgbg.fg; c.fillRect(0, 0, cw, ch);
        c.globalCompositeOperation = 'screen'; c.fillStyle = fgbg.bg; c.fillRect(0, 0, cw, ch);
        c.globalCompositeOperation = 'source-over';
        const fw = Math.max(this.wipe, this.dim || 0);
        if (fw > 0) { c.globalAlpha = fw; c.fillStyle = fgbg.bg; c.fillRect(0, 0, cw, ch); c.globalAlpha = 1; }
        return;
      }
      // inversion circles + shockwaves, in display px (the scene may be drawn coarser: f maps scene px to display px)
      const f = this.glCanvas.width / this.scene.width;
      const inv = this.post.inv, wav = this.post.waves;
      let ni = 0, nw = 0;
      for (const v of this.fx.invs) {
        if (!v.on || ni >= 8) continue;
        const t = 1 - v.life / v.max;
        const strength = v.mode === 1 ? 1 : (t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4);
        inv[ni * 4] = cam.toScreenX(v.x) * f; inv[ni * 4 + 1] = cam.toScreenY(v.y) * f;
        inv[ni * 4 + 2] = v.r * cam.k() * f; inv[ni * 4 + 3] = strength > 0.5 ? 1 : 0;
        ni++;
      }
      for (const w of this.fx.waves) {
        if (!w.on || nw >= 6) continue;
        const t = w.life / w.max;
        wav[nw * 4] = cam.toScreenX(w.x) * f; wav[nw * 4 + 1] = cam.toScreenY(w.y) * f;
        wav[nw * 4 + 2] = w.r * cam.k() * f; wav[nw * 4 + 3] = w.amp * t * this.devDpr;
        nw++;
      }
      const cell = Math.max(1, Math.round(Math.max(1, this.devDpr * 0.75))); // the fine grain, always
      const period = 8 * cell;
      const ox = -cam.toScreenX(0) * f, oy = -cam.toScreenY(0) * f;
      if (!this._fg || this._pal !== this.settings.palette) { this._fg = hexToRgb(fgbg.fg); this._bg = hexToRgb(fgbg.bg); this._pal = this.settings.palette; }
      let dark = null;
      if (this.darkT > 0 && this.darkAt) {
        const kk = cam.k() * f, D = this._dark || (this._dark = new Float32Array(5));
        D[0] = cam.toScreenX(this.darkAt.x) * f; D[1] = cam.toScreenY(this.darkAt.y) * f; D[2] = (this.darkR ? this.darkR[0] : 140) * kk; D[3] = (this.darkR ? this.darkR[1] : 560) * kk; D[4] = (this.darkK || 0.82) * this.darkT;
        dark = D;
      }
      let spirit = null;
      const S = this.spDark;
      if (S.k > 0) {
        const kk = cam.k() * f, D = this._spirit || (this._spirit = new Float32Array(5)), calm = this.settings.reduceMotion;
        const b1 = (S.beat - 0.15) / 0.08, b2 = (S.beat - 0.42) / 0.09, beat = calm ? 0 : Math.exp(-b1 * b1) + 0.55 * Math.exp(-b2 * b2);
        const r = V.lerp(SPIRIT_DARK.far, SPIRIT_DARK.near, Math.min(1, S.world / SPIRIT_DARK.build)) - SPIRIT_DARK.beat * beat;
        D[0] = cam.toScreenX(S.x) * f; D[1] = cam.toScreenY(S.y) * f; D[2] = r * kk; D[3] = (r + SPIRIT_DARK.fade) * kk;
        D[4] = S.k * SPIRIT_DARK.k * (1 + (S.on && !calm ? 0.3 * Math.exp(-S.real * 4) : 0)); // (it lands harder than it stays)
        spirit = D;
      }
      const t0 = performance.now();
      this.post.render(this.scene, {
        fg: this._fg, bg: this._bg,
        offX: ((ox % period) + period) % period, offY: ((oy % period) + period) % period, cell,
        nInv: ni, nWaves: nw,
        vignette: this.settings.reduceMotion ? this.vignette * 0.5 : this.vignette,
        wipe: this.wipe, dim: this.dim || 0, time: this.time, dark, spirit,
      });
      this.postMs = performance.now() - t0; // the upload and the dither pass (CPU side), for the perf overlay
    }

    // ------------------------------------------------------------------ pieces
    drawShadows(ctx, s, lx, ly) {
      ctx.fillStyle = '#000';
      const HX = this.hullX, HY = this.hullY;
      const LEN = 170;
      for (const ob of s.arena.obstacles) {
        if (ob.border) continue;
        let n = 0;
        if (ob.kind === 'circle') {
          const dx = ob.x - lx, dy = ob.y - ly;
          const d = Math.sqrt(dx * dx + dy * dy) || 1;
          if (d > 700) continue;
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * TAU;
            const x = ob.x + Math.cos(a) * ob.r, y = ob.y + Math.sin(a) * ob.r;
            HX[n] = x; HY[n] = y; n++;
            const ex = x - lx, ey = y - ly, el = Math.sqrt(ex * ex + ey * ey) || 1;
            HX[n] = x + (ex / el) * LEN; HY[n] = y + (ey / el) * LEN; n++;
          }
        } else {
          const cs = [[ob.x, ob.y], [ob.x + ob.w, ob.y], [ob.x + ob.w, ob.y + ob.h], [ob.x, ob.y + ob.h]];
          for (const c of cs) {
            HX[n] = c[0]; HY[n] = c[1]; n++;
            const ex = c[0] - lx, ey = c[1] - ly, el = Math.sqrt(ex * ex + ey * ey) || 1;
            HX[n] = c[0] + (ex / el) * LEN; HY[n] = c[1] + (ey / el) * LEN; n++;
          }
        }
        const m = convexHull(HX, HY, n, this.hullOut);
        ctx.beginPath();
        for (let i = 0; i < m; i++) { const j = this.hullOut[i]; if (i === 0) ctx.moveTo(HX[j], HY[j]); else ctx.lineTo(HX[j], HY[j]); }
        ctx.closePath();
        ctx.fill();
      }
    }

    drawPits(ctx, s, U) {
      const t = this.time;
      for (const pit of s.arena.pits) {
        const circ = pit.kind === 'circle';
        const cx = circ ? pit.x : pit.x + pit.w / 2, cy = circ ? pit.y : pit.y + pit.h / 2;
        const shape = (inset) => {
          ctx.beginPath();
          if (circ) ctx.arc(pit.x, pit.y, Math.max(1, pit.r - inset), 0, TAU);
          else ctx.roundRect(pit.x + inset, pit.y + inset, Math.max(1, pit.w - inset * 2), Math.max(1, pit.h - inset * 2), Math.max(2, 14 - inset * 0.3));
        };
        shape(0);
        ctx.fillStyle = '#000'; ctx.fill();
        // the well: concentric rims receding inward (inset by half a line at least: inside the pit, with no clip)
        const depth = circ ? pit.r : Math.min(pit.w, pit.h) / 2;
        for (let i = 0; i < 5; i++) {
          const ph = (i / 5 + t * 0.12) % 1;
          shape(0.7 * U + Math.round(ph * depth * 1.8) / 2); // half-unit steps: the same few rims recur (Firefox caches each shape it has drawn)
          ctx.strokeStyle = G(0.62 * (1 - ph)); ctx.lineWidth = 1.4 * U;
          ctx.stroke();
        }
        // falling motes (those that would fall outside the pit's edge are not drawn)
        ctx.fillStyle = G(0.5);
        const R = circ ? pit.r : Math.max(pit.w, pit.h) * 0.6;
        for (let i = 0; i < 18; i++) {
          const ph = (t * 0.22 + i / 18) % 1;
          const rr = R * (1 - ph);
          const a = i * 2.39996 + ph * 4;
          const sz = (0.6 + 1.8 * (1 - ph)) * U * 1.5;
          const mx = cx + Math.cos(a) * rr - sz / 2, my = cy + Math.sin(a) * rr - sz / 2;
          if (circ ? rr + sz * 0.71 > pit.r : mx < pit.x || my < pit.y || mx + sz > pit.x + pit.w || my + sz > pit.y + pit.h) continue;
          ctx.fillRect(mx, my, sz, sz);
        }
        // lip: dashed bright edge so pits never read as pillars (its dashes made once, while the zoom holds)
        const lips = this.lips || (this.lips = new WeakMap());
        let lip = lips.get(pit);
        if (!lip || Math.abs(lip.U - U) > U * 0.02) {
          const path = new Path2D();
          dashLoop(path, circ ? loopCircle(pit.x, pit.y, pit.r) : loopRoundRect(pit.x, pit.y, pit.w, pit.h, 14), 7 * U, 4 * U);
          lips.set(pit, (lip = { U, path }));
        }
        ctx.strokeStyle = G(1); ctx.lineWidth = 2.2 * U; ctx.stroke(lip.path);
      }
    }

    drawPortal(ctx, s, U) {
      const P = s.arena.portal, t = this.time;
      ctx.save();
      ctx.translate(P.x, P.y);
      if (!s.portalOpen) {
        ctx.setLineDash([6 * U, 6 * U]);
        ctx.lineDashOffset = -t * 10 * U;
        ctx.strokeStyle = G(0.75); ctx.lineWidth = 2 * U;
        ctx.beginPath(); ctx.arc(0, 0, 30, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = G(0.18); ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.fill();
        // keyhole
        ctx.fillStyle = G(0.85);
        ctx.beginPath(); ctx.arc(0, -4, 5, 0, TAU); ctx.moveTo(-3, -2); ctx.lineTo(3, -2); ctx.lineTo(5, 11); ctx.lineTo(-5, 11); ctx.closePath(); ctx.fill();
      } else {
        // spiral arms
        ctx.rotate(t * 1.6);
        ctx.strokeStyle = G(1); ctx.lineCap = 'round';
        for (let arm = 0; arm < 4; arm++) {
          ctx.lineWidth = 2.4 * U;
          ctx.beginPath();
          for (let i = 0; i <= 20; i++) {
            const u = i / 20;
            const a = arm * TAU / 4 + u * 3.2;
            const r = 6 + u * 34;
            if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          ctx.stroke();
        }
        ctx.rotate(-t * 1.6);
        for (let i = 0; i < 3; i++) {
          const ph = (t * 0.7 + i / 3) % 1;
          ctx.strokeStyle = G(1 - ph); ctx.lineWidth = 2 * U;
          ctx.beginPath(); ctx.arc(0, 0, 60 * (1 - ph) + 8, 0, TAU); ctx.stroke();
        }
        ctx.fillStyle = G(1); ctx.beginPath(); ctx.arc(0, 0, 8 + 2 * Math.sin(t * 6), 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    drawBells(ctx, s, U) {
      for (const b of s.arena.bells) {
        const c = b.charge || 0;
        const sh = c > 0 ? Math.sin(this.time * 50) * c * 3 : 0;
        ctx.save();
        ctx.translate(b.x + sh, b.y);
        ctx.fillStyle = '#000'; ctx.strokeStyle = G(1); ctx.lineWidth = 2.5 * U;
        ctx.beginPath(); ctx.arc(0, 0, b.r, 0, TAU); ctx.fill(); ctx.stroke();
        // bell glyph
        ctx.fillStyle = G(c > 0 ? 1 : 0.8);
        ctx.beginPath();
        ctx.moveTo(-10, 8); ctx.quadraticCurveTo(-10, -12, 0, -12); ctx.quadraticCurveTo(10, -12, 10, 8); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(0, 10, 3, 0, TAU); ctx.fill();
        ctx.restore();
        if (c > 0) {
          this.fillAnnulus(ctx, b.x, b.y, 34, 34 + (170 - 34) * V.ease.outCubic(c), this.hatchPattern(c > 0.85), U);
          ctx.strokeStyle = G(c > 0.85 ? 1 : 0.8); ctx.lineWidth = (c > 0.85 ? 3 : 1.5) * U;
          ctx.setLineDash(c > 0.85 ? [] : [5 * U, 5 * U]);
          ctx.beginPath(); ctx.arc(b.x, b.y, 170, 0, TAU); ctx.stroke();
          ctx.beginPath(); ctx.arc(b.x, b.y, 34, 0, TAU); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    drawDust(ctx, dtW, U) {
      for (const d of this.dust) {
        d.x += d.vx * dtW; d.y += d.vy * dtW; d.ph += dtW;
        if (d.y < -10) { d.y = 810; d.x = Math.random() * 1280; }
        if (d.x < -10) d.x = 1290; if (d.x > 1290) d.x = -10;
        const x = d.x + Math.sin(d.ph * 0.8) * 6;
        ctx.fillStyle = G(d.g);
        const sz = d.s * U * 1.5;
        ctx.fillRect(x, d.y, sz, sz);
      }
    }

    hatchPattern(dense) {
      const pat = this.hatch(dense);
      // keep hatching crisp in device px and gently drifting in real time
      const m = this._m || (this._m = new DOMMatrix());
      const k = this.camera.k();
      m.a = 1 / k; m.b = 0; m.c = 0; m.d = 1 / k;
      m.e = (this.time * 6) % 9; m.f = 0;
      pat.setTransform(m);
      return pat;
    }

    // A circle's fill and its rim, in pieces once it is wide (an explosion with Payload and Long Reach): one path wider
    // than a quarter of the view is drawn on the CPU in Firefox. (The wedges overlap a hair, so no seam shows: the
    // hatching is opaque.)
    discFill(ctx, x, y, R, U) {
      if (!this.gecko || R / U <= 200) { ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill(); return; }
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, TAU * i / 4, TAU * (i + 1) / 4 + 0.01); ctx.closePath(); ctx.fill(); }
    }
    rimStroke(ctx, x, y, R, U) {
      if (!this.gecko || R / U <= 200) { ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.stroke(); return; }
      const n = Math.ceil(R * TAU / (110 * U)), cap = ctx.lineCap;
      ctx.lineCap = 'butt';
      for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc(x, y, R, TAU * i / n, TAU * (i + 1) / n); ctx.stroke(); }
      ctx.lineCap = cap;
    }

    fillAnnulus(ctx, x, y, r0, r1, style, U) {
      ctx.fillStyle = style;
      ctx.beginPath(); ctx.arc(x, y, r1, 0, TAU); ctx.arc(x, y, r0, TAU, 0, true); ctx.fill();
    }

    // A hall-sized ring band (the King's KNEEL wave) as short arcs, each its own small path, only those in view:
    // one hall-wide circle is a path Firefox rasterizes on the CPU. Hatched band, white front, gray back edge.
    drawWaveArcs(ctx, x, y, r0, r1, U) {
      const cam = this.camera, k = cam.k(), vx = cam.cx + cam.sx, vy = cam.cy + cam.sy;
      const hw = cam.cw / 2 / k + 90, hh = cam.ch / 2 / k + 90, rm = (r0 + r1) / 2;
      const n = Math.max(8, Math.ceil(r1 * TAU / 100)), cap = ctx.lineCap;
      ctx.lineCap = 'butt';
      for (let pass = 0; pass < 3; pass++) {
        if (pass === 0) { if (r1 - r0 <= 2) continue; ctx.fillStyle = this.hatchPattern(true); }
        else if (pass === 1) { ctx.strokeStyle = G(1); ctx.lineWidth = 3.5 * U; }
        else { if (r0 <= 4) break; ctx.strokeStyle = G(0.55); ctx.lineWidth = 1.5 * U; }
        for (let i = 0; i < n; i++) {
          const a0 = TAU * i / n, a1 = TAU * (i + 1) / n, am = (a0 + a1) / 2;
          if (Math.abs(x + Math.cos(am) * rm - vx) > hw || Math.abs(y + Math.sin(am) * rm - vy) > hh) continue;
          ctx.beginPath();
          if (pass === 0) {
            ctx.moveTo(x + Math.cos(a0) * r1, y + Math.sin(a0) * r1); ctx.arc(x, y, r1, a0, a1);
            ctx.arc(x, y, Math.max(1, r0), a1, a0, true); ctx.closePath(); ctx.fill();
          } else {
            const rr = pass === 1 ? r1 : r0;
            ctx.moveTo(x + Math.cos(a0) * rr, y + Math.sin(a0) * rr); ctx.arc(x, y, rr, a0, a1); ctx.stroke();
          }
        }
      }
      ctx.lineCap = cap;
    }

    // Dead Hands: a thin line from your host to the husk that attacks when you do, thicker while it attacks. It runs
    // from ring to ring, under the bodies; with the two rings touching there is none.
    drawHandLine(ctx, p, h, alpha, U) {
      const acts = !!h.hand && (PZ.Game.handBusy(h) || !!h.hand.hookOut);
      const px = V.lerp(p.px, p.x, alpha), py = V.lerp(p.py, p.y, alpha);
      const hx = acts ? V.lerp(h.hand.px, h.hand.x, alpha) : h.x, hy = acts ? V.lerp(h.hand.py, h.hand.y, alpha) : h.y;
      const dx = hx - px, dy = hy - py, d = Math.hypot(dx, dy), r0 = p.r + 14, r1 = d - h.r - 14;
      if (r1 - r0 < 2) return;
      ctx.strokeStyle = G(1); ctx.lineWidth = (acts ? 3 : 1.5) * U; // (solid: the 1-bit pass breaks a grey this thin into dots)
      const cap = ctx.lineCap; ctx.lineCap = 'butt'; // (a round cap is left over from the last frame: slower in Firefox)
      ctx.beginPath(); ctx.moveTo(px + dx / d * r0, py + dy / d * r0); ctx.lineTo(px + dx / d * r1, py + dy / d * r1); ctx.stroke();
      ctx.lineCap = cap;
    }

    drawHusks(ctx, s, alpha, U) {
      const p = s.player;
      // Soul Leap: the husk a leap would take now (aimed with the mouse, or ahead of you with keyboard aim)
      let leap = null;
      if (s.mods.soulLeap && p.alive && (p.body === 'spirit' || !s.mods.noSwap)) {
        const ax = this.aimX !== undefined ? this.aimX : p.x + Math.cos(p.aim || p.facing) * 100, ay = this.aimY !== undefined ? this.aimY : p.y + Math.sin(p.aim || p.facing) * 100;
        leap = PZ.Game.leapTarget(s, p, ax, ay);
      }
      const hands = PZ.Game.handHusk(s); // Dead Hands: the husk that attacks when you do
      if (hands) this.drawHandLine(ctx, p, hands, alpha, U);
      for (const h of s.husks) {
        const vit = h.marked || h.infinite ? 1 : V.clamp(h.t / h.max, 0, 1);
        const age = s.t - (h.born || 0);
        const fadeIn = h.born ? V.clamp((age - 0.12) / 0.2, 0, 1) : 1;
        if (fadeIn * h.r < 1.5) continue; // (not until it is a pixel and a half across: frozen time can hold a near-zero frame forever)
        const breath = 1 + 0.035 * Math.sin(this.time * 3 + h.id);
        let a = this.huskAnim || (this.huskAnim = { x: 0, y: 0, r: 10, axis: 0, stretch: { y: 1 }, off: { y: 0 }, facing: { y: 0 }, lean: { y: 0 }, pop: { y: 1 }, bob: 0, t: 0, chain: null, spin: 0, swell: 0 });
        a.x = h.x; a.y = h.y; a.r = h.r; a.axis = h.facing; a.stretch.y = 0.92; a.facing.y = h.facing; a.pop.y = breath * fadeIn; a.t = this.time; a.spin = 0;
        const he = this.huskE || (this.huskE = { body: 'rat', def: null, state: 'move', atk: null, vx: 0, vy: 0, dist: 0 });
        he.body = h.body; he.def = PZ.BODIES[h.body];
        const lum = (h.marked ? 0.55 : 0.25 + 0.42 * vit) * fadeIn;
        // Open Grave: the host you left is black, as all on your side are, but dimmer than the one you wear
        // (Dead Hands: a husk in its attack is drawn with the living, as any body is: drawEntities)
        const acts = h.hand && (PZ.Game.handBusy(h) || h.hand.hookOut);
        if (!acts) PZ.Rigs.draw(ctx, a, he, h.mine ? { fill: G(0), detail: G(0.6), outline: G(0.6), lw: 2 * U } : { fill: G(lum), detail: G(0), outline: h.marked ? G(0.9) : null, lw: 1.5 * U }, U);
        if (!acts && h.elite === 'royal') PZ.Rigs.drawCrown(ctx, h.x, h.y - h.r - 16 + Math.sin(this.time * 4) * 2, 15, G(Math.min(1, lum + 0.4)), G(0), 1.5 * U);
        // (a husk in its attack moves: what is drawn around it keeps to its body, which is drawn between steps)
        const hx = acts ? V.lerp(h.hand.px, h.hand.x, alpha) : h.x, hy = acts ? V.lerp(h.hand.py, h.hand.y, alpha) : h.y;
        // vitality ring
        ctx.lineWidth = 2 * U;
        ctx.strokeStyle = G(0.95);
        if (!h.marked && !h.infinite) {
          if (TAU * vit * (h.r + 12) > 1.5) { ctx.beginPath(); ctx.arc(hx, hy, h.r + 12, -Math.PI / 2, -Math.PI / 2 + TAU * vit); ctx.stroke(); } // (no zero-length arc: see the rot ring)
          else if (h.kept) { // Mirror: spent, but it stays (a dim, still dashed ring)
            ctx.strokeStyle = G(0.45); ctx.setLineDash([3 * U, 6 * U]);
            ctx.beginPath(); ctx.arc(hx, hy, h.r + 12, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
            ctx.strokeStyle = G(0.95);
          }
          // hp preview pips
          const mx = h.own ? h.own.maxHp : PZ.BODIES[h.body].hp;
          const hp = h.own ? PZ.Game.ownHp(h) : s.mods.hunger ? mx : Math.max(1, Math.ceil(mx * vit)); // (Hunger: it wakes whole however faded)
          this.pips(ctx, hx, hy + h.r + 22, hp, mx, U, 0.95);
        } else if (h.mine) { // (it doesn't fade: no ring)
          this.pips(ctx, hx, hy + h.r + 22, h.own.hp, h.own.maxHp, U, 0.95);
        } else {
          ctx.setLineDash([4 * U, 5 * U]); ctx.lineDashOffset = -this.time * 12 * U;
          ctx.beginPath(); ctx.arc(hx, hy, h.r + 14, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        }
        if (h === hands && !acts) { // a notch that points where it will attack: at your cursor
          const R = h.r + 14, c = Math.cos(h.facing), sn = Math.sin(h.facing);
          ctx.fillStyle = G(1); ctx.beginPath();
          ctx.moveTo(hx + c * (R + 11), hy + sn * (R + 11)); ctx.lineTo(hx + c * (R + 1) - sn * 6, hy + sn * (R + 1) + c * 6); ctx.lineTo(hx + c * (R + 1) + sn * 6, hy + sn * (R + 1) - c * 6);
          ctx.closePath(); ctx.fill();
        }
        if (h.start || (h.marked && !h.infinite) || (h.marked && s.type === 'ossuary')) {
          this.fx.label(ctx, PZ.BODIES[h.body].name.toUpperCase(), 11, hx, hy + h.r + 32, 1, U, 400);
        }
        // swap prompt: over the husk you touch, or with Soul Leap over the one a leap would take
        // (Carrion: while the swap recharges, or always under Tether, E on the husk you touch eats it: a white
        // E box with a bite out of its corner, the countdown small beside it)
        const touch = p.alive && p.body !== 'spirit' && V.dist(p.x, p.y, hx, hy) < h.r + p.r + 6;
        const bare = p.body === 'spirit'; // (Soul Leap as a spirit: no cooldown, whatever the nature)
        const ready = bare || (s.swapCd <= 0 && !s.mods.noSwap), eat = touch && !ready && s.mods.carrion && !h.start && !h.mine;
        if ((leap ? h === leap : touch) && (eat || bare || !s.mods.noSwap)) {
          const bx = hx, by = hy - h.r - 26, light = ready || eat;
          ctx.save(); ctx.translate(bx, by);
          ctx.strokeStyle = G(1); ctx.lineWidth = 1.5 * U;
          ctx.fillStyle = light ? G(1) : '#000';
          ctx.beginPath(); ctx.roundRect(-9, -9, 18, 18, 3); ctx.fill(); ctx.stroke();
          this.fx.label(ctx, light ? 'E' : String(Math.ceil(s.swapCd)), 11, 0, 0.5, light ? -1 : 1, U, 700);
          if (eat) {
            ctx.fillStyle = '#000'; ctx.beginPath(); // the bite: three scallops out of the top-right corner
            ctx.moveTo(11.5, -4.5); ctx.arc(8.5, -4.5, 3, 0, TAU); ctx.moveTo(8, -8.5); ctx.arc(5, -8.5, 3, 0, TAU); ctx.moveTo(12.7, -9.5); ctx.arc(9.5, -9.5, 3.2, 0, TAU);
            ctx.fill();
            if (!s.mods.noSwap) this.fx.label(ctx, String(Math.ceil(s.swapCd)), 10, 14, 0.5, 0.75, U, 400, 0, 'left');
          }
          ctx.restore();
        }
      }
    }

    pips(ctx, x, y, hp, max, U, lum) {
      const n = Math.min(max, 12);
      const sz = 5 * U, gap = 2.5 * U;
      const w = n * sz + (n - 1) * gap;
      ctx.lineWidth = 1 * U;
      for (let i = 0; i < n; i++) {
        const px = x - w / 2 + i * (sz + gap);
        if (i < hp) { ctx.fillStyle = G(lum); ctx.fillRect(px, y - sz / 2, sz, sz); }
        else { ctx.strokeStyle = G(lum * 0.7); ctx.strokeRect(px + 0.5 * U, y - sz / 2 + 0.5 * U, sz - U, sz - U); }
      }
    }

    // Draw attack shapes during wind-ups
    drawTelegraphs(ctx, s, alpha, U) {
      for (const e of s.entities) {
        if (!e.alive || e.isPlayer || !e.atk) continue;
        if (e.state !== 'windup' && !(e.state === 'strike' && e.atk.kind === 'dash')) continue;
        if (e.pattern === 'burrow') continue; // (its rings are its tell: burrowRing)
        const a = e.atk;
        const p = e.state === 'windup' ? V.clamp(e.st / (a.windup * (e.wmul || 1)), 0, 1) : 1;
        const x = V.lerp(e.px, e.x, alpha), y = V.lerp(e.py, e.y, alpha);
        const late = p > 0.82;
        const pat = this.hatchPattern(false);
        const ang = e.adir;
        ctx.save();
        ctx.lineWidth = (late ? 2.8 : 1.5) * U;
        ctx.strokeStyle = G(late && Math.floor(this.time * 24) % 2 ? 1 : 0.85);
        if (!e.locked && a.kind !== 'blast' && a.kind !== 'ring' && a.kind !== 'detonate') ctx.setLineDash([5 * U, 4 * U]);
        const ep = V.ease.outCubic(p);
        switch (a.kind) {
          case 'arc': {
            const R = a.R;
            ctx.fillStyle = pat;
            const sweep = e.body === 'kingRisen' && (e.pattern === 'cut' || e.pattern === 'counter');
            if (sweep) {
              // the King's sentence: the cut's wedge fills upward across the screen, the counter-cut's downward
              // (the same timer, read as the swing to come). It starts from the edge lower (or higher) on screen
              const lowFirst = Math.sin(ang - a.half) > Math.sin(ang + a.half);
              const from = (e.pattern === 'cut') === lowFirst ? ang - a.half : ang + a.half, dir = from === ang - a.half ? 1 : -1;
              const sw = 2 * a.half * ep;
              if (sw > 0.01) { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, from, from + dir * sw, dir < 0); ctx.closePath(); ctx.fill(); }
            } else { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R * ep, ang - a.half, ang + a.half); ctx.closePath(); ctx.fill(); }
            ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, ang - a.half, ang + a.half); ctx.closePath(); ctx.stroke();
            break;
          }
          case 'dash': {
            const L = a.dist, w = e.r + (a.width || 0) * 0.3;
            ctx.translate(x, y); ctx.rotate(ang);
            if (e.state === 'windup') {
              ctx.fillStyle = pat;
              ctx.fillRect(0, -w, L * ep, w * 2);
              ctx.beginPath(); ctx.rect(0, -w, L, w * 2); ctx.stroke();
              // arrowhead
              ctx.setLineDash([]);
              ctx.beginPath(); ctx.moveTo(L - 14, -w - 6); ctx.lineTo(L + 4, 0); ctx.lineTo(L - 14, w + 6); ctx.stroke();
            }
            break;
          }
          case 'hook': {
            // the grapnel's one lane, to its reach
            ctx.translate(x, y); ctx.rotate(ang);
            ctx.fillStyle = pat;
            ctx.fillRect(e.r, -6, (a.range - e.r) * ep, 12);
            ctx.beginPath(); ctx.moveTo(e.r, 0); ctx.lineTo(a.range, 0); ctx.stroke();
            break;
          }
          case 'shot': {
            // one lane per bolt in the fan
            const L = a.range || 700, n = a.count || 1, spread = a.spread || 0.17;
            ctx.translate(x, y); ctx.rotate(ang - ((n - 1) / 2) * spread);
            ctx.fillStyle = pat;
            for (let i = 0; i < n; i++) {
              if (i) ctx.rotate(spread);
              ctx.fillRect(e.r, -5, (L - e.r) * ep, 10);
              ctx.beginPath(); ctx.moveTo(e.r, 0); ctx.lineTo(L, 0); ctx.stroke();
            }
            break;
          }
          case 'blast': case 'detonate': {
            const R = a.R * (e.scale || 1);
            ctx.fillStyle = pat;
            this.discFill(ctx, x, y, R * ep, U);
            this.rimStroke(ctx, x, y, R, U);
            break;
          }
          case 'ring': {
            this.fillAnnulus(ctx, x, y, a.r0, a.r0 + (a.r1 - a.r0) * ep, pat, U);
            ctx.beginPath(); ctx.arc(x, y, a.r0, 0, TAU); ctx.stroke();
            ctx.beginPath(); ctx.arc(x, y, a.r1, 0, TAU); ctx.stroke();
            break;
          }
          case 'cast': {
            // the King gathers a spell: two rings close on him; KNEEL hatches the ground at his feet, and the
            // blades and the storm show how far they will reach (spokes, one per blade)
            ctx.setLineDash([]);
            const R0 = e.r + 14 + 90 * (1 - ep);
            ctx.beginPath(); ctx.arc(x, y, R0, 0, TAU); ctx.moveTo(x + R0 + 14, y); ctx.arc(x, y, R0 + 14, 0, TAU); ctx.stroke();
            if (e.pattern === 'kneel') this.fillAnnulus(ctx, x, y, e.r, e.r + 60 * ep, pat, U);
            if (a.ring) {
              const reach = e.pattern === 'blades' ? 270 : 320;
              ctx.setLineDash([5 * U, 4 * U]);
              ctx.beginPath(); ctx.arc(x, y, reach, 0, TAU); ctx.stroke();
              ctx.beginPath();
              for (let i = 0; i < a.ring; i++) { const an = (i / a.ring) * TAU + this.time * 0.6; ctx.moveTo(x + Math.cos(an) * (e.r + 8), y + Math.sin(an) * (e.r + 8)); ctx.lineTo(x + Math.cos(an) * (e.r + 8 + (reach - e.r) * ep), y + Math.sin(an) * (e.r + 8 + (reach - e.r) * ep)); }
              ctx.stroke();
            }
            break;
          }
          case 'cleave': {
            // the greatsword brought down along a line (and a crack left in it)
            const L = a.dist, w = a.width;
            ctx.translate(x, y); ctx.rotate(ang);
            ctx.fillStyle = pat;
            ctx.fillRect(0, -w, L * ep, w * 2);
            ctx.beginPath(); ctx.rect(0, -w, L, w * 2); ctx.stroke();
            break;
          }
          case 'lob': {
            // where the Bomb will come down: a ring its size, and a cross
            const q = PZ.Game.lobSpot(s, e, a, ang, e.lobD);
            ctx.beginPath(); ctx.arc(q.x, q.y, 15 * ep + 2, 0, TAU); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(q.x - 6, q.y); ctx.lineTo(q.x + 6, q.y); ctx.moveTo(q.x, q.y - 6); ctx.lineTo(q.x, q.y + 6); ctx.stroke();
            break;
          }
          case 'summon': {
            const sx = x + Math.cos(ang) * ((a.spawnDist || 50) + e.r), sy = y + Math.sin(ang) * ((a.spawnDist || 50) + e.r);
            ctx.setLineDash([3 * U, 3 * U]);
            ctx.beginPath(); ctx.arc(sx, sy, 14 * ep + 2, 0, TAU); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(sx - 6, sy); ctx.lineTo(sx + 6, sy); ctx.moveTo(sx, sy - 6); ctx.lineTo(sx, sy + 6); ctx.stroke();
            break;
          }
        }
        ctx.restore();
      }

    }

    // ------------------------------------------------------------------ the Bone King's hall
    // Decrees on the flagstones (all marked tiles of a decree in one path), the King's or act III's halls',
    // and the spikes as they erupt.
    drawDecrees(ctx, decrees, U) {
      const B = PZ.Bosses.KING, T = B.tile, cols = B.cols, t = this.time;
      for (const d of decrees) {
        const p = V.clamp(d.t / d.fuse, 0, 1), late = p > 0.75, ep = V.ease.outCubic(p);
        const ins = 8 + (1 - ep) * (T / 2 - 8);
        // tile by tile, and the dashes as plain segments: in Firefox a path wider than a quarter of the view, or
        // any dashed one, is drawn on the CPU every frame (a decree spans half the hall)
        ctx.fillStyle = this.hatchPattern(late);
        for (let i = 0; i < d.tiles.length; i++) if (d.tiles[i]) { const x = (i % cols) * T, y = ((i / cols) | 0) * T; ctx.fillRect(x + ins, y + ins, T - ins * 2, T - ins * 2); }
        ctx.lineWidth = (late ? 3 : 1.6) * U; ctx.strokeStyle = G(late && Math.floor(t * 24) % 2 ? 1 : 0.8);
        // (a marked tile's dashes are laid once, while the zoom holds)
        let dt = this.tileDash;
        if (!late && (!dt || Math.abs(dt.U - U) > U * 0.02)) { dt = this.tileDash = { U, path: new Path2D() }; dashRect(dt.path, 5, 5, T - 10, T - 10, 7 * U, 5 * U); }
        for (let i = 0; i < d.tiles.length; i++) if (d.tiles[i]) {
          const x = (i % cols) * T, y = ((i / cols) | 0) * T;
          if (late) { ctx.beginPath(); ctx.rect(x + 5, y + 5, T - 10, T - 10); ctx.stroke(); }
          else { ctx.translate(x, y); ctx.stroke(dt.path); ctx.translate(-x, -y); }
        }
      }
      // spikes: a moment of bone after a decree or a crack fires
      if (this.spikes && this.spikes.length) {
        ctx.fillStyle = G(1);
        for (let j = this.spikes.length - 1; j >= 0; j--) {
          const sp = this.spikes[j];
          sp.t -= this.dtReal;
          if (sp.t <= 0) { this.spikes.splice(j, 1); continue; }
          const h = Math.min(1, sp.t / 0.15);
          ctx.beginPath(); // a burst at a time: one path across the hall would be drawn on the CPU in Firefox
          for (let i = 0; i < sp.pts.length; i += 3) {
            const x = sp.pts[i], y = sp.pts[i + 1], L = sp.pts[i + 2] * h;
            ctx.moveTo(x - L * 0.32, y); ctx.lineTo(x, y - L); ctx.lineTo(x + L * 0.32, y); ctx.closePath();
          }
          ctx.fill();
        }
      }
    }
    // Under the bodies: his decrees, the cracks his cleave leaves, the KNEEL wave, and the crown once it falls.
    drawKing(ctx, s, alpha, U) {
      const K = s.king, B = PZ.Bosses.KING, t = this.time;
      ctx.save();
      this.drawDecrees(ctx, K.decrees, U);
      // cracks: a hatched scar along the cleave that widens, and the jagged split down its middle
      for (const c of K.cracks) {
        if (c.t < 0) continue;
        const p = V.clamp(c.t / c.fuse, 0, 1), late = p > 0.7;
        ctx.strokeStyle = this.hatchPattern(true); ctx.lineCap = 'round';
        ctx.lineWidth = c.w * 2 * V.ease.outCubic(p);
        ctx.beginPath(); ctx.moveTo(c.x0, c.y0); ctx.lineTo(c.x1, c.y1); ctx.stroke();
        const dx = c.x1 - c.x0, dy = c.y1 - c.y0, L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L, ny = dx / L;
        ctx.strokeStyle = G(late && Math.floor(t * 24) % 2 ? 1 : 0.85); ctx.lineWidth = (1.5 + 2 * p) * U;
        ctx.beginPath(); ctx.moveTo(c.x0, c.y0);
        const n = Math.max(4, Math.round(L / 34));
        for (let i = 1; i < n; i++) { const k = i / n, o = (i % 2 ? 1 : -1) * (4 + 6 * p) * (0.6 + 0.4 * Math.sin(i * 2.3 + c.x0)); ctx.lineTo(c.x0 + dx * k + nx * o, c.y0 + dy * k + ny * o); }
        ctx.lineTo(c.x1, c.y1); ctx.stroke();
      }
      // KNEEL: the wave rolling out of the throne (parry it as it reaches you)
      if (K.wave) {
        const w = K.wave, band = B.wave.band, r0 = Math.max(0, w.r - band);
        this.drawWaveArcs(ctx, w.x, w.y, r0, w.r, U);
      }
      // the crown, rolling to the middle of the hall and lying there: a beacon pulls in around it
      const c = K.crown;
      if (c && !c.worn) {
        const k = (t * 0.9) % 1;
        ctx.strokeStyle = G(0.4 + 0.6 * k); ctx.lineWidth = 1.6 * U;
        ctx.beginPath(); ctx.arc(c.x, c.y, 22 + 70 * (1 - k), 0, TAU); ctx.stroke();
        if (K.crawl) {
          const h = s.bossUnits[0];
          if (h && h.alive) {
            const hx = V.lerp(h.px, h.x, alpha), hy = V.lerp(h.py, h.y, alpha);
            ctx.strokeStyle = G(Math.floor(t * 10) % 2 ? 1 : 0.5); ctx.lineWidth = 2 * U; ctx.setLineDash([6 * U, 6 * U]); ctx.lineDashOffset = -t * 30 * U;
            ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(c.x, c.y); ctx.stroke(); ctx.setLineDash([]);
          }
        }
        const rolling = c.t < c.roll ? (1 - c.t / c.roll) : 0;
        ctx.translate(c.x, c.y + Math.sin(t * 3) * 2); ctx.rotate(rolling * Math.sin(c.t * 14) * 0.6);
        PZ.Rigs.drawCrown(ctx, 0, 0, 30, G(1), G(0), 2.2 * U);
      }
      ctx.restore();
    }
    // The Necromancer's later arts on the floor (take (a) of each in tools/necro-arts-preview.html): the grave hands'
    // rings and the lantern's sweep. His soul-snatch is a projectile (drawProjectiles).
    drawArts(ctx, s, alpha, U) {
      const N = s.necro, B = this.handBursts;
      if (!N.hands.length && !B.length && !N.beam && !(N.cast && N.cast.kind === 'sweep')) { this.sweepFan = null; return; }
      ctx.save(); ctx.lineCap = 'butt';
      // the rings: a dark pool fills each as its time runs out (full: the hands burst up)
      for (const h of N.hands) {
        const p = V.clamp(1 - h.t / h.max, 0, 1);
        if (p > 0.05) { ctx.fillStyle = G(0.32); ctx.beginPath(); ctx.arc(h.x, h.y, h.r * p, 0, TAU); ctx.fill(); }
      }
      for (const h of N.hands) { // (over every pool: neighbours overlap a little)
        ctx.strokeStyle = G(0.95); ctx.lineWidth = 2 * U;
        ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, TAU); ctx.stroke();
        ctx.lineWidth = 1.2 * U; ctx.beginPath();
        for (let k = 0; k < 8; k++) { const a = k / 8 * TAU, c = Math.cos(a), sn = Math.sin(a); ctx.moveTo(h.x + c * h.r, h.y + sn * h.r); ctx.lineTo(h.x + c * (h.r - 6), h.y + sn * (h.r - 6)); }
        ctx.stroke();
      }
      // the hands: bone fingers up out of the floor, and back down
      let w = 0;
      ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = G(1);
      for (const b of B) {
        b.t += this.dtReal;
        const k = b.t / 0.7;
        if (k >= 1) continue;
        B[w++] = b;
        const up = Math.sin(Math.PI * Math.min(1, k * 1.4)) * 0.9 + 0.1;
        ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
        ctx.beginPath();
        for (let i = 0; i < FINGERS.length; i += 3) {
          const fx = FINGERS[i], bx = b.x + fx * b.r, by = b.y + FINGERS[i + 1] * b.r + 6, L = FINGERS[i + 2] * up;
          ctx.moveTo(bx, by); ctx.lineTo(bx + fx * 4, by - L * 0.6); ctx.lineTo(bx + fx * 8 - 2, by - L);
        }
        ctx.stroke();
      }
      B.length = w;
      ctx.globalAlpha = 1; ctx.lineCap = 'butt';
      // the sweep. Its tell: the fan's two edges (the one it starts from brighter) and dots along its far side, at the
      // pillars where they stop it. It turns about his feet, where the sim measures it from.
      const n = N.unit, S = PZ.Necro.NECRO.sweep, c = N.cast;
      if (c && c.kind === 'sweep' && c.dir) {
        let F = this.sweepFan;
        if (!F || F.cast !== c || Math.abs(F.x - n.x) + Math.abs(F.y - n.y) > 2) { // (a blow can knock him back mid-cast)
          F = this.sweepFan = { cast: c, x: n.x, y: n.y, d: [] };
          for (let i = 0; i <= 22; i++) F.d.push(PZ.Necro.beamReach(s, c.a0 + c.dir * S.arc * i / 22));
        }
        const k = Math.min(1, c.t * 3), a1 = c.a0 + c.dir * S.arc;
        ctx.lineWidth = 2.5 * U; ctx.strokeStyle = G(1); ctx.globalAlpha = 0.95 * k; this.ray(ctx, n.x, n.y, c.a0, 30, F.d[0]);
        ctx.lineWidth = 1.5 * U; ctx.globalAlpha = 0.5 * k; this.ray(ctx, n.x, n.y, a1, 30, F.d[22]);
        ctx.fillStyle = G(1); ctx.globalAlpha = 0.65 * k;
        for (let i = 0; i <= 22; i++) { const a = c.a0 + c.dir * S.arc * i / 22, d = F.d[i]; ctx.fillRect(n.x + Math.cos(a) * d - 1.5 * U, n.y + Math.sin(a) * d - 1.5 * U, 3 * U, 3 * U); }
        ctx.globalAlpha = 1;
      }
      // the beam: a hard blade of light, its afterglow fading behind it, and a spark where a pillar stops it
      if (N.beam) {
        const b = N.beam, ba = V.lerp(b.pa, b.a, alpha), L = PZ.Necro.beamReach(s, ba), na = this.anims.get(n.id), swept = Math.abs(ba - b.a0);
        ctx.lineWidth = 6; ctx.strokeStyle = G(1);
        for (let i = 6; i >= 1; i--) {
          if (i * 0.045 > swept) continue;
          const a = ba - b.dir * i * 0.045;
          ctx.globalAlpha = 0.12 * (7 - i) / 6 + 0.04; this.ray(ctx, n.x, n.y, a, 20, PZ.Necro.beamReach(s, a));
        }
        ctx.globalAlpha = 1;
        if (na) { // lit from the lantern he holds up
          const l = this.lantAt(na);
          ctx.strokeStyle = G(0.6); ctx.lineWidth = 2 * U; ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(n.x + Math.cos(ba) * 20, n.y + Math.sin(ba) * 20); ctx.stroke();
          ctx.fillStyle = G(1); ctx.beginPath(); ctx.arc(l[0], l[1], 7, 0, TAU); ctx.fill();
        }
        ctx.strokeStyle = G(1); ctx.lineWidth = 12; this.ray(ctx, n.x, n.y, ba, 20, L); // (as wide as it strikes: stepBeam)
        ctx.strokeStyle = G(0); ctx.lineWidth = 3; this.ray(ctx, n.x, n.y, ba, 20, L);
        if (L < S.reach) { ctx.fillStyle = G(1); ctx.fillRect(n.x + Math.cos(ba) * L - 7, n.y + Math.sin(ba) * L - 7, 14, 14); }
      }
      ctx.restore();
    }
    // a straight line out from (x, y) along `a`, from d0 to d1, stroked in short pieces (a path wider than a quarter of
    // the view is drawn on the CPU in Firefox; Chrome takes it whole)
    ray(ctx, x, y, a, d0, d1) {
      if (d1 - d0 < 2) return;
      const c = Math.cos(a), sn = Math.sin(a), n = this.gecko ? Math.ceil((d1 - d0) / 130) : 1;
      for (let i = 0; i < n; i++) {
        const p = V.lerp(d0, d1, i / n), q = V.lerp(d0, d1, (i + 1) / n);
        ctx.beginPath(); ctx.moveTo(x + c * p, y + sn * p); ctx.lineTo(x + c * q, y + sn * q); ctx.stroke();
      }
    }
    // spikes for every marked tile (a few per stone, scattered the same way each time)
    addSpikes(tiles) {
      const B = PZ.Bosses.KING, T = B.tile, cols = B.cols, pts = [];
      for (let i = 0; i < tiles.length; i++) {
        if (!tiles[i]) continue;
        const x0 = (i % cols) * T, y0 = ((i / cols) | 0) * T;
        for (let j = 0; j < 5; j++) {
          const hx = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453, hy = Math.sin(i * 39.346 + j * 11.135) * 24634.6345;
          pts.push(x0 + 20 + (hx - Math.floor(hx)) * (T - 40), y0 + 34 + (hy - Math.floor(hy)) * (T - 50), 22 + 14 * ((((hx * 7) % 1) + 1) % 1));
        }
      }
      (this.spikes || (this.spikes = [])).push({ pts, t: 0.45 });
    }
    // what he names (a decree, KNEEL), over `h`: the King in his hall, you in the halls above
    drawNamed(ctx, h, alpha, U) {
      if (!this.kingText) return;
      this.kingText.t -= this.dtReal;
      if (this.kingText.t <= 0) { this.kingText = null; return; }
      if (!h || !h.alive) return;
      const a = V.clamp(this.kingText.t * 2.5, 0, 1), x = V.lerp(h.px, h.x, alpha), y = V.lerp(h.py, h.y, alpha) - h.r - 34;
      this.fx.label(ctx, this.kingText.text, 18, x, y - (1 - a) * 8, a, U, 700, 5);
    }
    // over the bodies: what he names, and you, kneeling
    drawKingTop(ctx, s, alpha, U) {
      this.drawNamed(ctx, s.bossUnits && s.bossUnits[0], alpha, U);
      if (s.kneelT > 0 && s.player.alive) {
        // pressed to the floor: a ring bearing down and four bars
        const p = s.player, x = V.lerp(p.px, p.x, alpha), y = V.lerp(p.py, p.y, alpha), k = V.clamp(s.kneelT / PZ.Bosses.KING.wave.root, 0, 1);
        const R = p.r + 8 + 16 * k;
        ctx.strokeStyle = G(1); ctx.lineWidth = 3 * U;
        ctx.beginPath(); ctx.arc(x, y, R, 0, TAU);
        for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2 + Math.PI / 4; ctx.moveTo(x + Math.cos(an) * (R + 4), y + Math.sin(an) * (R + 4)); ctx.lineTo(x + Math.cos(an) * (R + 16), y + Math.sin(an) * (R + 16)); }
        ctx.stroke();
      }
    }

    drawAimPreview(ctx, s, px, py, U) {
      const p = s.player;
      if (!p.alive || p.body === 'spirit' || !p.atk || p.state !== 'move' || this.aimX === undefined) return;
      const a = p.atk;
      const ready = p.cd <= 0;
      const ang = Math.atan2(this.aimY - py, this.aimX - px);
      ctx.save();
      ctx.strokeStyle = G(ready ? 0.5 : 0.22);
      ctx.lineWidth = 1.2 * U;
      ctx.setLineDash([2 * U, 5 * U]);
      switch (a.kind) {
        case 'arc':
          ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, a.R, ang - a.half, ang + a.half); ctx.closePath(); ctx.stroke(); break;
        case 'dash': {
          const w = p.r + (a.width || 0) * 0.3;
          ctx.translate(px, py); ctx.rotate(ang); ctx.beginPath(); ctx.rect(0, -w, a.dist, w * 2); ctx.stroke(); break;
        }
        case 'shot': {
          const n = (a.count || 1) + (s.mods.volley ? 2 : 0), spread = a.spread || 0.17, L = Math.min(260, a.range || 700);
          ctx.beginPath();
          for (let i = 0; i < n; i++) {
            const an = ang + (i - (n - 1) / 2) * spread;
            ctx.moveTo(px + Math.cos(an) * 20, py + Math.sin(an) * 20); ctx.lineTo(px + Math.cos(an) * L, py + Math.sin(an) * L);
          }
          ctx.stroke(); break;
        }
        case 'hook':
          ctx.beginPath(); ctx.moveTo(px + Math.cos(ang) * 20, py + Math.sin(ang) * 20); ctx.lineTo(px + Math.cos(ang) * Math.min(260, a.range), py + Math.sin(ang) * Math.min(260, a.range)); ctx.stroke(); break;
        case 'detonate': case 'blast':
          ctx.beginPath(); ctx.arc(px, py, a.R, 0, TAU); ctx.stroke(); break;
        case 'lob': {
          // where it will land, and what its explosion will reach
          const q = PZ.Game.lobSpot(s, p, a, ang, Math.hypot(this.aimX - px, this.aimY - py));
          ctx.beginPath(); ctx.arc(q.x, q.y, PZ.BODIES.bomb.attack.R * s.mods.rangeMul * (s.mods.payload || 1), 0, TAU); ctx.stroke();
          ctx.beginPath(); ctx.arc(q.x, q.y, PZ.BODIES.bomb.r, 0, TAU); ctx.stroke(); break;
        }
        case 'summon':
          ctx.beginPath(); ctx.arc(px + Math.cos(ang) * (a.spawnDist + p.r), py + Math.sin(ang) * (a.spawnDist + p.r), 12, 0, TAU); ctx.stroke(); break;
      }
      ctx.restore();
    }

    // Bombs in the air (the Bombardier's throws). under: on the floor, the rim of the explosion to come and a shadow;
    // then, over the bodies, the bomb itself, tumbling upright as it comes down.
    drawThrown(ctx, s, alpha, U, under) {
      const BB = PZ.BODIES.bomb, a = s.hitStop > 0 ? 1 : alpha;
      for (let i = 0; i < s.raises.length; i++) {
        const r = s.raises[i], L = r.opts.lob;
        if (!L) continue;
        const k = V.clamp(1 - V.lerp(r.pt, r.t, a) / r.max, 0, 1), x = V.lerp(L.x0, r.x, k), y = V.lerp(L.y0, r.y, k), h = 4 * k * (1 - k), ally = r.team === 'ally';
        if (under) {
          const R = BB.attack.R * (ally ? s.mods.rangeMul * (s.mods.payload || 1) : 1);
          ctx.strokeStyle = G(ally ? 0.4 : 0.7); ctx.lineWidth = 1.5 * U;
          this.rimStroke(ctx, r.x, r.y, R, U);
          ctx.fillStyle = G(0.3);
          ctx.beginPath(); ctx.ellipse(x, y + 8, BB.r * (1 - 0.35 * h), BB.r * 0.5 * (1 - 0.35 * h), 0, 0, TAU); ctx.fill();
        } else {
          THROWN.fill = G(ally ? 0 : 1); THROWN.detail = G(ally ? 0.9 : 0); THROWN.outline = ally ? G(0.9) : null; THROWN.lw = 1.6 * U;
          PZ.Rigs.bomb(ctx, x, y - h * 64, BB.r * (1 + 0.3 * h), THROWN, Math.sin(k * Math.PI * 2) * 0.5, !ally, 1, this.time); // (it leaves the hands this size: rigs.js bombardier)
        }
      }
    }

    // a body climbing out of its ring: the ring flares and fades, bone shards kick up
    riseFx(x, y, r) {
      const R = (r || 14) * RING_K + 6;
      this.fx.ring(x, y, R, R + 10, 0.45, 2, 0.85);
      this.fx.burst(x, y, 9, 170, 0.45, 2, 0.9, { kind: 1, grav: 420 });
    }

    // raise rings: mid-floor raises wait on s.raises (world time); the floor-start ones on riseRings (real time).
    // A ring draws itself in over its wait: the outer circle sweeps round, ticks stand up, cracks reach for the middle.
    drawRaiseRings(ctx, s, U) {
      ctx.save();
      ctx.lineCap = 'round';
      let n = 0;
      for (let i = 0; i < s.raises.length && n < MAX_RINGS; i++, n++) {
        const r = s.raises[i];
        if (r.opts.lob) continue; // (a thrown Bomb, still in the air: drawThrown)
        this.raiseRing(ctx, r.x, r.y, r.r, 1 - r.t / r.max, r.team === 'ally', r.id, U);
      }
      const rr = this.riseRings;
      for (let i = rr.length - 1; i >= 0; i--) {
        const q = rr[i];
        const p = (this.riseClock - q.t0) / RISE_RING;
        if (p >= 1) { rr.splice(i, 1); continue; }
        if (p > 0 && n++ < MAX_RINGS) this.raiseRing(ctx, q.x, q.y, q.r, p, false, i, U);
      }
      ctx.restore();
    }
    raiseRing(ctx, x, y, r, p, ally, seed, U) {
      p = Math.max(0, Math.min(1, p));
      const R = r * RING_K + 6, Ri = R * 0.72;
      const g = ally ? 0.55 : 0.9;
      const a0 = (seed * 2.399) % TAU; // each ring starts its sweep somewhere different
      ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, p * 3);
      ctx.strokeStyle = G(g);
      ctx.lineWidth = 1.6 * U;
      // (Firefox: a zero- or near-zero-length round-capped arc falls off the GPU, and frozen world time repeats
      // that frame for as long as you stand still, so nothing is stroked until it has real length)
      const sweep = TAU * Math.min(1, p * 1.6);
      if (sweep * R > 2) { ctx.beginPath(); ctx.arc(x, y, R, a0, a0 + sweep); ctx.stroke(); }
      const ticks = Math.floor(RING_TICKS * Math.min(1, p * 1.3));
      const q = (p - 0.35) / 0.65; // cracks reach in from the inner circle (once they are long enough to draw)
      if (!ticks && q <= 0) { ctx.globalAlpha = 1; return; } // nothing else yet: no empty stroke
      ctx.lineWidth = 1.1 * U;
      ctx.beginPath();
      for (let k = 0; k < ticks; k++) {
        const t = a0 + (k / RING_TICKS) * TAU, c = Math.cos(t), sn = Math.sin(t);
        const l = k % 2 ? 0.86 : 0.8;
        ctx.moveTo(x + c * Ri, y + sn * Ri); ctx.lineTo(x + c * R * l, y + sn * R * l);
      }
      if (q > 0) {
        ctx.moveTo(x + Ri, y); ctx.arc(x, y, Ri, 0, TAU);
        if (q * Ri > 6) for (let k = 0; k < 3; k++) {
          const t = a0 + 0.6 + k * 2.09, c = Math.cos(t), sn = Math.sin(t);
          const m = Ri * (1 - 0.75 * q), w = 0.35 * (k % 2 ? 1 : -1);
          ctx.moveTo(x + c * Ri, y + sn * Ri);
          ctx.lineTo(x + Math.cos(t + w * q) * (Ri + m) * 0.5, y + Math.sin(t + w * q) * (Ri + m) * 0.5);
          ctx.lineTo(x + c * m, y + sn * m);
        }
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    drawEntities(ctx, s, alpha, dtW, dtP, U) {
      const list = this.drawList;
      list.length = 0;
      // the Necromancer's procession is drawn as one thing at its depth: its carriers, the palanquin, him on it
      const N = s.necro, pal = N && N.phase === 1 ? N.pal : null;
      for (const e of s.entities) if (e.alive && !e.hidden && !(pal && (e.carrier !== undefined || e === N.unit))) list.push(e);
      if (s.mods.deadHands) for (const h of s.husks) if (h.hand && (PZ.Game.handBusy(h) || h.hand.hookOut)) list.push(h.hand); // a husk in its attack
      if (pal) { PAL_MARK.y = pal.y; list.push(PAL_MARK); }
      list.sort(byY);
      // purge dead anims
      for (const [id, a] of this.anims) a.alive = false;
      for (const e of list) {
        if (e === PAL_MARK) this.drawProcession(ctx, s, alpha, dtW, dtP, U);
        else this.drawOne(ctx, s, e, alpha, dtW, dtP, U);
      }
      for (const [id, a] of this.anims) if (!a.alive) this.anims.delete(id);
    }
    drawOne(ctx, s, e, alpha, dtW, dtP, U) {
      {
        let a = this.anims.get(e.id);
        if (!a || a.body !== e.body) {
          a = PZ.Rigs.createAnim(e);
          this.anims.set(e.id, a);
          const pop = this.pendingPop.get(e.id);
          if (pop !== undefined) { a.pop.reset(pop); this.pendingPop.delete(e.id); }
        }
        a.alive = true;
        if (e.under) return; // the King, down in the floor
        const x = V.lerp(e.px, e.x, alpha), y = V.lerp(e.py, e.y, alpha);
        const ra = this.riseAt.get(e.id);
        if (ra !== undefined) {
          if (this.riseClock < ra) return; // still under the floor
          this.riseAt.delete(e.id);
          a.pop.reset(0.2); a.stretch.kick(3);
          this.riseFx(x, y, e.r);
        }
        const X = this.intro;
        PZ.Rigs.updateAnim(a, e, x, y, X ? (X.M.animDt ? X.M.animDt(this, s, X, e, dtP) : dtP) : e.isPlayer || e.still || e.living ? dtP : dtW); // (the Still and the Necromancer keep their own time; an entrance runs on real time)
        // struck bodies tremble while the hit-stop holds the world
        if (s.hitStop > 0 && a.flash > 0) { a.x += (Math.random() - 0.5) * 3.2; a.y += (Math.random() - 0.5) * 3.2; }
        // (not for the standing figures: the King and his steed draw their own motion, and a copy of their whole
        // rig per stamp, ten alive at once, is far too heavy)
        if (a.dashing && e.state === 'strike' && !PZ.Rigs.UPRIGHT[e.body]) {
          a.stampT -= e.isPlayer ? dtP : Math.max(dtW, 0.001);
          if (a.stampT <= 0) { this.fx.stamp(a, e, 0.22, 0.55); a.stampT = 0.022; }
        }
        this.drawEntity(ctx, s, e, a, U);
      }
    }

    // ------------------------------------------------------------------ the Necromancer
    // the palanquin from above, heading pal.h: two poles on its carriers' shoulders, a dark platform of
    // planks with a scalloped cloth along its sides and a candle at each corner. listing: its tilt.
    drawPalanquinBody(ctx, pal, x, y, h, tilt, t, U, alpha1, lit) {
      ctx.save();
      ctx.globalAlpha = alpha1;
      ctx.translate(x, y); ctx.rotate(h + tilt);
      ctx.lineCap = 'round';
      for (const py of [-78, 78]) {
        ctx.strokeStyle = G(1); ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(-120, py); ctx.lineTo(120, py); ctx.stroke();
        ctx.strokeStyle = G(0); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-116, py); ctx.lineTo(116, py); ctx.stroke();
      }
      ctx.fillStyle = G(1); ctx.beginPath();
      for (const py of [-78, 78]) for (const px of [-120, 120]) { ctx.moveTo(px + 6, py); ctx.arc(px, py, 6, 0, TAU); }
      ctx.fill();
      ctx.fillStyle = G(0.85); ctx.beginPath();
      for (let i = 0; i < 9; i++) { const px = -70 + i * 17.5; ctx.moveTo(px + 7, -48); ctx.arc(px, -48, 7, 0, Math.PI, true); ctx.moveTo(px + 7, 48); ctx.arc(px, 48, 7, 0, Math.PI); }
      ctx.fill();
      ctx.fillStyle = G(0.22); ctx.strokeStyle = G(1); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(-80, -50, 160, 100, 8); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = G(0.4); ctx.lineWidth = 1.5; ctx.beginPath();
      for (let i = 1; i < 6; i++) { const px = -80 + i * 26.7; ctx.moveTo(px, -46); ctx.lineTo(px, 46); }
      ctx.stroke();
      ctx.strokeStyle = G(1); ctx.beginPath(); ctx.roundRect(-70, -40, 140, 80, 5); ctx.stroke();
      // corner candles: a stub, and its flame (upright on screen, so turned back against the heading)
      // (lit: his entrance's per-candle flame, 0 out .. 1.6 catching .. 1; none given, all burn)
      for (let ci = 0; ci < 4; ci++) {
        const cx = ci & 1 ? 66 : -66, cy = ci & 2 ? 38 : -38, lk = lit ? lit[ci] : 1;
        ctx.fillStyle = G(lk > 0.02 ? 1 : 0.7); ctx.beginPath(); ctx.arc(cx, cy, 5, 0, TAU); ctx.fill();
        if (lk <= 0.15) continue; // (no sub-pixel flame as one catches)
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(-(h + tilt));
        const f = 1 + 0.18 * Math.sin(t * 13 + cx * cy) + 0.1 * Math.sin(t * 7.3 + cx), fs = lit ? Math.min(1.5, lk) : 1;
        ctx.fillStyle = G(alpha1 < 1 ? 0.5 : 1); ctx.beginPath(); ctx.moveTo(0, -2 - 7.6 * f * fs); ctx.quadraticCurveTo(3.6 * fs, -3.6 * fs, 0, -2); ctx.quadraticCurveTo(-3.6 * fs, -3.6 * fs, 0, -2 - 7.6 * f * fs); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
    drawProcession(ctx, s, alpha, dtW, dtP, U) {
      const N = s.necro, pal = N.pal, n = N.unit;
      // its shadow, then the carriers (in depth order), the palanquin over their shoulders, and him on it
      ctx.fillStyle = G(0); ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.ellipse(pal.x + 6, pal.y + 14, 120, 82, pal.h, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      const cs = this.procList || (this.procList = []);
      cs.length = 0;
      for (const sl of N.slots) if (sl.unit && sl.unit.alive) cs.push(sl.unit);
      cs.sort(byY);
      for (const e of cs) this.drawOne(ctx, s, e, alpha, dtW, dtP, U);
      const NI = this.intro && this.intro.id === 'necro' ? this.intro.st : null; // (his entrance, intro-necro.js: it rests low until the heave; its candles catch one by one)
      this.drawPalanquinBody(ctx, pal, pal.x, pal.y - 10 + ((NI && NI.lift) || 0), pal.h, pal.tilt, this.time, U, 1, NI && NI.cand);
      if (n.alive) {
        ctx.fillStyle = G(0); ctx.globalAlpha = 0.6;
        ctx.beginPath(); ctx.ellipse(pal.x, pal.y + 8, 26, 9, 0, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
        this.drawOne(ctx, s, n, alpha, dtW, dtP, U);
      }
    }
    // under the bodies: the fallen palanquin, and (while his champion stands) the thread of will that wards him
    drawNecroUnder(ctx, s, alpha, U) {
      const N = s.necro, pal = N.pal, n = N.unit, t = this.time;
      if (pal.fallen) {
        const k = V.clamp(1 - (pal.fallT - 5) / 1.5, 0, 1);
        if (k > 0) this.drawPalanquinBody(ctx, pal, pal.x, pal.y + 6, pal.h, 0.22, t, U, k * 0.8);
      }
      const BU = this.burrow;
      if (BU && BU.s === s) { this.burrowRing(ctx, BU.x, BU.y, BU.pa, BU.a); this.burrowRing(ctx, BU.ex, BU.ey, BU.pb, BU.b); }
      const h = N.champ;
      if (!n.alive || !n.necroWard || N.phase < 2 || !h || !h.alive) return;
      const nx = V.lerp(n.px, n.x, alpha), ny = V.lerp(n.py, n.y, alpha) - 34, hx = h.under ? h.exit[0] : V.lerp(h.px, h.x, alpha), hy = h.under ? h.exit[1] + BURROW_FEET : V.lerp(h.py, h.y, alpha) + (this.burrowDepth(h) > 0 ? BURROW_FEET : 0);
      const bz = BU && BU.s === s ? BU.blaze : 0;
      // a thread that ripples from his hand to it (stroked in short pieces: in Firefox a path wider than a quarter
      // of the view is drawn on the CPU, and while the King burrows it spans the hall), and a ring about him that it closes
      const dx = hx - nx, dy = hy - ny, L = Math.hypot(dx, dy) || 1, px = -dy / L, py = dx / L, m = Math.max(4, Math.round(L / 40));
      ctx.strokeStyle = G(0.75); ctx.lineWidth = (1.6 + bz) * U; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(nx, ny);
      for (let i = 1; i <= m; i++) {
        const u = i / m, o = i < m ? Math.sin(u * 9 - t * 6) * 5 * Math.sin(u * Math.PI) : 0, qx = nx + dx * u + px * o, qy = ny + dy * u + py * o;
        ctx.lineTo(qx, qy);
        if (i === m) ctx.stroke(); else if (i % 4 === 0) { ctx.stroke(); ctx.beginPath(); ctx.moveTo(qx, qy); }
      }
      // the lantern's light running down it, as the King goes under
      if (h.pattern === 'burrow' && h.state === 'windup') {
        ctx.fillStyle = G(1);
        for (let i = 0; i < 3; i++) { const u = (h.st * 2.4 + i / 3) % 1, o = Math.sin(u * 9 - t * 6) * 5 * Math.sin(u * Math.PI); ctx.beginPath(); ctx.arc(nx + dx * u + px * o, ny + dy * u + py * o, 3.4, 0, TAU); ctx.fill(); }
      }
      ctx.strokeStyle = G(0.6); ctx.lineWidth = 1.2 * U;
      ctx.beginPath(); ctx.arc(V.lerp(n.px, n.x, alpha), V.lerp(n.py, n.y, alpha), n.r + 10 + Math.sin(t * 4) * 2, 0, TAU); ctx.stroke();
    }

    // ------------------------------------------------------------------ the King's burrow
    // (look 1 of tools/king-burrow-preview.html) The Necromancer's lantern blazes up; a ring fills with its light under
    // the King and he sinks into it; the light flies to a second ring beside you, and he climbs out of that one. Followed
    // from his state each frame, all of it on world time: blaze (0..1), and the two rings' fill (pa, pb) and strength
    // (a, b), which fade once he has gone through them.
    burrowSync(s, dtW) {
      const N = s.necro;
      if (!N) return null;
      let B = this.burrow;
      if (!B || B.s !== s) B = this.burrow = { s, blaze: 0, x: 0, y: 0, pa: 0, a: 0, ex: 0, ey: 0, pb: 0, b: 0, held: 0 };
      const h = N.champ, on = PZ.Necro.burrowing(h), st = on ? h.state : '', dt = Math.max(0, dtW);
      B.blaze = V.clamp(B.blaze + (st === 'windup' || st === 'strike' ? dt / 0.45 : -dt / 0.6), 0, 1);
      if (st === 'windup') {
        B.x = h.x; B.y = h.y + BURROW_FEET; B.a = 1;
        B.pa = V.clamp((h.st - 0.1) / (h.atk.windup * (h.wmul || 1) - PZ.Necro.burrowSink(h) - 0.1), 0, 1);
      } else B.a = Math.max(0, B.a - dt / 0.5);
      if (st === 'strike') { B.ex = h.exit[0]; B.ey = h.exit[1] + BURROW_FEET; B.b = 1; B.pb = V.clamp(h.st / h.atk.strike, 0, 1); B.held = 0.15; }
      else if (B.held > 0) { B.held -= dt; B.pb = 1; }
      else B.b = Math.max(0, B.b - dt / 0.65);
      const na = this.anims.get(N.unit.id);
      if (na) na.blaze = B.blaze * B.blaze * (3 - 2 * B.blaze);
      return B;
    }
    // how far down in the floor he is (world units; 0: standing on it)
    burrowDepth(h) {
      if (h.pattern !== 'burrow') return 0;
      if (h.state === 'windup') { const k = PZ.Necro.burrowSink(h), u = (h.st - (h.atk.windup * (h.wmul || 1) - k)) / k; return u > 0 ? BURROW_DEEP * Math.pow(Math.min(1, u), 1.5) : 0; }
      if (h.state === 'recover') return BURROW_DEEP * (1 - V.ease.outCubic(Math.min(1, h.st / h.atk.recover)));
      return 0;
    }
    // the raise ring laid flat, a pool of the lantern's light filling it (p: how full, al: how strong)
    burrowRing(ctx, x, y, p, al) {
      if (p <= 0.03 || al <= 0.02) return;
      const R = 66, k = p * p * (3 - 2 * p) * R * 0.72;
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.42); ctx.globalAlpha = al; ctx.lineCap = 'butt';
      if (k > 2) { ctx.fillStyle = G(0.34); ctx.beginPath(); ctx.arc(0, 0, k, 0, TAU); ctx.fill(); }
      ctx.strokeStyle = G(0.95); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(0, 0, R, -1.2, -1.2 + TAU * Math.min(1, p * 1.6)); ctx.stroke();
      const n = Math.floor(16 * Math.min(1, p * 1.3));
      if (n) {
        ctx.lineWidth = 2; ctx.beginPath();
        for (let i = 0; i < n; i++) { const t = i / 16 * TAU - 1.2, c = Math.cos(t) * R, sn = Math.sin(t) * R, o = i % 2 ? 0.92 : 0.85; ctx.moveTo(c * 0.76, sn * 0.76); ctx.lineTo(c * o, sn * o); }
        ctx.stroke();
      }
      ctx.restore();
    }
    // him part way into the floor: drawn lowered on a small canvas that ends at the floor line (so no clip()), and
    // the ring's near edge over it. Only while he sinks or climbs: under a second of each burrow.
    drawSunk(ctx, a, e, P, U, depth) {
      const K = this.cacheScale || 1, w = Math.ceil(400 * K), hh = Math.ceil((220 + BURROW_FEET + 4) * K);
      let S = this.sunk;
      if (!S) { const cv = document.createElement('canvas'); S = this.sunk = { cv, x: cv.getContext('2d') }; }
      if (S.cv.width !== w || S.cv.height !== hh) { S.cv.width = w; S.cv.height = hh; }
      S.x.setTransform(1, 0, 0, 1, 0, 0);
      if (this.gecko) { S.x.fillStyle = '#000'; for (let i = 0; i < 64; i++) S.x.fillRect(0, 0, 1, 1); } // keeps this canvas on the GPU too (see padForProfile); wiped by the clear
      S.x.clearRect(0, 0, w, hh);
      S.x.setTransform(K, 0, 0, K, (200 - a.x) * K, (220 - a.y + depth) * K);
      PZ.Rigs.draw(S.x, a, e, P, U);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(S.cv, a.x - 200, a.y - 220, w / K, hh / K);
      ctx.imageSmoothingEnabled = false;
      const x = a.x, y = a.y + BURROW_FEET + 2;
      ctx.fillStyle = G(0.45); ctx.strokeStyle = G(0); ctx.lineWidth = 1.5; ctx.lineCap = 'butt'; ctx.beginPath();
      for (let i = 0; i < 7; i++) { const u = (i + 0.5) / 3.5 - 1, px = x + u * 40, py = y + Math.sqrt(1 - u * u) * 8; ctx.moveTo(px - 7.2, py + 5); ctx.lineTo(px - 1.6, py - 5); ctx.lineTo(px + 7.2, py + 4); ctx.closePath(); }
      ctx.fill(); ctx.stroke();
    }
    // the lantern ablaze: light about it, flickering rays, and rings of light leaving it
    drawBlaze(ctx, s, a, U) {
      const L = this.lantAt(a), x = L[0], y = L[1], f = a.blaze, t = this.time;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6 * f;
      blitIn(ctx, this.lightSmall, x - 60, y - 60, 120, s.arena.W, s.arena.H);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.lineCap = 'butt';
      ctx.strokeStyle = G(0.95); ctx.lineWidth = 1.8 * U; ctx.beginPath();
      for (let i = 0; i < 10; i++) { const an = i / 10 * TAU + t * 0.9, c = Math.cos(an), sn = Math.sin(an), r1 = 23 + (i % 2 ? 9 : 17) * f * (1 + 0.25 * Math.sin(t * 17 + i * 2)); ctx.moveTo(x + c * 22, y + sn * 22); ctx.lineTo(x + c * r1, y + sn * r1); }
      ctx.stroke();
      ctx.strokeStyle = G(1); ctx.lineWidth = 1.4 * U;
      for (let i = 0; i < 2; i++) { const u = (t * 1.3 + i * 0.5) % 1; ctx.globalAlpha = 0.6 * (1 - u) * f; ctx.beginPath(); ctx.arc(x, y, 26 + 66 * u, 0, TAU); ctx.stroke(); }
      ctx.restore();
    }
    // while he is under, the lantern's light flies to the ring he will climb out of
    drawBurrowMotes(ctx, s) {
      const h = s.necro.champ, na = this.anims.get(s.necro.unit.id);
      if (!h || !h.alive || !h.under || !na) return;
      const L = this.lantAt(na), x0 = L[0], y0 = L[1], ex = h.exit[0], ey = h.exit[1] + BURROW_FEET, k = h.st / h.atk.strike;
      ctx.fillStyle = G(1);
      for (let i = 0; i < 12; i++) {
        const u = (k - i * 0.03) / 0.62;
        if (u <= 0 || u >= 1) continue;
        ctx.beginPath(); ctx.arc(x0 + (ex - x0) * u, y0 + (ey - y0) * u - Math.sin(u * Math.PI) * 75, 4.2 - i * 0.26, 0, TAU); ctx.fill();
      }
    }

    drawEntity(ctx, s, e, a, U) {
      const X = this.intro;
      if (X && X.M.entity && X.M.entity(this, ctx, s, X, e, a, U)) return; // (an entrance may pose it through a.cine, or draw it itself)
      if (e.body === 'necro' && s.necro && s.necro.phase === 5) { this.drawNecroEnd(ctx, s, e, a, U); return; }
      const flash = a.flash > 0;
      let P;
      const t = this.time;
      if (e.isPlayer) {
        const blink = e.invuln > 0 && !s.cine && Math.floor(t * 18) % 2 === 0;
        if (e.body === 'spirit') {
          P = { fill: G(1), detail: G(0), outline: null, lw: 2 * U, trail: G(0.6) };
          if (blink) P = { fill: G(0.45), detail: G(0), outline: G(1), lw: 1.5 * U, trail: G(0.3) };
        } else {
          P = flash ? { fill: G(1), detail: G(0), outline: G(1), lw: 2.4 * U } : { fill: G(0), detail: G(1), outline: G(blink ? 0.45 : 1), lw: 2.4 * U };
        }
      } else if (e.team === 'ally' || e.hand || PZ.AI.turned(s, e)) {
        // black: it isn't after you (a blow of its can still catch you). Your raised allies, a husk in its attack (Dead Hands), and any enemy turned on its
        // own: fooled, provoked, parried or lured. Asked every frame, so it is white again the moment it turns back.
        P = flash ? { fill: G(1), detail: G(0), outline: G(1), lw: 1.6 * U } : { fill: G(0), detail: G(0.9), outline: G(0.9), lw: 1.6 * U };
      } else if (e.body === 'shade') {
        P = flash ? { fill: G(1), detail: G(0), outline: G(1), lw: U } : { fill: G(0.3), detail: G(0), outline: G(0.85), lw: 1.2 * U, eye: G(1) };
      } else if (e.body === 'hollow') {
        P = { fill: G(0), detail: G(1), outline: G(1), lw: 2.2 * U, trail: G(0.35) };
        if (e.invuln > 0 && Math.floor(t * 18) % 2) P.outline = G(0.4);
      } else {
        if (e.body === 'phantom') P = flash ? { fill: G(1), detail: G(0), outline: G(1), lw: 2 * U } : { fill: this.hatchPattern(true), detail: G(0), outline: G(1), lw: 2 * U };
        else if (e.still && e.frozen) P = flash ? { fill: G(1), detail: G(0), outline: G(1), lw: 2 * U } : { fill: this.hatchPattern(false), detail: G(0), outline: G(1), lw: 2.4 * U }; // stone
        else P = flash ? { fill: G(0), detail: G(1), outline: G(1), lw: 2 * U } : { fill: G(1), detail: G(0), outline: null, lw: 2 * U };
        if (e.enraged && Math.floor(t * 10) % 2) P = { fill: G(0), detail: G(1), outline: G(1), lw: 2.4 * U };
        // the King's court, kneeling before the dais: dimmed until they rise
        if (e.kneel && !flash) P = { fill: G(0.42), detail: G(0), outline: G(0.8), lw: 1.4 * U };
      }
      // elite halo
      if (e.elite && !e.isPlayer) {
        ctx.save();
        ctx.strokeStyle = G(0.9); ctx.lineWidth = 1.4 * U;
        ctx.setLineDash([3 * U, 4 * U]); ctx.lineDashOffset = -t * 20 * U;
        ctx.beginPath(); ctx.arc(a.x, a.y, e.r * 1.6 + 4, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      if (e.elite === 'warded' && e.warded) {
        ctx.strokeStyle = G(1); ctx.lineWidth = 1.5 * U;
        ctx.beginPath();
        for (let i = 0; i <= 6; i++) { const an = i * TAU / 6 + t * 0.8; const R = e.r * 1.9 + 4; if (i === 0) ctx.moveTo(a.x + Math.cos(an) * R, a.y + Math.sin(an) * R); else ctx.lineTo(a.x + Math.cos(an) * R, a.y + Math.sin(an) * R); }
        ctx.stroke();
      }
      const sunk = e.pattern === 'burrow' ? this.burrowDepth(e) : 0;
      if (sunk > 0) this.drawSunk(ctx, a, e, P, U, sunk); else PZ.Rigs.draw(ctx, a, e, P, U);
      if (e.body === 'necro' && a.blaze > 0.05) this.drawBlaze(ctx, s, a, U);
      // a royal body (the court, or you in one of them) wears a little crown: only it can wound the King
      if (e.royal) PZ.Rigs.drawCrown(ctx, a.x, a.y - e.r - (e.isPlayer ? 32 : 14) + Math.sin(t * 3 + e.id) * 1.5, 15, G(1), G(0), 1.5 * U);
      if (e.asleep && !e.isPlayer) {
        ctx.fillStyle = G(0.6);
        for (let i = 0; i < 3; i++) { const ph = (t * 0.6 + i / 3) % 1; const sz = (2 + i) * U; ctx.fillRect(a.x + e.r * 0.6 + ph * 10, a.y - e.r - 6 - ph * 16, sz, sz); }
      }
    }

    // ------------------------------------------------------------------ boss entrances
    // The sim holds the floor still while s.intro runs (game.js introStep); everything seen is choreography by the
    // boss's module, src/render/intro-<id>.js, registered as PZ.Intros[id]. Its hooks, each optional but cam:
    //   cam(R, s, X) -> [x, y, zoom]       the shot (the last keyframe must be the fight's own framing)
    //   beats(R, s, X)                     one-shot fx and sounds: R.introAt(X, t) is true on the frame t is crossed
    //   under / over(R, ctx, s, X, U)      world-space drawing below the bodies / above the fx
    //   entity(R, ctx, s, X, e, a, U)      pose a body (a.cine) and return false, or draw or hide it and return true
    //   animDt(R, s, X, e, dtP) -> dt      a body's animation clock (default: real time)
    //   event(R, s, X, ev) -> true         hold back one of the floor's arrival events (replay it as a beat)
    //   dark(R, s, X)                      set R.darkT, R.darkAt (and R.darkR [inner, outer], R.darkK)
    //   bars(R, X) -> 0..1                 the letterbox (default: in at once, out over the last 0.6 s)
    //   end(R, s, X, skipped)              clean up (clear a.cine), snap anything still mid-move
    // X: { I (s.intro), M, id, T (its clock, smoothed between sim steps), last (T at the previous frame), st (the
    // module's own state), vig (0..1: the frozen-world vignette), titled }. R.introTitle(s, X) shows the boss's title.
    introSync(s, alpha) {
      const I = s && s.intro, M = I && PZ.Intros && PZ.Intros[I.id];
      if (!M) { if (this.intro) this.introEnd(s, false); return null; }
      let X = this.intro;
      if (!X || X.I !== I) X = this.intro = { I, M, id: I.id, T: I.t, last: I.t - 1e-6, st: {}, vig: 0, titled: false, started: false };
      X.T = Math.min(I.len, I.t + (alpha || 0) * PZ.BALANCE_BASE.step);
      return X;
    }
    introAt(X, t) { return X.last < t && X.T >= t; }
    // the fight's own framing (the camera's target in play, without the aim's lead): an entrance's last keyframe
    fightFrame(s) { const p = s.player, W = s.arena.W, H = s.arena.H; return [W / 2 + (p.x - W / 2) * 0.1, H / 2 + (p.y - H / 2) * 0.1, 1]; }
    introTitle(s, X) { if (X.titled) return; X.titled = true; if (this.onBanner) this.onBanner(s.bossName, s.bossSub); }
    introEnd(s, skipped) {
      const X = this.intro;
      this.intro = null;
      if (X && X.M.end) X.M.end(this, s, X, skipped);
      for (const a of this.anims.values()) a.cine = null;
    }

    // ------------------------------------------------------------------ the Necromancer's end
    // (take (b) of tools/necro-end-preview.html): he kneels, his lantern gutters out, your body falls away and your
    // soul flies into his dead lantern, which blazes up with your fire; a spark of it runs down into his hand, your
    // ink spreads down him from the hood, his eyes open, he stands and lifts the lantern high.
    necroFrame(s, T) {
      const N = s.necro, n = N.unit, C = NECRO_CAM;
      let i = 0;
      while (i < C.length - 2 && C[i + 1][0] <= T) i++;
      const A = C[i], B = C[i + 1], u = smooth(segT(T, A[0], B[0]));
      const mix = V.lerp(A[1], B[1], u), L = N.leftAt || [n.x, n.y];
      let z = V.lerp(A[3], B[3], u);
      if (mix > 0) {
        // pull back far enough to hold both him and the body you leave
        const d = Math.max(Math.abs(L[0] - n.x), Math.abs(L[1] - n.y) * s.arena.W / s.arena.H);
        z = V.lerp(z, Math.min(z, Math.max(1, (s.arena.W + 50) / (d + 260))), Math.min(1, mix * 2));
      }
      const f = this.necroF || (this.necroF = [0, 0, 1]);
      f[0] = n.x + (L[0] - n.x) * 0.5 * mix; f[1] = n.y + V.lerp(A[2], B[2], u) + (L[1] - n.y) * 0.5 * mix; f[2] = z;
      return f;
    }
    // where his lantern hangs in the hall, and his hand on the crook (the rig leaves them in its own frame)
    lantAt(a) { return this.rigAt(a, a.lant || [1.45 * a.r, -2.9 * a.r], this.lantP || (this.lantP = [0, 0])); }
    rigAt(a, q, out) {
      const pop = a.pop.y, sx = a.sx === undefined ? 1 : a.sx, b = a.bob || 0;
      out[0] = a.x + pop * sx * q[0]; out[1] = a.y + b + pop * (a.r - b + q[1]);
      return out;
    }
    // the beats that are only seen (the sim's own beats come as events: lastbreath, crumble, soulleave, possess)
    necroBeats(s, T) {
      const B = this.necroB || (this.necroB = { t: -1 });
      if (T < B.t) B.t = -1;
      const E = PZ.Necro.NECRO.end, at = (x) => B.t < x && T >= x, a = this.necroEndA, fx = this.fx, cam = this.camera;
      if (a) {
        if (at(E.out)) {
          // the flame goes out: a thread of smoke from the lantern
          const L = this.lantAt(a);
          for (let i = 0; i < 7; i++) fx.particle(L[0] + (Math.random() - 0.5) * 4, L[1] - 6, (Math.random() - 0.5) * 14, -30 - Math.random() * 20, 1.4 + i * 0.12, 2 + i * 0.4, 0.55, 0, true, 0.6);
        }
        if (at(E.wear + 0.45)) {
          // the spark reaches his hand
          const q = this.rigAt(a, a.grip || [0.9 * a.r, -1.8 * a.r], [0, 0]);
          fx.ring(q[0], q[1], 4, 70, 0.45, 2.5, 1);
        }
        if (at(E.raise)) {
          // he lifts it high: its light goes out over the hall
          const L = this.lantAt(a);
          fx.ring(L[0], L[1], 10, 230, 1.0, 6, 0.6); fx.ring(L[0], L[1], 6, 140, 0.6, 3, 1);
          fx.burst(L[0], L[1], 30, 360, 0.9, 2.5, 1, { drag: 2.5 });
          fx.wave(L[0], L[1], 1100, 10, 0.8);
          cam.addTrauma(0.3);
          A.boom(200, false, true);
        }
      }
      B.t = T;
    }
    drawNecroEnd(ctx, s, e, a, U) {
      const T = s.necro.endT, E = PZ.Necro.NECRO.end, wr = E.wear;
      const c = a.cine || (a.cine = {}), mine = !!e.isPlayer;
      c.mine = mine;
      c.flame = mine ? 1.2 + 1.2 * Math.exp(-(T - wr) * 3) : T < E.gutter ? 1 : T < E.out ? (E.out - T) / (E.out - E.gutter) * (0.55 + 0.45 * Math.sin(T * 41)) : 0;
      c.eyes = T < 1.6 ? 1 : T < 2.25 ? 0.5 : T < wr + 0.7 ? 0 : 1;
      c.bow = T < 0.35 ? -0.45 : T >= 2.3 && T < wr + 0.8 ? 0.24 : 0;
      c.spark = mine && T < wr + 0.5 ? segT(T, wr, wr + 0.45) : -1;
      c.still = T > 0.35 && T < E.raise + 0.4;
      this.necroEndA = a;
      const Pd = { fill: G(1 - 0.38 * (mine ? 1 : segT(T, 1.8, 2.8))), detail: G(0), outline: null, lw: 2 * U };
      const w = mine ? segT(T, wr + 0.45, wr + 1.5) : 0;
      if (w <= 0) { PZ.Rigs.draw(ctx, a, e, Pd, U); return; }
      const Pm = { fill: G(0), detail: G(1), outline: G(1), lw: 2.4 * U };
      if (w >= 1) { PZ.Rigs.draw(ctx, a, e, Pm, U); return; }
      // your ink spreads down him: his colours, yours above the wipe, and a white seam where it runs. Two passes
      // into small canvases at screen resolution, cropped with drawImage (no clip()); the seam is painted source-atop,
      // only where he is. The rig's springs step once per frame (a repeat draw has dt 0). In Firefox the canvases are on
      // the CPU from the start (all-new geometry every frame: on the GPU each would fail its own profile and move mid-wipe,
      // and a GPU source drawn into a CPU canvas is a readback), and grow with headroom, so a settling zoom doesn't
      // reallocate them frame after frame.
      const k = this.camera.k(), r = e.r, x0 = a.x - 3.5 * r, y0 = a.y - 5.2 * r;
      const W = Math.ceil(7 * r * k), H = Math.ceil(7 * r * k);
      const S = this.wipeCv || (this.wipeCv = [0, 1].map(() => { const cv = document.createElement('canvas'); cv.width = cv.height = 2; return { cv, x: cv.getContext('2d', { willReadFrequently: this.gecko }) }; })); // (Chrome keeps them on the GPU: an upload a frame saved)
      for (const o of S) if (o.cv.width < W || o.cv.height < H) { o.cv.width = Math.max(o.cv.width, Math.ceil(W * 1.25 / 32) * 32); o.cv.height = Math.max(o.cv.height, Math.ceil(H * 1.25 / 32) * 32); }
      this.wiping = true;
      const pass = (o, P) => {
        const X = o.x;
        X.setTransform(1, 0, 0, 1, 0, 0); X.clearRect(0, 0, W, H);
        X.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
        PZ.Rigs.draw(X, a, e, P, U);
      };
      pass(S[0], Pd); pass(S[1], Pm);
      const py = V.clamp(Math.round((a.y + r + V.lerp(-4.4 * r, 0.6 * r, w) - y0) * k), 0, H);
      const X = S[0].x;
      X.setTransform(1, 0, 0, 1, 0, 0);
      if (py > 0) X.drawImage(S[1].cv, 0, 0, W, py, 0, 0, W, py);
      const bh = Math.max(2, Math.round(0.12 * r * k)), b0 = V.clamp(py - bh, 0, H), b1 = V.clamp(py + bh, 0, H);
      if (b1 > b0) { X.globalCompositeOperation = 'source-atop'; X.fillStyle = G(1); X.fillRect(0, b0, W, b1 - b0); X.globalCompositeOperation = 'source-over'; }
      ctx.drawImage(S[0].cv, 0, 0, W, H, x0, y0, W / k, H / k);
    }
    // your soul, out of the body you leave: up, a breath of hovering, then along an arc into his lantern
    drawSoulFlight(ctx, s, dt, U) {
      const N = s.necro, T = N.endT, E = PZ.Necro.NECRO.end, t0 = E.leave + 0.05, t1 = E.leave + 0.9, t2 = E.wear;
      if (!N.left || N.worn || !N.leftAt || T < t0) { this.soulFly = null; return; }
      const L = N.leftAt, p1x = L[0] + 14, p1y = L[1] - 74;
      const g = this.necroEndA ? this.lantAt(this.necroEndA) : [N.unit.x, N.unit.y - 55];
      let x, y;
      if (T < t1) {
        const u = V.ease.outCubic(segT(T, t0, t1 - 0.25));
        x = V.lerp(L[0], p1x, u); y = V.lerp(L[1] - 4, p1y, u) + Math.sin(T * 5) * 3 * u;
      } else {
        const u = segT(T, t1, t2), q = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2, ee = V.lerp(q, u * u * u, 0.35);
        const cx = (p1x + g[0]) / 2, cy = Math.min(p1y, g[1]) - 110, v = 1 - ee;
        x = v * v * p1x + 2 * v * ee * cx + ee * ee * g[0];
        y = v * v * (p1y + Math.sin(t1 * 5) * 3) + 2 * v * ee * cy + ee * ee * g[1];
      }
      let F = this.soulFly;
      if (!F) {
        const d = PZ.BODIES.spirit;
        const e = { id: -1, body: 'spirit', def: d, r: d.r, speed: d.speed, x, y, px: x, py: y, vx: 0, vy: 0, facing: -Math.PI / 2, state: 'move', dist: 0, isPlayer: true, alive: true };
        F = this.soulFly = { e, a: PZ.Rigs.createAnim(e) };
      }
      const e = F.e;
      if (dt > 0) { e.vx = (x - e.x) / dt; e.vy = (y - e.y) / dt; if (e.vx || e.vy) e.facing = Math.atan2(e.vy, e.vx); }
      e.x = e.px = x; e.y = e.py = y;
      PZ.Rigs.updateAnim(F.a, e, x, y, dt);
      PZ.Rigs.draw(ctx, F.a, e, { fill: G(1), detail: G(0), outline: null, lw: 2 * U, trail: G(0.6) }, U);
    }

    drawProjectiles(ctx, s, alpha, U) {
      ctx.lineCap = 'round';
      for (const pr of s.projs) {
        if (!pr.alive) continue;
        const x = V.lerp(pr.px, pr.x, alpha), y = V.lerp(pr.py, pr.y, alpha);
        const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy) || 1;
        const ux = pr.vx / sp, uy = pr.vy / sp;
        if (pr.blade) {
          // a bone blade of his crown, spinning
          const an = this.time * 16 + pr.id, L = pr.r * 2.2, c = Math.cos(an), sn = Math.sin(an);
          ctx.fillStyle = G(1);
          ctx.beginPath();
          ctx.moveTo(x + c * L, y + sn * L); ctx.lineTo(x - sn * L * 0.3, y + c * L * 0.3); ctx.lineTo(x - c * L, y - sn * L); ctx.lineTo(x + sn * L * 0.3, y - c * L * 0.3); ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = G(0); ctx.lineWidth = 1.2 * U; ctx.stroke();
          continue;
        }
        if (pr.lance) {
          // his scepter lance: a long shaft and a barbed head (yours once parried: hollow)
          ctx.strokeStyle = G(pr.team === 'enemy' ? 1 : 0.7); ctx.lineWidth = pr.r * 0.55;
          ctx.beginPath(); ctx.moveTo(x - ux * 80, y - uy * 80); ctx.lineTo(x, y); ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x + ux * pr.r * 1.6, y + uy * pr.r * 1.6);
          ctx.lineTo(x - ux * pr.r * 0.6 - uy * pr.r * 0.9, y - uy * pr.r * 0.6 + ux * pr.r * 0.9);
          ctx.lineTo(x - ux * pr.r * 0.2, y - uy * pr.r * 0.2);
          ctx.lineTo(x - ux * pr.r * 0.6 + uy * pr.r * 0.9, y - uy * pr.r * 0.6 - ux * pr.r * 0.9);
          ctx.closePath();
          ctx.fillStyle = pr.team === 'enemy' ? G(1) : '#000'; ctx.fill();
          ctx.strokeStyle = G(1); ctx.lineWidth = 2 * U; ctx.stroke();
          continue;
        }
        if (pr.hook) {
          // the Gravedigger's grapnel, its heavy chain back to the thrower's fist (yours: dimmer)
          const col = G(pr.team !== 'player' ? 1 : 0.75), o = PZ.Game.entityById(s, pr.ownerId, true), R = 15;
          if (o) {
            const ox = V.lerp(o.px, o.x, alpha), oy = V.lerp(o.py, o.y, alpha), h = PZ.Rigs.diggerHand(o, o.r), c = Math.cos(o.facing), sn = Math.sin(o.facing);
            PZ.Rigs.heavyChain(ctx, ox + c * h.x - sn * h.y, oy + sn * h.x + c * h.y, x - ux * 0.25 * R, y - uy * 0.25 * R, R, col);
          }
          ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(uy, ux)); PZ.Rigs.grapnel(ctx, 0, 0, R, col); ctx.restore();
          ctx.lineCap = 'round';
          continue;
        }
        if (pr.snatch) {
          // his own soul, hunting your host: a pale flame with his two little eyes, on a thread from the lantern as it leaves
          const S = PZ.Necro.NECRO.snatch, age = S.life - pr.life, na = s.necro && this.anims.get(s.necro.unit.id);
          if (na && age < 0.5) {
            const L = this.lantAt(na);
            if (Math.abs(L[0] - x) + Math.abs(L[1] - y) > 4) { ctx.strokeStyle = G(0.6 * (1 - age / 0.5)); ctx.lineWidth = 1.2 * U; ctx.beginPath(); ctx.moveTo(L[0], L[1]); ctx.lineTo(x, y); ctx.stroke(); }
          }
          ctx.save(); ctx.translate(x, y); ctx.scale(1.25, 1.25);
          PZ.Rigs.flamePath(ctx, 10, null, pr.vx, pr.vy, this.time); ctx.fillStyle = G(0.85); ctx.fill();
          ctx.strokeStyle = G(1); ctx.lineWidth = 1.2 * U; ctx.stroke();
          ctx.fillStyle = G(0); ctx.beginPath(); ctx.arc(3.2, -1, 1.7, 0, TAU); ctx.moveTo(-0.1, -0.6); ctx.arc(-1.8, -0.6, 1.7, 0, TAU); ctx.fill();
          ctx.restore();
          continue;
        }
        if (pr.soul || pr.parryDmg) { // (parryDmg: his snatching soul, sent home)
          // the Necromancer's soul-fire: a flame streaming back along its flight, a dark eye in it (it flies on
          // living time: it does not wait for you). Parried, it is yours: hollow.
          const L = pr.r * 3.2, f = 1 + 0.15 * Math.sin(this.time * 30 + pr.id), mine = pr.team !== 'enemy';
          ctx.beginPath();
          ctx.moveTo(x - ux * L * f, y - uy * L * f);
          ctx.quadraticCurveTo(x - ux * pr.r * 0.4 - uy * pr.r * 1.5, y - uy * pr.r * 0.4 + ux * pr.r * 1.5, x + ux * pr.r, y + uy * pr.r);
          ctx.quadraticCurveTo(x - ux * pr.r * 0.4 + uy * pr.r * 1.5, y - uy * pr.r * 0.4 - ux * pr.r * 1.5, x - ux * L * f, y - uy * L * f);
          ctx.fillStyle = mine ? '#000' : G(1); ctx.fill();
          if (mine) { ctx.strokeStyle = G(1); ctx.lineWidth = 2 * U; ctx.stroke(); }
          ctx.fillStyle = mine ? G(1) : G(0); ctx.beginPath(); ctx.arc(x, y, pr.r * 0.35, 0, TAU); ctx.fill();
          continue;
        }
        const tx = x - ux * 26, ty = y - uy * 26;
        ctx.strokeStyle = G(0.55); ctx.lineWidth = pr.r * 1.2;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
        if (pr.team !== 'player') { // solid: it can hit you (an ally's can too); hollow: yours
          ctx.fillStyle = G(1); ctx.beginPath(); ctx.arc(x, y, pr.r, 0, TAU); ctx.fill();
        } else {
          ctx.fillStyle = '#000'; ctx.strokeStyle = G(1); ctx.lineWidth = 2 * U;
          ctx.beginPath(); ctx.arc(x, y, pr.r, 0, TAU); ctx.fill(); ctx.stroke();
        }
      }
      // your grapnel, fast in a wall: the chain taut from your fist while it hauls you in
      const o = s.player, T = o && o.alive && o.tether;
      if (T) {
        const R = 15, ox = V.lerp(o.px, o.x, alpha), oy = V.lerp(o.py, o.y, alpha), h = PZ.Rigs.diggerHand(o, o.r), c = Math.cos(o.facing), sn = Math.sin(o.facing);
        PZ.Rigs.heavyChain(ctx, ox + c * h.x - sn * h.y, oy + sn * h.x + c * h.y, T.x, T.y, R, G(0.75));
        ctx.save(); ctx.translate(T.x, T.y); ctx.rotate(T.ang); PZ.Rigs.grapnel(ctx, 0, 0, R, G(0.75)); ctx.restore();
        ctx.lineCap = 'round';
      }
    }

    drawOverlays(ctx, s, alpha, U) {
      const t = this.time;
      for (const e of s.entities) {
        if (!e.alive || e.hidden || e.under) continue;
        const x = V.lerp(e.px, e.x, alpha), y = V.lerp(e.py, e.y, alpha);
        if (e.isPlayer) {
          if (e.body !== 'spirit') {
            // rot ring
            const interval = s.bal.rotInterval / (s.bal.rotMul * s.mods.rotMul);
            const pr = e.rotPause > 0 ? 0 : V.clamp(e.rot / interval, 0, 1);
            // (an empty ring is not drawn at all: Firefox's GPU canvas falls back to a slow path, for every frame it is
            // in, when it strokes a zero-length arc, a zero-size ellipse, or a zero-length round-capped line)
            if (TAU * pr * (e.r + 9) > 1.5) { // at least a pixel and a half of arc
              ctx.strokeStyle = G(0.6 + (this.rotPulse || 0) * 0.4); ctx.lineWidth = 1.5 * U;
              ctx.beginPath(); ctx.arc(x, y, e.r + 9, -Math.PI / 2, -Math.PI / 2 + TAU * pr); ctx.stroke();
            }
            this.pips(ctx, x, y - e.r - 16, e.hp, e.maxHp, U, 1);
            if (e.parryT > 0) {
              const k = V.clamp(e.parryT / (e.parryMax || s.bal.parryWindow), 0, 1);
              ctx.strokeStyle = G(1); ctx.lineWidth = 3 * U;
              ctx.beginPath(); ctx.arc(x, y, e.r + 6 + 10 * k, 0, TAU); ctx.stroke();
            } else if (e.parryRec > 0) {
              ctx.strokeStyle = G(0.7); ctx.lineWidth = 1.5 * U; ctx.setLineDash([3 * U, 4 * U]);
              ctx.beginPath(); ctx.arc(x, y, e.r + 8, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
            }
          } else if (e.parryT > 0) {
            // parry live: a hard ring that tightens as the window closes
            const k = V.clamp(e.parryT / (e.parryMax || s.bal.parryWindow), 0, 1);
            ctx.strokeStyle = G(1); ctx.lineWidth = 3 * U;
            ctx.beginPath(); ctx.arc(x, y, e.r + 6 + 10 * k, 0, TAU); ctx.stroke();
          } else if (e.parryRec > 0) {
            // whiffed: a broken ring while you are exposed
            ctx.strokeStyle = G(0.7); ctx.lineWidth = 1.5 * U;
            ctx.setLineDash([3 * U, 4 * U]);
            ctx.beginPath(); ctx.arc(x, y, e.r + 8, 0, TAU); ctx.stroke();
            ctx.setLineDash([]);
          } else if (e.invuln > 0 && TAU * (e.invuln / (e.invulnMax || 1)) * (e.r + 12) > 1.5) { // (no sliver of an arc: see the rot ring)
            ctx.strokeStyle = G(1); ctx.lineWidth = 1.5 * U;
            ctx.beginPath(); ctx.arc(x, y, e.r + 12, -Math.PI / 2, -Math.PI / 2 + TAU * V.clamp(e.invuln / (e.invulnMax || 1), 0, 1)); ctx.stroke();
          }
          continue;
        }

        if (e.team !== 'enemy' || e.body === 'shade' || e.body === 'hollow') continue;
        if (e.keyholder) {
          const cy = y - e.r * 1.6 - 14 + Math.sin(t * 3) * 2;
          ctx.fillStyle = G(1);
          ctx.beginPath();
          ctx.moveTo(x - 9, cy + 5); ctx.lineTo(x - 9, cy - 4); ctx.lineTo(x - 4.5, cy + 0.5); ctx.lineTo(x, cy - 7); ctx.lineTo(x + 4.5, cy + 0.5); ctx.lineTo(x + 9, cy - 4); ctx.lineTo(x + 9, cy + 5);
          ctx.closePath(); ctx.fill();
        }
        if (!e.def.boss && (e.hp < e.maxHp || e.maxHp >= 3 || e.keyholder)) this.pips(ctx, x, y + e.r + 12, e.hp, e.maxHp, U, 0.9);
        // Revenant: a slow ring of dots and the name it wore
        if (e.revenant) {
          ctx.fillStyle = G(1);
          const R0 = e.r + 10;
          for (let i = 0; i < 12; i++) {
            const a = t * 0.8 + (i / 12) * TAU;
            ctx.beginPath(); ctx.arc(x + Math.cos(a) * R0, y + Math.sin(a) * R0, 1.6 * U, 0, TAU); ctx.fill();
          }
          this.fx.label(ctx, e.revenant.toUpperCase(), 10, x, y - e.r - (e.keyholder ? 40 : 24), 1, U, 700);
        }
        // Masquerade: the ones fooled by your borrowed body wear a small lidded eye, closed
        { const pl = s.player;
          const w = 5 * U * Math.min(1, pl.maskT * 3); // (it closes as the disguise ends; not drawn once it would be a speck)
          if (w > 1.5 && e.alive && e.team === 'enemy' && e.body === pl.body && !e.def.boss) {
            const ey = y - e.r - 9 * U;
            ctx.strokeStyle = G(0.85); ctx.lineWidth = 1.5 * U;
            ctx.beginPath(); ctx.moveTo(x - w, ey); ctx.quadraticCurveTo(x, ey + w * 0.8, x + w, ey); ctx.stroke();
          } }
        // Phantom Pain mark: a slowly turning reticle
        if (e.painMark) {
          ctx.save(); ctx.translate(x, y); ctx.rotate(t * 1.5);
          ctx.strokeStyle = G(1); ctx.lineWidth = 1.5 * U;
          const R0 = e.r + 7, R1 = e.r + 13;
          ctx.beginPath();
          for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; ctx.moveTo(Math.cos(a) * R0, Math.sin(a) * R0); ctx.lineTo(Math.cos(a) * R1, Math.sin(a) * R1); }
          ctx.stroke();
          ctx.restore();
        }
        // the Still's reach: shown when you are near it, filling as it closes its hands
        if (e.still && e.alive) {
          const p = s.player, d = V.dist(p.x, p.y, e.x, e.y);
          const R0 = e.r + PZ.Bosses.GRAB.reach + p.r;
          if (d < R0 + 160) {
            ctx.strokeStyle = G(e.frozen ? 0.45 : 1); ctx.lineWidth = 1.5 * U; ctx.setLineDash([4 * U, 5 * U]);
            ctx.beginPath(); ctx.arc(x, y, R0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
          }
          // moving while you look away: a notch on your ring, pointing at it, flickering faster as it nears
          if (e.unseen && !e.frozen && !(e.wakeIn > 0) && p.alive) {
            const ppx = V.lerp(p.px, p.x, alpha), ppy = V.lerp(p.py, p.y, alpha), an = Math.atan2(y - ppy, x - ppx);
            const near = V.clamp(1 - (d - R0) / 400, 0, 1);
            if (Math.floor(t * (6 + 14 * near)) % 2 || near > 0.85) {
              const c = Math.cos(an), sn = Math.sin(an), R1 = p.r + 16, R2 = R1 + 9 + 4 * near;
              ctx.fillStyle = G(1); ctx.beginPath();
              ctx.moveTo(ppx + c * R2, ppy + sn * R2);
              ctx.lineTo(ppx + c * R1 - sn * 6, ppy + sn * R1 + c * 6);
              ctx.lineTo(ppx + c * R1 + sn * 6, ppy + sn * R1 - c * 6);
              ctx.closePath(); ctx.fill();
            }
          }
          if (e.grabT > 0) {
            ctx.fillStyle = this.hatchPattern(true);
            ctx.beginPath(); ctx.arc(x, y, R0 * Math.min(1, e.grabT / PZ.Bosses.GRAB.windup), 0, TAU); ctx.fill();
          }
          // where it will be: a flickering outline that firms up as the blink completes
          if (e.blink) {
            const k = Math.min(1, e.blink.t / PZ.Bosses.BLINK.tell);
            if (Math.floor(t * (10 + 20 * k)) % 2 || k > 0.7) {
              ctx.strokeStyle = G(0.5 + 0.5 * k); ctx.lineWidth = (1.5 + 2 * k) * U; ctx.setLineDash([3 * U, 3 * U]);
              ctx.beginPath(); ctx.arc(e.blink.x, e.blink.y, e.r, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
            }
          }
        }
        // the twins about to exchange places: a line pulsing between them
        if (e.body === 'waking' && s.exTell && s.bossUnits && s.bossUnits[1] && s.bossUnits[1].alive) {
          const o = s.bossUnits[1], ox = V.lerp(o.px, o.x, alpha), oy = V.lerp(o.py, o.y, alpha);
          ctx.strokeStyle = G(Math.floor(t * 14) % 2 ? 1 : 0.4); ctx.lineWidth = 2 * U; ctx.setLineDash([6 * U, 6 * U]);
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ox, oy); ctx.stroke(); ctx.setLineDash([]);
        }
        // anger, from a boss's phase turn onward: a jagged outline that trembles, and wisps of steam
        if (e.angry && e.def.boss) {
          ctx.strokeStyle = G(0.9); ctx.lineWidth = 2 * U;
          ctx.beginPath();
          const n = 22;
          for (let i = 0; i <= n; i++) {
            const a = (i / n) * TAU, jag = i % 2 ? 8 : 16;
            const rr = e.r + 6 + jag + Math.sin(t * 31 + i * 2.7) * 3;
            const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
            if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
          }
          ctx.stroke();
          this.steamT = (this.steamT || 0) - (s.hitStop > 0 ? 0 : this.dtReal || 0) / Math.max(1, s.bossUnits ? s.bossUnits.length : 1); // real time, shared by the angry
          if (this.steamT <= 0) { this.steamT = 0.12; this.fx.burst(x + (Math.random() - 0.5) * e.r, y - e.r * 0.8, 2, 40, 0.8, 2, 0.6, { grav: -90 }); }
        }
        // a broken guard: a flickering ring while it takes double damage
        if (e.vulnT > 0 && Math.floor(t * 12) % 2) {
          ctx.strokeStyle = G(1); ctx.lineWidth = 4 * U;
          ctx.beginPath(); ctx.arc(x, y, e.r + 12, 0, TAU); ctx.stroke();
        }
        // poise left on a boss that has it: small pips under its feet
        if (e.poise !== undefined && e.alive) {
          const n = e.poiseMax || 3;
          for (let i = 0; i < n; i++) {
            ctx.fillStyle = G(i < e.poise ? 1 : 0.3);
            ctx.beginPath(); ctx.arc(x + (i - (n - 1) / 2) * 14, y + e.r + 18, 4 * U, 0, TAU); ctx.fill();
          }
        }
        // Reeling from a parry: three ticks circling the head
        if (e.stunT > 0) {
          const k = Math.max(1, e.r / 30); // wider over a big head (a reeling boss)
          const hy = y - e.r - 12 * k;
          ctx.fillStyle = G(1);
          for (let i = 0; i < 3; i++) {
            const a = t * 6 + (i / 3) * TAU;
            ctx.beginPath(); ctx.arc(x + Math.cos(a) * 9 * k, hy + Math.sin(a) * 3 * k, 1.8 * U * Math.sqrt(k), 0, TAU); ctx.fill();
          }
        }
        // Provoke: a jagged spark over the head while it hunts its own
        if (e.provokeT > 0) {
          const hy = y - e.r - 16 - (e.keyholder ? 14 : 0);
          ctx.strokeStyle = G(1); ctx.lineWidth = 2 * U;
          ctx.beginPath(); ctx.moveTo(x - 4, hy - 7); ctx.lineTo(x + 2, hy - 1); ctx.lineTo(x - 2, hy + 1); ctx.lineTo(x + 4, hy + 7); ctx.stroke();
        }
      }
      if (this.rotPulse) this.rotPulse = Math.max(0, this.rotPulse - 0.05);
      // flash text near the player
      if (this.flashText) {
        const p = s.player, F = this.flashText;
        const a = V.clamp(F.t * 2, 0, 1);
        this.fx.label(ctx, F.sp || (F.sp = spaced(F.text)), 13, p.x, p.y - 48 - (1 - a) * 10, a, U, 700);
      }
    }

    updateMotes(dtReal) {
      // essence motes home toward the HUD counter (screen-space target)
      const cam = this.camera;
      const tx = cam.toWorldX(this.essenceTarget.x * this.dpr), ty = cam.toWorldY(this.essenceTarget.y * this.dpr);
      for (const p of this.fx.parts) {
        if (!p.on || p.kind !== 3) continue;
        const age = p.max - p.life;
        if (age < 0.25) continue;
        const dx = tx - p.x, dy = ty - p.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        const sp = 900 + age * 1400;
        p.vx += (dx / (d || 1) * sp - p.vx) * Math.min(1, dtReal * 10);
        p.vy += (dy / (d || 1) * sp - p.vy) * Math.min(1, dtReal * 10);
        if (d < 30) { p.on = false; if (this.onEssence) this.onEssence(); }
      }
    }
  }

  const FONT = '"Cascadia Mono", "JetBrains Mono", Consolas, "SF Mono", Menlo, monospace';
  function spaced(t) { return t.split('').join(' '); }
  function byY(a, b) { return a.y - b.y; }
  const segT = (t, a, b) => V.clamp((t - a) / (b - a), 0, 1);
  const smooth = (u) => u * u * (3 - 2 * u);
  // the Necromancer's end, framed: [time, toward your soul's flight (0 him .. 1 halfway to your body), height over
  // him, zoom]. Timed on N.endT against NECRO.end (gutter 1.3, out 2.2, leave 2.7, wear 4.2, stand 5.3, raise 6.5).
  const NECRO_CAM = [[0, 0, -20, 1.0], [0.5, 0, -40, 1.3], [1.4, 0, -55, 1.6], [2.5, 0, -45, 1.42], [2.85, 1, -30, 1.05],
    [3.6, 0.6, -50, 1.2], [4.2, 0, -60, 1.65], [5.0, 0, -45, 1.5], [6.4, 0, -55, 1.45], [8.0, 0, -45, 1.25]];
  // the grave hands' fingers: where each stands in its ring (x, y: fractions of the radius), and its height
  const FINGERS = [[-0.55, 0.1], [-0.22, -0.25], [0.12, -0.3], [0.45, -0.1], [0.62, 0.3], [-0.3, 0.45]].flatMap(([x, y]) => [x, y, 20 + 8 * Math.abs(Math.sin(x * 9))]);
  const THROWN = { fill: null, detail: null, outline: null, lw: 1 }; // a flying Bomb's paint (one object, reused: drawThrown)
  const PAL_MARK = { y: 0 }; // where the Necromancer's procession sits in the depth sort

  // Monotone chain convex hull over n points; writes indices into out; returns count
  const ORDER = new Int32Array(64);
  function convexHull(X, Y, n, out) {
    for (let i = 0; i < n; i++) ORDER[i] = i;
    // insertion sort by x then y (n <= 24)
    for (let i = 1; i < n; i++) {
      const v = ORDER[i];
      let j = i - 1;
      while (j >= 0 && (X[ORDER[j]] > X[v] || (X[ORDER[j]] === X[v] && Y[ORDER[j]] > Y[v]))) { ORDER[j + 1] = ORDER[j]; j--; }
      ORDER[j + 1] = v;
    }
    const cross = (o, a, b) => (X[a] - X[o]) * (Y[b] - Y[o]) - (Y[a] - Y[o]) * (X[b] - X[o]);
    let k = 0;
    for (let i = 0; i < n; i++) {
      while (k >= 2 && cross(out[k - 2], out[k - 1], ORDER[i]) <= 0) k--;
      out[k++] = ORDER[i];
    }
    for (let i = n - 2, t = k + 1; i >= 0; i--) {
      while (k >= t && cross(out[k - 2], out[k - 1], ORDER[i]) <= 0) k--;
      out[k++] = ORDER[i];
    }
    return k - 1;
  }

  PZ.Renderer = Renderer;
  PZ.PALETTES = PALETTES;
  PZ.FONT = FONT;
})();
