// アドオン「スレッジハンマー」
//   手ツールがスレッジハンマーになる。タップ（クリック）した家具を叩き、同じ家具を3回続けて叩くと砕け散って消える
//   床・壁・天井を叩くと亀裂が入る（何度叩いても壊れない。亀裂は宮殿を出ると消え、保存はされない）
//   VR では右手にハンマーを持ち、トリガーを押しながら振ると、先端が当たった物を叩ける
import * as THREE from './lib/three.module.min.js';
import { audioContext, sfxBus } from './audio.js';

const HITS = 3;            // 何回で砕けるか
const SWING = 0.34;        // 振りおろして戻るまで（秒）
const IMPACT = 0.11;       // 振りはじめてから当たるまで（秒）
const MAX_CRACKS = 40;
const VR_SPEED = 1.1;      // VR：これより速く振ったときだけ叩いたことにする（m/s）
const HEAD_R = 0.07;       // VR：ハンマーの頭の大きさ（当たり判定の半径）

export class Hammer {
  constructor(app) {
    this.app = app;
    this.on = false;
    this.holding = true;    // ハンマーを持っている（false のときは、ふつうの手ツール）
    this.count = null;      // { obj, n } 同じ家具を続けて叩いた回数
    this.cracks = [];       // 亀裂
    this.pieces = [];       // 砕けたかけら
    this.shakes = [];       // 叩かれて揺れている家具
    this.swingT = -1;       // 振っているあいだの時間（-1 = 振っていない）
    this.pending = null;    // 当たる瞬間に処理する叩く先
    this.model = null; this.vrModel = null; this.vrOwner = null;
    this.vrPrev = null; this.vrCool = 0;
  }

  get active() { const a = this.app; return this.on && this.holding && !!a.world && a.tools.current === 'hand' && !a.photo.active && !a.thinking; }

  enable() {
    this.on = true; this.holding = true;
    this.app.tools.setSelected(null);
    this.app.ui.updateToolPanel();
  }
  // ハンマーを持つ ⇄ 手に持ちかえる（アドオンを差し込んだまま、ふつうの手ツールも使える）
  setHolding(on) {
    if (!this.on) return;
    this.holding = on; this.count = null; this.pending = null; this.swingT = -1;
    if (on) this.app.tools.setSelected(null);
    this.app.ui.updateToolPanel();
    if (this.app.xr.active) this.app.xr.panelDirty = true;
    this.app.ui.toast(on ? 'スレッジハンマーを持ちました' : '手に持ちかえました（ふつうの手ツール）', 1500);
  }
  toggleHolding() { if (this.on) this.setHolding(!this.holding); }
  disable() {
    this.on = false; this.count = null; this.pending = null; this.swingT = -1;
    if (this.model && this.model.parent) this.model.parent.remove(this.model);
    if (this.vrModel && this.vrModel.parent) this.vrModel.parent.remove(this.vrModel);
    this.vrOwner = null;
    if (this.app.world) this.app.ui.updateToolPanel();
  }
  // 宮殿を出る・作り直すとき：亀裂とかけらを片づける（場面ごと捨てられるので、配列を空にするだけ）
  clear() {
    for (const c of this.cracks) c.parent && c.parent.remove(c);
    for (const p of this.pieces) p.mesh.parent && p.mesh.parent.remove(p.mesh);
    this.cracks = []; this.pieces = []; this.shakes = []; this.count = null; this.pending = null;
    if (this.model && this.model.parent) this.model.parent.remove(this.model);
  }

  // ---------- ハンマーの形 ----------
  // 原点が握るところ。柄は -Z（前）へのび、先に頭がつく
  build(len = 0.62) {
    const g = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x9a6b43 }), grip = new THREE.MeshLambertMaterial({ color: 0x26262a });
    const steel = new THREE.MeshLambertMaterial({ color: 0x5d6066 }), face = new THREE.MeshLambertMaterial({ color: 0x8c9096 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, len, 12), wood); handle.rotation.x = Math.PI / 2; handle.position.z = -len / 2 + 0.06; g.add(handle);
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 12), grip); wrap.rotation.x = Math.PI / 2; wrap.position.z = 0.02; g.add(wrap);
    const head = new THREE.Group(); head.position.z = -len + 0.06; g.add(head);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.24, 0.085), steel));                     // 頭（縦に長い）
    for (const sy of [-1, 1]) { const f = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.012, 16), face); f.position.y = sy * 0.124; head.add(f); } // 打つ面
    g.userData.head = head;
    g.traverse(o => { o.raycast = () => {}; });
    return g;
  }

  // ---------- PC・スマホ ----------
  // タップ・クリックで振りおろす。当たる瞬間（少しあと）に叩いた物へ効く
  strike(ndc) {
    if (!this.active) return;
    if (this.swingT >= 0 && this.swingT < SWING * 0.8) return; // 振っている途中は受け付けない
    this.swingT = 0;
    this.pending = this.app.pickAt(ndc) || { miss: true };
    this.sound('whoosh');
  }

  update(dt) {
    const a = this.app;
    // 画面の中のハンマー（カメラについてくる）
    const show = this.active && !a.xr.active && !!a.world;
    if (show) {
      if (!this.model) this.model = this.build(0.58);
      if (this.model.parent !== a.world.scene) a.world.scene.add(this.model);
      const cam = a.camera;
      // 振りの角度：上に構えた形 → 振りおろす → 戻る
      let k = 0;
      if (this.swingT >= 0) {
        this.swingT += dt;
        const u = this.swingT;
        k = u < IMPACT ? Math.sin(u / IMPACT * Math.PI / 2) : Math.max(0, 1 - (u - IMPACT) / (SWING - IMPACT));
        if (this.pending && u >= IMPACT) { const p = this.pending; this.pending = null; if (!p.miss) this.hit(p); }
        if (u >= SWING) this.swingT = -1;
      }
      const m = this.model;
      // 画面の形に合わせて置く（縦長のスマホでも見切れないよう、画面の右下に収まる位置と大きさに）
      const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), tx = ty * cam.aspect, D = 0.42;
      const sc = Math.max(0.5, Math.min(1, cam.aspect * 0.85));
      m.scale.setScalar(sc);
      m.position.set(Math.min(0.3, tx * D * 0.62), -Math.min(0.3, ty * D * 0.78) - k * 0.04 * sc, -D).applyMatrix4(cam.matrixWorld);
      m.quaternion.copy(cam.getWorldQuaternion(new THREE.Quaternion()));
      m.rotateX(0.95 - k * 1.55); m.rotateY(-0.18); m.rotateZ(-0.12);
    } else if (this.model && this.model.parent) this.model.parent.remove(this.model);
    // 揺れている家具
    for (const s of [...this.shakes]) {
      s.t += dt;
      const f = s.obj.inner;
      if (!f || s.t > 0.28) { if (f) f.position.copy(s.base); this.shakes.splice(this.shakes.indexOf(s), 1); continue; }
      const amp = 0.012 * (1 - s.t / 0.28) * s.power;
      f.position.set(s.base.x + Math.sin(s.t * 90) * amp, s.base.y, s.base.z + Math.cos(s.t * 77) * amp * 0.6);
    }
    // かけら（重力で落ちて、床で跳ねて、消える）
    for (const p of [...this.pieces]) {
      p.t += dt;
      p.v.y -= 9.8 * dt;
      p.mesh.position.addScaledVector(p.v, dt);
      p.mesh.rotation.x += p.spin.x * dt; p.mesh.rotation.y += p.spin.y * dt;
      if (p.mesh.position.y < p.size / 2) { p.mesh.position.y = p.size / 2; p.v.y *= -0.3; p.v.x *= 0.6; p.v.z *= 0.6; p.spin.multiplyScalar(0.6); }
      if (p.t > 1.1) p.mesh.material.opacity = Math.max(0, 1 - (p.t - 1.1) / 0.6);
      if (p.t > 1.7) { p.mesh.parent && p.mesh.parent.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); this.pieces.splice(this.pieces.indexOf(p), 1); }
    }
  }

  // ---------- VR：右手で振る ----------
  //   トリガーを押しているあいだ、ハンマーの頭が前のフレームから動いた道すじに物があれば叩く（速く振ったときだけ）
  vrController(xr) { return xr.handed('right') || xr.pointer(); }
  isSwingHand(xr, c) { return this.active && c === this.vrController(xr); }
  updateVR(xr, dt) {
    const c = this.vrController(xr);
    const want = this.active && c && !c.hand;
    if (!want) { if (this.vrModel && this.vrModel.parent) this.vrModel.parent.remove(this.vrModel); this.vrOwner = null; this.vrPrev = null; return; }
    if (!this.vrModel) { this.vrModel = this.build(0.7); this.vrModel.rotation.x = 0.3; } // 柄を前へ、少し上向きに持つ
    if (this.vrOwner !== c) { c.grip.add(this.vrModel); this.vrOwner = c; this.vrPrev = null; }
    this.vrCool = Math.max(0, this.vrCool - dt);
    const head = this.vrModel.userData.head.getWorldPosition(new THREE.Vector3());
    const prev = this.vrPrev; this.vrPrev = head.clone();
    if (!prev || !c.hammerSwing || this.vrCool > 0 || dt <= 0) return;
    const move = head.clone().sub(prev), dist = move.length();
    if (dist / dt < VR_SPEED) return;
    const r = this.app.raycaster;
    r.set(prev, move.normalize()); const far0 = r.far; r.far = dist + HEAD_R;
    const t = this.app.world.pick(r)[0];
    r.far = far0;
    if (!t) return;
    this.vrCool = 0.3;
    this.hit(t);
    try { const h = c.source.gamepad && c.source.gamepad.hapticActuators && c.source.gamepad.hapticActuators[0]; if (h) h.pulse(t.target.type === 'object' ? 0.9 : 0.6, 70); } catch { /* 無視 */ }
  }

  // ---------- 叩いた ----------
  hit(t) {
    const w = this.app.world;
    if (!w || !t || !t.target) return;
    const tg = t.target;
    let obj = tg.type === 'object' ? tg.object : (tg.type === 'surface' && tg.surface.owner && tg.surface.owner.kind === 'furniture') ? tg.surface.owner : null;
    if (tg.type === 'door') { this.sound('thud', 0.8); return; }
    if (obj && !w.furniture.has(obj.id)) obj = null;
    if (obj) {
      if (obj.type === 'usbport' && obj.state.addon) { this.sound('thud', 0.6); this.app.ui.toast('アドオンを差し込んでいる USB の穴は壊せません', 1800); return; }
      this.count = this.count && this.count.obj === obj ? { obj, n: this.count.n + 1 } : { obj, n: 1 };
      this.sound('thud', 1);
      this.dust(t.hit.point, 0.6);
      if (this.count.n >= HITS) { this.shatter(obj); this.count = null; return; }
      this.shake(obj, this.count.n);
      this.app.ui.toast(`あと ${HITS - this.count.n} 回で砕けます`, 900);
      return;
    }
    // 床・壁・天井（画像や文字も）：亀裂が入るだけ（壊れない）
    this.count = null;
    this.crack(t);
    this.sound('crack', 1);
    this.dust(t.hit.point, 0.4);
  }

  shake(obj, power) {
    if (!obj.inner || this.shakes.some(s => s.obj === obj)) return;
    this.shakes.push({ obj, t: 0, base: obj.inner.position.clone(), power: 0.6 + power * 0.4 });
  }

  // 家具が砕け散る（元に戻すで戻せる）
  shatter(obj) {
    const w = this.app.world, a = this.app;
    const box = new THREE.Box3().setFromObject(obj.root), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    // かけらの色：家具の色を拾う
    const cols = [];
    obj.root.traverse(o => { if (o.isMesh && o.material && o.material.color && cols.length < 8) cols.push(o.material.color.getHex()); });
    if (!cols.length) cols.push(0xcccccc);
    const n = Math.round(Math.min(46, 16 + (size.x + size.y + size.z) * 14));
    const unit = Math.max(0.015, Math.min(0.09, Math.cbrt(size.x * size.y * size.z / n) * 0.7));
    for (let i = 0; i < n; i++) {
      const s = unit * (0.5 + Math.random());
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(s, s * (0.4 + Math.random() * 0.8), s * (0.5 + Math.random())), new THREE.MeshLambertMaterial({ color: cols[i % cols.length], transparent: true }));
      mesh.position.set(box.min.x + Math.random() * size.x, box.min.y + Math.random() * size.y, box.min.z + Math.random() * size.z);
      mesh.raycast = () => {};
      const out = mesh.position.clone().sub(center); out.y = Math.abs(out.y) + 0.3; out.normalize();
      w.scene.add(mesh);
      this.pieces.push({ mesh, size: s, t: 0, v: out.multiplyScalar(1.2 + Math.random() * 2.2), spin: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, 0) });
    }
    if (this.shakes.length) this.shakes = this.shakes.filter(s => s.obj !== obj);
    a.tools.deselectIf(obj);
    const bundle = w.removeObject(obj);
    let again = bundle;
    a.history.push({ undo: () => { w.restoreObject(again); }, redo: () => { again = w.removeObject(obj); a.tools.deselectIf(obj); } });
    a.markDirty();
    this.sound('smash', 1);
    this.dust(center, 1.4);
  }

  // 亀裂の絵（その場で描く。何種類か作っておいて使い回す）
  crackTexture() {
    if (!this.crackTex) this.crackTex = [0, 1, 2].map(seed => {
      const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
      const x = c.getContext('2d'); let r = seed * 9301 + 49297;
      const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
      x.lineCap = 'round'; x.lineJoin = 'round';
      const branch = (px, py, ang, len, wdt, depth) => {
        let cx = px, cy = py;
        x.beginPath(); x.moveTo(cx, cy);
        const steps = 6 + Math.floor(rnd() * 5);
        for (let k = 0; k < steps; k++) {
          ang += (rnd() - 0.5) * 0.7; const l = len / steps;
          cx += Math.cos(ang) * l; cy += Math.sin(ang) * l; x.lineTo(cx, cy);
          if (depth < 2 && rnd() < 0.22) { x.lineWidth = wdt; x.stroke(); branch(cx, cy, ang + (rnd() - 0.5) * 1.6, len * 0.45, wdt * 0.6, depth + 1); x.beginPath(); x.moveTo(cx, cy); }
        }
        x.lineWidth = wdt; x.stroke();
      };
      // 中心のへこみ
      const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, 46); g.addColorStop(0, 'rgba(40,36,34,0.55)'); g.addColorStop(1, 'rgba(40,36,34,0)');
      x.fillStyle = g; x.fillRect(0, 0, S, S);
      x.strokeStyle = 'rgba(48,44,42,0.85)';
      const arms = 7 + Math.floor(rnd() * 4);
      for (let k = 0; k < arms; k++) branch(S / 2, S / 2, k / arms * Math.PI * 2 + rnd() * 0.5, S * (0.25 + rnd() * 0.22), 3.2, 0);
      // まわりの細い輪のひび
      x.lineWidth = 1.6; x.strokeStyle = 'rgba(48,44,42,0.5)';
      x.beginPath(); for (let k = 0; k <= 24; k++) { const an = k / 24 * Math.PI * 2, rr = S * (0.1 + rnd() * 0.05); x.lineTo(S / 2 + Math.cos(an) * rr, S / 2 + Math.sin(an) * rr); } x.stroke();
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });
    return this.crackTex[Math.floor(Math.random() * this.crackTex.length)];
  }
  // 亀裂を貼る（近くに亀裂があれば、それが広がる。どれだけ叩いても壊れない）
  crack(t) {
    const w = this.app.world, p = t.hit.point;
    if (!t.hit.face) return;
    const nrm = t.hit.face.normal.clone().transformDirection(t.hit.object.matrixWorld).normalize();
    const near = this.cracks.find(c => c.position.distanceTo(p) < 0.18 * c.scale.x && c.userData.normal.dot(nrm) > 0.9);
    if (near) { near.scale.setScalar(Math.min(2.4, near.scale.x * 1.22)); near.material.opacity = Math.min(1, near.material.opacity + 0.1); return; }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: this.crackTexture(), transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    mesh.position.copy(p).addScaledVector(nrm, 0.004);
    mesh.lookAt(p.clone().add(nrm)); mesh.rotateZ(Math.random() * Math.PI * 2);
    mesh.userData.normal = nrm; mesh.renderOrder = 3; mesh.raycast = () => {};
    w.scene.add(mesh);
    this.cracks.push(mesh);
    if (this.cracks.length > MAX_CRACKS) { const old = this.cracks.shift(); old.parent && old.parent.remove(old); }
  }
  // 細かいほこり（小さな粒が少し散る）
  dust(at, power) {
    const w = this.app.world, n = Math.round(6 * power);
    for (let i = 0; i < n; i++) {
      const s = 0.008 + Math.random() * 0.01;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshLambertMaterial({ color: 0xd8d4cc, transparent: true }));
      mesh.position.copy(at); mesh.raycast = () => {}; w.scene.add(mesh);
      this.pieces.push({ mesh, size: s, t: 0.5, v: new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.6, (Math.random() - 0.5) * 2).multiplyScalar(power), spin: new THREE.Vector3(5, 5, 0) });
    }
  }

  // ---------- 音（重く、こわれる感じの音） ----------
  sound(kind, vol = 1) {
    const c = audioContext();
    if (!c || c.state !== 'running') return;
    const t = c.currentTime, out = c.createGain(); out.connect(sfxBus()); out.gain.value = vol;
    // ひずみ（音を割って、荒々しくする）
    const drive = c.createWaveShaper(); drive.curve = distCurve(); drive.oversample = '2x';
    const dg = c.createGain(); dg.gain.value = 0.55; drive.connect(dg); dg.connect(out);
    const noise = (dur, type, f, q, g0, at = 0, to = out, f1 = null) => {
      const n = c.createBufferSource(); n.buffer = noiseBuf(c);
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t + at); fl.Q.value = q;
      if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
      const g = c.createGain(); n.connect(fl); fl.connect(g); g.connect(to);
      g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(g0, t + at + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      n.start(t + at, Math.random()); n.stop(t + at + dur + 0.05);
    };
    const tone = (f0, f1, dur, g0, type = 'sine', at = 0, to = out) => {
      const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
      const g = c.createGain(); o.connect(g); g.connect(to);
      g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(g0, t + at + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      o.start(t + at); o.stop(t + at + dur + 0.05);
    };
    // 鉄の頭が当たった「ガン」という金属の響き（倍音がずれた音を重ねる）
    const clank = (g0, at = 0) => { for (const [r, a] of [[1, 1], [2.37, 0.6], [3.91, 0.35], [5.63, 0.2]]) tone(310 * r, 300 * r, 0.35 / Math.sqrt(r), g0 * a, 'triangle', at); };
    if (kind === 'whoosh') noise(0.26, 'bandpass', 500, 0.9, 0.12, 0, out, 1800);
    else if (kind === 'thud') {
      // 家具を叩く：重い衝撃 ＋ 木や物がきしむ・割れる音
      tone(120, 38, 0.4, 0.9, 'sine', 0, drive); noise(0.16, 'lowpass', 1800, 0.8, 0.9, 0, drive);
      clank(0.12); noise(0.22, 'bandpass', 900, 2.5, 0.35, 0.02);
      for (let k = 0; k < 4; k++) noise(0.03 + Math.random() * 0.04, 'bandpass', 2000 + Math.random() * 2500, 3, 0.25, 0.03 + k * 0.035 + Math.random() * 0.02);
    } else if (kind === 'crack') {
      // 床・壁・天井：コンクリートを打つ重い音と、ひびが走る音
      tone(95, 32, 0.5, 1, 'sine', 0, drive); noise(0.12, 'lowpass', 1200, 0.7, 1, 0, drive);
      clank(0.16);
      noise(0.35, 'highpass', 2500, 0.8, 0.3, 0.02, out, 5000);
      for (let k = 0; k < 6; k++) noise(0.02 + Math.random() * 0.03, 'bandpass', 3000 + Math.random() * 3000, 4, 0.22, 0.04 + k * 0.03 + Math.random() * 0.02);
      noise(0.5, 'lowpass', 700, 0.6, 0.18, 0.08); // ぱらぱら落ちる細かいかけら
    } else if (kind === 'smash') {
      // 砕け散る：低いドーンという衝撃・バキッと割れる音・ガラガラと崩れ落ちるかけら
      tone(80, 26, 0.9, 1.2, 'sine', 0, drive); tone(160, 45, 0.5, 0.6, 'square', 0, drive);
      noise(0.45, 'lowpass', 2600, 0.6, 1.1, 0, drive, 300);
      clank(0.22);
      noise(0.25, 'bandpass', 1400, 1.5, 0.7, 0.01);                    // バキッ
      for (let k = 0; k < 16; k++) {                                     // かけらがぶつかって落ちる
        const at = 0.05 + Math.pow(Math.random(), 1.4) * 1.1;
        noise(0.03 + Math.random() * 0.08, 'bandpass', 600 + Math.random() * 4500, 2 + Math.random() * 3, 0.12 + Math.random() * 0.25, at);
      }
      noise(1.3, 'lowpass', 500, 0.5, 0.3, 0.05, out, 150);              // 崩れる低いゴロゴロ
    }
  }
}

// ひずませる形（音を割る）
let dc = null;
function distCurve() {
  if (dc) return dc;
  const n = 1024; dc = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; dc[i] = Math.tanh(x * 3.2); }
  return dc;
}

let nb = null;
function noiseBuf(c) {
  if (!nb || nb.sampleRate !== c.sampleRate) {
    nb = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return nb;
}
