import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

/* ───────── Tuning: change these numbers to make the game longer or shorter ───────── */
const REGIONS = [
  { name: 'جنينة المرجان', need: 0,  base: 4,   fog: 0x1b86a0, sand: 0xe6cfa0, chord: [110, 164.81, 220, 277.18] },
  { name: 'غابة الطحالب',  need: 0,  base: 0,   fog: 0x14766f, sand: 0xa9b87c, chord: [98, 146.83, 220, 246.94] },
  { name: 'مقبرة السفن',   need: 8,  base: -6,  fog: 0x2b6a86, sand: 0xb3a88c, chord: [87.31, 130.81, 220, 261.63], gift: 'هدية: دفعة التيار. شد Shift أو زر الدفعة باش تعوم أسرع.' },
  { name: 'وادي القناديل', need: 18, base: 2,   fog: 0x4a4a95, sand: 0x9a8fc0, chord: [103.83, 155.56, 207.65, 311.13], gift: 'هدية: النداء متاعك ولّى يوصل أبعد برشا.' },
  { name: 'الأعماق',       need: 30, base: -26, fog: 0x072b45, sand: 0x4d6a80, chord: [73.42, 110, 174.61, 220], gift: 'هدية: فانوس يضوّيلك الظلام.' },
];
const HUB = { name: 'قلب البحر', fog: 0x1a7d9a, sand: 0xdccaa2 };
const DOOR_NEED = 45;
const SPEED = 12, BOOST = 23;

/* ───────── Helpers ───────── */
const $ = id => document.getElementById(id);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2, SEC = TAU / 5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
let seed = 7331;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a);
const hash = (x, z) => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j); return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/* ───────── World shape: a centre plus five wedges, with ridges around locked ones ───────── */
const SIZE = 900, N = 225, CELL = SIZE / N, RING = 95, TOP = 78, YMAX = 53;
const where = (x, z) => {
  const r = Math.hypot(x, z); let a = Math.atan2(z, x); if (a < 0) a += TAU;
  const s = Math.min(4, Math.floor(a / SEC)), o = a - s * SEC;
  const lo = o < SEC / 2;
  return { r, s, da: Math.min(o, SEC - o) * r, nb: lo ? (s + 4) % 5 : (s + 1) % 5, mid: Math.abs(o - SEC / 2) * r };
};
const regionAt = (x, z) => { const w = where(x, z); return w.r < RING ? -1 : w.s; };
function rawHeight(x, z) {
  const w = where(x, z), R = REGIONS[w.s], Q = REGIONS[w.nb];
  const wob = (noise(x / 30 + 9, z / 30) - .5) * 14;
  const base = lerp((R.base + Q.base) / 2, R.base, smooth(0, 45, w.da));
  let h = (base + (noise(x / 70, z / 70) - .4) * 26 + (noise(x / 24, z / 24) - .5) * 7) * smooth(50, 130, w.r) + (noise(x / 9, z / 9) - .5) * 1.2;
  let wall = 0;
  if (R.need || Q.need) wall = smooth(17, 6, w.da + wob * .5) * smooth(RING - 16, RING - 4, w.r);
  if (R.need) wall = Math.max(wall, smooth(13, 5, Math.abs(w.r - RING - 4)) * smooth(10, 17, w.mid));
  wall = Math.max(wall, smooth(398, 418, w.r + wob));
  return h + (TOP + wob - h) * wall;
}
const H = new Float32Array((N + 1) * (N + 1));
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = rawHeight(i * CELL - SIZE / 2, j * CELL - SIZE / 2);
function ground(x, z) {
  const u = clamp((x + SIZE / 2) / CELL, 0, N - .001), v = clamp((z + SIZE / 2) / CELL, 0, N - .001);
  const i = Math.floor(u), j = Math.floor(v), k = j * (N + 1) + i;
  return lerp(lerp(H[k], H[k + 1], u - i), lerp(H[k + N + 1], H[k + N + 2], u - i), v - j);
}
function level(x, z, R) { // flatten a clearing for a point of interest
  const y = ground(x, z), c = Math.ceil(R * 2 / CELL), ci = Math.round((x + SIZE / 2) / CELL), cj = Math.round((z + SIZE / 2) / CELL);
  for (let j = cj - c; j <= cj + c; j++) for (let i = ci - c; i <= ci + c; i++) {
    if (i < 0 || j < 0 || i > N || j > N) continue;
    const d = Math.hypot(i * CELL - SIZE / 2 - x, j * CELL - SIZE / 2 - z), k = j * (N + 1) + i;
    H[k] = lerp(y, H[k], smooth(R, R * 1.8, d));
  }
  return y;
}

/* ───────── Choosing where everything hides ───────── */
const sites = [];
function pick(s, sep = 42, from) {
  for (let n = 0; n < 4000; n++) {
    const a = (s + rnd()) * SEC, r = Math.sqrt(rr((REGIONS[s].need ? 125 : 85) ** 2, 372 ** 2));
    const x = Math.cos(a) * r, z = Math.sin(a) * r, w = where(x, z);
    if (w.da < 34 || ground(x, z) > 24) continue;
    const relax = sep * (1 - n / 5000);
    if (sites.some(q => Math.hypot(q.x - x, q.z - z) < relax)) continue;
    if (from && Math.hypot(from.x - x, from.z - z) > 130) continue;
    const p = { x, z, s }; sites.push(p); return p;
  }
  throw new Error('no site in region ' + s);
}
const shrines = REGIONS.map((_, s) => {
  const a = (s + .5) * SEC, p = { x: Math.cos(a) * 215, z: Math.sin(a) * 215, s }; sites.push(p); p.y = level(p.x, p.z, 11); return p;
});
const KINDS = ['grotto', 'grotto', 'spire', 'thicket', 'clam', 'clam', 'plates', 'plates', 'fish', 'rings', 'dig', 'dig'];
const SWAP = { 2: { grotto: 'wreck', thicket: 'wreck' }, 3: { thicket: 'spire' }, 4: { thicket: 'grotto' } };
const pearls = [];
REGIONS.forEach((_, s) => KINDS.forEach((k, i) => {
  let kind = SWAP[s]?.[k] || k, p;
  if (s === 0 && i === 0) { kind = 'free'; p = { x: 24, z: 46, s }; sites.push(p); } else p = pick(s);
  p.y = level(p.x, p.z, { plates: 14, wreck: 18, grotto: 11, free: 2 }[kind] || 7);
  pearls.push({ id: pearls.length, kind, ...p, got: false, ready: ['grotto', 'spire', 'thicket', 'wreck', 'free'].includes(kind), ang: rr(0, TAU), ph: rr(0, 9) });
}));

/* ───────── Scene ───────── */
const R = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
let dpr = Math.min(devicePixelRatio || 1, 1.75);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, 1, .2, 240);
scene.background = new THREE.Color(HUB.fog); scene.fog = new THREE.FogExp2(HUB.fog, .0125);
function resize() { R.setPixelRatio(dpr); R.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.fov = cam.aspect < 1 ? 70 : 58; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const hemi = new THREE.HemisphereLight(0xc9f6ff, 0x3a6a66, 2.6), sun = new THREE.DirectionalLight(0xfff0d0, 2);
sun.position.set(30, 90, 20); scene.add(hemi, sun);
const lantern = new THREE.PointLight(0xffe2b0, 0, 46, 1.2); scene.add(lantern);

const uT = { value: 0 }, uCa = { value: 1 };
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const groundMat = lam(0xffffff, { vertexColors: true });
groundMat.onBeforeCompile = s => {
  s.uniforms.uT = uT; s.uniforms.uCa = uCa;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW;uniform float uT,uCa;
float caus(vec2 p){vec2 i=p;float c=1.;for(int n=0;n<3;n++){float t=uT*.5*(1.-3.5/float(n+1));i=p+vec2(cos(t-i.x)+sin(t+i.y),sin(t-i.y)+cos(t+i.x));c+=1./length(vec2(p.x/(sin(i.x+t)/.012),p.y/(cos(i.y+t)/.012)));}c/=3.;c=1.17-pow(c,1.4);return pow(abs(c),8.);}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
float cc=min(caus(mod(vW.xz*.22,6.2831)-250.),1.4);diffuseColor.rgb*=1.+cc*.55*uCa;`);
};
const tmpC = new THREE.Color();
function groundColor(x, z, y, slope) {
  const w = where(x, z), c = new THREE.Color(REGIONS[w.s].sand);
  c.lerp(tmpC.set(REGIONS[w.nb].sand), .5 * smooth(40, 0, w.da)).lerp(tmpC.set(HUB.sand), smooth(120, 70, w.r));
  c.lerp(tmpC.set(w.s === 4 ? 0x1d3346 : w.s === 3 ? 0x564a86 : 0x47706f), smooth(.55, 1.3, slope));
  return c.multiplyScalar(.86 + noise(x / 6, z / 6) * .28);
}
(function terrain() {
  const K = 9, M = N / K, hx = (i, j) => H[clamp(j, 0, N) * (N + 1) + clamp(i, 0, N)];
  for (let cj = 0; cj < K; cj++) for (let ci = 0; ci < K; ci++) {
    const p = [], n = [], c = [], ix = [];
    for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) {
      const gi = ci * M + i, gj = cj * M + j, x = gi * CELL - SIZE / 2, z = gj * CELL - SIZE / 2, y = hx(gi, gj);
      const dx = (hx(gi + 1, gj) - hx(gi - 1, gj)) / (2 * CELL), dz = (hx(gi, gj + 1) - hx(gi, gj - 1)) / (2 * CELL), l = Math.hypot(dx, 1, dz);
      p.push(x, y, z); n.push(-dx / l, 1 / l, -dz / l); groundColor(x, z, y, Math.hypot(dx, dz)).toArray(c, c.length);
      if (i < M && j < M) { const k = j * (M + 1) + i; ix.push(k, k + M + 1, k + 1, k + 1, k + M + 1, k + M + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setIndex(ix);
    [['position', p], ['normal', n], ['color', c]].forEach(([a, d]) => g.setAttribute(a, new THREE.Float32BufferAttribute(d, 3)));
    scene.add(new THREE.Mesh(g, groundMat));
  }
})();

/* ───────── Instanced scenery, split in cells so far away parts are skipped ───────── */
const obj = new THREE.Object3D();
function scatter(geo, mat, list) {
  const cells = {};
  list.forEach(o => (cells[Math.floor(o.x / 110) + ',' + Math.floor(o.z / 110)] ||= []).push(o));
  Object.values(cells).forEach(L => {
    const m = new THREE.InstancedMesh(geo, mat, L.length);
    L.forEach((o, i) => {
      obj.position.set(o.x, o.y, o.z); obj.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
      Array.isArray(o.s) ? obj.scale.set(...o.s) : obj.scale.setScalar(o.s); obj.updateMatrix(); m.setMatrixAt(i, obj.matrix);
      m.setColorAt(i, tmpC.set(o.c ?? 0xffffff));
    });
    m.computeBoundingSphere(); scene.add(m);
  });
}
function rockGeo(d) {
  const g = new THREE.IcosahedronGeometry(1, d), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = .78 + noise(x * 1.7 + y * 2.3 + 20, z * 1.7 - y * 1.3 + 20) * .45; p.setXYZ(i, x * k, y * k, z * k); }
  g.computeVertexNormals(); return g;
}
const colliders = new Map(), ck = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20);
function solid(x, z, r, y0, y1) { const c = { x, z, r, y0, y1 }; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const k = ck(x + a * 20, z + b * 20); (colliders.get(k) || colliders.set(k, []).get(k)).push(c); } }
const bigRocks = [], smallRocks = [], kelp = [], corals = [[], [], [], []], bulbs = [], grass = [];
const ROCK = [0x6f8f8c, 0x5d7f6c, 0x7c7f7c, 0x7a6fae, 0x35506a];
function rock(x, z, y, s, c, col = true) {
  const S = Array.isArray(s) ? s : [s, s * .8, s];
  bigRocks.push({ x, y, z, s: S, ry: rr(0, 6), c });
  if (col) solid(x, z, Math.max(S[0], S[2]) * .88, y - S[1] * .85, y + S[1] * .8);
}
const free = (x, z, d) => !sites.some(q => Math.hypot(q.x - x, q.z - z) < d);
const CORAL = [0xff7a6b, 0xffa24f, 0xf25f8a, 0xffd071, 0xb565d9, 0x4fc7b4];
for (let n = 0; n < 9000; n++) {
  const a = rr(0, TAU), r = Math.sqrt(rnd()) * 395, x = Math.cos(a) * r, z = Math.sin(a) * r, w = where(x, z), y = ground(x, z);
  if (r < 34 || y > 40 || Math.abs(ground(x + 2, z) - ground(x - 2, z)) > 4.5) continue;
  const s = r < RING ? 0 : w.s, t = rnd(), clump = noise(x / 26 + 50, z / 26 + 50);
  if (t < .035 && free(x, z, 17) && r > 60) { const k = rr(2, 6.5); rock(x, z, y + k * .2, [k, k * rr(.6, 1.3), k * rr(.8, 1.1)], ROCK[s]); continue; }
  if (t < .14) { smallRocks.push({ x, y, z, s: rr(.4, 1.4), ry: rr(0, 6), c: ROCK[s] }); continue; }
  if (!free(x, z, 5)) continue;
  if (s === 1 ? clump > .42 : t > .96) { if (s === 4 || s === 3) continue; kelp.push({ x, y: y - .3, z, s: [rr(.8, 1.5), rr(7, s === 1 ? 24 : 12), 1], ry: rr(0, 6), c: [0x3fae62, 0x7fae3a, 0x2a8f6a][n % 3] }); continue; }
  if (s === 4) { if (clump > .48) bulbs.push({ x, y, z, s: rr(.7, 2.2), ry: rr(0, 6), c: [0x58e6d2, 0x6fa8ff, 0xff9d7a][n % 3] }); continue; }
  if (s === 3) { if (clump > .5) bulbs.push({ x, y, z, s: rr(.6, 1.6), ry: rr(0, 6), c: [0xd59bff, 0x8fd0ff, 0xff9fd0][n % 3] }); else if (clump < .3) corals[n % 4].push({ x, y, z, s: rr(.8, 2), ry: rr(0, 6), c: [0x8f7be0, 0xc77bd6, 0x6f9be0][n % 3] }); continue; }
  if (clump > (s === 0 ? .42 : .62)) corals[n % 4].push({ x, y, z, s: rr(.8, s === 0 ? 2.8 : 1.5), ry: rr(0, 6), c: s === 2 ? [0xa98f78, 0x8fa39a, 0xd08a6a][n % 3] : CORAL[Math.floor(clump * 37 + (n % 2)) % 6] });
  else grass.push({ x, y, z, s: rr(.7, 1.8), ry: rr(0, 6), c: s === 1 ? 0x5fa84e : 0x58a58c });
}

/* ───────── Pearl hiding places ───────── */
const addMesh = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); scene.add(m); return m; };
const toMid = p => { const a = (p.s + .5) * SEC; return Math.atan2(Math.sin(a) * 245 - p.z, Math.cos(a) * 245 - p.x); };
const ringGeo = new THREE.TorusGeometry(4, .22, 8, 36), plateGeo = new THREE.CylinderGeometry(2.6, 2.9, .5, 28);
const domeGeo = new THREE.SphereGeometry(2.2, 20, 14), shellGeo = new THREE.SphereGeometry(2.4, 20, 8, 0, TAU, 0, Math.PI / 2);
{ const p = shellGeo.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + .07 * Math.cos(a * 14); p.setXYZ(i, p.getX(i) * k, p.getY(i) * .5 * k, p.getZ(i) * k); } shellGeo.computeVertexNormals(); }
const fishGeo = (() => { const b = new THREE.SphereGeometry(.5, 10, 7); b.scale(.45, .8, 1.4); const t = new THREE.ConeGeometry(.45, .8, 4); t.scale(.25, 1, 1); t.rotateX(Math.PI / 2); t.translate(0, 0, -.95); return mergeGeometries([b, t]); })();
function hull(x, y, z, ry) {
  const L = 17, g = new THREE.BufferGeometry(), p = [], ix = [], A = 26, B = 12;
  for (let i = 0; i <= A; i++) for (let j = 0; j <= B; j++) {
    const t = i / A * 2 - 1, w = 5.2 * Math.pow(1 - Math.pow(Math.abs(t), 3), .6) + .15, a = (j / B) * Math.PI;
    p.push(Math.cos(a) * w * (1 + .1 * Math.sin(a)), -Math.sin(a) * 5 * (1 - .35 * t * t) + t * t * 2.4, t * L);
  }
  for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) {
    const k = i * (B + 1) + j; if (hash(i * 7 + Math.round(x), j * 3) < .13 || (i > 13 && i < 17 && j < 6)) continue; ix.push(k, k + 1, k + B + 1, k + 1, k + B + 2, k + B + 1);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
  const G = new THREE.Group(), wood = lam(0x80614a, { side: THREE.DoubleSide, flatShading: true });
  G.add(new THREE.Mesh(g, wood));
  for (const [t, h, tilt] of [[-7, 17, .12], [5, 11, -.3]]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(.22, .42, h, 7), wood); m.position.set(0, h / 2 - 4, t); m.rotation.x = tilt; G.add(m); const y2 = new THREE.Mesh(new THREE.CylinderGeometry(.14, .14, 8, 6), wood); y2.rotation.z = Math.PI / 2 + .1; y2.position.set(0, h * .68 - 3, t + tilt * h * .3); G.add(y2); }
  for (let t = -13; t <= 13; t += 3.2) if (Math.abs(t - 3) > 3) { const b = new THREE.Mesh(new THREE.BoxGeometry(9.4 * Math.pow(1 - Math.pow(Math.abs(t / L), 3), .6), .3, .9), wood); b.position.set(0, .1 + (t / L) ** 2 * 2.4, t); G.add(b); }
  G.position.set(x, y + 4, z); G.rotation.set(0, ry, .24, 'YXZ'); scene.add(G);
}
for (const p of pearls) {
  const { x, y, z, s, ang } = p; p.pos = V(x, y + 1.6, z);
  if (p.kind === 'grotto') {
    for (let i = 0; i < 6; i++) if (i) { const a = ang + i * TAU / 6; rock(x + Math.cos(a) * 5.7, z + Math.sin(a) * 5.7, y + 1.8, [3.3, 4.8, 3.3], ROCK[s]); }
    rock(x, z, y + 8, [7.6, 2.4, 7.6], ROCK[s]);
  } else if (p.kind === 'spire') {
    const top = Math.min(YMAX - 5, y + rr(24, 34)), h = top - y;
    rock(x, z, y + h / 2 - 1, [4.6, h / 2 / .95, 4.6], ROCK[s]); rock(x + 4, z + 2, y + h * .2, [3.4, h * .33, 3.4], ROCK[s]); p.pos.y = top + 2.5;
  } else if (p.kind === 'thicket') {
    for (let i = 0; i < 60; i++) { const a = rr(0, TAU), r = 1.8 + Math.sqrt(rnd()) * 8; kelp.push({ x: x + Math.cos(a) * r, y: y - .3, z: z + Math.sin(a) * r, s: [1.6, rr(9, 17), 1], ry: rr(0, 6), c: [0x2c8f52, 0x5f9a2c][i % 2] }); }
  } else if (p.kind === 'wreck') hull(x, y, z, ang);
  else if (p.kind === 'clam') {
    const m = lam([0xff9c86, 0x8fcf9a, 0xc9a58a, 0xb59cff, 0x5fa5c9][s], { side: THREE.DoubleSide });
    const lo = addMesh(shellGeo, m, x, y + 1.1, z); lo.rotation.x = Math.PI; lo.rotation.y = -ang;
    const g = new THREE.Group(); g.position.set(x, y + 1.1, z); g.rotation.y = ang; p.lid = new THREE.Group(); p.lid.position.z = -2.2; const u = new THREE.Mesh(shellGeo, m); u.position.z = 2.2; p.lid.add(u); g.add(p.lid); scene.add(g); p.pos.y = y + 1.5;
  } else if (p.kind === 'plates') {
    p.pl = [-1, 1].map(k => { const a = V(x + Math.cos(ang) * 10 * k, y + .2, z + Math.sin(ang) * 10 * k); a.m = addMesh(plateGeo, lam(0x9fb8ac, { emissive: 0xffc98a, emissiveIntensity: .08 }), a.x, a.y, a.z); return a; });
    p.dome = addMesh(domeGeo, new THREE.MeshLambertMaterial({ color: 0x8fe6e0, transparent: true, opacity: .42, emissive: 0x2f9a9a, emissiveIntensity: .5, depthWrite: false }), x, y + 1.6, z); p.on = 0;
  } else if (p.kind === 'fish') {
    let q; for (let i = 0; i < 400 && !q; i++) { const a = rr(0, TAU), d = rr(60, 95), X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d, w = where(X, Z); if (w.s === s && w.da > 30 && w.r > 125 && w.r < 370 && free(X, Z, 14) && ground(X, Z) < 26) q = [X, Z]; }
    if (!q) { const a = toMid(p); q = [x + Math.cos(a) * 55, z + Math.sin(a) * 55]; }
    p.pos.set(q[0], ground(...q) + 1.6, q[1]); p.from = V(x, y + 4, z); p.fp = p.from.clone(); p.k = 0;
    p.fish = addMesh(fishGeo, new THREE.MeshLambertMaterial({ color: 0xffd27a, emissive: 0xffa43a, emissiveIntensity: .9 }), x, y + 4, z); p.fish.scale.setScalar(1.5);
  } else if (p.kind === 'rings') {
    const a = toMid(p); p.rings = [];
    for (let i = 0; i < 7; i++) { const d = i * 15, b = a + Math.PI / 2, o = Math.sin(i * 1.05) * 11, X = x + Math.cos(a) * d + Math.cos(b) * o, Z = z + Math.sin(a) * d + Math.sin(b) * o; let g = -99; for (let k = 0; k < 8; k++) g = Math.max(g, ground(X + Math.cos(k) * 6, Z + Math.sin(k) * 6)); p.rings.push(V(X, clamp(g + 7 + Math.sin(i * 1.3) * 3, -60, 47), Z)); }
    p.rings.forEach((v, i) => { const m = v.m = addMesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffe2b0, transparent: true, opacity: .25 }), v.x, v.y, v.z); m.lookAt(p.rings[Math.min(i + 1, 6)].clone().add(i === 6 ? v.clone().sub(p.rings[5]) : V(0, 0, 0))); });
    p.pos.copy(p.rings[6]); p.step = 0; p.time = 0;
  } else if (p.kind === 'dig') {
    p.mound = addMesh(new THREE.SphereGeometry(2.3, 16, 8, 0, TAU, 0, Math.PI / 2), lam(tmpC.set(REGIONS[s].sand).multiplyScalar(1.12).getHex()), x, y - .25, z); p.mound.scale.y = .42;
  }
}
/* scenery geometry */
const rockMat = lam(0xffffff, { flatShading: true });
scatter(rockGeo(2), rockMat, bigRocks); scatter(rockGeo(1), rockMat, smallRocks);
const sway = (mat, amt) => { mat.onBeforeCompile = s => { s.uniforms.uT = uT; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat ph=instanceMatrix[3].x*.21+instanceMatrix[3].z*.17;transformed.x+=sin(uT*.9+ph+position.y*3.)*position.y*${amt};transformed.z+=cos(uT*.7+ph+position.y*2.)*position.y*${amt};\n#endif`); }; mat.customProgramCacheKey = () => 'sway' + amt; return mat; };
const ribbon = (w, seg) => { const a = new THREE.PlaneGeometry(w, 1, 1, seg); a.translate(0, .5, 0); const p = a.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 - y * .75)); p.setZ(i, Math.sin(y * 16) * .12); } const b = a.clone(); b.rotateY(1.57); const g = mergeGeometries([a, b]), n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); return g; };
scatter(ribbon(.9, 10), sway(lam(0xffffff, { side: THREE.DoubleSide }), '1.1'), kelp);
scatter((() => { const L = []; for (let i = 0; i < 6; i++) { const g = new THREE.ConeGeometry(.07, 1 + (i % 3) * .35, 4); g.translate(0, .5, 0); g.rotateZ((i % 3 - 1) * .4); g.rotateY(i * 1.05); L.push(g); } return mergeGeometries(L); })(), sway(lam(0xffffff), '.18'), grass);
const cyl = (r0, r1, h, x, y, z, rz = 0, ry = 0) => { const g = new THREE.CylinderGeometry(r0, r1, h, 7); g.translate(0, h / 2, 0); g.rotateZ(rz); g.rotateY(ry); g.translate(x, y, z); return g; };
const branch = mergeGeometries([cyl(.14, .24, 1.2, 0, 0, 0), ...[0, 1, 2, 3, 4].flatMap(i => [cyl(.09, .14, 1.1, 0, .5 + i * .12, 0, .7, i * 1.26), cyl(.07, .1, .8, -Math.sin(.7) * 1.05 * Math.cos(i * 1.26), 1.3 + i * .12, Math.sin(.7) * 1.05 * Math.sin(i * 1.26), .15, i)])]);
const tubes = mergeGeometries([0, 1, 2, 3, 4, 5].map(i => cyl(.3, .18, .8 + (i * 37 % 5) * .28, Math.cos(i * 1.2) * .5, 0, Math.sin(i * 1.2) * .5, .12, i)));
const table = mergeGeometries([cyl(.2, .35, .9, 0, 0, 0), cyl(1.3, .4, .28, 0, .8, 0), cyl(.8, .25, .2, .5, 1.25, .2)]);
const brain = new THREE.SphereGeometry(.9, 14, 8); { const p = brain.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + .06 * Math.sin(p.getX(i) * 14) * Math.sin(p.getZ(i) * 14); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * .75 + .2, p.getZ(i) * k); } brain.computeVertexNormals(); }
[branch, tubes, table, brain].forEach((g, i) => scatter(g, lam(0xffffff), corals[i]));
const bulbStalk = mergeGeometries([cyl(.05, .12, 1.8, 0, 0, 0, .15), cyl(.05, .1, 1.2, .3, 0, .2, -.3)]), bulbHead = mergeGeometries([new THREE.SphereGeometry(.34, 10, 8).translate(-.27, 1.9, 0), new THREE.SphereGeometry(.22, 10, 8).translate(.65, 1.22, .2)]);
scatter(bulbStalk, lam(0x4c6f86), bulbs.map(b => ({ ...b, c: 0xffffff }))); scatter(bulbHead, new THREE.MeshBasicMaterial(), bulbs);

/* ───────── Glow, pearls, gates, shrines, the great door ───────── */
const tex = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const glowT = tex(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(.25, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
const beamT = tex(64, 64, g => { const r = g.createLinearGradient(0, 0, 0, 64); r.addColorStop(0, '#fff'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); g.globalCompositeOperation = 'destination-in'; const q = g.createLinearGradient(0, 0, 64, 0); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(.5, '#000'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); });
const glow = (c, s, o = 1) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); m.scale.setScalar(s); return m; };
const pearlGeo = new THREE.SphereGeometry(.55, 18, 14), pearlMat = new THREE.MeshLambertMaterial({ color: 0xfff1dc, emissive: 0xffd9b0, emissiveIntensity: .75 });
for (const p of pearls) { p.g = new THREE.Group(); p.halo = glow(0xffdcae, 4.5, .7); p.g.add(new THREE.Mesh(pearlGeo, pearlMat), p.halo); p.g.position.copy(p.pos); scene.add(p.g); }

const stone = lam(0xd9cdb0, { flatShading: true });
const pillar = (x, z, y, h, r) => { addMesh(new THREE.CylinderGeometry(r * .85, r, h, 10), stone, x, y + h / 2, z); addMesh(new THREE.BoxGeometry(r * 2.6, r * .7, r * 2.6), stone, x, y + h, z); addMesh(new THREE.BoxGeometry(r * 2.8, r, r * 2.8), stone, x, y, z); solid(x, z, r * 1.2, y - 2, y + h + 1); };
const gates = REGIONS.map((g, s) => {
  if (!g.need) return null;
  const a = (s + .5) * SEC, x = Math.cos(a) * RING, z = Math.sin(a) * RING, y = ground(x, z), px = -Math.sin(a), pz = Math.cos(a);
  for (const k of [-1, 1]) pillar(x + px * 9.5 * k - Math.cos(a) * 3, z + pz * 9.5 * k - Math.sin(a) * 3, y - 1, 24, 1.8);
  const lintel = addMesh(new THREE.BoxGeometry(3.4, 3, 26), stone, x - Math.cos(a) * 3, y + 24.5, z - Math.sin(a) * 3); lintel.rotation.y = -a;
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uT, k: { value: 1 }, c: { value: new THREE.Color(g.fog).lerp(new THREE.Color(0xffe2b0), .55) } }, vertexShader: 'varying vec2 v;void main(){v=uv*vec2(3.,9.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 v;uniform float uT,k;uniform vec3 c;void main(){float w=sin(v.x*4.+sin(v.y*2.+uT)*1.5)+sin(v.y*5.-uT*1.4+sin(v.x*3.));gl_FragColor=vec4(c*(.75+.25*w),k*(.55+.18*w)*smoothstep(6.6,4.2,v.y));}' });
  const mesh = addMesh(new THREE.PlaneGeometry(30, 92), m, x, y + 38, z); mesh.rotation.y = Math.PI / 2 - a;
  return { s, need: g.need, x, z, y, m, mesh, open: false, k: 1, pos: V(x, y + 8, z) };
});
for (const s of shrines) {
  addMesh(new THREE.CylinderGeometry(3.4, 4, 1, 8), stone, s.x, s.y + .3, s.z); addMesh(new THREE.CylinderGeometry(.9, 1.6, 7, 8), stone, s.x, s.y + 4, s.z); addMesh(new THREE.CylinderGeometry(1.8, .9, 1.2, 8), stone, s.x, s.y + 7.8, s.z); solid(s.x, s.z, 1.7, s.y - 1, s.y + 8.5);
  s.orb = addMesh(new THREE.OctahedronGeometry(1.3), new THREE.MeshLambertMaterial({ color: 0x56717a, emissive: 0xffc98a, emissiveIntensity: 0 }), s.x, s.y + 10.4, s.z); s.halo = glow(0xffc98a, 16, 0); s.halo.position.copy(s.orb.position); scene.add(s.halo);
  s.beam = addMesh(new THREE.CylinderGeometry(1.2, 1.2, 46, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd9a0, map: beamT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), s.x, s.y + 33, s.z); s.lit = false; s.pos = V(s.x, s.y + 4, s.z);
}
const doorY = ground(0, 0) + 13, doorP = V(0, doorY, 0);
addMesh(new THREE.TorusGeometry(13, 1.7, 10, 60), stone, 0, doorY, 0);
addMesh(new THREE.CylinderGeometry(19, 21, 1.6, 40), stone, 0, ground(0, 0) + .2, 0);
const doorM = gates[2].m.clone(); doorM.uniforms.uT = uT; doorM.uniforms.k.value = 1.1; doorM.uniforms.c.value.set(0x0d5064); addMesh(new THREE.CircleGeometry(12, 48), doorM, 0, doorY, 0);
const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(.42, 10, 8), new THREE.MeshBasicMaterial({ fog: false }), DOOR_NEED);
for (let i = 0; i < DOOR_NEED; i++) { const a = Math.PI / 2 - i / DOOR_NEED * TAU; obj.position.set(Math.cos(a) * 13, doorY + Math.sin(a) * 13, 1.65); obj.rotation.set(0, 0, 0); obj.scale.set(1, 1, 1); obj.updateMatrix(); lamps.setMatrixAt(i, obj.matrix); lamps.setColorAt(i, tmpC.set(0x33545c)); } scene.add(lamps);
for (let i = 0; i < 14; i++) { const a = (i + .5) / 14 * TAU; pillar(Math.cos(a) * 33, Math.sin(a) * 33, ground(Math.cos(a) * 33, Math.sin(a) * 33) - .6, [15, 15, 6, 15, 9, 15, 3][i % 7], 1.5); }

/* ───────── Boss: the sea creature follows the light ───────── */
const beacons = [0, 1, 2].map(i => { const a = Math.PI / 2 + .5 + i * TAU / 3, x = Math.cos(a) * 58, z = Math.sin(a) * 58, y = ground(x, z); addMesh(new THREE.CylinderGeometry(.8, 1.4, 9, 8), stone, x, y + 4, z); solid(x, z, 1.5, y - 1, y + 9); const orb = addMesh(new THREE.OctahedronGeometry(1.5), lam(0x56717a, { emissive: 0xffc98a, emissiveIntensity: 0 }), x, y + 11, z), halo = glow(0xffc98a, 18, 0); halo.position.copy(orb.position); scene.add(halo); return { i, x, z, y, orb, halo, lit: false, pos: V(x, y + 5, z) }; });
let bossN = 0, bossB = null;
const boss = new THREE.Group(), bossSeg = [], bossMat = lam(0x1d5f78, { emissive: 0x0b2f44, emissiveIntensity: .8 }), eyeM = new THREE.MeshBasicMaterial({ color: 0xff8465 });
for (let i = 0; i < 16; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(5.2 - i * .26, 14, 10), bossMat); m.position.set(70 + i * 4, 42, 0); boss.add(m); bossSeg.push(m); }
for (const k of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.8, 8, 6), eyeM); e.position.set(k * 2.4, 1.6, 4.6); bossSeg[0].add(e); }
boss.visible = false; scene.add(boss);
const bossD = V(0, 0, 0), bossT = V(0, 0, 0), warm = new THREE.Color(0xffc98a);
function bossStep(dt, t) {
  boss.visible = ended; if (!ended) return;
  const calm = bossN >= 3, H = bossSeg[0].position;
  if (calm) { const a = t * .06; bossT.set(Math.cos(a) * 40, ground(0, 0) + 20 + Math.sin(t * .3) * 2, Math.sin(a) * 40); }
  else if (bossB) { const a = t * .5; bossT.set(bossB.x + Math.cos(a) * 14, bossB.y + 20 + Math.sin(t) * 2, bossB.z + Math.sin(a) * 14); }
  else { const a = t * .12; bossT.set(Math.cos(a) * 75, 42 + Math.sin(t * .3) * 4, Math.sin(a) * 75); }
  bossD.subVectors(bossT, H); const dist = bossD.length() || 1; bossD.divideScalar(dist);
  H.addScaledVector(bossD, Math.min(dist, (calm ? 7 : bossB ? 16 : 11) * dt)); bossSeg[0].lookAt(H.x + bossD.x, H.y + bossD.y, H.z + bossD.z);
  for (let i = 1; i < bossSeg.length; i++) { const a = bossSeg[i - 1].position, b = bossSeg[i].position; bossD.subVectors(b, a); const l = bossD.length() || 1; b.copy(a).addScaledVector(bossD, (4.4 - i * .2) / l); }
  const k = 1 - Math.exp(-dt * 1.5); bossMat.emissive.lerp(calm ? warm : tmpC.set(0x0b2f44), k * (calm ? .4 : 1)); eyeM.color.lerp(tmpC.set(calm ? 0x3a2a2a : 0xff8465), k);
  for (const b of beacons) { b.orb.rotation.y = t * .6; b.orb.material.emissiveIntensity = lerp(b.orb.material.emissiveIntensity, b.lit ? 1.4 : 0, dt * 3); b.halo.material.opacity = lerp(b.halo.material.opacity, b.lit ? .8 : 0, dt * 3); }
}
function lightBeacon(b, quiet) {
  if (b.lit) return; b.lit = true; bossB = b; bossN++;
  if (quiet) return; chime([392, 523.25, 659.25]);
  say(bossN >= 3 ? 'الوحش هدأ' : 'الوحش يتبع الضو', bossN >= 3 ? 'تبع الضو ورقد حذا الباب الكبير. البحر ولّى في أمان.' : bossN + ' من 3 فوانيس', bossN >= 3 ? 10 : 5); hud(); store();
}

/* ───────── Living things ───────── */
const surface = addMesh(new THREE.PlaneGeometry(560, 560), new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { uT, c: { value: new THREE.Color() } }, vertexShader: 'varying vec2 v;varying vec2 l;void main(){vec4 w=modelMatrix*vec4(position,1.);v=w.xz;l=position.xy;gl_Position=projectionMatrix*viewMatrix*w;}', fragmentShader: 'varying vec2 v;varying vec2 l;uniform float uT;uniform vec3 c;void main(){vec2 p=v*.09;float w=sin(p.x+sin(p.y*1.3+uT*.6)*1.4)+sin(p.y*1.1-uT*.5+sin(p.x*1.7+uT*.4));float g=pow(max(0.,w*.5),3.);float f=exp(-dot(l,l)*.00012);gl_FragColor=vec4(mix(c,vec3(1.,.98,.9),.25+g*.75),f*(.35+g*.5));}' }), 0, 60, 0); surface.rotation.x = Math.PI / 2; surface.frustumCulled = false;
const rays = []; for (let i = 0; i < 18; i++) { const m = addMesh(new THREE.PlaneGeometry(9, 75), new THREE.MeshBasicMaterial({ map: beamT, color: 0xdffcff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }), 0, 0, 0); rays.push(m); }
const DUST = 420, dustP = new Float32Array(DUST * 3).map(() => Math.random() * 60), dustG = new THREE.BufferGeometry(); dustG.setAttribute('position', new THREE.BufferAttribute(dustP, 3));
const dust = new THREE.Points(dustG, new THREE.PointsMaterial({ map: glowT, color: 0xe9fff6, size: .34, transparent: true, opacity: .7, depthWrite: false, blending: THREE.AdditiveBlending })); dust.frustumCulled = false; scene.add(dust);
const schools = []; for (let i = 0; i < 22; i++) {
  const s = i % 5, p = i < 3 ? { x: rr(-40, 40), z: rr(-40, 40) } : (() => { let q; do { const a = (s + rr(.25, .75)) * SEC, r = rr(150, 350); q = { x: Math.cos(a) * r, z: Math.sin(a) * r }; } while (ground(q.x, q.z) > 22); return q; })();
  const n = 34, m = new THREE.InstancedMesh(fishGeo, lam([0xffb05c, 0x8fd8c0, 0xb9cfd6, 0xd7a0ff, 0x63d6e6][s], { emissive: s > 2 ? 0x3a3a88 : 0x1a1a12 }), n); m.frustumCulled = false; scene.add(m);
  schools.push({ m, n, x: p.x, z: p.z, y: ground(p.x, p.z) + rr(10, 20), r: rr(9, 18), v: rr(.18, .34) * (i % 2 ? 1 : -1), f: Array.from({ length: n }, () => [rr(0, 1.5), rr(-3, 3), rr(-2.5, 2.5), rr(.5, 1)]) });
}
const jellyG = (() => { const L = [new THREE.SphereGeometry(1, 16, 8, 0, TAU, 0, 1.75)]; for (let i = 0; i < 7; i++) { const t = new THREE.CylinderGeometry(.05, .015, 3.2, 4, 4); t.translate(Math.cos(i * .9) * .6, -1.7, Math.sin(i * .9) * .6); L.push(t); } return mergeGeometries(L); })();
const jellies = []; for (let i = 0; i < 70; i++) { const a = (3 + rr(.12, .88)) * SEC, r = rr(120, 375), x = Math.cos(a) * r, z = Math.sin(a) * r, y = ground(x, z); if (y < 30) jellies.push({ x, z, y: Math.min(y + rr(6, 28), 48), s: rr(.8, 3), ph: rr(0, 6) }); }
const jellyM = new THREE.InstancedMesh(jellyG, new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: .62, emissive: 0x9a6ad0, emissiveIntensity: .7, depthWrite: false }), jellies.length); jellies.forEach((_, i) => jellyM.setColorAt(i, tmpC.set([0xffa8d8, 0xb7a0ff, 0x9fd8ff][i % 3]))); jellyM.frustumCulled = false; scene.add(jellyM);
const whale = new THREE.Group(); { const b = new THREE.SphereGeometry(1, 24, 16), p = b.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i), k = z < 0 ? 1 - .8 * (z * z) : 1; p.setXYZ(i, p.getX(i) * 4 * k, p.getY(i) * 3.6 * k, z * 13); } b.computeVertexNormals(); const M = lam(0x3f6f8a); const body = new THREE.Mesh(b, M); whale.add(body); const fin = new THREE.SphereGeometry(1, 10, 8); for (const k of [-1, 1]) { const f = new THREE.Mesh(fin, M); f.scale.set(3.6, .3, 1.3); f.position.set(k * 5.4, -1.4, 4); f.rotation.set(0, k * .5, k * -.3); whale.add(f); } whale.tail = new THREE.Group(); whale.tail.position.z = -12; for (const k of [-1, 1]) { const f = new THREE.Mesh(fin, M); f.scale.set(3, .25, 1.3); f.position.set(k * 2.2, 0, -1); f.rotation.y = k * .5; whale.tail.add(f); } whale.add(whale.tail); scene.add(whale); }

/* ───────── Characters: your rigged model, animated in code ───────── */
function smoothNormals(g) { // the FBX ships without normals: average the face normals of touching corners
  const p = g.attributes.position, idx = g.index, sum = new Map(), n = new Float32Array(p.count * 3), a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0);
  const key = i => p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3), at = i => idx ? idx.getX(i) : i;
  for (let i = 0, m = idx ? idx.count : p.count; i < m; i += 3) {
    const q = [at(i), at(i + 1), at(i + 2)]; a.fromBufferAttribute(p, q[0]); b.fromBufferAttribute(p, q[1]).sub(a); c.fromBufferAttribute(p, q[2]).sub(a); b.cross(c);
    for (const v of q) { const k = key(v), s = sum.get(k); s ? s.add(b) : sum.set(k, b.clone()); }
  }
  for (let i = 0; i < p.count; i++) { const s = sum.get(key(i)); if (s) a.copy(s).normalize().toArray(n, i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
}
const makeBody = () => { const g = new THREE.Group(); g.rotation.order = 'YXZ'; g.vel = V(0, 0, 0); g.tilt = 0; g.amp = 0; scene.add(g); return g; };
const me = makeBody(), pal = makeBody();
me.position.set(4, 5, 62); pal.position.set(1.4, 5.2, 60);
function dress(body, model, tint) {
  const inner = new THREE.Group(); model.position.y -= 1.15; inner.add(model); body.add(inner); body.inner = inner; body.bones = {};
  body.rotation.set(0, 0, 0); inner.updateMatrixWorld(true);
  const iq = inner.getWorldQuaternion(new THREE.Quaternion()).invert();
  model.traverse(o => {
    if (o.isMesh) { o.frustumCulled = false; const s = [].concat(o.material)[0]; o.material = new THREE.MeshLambertMaterial({ map: s.map, color: tint, emissive: tint, emissiveMap: s.map, emissiveIntensity: .18 }); }
    if (o.isBone) body.bones[o.name.replace(/^mixamorig:?/, '')] = { b: o, q: o.quaternion.clone(), p: iq.clone().multiply(o.parent.getWorldQuaternion(new THREE.Quaternion())) };
  });
}
const eu = new THREE.Euler(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
function bend(body, name, x, y = 0, z = 0) { // rotate a bone around the body's own axes
  const o = body.bones?.[name]; if (!o) return;
  qa.setFromEuler(eu.set(x, y, z)); qb.copy(o.p).invert(); o.b.quaternion.copy(qb).multiply(qa).multiply(o.p).multiply(o.q);
}
function animate(b, t, dt, ph = 0) {
  const sp = b.vel.length(), k = b.amp = lerp(b.amp, clamp(sp / 9, 0, 1), 1 - Math.exp(-dt * 4)); b.cyc = (b.cyc || ph) + dt * (2 + sp * .42);
  const c = b.cyc, hsp = Math.hypot(b.vel.x, b.vel.z);
  if (hsp > .6) { let d = Math.atan2(b.vel.x, b.vel.z) - b.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); b.rotation.y += d * (1 - Math.exp(-dt * 6)); b.rotation.z = lerp(b.rotation.z, clamp(-d * .7, -.6, .6), dt * 4); }
  const climb = sp > .5 ? Math.atan2(b.vel.y, hsp + .01) : 0; b.tilt = lerp(b.tilt, k * (1.32 - climb * .85), 1 - Math.exp(-dt * 5)); b.rotation.x = b.tilt;
  if (b.inner) b.inner.position.y = Math.sin(t * 1.4 + ph) * .12 * (1 - k * .6);
  const kick = lerp(.22, .5, k), sw = Math.sin(c), st = Math.sin(c * .5);
  bend(b, 'LeftUpLeg', sw * kick - .05); bend(b, 'RightUpLeg', -sw * kick - .05);
  bend(b, 'LeftLeg', .25 + Math.max(0, Math.sin(c - 1.1)) * kick * 1.1); bend(b, 'RightLeg', .25 + Math.max(0, -Math.sin(c - 1.1)) * kick * 1.1);
  bend(b, 'LeftFoot', .5 * k); bend(b, 'RightFoot', .5 * k);
  const wide = .45 + st * .28; bend(b, 'LeftArm', .25 * k + st * .2, 0, wide); bend(b, 'RightArm', .25 * k + st * .2, 0, -wide);
  bend(b, 'LeftForeArm', -.25 + st * .15, 0, .12); bend(b, 'RightForeArm', -.25 + st * .15, 0, -.12);
  bend(b, 'Spine1', Math.sin(c - .6) * .06 * k, 0, 0); bend(b, 'Neck', -.3 * k); bend(b, 'Head', -.4 * k + Math.sin(t * .8 + ph) * .05, Math.sin(t * .5 + ph) * .12 * (1 - k));
}

/* ───────── Saving & Settings ───────── */
let saveKey = 'great-person-sea-v1'; const G = 60, fogG = new Uint8Array(G * G);
const SET_KEY = 'great-person-settings-v1';
const cfg = { vol: 1, sens: 1, invy: false };
try { Object.assign(cfg, JSON.parse(localStorage.getItem(SET_KEY) || '{}')); } catch { }
function saveCfg() { try { localStorage.setItem(SET_KEY, JSON.stringify(cfg)); } catch { } }
const fmtTime = s => { const m = Math.floor(s / 60), q = Math.floor(s % 60); return String(m).padStart(2, '0') + ':' + String(q).padStart(2, '0'); };
let save = null; try { save = JSON.parse(localStorage.getItem(saveKey)); } catch { }
let count = 0, playT = 0, ended = false, running = false, paused = false, lastTimeTxt = '';
function store() { if (!running) return; try { localStorage.setItem(saveKey, JSON.stringify({ p: pearls.filter(p => p.got).map(p => p.id), g: gates.filter(g => g?.open).map(g => g.s), s: shrines.filter(s => s.lit).map(s => s.s), f: Array.from(fogG).join(''), at: me.position.toArray().map(v => +v.toFixed(1)), t: Math.round(playT), e: ended, b: beacons.filter(b => b.lit).map(b => b.i) })); } catch { } }
function restore(d) {
  d.p?.forEach(i => { const p = pearls[i]; if (p) { p.got = p.ready = true; p.g.visible = false; tidy(p); } }); count = pearls.filter(p => p.got).length;
  d.g?.forEach(s => { if (gates[s]) { gates[s].open = true; gates[s].k = 0; } }); d.s?.forEach(s => light(shrines[s], true));
  if (d.f?.length === G * G) for (let i = 0; i < G * G; i++) fogG[i] = +d.f[i];
  if (d.at) { me.position.fromArray(d.at); bringPal(); } playT = d.t || 0; ended = !!d.e; if (ended) openDoor(true); d.b?.forEach(i => { if (beacons[i]) lightBeacon(beacons[i], true); });
}
function tidy(p) { if (p.dome) p.dome.visible = false; if (p.mound) p.mound.visible = false; if (p.fish) p.fish.visible = false; p.rings?.forEach(r => r.m.visible = false); p.pl?.forEach(a => a.m.material.emissiveIntensity = .8); }
function light(s, quiet) { s.lit = true; s.orb.material.emissiveIntensity = 1.4; s.halo.material.opacity = .8; s.beam.material.opacity = .4; if (!quiet) { const w = s.s; for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const x = (i + .5) * 15 - 450, z = (j + .5) * 15 - 450; if (regionAt(x, z) === w) fogG[j * G + i] = 1; } } }
function openDoor() { doorM.uniforms.c.value.set(0xffdca6); ended = true; }

/* ───────── Sound ───────── */
let A, master, bus, coop, pads = [], muted = false, musicR = -2;
const targetGain = () => muted ? 0 : .34 * cfg.vol;
function syncAudio() {
  if (A && master) master.gain.setTargetAtTime(targetGain(), A.currentTime, .08);
  $('wave').style.opacity = muted || cfg.vol <= 0 ? 0 : 1;
}
function audio() {
  if (A) return A.resume(); const X = window.AudioContext || window.webkitAudioContext; if (!X) return; A = new X();
  master = A.createGain(); master.gain.value = 0; master.gain.linearRampToValueAtTime(targetGain(), A.currentTime + 4); master.connect(A.destination);
  const del = A.createDelay(); del.delayTime.value = .5; const fb = A.createGain(); fb.gain.value = .45; del.connect(fb); fb.connect(del); del.connect(master); bus = A.createGain(); bus.connect(master); bus.connect(del);
  const osc = (f, out, v) => { const o = A.createOscillator(), g = A.createGain(); o.frequency.value = f; g.gain.value = v; o.connect(g); g.connect(out); o.start(); return { o, g }; };
  pads = REGIONS[0].chord.map((f, i) => { const p = osc(f, bus, .055), l = osc(.07 + i * .03, p.g.gain, .035); return p; });
  coop = A.createGain(); coop.gain.value = 0; coop.connect(bus); [329.63, 440, 493.88].forEach(f => osc(f, coop, .04));
  setInterval(() => { if (!paused && !document.hidden) note([440, 493.88, 554.37, 659.25, 739.99][Math.floor(Math.random() * 5)] * (Math.random() < .25 ? .5 : 1), .1, 3.2); }, 2600);
}
function note(f, v = .14, d = 1.6, at = 0) { if (!A) return; const o = A.createOscillator(), g = A.createGain(), t = A.currentTime + at; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .03); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g); g.connect(bus); o.start(t); o.stop(t + d + .1); }
const chime = L => L.forEach((f, i) => note(f, .17, 1.8, i * .13));

/* ───────── Messages and goals ───────── */
let toastT = 0;
function say(big, sub = '', d = 5) { const T = $('toast'); T.children[0].textContent = big; T.children[1].textContent = sub; T.classList.add('on'); toastT = d; }
const nextGate = () => gates.find(g => g && !g.open);
function hud() {
  const g = nextGate(), goal = g ? g.need : ended ? 60 : DOOR_NEED, need = count > goal ? 60 : goal, left = Math.max(0, goal - count);
  $('cnt').textContent = count + ' / ' + need;
  $('next').textContent = ended && count >= 60 ? 'لقيت اللآلئ الكل' : left ? (g ? 'لؤلؤ باش تتحل ' + REGIONS[g.s].name : ended ? 'اللآلئ الكل' : 'لؤلؤ باش يفيق قلب البحر') : g ? 'امشي لبوابة ' + REGIONS[g.s].name : 'ارجع لباب قلب البحر';
  $('bar').firstChild.style.width = clamp(count / need * 100, 0, 100) + '%'; if (ended && bossN < 3) $('next').textContent = 'أشعلوا الفوانيس باش يهدا الوحش (' + bossN + ' / 3)'; $('boost').hidden = !gates[2].open;
  for (let i = 0; i < DOOR_NEED; i++) lamps.setColorAt(i, tmpC.set(i < count ? 0xffdfae : 0x33545c)); lamps.instanceColor.needsUpdate = true;
}
function collect(p, far) {
  p.got = p.ready = true; p.fly = 1; p.by = far ? pal : me; count++; tidy(p); chime([523.25, 659.25, 783.99, 1046.5]); hud(); store();
  const g = nextGate(), need = g ? g.need : DOOR_NEED;
  if (count === need && !ended) say(g ? 'البوابة تستنى فيكم' : 'قلب البحر يناديكم', g ? 'عندكم اللؤلؤ الكل باش تحلوا ' + REGIONS[g.s].name : 'ارجعوا للباب الكبير في وسط الخريطة', 7);
  else if (count === 60) say('60 / 60', 'لقيت لآلئ البحر الكل. برافو!', 8);
  else if (count === 1) say('أول لؤلؤة', 'اضغط F أو زر النداء باش يوريك وين تلوّج على الباقي.', 7);
  else say(far ? 'صاحبك لقى لؤلؤة' : 'لؤلؤة ' + count, far ? 'ولّاو عندكم ' + count : '');
}

/* ───────── Controls ───────── */
const K = {}; let jx = 0, jz = 0, yaw = Math.PI, pitch = -.08, boostB = false, hold = false; let dev = false; let ignoreUnlock = false;
function releasePointer() { if (document.pointerLockElement) { ignoreUnlock = true; document.exitPointerLock?.(); } }
function touchMode() {
  if (dev) return; dev = true; document.body.classList.add('touch');
  $('keys').textContent = 'الدائرة على اليسار باش تعوم، واسحب على اليمين باش تدوّر الكاميرا. الأسهم باش تطلع وتهبط.';
}
$('keys').textContent = 'WASD أو ZQSD باش تعوم، والماوس باش تغزر. Space لفوق وC لتحت، E للتفاعل، F للنداء، M للخريطة، Esc للقائمة.';
if (matchMedia('(pointer:coarse)').matches) touchMode();
addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { touchMode(); if (running) $('stick').hidden = false; } }, true);
addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
addEventListener('keydown', e => {
  if (e.repeat) { if (running) e.preventDefault(); return; } K[e.code] = 1; if (!running || e.target.tagName === 'INPUT') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && !paused) e.preventDefault();
  if (e.code === 'KeyF' && !paused) sonar();
  if ((e.code === 'KeyM' || e.key === 'm') && $('pausev').hidden) toggleMap();
  if (e.code === 'Escape') {
    if (!$('mapv').hidden) toggleMap();
    else if (!$('end').hidden) $('cont').onclick();
    else togglePause();
  }
});
addEventListener('keyup', e => K[e.code] = 0);
addEventListener('blur', () => { for (const k in K) K[k] = 0; hold = boostB = false; rise = 0; if (running && !paused && $('mapv').hidden && $('end').hidden && $('pausev').hidden) togglePause(true); });
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== cv) {
    if (ignoreUnlock) { ignoreUnlock = false; return; }
    if (running && !paused && $('mapv').hidden && $('end').hidden && $('pausev').hidden) togglePause(true);
  }
});
const ptr = {}, cv = $('c'), stick = $('stick');
cv.addEventListener('pointerdown', e => {
  if (!running || paused) return; const joy = e.pointerType !== 'mouse' && e.clientX < innerWidth * .45 && !Object.values(ptr).some(p => p.joy);
  ptr[e.pointerId] = { x: e.clientX, y: e.clientY, joy }; try { cv.setPointerCapture(e.pointerId); } catch { }
  if (joy) { stick.classList.add('on'); stick.style.left = e.clientX + 'px'; stick.style.top = e.clientY + 'px'; stick.style.bottom = 'auto'; stick.firstChild.style.transform = ''; }
  else if (e.pointerType === 'mouse' && !document.pointerLockElement) { try { cv.requestPointerLock()?.catch?.(() => { }); } catch { } }
});
const look = (dx, dy, k) => { const s = k * cfg.sens; yaw -= dx * s; pitch = clamp(pitch - dy * s * (cfg.invy ? -1 : 1), -1.25, 1.2); };
addEventListener('pointermove', e => {
  if (document.pointerLockElement === cv) return look(e.movementX, e.movementY, .0026);
  const p = ptr[e.pointerId]; if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (p.joy) { const l = Math.max(1, Math.hypot(dx, dy) / 50); jx = dx / 50 / l; jz = dy / 50 / l; stick.firstChild.style.transform = `translate(${jx * 34}px,${jz * 34}px)`; } else { look(dx, dy, .0055); p.x = e.clientX; p.y = e.clientY; }
});
const drop = e => { if (ptr[e.pointerId]?.joy) { jx = jz = 0; stick.classList.remove('on'); stick.style.left = stick.style.top = stick.style.bottom = ''; stick.firstChild.style.transform = ''; } delete ptr[e.pointerId]; };
addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
// each button follows its own finger, so you can swim, boost and look at the same time
const press = (id, set) => { const b = $(id), up = () => { set(false); b.classList.remove('on'); }; b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { } set(true); b.classList.add('on'); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, up); };
let rise = 0; press('act', v => hold = v); press('boost', v => boostB = v); press('up', v => rise = v ? 1 : 0); press('down', v => rise = v ? -1 : 0);
$('sonar').onclick = () => sonar(); $('mapb').onclick = () => toggleMap(); $('mapx').onclick = () => toggleMap();
$('mute').onclick = () => { muted = !muted; syncAudio(); };
$('cont').onclick = () => { $('end').hidden = true; paused = false; };

/* ───────── Pause & Home Menu ───────── */
$('vol').value = Math.round(cfg.vol * 100);
$('sens').value = Math.round(cfg.sens * 100);
$('invy').checked = !!cfg.invy;
syncAudio();
$('vol').oninput = e => { cfg.vol = +e.target.value / 100; if (cfg.vol > 0 && muted) muted = false; syncAudio(); saveCfg(); };
$('sens').oninput = e => { cfg.sens = +e.target.value / 100; saveCfg(); };
$('invy').onchange = e => { cfg.invy = e.target.checked; saveCfg(); };
function togglePause(force) {
  if (!running) return;
  const pv = $('pausev'), open = force !== undefined ? force : pv.hidden;
  if (open && (!$('mapv').hidden || !$('end').hidden)) return;
  pv.hidden = !open;
  paused = open;
  if (open) {
    releasePointer();
    for (const k in K) K[k] = 0;
    hold = boostB = false; rise = 0;
    $('pstat').textContent = `اللآلئ: ${count} / 60  •  الوقت: ${fmtTime(playT)}`;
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
function resetWorld() {
  count = 0; playT = 0; ended = false; bossN = 0; bossB = null; boss.visible = false;
  reg = -2; cool = 0; calls = 0; prog = 0; holdOf = null; coopL = 0; lastTimeTxt = '';
  fogG.fill(0);
  doorM.uniforms.c.value.set(0x0d5064);
  for (let i = 0; i < DOOR_NEED; i++) lamps.setColorAt(i, tmpC.set(0x33545c));
  lamps.instanceColor.needsUpdate = true;
  gates.forEach(g => { if (g) { g.open = false; g.k = 1; g.m.uniforms.k.value = 1; g.mesh.visible = true; } });
  shrines.forEach(s => { s.lit = false; s.orb.material.emissiveIntensity = 0; s.halo.material.opacity = 0; s.beam.material.opacity = 0; });
  beacons.forEach(b => { b.lit = false; b.orb.material.emissiveIntensity = 0; b.halo.material.opacity = 0; });
  bossMat.emissive.set(0x0b2f44); eyeM.color.set(0xff8465);
  for (const p of pearls) {
    p.got = false; p.fly = 0;
    p.ready = ['grotto', 'spire', 'thicket', 'wreck', 'free'].includes(p.kind);
    p.g.scale.setScalar(1); p.g.position.copy(p.pos); p.g.visible = p.ready || p.kind === 'plates';
    if (p.dome) { p.dome.visible = true; p.on = 0; p.dome.scale.setScalar(1); }
    if (p.mound) p.mound.visible = true;
    if (p.fish) { p.fish.visible = true; p.k = 0; p.fp.copy(p.from); p.fish.position.copy(p.fp); }
    if (p.rings) { p.step = 0; p.time = 0; p.rings.forEach(r => { r.m.visible = true; r.m.material.opacity = .25; r.m.material.color.set(0xffe2b0); }); }
    if (p.pl) p.pl.forEach(a => a.m.material.emissiveIntensity = .08);
    if (p.lid) p.lid.rotation.x = 0;
  }
  while (pings.length) { const q = pings.pop(); scene.remove(q.s); q.s.material.dispose(); }
  wave.visible = false; toastT = 0; $('toast').classList.remove('on');
  me.position.set(4, 5, 62); me.vel.set(0, 0, 0); me.rotation.set(0, 0, 0);
  pal.position.set(1.4, 5.2, 60); pal.vel.set(0, 0, 0); pal.rotation.set(0, 0, 0);
  yaw = Math.PI; pitch = -.08;
  if (A) {
    REGIONS[0].chord.forEach((f, i) => pads[i]?.o.frequency.setTargetAtTime(f, A.currentTime, .8));
    if (coop) coop.gain.setTargetAtTime(0, A.currentTime, .2);
  }
}
function refreshStartUI() {
  saveKey = 'great-person-sea-v1'; fresh = false;
  try { save = JSON.parse(localStorage.getItem(saveKey)); } catch { save = null; }
  const has = !!save?.p?.length;
  go.textContent = has ? 'كمّل' : 'ابدأ';
  $('fresh').hidden = !has;
  delete $('fresh').dataset.sure;
  $('fresh').textContent = 'ابدأ من جديد';
  const si = $('saveinfo');
  if (has) { si.hidden = false; si.textContent = `تقدّم محفوظ: ${save.p.length} / 60 لؤلؤة${save.t ? ' • ' + fmtTime(save.t) : ''}`; }
  else si.hidden = true;
}
function goHome() {
  if (running) store();
  releasePointer();
  if (net?.room) { try { net.room.leave(); } catch { } }
  net = null; sentW = '';
  try { history.replaceState(null, '', location.pathname); } catch { }
  running = false; paused = false;
  for (const k in K) K[k] = 0; hold = boostB = false; rise = 0; jx = jz = 0;
  document.body.classList.remove('duo');
  $('room').hidden = true; $('tofriend').hidden = true; $('nmsg').textContent = '';
  $('top').hidden = true; document.querySelector('.pad').hidden = true;
  $('stick').hidden = true; $('mark').hidden = true; $('fmark').hidden = true; $('act').hidden = true;
  $('mapv').hidden = true; $('pausev').hidden = true; $('end').hidden = true;
  resetWorld();
  refreshStartUI();
  $('solo').hidden = false; $('net').hidden = true;
  $('start').hidden = false;
}
$('homeb').onclick = goHome;
$('endhome').onclick = goHome;

/* ───────── Sonar ───────── */
let cool = 0, calls = 0; const pings = [], wave = addMesh(new THREE.SphereGeometry(1, 28, 18), new THREE.MeshBasicMaterial({ color: 0xffe8c4, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0, 0); wave.visible = false;
const spot = p => p.ready ? p.pos : p.fish ? p.fp : p.rings ? p.rings[p.step] : p.pos;
const reachable = p => !p.got && (!gates[p.s] || gates[p.s].open);
function sonar() {
  if (cool > 0) return; cool = 5; calls++; wave.visible = true; wave.position.copy(me.position); wave.k = 0; note(330, .16, 2); note(495, .1, 2, .12);
  const far = gates[3].open ? 210 : 120; let best, bd = far;
  for (const p of pearls) if (reachable(p)) { const d = spot(p).distanceTo(me.position); if (d < bd) { bd = d; best = p; } }
  if (!best) return say('ما فماش جواب', 'ما فماش لؤلؤ قريب. جرّب بلاصة أخرى.', 3);
  const s = glow(0xffdca0, 5); s.position.copy(me.position); scene.add(s); pings.push({ s, a: me.position.clone(), b: spot(best).clone(), t: 0, d: Math.min(bd, 50) / bd }); note(lerp(1320, 520, bd / far), .16, 1.4, .7);
}

/* ───────── Map ───────── */
const base = document.createElement('canvas'); base.width = base.height = N; { const g = base.getContext('2d'), im = g.createImageData(N, N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + .5) * CELL - 450, z = (j + .5) * CELL - 450, y = ground(x, z), r = regionAt(x, z), c = new THREE.Color(r < 0 ? HUB.fog : REGIONS[r].fog).convertLinearToSRGB(); const sh = clamp(1.15 + (y - ground(x + 5, z + 5)) * .035 + y * .006, .6, 1.7), wall = smooth(38, 60, y), k = (j * N + i) * 4;[c.r, c.g, c.b].forEach((v, q) => im.data[k + q] = lerp(v * 255 * sh, [4, 34, 48][q], wall)); im.data[k + 3] = 255; } g.putImageData(im, 0, 0); }
const mp = v => (v + 450);
function drawMap() {
  const g = $('map').getContext('2d'); g.clearRect(0, 0, 900, 900); g.fillStyle = '#0b3a4d'; g.fillRect(0, 0, 900, 900); g.imageSmoothingEnabled = true;
  const f = document.createElement('canvas'); f.width = f.height = G; const q = f.getContext('2d'), im = q.createImageData(G, G); for (let i = 0; i < G * G; i++) im.data[i * 4 + 3] = fogG[i] ? 255 : 0; q.putImageData(im, 0, 0);
  const l = document.createElement('canvas'); l.width = l.height = 900; const h = l.getContext('2d'); h.drawImage(f, 0, 0, 900, 900); h.globalCompositeOperation = 'source-in'; h.drawImage(base, 0, 0, 900, 900); g.drawImage(l, 0, 0);
  const dot = (x, z, r, c, st) => { g.beginPath(); g.arc(mp(x), mp(z), r, 0, TAU); g.fillStyle = c; g.fill(); if (st) { g.lineWidth = 3; g.strokeStyle = st; g.stroke(); } };
  const txt = (s, x, y, z, c = '#f4efe2') => { g.font = `700 ${z}px "El Messiri",Tajawal,sans-serif`; g.textAlign = 'center'; g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = 'rgba(2,30,45,.85)'; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y); };
  pearls.forEach(p => p.got && dot(p.pos.x, p.pos.z, 5, '#ffe9c9'));
  REGIONS.forEach((r, s) => { const a = (s + .5) * SEC; txt(r.name, 450 + Math.cos(a) * 300, 450 + Math.sin(a) * 300, 30, gates[s] && !gates[s].open ? '#7fa5ab' : '#f4efe2'); });
  shrines.forEach(s => { if (gates[s.s] && !gates[s.s].open) return; dot(s.x, s.z, 13, s.lit ? '#ff8465' : '#23505f', '#ffe9c9'); }); dot(0, 0, 16, '#ff8465', '#ffe9c9');
  gates.forEach(t => t && !t.open && (dot(t.x, t.z, 21, '#04283a', count >= t.need ? '#ff8465' : '#a9d3d3'), txt(t.need, mp(t.x), mp(t.z) + 9, 25, '#ffe9c9')));
  if (net?.peer) { dot(pal.position.x, pal.position.z, 13, '#ff8465', '#fff'); txt('صاحبك', mp(pal.position.x), mp(pal.position.z) - 20, 22); } $('tofriend').hidden = !net?.peer;
  g.save(); g.translate(mp(me.position.x), mp(me.position.z)); g.rotate(Math.atan2(Math.cos(yaw), Math.sin(yaw))); g.beginPath(); g.moveTo(21, 0); g.lineTo(-13, 13); g.lineTo(-6, 0); g.lineTo(-13, -13); g.closePath(); g.fillStyle = '#fff'; g.strokeStyle = '#04283a'; g.lineWidth = 4; g.stroke(); g.fill(); g.restore();
  $('regs').replaceChildren(...REGIONS.map((r, s) => { const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('b'), L = pearls.filter(p => p.s === s), lock = gates[s] && !gates[s].open; a.textContent = r.name; b.textContent = lock ? r.need + ' ●' : L.filter(p => p.got).length + ' / ' + L.length; li.className = lock ? 'lock' : ''; li.append(a, b); return li; }));
}
function toggleMap() { const m = $('mapv'); if (m.hidden && paused) return; m.hidden = !m.hidden; paused = !m.hidden; if (paused) { releasePointer(); drawMap(); } }
$('map').onclick = e => {
  const b = $('map').getBoundingClientRect(), x = (e.clientX - b.left) / b.width * 900 - 450, z = (e.clientY - b.top) / b.height * 900 - 450;
  const t = [...shrines.filter(s => s.lit), { x: 0, z: 24, y: 3 }].find(s => Math.hypot(s.x - x, s.z - z) < 36); if (!t) return;
  travel(t.x + 6, t.y + 4, t.z + 6);
};
function travel(x, y, z) {
  if (!$('mapv').hidden) toggleMap(); $('fade').style.opacity = 1; setTimeout(() => { me.position.set(x, y, z); me.vel.set(0, 0, 0); bringPal(); $('fade').style.opacity = 0; }, 480);
};

$('tofriend').onclick = () => net?.peer && travel(pal.position.x + 2, pal.position.y + 1, pal.position.z + 2);

/* ───────── Movement ───────── */
const locked = (x, z) => { const w = where(x, z); return w.r > RING - 3 && gates[w.s] && !gates[w.s].open; };
const blocked = (x, z) => ground(x, z) > YMAX - 2 || locked(x, z);
function bodyMove(b, dt) {
  const p = b.position, nx = p.x + b.vel.x * dt, nz = p.z + b.vel.z * dt;
  if (!blocked(nx, nz)) { p.x = nx; p.z = nz; } else if (!blocked(nx, p.z)) { p.x = nx; b.vel.z = 0; } else if (!blocked(p.x, nz)) { p.z = nz; b.vel.x = 0; } else b.vel.set(0, b.vel.y, 0);
  p.y += b.vel.y * dt;
  for (const c of colliders.get(ck(p.x, p.z)) || []) {
    if (p.y < c.y0 - .7 || p.y > c.y1 + 1) continue; const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + .7; if (d >= m) continue;
    if (p.y > c.y1 - .4) p.y = Math.min(p.y + dt * 14, c.y1 + 1); else if (p.y < c.y0) p.y = c.y0 - .7; else { const X = c.x + dx / (d || 1) * m, Z = c.z + dz / (d || 1) * m; if (!blocked(X, Z)) { p.x = X; p.z = Z; } }
  }
  const g = ground(p.x, p.z) + 1.3; if (p.y < g) { p.y = lerp(p.y, g, 1 - Math.exp(-dt * 14)); if (p.y < g - 1) p.y = g - 1; b.vel.y = Math.max(0, b.vel.y); } if (p.y > YMAX) p.y = YMAX;
}
const want = V(0, 0, 0);
function movePlayer(dt) {
  if (paused) { me.vel.multiplyScalar(Math.exp(-dt * 3)); return bodyMove(me, dt); }
  let mx = jx + (K.KeyD ? 1 : 0) - (K.KeyA ? 1 : 0), mz = jz + (K.KeyS || K.ArrowDown ? 1 : 0) - (K.KeyW || K.ArrowUp ? 1 : 0); const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
  yaw += ((K.ArrowLeft ? 1 : 0) - (K.ArrowRight ? 1 : 0)) * dt * 1.9;
  const fast = gates[2].open && (K.ShiftLeft || K.ShiftRight || boostB), sp = fast ? BOOST : SPEED, pv = Math.sign(pitch) * Math.max(0, Math.abs(pitch) - .22) * 1.25, cp = Math.cos(pv);
  if (fast && l < .1) mz = -1;
  want.set((Math.sin(yaw) * -mz * cp - Math.cos(yaw) * mx) * sp, (Math.sin(pv) * -mz + clamp((K.Space ? .8 : 0) - (K.KeyC || K.ControlLeft ? .8 : 0) + rise * .8, -.8, .8)) * sp, (Math.cos(yaw) * -mz * cp + Math.sin(yaw) * mx) * sp);
  me.vel.lerp(want, 1 - Math.exp(-dt * 2.8)); bodyMove(me, dt);
}
let palGoal = null; const palT = V(0, 0, 0);
function bringPal() { if (!net?.peer) pal.position.copy(me.position).add(V(3, 0, 2)); }
function movePal(dt, t) {
  if (net?.peer) return followFriend(dt);
  if (palGoal) palT.copy(palGoal).setY(palGoal.y + 1.4); else { const w = cam.aspect < 1 ? 1.9 : 3.4, f = cam.aspect < 1 ? -2.5 : 1; palT.set(me.position.x - Math.cos(yaw) * w - Math.sin(yaw) * f, me.position.y + Math.sin(t * .7) * .8, me.position.z + Math.sin(yaw) * w - Math.cos(yaw) * f); }
  const d = palT.distanceTo(pal.position); if (d > 55) { pal.position.copy(palT); pal.vel.set(0, 0, 0); }
  want.copy(palT).sub(pal.position); if (d > .4) want.multiplyScalar(clamp(d * 1.6, 0, palGoal ? 13 : 26) / d); else want.set(0, 0, 0); pal.vel.lerp(want, 1 - Math.exp(-dt * 3.5)); bodyMove(pal, dt);
}

/* ───────── Pearls and puzzles ───────── */
let coopL = 0, tries = 0;
function updatePearls(dt, t) {
  palGoal = null; let co = 0;
  for (const p of pearls) {
    if (p.got) { if (p.fly > 0) { p.fly -= dt * 1.1; p.g.position.lerp(V(p.by.position.x, p.by.position.y + 2.5, p.by.position.z), dt * 5); p.g.scale.setScalar(Math.max(0, p.fly)); if (p.fly <= 0) p.g.visible = false; } continue; }
    const q = spot(p), d = q.distanceTo(me.position); if (d > 150) { p.g.visible = false; continue; }
    if (p.kind === 'clam') { const c = (t + p.ph) % 7.5, o = smooth(0, .8, c) * smooth(4, 3.2, c); p.lid.rotation.x = -o * 1.05; p.ready = o > .55; }
    if (p.kind === 'plates' && !p.ready) {
      const at = (b, a) => flat(b.position, a) < 3 && b.position.y < a.y + 6, m = p.pl.map(a => at(me, a)), b = p.pl.map(a => at(pal, a));
      if (m[0]) palGoal = p.pl[1]; else if (m[1]) palGoal = p.pl[0]; const on = p.pl.map((_, i) => m[i] || b[i]); p.pl.forEach((a, i) => a.m.material.emissiveIntensity = lerp(a.m.material.emissiveIntensity, on[i] ? 1 : .08 + .06 * Math.sin(t * 2), dt * 6)); const both = on[0] && on[1]; co = Math.max(co, both ? 1 : on[0] || on[1] ? .45 : 0);
      p.on = clamp(p.on + (both ? dt : -dt) / 1.4, 0, 1); p.dome.scale.setScalar(1 - p.on * .15 + Math.sin(t * 2) * .02); if (p.on >= 1) { p.ready = true; p.dome.visible = false; chime([440, 554.37, 659.25]); say('تعاون باهي', 'القبة تحلّت. خوذوا اللؤلؤة.', 4); }
    }
    if (p.kind === 'fish' && !p.ready) {
      if (d < (p.k ? 24 : 11)) { if (!p.k) { say('تبّع السمكة', 'تعرف وين اللؤلؤة مخبية.', 4); note(880, .12); } p.k = Math.min(1, p.k + dt * 9.5 / p.from.distanceTo(p.pos)); }
      const pr = p.fp.clone(); p.fp.lerpVectors(p.from, p.pos, p.k); p.fp.y = Math.max(p.fp.y, ground(p.fp.x, p.fp.z) + 3.5) + Math.sin(t * 2) * .4; p.fish.position.copy(p.fp); const v = p.fp.clone().sub(pr); if (p.k && Math.hypot(v.x, v.z) > .01) p.fish.rotation.y = Math.atan2(v.x, v.z) + Math.sin(t * 9) * .2; else p.fish.rotation.y += dt * .8; if (p.k >= 1) { p.ready = true; p.fish.visible = false; note(1046, .14); }
    }
    if (p.kind === 'rings' && !p.ready) {
      if (p.step && (p.time -= dt) < 0) { p.step = 0; say('الوقت وفى', 'ارجع للحلقة الأولى وعاود.', 3); }
      const r = p.rings[p.step]; if (me.position.distanceTo(r) < 4.2) { note([440, 493.88, 554.37, 659.25, 739.99, 880, 987.77][p.step], .18, 1.3); if (!p.step) say('عدّي من الحلقات', 'الكل، قبل ما يوفى الوقت.', 3); p.step++; p.time = 5.5; if (p.step === 7) { p.ready = true; p.step = 6; p.rings.forEach(r => r.m.visible = false); } }
      p.rings.forEach((r, i) => { r.m.material.opacity = i < p.step ? .08 : i === p.step ? .75 + .2 * Math.sin(t * 5) : .25; r.m.material.color.set(i === p.step ? 0xff9a72 : 0xffe2b0); });
    }
    p.g.visible = p.ready || (p.kind === 'plates'); p.g.position.y = p.pos.y + Math.sin(t * 1.5 + p.ph) * .18; p.halo.material.opacity = .75 * smooth(46, 12, d);
    if (p.ready && p.pos.distanceTo(me.position) < 2.7) collect(p);
  }
  coopL = lerp(coopL, co || (flat(me.position, pal.position) < 8 ? .22 : 0), dt); if (coop) coop.gain.setTargetAtTime(coopL, A.currentTime, .3);
}

/* ───────── Hold to interact ───────── */
let prog = 0, holdOf = null;
function openGate(g) { g.open = true; say(REGIONS[g.s].name, REGIONS[g.s].gift, 9); chime([293.66, 440, 587.33, 739.99, 880]); hud(); store(); }
function interact(dt) {
  let o = null; const P = me.position;
  for (const g of gates) if (g && !g.open && flat(P, g) < 19) o = count >= g.need ? { k: g, txt: 'شد E باش تحل البوابة', f: () => openGate(g) } : { txt: `البوابة تحب ${g.need} لؤلؤة، يلزمك ${g.need - count} أخرى` };
  for (const s of shrines) if (!s.lit && flat(P, s) < 8 && P.y < s.y + 14) o = { k: s, txt: 'شد E باش تشعل المنارة', f: () => { light(s); say('المنارة شعلت', 'المنطقة بانت في الخريطة، وتنجم تسافرلها وقت تحب.', 6); chime([392, 523.25, 659.25]); store(); } };
  for (const p of pearls) if (p.kind === 'dig' && !p.ready && !p.got && flat(P, p) < 5 && P.y < p.y + 7) o = { k: p, txt: 'شد E باش تحفر', f: () => { p.ready = true; p.mound.visible = false; note(660, .14); } };
  if (!ended && P.distanceTo(doorP) < 20) o = count >= DOOR_NEED && !nextGate() ? { k: doorP, txt: 'شد E باش تفيّق قلب البحر', f: finish } : { txt: `قلب البحر راقد. يلزمو ${DOOR_NEED} لؤلؤة والبوابات محلولة` };
  if (ended && bossN < 3) for (const b of beacons) if (!b.lit && flat(P, b) < 9 && P.y < b.y + 16) o = flat(pal.position, b) > 14 ? { txt: 'استنى صاحبك يجي بحذاك' } : { k: b, txt: 'شد E باش تشعل الفانوس', f: () => lightBeacon(b) };
  if (o?.f && (o.k === doorP || gates.includes(o.k)) && net?.peer && flat(P, pal.position) > 40) o = { txt: 'استنى صاحبك يجي بحذاك باش تحلوها مع بعضكم' };
  const b = $('act'); b.hidden = !o; if (!o) { prog = 0; return; } const tx = dev ? o.txt.replace('شد E', 'اضغط وشد') : o.txt; if (b.lastChild.textContent !== tx) b.lastChild.textContent = tx; b.className = o.f ? '' : 'info';
  if (holdOf !== o.k) { prog = 0; holdOf = o.k; } prog = o.f && (K.KeyE || hold) ? prog + dt / 1.2 : 0; b.firstChild.style.transform = `scaleX(${Math.min(prog, 1)})`; if (prog >= 1) { prog = 0; o.f(); }
}
function finish() { openDoor(); chime([220, 329.63, 440, 554.37, 659.25, 880]); hud(); store(); $('fade').style.opacity = .9; setTimeout(() => { $('fade').style.opacity = 0; paused = true; releasePointer(); const m = Math.max(1, Math.round(playT / 60)); $('stats').textContent = `لقيتوا ${count} من 60 لؤلؤة في ${m} دقيقة.`; $('end').hidden = false; }, 1500); }

/* ───────── Online: two players in a room ─────────
   Each page publishes where its player is and everything found so far. Discoveries only ever
   get added, so the two pages merge them: lost messages, late joins and reconnects all heal. */
let net = null; const far = { p: V(0, 0, 0), v: V(0, 0, 0), at: 0 };
const bits = (L, f) => L.map(x => x && f(x) ? 1 : 0).join('');
const world = () => ({ p: bits(pearls, p => p.got), r: bits(pearls, p => p.ready && p.kind !== 'clam'), g: bits(gates, g => g.open), s: bits(shrines, s => s.lit), e: ended ? 1 : 0, b: bits(beacons, b => b.lit) });
function merge(w, quiet) {
  if (!w || [w.p, w.r, w.g, w.s].some(v => typeof v !== 'string')) return; let ch = false;
  pearls.forEach((p, i) => {
    if (p.got) return;
    if (w.p[i] === '1') { ch = true; if (quiet) { p.got = p.ready = true; p.g.visible = false; count++; tidy(p); } else collect(p, true); }
    else if (w.r[i] === '1' && !p.ready && p.kind !== 'clam') { p.ready = true; tidy(p); }
  });
  gates.forEach((g, i) => { if (g && !g.open && w.g[i] === '1') { ch = true; if (quiet) g.open = true; else openGate(g); } });
  shrines.forEach((s, i) => { if (!s.lit && w.s[i] === '1') { ch = true; light(s); if (!quiet) { say('صاحبك شعل منارة', REGIONS[i].name, 4); chime([392, 523.25]); } } });
  if (typeof w.b === 'string') beacons.forEach((b, i) => { if (!b.lit && w.b[i] === '1') { ch = true; lightBeacon(b, quiet); if (!quiet) say('صاحبك شعل فانوس', bossN + ' من 3', 4); } });
  if (w.e === 1 && !ended) { ch = true; quiet ? openDoor() : finish(); } if (ch) { hud(); store(); }
}
function badge() { $('roomt').textContent = net.peer ? 'صاحبك معاك' : net.dead ? 'الاتصال تقطع' : 'نستناو في صاحبك…'; $('room').classList.toggle('ok', !!net.peer); }
function heard(peers) {
  const n = net; if (!n || n.dead) return; const others = peers.filter(q => q.kind === 'viewer' && !q.sameTab && Array.isArray(q.presence?.m));
  let q = n.peer && others.find(o => o.peer === n.peer); const now = performance.now();
  if (n.peer && !q) { if (!n.lost) n.lost = now; if (now - n.lost > 3000) { n.peer = null; n.lost = 0; bringPal(); say('صاحبك خرج', 'الروبوت يكمّل معاك لين يرجع.', 5); badge(); } return; }
  n.lost = 0; const first = !q; if (first) q = others[0]; if (!q) return;
  const { m, w, n: c, f } = q.presence; if (m.length !== 7 || !m.every(Number.isFinite)) return;
  far.p.set(clamp(m[0], -450, 450), clamp(m[1], -80, 60), clamp(m[2], -450, 450)); far.v.set(clamp(m[4], -30, 30), clamp(m[5], -30, 30), clamp(m[6], -30, 30)); far.r = m[3]; far.at = now;
  if (w !== n.w) { n.w = w; merge(w, first); }
  if (first) { n.peer = q.peer; n.c = c; pal.position.copy(far.p); chime([523.25, 659.25, 880]); say('صاحبك دخل', 'ألعبوا مع بعضكم. في الخريطة تلقى زر يوصلك ليه.', 6); badge(); if (n.isNew && n.guest && flat(me.position, far.p) > 25) travel(far.p.x + 2, far.p.y + 1, far.p.z + 2); n.isNew = false; }
  if (c !== n.c) { n.c = c; wave.visible = true; wave.position.copy(pal.position); wave.k = 0; note(392, .1, 2); }
  if (Array.isArray(f)) { const p = pearls[f[0]]; if (p?.kind === 'fish' && !p.ready && f[1] > p.k) p.k = Math.min(1, +f[1] || 0); }
}
const ahead = V(0, 0, 0);
function followFriend(dt) {
  ahead.copy(far.v).multiplyScalar(Math.min((performance.now() - far.at) / 1000, .3)).add(far.p); const d = ahead.distanceTo(pal.position);
  if (d > 25) pal.position.copy(ahead); else pal.position.lerp(ahead, 1 - Math.exp(-dt * 9)); pal.vel.lerp(far.v, 1 - Math.exp(-dt * 8));
}
let sendT = 0, sentW = '';
function netTick(dt) {
  if (!net || net.dead || (sendT += dt) < .06) return; sendT = 0; const r = v => +v.toFixed(2), P = me.position, v = me.vel, s = { m: [r(P.x), r(P.y), r(P.z), r(me.rotation.y), r(v.x), r(v.y), r(v.z)], n: calls };
  const w = world(), j = JSON.stringify(w); if (j !== sentW) { sentW = j; s.w = w; }
  const fish = pearls.find(p => p.kind === 'fish' && !p.ready && !p.got && p.k > 0 && p.fp.distanceTo(P) < 30); s.f = fish ? [fish.id, +fish.k.toFixed(3)] : null;
  net.room.presence(s).catch(() => { }); if (net.lost) heard(net.room.peers());
}
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
async function getRooms() {
  if (window.claude?.use) return within(window.claude.use('room'), 20000);
  return (await import('./peer-room.js')).default; // on your own website
}
const rooms = getRooms().catch(() => null);
async function online(code, guest) {
  audio(); const msg = t => $('nmsg').textContent = t, lock = v => document.querySelectorAll('#net button').forEach(b => b.disabled = v); lock(true); msg('قاعدين نتصلوا…');
  try {
    const api = await rooms; if (!api) { msg('الأونلاين موش متوفر توا. ثبّت في الأنترنات وعاود حل الصفحة.'); return; }
    const room = await within(api.join('sea-' + code.toLowerCase()), 25000);
    if (guest) { await new Promise(r => setTimeout(r, 1500)); if (room.peers().filter(q => q.kind === 'viewer' && !q.sameTab && Array.isArray(q.presence?.m)).length > 1) { room.leave(); msg('الغرفة ملانة: فيها زوز لاعبين.'); return; } }
    saveKey = 'great-person-sea-room-' + code; fresh = false; try { save = JSON.parse(localStorage.getItem(saveKey)); } catch { save = null; }
    net = { room, code, guest, peer: null, isNew: !save }; if (!save) me.position.x += guest ? 3 : 0;
    try { localStorage.setItem('great-person-last-room', code); } catch { } try { history.replaceState(null, '', '#room-' + code); } catch { }
    $('roomc').textContent = code; $('room').hidden = false; document.body.classList.add('duo'); badge(); begin();
    room.onPeers(c => heard(c.peers), () => { net.dead = true; net.peer = null; bringPal(); badge(); say('الاتصال تقطع', 'عاود حل الصفحة وادخل بنفس الكود. التقدم محفوظ.', 8); });
  } catch (e) { console.warn('online', e); msg(e.message === 'full' ? 'الغرفة ملانة: فيها زوز لاعبين.' : 'ما نجمناش نتصلو. ثبّت في الأنترنات وعاود.'); } finally { lock(false); }
}
const AZ = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', cleanCode = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
$('duo').onclick = () => { $('solo').hidden = true; $('net').hidden = false; };
$('back').onclick = () => { $('solo').hidden = false; $('net').hidden = true; };
$('make').onclick = () => online(Array.from(crypto.getRandomValues(new Uint8Array(5)), b => AZ[b % AZ.length]).join(''), false);
$('joinf').onsubmit = e => { e.preventDefault(); const c = cleanCode($('code').value); $('code').value = c; c.length === 5 ? online(c, true) : ($('nmsg').textContent = 'الكود فيه 5 حروف أو أرقام.'); };
$('room').onclick = async () => { // invite: share sheet on phones, copied link on computers
  const site = !window.claude?.use, text = site ? location.href : net.code;
  if (site && dev && navigator.share) { try { await navigator.share({ title: 'The Great Person', text: 'ألعب معايا. كود الغرفة: ' + net.code, url: text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); say(site ? 'تنسخ رابط الدعوة' : 'تنسخ الكود', 'ابعثو لصاحبك. الكود: ' + net.code, 4); } catch { say(net.code, 'ابعث الكود هاذا لصاحبك', 5); }
};
{ let c = /^#room-([A-Za-z0-9]{5})$/.exec(location.hash)?.[1]; const linked = !!c; try { c ||= localStorage.getItem('great-person-last-room'); } catch { } if (c) $('code').value = cleanCode(c); if (linked) $('duo').onclick(); }

/* ───────── Frame ───────── */
let reg = -2, saveT = 0, time = 0; const fogC = new THREE.Color(HUB.fog), camP = V(0, 0, 0), camT = V(0, 0, 0);
function ambience(dt, t) {
  const p = me.position, r = regionAt(p.x, p.z), info = r < 0 ? HUB : REGIONS[r];
  if (running && r !== reg) { if (reg !== -2 || r >= 0) say(info.name, '', 3.5); reg = r; $('regname').textContent = info.name; if (A) { const c = REGIONS[Math.max(0, r)].chord; pads.forEach((q, i) => q.o.frequency.setTargetAtTime(c[i], A.currentTime, 1.5)); } }
  const dark = r === 4 ? smooth(RING, 170, Math.hypot(p.x, p.z)) : 0;
  fogC.lerp(tmpC.set(info.fog).multiplyScalar(.78 + clamp(cam.position.y, -20, 55) / 130), 1 - Math.exp(-dt * 1.2)); scene.fog.color.copy(fogC); scene.background.copy(fogC); surface.material.uniforms.c.value.copy(fogC);
  scene.fog.density = lerp(scene.fog.density, r === 4 ? .017 : r === 1 ? .0145 : .0115, dt); hemi.intensity = lerp(hemi.intensity, 2.6 - dark * 1.5, dt * 2); sun.intensity = lerp(sun.intensity, 2 - dark * 1.5, dt * 2); uCa.value = 1 - dark * .85;
  lantern.position.copy(p).y += 2; lantern.intensity = lerp(lantern.intensity, gates[4].open && r === 4 ? 60 : 0, dt * 2);
  surface.position.set(p.x, 60, p.z); dust.position.set(0, 0, 0);
  for (let i = 0; i < DUST; i++) { const k = i * 3; dustP[k + 1] += dt * .35; for (let a = 0; a < 3; a++) { const c = [cam.position.x, cam.position.y, cam.position.z][a]; let d = dustP[k + a] - c; if (d > 30 || d < -30) dustP[k + a] = c + ((d + 30) % 60 + 60) % 60 - 30; } } dustG.attributes.position.needsUpdate = true;
  const gx = Math.floor(p.x / 34), gz = Math.floor(p.z / 34); let n = 0; for (let a = -2; a < 3; a++) for (let b = -2; b < 3; b++) { const h = hash(gx + a, gz + b); if (h > .7 || n >= rays.length) continue; const m = rays[n++]; m.visible = true; m.position.set((gx + a + h * 1.4) * 34, 26, (gz + b + .5) * 34); m.rotation.set(0, Math.atan2(cam.position.x - m.position.x, cam.position.z - m.position.z), .18, 'YXZ'); m.scale.x = .6 + h * 2; const D = flat(m.position, cam.position); m.material.opacity = (1 - dark) * .16 * (.6 + .4 * Math.sin(t * .5 + h * 30)) * smooth(85, 45, D) * smooth(6, 20, D); } for (; n < rays.length; n++) rays[n].visible = false;
  for (const s of schools) { const D = Math.hypot(s.x - p.x, s.z - p.z); s.m.visible = D < 150; if (!s.m.visible) continue; for (let i = 0; i < s.n; i++) { const f = s.f[i], a = t * s.v + f[0]; obj.position.set(s.x + Math.cos(a) * (s.r + f[1]), s.y + f[2] + Math.sin(t * .5 + f[0] * 3) * 1.5, s.z + Math.sin(a) * (s.r + f[1])); obj.rotation.set(0, (s.v > 0 ? -a : Math.PI - a) + Math.sin(t * 8 + i) * .18, 0); obj.scale.setScalar(f[3]); obj.updateMatrix(); s.m.setMatrixAt(i, obj.matrix); } s.m.instanceMatrix.needsUpdate = true; }
  jellyM.visible = r === 3 || (r < 0 && p.z < 0); if (jellyM.visible) { jellies.forEach((j, i) => { const b = Math.sin(t * 1.3 + j.ph); obj.position.set(j.x + Math.sin(t * .1 + j.ph) * 5, j.y + Math.sin(t * .35 + j.ph) * 3, j.z); obj.rotation.set(b * .1, j.ph, 0); obj.scale.set(j.s * (1 + b * .12), j.s * (1 - b * .12), j.s * (1 + b * .12)); obj.updateMatrix(); jellyM.setMatrixAt(i, obj.matrix); }); jellyM.instanceMatrix.needsUpdate = true; }
  const wa = t * .045 + 1.2; whale.position.set(Math.cos(wa) * 60, 39 + Math.sin(t * .2) * 3, Math.sin(wa) * 60); whale.rotation.y = -wa; whale.tail.rotation.x = Math.sin(t * .9) * .35;
  for (const g of gates) if (g) { g.k = lerp(g.k, g.open ? 0 : 1, dt * 1.2); g.m.uniforms.k.value = g.k; g.mesh.visible = g.k > .02; } for (const s of shrines) s.orb.rotation.y = t * .6;
  if (cool > 0) cool -= dt; $('sonar').classList.toggle('cool', cool > 0); if (wave.visible) { wave.k += dt * .7; wave.scale.setScalar(1 + wave.k * 60); wave.material.opacity = .22 * (1 - wave.k); if (wave.k >= 1) wave.visible = false; }
  for (let i = pings.length; i--;) { const q = pings[i]; q.t += dt / 3; const e = smooth(0, 1, q.t) * q.d; q.s.position.lerpVectors(q.a, q.b, e); q.s.position.y = Math.max(q.s.position.y, ground(q.s.position.x, q.s.position.z) + 3); q.s.material.opacity = 1 - smooth(.7, 1, q.t); if (q.t >= 1) { scene.remove(q.s); q.s.material.dispose(); pings.splice(i, 1); } }
}
function camera(dt, t) {
  if (!running) { const a = t * .06 + .5; camT.copy(me.position); cam.position.set(me.position.x + Math.sin(a) * 1.5 + 1.5, me.position.y + .9, me.position.z + 6.5); const wide = cam.aspect > 1.1; cam.lookAt(camT.x + (wide ? 1.6 : 0), camT.y + (wide ? .6 : -.9), camT.z); return; }
  camT.lerp(V(me.position.x, me.position.y + 1.2, me.position.z), 1 - Math.exp(-dt * 9)); const D = 7.5 + me.vel.length() * .12, c = Math.cos(pitch);
  camP.set(camT.x - Math.sin(yaw) * c * D, camT.y - Math.sin(pitch) * D + .8, camT.z - Math.cos(yaw) * c * D); camP.y = clamp(camP.y, ground(camP.x, camP.z) + .9, 58); cam.position.copy(camP); cam.lookAt(camT.x + Math.sin(yaw) * 3, camT.y + Math.sin(pitch) * 3 + .4, camT.z + Math.cos(yaw) * 3);
}
const sv = V(0, 0, 0);
function pin(m, tgt, near) {
  if (!tgt || flat(tgt, me.position) < near) { m.hidden = true; return; }
  sv.copy(tgt).project(cam); let x = sv.x, y = sv.y; if (sv.z > 1) { x = -x; y = -.8; const k = Math.max(Math.abs(x), .01); x = x / k * .86; } x = clamp(x, -.86, .86); y = clamp(y, -.7, .62); m.hidden = false; m.style.transform = `translate(${(x + 1) / 2 * innerWidth}px,${(1 - y) / 2 * innerHeight}px) translate(-50%,-50%)`; m.lastChild.textContent = Math.round(flat(tgt, me.position)) + ' م';
}
function marker() {
  const g = nextGate(); pin($('mark'), g ? (count >= g.need ? g.pos : null) : !ended && count >= DOOR_NEED ? doorP : ended && bossN < 3 ? (beacons.find(b => !b.lit)?.pos ?? null) : null, 16); pin($('fmark'), net?.peer ? pal.position : null, 18);
}
const reveal = (i, j) => { if (i >= 0 && j >= 0 && i < G && j < G) fogG[j * G + i] = 1; };
function step(dt) {
  if (!paused || net) { // online, the sea keeps moving while one player reads the map
    time += dt; const t = uT.value = time;
    if (running) { playT += dt; const tt = fmtTime(playT); if (tt !== lastTimeTxt) { lastTimeTxt = tt; $('timetxt').textContent = tt; } movePlayer(dt); updatePearls(dt, t); movePal(dt, t); netTick(dt); if (!paused) interact(dt); else if (!$('mapv').hidden && (mapT += dt) > .5) { mapT = 0; drawMap(); } const p = me.position, ci = Math.floor((p.x + 450) / 15), cj = Math.floor((p.z + 450) / 15); for (let j = -3; j < 4; j++) for (let i = -3; i < 4; i++) if (i * i + j * j < 10) { reveal(ci + i, cj + j); if (net?.peer) reveal(Math.floor((pal.position.x + 450) / 15) + i, Math.floor((pal.position.z + 450) / 15) + j); } if ((saveT += dt) > 6) { saveT = 0; store(); } if (toastT > 0 && (toastT -= dt) <= 0) $('toast').classList.remove('on'); }
    animate(me, t, dt); animate(pal, t, dt, 2); camera(dt, t); ambience(dt, t); bossStep(dt, t); if (running) marker();
  }
  R.render(scene, cam);
}
let mapT = 0, last = 0, slow = 0, frames = 0; function loop(n) { requestAnimationFrame(loop); const d = (n - last) / 1000; last = n; step(clamp(d, .001, .05)); if (running && !paused && d < .3) { slow += d; if (++frames === 90) { if (slow / 90 > 1 / 38 && dpr > .8) { dpr = Math.max(.8, dpr * .82); resize(); } slow = frames = 0; } } }

/* ───────── Start ───────── */
const go = $('go'); let fresh = false;
// character.json holds your FBX as base64, because the artifact host does not serve .fbx files
async function loadCharacter() {
  const r = await fetch('character.json'); if (!r.ok) throw new Error('HTTP ' + r.status);
  const rd = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; go.textContent = 'قاعد يتحمّل… ' + (got / 1048576).toFixed(1) + ' MB'; }
  const s = atob(JSON.parse(await new Blob(parts).text()).fbx), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return new FBXLoader().parse(u.buffer, '');
}
loadCharacter().then(m => {
  const box = new THREE.Box3().setFromObject(m), k = 2.3 / (box.max.y - box.min.y); m.scale.multiplyScalar(k); m.traverse(o => { if (o.isMesh && !o.geometry.attributes.normal) smoothNormals(o.geometry); }); const two = cloneSkinned(m); dress(me, m, 0xffffff); dress(pal, two, 0xffb394);
}).catch(e => { console.error('character', e); for (const [b, c] of [[me, 0xf4efe2], [pal, 0xff8465]]) { b.inner = new THREE.Group(); b.inner.add(new THREE.Mesh(new THREE.CapsuleGeometry(.45, 1.2, 6, 14), lam(c))); b.add(b.inner); } }).finally(() => { go.disabled = false; refreshStartUI(); $('duo').disabled = $('make').disabled = $('joinb').disabled = false; });
function begin() { audio(); running = true; paused = false; if (save && !fresh) restore(save); $('start').hidden = true; $('top').hidden = false; document.querySelector('.pad').hidden = false; camT.copy(me.position); if (dev) stick.hidden = false; $('regname').textContent = HUB.name; $('timetxt').textContent = fmtTime(playT); hud(); if (!count) say('البحر', 'هاذاكا باب قلب البحر. كل لؤلؤة تلقاها تشعل فيه ضو. أول وحدة قريبة على يمينك.', 9); }
go.onclick = begin;
$('fresh').onclick = e => { if (e.target.dataset.sure) { resetWorld(); fresh = true; begin(); store(); } else { e.target.dataset.sure = 1; e.target.textContent = 'متأكد؟ التقدم متاعك يتمسح'; } };
requestAnimationFrame(loop);
window.game = { get net() { return net; }, gates, me, pal, pearls, shrines, ground, blocked, colliders, step, K, spot, R, cam, goHome, togglePause, get count() { return count; }, set view(v) { [yaw, pitch] = v; } };
