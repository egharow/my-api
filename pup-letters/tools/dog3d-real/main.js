// Realistic 3D dog viewer. Built into ../../dog-3d-real.html by build.sh.
// The dog model is NOT included: the parent picks the .glb file once and it is
// remembered in this browser (IndexedDB). The model's license does not allow
// redistributing it, so it must never be committed to the repo.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdcecf7);
scene.fog = new THREE.Fog(0xdcecf7, 8, 30);

const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;
controls.autoRotate = true;
controls.autoRotateSpeed = 1.6; // about 37 seconds per full turn
controls.maxPolarAngle = Math.PI * 0.49;
let resumeTimer = 0;
controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(resumeTimer); });
controls.addEventListener('end', () => {
  resumeTimer = setTimeout(() => { controls.autoRotate = $('#spin').checked; }, 3000);
});

scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a60, 1.3));
const sun = new THREE.DirectionalLight(0xfff3e0, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight(0xcfe3ff, 1.0);
scene.add(rim);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(1, 96),
  new THREE.MeshStandardMaterial({ color: 0xb9d99a, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- model + animations ----------
let model = null, mixer = null, clips = {}, current = null, state = 'idle', size = 1;

// Find a clip by trying several name patterns in order.
function find(all, tests) {
  for (const t of tests) {
    const c = all.find((a) => t.test(a.name.replace(/^.*[|:]/, '').trim()));
    if (c) return c;
  }
  return null;
}

function setup(gltf) {
  if (model) scene.remove(model);
  model = gltf.scene;
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // skinned meshes can be culled wrongly while animating
    }
  });

  // Center the dog on the ground and frame the camera around it.
  const box = new THREE.Box3().setFromObject(model);
  const s = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  scene.add(model);
  size = Math.max(s.x, s.y, s.z);

  ground.scale.setScalar(size * 1.6);
  controls.target.set(0, s.y * 0.45, 0);
  camera.position.set(size * 1.15, s.y * 0.85, size * 1.45);
  camera.near = size / 100; camera.far = size * 60; camera.updateProjectionMatrix();
  controls.minDistance = size * 0.6; controls.maxDistance = size * 5;
  scene.fog.near = size * 4; scene.fog.far = size * 14;
  sun.position.set(size * 1.5, size * 3, size * 1.2);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -size; sc.right = sc.top = size; sc.near = size * 0.1; sc.far = size * 8;
  sc.updateProjectionMatrix();
  rim.position.set(-size * 2, size * 1.5, -size * 2);

  mixer = new THREE.AnimationMixer(model);
  const all = gltf.animations;
  clips = {
    idle: find(all, [/^idle$/i, /^idle/i, /stand/i, /survey/i]) || all[0] || null,
    walk: find(all, [/^walk$/i, /walk/i, /trot/i]),
    sit: find(all, [/^sit$/i, /^sit(?!.*idle)/i]),
    sitIdle: find(all, [/sit.?idle/i]),
    bark: find(all, [/^bark$/i, /bark/i]),
  };
  for (const [k, btn] of Object.entries({ idle: '#bIdle', walk: '#bWalk', sit: '#bSit', bark: '#bBark' })) {
    $(btn).disabled = !clips[k] && !(k === 'sit' && clips.sitIdle) && k !== 'bark';
  }
  mixer.addEventListener('finished', onFinished);
  play('idle');
  $('#pick').hidden = true;
  $('#ui').hidden = false;
  $('#clipnames').textContent = all.map((a) => a.name).join(', ') || 'none';
}

function action(clip, once) {
  const a = mixer.clipAction(clip);
  a.reset();
  a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
  a.clampWhenFinished = !!once;
  return a;
}

function fadeTo(a, t = 0.35) {
  if (current && current !== a) current.fadeOut(t);
  a.enabled = true;
  a.setEffectiveWeight(1);
  a.fadeIn(t).play();
  current = a;
}

function play(name) {
  if (!mixer) return;
  if (name === 'idle' && clips.idle) { state = 'idle'; fadeTo(action(clips.idle)); }
  else if (name === 'walk' && clips.walk) { state = 'walk'; fadeTo(action(clips.walk)); }
  else if (name === 'sit') {
    if (state === 'sit') return;
    state = 'sit';
    if (clips.sit) fadeTo(action(clips.sit, true));
    else if (clips.sitIdle) fadeTo(action(clips.sitIdle));
  } else if (name === 'bark') {
    woof();
    if (clips.bark) { fadeTo(action(clips.bark, true), 0.2); state = state === 'sit' ? 'sitBark' : 'bark'; }
  }
  for (const [k, b] of [['idle', '#bIdle'], ['walk', '#bWalk'], ['sit', '#bSit']]) {
    $(b).classList.toggle('on', state === k || (k === 'sit' && state === 'sitBark'));
  }
}

function onFinished(e) {
  if (e.action !== current) return;
  if (state === 'sit' && clips.sitIdle && current.getClip() === clips.sit) fadeTo(action(clips.sitIdle), 0.25);
  else if (state === 'sitBark') { state = 'idle'; play('sit'); }
  else if (state === 'bark') play('idle');
}

// ---------- woof sound (made with Web Audio, no files) ----------
let ac = null;
function woof() {
  ac = ac || new (window.AudioContext || window.webkitAudioContext)();
  const bark = (when, pitch) => {
    const t = ac.currentTime + when;
    const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(pitch * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(pitch, t + 0.05);
    o.frequency.exponentialRampToValueAtTime(pitch * 0.7, t + 0.18);
    f.type = 'lowpass'; f.frequency.value = 1400; f.Q.value = 4;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(f).connect(g).connect(ac.destination);
    o.start(t); o.stop(t + 0.22);
  };
  bark(0.05, 230);
  bark(0.32, 210);
}

// ---------- clicking the dog makes him bark ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!model || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  // Skinned meshes raycast against their bind pose, so test the animated bounding box instead.
  const box = new THREE.Box3().setFromObject(model, true);
  if (ray.ray.intersectsBox(box)) play('bark');
});

// ---------- loading + remembering the model file ----------
const DB = 'dog3dReal', STORE = 'files', KEY = 'dog';
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function saveBuf(buf) {
  const d = await db();
  return new Promise((res) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(buf, KEY); t.oncomplete = res; t.onerror = res; });
}
async function loadBuf() {
  const d = await db();
  return new Promise((res) => { const r = d.transaction(STORE).objectStore(STORE).get(KEY); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); });
}
async function forget() {
  const d = await db();
  return new Promise((res) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete(KEY); t.oncomplete = res; });
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
function parse(buf) {
  return new Promise((res, rej) => loader.parse(buf, '', res, rej));
}

function msg(t, bad) { const m = $('#msg'); m.textContent = t; m.classList.toggle('bad', !!bad); }

async function useFile(file) {
  if (!file) return;
  if (!/\.glb$/i.test(file.name)) { msg('Please choose the .glb file (not the .fbx or .blend).', true); return; }
  msg('Loading ' + file.name + ' …');
  try {
    const buf = await file.arrayBuffer();
    setup(await parse(buf));
    msg('');
    saveBuf(buf);
  } catch (err) {
    msg('Could not open that file: ' + (err && err.message || err), true);
  }
}

$('#file').addEventListener('change', (e) => useFile(e.target.files[0]));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); useFile(e.dataTransfer.files[0]); });

$('#bIdle').onclick = () => play('idle');
$('#bWalk').onclick = () => play('walk');
$('#bSit').onclick = () => play('sit');
$('#bBark').onclick = () => play('bark');
$('#spin').onchange = (e) => { controls.autoRotate = e.target.checked; };
$('#bChange').onclick = async () => { await forget(); location.reload(); };

(async () => {
  try {
    const buf = await loadBuf();
    if (buf) { msg('Loading your dog …'); setup(await parse(buf)); msg(''); }
  } catch (e) { msg(''); }
})();

// ---------- render loop ----------
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (mixer) mixer.update(dt);
  controls.update();
  renderer.render(scene, camera);
});

// Hook for automated screenshots.
window.__dog = { play, setup, parse, controls, camera, renderer, get state() { return state; }, get clips() { return clips; } };
