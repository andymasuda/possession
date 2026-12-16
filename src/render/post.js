// 1-bit post process: grayscale scene canvas -> exactly two palette colors.
// World-anchored ordered dithering, inversion circles, shockwaves, freeze vignette, dissolve wipe.
(function () {
  const PZ = (globalThis.PZ = globalThis.PZ || {});

  const VS = `#version 300 es
  in vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const FS = `#version 300 es
  precision highp float;
  uniform sampler2D uScene;
  uniform vec2 uRes;
  uniform vec3 uFg;
  uniform vec3 uBg;
  uniform vec2 uDitherOff;
  uniform float uCell;
  uniform vec4 uInv[8];
  uniform int uNumInv;
  uniform vec4 uWaves[6];
  uniform int uNumWaves;
  uniform float uVignette;
  uniform float uWipe;
  uniform float uDim;
  uniform float uTime;
  uniform float uGrain;
  uniform vec4 uDark; // the light closing in: centre (px), inner radius, outer radius
  uniform float uDarkK; // its strength
  uniform vec4 uSpirit; // the dark closing in on your spirit: centre (px), inner radius, outer radius
  uniform float uSpiritK; // its strength (above 1 it is black sooner)
  out vec4 outColor;

  float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

  void main() {
    vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
    vec2 sp = p;
    // shockwave refraction
    for (int i = 0; i < 6; i++) {
      if (i >= uNumWaves) break;
      vec4 w = uWaves[i];
      vec2 d = p - w.xy;
      float dist = length(d);
      float k = dist - w.z;
      float band = 34.0;
      if (abs(k) < band && dist > 0.001) {
        float s = sin(k / band * 3.14159265);
        sp -= d / dist * s * w.w * (1.0 - abs(k) / band);
      }
    }
    float L = texture(uScene, sp / uRes).r, L0 = L; // (L0: how bright it was drawn, before any darkness)

    // freeze vignette: darkness creeps in from the edges as time stops
    vec2 q = p / uRes - 0.5;
    q.x *= uRes.x / uRes.y;
    float vd = smoothstep(0.42, 0.95, length(q));
    L = mix(L, L * (1.0 - vd * 0.85) , uVignette);
    L -= uVignette * vd * 0.12;
    // two lights can close in on you, and the darker one wins. The spirit's spares what is bright (bodies, bolts, husks).
    float lit = 1.0;
    if (uDarkK > 0.0) lit = 1.0 - uDarkK * clamp((length(p - uDark.xy) - uDark.z) / max(1.0, uDark.w - uDark.z), 0.0, 1.0);
    if (uSpiritK > 0.0) lit = min(lit, 1.0 - 0.95 * min(1.0, uSpiritK * smoothstep(uSpirit.z, uSpirit.w, length(p - uSpirit.xy))) * (1.0 - 0.85 * smoothstep(0.5, 0.8, L0)));
    L *= lit;

    // inversion circles (hard edge, striking)
    for (int i = 0; i < 8; i++) {
      if (i >= uNumInv) break;
      vec4 c = uInv[i];
      float d = length(p - c.xy);
      if (d < c.z) L = mix(L, 1.0 - L, c.w);
      else if (d < c.z + 3.0 && c.w > 0.5) L = 1.0;
    }

    L *= 1.0 - uDim;
    vec2 dp = floor((p + uDitherOff) / uCell);
    float th = bayer8(dp) + 0.5 / 64.0;
    float bit = step(th, clamp(L, 0.0, 1.0));
    if (uWipe > 0.0) bit = th < uWipe ? 0.0 : bit;
    outColor = vec4(mix(uBg, uFg, bit), 1.0);
  }`;

  class Post {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = null;
      this.ok = false;
      try { this.init(); } catch (err) { console.warn('WebGL2 unavailable, using fallback', err); this.ok = false; }
      this.inv = new Float32Array(32);
      this.waves = new Float32Array(24);
    }
    init() {
      const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
      if (!gl) throw new Error('no webgl2');
      this.gl = gl;
      const sh = (type, src) => {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      this.prog = prog;
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const loc = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      this.vao = vao;
      this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const U = (n) => gl.getUniformLocation(prog, n);
      this.u = {
        scene: U('uScene'), res: U('uRes'), fg: U('uFg'), bg: U('uBg'), off: U('uDitherOff'), cell: U('uCell'),
        inv: U('uInv'), nInv: U('uNumInv'), waves: U('uWaves'), nWaves: U('uNumWaves'), vig: U('uVignette'),
        wipe: U('uWipe'), dim: U('uDim'), time: U('uTime'), grain: U('uGrain'), dark: U('uDark'), darkK: U('uDarkK'),
        spirit: U('uSpirit'), spiritK: U('uSpiritK'),
      };
      this.texW = 0; this.texH = 0;
      this.ok = true;
    }
    // (Re)allocate the scene texture once per resize; each frame then only uploads into it.
    size(w, h) {
      if (!this.ok || (w === this.texW && h === this.texH)) return;
      const gl = this.gl;
      if (this.texW) { gl.deleteTexture(this.tex); this.tex = gl.createTexture(); }
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, Math.max(1, w), Math.max(1, h)); // immutable storage (a new texture each resize)
      this.texW = w; this.texH = h;
    }
    // opts: { fg:[r,g,b], bg:[r,g,b], offX, offY, cell, inv: [[x,y,r,s]...], waves: [[x,y,r,amp]...], vignette, wipe, time }
    render(sceneCanvas, opts) {
      const gl = this.gl;
      const w = this.canvas.width, h = this.canvas.height;
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.prog);
      gl.bindVertexArray(this.vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      if (sceneCanvas.width !== this.texW || sceneCanvas.height !== this.texH) { this.size(sceneCanvas.width, sceneCanvas.height); gl.bindTexture(gl.TEXTURE_2D, this.tex); }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, sceneCanvas);
      gl.uniform1i(this.u.scene, 0);
      gl.uniform2f(this.u.res, w, h);
      gl.uniform3f(this.u.fg, opts.fg[0], opts.fg[1], opts.fg[2]);
      gl.uniform3f(this.u.bg, opts.bg[0], opts.bg[1], opts.bg[2]);
      gl.uniform2f(this.u.off, opts.offX, opts.offY);
      gl.uniform1f(this.u.cell, opts.cell);
      const ni = Math.min(8, opts.nInv);
      if (ni > 0) gl.uniform4fv(this.u.inv, this.inv);
      gl.uniform1i(this.u.nInv, ni);
      const nw = Math.min(6, opts.nWaves);
      if (nw > 0) gl.uniform4fv(this.u.waves, this.waves);
      gl.uniform1i(this.u.nWaves, nw);
      gl.uniform1f(this.u.vig, opts.vignette);
      gl.uniform1f(this.u.wipe, opts.wipe);
      gl.uniform1f(this.u.dim, opts.dim || 0);
      gl.uniform1f(this.u.time, opts.time);
      const dk = opts.dark;
      gl.uniform1f(this.u.darkK, dk ? dk[4] : 0);
      if (dk) gl.uniform4f(this.u.dark, dk[0], dk[1], dk[2], dk[3]);
      const sp = opts.spirit;
      gl.uniform1f(this.u.spiritK, sp ? sp[4] : 0);
      if (sp) gl.uniform4f(this.u.spirit, sp[0], sp[1], sp[2], sp[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  PZ.Post = Post;
})();
