// Original realistic-style 3D puppy: shared core used by the demo page and by the Pup Letters app.
// The body is one smooth shape (signed distance fields blended together, turned into a
// mesh), skinned to a dog skeleton, covered in shell fur, and animated in code.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';


// =====================================================================
// 1. Skeleton (rest positions in meters; +z = forward, +y = up, +x = dog's left)
// =====================================================================
const J = {
  root: [0, 0, 0],
  pelvis: [0, 0.40, -0.20], spine: [0, 0.42, -0.04], chest: [0, 0.43, 0.12],
  neck: [0, 0.48, 0.18], head: [0, 0.62, 0.27], jaw: [0, 0.605, 0.35],
  earL: [0.08, 0.71, 0.28],
  shL: [0.07, 0.40, 0.14], elL: [0.078, 0.25, 0.12], wrL: [0.08, 0.07, 0.14],
  hipL: [0.075, 0.39, -0.23], knL: [0.085, 0.26, -0.17], hoL: [0.085, 0.12, -0.27],
  tail0: [0, 0.44, -0.30], tail1: [0, 0.50, -0.38], tail2: [0, 0.57, -0.44],
};
const PARENT = {
  pelvis: 'root', spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', jaw: 'head', earL: 'head',
  shL: 'chest', elL: 'shL', wrL: 'elL', hipL: 'pelvis', knL: 'hipL', hoL: 'knL',
  tail0: 'pelvis', tail1: 'tail0', tail2: 'tail1',
};
for (const k of Object.keys(J)) if (k.endsWith('L')) {
  const r = k.slice(0, -1) + 'R';
  J[r] = [-J[k][0], J[k][1], J[k][2]];
  PARENT[r] = PARENT[k].endsWith('L') ? PARENT[k].slice(0, -1) + 'R' : PARENT[k];
}
// Puppy proportions: squash everything below the shoulders (shorter legs), lower the rest.
const remapY = (y) => (y <= 0.40 ? y * 0.82 : y - 0.072);
const unmapY = (y) => (y <= 0.328 ? y / 0.82 : y + 0.072);
for (const k of Object.keys(J)) J[k] = [J[k][0], remapY(J[k][1]), J[k][2]];
const BONE_NAMES = Object.keys(J);
const BI = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));

// =====================================================================
// 2. Shapes (signed distance functions)
// =====================================================================
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// rotation matrix (rows) from Euler xyz, used to orient ellipsoids
function rotRows(rx, ry, rz) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).invert().elements;
  return [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
}

function cone(a, b, r1, r2, o) { return { kind: 'cone', a, b, r1, r2, ...o }; }
function ell(c, r, o) { return { kind: 'ell', c, r, ...o }; }
function torus(c, axis, R, r, o) { return { kind: 'torus', c, axis: norm(axis), R, r, ...o }; }
function tri(o3, n, pts, thick, o) {
  const N = norm(n), U = [1, 0, 0], V = norm(cross(N, U));
  return { kind: 'tri', c: o3, N, U, V, pts, thick, ...o };
}
const mirror = (p) => {
  const q = { ...p };
  const fx = (v) => [-v[0], v[1], v[2]];
  if (q.a) { q.a = fx(q.a); q.b = fx(q.b); }
  if (q.c) q.c = fx(q.c);
  if (q.rot) q.rot = rotRows(q.ang[0], -q.ang[1], -q.ang[2]);
  if (q.bone && q.bone.endsWith('L')) q.bone = q.bone.slice(0, -1) + 'R';
  return q;
};
const both = (p) => [p, mirror(p)];

function sdTri2(px, py, P) { // signed distance to a 2D triangle
  const [a, b, c] = P;
  const e = [[b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]], [a[0] - c[0], a[1] - c[1]]];
  const v = [[px - a[0], py - a[1]], [px - b[0], py - b[1]], [px - c[0], py - c[1]]];
  let d = Infinity, s = 1;
  const sg = Math.sign(e[0][0] * e[2][1] - e[0][1] * e[2][0]);
  let inside = true;
  for (let i = 0; i < 3; i++) {
    const h = Math.max(0, Math.min(1, (v[i][0] * e[i][0] + v[i][1] * e[i][1]) / (e[i][0] ** 2 + e[i][1] ** 2)));
    const qx = v[i][0] - e[i][0] * h, qy = v[i][1] - e[i][1] * h;
    d = Math.min(d, qx * qx + qy * qy);
    if (sg * (v[i][0] * e[i][1] - v[i][1] * e[i][0]) < 0) inside = false;
  }
  s = inside ? -1 : 1;
  return s * Math.sqrt(d);
}

function evalPrim(p, x, y, z) {
  switch (p.kind) {
    case 'cone': {
      const bax = p.b[0] - p.a[0], bay = p.b[1] - p.a[1], baz = p.b[2] - p.a[2];
      const pax = x - p.a[0], pay = y - p.a[1], paz = z - p.a[2];
      const h = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
      return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - (p.r1 + (p.r2 - p.r1) * h);
    }
    case 'ell': {
      let dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2];
      if (p.rot) {
        const m = p.rot;
        const lx = m[0] * dx + m[1] * dy + m[2] * dz, ly = m[3] * dx + m[4] * dy + m[5] * dz, lz = m[6] * dx + m[7] * dy + m[8] * dz;
        dx = lx; dy = ly; dz = lz;
      }
      const [rx, ry, rz] = p.r;
      const k0 = Math.hypot(dx / rx, dy / ry, dz / rz), k1 = Math.hypot(dx / (rx * rx), dy / (ry * ry), dz / (rz * rz));
      return k1 === 0 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
    }
    case 'torus': {
      const d = [x - p.c[0], y - p.c[1], z - p.c[2]];
      const h = dot(d, p.axis);
      const rad = Math.sqrt(Math.max(0, dot(d, d) - h * h));
      return Math.hypot(rad - p.R, h) - p.r;
    }
    case 'tri': {
      const d = [x - p.c[0], y - p.c[1], z - p.c[2]];
      const u = dot(d, p.U), v = dot(d, p.V), w = dot(d, p.N);
      const d2 = sdTri2(u, v, p.pts);
      const qx = Math.max(d2, 0), qy = Math.max(Math.abs(w) - p.thick, 0);
      return Math.min(Math.max(d2, Math.abs(w) - p.thick), 0) + Math.hypot(qx, qy) - 0.003;
    }
  }
}

function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function remapPrim(p) {
  if (p.remapped) return;
  p.remapped = true;
  for (const k of ['a', 'b', 'c']) if (p[k]) p[k] = [p[k][0], remapY(p[k][1]), p[k][2]];
}
function primBox(p) {
  const m = (p.k || 0) + 0.03;
  let lo, hi;
  if (p.kind === 'cone') {
    const r = Math.max(p.r1, p.r2);
    lo = [0, 1, 2].map((i) => Math.min(p.a[i], p.b[i]) - r - m);
    hi = [0, 1, 2].map((i) => Math.max(p.a[i], p.b[i]) + r + m);
  } else {
    const r = p.kind === 'ell' ? Math.max(...p.r) : p.kind === 'torus' ? p.R + p.r : 0.12;
    lo = p.c.map((v) => v - r - m); hi = p.c.map((v) => v + r + m);
  }
  p.lo = lo; p.hi = hi;
}

// =====================================================================
// 3. The puppy's parts
// =====================================================================
const L = (o) => o; // readability
const MAIN = [
  ell([0, 0.43, 0.09], [0.10, 0.12, 0.13], { bone: 'chest', k: 0.06, tag: 'body' }),
  ell([0, 0.42, -0.06], [0.09, 0.095, 0.13], { bone: 'spine', k: 0.07, tag: 'body' }),
  ell([0, 0.42, -0.21], [0.092, 0.10, 0.10], { bone: 'pelvis', k: 0.06, tag: 'body' }),
  cone([0, 0.47, 0.16], [0, 0.62, 0.27], 0.072, 0.064, { bone: 'neck', k: 0.05, tag: 'neck' }),
  ell([0, 0.685, 0.31], [0.09, 0.085, 0.095], { bone: 'head', k: 0.04, tag: 'head' }),
  cone([0, 0.645, 0.37], [0, 0.638, 0.44], 0.048, 0.038, { bone: 'head', k: 0.035, tag: 'muzzle' }),
  ...both(ell([0.026, 0.618, 0.41], [0.03, 0.028, 0.045], { bone: 'head', k: 0.02, tag: 'muzzle' })),
  ...both(ell([0.05, 0.648, 0.355], [0.042, 0.038, 0.042], { bone: 'head', k: 0.03, tag: 'cheek' })),
  ...both(ell([0.038, 0.722, 0.372], [0.03, 0.014, 0.024], { bone: 'head', k: 0.02, tag: 'head' })),
  // front legs
  ...both(cone([0.07, 0.41, 0.14], [0.078, 0.25, 0.12], 0.05, 0.034, { bone: 'shL', k: 0.045, tag: 'legF' })),
  ...both(cone([0.078, 0.25, 0.12], [0.08, 0.07, 0.14], 0.031, 0.024, { bone: 'elL', k: 0.02, tag: 'legF' })),
  ...both(ell([0.08, 0.03, 0.165], [0.033, 0.028, 0.044], { bone: 'wrL', k: 0.025, tag: 'paw' })),
  // hind legs
  ...both(ell([0.08, 0.33, -0.21], [0.052, 0.085, 0.075], { bone: 'hipL', k: 0.05, tag: 'legH' })),
  ...both(cone([0.085, 0.26, -0.17], [0.085, 0.12, -0.27], 0.034, 0.024, { bone: 'knL', k: 0.02, tag: 'legH' })),
  ...both(cone([0.085, 0.12, -0.27], [0.085, 0.045, -0.255], 0.024, 0.023, { bone: 'hoL', k: 0.015, tag: 'legH' })),
  ...both(ell([0.085, 0.03, -0.24], [0.032, 0.028, 0.043], { bone: 'hoL', k: 0.02, tag: 'paw' })),
  // tail
  cone([0, 0.44, -0.30], [0, 0.50, -0.38], 0.028, 0.022, { bone: 'tail0', k: 0.03, tag: 'tail' }),
  cone([0, 0.50, -0.38], [0, 0.57, -0.44], 0.022, 0.016, { bone: 'tail1', k: 0.01, tag: 'tail' }),
  cone([0, 0.57, -0.44], [0, 0.63, -0.48], 0.016, 0.008, { bone: 'tail2', k: 0.008, tag: 'tail' }),
];
const earPrims = (side) => {
  const a = [
    ell([0.112, 0.625, 0.29], [0.014, 0.088, 0.052], { bone: 'earL', k: 0.02, tag: 'ear', ang: [0, 0.1, 0.28] }),
    ell([0.09, 0.70, 0.29], [0.022, 0.026, 0.032], { bone: 'earL', k: 0.02, tag: 'ear' }),
  ];
  a[0].rot = rotRows(...a[0].ang);
  return side === 'L' ? a : a.map(mirror);
};
const JAW = [
  cone([0, 0.613, 0.355], [0, 0.609, 0.425], 0.025, 0.019, { bone: 'jaw', k: 0.02, tag: 'jaw' }),
  ell([0, 0.607, 0.405], [0.021, 0.015, 0.026], { bone: 'jaw', k: 0.02, tag: 'jaw' }),
];
const BANDANA = [
  torus([0, 0.515, 0.205], [0, 0.15, 0.11], 0.078, 0.009, { bone: 'neck', tag: 'band' }),
  tri([0, 0.475, 0.238], [0, 0.35, 1], [[-0.075, 0.0], [0.075, 0.0], [0, -0.095]], 0.004, { bone: 'chest', tag: 'band' }),
];

// =====================================================================
// 4. Turning shapes into a skinned mesh (surface nets)
// =====================================================================
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

function buildPart(prims, cell, colorAt, furAt, post) {
  prims.forEach(remapPrim);
  prims.forEach(primBox);
  const lo = [0, 1, 2].map((i) => Math.min(...prims.map((p) => p.lo[i])));
  const hi = [0, 1, 2].map((i) => Math.max(...prims.map((p) => p.hi[i])));
  const field = (x, y, z) => {
    let d = 1;
    for (const p of prims) {
      if (x < p.lo[0] || y < p.lo[1] || z < p.lo[2] || x > p.hi[0] || y > p.hi[1] || z > p.hi[2]) continue;
      d = smin(d, evalPrim(p, x, y, z), p.k || 0);
    }
    return post ? post(d, x, y, z) : d;
  };
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const F = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
    F[i + nx * (j + ny * k)] = field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);

  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const vid = new Int32Array(cx * cy * cz).fill(-1);
  const P = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const g = new Float32Array(8);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const [a, b, d] = corners[c];
      g[c] = F[(i + a) + nx * ((j + b) + ny * (k + d))];
      if (g[c] < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [e0, e1] of edges) {
      if ((g[e0] < 0) === (g[e1] < 0)) continue;
      const t = g[e0] / (g[e0] - g[e1]);
      const A = corners[e0], B = corners[e1];
      sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; n++;
    }
    vid[i + cx * (j + cy * k)] = P.length / 3;
    P.push(lo[0] + (i + sx / n) * cell, lo[1] + (j + sy / n) * cell, lo[2] + (k + sz / n) * cell);
  }
  const idx = [];
  const C = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= cx || j >= cy || k >= cz) ? -1 : vid[i + cx * (j + cy * k)];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const f0 = F[i + nx * (j + ny * k)] < 0;
    for (let ax = 0; ax < 3; ax++) {
      const i2 = i + (ax === 0), j2 = j + (ax === 1), k2 = k + (ax === 2);
      if (i2 >= nx || j2 >= ny || k2 >= nz) continue;
      if (f0 === (F[i2 + nx * (j2 + ny * k2)] < 0)) continue;
      let q;
      if (ax === 0) q = [C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k)];
      else if (ax === 1) q = [C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1)];
      else q = [C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k)];
      if (q.includes(-1)) continue;
      if (f0) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      else idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }

  // refine vertices onto the surface, normals from the field gradient
  const nv = P.length / 3, e = cell * 0.25;
  const N = new Float32Array(nv * 3);
  const grad = (x, y, z) => {
    const gx = field(x + e, y, z) - field(x - e, y, z), gy = field(x, y + e, z) - field(x, y - e, z), gz = field(x, y, z + e) - field(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    return [gx / l, gy / l, gz / l];
  };
  for (let v = 0; v < nv; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    for (let it = 0; it < 2; it++) { const d = field(x, y, z), n = grad(x, y, z); x -= n[0] * d; y -= n[1] * d; z -= n[2] * d; }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    const n = grad(x, y, z); N[v * 3] = n[0]; N[v * 3 + 1] = n[1]; N[v * 3 + 2] = n[2];
  }
  // make every triangle face outward
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const u = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]];
    const w = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const fn = cross(u, w);
    const vn = [N[a * 3] + N[b * 3] + N[c * 3], N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1], N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]];
    if (dot(fn, vn) < 0) { idx[t + 1] = c; idx[t + 2] = b; }
  }

  // skin weights, colors, fur length
  const SI = new Uint16Array(nv * 4), SW = new Float32Array(nv * 4), COL = new Float32Array(nv * 3);
  const FUR = new Float32Array(nv), BR = new Float32Array(nv);
  const col = new THREE.Color();
  for (let v = 0; v < nv; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const ds = prims.map((p) => evalPrim(p, x, y, z));
    const dmin = Math.min(...ds);
    const bw = {}, tw = {};
    prims.forEach((p, i) => {
      const w = Math.exp(-(ds[i] - dmin) / 0.018);
      if (w > 1e-3) bw[p.bone] = (bw[p.bone] || 0) + w;
      const t = Math.exp(-(ds[i] - dmin) / 0.008);
      if (t > 1e-3) tw[p.tag] = (tw[p.tag] || 0) + t;
    });
    const top = Object.entries(bw).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, a) => s + a[1], 0);
    top.forEach(([b, w], i) => { SI[v * 4 + i] = BI[b]; SW[v * 4 + i] = w / sum; });
    const ts = Object.values(tw).reduce((s, a) => s + a, 0);
    for (const k in tw) tw[k] /= ts;
    colorAt(col, x, unmapY(y), z, tw);
    COL[v * 3] = col.r; COL[v * 3 + 1] = col.g; COL[v * 3 + 2] = col.b;
    FUR[v] = furAt ? furAt(tw, x, y, z) : 0;
    const dx = x, dy = unmapY(y) - 0.42, dz = z - 0.03;
    BR[v] = (tw.body || 0) * Math.exp(-(dx * dx + dy * dy * 0.6 + dz * dz) / 0.012);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(COL, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  geo.setAttribute('furLen', new THREE.BufferAttribute(FUR, 1));
  geo.setAttribute('breath', new THREE.BufferAttribute(BR, 1));
  geo.setIndex(idx);
  return geo;
}

// =====================================================================
// 5. Coat colors
// =====================================================================
const TAN = new THREE.Color('#c97a35'), WHITE = new THREE.Color('#f4ece0'), SADDLE = new THREE.Color('#7d4318');
const EARC = new THREE.Color('#8a4a1f'), GREEN = new THREE.Color('#2f8f4e'), MUZ = new THREE.Color('#efe3d2');
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function mainColor(out, x, y, z, tw) {
  const jit = (vnoise(x * 40, y * 40, z * 40) - 0.5) * 0.03;
  let white = 0;
  white = Math.max(white, (tw.muzzle || 0));
  white = Math.max(white, (tw.cheek || 0) * ss(0.655, 0.63, y + jit));
  // blaze up the forehead
  white = Math.max(white, (tw.head || 0) * ss(0.024, 0.012, Math.abs(x) + jit * 0.4) * ss(0.33, 0.37, z) * ss(0.62, 0.66, y));
  // belly + chest + throat
  white = Math.max(white, (tw.body || 0) * ss(0.35, 0.31, y + jit));
  white = Math.max(white, (tw.body || 0) * ss(0.17, 0.21, z + jit) * ss(0.55, 0.50, y) * ss(0.085, 0.06, Math.abs(x)));
  const axisZ = 0.16 + (y - 0.47) * 0.733;
  white = Math.max(white, (tw.neck || 0) * ss(0.02, 0.045, z - axisZ + jit) * ss(0.06, 0.04, Math.abs(x)));
  // socks and tail tip
  white = Math.max(white, ((tw.legF || 0) + (tw.legH || 0) + (tw.paw || 0)) * ss(0.15, 0.11, y + jit));
  white = Math.max(white, (tw.paw || 0));
  white = Math.max(white, (tw.tail || 0) * ss(0.585, 0.61, y + jit));
  // darker saddle on the back
  const saddle = (tw.body || 0) * ss(0.48, 0.52, y + jit) * ss(-0.30, -0.24, z) * ss(0.08, 0.02, z);
  out.copy(TAN).lerp(SADDLE, saddle * 0.85).lerp(WHITE, Math.min(1, white));
  out.multiplyScalar(0.92 + 0.16 * vnoise(x * 25 + 3, y * 25, z * 25));
}
function mainFur(tw) {
  return (tw.body || 0) * 1 + (tw.neck || 0) * 1.1 + (tw.head || 0) * 0.65 + (tw.muzzle || 0) * 0.4 +
    (tw.cheek || 0) * 0.6 + (tw.legF || 0) * 0.75 + (tw.legH || 0) * 0.85 + (tw.paw || 0) * 0.5 + (tw.tail || 0) * 1.25;
}


// =====================================================================
// 6. Badges (original designs, drawn on canvases)
// =====================================================================
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function texOf(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

function shieldBadge(letter) { // gold shield, blue center, big letter
  const [c, g] = canvas(256, 300);
  const path = () => { g.beginPath(); g.moveTo(128, 6); g.bezierCurveTo(200, 20, 250, 30, 250, 60); g.lineTo(240, 170);
    g.bezierCurveTo(225, 240, 170, 280, 128, 294); g.bezierCurveTo(86, 280, 31, 240, 16, 170); g.lineTo(6, 60); g.bezierCurveTo(6, 30, 56, 20, 128, 6); g.closePath(); };
  path(); g.fillStyle = '#d6a93a'; g.fill();
  g.save(); g.translate(128, 150); g.scale(0.84, 0.84); g.translate(-128, -150); path(); g.fillStyle = '#1f4fa3'; g.fill(); g.restore();
  g.fillStyle = '#fff'; g.font = 'bold 170px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 128, 160);
  g.strokeStyle = '#f2cf6b'; g.lineWidth = 6; g.strokeText(letter, 128, 160);
  return c;
}
function hammerBadge() { // orange disc with a hammer
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#3a3a3a'; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill();
  g.fillStyle = '#f08a1c'; g.beginPath(); g.arc(128, 128, 110, 0, 7); g.fill();
  g.save(); g.translate(128, 132); g.rotate(-0.7);
  g.fillStyle = '#7a4a22'; g.fillRect(-11, -30, 22, 120);
  g.fillStyle = '#dfe3e6'; g.fillRect(-58, -66, 116, 40); g.fillRect(-70, -60, 18, 28);
  g.restore();
  return c;
}
function starBadge(letter) { // gold six-point star with a letter
  const [c, g] = canvas(256, 256);
  const star = (r1, r2) => { g.beginPath(); for (let i = 0; i < 12; i++) { const r = i % 2 ? r2 : r1, a = -Math.PI / 2 + i * Math.PI / 6; g.lineTo(128 + r * Math.cos(a), 128 + r * Math.sin(a)); } g.closePath(); };
  star(124, 70); g.fillStyle = '#b8892a'; g.fill();
  star(110, 62); g.fillStyle = '#e8c25a'; g.fill();
  for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * Math.PI / 3; g.fillStyle = '#e8c25a'; g.beginPath(); g.arc(128 + 116 * Math.cos(a), 128 + 116 * Math.sin(a), 10, 0, 7); g.fill(); }
  g.fillStyle = '#26407a'; g.beginPath(); g.arc(128, 128, 50, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 72px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 128, 132);
  return c;
}
function nameTag(name, bg, fg) {
  const [c, g] = canvas(320, 120);
  g.fillStyle = bg; g.beginPath(); g.roundRect(4, 4, 312, 112, 26); g.fill();
  g.strokeStyle = fg; g.lineWidth = 6; g.beginPath(); g.roundRect(14, 14, 292, 92, 18); g.stroke();
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 74; g.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
  while (g.measureText(name).width > 260 && size > 30) { size -= 4; g.font = `bold ${size}px "Segoe UI", Arial, sans-serif`; }
  g.fillText(name, 160, 64);
  return c;
}

// =====================================================================
// 7. Build everything (called once, lazily)
// =====================================================================
function build() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.02, 20);
  camera.position.set(1.12, 0.66, 1.48);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.34, 0.0);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 0.7; controls.maxDistance = 3;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 2.0;
  let spinWanted = true, resumeTimer = 0;
  controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(resumeTimer); });
  controls.addEventListener('end', () => { resumeTimer = setTimeout(() => { controls.autoRotate = spinWanted; }, 3000); });

  scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x8a7656, 0.9));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
  sun.position.set(0.9, 1.8, 0.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 6;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.01;
  Object.assign(sun.shadow.camera, { left: -0.7, right: 0.7, top: 0.7, bottom: -0.7, near: 0.2, far: 4 });
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xd6e8ff, 1.4);
  rim.position.set(-1.2, 0.9, -1.3);
  scene.add(rim);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(1.4, 64), new THREE.ShadowMaterial({ opacity: 0.28 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  {
    const [c, g] = canvas(128, 128), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(40,50,30,0.45)'); gr.addColorStop(1, 'rgba(40,50,30,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.set(0, 0.001, -0.04);
    scene.add(blob);
  }

  // ---------- skeleton ----------
  const bones = {};
  for (const n of BONE_NAMES) { bones[n] = new THREE.Bone(); bones[n].name = n; }
  for (const n of BONE_NAMES) {
    if (n === 'root') continue;
    const p = PARENT[n];
    bones[n].position.set(J[n][0] - J[p][0], J[n][1] - J[p][1], J[n][2] - J[p][2]);
    bones[p].add(bones[n]);
  }
  bones.root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => bones[n]));
  const dog = new THREE.Group();
  scene.add(dog);
  dog.add(bones.root);

  // ---------- fur ----------
  const breath = { value: 0 };
  const SHELLS = 12, FUR_LEN = 0.0068;
  function furMaterial(level) {
    const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.85, sheen: 0.7, sheenRoughness: 0.55, sheenColor: new THREE.Color('#ffdcb4') });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uLevel = { value: level };
      sh.uniforms.uLen = { value: FUR_LEN };
      sh.uniforms.uBreath = breath;
      sh.uniforms.uDensity = { value: 380 };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float furLen; attribute float breath; uniform float uLevel, uLen, uBreath; varying vec3 vRest;')
        .replace('#include <skinning_vertex>', `#include <skinning_vertex>
          vRest = position;
          vec3 fn = normalize(objectNormal);
          transformed += fn * (uBreath * breath);
          float fl = uLevel * uLen * furLen;
          transformed += fn * fl;
          transformed.y -= uLevel * uLevel * uLen * furLen * 0.45;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uLevel, uDensity; varying vec3 vRest;
          float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
            return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                       mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float fz = 0.65 * vn3(vRest * uDensity) + 0.35 * vn3(vRest * uDensity * 2.7 + 7.0);
          if (uLevel > 0.0 && fz < 0.12 + uLevel * 0.8) discard;
          diffuseColor.rgb *= mix(0.62, 1.1, uLevel) * (0.9 + 0.2 * fz);`);
    };
    m.customProgramCacheKey = () => 'fur';
    return m;
  }
  const furMats = Array.from({ length: SHELLS + 1 }, (_, i) => furMaterial(i / SHELLS));
  const shells = [];
  function addFurry(geo) {
    for (let i = 0; i <= SHELLS; i++) {
      const m = new THREE.SkinnedMesh(geo, furMats[i]);
      m.userData.level = i;
      if (i > 0) shells.push(m);
      m.bind(skeleton, new THREE.Matrix4());
      m.frustumCulled = false;
      m.castShadow = i === 0;
      m.receiveShadow = i === 0;
      m.renderOrder = i;
      dog.add(m);
    }
  }
  function skinned(geo, mat, parent) {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.bind(skeleton, new THREE.Matrix4());
    m.castShadow = true; m.frustumCulled = false;
    (parent || dog).add(m);
    return m;
  }
  // a rigid piece attached to a bone; positions are given in the original (un-squashed) coordinates
  function rigid(boneName, pos, geo, mat, parent) {
    if (pos[1] > 0.5) pos = [pos[0], remapY(pos[1]), pos[2]];
    const m = new THREE.Mesh(geo, mat);
    const b = J[boneName];
    m.position.set(pos[0] - b[0], pos[1] - b[1], pos[2] - b[2]);
    m.castShadow = true;
    bones[boneName].add(m);
    if (parent) parent.push(m);
    return m;
  }

  addFurry(buildPart(MAIN, 0.0065, mainColor, mainFur));
  for (const s of ['L', 'R']) addFurry(buildPart(earPrims(s), 0.004, (out, x, y, z) => {
    out.copy(EARC).multiplyScalar(0.85 + 0.25 * ss(0.58, 0.7, y) + 0.1 * vnoise(x * 30, y * 30, z * 30));
  }, () => 0.7));
  addFurry(buildPart(JAW, 0.004, (out) => out.copy(MUZ), () => 0.35));

  const glossy = (c, r = 0.25) => new THREE.MeshPhysicalMaterial({ color: c, roughness: r, clearcoat: 1, clearcoatRoughness: 0.05 });
  const sph = (r) => new THREE.SphereGeometry(r, 32, 24);
  const eyes = [1, -1].map((s) => rigid('head', [0.046 * s, 0.702, 0.38], sph(0.021), glossy('#2b1509', 0.1)));
  const nose = rigid('head', [0, 0.657, 0.476], sph(1), glossy('#1d1512', 0.45));
  nose.scale.set(0.026, 0.019, 0.017);
  for (const s of [1, -1]) rigid('head', [0.0095 * s, 0.653, 0.4895], sph(0.0048), new THREE.MeshStandardMaterial({ color: '#030202', roughness: 1 }));
  const mouth = rigid('head', [0, 0.608, 0.40], sph(1), new THREE.MeshStandardMaterial({ color: '#3b1214', roughness: 0.9 }));
  mouth.scale.set(0.025, 0.016, 0.04);
  const tongue = rigid('jaw', [0, 0.616, 0.405], sph(1), glossy('#d76877', 0.4));
  tongue.scale.set(0.019, 0.006, 0.032);

  // =====================================================================
  // 7b. Outfits (original designs): red firefighter, yellow construction, blue police
  // =====================================================================
  const TORSO = () => [
    ell([0, 0.43, 0.09], [0.10, 0.12, 0.13], { bone: 'chest', k: 0.06, tag: 'vest' }),
    ell([0, 0.42, -0.06], [0.09, 0.095, 0.13], { bone: 'spine', k: 0.07, tag: 'vest' }),
    ell([0, 0.42, -0.21], [0.092, 0.10, 0.10], { bone: 'pelvis', k: 0.06, tag: 'vest' }),
  ];
  // hollow shell around the torso between offsets `inner` and `outer`, kept where keep(x, y, z) is true
  function torsoShell(inner, outer, keep) {
    return (d, x, y, z) => {
      let s = Math.max(d - outer, -(d - inner));
      const k = keep(x, unmapY(y), z);
      return k > 0 ? Math.max(s, k) : s;
    };
  }
  // keep() returns <= 0 inside the kept region, > 0 (distance-ish) outside
  const box = (z0, z1, yMin, straps = []) => (x, y, z) => {
    let s = Math.max(z - z1, z0 - z);
    if (!straps.some(([c, w]) => Math.abs(z - c) < w)) s = Math.max(s, yMin - y);
    return s;
  };
  // the coat surface, found by marching in from the side: used to lay badges flat on the cloth
  function sideDecal(tex, cx, cy, cz, w, h, side, outer) {
    const prims = TORSO(); prims.forEach(remapPrim);
    const f = (x, y, z) => { let d = 1; for (const p of prims) d = smin(d, evalPrim(p, x, y, z), p.k); return d - outer - 0.0015; };
    const geo = new THREE.PlaneGeometry(w, h, 10, 10);
    const pos = geo.attributes.position;
    const bone = J.chest;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i), v = pos.getY(i);
      const z = cz - side * u, y = remapY(cy + v);
      let x = 0.25;
      for (let k = 0; k < 60 && f(side * x, y, z) > 0; k++) x -= Math.max(0.001, f(side * x, y, z) * 0.8);
      pos.setXYZ(i, side * x - bone[0], y - bone[1], z - bone[2]);
    }
    geo.computeVertexNormals();
    if (side < 0) { const idx = geo.index.array; for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } geo.computeVertexNormals(); }
    const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, alphaTest: 0.4, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
    bones.chest.add(m);
    return m;
  }

  let petName = 'LAVI';
  const nameTex = {};
  function nameTexture(key, bg, fg) {
    if (!nameTex[key]) nameTex[key] = texOf(nameTag(petName, bg, fg));
    else { nameTex[key].image = nameTag(petName, bg, fg); nameTex[key].needsUpdate = true; }
    return nameTex[key];
  }

  const OUTFITS = {
    fire: () => {
      const parts = [];
      const RED = new THREE.Color('#b3221b'), LIME = new THREE.Color('#d8e62a'), SILVER = new THREE.Color('#dfe3e6'), DARK = new THREE.Color('#2a2220');
      const geo = buildPart(TORSO(), 0.004, (out, x, y, z) => {
        out.copy(RED).multiplyScalar(0.9 + 0.15 * vnoise(x * 50, y * 50, z * 50));
        for (const c of [0.075, -0.125]) { const dz = Math.abs(z - c); if (dz < 0.006) out.copy(SILVER); else if (dz < 0.016) out.copy(LIME); }
        if (z > 0.175 || z < -0.22 || y < 0.35) out.copy(DARK);
      }, null, torsoShell(0.006, 0.018, box(-0.235, 0.19, 0.345, [[-0.02, 0.022]])));
      parts.push(skinned(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.65, sheen: 0.4, sheenColor: new THREE.Color('#ffd0c0'), side: THREE.DoubleSide })));
      const red = new THREE.MeshPhysicalMaterial({ color: '#c0231b', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06 });
      const dome = rigid('head', [0, 0.738, 0.30], new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), red, parts);
      dome.scale.set(0.088, 0.075, 0.098); dome.rotation.x = -0.12;
      const brim = rigid('head', [0, 0.736, 0.27], new THREE.CylinderGeometry(1, 1, 1, 64), red, parts);
      brim.scale.set(0.112, 0.007, 0.155); brim.rotation.x = -0.16;
      const comb = rigid('head', [0, 0.806, 0.292], new THREE.BoxGeometry(0.014, 0.02, 0.16), red, parts);
      comb.rotation.x = -0.12;
      const shield = rigid('head', [0, 0.775, 0.398], new THREE.PlaneGeometry(0.07, 0.082), new THREE.MeshPhysicalMaterial({ map: texOf(shieldBadge('L')), transparent: true, alphaTest: 0.5, roughness: 0.35, metalness: 0.2, clearcoat: 0.6, side: THREE.DoubleSide }), parts);
      shield.rotation.x = -0.3;
      makeSlots('fire', parts, [shield], [0, 0.775, 0.398], -0.3, 0.068, [], 0.095, 0.018);
      for (const s of [1, -1]) parts.push(sideDecal(nameTexture('fire', '#2a2220', '#f2d15b'), 0.1, 0.45, 0.02, 0.085, 0.032, s, 0.018));
      return parts;
    },
    build: () => {
      const parts = [];
      const HIVIS = new THREE.Color('#e9d21a'), ORANGE = new THREE.Color('#f07c1a'), SILVER = new THREE.Color('#dfe3e6');
      const geo = buildPart(TORSO(), 0.004, (out, x, y, z) => {
        out.copy(HIVIS).multiplyScalar(0.93 + 0.12 * vnoise(x * 50, y * 50, z * 50));
        const dz = Math.abs(z - 0.03);
        if (dz < 0.007) out.copy(SILVER); else if (dz < 0.014) out.copy(ORANGE);
        if (z > 0.155 || z < -0.125) out.copy(ORANGE);
      }, null, torsoShell(0.006, 0.016, box(-0.14, 0.17, 0.36, [[0.0, 0.02]])));
      parts.push(skinned(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, sheen: 0.5, sheenColor: new THREE.Color('#fff7a0'), side: THREE.DoubleSide })));
      // tool belt around the waist + pouches
      const BELT = new THREE.Color('#6b4321');
      const belt = buildPart(TORSO(), 0.004, (out, x, y, z) => out.copy(BELT).multiplyScalar(0.9 + 0.2 * vnoise(x * 80, y * 80, z * 80)),
        null, torsoShell(0.004, 0.02, (x, y, z) => Math.abs(z + 0.17) - 0.016));
      parts.push(skinned(belt, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, clearcoat: 0.3 })));
      const leather = new THREE.MeshPhysicalMaterial({ color: '#7a4b24', roughness: 0.6, clearcoat: 0.3 });
      for (const s of [1, -1]) {
        const pouch = rigid('pelvis', [0.112 * s, 0.39, -0.17], new THREE.BoxGeometry(0.022, 0.045, 0.04), leather, parts);
        pouch.rotation.z = -0.12 * s;
        const handle = rigid('pelvis', [0.118 * s, 0.425, -0.18], new THREE.CylinderGeometry(0.004, 0.004, 0.05, 8), new THREE.MeshStandardMaterial({ color: '#a8743b', roughness: 0.7 }), parts);
        handle.rotation.x = 0.3;
      }
      const yel = new THREE.MeshPhysicalMaterial({ color: '#f2c814', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
      const dome = rigid('head', [0, 0.742, 0.305], new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), yel, parts);
      dome.scale.set(0.086, 0.078, 0.094); dome.rotation.x = -0.08;
      const brim = rigid('head', [0, 0.742, 0.322], new THREE.CylinderGeometry(1, 1, 1, 64), yel, parts);
      brim.scale.set(0.1, 0.006, 0.118); brim.rotation.x = 0.05;
      for (const x of [-0.02, 0, 0.02]) {
        const rib = rigid('head', [x, 0.815, 0.3], new THREE.BoxGeometry(0.008, 0.012, 0.15), yel, parts);
        rib.rotation.x = -0.08;
      }
      const badge = rigid('head', [0, 0.775, 0.395], new THREE.CircleGeometry(0.026, 40), new THREE.MeshPhysicalMaterial({ map: texOf(hammerBadge()), roughness: 0.4, clearcoat: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }), parts);
      badge.rotation.x = -0.45;
      makeSlots('build', parts, [badge], [0, 0.775, 0.396], -0.45, 0.054, [], 0.06, 0.016);
      for (const s of [1, -1]) parts.push(sideDecal(nameTexture('build', '#2b2b2b', '#ffd21a'), 0.1, 0.45, -0.05, 0.085, 0.032, s, 0.016));
      return parts;
    },
    police: () => {
      const parts = [];
      const NAVY = new THREE.Color('#1c2b55'), TRIM = new THREE.Color('#c9d3e6'), DARK = new THREE.Color('#121a33');
      const geo = buildPart(TORSO(), 0.004, (out, x, y, z) => {
        out.copy(NAVY).multiplyScalar(0.9 + 0.15 * vnoise(x * 50, y * 50, z * 50));
        if (Math.abs(z + 0.06) < 0.006) out.copy(TRIM);
        if (z > 0.165 || z < -0.185 || y < 0.355) out.copy(DARK);
      }, null, torsoShell(0.006, 0.017, box(-0.2, 0.18, 0.345, [[-0.02, 0.02]])));
      parts.push(skinned(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, sheen: 0.5, sheenColor: new THREE.Color('#a9bfff'), side: THREE.DoubleSide })));
      const navy = new THREE.MeshPhysicalMaterial({ color: '#1f2f5c', roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color('#8aa4ff') });
      const black = new THREE.MeshPhysicalMaterial({ color: '#0d0d0f', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04 });
      const crown = rigid('head', [0, 0.785, 0.305], new THREE.CylinderGeometry(1.0, 0.8, 1, 48), navy, parts);
      crown.scale.set(0.092, 0.05, 0.1); crown.rotation.x = -0.1;
      const top = rigid('head', [0, 0.811, 0.302], new THREE.SphereGeometry(1, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2), navy, parts);
      top.scale.set(0.092, 0.012, 0.1); top.rotation.x = -0.1;
      const band = rigid('head', [0, 0.768, 0.307], new THREE.CylinderGeometry(0.82, 0.8, 1, 48, 1, true), black, parts);
      band.scale.set(0.082, 0.018, 0.09); band.rotation.x = -0.1;
      const visor = rigid('head', [0, 0.752, 0.375], new THREE.CylinderGeometry(1, 1, 1, 48, 1, false, -Math.PI / 2, Math.PI), black, parts);
      visor.scale.set(0.075, 0.005, 0.055); visor.rotation.x = 0.32;
      const badge = rigid('head', [0, 0.792, 0.404], new THREE.PlaneGeometry(0.045, 0.045), new THREE.MeshPhysicalMaterial({ map: texOf(starBadge('L')), transparent: true, alphaTest: 0.4, roughness: 0.3, metalness: 0.4, clearcoat: 0.6 }), parts);
      badge.rotation.x = -0.12;
      const stars = [1, -1].map((s) => sideDecal(texOf(starBadge('L')), 0.1, 0.46, 0.07, 0.05, 0.05, s, 0.017));
      parts.push(...stars);
      makeSlots('police', parts, [badge], [0, 0.792, 0.405], -0.12, 0.05, stars, 0.07, 0.017);
      for (const s of [1, -1]) parts.push(sideDecal(nameTexture('police', '#e8edf6', '#1c2b55'), 0.1, 0.43, -0.09, 0.08, 0.03, s, 0.017));
      return parts;
    },
  };
  // ---------- custom badge slots: a hat badge and a badge on both sides of each outfit ----------
  const slots = {}, wanted = {};
  const customMat = () => new THREE.MeshPhysicalMaterial({ transparent: true, alphaTest: 0.35, roughness: 0.4, clearcoat: 0.5,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, visible: false });
  function customTex(img) { // fit any picture into a square, keeping its shape
    const [c, g] = canvas(256, 256);
    const k = Math.min(256 / img.width, 256 / img.height), w = img.width * k, h = img.height * k;
    g.drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
    return texOf(c);
  }
  function makeSlots(o, parts, hatDef, hatPos, hatRotX, hatSize, sideDef, sideZ, outer) {
    const hat = rigid('head', hatPos, new THREE.PlaneGeometry(hatSize, hatSize), customMat(), parts);
    hat.rotation.x = hatRotX;
    const side = [1, -1].map((s) => { const m = sideDecal(null, 0.1, 0.46, sideZ, 0.065, 0.065, s, outer); m.material = customMat(); parts.push(m); return m; });
    slots[o] = { hat: { def: hatDef, custom: [hat] }, side: { def: sideDef, custom: side } };
    applyBadges(o);
  }
  function applyBadges(o) {
    const sl = slots[o]; if (!sl) return;
    for (const spot of ['hat', 'side']) {
      const img = (wanted[o] || {})[spot] || null;
      const old = sl[spot].custom[0].material.map;
      const tex = img ? customTex(img) : null;
      sl[spot].def.forEach((m) => { m.material.visible = !img; });
      sl[spot].custom.forEach((m) => { m.material.map = tex; m.material.visible = !!img; m.material.needsUpdate = true; });
      if (old) old.dispose();
    }
  }
  // img: a loaded <img> or canvas, or null for the outfit's own badge
  function setBadge(o, spot, img) { (wanted[o] = wanted[o] || {})[spot] = img || null; applyBadges(o); }

  const built = {};
  let current = 'none';
  function setOutfit(id) {
    if (id !== 'none' && OUTFITS[id] && !built[id]) built[id] = OUTFITS[id]();
    for (const k in built) built[k].forEach((p) => { p.visible = k === id; });
    current = OUTFITS[id] ? id : 'none';
  }
  function setName(n) {
    petName = String(n || 'LAVI').toUpperCase().slice(0, 10);
    if (nameTex.fire) nameTexture('fire', '#2a2220', '#f2d15b');
    if (nameTex.build) nameTexture('build', '#2b2b2b', '#ffd21a');
    if (nameTex.police) nameTexture('police', '#e8edf6', '#1c2b55');
  }
  let onState = () => {};
  // game-buddy view + reactions
  let view = 'stage', spinT = -1, oopsT = -1, talkFn = null, talkPh = 0;
  // =====================================================================
  // 8. Animation
  // =====================================================================
  const POSE_BONES = BONE_NAMES.filter((n) => n !== 'root');
  const zero = () => Object.fromEntries(POSE_BONES.map((n) => [n, [0, 0, 0]]));
  const add = (P, n, x = 0, y = 0, z = 0) => { P[n][0] += x; P[n][1] += y; P[n][2] += z; };
  
  function poseStand(t) {
    const P = zero();
    add(P, 'neck', 0.05 * Math.sin(t * 0.31), 0.12 * Math.sin(t * 0.42), 0);
    add(P, 'head', 0.07 * Math.sin(t * 0.53 + 1), 0.22 * Math.sin(t * 0.37 + 2) + 0.08 * Math.sin(t * 1.1), 0.06 * Math.sin(t * 0.29));
    return P;
  }
  function poseWalk(t) {
    const P = zero();
    const f = 1.5, ph = t * f * Math.PI * 2;
    const leg = (side, front, off) => {
      const p = ph + off * Math.PI * 2;
      const swing = Math.sin(p), lift = Math.max(0, -Math.cos(p));
      if (front) {
        add(P, 'sh' + side, 0.42 * swing - 0.05);
        add(P, 'el' + side, -0.25 * lift);
        add(P, 'wr' + side, 1.1 * lift);
      } else {
        add(P, 'hip' + side, 0.38 * swing - 0.05);
        add(P, 'kn' + side, 0.55 * lift);
        add(P, 'ho' + side, -0.7 * lift);
      }
    };
    leg('L', false, 0); leg('L', true, 0.25); leg('R', false, 0.5); leg('R', true, 0.75);
    add(P, 'spine', 0, 0.05 * Math.sin(ph), 0.03 * Math.sin(ph));
    add(P, 'chest', 0, -0.05 * Math.sin(ph), -0.03 * Math.sin(ph));
    add(P, 'head', 0.04 * Math.sin(ph * 2), 0.04 * Math.sin(ph), 0);
    add(P, 'neck', -0.06, 0, 0);
    return P;
  }
  function poseSit() {
    const P = zero();
    const tilt = 0.62;
    add(P, 'pelvis', -tilt);
    add(P, 'spine', 0.0);
    add(P, 'chest', -0.05);
    for (const s of ['L', 'R']) {
      add(P, 'sh' + s, tilt + 0.05 - 0.08);
      add(P, 'el' + s, 0.0);
      add(P, 'wr' + s, 0.0);
      add(P, 'hip' + s, -0.85, 0, s === 'L' ? -0.12 : 0.12);
      add(P, 'kn' + s, 1.75);
      add(P, 'ho' + s, -0.25 - 0.1);
    }
    add(P, 'neck', 0.25);
    add(P, 'head', 0.3);
    add(P, 'tail0', 1.1);
    add(P, 'tail1', 0.5);
    add(P, 'tail2', 0.2);
    return P;
  }
  
  const W = { stand: 1, walk: 0, sit: 0 };
  let state = 'stand';
  let barkT = -1, blinkT = 3, blink = 0, twitch = { L: 0, R: 0 }, twitchT = 4, lastWag = 0;
  const contacts = [];
  for (const p of MAIN) if (p.tag === 'paw') contacts.push([p.bone, [p.c[0] - J[p.bone][0], p.c[1] - p.r[1] - J[p.bone][1], p.c[2] - J[p.bone][2]]]);
  contacts.push(['pelvis', [0, -0.085, -0.04]], ['hipL', [0.01, -0.09, 0.0]], ['hipR', [-0.01, -0.09, 0.0]]);
  const tmpV = new THREE.Vector3(), tmpE = new THREE.Euler(), tmpQ = new THREE.Quaternion();
  
  function setState(s) {
    state = s;
    onState(s);
  }
  
  function animate(t, dt) {
    for (const k in W) W[k] += ((k === state ? 1 : 0) - W[k]) * Math.min(1, dt * 4);
    const ws = W.stand + W.walk + W.sit;
    const poses = [[poseStand(t), W.stand / ws], [poseWalk(t), W.walk / ws], [poseSit(t), W.sit / ws]];
    const P = zero();
    for (const [p, w] of poses) if (w > 1e-3) for (const n of POSE_BONES) { P[n][0] += p[n][0] * w; P[n][1] += p[n][1] * w; P[n][2] += p[n][2] * w; }
    // when sitting, look around too
    if (W.sit > 0.01) {
      add(P, 'head', 0.06 * Math.sin(t * 0.5) * W.sit, 0.25 * Math.sin(t * 0.35 + 1) * W.sit, 0.08 * Math.sin(t * 0.27) * W.sit);
    }
  
    // tail wag (faster when walking or barking)
    const wagSpeed = 7 + W.walk * 3 + (barkT >= 0 ? 4 : 0);
    lastWag += dt * wagSpeed;
    add(P, 'tail0', -0.15 * (1 - W.sit), 0.5 * Math.sin(lastWag) * (1 - 0.5 * W.sit), 0);
    add(P, 'tail1', 0, 0.35 * Math.sin(lastWag - 0.9), 0);
    add(P, 'tail2', 0, 0.3 * Math.sin(lastWag - 1.8), 0);
  
    // ears: hang, bounce, twitch now and then
    twitchT -= dt;
    if (twitchT < 0) { twitch[Math.random() < 0.5 ? 'L' : 'R'] = 1; twitchT = 3 + Math.random() * 5; }
    for (const s of ['L', 'R']) {
      const sg = s === 'L' ? 1 : -1;
      twitch[s] = Math.max(0, twitch[s] - dt * 3);
      const tw = Math.sin(twitch[s] * Math.PI * 3) * twitch[s];
      add(P, 'ear' + s, 0.15 * tw + 0.05 * W.walk * Math.sin(t * 19), 0, sg * (0.25 * tw + 0.04 * W.walk * Math.sin(t * 19)));
    }
  
    // bark: head up, jaw opens twice, ears lift
    let jaw = 0.02;
    if (barkT >= 0) {
      barkT += dt;
      const pulse = (c) => Math.max(0, Math.sin(Math.min(1, Math.max(0, (barkT - c) / 0.2)) * Math.PI));
      const b = pulse(0.03) + pulse(0.30);
      jaw += 0.38 * b;
      add(P, 'head', -0.14 * b, 0, 0);
      add(P, 'neck', -0.08 * b, 0, 0);
      add(P, 'chest', 0.04 * b, 0, 0);
      add(P, 'earL', -0.2 * b, 0, 0.15 * b); add(P, 'earR', -0.2 * b, 0, -0.15 * b);
      if (barkT > 0.7) barkT = -1;
    }
    // head tilt "hmm?" when an answer was wrong
    if (oopsT >= 0) {
      oopsT += dt;
      const k = Math.sin(Math.min(1, oopsT / 1.2) * Math.PI);
      add(P, 'head', 0.12 * k, 0, 0.45 * k); add(P, 'neck', 0.05 * k, 0, 0.1 * k);
      add(P, 'earL', 0.25 * k, 0, 0.1 * k); add(P, 'earR', 0.25 * k, 0, -0.1 * k);
      if (oopsT > 1.2) oopsT = -1;
    }
    // mouth moves while the game voice is talking
    if (barkT < 0 && talkFn && talkFn()) { talkPh += dt * 13; jaw += 0.1 * (0.5 + 0.5 * Math.sin(talkPh)); }
    add(P, 'jaw', jaw, 0, 0);
  
    for (const n of POSE_BONES) {
      tmpE.set(P[n][0], P[n][1], P[n][2]);
      bones[n].quaternion.setFromEuler(tmpE);
    }
  
    // breathing (faster after walking) and blinking
    breath.value = 0.0035 * Math.sin(t * (2.2 + W.walk * 2.5));
    blinkT -= dt;
    if (blinkT < 0) { blink = 1; blinkT = 2.5 + Math.random() * 3.5; }
    blink = Math.max(0, blink - dt * 7);
    const lid = 1 - Math.sin(blink * Math.PI) * 0.9;
    eyes.forEach((e) => e.scale.set(1, lid, 1));
  
    // keep the lowest paw (or bottom) on the ground
    bones.root.position.set(0, 0, 0);
    bones.root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const [b, off] of contacts) {
      tmpV.set(...off);
      bones[b].localToWorld(tmpV);
      minY = Math.min(minY, tmpV.y);
    }
    bones.root.position.y = -minY;
    // happy: jump and spin all the way round
    let spin = 0;
    if (spinT >= 0) {
      spinT += dt;
      const u = Math.min(1, spinT / 0.9);
      bones.root.position.y += 0.13 * Math.sin(u * Math.PI);
      spin = Math.PI * 2 * (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
      if (u >= 1) spinT = -1;
    }
    dog.rotation.y = (view === 'buddy' ? 0.55 + 0.3 * Math.sin(t * 0.45) : 0) + spin;
  }
  
  // =====================================================================
  // 9. Woof sound + interaction
  // =====================================================================
  let ac = null;
  function woof() {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const one = (when, pitch) => {
      const t = ac.currentTime + when;
      const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(pitch * 1.7, t);
      o.frequency.exponentialRampToValueAtTime(pitch, t + 0.05);
      o.frequency.exponentialRampToValueAtTime(pitch * 0.75, t + 0.17);
      f.type = 'lowpass'; f.frequency.value = 1700; f.Q.value = 5;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(f).connect(g).connect(ac.destination);
      o.start(t); o.stop(t + 0.2);
    };
    one(0.03, 420); one(0.30, 390); // puppy-high yips
  }
  function bark() { barkT = 0; woof(); }

  // =====================================================================
  // 10. Mounting into a page, loop, clicks
  // =====================================================================
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let downAt = null, container = null, ro = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const bb = new THREE.Box3();
    for (const n of ['chest', 'spine', 'pelvis', 'head', 'neck']) { bones[n].getWorldPosition(tmpV); bb.expandByPoint(tmpV); }
    bb.expandByScalar(0.11);
    if (ray.ray.intersectsBox(bb)) { if (view === 'buddy') { spinT = 0; bark(); } else bark(); }
  });

  function resize() {
    if (!container) return;
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const clock = new THREE.Clock();
  let simT = 0, perfFrames = 0, perfTime = 0, perfDone = false;
  function frame() {
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.05);
    // slow computer? after a few seconds under ~40 fps, draw every other fur layer
    if (!perfDone && simT > 1) {
      perfFrames++; perfTime += raw;
      if (perfTime > 3) { perfDone = true; if (perfFrames / perfTime < 40) shells.forEach((m) => { if (m.userData.level % 2) m.visible = false; }); }
    }
    simT += dt;
    animate(simT, dt);
    controls.update();
    renderer.render(scene, camera);
  }

  return {
    mount(el) {
      if (ro) ro.disconnect();
      container = el;
      el.appendChild(renderer.domElement);
      ro = new ResizeObserver(resize); ro.observe(el);
      resize();
      clock.getDelta();
      renderer.setAnimationLoop(frame);
    },
    unmount() {
      renderer.setAnimationLoop(null);
      if (ro) ro.disconnect();
      renderer.domElement.remove();
      container = null;
    },
    setState, bark, setOutfit, setName, setBadge,
    // 'buddy': small fixed view for games (no dragging, he turns a little by himself); 'stage': full view
    setView(v) {
      view = v;
      if (v === 'buddy') {
        controls.enabled = false; controls.autoRotate = false;
        controls.target.set(0, 0.42, 0); camera.position.set(0, 0.56, 1.55);
      } else {
        controls.enabled = true; controls.autoRotate = spinWanted;
        controls.target.set(0, 0.34, 0.0); camera.position.set(1.12, 0.66, 1.48);
      }
      camera.lookAt(controls.target);
    },
    react(kind) { if (kind === 'happy') spinT = 0; else if (kind === 'oops') oopsT = 0; },
    talkingWhen(fn) { talkFn = fn; },
    outfit: () => current,
    setAutoRotate(on) { spinWanted = on; controls.autoRotate = on; },
    onStateChange(fn) { onState = fn; },
    // for automated screenshots
    _debug: { controls, camera, renderer, scene, W, step(t, dt = 1 / 30) { simT = t; animate(t, dt); controls.update(); renderer.render(scene, camera); } },
  };
}

let instance = null;
// Builds the puppy on first use (takes a second or two), then reuses it.
export function getPup() { return instance || (instance = build()); }
export const OUTFIT_IDS = ['none', 'fire', 'build', 'police'];
