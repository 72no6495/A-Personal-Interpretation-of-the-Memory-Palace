// シンプルな家具のカタログ
// 座標系:
//   floor / small: Y が上、原点は底面の中心
//   wall:  Y が上、Z が壁から手前、原点は壁との接点
//   ceiling: 原点は天井との接点、物体は -Y 方向へ下がる
import * as THREE from './lib/three.module.min.js';
import { birdLook, colorOf, DRINKS, birdPeriod } from './bird.js';
import { envLook, ENV_SHAPES, ENV_COLORS, envelopeTexture, flapTexture, letterTexture } from './letterart.js';
import { pageCount } from './notes.js';
import { OVERLAY_Z } from './surface.js';
import { buildPlant, buildMiniPlant, PLANT_KINDS, MINI_KINDS } from './plants.js';
import { NOTE_KINDS, NOTE_TONES, NOTE_TONE_KEYS, CASE_CAPACITY, coverTexture, pageTexture, spineTexture } from './notes.js';

export const TONES = {
  white: { name: 'ホワイト', color: 0xf3f1ed },
  oak: { name: 'オーク', color: 0xd6bc98 },
  walnut: { name: 'ウォルナット', color: 0x7f5d45 },
  gray: { name: 'グレー', color: 0x9d9d9a },
  black: { name: 'ブラック', color: 0x3b3b3b },
};
export const TONE_KEYS = Object.keys(TONES);
// ノートの表紙の色（ノートだけが使う）
Object.assign(TONES, NOTE_TONES);
// 郵便ポストの色（ポストだけが使う）
export const MAILBOX_TONES = {
  mbRed: { name: '赤', color: 0xc8342f }, mbBlue: { name: '青', color: 0x2f5fa8 }, mbGreen: { name: '緑', color: 0x2f7a4a },
  mbYellow: { name: '黄', color: 0xe8b830 }, mbBlack: { name: '黒', color: 0x2e2e30 }, mbSilver: { name: '銀', color: 0xb8b9bb },
  mbWhite: { name: '白', color: 0xf3f1ed }, mbMint: { name: 'ミント', color: 0x8fd1bf },
};
Object.assign(TONES, MAILBOX_TONES);
// 家具ごとに選べる色
export const tonesFor = def => (def && def.noTone ? [] : (def && def.tones) || TONE_KEYS);

const matCache = new Map();
function M(color, extra) {
  const key = color + (extra ? JSON.stringify(extra) : '');
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, ...(extra || {}) }));
  return matCache.get(key);
}
const glow = (color, intensity = 1) => M(0xffffff, { emissive: color, emissiveIntensity: intensity });

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 28) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  return m;
}
function sphere(r, mat, x = 0, y = 0, z = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, seg * 0.6 | 0)), mat);
  m.position.set(x, y, z);
  return m;
}
function lathe(points, mat, seg = 32) {
  return new THREE.Mesh(new THREE.LatheGeometry(points.map(p => new THREE.Vector2(p[0], p[1])), seg), mat);
}
function group(...children) { const g = new THREE.Group(); children.forEach(c => g.add(c)); return g; }

// 上向きの面（天板など）
const top = (name, w, h, y, x = 0, z = 0, opts = {}) => ({ name, w, h, pos: [x, y, z], rot: [-Math.PI / 2, 0, 0], mount: 'top', acceptsImages: true, acceptsSmall: true, ...opts });
// 正面向きの面（額縁・ボードなど）
const face = (name, w, h, x, y, z, opts = {}) => ({ name, w, h, pos: [x, y, z], rot: [0, 0, 0], mount: 'face', acceptsImages: true, acceptsSmall: false, ...opts });

const ACCENT = 0x8c8c8a;
const DARK = 0x4a4a4a;

const BUILDERS = {
  // ---------- 床に置く家具 ----------
  table(t) {
    const m = M(t), g = group(box(1.2, 0.04, 0.7, m, 0, 0.71, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.045, 0.69, 0.045, m, sx * 0.54, 0.345, sz * 0.29));
    return { group: g, surfaces: [top('top', 1.18, 0.68, 0.7301, 0, 0, { label: '天板' })] };
  },
  lowtable(t) {
    const m = M(t), g = group(box(1.0, 0.035, 0.56, m, 0, 0.365, 0));
    for (const sx of [-1, 1]) g.add(box(0.035, 0.35, 0.5, m, sx * 0.46, 0.175, 0));
    return { group: g, surfaces: [top('top', 0.98, 0.54, 0.3826, 0, 0, { label: '天板' })] };
  },
  desk(t) {
    const m = M(t), g = group(box(1.3, 0.035, 0.65, m, 0, 0.72, 0));
    g.add(box(0.035, 0.7, 0.6, m, -0.63, 0.35, 0), box(0.035, 0.7, 0.6, m, 0.63, 0.35, 0));
    const ped = carcass(m, 0.42, 0.42, 0.6, 0.28); ped.position.x = 0.4; g.add(ped);
    const parts = [], surfaces = [top('top', 1.28, 0.63, 0.7376, 0, 0, { label: '天板' })];
    [0.285, 0.495].forEach((y, i) => {
      const d = makeDrawer(m, 'drawer' + (i + 1), 0.414, 0.2, 0.36, 0.55, 0.4, y, 0.318, `引き出し${2 - i}`);
      parts.push(d.part); surfaces.push(d.surf); g.add(d.part.obj);
    });
    return { group: g, parts, surfaces };
  },
  chair(t) {
    const m = M(t), g = group(box(0.44, 0.04, 0.42, m, 0, 0.45, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.035, 0.45, 0.035, m, sx * 0.19, 0.225, sz * 0.18));
    g.add(box(0.035, 0.45, 0.035, m, -0.19, 0.69, -0.18), box(0.035, 0.45, 0.035, m, 0.19, 0.69, -0.18));
    g.add(box(0.42, 0.18, 0.025, m, 0, 0.82, -0.185));
    return { group: g, surfaces: [top('seat', 0.42, 0.38, 0.4701, 0, 0.01, { label: '座面' })] };
  },
  stool(t) {
    const m = M(t), g = group(cyl(0.18, 0.18, 0.035, m, 0, 0.62, 0));
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2;
      const leg = cyl(0.015, 0.018, 0.62, m, Math.cos(a) * 0.12, 0.31, Math.sin(a) * 0.12, 10);
      leg.rotation.set(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12);
      g.add(leg);
    }
    return { group: g, surfaces: [top('seat', 0.25, 0.25, 0.6376, 0, 0, { label: '座面' })] };
  },
  sofa(t) {
    const m = M(t), g = group(box(1.8, 0.22, 0.82, m, 0, 0.2, 0));
    g.add(box(1.5, 0.12, 0.66, M(t), 0, 0.37, 0.06));
    g.add(box(1.8, 0.48, 0.18, m, 0, 0.54, -0.32));
    g.add(box(0.15, 0.32, 0.82, m, -0.825, 0.43, 0), box(0.15, 0.32, 0.82, m, 0.825, 0.43, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.04, 0.09, 0.04, M(DARK), sx * 0.84, 0.045, sz * 0.36));
    return {
      group: g, surfaces: [
        top('seat', 1.48, 0.64, 0.4301, 0, 0.06, { label: '座面' }),
        top('armL', 0.14, 0.8, 0.5901, -0.825, 0, { label: 'ひじ掛け' }),
        top('armR', 0.14, 0.8, 0.5901, 0.825, 0, { label: 'ひじ掛け' }),
      ],
    };
  },
  bed(t) {
    const m = M(t), g = group(box(1.1, 0.3, 2.0, m, 0, 0.15, 0));
    g.add(box(1.04, 0.16, 1.94, M(0xfbfbf9), 0, 0.38, 0));
    g.add(box(1.1, 0.5, 0.05, m, 0, 0.55, -0.98));
    g.add(box(0.6, 0.1, 0.32, M(0xffffff), 0, 0.5, -0.72));
    g.add(box(1.06, 0.03, 1.1, M(0xe9e7e2), 0, 0.47, 0.4));
    return { group: g, surfaces: [top('mattress', 1.02, 1.86, 0.4861, 0, 0.02, { label: 'ベッドの上' })] };
  },
  bookshelf(t) {
    const m = M(t), g = group();
    const W = 0.9, H = 1.8, D = 0.32;
    g.add(box(0.03, H, D, m, -W / 2 + 0.015, H / 2, 0), box(0.03, H, D, m, W / 2 - 0.015, H / 2, 0));
    g.add(box(W, H, 0.015, m, 0, H / 2, -D / 2 + 0.0075));
    const shelves = [0.03, 0.47, 0.91, 1.35, 1.785];
    const surfaces = [];
    shelves.forEach((y, i) => {
      g.add(box(W - 0.06, 0.03, D - 0.015, m, 0, y, 0.0075));
      const isTop = i === shelves.length - 1;
      const sw = isTop ? W : W - 0.06;
      if (isTop) g.children[g.children.length - 1].scale.x = W / (W - 0.06);
      surfaces.push(top(isTop ? 'top' : 'shelf' + (i + 1), sw - 0.02, D - 0.04, y + 0.0151, 0, 0.0075, { label: isTop ? '天板' : `棚${i + 1}` }));
    });
    return { group: g, surfaces };
  },
  cabinet(t) {
    const m = M(t), W = 0.8, H = 0.8, D = 0.45;
    const g = group(carcass(m, W, H - 0.04, D, 0.04));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.03, 0.04, 0.03, M(DARK), sx * 0.36, 0.02, sz * 0.19));
    g.add(box(W - 0.04, 0.02, D - 0.03, m, 0, 0.42, 0.005));
    const zf = D / 2 + 0.018;
    const parts = [makeDoor(m, 'doorL', W / 2 - 0.003, H - 0.044, -W / 2, 0.042, zf, -1), makeDoor(m, 'doorR', W / 2 - 0.003, H - 0.044, W / 2, 0.042, zf, 1)];
    parts.forEach(p => g.add(p.obj));
    return {
      group: g, parts, surfaces: [
        top('top', 0.78, 0.43, 0.8001, 0, 0, { label: '天板' }),
        top('in1', W - 0.06, D - 0.05, 0.0601, 0, 0.01, { label: '中（下段）' }),
        top('in2', W - 0.06, D - 0.05, 0.4301, 0, 0.01, { label: '中（上段）' }),
      ],
    };
  },
  pedestal(t) {
    const m = M(t), g = group(box(0.42, 0.98, 0.42, m, 0, 0.49, 0));
    g.add(box(0.46, 0.03, 0.46, m, 0, 0.995, 0));
    return { group: g, surfaces: [top('top', 0.44, 0.44, 1.0101, 0, 0, { label: '天板' })] };
  },
  standboard(t) {
    const m = M(t), g = group();
    g.add(box(1.32, 0.94, 0.04, m, 0, 1.25, 0));
    g.add(box(1.26, 0.88, 0.01, M(0xfdfdfd), 0, 1.25, 0.021));
    for (const sx of [-1, 1]) {
      g.add(box(0.04, 1.75, 0.04, m, sx * 0.62, 0.875, -0.03));
      g.add(box(0.06, 0.03, 0.5, m, sx * 0.62, 0.015, -0.03));
    }
    g.add(box(1.2, 0.025, 0.06, m, 0, 0.775, 0.03));
    return {
      group: g, surfaces: [
        face('front', 1.26, 0.88, 0, 1.25, 0.0262, { label: 'ボード' }),
        { ...face('back', 1.26, 0.88, 0, 1.25, -0.0201, { label: 'ボード裏' }), rot: [0, Math.PI, 0] },
      ],
    };
  },
  floorlamp(t) {
    const m = M(t), g = group(cyl(0.16, 0.18, 0.03, m, 0, 0.015, 0));
    g.add(cyl(0.012, 0.012, 1.45, M(ACCENT), 0, 0.74, 0, 10));
    const shade = cyl(0.13, 0.2, 0.28, glow(0xfff3dc, 0.85), 0, 1.5, 0, 32);
    shade.material = M(0xfffaf0, { emissive: 0xfff0d8, emissiveIntensity: 0.75, side: THREE.DoubleSide });
    g.add(shade);
    return { group: g, surfaces: [] };
  },
  plant(t, props = {}) { return { group: buildPlant(t, props.kind), surfaces: [] }; },
  // 小さな鉢（サボテン・多肉植物・お花・盆栽など）
  miniplant(t, props = {}) { return { group: buildMiniPlant(t, props.kind), surfaces: [] }; },
  // 丸いラグ：描ける面も丸い
  rugRound(t, props = {}) {
    const base = t === TONES.white.color ? 0xebe8e2 : t, D = 1.6;
    const g = group(cyl(D / 2, D / 2, 0.012, M(base), 0, 0.006, 0, 72));
    if (props.pattern && props.pattern !== 'plain' && ROUND_RUG_PATTERNS[props.pattern]) {
      const pl = new THREE.Mesh(new THREE.CircleGeometry(D / 2 - 0.01, 72), new THREE.MeshLambertMaterial({ map: roundRugTexture(props.pattern, base) }));
      pl.rotation.x = -Math.PI / 2; pl.position.y = 0.0127; g.add(pl);
    }
    return { group: g, surfaces: [top('top', D - 0.02, D - 0.02, 0.0122, 0, 0, { label: '丸いラグ', round: true })] };
  },
  rug(t, props = {}) {
    const base = t === TONES.white.color ? 0xebe8e2 : t;
    const g = group(box(2.0, 0.012, 1.4, M(base), 0, 0.006, 0));
    // 柄（テンプレート）：描ける面の下に敷く
    if (props.pattern && props.pattern !== 'plain' && RUG_PATTERNS[props.pattern]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.98, 1.38), new THREE.MeshLambertMaterial({ map: rugTexture(props.pattern, base) }));
      pl.rotation.x = -Math.PI / 2; pl.position.y = 0.0127; g.add(pl);
    }
    return { group: g, surfaces: [top('top', 1.98, 1.38, 0.0122, 0, 0, { label: 'ラグ' })] };
  },

  // ---------- 壁掛け ----------
  frameS(t, p) { return frame(t, 0.62, 0.47, p); },
  frameL(t, p) { return frame(t, 1.24, 0.86, p); },
  frameP(t, p) { return frame(t, 0.5, 0.7, p); },
  board(t) {
    const m = M(t), g = group(box(1.46, 0.96, 0.035, m, 0, 0, 0.0175));
    g.add(box(1.38, 0.88, 0.01, M(0xd8c4a4), 0, 0, 0.038));
    return { group: g, surfaces: [face('front', 1.38, 0.88, 0, 0, 0.0431, { label: 'ボード' })] };
  },
  whiteboard(t) {
    const m = M(t), g = group(box(1.84, 1.04, 0.03, m, 0, 0, 0.015));
    g.add(box(1.78, 0.98, 0.01, M(0xfdfdfd), 0, 0, 0.032));
    g.add(box(1.0, 0.025, 0.07, m, 0, -0.53, 0.04));
    return { group: g, surfaces: [face('front', 1.78, 0.98, 0, 0, 0.0371, { label: 'ボード' })] };
  },
  wallshelf(t) {
    const m = M(t), g = group(box(0.9, 0.03, 0.24, m, 0, 0, 0.12));
    for (const sx of [-1, 1]) g.add(box(0.02, 0.14, 0.02, M(ACCENT), sx * 0.34, -0.07, 0.01), box(0.02, 0.02, 0.18, M(ACCENT), sx * 0.34, -0.03, 0.1));
    return { group: g, surfaces: [top('top', 0.88, 0.22, 0.0151, 0, 0.12, { label: '棚板' })] };
  },
  clock(t) {
    const m = M(t), g = group(cyl(0.19, 0.19, 0.035, m, 0, 0, 0.0175, 40));
    g.children[0].rotation.x = Math.PI / 2;
    const faceM = cyl(0.17, 0.17, 0.01, M(0xfcfcfa), 0, 0, 0.036, 40); faceM.rotation.x = Math.PI / 2; g.add(faceM);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      const tick = box(0.008, i % 3 ? 0.018 : 0.03, 0.004, M(DARK), Math.sin(a) * 0.145, Math.cos(a) * 0.145, 0.042);
      tick.rotation.z = -a; g.add(tick);
    }
    const hand = (len, w, z, col) => { const p = new THREE.Group(); p.position.z = z; p.add(box(w, len, 0.003, M(col), 0, len / 2 - 0.015, 0)); g.add(p); return p; };
    const h = hand(0.09, 0.012, 0.045, DARK), mn = hand(0.13, 0.008, 0.049, DARK), s = hand(0.14, 0.003, 0.053, 0xb06a5a);
    g.add(cyl(0.008, 0.008, 0.02, M(DARK), 0, 0, 0.05, 12)).children;
    return {
      group: g, surfaces: [],
      animate() {
        const d = new Date();
        const sec = d.getSeconds() + d.getMilliseconds() / 1000;
        const min = d.getMinutes() + sec / 60;
        const hr = (d.getHours() % 12) + min / 60;
        s.rotation.z = -sec / 60 * Math.PI * 2;
        mn.rotation.z = -min / 60 * Math.PI * 2;
        h.rotation.z = -hr / 12 * Math.PI * 2;
      },
    };
  },
  walllamp(t) {
    const m = M(t), g = group(box(0.1, 0.16, 0.02, m, 0, 0, 0.01));
    const arm = box(0.02, 0.02, 0.14, M(ACCENT), 0, 0, 0.08); g.add(arm);
    g.add(sphere(0.07, M(0xfffaf0, { emissive: 0xfff0d6, emissiveIntensity: 0.9 }), 0, 0.02, 0.18, 24));
    return { group: g, surfaces: [] };
  },
  window(t) {
    const m = M(t), g = group();
    const W = 1.1, H = 1.3;
    g.add(box(W, 0.06, 0.06, m, 0, H / 2, 0.03), box(W, 0.06, 0.06, m, 0, -H / 2, 0.03));
    g.add(box(0.06, H, 0.06, m, -W / 2, 0, 0.03), box(0.06, H, 0.06, m, W / 2, 0, 0.03));
    g.add(box(W - 0.06, 0.03, 0.03, m, 0, 0, 0.04), box(0.03, H - 0.06, 0.03, m, 0, 0, 0.04));
    g.add(box(W + 0.12, 0.04, 0.12, m, 0, -H / 2 - 0.04, 0.06));
    g.add(box(W - 0.06, H - 0.06, 0.005, M(0xeef4fa, { emissive: 0xe6eef8, emissiveIntensity: 0.55 }), 0, 0, 0.012));
    return { group: g, surfaces: [face('pane', W - 0.06, H - 0.06, 0, 0, 0.0151, { label: '窓ガラス', acceptsImages: true })] };
  },
  hooks(t) {
    const m = M(t), g = group(box(0.7, 0.08, 0.02, m, 0, 0, 0.01));
    for (let i = 0; i < 4; i++) {
      const x = -0.24 + i * 0.16;
      g.add(cyl(0.012, 0.012, 0.07, M(ACCENT), x, 0, 0.055, 10));
      g.children[g.children.length - 1].rotation.x = Math.PI / 2;
      g.add(sphere(0.018, M(ACCENT), x, 0, 0.092, 10));
    }
    return { group: g, surfaces: [] };
  },

  // ---------- 天井 ----------
  pendant(t) {
    const g = group(cyl(0.05, 0.05, 0.02, M(t), 0, -0.01, 0));
    g.add(cyl(0.004, 0.004, 0.9, M(DARK), 0, -0.46, 0, 6));
    const shade = lathe([[0.02, 0], [0.04, -0.02], [0.17, -0.2], [0.18, -0.22]], M(t, { side: THREE.DoubleSide }), 32);
    shade.position.y = -0.9; g.add(shade);
    g.add(sphere(0.055, M(0xfffaf0, { emissive: 0xfff0d6, emissiveIntensity: 1 }), 0, -1.06, 0));
    return { group: g, surfaces: [] };
  },
  ceilinglight(t) {
    const g = group(cyl(0.3, 0.3, 0.03, M(t), 0, -0.015, 0, 48));
    g.add(cyl(0.27, 0.29, 0.06, M(0xfffcf6, { emissive: 0xfff6e8, emissiveIntensity: 0.8 }), 0, -0.06, 0, 48));
    return { group: g, surfaces: [] };
  },
  fan(t) {
    const m = M(t), g = group(cyl(0.06, 0.06, 0.05, m, 0, -0.025, 0));
    g.add(cyl(0.012, 0.012, 0.35, M(ACCENT), 0, -0.2, 0, 8));
    const rotor = new THREE.Group(); rotor.position.y = -0.4;
    rotor.add(cyl(0.1, 0.1, 0.08, m, 0, 0, 0));
    for (let i = 0; i < 4; i++) {
      const b = box(0.55, 0.012, 0.12, m, 0.36, 0, 0);
      const p = new THREE.Group(); p.rotation.y = i / 4 * Math.PI * 2; b.rotation.x = 0.12; p.add(b); rotor.add(p);
    }
    rotor.add(sphere(0.07, M(0xfffaf0, { emissive: 0xfff0d6, emissiveIntensity: 0.8 }), 0, -0.07, 0));
    g.add(rotor);
    return { group: g, surfaces: [], animate(time) { rotor.rotation.y = time * 1.4; } };
  },
  sign(t) {
    const m = M(t), g = group();
    for (const sx of [-1, 1]) g.add(cyl(0.003, 0.003, 0.6, M(DARK), sx * 0.38, -0.3, 0, 6));
    g.add(box(0.94, 0.54, 0.03, m, 0, -0.87, 0));
    return {
      group: g, surfaces: [
        face('front', 0.9, 0.5, 0, -0.87, 0.0151, { label: '表' }),
        { ...face('back', 0.9, 0.5, 0, -0.87, -0.0151, { label: '裏' }), rot: [0, Math.PI, 0] },
      ],
    };
  },
  globe(t) {
    const g = group(cyl(0.04, 0.04, 0.02, M(t), 0, -0.01, 0));
    g.add(cyl(0.004, 0.004, 0.5, M(DARK), 0, -0.26, 0, 6));
    g.add(sphere(0.16, M(0xfffcf6, { emissive: 0xfff4e2, emissiveIntensity: 0.85 }), 0, -0.66, 0, 32));
    return { group: g, surfaces: [] };
  },

  // ---------- 小物 ----------
  vase(t) {
    const g = group(lathe([[0, 0], [0.05, 0], [0.075, 0.08], [0.06, 0.18], [0.035, 0.24], [0.045, 0.27], [0.04, 0.27], [0.03, 0.24], [0, 0.24]], M(t)));
    const stem = M(0x7f9c7c);
    g.add(cyl(0.004, 0.004, 0.22, stem, 0.01, 0.34, 0, 6), cyl(0.004, 0.004, 0.18, stem, -0.02, 0.32, 0.01, 6));
    g.add(sphere(0.03, M(0xf2f0ee), 0.01, 0.46, 0), sphere(0.025, M(0xe9d6d2), -0.03, 0.42, 0.01));
    g.children[1].rotation.z = -0.1; g.children[2].rotation.z = 0.15;
    return { group: g, surfaces: [] };
  },
  cup(t) {
    const g = group(lathe([[0, 0], [0.035, 0], [0.042, 0.09], [0.038, 0.09], [0.032, 0.006], [0, 0.006]], M(t)));
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.006, 8, 20, Math.PI), M(t));
    handle.position.set(0.042, 0.045, 0); handle.rotation.z = -Math.PI / 2; g.add(handle);
    g.add(cyl(0.065, 0.065, 0.008, M(t), 0, 0.004, 0, 28));
    g.children[0].position.y = 0.008; handle.position.y += 0.008;
    return { group: g, surfaces: [] };
  },
  books(t) {
    const g = group();
    const cols = [t, 0xc9c3b8, 0x8c9aa6, 0xd8d2c6];
    let y = 0;
    [[0.24, 0.035, 0.17], [0.22, 0.03, 0.16], [0.2, 0.04, 0.15], [0.21, 0.025, 0.155]].forEach((s, i) => {
      const b = box(s[0], s[1], s[2], M(cols[i]), (i % 2 ? 0.01 : -0.01), y + s[1] / 2, 0);
      b.rotation.y = (i - 1.5) * 0.06; g.add(b); y += s[1];
    });
    return { group: g, surfaces: [top('top', 0.18, 0.13, y + 0.0001, 0, 0, { label: '表紙', acceptsSmall: true })] };
  },
  candle(t) {
    const g = group(cyl(0.045, 0.045, 0.09, M(t), 0, 0.045, 0));
    g.add(cyl(0.002, 0.002, 0.015, M(DARK), 0, 0.097, 0, 6));
    const flame = sphere(0.012, M(0xfff2cc, { emissive: 0xffd58a, emissiveIntensity: 1 }), 0, 0.116, 0, 10);
    flame.scale.y = 1.8; flame.userData.flame = true; g.add(flame);
    return { group: g, surfaces: [], animate(time) { flame.scale.y = 1.7 + Math.sin(time * 11) * 0.12 + Math.sin(time * 17.3) * 0.08; } };
  },
  succulent(t) {
    const g = group(cyl(0.065, 0.05, 0.08, M(t), 0, 0.04, 0));
    g.add(cyl(0.058, 0.058, 0.01, M(0x6b5544), 0, 0.075, 0));
    const leaf = M(0x9bb59a);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      const l = sphere(0.025, leaf, Math.cos(a) * 0.025, 0.1, Math.sin(a) * 0.025, 8);
      l.scale.set(0.6, 1.5, 0.6); l.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); g.add(l);
    }
    return { group: g, surfaces: [] };
  },
  smallbox(t) {
    const m = M(t), W = 0.18, H = 0.1, D = 0.14, g = group();
    g.add(box(W, 0.008, D, m, 0, 0.004, 0));
    g.add(box(W, H, 0.008, m, 0, H / 2, D / 2 - 0.004), box(W, H, 0.008, m, 0, H / 2, -D / 2 + 0.004));
    g.add(box(0.008, H, D - 0.016, m, -W / 2 + 0.004, H / 2, 0), box(0.008, H, D - 0.016, m, W / 2 - 0.004, H / 2, 0));
    const lid = new THREE.Group(); lid.position.set(0, H, -D / 2);
    lid.add(box(W + 0.006, 0.02, D + 0.006, m, 0, 0.01, D / 2));
    g.add(lid);
    const part = { name: 'lid', obj: lid, apply(k) { lid.rotation.x = -k * 1.9; } };
    return {
      group: g, parts: [part], surfaces: [
        { ...top('top', 0.17, 0.13, 0.0201, 0, D / 2, { label: 'ふた' }), parent: 'lid' },
        top('in', W - 0.024, D - 0.024, 0.0081, 0, 0, { label: '箱の中' }),
      ],
    };
  },
  orb(t) {
    const g = group(cyl(0.05, 0.06, 0.03, M(t), 0, 0.015, 0));
    g.add(sphere(0.07, M(0xf6f6f4), 0, 0.095, 0, 28));
    return { group: g, surfaces: [] };
  },
  photostand(t, props = {}) {
    const m = M(t), g = group();
    let wi = 0.17, hi = 0.23;
    const ph = props.photo;
    if (ph && ph.fit === 'frame' && ph.aspect) { const L = 0.23; if (ph.aspect >= 1) { wi = L; hi = L / ph.aspect; } else { hi = L; wi = L * ph.aspect; } }
    const W = wi + 0.03, H = hi + 0.03, cy = H / 2;
    const fr = new THREE.Group();
    fr.add(box(W, H, 0.015, m, 0, cy, 0));
    fr.add(box(wi, hi, 0.004, M(0xfcfcfa), 0, cy, 0.0095));
    if (ph) fr.add(photoPlane(ph, wi, hi, 0, cy, 0.0118));
    fr.rotation.x = -0.15;
    g.add(fr);
    const leg = box(0.02, Math.min(0.2, H * 0.77), 0.01, m, 0, Math.min(0.1, H * 0.38), -0.06); leg.rotation.x = 0.35; g.add(leg);
    const c = Math.cos(-0.15), s = Math.sin(-0.15);
    // 正面の面（フレームと同じ傾き）
    const y = cy * c - 0.0116 * s, z = cy * s + 0.0116 * c;
    return { group: g, surfaces: [{ ...face('front', wi, hi, 0, y, z, { label: '写真' }), rot: [-0.15, 0, 0] }] };
  },
  desklamp(t) {
    // 台 → 関節 → 下の腕 → 関節 → 上の腕 → 関節 → かさ（腕と関節はすべてつながっている）
    const m = M(t), arm = M(ACCENT), g = group(cyl(0.07, 0.08, 0.02, m, 0, 0.01, 0), cyl(0.022, 0.026, 0.03, arm, 0, 0.035, 0));
    const J0 = new THREE.Vector3(0, 0.045, 0), J1 = new THREE.Vector3(0.06, 0.3, 0), J2 = new THREE.Vector3(-0.13, 0.4, 0);
    const rod = (a, b) => {
      const d = b.clone().sub(a), len = d.length();
      const r = cyl(0.008, 0.008, len, arm, 0, 0, 0, 12);
      r.position.copy(a).add(b).multiplyScalar(0.5);
      r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      g.add(r);
    };
    rod(J0, J1); rod(J1, J2);
    for (const j of [J0, J1, J2]) { const k = cyl(0.016, 0.016, 0.022, arm, j.x, j.y, j.z, 16); k.rotation.x = Math.PI / 2; g.add(k); }
    // かさ：関節からぶら下がって、下の少し前を照らす
    const head = new THREE.Group(); head.position.copy(J2); head.rotation.z = -0.45; g.add(head);
    head.add(cyl(0.012, 0.012, 0.04, arm, 0, -0.02, 0, 12));
    const sh = lathe([[0.012, 0], [0.022, -0.012], [0.068, -0.09], [0.074, -0.1]], M(t, { side: THREE.DoubleSide }), 24);
    sh.position.y = -0.035; head.add(sh);
    head.add(sphere(0.024, M(0xfffaf0, { emissive: 0xfff0d6, emissiveIntensity: 1 }), 0, -0.09, 0, 12));
    return { group: g, surfaces: [] };
  },
  clockS(t) {
    const g = group(box(0.14, 0.14, 0.06, M(t), 0, 0.07, 0));
    const f = cyl(0.05, 0.05, 0.004, M(0xfcfcfa), 0, 0.075, 0.031, 24); f.rotation.x = Math.PI / 2; g.add(f);
    const hand = (len, w, col) => { const p = new THREE.Group(); p.position.set(0, 0.075, 0.034); p.add(box(w, len, 0.002, M(col), 0, len / 2 - 0.005, 0)); g.add(p); return p; };
    const h = hand(0.03, 0.005, DARK), mn = hand(0.042, 0.003, DARK);
    return {
      group: g, surfaces: [],
      animate() {
        const d = new Date(); const min = d.getMinutes() + d.getSeconds() / 60;
        mn.rotation.z = -min / 60 * Math.PI * 2; h.rotation.z = -((d.getHours() % 12) + min / 60) / 12 * Math.PI * 2;
      },
    };
  },

  // ---------- 開閉できる家具 ----------
  tansu(t) {
    const m = M(t), W = 0.9, D = 0.45;
    const g = group(carcass(m, W, 0.94, D, 0.06), box(W - 0.06, 0.06, D - 0.06, m, 0, 0.03, 0));
    const parts = [], surfaces = [top('top', W - 0.02, D - 0.02, 1.0001, 0, 0, { label: '天板' })];
    [0.07, 0.38, 0.69].forEach((y, i) => {
      const d = makeDrawer(m, 'drawer' + (i + 1), W - 0.006, 0.3, W - 0.06, D - 0.04, 0, y, D / 2 + 0.018, `引き出し${3 - i}`);
      parts.push(d.part); surfaces.push(d.surf); g.add(d.part.obj);
    });
    return { group: g, parts, surfaces };
  },
  nightstand(t) {
    const m = M(t), W = 0.45, D = 0.4;
    const g = group(carcass(m, W, 0.5, D, 0.05));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.03, 0.05, 0.03, m, sx * 0.19, 0.025, sz * 0.16));
    g.add(box(W - 0.04, 0.02, D - 0.03, m, 0, 0.35, 0.005));
    const d = makeDrawer(m, 'drawer1', W - 0.006, 0.165, W - 0.06, D - 0.04, 0, 0.362, D / 2 + 0.018, '引き出し');
    g.add(d.part.obj);
    return {
      group: g, parts: [d.part], surfaces: [
        top('top', W - 0.02, D - 0.02, 0.5501, 0, 0, { label: '天板' }), d.surf,
        top('shelf', W - 0.06, D - 0.05, 0.0701, 0, 0.01, { label: '下の棚' }),
      ],
    };
  },
  wardrobe(t) {
    const m = M(t), W = 1.0, H = 1.9, D = 0.55;
    const g = group(carcass(m, W, H - 0.04, D, 0.04), box(W - 0.06, 0.04, D - 0.06, m, 0, 0.02, 0));
    g.add(box(W - 0.04, 0.02, D - 0.03, m, 0, 1.55, 0.005));
    const rod = cyl(0.012, 0.012, W - 0.06, M(ACCENT), 0, 1.45, 0, 12); rod.rotation.z = Math.PI / 2; g.add(rod);
    for (let i = 0; i < 4; i++) {
      const h = new THREE.Group(); h.position.set(-0.3 + i * 0.2, 1.45, 0);
      h.add(box(0.36, 0.012, 0.012, M(0xd9d4cc), 0, -0.06, 0));
      h.add(box(0.004, 0.06, 0.004, M(ACCENT), 0, -0.03, 0));
      h.rotation.y = Math.PI / 2; g.add(h);
    }
    const zf = D / 2 + 0.018;
    const parts = [makeDoor(m, 'doorL', W / 2 - 0.003, H - 0.044, -W / 2, 0.042, zf, -1), makeDoor(m, 'doorR', W / 2 - 0.003, H - 0.044, W / 2, 0.042, zf, 1)];
    parts.forEach(p => g.add(p.obj));
    return {
      group: g, parts, surfaces: [
        top('top', W - 0.02, D - 0.02, 1.9001, 0, 0, { label: '天板' }),
        top('in1', W - 0.06, D - 0.05, 0.0601, 0, 0.01, { label: '中（下）' }),
        top('in2', W - 0.06, D - 0.05, 1.5601, 0, 0.01, { label: '中（上の棚）' }),
      ],
    };
  },
  storagebox(t) {
    const m = M(t), W = 0.5, H = 0.3, D = 0.36, g = group();
    g.add(box(W, 0.015, D, m, 0, 0.0075, 0));
    g.add(box(W, H, 0.015, m, 0, H / 2, D / 2 - 0.0075), box(W, H, 0.015, m, 0, H / 2, -D / 2 + 0.0075));
    g.add(box(0.015, H, D - 0.03, m, -W / 2 + 0.0075, H / 2, 0), box(0.015, H, D - 0.03, m, W / 2 - 0.0075, H / 2, 0));
    g.add(box(0.12, 0.02, 0.012, M(ACCENT), 0, H - 0.06, D / 2 + 0.006));
    const lid = new THREE.Group(); lid.position.set(0, H, -D / 2);
    lid.add(box(W + 0.01, 0.022, D + 0.01, m, 0, 0.011, D / 2));
    g.add(lid);
    const part = { name: 'lid', obj: lid, apply(k) { lid.rotation.x = -k * 1.95; } };
    return {
      group: g, parts: [part], surfaces: [
        { ...top('top', W - 0.01, D - 0.01, 0.0221, 0, D / 2, { label: 'ふた' }), parent: 'lid' },
        top('in', W - 0.04, D - 0.04, 0.0151, 0, 0, { label: '箱の中' }),
      ],
    };
  },
  wallcabinet(t) {
    const m = M(t), W = 0.8, H = 0.5, D = 0.32;
    const c = carcass(m, W, H, D, -H / 2); c.position.z = D / 2;
    const g = group(c);
    const zf = D + 0.018;
    const parts = [makeDoor(m, 'doorL', W / 2 - 0.003, H - 0.004, -W / 2, -H / 2 + 0.002, zf, -1), makeDoor(m, 'doorR', W / 2 - 0.003, H - 0.004, W / 2, -H / 2 + 0.002, zf, 1)];
    parts.forEach(p => g.add(p.obj));
    return {
      group: g, parts, surfaces: [
        top('top', W - 0.02, D - 0.02, H / 2 + 0.0001, 0, D / 2, { label: '上' }),
        top('in', W - 0.06, D - 0.05, -H / 2 + 0.0201, 0, D / 2 + 0.01, { label: '中' }),
      ],
    };
  },
  // 以前のノート（ページに描ける）。描いたことのある古い宮殿のノートだけがこの形になる
  notebookLegacy(t) {
    const m = M(t), W = 0.17, H = 0.24, g = group();
    const paper = M(0xfdfcf8);
    g.add(box(W, 0.004, H, m, -W / 2, 0.002, 0));
    g.add(box(W - 0.008, 0.012, H - 0.01, paper, -W / 2 + 0.002, 0.01, 0));
    const right = new THREE.Group(); right.position.set(0, 0.016, 0);
    right.add(box(W, 0.004, H, m, W / 2, -0.014, 0));
    right.add(box(W - 0.008, 0.012, H - 0.01, paper, W / 2 - 0.002, -0.006, 0));
    g.add(right);
    g.add(box(0.012, 0.018, H, m, 0, 0.009, 0));
    const part = { name: 'cover', obj: right, apply(k) { right.rotation.z = (1 - k) * Math.PI; } };
    return {
      group: g, parts: [part], defaultOpen: { cover: 1 }, surfaces: [
        top('pageL', W - 0.016, H - 0.02, 0.0161, -W / 2 + 0.002, 0, { label: '左のページ', acceptsSmall: false, hires: true }),
        { ...top('pageR', W - 0.016, H - 0.02, 0.0001, W / 2 - 0.002, 0, { label: '右のページ', acceptsSmall: false, hires: true }), parent: 'cover' },
      ],
    };
  },

  notebook: (t, p) => noteModel('notebook', t, p),
  diary: (t, p) => noteModel('diary', t, p),
  techo: (t, p) => noteModel('techo', t, p),
  notecase: (t, p) => noteCase('notecase', t, p),
  notecaseW: (t, p) => noteCase('notecaseW', t, p),
  notecaseS: (t, p) => noteCase('notecaseS', t, p),

  // ---------- オブジェクト（自作用の簡単な形） ----------
  plank: (t, p) => prim('plank', t, p),
  rod: (t, p) => prim('rod', t, p),
  cube: (t, p) => prim('cube', t, p),
  ball: (t, p) => prim('ball', t, p),
  cylinder: (t, p) => prim('cylinder', t, p),
  cone: (t, p) => prim('cone', t, p),
  pyramid: (t, p) => prim('pyramid', t, p),
  prism: (t, p) => prim('prism', t, p),
  ring: (t, p) => prim('ring', t, p),
  arch: (t, p) => prim('arch', t, p),

  gramophone(t, props) {
    const m = M(t), brass = M(0xc9a35a), dark = M(0x1d1d1f), g = group();
    g.add(box(0.3, 0.12, 0.3, m, 0, 0.06, 0));
    g.add(box(0.31, 0.012, 0.31, m, 0, 0.124, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(sphere(0.012, brass, sx * 0.13, 0.006, sz * 0.13, 8));
    // ターンテーブルとレコード
    const disc = new THREE.Group(); disc.position.set(0, 0.13, 0.01);
    disc.add(cyl(0.125, 0.125, 0.006, dark, 0, 0.003, 0, 40));
    disc.add(cyl(0.035, 0.035, 0.0065, M(0xb8473d), 0, 0.0035, 0, 24));
    disc.add(box(0.005, 0.0068, 0.03, M(0xf2e6c8), 0.012, 0.0036, 0));
    g.add(disc);
    // クランク
    const crank = cyl(0.005, 0.005, 0.08, brass, 0.19, 0.07, 0.05, 8); crank.rotation.z = Math.PI / 2; g.add(crank);
    g.add(sphere(0.012, M(0x5a3c2a), 0.235, 0.07, 0.05, 10));
    // トーンアームとラッパ
    g.add(cyl(0.012, 0.014, 0.05, brass, 0.11, 0.155, -0.11, 12));
    const arm = cyl(0.006, 0.006, 0.12, brass, 0.07, 0.185, -0.06, 8); arm.rotation.set(0.9, 0, 0.5); g.add(arm);
    const neck = cyl(0.012, 0.016, 0.16, brass, 0.11, 0.25, -0.12, 12); neck.rotation.x = -0.25; g.add(neck);
    const pts = [];
    for (let k = 0; k <= 16; k++) { const y = k / 16 * 0.34; pts.push(new THREE.Vector2(0.014 + 0.18 * Math.pow(k / 16, 3.2), y)); }
    const horn = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), M(0xd4ad62, { side: THREE.DoubleSide }));
    const hornG = new THREE.Group(); hornG.position.set(0.11, 0.32, -0.15); hornG.rotation.set(0.95, 0, -0.12);
    hornG.add(horn);
    const mouth = new THREE.Object3D(); mouth.name = 'horn-mouth'; mouth.position.y = 0.34; hornG.add(mouth);
    g.add(hornG);
    g.userData.partName = 'music';
    return {
      group: g, surfaces: [],
      animate(time, dt) {
        if (props && props.track) disc.rotation.y -= (dt || 0.016) * 3.6; // 約 33 回転
      },
    };
  },

  // 水飲み鳥：ゆっくり前後に揺れ、ときどき深くお辞儀して水を飲み、また起き上がる
  drinkingbird(t, props = {}) {
    const look = birdLook(props);
    const stand = M(t), g = group();
    const headM = M(colorOf('head', look.head)), liquid = M(colorOf('liquid', look.liquid), { transparent: true, opacity: 0.85 });
    const black = M(0x1e1e20), white = M(0xffffff), beakM = M(colorOf('beak', look.beak)), brass = M(0xc9a35a);
    const hatC = colorOf('hatColor', look.hatColor), hatM = M(hatC);
    // 帽子のリボンは帽子と違う色に
    const bandM = M(look.hatColor === 'red' ? 0x1e1e20 : look.hatColor === 'white' ? 0x2d3b5c : 0xb3302a);
    // 台と脚
    g.add(box(0.09, 0.008, 0.06, stand, 0, 0.004, 0));
    for (const sx of [-1, 1]) {
      const leg = box(0.006, 0.12, 0.006, stand, sx * 0.03, 0.064, 0); leg.rotation.z = sx * 0.12; g.add(leg);
    }
    g.add(box(0.07, 0.004, 0.004, brass, 0, 0.122, 0)); // 支点の軸
    // 揺れる本体（支点まわりに回る）
    const body = new THREE.Group(); body.position.set(0, 0.122, 0); g.add(body);
    // 下の球（色の付いた液体）とガラス管
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.022, 24, 16), liquid); bulb.position.y = -0.07; body.add(bulb);
    const bulbGlass = new THREE.Mesh(new THREE.SphereGeometry(0.0235, 24, 16), glassMaterial()); bulbGlass.position.y = -0.07; bulbGlass.renderOrder = 2; body.add(bulbGlass);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.16, 12), glassMaterial()); tube.position.y = 0.01; tube.renderOrder = 2; body.add(tube);
    const level = cyl(0.0038, 0.0038, 0.07, liquid, 0, -0.035, 0, 10); body.add(level);
    // 頭（フェルト）
    const head = new THREE.Group(); head.position.y = 0.105; body.add(head);
    head.add(sphere(0.022, headM, 0, 0, 0, 24));
    // くちばし
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.034, 14), beakM);
    beak.rotation.x = Math.PI / 2; beak.position.set(0, -0.004, 0.034); head.add(beak);
    // 目
    for (const sx of [-1, 1]) {
      const eye = new THREE.Group(); eye.position.set(sx * 0.0108, 0.006, 0.0172); eye.rotation.y = sx * 0.42; head.add(eye);
      if (look.eyes === 'round' || look.eyes === 'sleepy') {
        eye.add(sphere(0.0078, white, 0, 0, 0, 18));
        if (look.eyes === 'round') {
          eye.add(sphere(0.0039, black, 0, 0.0004, 0.0058, 14));
          eye.add(sphere(0.0012, white, 0.0013, 0.0019, 0.0092, 8)); // ハイライト
        } else {
          // ねむそうな目：黒目は白目の表面に沿った平たい円にして、まぶたの下に半分隠す（飛び出さないように）
          const pupil = sphere(0.0029, black, 0, -0.0031, 0.0069, 16); pupil.scale.z = 0.4; eye.add(pupil);
          // 上半分を覆うまぶた
          const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0083, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), headM);
          lid.rotation.x = 0.5; eye.add(lid);
        }
      } else if (look.eyes === 'smile') { // 閉じた目（∩ の形）
        const arc = new THREE.Mesh(new THREE.TorusGeometry(0.0042, 0.0011, 6, 14, Math.PI), black);
        arc.position.set(0, -0.001, 0.0035); eye.add(arc);
      } else if (look.eyes === 'dot') {
        eye.add(sphere(0.0034, black, 0, 0, 0.002, 12));
        eye.add(sphere(0.0009, white, 0.0011, 0.0012, 0.0051, 6));
      } else if (look.eyes === 'shades') {
        const lens = cyl(0.0085, 0.0085, 0.002, M(0x18181a), 0, 0, 0.0055, 20); lens.rotation.x = Math.PI / 2; eye.add(lens);
      }
    }
    if (look.eyes === 'shades') head.add(box(0.012, 0.0018, 0.002, M(0x18181a), 0, 0.007, 0.0225));
    // 帽子
    const hat = new THREE.Group(); hat.position.y = 0.019; hat.rotation.z = -0.08; head.add(hat);
    if (look.hat === 'top') {
      hat.add(cyl(0.025, 0.025, 0.003, hatM, 0, 0.0015, 0, 28));
      hat.add(cyl(0.0145, 0.0155, 0.026, hatM, 0, 0.016, 0, 24));
      hat.add(cyl(0.0157, 0.0158, 0.005, bandM, 0, 0.0055, 0, 24));
    } else if (look.hat === 'bowler') {
      hat.add(cyl(0.022, 0.022, 0.0025, hatM, 0, 0.0012, 0, 28));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.0158, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hatM); dome.scale.y = 1.05; dome.position.y = 0.002; hat.add(dome);
      hat.add(cyl(0.0161, 0.0161, 0.004, bandM, 0, 0.004, 0, 24));
    } else if (look.hat === 'beret') {
      hat.rotation.z = -0.32; hat.position.set(0.003, 0.012, 0);
      const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.023, 24, 12), hatM); b2.scale.y = 0.32; b2.position.y = 0.004; hat.add(b2);
      hat.add(cyl(0.0015, 0.0015, 0.005, hatM, 0, 0.0115, 0, 6));
    } else if (look.hat === 'straw') {
      const straw = M(0xe3c77a);
      hat.add(cyl(0.032, 0.032, 0.0018, straw, 0, 0.001, 0, 32));
      hat.add(cyl(0.0145, 0.0155, 0.013, straw, 0, 0.0075, 0, 24));
      hat.add(cyl(0.0157, 0.0157, 0.004, hatM, 0, 0.004, 0, 24));
    } else if (look.hat === 'knit') {
      hat.rotation.z = -0.05; hat.position.y = 0.004;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.0232, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), hatM); hat.add(cap);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0205, 0.003, 8, 28), bandM); rim.rotation.x = Math.PI / 2; rim.position.y = 0.0075; hat.add(rim);
      hat.add(sphere(0.0062, white, 0, 0.0245, 0, 12));
    } else if (look.hat === 'crown') {
      // 王冠：頭にのせる金の輪＋宝石、真珠をのせた8つの先、赤いビロード、2本のアーチ、十字つきの宝珠
      const gold = M(0xe8b830, { side: THREE.DoubleSide, emissive: 0x3a2500, emissiveIntensity: 0.35 });
      const crown = new THREE.Group(); crown.position.y = 0.002; crown.rotation.z = 0.08; hat.add(crown);
      const R = 0.0138, H = 0.011;
      crown.add(new THREE.Mesh(new THREE.CylinderGeometry(R, R * 0.97, H, 32, 1, true), gold));
      for (const y of [-H / 2, H / 2]) { const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0011, 6, 32), gold); rim.rotation.x = Math.PI / 2; rim.position.y = y; crown.add(rim); }
      // 赤いビロードの帽子
      const velvet = new THREE.Mesh(new THREE.SphereGeometry(R * 0.93, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), M(0x9e1b2c)); velvet.scale.y = 0.85; velvet.position.y = H / 2 - 0.001; crown.add(velvet);
      // 先：真珠をのせた8本
      for (let k = 0; k < 8; k++) {
        const ang = k / 8 * Math.PI * 2, big = k % 2 === 0, h = big ? 0.0095 : 0.0062;
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.0029, h, 4), gold); tip.position.set(Math.sin(ang) * R, H / 2 + h / 2, Math.cos(ang) * R); tip.rotation.y = ang; crown.add(tip);
        crown.add(sphere(big ? 0.0016 : 0.0012, M(0xfbf6ea), Math.sin(ang) * R, H / 2 + h + 0.0008, Math.cos(ang) * R, 8));
        // 輪の宝石（赤・青・緑をくり返す）
        const gem = sphere(0.0019, M([0xd0243a, 0x2a5fd8, 0x1f9a5a][k % 3], { emissive: [0x400008, 0x081a40, 0x05301a][k % 3], emissiveIntensity: 0.6 }), Math.sin(ang + Math.PI / 8) * (R + 0.0006), 0, Math.cos(ang + Math.PI / 8) * (R + 0.0006), 10);
        crown.add(gem);
      }
      // 正面の大きな宝石
      const front = sphere(0.0026, M(0xd0243a, { emissive: 0x500010, emissiveIntensity: 0.7 }), 0, 0, R + 0.0012, 12); front.scale.z = 0.6; crown.add(front);
      // 2本のアーチと、十字つきの宝珠
      for (const ry of [0, Math.PI / 2]) { const arch = new THREE.Mesh(new THREE.TorusGeometry(R * 0.95, 0.0009, 6, 24, Math.PI), gold); arch.rotation.y = ry; arch.position.y = H / 2; arch.scale.y = 0.95; crown.add(arch); }
      const top = H / 2 + R * 0.9;
      crown.add(sphere(0.0026, gold, 0, top + 0.002, 0, 12));
      crown.add(box(0.0012, 0.006, 0.0012, gold, 0, top + 0.0068, 0), box(0.0038, 0.0012, 0.0012, gold, 0, top + 0.0074, 0));
    }
    // 飾り
    if (look.extra === 'bowtie') {
      const tie = new THREE.Group(); tie.position.set(0, 0.079, 0.0062); body.add(tie);
      for (const sx of [-1, 1]) { const w2 = new THREE.Mesh(new THREE.ConeGeometry(0.0055, 0.011, 4), hatM); w2.rotation.z = sx * Math.PI / 2; w2.position.x = sx * 0.0055; tie.add(w2); }
      tie.add(sphere(0.0026, hatM, 0, 0, 0.0005, 8));
    } else if (look.extra === 'scarf') {
      const sc = M(look.hatColor === 'black' ? 0xb3302a : hatC);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0042, 8, 20), sc); ring.rotation.x = Math.PI / 2; ring.position.y = 0.08; body.add(ring);
      const tail = box(0.006, 0.026, 0.003, sc, 0.004, 0.068, 0.0105); tail.rotation.z = 0.15; body.add(tail);
    } else if (look.extra === 'flower') {
      // 頭の表面（左上）に、外を向けて付ける（頭に埋まらないように）
      const dir = new THREE.Vector3(-0.68, 0.6, 0.42).normalize();
      const fl = new THREE.Group(); fl.position.copy(dir).multiplyScalar(0.0232); fl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir); head.add(fl);
      for (let k = 0; k < 5; k++) { const ang = k / 5 * Math.PI * 2; fl.add(sphere(0.0034, M(0xf3a7bd), Math.cos(ang) * 0.0042, Math.sin(ang) * 0.0042, 0, 10)); }
      fl.add(sphere(0.0026, M(0xf2c94c), 0, 0, 0.0012, 10));
    }
    // セットのコップ：深くお辞儀したとき、くちばしの先がちょうどコップの中に入る位置
    // セットのコップ：深くお辞儀したとき、くちばしの先がちょうど飲み物に入る位置
    //   （くちばしの先は台の上 約 9.1cm・手前 10.9cm まで下がる。どのコップでも飲み物の表面を 9.6cm にそろえる）
    const cup = birdCup(look.cup, look.drink); cup.position.set(0, 0, 0.108); g.add(cup);
    // 名前のネームプレート（位置は3通り）
    //   side：台を左へのばして立てる / base：本体の台の手前に立てかける / top：鳥の上に浮かぶ（照準を合わせたときだけ見える）
    if (look.name) {
      const PW = 0.084, PH = 0.022; // プレートの大きさ（少し大きめ）
      const makePlate = () => {
        const plate = new THREE.Group();
        plate.add(box(PW + 0.004, PH + 0.004, 0.003, brass, 0, (PH + 0.004) / 2, 0));
        const tag = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), new THREE.MeshLambertMaterial({ map: nameTexture(look.name) }));
        tag.position.set(0, (PH + 0.004) / 2, 0.0016); plate.add(tag);
        return plate;
      };
      if (look.namePos === 'top') {
        // 離れていても読めるよう、画面の上での大きさを一定にする（遠近で小さくならない）
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTexture(look.name), transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: false }));
        sp.scale.set(0.045 * 512 / 120, 0.045, 1); sp.position.set(0, 0.34, 0); sp.visible = false; sp.raycast = () => {}; sp.renderOrder = 5; sp.userData.noBounds = true;
        g.add(sp); g.userData.nameTag = sp;
        // 専用の見えない当たり判定：頭が動いても照準が外れないよう、鳥の全体（お辞儀する範囲も）を覆う動かない箱
        const hit = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.2), new THREE.MeshBasicMaterial({ visible: false }));
        hit.position.set(0, 0.13, 0.03); hit.userData.noBounds = true; g.add(hit);
      } else if (look.namePos === 'base') {
        // 本体の台の手前のふちに、少し後ろへ傾けて立てかける
        const plate = makePlate(); plate.position.set(0, 0.008, 0.026); plate.rotation.x = -0.32; g.add(plate);
      } else {
        // 本体の台と同じ奥行き・同じ高さで左へのばす（つなぎ目がずれないように）
        g.add(box(0.09, 0.008, 0.06, stand, -0.09, 0.004, 0));
        const plate = makePlate(); plate.position.set(-0.09, 0.008, 0.008); plate.rotation.x = -0.5; g.add(plate);
      }
    }
    g.userData.birdBody = body;
    // 個体差：おじぎの平均の間隔と、揺れの速さは鳥ごとに違う。毎回の間隔も少しずつ不規則に変わる
    const seed = Number.isFinite(props.seed) ? props.seed : 0.35;
    const base = birdPeriod(seed), swayP = 1.05 + seed * 0.28;
    const DRINK = 0.9, STAY = 0.6, RISE = 2.0; // 飲む・とどまる・起き上がる時間（秒）
    let start = null, len = 0, counted = false;
    const nextLen = () => Math.max(DRINK + STAY + RISE + 2.2, base * (0.82 + Math.random() * 0.4));
    return {
      group: g, surfaces: [],
      animate(time) {
        if (start === null) { len = nextLen(); start = time - Math.random() * len; counted = true; }
        while (time - start >= len) { start += len; len = nextLen(); counted = false; }
        const u = time - start, L = len - DRINK - STAY - RISE; // L：だんだん深く揺れていく時間
        let a;
        // なめらかに動くよう、つなぎ目で角度も速さも急に変わらない曲線にしている
        const smooth = k => k * k * (3 - 2 * k);
        const lean = u0 => 0.55 * smooth(u0 / L) + Math.sin(u0 * 2 * Math.PI / swayP) * (0.1 + 0.05 * u0 / L) * Math.min(1, u0 / 1.2);
        if (u < L) a = lean(u);                                                              // だんだん深く揺れる
        else if (u < L + DRINK) { const a0 = lean(L); a = a0 + (1.38 - a0) * smooth((u - L) / DRINK); } // 水を飲む
        else if (u < L + DRINK + STAY) {                                                     // 少しとどまる（飲んでいる）
          a = 1.38 + Math.sin((u - L - DRINK) / STAY * Math.PI) * 0.015;
          if (!counted) { counted = true; props.drinks = (props.drinks || 0) + 1; } // 飲んだ回数を数える
        } else { // 起き上がって揺れながら止まる（動き出しの速さが 0 になるようにした減衰振動）
          const tau = u - L - DRINK - STAY, z = 2.3, w = 4.6;
          a = 1.38 * Math.exp(-z * tau) * (Math.cos(w * tau) + (z / w) * Math.sin(w * tau)) * (1 - smooth(Math.max(0, tau - 1.6) / 0.4));
        }
        body.rotation.x = a;
      },
    };
  },
  glass() { return { group: group(waterGlass()), surfaces: [] }; },

  // ---------- 手紙 ----------
  // 便箋：書いた枚数だけ紙が重なる（いちばん上に1枚目の文章）
  letter(t, props = {}) {
    const g = group(), text = props.text || '';
    const n = Math.max(1, Math.min(6, text.trim() ? pageCount(text) : 1));
    // 描ける面（少し浮いている）より上に置く：下に埋もれるとタップが便箋に届かない
    // 紙は少しクリーム色に（明るい部屋で、白い床と同じ真っ白にならないように）
    const W = 0.148, H = 0.21, paper = M(0xeee6d6), BASE = OVERLAY_Z + 0.001;
    const rnd = mulberry(Math.floor((props.seed || 0.5) * 1e6));
    // 白い床や白い机の上でも見えるよう、うすい影と、紙のふち（少し濃い色）をつける
    g.add(softShadow(W + 0.07, H + 0.07, BASE - 0.0003, 0.4));
    const edge = M(0xc8c0b0);
    for (let k = 0; k < n; k++) {
      const top = k === n - 1;
      const sheet = new THREE.Group();
      sheet.position.set((rnd() - 0.5) * 0.012 * (n - 1 - k), BASE + k * 0.0009, (rnd() - 0.5) * 0.012 * (n - 1 - k));
      sheet.rotation.y = top ? 0 : (rnd() - 0.5) * 0.12;
      sheet.add(box(W + 0.002, 0.0005, H + 0.002, edge, 0, -0.00006, 0), box(W, 0.0006, H, paper, 0, 0, 0));
      if (top) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: letterTexture(text, 0), color: 0xeee8dc })); pl.rotation.x = -Math.PI / 2; pl.position.y = 0.00035; sheet.add(pl); }
      g.add(sheet);
    }
    return { group: g, surfaces: [] };
  },
  // 封筒（家具の一覧には出さない。便箋を「封筒に入れる」とできる）
  envelope(t, props = {}) {
    const L = envLook(props.env), sh = ENV_SHAPES[L.shape], W = sh.w, H = sh.h, T = 0.004;
    const col = M(ENV_COLORS[L.color][1]), g = group(box(W, T, H, col, 0, T / 2, 0));
    g.add(softShadow(W + 0.07, H + 0.07, OVERLAY_Z + 0.0003, 0.4)); // 白い床の上でも見えるように
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: envelopeTexture(L, !!props.opened) }));
    face.rotation.x = -Math.PI / 2; face.position.y = T + 0.0003; g.add(face);
    if (props.opened) {
      // 開いたふたと、少しのぞく便箋
      const fh = L.shape === 'tate' ? H * 0.22 : H * 0.55;
      const flap = new THREE.Mesh(new THREE.PlaneGeometry(W, fh), new THREE.MeshLambertMaterial({ map: flapTexture(L), transparent: true, alphaTest: 0.05, side: THREE.DoubleSide }));
      flap.rotation.x = -Math.PI / 2; flap.position.set(0, 0.0008, -H / 2 - fh / 2); g.add(flap);
      if (!props.letter) return { group: g, surfaces: [] };
      const pw = Math.min(0.148, W * 0.9), ph = Math.min(0.21, H * 0.9);
      // 便箋の下半分は封筒の中（見えない）、上半分が口から出ている
      const peek = new THREE.Group(); peek.position.set(0, T * 0.45, -H / 2 + ph * 0.05); peek.rotation.y = 0.04; g.add(peek);
      peek.add(box(pw, 0.0006, ph, M(0xfffdf6), 0, 0, 0));
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshLambertMaterial({ map: letterTexture(props.letter || '', 0) }));
      pl.rotation.x = -Math.PI / 2; pl.position.set(0, 0.00035, 0); peek.add(pl);
    }
    return { group: g, surfaces: [] };
  },
  // 郵便ポスト（アメリカの郊外によくある、旗のついたポスト）
  //   封筒を入れると旗が立って中に手紙が見え、しばらくすると光って手紙が消え、旗が下がる
  mailbox(t, props = {}) {
    const g = group(), wood = M(0x7a5a3e);
    const bodyMat = new THREE.MeshLambertMaterial({ color: t, emissive: 0xffe6a0, emissiveIntensity: 0 });
    g.add(box(0.09, 1.0, 0.09, wood, 0, 0.5, 0));            // 柱
    g.add(box(0.24, 0.03, 0.3, wood, 0, 0.985, 0));           // 台
    const Y = 1.0, D = 0.46, R = 0.105;
    g.add(box(R * 2, 0.13, D, bodyMat, 0, Y + 0.065, 0));
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(R, R, D, 32), bodyMat); roof.rotation.x = Math.PI / 2; roof.position.set(0, Y + 0.13, 0); g.add(roof);
    // 扉（下のちょうつがいで手前に開く）
    const door = new THREE.Group(); door.position.set(0, Y, D / 2 + 0.003); g.add(door);
    const dm = new THREE.MeshLambertMaterial({ color: 0xd6d6d2, emissive: 0x000000, side: THREE.DoubleSide }); // 光らせるので共有しない
    door.add(box(R * 2 + 0.004, 0.13, 0.006, dm, 0, 0.065, 0));
    const arch = new THREE.Mesh(new THREE.CircleGeometry(R + 0.002, 32, 0, Math.PI), dm); arch.position.set(0, 0.13, 0.0031); door.add(arch);
    door.add(box(0.03, 0.012, 0.012, M(0x3a3a3c), 0, 0.15, 0.01));
    // 中の手紙
    const inside = new THREE.Group(); inside.position.set(0, Y + 0.03, D / 2 - 0.08); g.add(inside);
    inside.add(box(0.15, 0.004, 0.1, M(0xf7f5ef), 0, 0, 0));
    inside.add(box(0.015, 0.0045, 0.015, M(0xc8343c), 0, 0.0005, -0.02));
    // 旗（横向き＝下がっている、まっすぐ上＝手紙が入っている）
    const flag = new THREE.Group(); flag.position.set(R + 0.012, Y + 0.09, 0.08); g.add(flag);
    const red = M(0xd3322c);
    flag.add(box(0.008, 0.012, 0.2, red, 0, 0, -0.1), box(0.006, 0.07, 0.07, red, 0, 0.03, -0.18));
    // 送るときの光（やわらかい光の輪）
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: 0xfff0b8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(1.1, 0.8, 1); halo.position.set(0, Y + 0.1, 0); halo.raycast = () => {}; halo.visible = false; g.add(halo);
    const doorMat = dm;
    let fa = 0, da = 0;
    return {
      group: g, surfaces: [],
      animate(time, dt = 0.016) {
        const out = props.outgoing;
        const age = out ? (Date.now() - out.sentAt) / 1000 : 99;
        const up = !!out && !out.done;
        // 旗：上がる・下がる（ゆっくり）
        fa += ((up ? Math.PI / 2 : 0) - fa) * Math.min(1, dt * 4);
        flag.rotation.x = fa;
        // 扉：手紙を入れたすぐあとだけ開いて、中が見える
        const open = up && age < 6;
        da += ((open ? 1.25 : 0) - da) * Math.min(1, dt * 5);
        door.rotation.x = da;
        inside.visible = up;
        // 送るとき：数十秒したら光る
        const glow = out && age > 24 && age < 29 ? Math.max(0, Math.sin(Math.min(1, (age - 24) / 5) * Math.PI)) : 0;
        bodyMat.emissiveIntensity = glow * (0.7 + 0.3 * Math.sin(time * 20));
        halo.visible = glow > 0.01; halo.material.opacity = glow * 0.9;
        if (doorMat.emissive) { doorMat.emissive.setHex(0xffe6a0); doorMat.emissiveIntensity = bodyMat.emissiveIntensity; }
      },
    };
  },

  // エッグタイマー：上のふたが目盛りつきのダイヤル（残り時間に合わせて回る）。鳴っているあいだは震える
  eggtimer(t, props = {}) {
    const g = group(), white = M(0xf7f5ef), cap = M(t);
    const prof = (y0, y1) => { const pts = []; for (let k = 0; k <= 16; k++) { const y = y0 + (y1 - y0) * k / 16, v = y / 0.078; pts.push([Math.max(0.0005, 0.036 * Math.sqrt(Math.max(0, 1 - Math.pow((v - 0.45) / 0.55, 2))) * (v < 0.45 ? 1 : 0.93)), y]); } return pts; };
    const body = new THREE.Group(); g.add(body);
    const low = lathe2(prof(0.0, 0.04), white); body.add(low);
    body.add(box(0.003, 0.006, 0.004, M(0xd0453c), 0, 0.037, 0.0345)); // 印（三角の代わりの赤い目印）
    const dial = new THREE.Group(); dial.position.y = 0.04; body.add(dial);
    const top = lathe2(prof(0.04, 0.078).map(([r, y]) => [r, y - 0.04]), cap); dial.add(top);
    // 目盛り（60分で1周）
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2;
      const tk = box(0.0012, k % 3 ? 0.004 : 0.007, 0.0012, M(0x2b2b2e), Math.sin(a) * 0.0332, 0.0065, Math.cos(a) * 0.0332);
      tk.rotation.y = a; dial.add(tk);
    }
    dial.add(cyl(0.004, 0.006, 0.006, M(0x2b2b2e), 0, 0.039, 0, 12)); // つまみ
    return {
      group: g, surfaces: [],
      animate(time) {
        const tm = props.timer;
        const rem = tm ? Math.max(0, tm.endsAt - Date.now()) / 1000 : 0;
        dial.rotation.y = -rem / 3600 * Math.PI * 2;
        if (props.ringing) { body.rotation.z = Math.sin(time * 55) * 0.06; body.position.x = Math.sin(time * 47) * 0.0012; }
        else if (body.rotation.z) { body.rotation.z = 0; body.position.x = 0; }
      },
    };
  },

  // ---------- 機能のある小物・壁の物 ----------
  monitor(t) {
    const m = M(t), g = group(box(0.2, 0.012, 0.13, m, 0, 0.006, 0));
    g.add(box(0.035, 0.2, 0.02, m, 0, 0.11, -0.03));
    g.add(box(0.58, 0.36, 0.025, m, 0, 0.36, -0.01));
    g.add(screenMesh(0.55, 0.33, 0, 0.36, 0.0035));
    return { group: g, surfaces: [face('screen', 0.55, 0.33, 0, 0.36, 0.0046, { label: '画面', hires: true })] };
  },
  wallmonitor(t) { return wallMonitor(t, 0.96, 0.54); },
  wallmonitorL(t) { return wallMonitor(t, 1.68, 0.945); },
  nameplate(t, props = {}) {
    const m = M(t), g = group(box(0.24, 0.014, 0.07, m, 0, 0.007, 0));
    const plate = new THREE.Group(); plate.position.set(0, 0.014, 0.01); plate.rotation.x = -0.45;
    plate.add(box(0.23, 0.075, 0.008, m, 0, 0.0375, 0));
    plate.add(box(0.215, 0.06, 0.002, M(0xfcfcfa), 0, 0.0375, 0.005));
    // 手ツールの「文字を入れる」で書いた文字（プレートに収まる大きさに自動で合わせる）
    if (props.plateText) {
      const tx = new THREE.Mesh(new THREE.PlaneGeometry(0.205, 0.054), new THREE.MeshLambertMaterial({ map: fitTextTexture(props.plateText, 0.205 / 0.054), transparent: true }));
      tx.position.set(0, 0.0375, 0.00605); plate.add(tx);
    }
    g.add(plate);
    const c = Math.cos(-0.45), s = Math.sin(-0.45);
    const ly = 0.0375, lz = 0.0061;
    return { group: g, surfaces: [{ ...face('front', 0.215, 0.06, 0, 0.014 + ly * c - lz * s, 0.01 + ly * s + lz * c, { label: 'プレート', hires: true }), rot: [-0.45, 0, 0] }] };
  },
  crystal(t) {
    const g = group(cyl(0.05, 0.065, 0.035, M(t), 0, 0.0175, 0, 32));
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 10, 32), M(t)));
    g.children[1].rotation.x = Math.PI / 2; g.children[1].position.y = 0.038;
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.075, 40, 28), glassMaterial());
    glass.position.y = 0.11; glass.renderOrder = 2; g.add(glass);
    const core = sphere(0.03, M(0xffffff, { emissive: 0xb8a6e6, emissiveIntensity: 0.45, transparent: true, opacity: 0.55 }), 0, 0.11, 0, 20);
    core.userData.crystalCore = true;
    g.add(core);
    return { group: g, surfaces: [], animate(time) { core.scale.setScalar(1 + Math.sin(time * 1.3) * 0.12); } };
  },
  // USB の穴（開発者オプション）：アドオンを差し込むと USB が刺さった見た目になる
  usbport(t, props = {}) {
    const g = group(box(0.07, 0.045, 0.008, M(t), 0, 0.0225, 0.004));
    g.add(box(0.03, 0.012, 0.002, M(0x1e1e20), 0, 0.0225, 0.0085));        // 穴
    g.add(box(0.022, 0.005, 0.0012, M(0x9a9a9e), 0, 0.0245, 0.0094));     // 中の端子
    if (props.addon) {
      const col = Number.isFinite(props.addonColor) ? props.addonColor : 0x4d8dff;
      g.add(box(0.028, 0.01, 0.012, M(0xc9c9cc), 0, 0.0225, 0.014));       // 金属の部分
      g.add(box(0.034, 0.016, 0.05, M(col), 0, 0.0225, 0.045));            // 本体
      g.add(box(0.008, 0.004, 0.002, glow(0x7dff9a, 1.2), 0, 0.0225, 0.0705)); // 光るランプ
    }
    return { group: g, surfaces: [] };
  },
  key(t) {
    const brass = M(0xc8a659), g = group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 10, 28), brass);
    ring.rotation.x = Math.PI / 2; ring.position.set(-0.05, 0.006, 0); g.add(ring);
    g.add(box(0.08, 0.008, 0.01, brass, 0.008, 0.005, 0));
    g.add(box(0.01, 0.008, 0.022, brass, 0.04, 0.005, 0.012), box(0.008, 0.008, 0.016, brass, 0.025, 0.005, 0.009));
    return { group: g, surfaces: [] };
  },
  calendar(t, props) {
    const g = group(box(0.42, 0.6, 0.004, M(0xffffff), 0, 0, 0.002));
    g.add(box(0.42, 0.035, 0.012, M(t), 0, 0.283, 0.006));
    for (const sx of [-1, 1]) g.add(cyl(0.006, 0.006, 0.03, M(ACCENT), sx * 0.12, 0.3, 0.008, 8));
    const tex = calendarTexture(props.month || currentMonth());
    const page = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.54), new THREE.MeshLambertMaterial({ map: tex }));
    page.position.set(0, -0.02, 0.0042); g.add(page);
    return { group: g, surfaces: [face('page', 0.4, 0.54, 0, -0.02, 0.0045, { label: 'カレンダー', hires: true })] };
  },
  chalkboard(t) {
    const m = M(t), g = group(box(1.6, 0.95, 0.03, m, 0, 0, 0.015));
    g.add(box(1.52, 0.87, 0.01, M(0x2f463c), 0, 0, 0.032));
    g.add(box(0.8, 0.025, 0.06, m, 0, -0.47, 0.05));
    g.add(box(0.06, 0.012, 0.012, M(0xfafafa), -0.2, -0.452, 0.05), box(0.06, 0.012, 0.012, M(0xf2c9c4), -0.1, -0.452, 0.05));
    return { group: g, surfaces: [face('front', 1.52, 0.87, 0, 0, 0.0371, { label: '黒板' })] };
  },
};

// 中が空洞の箱（側板・天板・底板・背板）
function carcass(m, W, H, D, y0 = 0) {
  const g = new THREE.Group(), t = 0.02;
  g.add(box(t, H, D, m, -W / 2 + t / 2, y0 + H / 2, 0), box(t, H, D, m, W / 2 - t / 2, y0 + H / 2, 0));
  g.add(box(W, t, D, m, 0, y0 + H - t / 2, 0));
  g.add(box(W - 2 * t, t, D - 0.01, m, 0, y0 + t / 2, 0.005));
  g.add(box(W - 2 * t, H - 2 * t, 0.01, m, 0, y0 + H / 2, -D / 2 + 0.005));
  return g;
}

// 引き出し（y は前板の下端、zFront は前板の手前の面）
function makeDrawer(m, name, fw, fh, bw, bd, x, y, zFront, label) {
  const g = new THREE.Group(); g.position.set(x, y, zFront);
  g.add(box(fw, fh, 0.018, m, 0, fh / 2, -0.009));
  const ih = fh * 0.72, zc = -0.018 - bd / 2;
  g.add(box(bw, 0.01, bd, m, 0, 0.015, zc));
  g.add(box(0.008, ih, bd, m, -bw / 2 + 0.004, 0.01 + ih / 2, zc), box(0.008, ih, bd, m, bw / 2 - 0.004, 0.01 + ih / 2, zc));
  g.add(box(bw, ih, 0.008, m, 0, 0.01 + ih / 2, -0.018 - bd + 0.004));
  g.add(box(Math.min(0.16, fw * 0.35), 0.014, 0.02, M(ACCENT), 0, fh / 2, 0.01));
  const part = { name, obj: g, apply(k) { g.position.z = zFront + k * bd * 0.78; } };
  const surf = { ...top(name + '_in', bw - 0.03, bd - 0.03, 0.0201, 0, zc, { label }), parent: name };
  return { part, surf };
}

// 扉（side: -1 = 左に蝶番, 1 = 右に蝶番）
function makeDoor(m, name, w, h, hingeX, y, zFront, side) {
  const p = new THREE.Group(); p.position.set(hingeX, y, zFront);
  p.add(box(w, h, 0.018, m, -side * w / 2, h / 2, -0.009));
  p.add(box(0.014, Math.min(0.14, h * 0.3), 0.02, M(ACCENT), -side * (w - 0.045), h / 2, 0.01));
  return { name, obj: p, apply(k) { p.rotation.y = side * k * 1.75; } };
}

let glassMat = null;
function glassMaterial() {
  if (!glassMat) glassMat = new THREE.MeshPhongMaterial({ color: 0xe6ecf8, specular: 0xffffff, shininess: 120, transparent: true, opacity: 0.32, depthWrite: false });
  return glassMat;
}

// カレンダーの月のページ（'YYYY-MM'）
const calTexCache = new Map();
function calendarTexture(month) {
  if (calTexCache.has(month)) return calTexCache.get(month);
  const [Y, Mo] = month.split('-').map(Number);
  const c = document.createElement('canvas'); c.width = 800; c.height = 1080;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 800, 1080);
  const font = '"Zen Kaku Gothic New", "Hiragino Sans", sans-serif';
  x.fillStyle = '#2b2b2e'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `500 44px ${font}`; x.fillText(`${Y}年`, 400, 70);
  x.font = `500 110px ${font}`; x.fillText(`${Mo}月`, 400, 170);
  const days = ['日', '月', '火', '水', '木', '金', '土'];
  const cw = 108, gx = 400 - cw * 3.5, gy = 300, rh = 125;
  x.font = `500 30px ${font}`;
  days.forEach((d, i) => { x.fillStyle = i === 0 ? '#c9453d' : i === 6 ? '#3a6fc4' : '#888'; x.fillText(d, gx + cw * (i + 0.5), gy - 30); });
  const first = new Date(Y, Mo - 1, 1).getDay(), n = new Date(Y, Mo, 0).getDate();
  const now = new Date();
  x.strokeStyle = '#e4e4e6'; x.lineWidth = 2;
  for (let r = 0; r <= 6; r++) { x.beginPath(); x.moveTo(gx, gy + r * rh); x.lineTo(gx + cw * 7, gy + r * rh); x.stroke(); }
  x.font = `500 36px ${font}`; x.textAlign = 'left'; x.textBaseline = 'top';
  for (let d = 1; d <= n; d++) {
    const i = first + d - 1, col = i % 7, row = Math.floor(i / 7);
    const px = gx + col * cw + 10, py = gy + row * rh + 10;
    if (now.getFullYear() === Y && now.getMonth() + 1 === Mo && now.getDate() === d) {
      x.fillStyle = '#f1f1f3'; x.fillRect(gx + col * cw + 2, gy + row * rh + 2, cw - 4, rh - 4);
    }
    x.fillStyle = col === 0 ? '#c9453d' : col === 6 ? '#3a6fc4' : '#2b2b2e';
    x.fillText(String(d), px, py);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  calTexCache.set(month, tex);
  return tex;
}

export function currentMonth(offset = 0, from = null) {
  const d = from ? new Date(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 + offset, 1) : new Date();
  if (!from && offset) d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// 水の入ったガラスのコップ
// 水飲み鳥のコップ。飲み物の表面はどれも同じ高さ（LIQ）にして、くちばしがきちんと入るようにする
const LIQ = 0.096;
function lathe2(pts, mat, seg = 40) { const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg), mat); return m; }
function birdCup(kind = 'glass', drink = 'water') {
  const [dc, da] = DRINKS[drink] || DRINKS.water;
  const liq = M(dc, { transparent: da < 1, opacity: da, depthWrite: da >= 0.95 });
  const g = new THREE.Group();
  const glassy = m => { m.renderOrder = 2; return m; };
  const ceramic = c => M(c, { side: THREE.DoubleSide });
  const liquidCyl = (r0, r1, y0 = 0.006) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, LIQ - y0, 32), liq); m.position.y = (LIQ + y0) / 2; m.renderOrder = 1; return m; };
  if (kind === 'mug') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.035, 0.105, 36, 1, true), ceramic(0xf3f1ec)), cyl(0.035, 0.035, 0.006, M(0xf3f1ec), 0, 0.003, 0, 32));
    g.children[0].position.y = 0.0525;
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0055, 10, 24, Math.PI), M(0xf3f1ec)); h.rotation.z = -Math.PI / 2; h.position.set(0.036, 0.056, 0); g.add(h);
    g.add(liquidCyl(0.034, 0.0355));
  } else if (kind === 'yunomi') {
    g.add(lathe2([[0.026, 0], [0.03, 0.004], [0.031, 0.006], [0.0335, 0.06], [0.0345, 0.104], [0.0325, 0.104]], ceramic(0x6f8f6a)));
    g.add(cyl(0.03, 0.03, 0.006, M(0x6f8f6a), 0, 0.003, 0, 28));
    g.add(liquidCyl(0.029, 0.032));
  } else if (kind === 'beaker') {
    g.add(glassy(new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.112, 32, 1, true), glassMaterial()))); g.children[0].position.y = 0.056;
    g.add(glassy(cyl(0.034, 0.034, 0.004, glassMaterial(), 0, 0.002, 0, 32)));
    for (const y of [0.03, 0.05, 0.07]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.0342, 0.0006, 4, 16, 0.9), M(0x4a6a8a)); r.rotation.x = Math.PI / 2; r.rotation.z = Math.PI / 2 - 0.45; r.position.y = y; g.add(r); }
    g.add(liquidCyl(0.032, 0.032, 0.004));
  } else if (kind === 'jar') {
    g.add(glassy(lathe2([[0, 0], [0.034, 0], [0.036, 0.01], [0.036, 0.074], [0.024, 0.088], [0.021, 0.106], [0.024, 0.112]], glassMaterial())));
    const body = lathe2([[0, 0.006], [0.033, 0.006], [0.0335, 0.012], [0.0335, 0.074], [0.022, 0.087], [0.0195, LIQ], [0, LIQ]], liq); body.renderOrder = 1; g.add(body);
  } else if (kind === 'wine') {
    g.add(glassy(cyl(0.03, 0.03, 0.003, glassMaterial(), 0, 0.0015, 0, 32)));
    g.add(glassy(cyl(0.004, 0.005, 0.043, glassMaterial(), 0, 0.024, 0, 12)));
    g.add(glassy(lathe2([[0.004, 0.045], [0.02, 0.05], [0.034, 0.064], [0.038, 0.084], [0.036, 0.104], [0.033, 0.116]], glassMaterial())));
    const bowl = lathe2([[0, 0.047], [0.019, 0.052], [0.0315, 0.065], [0.0355, 0.084], [0.0345, LIQ], [0, LIQ]], liq); bowl.renderOrder = 1; g.add(bowl);
  } else {
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.11, 32, 1, true), glassMaterial());
    outer.position.y = 0.055; outer.renderOrder = 2; g.add(outer);
    const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 32), glassMaterial()); bottom.position.y = 0.004; bottom.renderOrder = 2; g.add(bottom);
    g.add(liquidCyl(0.0295, 0.0345, 0.008));
  }
  // ソーダの泡
  if (drink === 'soda') for (let i = 0; i < 9; i++) { const b = sphere(0.0012 + Math.random() * 0.0012, M(0xffffff, { transparent: true, opacity: 0.8 }), (Math.random() - 0.5) * 0.04, 0.015 + Math.random() * 0.075, (Math.random() - 0.5) * 0.04, 6); b.renderOrder = 1; g.add(b); }
  return g;
}

// ---------- 写真（額縁・フォトスタンド） ----------
// fit：cover（フレームいっぱいに・はみ出しは切る）／contain（写真全体を中央に）／frame（フレームを写真の比率に合わせる）
const photoTexCache = new Map();
function photoTexture(src) {
  if (photoTexCache.has(src)) return photoTexCache.get(src);
  const tex = new THREE.Texture(); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const img = new Image(); img.onload = () => { tex.image = img; tex.needsUpdate = true; }; img.src = src;
  if (photoTexCache.size > 40) photoTexCache.clear();
  photoTexCache.set(src, tex);
  return tex;
}
function photoPlane(ph, w, h, x, y, z) {
  const a = ph.aspect || 1, inner = w / h;
  let pw = w, phh = h;
  const tex = photoTexture(ph.src).clone(); tex.needsUpdate = !!tex.image;
  if (ph.fit === 'contain') { if (a > inner) phh = w / a; else pw = h * a; }
  else if (ph.fit !== 'frame') {
    // はみ出す分を切る
    if (a > inner) { const k = inner / a; tex.repeat.set(k, 1); tex.offset.set((1 - k) / 2, 0); }
    else { const k = a / inner; tex.repeat.set(1, k); tex.offset.set(0, (1 - k) / 2); }
  }
  // 画像の読み込みが終わったら、写したテクスチャも更新する
  const src = photoTexture(ph.src);
  if (!src.image) { const iv = setInterval(() => { if (src.image) { tex.image = src.image; tex.needsUpdate = true; clearInterval(iv); } }, 100); setTimeout(() => clearInterval(iv), 15000); }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, phh), new THREE.MeshLambertMaterial({ map: tex }));
  m.position.set(x, y, z);
  return m;
}

// ---------- 文字をプレートにぴったり収める ----------
const fitTexCache = new Map();
function fitTextTexture(text, aspect) {
  const key = aspect.toFixed(3) + '|' + text;
  if (fitTexCache.has(key)) return fitTexCache.get(key);
  const W = 1024, H = Math.round(W / aspect), c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const fam = '"Shippori Mincho", "Hiragino Mincho ProN", "Yu Mincho", serif';
  const lines = String(text).split('\n').slice(0, 4);
  // 幅と高さの両方に収まる、いちばん大きな文字
  x.font = `600 100px ${fam}`;
  const wMax = Math.max(1, ...lines.map(l => x.measureText(l).width));
  const fs = Math.max(10, Math.min(W * 0.92 * 100 / wMax, H * 0.86 / (lines.length * 1.18)));
  x.font = `600 ${fs}px ${fam}`; x.fillStyle = '#2b2620'; x.textAlign = 'center'; x.textBaseline = 'middle';
  lines.forEach((l, i) => x.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * fs * 1.18));
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  if (fitTexCache.size > 60) fitTexCache.clear();
  fitTexCache.set(key, tex);
  return tex;
}

// ---------- ラグの柄 ----------
// 丸いラグの柄（丸いラグだけの柄）
export const ROUND_RUG_PATTERNS = { plain: '無地', mandala: 'マンダラ', rings: '同心円', braid: '編み込み', sun: '太陽', petal: '花びら', rainbow: '虹', compass: 'コンパス' };
export const RUG_PATTERNS = { plain: '無地', persian: 'ペルシャ', kilim: 'キリム', stripe: 'ストライプ', check: 'チェック', border: '縁取り', nordic: '北欧', dots: '水玉' };
// 見た目の種類を選べる家具（置く前に家具のパネルで、置いたあとは手ツールで選ぶ）。最初の項目が初期値
export const VARIANTS = {
  rug: { key: 'pattern', label: '柄', opts: RUG_PATTERNS },
  rugRound: { key: 'pattern', label: '柄', opts: ROUND_RUG_PATTERNS },
  plant: { key: 'kind', label: '種類', opts: PLANT_KINDS },
  miniplant: { key: 'kind', label: '種類', opts: MINI_KINDS },
};
const rugCache = new Map();
function rugTexture(kind, base) {
  const key = kind + base;
  if (rugCache.has(key)) return rugCache.get(key);
  const W = 1024, H = 714, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const col = new THREE.Color(base);
  const hsl = {}; col.getHSL(hsl);
  const tint = (dl, ds = 0, dh = 0) => '#' + new THREE.Color().setHSL((hsl.h + dh + 1) % 1, Math.min(1, Math.max(0, hsl.s + ds)), Math.min(0.95, Math.max(0.05, hsl.l + dl))).getHexString();
  const bg = '#' + col.getHexString(), dark = tint(-0.25, 0.1), light = tint(0.22), acc = tint(-0.05, 0.25, 0.5);
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const rect = (a, b, w, h, c2) => { x.fillStyle = c2; x.fillRect(a, b, w, h); };
  if (kind === 'persian') {
    const red = '#8e2a2e', navy = '#23324f', cream = '#efe2c4', gold = '#c9a050';
    rect(0, 0, W, H, red); rect(34, 34, W - 68, H - 68, navy); rect(60, 60, W - 120, H - 120, cream); rect(78, 78, W - 156, H - 156, red);
    // 縁の小さな模様
    x.fillStyle = gold; for (let i = 0; i < 40; i++) { const px = 50 + i * (W - 100) / 39; x.beginPath(); x.arc(px, 47, 6, 0, 7); x.arc(px, H - 47, 6, 0, 7); x.fill(); }
    for (let i = 0; i < 26; i++) { const py = 50 + i * (H - 100) / 25; x.beginPath(); x.arc(47, py, 6, 0, 7); x.arc(W - 47, py, 6, 0, 7); x.fill(); }
    // 中央のメダリオン
    const cx = W / 2, cy = H / 2;
    for (const [r, c2] of [[200, navy], [170, cream], [140, gold], [100, red], [60, cream], [26, navy]]) { x.fillStyle = c2; x.beginPath(); for (let k = 0; k <= 16; k++) { const ang = k / 16 * Math.PI * 2, rr2 = r * (k % 2 ? 0.82 : 1); x.lineTo(cx + Math.cos(ang) * rr2 * 1.25, cy + Math.sin(ang) * rr2 * 0.85); } x.fill(); }
    // 四隅の飾り
    for (const [qx, qy] of [[110, 110], [W - 110, 110], [110, H - 110], [W - 110, H - 110]]) { x.fillStyle = navy; x.beginPath(); x.arc(qx, qy, 40, 0, 7); x.fill(); x.fillStyle = gold; x.beginPath(); x.arc(qx, qy, 18, 0, 7); x.fill(); }
  } else if (kind === 'kilim') {
    const cs = [dark, light, acc, bg];
    for (let r = 0; r < 9; r++) {
      const y0 = r * H / 9, hh = H / 9;
      x.fillStyle = cs[r % cs.length]; x.beginPath(); x.moveTo(0, y0 + hh);
      for (let k = 0; k <= 16; k++) x.lineTo(k * W / 16, y0 + (k % 2 ? 0 : hh * 0.55));
      x.lineTo(W, y0 + hh); x.fill();
    }
  } else if (kind === 'stripe') {
    for (let i = 0; i < 14; i++) rect(i * W / 14, 0, W / 28, H, i % 3 === 0 ? dark : light);
  } else if (kind === 'check') {
    x.globalAlpha = 0.55;
    for (let i = 0; i < 12; i++) { rect(i * W / 12, 0, W / 24, H, dark); rect(0, i * H / 8.4, W, H / 16.8, dark); }
    x.globalAlpha = 1;
  } else if (kind === 'border') {
    x.lineWidth = 26; x.strokeStyle = dark; x.strokeRect(40, 40, W - 80, H - 80);
    x.lineWidth = 8; x.strokeStyle = light; x.strokeRect(90, 90, W - 180, H - 180);
  } else if (kind === 'nordic') {
    for (let r = 0; r < 6; r++) for (let k = 0; k < 9; k++) {
      const cx = (k + 0.5) * W / 9, cy = (r + 0.5) * H / 6, s2 = 34;
      x.fillStyle = (r + k) % 2 ? dark : light;
      x.beginPath(); x.moveTo(cx, cy - s2); x.lineTo(cx + s2, cy); x.lineTo(cx, cy + s2); x.lineTo(cx - s2, cy); x.fill();
    }
    rect(0, 0, W, 22, dark); rect(0, H - 22, W, 22, dark);
  } else if (kind === 'dots') {
    x.fillStyle = light;
    for (let r = 0; r < 9; r++) for (let k = 0; k < 13; k++) { x.beginPath(); x.arc((k + (r % 2) * 0.5) * W / 12.5 + 30, r * H / 8.6 + 30, 18, 0, 7); x.fill(); }
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  rugCache.set(key, tex);
  return tex;
}

// 丸いラグの柄（正方形のキャンバスの中の円に描く）
function roundRugTexture(kind, base) {
  const key = 'round' + kind + base;
  if (rugCache.has(key)) return rugCache.get(key);
  const S = 1024, R = S / 2, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), col = new THREE.Color(base), hsl = {}; col.getHSL(hsl);
  const tint = (dl, ds = 0, dh = 0) => '#' + new THREE.Color().setHSL((hsl.h + dh + 1) % 1, Math.min(1, Math.max(0, hsl.s + ds)), Math.min(0.95, Math.max(0.05, hsl.l + dl))).getHexString();
  const bg = '#' + col.getHexString(), dark = tint(-0.25, 0.1), light = tint(0.22), acc = tint(-0.05, 0.25, 0.5);
  const circ = (r, fill) => { x.fillStyle = fill; x.beginPath(); x.arc(R, R, r, 0, Math.PI * 2); x.fill(); };
  x.fillStyle = bg; x.fillRect(0, 0, S, S);
  if (kind === 'mandala') {
    // 決まった配色のマンダラ
    const ink = '#2b3a67', rose = '#c4566b', gold = '#d6a743', cream = '#f3e9d2', teal = '#3f8f8a';
    circ(R, ink); circ(R - 22, cream);
    for (const [n, r0, r1, c2] of [[24, 470, 380, rose], [16, 380, 300, teal], [12, 300, 210, gold], [8, 210, 120, ink]]) {
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2, w = Math.PI / n * 0.9;
        x.fillStyle = c2; x.beginPath(); x.moveTo(R + Math.cos(a - w) * r1, R + Math.sin(a - w) * r1);
        x.quadraticCurveTo(R + Math.cos(a) * (r0 + 30), R + Math.sin(a) * (r0 + 30), R + Math.cos(a + w) * r1, R + Math.sin(a + w) * r1); x.fill();
      }
    }
    circ(110, rose); circ(70, gold); circ(30, ink);
  } else if (kind === 'rings') {
    for (let i = 0; i < 9; i++) circ(R - i * 56, [dark, bg, light, bg][i % 4]);
  } else if (kind === 'braid') {
    // 編み込みラグ：細い輪が何重にも並び、色が少しずつ変わる
    const cs = [dark, bg, light, acc, bg, dark, light];
    for (let r = R; r > 8; r -= 18) {
      x.strokeStyle = cs[Math.floor(r / 18) % cs.length]; x.lineWidth = 15;
      x.setLineDash([22, 6]); x.lineDashOffset = r; x.beginPath(); x.arc(R, R, r - 9, 0, Math.PI * 2); x.stroke();
    }
    x.setLineDash([]);
  } else if (kind === 'sun') {
    const sun = '#e7a93b', deep = '#c9692e', sky = '#f6e7c1';
    circ(R, sky);
    for (let k = 0; k < 18; k++) { const a = k / 18 * Math.PI * 2; x.fillStyle = k % 2 ? sun : deep; x.beginPath(); x.moveTo(R + Math.cos(a - 0.09) * 230, R + Math.sin(a - 0.09) * 230); x.lineTo(R + Math.cos(a) * 470, R + Math.sin(a) * 470); x.lineTo(R + Math.cos(a + 0.09) * 230, R + Math.sin(a + 0.09) * 230); x.fill(); }
    circ(220, deep); circ(190, sun);
  } else if (kind === 'petal') {
    circ(R, light);
    for (const [n, len, wid, c2] of [[12, 440, 120, dark], [12, 320, 90, acc], [8, 200, 70, bg]]) {
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2 + (n === 8 ? 0.2 : 0);
        x.save(); x.translate(R, R); x.rotate(a); x.fillStyle = c2; x.beginPath(); x.ellipse(len / 2, 0, len / 2, wid / 2, 0, 0, Math.PI * 2); x.fill(); x.restore();
      }
    }
    circ(80, '#f2c94c');
  } else if (kind === 'rainbow') {
    ['#d9534f', '#ee8f3c', '#f2c94c', '#6bb36b', '#4c8fd6', '#7a5cc4', '#f6f2ea'].forEach((c2, i) => circ(R - i * 66, c2));
  } else if (kind === 'compass') {
    circ(R, dark); circ(R - 26, light);
    x.strokeStyle = dark; x.lineWidth = 6; x.beginPath(); x.arc(R, R, 330, 0, Math.PI * 2); x.stroke();
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2 - Math.PI / 2, len = k % 2 ? 260 : 440, w = k % 2 ? 40 : 70;
      for (const side of [-1, 1]) {
        x.fillStyle = side > 0 ? dark : acc; x.beginPath(); x.moveTo(R, R);
        x.lineTo(R + Math.cos(a) * len, R + Math.sin(a) * len); x.lineTo(R + Math.cos(a + side * Math.PI / 2) * w, R + Math.sin(a + side * Math.PI / 2) * w); x.fill();
      }
    }
    circ(34, light);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  rugCache.set(key, tex);
  return tex;
}

// ネームプレートの文字
const nameTexCache = new Map();
function nameTexture(name) {
  if (nameTexCache.has(name)) return nameTexCache.get(name);
  const c = document.createElement('canvas'); c.width = 512; c.height = 120;
  const x = c.getContext('2d');
  x.fillStyle = '#f6efd8'; x.fillRect(0, 0, 512, 120);
  x.strokeStyle = 'rgba(120,90,30,0.4)'; x.lineWidth = 6; x.strokeRect(6, 6, 500, 108);
  x.fillStyle = '#3a2f1c'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = 74; x.font = `600 ${fs}px "Shippori Mincho", "Hiragino Mincho ProN", serif`;
  while (fs > 30 && x.measureText(name).width > 470) { fs -= 4; x.font = `600 ${fs}px "Shippori Mincho", "Hiragino Mincho ProN", serif`; }
  x.fillText(name, 256, 63);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  if (nameTexCache.size > 60) nameTexCache.clear();
  nameTexCache.set(name, tex);
  return tex;
}

function waterGlass() {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.11, 32, 1, true), glassMaterial());
  outer.position.y = 0.055; outer.renderOrder = 2; g.add(outer);
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 32), glassMaterial()); bottom.position.y = 0.004; bottom.renderOrder = 2; g.add(bottom);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0295, 0.072, 32), M(0x9fcfee, { transparent: true, opacity: 0.45, depthWrite: false }));
  water.position.y = 0.044; water.renderOrder = 1; g.add(water);
  return g;
}

// モニターの画面（宮殿の情報を映す。表示は monitors.js が描く）
function screenMesh(w, h, x, y, z) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0x15171a }));
  m.position.set(x, y, z); m.name = 'screen-display';
  return m;
}

function wallMonitor(t, W, H) {
  const m = M(t), g = group();
  const bez = 0.018, d = 0.035;
  g.add(box(W * 0.3, H * 0.4, 0.02, M(DARK), 0, 0, 0.01)); // 壁の金具
  g.add(box(W + bez * 2, H + bez * 2, d, m, 0, 0, 0.02 + d / 2));
  g.add(screenMesh(W, H, 0, 0, 0.02 + d + 0.0006));
  g.add(box(0.05, 0.008, 0.006, M(0x9fd59a, { emissive: 0x6fcf6a, emissiveIntensity: 0.6 }), W / 2 - 0.04, -H / 2 - bez / 2, 0.02 + d + 0.001)); // 電源ランプ
  return { group: g, surfaces: [face('screen', W, H, 0, 0, 0.02 + d + 0.0012, { label: '画面', hires: true })] };
}

function frame(t, W, H, props = {}) {
  const m = M(t), g = group();
  const b = 0.045, d = 0.035;
  // 「フレームを写真に合わせる」：長い辺はそのままで、内側の縦横比を写真に合わせる
  const ph = props.photo;
  if (ph && ph.fit === 'frame' && ph.aspect) {
    const L = Math.max(W, H) - 2 * b;
    let wi = L, hi = L;
    if (ph.aspect >= 1) hi = L / ph.aspect; else wi = L * ph.aspect;
    W = wi + 2 * b; H = hi + 2 * b;
  }
  g.add(box(W, b, d, m, 0, H / 2 - b / 2, d / 2), box(W, b, d, m, 0, -H / 2 + b / 2, d / 2));
  g.add(box(b, H - 2 * b, d, m, -W / 2 + b / 2, 0, d / 2), box(b, H - 2 * b, d, m, W / 2 - b / 2, 0, d / 2));
  g.add(box(W - 2 * b + 0.002, H - 2 * b + 0.002, 0.012, M(0xfdfdfb), 0, 0, 0.006));
  if (ph) g.add(photoPlane(ph, W - 2 * b, H - 2 * b, 0, 0, 0.0124));
  return { group: g, surfaces: [face('front', W - 2 * b, H - 2 * b, 0, 0, 0.0121, { label: '額の中' })] };
}

function mulberry(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ---------- オブジェクト ----------
// 寸法（m）：w 幅（x）・h 高さ（y）・d 奥行（z）。use にない寸法は変えられない
export const PRIM_DIMS = {
  plank: { w: 0.6, h: 0.03, d: 0.4, use: 'whd' },
  rod: { w: 0.04, h: 1.0, use: 'wh' },
  cube: { w: 0.4, h: 0.4, d: 0.4, use: 'whd' },
  ball: { w: 0.3, h: 0.3, d: 0.3, use: 'whd' },
  cylinder: { w: 0.4, h: 0.4, use: 'wh' },
  cone: { w: 0.3, h: 0.4, use: 'wh' },
  pyramid: { w: 0.4, h: 0.35, d: 0.4, use: 'whd' },
  prism: { w: 0.4, h: 0.35, d: 0.4, use: 'whd' },
  ring: { w: 0.4, h: 0.05, use: 'wh' },
  arch: { w: 0.6, h: 0.5, d: 0.1, use: 'whd' },
};
export function primDims(type, props = {}) {
  const def = PRIM_DIMS[type], d = { ...def, ...((props && props.dims) || {}) };
  if (!def.use.includes('d')) d.d = d.w;
  return d;
}
function prim(type, t, props) {
  const m = M(t), g = group(), { w, h, d } = primDims(type, props);
  const surfaces = [];
  const topS = (sw, sd, y) => surfaces.push(top('top', Math.max(0.02, sw), Math.max(0.02, sd), y + 0.0001, 0, 0, { label: '上の面' }));
  if (type === 'plank' || type === 'cube') { g.add(box(w, h, d, m, 0, h / 2, 0)); topS(w - 0.004, d - 0.004, h); }
  else if (type === 'rod') g.add(cyl(w / 2, w / 2, h, m, 0, h / 2, 0, 20));
  else if (type === 'cylinder') { g.add(cyl(w / 2, w / 2, h, m, 0, h / 2, 0, 40)); topS(w * 0.7, w * 0.7, h); }
  else if (type === 'cone') g.add(cyl(0.0005, w / 2, h, m, 0, h / 2, 0, 40));
  else if (type === 'ball') { const b = sphere(0.5, m, 0, 0.5, 0, 32); b.scale.set(w, h, d); b.position.y = h / 2; g.add(b); }
  else if (type === 'pyramid') { const py = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4), m); py.rotation.y = Math.PI / 4; py.scale.set(w, h, d); py.position.y = h / 2; g.add(py); }
  else if (type === 'prism') {
    const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, h); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }); geo.translate(0, 0, -d / 2);
    g.add(new THREE.Mesh(geo, m));
  } else if (type === 'ring') {
    const tor = new THREE.Mesh(new THREE.TorusGeometry((w - h) / 2, h / 2, 16, 48), m); tor.rotation.x = Math.PI / 2; tor.position.y = h / 2; g.add(tor);
  } else if (type === 'arch') {
    const th = Math.min(w, h) * 0.2;
    const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(-w / 2, h - w / 2); sh.absarc(0, h - w / 2, w / 2, Math.PI, 0, true); sh.lineTo(w / 2, 0); sh.lineTo(w / 2 - th, 0); sh.lineTo(w / 2 - th, h - w / 2);
    sh.absarc(0, h - w / 2, w / 2 - th, 0, Math.PI, false); sh.lineTo(-w / 2 + th, 0); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false, curveSegments: 24 }); geo.translate(0, 0, -d / 2);
    g.add(new THREE.Mesh(geo, m));
  }
  return { group: g, surfaces };
}

// ---------- ノート ----------
// 閉じていれば表紙に見出し、開いていれば見開きのページを表示する
function noteModel(kindKey, t, props = {}) {
  if (kindKey === 'notebook' && props.legacy) return BUILDERS.notebookLegacy(t);
  const k = NOTE_KINDS[kindKey], { W, H, T } = k, m = M(t), paper = M(0xfbf9f2), g = group();
  const page = Number.isInteger(props.page) ? props.page : -1;
  const text = props.text || '';
  const planeMat = tex => new THREE.MeshLambertMaterial({ map: tex });
  if (page < 0) {
    g.add(box(W, 0.002, H, m, 0, 0.001, 0));
    g.add(box(W - 0.006, T - 0.004, H - 0.008, paper, 0.002, T / 2, 0));
    g.add(box(W, 0.002, H, m, 0, T - 0.001, 0));
    g.add(box(0.004, T, H, m, -W / 2 + 0.002, T / 2, 0));
    const cover = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.002, H - 0.002), planeMat(coverTexture(props.title || '', t, kindKey)));
    cover.rotation.x = -Math.PI / 2; cover.position.set(0, T + 0.0003, 0); g.add(cover);
    if (k.ribbon) g.add(box(0.006, 0.001, 0.035, M(0xb0413e), W * 0.18, T * 0.5, H / 2 + 0.016));
    if (k.band) g.add(box(0.006, T + 0.002, H + 0.002, M(0x2a2a2a), W * 0.36, T / 2, 0));
  } else {
    // 見開き：左が page、右が page+1
    const t2 = T / 2;
    for (const sx of [-1, 1]) {
      g.add(box(W, 0.002, H, m, sx * W / 2, 0.001, 0));
      g.add(box(W - 0.006, t2, H - 0.008, paper, sx * (W / 2 - 0.001), 0.002 + t2 / 2, 0));
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.01, H - 0.012), planeMat(pageTexture(text, page + (sx > 0 ? 1 : 0), kindKey)));
      pl.rotation.x = -Math.PI / 2; pl.position.set(sx * (W / 2 - 0.001), 0.002 + t2 + 0.0003, 0); g.add(pl);
    }
    g.add(box(0.008, 0.004, H, m, 0, 0.002, 0));
    if (k.ribbon) g.add(box(0.004, 0.001, H + 0.03, M(0xb0413e), 0.002, 0.003 + t2, 0.015));
  }
  return { group: g, surfaces: [] };
}

// ノート棚：しまったノートを縦に並べる（背表紙に見出し）
function noteCase(type, t, props = {}) {
  const m = M(t), g = group(), notes = props.notes || [];
  const surfaces = [];
  let rows; // [{ x0, x1, y, z, per }]
  if (type === 'notecase') {
    const W = 0.8, H = 1.06, D = 0.3;
    g.add(box(0.03, H, D, m, -W / 2 + 0.015, H / 2, 0), box(0.03, H, D, m, W / 2 - 0.015, H / 2, 0));
    g.add(box(W, H, 0.012, m, 0, H / 2, -D / 2 + 0.006));
    const ys = [0.03, 0.37, 0.71];
    ys.forEach(y => g.add(box(W - 0.06, 0.03, D - 0.012, m, 0, y, 0.006)));
    g.add(box(W, 0.03, D, m, 0, H - 0.015, 0));
    surfaces.push(top('top', W - 0.02, D - 0.04, H + 0.0001, 0, 0, { label: '天板' }));
    // 上の段から並べる（目の高さに来るように）
    rows = ys.slice().reverse().map(y => ({ x0: -W / 2 + 0.04, x1: W / 2 - 0.04, y: y + 0.015, zBack: -D / 2 + 0.014, per: 10 }));
  } else if (type === 'notecaseW') {
    const W = 0.62, D = 0.22, Hi = 0.3;
    g.add(box(W, 0.02, D, m, 0, -Hi / 2 - 0.01, D / 2));
    g.add(box(W, 0.02, D, m, 0, Hi / 2 + 0.01, D / 2));
    g.add(box(0.02, Hi + 0.04, D, m, -W / 2 + 0.01, 0, D / 2), box(0.02, Hi + 0.04, D, m, W / 2 - 0.01, 0, D / 2));
    g.add(box(W, Hi + 0.04, 0.008, m, 0, 0, 0.004));
    surfaces.push(top('top', W - 0.02, D - 0.02, Hi / 2 + 0.0201, 0, D / 2, { label: '上' }));
    rows = [{ x0: -W / 2 + 0.03, x1: W / 2 - 0.03, y: -Hi / 2, zBack: 0.01, per: 12 }];
  } else {
    // ブックエンド
    const W = 0.3, D = 0.19;
    g.add(box(W, 0.01, D, m, 0, 0.005, 0));
    for (const sx of [-1, 1]) g.add(box(0.008, 0.17, D, m, sx * (W / 2 - 0.004), 0.085, 0));
    rows = [{ x0: -W / 2 + 0.01, x1: W / 2 - 0.01, y: 0.01, zBack: -D / 2 + 0.005, per: 6 }];
  }
  // 本を並べる
  let i = 0;
  for (const r of rows) {
    let x = r.x0;
    for (let k = 0; k < r.per && i < notes.length; k++, i++) {
      const n = notes[i], kind = NOTE_KINDS[n.type] || NOTE_KINDS.notebook;
      const color = (TONES[n.tone] || NOTE_TONES.navy).color;
      const th = Math.max(0.014, kind.T + 0.004);
      if (x + th > r.x1) break;
      const b = new THREE.Group();
      b.position.set(x + th / 2, r.y, r.zBack + kind.W / 2);
      b.add(box(th, kind.H, kind.W, M(color), 0, kind.H / 2, 0));
      b.add(box(th - 0.002, kind.H - 0.006, 0.002, M(0xf3efe4), 0, kind.H / 2, -kind.W / 2 - 0.0005));
      const sp = new THREE.Mesh(new THREE.PlaneGeometry(th * 0.96, kind.H * 0.97), new THREE.MeshLambertMaterial({ map: spineTexture((n.state && n.state.title) || '', color) }));
      sp.position.set(0, kind.H / 2, kind.W / 2 + 0.0006);
      b.add(sp);
      b.userData.partName = 'note:' + i;
      g.add(b);
      x += th + 0.002;
    }
  }
  return { group: g, surfaces };
}

// カタログ（mount: floor / wall / ceiling / small）
export const CATALOG = [
  { id: 'table', name: 'テーブル', mount: 'floor', tone: 'oak', collide: true, note: '描ける・飾れる' },
  { id: 'lowtable', name: 'ローテーブル', mount: 'floor', tone: 'white', collide: true, note: '描ける・飾れる' },
  { id: 'desk', name: 'デスク', mount: 'floor', tone: 'oak', collide: true, note: '引き出しが開く' },
  { id: 'chair', name: '椅子', mount: 'floor', tone: 'oak', collide: true, note: '上に置ける' },
  { id: 'stool', name: 'スツール', mount: 'floor', tone: 'white', collide: true, note: '上に置ける' },
  { id: 'sofa', name: 'ソファ', mount: 'floor', tone: 'gray', collide: true, note: '上に置ける' },
  { id: 'bed', name: 'ベッド', mount: 'floor', tone: 'oak', collide: true, note: '上に置ける' },
  { id: 'bookshelf', name: '本棚', mount: 'floor', tone: 'white', collide: true, note: '小物を置ける' },
  { id: 'mailbox', name: '郵便ポスト', mount: 'floor', tone: 'mbRed', tones: Object.keys(MAILBOX_TONES), collide: true, note: '未来の自分へ手紙を出せる' },
  { id: 'notecase', name: 'ノート棚', mount: 'floor', tone: 'oak', collide: true, note: `ノートを${CASE_CAPACITY.notecase}冊しまえる` },
  { id: 'cabinet', name: 'キャビネット', mount: 'floor', tone: 'white', collide: true, note: '扉が開く・中に入れられる' },
  { id: 'tansu', name: 'タンス', mount: 'floor', tone: 'oak', collide: true, note: '引き出しが開く' },
  { id: 'nightstand', name: 'ナイトテーブル', mount: 'floor', tone: 'white', collide: true, note: '引き出しが開く' },
  { id: 'wardrobe', name: 'クローゼット', mount: 'floor', tone: 'white', collide: true, note: '扉が開く・中に入れられる' },
  { id: 'storagebox', name: '収納ボックス', mount: 'floor', tone: 'oak', collide: true, note: 'ふたが開く' },
  { id: 'pedestal', name: '台座', mount: 'floor', tone: 'white', collide: true, note: '描ける・飾れる' },
  { id: 'standboard', name: 'スタンドボード', mount: 'floor', tone: 'white', collide: true, note: '両面に描ける' },
  { id: 'floorlamp', name: 'フロアランプ', mount: 'floor', tone: 'white', collide: true, note: 'タップで点灯・消灯' },
  { id: 'plant', name: '観葉植物', mount: 'floor', tone: 'white', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, note: '種類を選べる' },
  { id: 'rug', name: 'ラグ', mount: 'floor', tone: 'white', collide: false, note: '描ける・飾れる' },
  { id: 'rugRound', name: '丸いラグ', mount: 'floor', tone: 'white', collide: false, note: '描ける・飾れる・柄を選べる' },

  { id: 'frameS', name: '額縁（小）', mount: 'wall', tone: 'oak', note: '描ける・写真' },
  { id: 'frameP', name: '額縁（縦）', mount: 'wall', tone: 'black', note: '描ける・写真' },
  { id: 'frameL', name: '額縁（大）', mount: 'wall', tone: 'white', note: '描ける・写真' },
  { id: 'board', name: 'コルクボード', mount: 'wall', tone: 'oak', note: '描ける・写真' },
  { id: 'whiteboard', name: 'ホワイトボード', mount: 'wall', tone: 'gray', note: '描ける・写真' },
  { id: 'wallshelf', name: '壁棚', mount: 'wall', tone: 'oak', note: '小物を置ける' },
  { id: 'notecaseW', name: '壁のノート棚', mount: 'wall', tone: 'white', note: `ノートを${CASE_CAPACITY.notecaseW}冊しまえる` },
  { id: 'wallmonitor', name: '壁掛けモニター', mount: 'wall', tone: 'black', note: '宮殿の情報を表示' },
  { id: 'wallmonitorL', name: '大型モニター', mount: 'wall', tone: 'black', note: '宮殿の情報を表示' },
  { id: 'wallcabinet', name: '吊り戸棚', mount: 'wall', tone: 'white', note: '扉が開く・中に入れられる' },
  { id: 'calendar', name: 'カレンダー', mount: 'wall', tone: 'oak', note: '予定を書ける' },
  { id: 'chalkboard', name: '黒板', mount: 'wall', tone: 'oak', note: '描ける・写真' },
  { id: 'clock', name: '時計', mount: 'wall', tone: 'white' },
  { id: 'usbport', name: 'USB の穴', mount: 'wall', tone: 'white', hidden: true, dev: true, note: 'アドオンを差し込む（開発者オプション）' },
  { id: 'walllamp', name: '壁ランプ', mount: 'wall', tone: 'white', note: 'タップで点灯・消灯' },
  { id: 'window', name: '窓', mount: 'wall', tone: 'white', note: '描ける' },
  { id: 'hooks', name: 'フック', mount: 'wall', tone: 'oak' },

  { id: 'pendant', name: 'ペンダントライト', mount: 'ceiling', tone: 'white', note: 'タップで点灯・消灯' },
  { id: 'ceilinglight', name: 'シーリングライト', mount: 'ceiling', tone: 'white', note: 'タップで点灯・消灯' },
  { id: 'globe', name: 'グローブライト', mount: 'ceiling', tone: 'white', note: 'タップで点灯・消灯' },
  { id: 'fan', name: 'シーリングファン', mount: 'ceiling', tone: 'white' },
  { id: 'sign', name: '吊り看板', mount: 'ceiling', tone: 'oak', note: '両面に描ける' },

  // オブジェクト：組み合わせて家具を自作する（寸法・角度・高さを変えられる）
  { id: 'plank', name: '板', mount: 'small', tab: 'object', tone: 'oak', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true, note: '上に物を置ける' },
  { id: 'rod', name: '棒', mount: 'small', tab: 'object', tone: 'gray', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true },
  { id: 'cube', name: '箱', mount: 'small', tab: 'object', tone: 'white', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true, note: '上に物を置ける' },
  { id: 'cylinder', name: '円柱', mount: 'small', tab: 'object', tone: 'white', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true, note: '上に物を置ける' },
  { id: 'ball', name: '球', mount: 'small', tab: 'object', tone: 'sky', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true },
  { id: 'cone', name: '円すい', mount: 'small', tab: 'object', tone: 'mustard', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true },
  { id: 'pyramid', name: '四角すい', mount: 'small', tab: 'object', tone: 'wine', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true },
  { id: 'prism', name: '三角柱', mount: 'small', tab: 'object', tone: 'forest', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true },
  { id: 'ring', name: '輪', mount: 'small', tab: 'object', tone: 'navy', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true },
  { id: 'arch', name: 'アーチ', mount: 'small', tab: 'object', tone: 'cream', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], collide: true, prim: true },

  { id: 'gramophone', name: 'グラモフォン', mount: 'small', tone: 'walnut', note: '音楽を再生できる' },
  { id: 'drinkingbird', name: '水飲み鳥', mount: 'small', tone: 'oak', note: 'コップとセット・見た目を変えられる' },
  // 単体のコップは以前の宮殿を開くためだけに残す（カタログには出さない）
  { id: 'glass', name: 'コップ', mount: 'small', tone: 'white', hidden: true, noTone: true },
  { id: 'vase', name: '花瓶', mount: 'small', tone: 'white' },
  { id: 'miniplant', name: '小さな鉢植え', mount: 'small', tone: 'white', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], note: 'サボテン・多肉・お花など' },
  { id: 'cup', name: 'カップ', mount: 'small', tone: 'white' },
  { id: 'books', name: '本', mount: 'small', tone: 'walnut' },
  { id: 'candle', name: 'キャンドル', mount: 'small', tone: 'white', note: 'タップで点灯・消灯' },
  // 「小さな植物」は「小さな鉢植え」と重なるので一覧から外した（前に置いた物はそのまま残る）
  { id: 'succulent', name: '小さな植物', mount: 'small', tone: 'white', hidden: true },
  { id: 'smallbox', name: '小箱', mount: 'small', tone: 'oak', note: 'ふたが開く・中に入れられる' },
  // 球のオブジェはカタログから外した（以前の宮殿を開くためだけに残す）
  { id: 'orb', name: '球のオブジェ', mount: 'small', tone: 'gray', hidden: true },
  { id: 'crystal', name: '水晶玉', mount: 'small', tone: 'walnut', note: 'タップすると宮殿が映る' },
  { id: 'notebook', name: 'ノート', mount: 'small', tone: 'navy', tones: NOTE_TONE_KEYS, note: '長い文章を書ける・本棚にしまえる' },
  { id: 'diary', name: '日記帳', mount: 'small', tone: 'wine', tones: NOTE_TONE_KEYS, note: '長い文章を書ける・本棚にしまえる' },
  { id: 'techo', name: '手帳', mount: 'small', tone: 'ink', tones: NOTE_TONE_KEYS, note: '長い文章を書ける・本棚にしまえる' },
  { id: 'notecaseS', name: 'ブックエンド', mount: 'small', tone: 'oak', note: `ノートを${CASE_CAPACITY.notecaseS}冊立てられる` },
  { id: 'monitor', name: 'モニター', mount: 'small', tone: 'black', note: '宮殿の情報を表示' },
  { id: 'nameplate', name: 'ネームプレート', mount: 'small', tone: 'oak', note: '書ける' },
  { id: 'key', name: '鍵', mount: 'small', tone: 'oak', noTone: true },
  { id: 'photostand', name: 'フォトスタンド', mount: 'small', tone: 'oak', note: '描ける・写真' },
  { id: 'desklamp', name: 'デスクランプ', mount: 'small', tone: 'white', note: 'タップで点灯・消灯' },
  { id: 'letter', name: '便箋', mount: 'small', tone: 'white', flat: true, noTone: true, note: '手紙を書いて封筒に入れられる' },
  // 封筒は便箋から作る（一覧には出さない）
  { id: 'envelope', name: '封筒', mount: 'small', tone: 'white', hidden: true, flat: true, noTone: true },
  { id: 'eggtimer', name: 'エッグタイマー', mount: 'small', tone: 'mustard', tones: [...TONE_KEYS, ...NOTE_TONE_KEYS], note: 'タップでタイマーをセット' },
  { id: 'clockS', name: '置き時計', mount: 'small', tone: 'walnut' },
];
export const CATALOG_BY_ID = Object.fromEntries(CATALOG.map(c => [c.id, c]));

// アドオンの家具を加える・外す（アドオンを使っている宮殿のあいだだけ）
export function registerFurniture(def, builder) {
  unregisterFurniture(def.id);
  CATALOG.push(def); CATALOG_BY_ID[def.id] = def; BUILDERS[def.id] = builder;
}
export function unregisterFurniture(id) {
  const i = CATALOG.findIndex(c => c.id === id);
  if (i >= 0) CATALOG.splice(i, 1);
  delete CATALOG_BY_ID[id]; delete BUILDERS[id];
}

export const MOUNT_NAMES = { floor: '床', wall: '壁', ceiling: '天井', small: '小物', object: 'オブジェクト' };
export const CATALOG_TABS = ['floor', 'wall', 'ceiling', 'small', 'object'];
export const tabOf = c => c.tab || c.mount;

// 家具モデルを生成（model 座標）
export function buildModel(type, toneKey, props = {}) {
  const def = CATALOG_BY_ID[type];
  const tone = TONES[toneKey] || TONES[def.tone] || TONES.white;
  // props は家具の状態（実物では保存される state そのもの。アニメーションから参照する）
  const r = BUILDERS[type](tone.color, props);
  r.parts = r.parts || [];
  // モデル座標でのバウンディングボックス（面の配置には影響しない）
  //   浮かぶ名前などの飾り（userData.noBounds）は大きさに数えない
  const extras = [];
  r.group.traverse(o => { if (o.userData.noBounds) extras.push(o); });
  const parents = extras.map(o => o.parent); extras.forEach(o => o.parent.remove(o));
  r.group.updateMatrixWorld(true);
  r.bounds = new THREE.Box3().setFromObject(r.group);
  extras.forEach((o, i) => parents[i].add(o));
  return r;
}

// マウント種別ごとの、モデル→ホスト面座標の回転
export function mountRotationX(mount) {
  if (mount === 'floor' || mount === 'small') return Math.PI / 2;
  if (mount === 'ceiling') return -Math.PI / 2;
  return 0;
}

// ホスト面座標系での半サイズ（回転前）
export function footprintHalf(mount, bounds) {
  const b = bounds;
  const hx = Math.max(Math.abs(b.min.x), Math.abs(b.max.x));
  if (mount === 'wall') return { hx, hy: Math.max(Math.abs(b.min.y), Math.abs(b.max.y)) };
  return { hx, hy: Math.max(Math.abs(b.min.z), Math.abs(b.max.z)) };
}

// 光の輪（中心が明るく、外へ向かって消える）
let haloTex = null;
function haloTexture() {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  haloTex = new THREE.CanvasTexture(c); haloTex.colorSpace = THREE.SRGBColorSpace;
  return haloTex;
}

// うすい影（床や机に置いた平たい物の下に敷く。ふちがぼやけた四角）
let softShadowTex = null;
function softShadow(w, h, y, opacity = 0.2) {
  if (!softShadowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.shadowColor = 'rgba(0,0,0,1)'; x.shadowBlur = 18; x.fillStyle = '#000';
    x.fillRect(30, 30, 68, 68);
    softShadowTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: softShadowTex, color: 0x000000, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = 2; m.raycast = () => {};
  return m;
}
