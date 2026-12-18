import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

/* ───────── Shared Helpers & Math ───────── */
export const $ = id => document.getElementById(id);
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const hash = (x, z) => {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const noise = (x, z) => {
  const i = Math.floor(x), j = Math.floor(z);
  const u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};
export const makeRng = (initial = 7331) => {
  let s = initial | 0;
  const rnd = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { rnd, rr: (a, b) => a + rnd() * (b - a) };
};
export const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
export const tex = (w, h, fn) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
export const glowT = tex(64, 64, g => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#fff');
  r.addColorStop(.25, 'rgba(255,255,255,.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
});
export const beamT = tex(64, 64, g => {
  const r = g.createLinearGradient(0, 0, 0, 64);
  r.addColorStop(0, '#fff');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = 'destination-in';
  const q = g.createLinearGradient(0, 0, 64, 0);
  q.addColorStop(0, 'rgba(0,0,0,0)');
  q.addColorStop(.5, '#000');
  q.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = q; g.fillRect(0, 0, 64, 64);
});
export const glow = (c, s, o = 1) => {
  const m = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowT, color: c, transparent: true, opacity: o,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  m.scale.setScalar(s);
  return m;
};
export const fmtTime = s => {
  const m = Math.floor(Math.max(0, s) / 60), q = Math.floor(Math.max(0, s) % 60);
  return String(m).padStart(2, '0') + ':' + String(q).padStart(2, '0');
};

/* ───────── Three.js Scene & Lights ───────── */
export const cv = $('c');
export const R = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
let dpr = Math.min(devicePixelRatio || 1, 1.75);
export const scene = new THREE.Scene();
export const cam = new THREE.PerspectiveCamera(58, 1, .2, 260);
scene.background = new THREE.Color(0x1a7d9a);
scene.fog = new THREE.FogExp2(0x1a7d9a, .0125);

export function resize() {
  R.setPixelRatio(dpr);
  R.setSize(innerWidth, innerHeight, false);
  cam.aspect = innerWidth / innerHeight;
  cam.fov = cam.aspect < 1 ? 70 : 58;
  cam.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

export const hemi = new THREE.HemisphereLight(0xc9f6ff, 0x3a6a66, 2.6);
export const sun = new THREE.DirectionalLight(0xfff0d0, 2);
sun.position.set(30, 90, 20);
export const lantern = new THREE.PointLight(0xffe2b0, 0, 46, 1.2);
export const flashLight = new THREE.SpotLight(0xfff3d4, 0, 75, Math.PI / 4.2, .55, 1.15);
export const flashTarget = new THREE.Object3D();
flashLight.target = flashTarget;
scene.add(hemi, sun, lantern, flashLight, flashTarget);

/* ───────── Character Models & Dual Animation (Swim / Walk) ───────── */
function smoothNormals(g) {
  const p = g.attributes.position, idx = g.index, sum = new Map(), n = new Float32Array(p.count * 3);
  const a = V(), b = V(), c = V();
  const key = i => p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
  const at = i => idx ? idx.getX(i) : i;
  for (let i = 0, m = idx ? idx.count : p.count; i < m; i += 3) {
    const q = [at(i), at(i + 1), at(i + 2)];
    a.fromBufferAttribute(p, q[0]);
    b.fromBufferAttribute(p, q[1]).sub(a);
    c.fromBufferAttribute(p, q[2]).sub(a);
    b.cross(c);
    for (const v of q) {
      const k = key(v), s = sum.get(k);
      s ? s.add(b) : sum.set(k, b.clone());
    }
  }
  for (let i = 0; i < p.count; i++) {
    const s = sum.get(key(i));
    if (s) a.copy(s).normalize().toArray(n, i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
}

const makeBody = () => {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  g.vel = V();
  g.tilt = 0;
  g.amp = 0;
  scene.add(g);
  return g;
};
export const me = makeBody();
export const pal = makeBody();

function dress(body, model, tint) {
  const inner = new THREE.Group();
  model.position.y -= 1.15;
  inner.add(model);
  body.add(inner);
  body.inner = inner;
  body.bones = {};
  body.rotation.set(0, 0, 0);
  inner.updateMatrixWorld(true);
  const iq = inner.getWorldQuaternion(new THREE.Quaternion()).invert();
  model.traverse(o => {
    if (o.isMesh) {
      o.frustumCulled = false;
      const s = [].concat(o.material)[0];
      o.material = new THREE.MeshLambertMaterial({
        map: s.map, color: tint, emissive: tint, emissiveMap: s.map, emissiveIntensity: .18,
      });
    }
    if (o.isBone) {
      body.bones[o.name.replace(/^mixamorig:?/, '')] = {
        b: o,
        q: o.quaternion.clone(),
        p: iq.clone().multiply(o.parent.getWorldQuaternion(new THREE.Quaternion())),
      };
    }
  });
}

const eu = new THREE.Euler(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
export function bend(body, name, x, y = 0, z = 0) {
  const o = body.bones?.[name];
  if (!o) return;
  qa.setFromEuler(eu.set(x, y, z));
  qb.copy(o.p).invert();
  o.b.quaternion.copy(qb).multiply(qa).multiply(o.p).multiply(o.q);
}

export function animateBody(b, t, dt, ph = 0, mode = 'swim') {
  const sp = b.vel.length();
  const hsp = Math.hypot(b.vel.x, b.vel.z);
  if (mode === 'walk') {
    const k = b.amp = lerp(b.amp, clamp(hsp / 9, 0, 1), 1 - Math.exp(-dt * 8));
    b.cyc = (b.cyc || ph) + dt * (1.8 + hsp * 1.15);
    const c = b.cyc;
    if (hsp > .5) {
      let d = Math.atan2(b.vel.x, b.vel.z) - b.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      b.rotation.y += d * (1 - Math.exp(-dt * 10));
    }
    b.rotation.z = lerp(b.rotation.z, 0, dt * 8);
    b.tilt = lerp(b.tilt, k * .14, 1 - Math.exp(-dt * 8));
    b.rotation.x = b.tilt;
    if (b.inner) b.inner.position.y = Math.abs(Math.sin(c)) * .08 * k;
    const sw = Math.sin(c), leg = .65 * k;
    bend(b, 'LeftUpLeg', sw * leg);
    bend(b, 'RightUpLeg', -sw * leg);
    bend(b, 'LeftLeg', Math.max(0, -sw) * .7 * k);
    bend(b, 'RightLeg', Math.max(0, sw) * .7 * k);
    bend(b, 'LeftFoot', 0);
    bend(b, 'RightFoot', 0);
    bend(b, 'LeftArm', -sw * .55 * k, 0, -1.05);
    bend(b, 'RightArm', sw * .55 * k, 0, 1.05);
    bend(b, 'LeftForeArm', -.25 - Math.max(0, sw) * .35 * k, 0, 0);
    bend(b, 'RightForeArm', -.25 - Math.max(0, -sw) * .35 * k, 0, 0);
    bend(b, 'Spine1', .06 * k, Math.sin(c) * .04 * k, 0);
    bend(b, 'Neck', -.05 * k);
    bend(b, 'Head', Math.sin(t * 1.1 + ph) * .04, Math.sin(t * .6 + ph) * .08 * (1 - k));
    return;
  }
  const k = b.amp = lerp(b.amp, clamp(sp / 9, 0, 1), 1 - Math.exp(-dt * 4));
  b.cyc = (b.cyc || ph) + dt * (2 + sp * .42);
  const c = b.cyc;
  if (hsp > .6) {
    let d = Math.atan2(b.vel.x, b.vel.z) - b.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    b.rotation.y += d * (1 - Math.exp(-dt * 6));
    b.rotation.z = lerp(b.rotation.z, clamp(-d * .7, -.6, .6), dt * 4);
  }
  const climb = sp > .5 ? Math.atan2(b.vel.y, hsp + .01) : 0;
  b.tilt = lerp(b.tilt, k * (1.32 - climb * .85), 1 - Math.exp(-dt * 5));
  b.rotation.x = b.tilt;
  if (b.inner) b.inner.position.y = Math.sin(t * 1.4 + ph) * .12 * (1 - k * .6);
  const kick = lerp(.22, .5, k), sw = Math.sin(c), st = Math.sin(c * .5);
  bend(b, 'LeftUpLeg', sw * kick - .05);
  bend(b, 'RightUpLeg', -sw * kick - .05);
  bend(b, 'LeftLeg', .25 + Math.max(0, Math.sin(c - 1.1)) * kick * 1.1);
  bend(b, 'RightLeg', .25 + Math.max(0, -Math.sin(c - 1.1)) * kick * 1.1);
  bend(b, 'LeftFoot', .5 * k);
  bend(b, 'RightFoot', .5 * k);
  const wide = .45 + st * .28;
  bend(b, 'LeftArm', .25 * k + st * .2, 0, wide);
  bend(b, 'RightArm', .25 * k + st * .2, 0, -wide);
  bend(b, 'LeftForeArm', -.25 + st * .15, 0, .12);
  bend(b, 'RightForeArm', -.25 + st * .15, 0, -.12);
  bend(b, 'Spine1', Math.sin(c - .6) * .06 * k, 0, 0);
  bend(b, 'Neck', -.3 * k);
  bend(b, 'Head', -.4 * k + Math.sin(t * .8 + ph) * .05, Math.sin(t * .5 + ph) * .12 * (1 - k));
}

/* ───────── Audio & Procedural SFX ───────── */
export let A = null, master = null, bus = null, coop = null, pads = [];
let muted = false;
const SET_KEY = 'great-person-settings-v1';
export const cfg = { vol: 1, sens: 1, invy: false };
try { Object.assign(cfg, JSON.parse(localStorage.getItem(SET_KEY) || '{}')); } catch { }
function saveCfg() { try { localStorage.setItem(SET_KEY, JSON.stringify(cfg)); } catch { } }

const targetGain = () => muted ? 0 : .34 * cfg.vol;
export function syncAudio() {
  if (A && master) master.gain.setTargetAtTime(targetGain(), A.currentTime, .08);
  $('wave').style.opacity = muted || cfg.vol <= 0 ? 0 : 1;
}

let ambientTimer = null;
export function audio() {
  if (A) return A.resume();
  const X = window.AudioContext || window.webkitAudioContext;
  if (!X) return;
  A = new X();
  master = A.createGain();
  master.gain.value = 0;
  master.gain.linearRampToValueAtTime(targetGain(), A.currentTime + 2.5);
  master.connect(A.destination);
  const del = A.createDelay(); del.delayTime.value = .48;
  const fb = A.createGain(); fb.gain.value = .42;
  del.connect(fb); fb.connect(del); del.connect(master);
  bus = A.createGain(); bus.connect(master); bus.connect(del);
  const osc = (f, out, v) => {
    const o = A.createOscillator(), g = A.createGain();
    o.frequency.value = f; g.gain.value = v;
    o.connect(g); g.connect(out); o.start();
    return { o, g };
  };
  pads = [110, 164.81, 220, 277.18].map((f, i) => {
    const p = osc(f, bus, .05);
    osc(.07 + i * .03, p.g.gain, .03);
    return p;
  });
  coop = A.createGain(); coop.gain.value = 0; coop.connect(bus);
  [329.63, 440, 493.88].forEach(f => osc(f, coop, .04));
  if (!ambientTimer) {
    ambientTimer = setInterval(() => {
      if (!paused && !document.hidden && activeWorld?.ambientNote !== false) {
        const scale = activeWorld?.scaleNotes || [440, 493.88, 554.37, 659.25, 739.99];
        const f = scale[Math.floor(Math.random() * scale.length)] * (Math.random() < .25 ? .5 : 1);
        note(f, .09, 3.0);
      }
    }, 2800);
  }
}

export function setChord(chord, vol = .05) {
  if (!A || !chord) return;
  chord.forEach((f, i) => {
    if (pads[i]) {
      pads[i].o.frequency.setTargetAtTime(f, A.currentTime, 1.4);
      pads[i].g.gain.setTargetAtTime(vol, A.currentTime, 1.0);
    }
  });
}

export function note(f, v = .14, d = 1.6, at = 0, type = 'sine') {
  if (!A || !bus) return;
  const o = A.createOscillator(), g = A.createGain(), t = A.currentTime + at;
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(v, t + .03);
  g.gain.exponentialRampToValueAtTime(.001, t + d);
  o.connect(g); g.connect(bus);
  o.start(t); o.stop(t + d + .1);
}
export const chime = L => L.forEach((f, i) => note(f, .16, 1.7, i * .12));

function noiseBurst(dur = .35, filterFreq = 800, q = 1, gain = .25) {
  if (!A || !master) return;
  const len = Math.floor(A.sampleRate * dur);
  const buf = A.createBuffer(1, len, A.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = A.createBufferSource(); src.buffer = buf;
  const flt = A.createBiquadFilter(); flt.type = 'bandpass'; flt.frequency.value = filterFreq; flt.Q.value = q;
  const g = A.createGain(); const t = A.currentTime;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(.001, t + dur);
  src.connect(flt); flt.connect(g); g.connect(master);
  src.start(t);
}

export const sfx = {
  wood() { note(155, .22, .14, 0, 'triangle'); note(210, .14, .1, .04, 'triangle'); },
  ignite() { noiseBurst(.55, 650, .8, .28); chime([293.66, 440, 587.33]); },
  extinguish() { noiseBurst(.7, 1400, 1.2, .34); note(95, .26, .6, 0, 'sawtooth'); },
  hit() { noiseBurst(.28, 360, .7, .42); note(72, .32, .38, 0, 'sawtooth'); },
  scream() {
    if (!A || !master) return;
    const t = A.currentTime;
    noiseBurst(1.15, 2100, 2.2, .45);
    for (const [f0, f1, tp] of [[680, 1180, 'sawtooth'], [715, 1240, 'square'], [180, 55, 'sawtooth']]) {
      const o = A.createOscillator(), g = A.createGain();
      o.type = tp;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + .28);
      o.frequency.exponentialRampToValueAtTime(f0 * .6, t + 1.1);
      g.gain.setValueAtTime(.001, t);
      g.gain.linearRampToValueAtTime(.22, t + .08);
      g.gain.exponentialRampToValueAtTime(.001, t + 1.15);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + 1.2);
    }
  },
  blast() { noiseBurst(.4, 900, 1.1, .3); chime([392, 587.33, 783.99, 1046.5]); },
  heartbeat() { note(58, .28, .22, 0, 'sine'); note(50, .18, .24, .16, 'sine'); },
  staticBuzz(amt = .2) { noiseBurst(.12, 3200, 1.4, .08 * amt); },
};

/* ───────── Messages, Markers & Controls ───────── */
let toastT = 0;
export function say(big, sub = '', d = 5) {
  const T = $('toast');
  T.children[0].textContent = big;
  T.children[1].textContent = sub;
  T.classList.add('on');
  toastT = d;
}

export const K = {};
export let jx = 0, jz = 0, yaw = Math.PI, pitch = -.08, boostB = false, hold = false, rise = 0;
export let dev = false;
let ignoreUnlock = false;

export function setView(y, p) { yaw = y; pitch = p; }
export function getInput() {
  return {
    jx, jz, yaw, pitch, boostB, hold, rise,
    mx: jx + (K.KeyD ? 1 : 0) - (K.KeyA ? 1 : 0),
    mz: jz + (K.KeyS || K.ArrowDown ? 1 : 0) - (K.KeyW || K.ArrowUp ? 1 : 0),
    jump: !!(K.Space || rise > 0),
    crouch: !!(K.KeyC || K.ControlLeft || rise < 0),
    sprint: !!(K.ShiftLeft || K.ShiftRight || boostB),
    act: !!(K.KeyE || hold),
  };
}

export function releasePointer() {
  if (document.pointerLockElement) {
    ignoreUnlock = true;
    document.exitPointerLock?.();
  }
}

function updateHelpText() {
  if (!activeWorld) return;
  $('keys').textContent = dev ? activeWorld.touchKeys : activeWorld.pcKeys;
}

function touchMode() {
  if (dev) return;
  dev = true;
  document.body.classList.add('touch');
  updateHelpText();
}

if (matchMedia('(pointer:coarse)').matches) touchMode();
addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') {
    touchMode();
    if (running) $('stick').hidden = false;
  }
}, true);
addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });

addEventListener('keydown', e => {
  if (e.repeat) { if (running) e.preventDefault(); return; }
  K[e.code] = 1;
  if (!running || e.target.tagName === 'INPUT') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && !paused) e.preventDefault();
  if (e.code === 'KeyF' && !paused) activeWorld?.onSonar?.();
  if ((e.code === 'KeyM' || e.key === 'm') && $('pausev').hidden && activeWorld?.hasMap) toggleMap();
  if (e.code === 'Escape') {
    if (!$('mapv').hidden) toggleMap();
    else if (!$('end').hidden) $('cont').onclick();
    else if ($('dead').hidden) togglePause();
  }
});
addEventListener('keyup', e => { K[e.code] = 0; });
addEventListener('blur', () => {
  for (const k in K) K[k] = 0;
  hold = boostB = false; rise = 0;
  if (running && !paused && $('mapv').hidden && $('end').hidden && $('dead').hidden && $('pausev').hidden) togglePause(true);
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== cv) {
    if (ignoreUnlock) { ignoreUnlock = false; return; }
    if (running && !paused && $('mapv').hidden && $('end').hidden && $('dead').hidden && $('pausev').hidden) togglePause(true);
  }
});

const ptr = {}, stick = $('stick');
cv.addEventListener('pointerdown', e => {
  if (!running || paused) return;
  const joy = e.pointerType !== 'mouse' && e.clientX < innerWidth * .45 && !Object.values(ptr).some(p => p.joy);
  ptr[e.pointerId] = { x: e.clientX, y: e.clientY, joy };
  try { cv.setPointerCapture(e.pointerId); } catch { }
  if (joy) {
    stick.classList.add('on');
    stick.style.left = e.clientX + 'px';
    stick.style.top = e.clientY + 'px';
    stick.style.bottom = 'auto';
    stick.firstChild.style.transform = '';
  } else if (e.pointerType === 'mouse' && !document.pointerLockElement) {
    try { cv.requestPointerLock()?.catch?.(() => { }); } catch { }
  }
});

const look = (dx, dy, k) => {
  const s = k * cfg.sens;
  yaw -= dx * s;
  pitch = clamp(pitch - dy * s * (cfg.invy ? -1 : 1), -1.25, 1.2);
};
addEventListener('pointermove', e => {
  if (document.pointerLockElement === cv) return look(e.movementX, e.movementY, .0026);
  const p = ptr[e.pointerId]; if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (p.joy) {
    const l = Math.max(1, Math.hypot(dx, dy) / 50);
    jx = dx / 50 / l; jz = dy / 50 / l;
    stick.firstChild.style.transform = `translate(${jx * 34}px,${jz * 34}px)`;
  } else {
    look(dx, dy, .0055);
    p.x = e.clientX; p.y = e.clientY;
  }
});
const drop = e => {
  if (ptr[e.pointerId]?.joy) {
    jx = jz = 0;
    stick.classList.remove('on');
    stick.style.left = stick.style.top = stick.style.bottom = '';
    stick.firstChild.style.transform = '';
  }
  delete ptr[e.pointerId];
};
addEventListener('pointerup', drop);
addEventListener('pointercancel', drop);

const press = (id, set) => {
  const b = $(id), up = () => { set(false); b.classList.remove('on'); };
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch { }
    set(true); b.classList.add('on');
  });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, up);
};
press('act', v => hold = v);
press('boost', v => boostB = v);
press('up', v => rise = v ? 1 : 0);
press('down', v => rise = v ? -1 : 0);
$('sonar').onclick = () => activeWorld?.onSonar?.();
$('mapb').onclick = () => toggleMap();
$('mapx').onclick = () => toggleMap();
$('mute').onclick = () => { muted = !muted; syncAudio(); };
$('cont').onclick = () => { $('end').hidden = true; paused = false; };

/* ───────── Settings & Pause ───────── */
$('vol').value = Math.round(cfg.vol * 100);
$('sens').value = Math.round(cfg.sens * 100);
$('invy').checked = !!cfg.invy;
syncAudio();
$('vol').oninput = e => { cfg.vol = +e.target.value / 100; if (cfg.vol > 0 && muted) muted = false; syncAudio(); saveCfg(); };
$('sens').oninput = e => { cfg.sens = +e.target.value / 100; saveCfg(); };
$('invy').onchange = e => { cfg.invy = e.target.checked; saveCfg(); };

export let running = false, paused = false, playT = 0, net = null;
export function setPaused(v) { paused = v; }
export function setPlayT(v) { playT = v; }
export function setNet(v) { net = v; }

export function togglePause(force) {
  if (!running) return;
  const pv = $('pausev'), open = force !== undefined ? force : pv.hidden;
  if (open && (!$('mapv').hidden || !$('end').hidden || !$('dead').hidden)) return;
  pv.hidden = !open;
  paused = open;
  if (open) {
    releasePointer();
    for (const k in K) K[k] = 0;
    hold = boostB = false; rise = 0;
    $('pstat').textContent = activeWorld?.getPauseStat?.() || `الوقت: ${fmtTime(playT)}`;
    $('phelp').textContent = $('keys').textContent;
  }
}
$('menub').onclick = () => togglePause();
$('resumeb').onclick = () => togglePause(false);
$('fullb').onclick = () => {
  if (window.pywebview?.api?.toggle_fullscreen) window.pywebview.api.toggle_fullscreen();
  else if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => { });
  else document.exitFullscreen?.().catch(() => { });
};

/* ───────── Map & Screen Pins ───────── */
export function toggleMap() {
  if (!activeWorld?.hasMap) return;
  const m = $('mapv');
  if (m.hidden && paused) return;
  m.hidden = !m.hidden;
  paused = !m.hidden;
  if (paused) {
    releasePointer();
    activeWorld.drawMap?.();
  }
}
$('map').onclick = e => {
  if (!activeWorld?.onMapClick) return;
  const b = $('map').getBoundingClientRect();
  const x = (e.clientX - b.left) / b.width * 900 - 450;
  const z = (e.clientY - b.top) / b.height * 900 - 450;
  activeWorld.onMapClick(x, z);
};
$('tofriend').onclick = () => activeWorld?.onToFriend?.();

const sv = V();
export function pin(m, tgt, near) {
  if (!tgt || flat(tgt, me.position) < near) { m.hidden = true; return; }
  sv.copy(tgt).project(cam);
  let x = sv.x, y = sv.y;
  if (sv.z > 1) {
    x = -x; y = -.8;
    const k = Math.max(Math.abs(x), .01);
    x = x / k * .86;
  }
  x = clamp(x, -.86, .86);
  y = clamp(y, -.7, .62);
  m.hidden = false;
  m.style.transform = `translate(${(x + 1) / 2 * innerWidth}px,${(1 - y) / 2 * innerHeight}px) translate(-50%,-50%)`;
  m.lastChild.textContent = Math.round(flat(tgt, me.position)) + ' م';
}

/* ───────── World Registry & Transitions ───────── */
const worlds = {};
let selectedId = 'sea';
export let activeWorld = null;
let loadedModel = false;

export function registerWorld(id, world) {
  worlds[id] = world;
}

export function getWorld(id) {
  return worlds[id];
}

export function selectWorld(id) {
  if (!worlds[id]) return;
  selectedId = id;
  if (activeWorld && activeWorld.id !== id) {
    activeWorld.unmount?.();
    activeWorld = null;
  }
  if (!activeWorld) {
    activeWorld = worlds[id];
    activeWorld.mount?.();
  }
  document.querySelectorAll('#wlist .wbtn').forEach(b => b.classList.toggle('on', b.dataset.w === id));
  const w = activeWorld;
  $('wtitle').textContent = w.title;
  $('wdesc').textContent = w.desc;
  $('duo').hidden = !w.supportsOnline;
  $('mapb').hidden = !w.hasMap;
  updateHelpText();
  refreshStartUI();
}

export function refreshStartUI() {
  if (!activeWorld) return;
  const save = activeWorld.loadSave?.();
  const has = !!save && activeWorld.hasSaveProgress?.(save);
  $('go').textContent = loadedModel ? (has ? 'كمّل' : 'ابدأ') : $('go').textContent;
  $('fresh').hidden = !has;
  delete $('fresh').dataset.sure;
  $('fresh').textContent = 'ابدأ من جديد';
  const si = $('saveinfo');
  if (has) {
    si.hidden = false;
    si.textContent = activeWorld.formatSaveInfo(save);
  } else {
    si.hidden = true;
  }
}

export function showEndScreen({ title, stats, desc, nextLabel, onNext, showContinue = true }) {
  paused = true;
  releasePointer();
  $('endtitle').textContent = title;
  $('stats').textContent = stats;
  $('enddesc').textContent = desc;
  const nb = $('endnext');
  if (nextLabel && onNext) {
    nb.hidden = false;
    nb.textContent = nextLabel;
    nb.onclick = () => { $('end').hidden = true; onNext(); };
  } else {
    nb.hidden = true;
    nb.onclick = null;
  }
  $('cont').hidden = !showContinue;
  $('end').hidden = false;
}

export function showDeadScreen({ title, desc, onRetry }) {
  paused = true;
  releasePointer();
  $('deadtitle').textContent = title || 'طحت في الظلام';
  $('deaddesc').textContent = desc || 'عاود المحاولة من آخر صباح.';
  $('retryb').onclick = () => {
    $('dead').hidden = true;
    paused = false;
    onRetry?.();
  };
  $('dead').hidden = false;
}

export function transitionToWorld(nextId) {
  if (!worlds[nextId]) return;
  if (running) activeWorld?.store?.();
  releasePointer();
  for (const k in K) K[k] = 0;
  hold = boostB = false; rise = 0; jx = jz = 0;
  $('fade').style.opacity = 1;
  setTimeout(() => {
    $('end').hidden = true;
    $('dead').hidden = true;
    $('mapv').hidden = true;
    $('pausev').hidden = true;
    $('bosshud').hidden = true;
    $('fx').style.opacity = 0;
    $('fx').className = '';
    if (net?.room) { try { net.room.leave(); } catch { } net = null; }
    document.body.classList.remove('duo');
    $('room').hidden = true;
    selectWorld(nextId);
    activeWorld.reset?.(true);
    begin(true);
    setTimeout(() => { $('fade').style.opacity = 0; }, 120);
  }, 480);
}

export function goHome() {
  if (running) activeWorld?.store?.();
  releasePointer();
  if (net?.room) { try { net.room.leave(); } catch { } }
  net = null;
  try { history.replaceState(null, '', location.pathname); } catch { }
  running = false; paused = false;
  for (const k in K) K[k] = 0;
  hold = boostB = false; rise = 0; jx = jz = 0;
  document.body.classList.remove('duo');
  $('room').hidden = true; $('tofriend').hidden = true; $('nmsg').textContent = '';
  $('top').hidden = true; document.querySelector('.pad').hidden = true;
  $('stick').hidden = true; $('mark').hidden = true; $('fmark').hidden = true; $('act').hidden = true;
  $('mapv').hidden = true; $('pausev').hidden = true; $('end').hidden = true; $('dead').hidden = true;
  $('bosshud').hidden = true; $('surv').hidden = true;
  $('fx').style.opacity = 0; $('fx').className = '';
  flashLight.intensity = 0;
  activeWorld?.reset?.();
  refreshStartUI();
  $('solo').hidden = false; $('net').hidden = true;
  $('start').hidden = false;
}
$('homeb').onclick = goHome;
$('endhome').onclick = goHome;
$('deadhome').onclick = goHome;

let fresh = false;
export function begin(isFresh = false) {
  audio();
  running = true;
  paused = false;
  if (!isFresh && !fresh) {
    const s = activeWorld?.loadSave?.();
    if (s) activeWorld?.restore?.(s);
  }
  fresh = false;
  $('start').hidden = true;
  $('top').hidden = false;
  document.querySelector('.pad').hidden = false;
  if (dev) $('stick').hidden = false;
  $('mapb').hidden = !activeWorld?.hasMap;
  activeWorld?.onBegin?.();
}

$('go').onclick = () => begin(false);
$('fresh').onclick = e => {
  if (e.target.dataset.sure) {
    activeWorld?.reset?.(true);
    fresh = true;
    begin(true);
    activeWorld?.store?.();
  } else {
    e.target.dataset.sure = 1;
    e.target.textContent = 'متأكد؟ التقدم متاعك يتمسح';
  }
};
$('wlist').onclick = e => {
  const b = e.target.closest('.wbtn');
  if (!b) return;
  selectWorld(b.dataset.w);
};

/* ───────── Main Loop & Character Boot ───────── */
let time = 0, last = 0, slow = 0, frames = 0, saveT = 0, lastTimeTxt = '';
const camT = V(), camP = V();
export { camT, camP };

function step(dt) {
  if (!paused || net) {
    time += dt;
    if (running) {
      playT += dt;
      const tt = fmtTime(playT);
      if (tt !== lastTimeTxt) { lastTimeTxt = tt; $('timetxt').textContent = tt; }
      if ((saveT += dt) > 6) { saveT = 0; activeWorld?.store?.(); }
      if (toastT > 0 && (toastT -= dt) <= 0) $('toast').classList.remove('on');
    }
    activeWorld?.step?.(dt, time, running, paused);
  }
  R.render(scene, cam);
}

function loop(n) {
  requestAnimationFrame(loop);
  const d = (n - last) / 1000;
  last = n;
  step(clamp(d, .001, .05));
  if (running && !paused && d < .3) {
    slow += d;
    if (++frames === 90) {
      if (slow / 90 > 1 / 38 && dpr > .8) { dpr = Math.max(.8, dpr * .82); resize(); }
      slow = frames = 0;
    }
  }
}

async function loadCharacter() {
  const r = await fetch('character.json');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const rd = r.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); got += value.length;
    $('go').textContent = 'قاعد يتحمّل… ' + (got / 1048576).toFixed(1) + ' MB';
  }
  const s = atob(JSON.parse(await new Blob(parts).text()).fbx), u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return new FBXLoader().parse(u.buffer, '');
}

export function startApp(defaultWorld = 'sea') {
  selectWorld(defaultWorld);
  loadCharacter().then(m => {
    const box = new THREE.Box3().setFromObject(m), k = 2.3 / (box.max.y - box.min.y);
    m.scale.multiplyScalar(k);
    m.traverse(o => { if (o.isMesh && !o.geometry.attributes.normal) smoothNormals(o.geometry); });
    const two = cloneSkinned(m);
    dress(me, m, 0xffffff);
    dress(pal, two, 0xffb394);
  }).catch(e => {
    console.error('character', e);
    for (const [b, c] of [[me, 0xf4efe2], [pal, 0xff8465]]) {
      b.inner = new THREE.Group();
      b.inner.add(new THREE.Mesh(new THREE.CapsuleGeometry(.45, 1.2, 6, 14), lam(c)));
      b.add(b.inner);
    }
  }).finally(() => {
    loadedModel = true;
    $('go').disabled = false;
    $('duo').disabled = $('make').disabled = $('joinb').disabled = false;
    refreshStartUI();
  });
  requestAnimationFrame(loop);
}

window.game = {
  get activeWorld() { return activeWorld; },
  get net() { return net; },
  me, pal, R, cam, K,
  step, goHome, togglePause, selectWorld, transitionToWorld,
  set view(v) { [yaw, pitch] = v; },
};
