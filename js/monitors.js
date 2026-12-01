// モニターの画面：その宮殿の情報や統計を映す
import * as THREE from './lib/three.module.min.js';
import { TRACKS } from './music.js';
import { buses } from './audio.js';
import { MOUNT_NAMES } from './furniture.js';
import { settings } from './settings.js';
import { birdLook, colorOf, birdPeriod, SIP_ML, BIRD_KINDS } from './bird.js';

export const MONITOR_TYPES = new Set(['monitor', 'wallmonitor', 'wallmonitorL']);
export const PAGES = [
  { id: 'auto', name: '自動' },
  { id: 'overview', name: '概要' },
  { id: 'furniture', name: '家具' },
  { id: 'drawing', name: '描画' },
  { id: 'clock', name: '時計' },
  { id: 'wave', name: '波形' },
  { id: 'birds', name: '水飲み鳥' },
];
const CYCLE = ['overview', 'furniture', 'drawing', 'clock', 'wave', 'birds'];
const BIRD_PER_PAGE = 5, BIRD_PAGE_SEC = 6;
const WAVE_FPS = 30;
const AUTO_SEC = 9;
const ROOM_LABELS = { floor: '床', ceiling: '天井', wall_n: '正面の壁', wall_s: 'ドアの壁', wall_w: '左の壁', wall_e: '右の壁' };
const FONT = '"Zen Kaku Gothic New", "Hiragino Sans", "Noto Sans JP", sans-serif';
const C = { bg: '#14161a', panel: '#1d2026', line: '#2a2e36', text: '#f2f3f5', sub: '#8b909a', accent: '#5b9bff', warm: '#f2b632', green: '#6fcf6a' };

export class Monitors {
  constructor(app) {
    this.app = app;
    this.screens = new Map(); // furn.id → { canvas, ctx, tex, mesh }
    this.t = 0;
    this.lastDraw = 0;
    this.statsCache = null;
    this.inkCache = new Map(); // surface.key → { version, ratio }
  }

  isMonitor(f) { return !!f && f.kind === 'furniture' && MONITOR_TYPES.has(f.type); }

  // ページ（auto のときは時間で切り替わる）
  pageOf(f) {
    const p = f.state.monitorPage || 'auto';
    if (p !== 'auto') return p;
    // 自動：水飲み鳥のページは、全員の順位が見られるだけの時間を取る（鳥がいなければとばす）
    const n = this.birds().length;
    const list = CYCLE.filter(c => c !== 'birds' || n > 0);
    const dur = c => c === 'birds' ? Math.max(AUTO_SEC, Math.ceil(n / BIRD_PER_PAGE) * BIRD_PAGE_SEC) : AUTO_SEC;
    const total = list.reduce((a, c) => a + dur(c), 0);
    let tt = (this.t + (f.state.autoOffset || 0) * AUTO_SEC) % total;
    for (const c of list) { if (tt < dur(c)) { this.autoLocal = tt; return c; } tt -= dur(c); }
    return list[0];
  }
  // 水飲み鳥（飲んだ量の多い順）。名前がなければ置いた順に番号
  birds() {
    const w = this.app.world;
    if (!w) return [];
    const all = [...w.furniture.values()].filter(f => f.type === 'drinkingbird');
    return all.map((f, i) => ({ f, i, look: birdLook(f.state), name: (f.state.bird && f.state.bird.name) || `水飲み鳥 ${i + 1}`, drinks: f.state.drinks || 0 }))
      .sort((a, b) => b.drinks - a.drinks || a.i - b.i);
  }
  setPage(f, page) { f.state.monitorPage = page; this.app.markDirty(); this.drawAll(true); }
  next(f) {
    const cur = this.pageOf(f);
    f.state.monitorPage = CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];
    this.app.markDirty();
    this.drawAll(true);
  }

  update(dt) {
    const w = this.app.world;
    if (!w) return;
    this.t += dt;
    w.stats.timeMs += dt * 1000;
    if (this.t - this.lastDraw >= 1) { this.drawAll(false); return; }
    // 波形のページだけは、なめらかに動くよう頻繁に描き直す
    if (settings.animation === 'full' && this.t - (this.lastWave || 0) >= 1 / WAVE_FPS) {
      this.lastWave = this.t;
      for (const f of w.furniture.values()) {
        if (!MONITOR_TYPES.has(f.type) || !f.root.parent || f.state.light === false || this.pageOf(f) !== 'wave') continue;
        const scr = this.screenFor(f);
        if (scr) this.draw(scr, f, this.lastStats || this.collect());
      }
    }
  }

  drawAll(force) {
    const w = this.app.world;
    if (!w) return;
    this.lastDraw = this.t;
    const live = new Set();
    let stats = null;
    for (const f of w.furniture.values()) {
      if (!MONITOR_TYPES.has(f.type) || !f.root.parent) continue;
      live.add(f.id);
      const scr = this.screenFor(f);
      if (!scr) continue;
      stats = stats || this.collect();
      this.lastStats = stats;
      this.draw(scr, f, stats);
    }
    for (const id of [...this.screens.keys()]) if (!live.has(id)) { this.screens.get(id).tex.dispose(); this.screens.delete(id); }
  }

  // 家具の作り直し（色の変更など）で画面のメッシュが替わっても付け直す
  screenFor(f) {
    const mesh = f.inner.getObjectByName('screen-display');
    if (!mesh) return null;
    let s = this.screens.get(f.id);
    if (!s) {
      const g = mesh.geometry.parameters, ar = g.width / g.height;
      const canvas = document.createElement('canvas');
      canvas.width = 1280; canvas.height = Math.round(1280 / ar);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      s = { canvas, ctx: canvas.getContext('2d'), tex, mesh: null };
      this.screens.set(f.id, s);
      if (f.state.autoOffset === undefined) f.state.autoOffset = Math.floor(Math.random() * CYCLE.length);
    }
    if (s.mesh !== mesh) {
      mesh.material = new THREE.MeshBasicMaterial({ map: s.tex, toneMapped: false });
      s.mesh = mesh;
    }
    return s;
  }

  // ---------- 統計を集める ----------
  collect() {
    const app = this.app, w = app.world;
    const furn = [...w.furniture.values()].filter(f => f.root.parent);
    const byMount = { floor: 0, wall: 0, ceiling: 0, small: 0 };
    const byType = new Map();
    let lightsOn = 0, lights = 0, openParts = 0;
    for (const f of furn) {
      byMount[f.def.mount]++;
      byType.set(f.def.name, (byType.get(f.def.name) || 0) + 1);
      if (w.hasLight(f) && !MONITOR_TYPES.has(f.type)) { lights++; if (f.state.light !== false) lightsOn++; }
      openParts += Object.values(f.state.open || {}).filter(Boolean).length;
    }
    const imgs = [...w.images.values()].filter(i => i.root.parent);
    const ink = [];
    for (const key of Object.keys(ROOM_LABELS)) {
      const s = w.surfaces.get(key);
      ink.push({ label: ROOM_LABELS[key], ratio: s ? this.inkRatio(s) : 0 });
    }
    let furnDrawn = 0;
    for (const s of w.surfaces.values()) if (s.kind !== 'room' && s.hasContent && this.inkRatio(s) > 0) furnDrawn++;
    const playing = app.music.furn && app.music.player ? (TRACKS.find(t => t.id === app.music.furn.state.track) || {}).name : null; // 曲名
    return {
      name: w.name, created: w.created, saved: app.lastSaved || null,
      furniture: furn.length - byMount.small, small: byMount.small,
      images: imgs.filter(i => !i.isText && !i.isSticky).length, texts: imgs.filter(i => i.isText).length, stickies: imgs.filter(i => i.isSticky).length,
      byMount, top: [...byType.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
      ink, furnDrawn, strokes: w.stats.strokes || 0, visits: w.stats.visits || 1, timeMs: w.stats.timeMs || 0,
      lights, lightsOn, openParts, playing,
    };
  }

  // 面にどれくらい描いてあるか（縮小して不透明な画素の割合を数える。描き直したときだけ数え直す）
  inkRatio(s) {
    if (!s.hasContent) return 0;
    const c = this.inkCache.get(s.key);
    if (c && c.version === s.version) return c.ratio;
    if (!this.probe) { this.probe = document.createElement('canvas'); this.probe.width = this.probe.height = 96; this.pctx = this.probe.getContext('2d', { willReadFrequently: true }); }
    const p = this.pctx;
    p.clearRect(0, 0, 96, 96);
    p.drawImage(s.canvas, 0, 0, 96, 96);
    const d = p.getImageData(0, 0, 96, 96).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 12) n++;
    const ratio = n / (96 * 96);
    this.inkCache.set(s.key, { version: s.version, ratio });
    return ratio;
  }

  // ---------- 描く ----------
  draw(scr, f, st) {
    const x = scr.ctx, W = scr.canvas.width, H = scr.canvas.height;
    const u = W / 100; // 幅の 1%
    x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
    if (f.state.light === false) { scr.tex.needsUpdate = true; return; } // 電源オフ
    const page = this.pageOf(f);
    x.textBaseline = 'middle';
    // ヘッダー
    const title = { overview: '概要', furniture: '家具', drawing: '描画', clock: '時計', wave: '波形', birds: '水飲み鳥' }[page];
    text(x, st.name, 4 * u, 6 * u, 3.2 * u, C.text, 500, 'left', 60 * u);
    text(x, title, W - 4 * u, 6 * u, 2.6 * u, C.sub, 400, 'right');
    CYCLE.forEach((p, i) => { x.fillStyle = p === page ? C.accent : C.line; x.beginPath(); x.arc(W - 4 * u - (CYCLE.length - 1 - i) * 2.2 * u, 10 * u, 0.6 * u, 0, Math.PI * 2); x.fill(); });
    x.fillStyle = C.line; x.fillRect(4 * u, 12.5 * u, W - 8 * u, 0.15 * u);
    const top = 15 * u, bottom = H - 4 * u;
    if (page === 'overview') this.overview(x, st, u, W, top, bottom);
    else if (page === 'furniture') this.furniturePage(x, st, u, W, top, bottom);
    else if (page === 'drawing') this.drawingPage(x, st, u, W, top, bottom);
    else if (page === 'wave') this.wavePage(x, st, u, W, top, bottom);
    else if (page === 'birds') this.birdsPage(x, f, u, W, top, bottom);
    else this.clockPage(x, st, u, W, H, top, bottom);
    scr.tex.needsUpdate = true;
  }

  // ---------- 水飲み鳥：どれだけ水を飲んだか ----------
  birdsPage(x, f, u, W, top, bottom) {
    const list = this.birds();
    if (!list.length) { text(x, '水飲み鳥がいません（家具の「小物」から置けます）', W / 2, (top + bottom) / 2, 2.8 * u, C.sub, 400, 'center'); return; }
    const total = list.reduce((a, b) => a + b.drinks, 0);
    if (list.length === 1) {
      // 1羽だけ：大きく（画面の高さに合わせて並べる）
      const b = list[0], H = bottom - top, cx = W * 0.22, cy = top + H * 0.52;
      birdIcon(x, b.look, cx, cy, Math.min(13 * u, H * 0.28));
      const lx = W * 0.42, mw = W - lx - 4 * u, Y = k => top + H * k;
      text(x, b.name, lx, Y(0.1), Math.min(5 * u, H * 0.11), C.text, 500, 'left', mw);
      text(x, '飲んだ回数', lx, Y(0.27), 2.2 * u, C.sub, 400, 'left');
      text(x, `${b.drinks.toLocaleString()} 回`, lx, Y(0.39), Math.min(6.5 * u, H * 0.14), C.accent, 500, 'left', mw);
      text(x, '飲んだ量', lx, Y(0.54), 2.2 * u, C.sub, 400, 'left');
      text(x, fmtMl(b.drinks * SIP_ML), lx, Y(0.65), Math.min(4.4 * u, H * 0.1), C.text, 500, 'left', mw);
      const per = birdPeriod(b.f.state.seed).toFixed(1);
      text(x, `ペース：だいたい ${per} 秒に1回（毎回すこしずつ変わる）`, lx, Y(0.83), 2.1 * u, C.sub, 400, 'left', mw);
      text(x, `コップ：${BIRD_KINDS.cup[b.look.cup]} ・ 中身：${BIRD_KINDS.drink[b.look.drink]}`, lx, Y(0.94), 2.1 * u, C.sub, 400, 'left', mw);
      return;
    }
    // 複数：飲んだ量の順位をグラフに。5羽ずつ、上位から順に画面が切り替わる
    const pages = Math.ceil(list.length / BIRD_PER_PAGE);
    const local = (f.state.monitorPage || 'auto') === 'auto' ? (this.autoLocal || 0) : this.t;
    const pg = Math.floor(local / BIRD_PAGE_SEC) % pages;
    const rows = list.slice(pg * BIRD_PER_PAGE, pg * BIRD_PER_PAGE + BIRD_PER_PAGE);
    const max = Math.max(1, list[0].drinks);
    const rowH = (bottom - top - 7 * u) / BIRD_PER_PAGE;
    text(x, `飲んだ量のランキング（全 ${list.length} 羽・合計 ${fmtMl(total * SIP_ML)}）`, 4 * u, top + 2 * u, 2.2 * u, C.sub, 400, 'left', W * 0.7);
    if (pages > 1) text(x, `${pg * BIRD_PER_PAGE + 1}〜${pg * BIRD_PER_PAGE + rows.length} 位`, W - 4 * u, top + 2 * u, 2.2 * u, C.sub, 400, 'right');
    rows.forEach((b, k) => {
      const rank = pg * BIRD_PER_PAGE + k + 1, y = top + 6 * u + k * rowH + rowH / 2;
      text(x, String(rank), 5.5 * u, y, 3 * u, rank === 1 ? C.warm : C.accent, 500, 'center');
      birdIcon(x, b.look, 11 * u, y, Math.min(rowH * 0.38, 3.2 * u));
      text(x, b.name, 16 * u, y, 2.6 * u, C.text, 400, 'left', 22 * u);
      const bx = 40 * u, bw = W - 62 * u;
      x.fillStyle = C.panel; rr(x, bx, y - 1.5 * u, bw, 3 * u, 1.5 * u); x.fill();
      if (b.drinks > 0) { x.fillStyle = rank === 1 ? C.warm : C.accent; rr(x, bx, y - 1.5 * u, Math.max(3 * u, bw * b.drinks / max), 3 * u, 1.5 * u); x.fill(); }
      text(x, `${b.drinks}回`, W - 13 * u, y, 2.4 * u, C.text, 500, 'right');
      text(x, fmtMl(b.drinks * SIP_ML), W - 4 * u, y, 2 * u, C.sub, 400, 'right');
    });
    // ページの点
    if (pages > 1) for (let i = 0; i < pages; i++) { x.fillStyle = i === pg ? C.text : C.line; x.beginPath(); x.arc(W / 2 + (i - (pages - 1) / 2) * 2.2 * u, bottom - 1 * u, 0.6 * u, 0, Math.PI * 2); x.fill(); }
  }

  overview(x, st, u, W, top, bottom) {
    const items = [
      ['家具', st.furniture], ['小物', st.small], ['画像', st.images], ['文字', st.texts],
      ['付箋', st.stickies], ['描いた線', st.strokes], ['訪れた回数', st.visits], ['過ごした時間', fmtDuration(st.timeMs)],
    ];
    const cols = 4, rows = 2, gx = 4 * u, gw = (W - 8 * u - (cols - 1) * 2 * u) / cols;
    const ch = (bottom - top - 9 * u - (rows - 1) * 2 * u) / rows;
    items.forEach(([label, v], i) => {
      const cx = gx + (i % cols) * (gw + 2 * u), cy = top + Math.floor(i / cols) * (ch + 2 * u);
      x.fillStyle = C.panel; rr(x, cx, cy, gw, ch, 1.2 * u); x.fill();
      text(x, label, cx + 2 * u, cy + 3.6 * u, 2.1 * u, C.sub, 400, 'left');
      text(x, String(v), cx + 2 * u, cy + ch * 0.62, Math.min(ch * 0.42, 6.5 * u), C.text, 500, 'left', gw - 4 * u);
    });
    const d = new Date(st.created);
    text(x, `作成 ${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`, 4 * u, bottom - 2.5 * u, 2.1 * u, C.sub, 400, 'left');
    if (st.saved) { const s = new Date(st.saved); text(x, `最終保存 ${pad(s.getHours())}:${pad(s.getMinutes())}`, W - 4 * u, bottom - 2.5 * u, 2.1 * u, C.sub, 400, 'right'); }
  }

  furniturePage(x, st, u, W, top, bottom) {
    // 左：置き場所ごとの数、右：多い家具
    const half = W / 2;
    text(x, '置き場所ごと', 4 * u, top + 2 * u, 2.2 * u, C.sub, 400, 'left');
    const ms = ['floor', 'wall', 'ceiling', 'small'], max = Math.max(1, ...ms.map(m => st.byMount[m]));
    const rowH = (bottom - top - 6 * u) / ms.length;
    ms.forEach((m, i) => {
      const y = top + 6 * u + i * rowH + rowH / 2;
      text(x, MOUNT_NAMES[m], 4 * u, y, 2.4 * u, C.text, 400, 'left');
      const bx = 12 * u, bw = half - 20 * u;
      x.fillStyle = C.panel; rr(x, bx, y - 1.4 * u, bw, 2.8 * u, 1.4 * u); x.fill();
      if (st.byMount[m] > 0) { x.fillStyle = C.accent; rr(x, bx, y - 1.4 * u, Math.max(2.8 * u, bw * st.byMount[m] / max), 2.8 * u, 1.4 * u); x.fill(); }
      text(x, String(st.byMount[m]), half - 4 * u, y, 2.4 * u, C.text, 500, 'right');
    });
    text(x, '多い家具', half + 2 * u, top + 2 * u, 2.2 * u, C.sub, 400, 'left');
    if (!st.top.length) text(x, 'まだ何も置いていません', half + 2 * u, top + 9 * u, 2.4 * u, C.sub, 400, 'left');
    const th = (bottom - top - 6 * u) / 5;
    st.top.forEach(([name, n], i) => {
      const y = top + 6 * u + i * th + th / 2;
      text(x, `${i + 1}`, half + 2 * u, y, 2.4 * u, C.accent, 500, 'left');
      text(x, name, half + 6 * u, y, 2.6 * u, C.text, 400, 'left', W / 2 - 18 * u);
      text(x, `× ${n}`, W - 4 * u, y, 2.6 * u, C.sub, 500, 'right');
    });
  }

  drawingPage(x, st, u, W, top, bottom) {
    text(x, '描き込みの量（面のうち描いてある割合）', 4 * u, top + 2 * u, 2.2 * u, C.sub, 400, 'left');
    const rowH = (bottom - top - 12 * u) / st.ink.length;
    const max = Math.max(0.02, ...st.ink.map(i => i.ratio));
    st.ink.forEach((it, i) => {
      const y = top + 6 * u + i * rowH + rowH / 2;
      text(x, it.label, 4 * u, y, 2.4 * u, C.text, 400, 'left');
      const bx = 20 * u, bw = W - 36 * u;
      x.fillStyle = C.panel; rr(x, bx, y - 1.4 * u, bw, 2.8 * u, 1.4 * u); x.fill();
      if (it.ratio > 0) { x.fillStyle = C.warm; rr(x, bx, y - 1.4 * u, Math.max(2.8 * u, bw * it.ratio / max), 2.8 * u, 1.4 * u); x.fill(); }
      text(x, (it.ratio * 100).toFixed(it.ratio < 0.1 ? 1 : 0) + '%', W - 4 * u, y, 2.4 * u, C.text, 500, 'right');
    });
    text(x, `描いた線 ${st.strokes} 本 ・ 家具や画像の上の描き込み ${st.furnDrawn} 面`, 4 * u, bottom - 2.5 * u, 2.1 * u, C.sub, 400, 'left');
  }

  // 音声波形：上に波形（オシロスコープ）、下に周波数ごとの大きさ
  wavePage(x, st, u, W, top, bottom) {
    const an = buses.analyser;
    const waveH = (bottom - top) * 0.46, specTop = top + waveH + 4 * u, specH = bottom - specTop - 5 * u;
    x.fillStyle = C.panel; rr(x, 4 * u, top, W - 8 * u, waveH, 1.2 * u); x.fill();
    x.fillStyle = C.line; x.fillRect(5 * u, top + waveH / 2, W - 10 * u, 0.12 * u);
    if (!an) {
      text(x, '音が鳴ると表示されます', W / 2, top + waveH / 2, 2.6 * u, C.sub, 400, 'center');
      return;
    }
    if (!this.tbuf || this.tbuf.length !== an.fftSize) { this.tbuf = new Float32Array(an.fftSize); this.fbuf = new Uint8Array(an.frequencyBinCount); }
    an.getFloatTimeDomainData(this.tbuf);
    an.getByteFrequencyData(this.fbuf);
    // 波形：上向きにゼロを横切る位置から描いて、揺れを止めて見やすくする
    const b = this.tbuf, n = 1024;
    let start = 0;
    for (let i = 1; i < b.length - n; i++) if (b[i - 1] < 0 && b[i] >= 0) { start = i; break; }
    let peak = 0; for (const v of b) peak = Math.max(peak, Math.abs(v));
    const gain = Math.min(8, 0.9 / Math.max(peak, 0.02)); // 小さな音でも見えるよう自動で拡大
    x.strokeStyle = C.accent; x.lineWidth = 0.35 * u; x.lineJoin = 'round'; x.beginPath();
    for (let i = 0; i < n; i++) {
      const px = 5 * u + (i / (n - 1)) * (W - 10 * u);
      const py = top + waveH / 2 - Math.max(-1, Math.min(1, b[start + i] * gain)) * (waveH / 2 - 1.5 * u);
      i ? x.lineTo(px, py) : x.moveTo(px, py);
    }
    x.stroke();
    // 周波数：対数の間隔で 48 本の棒
    const bars = 48, sr = an.context.sampleRate, nyq = sr / 2, bins = this.fbuf.length;
    const fLo = 40, fHi = Math.min(16000, nyq);
    const bw = (W - 8 * u) / bars;
    for (let k = 0; k < bars; k++) {
      const f0 = fLo * Math.pow(fHi / fLo, k / bars), f1 = fLo * Math.pow(fHi / fLo, (k + 1) / bars);
      const i0 = Math.max(0, Math.floor(f0 / nyq * bins)), i1 = Math.max(i0 + 1, Math.ceil(f1 / nyq * bins));
      let m = 0; for (let i = i0; i < i1 && i < bins; i++) m = Math.max(m, this.fbuf[i]);
      const hgt = Math.max(0.4 * u, (m / 255) * specH);
      x.fillStyle = k < bars * 0.3 ? C.warm : k < bars * 0.7 ? C.accent : C.green;
      rr(x, 4 * u + k * bw + 0.15 * bw, specTop + specH - hgt, bw * 0.7, hgt, 0.3 * u); x.fill();
    }
    const db = peak > 0 ? (20 * Math.log10(peak)).toFixed(0) : '-∞';
    const what = st.playing ? `♪ ${st.playing}` : '環境音・効果音';
    text(x, what, 4 * u, bottom - 1.5 * u, 2.1 * u, st.playing ? C.green : C.sub, 400, 'left');
    text(x, `40Hz ─ 16kHz ・ ピーク ${db} dBFS`, W - 4 * u, bottom - 1.5 * u, 2.1 * u, C.sub, 400, 'right');
  }

  clockPage(x, st, u, W, H, top, bottom) {
    const now = new Date();
    const days = ['日', '月', '火', '水', '木', '金', '土'];
    const mid = top + (bottom - top) * 0.34;
    text(x, `${pad(now.getHours())}:${pad(now.getMinutes())}`, W / 2 - 3 * u, mid, Math.min(17 * u, (bottom - top) * 0.45), C.text, 400, 'center');
    text(x, pad(now.getSeconds()), W / 2 + 22 * u, mid + 3 * u, 5 * u, C.sub, 400, 'left');
    text(x, `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日（${days[now.getDay()]}）`, W / 2, mid + (bottom - top) * 0.36, 3 * u, C.sub, 400, 'center');
    const info = [
      st.playing ? `♪ ${st.playing}` : '♪ 停止中',
      `明かり ${st.lightsOn} / ${st.lights}`,
      `開いている扉・引き出し ${st.openParts}`,
    ];
    text(x, info.join('　・　'), W / 2, bottom - 2.5 * u, 2.2 * u, st.playing ? C.green : C.sub, 400, 'center', W - 8 * u);
  }
}

function text(x, s, px, py, size, color, weight, align, maxW) {
  x.font = `${weight} ${Math.round(size)}px ${FONT}`;
  x.fillStyle = color; x.textAlign = align;
  if (maxW) x.fillText(s, px, py, maxW); else x.fillText(s, px, py);
}
function rr(x, a, b, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
}
function pad(n) { return String(n).padStart(2, '0'); }
function fmtDuration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return '1分未満';
  if (m < 60) return `${m}分`;
  return `${Math.floor(m / 60)}時間${m % 60}分`;
}

function fmtMl(ml) { return ml >= 1000 ? (ml / 1000).toFixed(2) + ' L' : Math.round(ml) + ' mL'; }

// 水飲み鳥の顔のアイコン（頭・目・くちばし・帽子）。帽子は頭にしっかりかぶせて描く
function birdIcon(x, look, cx, cy, r) {
  const hex = c => '#' + c.toString(16).padStart(6, '0');
  const headC = hex(colorOf('head', look.head));
  // 黒い帽子は画面の暗い背景に溶けるので、少し明るくする
  const hatC = look.hatColor === 'black' ? '#4a4e58' : look.hatColor === 'navy' ? '#43547a' : hex(colorOf('hatColor', look.hatColor));
  const bandC = look.hatColor === 'red' ? '#2a2a2e' : look.hatColor === 'white' ? '#2d3b5c' : '#c0392b';
  const ell = (ex, ey, rx, ry, c, a0 = 0, a1 = Math.PI * 2, rot = 0) => { x.fillStyle = c; x.beginPath(); x.ellipse(ex, ey, rx, ry, rot, a0, a1); x.fill(); };
  x.save();
  // 王冠の内側のビロードは頭より奥に
  if (look.hat === 'crown') ell(cx, cy - r * 0.78, r * 0.62, r * 0.42, '#9e1b2c', Math.PI, Math.PI * 2);
  // 頭（黒い頭は輪郭を薄く描く）
  ell(cx, cy, r, r, headC);
  if (look.head === 'black') { x.strokeStyle = 'rgba(255,255,255,0.25)'; x.lineWidth = Math.max(1, r * 0.06); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke(); }
  // 帽子（頭の上半分にかぶさる）
  const h = look.hat;
  if (h === 'top') {
    x.fillStyle = hatC; x.fillRect(cx - r * 0.6, cy - r * 1.55, r * 1.2, r * 0.98);
    x.fillStyle = bandC; x.fillRect(cx - r * 0.6, cy - r * 0.78, r * 0.18 + r * 1.02, r * 0.18);
    ell(cx, cy - r * 0.6, r * 1.08, r * 0.17, hatC);
  } else if (h === 'bowler') {
    ell(cx, cy - r * 0.58, r * 0.78, r * 0.78, hatC, Math.PI, Math.PI * 2);
    x.fillStyle = bandC; x.fillRect(cx - r * 0.78, cy - r * 0.76, r * 1.56, r * 0.16);
    ell(cx, cy - r * 0.58, r * 1.02, r * 0.13, hatC);
  } else if (h === 'beret') {
    ell(cx + r * 0.12, cy - r * 0.66, r * 1.02, r * 0.4, hatC, 0, Math.PI * 2, -0.18);
    x.fillStyle = hatC; x.fillRect(cx + r * 0.05, cy - r * 1.18, r * 0.08, r * 0.16);
  } else if (h === 'straw') {
    x.fillStyle = '#e3c77a'; x.beginPath(); x.roundRect ? x.roundRect(cx - r * 0.6, cy - r * 1.15, r * 1.2, r * 0.62, r * 0.18) : x.rect(cx - r * 0.6, cy - r * 1.15, r * 1.2, r * 0.62); x.fill();
    x.fillStyle = hatC; x.fillRect(cx - r * 0.6, cy - r * 0.72, r * 1.2, r * 0.14);
    ell(cx, cy - r * 0.55, r * 1.42, r * 0.2, '#e3c77a');
  } else if (h === 'knit') {
    ell(cx, cy - r * 0.08, r * 1.04, r * 1.04, hatC, Math.PI + 0.22, Math.PI * 2 - 0.22);
    x.fillStyle = hatC; x.fillRect(cx - r * 1.0, cy - r * 0.42, r * 2.0, r * 0.08);
    x.fillStyle = bandC; x.fillRect(cx - r * 1.0, cy - r * 0.5, r * 2.0, r * 0.14);
    ell(cx, cy - r * 1.18, r * 0.24, r * 0.24, '#f5f3ee');
  } else if (h === 'crown') {
    const gold = '#e8b830', y0 = cy - r * 0.62, y1 = cy - r * 0.92;
    // 先（5つ）と真珠
    x.fillStyle = gold; x.beginPath(); x.moveTo(cx - r * 0.66, y1);
    for (let k = 0; k <= 4; k++) { const px = cx - r * 0.66 + k * r * 0.33; x.lineTo(px, y1 - r * (k % 2 ? 0.28 : 0.46)); x.lineTo(px + r * 0.165, y1); }
    x.closePath(); x.fill();
    for (let k = 0; k <= 4; k++) ell(cx - r * 0.66 + k * r * 0.33, y1 - r * (k % 2 ? 0.3 : 0.5), r * 0.07, r * 0.07, '#fbf6ea');
    // 輪と宝石
    x.fillStyle = gold; x.fillRect(cx - r * 0.7, y1, r * 1.4, y0 - y1);
    ['#2a5fd8', '#d0243a', '#1f9a5a', '#d0243a', '#2a5fd8'].forEach((c, k) => ell(cx - r * 0.5 + k * r * 0.25, (y0 + y1) / 2, r * (k === 2 ? 0.1 : 0.07), r * (k === 2 ? 0.1 : 0.07), c));
    // 十字
    x.fillStyle = gold; x.fillRect(cx - r * 0.04, y1 - r * 0.78, r * 0.08, r * 0.26); x.fillRect(cx - r * 0.12, y1 - r * 0.7, r * 0.24, r * 0.07);
  }
  // 目
  for (const sx of [-1, 1]) {
    const ex = cx + sx * r * 0.42, ey = cy - r * 0.1;
    if (look.eyes === 'shades') { ell(ex, ey, r * 0.3, r * 0.3, '#18181a'); continue; }
    if (look.eyes === 'smile') { x.strokeStyle = '#1e1e20'; x.lineWidth = r * 0.09; x.beginPath(); x.arc(ex, ey + r * 0.06, r * 0.18, Math.PI * 1.1, Math.PI * 1.9); x.stroke(); continue; }
    if (look.eyes !== 'dot') ell(ex, ey, r * 0.3, r * 0.3, '#fff');
    ell(ex, ey + (look.eyes === 'sleepy' ? r * 0.08 : 0), r * (look.eyes === 'dot' ? 0.12 : 0.15), r * (look.eyes === 'dot' ? 0.12 : 0.15), '#1e1e20');
    if (look.eyes === 'sleepy') { x.fillStyle = headC; x.fillRect(ex - r * 0.32, ey - r * 0.32, r * 0.64, r * 0.3); }
  }
  // くちばし
  x.fillStyle = hex(colorOf('beak', look.beak));
  x.beginPath(); x.moveTo(cx - r * 0.2, cy + r * 0.25); x.lineTo(cx + r * 0.2, cy + r * 0.25); x.lineTo(cx, cy + r * 0.75); x.closePath(); x.fill();
  x.restore();
}
