// A Personal Interpretation of the Memory Palace
import * as THREE from './lib/three.module.min.js';
import { loadSettings, settings, QUALITY_PPM, isTouchDevice } from './settings.js';
import { Palace, ROOM, setRoomSize } from './world.js';
import { Addons } from './addons.js';
import { Hammer } from './hammer.js';
import { Player } from './player.js';
import { History } from './history.js';
import { Tools } from './tools.js';
import { Input } from './input.js';
import { UI, toggleFullscreen } from './ui.js';
import { PhotoMode } from './photo.js';
import { XRMode } from './xr.js';
import { MusicManager, TRACKS } from './music.js';
import { NotesUI } from './notes.js';
import { EggTimers } from './timer.js';
import { CrystalBalls } from './crystal.js';
import { Letters } from './letters.js';
import { TitleLogo } from './logo.js';
import { Monitors } from './monitors.js';
import { applyVolumes } from './audio.js';
import { sfx, unlockAudio } from './audio.js';
import { buildModel, CATALOG_BY_ID } from './furniture.js';
import * as store from './storage.js';

const AUTOSAVE_MS = 60000;
const CULL_DIST = 4.5;  // これより遠い小物は描かない（設定で「遠くの小物を描かない」のとき）
const CULL_LAYER = 3;

class App {
  constructor() {
    loadSettings();
    const canvas = document.getElementById('view');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.antialias !== false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.pixelRatio));
    this.camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.03, 60);
    this.player = new Player(this.camera);
    this.history = new History(80);
    this.raycaster = new THREE.Raycaster();
    this.world = null;
    this.inGame = false;
    this.exiting = false;
    this.saving = null;

    this.ui = new UI(this);
    this.tools = new Tools(this);
    this.input = new Input(this);
    this.photo = new PhotoMode(this);
    this.xr = new XRMode(this);
    this.music = new MusicManager(this);
    this.notes = new NotesUI(this);
    this.timers = new EggTimers(this);
    this.crystals = new CrystalBalls(this);
    this.letters = new Letters(this);
    this.hammer = new Hammer(this);
    this.addons = new Addons(this);
    this.monitors = new Monitors(this);
    this.history.onChange = () => this.ui.updateUndo();

    this.logo = new TitleLogo(document.getElementById('title-logo'));
    this.pickTitleBird();
    this.titleWorld = new Palace(this.renderer, { ppm: 24, name: 'title' });
    this.time = 0;
    this.clock = new THREE.Clock();

    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.inGame && this.world && this.world.dirty) this.save(false); });
    window.addEventListener('beforeunload', () => { if (this.inGame && this.world && this.world.dirty) this.save(false); });
    document.addEventListener('pointerdown', () => unlockAudio(), { once: true });

    this.resize();
    this.ui.showScreen('title');
    this.loop();
    setInterval(() => { if (settings.autosave && this.inGame && this.world && this.world.dirty && !this.exiting) this.save(false); }, AUTOSAVE_MS);
  }

  get scene() { return this.world ? this.world.scene : this.titleWorld.scene; }

  resize() {
    if (this.renderer.xr.isPresenting) return; // VR 中はヘッドセット側が大きさを決める
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  applySettings() {
    applyVolumes();
    if (!settings.crouch) this.toggleCrouch(false);
    if (this.renderer.xr.isPresenting) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.pixelRatio));
    this.resize();
    this.ui.applyDisplaySettings();
  }

  // ---------- ループ ----------
  loop() {
    // WebXR ではヘッドセットの描画タイミングに合わせる必要があるため setAnimationLoop を使う
    this.renderer.setAnimationLoop(() => this.frame());
  }

  frame() {
    // 描く回数の上限（VR ではヘッドセットに合わせるので制限しない）
    if (settings.fpsCap && !this.xr.active) {
      const now = performance.now();
      if (this.lastFrameAt && now - this.lastFrameAt < 1000 / settings.fpsCap - 2) return;
      this.lastFrameAt = now;
    }
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    if (this.inGame && this.world) {
      if (this.xr.active) this.xr.update(dt);
      else this.input.update(dt);
      this.player.update(dt, this.world.colliders());
      this.checkOutOfBounds();
      this.world.update(dt, this.time);
      this.tools.update();
      this.photo.updateCamera(dt, this.time);
      this.music.update();
      this.monitors.update(dt);
      this.timers.update();
      this.crystals.update(dt);
      this.letters.update(dt);
      this.addons.update(dt);
      this.hammer.update(dt);
      if (this.frameCount % 20 === 0 || this.photo.active !== this._photoWas) { this._photoWas = this.photo.active; this.cullFar(); }
      this.updateNameTags(dt);
      if ((this.frameCount = (this.frameCount || 0) + 1) % 12 === 0) this.ui.updateStick();
      this.renderer.render(this.world.scene, this.camera);
      this.photo.afterRender();
    } else {
      // タイトル背景：白い部屋をゆっくり見回す
      const t = this.time * 0.05;
      this.camera.position.set(Math.sin(t) * 0.6, 1.6, 1.2 + Math.cos(t) * 0.4);
      this.camera.rotation.set(-0.06 + Math.sin(t * 1.7) * 0.05, Math.PI + Math.sin(t) * 0.5, 0, 'YXZ');
      if (this.camera.fov !== settings.fov) { this.camera.fov = settings.fov; this.camera.updateProjectionMatrix(); }
      this.titleWorld.update(dt, this.time);
      this.logo.update(!document.getElementById('title').classList.contains('hidden'));
      this.renderer.render(this.titleWorld.scene, this.camera);
    }
  }

  // 遠くの小物を描かない（レイヤーを分けて、カメラに写らないようにする）
  cullFar() {
    const w = this.world;
    if (!w) return;
    // 撮影モードのあいだは省かない（写真・動画には遠くの小物も写す）
    const on = !!settings.cullFar && !this.photo.active, cam = new THREE.Vector3(), p = new THREE.Vector3();
    this.camera.getWorldPosition(cam);
    for (const f of w.furniture.values()) {
      if (f.def.mount !== 'small') continue;
      const far = on && f.root.getWorldPosition(p).distanceTo(cam) > CULL_DIST;
      if (!!f._culled === far) continue;
      f._culled = far;
      f.root.traverse(o => o.layers.set(far ? CULL_LAYER : 0));
    }
  }

  // 水飲み鳥の「上に浮かぶ」名前：照準（画面の中心）を合わせているか、選んでいるあいだだけ、ふわっと出す
  updateNameTags(dt) {
    const w = this.world;
    if (!w) return;
    const tags = [];
    for (const f of w.furniture.values()) if (f.type === 'drinkingbird' && f.inner && f.inner.userData.nameTag) tags.push(f);
    if (!tags.length) return;
    if ((this.frameCount || 0) % 4 === 0) {
      const h = this.pickAt({ x: 0, y: 0 });
      let o = h && h.target.type === 'object' ? h.target.object : null;
      this.aimedBird = o && o.type === 'drinkingbird' ? o : null;
    }
    for (const f of tags) {
      const sp = f.inner.userData.nameTag;
      const on = f === this.aimedBird || this.tools.isSelected(f);
      const m = sp.material;
      m.opacity += ((on ? 1 : 0) - m.opacity) * Math.min(1, dt * 8);
      sp.visible = m.opacity > 0.02;
      sp.position.y = 0.34 + (1 - m.opacity) * -0.02; // 少し浮き上がりながら出る
    }
  }

  // ---------- ピック ----------
  // ndc：画面上の位置 {x, y}、または VR コントローラーの光線 {ray: {origin, direction}}
  setRay(ndc) {
    if (ndc.ray) this.raycaster.set(ndc.ray.origin, ndc.ray.direction);
    else this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
  }
  pickAll(ndc, ignoreRoot = null) {
    if (!this.world) return [];
    this.setRay(ndc);
    return this.world.pick(this.raycaster, ignoreRoot);
  }
  pickAt(ndc) { return this.pickAll(ndc)[0] || null; }

  // ---------- 宮殿の出入り ----------
  async startNew() {
    const list = await this.listPalaces().catch(() => []);
    const name = await this.ui.prompt('新しい宮殿', 'この宮殿の名前を決めてください。', `宮殿 ${list.length + 1}`, '作る');
    if (!name) return;
    setRoomSize(null); // 新しい宮殿は初期の広さ
    const world = new Palace(this.renderer, { name, ppm: QUALITY_PPM[settings.quality] || 160 });
    await this.enterGame(world, null, true);
    this.save(false);
  }

  async openPalace(id) {
    this.ui.busy(true, '宮殿を開いています…');
    try {
      const data = await store.loadPalace(id);
      if (!data) throw new Error('宮殿が見つかりません');
      this.addons.check(data);   // 使っているアドオンが、このサイトにあるか
      this.addons.prepare(data); // アドオンの家具を先に登録しておく
      const world = await Palace.deserialize(this.renderer, data, QUALITY_PPM[settings.quality] || 160);
      await this.enterGame(world, data.player, false);
    } catch (e) {
      console.error(e);
      this.ui.busy(false);
      this.ui.alert('開けませんでした', String(e.message || e)); sfx.error();
    } finally { this.ui.busy(false); }
  }

  // 今の宮殿を、保存した内容から作り直す（部屋の広さを変えたときなど）
  async rebuildWorld() {
    const w = this.world;
    if (!w) return;
    this.ui.busy(true, '宮殿を作り直しています…');
    try {
      const ps = this.player.state(), fly = this.player.fly;
      const data = JSON.parse(JSON.stringify(w.serialize(ps)));
      this.addons.stopAll(); this.hammer.clear(); this.crystals.clear(); this.letters.clear(); this.music.stopAll(); this.tools.reset();
      w.dispose(); this.world = null;
      this.addons.prepare(data);
      const nw = await Palace.deserialize(this.renderer, data, QUALITY_PPM[settings.quality] || 160);
      await this.enterGame(nw, ps, false);
      nw.stats.visits = Math.max(0, nw.stats.visits - 1);
      if (fly && this.addons.editorOn) this.player.setFly(true);
      this.markDirty(); await this.save(false);
    } catch (e) {
      console.error(e); this.ui.toast('作り直せませんでした：' + (e.message || e), 5000); sfx.error();
    } finally { this.ui.busy(false); }
  }

  async enterGame(world, playerState, isNew) {
    this.world = world;
    this.history.clear();
    this.tools.reset();
    this.tools.attachScene(world.scene);
    this.player.set(playerState || { x: 0, z: 2.6, yaw: 0, pitch: 0 });
    this.player.vel.set(0, 0, 0);
    this.player.zoom = this.player.zoomTarget = 1;
    this.player.frozen = false;
    this.ui.setZoom(false);
    this.ui.showScreen(null);
    this.ui.showHud(true);
    this.ui.setPalaceName(world.name);
    this.ui.setSaveStatus(isNew ? '新しい宮殿' : '読み込みました');
    this.ui.onToolChange(this.tools.current);
    this.ui.updateUndo();
    this.inGame = true;
    this.exiting = false;
    this.input.enable(true);
    this.input.mode = 'lock';
    this.ui.setInputMode('lock');
    // 降り立つ演出
    this.player.eyeOffset = isNew ? 1.1 : 0.25;
    const fade = document.getElementById('fade');
    fade.style.transition = 'none'; fade.classList.add('on');
    void fade.offsetWidth;
    fade.style.transition = ''; fade.classList.remove('on');
    sfx.arrive();
    this.music.syncFromWorld();
    this.letters.enter();
    this.addons.sync();
    world.stats.visits++;
    this.lastSaved = isNew ? null : (this.lastSaved || null);
    this.ui.refreshLockHint();
    if (isNew) setTimeout(() => this.ui.toast(isTouchDevice ? '左側で移動、右側で見回し。下のボタンからツールを選べます' : 'クリックで開始。WASDで移動、マウスで見回し。H で操作説明', 4200), 900);
  }

  leaveGame() {
    this.exitThink(true);
    this.crystals.clear();
    this.letters.clear();
    this.toggleCrouch(false);
    this.addons.stopAll();
    this.hammer.clear();
    this.player.setFly(false);
    this.music.stopAll();
    this.photo.exit();
    this.xr.exit();
    this.input.enable(false);
    this.tools.reset();
    this.inGame = false;
    if (this.world) { this.world.dispose(); this.world = null; }
    setRoomSize(null);
    this.history.clear();
    this.ui.closeAllModals();
    this.ui.showHud(false);
    this.ui.showScreen('title');
  }

  // ---------- 保存 ----------
  // サムネイル：斜め上から部屋全体を見おろした景色（天井と手前の2枚の壁を外して、ミニチュアのように見せる）
  captureThumb() {
    if (this.renderer.xr.isPresenting) return null; // VR 中は撮れない（前のサムネイルを使う）
    try {
      const c = this.renderOverview(768, 432);
      return c ? c.toDataURL('image/jpeg', 0.85) : null;
    } catch (e) { console.warn(e); return null; }
  }

  // 見おろした景色を、指定の大きさの画像（canvas）に描く
  renderOverview(width, height) {
    const R = this.renderer, w = this.world;
    if (!w || R.xr.isPresenting) return null;
    // 細かく描いてから縮めて、線のギザギザを減らす
    const ss = Math.max(1, Math.min(2, 4096 / width, R.capabilities.maxTextureSize / width));
    const W = Math.round(width * ss), H = Math.round(height * ss);
    const rt = new THREE.WebGLRenderTarget(W, H, { colorSpace: THREE.SRGBColorSpace });
    if (!this.overviewCam) this.overviewCam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 100);
    const cam = this.overviewCam;
    cam.aspect = width / height;
    cam.layers.enable(CULL_LAYER); // 見おろした景色には遠くの小物も写す
    cam.position.set(ROOM.W * 1.12, ROOM.H * 3.55, ROOM.D * 1.38);
    cam.lookAt(0.15, 0.55, 0.3);
    cam.updateProjectionMatrix();
    // 隠すもの：天井・手前の壁（ドアの壁と右の壁）・選択枠・カーソル・置く前の見本
    const t = this.tools;
    const hide = [w.surfaces.get('ceiling').group, w.surfaces.get('wall_s').group, w.surfaces.get('wall_e').group,
      t.selHelper, t.hovHelper, this.hammer.model, t.tools.pen.cursor, t.tools.eraser.cursor, t.tools.furniture.ghost, t.tools.image.ghost].filter(Boolean);
    const vis = hide.map(o => o.visible);
    hide.forEach(o => { o.visible = false; });
    const prevTarget = R.getRenderTarget(), prevColor = R.getClearColor(new THREE.Color()), prevAlpha = R.getClearAlpha();
    let pixels;
    try {
      R.setRenderTarget(rt);
      R.setClearColor(0xe6e4df, 1);
      R.clear();
      R.render(w.scene, cam);
      pixels = new Uint8Array(W * H * 4);
      R.readRenderTargetPixels(rt, 0, 0, W, H, pixels);
    } finally {
      R.setRenderTarget(prevTarget);
      R.setClearColor(prevColor, prevAlpha);
      hide.forEach((o, i) => { o.visible = vis[i]; });
      rt.dispose();
    }
    // 上下を反転して canvas へ
    const big = document.createElement('canvas'); big.width = W; big.height = H;
    const bx = big.getContext('2d'), img = bx.createImageData(W, H), row = W * 4;
    for (let y = 0; y < H; y++) img.data.set(pixels.subarray((H - 1 - y) * row, (H - y) * row), y * row);
    bx.putImageData(img, 0, 0);
    if (ss === 1) return big;
    const out = document.createElement('canvas'); out.width = width; out.height = height;
    const ox = out.getContext('2d'); ox.imageSmoothingQuality = 'high';
    ox.drawImage(big, 0, 0, width, height);
    return out;
  }

  // サムネイル画像を端末に保存（その場で大きく描き直す）
  async saveThumbnailImage() {
    if (this.renderer.xr.isPresenting) { this.ui.toast('VR を終えてから保存してください'); return; }
    this.ui.busy(true, '画像を作っています…');
    try {
      await wait(30);
      const c = this.renderOverview(1920, 1080);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const r = await store.downloadBlob(blob, store.thumbFileName(), 'image/png');
      if (r !== 'cancelled') { this.ui.toast('サムネイル画像を保存しました'); sfx.save(); }
    } catch (e) {
      console.error(e); sfx.error(); this.ui.toast('画像を保存できませんでした');
    } finally { this.ui.busy(false); }
  }

  async save(manual) {
    if (!this.world) return;
    if (this.saving) { await this.saving; if (!manual) return; }
    const world = this.world;
    this.saving = (async () => {
      try {
        this.ui.setSaveStatus('保存中…');
        const thumb = this.captureThumb();
        const data = world.serialize(this.player.state());
        await store.savePalace(data, thumb);
        world.dirty = false;
        this.lastSaved = Date.now();
        const d = new Date();
        this.ui.setSaveStatus(`保存済み ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
        if (manual) { this.ui.toast('保存しました'); sfx.save(); }
      } catch (e) {
        console.error(e);
        this.ui.setSaveStatus('保存できませんでした');
        this.ui.toast('保存できませんでした：' + (e.message || e) + '（バックアップの作成をおすすめします）', 5000);
        sfx.error();
      } finally { this.saving = null; }
    })();
    return this.saving;
  }

  markDirty() {
    if (!this.world) return;
    this.world.dirty = true;
    this.ui.setSaveStatus('未保存の変更あり');
  }

  async createBackup() {
    if (!this.world) return;
    this.ui.busy(true, 'バックアップを作成中…');
    try {
      await this.save(false);
      const data = this.world.serialize(this.player.state());
      const r = await store.downloadBackup(data);
      if (r !== 'cancelled') { this.ui.toast('バックアップを作成しました'); sfx.save(); }
    } catch (e) {
      this.ui.toast('バックアップを作成できませんでした：' + (e.message || e)); sfx.error();
    } finally { this.ui.busy(false); }
  }

  // ---------- タイトル画面用 ----------
  listPalaces() { return store.listPalaces(); }
  async renamePalace(id, name) { await store.renamePalace(id, name); }
  async deletePalace(id) { await store.deletePalace(id); }
  async backupById(id) {
    try {
      const data = await store.loadPalace(id);
      if (!data) throw new Error('見つかりません');
      const r = await store.downloadBackup(data);
      if (r !== 'cancelled') { this.ui.toast('バックアップを作成しました'); sfx.save(); }
    } catch (e) { this.ui.toast('作成できませんでした：' + (e.message || e)); sfx.error(); }
  }

  async importBackup() {
    const file = await this.ui.pickFile(`${store.BACKUP_EXT},.json,application/json`);
    if (!file) return;
    let data;
    try { data = await store.readBackupFile(file); this.addons.check(data); } catch (e) { this.ui.alert('読み込めませんでした', e.message); sfx.error(); return; }
    const list = await this.listPalaces().catch(() => []);
    const exists = list.find(m => m.id === data.id);
    if (exists) {
      const choice = await new Promise(resolve => {
        this.ui.openModal((box, close) => {
          box.innerHTML = `<h3>同じ宮殿があります</h3><p></p><div class="stack">
            <button class="btn primary" data-a="over">上書きして読み込む</button>
            <button class="btn" data-a="copy">別の宮殿として読み込む</button>
            <button class="btn" data-a="no">キャンセル</button></div>`;
          box.querySelector('p').textContent = `「${exists.name}」はすでに保存されています。バックアップの内容で上書きしますか？`;
          box.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => close(b.dataset.a); });
        }, { onClose: r => resolve(r || 'no') });
      });
      if (choice === 'no') return;
      if (choice === 'copy') { data.id = store.newId(); data.name = data.name + '（コピー）'; }
    }
    this.ui.busy(true, 'バックアップを読み込み中…');
    try {
      await store.savePalace(data, null);
      this.ui.busy(false);
      sfx.open();
      await this.openPalace(data.id);
      // サムネイルを更新
      setTimeout(() => this.save(false), 1500);
    } catch (e) {
      this.ui.busy(false);
      this.ui.toast('読み込めませんでした：' + (e.message || e)); sfx.error();
    }
  }

  // ---------- ゲーム内の操作 ----------
  undo() { this.tools.active.cancel(); if (this.history.undo()) { sfx.undo(); this.markDirty(); } }
  redo() { this.tools.active.cancel(); if (this.history.redo()) { sfx.redo(); this.markDirty(); } }

  faceSurface() {
    const ndc = (!isTouchDevice && this.input.mode === 'cursor' && this.input.mouse) ? this.input.mouse : { x: 0, y: 0 };
    const t = this.pickAt(ndc);
    if (!t || !t.hit.face) return;
    const n = t.hit.face.normal.clone().transformDirection(t.hit.object.matrixWorld);
    this.player.faceDirection(n.negate());
    sfx.click();
  }

  // しゃがむ・立つ（設定でオンにしたときだけ。VR では自分でしゃがめるので使わない）
  toggleCrouch(force) {
    const p = this.player;
    const on = force !== undefined ? !!force : !p.crouch;
    if (on && (!settings.crouch || !this.inGame || this.xr.active || p.seat)) return;
    if (p.crouch === on) return;
    p.crouch = on;
    this.ui.setCrouch(on);
    sfx.step();
  }

  toggleZoom() {
    const on = this.player.zoomTarget === 1;
    this.player.zoomTarget = on ? 2.4 : 1;
    this.ui.setZoom(on);
    sfx.click();
  }

  onModalOpened() {
    this.input.releasePrimary();
    this.input.exitLock();
    this.input.keys.clear();
    this.ui.refreshLockHint();
  }

  onModalsClosed() {
    if (this.inGame && !this.exiting && !isTouchDevice && this.input.mode === 'lock' && !this.ui.overlay) this.input.requestLock();
    this.ui.refreshLockHint();
  }

  // タイトル画面のロゴ：どこかの宮殿に名前のついた水飲み鳥がいれば、その中から1羽を選んで表示する
  async pickTitleBird() {
    try {
      const metas = await this.listPalaces();
      const all = [];
      for (const m of metas) all.push(...await store.birdsOf(m));
      if (all.length) this.logo.setBird(all[Math.floor(Math.random() * all.length)]);
    } catch (e) { console.warn(e); }
  }

  // ---------- 宮殿の外に出てしまったとき ----------
  //   壁をすり抜けて落ちたり、天井より上に出たりしたら、最初の場所へ戻す
  checkOutOfBounds() {
    const MARGIN = 1.5;
    const p = new THREE.Vector3(); this.camera.getWorldPosition(p);
    const out = Math.abs(p.x) > ROOM.W / 2 + MARGIN || Math.abs(p.z) > ROOM.D / 2 + MARGIN || p.y < -MARGIN || p.y > ROOM.H + MARGIN
      || !Number.isFinite(p.x + p.y + p.z);
    if (!out) return;
    const home = { x: 0, z: 2.6, yaw: 0, pitch: 0 };
    if (this.xr.active && this.xr.rig) {
      // VR：台座ごと動かして、頭が最初の場所に来るようにする
      const rig = this.xr.rig, off = p.clone().sub(rig.position);
      rig.position.set(home.x - off.x, settings.vrHeight || 0, home.z - off.z);
      this.player.pos.x = home.x; this.player.pos.z = home.z;
    } else {
      this.player.seat = null;
      this.player.set(home);
      this.player.vel.set(0, 0, 0);
    }
    sfx.arrive();
    this.ui.toast('宮殿の外に出てしまったので、最初の場所に戻しました', 3000);
  }

  // ---------- 座る ----------
  // 座れる家具なら座面の面を返す（椅子・スツール・ソファ・ベッド）
  seatOf(f) {
    if (!f || f.kind !== 'furniture') return null;
    return f.surfaces.seat || f.surfaces.mattress || null;
  }
  sitOn(f) {
    const seat = this.seatOf(f);
    if (!seat || this.xr.active) return;
    if (this.player.seat) { this.player.standUp(this.world.colliders()); return; }
    seat.group.updateMatrixWorld(true);
    const c = seat.group.localToWorld(new THREE.Vector3(0, 0, 0));
    // 座面の「手前」（家具の正面）を向く
    const fwd = seat.group.localToWorld(new THREE.Vector3(0, -1, 0)).sub(c); fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1);
    fwd.normalize();
    // ソファ・ベッドは座面の手前寄りに座る
    const big = f.type === 'sofa' || f.type === 'bed';
    const sx = c.x + fwd.x * (big ? seat.height * 0.15 : 0.02), sz = c.z + fwd.z * (big ? seat.height * 0.15 : 0.02);
    this.player.sitAt({ x: sx, z: sz, eye: c.y + 0.72, yaw: Math.atan2(-fwd.x, -fwd.z), furn: f });
    this.tools.setSelected(null);
    sfx.place();
    this.ui.toast(isTouchDevice ? '座りました。移動スティックで立ち上がります' : '座りました。移動キーか Space で立ち上がります', 2400);
  }

  // 浮遊モードの線を消す（最後の1本／すべて）。元に戻せる
  async removeAirStrokes(all) {
    const w = this.world;
    if (!w || !w.airStrokes.size) return;
    if (all && !(await this.ui.confirm('浮遊線をすべて消す', `空中に描いた線（${w.airStrokes.size}本）をすべて消します。「元に戻す」で戻せます。`, '消す', true))) return;
    const ids = all ? [...w.airStrokes.keys()] : [[...w.airStrokes.keys()].pop()];
    const datas = ids.map(id => w.removeAirStroke(id)).filter(Boolean);
    this.history.push({ undo: () => datas.forEach(d => w.addAirStroke(d)), redo: () => datas.forEach(d => w.removeAirStroke(d.id)) });
    this.markDirty(); sfx.remove(); this.ui.updateToolPanel();
  }

  // 音楽の再生・停止（キー）：鳴っていれば止め、止まっていれば近いグラモフォンで流す
  toggleMusic() {
    if (!this.world) return;
    if (this.music.furn && this.music.player) { this.music.stop(); this.markDirty(); this.ui.toast('音楽を止めました', 1200); return; }
    const p = this.player.pos, v = new THREE.Vector3();
    const list = [...this.world.furniture.values()].filter(f => f.type === 'gramophone');
    if (!list.length) { this.ui.toast('グラモフォンがありません（家具の「小物」にあります）'); return; }
    list.sort((a, b) => a.root.getWorldPosition(v).distanceTo(new THREE.Vector3(p.x, 1, p.z)) - b.root.getWorldPosition(v).distanceTo(new THREE.Vector3(p.x, 1, p.z)));
    this.music.toggle(list[0]);
    const tr = TRACKS.find(t => t.id === list[0].state.track);
    if (tr) this.ui.toast(`♪ ${tr.name}（${tr.genre}）`, 1600);
    this.ui.onSelectionChange && this.tools.selected === list[0] && this.ui.onSelectionChange(list[0]);
  }

  // グラモフォンを置いたとき：曲を選ぶ
  chooseTrack(furn) {
    if (this.xr.active) { this.xr.openTrackPanel(furn); return; }
    this.ui.openModal((box, close) => {
      box.innerHTML = `<h3>グラモフォン</h3><p>流す曲を選んでください。あとから手ツールでグラモフォンを選んでも変えられます。</p><div class="stack"></div>`;
      const st = box.querySelector('.stack');
      for (const tr of TRACKS) {
        const b = document.createElement('button'); b.className = 'btn track-btn';
        b.innerHTML = '<span></span><small></small>'; b.querySelector('span').textContent = tr.name; b.querySelector('small').textContent = tr.genre;
        b.onclick = () => { close(); this.music.play(furn, tr.id); this.ui.onSelectionChange(furn); };
        st.appendChild(b);
      }
      const later = document.createElement('button'); later.className = 'btn'; later.textContent = '今は流さない';
      later.style.color = 'var(--sub)';
      later.onclick = () => { sfx.click(); close(); };
      st.appendChild(later);
    }, { className: 'center' });
  }

  // ---------- 思考モード：画面のボタンを消して、歩き回りながら考える ----------
  enterThink() {
    if (this.thinking || !this.inGame || this.xr.active || this.photo.active) return;
    const t = this.tools;
    t.active.cancel(); t.setSelected(null); t.setHover(null);
    for (const k of ['pen', 'eraser']) t.tools[k].cursor.visible = false;
    for (const k of ['furniture', 'image']) if (t.tools[k].ghost) t.tools[k].ghost.visible = false; // 置く前の見本も隠す
    this.thinking = true;
    this.thinkPrevDraw = this.input.drawMode;
    if (this.input.drawMode) this.ui.setDrawMode(false);
    this.ui.setDoorHint(false);
    document.body.classList.add('think');
    if (!isTouchDevice && this.input.mode === 'lock' && !this.input.locked) this.input.requestLock();
    sfx.tool();
    this.ui.toast(isTouchDevice ? 'ドアをタップすると思考モードを解除できます' : 'ドアをクリックすると思考モードを解除できます', 4500);
  }

  exitThink(quiet = false) {
    if (!this.thinking) return;
    this.thinking = false;
    document.body.classList.remove('think');
    const cur = this.tools.current;
    if (isTouchDevice && (cur === 'pen' || cur === 'eraser')) this.ui.setDrawMode(this.thinkPrevDraw);
    this.ui.onToolChange(cur);
    if (!quiet) { sfx.open(); this.ui.toast('通常モードに戻りました', 1600); }
  }

  // 思考モード中のクリック・タップ：ドアなら通常モードへ
  thinkClick(ndc) {
    const t = this.pickAt(ndc);
    if (t && t.target.type === 'door') this.exitThink();
  }

  openDoorMenu() {
    if (this.thinking) { this.exitThink(); return; }
    if (this.xr.active) { this.xr.openDoorPanel(); return; }
    if (this.ui.modalOpen || this.exiting) return;
    sfx.open();
    this.ui.openModal((box, close) => {
      box.innerHTML = `<div class="door-art"></div><h3>ドア</h3>
        <p>この宮殿のバックアップファイルを作成できます。ドアから出たあとも、タイトルの「宮殿を読み込む」からバックアップを読み込めば、またここへ戻ってこられます。</p>
        <div class="stack">
          <button class="btn primary" data-a="backup">バックアップを作成</button>
          ${this.addons.editorOn ? '<button class="btn" data-a="custom">宮殿のカスタマイズ（アドオン）</button>' : ''}
          <button class="btn" data-a="exit">ドアから出る（保存して退出）</button>
          <button class="btn" data-a="stay">部屋に戻る</button>
        </div>`;
      box.querySelector('[data-a=backup]').onclick = () => { close(); this.createBackup(); };
      const cu = box.querySelector('[data-a=custom]'); if (cu) cu.onclick = () => { close(); this.addons.openPalaceEditor(); };
      box.querySelector('[data-a=exit]').onclick = () => { this.exiting = true; close(); this.exitThroughDoor(); };
      box.querySelector('[data-a=stay]').onclick = () => { sfx.click(); close(); };
    }, { className: 'center' });
  }

  async exitThroughDoor() {
    this.exitThink(true);
    this.exiting = true;
    this.photo.exit();
    this.input.enable(false);
    this.tools.active.cancel();
    this.tools.setSelected(null);
    this.player.frozen = true;
    // ドアの方を向く
    const doorPos = new THREE.Vector3();
    this.world.door.getWorldPosition(doorPos);
    doorPos.y = 1.5;
    this.player.faceDirection(doorPos.sub(this.camera.position).normalize());
    this.world.doorTarget = 1;
    sfx.door();
    await wait(700);
    this.ui.fade(true);
    await this.save(false);
    await wait(1100);
    this.leaveGame();
    await wait(80);
    this.ui.fade(false);
  }

  openPauseMenu() {
    if (this.ui.modalOpen || this.exiting || !this.inGame) return;
    this.ui.openModal((box, close) => {
      box.innerHTML = `<h3></h3><p class="pm-sub"></p><div class="stack">
        <button class="btn primary" data-a="resume">再開</button>
        <button class="btn" data-a="save">保存する</button>
        <button class="btn" data-a="backup">バックアップを作成</button>
        <button class="btn" data-a="thumb">サムネイル画像を保存</button>
        <button class="btn" data-a="rename">名前を変更</button>
        <button class="btn" data-a="vr">VR で入る</button>
        <button class="btn" data-a="photo">撮影モード</button>
        <button class="btn" data-a="fullscreen">全画面表示の切り替え</button>
        <button class="btn" data-a="settings">設定</button>
        <button class="btn" data-a="help">操作説明</button>
        <button class="btn" data-a="exit">保存してタイトルへ</button>
      </div>`;
      box.querySelector('h3').textContent = this.world.name;
      box.querySelector('.pm-sub').textContent = `家具 ${this.world.furniture.size} ・ 画像 ${this.world.images.size}`;
      const on = (a, fn) => { box.querySelector(`[data-a=${a}]`).onclick = () => { sfx.click(); fn(); }; };
      on('resume', () => close());
      on('save', () => { close(); this.save(true); });
      on('backup', () => { close(); this.createBackup(); });
      on('thumb', () => { close(); this.saveThumbnailImage(); });
      on('rename', async () => {
        const n = await this.ui.prompt('名前を変更', '', this.world.name);
        if (n && this.world) { this.world.name = n; this.ui.setPalaceName(n); box.querySelector('h3').textContent = n; this.markDirty(); }
      });
      on('fullscreen', () => { close(); toggleFullscreen(this.ui); });
      on('photo', () => { close(); this.photo.enter(); });
      on('vr', () => { close(); this.xr.enter(); });
      if (!this.xr.supported) box.querySelector('[data-a=vr]').remove();
      on('settings', () => { close(); this.ui.openSettingsOverlay(); });
      on('help', () => { close(); this.ui.toggleHelp(); });
      on('exit', () => { this.exiting = true; close(); this.exitThroughDoor(); });
    }, { className: 'center' });
  }

  // ---------- 家具のサムネイル ----------
  // 家具の小さな画像（カタログ・見た目の調整のプレビュー）
  renderThumb(type, opts = {}) {
    const def = CATALOG_BY_ID[type];
    const SIZE = opts.size || 140;
    if (!this._thumb) {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xffffff);
      scene.add(new THREE.HemisphereLight(0xffffff, 0xdedede, 2.4));
      const d = new THREE.DirectionalLight(0xffffff, 1.2); d.position.set(2, 3, 4); scene.add(d);
      const cam = new THREE.PerspectiveCamera(28, 1, 0.01, 50);
      this._thumb = { scene, cam };
    }
    const { scene, cam } = this._thumb;
    const out = document.createElement('canvas'); out.width = out.height = SIZE;
    const built = buildModel(type, opts.tone || def.tone, opts.props || {});
    const g = built.group;
    scene.add(g);
    const box = new THREE.Box3().setFromObject(g);
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) * (opts.fit || 0.62) + 0.01;
    const dir = opts.dir ? opts.dir.clone() : def.mount === 'wall' ? new THREE.Vector3(0.45, 0.15, 1) : def.mount === 'ceiling' ? new THREE.Vector3(0.9, -0.35, 1.3) : new THREE.Vector3(1, 0.75, 1.5);
    dir.normalize();
    const dist = r / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    cam.position.copy(center).addScaledVector(dir, dist);
    cam.lookAt(center);
    cam.near = dist / 20; cam.far = dist * 4; cam.updateProjectionMatrix();

    const R = this.renderer;
    const pr = R.getPixelRatio();
    const S = Math.round(SIZE / pr);
    R.setScissorTest(true);
    R.setViewport(0, 0, S, S);
    R.setScissor(0, 0, S, S);
    R.render(scene, cam);
    const ctx = out.getContext('2d');
    ctx.clearRect(0, 0, SIZE, SIZE);
    const px = Math.round(S * pr);
    ctx.drawImage(R.domElement, 0, R.domElement.height - px, px, px, 0, 0, SIZE, SIZE);
    R.setScissorTest(false);
    const size2 = R.getSize(new THREE.Vector2());
    R.setViewport(0, 0, size2.x, size2.y);
    scene.remove(g);
    g.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    return out.toDataURL('image/png');
  }
}

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

window.app = new App();
