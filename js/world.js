// 宮殿（シーン・部屋・ドア・家具・画像の管理と保存形式）
import * as THREE from './lib/three.module.min.js';
import { Surface, setAnisotropy, loadImage } from './surface.js';
import { buildModel, CATALOG_BY_ID, mountRotationX, footprintHalf, TONES, currentMonth } from './furniture.js';
import { newId } from './storage.js';
import { settings } from './settings.js';

// アニメーションを止めても動かす家具（動きが操作の結果を伝えるもの）
const ALWAYS_ANIMATE = new Set(['mailbox', 'eggtimer']);

export const ROOM = { W: 8, D: 8, H: 3.2 };
// 部屋の広さの初期値（アドオン「宮殿エディター」で宮殿ごとに変えられる。ROOM は今の宮殿の広さ）
export const ROOM_DEFAULT = Object.freeze({ W: 8, D: 8, H: 3.2 });
export function setRoomSize(r) { Object.assign(ROOM, ROOM_DEFAULT, r || {}); }
export const DOOR = { w: 0.95, h: 2.12 };

const noRaycast = () => {};
export function disableRaycast(obj) { obj.traverse(o => { o.raycast = noRaycast; }); }

export class Palace {
  constructor(renderer, { id, name, ppm, created }) {
    this.renderer = renderer;
    this.id = id || newId();
    this.name = name || '無題の宮殿';
    this.created = created || Date.now();
    this.ppm = ppm;
    setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xffffff);

    this.surfaces = new Map();
    this.furniture = new Map();
    this.images = new Map();
    // 空中に描いた線（浮遊モード）。当たり判定はない
    this.airStrokes = new Map();
    this.airGroup = new THREE.Group(); this.airGroup.name = 'air-strokes';
    this.dirty = false;
    this.stats = { visits: 0, timeMs: 0, strokes: 0 }; // 訪れた回数・過ごした時間・描いた線
    this.mail = []; // 未来の自分へ出した手紙（届く日時を待っているもの）
    this.custom = null; // 宮殿エディターでの設定 { room: {W, D, H}, wall, floor, light }
    this._colliders = null;
    this.doorOpen = 0; this.doorTarget = 0;

    this.setupLights();
    this.buildRoom();
    this.buildDoor();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xffffff, 0xf0efec, 2.35);
    this.scene.add(hemi);
    this.hemi = hemi; this.baseLight = hemi.intensity;
    const dir = new THREE.DirectionalLight(0xffffff, 0.55);
    dir.position.set(2.5, 6, 3.5);
    this.scene.add(dir);
    const dir2 = new THREE.DirectionalLight(0xffffff, 0.25);
    dir2.position.set(-3, 2, -4);
    this.scene.add(dir2);
    const p = new THREE.PointLight(0xffffff, 3.2, 0, 1.4);
    p.position.set(0, ROOM.H - 0.4, 0);
    this.scene.add(p);
    this.scene.add(this.airGroup);
  }

  buildRoom() {
    const { W, D, H } = ROOM;
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.roomMaterial = mat;
    // 床・天井・壁は別々の材質（宮殿エディターで色を変えられる）
    this.floorMaterial = mat.clone(); this.ceilMaterial = mat.clone();
    const specs = [
      { key: 'floor', w: W, h: D, pos: [0, 0, 0], rot: [-Math.PI / 2, 0, 0], mount: 'floor', label: '床' },
      { key: 'ceiling', w: W, h: D, pos: [0, H, 0], rot: [Math.PI / 2, 0, 0], mount: 'ceiling', label: '天井' },
      { key: 'wall_n', w: W, h: H, pos: [0, H / 2, -D / 2], rot: [0, 0, 0], mount: 'wall', label: '正面の壁' },
      { key: 'wall_s', w: W, h: H, pos: [0, H / 2, D / 2], rot: [0, Math.PI, 0], mount: 'wall', label: 'ドアの壁' },
      { key: 'wall_w', w: D, h: H, pos: [-W / 2, H / 2, 0], rot: [0, Math.PI / 2, 0], mount: 'wall', label: '左の壁' },
      { key: 'wall_e', w: D, h: H, pos: [W / 2, H / 2, 0], rot: [0, -Math.PI / 2, 0], mount: 'wall', label: '右の壁' },
    ];
    for (const s of specs) {
      const m = s.key === 'floor' ? this.floorMaterial : s.key === 'ceiling' ? this.ceilMaterial : mat;
      const surf = new Surface({ key: s.key, width: s.w, height: s.h, ppm: this.ppm, kind: 'room', mount: s.mount, baseMaterial: m, label: s.label, acceptsSmall: s.mount === 'floor' });
      surf.group.position.set(...s.pos);
      surf.group.rotation.set(...s.rot);
      this.scene.add(surf.group);
      this.surfaces.set(s.key, surf);
    }
    this.scene.updateMatrixWorld(true);
  }

  buildDoor() {
    const wall = this.surfaces.get('wall_s');
    const g = new THREE.Group();
    g.position.set(0, -ROOM.H / 2, 0);
    const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const soft = new THREE.MeshLambertMaterial({ color: 0xf7f7f6 });
    const metal = new THREE.MeshLambertMaterial({ color: 0xcfcfcd });
    const { w, h } = DOOR;
    const c = 0.07;
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    // 枠
    add(new THREE.BoxGeometry(c, h + c, 0.05), white, -w / 2 - c / 2, (h + c) / 2, 0.025);
    add(new THREE.BoxGeometry(c, h + c, 0.05), white, w / 2 + c / 2, (h + c) / 2, 0.025);
    add(new THREE.BoxGeometry(w + 2 * c, c, 0.05), white, 0, h + c / 2, 0.025);
    // 向こう側の光
    const light = add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0xffffff }), 0, h / 2, 0.004);
    light.visible = false;
    this.doorLight = light;
    // 扉
    const pivot = new THREE.Group();
    pivot.position.set(-w / 2, 0, 0.012);
    g.add(pivot);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w - 0.01, h - 0.01, 0.04), white);
    panel.position.set(w / 2, h / 2, 0.02);
    pivot.add(panel);
    for (const [py, ph] of [[h * 0.72, h * 0.4], [h * 0.27, h * 0.38]]) {
      const inset = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, ph, 0.006), soft);
      inset.position.set(w / 2, py, 0.042);
      pivot.add(inset);
    }
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.022, 0.022), metal);
    lever.position.set(w - 0.15, 1.0, 0.075);
    pivot.add(lever);
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 20), metal);
    rose.rotation.x = Math.PI / 2; rose.position.set(w - 0.09, 1.0, 0.05);
    pivot.add(rose);
    this.doorPivot = pivot;
    g.traverse(o => { o.userData.target = { type: 'door' }; });
    light.raycast = noRaycast;
    wall.group.add(g);
    this.door = g;
  }

  // ---------- 家具 ----------
  addFurniture({ id, type, tone, host, x, y, rot = 0, scale = 1, state = null }) {
    const def = CATALOG_BY_ID[type];
    if (!def) return null;
    const furn = {
      kind: 'furniture', id: id || newId(), type, def, tone: tone || def.tone,
      root: new THREE.Group(), surfaces: {}, host: null, x: 0, y: 0, rot: 0, scale: 1,
      state: { open: {}, light: true, ...(state ? JSON.parse(JSON.stringify(state)) : {}) },
      openK: {},
    };
    if (!furn.state.open) furn.state.open = {};
    if (type === 'calendar' && !furn.state.month) furn.state.month = currentMonth();
    if (type === 'drinkingbird' && !Number.isFinite(furn.state.seed)) furn.state.seed = Math.random(); // 個体差のもと
    furn.root.userData.object = furn;
    this._buildFurnitureModel(furn, true);
    this.furniture.set(furn.id, furn);
    this.attach(furn, host, x, y, rot, scale);
    return furn;
  }

  _buildFurnitureModel(furn, createSurfaces) {
    const built = buildModel(furn.type, furn.tone, furn.state);
    const inner = built.group;
    inner.rotation.x = mountRotationX(furn.def.mount);
    // 開閉できる部分
    furn.parts = {};
    for (const part of built.parts) {
      furn.parts[part.name] = part;
      part.obj.userData.partName = part.name;
      if (furn.state.open[part.name] === undefined) furn.state.open[part.name] = (built.defaultOpen && built.defaultOpen[part.name]) || 0;
      if (furn.openK[part.name] === undefined) furn.openK[part.name] = furn.state.open[part.name];
      part.apply(furn.openK[part.name]);
    }
    // 明かり（発光している部分）は個別のマテリアルにして点灯・消灯できるようにする
    furn.lights = [];
    if (furn.type !== 'window' && furn.type !== 'crystal') { // 水晶玉の光は点けたり消したりしない
      inner.traverse(o => {
        if (o.isMesh && o.material.emissive && o.material.emissiveIntensity > 0 && o.material.emissive.getHex() !== 0) {
          o.material = o.material.clone();
          o.userData.partName = 'light';
          furn.lights.push({ mesh: o, intensity: o.material.emissiveIntensity, color: o.material.color.clone() });
        }
      });
    }
    inner.traverse(o => { if (o.isMesh) o.userData.target = { type: 'object', object: furn }; });
    for (const spec of built.surfaces) {
      let s = furn.surfaces[spec.name];
      if (!s && createSurfaces) {
        // 小さな面でも書き込めるよう、最低限の解像度を確保する
        const maxDim = Math.max(spec.w, spec.h);
        const minPx = spec.hires || spec.mount === 'face' ? 1024 : 512;
        const ppm = Math.min(Math.max(this.ppm, minPx / maxDim), 4096 / maxDim);
        s = new Surface({
          key: `${furn.id}:${spec.name}`, width: spec.w, height: spec.h, ppm, kind: 'furniture',
          mount: spec.mount, acceptsImages: spec.acceptsImages, acceptsSmall: spec.acceptsSmall, owner: furn, label: spec.label, round: spec.round,
        });
        furn.surfaces[spec.name] = s;
        this.surfaces.set(s.key, s);
      }
      if (s) {
        s.resize(spec.w, spec.h);
        s.group.position.set(...spec.pos);
        s.group.rotation.set(...spec.rot);
        (spec.parent && furn.parts[spec.parent] ? furn.parts[spec.parent].obj : inner).add(s.group);
      }
    }
    if (furn.inner) {
      furn.root.remove(furn.inner);
      furn.inner.traverse(o => { if (o.isMesh && !o.userData.target?.surface) o.geometry.dispose(); });
    }
    furn.inner = inner;
    furn.root.add(inner);
    furn.bounds = built.bounds;
    furn.half = footprintHalf(furn.def.mount, built.bounds);
    furn.animate = built.animate || null;
    this.applyLight(furn);
  }

  setTone(furn, tone) {
    if (!TONES[tone]) return;
    furn.tone = tone;
    this._buildFurnitureModel(furn, false);
    this._colliders = null;
    this.dirty = true;
  }

  // 状態をまるごと置き換えて、形を作り直す（ノートの中身・本棚の中身など）
  setState(furn, state) {
    furn.state = JSON.parse(JSON.stringify(state));
    if (!furn.state.open) furn.state.open = {};
    this.rebuild(furn);
  }
  rebuild(furn) {
    if (!this.furniture.has(furn.id)) return;
    this._buildFurnitureModel(furn, false);
    this._colliders = null;
    this.dirty = true;
  }

  // カレンダーの月など、形が変わる設定
  setProp(furn, key, value) {
    furn.state[key] = value;
    this._buildFurnitureModel(furn, false);
    this.dirty = true;
  }

  // ---------- 開閉・明かり ----------
  isOpenable(furn) { return furn.kind === 'furniture' && Object.keys(furn.parts || {}).length > 0; }
  hasLight(furn) { return furn.kind === 'furniture' && furn.lights && furn.lights.length > 0; }
  anyOpen(furn) { return Object.values(furn.state.open).some(v => v > 0); }

  setOpen(furn, name, open) {
    if (!furn.parts[name]) return;
    furn.state.open[name] = open ? 1 : 0;
    this.dirty = true;
  }
  togglePart(furn, name) {
    if (name === 'light') { this.setLight(furn, !furn.state.light); return 'light'; }
    if (!furn.parts[name]) return null;
    this.setOpen(furn, name, !furn.state.open[name]);
    return furn.state.open[name] ? 'open' : 'close';
  }
  setAllOpen(furn, open) { for (const n of Object.keys(furn.parts)) this.setOpen(furn, n, open); }

  setLight(furn, on) {
    furn.state.light = !!on;
    this.applyLight(furn);
    this.dirty = true;
  }
  applyLight(furn) {
    const on = furn.state.light !== false;
    for (const l of furn.lights || []) {
      l.mesh.material.emissiveIntensity = on ? l.intensity : 0;
      l.mesh.material.color.copy(l.color).multiplyScalar(on ? 1 : 0.82);
      if (l.mesh.userData.flame) l.mesh.visible = on;
    }
  }

  // ---------- 画像 ----------
  async addImage({ id, src, host, x, y, rot = 0, w, h, draw = null, scale = 1, isText = false, isSticky = false }) {
    const img = await loadImage(src);
    return this.addImageFromElement({ id, src, el: img, host, x, y, rot, w, h, draw, scale, isText, isSticky });
  }

  async addImageFromElement({ id, src, el, host, x, y, rot = 0, w, h, draw = null, scale = 1, isText = false, isSticky = false }) {
    const tex = new THREE.Texture(el);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.premultiplyAlpha = true;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    const alpha = isText || /^data:image\/(png|webp|gif)/.test(src);
    const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: alpha, premultipliedAlpha: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const obj = { kind: 'image', id: id || newId(), src, w, h, host: null, x: 0, y: 0, rot: 0, scale: 1, isText, isSticky };
    const ppm = Math.min(Math.max(this.ppm, 1024 / Math.max(w, h)), 2048 / Math.max(w, h));
    const s = new Surface({ key: `${obj.id}:img`, width: w, height: h, ppm, kind: 'image', mount: 'image', baseMaterial: mat, owner: obj, label: isText ? '文字' : isSticky ? '付箋' : '画像', acceptsImages: false });
    // 画像の縁（ごく薄い影）
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.012, h + 0.012), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.06, depthWrite: false }));
    edge.position.z = -0.0006; edge.raycast = noRaycast;
    if (!alpha) s.group.add(edge);
    s.group.userData.object = obj;
    obj.surface = s;
    obj.root = s.group;
    obj.texture = tex;
    s.base.userData.target = { type: 'surface', surface: s };
    this.surfaces.set(s.key, s);
    this.images.set(obj.id, obj);
    if (draw) await s.loadData(draw);
    this.attach(obj, host, x, y, rot, scale);
    return obj;
  }

  // ---------- 配置 ----------
  attach(obj, host, x, y, rot, scale = obj.scale) {
    const c = this.clampToHost(obj, host, x, y, rot, scale);
    if (obj.host !== host) {
      if (obj.kind === 'image') {
        host.imageCount++;
        obj.layer = host.imageCount;
      }
      host.group.add(obj.root);
    }
    obj.host = host; obj.x = c.x; obj.y = c.y; obj.rot = rot; obj.scale = scale;
    const z = obj.kind === 'image' ? 0.0035 + ((obj.layer || 0) % 24) * 0.0009 : 0;
    // 家具は空中に浮かせたり（lift）、傾けたり（tiltX：前後、tiltY：左右）できる
    const st = obj.kind === 'furniture' ? obj.state : null;
    obj.root.position.set(c.x, c.y, z + ((st && st.lift) || 0));
    obj.root.rotation.set((st && st.tiltX) || 0, (st && st.tiltY) || 0, rot, 'ZXY');
    obj.root.scale.setScalar(scale);
    obj.root.updateMatrixWorld(true);
    this._colliders = null;
    this.dirty = true;
  }

  halfExtents(obj, rot, scale) {
    let hx, hy;
    if (obj.kind === 'image') { hx = obj.w / 2; hy = obj.h / 2; }
    else { hx = obj.half.hx; hy = obj.half.hy; }
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    return { ex: (c * hx + s * hy) * scale, ey: (s * hx + c * hy) * scale };
  }

  clampToHost(obj, host, x, y, rot, scale) {
    const { ex, ey } = this.halfExtents(obj, rot, scale);
    const lim = (v, half, size) => {
      const m = size / 2 - half;
      if (m <= 0) return 0;
      return Math.max(-m, Math.min(m, v));
    };
    // 画像・小物は面からはみ出しても中心だけは収める
    const loose = obj.kind === 'image' ? 0.5 : (obj.def && obj.def.mount === 'small' && host.kind === 'furniture') ? 0.15 : 1;
    return { x: lim(x, ex * loose, host.width), y: lim(y, ey * loose, host.height) };
  }

  canHost(obj, host) {
    if (!host) return false;
    if (obj.kind === 'image') return host.acceptsImages && host.kind !== 'image' && !this.isDescendantSurface(host, obj);
    const m = obj.def.mount;
    if (m === 'floor') return host.key === 'floor';
    if (m === 'wall') return host.mount === 'wall';
    if (m === 'ceiling') return host.mount === 'ceiling';
    if (m === 'small') return (host.key === 'floor' || host.acceptsSmall) && !this.isDescendantSurface(host, obj);
    return false;
  }

  // host がobj自身（またはその子孫）の面かどうか
  isDescendantSurface(host, obj) {
    if (!obj || !obj.root) return false;
    let o = host.group;
    while (o) { if (o === obj.root) return true; o = o.parent; }
    return false;
  }

  // 依存（この物の面の上に載っているもの）を集める
  collectTree(obj) {
    const list = [obj];
    const surfs = obj.kind === 'image' ? [obj.surface] : Object.values(obj.surfaces);
    for (const s of surfs) {
      for (const f of this.furniture.values()) if (f.host === s) list.push(...this.collectTree(f));
      for (const im of this.images.values()) if (im.host === s) list.push(...this.collectTree(im));
    }
    return list;
  }

  removeObject(obj) {
    const tree = this.collectTree(obj);
    for (const o of tree) {
      if (o.kind === 'image') { this.images.delete(o.id); this.surfaces.delete(o.surface.key); }
      else { this.furniture.delete(o.id); for (const s of Object.values(o.surfaces)) this.surfaces.delete(s.key); }
    }
    obj.root.parent && obj.root.parent.remove(obj.root);
    this._colliders = null;
    this.dirty = true;
    return { top: obj, tree };
  }

  restoreObject(bundle) {
    for (const o of bundle.tree) {
      if (o.kind === 'image') { this.images.set(o.id, o); this.surfaces.set(o.surface.key, o.surface); }
      else { this.furniture.set(o.id, o); for (const s of Object.values(o.surfaces)) this.surfaces.set(s.key, s); }
    }
    bundle.top.host.group.add(bundle.top.root);
    this._colliders = null;
    this.dirty = true;
  }

  // ---------- 空中の線（浮遊モード） ----------
  // data: { id, color, size(m), alpha, points: [x,y,z, x,y,z, ...] }
  addAirStroke(data) {
    const mesh = buildAirMesh(data);
    if (!mesh) return null;
    this.airGroup.add(mesh);
    this.airStrokes.set(data.id, { data, mesh });
    this.dirty = true;
    return mesh;
  }
  removeAirStroke(id) {
    const a = this.airStrokes.get(id);
    if (!a) return null;
    this.airGroup.remove(a.mesh);
    a.mesh.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    this.airStrokes.delete(id);
    this.dirty = true;
    return a.data;
  }

  // ---------- アドオン ----------
  // USB の穴に差し込まれているアドオン（{ id, name } の一覧、重なりなし）
  pluggedAddons() {
    const out = new Map();
    for (const f of this.furniture.values()) if (f.type === 'usbport' && f.state.addon) out.set(f.state.addon, { id: f.state.addon, name: f.state.addonName || f.state.addon });
    return [...out.values()];
  }
  // 宮殿エディターの色・明るさを反映する（広さは作り直すときに反映）
  applyCustom() {
    const c = this.custom || {};
    this.roomMaterial.color.set(c.wall != null ? c.wall : 0xffffff);
    this.floorMaterial.color.set(c.floor != null ? c.floor : 0xffffff);
    this.ceilMaterial.color.set(c.ceiling != null ? c.ceiling : 0xffffff);
    this.hemi.intensity = this.baseLight * (c.light || 1);
  }

  // ---------- 当たり判定 ----------
  // 家具ひとつの当たり判定の箱（ぶつからない物は null）
  //   床に置いた家具がぶつかる。オブジェクト（自作用の図形）は、ほかの物の上に積んでもぶつかる
  //   オブジェクトは当たり判定を個別にオフにできる（state.noCollide）
  colliderOf(f, ignoreSetting = false) {
    if (!f.def.collide || !f.host || f.grabbed) return null;
    if (f.def.prim ? (!ignoreSetting && f.state.noCollide) : f.host.key !== 'floor') return null;
    const tag = f.inner.userData.nameTag, tp = tag && tag.parent; if (tp) tp.remove(tag);
    const b = new THREE.Box3().setFromObject(f.inner);
    if (tp) tp.add(tag);
    return b.max.y > 0.15 && b.min.y < 1.5 ? b : null; // 頭より上に浮かせた物・床すれすれの物はぶつからない
  }

  colliders() {
    if (!this._colliders) {
      this._colliders = [];
      for (const f of this.furniture.values()) {
        const b = this.colliderOf(f);
        if (b) this._colliders.push(b);
      }
    }
    return this._colliders;
  }

  // ---------- レイキャスト ----------
  pick(raycaster, ignoreRoot = null) {
    const hits = raycaster.intersectObjects(this.scene.children, true);
    const out = [];
    for (const h of hits) {
      if (!h.object.visible) continue;
      let o = h.object, target = null, ignored = false, hidden = false;
      while (o) {
        if (!target && o.userData.target) target = o.userData.target;
        if (ignoreRoot && o === ignoreRoot) ignored = true;
        if (!o.visible) hidden = true;
        o = o.parent;
      }
      if (!target || ignored || hidden) continue;
      out.push({ hit: h, target });
    }
    return out;
  }

  // ---------- 毎フレーム ----------
  update(dt, time) {
    // 軽量化：アニメーションを間引く（3回に1回）・止める
    const lvl = settings.animation || 'full';
    this._animTick = (this._animTick || 0) + 1; this._animDt = (this._animDt || 0) + dt;
    const run = lvl === 'full' || (lvl === 'reduced' && this._animTick % 3 === 0), adt = this._animDt;
    if (run) this._animDt = 0;
    for (const f of this.furniture.values()) {
      if (f.animate) {
        if (ALWAYS_ANIMATE.has(f.type)) f.animate(time, dt);
        else if (run && lvl !== 'off') f.animate(time, lvl === 'reduced' ? adt : dt);
      }
      // 水飲み鳥が飲んだ回数が増えたら、保存の対象にする
      if (f.type === 'drinkingbird' && f.state.drinks !== f._savedDrinks) { f._savedDrinks = f.state.drinks; this.dirty = true; }
      for (const [n, part] of Object.entries(f.parts || {})) {
        const target = f.state.open[n] || 0, k = f.openK[n];
        if (k !== target) {
          const d = target - k;
          f.openK[n] = Math.abs(d) < 0.002 ? target : k + d * (1 - Math.exp(-dt * 9));
          part.apply(easeOut(f.openK[n]));
        }
      }
    }
    for (const s of this.surfaces.values()) s.flush();
    if (this.doorOpen !== this.doorTarget) {
      const d = this.doorTarget - this.doorOpen;
      this.doorOpen += Math.sign(d) * Math.min(Math.abs(d), dt * 1.1);
      this.doorPivot.rotation.y = -this.doorOpen * 1.6;
      this.doorLight.visible = this.doorOpen > 0.01;
    }
  }

  // ---------- 保存 ----------
  serialize(player) {
    const surfaces = {};
    for (const s of this.surfaces.values()) if (s.kind === 'room') { const d = s.toData(); if (d) surfaces[s.key] = d; }
    const furniture = [];
    for (const f of this.furniture.values()) {
      const sd = {};
      for (const [n, s] of Object.entries(f.surfaces)) { const d = s.toData(); if (d) sd[n] = d; }
      furniture.push({ id: f.id, type: f.type, tone: f.tone, host: f.host.key, x: r4(f.x), y: r4(f.y), rot: r4(f.rot), scale: r4(f.scale), state: f.state, surfaces: sd });
    }
    const images = [];
    for (const im of this.images.values()) {
      images.push({ group: im.group || null, id: im.id, host: im.host.key, x: r4(im.x), y: r4(im.y), rot: r4(im.rot), scale: r4(im.scale), w: im.w, h: im.h, src: im.src, layer: im.layer || 0, draw: im.surface.toData(), isText: !!im.isText, isSticky: !!im.isSticky });
    }
    images.sort((a, b) => a.layer - b.layer);
    return {
      version: 1, id: this.id, name: this.name, created: this.created, updated: Date.now(), ppm: this.ppm,
      player: player || null, stats: { ...this.stats, timeMs: Math.round(this.stats.timeMs) }, surfaces, furniture, images, mail: this.mail || [], custom: this.custom || null,
      // この宮殿で使っているアドオン（読み込むときに、サイトに追加されているか確かめる）
      addons: this.pluggedAddons(),
      air: [...this.airStrokes.values()].map(a => {
        const r3 = v => Math.round(v * 1000) / 1000, o = { ...a.data };
        if (o.points) o.points = o.points.map(r3);
        if (o.lines) o.lines = o.lines.map(L => L.map(r3));
        return o;
      }),
    };
  }

  static async deserialize(renderer, data, ppm, onProgress) {
    setRoomSize(data.custom && data.custom.room); // 部屋の広さ（宮殿エディターで変えていれば、その広さ）
    const p = new Palace(renderer, { id: data.id, name: data.name, ppm, created: data.created });
    if (data.stats) Object.assign(p.stats, data.stats);
    if (Array.isArray(data.mail)) p.mail = JSON.parse(JSON.stringify(data.mail));
    if (data.custom) { p.custom = JSON.parse(JSON.stringify(data.custom)); p.applyCustom(); }
    const jobs = [];
    for (const [k, v] of Object.entries(data.surfaces || {})) {
      const s = p.surfaces.get(k);
      if (s) jobs.push(s.loadData(v));
    }
    // 家具（ホストが解決できるまで繰り返す）
    let pending = [...(data.furniture || [])];
    let guard = 0;
    while (pending.length && guard++ < 20) {
      const next = [];
      for (const f of pending) {
        const host = p.surfaces.get(f.host);
        if (!host) { next.push(f); continue; }
        if (!CATALOG_BY_ID[f.type]) continue;
        // 以前のノートでページに描いてあるものは、描いた内容が消えないよう以前の形のままにする
        if (f.type === 'notebook' && f.state && f.state.text === undefined && f.surfaces && (f.surfaces.pageL || f.surfaces.pageR)) f.state = { ...f.state, legacy: true };
        const furn = p.addFurniture({ id: f.id, type: f.type, tone: f.tone, host, x: f.x, y: f.y, rot: f.rot, scale: f.scale || 1, state: f.state });
        for (const [n, d] of Object.entries(f.surfaces || {})) if (furn.surfaces[n]) jobs.push(furn.surfaces[n].loadData(d));
      }
      if (next.length === pending.length) break;
      pending = next;
    }
    for (const a of data.air || []) { try { p.addAirStroke(a); } catch (e) { console.warn(e); } }
    onProgress && onProgress(0.5);
    for (const im of data.images || []) {
      const host = p.surfaces.get(im.host);
      if (!host) continue;
      try {
        const o = await p.addImage({ id: im.id, src: im.src, host, x: im.x, y: im.y, rot: im.rot, w: im.w, h: im.h, draw: im.draw, scale: im.scale || 1, isText: !!im.isText, isSticky: !!im.isSticky });
        if (im.group) o.group = im.group;
      } catch (e) { console.warn(e); }
    }
    await Promise.all(jobs.map(j => j.catch(e => console.warn(e))));
    p.dirty = false;
    return p;
  }

  dispose() {
    for (const s of this.surfaces.values()) s.dispose();
    for (const im of this.images.values()) im.texture.dispose();
    this.scene.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
  }
}

function easeOut(t) { return 1 - Math.pow(1 - t, 2); }
function r4(v) { return Math.round(v * 10000) / 10000; }

// 空中の線の形：なめらかな管（両端は丸く）。当たり判定はつけない
//   points: 手で描いた曲線（なめらかにつなぐ）
//   lines:  直線・矢印・四角・円などの折れ線の配列（角はそのまま、つなぎ目は丸く）
export function buildAirMesh(d) {
  const toV = P => { const a = []; for (let i = 0; i + 2 < P.length; i += 3) a.push(new THREE.Vector3(P[i], P[i + 1], P[i + 2])); return a; };
  const r = Math.max(0.0008, (d.size || 0.008) / 2);
  const mat = new THREE.MeshLambertMaterial({ color: d.color || '#2b2b2e', transparent: (d.alpha ?? 1) < 1, opacity: d.alpha ?? 1, emissive: new THREE.Color(d.color || '#2b2b2e'), emissiveIntensity: 0.25 });
  const g = new THREE.Group();
  const cap = p => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat); m.position.copy(p); g.add(m); };
  if (d.lines) {
    for (const L of d.lines) {
      const pts = toV(L);
      if (!pts.length) continue;
      for (let i = 0; i + 1 < pts.length; i++) {
        if (pts[i].distanceToSquared(pts[i + 1]) < 1e-10) continue;
        g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(pts[i], pts[i + 1]), 1, r, 8, false), mat));
      }
      // つなぎ目と端を丸く（点が多い円は、つなぎ目を間引く）
      const step = pts.length > 24 ? Math.ceil(pts.length / 24) : 1;
      pts.forEach((p, i) => { if (i % step === 0 || i === pts.length - 1) cap(p); });
    }
  } else {
    const pts = toV(d.points || []);
    if (!pts.length) return null;
    if (pts.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      const seg = Math.min(1200, Math.max(8, pts.length * 3));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, 8, false), mat));
    }
    cap(pts[0]); if (pts.length >= 2) cap(pts[pts.length - 1]);
  }
  if (!g.children.length) return null;
  g.userData.air = d.id;
  disableRaycast(g);
  return g;
}
