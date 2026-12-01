// 手紙：未来の自分へ
//   便箋に書く → 封筒に入れる（形・色・シールを選ぶ）→ 郵便ポストに入れて届く日時を決める
//   → 旗が立ち、数十秒するとポストが光って手紙が消える（旗も下がる）
//   → 決めた日時になるとインターホンが鳴り、ドアの下のすき間から封筒がすっと入ってくる
//   届く予定は宮殿のデータ（world.mail）に保存するので、サイトを閉じていても覚えている。
//   日時を過ぎてから宮殿に戻ってきたら、そのときに届く。
import * as THREE from './lib/three.module.min.js';
import { ROOM } from './world.js';
import { audioContext, sfxBus, sfx } from './audio.js';
import { pageCount, PAGE, onFontsReady } from './notes.js';
import { ENV_SHAPES, ENV_COLORS, SEALS, SEAL_COLORS, envLook, envelopeTexture, drawLetterPage, clearLetterCache } from './letterart.js';

const SEND_GLOW = 24;      // ポストに入れてから光り始めるまで（秒）
const SEND_GONE = 26.5;    // いちばん明るくなったところで、手紙が消える（秒）
const SEND_END = 31;       // 旗が下がりきったら、ポストの記録を片づける（秒）
const ARRIVE_DELAY = 2600; // 宮殿に入ってから、届くまでの待ち時間（ミリ秒）
const SLIDE = 1.5;         // ドアの下から入ってくる時間（秒）
const MAX_TEXT = 6000;     // 便箋に書ける文字数

export const isLetter = f => !!f && f.kind === 'furniture' && f.type === 'letter';
export const isEnvelope = f => !!f && f.kind === 'furniture' && f.type === 'envelope';
export const isMailbox = f => !!f && f.kind === 'furniture' && f.type === 'mailbox';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
export function fmtDate(ms, withYear = true) {
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return `${withYear ? d.getFullYear() + '年' : ''}${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）${d.getHours()}:${p(d.getMinutes())}`;
}
// 届く日時の候補
export const PRESETS = [
  ['1分後', () => Date.now() + 60e3],
  ['1時間後', () => Date.now() + 3600e3],
  ['明日', () => Date.now() + 86400e3],
  ['1週間後', () => Date.now() + 7 * 86400e3],
  ['1か月後', () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.getTime(); }],
  ['1年後', () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d.getTime(); }],
];
const minDeliver = () => Date.now() + 60e3;
const roundMin = ms => Math.round(ms / 60e3) * 60e3;

export class Letters {
  constructor(app) {
    this.app = app;
    this.sliding = [];      // ドアの下から入ってくる途中の封筒
    this.queue = [];        // 届く順番を待っている手紙
    this.nextArrive = 0;
    this.lastCheck = 0;
    this.enteredAt = 0;
    this.vr = null;         // VR のパレットで開いている画面
    onFontsReady(() => { clearLetterCache(); this.refresh(); });
  }
  get world() { return this.app.world; }

  refresh() {
    const w = this.world;
    if (!w) return;
    for (const f of w.furniture.values()) if (isLetter(f) || (isEnvelope(f) && f.state.opened)) w.rebuild(f);
  }

  // 宮殿に入ったとき・出たとき
  enter() { this.enteredAt = performance.now(); this.queue = []; this.sliding = []; this.nextArrive = 0; this.vr = null; }
  clear() { this.queue = []; this.sliding = []; this.vr = null; }

  // ---------- 手ツールでタップしたとき ----------
  handleTap(f) {
    if (isLetter(f)) { this.openLetter(f); return true; }
    if (isEnvelope(f)) { this.openEnvelope(f); return true; }
    if (isMailbox(f)) { this.openMailbox(f); return true; }
    return false;
  }

  // ---------- 状態の書き換え（元に戻せる） ----------
  setState(f, patch) {
    const w = this.world, before = JSON.parse(JSON.stringify(f.state));
    const after = { ...JSON.parse(JSON.stringify(f.state)), ...patch };
    for (const k of Object.keys(after)) if (after[k] === null) delete after[k];
    w.setState(f, after);
    this.app.history.push({ undo: () => w.setState(f, before), redo: () => w.setState(f, after) });
    this.app.markDirty();
  }
  // 家具を別の家具に置き換える（便箋 → 封筒）
  replace(f, type, state) {
    const w = this.world;
    const nf = w.addFurniture({ type, tone: 'white', host: f.host, x: f.x, y: f.y, rot: f.rot, state });
    if (!nf) return null;
    let a = w.removeObject(f), b = null;
    this.app.tools.deselectIf(f);
    this.app.history.push({
      undo: () => { b = w.removeObject(nf); this.app.tools.deselectIf(nf); w.restoreObject(a); },
      redo: () => { a = w.removeObject(f); this.app.tools.deselectIf(f); if (b) w.restoreObject(b); },
    });
    this.app.tools.setSelected(nf);
    this.app.markDirty();
    return nf;
  }
  // 隣に家具を置く（封筒から便箋を取り出す）
  placeBeside(f, type, state, dx = 0.2) {
    const w = this.world, c = Math.cos(f.rot), s = Math.sin(f.rot);
    const nf = w.addFurniture({ type, tone: 'white', host: f.host, x: f.x + c * dx, y: f.y + s * dx, rot: f.rot, state });
    if (!nf) return null;
    let b = null;
    this.app.history.push({ undo: () => { b = w.removeObject(nf); this.app.tools.deselectIf(nf); }, redo: () => { if (b) w.restoreObject(b); } });
    return nf;
  }

  // 便箋に書く
  writeLetter(f, text) {
    text = Array.from(text || '').slice(0, MAX_TEXT).join('');
    this.setState(f, { text });
  }
  // 便箋を封筒に入れる
  seal(f, look) {
    const text = f.state.text || '';
    if (!text.trim()) { sfx.error(); this.toast('先に便箋に書いてください'); return null; }
    const env = envLook(look);
    this.lastLook = env;
    const nf = this.replace(f, 'envelope', { env, letter: text, writtenAt: Date.now() });
    if (nf) { sfx.paste(); this.toast('封筒に入れました。タップするとポストに出せます', 2600); }
    return nf;
  }
  // 封筒を開ける（ふたが開いて、便箋が少しのぞく）
  openSeal(f) { if (!f.state.opened) this.setState(f, { opened: true }); }
  // 便箋を取り出して、封筒の隣に置く（封筒は空になって残る）
  takeOut(f) {
    const text = f.state.letter || '';
    if (!text) { sfx.error(); this.toast('封筒の中は空です'); return null; }
    const nf = this.placeBeside(f, 'letter', { text, seed: Math.random() }, Math.max(0.16, ENV_SHAPES[envLook(f.state.env).shape].w * 0.5 + 0.1));
    this.setState(f, { letter: '', opened: true });
    sfx.pick();
    return nf;
  }

  // ---------- ポストに出す ----------
  mailboxes() { return this.world ? [...this.world.furniture.values()].filter(isMailbox) : []; }
  nearestMailbox(from) {
    const p = new THREE.Vector3();
    if (from && from.root) from.root.getWorldPosition(p); else this.app.camera.getWorldPosition(p);
    let best = null, bd = Infinity;
    for (const m of this.mailboxes()) { const d = m.root.getWorldPosition(new THREE.Vector3()).distanceTo(p); if (d < bd) { bd = d; best = m; } }
    return best;
  }
  canPost(env) {
    if (!env.state.letter) return '封筒の中が空です';
    const m = this.nearestMailbox(env);
    if (!m) return '郵便ポストがありません（家具の「床」から置けます）';
    if (m.state.outgoing && !m.state.outgoing.done) return 'ポストが手紙を送っているところです。少し待ってください';
    return null;
  }
  post(env, deliverAt) {
    const why = this.canPost(env);
    if (why) { sfx.error(); this.toast(why); return false; }
    const w = this.world, box = this.nearestMailbox(env);
    deliverAt = Math.max(minDeliver(), roundMin(deliverAt));
    const mail = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), env: envLook(env.state.env), letter: env.state.letter, writtenAt: env.state.writtenAt || Date.now(), sentAt: Date.now(), deliverAt };
    // 封筒はポストの中へ（取り消しはできない：送ったあとは、ポストから取り戻す）
    this.app.tools.deselectIf(env);
    w.removeObject(env);
    const st = JSON.parse(JSON.stringify(box.state));
    st.outgoing = mail;
    w.setState(box, st);
    this.app.history.clear();
    this.app.markDirty();
    this.app.save(false);
    sfx.place(); setTimeout(() => this.flagSound(box), 350);
    this.toast(`${fmtDate(deliverAt)} に届きます`, 3200);
    return true;
  }
  // 出した手紙を取り戻す（ポストの前の床に置く）
  recall(box, id) {
    const w = this.world;
    const i = (w.mail || []).findIndex(m => m.id === id);
    if (i < 0) return false;
    const m = w.mail[i];
    const floor = w.surfaces.get('floor');
    const p = floor.worldToLocal(box.root.getWorldPosition(new THREE.Vector3()));
    const c = Math.cos(box.rot), s = Math.sin(box.rot);
    const nf = w.addFurniture({ type: 'envelope', tone: 'white', host: floor, x: p.x - s * 0.45, y: p.y + c * 0.45, rot: box.rot, state: { env: m.env, letter: m.letter, writtenAt: m.writtenAt } });
    w.mail.splice(i, 1);
    this.app.history.clear();
    this.app.markDirty(); this.app.save(false);
    sfx.pick();
    this.toast('手紙を取り戻しました（ポストの前に置きました）', 2600);
    return nf;
  }
  scheduled() { return ((this.world && this.world.mail) || []).slice().sort((a, b) => a.deliverAt - b.deliverAt); }

  // ---------- 毎フレーム ----------
  update(dt) {
    const w = this.world;
    if (!w || !this.app.inGame) return;
    const now = Date.now(), t = performance.now();
    // ポスト：しばらくすると光って、手紙が消える（＝送られる）
    for (const box of this.mailboxes()) {
      const out = box.state.outgoing;
      if (!out) continue;
      const age = (now - out.sentAt) / 1000;
      if (!out.done && age >= SEND_GONE) {
        out.done = true;
        if (!w.mail) w.mail = [];
        const { done, ...m } = out;
        if (!w.mail.some(x => x.id === m.id)) w.mail.push(m);
        if (age < SEND_END) this.whoosh(box);
        this.app.markDirty(); this.app.save(false);
      }
      if (out.done && age >= SEND_END) { delete box.state.outgoing; this.app.markDirty(); }
    }
    // 届く日時になった手紙（宮殿に入ってすぐは少し待ってから）
    if (t - this.lastCheck > 1000 && t - this.enteredAt > ARRIVE_DELAY) {
      this.lastCheck = t;
      for (const m of w.mail || []) if (m.deliverAt <= now && !this.queue.includes(m)) this.queue.push(m);
    }
    if (this.queue.length && t >= this.nextArrive && !this.sliding.length) {
      const m = this.queue.shift();
      this.nextArrive = t + 3200;
      this.deliver(m);
    }
    // ドアの下から封筒がすっと入ってくる
    for (const s of [...this.sliding]) {
      if (!w.furniture.has(s.f.id)) { this.sliding.splice(this.sliding.indexOf(s), 1); continue; }
      const k = (t - s.start) / 1000 - s.wait;
      if (k < 0) { s.f.root.visible = false; continue; }
      s.f.root.visible = true;
      const e = Math.min(1, k / SLIDE), ease = 1 - Math.pow(1 - e, 3);
      s.f.root.position.y = s.y0 + (s.y1 - s.y0) * ease;
      s.f.root.position.x = s.x0 + (s.x1 - s.x0) * ease;
      s.f.root.updateMatrixWorld(true);
      if (e >= 1) {
        w.attach(s.f, s.f.host, s.x1, s.y1, s.f.rot);
        this.sliding.splice(this.sliding.indexOf(s), 1);
      }
    }
  }

  // 手紙が届く：インターホン → ドアの下から封筒
  deliver(m) {
    const w = this.world;
    const i = (w.mail || []).indexOf(m);
    if (i < 0) return;
    w.mail.splice(i, 1);
    const floor = w.surfaces.get('floor');
    const door = -ROOM.D / 2; // 床の面での、ドアの壁の位置
    const n = this.sliding.length + this.queue.length;
    const x1 = (Math.random() - 0.5) * 0.3 + (n % 2 ? 0.18 : -0.1), y1 = door + 0.5 + Math.random() * 0.12, rot = Math.PI + (Math.random() - 0.5) * 0.5;
    const f = w.addFurniture({ type: 'envelope', tone: 'white', host: floor, x: x1, y: y1, rot, state: { env: m.env, letter: m.letter, writtenAt: m.writtenAt, delivered: { sentAt: m.sentAt, deliverAt: m.deliverAt, at: Date.now() } } });
    if (!f) return;
    f.root.visible = false;
    this.sliding.push({ f, start: performance.now(), wait: 1.6, x0: x1 * 0.6, y0: door - 0.16, x1, y1 });
    this.doorbell();
    setTimeout(() => this.slideSound(), 1600);
    this.app.history.clear();
    this.app.markDirty(); this.app.save(false);
    setTimeout(() => this.toast('手紙が届きました（ドアの下）。タップすると開けられます', 3600), 1700);
    if (this.app.xr.active) setTimeout(() => this.app.xr.notify('手紙が届きました（ドアの下）'), 1700);
  }

  // ---------- 音 ----------
  out(pos, ttl = 4000) {
    const c = audioContext();
    if (!c || c.state !== 'running') return null;
    const p = c.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 1.2; p.rolloffFactor = 0.6;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(sfxBus());
    setTimeout(() => { try { p.disconnect(); } catch { /* 無視 */ } }, ttl);
    return { c, p };
  }
  // インターホン「ピンポーン」（ドアのほうから聞こえる）
  doorbell() {
    const o = this.out(new THREE.Vector3(0, 1.6, ROOM.D / 2 + 0.3));
    if (!o) return;
    const { c, p } = o, t0 = c.currentTime + 0.02;
    [[659.3, 0, 0.9], [523.3, 0.5, 1.8]].forEach(([fq, at, len]) => {
      for (const [mul, a] of [[1, 1], [2, 0.18], [3, 0.06]]) {
        const g = c.createGain(); g.connect(p);
        const os = c.createOscillator(); os.type = 'sine'; os.frequency.value = fq * mul; os.connect(g);
        const t = t0 + at; os.start(t); os.stop(t + len + 0.05);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.26 * a, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      }
    });
  }
  // 紙が床をすべる「すーっ」
  slideSound() {
    const o = this.out(new THREE.Vector3(0, 0.05, ROOM.D / 2 - 0.3));
    if (!o) return;
    const { c, p } = o, t = c.currentTime;
    const n = c.createBufferSource(); n.buffer = noise(c, 1.6);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(5200, t); bp.frequency.exponentialRampToValueAtTime(2200, t + SLIDE);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + SLIDE);
    n.connect(bp); bp.connect(g); g.connect(p); n.start(t); n.stop(t + SLIDE + 0.05);
  }
  // 旗を立てる「カチャン」
  flagSound(box) {
    const o = this.out(box.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.1, 0)));
    if (!o) return;
    const { c, p } = o, t = c.currentTime;
    for (const [fq, at] of [[1800, 0], [2500, 0.07]]) {
      const g = c.createGain(); g.connect(p);
      const os = c.createOscillator(); os.type = 'triangle'; os.frequency.value = fq; os.connect(g); os.start(t + at); os.stop(t + at + 0.12);
      g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.1, t + at + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.1);
    }
  }
  // 送られるときのきらきらした音
  whoosh(box) {
    const o = this.out(box.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.1, 0)));
    if (!o) return;
    const { c, p } = o, t = c.currentTime;
    [1046, 1318, 1568, 2093].forEach((fq, i) => {
      const g = c.createGain(); g.connect(p);
      const os = c.createOscillator(); os.type = 'sine'; os.frequency.value = fq; os.connect(g);
      const s = t + i * 0.07; os.start(s); os.stop(s + 0.9);
      g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.06, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.85);
    });
  }

  toast(msg, ms) { if (this.app.xr.active) this.app.xr.notify(msg); else this.app.ui.toast(msg, ms); }

  // =====================================================================
  // 画面（PC・スマホ）
  // =====================================================================
  // 便箋を置いたとき：今書くか、あとで書くか
  askWrite(f) {
    if (this.app.xr.active) { this.openVR('letter', f); return; }
    this.app.ui.openModal((box, close) => {
      box.innerHTML = `<h3>便箋を置きました</h3><p>今すぐ手紙を書きますか？　あとで書くときは、便箋をタップしてください。</p>
        <div class="row"><button class="btn" data-a="later">あとで書く</button><button class="btn primary" data-a="now">今書く</button></div>`;
      box.querySelector('[data-a=later]').onclick = () => { sfx.click(); close(); };
      box.querySelector('[data-a=now]').onclick = () => { close(); if (this.world.furniture.has(f.id)) this.openLetter(f); };
    }, { className: 'timer-modal' });
  }
  // 便箋：書く → 封筒に入れる
  openLetter(f) {
    if (this.app.xr.active) { this.openVR('letter', f); return; }
    sfx.open();
    this.app.ui.openModal((box, close) => {
      box.innerHTML = `
        <div class="note-head"><h3>便箋</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <p class="letter-hint">未来の自分への手紙を書きましょう。1枚に収まらないときは、自動で2枚目・3枚目に続きます。</p>
        <textarea class="input note-text letter-text" rows="10" maxlength="${MAX_TEXT}" placeholder="拝啓　未来の自分へ"></textarea>
        <div class="note-edit-bar"><span class="note-pages"></span></div>
        <div class="row"><button class="btn" data-a="save">保存</button><button class="btn primary" data-a="seal">封筒に入れる</button></div>`;
      const ta = box.querySelector('textarea'), info = box.querySelector('.note-pages'), sealB = box.querySelector('[data-a=seal]');
      ta.value = f.state.text || '';
      const upd = () => { const n = pageCount(ta.value); info.textContent = `便箋 ${n} 枚・${Array.from(ta.value).length} 文字`; sealB.disabled = !ta.value.trim(); };
      ta.addEventListener('input', upd); upd();
      const save = () => { if ((f.state.text || '') !== ta.value && this.world.furniture.has(f.id)) this.writeLetter(f, ta.value); };
      box.querySelector('[data-a=save]').onclick = () => { save(); sfx.save(); close(); };
      sealB.onclick = () => { save(); close(); this.openDesign(f); };
      box.querySelector('.note-x').onclick = () => { save(); sfx.click(); close(); };
      ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); box.querySelector('[data-a=save]').click(); } });
    }, { className: 'note-modal note-editor letter-modal', dismissable: false });
  }

  // 封筒のデザインを選ぶ
  openDesign(f) {
    if (this.app.xr.active) { this.openVR('design', f); return; }
    let look = envLook(this.lastLook);
    sfx.open();
    this.app.ui.openModal((box, close) => {
      box.innerHTML = `
        <div class="note-head"><h3>封筒を選ぶ</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <div class="env-preview"><canvas></canvas></div>
        <div class="env-rows"></div>
        <div class="row"><button class="btn" data-a="cancel">やめる</button><button class="btn primary" data-a="ok">封をする</button></div>`;
      const cv = box.querySelector('canvas'), rows = box.querySelector('.env-rows');
      const draw = () => drawEnvelopePreview(cv, look, 420, 260);
      const build = () => {
        rows.innerHTML = '';
        const row = (title, items) => { const r = document.createElement('div'); r.className = 'env-row'; const l = document.createElement('span'); l.className = 'env-label'; l.textContent = title; r.appendChild(l); items.forEach(b => r.appendChild(b)); rows.appendChild(r); };
        const chip = (t, on, fn, color) => { const b = document.createElement('button'); b.className = color != null ? 'tone' + (on ? ' on' : '') : 'chip' + (on ? ' on' : ''); if (color != null) { b.style.background = '#' + color.toString(16).padStart(6, '0'); b.title = t; } else b.textContent = t; b.onclick = () => { sfx.click(); fn(); build(); draw(); }; return b; };
        row('形', Object.entries(ENV_SHAPES).map(([k, v]) => chip(v.name, look.shape === k, () => { look.shape = k; })));
        row('色', Object.entries(ENV_COLORS).map(([k, v]) => chip(v[0], look.color === k, () => { look.color = k; }, v[1])));
        row('シール', Object.entries(SEALS).map(([k, v]) => chip(v, look.seal === k, () => { look.seal = k; })));
        row('シールの色', Object.entries(SEAL_COLORS).map(([k, v]) => chip(v[0], look.sealColor === k, () => { look.sealColor = k; }, v[1])));
      };
      build(); draw();
      box.querySelector('[data-a=ok]').onclick = () => { close(); if (this.world.furniture.has(f.id)) this.seal(f, look); };
      box.querySelector('[data-a=cancel]').onclick = () => { sfx.click(); close(); };
      box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
    }, { className: 'env-modal' });
  }

  // 封筒：開けて読む・便箋を取り出す・ポストに入れる
  openEnvelope(f) {
    if (this.app.xr.active) { this.openVR('env', f); return; }
    sfx.open();
    this.app.ui.openModal((box, close) => {
      const st = f.state, dl = st.delivered;
      box.innerHTML = `
        <div class="note-head"><h3>${dl ? '届いた手紙' : '封筒'}</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <div class="env-preview"><canvas></canvas></div>
        <p class="env-info"></p>
        <div class="row env-actions"></div>`;
      drawEnvelopePreview(box.querySelector('canvas'), envLook(st.env), 420, 240, !!st.opened);
      box.querySelector('.env-info').textContent = envInfo(st);
      const acts = box.querySelector('.env-actions');
      const btn = (t, fn, cls = '') => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = t; b.onclick = fn; acts.appendChild(b); return b; };
      if (st.letter) btn(st.opened ? '読む' : '開けて読む', () => { close(); this.openSeal(f); sfx.page ? sfx.page() : sfx.click(); this.openReader(f); }, 'primary');
      if (st.letter && st.opened) btn('便箋を取り出す', () => { close(); this.takeOut(f); });
      if (st.letter && !dl) btn('ポストに入れる', () => { close(); this.openSend(f); });
      box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
    }, { className: 'env-modal' });
  }

  // 手紙を読む（ページをめくる）
  openReader(f) {
    if (this.app.xr.active) { this.openVR('read', f); return; }
    const text = f.state.letter || '';
    const total = pageCount(text);
    let idx = 0;
    this.app.ui.openModal((box, close) => {
      box.innerHTML = `
        <div class="note-head"><h3>手紙</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <p class="env-info"></p>
        <div class="note-stage"><button class="note-nav prev" aria-label="前の便箋">‹</button><canvas class="note-page"></canvas><button class="note-nav next" aria-label="次の便箋">›</button></div>
        <div class="note-count-row"><button class="note-mini prev" aria-label="前の便箋">‹</button><span class="note-count"></span><button class="note-mini next" aria-label="次の便箋">›</button></div>`;
      box.querySelector('.env-info').textContent = envInfo(f.state);
      const cv = box.querySelector('canvas'), count = box.querySelector('.note-count');
      const render = () => {
        const dpr = Math.min(2, window.devicePixelRatio || 1), k = PAGE.W * 0.8 * dpr / PAGE.W;
        cv.width = Math.round(PAGE.W * k); cv.height = Math.round(PAGE.H * k);
        const x = cv.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0);
        drawLetterPage(x, text, idx);
        count.textContent = `${idx + 1} / ${total} 枚目`;
        box.querySelectorAll('.prev').forEach(b => { b.disabled = idx <= 0; });
        box.querySelectorAll('.next').forEach(b => { b.disabled = idx >= total - 1; });
      };
      const go = d => { const ni = Math.max(0, Math.min(total - 1, idx + d)); if (ni !== idx) { idx = ni; sfx.click(); render(); } };
      box.querySelectorAll('.prev').forEach(b => { b.onclick = () => go(-1); });
      box.querySelectorAll('.next').forEach(b => { b.onclick = () => go(1); });
      let sx = null;
      cv.addEventListener('pointerdown', e => { sx = e.clientX; });
      cv.addEventListener('pointerup', e => { if (sx === null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); else { const r = cv.getBoundingClientRect(); go(e.clientX - r.left > r.width / 2 ? 1 : -1); } });
      const onKey = e => { if (!box.isConnected) { window.removeEventListener('keydown', onKey); return; } if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); };
      window.addEventListener('keydown', onKey);
      box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
      render();
    }, { className: 'note-modal' });
  }

  // 届く日時を決めて、ポストに入れる
  openSend(f) {
    const why = this.canPost(f);
    if (why) { sfx.error(); this.toast(why, 3000); return; }
    if (this.app.xr.active) { this.openVR('send', f); return; }
    let at = roundMin(PRESETS[2][1]());
    sfx.open();
    this.app.ui.openModal((box, close) => {
      box.innerHTML = `
        <div class="note-head"><h3>ポストに入れる</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <p>未来の自分に届く日時を決めてください。その日時に、ドアの下から届きます。<br>（サイトを閉じていても覚えていて、過ぎてから宮殿に戻ったときに届きます）</p>
        <div class="send-presets"></div>
        <label class="note-label">届く日時<input type="datetime-local" class="input send-at"></label>
        <p class="send-when"></p>
        <div class="row"><button class="btn" data-a="cancel">やめる</button><button class="btn primary" data-a="ok">ポストに入れる</button></div>`;
      const inp = box.querySelector('.send-at'), when = box.querySelector('.send-when'), pre = box.querySelector('.send-presets');
      const toLocal = ms => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60e3); return d.toISOString().slice(0, 16); };
      const show = () => { inp.value = toLocal(at); when.textContent = at < minDeliver() - 30e3 ? '1分以上先の日時にしてください' : `${fmtDate(at)} に届きます`; when.classList.toggle('warn', at < minDeliver() - 30e3); };
      for (const [name, fn] of PRESETS) { const b = document.createElement('button'); b.className = 'chip'; b.textContent = name; b.onclick = () => { sfx.click(); at = roundMin(fn()); show(); }; pre.appendChild(b); }
      inp.min = toLocal(Date.now());
      inp.addEventListener('change', () => { const v = new Date(inp.value).getTime(); if (Number.isFinite(v)) { at = v; show(); } });
      show();
      box.querySelector('[data-a=ok]').onclick = () => {
        if (at < minDeliver() - 30e3) { sfx.error(); show(); return; }
        close(); if (this.world.furniture.has(f.id)) this.post(f, at);
      };
      box.querySelector('[data-a=cancel]').onclick = () => { sfx.click(); close(); };
      box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
    }, { className: 'send-modal' });
  }

  // 郵便ポスト：出した手紙の一覧
  openMailbox(box0) {
    if (this.app.xr.active) { this.openVR('mailbox', box0); return; }
    sfx.open();
    this.app.ui.openModal((box, close) => {
      const render = () => {
        const list = this.scheduled(), out = box0.state.outgoing;
        box.innerHTML = `
          <div class="note-head"><h3>郵便ポスト</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
          <p>${out && !out.done ? 'いま手紙を送っています…' : '便箋に書いて封筒に入れたら、封筒をタップして「ポストに入れる」を選んでください。'}</p>
          <h4 class="mail-h">届くのを待っている手紙（${list.length}通）</h4>
          <div class="mail-list"></div>`;
        const ul = box.querySelector('.mail-list');
        if (!list.length) { const p = document.createElement('p'); p.className = 'mail-empty'; p.textContent = 'まだありません'; ul.appendChild(p); }
        for (const m of list) {
          const row = document.createElement('div'); row.className = 'mail-row';
          const cv = document.createElement('canvas'); drawEnvelopePreview(cv, m.env, 84, 56);
          const tx = document.createElement('div'); tx.className = 'mail-text';
          tx.innerHTML = `<b></b><span></span>`;
          tx.querySelector('b').textContent = `${fmtDate(m.deliverAt)} に届く`;
          tx.querySelector('span').textContent = `${fmtDate(m.sentAt)} に出した手紙`;
          const b = document.createElement('button'); b.className = 'btn small'; b.textContent = '取り戻す';
          b.onclick = () => { if (this.recall(box0, m.id)) render(); };
          row.append(cv, tx, b); ul.appendChild(row);
        }
        box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
      };
      render();
    }, { className: 'mailbox-modal' });
  }

  // =====================================================================
  // VR のパレット
  // =====================================================================
  openVR(view, f, extra = {}) {
    const xr = this.app.xr;
    if (xr.thinking) xr.exitThink(true);
    this.vr = { view, f, page: 0, look: envLook(this.lastLook), at: roundMin(PRESETS[2][1]()), ...extra };
    xr.mode = 'letter';
    if (!xr.panelOn) xr.recenterPanel();
    xr.panelDirty = true;
    sfx.open();
  }
  drawVR(xr, x, B, font, CW) {
    const v = this.vr, w = this.world;
    const back = () => { xr.mode = 'main'; this.vr = null; };
    if (!v || !w || !w.furniture.has(v.f.id)) { back(); return; }
    const f = v.f, title = t => { x.fillStyle = '#2b2b2e'; x.textAlign = 'left'; x.font = `500 34px ${font}`; x.fillText(t, 36, 116); };
    const sub = (t, y = 160) => { x.fillStyle = '#85858b'; x.textAlign = 'left'; x.font = `400 24px ${font}`; x.fillText(t, 36, y); };
    const page = (text, idx, px = 36, py = 140, pw = 330) => {
      if (!this.pageCv) { this.pageCv = document.createElement('canvas'); this.pageCv.width = 600; this.pageCv.height = 848; }
      const c = this.pageCv.getContext('2d'); c.setTransform(600 / PAGE.W, 0, 0, 848 / PAGE.H, 0, 0); drawLetterPage(c, text, idx); c.setTransform(1, 0, 0, 1, 0, 0);
      x.save(); x.shadowColor = 'rgba(0,0,0,0.15)'; x.shadowBlur = 16; x.drawImage(this.pageCv, px, py, pw, pw * 848 / 600); x.restore();
    };
    const envPic = (look, bx, by, bw, bh, opened = false) => {
      if (!this.envCv) this.envCv = document.createElement('canvas');
      drawEnvelopePreview(this.envCv, look, bw, bh, opened);
      x.drawImage(this.envCv, bx, by, bw, bh);
    };
    if (v.view === 'letter') {
      const text = f.state.text || '', total = pageCount(text);
      v.page = Math.max(0, Math.min(total - 1, v.page));
      title('便箋'); page(text, v.page, 36, 140, 330);
      x.fillStyle = '#5a5a60'; x.font = `400 26px ${font}`; x.textAlign = 'left';
      x.fillText(`便箋 ${total} 枚・${Array.from(text).length} 文字`, 400, 170);
      B(400, 200, 284, 84, '‹ 前の便箋', () => { v.page--; }, { disabled: v.page <= 0, small: true });
      B(704, 200, 284, 84, '次の便箋 ›', () => { v.page++; }, { disabled: v.page >= total - 1, small: true });
      const re = () => this.openVR('letter', f, { page: v.page });
      B(400, 300, 588, 96, text ? '書き足す・直す' : '書く', () => xr.openText(t => { this.writeLetter(f, t); this.openVR('letter', f, { page: pageCount(t) - 1 }); }, { initial: text, title: '便箋（未来の自分へ）', okLabel: '保存', max: MAX_TEXT, onCancel: re }));
      B(400, 412, 588, 96, '封筒に入れる', () => this.openVR('design', f), { primary: true, disabled: !text.trim() });
      B(400, 620, 588, 84, '閉じる', back);
    } else if (v.view === 'design') {
      title('封筒を選ぶ');
      const L = v.look;
      envPic(L, 640, 70, 340, 210);
      const row = (y, label, entries, cur, set, swatch) => {
        x.fillStyle = '#5a5a60'; x.font = `400 24px ${font}`; x.textAlign = 'left'; x.fillText(label, 36, y - 16);
        entries.forEach(([k, val], i) => {
          const bw = swatch ? 64 : Math.floor(952 / entries.length) - 8, bx = 36 + i * (bw + 8);
          B(bx, y, bw, 62, swatch ? '' : val, () => set(k), { on: cur === k, small: true, color: swatch ? '#' + swatch(val).toString(16).padStart(6, '0') : undefined });
        });
      };
      x.fillStyle = '#5a5a60'; x.font = `400 24px ${font}`; x.textAlign = 'left';
      row(190, '色', Object.entries(ENV_COLORS), L.color, k => { L.color = k; }, val => val[1]);
      row(300, 'シールの色', Object.entries(SEAL_COLORS), L.sealColor, k => { L.sealColor = k; }, val => val[1]);
      row(410, '形', Object.entries(ENV_SHAPES).map(([k, s]) => [k, s.name]), L.shape, k => { L.shape = k; });
      row(520, 'シール', Object.entries(SEALS), L.seal, k => { L.seal = k; });
      B(36, 640, 300, 90, 'もどる', () => this.openVR('letter', f), { small: true });
      B(352, 640, 636, 90, '封をする', () => { const nf = this.seal(f, L); if (nf) this.openVR('env', nf); else back(); }, { primary: true });
    } else if (v.view === 'env') {
      const st = f.state, dl = st.delivered;
      title(dl ? '届いた手紙' : '封筒');
      envPic(envLook(st.env), 36, 150, 420, 260, !!st.opened);
      x.fillStyle = '#5a5a60'; x.font = `400 22px ${font}`; x.textAlign = 'left';
      wrap(x, envInfo(st), 36, 460, 440, 32);
      let y = 150;
      const btn = (t, fn, o = {}) => { B(490, y, 498, 96, t, fn, o); y += 112; };
      if (st.letter) btn(st.opened ? '読む' : '開けて読む', () => { this.openSeal(f); this.openVR('read', f); }, { primary: true });
      if (st.letter && st.opened) btn('便箋を取り出す', () => { this.takeOut(f); back(); xr.notify('便箋を取り出しました'); });
      if (st.letter && !dl) btn('ポストに入れる', () => this.openSend(f));
      if (!st.letter) { x.fillStyle = '#85858b'; x.font = `400 26px ${font}`; x.fillText('封筒の中は空です', 490, 200); }
      B(490, 620, 498, 84, '閉じる', back);
    } else if (v.view === 'read') {
      const text = f.state.letter || '', total = pageCount(text);
      v.page = Math.max(0, Math.min(total - 1, v.page));
      title('手紙'); page(text, v.page, 36, 140, 380);
      x.fillStyle = '#5a5a60'; x.font = `400 24px ${font}`; x.textAlign = 'left';
      x.fillText(`${v.page + 1} / ${total} 枚目`, 450, 170);
      wrap(x, envInfo(f.state), 450, 220, 520, 32);
      B(450, 330, 260, 96, '‹ 前', () => { v.page--; }, { disabled: v.page <= 0 });
      B(728, 330, 260, 96, '次 ›', () => { v.page++; }, { disabled: v.page >= total - 1 });
      B(450, 520, 538, 84, '封筒にもどる', () => this.openVR('env', f, { page: 0 }), { small: true });
      B(450, 620, 538, 84, '閉じる', back);
    } else if (v.view === 'send') {
      title('ポストに入れる'); sub('未来の自分に届く日時を決めてください');
      const ok = v.at >= minDeliver() - 30e3;
      x.fillStyle = ok ? '#2b2b2e' : '#c8343c'; x.font = `500 44px ${font}`; x.textAlign = 'center';
      x.fillText(fmtDate(v.at), CW / 2, 230);
      PRESETS.forEach(([name, fn], i) => B(36 + i * 160, 280, 148, 74, name, () => { v.at = roundMin(fn()); }, { small: true }));
      const add = ms => () => { v.at = Math.max(roundMin(minDeliver()), v.at + ms); };
      const addM = n => () => { const d = new Date(v.at); d.setMonth(d.getMonth() + n); v.at = Math.max(roundMin(minDeliver()), d.getTime()); };
      [['−月', addM(-1)], ['＋月', addM(1)], ['−日', add(-86400e3)], ['＋日', add(86400e3)], ['−時', add(-3600e3)], ['＋時', add(3600e3)], ['−10分', add(-600e3)], ['＋10分', add(600e3)]]
        .forEach(([t, fn], i) => B(36 + i * 120, 380, 112, 74, t, fn, { small: true }));
      B(36, 640, 300, 90, 'もどる', () => this.openVR('env', f), { small: true });
      B(352, 640, 636, 90, 'ポストに入れる', () => { if (this.post(f, v.at)) back(); }, { primary: true, disabled: !ok });
    } else if (v.view === 'mailbox') {
      const list = this.scheduled(), out = f.state.outgoing;
      title('郵便ポスト');
      sub(out && !out.done ? 'いま手紙を送っています…' : `届くのを待っている手紙：${list.length}通`);
      const per = 4, pages = Math.max(1, Math.ceil(list.length / per));
      v.page = Math.max(0, Math.min(pages - 1, v.page));
      list.slice(v.page * per, v.page * per + per).forEach((m, i) => {
        const y = 200 + i * 100;
        envPic(m.env, 36, y, 120, 80);
        x.fillStyle = '#2b2b2e'; x.font = `500 28px ${font}`; x.textAlign = 'left'; x.fillText(`${fmtDate(m.deliverAt)} に届く`, 176, y + 28);
        x.fillStyle = '#85858b'; x.font = `400 22px ${font}`; x.fillText(`${fmtDate(m.sentAt)} に出した`, 176, y + 64);
        B(788, y + 4, 200, 76, '取り戻す', () => { this.recall(f, m.id); }, { small: true });
      });
      if (!list.length) { x.fillStyle = '#85858b'; x.font = `400 26px ${font}`; x.textAlign = 'left'; x.fillText('便箋を封筒に入れて、封筒から「ポストに入れる」を選んでください。', 36, 240); }
      if (pages > 1) { B(36, 620, 200, 84, '‹', () => { v.page--; }, { disabled: v.page <= 0 }); B(252, 620, 200, 84, '›', () => { v.page++; }, { disabled: v.page >= pages - 1 }); }
      B(490, 620, 498, 84, '閉じる', back);
    }
  }
}

// 封筒の説明（いつ書いた・いつ届いた）
function envInfo(st) {
  const dl = st.delivered, parts = [];
  if (st.writtenAt) parts.push(`${fmtDate(st.writtenAt)} に書いた手紙`);
  if (dl) parts.push(`${fmtDate(dl.deliverAt)} に届きました`);
  if (!st.letter) parts.push('（中は空です）');
  return parts.join('。') || '未来の自分への手紙';
}

// 封筒の見本を描く（キャンバスの大きさに合わせて、影つきで真ん中に）
export function drawEnvelopePreview(cv, look, W, H, opened = false) {
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  if (cv.style && !cv.dataset.fixed) { cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
  const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const L = envLook(look), sh = ENV_SHAPES[L.shape], img = envelopeTexture(L, opened).image;
  const k = Math.min((W * 0.86) / sh.w, (H * 0.86) / sh.h), ew = sh.w * k, eh = sh.h * k;
  x.save(); x.shadowColor = 'rgba(0,0,0,0.22)'; x.shadowBlur = 10; x.shadowOffsetY = 3;
  x.drawImage(img, (W - ew) / 2, (H - eh) / 2, ew, eh); x.restore();
}

function wrap(x, text, px, py, maxW, lh) {
  let line = '', y = py;
  for (const ch of Array.from(text)) {
    if (x.measureText(line + ch).width > maxW) { x.fillText(line, px, y); line = ch; y += lh; } else line += ch;
  }
  if (line) x.fillText(line, px, y);
}

let noiseBuf = null;
function noise(c, sec) {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate || noiseBuf.duration < sec) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * sec), c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}
