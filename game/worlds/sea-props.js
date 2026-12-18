// Decor for the sea world, modelled after the concept art (shrine tower, rune arch,
// crystal ring door, broken pillars, grotto cave, pearl clam, coral fans).
import * as THREE from 'three';

const TAU = Math.PI * 2;
let seed = 4242;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const rr = (a, b) => a + (b - a) * rnd();

/* ───────── procedural textures (canvas) ───────── */
function tex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function stoneBase(g, w, h, base) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { g.fillStyle = rnd() < .5 ? 'rgba(255,255,255,.07)' : 'rgba(0,20,30,.08)'; g.beginPath(); g.arc(rr(0, w), rr(0, h), rr(5, 26), 0, TAU); g.fill(); }
  g.strokeStyle = 'rgba(10,30,40,.35)'; g.lineWidth = 1.4;
  for (let i = 0; i < 22; i++) { let x = rr(0, w), y = rr(0, h); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += rr(-14, 14); y += rr(-14, 14); g.lineTo(x, y); } g.stroke(); }
  for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(70,150,110,${rr(.18, .4)})`; g.beginPath(); g.arc(rr(0, w), rr(h * .45, h), rr(3, 11), 0, TAU); g.fill(); }
}
const cache = {};
const stoneTex = (rx = 1, ry = 1, base = '#7c98a0') => (cache['s' + rx + ry + base] ||= tex(256, 256, (g, w, h) => stoneBase(g, w, h, base), rx, ry));
const waveTex = () => cache.wave ||= tex(256, 256, (g, w, h) => {
  stoneBase(g, w, h, '#78939c');
  g.strokeStyle = 'rgba(210,235,240,.5)'; g.lineWidth = 3.2; g.lineCap = 'round';
  for (const [cx, cy] of [[64, 90], [192, 90], [64, 200], [192, 200]]) { g.beginPath(); for (let i = 0; i < 70; i++) { const a = i * .28, r = 3 + i * .62; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  g.strokeStyle = 'rgba(0,25,35,.35)'; g.lineWidth = 2; for (let y = 20; y < h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
}, 1, 1);
const keyTexture = () => cache.key ||= tex(128, 64, (g, w, h) => {
  stoneBase(g, w, h, '#7f9a8c');
  g.strokeStyle = 'rgba(15,40,35,.55)'; g.lineWidth = 4; g.lineJoin = 'miter';
  g.beginPath(); g.moveTo(8, 50); g.lineTo(8, 14); g.lineTo(52, 14); g.lineTo(52, 42); g.lineTo(28, 42); g.lineTo(28, 28); g.lineTo(40, 28); g.stroke();
  g.beginPath(); g.moveTo(72, 50); g.lineTo(72, 14); g.lineTo(116, 14); g.lineTo(116, 42); g.lineTo(92, 42); g.lineTo(92, 28); g.lineTo(104, 28); g.stroke();
}, 28, 3);
const glyphTex = () => cache.glyph ||= tex(64, 64, (g, w, h) => {
  g.clearRect(0, 0, w, h); g.strokeStyle = '#7ff3ff'; g.lineWidth = 5; g.lineCap = 'round'; g.shadowColor = '#37d7ff'; g.shadowBlur = 9;
  g.beginPath(); g.moveTo(16, 10); g.lineTo(16, 54); g.stroke();
  g.beginPath(); g.moveTo(16, 20); g.lineTo(46, 12); g.moveTo(16, 36); g.lineTo(44, 46); g.stroke();
  g.beginPath(); g.arc(44, 30, 7, 0, TAU); g.stroke();
});
const lam = (map, extra = {}) => new THREE.MeshLambertMaterial({ map, flatShading: true, ...extra });

/* ───────── small geometry helpers ───────── */
function rockGeo(r, d = 1, squash = .8) {
  const g = new THREE.IcosahedronGeometry(r, d), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = .8 + .38 * Math.abs(Math.sin(p.getX(i) * 3.1 + p.getY(i) * 2.3 + p.getZ(i) * 1.7)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * squash, p.getZ(i) * k); }
  g.computeVertexNormals(); return g;
}
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const crystalMat = c => new THREE.MeshBasicMaterial({ color: c });

/* ───────── shrine tower (images 2 & 7) ───────── */
export const SHRINE = { orbY: 9.7, solidR: 4.6, solidH: 8 };
export function makeShrine() {
  const g = new THREE.Group(), plain = lam(stoneTex(2, 1)), carved = lam(waveTex());
  g.add(mesh(new THREE.CylinderGeometry(5.1, 5.5, .7, 8), plain, 0, .35, 0));
  g.add(mesh(new THREE.CylinderGeometry(4.3, 4.7, .7, 8), plain, 0, 1.05, 0));
  g.add(mesh(new THREE.CylinderGeometry(2.2, 3.2, 4.4, 8), carved, 0, 3.6, 0));
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + TAU / 16; g.add(mesh(new THREE.BoxGeometry(.6, 3.4, .7), plain, Math.cos(a) * 2.75, 3.4, Math.sin(a) * 2.75)).rotation.y = -a; }
  g.add(mesh(new THREE.CylinderGeometry(3.5, 2.3, 1.1, 8), plain, 0, 6.35, 0));
  g.add(mesh(new THREE.CylinderGeometry(3.7, 3.7, .45, 8), plain, 0, 7.15, 0));
  const R = 2.75;
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU, m = a + TAU / 12;
    g.add(mesh(new THREE.CylinderGeometry(.24, .3, 3.5, 6), plain, Math.cos(a) * R, 9.1, Math.sin(a) * R));
    const arch = mesh(new THREE.TorusGeometry(R * Math.sin(Math.PI / 6), .17, 5, 10, Math.PI), plain, Math.cos(m) * R * Math.cos(Math.PI / 6), 10.8, Math.sin(m) * R * Math.cos(Math.PI / 6));
    arch.rotation.y = -m - Math.PI / 2; g.add(arch);
  }
  const rim = mesh(new THREE.TorusGeometry(2.95, .3, 4, 8), plain, 0, 11.3, 0); rim.rotation.x = Math.PI / 2; rim.rotation.z = Math.PI / 8; g.add(rim);
  const bowl = mesh(new THREE.LatheGeometry([[0, 0], [.5, .05], [1, .35], [1.2, .72], [1.08, .76], [.9, .48], [.5, .28], [0, .28]].map(([x, y]) => new THREE.Vector2(x, y)), 18), plain, 0, 7.4, 0);
  bowl.material = lam(waveTex(), { side: THREE.DoubleSide }); g.add(bowl);
  for (let i = 0; i < 9; i++) { const a = rr(0, TAU), r = rr(4.8, 6.4); g.add(mesh(rockGeo(rr(.5, 1.1), 0), plain, Math.cos(a) * r, .45, Math.sin(a) * r)); } // sandy rubble, like image 7
  return g;
}

/* ───────── rune arch gate (image 3) ───────── */
export function makeArch() {
  const g = new THREE.Group(), plain = lam(stoneTex(1, 3)), carved = lam(waveTex());
  const N = 13, Rm = 8.9, th = 2.4;
  for (const k of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(3.6, 23, 3.6), carved, k * 9.5, 11.5, 0));
    g.add(mesh(new THREE.BoxGeometry(5, 1.5, 5), plain, k * 9.5, 23.6, 0));
    g.add(mesh(new THREE.BoxGeometry(5.2, 1.6, 5.2), plain, k * 9.5, .6, 0));
    for (let i = 0; i < 3; i++) g.add(mesh(rockGeo(rr(1.6, 2.8), 1), plain, k * 9.5 + rr(-3.2, 3.2), rr(.4, 1.2), rr(-2.8, 2.8)));
  }
  for (let i = 0; i < N; i++) {
    const f = (i + .5) / N, phi = Math.PI * (1 - f), key = i === (N - 1) / 2;
    const w = Math.PI * Rm / N * 1.02;
    const b = mesh(new THREE.BoxGeometry(w, th + (key ? 1.6 : 0), key ? 4.2 : 3.4), key ? carved : plain, Math.cos(phi) * (Rm + (key ? .8 : 0)), 24 + Math.sin(phi) * (Rm + (key ? .8 : 0)), 0);
    b.rotation.z = phi - Math.PI / 2; g.add(b);
    if (!key) for (const s of [-1, 1]) {
      const gl = mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: glyphTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), Math.cos(phi) * (Rm - th / 2 + .02), 24 + Math.sin(phi) * (Rm - th / 2 + .02), s * 1.72);
      gl.rotation.z = phi - Math.PI / 2; if (s < 0) gl.rotation.y = Math.PI; g.add(gl);
    }
  }
  return g;
}

/* ───────── hub ring door (image 6) ───────── */
export const ringMaterial = () => lam(keyTexture());
export function makeRingCrystals(R) {
  const g = new THREE.Group(), plain = lam(stoneTex(1, 1));
  [0, 1, 2, 3].forEach(i => {
    const a = i * Math.PI / 2, x = Math.cos(a) * R, y = Math.sin(a) * R, c = i % 2 ? 0xffc070 : 0x6ff0ff;
    const blk = mesh(new THREE.BoxGeometry(4.2, 4.2, 3.6), plain, x, y, 0); blk.rotation.z = a; g.add(blk);
    const cr = mesh(new THREE.OctahedronGeometry(1.2), crystalMat(c), x, y, 0); cr.scale.set(.7, 1.45, .7); cr.rotation.z = a; cr.position.z = 1.9; g.add(cr);
    const cb = cr.clone(); cb.position.z = -1.9; g.add(cb);
  });
  return g;
}

/* ───────── broken pillar pieces (image 5) ───────── */
export function pillarBreak(r) {
  const g = new THREE.Group(), m = lam(stoneTex(1, 1));
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU, h = rr(.6, 1.9) * r;
    const s = mesh(new THREE.BoxGeometry(r * .8, h, r * .7), m, Math.cos(a) * r * .5, h / 2 - .3 * r, Math.sin(a) * r * .5);
    s.rotation.set(rr(-.35, .35), a, rr(-.35, .35)); g.add(s);
  }
  return g;
}
export function pillarRubble(r) {
  const g = new THREE.Group(), m = lam(stoneTex(1, 1));
  for (let i = 0; i < 3; i++) { const a = rr(0, TAU), d = rr(1.9, 3.2) * r; g.add(mesh(rockGeo(rr(.45, .85) * r, 1), m, Math.cos(a) * d, rr(.1, .5), Math.sin(a) * d)); }
  return g;
}
export function makeFallenPillar() {
  const g = new THREE.Group(), plain = lam(stoneTex(1, 1, '#868c84')), carved = lam(waveTex());
  const slab = mesh(new THREE.CylinderGeometry(4.6, 5, .7, 9), plain, 0, .35, 0); g.add(slab);
  const col = new THREE.Group(); col.position.set(-.8, .6, 0); col.rotation.z = -.32;
  col.add(mesh(new THREE.CylinderGeometry(1.5, 1.7, 7, 10), carved, 0, 3.5, 0));
  col.add(mesh(new THREE.CylinderGeometry(2, 2.1, 1, 10), plain, 0, .5, 0));
  for (let i = 0; i < 5; i++) { const a = i / 5 * TAU, f = mesh(new THREE.BoxGeometry(.9, 1.3, .8), plain, Math.cos(a) * .8, 7.2, Math.sin(a) * .8); f.rotation.set(rr(-.4, .4), a, rr(-.4, .4)); col.add(f); }
  g.add(col);
  g.add(mesh(rockGeo(2, 1, .85), lam(stoneTex(1, 1, '#555d5f')), 2.6, 1.7, 1.2));
  g.add(mesh(rockGeo(1.5, 1, .85), lam(stoneTex(1, 1, '#5d6567')), 1.4, 1.1, 3));
  return g;
}

/* ───────── cave extras (image 1) ───────── */
let coralPlaneGeo = null;
export function coralFanGeometry() {
  if (coralPlaneGeo) return coralPlaneGeo;
  const parts = [0, 1, 2].map(i => { const p = new THREE.PlaneGeometry(1, 1); p.translate(0, .5, 0); p.rotateY(i * Math.PI / 3); return p; });
  const pos = [], uv = [], idx = []; let off = 0;
  for (const p of parts) { pos.push(...p.attributes.position.array); uv.push(...p.attributes.uv.array); for (const i of p.index.array) idx.push(i + off); off += p.attributes.position.count; }
  coralPlaneGeo = new THREE.BufferGeometry();
  coralPlaneGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); coralPlaneGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); coralPlaneGeo.setIndex(idx);
  return coralPlaneGeo;
}
let coralMat = null;
export function coralFanMaterial() {
  if (coralMat) return coralMat;
  const t = new THREE.TextureLoader().load(new URL('../coral.png', import.meta.url).href);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return coralMat = new THREE.MeshBasicMaterial({ map: t, alphaTest: .5, side: THREE.DoubleSide });
}
export function caveExtras(topY, capR) {
  const g = new THREE.Group(), plain = lam(stoneTex(1, 1, '#6f8588'));
  for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + .4; g.add(mesh(new THREE.CylinderGeometry(rr(1.6, 2.4), rr(1.8, 2.6), .35, 7), plain, Math.cos(a) * 1.6, .25, Math.sin(a) * 1.6)); }
  const stub = lam(stoneTex(1, 1, '#566b70'));
  for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; g.add(mesh(rockGeo(.55, 0), stub, Math.cos(a) * .55, .35, Math.sin(a) * .55)); }
  g.add(mesh(new THREE.LatheGeometry([[0, 0], [.7, .05], [1.25, .35], [1.35, .6], [1.2, .62], [.95, .42], [.5, .25], [0, .25]].map(([x, y]) => new THREE.Vector2(x, y)), 16), lam(waveTex(), { side: THREE.DoubleSide }), 0, .3, 0));
  const moss = lam(null, { color: 0x3f9a7a });
  for (let i = 0; i < 6; i++) { const a = rr(0, TAU), d = rr(0, capR * .8); const m = mesh(new THREE.SphereGeometry(rr(1, 2.2), 8, 6), moss, Math.cos(a) * d, topY, Math.sin(a) * d); m.scale.y = .28; g.add(m); }
  for (let i = 0; i < 3; i++) { const a = rr(0, TAU), d = rr(1, capR * .6); const c = mesh(coralFanGeometry(), coralFanMaterial(), Math.cos(a) * d, topY, Math.sin(a) * d); c.scale.setScalar(rr(1.8, 2.8)); c.rotation.y = rr(0, 6); g.add(c); }
  return g;
}

/* ───────── pearl clam (image 8) ───────── */
export function clamHalf(tint) {
  const geo = new THREE.SphereGeometry(2.4, 32, 10, 0, TAU, 0, Math.PI / 2), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + .09 * Math.cos(a * 12), y = p.getY(i); p.setXYZ(i, p.getX(i) * k, y * .5 * k, p.getZ(i) * k); }
  geo.computeVertexNormals();
  const g = new THREE.Group(), out = new THREE.Color(tint).lerp(new THREE.Color(0x6f9fb2), .55);
  g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: out })));
  const inner = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xf3d9e8, emissive: 0x4a3a58, emissiveIntensity: .45, side: THREE.BackSide })); inner.scale.setScalar(.95); g.add(inner);
  const lip = mesh(new THREE.TorusGeometry(2.38, .1, 6, 36), new THREE.MeshLambertMaterial({ color: 0xf6eaf0 }), 0, 0, 0); lip.rotation.x = Math.PI / 2; g.add(lip);
  const cone = new THREE.ConeGeometry(.12, .24, 5), bm = new THREE.MeshLambertMaterial({ color: 0xe8e2d6 });
  for (let i = 0; i < 8; i++) { const a = rr(0, TAU), el = rr(.25, 1.1), r = 2.4 * Math.cos(el * .5); const b = mesh(cone, bm, Math.cos(a) * r, Math.sin(el * .5) * 2.4 * .5 * 1.9 + .1, Math.sin(a) * r); b.lookAt(b.position.clone().multiplyScalar(2)); b.rotateX(Math.PI / 2); g.add(b); }
  return g;
}
