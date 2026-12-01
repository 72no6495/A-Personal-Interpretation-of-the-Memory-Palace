// 便箋と封筒の見た目（キャンバスに描く絵）
//   便箋の文章は、ノートと同じページ割り（1枚に収まらなければ2枚目・3枚目へ）
import * as THREE from './lib/three.module.min.js';
import { paginate, PAGE, ensureGlyphs } from './notes.js';

// ---------- 封筒のデザイン ----------
export const ENV_SHAPES = { yoko: { name: '洋形（横長）', w: 0.22, h: 0.11 }, tate: { name: '長形（縦長）', w: 0.11, h: 0.22 }, kaku: { name: '角形', w: 0.17, h: 0.23 }, square: { name: '正方形', w: 0.16, h: 0.16 } };
export const ENV_COLORS = { white: ['白', 0xf7f5ef], cream: ['クリーム', 0xf1e6c8], pink: ['桃', 0xf3c6cf], sky: ['空色', 0xc6dcef], mint: ['ミント', 0xc9e8d6], lavender: ['ラベンダー', 0xd9cdee], kraft: ['クラフト', 0xc9a77c], navy: ['紺', 0x2f3e5c] };
export const SEALS = { heart: 'ハート', star: '星', circle: '丸', flower: '花', clover: '四つ葉', wax: '封蝋' };
export const SEAL_COLORS = { red: ['赤', 0xc8343c], gold: ['金', 0xd9a933], blue: ['青', 0x3a6cc8], green: ['緑', 0x3a9a5a], pink: ['桃', 0xe57a9a], white: ['白', 0xf7f5ef] };
export const ENV_DEFAULT = { shape: 'yoko', color: 'white', seal: 'heart', sealColor: 'red' };
export function envLook(e) {
  const v = { ...ENV_DEFAULT, ...(e || {}) };
  if (!ENV_SHAPES[v.shape]) v.shape = ENV_DEFAULT.shape;
  if (!ENV_COLORS[v.color]) v.color = ENV_DEFAULT.color;
  if (!SEALS[v.seal]) v.seal = ENV_DEFAULT.seal;
  if (!SEAL_COLORS[v.sealColor]) v.sealColor = ENV_DEFAULT.sealColor;
  return v;
}
const hex = c => '#' + c.toString(16).padStart(6, '0');
const dark = c => { const k = new THREE.Color(c); k.multiplyScalar(0.86); return '#' + k.getHexString(); };

// シールの形を描く（中心 cx, cy・大きさ r）
export function drawSeal(x, kind, cx, cy, r, color) {
  x.save();
  x.fillStyle = color; x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = Math.max(1, r * 0.06);
  x.beginPath();
  if (kind === 'heart') {
    x.moveTo(cx, cy + r * 0.9);
    x.bezierCurveTo(cx - r * 1.4, cy - r * 0.1, cx - r * 0.7, cy - r * 1.2, cx, cy - r * 0.45);
    x.bezierCurveTo(cx + r * 0.7, cy - r * 1.2, cx + r * 1.4, cy - r * 0.1, cx, cy + r * 0.9);
  } else if (kind === 'star') {
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    x.closePath();
  } else if (kind === 'flower') {
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; x.moveTo(cx + Math.cos(a) * r * 0.55 + r * 0.42, cy + Math.sin(a) * r * 0.55); x.arc(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.42, 0, Math.PI * 2); }
  } else if (kind === 'clover') {
    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + Math.PI / 4; x.moveTo(cx + Math.cos(a) * r * 0.48 + r * 0.45, cy + Math.sin(a) * r * 0.48); x.arc(cx + Math.cos(a) * r * 0.48, cy + Math.sin(a) * r * 0.48, r * 0.45, 0, Math.PI * 2); }
  } else if (kind === 'wax') {
    for (let k = 0; k < 18; k++) { const a = k / 18 * Math.PI * 2, rr = r * (k % 2 ? 0.86 : 1); x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    x.closePath();
  } else x.arc(cx, cy, r, 0, Math.PI * 2);
  x.fill(); x.stroke();
  if (kind === 'flower') { x.fillStyle = '#f6d55c'; x.beginPath(); x.arc(cx, cy, r * 0.3, 0, Math.PI * 2); x.fill(); }
  if (kind === 'wax') { x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = r * 0.08; x.beginPath(); x.arc(cx, cy, r * 0.55, 0, Math.PI * 2); x.stroke(); }
  if (kind === 'clover') { x.strokeStyle = color; x.lineWidth = r * 0.14; x.beginPath(); x.moveTo(cx, cy); x.quadraticCurveTo(cx + r * 0.2, cy + r * 0.9, cx + r * 0.5, cy + r * 1.1); x.stroke(); }
  x.restore();
}

// 封筒のおもて（ふたの線とシール）。open のときは、ふたの線もシールもなし
const envCache = new Map();
export function envelopeTexture(look, open = false) {
  const L = envLook(look), sh = ENV_SHAPES[L.shape];
  const key = JSON.stringify(L) + open;
  if (envCache.has(key)) return envCache.get(key);
  const W = 512, H = Math.round(512 * sh.h / sh.w), c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), col = ENV_COLORS[L.color][1];
  x.fillStyle = hex(col); x.fillRect(0, 0, W, H);
  // 紙の手ざわり
  x.globalAlpha = 0.05; x.fillStyle = '#000'; for (let i = 0; i < 700; i++) x.fillRect(Math.random() * W, Math.random() * H, 2, 2); x.globalAlpha = 1;
  if (!open) {
    // ふた（縦長の封筒は上がふた、ほかは横長の三角）
    const fh = L.shape === 'tate' ? H * 0.22 : H * 0.55;
    x.fillStyle = dark(col); x.beginPath(); x.moveTo(0, 0); x.lineTo(W / 2, fh); x.lineTo(W, 0); x.closePath(); x.fill();
    x.strokeStyle = 'rgba(0,0,0,0.16)'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 0); x.lineTo(W / 2, fh); x.lineTo(W, 0); x.stroke();
    drawSeal(x, L.seal, W / 2, fh, Math.min(W, H) * 0.11, hex(SEAL_COLORS[L.sealColor][1]));
  } else {
    // 開けた口の影
    const g = x.createLinearGradient(0, 0, 0, H * 0.18); g.addColorStop(0, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, W, H * 0.18);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  if (envCache.size > 80) envCache.clear();
  envCache.set(key, tex);
  return tex;
}
// 開けたふた（三角）の絵
export function flapTexture(look) {
  const L = envLook(look), key = 'flap' + JSON.stringify(L);
  if (envCache.has(key)) return envCache.get(key);
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d'), col = ENV_COLORS[L.color][1];
  x.fillStyle = dark(col); x.beginPath(); x.moveTo(0, 128); x.lineTo(128, 0); x.lineTo(256, 128); x.closePath(); x.fill();
  drawSeal(x, L.seal, 128, 26, 18, hex(SEAL_COLORS[L.sealColor][1]));
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  envCache.set(key, tex);
  return tex;
}

// ---------- 便箋のページ ----------
export function drawLetterPage(x, text, index) {
  ensureGlyphs(text);
  const pages = paginate(text), lines = pages[index] || [];
  const { W, H, MARGIN_X, TOP, LINE_H, LINES, FONT } = PAGE;
  x.save();
  x.fillStyle = '#fffdf6'; x.fillRect(0, 0, W, H);
  // 淡い罫線と、上の飾りの線
  x.strokeStyle = 'rgba(200,120,120,0.35)'; x.lineWidth = 2; x.beginPath(); x.moveTo(36, 40); x.lineTo(W - 36, 40); x.stroke();
  x.strokeStyle = 'rgba(150,170,200,0.4)'; x.lineWidth = 1.4;
  for (let i = 0; i <= LINES; i++) { const y = TOP + 10 + i * LINE_H; x.beginPath(); x.moveTo(40, y); x.lineTo(W - 40, y); x.stroke(); }
  x.fillStyle = '#2e2a26'; x.font = FONT; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  lines.forEach((l, i) => x.fillText(l, MARGIN_X, TOP + i * LINE_H));
  if (pages.length > 1 && index < pages.length) { x.fillStyle = '#b0a89a'; x.font = '500 18px "Zen Kaku Gothic New", sans-serif'; x.textAlign = 'right'; x.fillText(`${index + 1} / ${pages.length}`, W - 40, H - 30); }
  x.restore();
}
const letterCache = new Map();
export function letterTexture(text, index = 0) {
  const key = index + '|' + text;
  if (letterCache.has(key)) return letterCache.get(key);
  const c = document.createElement('canvas'); c.width = 384; c.height = 543;
  const x = c.getContext('2d'); x.scale(384 / PAGE.W, 543 / PAGE.H);
  drawLetterPage(x, text, index);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  if (letterCache.size > 60) letterCache.clear();
  letterCache.set(key, tex);
  return tex;
}
export function clearLetterCache() { letterCache.clear(); }
