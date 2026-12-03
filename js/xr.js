// WebXR（VR ヘッドセットで宮殿に入る）
// - 左スティック：移動 / 右スティック：30° ずつ向きを変える
// - トリガー（ハンドトラッキングではつまむ）：ツールを使う・メニューを押す
// - 右 A：回転 / 右 B：メニューを目の前に / 左 X：元に戻す / 左 Y：やり直す
// - 左手にメニュー板（ツール・色・太さ・家具・保存・VR終了）
import * as THREE from './lib/three.module.min.js';
import { settings, saveSettings, VR_QUALITY } from './settings.js';
import { applyVolumes } from './audio.js';
import { sfx } from './audio.js';
import { disableRaycast } from './world.js';
import { PEN_COLORS } from './tools.js';
import { CATALOG, MOUNT_NAMES, CATALOG_TABS, tabOf } from './furniture.js';
import { TRACKS } from './music.js';
import { BIRD_COLORS, BIRD_KINDS, BIRD_ROWS, BIRD_DEFAULT, BirdEditor, randomLook, hexOf } from './bird.js';
import { TONES, TONE_KEYS } from './furniture.js';
import { fmt as fmtTime } from './timer.js';
import { drawPage, pageCount, isNoteType, NOTE_TONES, CASE_CAPACITY } from './notes.js';

const VR_TOOLS = ['hand', 'pen', 'eraser', 'text', 'image', 'furniture'];
const TOOL_NAMES = { hand: '手', pen: 'ペン', eraser: '消しゴム', text: '文字', image: '画像', furniture: '家具' };
const STICKY_COLORS = ['#fff1a6', '#ffd3dd', '#cfe5ff', '#d5f3cf', '#ffe1bd'];
const HEIGHT_MIN = -0.5, HEIGHT_MAX = 0.4; // 視点の高さの調整範囲（高くなりすぎないように）

// パレットのキーボード
const KANA = ['あいうえお', 'かきくけこ', 'さしすせそ', 'たちつてと', 'なにぬねの', 'はひふへほ', 'まみむめも', 'や　ゆ　よ', 'らりるれろ', 'わをんー〜'];
const KANA_EXTRA = ['゛', '゜', '小', '、', '。', '！', '？', '・', '「', '」'];
const ABC = ['1234567890', 'qwertyuiop', 'asdfghjkl-', 'zxcvbnm,.?'];
const ABC_EXTRA = ['!', '@', '#', '/', ':', ';', '(', ')', '&', '+'];
const DAKU = { か: 'が', き: 'ぎ', く: 'ぐ', け: 'げ', こ: 'ご', さ: 'ざ', し: 'じ', す: 'ず', せ: 'ぜ', そ: 'ぞ', た: 'だ', ち: 'ぢ', つ: 'づ', て: 'で', と: 'ど', は: 'ば', ひ: 'び', ふ: 'ぶ', へ: 'べ', ほ: 'ぼ', う: 'ゔ' };
const HANDAKU = { は: 'ぱ', ひ: 'ぴ', ふ: 'ぷ', へ: 'ぺ', ほ: 'ぽ' };
const SMALL = { あ: 'ぁ', い: 'ぃ', う: 'ぅ', え: 'ぇ', お: 'ぉ', つ: 'っ', や: 'ゃ', ゆ: 'ゅ', よ: 'ょ', わ: 'ゎ' };
const invert = m => Object.fromEntries(Object.entries(m).map(([k, v]) => [v, k]));
const UNDAKU = invert(DAKU), UNHANDAKU = invert(HANDAKU), UNSMALL = invert(SMALL);
const PANEL_W = 0.3, PANEL_H = 0.225, CW = 1024, CH = 768;

export class XRMode {
  constructor(app) {
    this.app = app;
    this.supported = false;
    this.active = false;
    this.session = null;
    this.controllers = [];
    this.message = '';
    this.mode = 'main';
    this.catMount = 'floor';
    this.catIndex = 0;
    this.thumbImgs = new Map();
    // ノートの文字の読み込みが終わったら、パレットを描き直す
    window.addEventListener('note-fonts', () => { this.panelDirty = true; });
    this.checkSupport();
  }

  async checkSupport() {
    try {
      this.supported = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'));
    } catch { this.supported = false; }
    this.app.ui.setXRAvailable(this.supported);
  }

  // ---------- 開始・終了 ----------
  async enter() {
    if (this.active || !this.app.inGame) return;
    if (!this.supported) { this.app.ui.toast('この端末・ブラウザでは VR を使えません'); return; }
    // VR 中は通常の画面に描けないので、家具のサムネイルを先に作っておく
    for (const c of CATALOG) this.app.ui.thumb(c.id);
    try {
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
      const R = this.app.renderer;
      R.xr.enabled = true;
      R.xr.setReferenceSpaceType('local-floor');
      const q = VR_QUALITY[settings.vrQuality] || VR_QUALITY.standard;
      R.xr.setFramebufferScaleFactor(q.scale);
      this.sessionQuality = settings.vrQuality;
      await R.xr.setSession(session);
      R.xr.setFoveation(q.foveation);
      this.session = session;
      session.addEventListener('end', () => this.onEnd());
      this.onStart();
    } catch (e) {
      console.error(e);
      this.app.ui.toast('VR を開始できませんでした：' + (e.message || e));
    }
  }

  exit() { if (this.session) this.session.end(); }

  onStart() {
    const app = this.app;
    this.active = true;
    app.photo.exit();
    app.input.exitLock();
    app.input.releasePrimary();
    app.ui.closeAllModals();
    if (!VR_TOOLS.includes(app.tools.current)) app.tools.select('hand');
    document.body.classList.add('xr');

    // プレイヤーの「台座」：カメラとコントローラーはこの中で動く
    const rig = new THREE.Group();
    rig.position.set(app.player.pos.x, settings.vrHeight || 0, app.player.pos.z);
    rig.rotation.y = app.player.yaw;
    rig.add(app.camera);
    app.camera.position.set(0, 0, 0);
    app.camera.rotation.set(0, 0, 0);
    app.world.scene.add(rig);
    this.rig = rig;
    app.player.xr = true;

    this.buildControllers();
    this.buildPanel();
    this.mode = 'main';
    this.notify('VR で宮殿に入りました');
    sfx.arrive();
  }

  onEnd() {
    const app = this.app;
    this.stopGrabEdit();
    this.exitThink(true);
    if (this.hintMesh && this.hintMesh.parent) this.hintMesh.parent.remove(this.hintMesh);
    this.active = false;
    this.session = null;
    document.body.classList.remove('xr');
    for (const c of this.controllers) {
      c.ray.parent && c.ray.parent.remove(c.ray);
      c.grip.parent && c.grip.parent.remove(c.grip);
    }
    this.controllers = [];
    if (this.panel) { this.panel.parent && this.panel.parent.remove(this.panel); this.panel.geometry.dispose(); this.panel.material.map.dispose(); this.panel = null; }
    if (this.rig) {
      // 頭の位置と向きを、通常のカメラへ引き継ぐ
      const head = new THREE.Vector3(); app.camera.getWorldPosition(head);
      const dir = new THREE.Vector3(); app.camera.getWorldDirection(dir);
      this.rig.remove(app.camera);
      this.rig.parent && this.rig.parent.remove(this.rig);
      this.rig = null;
      app.player.pos.x = head.x; app.player.pos.z = head.z;
      app.player.yaw = Math.atan2(-dir.x, -dir.z);
      app.player.pitch = 0;
    }
    app.player.xr = false;
    app.player.collide(app.world ? app.world.colliders() : []);
    app.player.apply();
    // three.js 側の後片付けが終わってから通常表示に戻す
    setTimeout(() => { app.renderer.xr.enabled = false; app.resize(); }, 0);
    if (this.pendingExitDoor) { this.pendingExitDoor = false; app.exitThroughDoor(); }
    else if (app.world && app.world.dirty) app.save(false);
  }

  // ---------- コントローラー ----------
  buildControllers() {
    const R = this.app.renderer;
    for (let i = 0; i < 2; i++) {
      const ray = R.xr.getController(i);
      const grip = R.xr.getControllerGrip(i);
      const c = { ray, grip, index: i, source: null, down: false, buttons: [], turnArmed: true };
      // レーザー
      const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
      const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x4d8dff, transparent: true, opacity: 0.7 }));
      line.scale.z = 3;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), new THREE.MeshBasicMaterial({ color: 0x4d8dff }));
      dot.visible = false;
      ray.add(line);
      c.line = line; c.dot = dot;
      this.rig.add(dot);
      // 手元の簡単なモデル
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.025, 0.11), new THREE.MeshLambertMaterial({ color: 0xdedede }));
      body.position.z = 0.02;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 8, 24), new THREE.MeshLambertMaterial({ color: 0xcfcfcf }));
      ring.position.set(0, 0.01, -0.035); ring.rotation.x = Math.PI / 2.4;
      grip.add(body, ring);
      disableRaycast(ray); disableRaycast(grip); disableRaycast(dot);
      ray.addEventListener('connected', e => { c.source = e.data; c.hand = !!e.data.hand; body.visible = ring.visible = !c.hand; this.placePanel(); });
      ray.addEventListener('disconnected', () => { c.source = null; this.placePanel(); });
      ray.addEventListener('selectstart', () => this.onSelectStart(c));
      ray.addEventListener('selectend', () => this.onSelectEnd(c));
      this.rig.add(ray, grip);
      this.controllers.push(c);
    }
  }

  handed(side) { return this.controllers.find(c => c.source && c.source.handedness === side); }
  // レーザーで指す手（パレットを持たないほうの手）
  pointer() {
    const other = settings.vrPanelHand === 'right' ? 'left' : 'right';
    return this.handed(other) || this.controllers.find(c => c.source) || null;
  }

  rayOf(c) {
    const origin = new THREE.Vector3().setFromMatrixPosition(c.ray.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(c.ray.matrixWorld);
    return { ray: { origin, direction: dir } };
  }

  // Quest のキーボードなど、ブラウザの画面が前に出ているあいだは VR 側の操作を受け付けない
  blurred() { return !!(this.session && this.session.visibilityState && this.session.visibilityState !== 'visible'); }

  onSelectStart(c) {
    if (this.blurred()) return;
    const r = this.rayOf(c);
    // 思考モード：ドアを選んだときだけ通常モードに戻る
    if (this.thinking) {
      const t = this.app.pickAll(r)[0];
      if (t && t.target.type === 'door') this.exitThink();
      return;
    }
    c.down = true;
    const p = this.panelHit(r);
    if (p) { c.onPanel = true; this.pressPanel(p); return; }
    c.onPanel = false;
    // スレッジハンマー：右手のトリガーを押しているあいだ、振ると叩ける
    if (this.app.hammer.isSwingHand(this, c)) { c.hammerSwing = true; return; }
    // 高さ・角度の編集中：トリガーを押しているあいだ、選んだ家具が手について動く
    if (this.grabEdit) { this.startGrab(c); return; }
    this.toolOwner = c;
    this.app.tools.active.down(r, {});
  }

  onSelectEnd(c) {
    if (!c.down) return;
    c.down = false;
    if (c.onPanel) { c.onPanel = false; return; }
    if (c.hammerSwing) { c.hammerSwing = false; return; }
    if (this.grab && this.grab.c === c) { this.endGrab(); return; }
    if (this.toolOwner === c) { this.app.tools.active.up(this.rayOf(c), {}); this.toolOwner = null; }
  }

  // ---------- 毎フレーム ----------
  update(dt) {
    if (!this.active || !this.rig) return;
    const app = this.app;
    this.rig.updateMatrixWorld(true);

    // スティック・ボタン
    for (const c of this.controllers) {
      const gp = c.source && c.source.gamepad;
      if (!gp) continue;
      const side = c.source.handedness;
      const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
      if (side === 'left') this.locomote(ax[0], ax[1], dt);
      else if (settings.vrTurn === 'smooth') this.smoothTurn(ax[0], dt);
      else this.snapTurn(c, ax[0]);
      const pressed = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
      for (const i of [4, 5]) {
        const now = pressed(i), was = !!c.buttons[i];
        c.buttons[i] = now;
        if (now && !was) this.onButton(side, i);
      }
    }

    // スレッジハンマー（右手）
    app.hammer.updateVR(this, dt);

    // レーザーとホバー
    const ptr = this.pointer();
    let panelHover = null;
    for (const c of this.controllers) {
      if (!c.source) { c.line.visible = false; c.dot.visible = false; continue; }
      const r = this.rayOf(c);
      const ph = this.panelHit(r);
      let dist = 3, hitPoint = null;
      if (ph) { dist = ph.distance; hitPoint = ph.point; if (c === ptr || !panelHover) panelHover = ph; }
      else {
        const t = app.pickAll(r)[0];
        if (t) { dist = t.hit.distance; hitPoint = t.hit.point; }
      }
      const isLeftWithPanel = this.panel && this.panelOn === c && !this.thinking;
      c.line.visible = !isLeftWithPanel;
      c.line.scale.z = Math.max(0.05, dist);
      c.dot.visible = !!hitPoint && !isLeftWithPanel && !this.thinking;
      if (hitPoint) c.dot.position.copy(this.rig.worldToLocal(hitPoint.clone()));
    }
    this.setHover(panelHover);
    this.followView(dt);

    if (this.grab) this.updateGrab();
    // タイマーの残り時間は 0.25 秒ごとに描き直す
    if (this.mode === 'timer' && performance.now() - (this._timerDraw || 0) > 250) { this._timerDraw = performance.now(); this.panelDirty = true; }
    // ツール：ホバーとドラッグ中の移動
    const owner = this.toolOwner;
    if (this.thinking) { /* 思考モード：ツールは使わない */ }
    else if (owner && owner.down) app.tools.active.move(this.rayOf(owner), {});
    else if (ptr && !panelHover) app.tools.active.hover(this.rayOf(ptr));
    this.updateHint();
    if (this.panelDirty) this.drawPanel();
  }

  locomote(x, y, dt) {
    const dead = 0.18;
    if (Math.hypot(x, y) < dead) return;
    const p = this.app.player;
    const fwd = new THREE.Vector3(); this.app.camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) return;
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const sp = 2.0 * settings.moveSpeed * dt;
    const head = new THREE.Vector3(); this.app.camera.getWorldPosition(head);
    const off = head.clone().sub(this.rig.position); off.y = 0;
    // 頭の位置で当たり判定してから台座を動かす
    p.pos.x = head.x + (fwd.x * -y + right.x * x) * sp;
    p.pos.z = head.z + (fwd.z * -y + right.z * x) * sp;
    p.collide(this.app.world.colliders());
    this.rig.position.x = p.pos.x - off.x;
    this.rig.position.z = p.pos.z - off.z;
    p.stepDist = (p.stepDist || 0) + sp;
    if (p.stepDist > 0.7) { p.stepDist = 0; sfx.step(); }
  }

  snapTurn(c, x) {
    if (Math.abs(x) < 0.3) { c.turnArmed = true; return; }
    if (!c.turnArmed || Math.abs(x) < 0.7) return;
    c.turnArmed = false;
    const a = -Math.sign(x) * (settings.vrTurn === 'snap45' ? Math.PI / 4 : Math.PI / 6);
    this.turnAround(a);
    sfx.click();
  }

  smoothTurn(x, dt) {
    if (Math.abs(x) < 0.2) return;
    this.turnAround(-Math.sign(x) * (Math.abs(x) - 0.2) / 0.8 * 1.7 * dt); // 最大 約 100°/秒
  }

  // 頭の位置を中心に向きを変える
  turnAround(a) {
    const head = new THREE.Vector3(); this.app.camera.getWorldPosition(head);
    this.rig.rotation.y += a;
    this.rig.updateMatrixWorld(true);
    const head2 = new THREE.Vector3(); this.app.camera.getWorldPosition(head2);
    this.rig.position.x += head.x - head2.x;
    this.rig.position.z += head.z - head2.z;
    this.app.player.yaw = this.rig.rotation.y;
  }

  onButton(side, i) {
    if (this.thinking) return; // 思考モード中はボタン操作も休む（ドアで戻る）
    const t = this.app.tools;
    if (side === 'left' && i === 4) this.app.undo();
    else if (side === 'left' && i === 5) this.app.redo();
    else if (i === 4) {
      if (t.current === 'furniture') t.tools.furniture.rotate(1);
      else if (t.selected) t.rotateSelected(1);
    } else if (i === 5) { // パレットを目の前に呼ぶ（手につくときは、手に戻す）
      if (this.panelOn || settings.vrPanelFollow === 'hand') { if (this.panelOn) this.recenterPanel(); else this.placePanel(); }
      else this.recenterPanel();
      sfx.click();
    }
    this.panelDirty = true;
  }

  // ---------- メニュー板 ----------
  buildPanel() {
    const canvas = document.createElement('canvas'); canvas.width = CW; canvas.height = CH;
    this.pctx = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthTest: true }));
    mesh.renderOrder = 30;
    this.panel = mesh;
    this.panelDirty = true;
    this.placePanel();
    this.drawPanel();
  }

  // パレットの位置：手につく／視線についてくる／その場に置く
  placePanel() {
    if (!this.panel) return;
    const holder = this.handed(settings.vrPanelHand);
    if (settings.vrPanelFollow === 'hand' && holder && !holder.hand) {
      holder.grip.add(this.panel);
      this.panel.position.set(0, 0.07, -0.06);
      this.panel.rotation.set(-Math.PI / 3, 0, 0);
      this.panel.scale.setScalar(settings.vrPanelSize || 1);
      this.panelOn = holder;
    } else {
      this.panelOn = null;
      this.recenterPanel();
    }
  }

  // 目の前（少し下）に呼ぶ
  panelTarget() {
    const cam = this.app.camera;
    const head = new THREE.Vector3(); cam.getWorldPosition(head);
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir); dir.y = 0;
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    dir.normalize();
    const pos = head.clone().addScaledVector(dir, 0.55); pos.y = head.y - 0.25;
    return { pos, head, dir };
  }

  recenterPanel() {
    if (!this.panel) return;
    this.panelOn = null;
    const { pos, head } = this.panelTarget();
    this.rig.add(this.panel);
    this.panel.position.copy(this.rig.worldToLocal(pos.clone()));
    this.panel.scale.setScalar(1.5 * (settings.vrPanelSize || 1));
    this.panel.lookAt(head.x, head.y - 0.1, head.z);
  }

  // 「視線についてくる」：視線が大きくそれたら、ゆっくり目の前へ戻る
  followView(dt) {
    if (!this.panel || this.panelOn || settings.vrPanelFollow !== 'view') return;
    const { pos, head, dir } = this.panelTarget();
    const cur = this.panel.getWorldPosition(new THREE.Vector3());
    const toPanel = cur.clone().sub(head); toPanel.y = 0;
    const ang = toPanel.lengthSq() > 1e-4 ? toPanel.normalize().angleTo(dir) : 0;
    if (ang > 0.6 || cur.distanceTo(pos) > 0.45) this.following = true;
    if (!this.following) return;
    const k = 1 - Math.exp(-dt * 4);
    cur.lerp(pos, k);
    this.panel.position.copy(this.rig.worldToLocal(cur.clone()));
    this.panel.lookAt(head.x, head.y - 0.1, head.z);
    if (cur.distanceTo(pos) < 0.02) this.following = false;
  }

  panelHit(r) {
    if (!this.panel || !this.panel.parent || !this.panel.visible) return null;
    const rc = this.app.raycaster;
    rc.set(r.ray.origin, r.ray.direction);
    const h = rc.intersectObject(this.panel, false)[0];
    if (!h) return null;
    const x = h.uv.x * CW, y = (1 - h.uv.y) * CH;
    const btn = (this.buttons || []).find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || null;
    return { distance: h.distance, point: h.point, btn };
  }

  setHover(p) {
    const b = p ? p.btn : null;
    if (b !== this.hoverBtn) { this.hoverBtn = b; this.panelDirty = true; }
  }

  pressPanel(p) {
    if (!p.btn || p.btn.disabled) return;
    sfx.click();
    p.btn.action();
    this.panelDirty = true;
  }

  notify(msg) {
    this.message = msg;
    this.panelDirty = true;
    clearTimeout(this._msgT);
    this._msgT = setTimeout(() => { this.message = ''; this.panelDirty = true; }, 4000);
  }

  // ---------- 文字入力（パレットのキーボード） ----------
  //   Quest のシステムキーボードは、実機で入力が届かなかったので使わない
  openText(onSubmit, opts = {}) {
    if (this.thinking) this.exitThink(true);
    this.mode = 'text';
    this.textCb = onSubmit;
    this.textOpts = opts;
    this.kbd = this.kbd || 'kana';
    this.shift = false;
    this.text = opts.initial || '';
    if (!this.panelOn) this.recenterPanel();
    this.panelDirty = true;
    sfx.open();
  }

  get textValue() { return this.text || ''; }
  typeKey(ch) {
    let v = this.textValue;
    if (ch === '゛' || ch === '゜' || ch === '小') {
      const last = v.slice(-1);
      let rep = null;
      if (ch === '゛') rep = DAKU[last] || UNDAKU[last] || (UNHANDAKU[last] && DAKU[UNHANDAKU[last]]);
      if (ch === '゜') rep = HANDAKU[last] || UNHANDAKU[last] || (UNDAKU[last] && HANDAKU[UNDAKU[last]]);
      if (ch === '小') rep = SMALL[last] || UNSMALL[last];
      if (rep) v = v.slice(0, -1) + rep;
    } else if (!(this.textOpts && this.textOpts.oneLine && ch === '\n')) v += ch;
    const max = this.textOpts && this.textOpts.max;
    this.text = max ? Array.from(v).slice(0, max).join('') : v;
    if (this.shift && this.kbd === 'abc') this.shift = false;
    this.panelDirty = true;
  }
  backspace() { this.text = Array.from(this.textValue).slice(0, -1).join(''); this.panelDirty = true; }
  clearText() { this.text = ''; this.panelDirty = true; }
  submitText() {
    const v = this.textValue, cb = this.textCb;
    this.textCb = null; this.mode = 'main';
    this.panelDirty = true;
    if (cb && v.trim()) cb(v);
  }
  cancelText() { const o = this.textOpts || {}; this.textCb = null; this.mode = 'main'; this.panelDirty = true; if (o.onCancel) o.onCancel(); }

  // 宮殿の名前を変える
  renamePalace() {
    const app = this.app;
    if (!app.world) return;
    this.openText(n => {
      n = n.trim();
      if (!n || !app.world) return;
      app.world.name = n; app.ui.setPalaceName(n); app.markDirty();
      this.notify('名前を変えました');
    }, { initial: app.world.name, oneLine: true, max: 40, title: '宮殿の名前', okLabel: '決定' });
  }

  // ---------- 思考モード：パレットを消して、歩き回りながら考える ----------
  enterThink() {
    if (this.thinking) return;
    const t = this.app.tools;
    t.active.cancel(); t.setSelected(null); t.setHover && t.setHover(null);
    for (const k of ['pen', 'eraser']) if (t.tools[k].cursor) t.tools[k].cursor.visible = false;
    for (const k of ['furniture', 'image']) if (t.tools[k].ghost) t.tools[k].ghost.visible = false;
    if (this.toolOwner) { this.toolOwner = null; }
    this.thinking = true;
    this.mode = 'main';
    if (this.panel) this.panel.visible = false;
    for (const c of this.controllers) { c.line.material.opacity = 0.22; }
    this.showHint('ドアをトリガーで選ぶと、思考モードを解除できます');
    sfx.tool();
  }
  exitThink(quiet = false) {
    if (!this.thinking) return;
    this.thinking = false;
    if (this.panel) this.panel.visible = true;
    for (const c of this.controllers) { c.line.material.opacity = 0.7; }
    this.hideHint();
    this.panelDirty = true;
    if (!quiet) { sfx.open(); this.notify('通常モードに戻りました'); }
  }

  // 目の前に少しだけ出る案内（思考モードなど、パレットが消えているとき用）
  showHint(msg, ms = 4500) {
    if (!this.hintMesh) {
      const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.07), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
      m.renderOrder = 40; m.position.set(0, -0.1, -0.8);
      disableRaycast(m);
      this.hintMesh = m;
    }
    const m = this.hintMesh, cv = m.material.map.image, x = cv.getContext('2d');
    x.clearRect(0, 0, cv.width, cv.height);
    rr(x, 4, 4, cv.width - 8, cv.height - 8, 50); x.fillStyle = 'rgba(30,30,34,0.82)'; x.fill();
    x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '500 44px "Zen Kaku Gothic New", "Hiragino Sans", "Noto Sans JP", sans-serif';
    x.fillText(msg, cv.width / 2, cv.height / 2 + 2);
    m.material.map.needsUpdate = true;
    m.material.opacity = 1;
    if (m.parent !== this.app.camera) this.app.camera.add(m);
    m.visible = true;
    this.hintUntil = performance.now() + ms;
  }
  hideHint() { if (this.hintMesh) { this.hintMesh.visible = false; this.hintUntil = 0; } }
  updateHint() {
    const m = this.hintMesh;
    if (!m || !m.visible) return;
    const left = this.hintUntil - performance.now();
    m.material.opacity = Math.max(0, Math.min(1, left / 600));
    if (left <= 0) m.visible = false;
  }

  // ---------- エッグタイマー ----------
  openTimer(f) {
    if (this.thinking) this.exitThink(true);
    this.mode = 'timer'; this.timerFurn = f; this.timerSec = f.state.lastSec || 180;
    if (!this.panelOn) this.recenterPanel();
    this.panelDirty = true;
    sfx.open();
  }
  drawTimer(x, B, font) {
    const f = this.timerFurn, T = this.app.timers;
    if (!f || !this.app.world.furniture.has(f.id)) { this.mode = 'main'; return; }
    x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 34px ${font}`; x.fillText('エッグタイマー', 36, 116);
    if (f.state.timer) {
      const rem = Math.max(0, Math.ceil(T.remaining(f) / 1000));
      x.textAlign = 'center'; x.font = `500 80px ${font}`; x.fillText(`のこり ${fmtTime(rem)}`, CW / 2, 300);
      B(36, 460, 470, 110, '止める', () => { T.stop(f); });
      B(518, 460, 470, 110, 'セットし直す', () => { this.timerSec = rem || this.timerSec; T.stop(f, true); });
    } else {
      const sec = this.timerSec, m = Math.floor(sec / 60), s2 = sec % 60;
      const set = v => { this.timerSec = Math.max(1, Math.min(99 * 60 + 59, v)); };
      x.textAlign = 'center'; x.font = `500 84px ${font}`; x.fillText(`${m}分 ${String(s2).padStart(2, '0')}秒`, CW / 2, 230);
      B(36, 160, 120, 90, '−分', () => set(sec - 60)); B(868, 160, 120, 90, '＋分', () => set(sec + 60));
      B(36, 270, 120, 70, '−10秒', () => set(sec - 10), { small: true }); B(868, 270, 120, 70, '＋10秒', () => set(sec + 10), { small: true });
      [30, 60, 180, 300, 600, 900].forEach((v, i) => B(36 + i * 160, 370, 148, 80, v < 60 ? `${v}秒` : `${v / 60}分`, () => set(v), { on: sec === v }));
      B(36, 480, 952, 110, 'セット', () => { f.state.lastSec = this.timerSec; T.set(f, this.timerSec); this.mode = 'main'; }, { primary: true });
    }
    B(36, 650, 952, 80, '閉じる', () => { this.mode = 'main'; });
  }

  // ---------- 高さ・角度の編集（家具を手でつかんで動かす） ----------
  startGrabEdit(o) {
    if (!o || o.kind !== 'furniture') return;
    this.grabEdit = o;
    this.notify('トリガーを押したまま手を動かすと家具がついてきます。離すとその場所に固定');
  }
  stopGrabEdit() { if (this.grab) this.endGrab(); this.grabEdit = null; this.panelDirty = true; }
  startGrab(c) {
    const o = this.grabEdit;
    if (!o || !this.app.world.furniture.has(o.id)) { this.grabEdit = null; return; }
    o.root.updateMatrixWorld(true);
    c.ray.updateMatrixWorld(true);
    this.grab = {
      c, obj: o,
      // 手に対する家具の相対的な位置・向き（つかんだ瞬間のまま保つ）
      rel: new THREE.Matrix4().copy(c.ray.matrixWorld).invert().multiply(o.root.matrixWorld),
      before: { host: o.host, x: o.x, y: o.y, rot: o.rot, scale: o.scale, tiltX: o.state.tiltX || 0, tiltY: o.state.tiltY || 0, lift: o.state.lift || 0 },
    };
    // つかんでいるあいだは当たり判定を消す
    o.grabbed = true; this.app.world._colliders = null;
    sfx.pick();
  }
  updateGrab() {
    const g = this.grab, o = g.obj;
    g.c.ray.updateMatrixWorld(true);
    const world = new THREE.Matrix4().multiplyMatrices(g.c.ray.matrixWorld, g.rel);
    const local = new THREE.Matrix4().copy(o.host.group.matrixWorld).invert().multiply(world);
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    local.decompose(pos, q, sc);
    o.root.position.copy(pos); o.root.quaternion.copy(q);
    o.root.updateMatrixWorld(true);
  }
  endGrab() {
    const g = this.grab; this.grab = null;
    if (!g) return;
    const o = g.obj, w = this.app.world, t = this.app.tools;
    o.grabbed = false;
    // 置いた面から見た位置・向き → 位置（x, y）・回転・傾き・浮かせた高さ
    const e = new THREE.Euler().setFromQuaternion(o.root.quaternion, 'ZXY');
    const lift = Math.max(0, Math.min(3, o.root.position.z));
    const after = { host: o.host, x: o.root.position.x, y: o.root.position.y, rot: e.z, scale: o.scale, tiltX: Math.abs(e.x) < 0.005 ? 0 : e.x, tiltY: Math.abs(e.y) < 0.005 ? 0 : e.y, lift: lift < 0.005 ? 0 : lift };
    const apply = v => {
      if (!w.furniture.has(o.id)) return;
      o.state.tiltX = v.tiltX; o.state.tiltY = v.tiltY; o.state.lift = v.lift;
      w.attach(o, v.host, v.x, v.y, v.rot, v.scale);
      if (t.selected === o) this.app.ui.onSelectionChange(o);
      this.panelDirty = true;
    };
    apply(after);
    // 置き直したあとの実際の位置（面からはみ出さないよう調整された分も含む）
    const fixed = { ...after, x: o.x, y: o.y };
    this.app.history.push({ undo: () => apply(g.before), redo: () => apply(fixed) });
    w._colliders = null;
    this.app.markDirty();
    sfx.place();
    this.notify(after.lift ? `${Math.round(after.lift * 100)}cm 浮かせて固定しました` : '固定しました');
  }

  // ---------- ノート（パレットで読む・編集する） ----------
  openNote(ref, page = null) {
    if (this.thinking) this.exitThink(true);
    const n = this.app.notes.resolve(ref);
    if (!n) return;
    this.mode = 'note';
    this.noteRef = ref;
    this.notePage = page != null ? page : Math.max(0, n.state.page >= 0 ? n.state.page : 0);
    if (!this.panelOn) this.recenterPanel();
    this.panelDirty = true;
    sfx.open();
  }
  openShelf(shelf) {
    if (this.thinking) this.exitThink(true);
    this.mode = 'shelf'; this.shelfFurn = shelf; this.shelfPage = 0;
    if (!this.panelOn) this.recenterPanel();
    this.panelDirty = true;
    sfx.open();
  }
  openShelfPick(furn, list) {
    this.mode = 'shelfpick'; this.pickFurn = furn; this.pickList = list;
    if (!this.panelOn) this.recenterPanel();
    this.panelDirty = true;
  }

  drawNote(x, B, font) {
    const N = this.app.notes, ref = this.noteRef, n = N.resolve(ref);
    if (!n) { this.mode = 'main'; return; }
    const text = n.state.text || '', total = pageCount(text);
    this.notePage = Math.max(0, Math.min(total - 1, this.notePage));
    const idx = this.notePage;
    // ページ
    if (!this.pageCv) { this.pageCv = document.createElement('canvas'); this.pageCv.width = 600; this.pageCv.height = 848; }
    drawPage(this.pageCv.getContext('2d'), text, idx, n.type);
    x.save(); x.shadowColor = 'rgba(0,0,0,0.15)'; x.shadowBlur = 16; x.drawImage(this.pageCv, 36, 80, 340, 481); x.restore();
    // 見出しとページ数
    x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 34px ${font}`;
    const title = n.state.title || '（見出しなし）';
    x.fillText(title.length > 15 ? title.slice(0, 14) + '…' : title, 400, 112);
    x.fillStyle = '#85858b'; x.font = `400 24px ${font}`;
    x.fillText(`${idx + 1} / ${total} ページ` + (ref.shelf ? '・本棚の中' : ''), 400, 152);
    B(400, 180, 284, 90, '‹ 前のページ', () => { this.notePage = Math.max(0, idx - 1); }, { disabled: idx <= 0 });
    B(704, 180, 284, 90, '次のページ ›', () => { this.notePage = Math.min(total - 1, idx + 1); }, { disabled: idx >= total - 1 });
    if (ref.furn) {
      const spread = idx - (idx % 2), openHere = n.state.page === spread;
      B(400, 290, 588, 84, openHere ? '閉じて置く' : 'このページを開いて置く', () => { N.setState(ref.furn, { page: openHere ? -1 : spread }); this.notify(openHere ? '閉じて置きました' : `${spread + 1}〜${spread + 2}ページを開いて置きました`); });
      if (N.shelves().length) B(400, 386, 588, 84, '本棚にしまう', () => { this.mode = 'main'; N.chooseShelf(ref.furn); });
    } else {
      B(400, 290, 588, 84, '取り出して置く', () => { this.mode = 'main'; N.takeOut(ref.shelf, ref.noteId); this.notify('置きたい場所をトリガーで選んでください'); }, { primary: true });
    }
    const save = patch => { if (ref.furn) N.setState(ref.furn, patch); else N.setStored(ref.shelf, ref.noteId, patch); };
    const back = () => this.openNote(ref, this.notePage);
    B(400, 482, 284, 84, '見出しを変える', () => this.openText(t => { save({ title: t.trim().slice(0, 30) }); back(); }, { initial: n.state.title || '', oneLine: true, max: 30, title: 'ノートの見出し', okLabel: '決定', onCancel: back }), { small: true });
    B(704, 482, 284, 84, '編集', () => this.openText(t => { save({ text: t }); this.notePage = pageCount(t) - 1; back(); }, { initial: text, title: 'ノートの本文（最後に書き足せます）', okLabel: '保存', onCancel: back }), { primary: true });
    B(36, 590, 340, 84, '拡大して読む', () => { this.mode = 'notezoom'; });
    B(400, 590, 588, 84, '閉じる', () => { this.mode = 'main'; });
    // ページそのものを押しても拡大
    B(36, 80, 340, 481, '', () => { this.mode = 'notezoom'; }, { ghost: true });
  }

  // 水飲み鳥の見た目（変えるとすぐ反映）
  drawBird(x, B, font) {
    const ed = this.birdEd;
    if (!ed || !this.app.world.furniture.has(ed.furn.id)) { this.mode = 'main'; return; }
    const look = ed.look, furn = ed.furn;
    x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 30px ${font}`; x.fillText(look.name ? `${look.name}の見た目` : '水飲み鳥の見た目', 36, 108);
    // 名前（パレットのキーボードで入力、10文字まで）
    B(700, 76, 288, 50, look.name ? '名前を変える' : '名前をつける', () => this.openText(n => { ed.set('name', Array.from(n.trim()).slice(0, 10).join('')); this.mode = 'bird'; },
      { initial: look.name || '', oneLine: true, max: 10, title: '水飲み鳥の名前', okLabel: '決定', onCancel: () => { this.mode = 'bird'; } }), { small: true });
    const rows = BIRD_ROWS.filter(([k]) => !(k === 'hatColor' && (look.hat === 'none' || look.hat === 'crown')) && !(k === 'namePos' && !look.name));
    const y0 = 136, rh = rows.length > 9 ? 47 : 51;
    const all = [...rows, ['tone', '台', 'tone']];
    all.forEach(([k, label, type], i) => {
      const y = y0 + i * rh;
      x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `400 22px ${font}`; x.fillText(label, 40, y + 22);
      const entries = type === 'color' ? Object.keys(BIRD_COLORS[k]) : type === 'kind' ? Object.keys(BIRD_KINDS[k]) : TONE_KEYS;
      const bw = type === 'kind' ? Math.min(150, Math.floor(830 / entries.length) - 8) : 72;
      entries.forEach((v, j) => {
        const on = (k === 'tone' ? furn.tone : look[k]) === v;
        const set = () => ed.set(k, v);
        if (type === 'kind') B(170 + j * (bw + 8), y, bw, 44, BIRD_KINDS[k][v], set, { on, small: true });
        else B(170 + j * 80, y, bw, 44, '', set, { on, color: type === 'tone' ? '#' + TONES[v].color.toString(16).padStart(6, '0') : hexOf(k, v) });
      });
    });
    B(36, 660, 300, 80, 'おまかせ', () => ed.setAll(randomLook(), TONE_KEYS[Math.floor(Math.random() * TONE_KEYS.length)]));
    B(348, 660, 300, 80, '最初の見た目', () => ed.setAll({ ...BIRD_DEFAULT }, 'oak'));
    B(660, 660, 328, 80, '決定', () => { ed.finish(); this.birdEd = null; this.mode = 'main'; }, { primary: true });
  }

  // パレットいっぱいにページを出す
  drawNoteZoom(x, B, font) {
    const n = this.app.notes.resolve(this.noteRef);
    if (!n) { this.mode = 'main'; return; }
    const text = n.state.text || '', total = pageCount(text);
    this.notePage = Math.max(0, Math.min(total - 1, this.notePage));
    const idx = this.notePage;
    if (!this.pageCv) { this.pageCv = document.createElement('canvas'); this.pageCv.width = 600; this.pageCv.height = 848; }
    drawPage(this.pageCv.getContext('2d'), text, idx, n.type);
    // 上の見出しは描かず、ページを最大に
    x.clearRect(0, 0, CW, CH);
    rr(x, 4, 4, CW - 8, CH - 8, 36); x.fillStyle = 'rgba(255,255,255,0.96)'; x.fill();
    const ph = CH - 24, pw = ph * 600 / 848, px = (CW - pw) / 2;
    x.drawImage(this.pageCv, px, 12, pw, ph);
    B(16, 200, px - 32, 200, '‹', () => { this.notePage = Math.max(0, idx - 1); }, { big: true, disabled: idx <= 0 });
    B(px + pw + 16, 200, CW - px - pw - 32, 200, '›', () => { this.notePage = Math.min(total - 1, idx + 1); }, { big: true, disabled: idx >= total - 1 });
    B(16, 560, px - 32, 180, '戻す', () => { this.mode = 'note'; }, { primary: true });
    B(px + pw + 16, 560, CW - px - pw - 32, 180, '閉じる', () => { this.mode = 'main'; });
    x.fillStyle = '#85858b'; x.textAlign = 'center'; x.font = `400 24px ${font}`;
    x.fillText(`${idx + 1}/${total}`, px / 2, 470);
  }

  drawShelf(x, B, font) {
    const N = this.app.notes, shelf = this.shelfFurn;
    if (!shelf || !this.app.world.furniture.has(shelf.id)) { this.mode = 'main'; return; }
    const notes = shelf.state.notes || [];
    x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 34px ${font}`; x.fillText(N.shelfName(shelf), 36, 118);
    if (!notes.length) { x.fillStyle = '#85858b'; x.font = `400 26px ${font}`; x.fillText('まだノートがありません。ノートを選んで「本棚にしまう」でしまえます', 36, 200); }
    const per = 12, pages = Math.max(1, Math.ceil(notes.length / per));
    this.shelfPage = Math.min(this.shelfPage, pages - 1);
    notes.slice(this.shelfPage * per, this.shelfPage * per + per).forEach((n, k) => {
      const t = (n.state && n.state.title) || '（見出しなし）';
      const col = k % 3, row = Math.floor(k / 3);
      const tone = NOTE_TONES[n.tone];
      B(36 + col * 320, 150 + row * 100, 308, 88, t.length > 9 ? t.slice(0, 8) + '…' : t, () => this.openNote({ shelf, noteId: n.id }), { swatch: tone ? '#' + tone.color.toString(16).padStart(6, '0') : null });
    });
    if (pages > 1) {
      B(36, 560, 200, 76, '‹', () => { this.shelfPage = Math.max(0, this.shelfPage - 1); }, { disabled: this.shelfPage <= 0 });
      B(788, 560, 200, 76, '›', () => { this.shelfPage = Math.min(pages - 1, this.shelfPage + 1); }, { disabled: this.shelfPage >= pages - 1 });
      x.fillStyle = '#85858b'; x.textAlign = 'center'; x.font = `400 24px ${font}`; x.fillText(`${this.shelfPage + 1} / ${pages}`, CW / 2, 600);
    }
    B(36, 650, 952, 84, '閉じる', () => { this.mode = 'main'; }, { primary: true });
  }

  drawShelfPick(x, B, font) {
    const N = this.app.notes;
    x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 34px ${font}`; x.fillText('どの本棚にしまいますか（近い順）', 36, 118);
    (this.pickList || []).slice(0, 5).forEach((s, i) => B(36, 150 + i * 96, 952, 84, N.shelfName(s), () => { this.mode = 'main'; N.store(this.pickFurn, s); }, { primary: i === 0 }));
    B(36, 650, 952, 84, 'やめる', () => { this.mode = 'main'; });
  }

  openTrackPanel(furn) {
    this.mode = 'tracks';
    this.trackFurn = furn;
    if (!this.panelOn) this.recenterPanel();
    this.panelDirty = true;
  }

  openDoorPanel() {
    this.mode = 'door';
    if (!this.panelOn) this.recenterPanel();
    this.panelDirty = true;
    sfx.open();
  }

  drawPanel() {
    this.panelDirty = false;
    const x = this.pctx, app = this.app, tools = app.tools, st = tools.state;
    const font = '"Zen Kaku Gothic New", "Hiragino Sans", "Noto Sans JP", sans-serif';
    const btns = [];
    this._btnsRef = btns;
    const B = (bx, by, bw, bh, label, action, o = {}) => btns.push({ x: bx, y: by, w: bw, h: bh, label, action, ...o });
    x.clearRect(0, 0, CW, CH);
    rr(x, 4, 4, CW - 8, CH - 8, 36); x.fillStyle = 'rgba(255,255,255,0.94)'; x.fill();
    x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,0.08)'; x.stroke();
    x.textBaseline = 'middle';
    x.fillStyle = '#2b2b2e'; x.font = `500 34px ${font}`; x.textAlign = 'left';
    x.fillText(app.world ? app.world.name : '', 36, 50);
    if (this.message) { x.fillStyle = '#4d8dff'; x.font = `500 26px ${font}`; x.textAlign = 'right'; x.fillText(this.message.slice(0, 26), CW - 36, 50); }

    if (this.mode === 'text') {
      this.drawTextMode(x, B, font);
    } else if (this.mode === 'settings') {
      this.drawSettings(x, B, font);
    } else if (this.mode === 'note') {
      this.drawNote(x, B, font);
    } else if (this.mode === 'grab') {
      const o = this.grabEdit;
      if (!o || !app.world.furniture.has(o.id)) { this.grabEdit = null; this.mode = 'main'; }
      else {
        x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 36px ${font}`; x.fillText(`${o.def.name}の高さ・角度`, 36, 120);
        x.fillStyle = '#5a5a60'; x.font = `400 26px ${font}`;
        ['トリガーを押したまま手を動かすと、家具が手について動きます。', '手の高さと傾きのとおりに動かせます。', 'トリガーを離すと、その場所・その角度で固定されます。', '（つかんでいるあいだは、家具にぶつかりません）'].forEach((l, i) => x.fillText(l, 40, 180 + i * 42));
        const deg = v => Math.round((v || 0) * 180 / Math.PI) + '°';
        x.fillStyle = '#2b2b2e'; x.font = `500 28px ${font}`;
        x.fillText(`傾き 前後 ${deg(o.state.tiltX)}・左右 ${deg(o.state.tiltY)}　高さ ${o.state.lift ? '+' + Math.round(o.state.lift * 100) + 'cm' : '置いた面の上'}`, 40, 380);
        B(36, 420, 470, 96, '水平・元の高さに戻す', () => app.tools.resetPoseSelected(), { small: true });
        B(518, 420, 470, 96, '元に戻す (X)', () => app.undo(), { disabled: !app.history.canUndo });
        B(36, 620, 952, 96, '編集を終える', () => { this.stopGrabEdit(); this.mode = 'main'; }, { primary: true });
      }
    } else if (this.mode === 'bird') {
      this.drawBird(x, B, font);
    } else if (this.mode === 'timer') {
      this.drawTimer(x, B, font);
    } else if (this.mode === 'letter') {
      app.letters.drawVR(this, x, B, font, CW);
    } else if (this.mode === 'notezoom') {
      this.drawNoteZoom(x, B, font);
    } else if (this.mode === 'shelf') {
      this.drawShelf(x, B, font);
    } else if (this.mode === 'shelfpick') {
      this.drawShelfPick(x, B, font);
    } else if (this.mode === 'tracks') {
      const furn = this.trackFurn;
      x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 34px ${font}`; x.fillText('グラモフォン', 36, 120);
      x.fillStyle = '#85858b'; x.font = `400 24px ${font}`; x.fillText('流す曲を選んでください', 260, 120);
      const playing = furn && app.music.isPlaying(furn) ? furn.state.track : null;
      TRACKS.forEach((tr, k) => B(36 + (k % 2) * 482, 150 + Math.floor(k / 2) * 122, 470, 110, tr.name, () => { this.mode = 'main'; app.music.play(furn, tr.id); }, { sub: tr.genre, on: playing === tr.id }));
      B(518, 150 + 3 * 122, 470, 110, playing ? '止める' : '今は流さない', () => { this.mode = 'main'; if (playing) { app.music.stop(furn); app.markDirty(); } });
      B(36, 660, 952, 80, '戻る', () => { this.mode = 'main'; });
    } else if (this.mode === 'door') {
      x.fillStyle = '#2b2b2e'; x.textAlign = 'center'; x.font = `500 44px ${font}`; x.fillText('ドア', CW / 2, 150);
      x.fillStyle = '#85858b'; x.font = `400 26px ${font}`;
      x.fillText('バックアップの作成は VR を終えてから、ドアやメニューで行えます', CW / 2, 205);
      B(162, 260, 700, 110, '保存して VR を終了', () => { this.mode = 'main'; app.save(false); this.exit(); }, { primary: true });
      B(162, 390, 700, 110, 'ドアから出る（タイトルへ）', () => { this.mode = 'main'; this.pendingExitDoor = true; this.exit(); });
      B(162, 520, 700, 110, '部屋に戻る', () => { this.mode = 'main'; });
    } else {
      // ツール
      VR_TOOLS.forEach((t, i) => B(36 + i * 136, 90, 126, 100, TOOL_NAMES[t], () => {
        tools.select(t);
        if (t === 'furniture' && !st.furnitureType) this.selectCatalog();
      }, { on: tools.current === t }));
      // 一番右：思考モード
      B(36 + 6 * 136, 90, 136, 100, '思考', () => this.enterThink());
      const cy = 210;
      const cur = tools.current;
      if (cur === 'text') {
        PEN_COLORS.forEach((c, i) => B(36 + i * 120, cy, 108, 84, '', () => { st.color = c.hex; app.ui.updateSwatchDots(); }, { color: c.hex, on: st.color === c.hex }));
        B(36, cy + 104, 150, 90, '小さく', () => { st.textSize = Math.max(1, st.textSize / 1.25); });
        B(616, cy + 104, 150, 90, '大きく', () => { st.textSize = Math.min(80, st.textSize * 1.25); });
        x.fillStyle = '#2b2b2e'; x.textAlign = 'center'; x.font = `500 32px ${font}`;
        x.fillText(`文字の大きさ ${st.textSize.toFixed(1)} cm`, 401, cy + 149);
        x.fillStyle = '#85858b'; x.font = `400 24px ${font}`; x.textAlign = 'left';
        x.fillText('書きたい場所をトリガーで選ぶと、文字の入力画面になります', 40, cy + 230);
      } else if (cur === 'pen' || cur === 'eraser') {
        if (cur === 'pen') PEN_COLORS.forEach((c, i) => B(36 + i * 120, cy, 108, 84, '', () => { st.color = c.hex; app.ui.updateSwatchDots(); }, { color: c.hex, on: st.color === c.hex }));
        const ry = cur === 'pen' ? cy + 104 : cy;
        const key = cur === 'pen' ? 'penSize' : 'eraserSize';
        const [lo, hi] = cur === 'pen' ? [0.15, 15] : [0.5, 60];
        B(36, ry, 150, 90, '細く', () => { st[key] = Math.max(lo, st[key] / 1.3); });
        B(616, ry, 150, 90, '太く', () => { st[key] = Math.min(hi, st[key] * 1.3); });
        x.fillStyle = '#2b2b2e'; x.textAlign = 'center'; x.font = `500 32px ${font}`;
        x.fillText(`太さ ${st[key] < 1 ? st[key].toFixed(2) : st[key].toFixed(1)} cm`, 401, ry + 45);
        if (cur === 'pen') B(786, ry, 202, 90, st.smoothing > 0.2 ? '補正 あり' : '補正 なし', () => { st.smoothing = st.smoothing > 0.2 ? 0 : 0.35; });
        // 浮遊モード：コントローラーの先の空中に描く
        if (cur === 'pen') {
          B(36, ry + 110, 300, 84, st.air ? '浮遊モード：オン' : '浮遊モード：オフ', () => { st.air = !st.air; }, { on: st.air });
          // バケツ（塗りつぶし）：面を押すと、つながった同じ色のところを塗る
          if (!st.air) B(348, ry + 110, 300, 84, st.shape === 'fill' ? 'バケツ：オン' : 'バケツ', () => { st.shape = st.shape === 'fill' ? 'free' : 'fill'; }, { on: st.shape === 'fill' });
          if (st.air) B(348, ry + 110, 300, 84, '最後の浮遊線を消す', () => this.app.removeAirStrokes(false), { small: true, disabled: !this.app.world.airStrokes.size });
          // 形（浮遊モードでも使える）
          if (st.air) [['free', 'フリー'], ['line', '直線'], ['rect', '四角'], ['ellipse', '円']].forEach(([id, n], i) => B(660 + i * 82, ry + 110, 76, 84, n, () => { st.shape = id; }, { on: (st.shape === 'air' ? 'free' : st.shape) === id, small: true }));
        }
      } else if (cur === 'image') {
        const it = tools.tools.image, p = it.pending;
        B(36, cy, 300, 90, '写真を選ぶ', () => this.chooseImage(), { primary: !p });
        x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `400 26px ${font}`; x.fillText('付箋', 356, cy + 45);
        STICKY_COLORS.forEach((c, i) => B(420 + i * 114, cy, 102, 90, '', () => it.sticky(c).then(() => { this.panelDirty = true; }), { color: c, on: !!(p && p.sticky && it._stickyColor === c) }));
        // この宮殿に貼ってある画像を、もう一度貼る
        const recent = this.recentImages();
        x.fillStyle = '#85858b'; x.font = `400 22px ${font}`; x.fillText(recent.length ? 'この宮殿の画像（もう一度貼る）' : '', 40, cy + 118);
        recent.forEach((o, i) => {
          const bx = 36 + i * 124, by2 = cy + 132;
          B(bx, by2, 112, 112, '', () => { const el = o.texture.image; it.setPending({ src: o.src, el, aspect: o.w / o.h }); sfx.open(); }, { img: o.texture.image, on: !!(p && p.src === o.src) });
        });
        if (!p || !p.sticky) {
          B(786, cy + 132, 96, 112, '−', () => { st.imageSize = Math.max(0.15, st.imageSize / 1.15); });
          B(892, cy + 132, 96, 112, '＋', () => { st.imageSize = Math.min(4, st.imageSize * 1.15); });
          x.fillStyle = '#2b2b2e'; x.textAlign = 'center'; x.font = `500 24px ${font}`; x.fillText(`大きさ ${st.imageSize.toFixed(2)} m`, 887, cy + 118);
        }
        x.fillStyle = p ? '#4d8dff' : '#85858b'; x.textAlign = 'left'; x.font = `400 24px ${font}`;
        x.fillText(p ? '貼りたい場所をトリガーで選ぶと貼れます' : '写真を選ぶか、付箋の色を選んでください', 40, cy + 286);
      } else if (cur === 'furniture') {
        CATALOG_TABS.forEach((m, i) => B(36 + i * 146, cy, 138, 70, MOUNT_NAMES[m], () => { this.catMount = m; this.catIndex = 0; this.selectCatalog(); }, { on: this.catMount === m }));
        const list = CATALOG.filter(c => tabOf(c) === this.catMount && !c.hidden);
        const item = list[this.catIndex % list.length];
        B(36, cy + 90, 110, 170, '‹', () => { this.catIndex = (this.catIndex - 1 + list.length) % list.length; this.selectCatalog(); }, { big: true });
        B(632, cy + 90, 110, 170, '›', () => { this.catIndex = (this.catIndex + 1) % list.length; this.selectCatalog(); }, { big: true });
        B(762, cy, 226, 70, '回転 (A)', () => tools.tools.furniture.rotate(1));
        B(762, cy + 90, 226, 170, st.furnitureType ? '選択中' : 'これを置く', () => this.selectCatalog(), { on: !!st.furnitureType });
        const img = this.thumb(item.id);
        rr(x, 160, cy + 90, 458, 170, 20); x.fillStyle = '#f4f4f6'; x.fill();
        if (img && img.complete) x.drawImage(img, 172, cy + 98, 154, 154);
        x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 34px ${font}`; x.fillText(item.name, 340, cy + 155);
        x.fillStyle = '#85858b'; x.font = `400 22px ${font}`; x.fillText(item.note || '', 340, cy + 200);
      } else if (cur === 'hand') {
        const o = tools.selected, w = app.world;
        if (o) {
          x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 32px ${font}`;
          x.fillText(o.kind === 'image' ? (o.isText ? '文字' : o.isSticky ? '付箋' : '画像') : o.def.name, 40, cy + 30);
          let bx = 36;
          const add = (label, fn, wdt = 180) => { B(bx, cy + 70, wdt, 90, label, fn); bx += wdt + 12; };
          add('回転', () => tools.rotateSelected(1));
          if (o.kind === 'furniture' && w.isOpenable(o)) add(w.anyOpen(o) ? '閉める' : '開ける', () => { const op = w.anyOpen(o); w.setAllOpen(o, !op); (op ? sfx.closeDrawer : sfx.openDrawer).call(sfx); app.markDirty(); });
          if (o.kind === 'furniture' && w.hasLight(o)) add(o.state.light !== false ? '消灯' : '点灯', () => { w.setLight(o, o.state.light === false); app.markDirty(); });
          if (app.monitors.isMonitor(o)) add('次の画面', () => app.monitors.next(o), 180);
          if (o.kind === 'furniture') add('高さ・角度', () => { this.startGrabEdit(o); this.mode = 'grab'; }, 170);
          if (o.kind === 'furniture' && o.type === 'drinkingbird') add('見た目', () => { this.birdEd = new BirdEditor(app, o); this.mode = 'bird'; }, 150);
          if (o.kind === 'furniture' && o.type === 'gramophone') {
            const playing = app.music.isPlaying(o) ? TRACKS.find(t => t.id === o.state.track) : null;
            B(36, cy + 200, 300, 84, '曲を選ぶ', () => this.openTrackPanel(o), { primary: true });
            if (playing) B(348, cy + 200, 160, 84, '停止', () => { app.music.stop(o); app.markDirty(); });
            x.fillStyle = '#5a5a60'; x.textAlign = 'left'; x.font = `400 24px ${font}`;
            x.fillText(playing ? `♪ ${playing.name}（${playing.genre}）` : '止まっています', playing ? 524 : 352, cy + 242);
          }
          add('削除', () => tools.deleteSelected(), 150);
          add('解除', () => tools.setSelected(null), 150);
          if (o.type !== 'gramophone') { x.fillStyle = '#85858b'; x.font = `400 24px ${font}`; x.fillText('トリガーを押したまま動かすと移動できます', 40, cy + 200); }
        } else if (app.hammer.active) {
          x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 32px ${font}`; x.fillText('スレッジハンマー', 40, cy + 30);
          x.fillStyle = '#85858b'; x.font = `400 26px ${font}`;
          x.fillText('右手のトリガーを押しながら振ると叩けます', 40, cy + 80);
          x.fillText('同じ家具を3回続けて叩くと砕けます', 40, cy + 120);
        } else {
          x.fillStyle = '#85858b'; x.textAlign = 'left'; x.font = `400 28px ${font}`;
          x.fillText('トリガーで選択・押したまま動かして移動', 40, cy + 40);
          x.fillText('扉や引き出し、明かりはトリガーで開閉・点灯', 40, cy + 90);
          x.fillText('ドアを選ぶと退出メニュー', 40, cy + 140);
        }
      }
      // スレッジハンマー（アドオン）：持つ ⇄ 手に持ちかえる
      if (cur === 'hand' && app.hammer.on && !tools.selected) B(708, cy + 150, 280, 80, app.hammer.holding ? '手に持ちかえる' : 'ハンマーを持つ', () => app.hammer.toggleHolding(), { small: true, on: app.hammer.holding });
      // 下段
      B(36, 520, 180, 96, '元に戻す (X)', () => app.undo(), { disabled: !app.history.canUndo });
      B(228, 520, 180, 96, 'やり直す (Y)', () => app.redo(), { disabled: !app.history.canRedo });
      B(420, 520, 180, 96, '保存', () => app.save(true));
      B(612, 520, 180, 96, '設定', () => { this.mode = 'settings'; });
      B(804, 520, 184, 96, 'VR を終了', () => this.exit(), { primary: true });
      x.fillStyle = '#9a9aa0'; x.textAlign = 'left'; x.font = `400 22px ${font}`;
      x.fillText('左スティック：移動　右スティック：向きを変える　B：パレットを呼ぶ', 40, 660);
      x.fillText('撮影・バックアップは、VR を終えてから使えます', 40, 700);
    }

    for (const b of btns) {
      if (b.ghost) continue; // 見えないボタン（ページを押したときなど）
      const hover = this.hoverBtn && this.hoverBtn.x === b.x && this.hoverBtn.y === b.y && this.hoverBtn.label === b.label;
      rr(x, b.x, b.y, b.w, b.h, 18);
      if (b.img) {
        x.fillStyle = '#f4f4f6'; x.fill();
        const im = b.img, iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
        if (iw && ih) {
          const k = Math.min((b.w - 12) / iw, (b.h - 12) / ih), dw = iw * k, dh = ih * k;
          try { x.drawImage(im, b.x + (b.w - dw) / 2, b.y + (b.h - dh) / 2, dw, dh); } catch { /* 無視 */ }
        }
        rr(x, b.x, b.y, b.w, b.h, 18);
        x.lineWidth = b.on ? 8 : 3; x.strokeStyle = b.on ? '#2b2b2e' : hover ? '#4d8dff' : 'rgba(0,0,0,0.15)'; x.stroke();
      } else if (b.color) {
        x.fillStyle = b.color; x.fill();
        x.lineWidth = b.on ? 8 : 3; x.strokeStyle = b.on ? '#2b2b2e' : 'rgba(0,0,0,0.15)'; x.stroke();
      } else {
        x.fillStyle = b.on || b.primary ? '#2b2b2e' : hover ? '#ececef' : '#ffffff'; x.fill();
        x.lineWidth = 3; x.strokeStyle = hover ? '#4d8dff' : '#e2e2e6'; x.stroke();
        x.fillStyle = b.on || b.primary ? '#ffffff' : b.disabled ? '#c4c4c8' : '#2b2b2e';
        x.textAlign = 'center'; x.font = `500 ${b.big ? 64 : b.key ? 34 : b.small ? 24 : 30}px ${font}`;
        if (b.swatch) { rr(x, b.x + 10, b.y + 10, 16, b.h - 20, 6); x.fillStyle = b.swatch; x.fill(); x.fillStyle = b.on || b.primary ? '#ffffff' : b.disabled ? '#c4c4c8' : '#2b2b2e'; }
        const ls = String(b.label).split('\n'), lh = b.big ? 64 : b.key ? 34 : b.small ? 28 : 34;
        const dy = b.sub ? -12 : 0;
        ls.forEach((l, i) => x.fillText(l, b.x + b.w / 2, b.y + b.h / 2 + 1 + dy + (i - (ls.length - 1) / 2) * lh));
        // 小さく薄い添え書き（曲のジャンルなど）
        if (b.sub) { x.save(); x.globalAlpha = 0.6; x.font = `400 20px ${font}`; x.fillText(b.sub, b.x + b.w / 2, b.y + b.h / 2 + 24); x.restore(); }
      }
      if (hover && b.color) { x.lineWidth = 4; x.strokeStyle = '#4d8dff'; x.stroke(); }
    }
    // ホバー判定用に、描いたボタンを保存（同じ並び＝同じ物として比較）
    this.buttons = btns;
    if (this.hoverBtn) this.hoverBtn = btns.find(b => b.x === this.hoverBtn.x && b.y === this.hoverBtn.y && b.label === this.hoverBtn.label) || null;
    this.panel.material.map.needsUpdate = true;
  }

  // ---------- 文字入力の画面 ----------
  drawTextMode(x, B, font) {
    const st = this.app.tools.state, o = this.textOpts || {};
    const forText = !o.title; // 壁などに書く文字（大きさ・色がある）
    // 入力中の文字
    rr(x, 36, 80, 740, 150, 18); x.fillStyle = '#f4f4f6'; x.fill();
    const v = this.textValue;
    const lines = v.split('\n').slice(-2);
    x.textAlign = 'left'; x.fillStyle = v ? (forText ? (st.color === '#ffffff' ? '#777' : st.color) : '#2b2b2e') : '#a0a0a6'; x.font = `500 40px ${font}`;
    if (!v) x.fillText('ここに文字が入ります', 60, 155);
    else lines.forEach((l, i) => { const t = l.length > 22 ? '…' + l.slice(-21) : l; x.fillText(t + (i === lines.length - 1 ? '｜' : ''), 60, 125 + i * 56 + (lines.length === 1 ? 28 : 0)); });
    x.fillStyle = '#85858b'; x.font = `400 20px ${font}`; x.textAlign = 'right';
    if (forText) {
      x.fillText(`大きさ ${st.textSize.toFixed(1)}cm`, 764, 216);
      B(792, 80, 196, 70, '大きく', () => { st.textSize = Math.min(80, st.textSize * 1.25); });
      B(792, 160, 196, 70, '小さく', () => { st.textSize = Math.max(1, st.textSize / 1.25); });
    } else {
      x.fillText(o.title, 764, 216);
      B(792, 80, 196, 150, '全部消す', () => this.clearText());
    }
    // キーボード
    const kw = 95, kh = 56, gx = 36, gy = 246;
    if (this.kbd === 'kana') {
      for (let col = 0; col < 10; col++) for (let row = 0; row < 5; row++) {
        const ch = KANA[col][row];
        if (ch === '　') continue;
        B(gx + col * kw, gy + row * (kh + 4), kw - 6, kh, ch, () => this.typeKey(ch), { key: true });
      }
      KANA_EXTRA.forEach((ch, i) => B(gx + i * kw, gy + 5 * (kh + 4), kw - 6, kh, ch, () => this.typeKey(ch), { key: true }));
    } else {
      ABC.forEach((row, r) => Array.from(row).forEach((ch0, i) => {
        const ch = this.shift ? ch0.toUpperCase() : ch0;
        B(gx + i * kw, gy + r * (kh + 4), kw - 6, kh, ch, () => this.typeKey(ch), { key: true });
      }));
      ABC_EXTRA.forEach((ch, i) => B(gx + i * kw, gy + 4 * (kh + 4), kw - 6, kh, ch, () => this.typeKey(ch), { key: true }));
      B(gx, gy + 5 * (kh + 4), kw * 2 - 6, kh, this.shift ? '⇧ 大文字' : '⇧', () => { this.shift = !this.shift; }, { key: true, on: this.shift });
    }
    const by = 612, bh = 76;
    B(36, by, 140, bh, this.kbd === 'kana' ? 'ABC' : 'かな', () => { this.kbd = this.kbd === 'kana' ? 'abc' : 'kana'; this.shift = false; });
    B(184, by, 140, bh, '⌫', () => this.backspace());
    B(332, by, 170, bh, '空白', () => this.typeKey(' '));
    if (!o.oneLine) B(510, by, 140, bh, '改行', () => this.typeKey('\n'));
    B(658, by, 150, bh, 'やめる', () => this.cancelText());
    B(816, by, 172, bh, o.okLabel || '書く', () => this.submitText(), { primary: true });
  }

  // ---------- VR の設定 ----------
  drawSettings(x, B, font) {
    const set = (k, v) => { settings[k] = v; saveSettings(); this.applySettings(k); };
    const pct = v => Math.round(v * 100) + '%';
    // −／＋で変える数値
    const step = (key, lo, hi, d, fmt) => {
      const v = settings[key];
      B(400, 0, 90, 58, '−', () => set(key, Math.max(lo, Math.round((v - d) * 100) / 100)), { disabled: v <= lo + 1e-6 });
      B(620, 0, 90, 58, '＋', () => set(key, Math.min(hi, Math.round((v + d) * 100) / 100)), { disabled: v >= hi - 1e-6 });
      return fmt(v);
    };
    const choice = (key, opts) => () => { opts.forEach(([k, n], i) => B(400 + i * 148, 0, 138, 58, n, () => set(key, k), { on: settings[key] === k, small: n.length > 4 })); };
    const onOff = key => choice(key, [[true, 'オン'], [false, 'オフ']]);
    const PAGES = [
      ['操作', [
        ['視点の高さ', () => {
          const h = settings.vrHeight || 0;
          B(400, 0, 90, 58, '−', () => set('vrHeight', Math.max(HEIGHT_MIN, Math.round((h - 0.05) * 100) / 100)), { disabled: h <= HEIGHT_MIN + 1e-6 });
          B(620, 0, 90, 58, '＋', () => set('vrHeight', Math.min(HEIGHT_MAX, Math.round((h + 0.05) * 100) / 100)), { disabled: h >= HEIGHT_MAX - 1e-6 });
          B(730, 0, 150, 58, 'もとに戻す', () => set('vrHeight', 0), { small: true });
          return `${h > 0 ? '+' : ''}${Math.round(h * 100)} cm`;
        }],
        ['移動の速さ', () => step('moveSpeed', 0.4, 2, 0.1, v => `× ${v.toFixed(1)}`)],
        ['向きの変え方', choice('vrTurn', [['snap30', '30°ずつ'], ['snap45', '45°ずつ'], ['smooth', 'なめらか']])],
        ['足音', onOff('footsteps')],
        ['手ぶれ補正（初期値）', () => step('smoothing', 0, 0.9, 0.05, pct)],
      ]],
      ['パレット', [
        ['パレットを持つ手', choice('vrPanelHand', [['left', '左手'], ['right', '右手']])],
        ['パレットの位置', choice('vrPanelFollow', [['hand', '手につく'], ['view', '視線につく'], ['world', 'その場']])],
        ['パレットの大きさ', choice('vrPanelSize', [[0.8, '小'], [1, '中'], [1.25, '大']])],
        ['自動保存', onOff('autosave')],
        ['宮殿の名前', () => { B(400, 0, 286, 58, '名前を変える', () => this.renamePalace()); }],
      ]],
      ['画質', [
        ['VR の画質', choice('vrQuality', Object.entries(VR_QUALITY).map(([k, q]) => [k, q.name]))],
        ['描画の解像度', choice('quality', [['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '最高']])],
        ['アニメーション', choice('animation', [['full', 'すべて'], ['reduced', '間引く'], ['off', '止める']])],
        ['遠くの小物', choice('cullFar', [[false, '描く'], [true, '描かない']])],
      ]],
      ['音', [
        ['効果音の音量', () => step('volume', 0, 1, 0.05, pct)],
        ['環境音', onOff('ambient')],
        ['環境音の音量', () => step('ambientVolume', 0, 1, 0.05, pct)],
        ['音楽の音量', () => step('musicVolume', 0, 1, 0.05, pct)],
      ]],
    ];
    this.setPage = Math.min(this.setPage || 0, PAGES.length - 1);
    x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 34px ${font}`; x.fillText('設定', 36, 118);
    PAGES.forEach(([name], i) => B(170 + i * 205, 84, 195, 66, name, () => { this.setPage = i; }, { on: this.setPage === i }));
    const rows = PAGES[this.setPage][1];
    const y0 = 172, rh = 72;
    rows.forEach(([label, fn], i) => {
      const y = y0 + i * rh;
      const before = this._btnsRef.length;
      const val = fn();
      for (let k = before; k < this._btnsRef.length; k++) this._btnsRef[k].y += y;
      x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `400 27px ${font}`; x.fillText(label, 40, y + 30);
      if (val) { x.textAlign = 'center'; x.font = `500 28px ${font}`; x.fillText(val, 555, y + 30); }
    });
    // 補足
    x.fillStyle = '#85858b'; x.textAlign = 'left'; x.font = `400 22px ${font}`;
    const note = {
      2: (settings.vrQuality !== this.sessionQuality ? '画質は次に VR に入ったときに反映されます（視野の端の粗さはすぐ反映）。' : '画質を上げるほど見た目がきれいになり、動作は重くなります。') + '\n描画の解像度は、次に宮殿を開いたときに反映されます',
    }[this.setPage];
    if (note) note.split('\n').forEach((l, i) => x.fillText(l, 40, y0 + rows.length * rh + 24 + i * 32));
    B(36, 650, 952, 84, '戻る', () => { this.mode = 'main'; }, { primary: true });
  }

  applySettings(key) {
    if (key === 'vrHeight' && this.rig) this.rig.position.y = settings.vrHeight;
    if (key === 'vrPanelHand' || key === 'vrPanelFollow' || key === 'vrPanelSize') this.placePanel();
    if (key === 'ambient' || key === 'volume' || key === 'ambientVolume' || key === 'musicVolume') applyVolumes();
    if (key === 'vrQuality') { const q = VR_QUALITY[settings.vrQuality]; try { this.app.renderer.xr.setFoveation(q.foveation); } catch { /* 無視 */ } }
    if (key === 'smoothing') this.app.tools.state.smoothing = settings.smoothing;
    sfx.click();
  }

  // 写真を選ぶ（Quest ではブラウザのファイル選択が開く）
  chooseImage() {
    this.notify('写真を選んでください');
    this.app.tools.tools.image.choose().then(() => { this.panelDirty = true; if (this.app.tools.tools.image.pending) this.notify('貼りたい場所をトリガーで選んでください'); });
  }

  // この宮殿に貼ってある画像（文字・付箋は除く、新しい順に6つ）
  recentImages() {
    const w = this.app.world, seen = new Set(), out = [];
    if (!w) return out;
    for (const o of [...w.images.values()].reverse()) {
      if (o.isText || o.isSticky || seen.has(o.src) || !o.texture || !o.texture.image) continue;
      seen.add(o.src); out.push(o);
      if (out.length >= 6) break;
    }
    return out;
  }

  selectCatalog() {
    const list = CATALOG.filter(c => tabOf(c) === this.catMount && !c.hidden);
    const item = list[this.catIndex % list.length];
    const st = this.app.tools.state;
    st.furnitureType = item.id; st.furnitureTone = null; st.furnitureState = null; st.fromShelf = null;
    this.app.tools.tools.furniture.rotOffset = 0;
  }

  thumb(type) {
    if (!this.thumbImgs.has(type)) {
      const img = new Image();
      img.onload = () => { this.panelDirty = true; };
      img.src = this.app.ui.thumb(type);
      this.thumbImgs.set(type, img);
    }
    return this.thumbImgs.get(type);
  }
}

function rr(x, a, b, w, h, r) {
  x.beginPath();
  x.moveTo(a + r, b); x.lineTo(a + w - r, b); x.quadraticCurveTo(a + w, b, a + w, b + r);
  x.lineTo(a + w, b + h - r); x.quadraticCurveTo(a + w, b + h, a + w - r, b + h);
  x.lineTo(a + r, b + h); x.quadraticCurveTo(a, b + h, a, b + h - r);
  x.lineTo(a, b + r); x.quadraticCurveTo(a, b, a + r, b);
  x.closePath();
}
