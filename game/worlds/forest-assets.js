import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* Manifest-driven asset pipeline for the forest stage.
   Every entry is normalised on import: grounded at y = 0 (bbox bottom centre), centred on x/z,
   scaled to `height`, faces +Z, lit by a plain Lambert material. If a .glb fails to load (or the
   entry has no file) a procedural fallback with the same footprint is used, so the stage always runs. */

export const DEFAULT_MANIFEST = {
  base: new URL('../assets/forest/', import.meta.url).href,
  assets: {
    slenderman:        { file: 'slenderman.glb',        height: 4.2 },
    tree_tall:         { file: 'tree.glb',  variant: 'tall',   height: 15 },
    tree_curved:       { file: 'tree.glb',  variant: 'curved', height: 12.5 },
    tree_stump:        { file: 'tree.glb',  variant: 'stump',  height: 4.2 },
    lantern_post:      { file: 'lantern_post.glb',      height: 4.6 },
    whispering_shrine: { file: 'whispering_shrine.glb', height: 3.8 },
    mushroom_ring:     { file: 'mushroom_ring.glb',     width: 7, height: 2.2 },
    rock_cluster:      { procedural: true,               height: 2.2 },
  },
};

const loader = new GLTFLoader();
const cache = new Map();
const loadGLB = url => {
  if (!cache.has(url)) cache.set(url, new Promise((res, rej) => loader.load(url, res, undefined, rej)));
  return cache.get(url);
};

/* take the first mesh of a gltf scene and bake its world matrix into a standalone geometry */
function extract(gltf) {
  let mesh = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (!mesh && o.isMesh) mesh = o; });
  if (!mesh) throw new Error('no mesh');
  const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  return { geo: g, src: Array.isArray(mesh.material) ? mesh.material[0] : mesh.material };
}

/* variants cut from one source tree (the pack ships a single tree model) */
function variantGeo(g, v) {
  const p = g.attributes.position;
  g.computeBoundingBox(); const bb = g.boundingBox, h = bb.max.y - bb.min.y;
  if (v === 'curved') {
    for (let i = 0; i < p.count; i++) {
      const t = (p.getY(i) - bb.min.y) / h;
      p.setX(i, p.getX(i) + Math.pow(t, 2) * h * .22);
      p.setZ(i, p.getZ(i) + Math.sin(t * 3.1) * h * .05);
    }
    p.needsUpdate = true; g.computeVertexNormals();
    return g;
  }
  if (v === 'stump') {
    /* keep only the trunk base: drop every triangle that reaches above the cut line */
    const cut = bb.min.y + h * .26, idx = g.index.array, keep = [];
    for (let i = 0; i < idx.length; i += 3) if (p.getY(idx[i]) < cut && p.getY(idx[i + 1]) < cut && p.getY(idx[i + 2]) < cut) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    g.setIndex(keep);
    const out = g.clone(); // removes unused verts lazily via bounding recompute
    out.computeBoundingBox();
    return out;
  }
  return g;
}

function normalise(geo, o) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox, h = Math.max(1e-4, bb.max.y - bb.min.y), w = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z, 1e-4);
  const s = o.width ? o.width / w : o.height / h;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  geo.scale(s, s, s);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  return geo;
}

/* ----- procedural fallbacks (same footprint, y = 0 at the base) ----- */
const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
function fallback(name, o) {
  const parts = [], add = (g, y = 0, x = 0, z = 0) => { g.translate(x, y, z); parts.push(g); };
  const h = o.height;
  let mat = lam(0xffffff, { flatShading: true }), emissive = false;
  const cols = [];
  const tint = (g, c) => { const col = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  if (name.startsWith('tree')) {
    add(tint(new THREE.CylinderGeometry(h * .018, h * .03, h * .5, 7).translate(0, h * .25, 0), 0x4b3222));
    if (name !== 'tree_stump') [[.34, .17, .5], [.26, .14, .62], [.18, .1, .76]].forEach(([r, hh, y], i) => add(tint(new THREE.ConeGeometry(h * r * .6, h * (hh + .2), 7).translate(0, h * y, 0), [0x1b4724, 0x225629, 0x163b1f][i])));
    else { parts.length = 0; add(tint(new THREE.CylinderGeometry(h * .16, h * .2, h, 8).translate(0, h / 2, 0), 0x3b2a1c)); }
  } else if (name === 'lantern_post') {
    add(tint(new THREE.CylinderGeometry(h * .025, h * .035, h * .85, 6).translate(0, h * .425, 0), 0x3a3f46));
    add(tint(new THREE.BoxGeometry(h * .15, h * .16, h * .15).translate(0, h * .9, 0), 0x6b4a2a));
    add(tint(new THREE.ConeGeometry(h * .13, h * .1, 4).translate(0, h * 1.0, 0), 0x2b2f35));
  } else if (name === 'whispering_shrine') {
    add(tint(new THREE.CylinderGeometry(h * .25, h * .32, h * .22, 8).translate(0, h * .11, 0), 0x6f7378));
    add(tint(new THREE.CylinderGeometry(h * .13, h * .2, h * .55, 8).translate(0, h * .5, 0), 0x7b7f84));
    add(tint(new THREE.BoxGeometry(h * .5, h * .06, h * .4).translate(0, h * .8, 0), 0x8b8f94));
    add(tint(new THREE.CylinderGeometry(h * .03, h * .03, h * .36, 6).rotateZ(Math.PI / 2).translate(0, h * .86, 0), 0xe9d9a8));
  } else if (name === 'mushroom_ring') {
    emissive = true;
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, r = (o.width || 7) * .38, k = .6 + (i % 3) * .25; add(tint(new THREE.SphereGeometry(h * .32 * k, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h * .55 * k, 0), 0x5fe6ff), 0, Math.cos(a) * r, Math.sin(a) * r); add(tint(new THREE.CylinderGeometry(h * .05, h * .07, h * .55 * k, 5).translate(0, h * .27 * k, 0), 0xcdd8f2), 0, Math.cos(a) * r, Math.sin(a) * r); }
  } else if (name === 'slenderman') {
    add(tint(new THREE.CylinderGeometry(h * .04, h * .03, h * .52, 7).translate(0, h * .42, 0), 0x0c0d11));
    add(tint(new THREE.CylinderGeometry(h * .02, h * .015, h * .4, 5).translate(0, h * .2, -h * .02), 0x0c0d11));
    add(tint(new THREE.SphereGeometry(h * .055, 10, 8).scale(.85, 1.25, .9).translate(0, h * .92, 0), 0xe9e6e0));
  } else { /* rock_cluster */
    [[0, 0, .5], [.9, .6, .32], [-.8, .4, .28]].forEach(([x, z, r], i) => { const g = new THREE.IcosahedronGeometry(h * r, 1); g.scale(1, .7, .9); add(tint(g, [0x5c6368, 0x666d72, 0x50575c][i]), h * r * .45, x * h * .5, z * h * .5); });
  }
  const merged = mergeParts(parts);
  mat = emissive ? lam(0xffffff, { vertexColors: true, emissive: 0x2fb8d8, emissiveIntensity: .7 }) : lam(0xffffff, { vertexColors: true, flatShading: true });
  const geo = merged; geo.computeBoundingBox(); const bb = geo.boundingBox; geo.translate(0, -bb.min.y, 0); geo.computeBoundingSphere();
  return { geo, mat };
}

function mergeParts(list) {
  let n = 0, ni = 0;
  const gs = list.map(g => g.index ? g : (g.setIndex([...Array(g.attributes.position.count).keys()]), g));
  gs.forEach(g => { n += g.attributes.position.count; ni += g.index.count; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  gs.forEach(g => {
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3); col.set(g.attributes.color.array, vo * 3);
    for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo;
    vo += g.attributes.position.count; io += g.index.count;
  });
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); m.setAttribute('color', new THREE.BufferAttribute(col, 3));
  m.setIndex(new THREE.BufferAttribute(idx, 1));
  return m;
}

/* ----- public API ----- */
export async function loadForestAssets({ manifestUrl, onProgress } = {}) {
  let man = DEFAULT_MANIFEST;
  if (manifestUrl) {
    try { const r = await fetch(manifestUrl); if (r.ok) { const j = await r.json(); man = { base: new URL('.', new URL(manifestUrl, location.href)).href, assets: { ...DEFAULT_MANIFEST.assets, ...j.assets } }; } } catch { }
  }
  const out = {}, names = Object.keys(man.assets); let done = 0;
  await Promise.all(names.map(async name => {
    const o = man.assets[name];
    let entry = null;
    if (o.file && !o.procedural) {
      try {
        const { geo, src } = extract(await loadGLB(man.base + o.file));
        const g = normalise(variantGeo(geo, o.variant), o);
        const mat = new THREE.MeshLambertMaterial({ map: src.map || null, color: src.color ? src.color.clone() : 0xffffff });
        if (src.map) src.map.anisotropy = 4;
        if (name === 'mushroom_ring' && src.map) { mat.emissiveMap = src.map; mat.emissive = new THREE.Color(0xffffff); mat.emissiveIntensity = .55; }
        entry = { geo: g, mat, loaded: true };
      } catch (e) { console.warn('[forest-assets] fallback for', name, e?.message || e); }
    }
    if (!entry) { const f = fallback(name, o); entry = { geo: f.geo, mat: f.mat, loaded: false }; }
    entry.height = o.height;
    out[name] = entry;
    onProgress?.(++done / names.length, name);
  }));
  return out;
}

export function disposeForestAssets(a) {
  if (!a) return;
  for (const e of Object.values(a)) { e.geo.dispose(); e.mat.map?.dispose(); e.mat.dispose(); }
}

