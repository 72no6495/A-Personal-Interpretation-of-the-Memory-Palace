// 観葉植物（床の大きな鉢と、小物の小さな鉢）
//   葉は平らな形（ShapeGeometry）を曲げて作る。1枚の葉・1本の葉柄が1つのメッシュなので軽い
import * as THREE from './lib/three.module.min.js';

export const PLANT_KINDS = { round: 'こんもり', monstera: 'モンステラ', palm: 'アレカヤシ', snake: 'サンスベリア', fiddle: 'ゴムの木', olive: 'オリーブ', cactus: '柱サボテン' };
export const MINI_KINDS = { cactus: 'サボテン', bunny: 'うさ耳サボテン', succulent: '多肉植物', tulip: 'チューリップ', daisy: 'マーガレット', fern: 'シダ', bonsai: '盆栽', moss: '苔玉' };

const mats = new Map();
const mat = (color, o = {}) => {
  const k = color + JSON.stringify(o);
  if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({ color, ...o }));
  return mats.get(k);
};
const leafMat = c => mat(c, { side: THREE.DoubleSide });
const G = { dark: 0x4f7a4c, mid: 0x6f9a62, light: 0x8fb67f, olive: 0x8fa38a, cactus: 0x6c9a5e, snake: 0x3f6b48, soil: 0x5a4535 };

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const cyl = (rt, rb, h, m, x, y, z, seg = 16) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); o.position.set(x, y, z); return o; };
const ball = (r, m, x, y, z, seg = 14) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1)), m); o.position.set(x, y, z); return o; };
const latheM = (pts, m, seg = 28) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg), m);

// 鉢：高さ h・口の半径 r。土の上の高さを返す
function pot(g, color, r, h, style = 'taper') {
  const m = mat(color);
  const pts = style === 'round'
    ? [[0, 0], [r * 0.6, 0], [r * 0.95, h * 0.35], [r, h * 0.75], [r * 0.9, h], [r * 0.84, h], [0, h * 0.92]]
    : style === 'cyl' ? [[0, 0], [r, 0], [r, h], [r * 0.92, h], [0, h * 0.92]]
      : [[0, 0], [r * 0.72, 0], [r * 0.95, h * 0.88], [r, h * 0.9], [r, h], [r * 0.9, h], [0, h * 0.92]];
  g.add(latheM(pts, m));
  g.add(cyl(r * 0.88, r * 0.88, 0.006, mat(G.soil), 0, h * 0.93, 0, 24));
  return h * 0.93;
}

// 葉の形（根もとが原点、先が +x）。平らな形を xz 面に置いて、先へ行くほど垂れる（droop）・反る（curl）
function leafGeo(outline, { droop = 0, curl = 0, holes = [] } = {}) {
  const s = new THREE.Shape();
  outline.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  for (const h of holes) { const p = new THREE.Path(); p.absellipse(h[0], h[1], h[2], h[3], 0, Math.PI * 2, false, 0); s.holes.push(p); }
  const geo = new THREE.ShapeGeometry(s, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setXYZ(i, x, -droop * x * x + curl * y * y, y);
  }
  geo.computeVertexNormals();
  return geo;
}
// 卵形の葉（長さ L・幅 W）
function ovalLeaf(L, W, tip = 0.25) {
  const pts = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12, x = t * L, w = W / 2 * Math.sin(Math.PI * Math.pow(t, 0.8)) * (t > 1 - tip ? (1 - t) / tip * 0.9 + 0.1 : 1); pts.push([x, w]); }
  for (let k = 12; k >= 0; k--) { const t = k / 12, x = t * L, w = W / 2 * Math.sin(Math.PI * Math.pow(t, 0.8)) * (t > 1 - tip ? (1 - t) / tip * 0.9 + 0.1 : 1); pts.push([x, -w]); }
  return pts;
}
// 細長い葉（とがった先）
function bladeLeaf(L, W) { return [[0, W / 2], [L * 0.6, W / 2], [L, 0], [L * 0.6, -W / 2], [0, -W / 2]]; }
// 羽のような葉（ヤシ・シダ）：小さな葉が左右に並ぶ
function featherLeaf(L, W, n) {
  const up = [[0, 0]], dn = [];
  for (let k = 1; k <= n; k++) {
    const x0 = L * (k - 1) / n, x1 = L * k / n, w = W * Math.sin(Math.PI * (k - 0.3) / n) + W * 0.15;
    up.push([x0 + (x1 - x0) * 0.2, 0.004], [x1, w]);
    dn.push([x1, -w], [x0 + (x1 - x0) * 0.2, -0.004]);
  }
  up.push([L, 0]);
  return [...up, ...dn.reverse()];
}
// 葉を、根もと p から、向き yaw（水平の角度）・pitch（上向き）で置く
function place(g, geo, m, p, yaw, pitch, roll = 0) {
  const holder = new THREE.Group(); holder.position.copy(p); holder.rotation.set(0, yaw, 0, 'YXZ');
  const tilt = new THREE.Group(); tilt.rotation.z = pitch; holder.add(tilt);
  const leaf = new THREE.Mesh(geo, m); leaf.rotation.x = roll; tilt.add(leaf);
  g.add(holder);
  return holder;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
// すじ（稜）のある柱：半径 r・高さ h、上は丸い（底は y=0）
function ribbed(r, h, ribs = 8) {
  const pts = [];
  for (let k = 0; k <= 6; k++) pts.push(new THREE.Vector2(r, h * k / 6 * (h > r ? (h - r) / h : 0)));
  const cap = h > r ? h - r : 0;
  for (let k = 1; k <= 8; k++) { const a = k / 8 * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r + 1e-4, cap + Math.sin(a) * r)); }
  const geo = new THREE.LatheGeometry(pts, ribs * 4);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + 0.09 * Math.cos(a * ribs);
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}

// ---------- 床の観葉植物 ----------
export function buildPlant(t, kind = 'round') {
  const g = new THREE.Group(), r = rng(7 + Object.keys(PLANT_KINDS).indexOf(kind) * 31);
  if (kind === 'monstera') {
    const top = pot(g, t, 0.2, 0.34);
    const stem = mat(0x6f8f5a), leaf = leafMat(G.dark);
    for (let i = 0; i < 9; i++) {
      const yaw = i / 9 * Math.PI * 2 + r() * 0.4, len = 0.45 + r() * 0.35, up = 0.9 + r() * 0.35;
      const tip = V(Math.cos(yaw) * len * 0.45, top + len * up * 0.9, -Math.sin(yaw) * len * 0.45);
      const d = tip.clone().sub(V(0, top, 0)), L = d.length();
      const s = cyl(0.006, 0.009, L, stem, 0, 0, 0, 6); s.position.copy(V(0, top, 0)).add(tip).multiplyScalar(0.5); s.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); g.add(s);
      const S = 0.26 + r() * 0.12;
      const holes = [[S * 0.35, S * 0.18, S * 0.08, S * 0.035], [S * 0.6, S * 0.2, S * 0.07, S * 0.03], [S * 0.35, -S * 0.18, S * 0.08, S * 0.035], [S * 0.6, -S * 0.2, S * 0.07, S * 0.03]];
      place(g, leafGeo(ovalLeaf(S, S * 0.95, 0.3), { droop: 1.4, holes }), leaf, tip, yaw, -0.15 - r() * 0.3);
    }
  } else if (kind === 'palm') {
    const top = pot(g, t, 0.19, 0.36, 'cyl');
    const stalk = mat(0x9aa86a), leaf = leafMat(G.light);
    for (let i = 0; i < 7; i++) {
      const h = 0.4 + r() * 0.5;
      g.add(cyl(0.009, 0.012, h, stalk, (r() - 0.5) * 0.12, top + h / 2, (r() - 0.5) * 0.12, 6));
    }
    // 葉：上へ伸びてから、先のほうが外へしなだれる
    for (let i = 0; i < 16; i++) {
      const yaw = i / 16 * Math.PI * 2 + r() * 0.3, L = 0.7 + r() * 0.4;
      place(g, leafGeo(featherLeaf(L, 0.075, 16), { droop: 0.55 + r() * 0.35 }), leaf, V((r() - 0.5) * 0.08, top + 0.3 + r() * 0.45, (r() - 0.5) * 0.08), yaw, 0.85 + r() * 0.45);
    }
  } else if (kind === 'snake') {
    const top = pot(g, t, 0.16, 0.3, 'cyl');
    const leaves = [leafMat(G.snake), leafMat(0x4d7d50), leafMat(0x36603f)];
    for (let i = 0; i < 11; i++) {
      const yaw = r() * Math.PI * 2, L = 0.55 + r() * 0.45, ox = (r() - 0.5) * 0.14, oz = (r() - 0.5) * 0.14;
      place(g, leafGeo(bladeLeaf(L, 0.07 + r() * 0.02), { curl: 4 }), leaves[i % 3], V(ox, top, oz), yaw, Math.PI / 2 - 0.04 - r() * 0.18);
    }
  } else if (kind === 'fiddle') {
    const top = pot(g, t, 0.18, 0.34, 'round');
    const bark = mat(0x7a6650), leaf = leafMat(0x46703f);
    g.add(cyl(0.018, 0.024, 1.0, bark, 0, top + 0.5, 0, 8));
    for (let i = 0; i < 18; i++) {
      const y = top + 0.4 + i * 0.05 + r() * 0.04, yaw = i * 2.4, L = 0.27 + r() * 0.1;
      place(g, leafGeo(ovalLeaf(L, L * 0.7, 0.15), { droop: 0.9, curl: 1.5 }), leaf, V(Math.cos(yaw) * 0.02, y, -Math.sin(yaw) * 0.02), yaw, 0.35 + r() * 0.55);
    }
  } else if (kind === 'olive') {
    const top = pot(g, t, 0.17, 0.32);
    const bark = mat(0x8a7a66), leaf = leafMat(G.olive);
    g.add(cyl(0.015, 0.022, 0.75, bark, 0, top + 0.375, 0, 8));
    // 枝：幹の上から斜め上へ。葉は枝の先のまわりにまとまってつく
    const tips = [];
    for (let i = 0; i < 6; i++) {
      const yaw = i / 6 * Math.PI * 2 + r() * 0.5, a = V(0, top + 0.62 + r() * 0.12, 0);
      const b = V(Math.cos(yaw) * (0.16 + r() * 0.08), a.y + 0.22 + r() * 0.2, -Math.sin(yaw) * (0.16 + r() * 0.08));
      const d = b.clone().sub(a), L = d.length(), br = cyl(0.006, 0.01, L, bark, 0, 0, 0, 6);
      br.position.copy(a).add(b).multiplyScalar(0.5); br.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); g.add(br);
      tips.push(a, b);
    }
    const lg = leafGeo(bladeLeaf(0.09, 0.018), { droop: 3 });
    for (let i = 0; i < 340; i++) {
      const k = Math.floor(r() * 6), a = tips[k * 2], b = tips[k * 2 + 1], t = 0.35 + r() * 0.65;
      const p = a.clone().lerp(b, t).add(V((r() - 0.5) * 0.14, (r() - 0.5) * 0.1, (r() - 0.5) * 0.14));
      place(g, lg, i % 3 ? leaf : leafMat(0x7d9478), p, r() * Math.PI * 2, (r() - 0.5) * 1.4, r());
    }
  } else if (kind === 'cactus') {
    // 柱サボテン：すじ（稜）のある幹と、ひじで上に曲がる2本の腕
    const top = pot(g, t, 0.16, 0.28, 'cyl');
    const body = mat(G.cactus), spine = mat(0xf2efe0);
    const R = 0.07, H = 0.9;
    const trunk = new THREE.Mesh(ribbed(R, H), body); trunk.position.set(0, top, 0); g.add(trunk);
    const dots = (x, y, z, rad, h) => {
      for (let k = 0; k < 8; k++) for (let j = 1; j * 0.09 <= h - rad * 0.8; j++) {
        const a = k / 8 * Math.PI * 2; // すじの山の上に並べる
        g.add(ball(0.0035, spine, x + Math.cos(a) * rad * 1.09, y + j * 0.09, z + Math.sin(a) * rad * 1.09, 4));
      }
    };
    dots(0, top, 0, R, H);
    // 腕：幹から横に出て、ひじで上へ曲がる（右・左で高さと長さを変える）
    for (const [side, y0, up] of [[1, 0.36, 0.3], [-1, 0.52, 0.22]]) {
      const r = 0.045, E = 0.07; // 腕の太さ・ひじの曲がりの半径
      const arm = new THREE.Group(); arm.position.set(0, top + y0, 0); arm.scale.x = side; g.add(arm);
      const stub = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 16), body); stub.rotation.z = Math.PI / 2; stub.position.set(0.03, 0, 0); arm.add(stub);
      // ひじ：(0.06, 0) から右へ進んで、上向きに曲がる 1/4 の輪
      const elbow = new THREE.Mesh(new THREE.TorusGeometry(E, r, 12, 16, Math.PI / 2), body);
      elbow.position.set(0.06, E, 0); elbow.rotation.z = -Math.PI / 2; arm.add(elbow);
      const col = new THREE.Mesh(ribbed(r, up), body); col.position.set(0.06 + E, E, 0); arm.add(col);
      dots(side * (0.06 + E), top + y0 + E, 0, r, up);
    }
  } else {
    // こんもり（これまでの形）
    const top = pot(g, t, 0.2, 0.36);
    const a = mat(0x8fae8b), b = mat(0x7a9c78);
    for (let i = 0; i < 9; i++) { const s = ball(0.14 + r() * 0.1, i % 2 ? a : b, (r() - 0.5) * 0.35, 0.6 + r() * 0.65, (r() - 0.5) * 0.35, 10); s.scale.y = 1.2; g.add(s); }
    g.add(cyl(0.015, 0.02, 0.6, mat(0x6d5a48), 0, top + 0.28, 0, 8));
  }
  return g;
}

// ---------- 小さな鉢（小物） ----------
export function buildMiniPlant(t, kind = 'cactus') {
  const g = new THREE.Group(), r = rng(11 + Object.keys(MINI_KINDS).indexOf(kind) * 17);
  if (kind === 'moss') {
    // 苔玉：小皿の上の、苔の玉から葉が出ている
    g.add(cyl(0.07, 0.06, 0.012, mat(t), 0, 0.006, 0, 24));
    g.add(ball(0.055, mat(0x5f7d3a), 0, 0.062, 0, 16));
    const leaf = leafMat(G.mid);
    for (let i = 0; i < 6; i++) place(g, leafGeo(ovalLeaf(0.07, 0.04), { droop: 4 }), leaf, V(0, 0.11, 0), i / 6 * Math.PI * 2, 0.7);
    return g;
  }
  const top = kind === 'bonsai' ? pot(g, t, 0.09, 0.045, 'cyl') : pot(g, t, 0.055, 0.075, kind === 'succulent' ? 'round' : 'taper');
  if (kind === 'cactus') {
    const body = mat(G.cactus), spine = mat(0xf6f2e4);
    const c = latheM([[0, 0], [0.04, 0.005], [0.045, 0.04], [0.038, 0.075], [0.02, 0.092], [0, 0.095]], body, 12);
    c.position.y = top; g.add(c);
    for (let k = 0; k < 12; k++) for (let j = 1; j < 5; j++) { const a = k / 12 * Math.PI * 2, rr = [0.042, 0.045, 0.04, 0.028][j - 1]; const d = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.003), spine); d.position.set(Math.cos(a) * rr, top + j * 0.02, Math.sin(a) * rr); g.add(d); }
    // 花
    const pet = leafMat(0xf08aa8);
    for (let i = 0; i < 7; i++) place(g, leafGeo(ovalLeaf(0.022, 0.012)), pet, V(0, top + 0.093, 0), i / 7 * Math.PI * 2, 0.6);
    g.add(ball(0.006, mat(0xf6d55c), 0, top + 0.098, 0, 8));
  } else if (kind === 'bunny') {
    const pad = mat(0x8fb26a), dot = mat(0xf3eccf);
    const P = (x, y, z, s, rz) => { const b = ball(s, pad, x, y, z, 12); b.scale.set(0.75, 1, 0.32); b.rotation.z = rz; g.add(b); for (let k = 0; k < 6; k++) { const d = ball(0.0025, dot, x + (r() - 0.5) * s, y + (r() - 0.5) * s * 1.4, z + s * 0.3, 4); g.add(d); } };
    P(0, top + 0.045, 0, 0.042, 0);
    P(-0.03, top + 0.105, 0, 0.026, 0.45); P(0.03, top + 0.105, 0, 0.026, -0.45);
  } else if (kind === 'succulent') {
    // ロゼット：外から内へ、3重の葉
    const m1 = mat(0x9cc0a4), m2 = mat(0xa9c9b0), tipm = mat(0xd88a9a);
    [[10, 0.045, 0.25], [8, 0.034, 0.65], [6, 0.022, 1.0]].forEach(([n, L, up], ring) => {
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + ring * 0.3;
        const l = ball(1, ring % 2 ? m2 : m1, 0, 0, 0, 10); l.scale.set(L / 2, 0.008, 0.014);
        const h = new THREE.Group(); h.position.set(0, top + 0.012 + ring * 0.008, 0); h.rotation.set(0, a, up); g.add(h);
        l.position.x = L / 2; h.add(l);
        const tp = ball(0.004, tipm, L * 0.97, 0, 0, 6); h.add(tp);
      }
    });
  } else if (kind === 'tulip' || kind === 'daisy') {
    const stem = mat(0x5f8f4a), leaf = leafMat(G.mid);
    const cols = kind === 'tulip' ? [0xe0444f, 0xf2b9c4, 0xf5d04a] : [0xfaf6ee, 0xf3b6c8, 0xc8b6ea];
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2 + 0.4, x = Math.cos(a) * 0.018, z = Math.sin(a) * 0.018, h = 0.11 + i * 0.025;
      const s = cyl(0.0025, 0.0025, h, stem, x, top + h / 2, z, 6); s.rotation.set(z * 4, 0, -x * 4); g.add(s);
      const hx = x * 1.9, hz = z * 1.9, hy = top + h;
      if (kind === 'tulip') {
        const cup = latheM([[0, 0], [0.012, 0.004], [0.016, 0.018], [0.013, 0.03], [0.011, 0.031]], mat(cols[i], { side: THREE.DoubleSide }), 10);
        cup.position.set(hx, hy - 0.004, hz); g.add(cup);
      } else {
        const pet = leafMat(cols[i]);
        const head = new THREE.Group(); head.position.set(hx, hy, hz); head.rotation.set(0.35 + r() * 0.25, 0, (r() - 0.5) * 0.5); g.add(head);
        for (let k = 0; k < 14; k++) place(head, leafGeo(ovalLeaf(0.026, 0.008)), pet, V(0, 0, 0), k / 14 * Math.PI * 2, 0.12);
        head.add(ball(0.0065, mat(0xf2c230), 0, 0.002, 0, 8));
      }
    }
    for (let i = 0; i < 4; i++) place(g, leafGeo(bladeLeaf(0.08, 0.018), { droop: 3, curl: 6 }), leaf, V(0, top, 0), i * 1.6, 1.1);
  } else if (kind === 'fern') {
    const leaf = leafMat(0x6fa04f);
    for (let i = 0; i < 11; i++) place(g, leafGeo(featherLeaf(0.13 + r() * 0.05, 0.022, 10), { droop: 6 + r() * 3 }), leaf, V(0, top, 0), i / 11 * Math.PI * 2 + r() * 0.3, 0.8 + r() * 0.4);
  } else if (kind === 'bonsai') {
    const bark = mat(0x6e5640), pad = mat(0x4f7d45), pad2 = mat(0x5d8c50);
    const seg = (a, b, rad) => { const d = b.clone().sub(a), L = d.length(); const s = cyl(rad * 0.8, rad, L, bark, 0, 0, 0, 8); s.position.copy(a).add(b).multiplyScalar(0.5); s.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); g.add(s); g.add(ball(rad * 0.8, bark, b.x, b.y, b.z, 8)); };
    const p0 = V(0.01, top, 0), p1 = V(-0.02, top + 0.05, 0.005), p2 = V(0.02, top + 0.09, -0.005), p3 = V(-0.01, top + 0.13, 0);
    seg(p0, p1, 0.012); seg(p1, p2, 0.01); seg(p2, p3, 0.008);
    seg(p1, V(-0.07, top + 0.08, 0.01), 0.005); seg(p2, V(0.075, top + 0.11, 0), 0.005);
    for (const [x, y, z, s] of [[-0.075, 0.09, 0.01, 0.035], [0.08, 0.12, 0, 0.032], [-0.01, 0.15, 0, 0.04], [0.02, 0.11, 0.02, 0.025]]) { const b = ball(s, s > 0.03 ? pad : pad2, x, top + y, z, 10); b.scale.y = 0.45; g.add(b); }
    // 小石
    for (let i = 0; i < 5; i++) g.add(ball(0.006, mat(0xd8d2c4), (r() - 0.5) * 0.12, top + 0.002, (r() - 0.5) * 0.08, 6));
  }
  return g;
}
