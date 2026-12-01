// 水晶玉：タップすると、玉の中に今の宮殿の小さなレプリカが数秒だけ浮かぶ
//   形や材質は本物と共有する（写すのは位置と向きだけ）ので、メモリはほとんど増えない
//   ずっと出していると重いので、決まった時間がたったら片づける
import * as THREE from './lib/three.module.min.js';
import { ROOM, disableRaycast } from './world.js';
import { sfx } from './audio.js';

const SHOW = 6.5;     // 見えている時間（秒）
const GROW = 0.5;     // ふくらむ・しぼむ時間（秒）
const INNER = 0.118;  // 玉の中でレプリカが収まる大きさ（m）
const CENTER_Y = 0.11; // 玉の中心の高さ（水晶玉の模型の座標）

export class CrystalBalls {
  constructor(app) {
    this.app = app;
    this.live = new Map(); // furn.id → { group, t }
  }

  handleTap(f) {
    if (!f || f.kind !== 'furniture' || f.type !== 'crystal') return false;
    this.show(f);
    return false; // 選ぶのはそのまま続ける（手ツールのほかの動きはじゃましない）
  }

  show(f) {
    const w = this.app.world;
    if (!w) return;
    this.hide(f);
    // 写すもの：床と壁（天井と、見ている人に近い2枚の壁は外して、中が見えるようにする）
    const cam = new THREE.Vector3(); this.app.camera.getWorldPosition(cam);
    const me = f.root.getWorldPosition(new THREE.Vector3());
    const toCam = cam.sub(me); toCam.y = 0;
    const skip = new Set(['ceiling', Math.abs(toCam.x) > Math.abs(toCam.z) * 0.4 ? (toCam.x > 0 ? 'wall_e' : 'wall_w') : null, Math.abs(toCam.z) > Math.abs(toCam.x) * 0.4 ? (toCam.z > 0 ? 'wall_s' : 'wall_n') : null]);
    // 置く前の見本・カーソルなどは写さない
    const t = this.app.tools;
    const tmp = [t.tools.furniture.ghost, t.tools.image.ghost, t.tools.pen.cursor, t.tools.eraser.cursor].filter(Boolean);
    const vis = tmp.map(o => o.visible); tmp.forEach(o => { o.visible = false; });
    const mini = new THREE.Group();
    for (const key of ['floor', 'wall_n', 'wall_s', 'wall_w', 'wall_e', 'ceiling']) {
      if (skip.has(key)) continue;
      const s = w.surfaces.get(key);
      if (!s) continue;
      const c = copyTree(s.group);
      if (c) mini.add(c);
    }
    const air = copyTree(w.airGroup);
    if (air) mini.add(air);
    tmp.forEach((o, i) => { o.visible = vis[i]; });
    disableRaycast(mini);
    // 部屋の大きさ → 玉の中に収まる大きさ
    const k = INNER / Math.hypot(ROOM.W, ROOM.D);
    const holder = new THREE.Group();
    holder.userData.crystalMini = true;
    holder.position.set(0, CENTER_Y, 0);
    mini.position.set(0, -ROOM.H / 2, 0);
    holder.add(mini);
    holder.scale.setScalar(0.0001);
    f.inner.add(holder);
    // 玉の中の光は、レプリカのあいだは消す
    f.inner.traverse(o => { if (o.userData.crystalCore) o.visible = false; });
    this.live.set(f.id, { f, holder, k, t: 0, start: performance.now() });
    sfx.open();
  }

  hide(f) {
    const L = this.live.get(f.id);
    if (!L) return;
    L.holder.parent && L.holder.parent.remove(L.holder);
    f.inner.traverse(o => { if (o.userData.crystalCore) o.visible = true; });
    this.live.delete(f.id);
  }

  update(dt) {
    for (const [id, L] of this.live) {
      if (!L.f.root.parent || !this.app.world || !this.app.world.furniture.has(id)) { this.live.delete(id); continue; }
      L.t = (performance.now() - L.start) / 1000; // 実際の時刻で数える（重いときも同じ秒数で消える）
      const grow = Math.min(1, L.t / GROW), shrink = Math.min(1, Math.max(0, (SHOW - L.t) / GROW));
      const e = x => x * x * (3 - 2 * x);
      L.holder.scale.setScalar(Math.max(0.0001, L.k * e(Math.min(grow, shrink))));
      L.holder.rotation.y += dt * 0.35;
      if (L.t >= SHOW) this.hide(L.f);
    }
  }

  clear() { for (const L of [...this.live.values()]) this.hide(L.f); }
}

// 形・材質は共有したまま、位置と向きだけを写す
//   （three.js の clone は userData も写そうとして、家具への参照で止まってしまうため）
function copyTree(o) {
  if (!o.visible || (o.userData && o.userData.crystalMini) || o.isLight) return null;
  let c;
  if (o.isMesh) { c = new THREE.Mesh(o.geometry, o.material); c.renderOrder = o.renderOrder; }
  else if (o.isLine) c = new THREE.Line(o.geometry, o.material);
  else c = new THREE.Group();
  c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale);
  for (const ch of o.children) { const cc = copyTree(ch); if (cc) c.add(cc); }
  return c;
}
