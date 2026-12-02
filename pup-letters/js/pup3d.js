// Real 3D pups: turns a background-free cut-out picture into a puffy 3D shape (like a plush toy),
// lit and rendered with WebGL. One shared WebGL context draws every 3D pup on the page.
const Pup3D = (() => {
  const G = 128;                 // mesh grid resolution
  const SIZE = 256;              // render size of each pup
  let gl = null, glCanvas = null, prog = null, ok = null;
  const meshes = {};             // key -> {vbo, ibo, count, tex} | 'loading'
  const anim = new WeakMap();    // canvas -> {spinStart, tiltStart}

  function init() {
    if (ok !== null) return ok;
    try {
      glCanvas = document.createElement('canvas'); glCanvas.width = glCanvas.height = SIZE;
      gl = glCanvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: true });
      if (!gl) return (ok = false);
      const vs = `attribute vec3 p; attribute vec3 n; attribute vec2 uv; attribute float back;
        uniform mat4 mvp; uniform mat4 model; varying vec2 vuv; varying vec3 vn; varying float vback;
        void main(){ vuv = uv; vback = back; vn = (model * vec4(n, 0.0)).xyz; gl_Position = mvp * vec4(p, 1.0); }`;
      const fs = `precision mediump float; uniform sampler2D tex; varying vec2 vuv; varying vec3 vn; varying float vback;
        void main(){ vec4 c = texture2D(tex, vuv); if (c.a < 0.35) discard;
          vec3 N = normalize(vn); vec3 L = normalize(vec3(-0.45, 0.6, 0.85));
          float diff = max(dot(N, L), 0.0); float fill = max(dot(N, normalize(vec3(0.6, -0.2, 0.5))), 0.0);
          vec3 H = normalize(L + vec3(0.0, 0.0, 1.0)); float spec = pow(max(dot(N, H), 0.0), 40.0) * 0.22;
          float rim = pow(1.0 - abs(N.z), 3.0) * 0.12;
          vec3 base = c.rgb / max(c.a, 0.001);
          vec3 col = base * (0.38 + 0.62 * diff + 0.18 * fill) + spec + rim;
          gl_FragColor = vec4(col, 1.0); }`;
      const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
      gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
      requestAnimationFrame(loop);
      return (ok = true);
    } catch (e) { console.warn('3D not available', e); return (ok = false); }
  }

  // ---- build the puffy mesh from the picture's silhouette ----
  function build(key, src) {
    meshes[key] = 'loading';
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = G;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0, G, G);
      const a = g.getImageData(0, 0, G, G).data;
      const inside = new Uint8Array(G * G);
      for (let i = 0; i < G * G; i++) inside[i] = a[i * 4 + 3] > 100 ? 1 : 0;
      // distance to the outline (two-pass chamfer)
      const d = new Float32Array(G * G);
      for (let i = 0; i < G * G; i++) d[i] = inside[i] ? 1e9 : 0;
      const at = (x, y) => (x < 0 || y < 0 || x >= G || y >= G) ? 0 : d[y * G + x];
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const i = y * G + x; if (!inside[i]) continue;
        d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414); }
      for (let y = G - 1; y >= 0; y--) for (let x = G - 1; x >= 0; x--) { const i = y * G + x; if (!inside[i]) continue;
        d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414); }
      let D = 1; for (let i = 0; i < G * G; i++) if (inside[i] && d[i] > D) D = d[i];
      // round "pillow" profile: zero at the outline, thickest in the middle
      let h = new Float32Array(G * G);
      for (let i = 0; i < G * G; i++) if (inside[i]) { const t = Math.max(0, d[i] - 1); h[i] = Math.sqrt(Math.max(0, 2 * D * t - t * t)); }
      for (let pass = 0; pass < 3; pass++) { // smooth inside the shape, keep the outline at zero
        const o = new Float32Array(h);
        for (let y = 1; y < G - 1; y++) for (let x = 1; x < G - 1; x++) { const i = y * G + x; if (!inside[i] || d[i] <= 1.01) continue;
          let s = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * G + dx; if (inside[j]) { s += h[j]; n++; } }
          o[i] = s / n; }
        h = o;
      }
      const step = 2 / (G - 1), zScale = step * 0.6;
      const verts = [], idx = [], map = new Int32Array(G * G).fill(-1);
      const z = (x, y) => (x < 0 || y < 0 || x >= G || y >= G) ? 0 : h[y * G + x] * zScale;
      for (const back of [0, 1]) {
        map.fill(-1);
        for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
          const i = y * G + x; if (!inside[i]) continue;
          const zz = z(x, y) * (back ? -1 : 1);
          const hx = (z(x + 1, y) - z(x - 1, y)) / (2 * step), hy = (z(x, y - 1) - z(x, y + 1)) / (2 * step);
          let nx = -hx, ny = -hy, nz = 1; if (back) { nz = -1; }
          const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L;
          map[i] = verts.length / 9;
          verts.push(x * step - 1, 1 - y * step, zz, nx, ny, nz, x / (G - 1), y / (G - 1), back);
        }
        for (let y = 0; y < G - 1; y++) for (let x = 0; x < G - 1; x++) {
          const a0 = map[y * G + x], b0 = map[y * G + x + 1], c0 = map[(y + 1) * G + x], d0 = map[(y + 1) * G + x + 1];
          if (a0 < 0 || b0 < 0 || c0 < 0 || d0 < 0) continue;
          if (back) idx.push(a0, b0, c0, b0, d0, c0); else idx.push(a0, c0, b0, b0, c0, d0);
        }
      }
      if (!idx.length) { delete meshes[key]; return; }
      const vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
      const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      meshes[key] = { vbo, ibo, count: idx.length, tex };
    };
    im.onerror = () => delete meshes[key];
    im.src = src;
  }

  // ---- tiny matrix helpers (column-major) ----
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  const persp = (f, asp, n, fa) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0]); };
  const rotY = a => new Float32Array([Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]);
  const rotX = a => new Float32Array([1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]);
  const rotZ = a => new Float32Array([Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const trans = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const P = persp(0.62, 1, 0.1, 20);

  function draw(m, ay, ax, az) {
    const model = mul(rotZ(az), mul(rotX(ax), rotY(ay)));
    const mvp = mul(P, mul(trans(0, 0, -3.7), model));
    gl.viewport(0, 0, SIZE, SIZE); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ibo);
    const att = (name, size, off) => { const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 36, off); };
    att('p', 3, 0); att('n', 3, 12); att('uv', 2, 24); att('back', 1, 32);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'mvp'), false, mvp);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'model'), false, model);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, m.tex); gl.uniform1i(gl.getUniformLocation(prog, 'tex'), 0);
    gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
  }

  // ---- animation: sway, follow the pointer, spin when happy, head-tilt when "oops" ----
  function loop(t) {
    requestAnimationFrame(loop);
    const list = document.querySelectorAll('canvas.p3dc');
    if (!list.length) return;
    list.forEach((cv, n) => {
      const key = cv.dataset.k, m = meshes[key];
      if (!m) { const src = Pups.src3d(key); if (src) build(key, src); return; }
      if (m === 'loading') return;
      let st = anim.get(cv); if (!st) { st = { spin: 0, tilt: 0 }; anim.set(cv, st); }
      const happy = cv.closest('.happy, .go'), oops = cv.closest('.oops'), parade = cv.closest('.pupparade');
      if (happy && !st.spin) st.spin = t; if (!happy && st.spin && t - st.spin > 1000) st.spin = 0;
      if (oops && !st.tilt) st.tilt = t; if (!oops && st.tilt && t - st.tilt > 1000) st.tilt = 0;
      let ay = Math.sin(t / 1400 + n) * 0.55, ax = 0.08 + Math.sin(t / 2100 + n) * 0.06, az = 0;
      const card = cv.closest('.pupcard.tilted');
      if (card) { ay = parseFloat(card.style.getPropertyValue('--ry')) * 0.05 || 0; ax = -(parseFloat(card.style.getPropertyValue('--rx')) * 0.03 || 0); }
      if (parade) ay = t / 600 + n;
      if (st.spin) { const p = Math.min(1, (t - st.spin) / 900); ay += (1 - Math.pow(1 - p, 3)) * Math.PI * 2; }
      if (st.tilt) { const p = Math.min(1, (t - st.tilt) / 900); az = Math.sin(p * Math.PI * 2) * 0.3 * (1 - p); }
      draw(m, ay, ax, az);
      const c2 = cv.getContext('2d'); c2.clearRect(0, 0, cv.width, cv.height); c2.drawImage(glCanvas, 0, 0, cv.width, cv.height);
    });
  }

  return {
    available: () => init(),
    html: key => `<canvas class="p3dc" data-k="${key}" width="${SIZE}" height="${SIZE}"></canvas>`,
    forget: key => { delete meshes[key]; },
  };
})();
