const tongue = rigid('jaw', [0, 0.616, 0.405], sph(1), glossy('#d76877', 0.4));
tongue.scale.set(0.019, 0.006, 0.032);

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
  for (const [k, b] of [['stand', '#bStand'], ['walk', '#bWalk'], ['sit', '#bSit']]) $(b).classList.toggle('on', s === k);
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

