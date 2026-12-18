import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as E from '../engine.js';

const { $, V, TAU, clamp, lerp, smooth, flat, noise, lam, glow, glowT, beamT, fmtTime } = E;

const SIZE = 640, N = 160, CELL = SIZE / N;
const WALK_SPEED = 11.5, SPRINT_SPEED = 18.5, GRAVITY = 28, JUMP_VEL = 12;
const SUMMIT = { x: 0, z: -130 };

export function createSnowWorld() {
  const { rnd, rr } = E.makeRng(3091);
  const group = new THREE.Group();
  let built = false;

  function mountainHeight(x, z) {
    const ds = Math.hypot(x - SUMMIT.x, z - SUMMIT.z);
    const peak = 86 * Math.exp(-(ds * ds) / (155 * 155));
    const ridge = Math.sin(x * .035) * Math.cos(z * .03) * 7 + (noise(x / 32 + 5, z / 32 + 8) - .45) * 14;
    const pathSmooth = smooth(32, 8, Math.abs(x - Math.sin(z * .035) * 28));
    const wall = smooth(215, 255, Math.hypot(x, z)) * 32;
    return peak + ridge * (1 - pathSmooth * .55) + wall;
  }

  const H = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = mountainHeight(i * CELL - SIZE / 2, j * CELL - SIZE / 2);

  function ground(x, z) {
    const u = clamp((x + SIZE / 2) / CELL, 0, N - .001), v = clamp((z + SIZE / 2) / CELL, 0, N - .001);
    const i = Math.floor(u), j = Math.floor(v), k = j * (N + 1) + i;
    return lerp(lerp(H[k], H[k + 1], u - i), lerp(H[k + N + 1], H[k + N + 2], u - i), v - j);
  }

  const colliders = [];
  const tmpC = new THREE.Color(), obj = new THREE.Object3D(), want = V(), palT = V();
  const saveKey = 'great-person-snow-v1';

  let crystals = [], braziers = [], spirits = [], summitBeacon = null;
  let snowPts, snowP, snowG, pingList = [];
  let gotCrystals = 0, hp = 100, warmth = 100, stamina = 100;
  let blizzard = false, blizzardT = 22, sonarCool = 0, prog = 0, holdOf = null;
  let completed = false, dead = false, lastSafe = V(0, 0, 155);

  function build() {
    if (built) return;
    built = true;

    // Snow & ice terrain
    const groundMat = lam(0xffffff, { vertexColors: true });
    const KGRID = 8, M = N / KGRID, hx = (i, j) => H[clamp(j, 0, N) * (N + 1) + clamp(i, 0, N)];
    for (let cj = 0; cj < KGRID; cj++) for (let ci = 0; ci < KGRID; ci++) {
      const p = [], n = [], c = [], ix = [];
      for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) {
        const gi = ci * M + i, gj = cj * M + j, x = gi * CELL - SIZE / 2, z = gj * CELL - SIZE / 2, y = hx(gi, gj);
        const dx = (hx(gi + 1, gj) - hx(gi - 1, gj)) / (2 * CELL), dz = (hx(gi, gj + 1) - hx(gi, gj - 1)) / (2 * CELL), l = Math.hypot(dx, 1, dz);
        p.push(x, y, z); n.push(-dx / l, 1 / l, -dz / l);
        const slope = Math.hypot(dx, dz);
        tmpC.set(0xeff7ff).lerp(new THREE.Color(0xb8d8ef), smooth(10, 65, y));
        tmpC.lerp(new THREE.Color(0x63788f), smooth(.48, 1.15, slope)); // rocky cliffs
        tmpC.multiplyScalar(.9 + noise(x / 8, z / 8) * .15);
        tmpC.toArray(c, c.length);
        if (i < M && j < M) { const k = j * (M + 1) + i; ix.push(k, k + M + 1, k + 1, k + 1, k + M + 1, k + M + 2); }
      }
      const g = new THREE.BufferGeometry(); g.setIndex(ix);
      [['position', p], ['normal', n], ['color', c]].forEach(([a, d]) => g.setAttribute(a, new THREE.Float32BufferAttribute(d, 3)));
      group.add(new THREE.Mesh(g, groundMat));
    }

    // Snow-dusted pines & ice rocks
    const trunks = [], crowns = [], iceRocks = [];
    for (let i = 0; i < 900; i++) {
      const a = rr(0, TAU), r = rr(12, 210);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < 16) continue;
      const y = ground(x, z);
      if (rnd() < .68 && y < 62) {
        const sc = rr(.9, 1.7);
        trunks.push({ x, y, z, s: [sc * .85, sc, sc * .85], ry: rr(0, TAU), c: 0x4b382e });
        crowns.push({ x, y: y + 2.9 * sc, z, s: [sc * 1.05, sc * 1.25, sc * 1.05], ry: rr(0, TAU), c: i % 2 ? 0xd9eefc : 0x264b46 });
        colliders.push({ x, z, r: .6 * sc });
      } else {
        const sc = rr(.9, 3.0);
        iceRocks.push({ x, y: y + sc * .35, z, s: [sc, sc * rr(.7, 1.5), sc], ry: rr(0, TAU), c: i % 3 === 0 ? 0x8fd4ff : 0x778c9e });
        if (sc > 1.5) colliders.push({ x, z, r: sc * .82 });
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
    const trunkGeo = new THREE.CylinderGeometry(.32, .48, 3.8, 7); trunkGeo.translate(0, 1.9, 0);
    const pineGeo = mergeGeometries([
      new THREE.ConeGeometry(2.2, 3.5, 7).translate(0, 1.3, 0),
      new THREE.ConeGeometry(1.7, 3.0, 7).translate(0, 3.2, 0),
      new THREE.ConeGeometry(1.1, 2.4, 7).translate(0, 4.9, 0),
    ]);
    scatter(trunkGeo, lam(0xffffff), trunks);
    scatter(pineGeo, lam(0xffffff, { flatShading: true }), crowns);
    scatter(new THREE.OctahedronGeometry(1, 0), lam(0xffffff, { flatShading: true }), iceRocks);

    // 4 Warm Mountain Braziers along the climb
    const brazierPts = [[0, 132], [-34, 64], [32, -8], [-22, -74]];
    braziers = brazierPts.map(([x, z], i) => {
      const y = ground(x, z);
      const g = new THREE.Group(); g.position.set(x, y, z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 1.8, 8), lam(0x556270, { flatShading: true })); base.position.y = .9;
      const flame = new THREE.Mesh(new THREE.ConeGeometry(.75, 2.1, 7), new THREE.MeshBasicMaterial({ color: 0xff9b40 })); flame.position.y = 2.6; flame.visible = false;
      const lt = new THREE.PointLight(0xffaa52, 0, 34, 1.1); lt.position.set(x, y + 3.4, z);
      const hl = glow(0xffaa52, 10, 0); hl.position.y = 2.8;
      g.add(base, flame, hl); group.add(g, lt);
      return { i, x, y, z, pos: V(x, y + 1.5, z), flame, lt, hl, lit: i === 0 };
    });

    // 8 Ice Crystals along the ascent
    const crystalPts = [
      [14, 118], [-22, 92], [28, 45], [-44, 20],
      [18, -28], [-32, -48], [26, -86], [-18, -112],
    ];
    const crysGeo = new THREE.OctahedronGeometry(.85, 0); crysGeo.scale(.8, 1.55, .8);
    const crysMat = new THREE.MeshLambertMaterial({ color: 0x9ef0ff, emissive: 0x3ec8ff, emissiveIntensity: .85 });
    crystals = crystalPts.map(([x, z], i) => {
      const y = ground(x, z) + 1.6;
      const g = new THREE.Group(); g.position.set(x, y, z);
      g.add(new THREE.Mesh(crysGeo, crysMat), glow(0x8ee8ff, 5.5, .75));
      group.add(g);
      return { i, x, y, z, pos: V(x, y, z), g, got: false };
    });

    // 4 Frost Spirits patrolling higher ridges
    const spPts = [[-16, 40], [22, -25], [-20, -68], [16, -104]];
    spirits = spPts.map(([x, z]) => {
      const y = ground(x, z) + 1.5;
      const g = new THREE.Group(); g.position.set(x, y, z);
      const body = new THREE.Mesh(new THREE.ConeGeometry(.95, 3.2, 7), new THREE.MeshLambertMaterial({ color: 0x67b8ff, emissive: 0x1e60a8, emissiveIntensity: .7, transparent: true, opacity: .82 }));
      body.position.y = 1.6;
      g.add(body, glow(0x6ecbff, 7, .55));
      group.add(g);
      return { home: V(x, y, z), pos: V(x, y, z), g, ang: rr(0, TAU), cd: 0 };
    });

    // Great Summit Beacon at SUMMIT
    const sy = ground(SUMMIT.x, SUMMIT.z);
    const sg = new THREE.Group(); sg.position.set(SUMMIT.x, sy, SUMMIT.z);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 2.2, 10), lam(0x667788, { flatShading: true })); ped.position.y = 1.1;
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 8.5, 8), lam(0x8fa3b8, { flatShading: true })); pil.position.y = 6;
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(1.6), new THREE.MeshLambertMaterial({ color: 0x72c6ff, emissive: 0xffd27a, emissiveIntensity: .2 })); orb.position.y = 11.6;
    const hl = glow(0xffe099, 20, .2); hl.position.y = 11.6;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 65, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe4a8, map: beamT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); beam.position.y = 42;
    sg.add(ped, pil, orb, hl, beam); group.add(sg);
    summitBeacon = { pos: V(SUMMIT.x, sy + 2, SUMMIT.z), orb, hl, beam };

    // Falling snow particles
    const SNOW = 650; snowP = new Float32Array(SNOW * 3);
    for (let i = 0; i < SNOW; i++) { snowP[i * 3] = rr(-35, 35); snowP[i * 3 + 1] = rr(-10, 26); snowP[i * 3 + 2] = rr(-35, 35); }
    snowG = new THREE.BufferGeometry(); snowG.setAttribute('position', new THREE.BufferAttribute(snowP, 3));
    snowPts = new THREE.Points(snowG, new THREE.PointsMaterial({ map: glowT, color: 0xffffff, size: .45, transparent: true, opacity: .88, depthWrite: false }));
    snowPts.frustumCulled = false; group.add(snowPts);
  }

  function reset(hard = false) {
    if (!built) return;
    gotCrystals = 0; hp = 100; warmth = 100; stamina = 100;
    blizzard = false; blizzardT = 20; sonarCool = 0; prog = 0; holdOf = null;
    completed = false; dead = false;
    crystals.forEach(c => { c.got = false; c.g.visible = true; });
    braziers.forEach((b, i) => { b.lit = i === 0; b.flame.visible = b.lit; b.lt.intensity = b.lit ? 30 : 0; b.hl.material.opacity = b.lit ? .7 : 0; });
    summitBeacon.orb.material.emissiveIntensity = .2; summitBeacon.hl.material.opacity = .2; summitBeacon.beam.material.opacity = 0;
    while (pingList.length) { const q = pingList.pop(); group.remove(q.s); q.s.material.dispose(); }
    lastSafe.set(0, ground(0, 152) + 1.3, 152);
    E.setPlayT(0);
    E.me.position.copy(lastSafe); E.me.vel.set(0, 0, 0); E.me.rotation.set(0, Math.PI, 0);
    E.pal.position.set(2.5, ground(2.5, 154) + 1.3, 154); E.pal.vel.set(0, 0, 0);
    E.setView(Math.PI, -.05);
    if (hard) localStorage.removeItem(saveKey);
    hud();
  }

  function hud() {
    $('cnt').textContent = `${gotCrystals} / 8`;
    $('bar').firstChild.style.width = clamp(gotCrystals / 8 * 100, 0, 100) + '%';
    $('next').textContent = completed ? 'أتممت القمة! تمشّى في الجبل' : gotCrystals >= 5 ? 'امشي لقمة الجبل وأشعل المنارة العظمى!' : `لم ${5 - gotCrystals} بلورات أخرى واطلع لقمة الجبل`;
    $('regname').textContent = blizzard ? 'عاصفة ثلجية!' : 'الجبل المثلج';
    $('daypill').className = 'pill ' + (blizzard ? 'night' : 'day');
    $('daytxt').textContent = blizzard ? 'عاصفة' : 'ثلج';
    $('daytm').textContent = `${Math.round(E.me.position.y)} م`;
    $('hpbar').style.width = clamp(hp, 0, 100) + '%';
    $('hpbar').style.background = hp > 45 ? '#6fe0a0' : hp > 22 ? '#ffb84d' : '#ff4d4d';
    $('firelbl').textContent = 'الدفء';
    $('firebar').style.width = clamp(warmth, 0, 100) + '%';
    $('firebar').style.background = warmth > 35 ? '#7ad7ff' : '#ff6b6b';
    $('stmbar').style.width = clamp(stamina, 0, 100) + '%';
  }

  function store() {
    if (!E.running || dead) return;
    try {
      localStorage.setItem(saveKey, JSON.stringify({
        c: crystals.filter(c => c.got).map(c => c.i),
        b: braziers.filter(b => b.lit).map(b => b.i),
        at: E.me.position.toArray().map(v => +v.toFixed(1)),
        done: completed, t: Math.round(E.playT),
      }));
    } catch { }
  }

  function restore(d) {
    if (!d) return;
    d.c?.forEach(i => { if (crystals[i]) { crystals[i].got = true; crystals[i].g.visible = false; } });
    gotCrystals = crystals.filter(c => c.got).length;
    d.b?.forEach(i => { if (braziers[i]) { const b = braziers[i]; b.lit = true; b.flame.visible = true; b.lt.intensity = 30; b.hl.material.opacity = .7; } });
    if (d.at) { E.me.position.fromArray(d.at); E.pal.position.copy(E.me.position).add(V(2, 0, 2)); }
    completed = !!d.done;
    if (completed) { summitBeacon.orb.material.emissiveIntensity = 1.6; summitBeacon.hl.material.opacity = .9; summitBeacon.beam.material.opacity = .5; }
    E.setPlayT(d.t || 0);
    hud();
  }

  function bodyWalk(b, dt) {
    const p = b.position;
    p.x = clamp(p.x + b.vel.x * dt, -225, 225);
    p.z = clamp(p.z + b.vel.z * dt, -225, 200);
    for (const c of colliders) {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + .55;
      if (d < m && d > .001) { p.x = c.x + dx / d * m; p.z = c.z + dz / d * m; }
    }
    const g = ground(p.x, p.z) + 1.25;
    if (p.y > g || b.vel.y > 0) {
      b.vel.y -= GRAVITY * dt; p.y += b.vel.y * dt;
      if (p.y <= g) { p.y = g; b.vel.y = 0; b.grounded = true; } else b.grounded = false;
    } else {
      p.y = lerp(p.y, g, 1 - Math.exp(-dt * 20));
      b.vel.y = 0; b.grounded = true;
    }
  }

  function interact(dt) {
    let o = null; const P = E.me.position, inp = E.getInput();
    for (const b of braziers) {
      if (!b.lit && flat(P, b) < 5.5) o = { k: b, txt: 'شد E باش تشعل مشعل الدفء', f: () => { b.lit = true; b.flame.visible = true; b.lt.intensity = 32; b.hl.material.opacity = .75; lastSafe.copy(b.pos).add(V(0, 1, 3)); E.sfx.ignite(); E.say('مشعل الجبل شعل!', 'رجعلك الدفء وتثبت مكانك.', 4); store(); hud(); } };
    }
    if (!completed && flat(P, summitBeacon.pos) < 8) {
      o = gotCrystals >= 5 ? { k: 'summit', txt: 'شد E باش تشعل منارة القمة!', f: () => {
        completed = true; blizzard = false;
        summitBeacon.orb.material.emissiveIntensity = 1.8; summitBeacon.hl.material.opacity = .95; summitBeacon.beam.material.opacity = .55;
        E.chime([261.63, 329.63, 392, 523.25, 659.25, 1046.5]);
        store(); hud();
        const m = Math.max(1, Math.round(E.playT / 60));
        E.showEndScreen({
          title: 'وصلت لقمة الجبل المثلج!',
          stats: `جمّعت ${gotCrystals} من 8 بلورات في ${m} دقيقة.`,
          desc: 'أتممت الرحلة الكبرى من أعماق البحر، عبر الغابة المظلمة، وصولاً لأعلى قمة ثلجية!',
          nextLabel: null,
        });
      } } : { txt: `منارة القمة تحب 5 بلورات على الأقل (عندك ${gotCrystals})` };
    }
    const b = $('act'); b.hidden = !o; if (!o) { prog = 0; return; }
    const tx = E.dev ? o.txt.replace('شد E', 'اضغط وشد') : o.txt;
    if (b.lastChild.textContent !== tx) b.lastChild.textContent = tx;
    b.className = o.f ? '' : 'info';
    if (holdOf !== o.k) { prog = 0; holdOf = o.k; }
    prog = o.f && inp.act ? prog + dt / .85 : 0;
    b.firstChild.style.transform = `scaleX(${Math.min(prog, 1)})`;
    if (prog >= 1) { prog = 0; o.f(); }
  }

  return {
    id: 'snow',
    title: 'العالم الثالث: الجبل المثلج',
    desc: 'تسلّق الجبل وسط الثلج والعواصف! أشعل مشاعل الدفء، لم بلورات الجليد، ووصل لمنارة القمة.',
    pcKeys: 'WASD للحركة، Shift للجري، Space للقفز، E لإشعال المشاعل والمنارة، F لكشّاف البلورات، Esc للقائمة.',
    touchKeys: 'الدائرة على اليسار للمشي، اسحب على اليمين للكاميرا، فوق للقفز، اجري للسرعة، وشد الزر للتفاعل.',
    hasMap: false,
    supportsOnline: false,
    scaleNotes: [523.25, 587.33, 659.25, 783.99, 987.77],
    mount() {
      build();
      E.scene.add(group);
      E.scene.background.setHex(0xb8dcf0);
      E.scene.fog.color.setHex(0xb8dcf0);
      E.scene.fog.density = .0085;
      E.hemi.color.setHex(0xe8f6ff); E.hemi.groundColor.setHex(0x6684a0); E.hemi.intensity = 2.4;
      E.sun.color.setHex(0xfff6e8); E.sun.intensity = 2.2; E.sun.position.set(50, 120, 40);
      E.flashLight.intensity = 0;
      $('orb').className = 'orb ice';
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
      $('surv').hidden = true;
      $('fx').style.opacity = 0;
    },
    onBegin() {
      E.camT.copy(E.me.position);
      E.me.vel.set(0, 0, 0); E.pal.vel.set(0, 0, 0);
      $('surv').hidden = false;
      $('boost').hidden = false;
      $('timetxt').textContent = fmtTime(E.playT);
      hud();
      if (!gotCrystals) E.say('الجبل المثلج', 'اطلع للقمة ولم البلورات الزرقاء، ورد بالك من البرد في العواصف!', 8);
    },
    reset,
    store,
    restore,
    loadSave() { try { return JSON.parse(localStorage.getItem(saveKey)); } catch { return null; } },
    hasSaveProgress: s => !!s && (s.c?.length > 0 || s.b?.length > 1 || s.done),
    formatSaveInfo: s => s.done ? 'قمة الجبل مكتملة!' : `بلورات: ${s.c?.length || 0} / 8`,
    getPauseStat: () => `البلورات: ${gotCrystals} / 8  •  الارتفاع: ${Math.round(E.me.position.y)} م`,
    onSonar() {
      if (sonarCool > 0) return; sonarCool = 4;
      E.note(660, .14, 1.4);
      const next = crystals.find(c => !c.got)?.pos || summitBeacon.pos;
      const s = glow(0x88e6ff, 5.5); s.position.copy(E.me.position).add(V(0, 1.5, 0)); group.add(s);
      const bd = s.position.distanceTo(next) || 1;
      pingList.push({ s, a: s.position.clone(), b: next.clone(), t: 0, d: Math.min(bd, 50) / bd });
      E.say(gotCrystals >= 5 ? 'اتجاه القمة' : 'بلورة قريبة', `على بعد ${Math.round(bd)} متر.`, 2.5);
    },
    step(dt, t, running, paused) {
      if (!running) {
        // menu: both characters walk in place so the start screen feels alive
        E.me.vel.x = E.pal.vel.x = 0; E.me.vel.z = E.pal.vel.z = -4.5;
        E.animateBody(E.me, t, dt, 0, 'walk');
        E.animateBody(E.pal, t, dt, 2, 'walk');
        const a = t * .07;
        E.cam.position.set(E.me.position.x + Math.sin(a) * 5, E.me.position.y + 2.4, E.me.position.z + 7);
        E.cam.lookAt(SUMMIT.x, ground(SUMMIT.x, SUMMIT.z), SUMMIT.z);
        return;
      }

      if (!paused && !dead) {
        // Blizzard cycle
        if (!completed) {
          blizzardT -= dt;
          if (blizzardT <= 0) {
            blizzard = !blizzard;
            blizzardT = blizzard ? 14 : 22;
            if (blizzard) E.say('عاصفة ثلجية!', 'امشي لمشعل دافئ باش ما تبردش!', 4.5);
          }
        }

        // Player movement
        const inp = E.getInput();
        let mx = inp.mx, mz = inp.mz; const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
        E.setView(E.yaw + ((E.K.ArrowLeft ? 1 : 0) - (E.K.ArrowRight ? 1 : 0)) * dt * 2.1, E.pitch);
        const sprinting = inp.sprint && l > .1 && stamina > 4;
        if (sprinting) stamina = Math.max(0, stamina - dt * 20);
        else stamina = Math.min(100, stamina + dt * 16);
        const sp = (sprinting ? SPRINT_SPEED : WALK_SPEED) * (blizzard ? .86 : 1);
        want.set((Math.sin(E.yaw) * -mz - Math.cos(E.yaw) * mx) * sp, E.me.vel.y, (Math.cos(E.yaw) * -mz + Math.sin(E.yaw) * mx) * sp);
        E.me.vel.x = lerp(E.me.vel.x, want.x, 1 - Math.exp(-dt * 12));
        E.me.vel.z = lerp(E.me.vel.z, want.z, 1 - Math.exp(-dt * 12));
        if (inp.jump && E.me.grounded) { E.me.vel.y = JUMP_VEL; E.me.grounded = false; }
        bodyWalk(E.me, dt);

        // Crystal collection
        for (const c of crystals) {
          if (c.got) continue;
          c.g.rotation.y = t * 1.4 + c.i;
          c.g.position.y = c.y + Math.sin(t * 2 + c.i) * .25;
          if (c.pos.distanceTo(E.me.position) < 2.8) {
            c.got = true; c.g.visible = false; gotCrystals++;
            warmth = Math.min(100, warmth + 25);
            E.chime([587.33, 739.99, 880, 1174.66]);
            E.say(gotCrystals >= 5 ? 'بلورة ' + gotCrystals + ' — القمة جاهزة!' : 'بلورة جليد ' + gotCrystals, '', 3.5);
            store();
          }
        }

        // Warmth & Frost Spirits
        const nearBrazier = braziers.some(b => b.lit && flat(E.me.position, b) < 10);
        if (nearBrazier) {
          warmth = Math.min(100, warmth + dt * 22);
          hp = Math.min(100, hp + dt * 8);
        } else {
          const drain = (blizzard ? 5.2 : 1.3) + E.me.position.y * .02;
          warmth = Math.max(0, warmth - drain * dt);
          if (warmth <= 0) hp = Math.max(0, hp - dt * 8);
        }

        for (const sp2 of spirits) {
          sp2.cd = Math.max(0, sp2.cd - dt);
          sp2.ang += dt * .8;
          sp2.pos.set(sp2.home.x + Math.cos(sp2.ang) * 11, 0, sp2.home.z + Math.sin(sp2.ang) * 11);
          sp2.pos.y = ground(sp2.pos.x, sp2.pos.z) + 1.5 + Math.sin(t * 2 + sp2.ang) * .5;
          sp2.g.position.copy(sp2.pos);
          if (flat(sp2.pos, E.me.position) < 3.2 && sp2.cd <= 0 && !nearBrazier) {
            sp2.cd = 2.0; hp = Math.max(0, hp - 15); warmth = Math.max(0, warmth - 18); E.sfx.hit();
            E.say('روح الجليد!', 'ابتعد عنها أو احتمي بالمشعل!', 2.5);
          }
        }

        if (hp <= 0) {
          dead = true;
          E.showDeadScreen({
            title: 'تجمّدت في الجبل',
            desc: 'تدفّى عند المشاعل قبل ما توصل العاصفة.',
            onRetry: () => {
              dead = false; hp = 100; warmth = 100;
              E.me.position.copy(lastSafe); E.me.vel.set(0, 0, 0);
              hud();
            },
          });
        }

        if (sonarCool > 0) sonarCool -= dt;
        $('sonar').classList.toggle('cool', sonarCool > 0);
        interact(dt);

        // Companion pal
        palT.set(E.me.position.x - Math.cos(E.yaw) * 2.5, E.me.position.y, E.me.position.z + Math.sin(E.yaw) * 2.5);
        const pd = palT.distanceTo(E.pal.position);
        if (pd > 45) { E.pal.position.copy(palT); E.pal.vel.set(0, 0, 0); }
        want.copy(palT).sub(E.pal.position); want.y = 0;
        if (pd > 1.2) want.normalize().multiplyScalar(clamp(pd * 2.4, 0, 18)); else want.set(0, 0, 0);
        E.pal.vel.x = lerp(E.pal.vel.x, want.x, 1 - Math.exp(-dt * 7));
        E.pal.vel.z = lerp(E.pal.vel.z, want.z, 1 - Math.exp(-dt * 7));
        bodyWalk(E.pal, dt);

        // Frost border overlay when cold
        const cold = clamp(1 - warmth / 40, 0, 1);
        $('fx').style.background = `radial-gradient(circle,transparent 48%,rgba(120,210,255,${(cold * .65).toFixed(2)}) 100%)`;
        $('fx').style.opacity = cold;

        hud();
      }

      E.animateBody(E.me, t, dt, 0, 'walk');
      E.animateBody(E.pal, t, dt, 2, 'walk');

      E.camT.lerp(V(E.me.position.x, E.me.position.y + 1.45, E.me.position.z), 1 - Math.exp(-dt * 11));
      const D = 7.2, c = Math.cos(E.pitch);
      E.camP.set(E.camT.x - Math.sin(E.yaw) * c * D, E.camT.y - Math.sin(E.pitch) * D + .9, E.camT.z - Math.cos(E.yaw) * c * D);
      E.camP.y = Math.max(E.camP.y, ground(E.camP.x, E.camP.z) + 1.1);
      E.cam.position.copy(E.camP);
      E.cam.lookAt(E.camT.x + Math.sin(E.yaw) * 3, E.camT.y + Math.sin(E.pitch) * 3 + .3, E.camT.z + Math.cos(E.yaw) * 3);

      // Snow particles around camera
      const wind = blizzard ? 9 : 2.5;
      for (let i = 0; i < 650; i++) {
        const k = i * 3;
        snowP[k] += dt * wind;
        snowP[k + 1] -= dt * (blizzard ? 8 : 4.2);
        const cx = E.cam.position.x, cy = E.cam.position.y, cz = E.cam.position.z;
        if (snowP[k] - cx > 35 || snowP[k] - cx < -35) snowP[k] = cx + ((snowP[k] - cx + 35) % 70 + 70) % 70 - 35;
        if (snowP[k + 1] - cy < -12 || snowP[k + 1] - cy > 26) snowP[k + 1] = cy + 24;
        if (snowP[k + 2] - cz > 35 || snowP[k + 2] - cz < -35) snowP[k + 2] = cz + ((snowP[k + 2] - cz + 35) % 70 + 70) % 70 - 35;
      }
      snowG.attributes.position.needsUpdate = true;

      // Fog & Sky
      E.scene.fog.color.lerp(tmpC.set(blizzard ? 0x7e9bb3 : 0xb8dcf0), dt * 1.4);
      E.scene.background.copy(E.scene.fog.color);
      E.scene.fog.density = lerp(E.scene.fog.density, blizzard ? .024 : .0085, dt * 1.5);
      summitBeacon.orb.rotation.y = t * .7;

      for (let i = pingList.length; i--;) {
        const q = pingList[i]; q.t += dt / 2.2; const e = smooth(0, 1, q.t) * q.d;
        q.s.position.lerpVectors(q.a, q.b, e); q.s.position.y = Math.max(q.s.position.y, ground(q.s.position.x, q.s.position.z) + 2);
        q.s.material.opacity = 1 - smooth(.65, 1, q.t);
        if (q.t >= 1) { group.remove(q.s); q.s.material.dispose(); pingList.splice(i, 1); }
      }

      if (running) E.pin($('mark'), gotCrystals >= 5 && !completed ? summitBeacon.pos : (crystals.find(c => !c.got)?.pos ?? null), 12);
    },
  };
}
