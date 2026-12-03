// ツール（手・ペン・消しゴム・文字・画像・家具）
import * as THREE from './lib/three.module.min.js';
import { buildAirMesh } from './world.js';
import { buildModel, CATALOG_BY_ID, mountRotationX, footprintHalf, tonesFor, PRIM_DIMS, primDims, VARIANTS } from './furniture.js';
import { isNoteType } from './notes.js';
import { disableRaycast } from './world.js';
import { sfx } from './audio.js';
import { settings } from './settings.js';

export const PEN_COLORS = [
  { name: '黒', hex: '#2a2a2c' },
  { name: '赤', hex: '#d2473f' },
  { name: '橙', hex: '#eb8f2d' },
  { name: '黄', hex: '#e6c02a' },
  { name: '緑', hex: '#3f9a5c' },
  { name: '青', hex: '#3473d1' },
  { name: '紫', hex: '#8657c9' },
  { name: '白', hex: '#ffffff' },
];

export const SHAPES = [
  { id: 'free', name: 'フリー' },
  { id: 'line', name: '直線' },
  { id: 'arrow', name: '矢印' },
  { id: 'rect', name: '四角' },
  { id: 'ellipse', name: '円' },
  { id: 'fill', name: 'バケツ' }, // 塗りつぶし：つながった同じ色のところを、ペンの色で塗る
];

export const FONTS = [
  { id: 'gothic', name: 'ゴシック', css: '"Zen Kaku Gothic New", "Hiragino Sans", "Noto Sans JP", sans-serif', weight: 500 },
  { id: 'mincho', name: '明朝', css: '"Shippori Mincho", "Hiragino Mincho ProN", "Yu Mincho", serif', weight: 500 },
  { id: 'hand', name: '手書き風', css: '"Klee One", "Zen Kurenaido", cursive', weight: 600 },
];

export const TOOL_ORDER = ['hand', 'pen', 'eraser', 'text', 'image', 'furniture'];
export const TOOL_INFO = {
  hand: { name: '手', key: '1', desc: '選択・移動・ドア' },
  pen: { name: 'ペン', key: '2', desc: '描く' },
  eraser: { name: '消しゴム', key: '3', desc: '消す' },
  text: { name: '文字', key: '4', desc: '文字を書く' },
  image: { name: '画像', key: '5', desc: '画像・付箋を貼る' },
  furniture: { name: '家具', key: '6', desc: '家具を置く' },
};

const ROT_STEP = Math.PI / 12;

// ------------------------------------------------------------
class StrokeTool {
  constructor(app, tools, eraser) {
    this.app = app; this.tools = tools; this.eraser = eraser;
    this.stroke = null;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.5, 40),
      new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.55, depthTest: false, side: THREE.DoubleSide })
    );
    ring.renderOrder = 10;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.5, 32), new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.25, depthTest: false }));
    dot.renderOrder = 9;
    this.cursor = new THREE.Group(); this.cursor.add(dot, ring);
    this.cursorDot = dot; this.cursorRing = ring;
    disableRaycast(this.cursor);
    this.cursor.visible = false;
  }

  get sizeM() { const s = this.tools.state; return (this.eraser ? s.eraserSize : s.penSize) / 100; }

  activate() { this.app.scene.add(this.cursor); }
  deactivate() { this.cancel(); this.cursor.visible = false; this.cursor.parent && this.cursor.parent.remove(this.cursor); }

  // 浮遊モード（専用のボタンで切り替え）：空中に描く。形（直線・矢印・四角・円）も使える
  get air() { return !this.eraser && !!this.tools.state.air; }

  // 浮遊モード：視線（VR ではコントローラー）の先の、決まった距離の点
  airPoint(ndc) {
    let o, d;
    if (ndc.ray) { o = ndc.ray.origin; d = ndc.ray.direction; }
    else { const rc = this.app.raycaster; this.app.setRay(ndc); o = rc.ray.origin; d = rc.ray.direction; }
    const dist = this.app.xr && this.app.xr.active ? 0.06 : this.tools.state.airDist;
    return o.clone().addScaledVector(d, dist);
  }

  hover(ndc) {
    if (this.air) {
      const p = this.airPoint(ndc);
      this.cursor.position.copy(p);
      const cam = new THREE.Vector3(); this.app.camera.getWorldPosition(cam);
      this.cursor.lookAt(cam);
      this.cursor.scale.setScalar(Math.max(this.sizeM, 0.004));
      this.cursorDot.material.color.set(new THREE.Color(this.tools.state.color));
      this.cursorDot.material.opacity = 0.7;
      this.cursorRing.material.color.set(this.tools.state.color === '#ffffff' ? 0x555555 : 0xffffff);
      this.cursor.visible = true;
      return;
    }
    const t = this.app.pickAt(ndc);
    if (!t || t.target.type !== 'surface') { this.cursor.visible = false; return; }
    const n = t.hit.face.normal.clone().transformDirection(t.hit.object.matrixWorld);
    this.cursor.position.copy(t.hit.point).addScaledVector(n, 0.004);
    this.cursor.lookAt(t.hit.point.clone().add(n));
    const s = Math.max(this.sizeM, 0.004);
    this.cursor.scale.setScalar(s);
    const col = this.eraser ? 0xffffff : new THREE.Color(this.tools.state.color);
    this.cursorDot.material.color.set(col);
    this.cursorDot.material.opacity = this.eraser ? 0.6 : 0.5;
    this.cursorRing.material.color.set(this.eraser || this.tools.state.color === '#ffffff' ? 0x555555 : 0xffffff);
    this.cursor.visible = true;
  }

  down(ndc, e = {}) {
    if (this.air) { this.beginAir(ndc, e); return; }
    const t = this.app.pickAt(ndc);
    if (!t) return;
    if (t.target.type === 'door') { this.app.openDoorMenu(); return; }
    if (t.target.type !== 'surface') return;
    // バケツ：つながった同じ色のところを塗りつぶす
    if (!this.eraser && this.tools.state.shape === 'fill') { this.fill(t); return; }
    this.shift = !!e.shiftKey;
    this.begin(t);
    sfx.scratchStart(this.eraser);
  }

  begin(t) {
    const s = t.target.surface;
    s.snapshot();
    const p = s.uvToPx(t.hit.uv);
    this.stroke = { surface: s, points: [p], sm: { ...p }, rect: null, last: p, lifted: false, time: performance.now() };
    this.redraw();
  }

  move(ndc, e = {}) {
    if (this.airStroke) { this.moveAir(ndc, e); return; }
    const st = this.stroke;
    if (!st) return;
    if (e.shiftKey !== undefined) this.shift = !!e.shiftKey;
    const t = this.app.pickAt(ndc);
    if (!t || t.target.type !== 'surface') { st.lifted = true; return; }
    if (t.target.surface !== st.surface) {
      this.commit();
      this.begin(t);
      return;
    }
    const p = st.surface.uvToPx(t.hit.uv);
    const shape = this.shape();
    const now = performance.now();
    const dist = Math.hypot(p.x - st.last.x, p.y - st.last.y);
    sfx.scratchSpeed(dist / Math.max(1, now - st.time) * 16 / st.surface.pxPerMeter() * 100);
    st.time = now;
    st.last = p;
    if (shape === 'free') {
      if (st.lifted) { st.points.push(null); st.sm = { ...p }; st.lifted = false; st.points.push({ ...p }); }
      else {
        const k = 1 - Math.min(0.92, this.tools.state.smoothing);
        st.sm.x += (p.x - st.sm.x) * k;
        st.sm.y += (p.y - st.sm.y) * k;
        const prev = st.points[st.points.length - 1];
        if (!prev || Math.hypot(prev.x - st.sm.x, prev.y - st.sm.y) > 0.6) st.points.push({ ...st.sm });
      }
    } else {
      st.points[1] = p;
    }
    this.redraw();
  }

  up() {
    if (this.airStroke) { this.commitAir(); return; }
    const st = this.stroke;
    if (!st) return;
    if (this.shape() === 'free' && st.last && !st.lifted) {
      const prev = st.points[st.points.length - 1];
      if (prev && Math.hypot(prev.x - st.last.x, prev.y - st.last.y) > 0.5) st.points.push({ ...st.last });
      this.redraw();
    }
    this.commit();
    sfx.scratchStop();
  }

  cancel() {
    if (this.airStroke) { this.commitAir(); return; }
    if (!this.stroke) return;
    this.commit();
    sfx.scratchStop();
  }

  // ---- 浮遊モードの線 ----
  beginAir(ndc, e = {}) {
    const p = this.airPoint(ndc), st = this.tools.state;
    this.shift = !!e.shiftKey;
    // 形を描くときの平面：描き始めた点を通り、目（カメラ）のほうを向く
    const q = new THREE.Quaternion(); this.app.camera.getWorldQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    this.airStroke = { shape: this.shape(), p0: p.clone(), p1: p.clone(), right, up, pts: [p.clone()], sm: p.clone(), color: st.color, size: this.sizeM, alpha: st.opacity, preview: null };
    this.updateAirPreview();
    sfx.scratchStart(false);
  }
  // 形（直線・矢印・四角・円）の折れ線
  airLines(a) {
    const { p0, right, up } = a, d = a.p1.clone().sub(p0);
    const dx = d.dot(right), dy = d.dot(up);
    const flat = (x, y) => p0.clone().addScaledVector(right, x).addScaledVector(up, y);
    const f = v => [v.x, v.y, v.z];
    if (a.shape === 'line' || a.shape === 'arrow') {
      const p1 = flat(dx, dy), lines = [[...f(p0), ...f(p1)]];
      if (a.shape === 'arrow') {
        const len = Math.hypot(dx, dy);
        if (len > 1e-4) {
          const ang = Math.atan2(dy, dx), hl = Math.min(len * 0.4, a.size * 4 + 0.06);
          const h1 = flat(dx - Math.cos(ang - 0.5) * hl, dy - Math.sin(ang - 0.5) * hl), h2 = flat(dx - Math.cos(ang + 0.5) * hl, dy - Math.sin(ang + 0.5) * hl);
          lines.push([...f(h1), ...f(p1), ...f(h2)]);
        }
      }
      return lines;
    }
    if (a.shape === 'rect') return [[...f(p0), ...f(flat(dx, 0)), ...f(flat(dx, dy)), ...f(flat(0, dy)), ...f(p0)]];
    if (a.shape === 'ellipse') {
      const cx = dx / 2, cy = dy / 2, rx = Math.abs(dx) / 2, ry = Math.abs(dy) / 2, L = [];
      const n = 64;
      for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2; L.push(...f(flat(cx + Math.cos(t) * rx, cy + Math.sin(t) * ry))); }
      return [L];
    }
    return null;
  }
  moveAir(ndc, e = {}) {
    const a = this.airStroke, p = this.airPoint(ndc);
    if (e.shiftKey !== undefined && a.shape !== this.shapeFor(!!e.shiftKey)) { this.shift = !!e.shiftKey; a.shape = this.shape(); }
    if (a.shape !== 'free') { a.p1.copy(p); this.updateAirPreview(); return; }
    const k = 1 - Math.min(0.92, this.tools.state.smoothing);
    a.sm.lerp(p, k);
    const last = a.pts[a.pts.length - 1];
    const d = last.distanceTo(a.sm);
    if (d > Math.max(0.003, a.size * 0.4)) { a.pts.push(a.sm.clone()); this.updateAirPreview(); sfx.scratchSpeed(d * 600); }
  }
  airData(a, id) {
    const base = { id, color: a.color, size: a.size, alpha: a.alpha };
    return a.shape === 'free' ? { ...base, points: a.pts.flatMap(v => [v.x, v.y, v.z]) } : { ...base, lines: this.airLines(a) };
  }
  updateAirPreview() {
    const a = this.airStroke;
    if (a.preview) { a.preview.parent && a.preview.parent.remove(a.preview); a.preview.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); }
    a.preview = buildAirMesh(this.airData(a, 'preview'));
    if (a.preview && this.app.world) this.app.world.airGroup.add(a.preview);
  }
  commitAir() {
    const a = this.airStroke;
    this.airStroke = null;
    sfx.scratchStop();
    if (!a) return;
    if (a.preview) { a.preview.parent && a.preview.parent.remove(a.preview); a.preview.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); }
    const w = this.app.world;
    if (!w) return;
    if (a.shape !== 'free' && a.p0.distanceTo(a.p1) < 0.002) return; // 動かさずに離したときは描かない
    const data = this.airData(a, 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    w.addAirStroke(data);
    w.stats.strokes++;
    const refresh = () => { if (this.tools.current === 'pen') this.app.ui.updateToolPanel(); };
    this.app.history.push({ undo: () => { w.removeAirStroke(data.id); refresh(); }, redo: () => { w.addAirStroke(data); refresh(); } });
    this.app.markDirty();
    if (w.airStrokes.size === 1) refresh();
  }

  shape() { return this.shapeFor(this.shift); }
  shapeFor(shift) {
    if (this.eraser) return shift ? 'line' : 'free';
    const sh = this.tools.state.shape === 'air' || this.tools.state.shape === 'fill' ? 'free' : this.tools.state.shape; // 浮遊モードのバケツは、フリーとして描く
    return (shift && sh === 'free') ? 'line' : sh;
  }

  redraw() {
    const st = this.stroke, s = st.surface, ctx = s.ctx;
    const w = Math.max(1, this.sizeM * s.pxPerMeter());
    const pts = st.points.filter(Boolean);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    const shape = this.shape();
    const pad = w * (shape === 'arrow' ? 4 : 1) + 4;
    let rect = { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
    if (st.rect) rect = union(rect, st.rect);
    rect = s.clampRect(rect);
    s.restoreRegion(rect);
    st.rect = rect;

    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = w;
    if (this.eraser) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = ctx.fillStyle = '#000';
      ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = ctx.fillStyle = this.tools.state.color;
      ctx.globalAlpha = this.tools.state.opacity;
    }
    const path = new Path2D();
    if (shape === 'free') {
      // 連続区間ごとに描く
      let seg = [];
      const flush = () => {
        if (!seg.length) return;
        if (seg.length === 1) {
          path.moveTo(seg[0].x + w / 2, seg[0].y);
          path.arc(seg[0].x, seg[0].y, w / 2, 0, Math.PI * 2);
          ctx.fill(path);
          seg = []; return;
        }
        const sp = new Path2D();
        sp.moveTo(seg[0].x, seg[0].y);
        for (let i = 1; i < seg.length - 1; i++) {
          const mx = (seg[i].x + seg[i + 1].x) / 2, my = (seg[i].y + seg[i + 1].y) / 2;
          sp.quadraticCurveTo(seg[i].x, seg[i].y, mx, my);
        }
        sp.lineTo(seg[seg.length - 1].x, seg[seg.length - 1].y);
        path.addPath(sp);
        seg = [];
      };
      for (const p of st.points) { if (p === null) flush(); else seg.push(p); }
      flush();
      ctx.stroke(path);
    } else {
      const a = st.points[0], b = st.points[1] || a;
      if (shape === 'line' || shape === 'arrow') {
        path.moveTo(a.x, a.y); path.lineTo(b.x, b.y);
        if (shape === 'arrow') {
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          const len = Math.min(Math.hypot(b.x - a.x, b.y - a.y) * 0.4, w * 4 + 10);
          path.moveTo(b.x - Math.cos(ang - 0.5) * len, b.y - Math.sin(ang - 0.5) * len);
          path.lineTo(b.x, b.y);
          path.lineTo(b.x - Math.cos(ang + 0.5) * len, b.y - Math.sin(ang + 0.5) * len);
        }
      } else if (shape === 'rect') {
        path.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      } else if (shape === 'ellipse') {
        path.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 + 0.01, Math.abs(b.y - a.y) / 2 + 0.01, 0, 0, Math.PI * 2);
      }
      ctx.stroke(path);
    }
    ctx.restore();
    s.markDrawn();
  }

  // ---- バケツ（塗りつぶし） ----
  //   押したところと同じような色（少しの違いは同じとみなす）で、つながっているところをペンの色・濃さで塗る
  //   線のふちのぼかし（なめらかにした部分）の下にも1ピクセルだけ回り込んで、すき間に白いふちが残らないようにする
  fill(t) {
    const s = t.target.surface, ctx = s.ctx, W = s.cw, H = s.ch;
    const p = s.uvToPx(t.hit.uv), sx = Math.max(0, Math.min(W - 1, Math.floor(p.x))), sy = Math.max(0, Math.min(H - 1, Math.floor(p.y)));
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    // ペンの色（#rrggbb）と濃さ
    const st = this.tools.state, hex = parseInt(String(st.color).replace('#', ''), 16);
    const FR = (hex >> 16) & 255, FG = (hex >> 8) & 255, FB = hex & 255, FA = Math.round(Math.max(0.02, Math.min(1, st.opacity ?? 1)) * 255);
    const i0 = (sy * W + sx) * 4, R0 = d[i0], G0 = d[i0 + 1], B0 = d[i0 + 2], A0 = d[i0 + 3];
    const TOL = 40;
    const same = i => {
      const a = d[i + 3];
      if (A0 < 16) return a < 16;                       // 何も描いていないところ（透明）から始めたとき
      return Math.abs(a - A0) <= TOL && Math.abs(d[i] - R0) <= TOL && Math.abs(d[i + 1] - G0) <= TOL && Math.abs(d[i + 2] - B0) <= TOL;
    };
    // すでに同じ色で、不透明に塗ってあるときは何もしない
    if (FA === 255 && A0 === 255 && Math.abs(R0 - FR) < 3 && Math.abs(G0 - FG) < 3 && Math.abs(B0 - FB) < 3) { sfx.error(); return; }
    // つながっているところを探す（行ごとに広げる方法）
    const mask = new Uint8Array(W * H);
    const stack = [sx, sy];
    let minX = sx, maxX = sx, minY = sy, maxY = sy;
    while (stack.length) {
      const y = stack.pop(), x0 = stack.pop();
      let x = x0;
      while (x >= 0 && !mask[y * W + x] && same((y * W + x) * 4)) x--;
      x++;
      let upOpen = false, downOpen = false;
      for (; x < W && !mask[y * W + x] && same((y * W + x) * 4); x++) {
        mask[y * W + x] = 1;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (y > 0) { const ok = !mask[(y - 1) * W + x] && same(((y - 1) * W + x) * 4); if (ok && !upOpen) { stack.push(x, y - 1); upOpen = true; } else if (!ok) upOpen = false; }
        if (y < H - 1) { const ok = !mask[(y + 1) * W + x] && same(((y + 1) * W + x) * 4); if (ok && !downOpen) { stack.push(x, y + 1); downOpen = true; } else if (!ok) downOpen = false; }
      }
    }
    // 1ピクセル外側（線のふち）：今ある色を上にして、その下に塗る
    const ring = new Uint8Array(W * H);
    for (let y = Math.max(0, minY - 1); y <= Math.min(H - 1, maxY + 1); y++) for (let x = Math.max(0, minX - 1); x <= Math.min(W - 1, maxX + 1); x++) {
      const k = y * W + x; if (mask[k]) continue;
      if ((x > 0 && mask[k - 1]) || (x < W - 1 && mask[k + 1]) || (y > 0 && mask[k - W]) || (y < H - 1 && mask[k + W])) ring[k] = 1;
    }
    const fa = FA / 255;
    const over = (i, topR, topG, topB, topA, botR, botG, botB, botA) => { // 上の色を下の色に重ねる（ふつうの重ね方）
      const a = topA + botA * (1 - topA);
      if (a <= 0) { d[i + 3] = 0; return; }
      d[i] = (topR * topA + botR * botA * (1 - topA)) / a; d[i + 1] = (topG * topA + botG * botA * (1 - topA)) / a; d[i + 2] = (topB * topA + botB * botA * (1 - topA)) / a; d[i + 3] = a * 255;
    };
    for (let y = Math.max(0, minY - 1); y <= Math.min(H - 1, maxY + 1); y++) for (let x = Math.max(0, minX - 1); x <= Math.min(W - 1, maxX + 1); x++) {
      const k = y * W + x, i = k * 4;
      if (mask[k]) over(i, FR, FG, FB, fa, d[i], d[i + 1], d[i + 2], d[i + 3] / 255);       // 塗る色を上に
      else if (ring[k]) over(i, d[i], d[i + 1], d[i + 2], d[i + 3] / 255, FR, FG, FB, fa); // ふちは今の色を上に
    }
    const rect = s.clampRect({ x: minX - 1, y: minY - 1, w: maxX - minX + 3, h: maxY - minY + 3 });
    s.snapshot();
    const before = s.snapshotRegion(rect);
    ctx.putImageData(img, 0, 0, rect.x, rect.y, rect.w, rect.h);
    const after = s.getRegion(rect);
    s.markDrawn();
    this.app.history.push({ undo: () => s.putRegion(before, rect), redo: () => s.putRegion(after, rect) });
    if (this.app.world) this.app.world.stats.strokes++;
    this.app.markDirty();
    sfx.paste();
  }

  commit() {
    const st = this.stroke;
    this.stroke = null;
    if (!st || !st.rect || st.rect.w <= 0 || st.rect.h <= 0) return;
    const s = st.surface, rect = st.rect;
    if (this.app.world && !this.eraser) this.app.world.stats.strokes++;
    const before = s.snapshotRegion(rect);
    const after = s.getRegion(rect);
    this.app.history.push({
      undo: () => s.putRegion(before, rect),
      redo: () => s.putRegion(after, rect),
    });
    s.markDrawn();
    this.app.markDirty();
  }
}

// ------------------------------------------------------------
class TextTool {
  constructor(app, tools) { this.app = app; this.tools = tools; }
  activate() {}
  deactivate() {}
  hover() {}
  move() {}
  up() {}
  cancel() {}
  down(ndc) {
    const t = this.app.pickAt(ndc);
    if (!t) return;
    if (t.target.type === 'door') { this.app.openDoorMenu(); return; }
    if (t.target.type !== 'surface') return;
    const target = { surface: t.target.surface, uv: t.hit.uv.clone(), point: t.hit.point.clone() };
    const camFwd = new THREE.Vector3();
    this.app.camera.getWorldDirection(camFwd);
    // VR ではパレットの文字入力（Quest のキーボードも使える）
    if (this.app.xr && this.app.xr.active) { this.app.xr.openText(text => this.place(target, text, camFwd)); return; }
    this.app.ui.openTextDialog(text => this.place(target, text, camFwd));
  }

  // 面の上での文字の回転（キャンバス座標、時計回り）
  textAngle(s, camFwd) {
    const n = s.worldNormal();
    const upWorld = Math.abs(n.y) > 0.7 ? camFwd.clone().setY(0).normalize() : new THREE.Vector3(0, 1, 0);
    if (upWorld.lengthSq() < 0.01) upWorld.set(0, 0, -1);
    const q = new THREE.Quaternion(); s.group.getWorldQuaternion(q);
    const local = upWorld.applyQuaternion(q.invert());
    return Math.atan2(local.x, local.y);
  }

  async place(target, text, camFwd) {
    text = (text || '').replace(/\s+$/, '');
    if (!text) return;
    const st = this.tools.state;
    const font = FONTS.find(f => f.id === st.font) || FONTS[0];
    try { await document.fonts.load(`${font.weight} 40px ${font.css}`, text); } catch { /* 無視 */ }
    if (st.textHQ) return this.placeObject(target, text, camFwd, font);

    const { surface: s, uv } = target;
    const p = s.uvToPx(uv);
    const ppm = s.pxPerMeter();
    const sizePx = Math.max(6, st.textSize / 100 * ppm);
    const ang = this.textAngle(s, camFwd);

    const ctx = s.ctx;
    ctx.save();
    ctx.font = `${font.weight} ${sizePx}px ${font.css}`;
    const lines = text.split('\n');
    const lh = sizePx * 1.3;
    const maxW = Math.max(...lines.map(l => ctx.measureText(l).width));
    ctx.restore();
    const r = Math.hypot(maxW / 2, lines.length * lh / 2) + sizePx * 0.4;
    const rect = s.clampRect({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 });
    if (rect.w <= 0 || rect.h <= 0) return;
    const before = s.getRegion(rect);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    ctx.font = `${font.weight} ${sizePx}px ${font.css}`;
    ctx.fillStyle = st.color;
    ctx.globalAlpha = st.opacity;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh));
    ctx.restore();
    s.markDrawn();
    const after = s.getRegion(rect);
    this.app.history.push({ undo: () => s.putRegion(before, rect), redo: () => s.putRegion(after, rect) });
    this.app.markDirty();
    sfx.paste();
    this.tools.resetSize('textSize');
  }

  // 高画質：文字だけの高解像度オブジェクトとして貼る（小さい文字もくっきり）
  async placeObject(target, text, camFwd, font) {
    const st = this.tools.state;
    let host = target.surface;
    if (host.kind === 'image') host = host.owner.host;
    if (!host || !this.app.world.surfaces.has(host.key)) return;
    const sizeM = st.textSize / 100;
    const lines = text.split('\n');
    const measure = document.createElement('canvas').getContext('2d');
    // 文字の高さが最低 160px になる解像度（最大 2048px に収める）
    let ppm = Math.max(host.pxPerMeter() * 2, 160 / sizeM);
    const layout = ppm => {
      const px = sizeM * ppm;
      measure.font = `${font.weight} ${px}px ${font.css}`;
      const maxW = Math.max(...lines.map(l => measure.measureText(l).width), px * 0.5);
      const pad = px * 0.25;
      return { px, lh: px * 1.3, w: Math.ceil(maxW + pad * 2), h: Math.ceil(lines.length * px * 1.3 + pad * 2 - px * 0.3) };
    };
    let L = layout(ppm);
    const big = Math.max(L.w, L.h);
    if (big > 2048) { ppm *= 2048 / big; L = layout(ppm); }
    const c = document.createElement('canvas');
    c.width = L.w; c.height = L.h;
    const ctx = c.getContext('2d');
    ctx.font = `${font.weight} ${L.px}px ${font.css}`;
    ctx.fillStyle = st.color;
    ctx.globalAlpha = st.opacity;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, L.w / 2, L.h / 2 + (i - (lines.length - 1) / 2) * L.lh));
    const src = c.toDataURL('image/png');
    const el = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const lp = host.worldToLocal(target.point);
    const w = this.app.world;
    const obj = await w.addImageFromElement({ src, el, host, x: lp.x, y: lp.y, rot: -this.textAngle(host, camFwd), w: L.w / ppm, h: L.h / ppm, isText: true });
    let bundle = null;
    this.app.history.push({
      undo: () => { bundle = w.removeObject(obj); this.tools.deselectIf(obj); },
      redo: () => { if (bundle) w.restoreObject(bundle); },
    });
    this.app.markDirty();
    sfx.paste();
    this.tools.resetSize('textSize');
  }
}

// ------------------------------------------------------------
function makeGhostMaterials(obj, opacity = 0.5) {
  obj.traverse(o => {
    if (o.isMesh) {
      const m = o.material.clone();
      m.transparent = true; m.opacity = opacity; m.depthWrite = false;
      o.material = m;
    }
  });
  disableRaycast(obj);
}

// 置き場所を探す
function findHost(app, hits, obj, mode) {
  for (let i = 0; i < hits.length; i++) {
    const { target } = hits[i];
    if (target.type === 'surface' && app.world.canHost(obj, target.surface)) return hits[i];
    // 小物：上に貼った画像・文字や、便箋・封筒のような薄い物は通り抜けて、その下の面に置く
    if (mode === 'first' && ((target.type === 'surface' && target.surface.kind === 'image') || (target.object && target.object.def && target.object.def.flat))) continue;
    if (mode === 'first') return null;
    // 床・壁・天井の家具は手前の物を通り抜けて探す。ただし壁を越えない
    if (target.type === 'surface' && target.surface.kind === 'room') return null;
    if (target.type === 'door') return null;
  }
  return null;
}

function autoRotation(app, host, mount) {
  if (mount === 'wall') return 0;
  const cam = new THREE.Vector3(); app.camera.getWorldDirection(cam);
  const d = cam.negate(); d.y = 0;
  if (d.lengthSq() < 1e-6) return 0;
  d.normalize();
  const q = new THREE.Quaternion(); host.group.getWorldQuaternion(q);
  const l = d.applyQuaternion(q.invert());
  const f0 = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(mountRotationX(mount), 0, 0));
  return snapAngle(Math.atan2(l.y, l.x) - Math.atan2(f0.y, f0.x));
}
function snapAngle(a) { return Math.round(a / ROT_STEP) * ROT_STEP; }

class FurnitureTool {
  constructor(app, tools) {
    this.app = app; this.tools = tools;
    this.ghost = null; this.ghostType = null; this.ghostTone = null;
    this.rotOffset = 0;
    this.valid = null;
  }
  activate() { this.app.ui.showCatalog(true); }
  deactivate() { this.removeGhost(); this.app.ui.showCatalog(false); }
  cancel() {}
  move() {}
  up() {}

  ensureGhost() {
    const st = this.tools.state;
    if (!st.furnitureType) { this.removeGhost(); return null; }
    if (this.ghost && this.ghostType === st.furnitureType && this.ghostTone === st.furnitureTone && this.ghostState === st.furnitureState && this.ghostDims === JSON.stringify(this.placeState() || null)) return this.ghost;
    this.removeGhost();
    const def = CATALOG_BY_ID[st.furnitureType];
    const built = buildModel(st.furnitureType, st.furnitureTone || def.tone, this.placeState() || {});
    this.ghostState = st.furnitureState;
    this.ghostDims = JSON.stringify(this.placeState() || null);
    const root = new THREE.Group();
    built.group.rotation.x = mountRotationX(def.mount);
    root.add(built.group);
    makeGhostMaterials(root, 0.55);
    this.ghost = root; this.ghostType = st.furnitureType; this.ghostTone = st.furnitureTone;
    this.ghostInfo = { kind: 'furniture', def, half: footprintHalf(def.mount, built.bounds), root: null };
    return root;
  }
  removeGhost() {
    if (this.ghost) { this.ghost.parent && this.ghost.parent.remove(this.ghost); this.ghost = null; }
    this.valid = null;
  }
  rotate(dir) { this.rotOffset += dir * ROT_STEP; sfx.click(); }
  // 置くときの状態（本棚から取り出したノート、置く前に決めたオブジェクトの寸法）
  placeState() {
    const st = this.tools.state;
    if (st.furnitureState) return st.furnitureState;
    const d = st.primDims[st.furnitureType];
    // ラグは置く前に柄を選べる（選んだ柄は次のラグにも使う）
    const vr = VARIANTS[st.furnitureType], pick = st.variants[st.furnitureType];
    if (vr && pick && pick !== Object.keys(vr.opts)[0]) return { ...(d ? { dims: { ...d } } : {}), [vr.key]: pick };
    return d ? { dims: { ...d } } : null;
  }
  // 置く前に寸法を変える（オブジェクト）
  resizeBefore(dim, dir) {
    const st = this.tools.state, type = st.furnitureType;
    if (!PRIM_DIMS[type]) return;
    const cur = primDims(type, { dims: st.primDims[type] || {} }), v = cur[dim];
    st.primDims[type] = { ...(st.primDims[type] || {}), [dim]: stepSize(v, dir) };
    this.removeGhost(); sfx.click();
    this.app.ui.updateToolPanel();
  }

  hover(ndc) {
    const g = this.ensureGhost();
    if (!g) return;
    const hits = this.app.pickAll(ndc);
    const mount = this.ghostInfo.def.mount;
    const h = findHost(this.app, hits, this.ghostInfo, mount === 'small' ? 'first' : 'pass');
    if (!h) { g.visible = false; this.valid = null; return; }
    const host = h.target.surface;
    const lp = host.worldToLocal(h.hit.point);
    const rot = autoRotation(this.app, host, mount) + this.rotOffset;
    const c = this.app.world.clampToHost(this.ghostInfo, host, lp.x, lp.y, rot, 1);
    if (g.parent !== host.group) host.group.add(g);
    g.position.set(c.x, c.y, 0.002);
    g.rotation.set(0, 0, rot);
    g.visible = true;
    this.valid = { host, x: c.x, y: c.y, rot };
  }

  down(ndc) {
    if (!this.tools.state.furnitureType) {
      const t = this.app.pickAt(ndc);
      if (t && t.target.type === 'door') this.app.openDoorMenu();
      return;
    }
    this.hover(ndc);
    this.place();
  }

  place() {
    const v = this.valid;
    if (!v) { sfx.error(); this.app.ui.toast('ここには置けません'); return; }
    const st = this.tools.state;
    const furn = this.app.world.addFurniture({ type: st.furnitureType, tone: st.furnitureTone, host: v.host, x: v.x, y: v.y, rot: v.rot, state: this.placeState() });
    if (!furn) return;
    const w = this.app.world;
    // 本棚から取り出したノート：置くのと同時に本棚から外す
    const from = st.fromShelf;
    const shelfOp = from ? this.app.notes.removeFromShelf(from.shelfId, from.noteId) : null;
    let bundle = null;
    this.app.history.push({
      undo: () => { bundle = w.removeObject(furn); this.tools.deselectIf(furn); if (shelfOp) shelfOp.undo(); },
      redo: () => { if (bundle) w.restoreObject(bundle); if (shelfOp) shelfOp.redo(); },
    });
    this.app.markDirty();
    sfx.place();
    if (furn.type === 'gramophone') this.app.chooseTrack(furn);
    // 置く前に決めたオブジェクトの寸法は、置いたら初期値に戻す
    if (st.primDims[furn.type]) { delete st.primDims[furn.type]; this.removeGhost(); this.app.ui.updateToolPanel(); }
    if (from) {
      st.furnitureType = null; st.furnitureState = null; st.fromShelf = null;
      this.removeGhost();
      this.tools.select('hand'); this.tools.setSelected(furn);
      this.app.ui.toast('ノートを置きました。タップすると読めます');
    } else if (isNoteType(furn.type)) this.app.notes.askTitle(furn);
    else if (furn.type === 'letter') this.app.letters.askWrite(furn);
    else if (furn.type === 'usbport') this.app.addons.openPort(furn);
  }
}

// ------------------------------------------------------------
class ImageTool {
  constructor(app, tools) { this.app = app; this.tools = tools; this.pending = null; this.ghost = null; this.valid = null; }
  activate() {
    this.app.ui.updateToolPanel();
  }

  // 付箋（色付きの紙）を貼る準備
  async sticky(color) {
    this._stickyColor = color;
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, 256, 256);
    const g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(0,0,0,0.06)'); g.addColorStop(0.18, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(255,255,255,0.08)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const src = c.toDataURL('image/jpeg', 0.92);
    const el = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    this.setPending({ src, el, aspect: 1, sticky: true, size: 0.12 });
    sfx.open();
  }
  deactivate() { this.removeGhost(); }
  cancel() {}
  move() {}
  up() {}

  async choose() {
    const file = await this.app.ui.pickFile('image/*');
    if (!file) return;
    try {
      this.app.ui.busy(true, '画像を読み込み中…');
      this.setPending(await prepareImage(file));
      sfx.open();
    } catch (e) {
      this.app.ui.toast(e.message || '画像を読み込めませんでした'); sfx.error();
    } finally { this.app.ui.busy(false); }
  }

  setPending(p) {
    this.removeGhost();
    this.pending = p;
    const tex = new THREE.Texture(p.el); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.7, depthWrite: false }));
    disableRaycast(m);
    this.ghost = m;
    this.app.ui.updateToolPanel();
  }

  removeGhost() {
    if (this.ghost) { this.ghost.parent && this.ghost.parent.remove(this.ghost); this.ghost.material.map.dispose(); this.ghost = null; }
    this.valid = null;
  }

  sizeFor(host) {
    const a = this.pending.aspect;
    const longest = Math.min(this.pending.size || this.tools.state.imageSize, Math.max(host.width, host.height) * 0.9);
    let w, h;
    if (a >= 1) { w = longest; h = longest / a; } else { h = longest; w = longest * a; }
    if (h > host.height * 0.95) { h = host.height * 0.95; w = h * a; }
    if (w > host.width * 0.95) { w = host.width * 0.95; h = w / a; }
    return { w, h };
  }

  hover(ndc) {
    if (!this.ghost) return;
    const hits = this.app.pickAll(ndc);
    const probe = { kind: 'image', w: 1, h: 1 };
    // 手前に貼ってある画像や文字は通り抜けて、その下の面に貼る
    const isImg = h => h.target.type === 'surface' && h.target.surface.kind === 'image';
    const k = hits.findIndex(h => !isImg(h));
    const h = findHost(this.app, hits, probe, 'first') || (k > 0 ? findHost(this.app, hits.slice(k), probe, 'first') : null);
    if (!h) { this.ghost.visible = false; this.valid = null; return; }
    const host = h.target.surface;
    const { w, h: hh } = this.sizeFor(host);
    probe.w = w; probe.h = hh;
    const lp = host.worldToLocal(h.hit.point);
    const c = this.app.world.clampToHost(probe, host, lp.x, lp.y, 0, 1);
    if (this.ghost.parent !== host.group) host.group.add(this.ghost);
    this.ghost.position.set(c.x, c.y, 0.02);
    this.ghost.scale.set(w, hh, 1);
    this.ghost.visible = true;
    this.valid = { host, x: c.x, y: c.y, w, h: hh };
  }

  down(ndc) {
    if (!this.pending) {
      const t = this.app.pickAt(ndc);
      if (t && t.target.type === 'door') { this.app.openDoorMenu(); return; }
      // VR ではパレットから写真や付箋を選ぶ
      if (this.app.xr && this.app.xr.active) { this.app.xr.notify('パレットで写真か付箋を選んでください'); return; }
      this.choose(); return;
    }
    this.hover(ndc);
    this.place();
  }

  async place() {
    const v = this.valid;
    if (!v || !this.pending) { sfx.error(); this.app.ui.toast('ここには貼れません'); return; }
    const p = this.pending;
    const w = this.app.world;
    const obj = await w.addImageFromElement({ src: p.src, el: p.el, host: v.host, x: v.x, y: v.y, rot: 0, w: v.w, h: v.h, isSticky: !!p.sticky });
    let bundle = null;
    this.app.history.push({
      undo: () => { bundle = w.removeObject(obj); this.tools.deselectIf(obj); },
      redo: () => { if (bundle) w.restoreObject(bundle); },
    });
    this.app.markDirty();
    sfx.paste();
    this.removeGhost();
    this.pending = null;
    if (!p.sticky) this.tools.resetSize('imageSize');
    this.tools.select('hand');
    this.tools.setSelected(obj);
    this.app.ui.toast(p.sticky ? '付箋を貼りました。ペンや文字で書き込めます' : '貼り付けました。ペンで上に描いたり、手ツールで動かせます');
    if (p.sticky) this.tools.select('pen');
  }
}

export async function prepareImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('画像を読み込めませんでした')); i.src = url; });
    const MAX = 2048;
    const sc = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const cw = Math.max(1, Math.round(img.naturalWidth * sc)), ch = Math.max(1, Math.round(img.naturalHeight * sc));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, cw, ch);
    const png = /png|gif|webp|svg/i.test(file.type);
    const src = png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
    const el = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    return { src, el, aspect: cw / ch };
  } finally { URL.revokeObjectURL(url); }
}

// ------------------------------------------------------------
class HandTool {
  constructor(app, tools) { this.app = app; this.tools = tools; this.drag = null; }
  activate() {}
  deactivate() { this.cancel(); this.tools.setHover(null); }
  cancel() { if (this.drag) this.up(); }

  resolve(t) {
    if (!t) return null;
    if (t.target.type === 'object') return t.target.object;
    if (t.target.type === 'surface' && t.target.surface.owner) return t.target.surface.owner;
    return null;
  }

  hover(ndc) {
    if (this.drag) return;
    if (this.app.hammer.active) { this.tools.setHover(null); return; } // スレッジハンマー：選ばない
    const t = this.app.pickAt(ndc);
    const obj = this.resolve(t);
    this.tools.setHover(obj && obj !== this.tools.selected ? obj : null);
    this.app.ui.setDoorHint(!!(t && t.target.type === 'door'));
  }

  // スマホ：この位置からドラッグで動かせるか
  canDragAt(ndc) {
    if (this.app.hammer.active) return false;
    const t = this.app.pickAt(ndc);
    const obj = this.resolve(t);
    return !!obj && obj === this.tools.selected;
  }

  // クリックした部分（扉・引き出し・ふた・明かり）の名前
  partAt(t, obj) {
    if (!t || !obj || obj.kind !== 'furniture' || t.target.type !== 'object') return null;
    let o = t.hit.object;
    while (o && o !== obj.root) {
      if (o.userData.partName) return o.userData.partName;
      o = o.parent;
    }
    return null;
  }

  togglePart(obj, part) {
    if (part === 'music') { this.app.music.toggle(obj); this.app.ui.onSelectionChange(obj); return; }
    const r = this.app.world.togglePart(obj, part);
    if (!r) return;
    if (r === 'light') (obj.state.light ? sfx.lightOn : sfx.lightOff).call(sfx);
    else (r === 'open' ? sfx.openDrawer : sfx.closeDrawer).call(sfx);
    this.app.markDirty();
    this.app.ui.onSelectionChange(obj);
  }

  tap(ndc, e = {}) {
    if (this.app.hammer.active) { this.app.hammer.strike(ndc); return; } // スレッジハンマーで叩く
    const t = this.app.pickAt(ndc);
    if (t && t.target.type === 'door') { this.app.openDoorMenu(); return; }
    const obj = this.resolve(t);
    // 複数選択：Shift＋クリック、またはスマホの「複数選択」中のタップ
    if (obj && (e.shiftKey || this.tools.multiMode)) { this.tools.toggleMulti(obj); return; }
    const part = this.partAt(t, obj);
    const was = obj && obj === this.tools.selected;
    if (obj && this.tools.isSelected(obj) && obj !== this.tools.selected) this.tools.makePrimary(obj);
    else if (obj !== this.tools.selected) { this.tools.setSelected(obj); if (obj && !part && !this.app.notes.isNoteThing(obj)) sfx.pick(); }
    // 水晶玉は、中に宮殿のレプリカが浮かぶ
    this.app.crystals.handleTap(obj);
    // エッグタイマーは時間を決める（鳴っていれば止める）
    if (this.app.timers.handleTap(obj)) return;
    // 便箋・封筒・郵便ポスト
    if (this.app.letters.handleTap(obj)) return;
    // USB の穴（アドオン）
    if (this.app.addons.handleTap(obj)) return;
    // ノートは開いて読む、本棚は中のノートを選ぶ
    if (this.app.notes.handleTap(obj, part)) return;
    if (part && part !== 'light') this.togglePart(obj, part);
    else if (was && this.app.monitors.isMonitor(obj)) { this.app.monitors.next(obj); sfx.click(); }
    else if (part) this.togglePart(obj, part);
  }

  down(ndc, e = {}) {
    if (this.app.hammer.active) { if (!ndc.ray) this.app.hammer.strike(ndc); return; } // スレッジハンマーで叩く（VR は振って叩く）
    const t = this.app.pickAt(ndc);
    if (t && t.target.type === 'door') { this.app.openDoorMenu(); return; }
    const obj = this.resolve(t);
    if (obj && (e.shiftKey || this.tools.multiMode)) { this.tools.toggleMulti(obj); return; }
    const was = !!obj && obj === this.tools.selected;
    if (obj && this.tools.isSelected(obj) && obj !== this.tools.selected) this.tools.makePrimary(obj);
    else if (obj !== this.tools.selected) { this.tools.setSelected(obj); if (obj) sfx.pick(); }
    if (!obj) return;
    const lp = obj.host.worldToLocal(t.hit.point);
    // 一緒に動かす物（選んでいるほかの物。ほかの選んだ物の上に載っている物は、載っている物ごと動く）
    const others = this.tools.moveSet().filter(o => o !== obj).map(o => ({
      obj: o, start: o.root.getWorldPosition(new THREE.Vector3()),
      before: { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale },
    }));
    this.drag = {
      obj, moved: false, startPoint: t.hit.point.clone(), part: this.partAt(t, obj), was,
      before: { host: obj.host, x: obj.x, y: obj.y, rot: obj.rot, scale: obj.scale },
      offset: { x: lp.x - obj.x, y: lp.y - obj.y }, offsetHost: obj.host,
      start: obj.root.getWorldPosition(new THREE.Vector3()), others,
    };
  }

  move(ndc) {
    const d = this.drag;
    if (!d) return;
    const hits = this.app.pickAll(ndc, d.obj.root);
    const mode = d.obj.kind === 'image' || (d.obj.def && d.obj.def.mount === 'small') ? 'first' : 'pass';
    const h = findHost(this.app, hits, d.obj, mode);
    if (!h) return;
    if (!d.moved && h.hit.point.distanceTo(d.startPoint) < 0.03) return;
    if (!d.moved) { d.moved = true; this.app.ui.setDragging(true); }
    const host = h.target.surface;
    const lp = host.worldToLocal(h.hit.point);
    const off = host === d.offsetHost ? d.offset : { x: 0, y: 0 };
    if (host !== d.offsetHost) d.offset = { x: 0, y: 0 }, d.offsetHost = host;
    this.app.world.attach(d.obj, host, lp.x - off.x, lp.y - off.y, d.obj.rot, d.obj.scale);
    // 選んでいるほかの物も、同じだけ動かす（それぞれの面の上で）
    if (d.others.length) {
      const delta = d.obj.root.getWorldPosition(new THREE.Vector3()).sub(d.start);
      for (const o of d.others) {
        const p = o.start.clone().add(delta), q = o.obj.host.worldToLocal(p);
        this.app.world.attach(o.obj, o.obj.host, q.x, q.y, o.obj.rot, o.obj.scale);
      }
    }
  }

  up() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    this.app.ui.setDragging(false);
    if (!d.moved) {
      // 選択中のモニターをもう一度クリック → 次の画面
      if (d.was && this.app.monitors.isMonitor(d.obj) && d.part !== 'music') { this.app.monitors.next(d.obj); sfx.click(); return; }
      this.app.crystals.handleTap(d.obj);
      if (this.app.timers.handleTap(d.obj)) return;
      if (this.app.letters.handleTap(d.obj)) return;
      if (this.app.addons.handleTap(d.obj)) return;
      if (this.app.notes.handleTap(d.obj, d.part)) return;
      if (d.part) this.togglePart(d.obj, d.part);
      return;
    }
    const o = d.obj;
    if (d.others.length) {
      const all = [{ obj: o, before: d.before }, ...d.others].map(m => ({ obj: m.obj, before: m.before, after: { host: m.obj.host, x: m.obj.x, y: m.obj.y, rot: m.obj.rot, scale: m.obj.scale } }));
      const w = this.app.world, put = (m, v) => w.attach(m.obj, v.host, v.x, v.y, v.rot, v.scale);
      this.app.history.push({ undo: () => all.forEach(m => put(m, m.before)), redo: () => all.forEach(m => put(m, m.after)) });
      this.app.markDirty();
    } else this.tools.pushTransform(o, d.before, { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale });
    sfx.place();
  }
}

// ------------------------------------------------------------
// 置く前に決める大きさの初期値（置いたら初期値に戻す：前に変えた大きさを次へ引き継がない）
export const SIZE_DEFAULTS = { textSize: 10, imageSize: 0.8 };
// 拡大・縮小の限度（置いたときの大きさに関係なく、いつも同じ）
const SCALE_LIMITS = { image: [0.01, 8], furniture: [0.3, 3], prim: [0.1, 10] }; // 画像・文字は長い辺の長さ（m）、家具は倍率
export const PRIM_LIMITS = [0.005, 10]; // オブジェクトの寸法（m）

// 複製するときの状態：曲は流さず、水飲み鳥・タイマーは新しい個体として始める
function copyState(st) {
  const c = JSON.parse(JSON.stringify({ ...st, track: null }));
  delete c.seed; delete c.drinks; delete c.timer; delete c.outgoing; delete c.delivered;
  return c;
}

export class Tools {
  constructor(app) {
    this.app = app;
    this.state = {
      color: PEN_COLORS[0].hex,
      penSize: 0.8,    // cm
      eraserSize: 6,   // cm
      opacity: 1,
      smoothing: settings.smoothing,
      shape: 'free',
      air: false,      // 浮遊モード（空中に描く）
      airDist: 1.0,    // 浮遊モード：目からの距離（m）
      textSize: 10,    // cm
      textHQ: true,    // 文字を高画質オブジェクトとして貼る
      font: 'gothic',
      imageSize: 0.8,  // m
      furnitureType: null,
      furnitureTone: null,
      furnitureState: null, // 本棚から取り出したノートなど、置くときの状態
      primDims: {},
      variants: {}, // 置く前に選んだ見た目の種類（ラグの柄・植物の種類）
      nudgeStep: 0.01,       // 位置の微調整の幅（m）          // 置く前に決めたオブジェクトの寸法（種類ごと。置いたら消える）
      fromShelf: null,
      furnitureMount: 'floor',
    };
    this.tools = {
      hand: new HandTool(app, this),
      pen: new StrokeTool(app, this, false),
      eraser: new StrokeTool(app, this, true),
      text: new TextTool(app, this),
      image: new ImageTool(app, this),
      furniture: new FurnitureTool(app, this),
    };
    this.current = 'hand';
    this.selected = null;
    this.hovered = null;
    this.selHelper = new THREE.BoxHelper(undefined, 0x4d8dff);
    this.selHelper.material.depthTest = false; this.selHelper.material.transparent = true; this.selHelper.renderOrder = 20;
    this.hovHelper = new THREE.BoxHelper(undefined, 0x9aa7b8);
    this.hovHelper.material.depthTest = false; this.hovHelper.material.transparent = true; this.hovHelper.material.opacity = 0.6; this.hovHelper.renderOrder = 19;
    disableRaycast(this.selHelper); disableRaycast(this.hovHelper);
    this.selHelper.visible = false; this.hovHelper.visible = false;
    this.multi = [];        // 一緒に選んでいる物（selected 以外）
    this.multiHelpers = [];
    this.multiMode = false; // スマホ：タップで選択に足す・外す
  }

  attachScene(scene) {
    this.scene = scene;
    for (const h of this.multiHelpers) scene.add(h);
    scene.add(this.selHelper, this.hovHelper);
    this.active.activate();
  }

  // 宮殿を出入りするときの初期化
  reset() {
    this.active.deactivate();
    this.selHelper.parent && this.selHelper.parent.remove(this.selHelper);
    this.hovHelper.parent && this.hovHelper.parent.remove(this.hovHelper);
    this.selected = null; this.hovered = null;
    this.multi = []; this.multiMode = false;
    for (const h of this.multiHelpers) h.parent && h.parent.remove(h);
    this.multiHelpers = [];
    this.selHelper.visible = false; this.hovHelper.visible = false;
    this.tools.image.pending = null;
    this.current = 'hand';
  }

  get active() { return this.tools[this.current]; }

  select(name) {
    if (!this.tools[name]) return;
    if (name === this.current) {
      if (name === 'image') this.tools.image.choose();
      return;
    }
    this.active.deactivate();
    this.current = name;
    if (name !== 'hand') this.setSelected(null);
    this.active.activate();
    this.app.ui.onToolChange(name);
    sfx.tool();
  }

  cycle(dir) {
    const i = TOOL_ORDER.indexOf(this.current);
    this.select(TOOL_ORDER[(i + dir + TOOL_ORDER.length) % TOOL_ORDER.length]);
  }

  // 選ぶ。グループに入っている物なら、グループ全体を選ぶ
  setSelected(obj, keepMulti = false) {
    this.selected = obj;
    if (!obj) { this.multi = []; this.multiMode = false; }
    else if (!keepMulti) this.multi = this.groupMembers(obj).filter(o => o !== obj);
    if (obj) { this.selHelper.setFromObject(obj.root); this.selHelper.visible = true; }
    else this.selHelper.visible = false;
    this.refreshMultiHelpers();
    if (this.hovered === obj) this.setHover(null);
    this.app.ui.onSelectionChange(obj);
  }
  deselectIf(obj) {
    if (this.selected === obj) {
      const rest = this.multi.filter(o => o !== obj);
      this.multi = rest.slice(1);
      this.setSelected(rest[0] || null, true);
    } else if (this.multi.includes(obj)) { this.multi = this.multi.filter(o => o !== obj); this.refreshMultiHelpers(); this.app.ui.onSelectionChange(this.selected); }
  }
  get selection() { return this.selected ? [this.selected, ...this.multi] : []; }
  isSelected(o) { return !!o && (o === this.selected || this.multi.includes(o)); }
  makePrimary(o) {
    if (!this.isSelected(o) || o === this.selected) return;
    this.multi = [this.selected, ...this.multi.filter(x => x !== o)];
    this.setSelected(o, true);
  }
  // 選択に足す・外す（グループの物はまとめて）
  toggleMulti(o) {
    const members = this.groupMembers(o);
    if (!this.selected) { this.setSelected(o); sfx.pick(); return; }
    if (this.isSelected(o)) {
      const rest = this.selection.filter(x => !members.includes(x));
      this.multi = rest.slice(1);
      this.setSelected(rest[0] || null, true);
      sfx.click();
    } else {
      for (const m of members) if (!this.isSelected(m)) this.multi.push(m);
      this.refreshMultiHelpers();
      this.app.ui.onSelectionChange(this.selected);
      sfx.pick();
    }
  }
  // 選んでいる物の上に載っている物も、まとめて選ぶ
  selectContents() {
    const w = this.app.world, add = [];
    for (const o of this.selection) for (const c of w.collectTree(o)) if (!this.isSelected(c) && !add.includes(c)) add.push(c);
    if (!add.length) { this.app.ui.toast('上に載っている物はありません', 1500); return; }
    this.multi.push(...add);
    this.refreshMultiHelpers();
    this.app.ui.onSelectionChange(this.selected);
    this.app.ui.toast(`上に載っている ${add.length} 個も選びました`, 1600);
    sfx.pick();
  }
  // グループ
  groupOf(o) { return o.kind === 'furniture' ? (o.state && o.state.group) || null : o.group || null; }
  setGroupId(o, id) { if (o.kind === 'furniture') { if (id) o.state.group = id; else delete o.state.group; } else o.group = id || null; }
  groupMembers(o) {
    const g = this.groupOf(o), w = this.app.world;
    if (!g || !w) return [o];
    return [...w.furniture.values(), ...w.images.values()].filter(x => this.groupOf(x) === g);
  }
  groupSelected() {
    const sel = this.selection;
    if (sel.length < 2) { this.app.ui.toast('2つ以上選んでからグループにしてください（Shift＋クリック／複数選択）'); return; }
    const id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const before = sel.map(o => this.groupOf(o));
    sel.forEach(o => this.setGroupId(o, id));
    this.app.history.push({ undo: () => sel.forEach((o, i) => this.setGroupId(o, before[i])), redo: () => sel.forEach(o => this.setGroupId(o, id)) });
    this.app.markDirty(); sfx.paste();
    this.app.ui.onSelectionChange(this.selected);
    this.app.ui.toast(`${sel.length} 個をグループにしました。1つ選ぶとまとめて選ばれます`);
  }
  ungroupSelected() {
    const sel = this.selection.filter(o => this.groupOf(o));
    if (!sel.length) return;
    const before = sel.map(o => this.groupOf(o));
    sel.forEach(o => this.setGroupId(o, null));
    this.app.history.push({ undo: () => sel.forEach((o, i) => this.setGroupId(o, before[i])), redo: () => sel.forEach(o => this.setGroupId(o, null)) });
    this.app.markDirty(); sfx.click();
    this.app.ui.onSelectionChange(this.selected);
    this.app.ui.toast('グループを解除しました', 1500);
  }
  // 動かす・消す・写すとき：ほかの選んだ物の上に載っている物は、載っている物ごと扱うので除く
  moveSet() {
    const w = this.app.world, sel = this.selection;
    return sel.filter(o => !sel.some(p => p !== o && w.collectTree(p).includes(o)));
  }
  refreshMultiHelpers() {
    while (this.multiHelpers.length > this.multi.length) { const h = this.multiHelpers.pop(); h.parent && h.parent.remove(h); }
    while (this.multiHelpers.length < this.multi.length) {
      const h = new THREE.BoxHelper(undefined, 0x7fb0ff);
      h.material.depthTest = false; h.material.transparent = true; h.material.opacity = 0.8; h.renderOrder = 20;
      disableRaycast(h);
      if (this.scene) this.scene.add(h);
      this.multiHelpers.push(h);
    }
    this.multi.forEach((o, i) => { this.multiHelpers[i].setFromObject(o.root); this.multiHelpers[i].visible = true; });
  }

  setHover(obj) {
    if (this.hovered === obj) return;
    this.hovered = obj;
    if (obj) { this.hovHelper.setFromObject(obj.root); this.hovHelper.visible = true; }
    else this.hovHelper.visible = false;
  }

  update() {
    if (this.multi.length) {
      const alive = this.multi.filter(o => o.root.parent);
      if (alive.length !== this.multi.length) { this.multi = alive; this.refreshMultiHelpers(); }
      this.multi.forEach((o, i) => this.multiHelpers[i] && this.multiHelpers[i].setFromObject(o.root));
    }
    if (this.selected) {
      if (!this.selected.root.parent) { this.setSelected(null); return; }
      this.selHelper.setFromObject(this.selected.root);
    }
    if (this.hovered) {
      if (!this.hovered.root.parent) this.setHover(null);
      else this.hovHelper.setFromObject(this.hovered.root);
    }
  }

  pushTransform(obj, before, after) {
    const w = this.app.world;
    this.app.history.push({
      undo: () => w.attach(obj, before.host, before.x, before.y, before.rot, before.scale),
      redo: () => w.attach(obj, after.host, after.x, after.y, after.rot, after.scale),
    });
    this.app.markDirty();
  }

  // ---- 選択中の物の操作 ----
  rotateSelected(dir) {
    const o = this.selected; if (!o) return;
    if (this.multi.length) { this.rotateGroup(dir); return; }
    const before = { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale };
    this.app.world.attach(o, o.host, o.x, o.y, snapAngle(o.rot + dir * ROT_STEP), o.scale);
    this.pushTransform(o, before, { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale });
    sfx.click();
  }

  scaleSelected(factor) {
    const o = this.selected; if (!o) return;
    let lo, hi;
    if (o.kind === 'image') {
      // 画像・文字：長い辺の長さで決める（置いたときの大きさに関係なく同じ範囲）
      const side = Math.max(o.w, o.h), [a, b] = SCALE_LIMITS.image;
      lo = a / side; hi = b / side;
    } else [lo, hi] = o.def.prim ? SCALE_LIMITS.prim : SCALE_LIMITS.furniture;
    const ns = Math.max(lo, Math.min(hi, o.scale * factor));
    if (Math.abs(ns - o.scale) < 1e-4) return;
    const before = { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale };
    this.app.world.attach(o, o.host, o.x, o.y, o.rot, ns);
    this.pushTransform(o, before, { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale });
    sfx.click();
  }

  deleteSelected() {
    const o = this.selected; if (!o) return;
    const w = this.app.world;
    if (this.multi.length) {
      // まとめて削除（ほかの物の上に載っている物は、載っている物ごと消える）
      const roots = this.moveSet();
      let bundles = roots.map(r => w.removeObject(r));
      this.setSelected(null);
      this.app.history.push({
        undo: () => bundles.slice().reverse().forEach(b => w.restoreObject(b)),
        redo: () => { bundles = roots.map(r => w.removeObject(r)); roots.forEach(r => this.deselectIf(r)); },
      });
      this.app.markDirty(); sfx.remove();
      this.app.ui.toast(`${roots.length} 個を削除しました`, 1500);
      return;
    }
    let bundle = w.removeObject(o);
    this.setSelected(null);
    this.app.history.push({
      undo: () => { w.restoreObject(bundle); },
      redo: () => { bundle = w.removeObject(o); this.deselectIf(o); },
    });
    this.app.markDirty();
    sfx.remove();
  }

  // 置いたあと：大きさの設定を初期値に戻す
  resetSize(key) {
    if (this.state[key] === SIZE_DEFAULTS[key]) return;
    this.state[key] = SIZE_DEFAULTS[key];
    this.app.ui.updateToolPanel();
  }

  // 浮遊モードの切り替え（ペンのとき）
  toggleAir() {
    const st = this.state;
    st.air = !st.air;
    if (this.current !== 'pen') this.select('pen');
    this.tools.pen.cursor.visible = false;
    sfx.tool();
    this.app.ui.updateToolPanel();
    this.app.ui.toast(st.air ? '浮遊モード：空中に描きます（壁や家具には描きません）' : '浮遊モードを終えました', 1800);
  }

  // まとめて回転：選んだ物全体の中心を軸に、上下の軸のまわりで回す
  //   床や天板など上向きの面に置いた物は向きも回す。壁などの物は位置だけ回る
  rotateGroup(dir) {
    const w = this.app.world, set = this.moveSet(), a = dir * ROT_STEP;
    const pos = set.map(o => o.root.getWorldPosition(new THREE.Vector3()));
    const c = pos.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / pos.length);
    const items = set.map((o, i) => {
      const before = { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale };
      const d = pos[i].clone().sub(c).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      const q = o.host.worldToLocal(c.clone().add(d));
      const n = new THREE.Vector3(0, 0, 1).transformDirection(o.host.group.matrixWorld);
      const up = n.y > 0.9;
      return { o, before, after: { host: o.host, x: q.x, y: q.y, rot: up ? snapAngle(o.rot + a) : o.rot, scale: o.scale } };
    });
    const put = v => items.forEach(m => w.attach(m.o, v === 'b' ? m.before.host : m.after.host, v === 'b' ? m.before.x : m.after.x, v === 'b' ? m.before.y : m.after.y, v === 'b' ? m.before.rot : m.after.rot, m.o.scale));
    put('a');
    this.app.history.push({ undo: () => put('b'), redo: () => put('a') });
    this.app.markDirty();
    sfx.click();
  }

  // ---- 位置の微調整：画面で見た向き（左右・上下）に、置いた面の上で少しずつ動かす ----
  nudgeSelected(sx, sy) {
    const w = this.app.world, set = this.moveSet();
    if (!set.length) return;
    const step = this.state.nudgeStep || 0.01;
    const cam = this.app.camera, q = new THREE.Quaternion(); cam.getWorldQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const items = set.map(o => {
      const before = { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale };
      const n = new THREE.Vector3(0, 0, 1).transformDirection(o.host.group.matrixWorld);
      // 床や天板：画面の上＝奥。壁など：画面の上＝上
      let up = Math.abs(n.y) > 0.7 ? new THREE.Vector3(0, 0, -1).applyQuaternion(q).setY(0) : new THREE.Vector3(0, 1, 0);
      if (up.lengthSq() < 1e-6) up = new THREE.Vector3(0, 1, 0);
      const dir = right.clone().multiplyScalar(sx).addScaledVector(up.normalize(), sy);
      dir.addScaledVector(n, -dir.dot(n)); // 面にそった向きだけ
      if (dir.lengthSq() < 1e-8) return null;
      dir.normalize().multiplyScalar(step);
      const p = o.root.getWorldPosition(new THREE.Vector3()).add(dir), lp = o.host.worldToLocal(p);
      return { o, before, after: { host: o.host, x: lp.x, y: lp.y, rot: o.rot, scale: o.scale } };
    }).filter(Boolean);
    const put = k => items.forEach(m => w.attach(m.o, m[k].host, m[k].x, m[k].y, m[k].rot, m[k].scale));
    put('after');
    this.app.history.push({ undo: () => put('before'), redo: () => put('after') });
    this.app.markDirty();
    sfx.hover();
  }

  // ---- ネームプレートの文字・額縁の写真・ラグの柄（手ツールのオプション） ----
  async setPlateText(o) {
    const t = await this.app.ui.prompt('プレートの文字', 'プレートに書く文字を入れてください。プレートに収まる大きさに自動で合わせます。', o.state.plateText || '', '決定');
    if (t === null || t === undefined) return;
    this.setPose(o, { plateText: t.trim() ? t.trim().slice(0, 40) : null }, true);
    sfx.paste();
  }
  async choosePhoto(o) {
    const file = await this.app.ui.pickFile('image/*');
    if (!file) return;
    try {
      this.app.ui.busy(true, '写真を読み込み中…');
      const p = await prepareImage(file);
      this.setPose(o, { photo: { src: p.src, aspect: p.aspect, fit: (o.state.photo && o.state.photo.fit) || 'cover' } }, true);
      sfx.paste();
    } catch (e) { this.app.ui.toast(e.message || '写真を読み込めませんでした'); sfx.error(); }
    finally { this.app.ui.busy(false); }
  }
  setPhotoFit(o, fit) { if (o.state.photo) { this.setPose(o, { photo: { ...o.state.photo, fit } }, true); sfx.click(); } }
  removePhoto(o) { this.setPose(o, { photo: null }, true); sfx.remove(); }
  setRugPattern(o, pattern) { this.setVariant(o, pattern); }
  // オブジェクト（自作用の図形）の当たり判定のオン・オフ（元に戻せる）
  //   体がめり込んでいるときはオンにできない（押し出されて、壁の外などへ飛ばされないように）
  setCollide(o, on) {
    if (!o || o.kind !== 'furniture' || !o.def.prim) return;
    const w = this.app.world;
    const blocked = () => {
      const b = w.colliderOf(o, true);
      if (b && this.app.player.overlaps(b)) {
        sfx.error();
        this.app.ui.toast('体がこのオブジェクトにめり込んでいるので、当たり判定をオンにできません。少し離れてからオンにしてください', 3600);
        return true;
      }
      return false;
    };
    if (on && blocked()) return false;
    const apply = v => {
      if (!w.furniture.has(o.id)) return;
      if (!v && blocked()) return; // 元に戻す・やり直すでオンに戻るときも同じ
      const st = { ...o.state }; if (v) st.noCollide = true; else delete st.noCollide;
      o.state = st; w._colliders = null; w.dirty = true;
      if (this.selected === o) this.app.ui.onSelectionChange(o);
    };
    const off = !on;
    if (!!o.state.noCollide === off) return true;
    apply(off);
    this.app.history.push({ undo: () => apply(!off), redo: () => apply(off) });
    this.app.markDirty();
    sfx.click();
    this.app.ui.toast(on ? '当たり判定をオンにしました' : '当たり判定をオフにしました（通り抜けられます）', 1600);
    return true;
  }
  setVariant(o, v) { const vr = VARIANTS[o.type]; if (!vr) return; this.setPose(o, { [vr.key]: v === Object.keys(vr.opts)[0] ? null : v }, true); sfx.color(); }

  // ---- 角度・高さ（空中に固定）・寸法 ----
  // 状態の一部を変えて置き直す（元に戻せる）
  setPose(o, patch, rebuild = false) {
    const w = this.app.world;
    const keys = Object.keys(patch);
    const before = Object.fromEntries(keys.map(k => [k, o.state[k] === undefined ? null : JSON.parse(JSON.stringify(o.state[k]))]));
    const apply = v => {
      if (!w.furniture.has(o.id)) return;
      const st = { ...o.state };
      for (const [k, val] of Object.entries(v)) { if (val === null) delete st[k]; else st[k] = val; }
      if (rebuild) w.setState(o, st); else o.state = st;
      w.attach(o, o.host, o.x, o.y, o.rot, o.scale);
      if (this.selected === o) this.app.ui.onSelectionChange(o);
    };
    apply(patch);
    this.app.history.push({ undo: () => apply(before), redo: () => apply(patch) });
    this.app.markDirty();
  }
  tiltSelected(axis, dir) {
    const o = this.selected; if (!o || o.kind !== 'furniture') return;
    const k = axis === 'x' ? 'tiltX' : 'tiltY';
    let v = snapAngle((o.state[k] || 0) + dir * ROT_STEP);
    if (v > Math.PI) v -= Math.PI * 2; if (v < -Math.PI) v += Math.PI * 2;
    this.setPose(o, { [k]: Math.abs(v) < 1e-6 ? 0 : v }); sfx.click();
  }
  liftSelected(dir) {
    const o = this.selected; if (!o || o.kind !== 'furniture') return;
    const v = Math.max(0, Math.min(3, Math.round(((o.state.lift || 0) + dir * 0.05) * 100) / 100));
    this.setPose(o, { lift: v }); sfx.click();
  }
  resetPoseSelected() {
    const o = this.selected; if (!o || o.kind !== 'furniture') return;
    this.setPose(o, { tiltX: 0, tiltY: 0, lift: 0 }); sfx.click();
  }
  resizeSelected(dim, dir) {
    const o = this.selected; if (!o || o.kind !== 'furniture' || !PRIM_DIMS[o.type]) return;
    const cur = primDims(o.type, o.state), v = cur[dim];
    const nv = stepSize(v, dir);
    if (o.type === 'ring' && dim === 'h' && nv > cur.w * 0.45) return;
    const dims = { ...((o.state && o.state.dims) || {}), [dim]: nv };
    this.setPose(o, { dims }, true); sfx.click();
  }

  cycleTone() {
    const o = this.selected; if (!o || o.kind !== 'furniture') return;
    const prev = o.tone;
    const keys = tonesFor(o.def);
    if (!keys.length) return;
    const next = keys[(keys.indexOf(prev) + 1) % keys.length];
    this.setToneSelected(next);
  }

  setToneSelected(tone) {
    const o = this.selected; if (!o || o.kind !== 'furniture' || o.tone === tone) return;
    const prev = o.tone, w = this.app.world;
    w.setTone(o, tone);
    this.app.history.push({ undo: () => w.setTone(o, prev), redo: () => w.setTone(o, tone) });
    this.app.markDirty();
    this.app.ui.onSelectionChange(o);
    sfx.color();
  }

  // コピー：選んでいる物を覚えておく（消しても貼り付けられるよう、中身ごと写しておく）
  copySelected() {
    const o = this.selected;
    if (!o) { this.app.ui.toast('コピーする物を手ツールで選んでください', 1800); return; }
    if (o.kind === 'image') {
      this.clipboard = { kind: 'image', isText: o.isText, isSticky: o.isSticky, src: o.src, w: o.w, h: o.h, rot: o.rot, scale: o.scale, draw: o.surface.hasContent ? o.surface.canvas.toDataURL() : null };
    } else {
      const draws = {};
      for (const [n, sf] of Object.entries(o.surfaces)) if (sf.hasContent) draws[n] = sf.canvas.toDataURL();
      this.clipboard = { kind: 'furniture', type: o.type, tone: o.tone, rot: o.rot, scale: o.scale, state: copyState(o.state), draws };
    }
    sfx.pick();
    this.app.ui.toast('コピーしました。Ctrl+V で照準（カーソル）の場所に貼り付けます', 2000);
  }

  // 貼り付け：照準（カーソル）が指している場所に置く
  async paste(ndc) {
    const c = this.clipboard;
    if (!c) { this.app.ui.toast('先にコピー（Ctrl+C）してください', 1600); return; }
    const w = this.app.world;
    const probe = c.kind === 'image' ? { kind: 'image', w: c.w, h: c.h } : { kind: 'furniture', def: CATALOG_BY_ID[c.type] };
    const hits = this.app.pickAll(ndc);
    const mode = c.kind === 'image' || probe.def.mount === 'small' ? 'first' : 'pass';
    const isImg = h => h.target.type === 'surface' && h.target.surface.kind === 'image';
    const k = hits.findIndex(h => !isImg(h));
    const h = findHost(this.app, hits, probe, mode) || (c.kind === 'image' && k > 0 ? findHost(this.app, hits.slice(k), probe, mode) : null);
    if (!h) { sfx.error(); this.app.ui.toast('ここには貼り付けられません'); return; }
    const host = h.target.surface, lp = host.worldToLocal(h.hit.point);
    let copy;
    if (c.kind === 'image') {
      copy = await w.addImage({ isText: c.isText, isSticky: c.isSticky, src: c.src, host, x: lp.x, y: lp.y, rot: c.rot, w: c.w, h: c.h, scale: c.scale, draw: c.draw });
    } else {
      copy = w.addFurniture({ type: c.type, tone: c.tone, host, x: lp.x, y: lp.y, rot: c.rot, scale: c.scale, state: c.state });
      for (const [n, d] of Object.entries(c.draws || {})) if (copy.surfaces[n]) await copy.surfaces[n].loadData(d);
    }
    let bundle = null;
    this.app.history.push({
      undo: () => { bundle = w.removeObject(copy); this.deselectIf(copy); },
      redo: () => { if (bundle) w.restoreObject(bundle); },
    });
    this.setSelected(copy);
    this.app.markDirty();
    sfx.place();
  }

  // まとめて複製：選んだ物と、その上に載っている物ごと写す（グループは新しいグループになる）
  async duplicateMany() {
    const w = this.app.world, roots = this.moveSet();
    const surfMap = new Map(), groupMap = new Map(), copies = [];
    const newGroup = g => { if (!g) return null; if (!groupMap.has(g)) groupMap.set(g, 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)); return groupMap.get(g); };
    const copyOne = async (o, isRoot) => {
      const host = surfMap.get(o.host.key) || o.host;
      const dx = isRoot ? Math.min(0.6, o.host.width * 0.12) : 0, dy = isRoot ? -Math.min(0.6, o.host.height * 0.12) : 0;
      let c;
      if (o.kind === 'image') {
        c = await w.addImage({ isText: o.isText, isSticky: o.isSticky, src: o.src, host, x: o.x + dx, y: o.y + dy, rot: o.rot, w: o.w, h: o.h, scale: o.scale, draw: o.surface.hasContent ? o.surface.canvas.toDataURL() : null });
        if (o.group) c.group = newGroup(o.group);
        surfMap.set(o.surface.key, c.surface);
      } else {
        const state = copyState(o.state);
        if (state.group) state.group = newGroup(state.group);
        c = w.addFurniture({ type: o.type, tone: o.tone, host, x: o.x + dx, y: o.y + dy, rot: o.rot, scale: o.scale, state });
        for (const [n, sf] of Object.entries(o.surfaces)) {
          if (!c.surfaces[n]) continue;
          surfMap.set(sf.key, c.surfaces[n]);
          if (sf.hasContent) { c.surfaces[n].ctx.drawImage(sf.canvas, 0, 0); c.surfaces[n].markDrawn(); }
        }
      }
      return c;
    };
    const all = [];
    for (const r of roots) {
      const tree = w.collectTree(r); // 親が先に並ぶ
      for (let i = 0; i < tree.length; i++) { const c = await copyOne(tree[i], i === 0); all.push(c); if (i === 0) copies.push(c); }
    }
    let bundles = null;
    this.app.history.push({
      undo: () => { bundles = copies.map(c => w.removeObject(c)); copies.forEach(c => this.deselectIf(c)); },
      redo: () => { if (bundles) bundles.forEach(b => w.restoreObject(b)); },
    });
    // 写した物（上に載っている物も含めて）を選んだ状態にする
    const sel = all.filter(c => this.selection.length > 0);
    this.multi = sel.slice(1);
    this.setSelected(sel[0], true);
    this.app.markDirty(); sfx.place();
    this.app.ui.toast(`${all.length} 個をまとめて複製しました`, 1600);
  }

  async duplicateSelected() {
    const o = this.selected; if (!o) return;
    if (this.multi.length) return this.duplicateMany();
    const w = this.app.world;
    const dx = Math.min(0.3, o.host.width * 0.1), dy = -Math.min(0.3, o.host.height * 0.1);
    let copy;
    if (o.kind === 'image') {
      copy = await w.addImage({ isText: o.isText, isSticky: o.isSticky, src: o.src, host: o.host, x: o.x + dx, y: o.y + dy, rot: o.rot, w: o.w, h: o.h, scale: o.scale, draw: o.surface.hasContent ? o.surface.canvas.toDataURL() : null });
    } else {
      copy = w.addFurniture({ type: o.type, tone: o.tone, host: o.host, x: o.x + dx, y: o.y + dy, rot: o.rot, scale: o.scale, state: copyState(o.state) });
      for (const [n, s] of Object.entries(o.surfaces)) {
        if (s.hasContent && copy.surfaces[n]) { copy.surfaces[n].ctx.drawImage(s.canvas, 0, 0); copy.surfaces[n].markDrawn(); }
      }
    }
    let bundle = null;
    this.app.history.push({
      undo: () => { bundle = w.removeObject(copy); this.deselectIf(copy); },
      redo: () => { if (bundle) w.restoreObject(bundle); },
    });
    this.setSelected(copy);
    this.app.markDirty();
    sfx.place();
  }

  clearSelectedDrawing() {
    const o = this.selected; if (!o) return;
    const surfs = o.kind === 'image' ? [o.surface] : Object.values(o.surfaces);
    const items = surfs.filter(s => s.hasContent).map(s => {
      const rect = { x: 0, y: 0, w: s.cw, h: s.ch };
      return { s, rect, before: s.getRegion(rect) };
    });
    if (!items.length) return;
    for (const it of items) it.s.clear();
    this.app.history.push({
      undo: () => items.forEach(it => it.s.putRegion(it.before, it.rect)),
      redo: () => items.forEach(it => it.s.clear()),
    });
    this.app.markDirty();
    sfx.remove();
  }
}

function union(a, b) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

// オブジェクトの寸法を1段階変える（小さいときは細かく、大きいときは大きく）
export function stepSize(v, dir) {
  const step = v < 0.02 ? 0.002 : v < 0.1 ? 0.01 : v < 0.5 ? 0.05 : v < 2 ? 0.1 : 0.25;
  const nv = Math.round((v + dir * step) * 1000) / 1000;
  return Math.max(PRIM_LIMITS[0], Math.min(PRIM_LIMITS[1], nv));
}
