import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as E from '../engine.js';
import { loadForestAssets, disposeForestAssets } from './forest-assets.js';

const { $, V, TAU, clamp, lerp, smooth, flat, hash, noise, lam, glow, glowT, beamT, fmtTime } = E;

/* ---- stage layout: named zones, trails and curated landmarks (all fixed, so every reload / room matches) ---- */
const ZONES = {
  spawn:     { name: 'ساحة البداية',      x: 0,   z: 52,  r: 14 },
  campfire:  { name: 'ساحة النار',        x: 0,   z: 0,   r: 20 },
  whisper:   { name: 'درب الهمس',         x: -42, z: 14,  r: 12 },
  crossroad: { name: 'مفترق الفوانيس',    x: 0,   z: -24, r: 16 },
  grove:     { name: 'الغابة العميقة',    x: -54, z: -68, r: 30 },
  exit:      { name: 'بوابة الجبل',       x: 0,   z: -45, r: 12 },
};
const TRAILS = [
  [[0, 62], [5, 44], [-3, 28], [0, 6]],                       // spawn -> campfire
  [[0, 0], [-16, 8], [-30, 10], [-42, 14]],                   // whisper trail to the shrine
  [[0, -6], [3, -24], [-2, -36], [0, -45]],                   // campfire -> exit gate
  [[-46, -24], [-20, -22], [0, -24], [22, -26], [44, -22]],   // east-west crossroads
  [[-20, -24], [-38, -48], [-52, -66]],                       // branch down into the deep grove
];
const LANTERNS = [[-10, 8], [10, 8], [-6, -19], [6, -29], [-4, 38], [5, 24]];
const RINGS = [[22, 30], [-26, 38], [40, -26], [-40, -34], [-52, -72]];
const SHRINE = { x: -42, z: 14 };
const CLUES = [
  'اللوحة تقول: الظل يخاف من الضو. ابقى قريب من الفانوس.',
  'اللوحة تقول: لما تغزرلو برشا، يختفي ويرجع من ورا الشجرة.',
  'اللوحة تقول: دوائر الفطر الزرقاء تهدّي القلب. استناها، لكن ما تبقاش فيها دايما.',
  'اللوحة تقول: في الليلة الرابعة، النار الكبيرة تحب 4 أعمدة تشعل مع بعضها.',
];
const distSeg = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
const trailDist = (x, z) => { let d = 1e9; for (const T of TRAILS) for (let i = 0; i < T.length - 1; i++) d = Math.min(d, distSeg(x, z, T[i][0], T[i][1], T[i + 1][0], T[i + 1][1])); return d; };
const landmarkDist = (x, z) => { let d = 1e9; for (const L of [...LANTERNS, ...RINGS, [SHRINE.x, SHRINE.z]]) d = Math.min(d, Math.hypot(x - L[0], z - L[1])); return d; };

const SIZE = 720, N = 180, CELL = SIZE / N;
const ARENA_R = 230, SHORE_Z = 185;
const WALK_SPEED = 11.5, SPRINT_SPEED = 19.5, GRAVITY = 28, JUMP_VEL = 11.5;

const DAY_DUR = [36, 32, 30, 26];
const NIGHT_DUR = [38, 54, 72, 92];

export function createForestWorld() {
  const { rnd, rr } = E.makeRng(9421);
  const group = new THREE.Group();
  let built = false;

  function terrainHeight(x, z) {
    const r = Math.hypot(x, z);
    const clear = smooth(10, 38, r);
    const hills = (noise(x / 55 + 12, z / 55 + 7) - .42) * 14 + (noise(x / 20, z / 20) - .5) * 4;
    const ridge = smooth(215, 255, r) * 26;
    const shore = smooth(SHORE_Z - 30, SHORE_Z + 45, z);
    const h = (hills * clear + ridge) * (1 - shore) - shore * 5;
    return h;
  }

  const H = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = terrainHeight(i * CELL - SIZE / 2, j * CELL - SIZE / 2);

  function ground(x, z) {
    const u = clamp((x + SIZE / 2) / CELL, 0, N - .001), v = clamp((z + SIZE / 2) / CELL, 0, N - .001);
    const i = Math.floor(u), j = Math.floor(v), k = j * (N + 1) + i;
    return lerp(lerp(H[k], H[k + 1], u - i), lerp(H[k + N + 1], H[k + N + 2], u - i), v - j);
  }

  const colliders = [];
  const tmpC = new THREE.Color(), obj = new THREE.Object3D(), want = V(), palT = V();
  const saveKey = 'great-person-forest-v1';

  // World objects
  let sunDisc, moonDisc, starField, fireLight, fireFlames, fireGlow, fireSparks, sparkP, sparkG;
  let fireBuilt = false, fireFuel = 0; // 0..100
  let torches = [], woodPickups = [], herbPickups = [], totems = [];
  let slender, slenderLimbs = [], slenderTendrils = [], slenderCore, slenderAura;
  let wolves = [], decoys = [], slamTelegraphs = [], fireBeams = [], snowPortal;

  // Gameplay state
  let nightNum = 1; // 1..4
  let isNight = false;
  let phaseT = DAY_DUR[0];
  let wood = 0, hp = 100, stamina = 100;
  let bossActive = false, bossHp = 100, bossMaxHp = 100, bossPhase = 0;
  let stormActive = false, screamTimer = 0, screamTelegraph = 0, stunTimer = 0, extTimer = 0;
  let slenderPos = V(0, 0, -65), slenderState = 'stalk', slenderCool = 0, slenderAlert = 0;
  let heartbeatT = 0, staticT = 0, sonarCool = 0, prog = 0, holdOf = null, pingList = [];
  let completed = false, dead = false, dayStartWood = 0;
  let dust, dustP, dustG, oceanPlane;

  // Asset pipeline + tension AI state
  let assets = null, assetsBuilt = false, innerTrees = [], rockSpots = [];
  let shrine = null, ringPts = [], slenderBody = null, slenderPlain = [];
  let sState = 'distant_stalk', sTimer = 8, sVisT = 0, gazeT = 0, flickT = 0, tension = 0, losT = 0, seen = false;
  let ringIn = -1, ringCool = [0, 0, 0, 0, 0], clueN = 0, shrineDay = -1, shakeT = 0;
  const loadP = loadForestAssets({ onProgress: () => { } }).then(a => { assets = a; if (built) buildAssets(); }).catch(e => console.warn('forest assets', e));

  function makeSlenderMesh() {
    const g = new THREE.Group();
    const suit = lam(0x0c0d11, { flatShading: true });
    const headMat = new THREE.MeshLambertMaterial({ color: 0xe9e6e0, emissive: 0x331111, emissiveIntensity: 0 });
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(.32, .24, 1.85, 8), suit);
    torso.position.y = 2.45;
    const head = new THREE.Mesh(new THREE.SphereGeometry(.32, 12, 10), headMat);
    head.scale.set(.85, 1.25, .9); head.position.y = 3.72;
    const tie = new THREE.Mesh(new THREE.BoxGeometry(.1, .75, .08), lam(0x7a1218));
    tie.position.set(0, 2.75, .24);
    g.add(torso, head, tie);
    slenderPlain = [torso, head, tie];

    slenderLimbs = [];
    for (const k of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(.07, .05, 1.9, 6), suit);
      arm.position.set(k * .42, 2.45, 0);
      arm.rotation.z = k * .08;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(.09, .06, 1.75, 6), suit);
      leg.position.set(k * .16, .88, 0);
      g.add(arm, leg);
      slenderLimbs.push({ arm, leg, side: k });
    }

    slenderTendrils = [];
    const tenMat = new THREE.MeshBasicMaterial({ color: 0x09060a });
    for (let i = 0; i < 8; i++) {
      const t = new THREE.Group();
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(.03, .1, 2.6, 5), tenMat);
      seg.position.y = 1.3;
      t.add(seg);
      t.position.set((i % 2 ? 1 : -1) * .22, 2.6 + (i % 4) * .22, -.18);
      t.visible = false;
      g.add(t);
      slenderTendrils.push(t);
    }

    slenderCore = new THREE.Mesh(new THREE.OctahedronGeometry(.45), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0 }));
    slenderCore.position.set(0, 2.6, .25);
    slenderAura = glow(0xff2a2a, 8, 0);
    slenderAura.position.set(0, 2.8, 0);
    g.add(slenderCore, slenderAura);
    g.visible = false;
    group.add(g);
    return g;
  }

  function build() {
    if (built) return;
    built = true;

    // Ground mesh
    const groundMat = lam(0xffffff, { vertexColors: true });
    const KGRID = 9, M = N / KGRID, hx = (i, j) => H[clamp(j, 0, N) * (N + 1) + clamp(i, 0, N)];
    for (let cj = 0; cj < KGRID; cj++) for (let ci = 0; ci < KGRID; ci++) {
      const p = [], n = [], c = [], ix = [];
      for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) {
        const gi = ci * M + i, gj = cj * M + j, x = gi * CELL - SIZE / 2, z = gj * CELL - SIZE / 2, y = hx(gi, gj);
        const dx = (hx(gi + 1, gj) - hx(gi - 1, gj)) / (2 * CELL), dz = (hx(gi, gj + 1) - hx(gi, gj - 1)) / (2 * CELL), l = Math.hypot(dx, 1, dz);
        p.push(x, y, z); n.push(-dx / l, 1 / l, -dz / l);
        const r = Math.hypot(x, z), sh = smooth(SHORE_Z - 26, SHORE_Z + 12, z);
        tmpC.set(0x284d27).lerp(new THREE.Color(0x4b5e30), noise(x / 18, z / 18));
        tmpC.lerp(new THREE.Color(0x524634), Math.max(smooth(18, 5, r), smooth(4.8, 1.6, trailDist(x, z)) * .85)); // dirt clearing + trails
        tmpC.lerp(new THREE.Color(0xc2b086), sh); // sandy shore
        tmpC.lerp(new THREE.Color(0x4a4d54), smooth(.4, 1.0, Math.hypot(dx, dz)));
        tmpC.multiplyScalar(.82 + noise(x / 6, z / 6) * .28);
        tmpC.toArray(c, c.length);
        if (i < M && j < M) { const k = j * (M + 1) + i; ix.push(k, k + M + 1, k + 1, k + 1, k + M + 1, k + M + 2); }
      }
      const g = new THREE.BufferGeometry(); g.setIndex(ix);
      [['position', p], ['normal', n], ['color', c]].forEach(([a, d]) => g.setAttribute(a, new THREE.Float32BufferAttribute(d, 3)));
      group.add(new THREE.Mesh(g, groundMat));
    }

    // Southern ocean water edge (where you exited the Sea!)
    oceanPlane = new THREE.Mesh(new THREE.PlaneGeometry(760, 260), new THREE.MeshLambertMaterial({ color: 0x166d85, transparent: true, opacity: .88 }));
    oceanPlane.rotation.x = -Math.PI / 2;
    oceanPlane.position.set(0, -1.2, SHORE_Z + 95);
    group.add(oceanPlane);

    // Sky elements: Sun, Moon, Stars
    sunDisc = new THREE.Mesh(new THREE.SphereGeometry(8, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe4a0, fog: false }));
    moonDisc = new THREE.Mesh(new THREE.SphereGeometry(6.5, 16, 12), new THREE.MeshBasicMaterial({ color: 0xdbeeff, fog: false }));
    group.add(sunDisc, moonDisc);

    const starPos = new Float32Array(600 * 3);
    for (let i = 0; i < 600; i++) {
      const a = rnd() * TAU, el = .15 + rnd() * 1.25, rad = 185;
      starPos[i * 3] = Math.cos(a) * Math.cos(el) * rad;
      starPos[i * 3 + 1] = Math.sin(el) * rad;
      starPos[i * 3 + 2] = Math.sin(a) * Math.cos(el) * rad;
    }
    const starG = new THREE.BufferGeometry(); starG.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starField = new THREE.Points(starG, new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, transparent: true, opacity: 0, fog: false }));
    group.add(starField);

    // Fireflies / spores
    const DUST = 320; dustP = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) { dustP[i * 3] = rr(-80, 80); dustP[i * 3 + 1] = rr(1, 14); dustP[i * 3 + 2] = rr(-80, 80); }
    dustG = new THREE.BufferGeometry(); dustG.setAttribute('position', new THREE.BufferAttribute(dustP, 3));
    dust = new THREE.Points(dustG, new THREE.PointsMaterial({ map: glowT, color: 0xc8ff88, size: .45, transparent: true, opacity: .65, depthWrite: false, blending: THREE.AdditiveBlending }));
    dust.frustumCulled = false;
    group.add(dust);

    // Trees & Rocks (instanced)
    const trunks = [], crowns = [], bushes = [], rocks = [];
    for (let i = 0; i < 1550; i++) {
      const a = rr(0, TAU), r = 20 + Math.sqrt(rnd()) * 220;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (z > SHORE_Z - 12) continue;
      if (Math.hypot(x, z + 42) < 12) continue; // keep north mountain trail clear
      if (trailDist(x, z) < 5.5 || landmarkDist(x, z) < 8) continue; // navigable corridors + landmark sightlines
      const y = ground(x, z);
      const t = rnd();
      if (t < .74 && r < 130 && innerTrees.length < 90 && !innerTrees.some(q => Math.hypot(q.x - x, q.z - z) < 9)) {
        const w = rnd(), kind = w < .5 ? 'tree_tall' : w < .85 ? 'tree_curved' : 'tree_stump';
        const sc = rr(.85, 1.2);
        innerTrees.push({ x, y, z, kind, s: sc, ry: rr(0, TAU), c: rr(.8, 1.15) });
        colliders.push({ x, z, r: (kind === 'tree_stump' ? .9 : 1.15) * sc });
        continue;
      }
      if (t < .74) {
        const sc = rr(.9, 1.85);
        trunks.push({ x, y, z, s: [sc * .9, sc * 1.15, sc * .9], ry: rr(0, TAU), c: 0x4b3222 });
        crowns.push({ x, y: y + 3.2 * sc, z, s: [sc * 1.1, sc * 1.35, sc * 1.1], ry: rr(0, TAU), c: [0x1b4724, 0x225629, 0x163b1f][i % 3] });
        colliders.push({ x, z, r: .65 * sc });
      } else if (t < .89) {
        const sc = rr(.8, 1.6);
        bushes.push({ x, y: y + .4, z, s: sc, ry: rr(0, TAU), c: [0x2a5c28, 0x38692e][i % 2] });
      } else {
        const sc = rr(.8, 2.6);
        rocks.push({ x, y: y + sc * .35, z, s: [sc, sc * .7, sc * .9], ry: rr(0, TAU), c: 0x5c6368 });
        if (sc > 1.4) colliders.push({ x, z, r: sc * .85 });
      }
    }

    const scatter = (geo, mat, list) => {
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((o, i) => {
        obj.position.set(o.x, o.y, o.z); obj.rotation.set(0, o.ry || 0, 0);
        Array.isArray(o.s) ? obj.scale.set(...o.s) : obj.scale.setScalar(o.s);
        obj.updateMatrix(); m.setMatrixAt(i, obj.matrix); m.setColorAt(i, tmpC.set(o.c));
      });
      m.computeBoundingSphere(); group.add(m);
    };
    const trunkGeo = new THREE.CylinderGeometry(.35, .52, 4.2, 7); trunkGeo.translate(0, 2.1, 0);
    const pineGeo = mergeGeometries([
      new THREE.ConeGeometry(2.4, 3.8, 7).translate(0, 1.4, 0),
      new THREE.ConeGeometry(1.9, 3.4, 7).translate(0, 3.4, 0),
      new THREE.ConeGeometry(1.3, 2.8, 7).translate(0, 5.2, 0),
    ]);
    scatter(trunkGeo, lam(0xffffff), trunks);
    scatter(pineGeo, lam(0xffffff, { flatShading: true }), crowns);
    scatter(new THREE.DodecahedronGeometry(1.1, 0), lam(0xffffff, { flatShading: true }), bushes);
    rockSpots = rocks;

    // Central Campfire Stone Pit at (0, y, 0)
    const cy = ground(0, 0);
    const pit = new THREE.Group(); pit.position.set(0, cy, 0);
    const stoneM = lam(0x696d73, { flatShading: true });
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * TAU, s = new THREE.Mesh(new THREE.DodecahedronGeometry(.55, 0), stoneM);
      s.position.set(Math.cos(a) * 2.1, .28, Math.sin(a) * 2.1); s.scale.set(1.1, .7, .9);
      pit.add(s);
    }
    const logM = lam(0x5a361d);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(.18, .22, 2.4, 6), logM);
      l.position.y = .32; l.rotation.z = Math.PI / 2 - .25; l.rotation.y = i * Math.PI / 2 + .4;
      pit.add(l);
    }
    fireFlames = new THREE.Group();
    const f1 = new THREE.Mesh(new THREE.ConeGeometry(.95, 2.6, 7), new THREE.MeshBasicMaterial({ color: 0xff7b29 }));
    const f2 = new THREE.Mesh(new THREE.ConeGeometry(.55, 1.9, 6), new THREE.MeshBasicMaterial({ color: 0xffe484 }));
    f1.position.y = 1.25; f2.position.y = 1.05;
    fireFlames.add(f1, f2); fireFlames.visible = false;
    fireGlow = glow(0xff9a44, 16, 0); fireGlow.position.y = 1.8;
    fireLight = new THREE.PointLight(0xff9e4a, 0, 56, 1.15); fireLight.position.set(0, cy + 3.2, 0);
    group.add(fireLight);

    sparkP = new Float32Array(36 * 3);
    sparkG = new THREE.BufferGeometry(); sparkG.setAttribute('position', new THREE.BufferAttribute(sparkP, 3));
    fireSparks = new THREE.Points(sparkG, new THREE.PointsMaterial({ map: glowT, color: 0xffb85c, size: .55, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    pit.add(fireFlames, fireGlow, fireSparks);
    group.add(pit);

    // 2 Protective Side Torches in the clearing
    torches = []; // lantern posts are created by buildAssets() (wrought-iron GLB or procedural fallback)

    // 4 Ancient Fire Totems for Night 4 Boss Fight
    totems = [0, 1, 2, 3].map(i => {
      const a = i * Math.PI / 2 + Math.PI / 4, x = Math.cos(a) * 24, z = Math.sin(a) * 24, y = ground(x, z);
      const tg = new THREE.Group(); tg.position.set(x, y, z);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(.7, 1.05, 5.2, 8), lam(0x434952, { flatShading: true })); col.position.y = 2.6;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(.85), new THREE.MeshLambertMaterial({ color: 0x3b4852, emissive: 0xff9a3c, emissiveIntensity: 0 })); gem.position.y = 6.2;
      const gHalo = glow(0xffaa4c, 12, 0); gHalo.position.y = 6.2;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(.7, .7, 36, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd27a, map: beamT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); beam.position.y = 24;
      tg.add(col, gem, gHalo, beam); tg.visible = false; group.add(tg);
      return { i, x, y, z, pos: V(x, y + 2, z), g: tg, gem, gHalo, beam, lit: false };
    });

    // Wood pickups pool (scattered throughout the forest!)
    const woodLogGeo = mergeGeometries([
      new THREE.CylinderGeometry(.22, .25, 1.7, 7).rotateZ(Math.PI / 2),
      new THREE.CylinderGeometry(.2, .22, 1.5, 7).rotateZ(Math.PI / 2).rotateY(.45).translate(0, .25, .22),
    ]);
    const woodMat = lam(0x8e572c, { emissive: 0x44240b, emissiveIntensity: .35 });
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Group();
      const mesh = new THREE.Mesh(woodLogGeo, woodMat);
      const gl = glow(0xffc978, 3.6, .55); gl.position.y = .7;
      m.add(mesh, gl);
      group.add(m);
      woodPickups.push({ g: m, pos: V(), active: false, big: i % 4 === 0 });
    }

    // Healing herbs pool
    const herbGeo = new THREE.DodecahedronGeometry(.45, 0);
    const herbMat = lam(0x4ee68a, { emissive: 0x22aa55, emissiveIntensity: .6 });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Group();
      m.add(new THREE.Mesh(herbGeo, herbMat), glow(0x6effa8, 3.2, .5));
      group.add(m);
      herbPickups.push({ g: m, pos: V(), active: false });
    }

    // Slender Man & Enemies
    slender = makeSlenderMesh();
    for (let i = 0; i < 3; i++) {
      const w = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(.7, .7, 1.7), lam(0x16141a)); body.position.y = .65;
      const head = new THREE.Mesh(new THREE.BoxGeometry(.46, .46, .6), lam(0x16141a)); head.position.set(0, .9, 1.0);
      for (const k of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.07), new THREE.MeshBasicMaterial({ color: 0xff3030 })); e.position.set(k * .13, .98, 1.28); w.add(e); }
      w.add(body, head); w.visible = false; group.add(w);
      wolves.push({ g: w, pos: V(), ang: rr(0, TAU), active: false, cd: 0 });
    }
    for (let i = 0; i < 2; i++) {
      const d = new THREE.Group();
      d.add(new THREE.Mesh(new THREE.CylinderGeometry(.26, .2, 3.3, 6), new THREE.MeshBasicMaterial({ color: 0x0a0a0e, transparent: true, opacity: .72 })));
      d.children[0].position.y = 1.65;
      d.visible = false; group.add(d);
      decoys.push({ g: d, pos: V(), active: false, life: 0 });
    }
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(1.2, 4.6, 28), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: .75, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; m.visible = false; group.add(m);
      slamTelegraphs.push({ m, pos: V(), t: 0, active: false });
    }
    for (let i = 0; i < 4; i++) {
      const bm = new THREE.Mesh(new THREE.CylinderGeometry(.32, .32, 1, 8), new THREE.MeshBasicMaterial({ color: 0xffdc72, transparent: true, opacity: .9, blending: THREE.AdditiveBlending }));
      bm.visible = false; group.add(bm);
      fireBeams.push({ m: bm, life: 0 });
    }

    // Mountain Trail Gate (opens after Boss is defeated!)
    const ny = ground(0, -45);
    snowPortal = new THREE.Group(); snowPortal.position.set(0, ny, -45);
    const archL = new THREE.Mesh(new THREE.CylinderGeometry(.9, 1.2, 11, 8), stoneM); archL.position.set(-5, 5.5, 0);
    const archR = new THREE.Mesh(new THREE.CylinderGeometry(.9, 1.2, 11, 8), stoneM); archR.position.set(5, 5.5, 0);
    const archT = new THREE.Mesh(new THREE.BoxGeometry(12.5, 1.8, 2.2), stoneM); archT.position.set(0, 11.2, 0);
    const pGlow = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 10), new THREE.MeshBasicMaterial({ color: 0xa6e8ff, transparent: true, opacity: .55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    pGlow.position.set(0, 5.2, 0);
    snowPortal.add(archL, archR, archT, pGlow, glow(0x9be7ff, 18, .6));
    snowPortal.visible = false;
    group.add(snowPortal);

    if (assets) buildAssets();
  }

  /* Everything that depends on the GLB pack (or its procedural fallbacks). Runs once, as soon as both the
     base stage and the assets exist, whichever finishes last. */
  function buildAssets() {
    if (assetsBuilt || !assets || !built) return;
    assetsBuilt = true;
    const A = assets;
    const flag = m => { m.castShadow = true; m.receiveShadow = true; };
    const instance = (a, list, cell = 90) => {
      const cells = {};
      list.forEach(o => (cells[Math.floor(o.x / cell) + ',' + Math.floor(o.z / cell)] ||= []).push(o));
      Object.values(cells).forEach(L => {
        const m = new THREE.InstancedMesh(a.geo, a.mat, L.length);
        L.forEach((o, i) => {
          obj.position.set(o.x, o.y, o.z); obj.rotation.set(0, o.ry || 0, 0); obj.scale.setScalar(o.s); obj.updateMatrix();
          m.setMatrixAt(i, obj.matrix); m.setColorAt(i, tmpC.setScalar(o.c ?? 1));
        });
        m.computeBoundingSphere(); flag(m); group.add(m);
      });
    };

    // trees (3 variants) + rock clusters, instanced with per-instance scale / rotation / tint
    for (const k of ['tree_tall', 'tree_curved', 'tree_stump']) instance(A[k], innerTrees.filter(t => t.kind === k));
    instance(A.rock_cluster, rockSpots.slice(0, 70).map(o => ({ x: o.x, z: o.z, y: ground(o.x, o.z) - .1, s: o.s[0] * .7, ry: o.ry, c: .8 + (o.s[0] % .4) })), 120);

    // lantern posts: toggleable beacons (replace the old procedural torches)
    const LH = A.lantern_post.height;
    torches = LANTERNS.map(([x, z]) => {
      const y = ground(x, z), tg = new THREE.Group(); tg.position.set(x, y, z); tg.rotation.y = hash(x, z) * TAU;
      const post = new THREE.Mesh(A.lantern_post.geo, A.lantern_post.mat); flag(post);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(.3, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb050 })); flame.position.y = LH * .8; flame.visible = false;
      const halo = glow(0xffa84a, 8, .1); halo.position.y = LH * .8;
      const lt = new THREE.PointLight(0xffaa55, 0, 28, 1.2); lt.position.set(x, y + LH * .85, z);
      tg.add(post, flame, halo); group.add(tg, lt);
      colliders.push({ x, z, r: .5 });
      return { x, y, z, pos: V(x, y + 1.5, z), flame, halo, lt, lit: false, fuel: 0 };
    });

    // whispering shrine (clues)
    {
      const y = ground(SHRINE.x, SHRINE.z), g = new THREE.Group(); g.position.set(SHRINE.x, y, SHRINE.z); g.rotation.y = Math.atan2(-SHRINE.x, -SHRINE.z);
      const m = new THREE.Mesh(A.whispering_shrine.geo, A.whispering_shrine.mat); flag(m);
      const gl = glow(0xffd98a, 7, .55); gl.position.y = A.whispering_shrine.height * .95;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, 30, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd9a0, map: beamT, transparent: true, opacity: .22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); beam.position.y = 17;
      g.add(m, gl, beam); group.add(g);
      colliders.push({ x: SHRINE.x, z: SHRINE.z, r: 1.3 });
      shrine = { x: SHRINE.x, z: SHRINE.z, y, pos: V(SHRINE.x, y + 2, SHRINE.z), glow: gl };
    }

    // bioluminescent mushroom rings = temporary safe pockets
    ringPts = RINGS.map(([x, z]) => { const p = { x, z, y: ground(x, z), halo: glow(0x6fe8ff, 17, .35) }; p.halo.position.set(x, p.y + 1.6, z); group.add(p.halo); return p; });
    instance(A.mushroom_ring, ringPts.map((p, i) => ({ x: p.x, y: p.y - .2, z: p.z, s: 1, ry: i * 1.7, c: 1 })), 400);

    // Slenderman model replaces the primitive suit; tendrils / aura / core stay on top
    slenderBody = new THREE.Mesh(A.slenderman.geo, A.slenderman.mat); flag(slenderBody);
    slender.add(slenderBody);
    slenderPlain.forEach(m => m.visible = false);
    slenderLimbs.forEach(l => { l.arm.visible = false; l.leg.visible = false; });
    slenderTendrils.forEach(t => t.position.y += .7);
    slenderCore.position.y = 3.3; slenderAura.position.y = 3.2;
    hud();
  }

  /* ---- Slenderman perception helpers ---- */
  let gfxHidden = false;
  const tmpD = V(), tmpH = V(), camDir = V();
  function setSlenderHidden(h) {
    if (h === gfxHidden) return;
    gfxHidden = h; slender.traverse(o => o.layers.set(h ? 1 : 0)); // camera renders layer 0 only
  }
  /* 2D segment vs trunk/rock circles: true when something solid stands between a and b */
  function occluded(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
    for (const c of colliders) {
      const t = ((c.x - a.x) * dx + (c.z - a.z) * dz) / l2;
      if (t < .04 || t > .96) continue;
      if (Math.hypot(a.x + dx * t - c.x, a.z + dz * t - c.z) < c.r + .15) return true;
    }
    return false;
  }
  function slenderSeen() {
    if (gfxHidden) return false;
    tmpH.set(slenderPos.x, slenderPos.y + 3.4, slenderPos.z);
    const to = tmpD.subVectors(tmpH, E.cam.position), d = to.length();
    if (d > 62) return false;
    E.cam.getWorldDirection(camDir);
    if (camDir.dot(to.divideScalar(d || 1)) < .8) return false;
    return !occluded(E.cam.position, tmpH);
  }
  function slenderVanish() { sState = 'flicker_vanish'; flickT = .9; gazeT = 0; E.sfx.staticBuzz(.7); }
  /* teleport to a trunk/rock outside the player's view, 24-42m away, and stand just behind it */
  function relocateBehindCover() {
    const P = E.me.position, look = V(Math.sin(E.yaw), 0, Math.cos(E.yaw));
    let best = null, bs = -1e9;
    for (let n = 0; n < 40; n++) {
      const c = colliders[Math.floor(rnd() * colliders.length)]; if (!c) break;
      const dx = c.x - P.x, dz = c.z - P.z, d = Math.hypot(dx, dz);
      if (d < 24 || d > 42 || Math.hypot(c.x, c.z) < 20) continue;
      const facing = (dx * look.x + dz * look.z) / d; // 1 = dead ahead
      const score = -Math.abs(d - 32) * .1 + (facing > .5 ? 1.5 : 0) + rnd(); // behind a trunk that is in front of us = glimpsed, not seen
      if (score > bs) { bs = score; best = { c, dx: dx / d, dz: dz / d }; }
    }
    if (best) slenderPos.set(best.c.x + best.dx * (best.c.r + 1.5), 0, best.c.z + best.dz * (best.c.r + 1.5));
    else { const a = E.yaw + Math.PI + rr(-.8, .8); slenderPos.set(P.x + Math.sin(a) * 32, 0, P.z + Math.cos(a) * 32); }
    slenderPos.y = ground(slenderPos.x, slenderPos.z); slender.position.copy(slenderPos);
  }

  function spawnWoodWave(count = 16, nearArena = false) {
    let placed = 0;
    for (const w of woodPickups) {
      if (w.active || placed >= count) continue;
      const a = rr(0, TAU), r = nearArena ? rr(14, 42) : rr(18, 125);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (z > SHORE_Z - 18) continue;
      const y = ground(x, z);
      w.pos.set(x, y + .35, z);
      w.g.position.copy(w.pos); w.g.rotation.y = rr(0, TAU);
      w.g.scale.setScalar(w.big ? 1.35 : 1);
      w.g.visible = true; w.active = true;
      placed++;
    }
  }

  function spawnHerbs(count = 4) {
    let placed = 0;
    for (const h of herbPickups) {
      if (h.active || placed >= count) continue;
      const a = rr(0, TAU), r = rr(22, 95);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (z > SHORE_Z - 20) continue;
      h.pos.set(x, ground(x, z) + .55, z);
      h.g.position.copy(h.pos); h.g.visible = true; h.active = true;
      placed++;
    }
  }

  function spawnPing(target, color = 0xffdca0) {
    const s = glow(color, 5.5);
    s.position.copy(E.me.position).add(V(0, 1.5, 0));
    group.add(s);
    const bd = s.position.distanceTo(target) || 1;
    pingList.push({ s, a: s.position.clone(), b: target.clone(), t: 0, d: Math.min(bd, 45) / bd });
  }

  function setupNight(n) {
    nightNum = n; isNight = true; phaseT = NIGHT_DUR[n - 1];
    stormActive = false; screamTimer = n >= 3 ? 11 : 999; screamTelegraph = 0; extTimer = n >= 2 ? 12 : 999;
    slenderAlert = 0;
    const ang = rr(0, TAU), dist = n === 4 ? 34 : 58;
    slenderPos.set(Math.cos(ang) * dist, ground(Math.cos(ang) * dist, Math.sin(ang) * dist), Math.sin(ang) * dist);
    slender.position.copy(slenderPos);
    slender.visible = true;
    setSlenderHidden(false); sState = 'distant_stalk'; sTimer = rr(8, 14); gazeT = 0; seen = false; losT = 0;
    slenderTendrils.forEach((t, i) => t.visible = n >= 2 && i < (n === 2 ? 4 : n === 3 ? 6 : 8));
    slenderCore.material.opacity = n === 4 ? .9 : 0;

    if (n >= 2) {
      wolves.forEach((w, i) => {
        w.active = i < (n === 2 ? 2 : 3);
        const wa = rr(0, TAU), wr = rr(42, 72);
        w.pos.set(Math.cos(wa) * wr, ground(Math.cos(wa) * wr, Math.sin(wa) * wr), Math.sin(wa) * wr);
        w.g.position.copy(w.pos); w.g.visible = w.active; w.cd = 0;
      });
    }
    if (n === 4) {
      bossActive = true; bossHp = bossMaxHp = 100; bossPhase = 0;
      slender.scale.setScalar(1.65);
      totems.forEach(t => { t.lit = false; t.g.visible = true; t.gem.material.emissiveIntensity = 0; t.gHalo.material.opacity = 0; t.beam.material.opacity = 0; });
      spawnWoodWave(14, true);
      $('bosshud').hidden = false;
      $('bosstitle').textContent = 'سيد الظلام — البوس الأخير';
      $('bossbar').style.width = '100%';
      E.sfx.scream();
      E.say('الليلة 4: سيد الظلام!', 'أشعل أعمدة النار الـ4 باللوح باش تضربو وتهزمو!', 9);
    } else {
      slender.scale.setScalar(n === 1 ? 1.15 : n === 2 ? 1.25 : 1.38);
      const msgs = [
        ['الليلة الأولى بدات', 'ابقى حذا النار واستعمل الكشّاف كان قرب سلندر مان.', 7],
        ['الليلة الثانية: تطور!', 'الليل أطول، وسلندر مان ولّى ينجم يطفّي النار! رد بالك على الحطب.', 8],
        ['الليلة الثالثة: الرعب!', 'ولّى يصرخ ويعمل عواصف وأشباح! شد روحك حتى للصبح.', 8],
      ];
      E.say(...msgs[n - 1]);
    }
  }

  function setupDay(n, retry = false) {
    nightNum = n; isNight = false; phaseT = DAY_DUR[n - 1];
    bossActive = false; stormActive = false; screamTelegraph = 0; stunTimer = 0;
    slender.visible = false; setSlenderHidden(false); tension = 0;
    wolves.forEach(w => { w.active = false; w.g.visible = false; });
    decoys.forEach(d => { d.active = false; d.g.visible = false; });
    slamTelegraphs.forEach(s => { s.active = false; s.m.visible = false; });
    totems.forEach(t => { t.g.visible = false; });
    $('bosshud').hidden = true;
    hp = Math.min(100, retry ? 100 : hp + 35);
    stamina = 100;
    if (retry) {
      wood = Math.max(wood, 5);
      E.me.position.set(0, ground(0, 8) + 1.3, 8); E.me.vel.set(0, 0, 0);
      E.pal.position.set(3, ground(3, 10) + 1.3, 10);
      fireFuel = fireBuilt ? Math.max(fireFuel, 55) : 0;
    } else {
      dayStartWood = wood;
    }
    spawnWoodWave(16, n >= 3);
    spawnHerbs(3);
    if (!retry && n > 1) {
      E.chime([392, 493.88, 587.33, 783.99]);
      E.say(`الصباح ${n}`, 'عشت ليلة أخرى! لم برشا لوح قبل ما يطيح الليل الجاي.', 7);
    }
  }

  function reset(hard = false) {
    if (!built) return;
    completed = false; dead = false; bossActive = false;
    nightNum = 1; isNight = false; phaseT = DAY_DUR[0];
    wood = 0; hp = 100; stamina = 100; fireBuilt = false; fireFuel = 0; dayStartWood = 0;
    sonarCool = 0; prog = 0; holdOf = null;
    torches.forEach(t => { t.lit = false; t.fuel = 0; t.flame.visible = false; t.lt.intensity = 0; });
    totems.forEach(t => { t.lit = false; t.g.visible = false; });
    woodPickups.forEach(w => { w.active = false; w.g.visible = false; });
    herbPickups.forEach(h => { h.active = false; h.g.visible = false; });
    wolves.forEach(w => { w.active = false; w.g.visible = false; });
    decoys.forEach(d => { d.active = false; d.g.visible = false; });
    slamTelegraphs.forEach(s => { s.active = false; s.m.visible = false; });
    fireBeams.forEach(b => { b.life = 0; b.m.visible = false; });
    while (pingList.length) { const q = pingList.pop(); group.remove(q.s); q.s.material.dispose(); }
    slender.visible = false; snowPortal.visible = false; setSlenderHidden(false); tension = 0; ringIn = -1; ringCool.fill(0); clueN = 0; shrineDay = -1;
    fireFlames.visible = false; fireLight.intensity = 0; fireGlow.material.opacity = 0;
    E.setPlayT(0);
    E.me.position.set(0, ground(0, 52) + 1.3, 52); E.me.vel.set(0, 0, 0); E.me.rotation.set(0, Math.PI, 0);
    E.pal.position.set(3, ground(3, 54) + 1.3, 54); E.pal.vel.set(0, 0, 0);
    E.setView(Math.PI, -.06);
    spawnWoodWave(18, false);
    spawnHerbs(4);
    if (hard) localStorage.removeItem(saveKey);
    hud();
  }

  function hud() {
    $('cnt').textContent = `${wood} لوح`;
    $('bar').firstChild.style.width = clamp(wood / 10 * 100, 0, 100) + '%';
    if (completed) {
      $('next').textContent = 'امشي لبوابة الجبل المثلج في الشمال!';
    } else if (bossActive) {
      const litN = totems.filter(t => t.lit).length;
      $('next').textContent = `أشعل أعمدة النار (${litN}/4) باش تهزم سيد الظلام!`;
    } else if (!fireBuilt) {
      $('next').textContent = wood >= 3 ? 'عندك 3 لوح! امشي للموقد في الوسط وأصنع النار' : `لم ${3 - wood} لوح أخرى باش تصنع النار قبل الليل`;
    } else {
      $('next').textContent = isNight ? (fireFuel < 25 ? 'النار قريب تطفى! زيدها لوح!' : 'ابقي النار شاعلة حتى يطلع النهار') : 'لم اللوح وزيد قوّي النار لليل الجاي';
    }
    $('regname').textContent = completed ? 'غابة الفجر' : stormActive ? 'عاصفة الظلام' : isNight ? `الليل ${nightNum} / 4` : `النهار ${nightNum}`;
    $('daypill').className = 'pill ' + (isNight ? 'night' : 'day');
    $('daytxt').textContent = completed ? 'أمان' : isNight ? `الليل ${nightNum}` : `النهار ${nightNum}`;
    $('daytm').textContent = completed ? 'فجر' : fmtTime(phaseT);
    $('hpbar').style.width = clamp(hp, 0, 100) + '%';
    $('hpbar').style.background = hp > 45 ? '#6fe0a0' : hp > 22 ? '#ffb84d' : '#ff4d4d';
    $('firelbl').textContent = 'النار';
    $('firebar').style.width = clamp(fireFuel, 0, 100) + '%';
    $('stmbar').style.width = clamp(stamina, 0, 100) + '%';
    if (bossActive) $('bossbar').style.width = clamp(bossHp / bossMaxHp * 100, 0, 100) + '%';
  }

  function store() {
    if (!E.running || dead) return;
    try {
      localStorage.setItem(saveKey, JSON.stringify({
        n: nightNum, w: wood, fb: fireBuilt, ff: Math.round(fireFuel), hp: Math.round(hp),
        c: completed, t: Math.round(E.playT),
      }));
    } catch { }
  }
  function restore(d) {
    if (!d) return;
    nightNum = clamp(d.n || 1, 1, 4);
    wood = d.w || 0; fireBuilt = !!d.fb; fireFuel = d.ff || 0; hp = d.hp || 100;
    completed = !!d.c; E.setPlayT(d.t || 0);
    if (completed) { snowPortal.visible = true; }
    else { setupDay(nightNum, true); }
    hud();
  }

  function damage(amt, msg) {
    if (dead || completed) return;
    hp = Math.max(0, hp - amt);
    E.sfx.hit();
    $('fx').style.background = 'radial-gradient(circle,transparent 35%,rgba(220,20,20,.68) 100%)';
    $('fx').style.opacity = .9;
    setTimeout(() => { if (!dead) $('fx').style.opacity = 0; }, 220);
    if (msg) E.say(msg, '', 2.5);
    if (hp <= 0) {
      dead = true;
      E.showDeadScreen({
        title: `غلبك الظلام في الليلة ${nightNum}`,
        desc: 'النار تحميك من سلندر مان! لم اللوح في النهار وخلي النار ديما شاعلة.',
        onRetry: () => {
          dead = false;
          setupDay(nightNum, true);
          hud();
        },
      });
    }
  }

  function fireBeamAtBoss(totem) {
    const bm = fireBeams.find(b => b.life <= 0);
    if (bm) {
      const a = V(totem.x, totem.y + 6.2, totem.z);
      const b = slender.position.clone().add(V(0, 3.8, 0));
      const len = a.distanceTo(b);
      bm.m.scale.set(1, len, 1);
      bm.m.position.copy(a).lerp(b, .5);
      bm.m.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
      bm.m.visible = true; bm.life = .9;
    }
    E.sfx.blast();
    bossHp = Math.max(0, bossHp - 25);
    slenderPos.addScaledVector(slenderPos.clone().normalize(), 18); // knockback
    if (bossHp <= 0) {
      bossActive = false; completed = true; isNight = false;
      slender.visible = false; snowPortal.visible = true;
      wolves.forEach(w => { w.active = false; w.g.visible = false; });
      slamTelegraphs.forEach(s => { s.active = false; s.m.visible = false; });
      $('bosshud').hidden = true;
      $('fx').style.opacity = 0; $('fx').className = '';
      E.chime([261.63, 329.63, 392, 523.25, 659.25, 783.99]);
      store(); hud();
      setTimeout(() => {
        const m = Math.max(1, Math.round(E.playT / 60));
        E.showEndScreen({
          title: 'انتصرت على سيد الظلام!',
          stats: `نجوت 4 ليالي وهزمت البوس في ${m} دقيقة.`,
          desc: 'الشمس طلعت على الغابة، والطريق تفتح للشمال نحو المرحلة الجاية: الجبل المثلج!',
          nextLabel: 'اطلع للجبل المثلج (العالم الثالث)',
          onNext: () => E.transitionToWorld('snow'),
        });
      }, 900);
    } else {
      E.say('ضربة قوية!', `بقا لسيد الظلام ${Math.ceil(bossHp / 25)} دروع!`, 4);
    }
  }

  function bodyWalk(b, dt) {
    const p = b.position;
    const nx = clamp(p.x + b.vel.x * dt, -ARENA_R, ARENA_R);
    const nz = clamp(p.z + b.vel.z * dt, -ARENA_R, SHORE_Z + 6);
    p.x = nx; p.z = nz;
    for (const c of colliders) {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + .55;
      if (d < m && d > .001) { p.x = c.x + dx / d * m; p.z = c.z + dz / d * m; }
    }
    const g = ground(p.x, p.z) + 1.25;
    if (p.y > g || b.vel.y > 0) {
      b.vel.y -= GRAVITY * dt;
      p.y += b.vel.y * dt;
      if (p.y <= g) { p.y = g; b.vel.y = 0; b.grounded = true; }
      else b.grounded = false;
    } else {
      p.y = lerp(p.y, g, 1 - Math.exp(-dt * 20));
      b.vel.y = 0; b.grounded = true;
    }
  }

  function interact(dt) {
    let o = null; const P = E.me.position, inp = E.getInput();
    const firePos = V(0, ground(0, 0), 0);
    if (flat(P, firePos) < 5.5) {
      if (!fireBuilt) o = wood >= 3 ? { k: 'build', txt: 'شد E باش تصنع وتشعل النار (3 لوح)', f: () => { wood -= 3; fireBuilt = true; fireFuel = 85; E.sfx.ignite(); E.say('النار شعلت!', 'ابقيها شاعلة باللوح باش تحميك من الوحوش في الليل.', 5); hud(); store(); } } : { txt: `تحتاج ${3 - wood} لوح أخرى باش تصنع النار` };
      else if (fireFuel < 96) o = wood >= 1 ? { k: 'feed', txt: 'شد E باش تزيد لوح للنار (+38%)', f: () => { wood -= 1; fireFuel = Math.min(100, fireFuel + 38); hp = Math.min(100, hp + 15); E.sfx.ignite(); hud(); } } : { txt: 'يلزمك لوح باش تزيد النار!' };
    }
    for (const tr of torches) {
      if (!tr.lit && flat(P, tr) < 4.5 && fireBuilt) {
        o = wood >= 2 ? { k: tr, txt: 'شد E باش تشعل الفانوس (2 لوح)', f: () => { wood -= 2; tr.lit = true; tr.fuel = 100; E.sfx.ignite(); E.say('فانوس شعل', 'وسّعت منطقة الأمان!', 4); hud(); } } : { txt: 'الفانوس يحب 2 لوح' };
      }
    }
    if (shrine && flat(P, shrine) < 4.6) {
      const phase = nightNum * 2 + (isNight ? 1 : 0);
      o = { k: 'shrine', dur: .6, txt: 'شد E باش تقرا اللوحة الهامسة', f: () => {
        const first = shrineDay !== phase; shrineDay = phase;
        if (first) { wood += 2; E.sfx.wood(); }
        E.say('اللوحة الهامسة', CLUES[clueN++ % CLUES.length] + (first ? ' (لقيت 2 لوح تحتها)' : ''), 8); hud();
      } };
    }
    if (bossActive) {
      for (const tm of totems) {
        if (!tm.lit && flat(P, tm) < 5.2) {
          o = wood >= 1 ? { k: tm, txt: 'شد E باش تشعل عمود النار وتضرب البوس (1 لوح)', f: () => { wood -= 1; tm.lit = true; tm.gem.material.emissiveIntensity = 1.6; tm.gHalo.material.opacity = .9; tm.beam.material.opacity = .5; fireBeamAtBoss(tm); hud(); } } : { txt: 'تحتاج 1 لوح متوهج باش تشعل العمود!' };
        }
      }
    }
    if (completed && flat(P, snowPortal.position) < 6.5) {
      o = { k: 'snow', txt: 'شد E باش تطلع للجبل المثلج (العالم الثالث)', f: () => E.transitionToWorld('snow') };
    }
    for (const w of woodPickups) {
      if (!w.active) continue;
      if (flat(P, w.pos) < 3.6) {
        o = { k: w, dur: .3, txt: w.big ? 'شد E باش تلم 2 لوح' : 'شد E باش تلم لوح', f: () => { w.active = false; w.g.visible = false; wood += w.big ? 2 : 1; E.sfx.wood(); hud(); } };
      }
    }
    const b = $('act'); b.hidden = !o; if (!o) { prog = 0; return; }
    const tx = E.dev ? o.txt.replace('شد E', 'اضغط وشد') : o.txt;
    if (b.lastChild.textContent !== tx) b.lastChild.textContent = tx;
    b.className = o.f ? '' : 'info';
    if (holdOf !== o.k) { prog = 0; holdOf = o.k; }
    const dur = o.dur || .85;
    prog = o.f && inp.act ? prog + dt / dur : 0;
    b.firstChild.style.transform = `scaleX(${Math.min(prog, 1)})`;
    if (prog >= 1) { prog = 0; o.f(); }
  }

  const api = {
    id: 'forest',
    title: 'العالم الثاني: الغابة المظلمة',
    desc: 'خرجت من الماء لغابة كبيرة فيها ليل ونهار! لم اللوح قبل الغروب باش تشعل النار، واصمد قدام سلندر مان المتطور حتى تهزم البوس.',
    pcKeys: 'WASD للحركة، Shift للجري، Space للقفز، E لجمع اللوح وإشعال النار، F لكشّاف اللوح/النار، Esc للقائمة.',
    touchKeys: 'الدائرة على اليسار للمشي، اسحب على اليمين للكاميرا، فوق للقفز، اجري للسرعة، وشد الزر للتفاعل.',
    hasMap: false,
    supportsOnline: false,
    ambientNote: false,
    mount() {
      build();
      E.scene.add(group);
      E.scene.fog.density = .012;
      E.flashLight.intensity = 0;
      $('orb').className = 'orb wood';
      $('surv').hidden = false;
      $('bosshud').hidden = true;
      $('up').lastChild.textContent = 'اقفز';
      $('down').hidden = true;
      $('boost').hidden = false;
      $('boost').lastChild.textContent = 'اجري';
      $('sonar').lastChild.textContent = 'كشّاف';
      reset();
    },
    unmount() {
      E.scene.remove(group);
      E.flashLight.intensity = 0;
      $('surv').hidden = true;
      $('bosshud').hidden = true;
      $('fx').style.opacity = 0;
      $('fx').className = '';
    },
    onBegin() {
      E.camT.copy(E.me.position);
      $('surv').hidden = false;
      $('boost').hidden = false;
      $('timetxt').textContent = fmtTime(E.playT);
      hud();
      if (!fireBuilt && nightNum === 1 && !isNight) {
        E.say('خرجت من الماء: الغابة', 'لم على الأقل 3 لوح قبل ما يطيح الليل وأصنع النار في وسط الساحة!', 9);
      }
    },
    reset,
    store,
    restore,
    loadSave() { try { return JSON.parse(localStorage.getItem(saveKey)); } catch { return null; } },
    hasSaveProgress: s => !!s && (s.n > 1 || s.w > 0 || s.fb || s.c),
    formatSaveInfo: s => s.c ? 'الغابة مكتملة! الطريق مفتوح للجبل المثلج' : `الليلة ${s.n || 1} / 4 • اللوح: ${s.w || 0}`,
    getPauseStat: () => `المرحلة: ${isNight ? 'الليل' : 'النهار'} ${nightNum}/4  •  اللوح: ${wood}  •  الوقت: ${fmtTime(E.playT)}`,
    onSonar() {
      if (sonarCool > 0) return; sonarCool = 4;
      E.note(520, .14, 1.2);
      if (isNight && fireFuel < 35) {
        spawnPing(V(0, ground(0, 0) + 2, 0), 0xff9a44);
        return E.say('طريق النار', 'النار في وسط الساحة!', 2.5);
      }
      let best = null, bd = 180;
      for (const w of woodPickups) if (w.active) { const d = w.pos.distanceTo(E.me.position); if (d < bd) { bd = d; best = w.pos; } }
      if (best) { spawnPing(best, 0xffd27a); E.say('لوح قريب', `على بعد ${Math.round(bd)} متر.`, 2.5); }
      else { spawnWoodWave(8, true); E.say('ظهر لوح جديد في الغابة', '', 2.5); }
    },
    step(dt, t, running, paused) {
      if (!running) {
        E.animateBody(E.me, t, dt, 0, 'walk');
        const a = t * .08;
        E.cam.position.set(E.me.position.x + Math.sin(a) * 5, E.me.position.y + 2.4, E.me.position.z + 7);
        E.cam.lookAt(0, ground(0, 0) + 2, 0);
        return;
      }

      if (!paused && !dead) {
        // Day/Night progression
        if (!completed) {
          phaseT -= dt;
          if (isNight && !bossActive && phaseT <= 0) {
            setupDay(nightNum + 1);
          } else if (!isNight && phaseT <= 0) {
            setupNight(nightNum);
          } else if (!isNight && phaseT < 8 && Math.floor(phaseT + dt) !== Math.floor(phaseT) && Math.floor(phaseT) === 7) {
            E.say('الشمس قريب تغيب!', fireBuilt ? 'ارجع للنار وزيدها لوح!' : 'اصنع النار بسرعة قبل الظلام!', 4);
          }
          if (isNight && nightNum === 3 && !stormActive && phaseT < NIGHT_DUR[2] * .62 && phaseT > NIGHT_DUR[2] * .25) {
            stormActive = true;
            E.say('عاصفة الظلام!', 'الريح القوية تنقص النار أسرع!', 5);
          } else if (stormActive && phaseT <= NIGHT_DUR[2] * .25) {
            stormActive = false;
          }
        }

        // Player movement & stamina
        const inp = E.getInput();
        let mx = inp.mx, mz = inp.mz; const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
        E.setView(E.yaw + ((E.K.ArrowLeft ? 1 : 0) - (E.K.ArrowRight ? 1 : 0)) * dt * 2.1, E.pitch);
        const sprinting = inp.sprint && l > .1 && stamina > 4 && stunTimer <= 0;
        if (sprinting) stamina = Math.max(0, stamina - dt * 22);
        else stamina = Math.min(100, stamina + dt * 16);
        const sp = (sprinting ? SPRINT_SPEED : WALK_SPEED) * (stunTimer > 0 ? .45 : 1);
        want.set((Math.sin(E.yaw) * -mz - Math.cos(E.yaw) * mx) * sp, E.me.vel.y, (Math.cos(E.yaw) * -mz + Math.sin(E.yaw) * mx) * sp);
        E.me.vel.x = lerp(E.me.vel.x, want.x, 1 - Math.exp(-dt * 12));
        E.me.vel.z = lerp(E.me.vel.z, want.z, 1 - Math.exp(-dt * 12));
        if (inp.jump && E.me.grounded) { E.me.vel.y = JUMP_VEL; E.me.grounded = false; }
        bodyWalk(E.me, dt);

        // Auto pickup small wood & healing herbs when stepping directly on them
        for (const w of woodPickups) {
          if (w.active && !w.big && flat(E.me.position, w.pos) < 2.2) {
            w.active = false; w.g.visible = false; wood += 1; E.sfx.wood();
          }
        }
        for (const h of herbPickups) {
          if (h.active && flat(E.me.position, h.pos) < 2.2) {
            h.active = false; h.g.visible = false; hp = Math.min(100, hp + 28); E.chime([523.25, 659.25]); E.say('عشبة شفاء', '+28 صحة', 2.5);
          }
        }

        // Campfire & torches drain + warmth/safety
        const fireDrain = isNight ? (nightNum === 1 ? 1.9 : nightNum === 2 ? 2.4 : 2.9) * (stormActive ? 1.65 : 1) : .35;
        if (fireBuilt && fireFuel > 0) fireFuel = Math.max(0, fireFuel - fireDrain * dt);
        for (const tr of torches) {
          if (tr.lit) {
            tr.fuel = Math.max(0, tr.fuel - (isNight ? 1.6 : .2) * dt);
            if (tr.fuel <= 0) tr.lit = false;
          }
          tr.flame.visible = tr.lit;
          tr.halo.material.opacity = tr.lit ? .6 + Math.sin(t * 9 + tr.x) * .1 : .08 + .05 * Math.sin(t * 2 + tr.x);
          tr.lt.intensity = lerp(tr.lt.intensity, tr.lit ? 22 + Math.sin(t * 11) * 3 : 0, dt * 8);
        }
        const nearMainFire = fireBuilt && fireFuel > 2 && flat(E.me.position, V(0, 0, 0)) < (8 + fireFuel * .08);
        const nearTorch = torches.some(tr => tr.lit && flat(E.me.position, tr) < 8);
        const inSafeLight = nearMainFire || nearTorch;
        if (inSafeLight && hp < 100 && !bossActive) hp = Math.min(100, hp + dt * 4.5);

        // bioluminescent mushroom rings: partial relief (softer damage, slow heal, Slenderman is driven off once per visit)
        const prevRing = ringIn;
        ringIn = -1;
        for (let i = 0; i < ringPts.length; i++) if (flat(E.me.position, ringPts[i]) < 4.8) { ringIn = i; break; }
        const inRing = ringIn >= 0, ringMul = inRing ? .35 : 1;
        for (let i = 0; i < ringCool.length; i++) ringCool[i] = Math.max(0, ringCool[i] - dt);
        if (inRing && hp < 100 && !bossActive) hp = Math.min(100, hp + dt * 2.5);
        if (inRing && prevRing !== ringIn) {
          E.chime([523.25, 659.25]);
          if (isNight && !bossActive && slender.visible && ringCool[ringIn] <= 0 && flat(slenderPos, E.me.position) < 55) {
            ringCool[ringIn] = 24;
            const a = rr(0, TAU); slenderPos.set(E.me.position.x + Math.cos(a) * 64, 0, E.me.position.z + Math.sin(a) * 64);
            sState = 'hidden_relocate'; sTimer = rr(6, 9); setSlenderHidden(true);
            E.say('الفطر النوراني هدّى الظل', 'موش للأبد. ما تبقاش برشا هنا.', 4);
          } else if (!isNight) E.say('دايرة الفطر', 'وقت الليل تهدّيك من الظل، لكن موش دايما.', 3.5);
        }

        // Slender Man & Boss AI
        if (isNight && slender.visible) {
          const toPlayer = V().subVectors(E.me.position, slenderPos); toPlayer.y = 0;
          const distP = toPlayer.length() || 1;
          const toFire = V(0, 0, 0).sub(slenderPos); toFire.y = 0;
          const distF = toFire.length() || 1;
          const dirToPlayer = V().subVectors(slenderPos, E.me.position).normalize();
          const lookDir = V(Math.sin(E.yaw), 0, Math.cos(E.yaw));
          const playerLooking = dirToPlayer.dot(lookDir) > .65 && distP < 42;

          // Stage 2+: Extinguish Campfire ability!
          if (nightNum >= 2 && fireBuilt && fireFuel > 5) {
            extTimer -= dt;
            if (extTimer <= 0) {
              extTimer = nightNum === 4 ? 15 : nightNum === 3 ? 16 : 19;
              const ea = rr(0, TAU);
              slenderPos.set(Math.cos(ea) * 14, ground(Math.cos(ea) * 14, Math.sin(ea) * 14), Math.sin(ea) * 14);
              fireFuel = Math.max(0, fireFuel - (nightNum >= 3 ? 52 : 42));
              E.sfx.extinguish();
              if (bossActive && totems.some(tm => tm.lit) && rnd() < .55) {
                const litT = totems.filter(tm => tm.lit);
                const pickT = litT[Math.floor(rnd() * litT.length)];
                if (pickT) { pickT.lit = false; pickT.gem.material.emissiveIntensity = 0; pickT.gHalo.material.opacity = 0; pickT.beam.material.opacity = 0; }
              }
              E.say(fireFuel <= 0 ? 'سلندر مان طفّى النار!' : 'سلندر مان ضرب النار!', 'أرجع زيد اللوح بسرعة!', 4.5);
            }
          }

          // Stage 3+: Terrifying Scream ability!
          if (nightNum >= 3) {
            if (screamTelegraph > 0) {
              screamTelegraph -= dt;
              slenderAura.material.opacity = .9;
              if (screamTelegraph <= 0) {
                E.sfx.scream();
                stunTimer = 2.4;
                $('fx').classList.add('scream');
                $('fx').style.background = 'radial-gradient(circle,rgba(255,40,30,.28),rgba(0,0,0,.8))';
                $('fx').style.opacity = .95;
                setTimeout(() => { $('fx').classList.remove('scream'); if (!dead) $('fx').style.opacity = 0; }, 950);
                if (!inSafeLight && distP < 36) damage(nightNum === 4 ? 18 : 14, 'صرخة سلندر مان!');
              }
            } else {
              screamTimer -= dt;
              if (screamTimer <= 0) {
                screamTimer = nightNum === 4 ? 14 : 18;
                screamTelegraph = 1.7;
                E.say('رد بالك: باش يصرخ!', 'اهرب لضو النار!', 2.2);
                E.note(920, .14, 1.4, 0, 'sawtooth');
              }
            }
          }

          // Night 4 Boss: Tentacle Ground Slams!
          if (bossActive) {
            slenderCool -= dt;
            if (slenderCool <= 0) {
              slenderCool = 5.5;
              const sl = slamTelegraphs.find(s => !s.active);
              if (sl) {
                sl.active = true; sl.t = 1.5;
                sl.pos.set(E.me.position.x, ground(E.me.position.x, E.me.position.z) + .22, E.me.position.z);
                sl.m.position.copy(sl.pos); sl.m.visible = true;
              }
              // Keep wood flowing in Night 4 so player is never soft-locked
              if (woodPickups.filter(w => w.active).length < 6) spawnWoodWave(8, true);
            }
            for (const sl of slamTelegraphs) {
              if (!sl.active) continue;
              sl.t -= dt;
              sl.m.scale.setScalar(1 + (1.5 - sl.t) * .25);
              if (sl.t <= 0) {
                sl.active = false; sl.m.visible = false;
                E.sfx.hit();
                if (flat(E.me.position, sl.pos) < 4.8) damage(24, 'ضربة مخالب سيد الظلام!');
              }
            }
          }

          // Movement & Repulsion by Firelight
          const fireRadius = fireBuilt && fireFuel > 4 ? (10 + fireFuel * .08) : 0;
          // gaze / line-of-sight against the real camera, refreshed ~8x per second
          if ((losT -= dt) <= 0) { losT = .12; seen = slenderSeen(); }
          gazeT = seen ? gazeT + dt : Math.max(0, gazeT - dt * 1.5);

          if (distF < fireRadius && !bossActive) {
            slenderPos.addScaledVector(toFire.normalize(), -15 * dt);
          } else if (bossActive) {
            const speed = nightNum === 4 ? 6.2 : 5;
            if (distP > 3.2) slenderPos.addScaledVector(toPlayer.normalize(), speed * dt);
          } else {
            const speed = nightNum === 1 ? 4.4 : nightNum === 2 ? 5.6 : 6.6;
            if (sState === 'distant_stalk') {
              // hover at the tree line: keep ~38m away and drift sideways so it is glimpsed between trunks
              const want = 38 + Math.sin(t * .2) * 6, dn = toPlayer.clone().normalize();
              if (distP < want - 4) slenderPos.addScaledVector(dn, -4 * dt);
              else if (distP > want + 6) slenderPos.addScaledVector(dn, 4.5 * dt);
              else slenderPos.x += -dn.z * 2.2 * dt, slenderPos.z += dn.x * 2.2 * dt;
              if ((sTimer -= dt) <= 0) { sState = 'approach'; sTimer = rr(7, 10); E.note(62, .18, 2.4, 0, 'sawtooth'); }
              else if (seen && gazeT > 2.4 && distP < 46) slenderVanish();
            } else if (sState === 'approach') {
              if (distP > 3.2) slenderPos.addScaledVector(toPlayer.normalize(), speed * (seen ? .35 : 1) * dt);
              if (seen && gazeT > 1.6) slenderVanish();
              else if ((sTimer -= dt) <= 0) slenderVanish(); // gives up the chase, melts into the trees
            } else if (sState === 'flicker_vanish') {
              flickT -= dt;
              setSlenderHidden(flickT > .25 ? Math.sin(t * 70) > .1 : true);
              if (flickT <= 0) { sState = 'hidden_relocate'; sTimer = rr(2, 4); setSlenderHidden(true); }
            } else { // hidden_relocate
              if ((sTimer -= dt) <= 0) {
                relocateBehindCover();
                sState = 'distant_stalk'; sTimer = rr(nightNum === 1 ? 13 : nightNum === 2 ? 10 : 7, nightNum === 1 ? 19 : 14);
                setSlenderHidden(false);
              }
            }
          }
          slenderPos.x = clamp(slenderPos.x, -ARENA_R, ARENA_R); slenderPos.z = clamp(slenderPos.z, -ARENA_R, SHORE_Z);
          slenderPos.y = ground(slenderPos.x, slenderPos.z);
          slender.position.lerp(slenderPos, 1 - Math.exp(-dt * 10));
          slender.lookAt(E.me.position.x, slender.position.y, E.me.position.z);

          // Animate tendrils
          slenderTendrils.forEach((tn, i) => {
            if (!tn.visible) return;
            tn.rotation.z = Math.sin(t * 3.5 + i * 1.1) * .45 + (i % 2 ? .55 : -.55);
            tn.rotation.x = Math.cos(t * 2.8 + i * .7) * .35 - .2;
          });
          slenderAura.material.opacity = lerp(slenderAura.material.opacity, (nightNum >= 3 || distP < 16) ? .55 : 0, dt * 4);

          // Proximity static & contact damage
          // tension 0..1: how close + how directly it is being looked at; eased by lanterns, hiding and mushroom rings
          const closeness = clamp(1 - distP / 46, 0, 1);
          let tgt = (seen ? (.45 + .55 * clamp(gazeT / 2.5, 0, 1)) * (.4 + .6 * closeness) : 0) + closeness * .35;
          if (sState === 'hidden_relocate' || sState === 'flicker_vanish') tgt *= .3;
          if (inRing) tgt *= .2;
          if (inSafeLight) tgt *= .6;
          tension = lerp(tension, clamp(tgt, 0, 1), 1 - Math.exp(-dt * (tgt > tension ? 2.4 : inRing ? 3 : 1.1)));
          const threat = tension;
          if (threat > .15) {
            if ((heartbeatT -= dt) <= 0) { heartbeatT = lerp(1.05, .36, threat); E.sfx.heartbeat(); }
            if (threat > .5 && (staticT -= dt) <= 0) { staticT = .28; E.sfx.staticBuzz(threat); }
          }
          if (!screamTelegraph && stunTimer <= 0) {
            const fx = $('fx');
            if (threat > .25 && !inSafeLight) {
              fx.style.background = `radial-gradient(circle,transparent 42%,rgba(10,0,4,${(threat * .75).toFixed(2)}) 100%)`;
              fx.style.opacity = threat * .85;
            } else if (fx.style.opacity > 0 && !fx.classList.contains('scream')) {
              fx.style.opacity = Math.max(0, +fx.style.opacity - dt * 2);
            }
          }
          if (distP < 3.4 && !inSafeLight && !gfxHidden) damage(dt * (16 + nightNum * 4) * ringMul);
          else if (playerLooking && distP < 15 && !inSafeLight && !gfxHidden) damage(dt * 5 * ringMul);

          // Shadow wolves
          for (const w of wolves) {
            if (!w.active) continue;
            w.cd = Math.max(0, w.cd - dt);
            const dw = flat(w.pos, E.me.position);
            if (dw < 26 && !inSafeLight) {
              const dvec = V().subVectors(E.me.position, w.pos).setY(0).normalize();
              w.pos.addScaledVector(dvec, 8.2 * dt);
              if (dw < 2.2 && w.cd <= 0) { w.cd = 1.8; damage(12, 'ذئب الظل عضّك!'); }
            } else {
              w.ang += dt * .4;
              w.pos.x += Math.cos(w.ang) * 5 * dt; w.pos.z += Math.sin(w.ang) * 5 * dt;
              if (flat(w.pos, V(0, 0, 0)) < 16) w.ang += Math.PI * .7;
            }
            w.pos.y = ground(w.pos.x, w.pos.z);
            w.g.position.copy(w.pos);
            w.g.lookAt(E.me.position.x, w.pos.y, E.me.position.z);
          }

          // Night 3+ Decoys
          if (nightNum >= 3 && rnd() < dt * .16) {
            const dc = decoys.find(d => !d.active);
            if (dc) {
              const a = E.yaw + rr(-.7, .7), d = rr(14, 24);
              dc.pos.set(E.me.position.x + Math.sin(a) * d, ground(E.me.position.x + Math.sin(a) * d, E.me.position.z + Math.cos(a) * d), E.me.position.z + Math.cos(a) * d);
              dc.g.position.copy(dc.pos); dc.g.visible = true; dc.active = true; dc.life = 5;
            }
          }
          for (const dc of decoys) {
            if (!dc.active) continue;
            dc.life -= dt; dc.g.lookAt(E.me.position.x, dc.pos.y, E.me.position.z);
            if (dc.life <= 0 || flat(dc.pos, E.me.position) < 4) { dc.active = false; dc.g.visible = false; }
          }
        } else tension = lerp(tension, 0, 1 - Math.exp(-dt * 2));

        if (stunTimer > 0) stunTimer -= dt;
        if (sonarCool > 0) sonarCool -= dt;
        $('sonar').classList.toggle('cool', sonarCool > 0);
        interact(dt);

        // Companion pal follows on foot
        const wOff = E.cam.aspect < 1 ? 1.8 : 2.8;
        palT.set(E.me.position.x - Math.cos(E.yaw) * wOff - Math.sin(E.yaw) * 1.5, E.me.position.y, E.me.position.z + Math.sin(E.yaw) * wOff - Math.cos(E.yaw) * 1.5);
        const pd = palT.distanceTo(E.pal.position);
        if (pd > 45) { E.pal.position.copy(palT); E.pal.vel.set(0, 0, 0); }
        want.copy(palT).sub(E.pal.position); want.y = 0;
        if (pd > 1.2) want.normalize().multiplyScalar(clamp(pd * 2.4, 0, 18)); else want.set(0, 0, 0);
        E.pal.vel.x = lerp(E.pal.vel.x, want.x, 1 - Math.exp(-dt * 7));
        E.pal.vel.z = lerp(E.pal.vel.z, want.z, 1 - Math.exp(-dt * 7));
        bodyWalk(E.pal, dt);

        hud();
      }

      E.animateBody(E.me, t, dt, 0, 'walk');
      E.animateBody(E.pal, t, dt, 2, 'walk');

      // Camera (grounded third-person)
      E.camT.lerp(V(E.me.position.x, E.me.position.y + 1.45, E.me.position.z), 1 - Math.exp(-dt * 11));
      const D = 6.8, c = Math.cos(E.pitch);
      E.camP.set(E.camT.x - Math.sin(E.yaw) * c * D, E.camT.y - Math.sin(E.pitch) * D + .9, E.camT.z - Math.cos(E.yaw) * c * D);
      E.camP.y = Math.max(E.camP.y, ground(E.camP.x, E.camP.z) + 1.1);
      E.cam.position.copy(E.camP);
      if (tension > .35 && !paused) { const a = (tension - .35) * .14; E.cam.position.x += (Math.random() - .5) * a; E.cam.position.y += (Math.random() - .5) * a; E.cam.position.z += (Math.random() - .5) * a; }
      E.cam.lookAt(E.camT.x + Math.sin(E.yaw) * 3, E.camT.y + Math.sin(E.pitch) * 3 + .3, E.camT.z + Math.cos(E.yaw) * 3);

      // Flashlight (on at night, flickers when stunned or Slender close)
      const nightMix = completed ? 0 : isNight ? 1 : smooth(10, 0, phaseT);
      const flick = stunTimer > 0 ? (Math.sin(t * 45) > 0 ? .2 : 0) : 1;
      E.flashLight.position.set(E.me.position.x, E.me.position.y + 1.5, E.me.position.z);
      E.flashTarget.position.set(E.me.position.x + Math.sin(E.yaw) * 14, E.me.position.y + 1.1 + Math.sin(E.pitch) * 9, E.me.position.z + Math.cos(E.yaw) * 14);
      E.flashLight.intensity = lerp(E.flashLight.intensity, nightMix > .2 ? 75 * flick : 0, dt * 8);

      // Campfire visuals
      const fireOn = fireBuilt && fireFuel > 0;
      fireFlames.visible = fireOn;
      if (fireOn) {
        const sc = .55 + (fireFuel / 100) * .95 + Math.sin(t * 14) * .08;
        fireFlames.scale.set(sc * .9, sc * 1.15, sc * .9);
        fireLight.intensity = (45 + fireFuel * .85) + Math.sin(t * 16) * 10;
        fireGlow.material.opacity = .55 + (fireFuel / 100) * .3;
        fireSparks.material.opacity = .75;
        for (let i = 0; i < 36; i++) {
          const p = (t * .8 + i * .19) % 1;
          sparkP[i * 3] = Math.sin(i * 2.1 + t * 2.5) * .65 * p;
          sparkP[i * 3 + 1] = .4 + p * 4.2;
          sparkP[i * 3 + 2] = Math.cos(i * 1.7 + t * 2.2) * .65 * p;
        }
        sparkG.attributes.position.needsUpdate = true;
      } else {
        fireLight.intensity = lerp(fireLight.intensity, 0, dt * 5);
        fireGlow.material.opacity = 0;
        fireSparks.material.opacity = 0;
      }

      // Sky, Sun, Moon & Fog lighting
      const dayProg = isNight ? 1 - phaseT / NIGHT_DUR[nightNum - 1] : 1 - phaseT / DAY_DUR[nightNum - 1];
      const sunAng = isNight ? -Math.PI * .5 : dayProg * Math.PI;
      sunDisc.position.set(Math.cos(sunAng) * 150, Math.sin(sunAng) * 135, -60);
      sunDisc.visible = !isNight;
      moonDisc.position.set(Math.cos(dayProg * Math.PI) * 140, Math.sin(dayProg * Math.PI) * 125, -75);
      moonDisc.visible = isNight;
      moonDisc.material.color.setHex(nightNum >= 3 ? 0xff7066 : 0xdbeeff);

      const dusk = !isNight ? smooth(12, 0, phaseT) : 0;
      const targetFog = completed ? 0x9ed6ea : isNight ? (nightNum >= 3 ? 0x18070d : 0x050b16) : dusk > 0 ? 0xc97b52 : 0x86c4d8;
      E.scene.fog.color.lerp(tmpC.set(targetFog), dt * 1.5);
      E.scene.background.copy(E.scene.fog.color);
      E.scene.fog.density = lerp(E.scene.fog.density, isNight ? (stormActive ? .034 : .024) : .0085, dt * 1.4);
      E.hemi.intensity = lerp(E.hemi.intensity, isNight ? .42 : 2.1 - dusk * .7, dt * 1.8);
      E.sun.intensity = lerp(E.sun.intensity, isNight ? .28 : 2.2 - dusk * .8, dt * 1.8);
      E.sun.color.setHex(isNight ? (nightNum >= 3 ? 0xff5a5a : 0x7da4e0) : dusk > .2 ? 0xffa666 : 0xfff0d0);
      E.sun.position.copy(isNight ? moonDisc.position : sunDisc.position);
      starField.material.opacity = lerp(starField.material.opacity, isNight ? .85 : 0, dt * 1.5);
      dust.material.opacity = isNight ? .8 : .25;

      // Update wood shimmer, beams, pings
      for (const w of woodPickups) if (w.active) w.g.children[1].material.opacity = .35 + .25 * Math.sin(t * 3 + w.pos.x);
      for (const tm of totems) if (tm.g.visible) tm.gem.rotation.y = t * 1.2;
      for (const b of fireBeams) if (b.life > 0) { b.life -= dt; b.m.material.opacity = Math.max(0, b.life); if (b.life <= 0) b.m.visible = false; }
      for (let i = pingList.length; i--;) {
        const q = pingList[i]; q.t += dt / 2.2; const e = smooth(0, 1, q.t) * q.d;
        q.s.position.lerpVectors(q.a, q.b, e); q.s.position.y = Math.max(q.s.position.y, ground(q.s.position.x, q.s.position.z) + 1.8);
        q.s.material.opacity = 1 - smooth(.65, 1, q.t);
        if (q.t >= 1) { group.remove(q.s); q.s.material.dispose(); pingList.splice(i, 1); }
      }

      // Guidance marker
      if (completed) E.pin($('mark'), snowPortal.position, 8);
      else if (bossActive) E.pin($('mark'), totems.find(tm => !tm.lit)?.pos ?? null, 10);
      else if (!fireBuilt || (isNight && fireFuel < 30)) E.pin($('mark'), V(0, ground(0, 0) + 2, 0), 10);
      else E.pin($('mark'), null, 10);
    },
  };

  /* Stage-contract aliases (init/update/onEnter/onExit/progress/dispose) on top of the engine's world interface.
     The engine owns the scene, renderer and DOM; this stage only touches its own ids (#surv, #bosshud, #fx, #act...). */
  Object.assign(api, {
    zones: ZONES,
    init() { /* assets start loading when the stage is created; geometry is built on first mount */ return loadP; },
    update: (dt, elapsed, player) => api.step(dt, elapsed, player?.running ?? E.running, player?.paused ?? false),
    onEnter: () => { api.mount(); api.onBegin(); },
    onExit: () => api.unmount(),
    getProgressState: () => ({ n: nightNum, w: wood, fb: fireBuilt, ff: Math.round(fireFuel), hp: Math.round(hp), c: completed, t: Math.round(E.playT) }),
    applyProgressState: s => restore(s),
    getTension: () => tension,
    getSlenderState: () => sState,
    dispose() {
      E.scene.remove(group);
      group.traverse(o => { if (o.isMesh || o.isPoints) { if (!Object.values(assets || {}).some(a => a.geo === o.geometry)) o.geometry?.dispose(); } });
      disposeForestAssets(assets); assets = null; assetsBuilt = false; built = false;
    },
  });
  return api;
}
