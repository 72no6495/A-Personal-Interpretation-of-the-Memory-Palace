// 開発者オプションとアドオン
//   設定の「開発者オプション」をオンにすると、壁の家具に「USB の穴」が加わる
//   USB の穴にアドオンを差し込むと、その宮殿でアドオンの機能が使える（宮殿ごと）
//   アドオンはサイト（このブラウザ）に追加しておくもの。標準で「ジャンプ！」「スレッジハンマー」「宮殿エディター」がある
//   自分でコードを書いて追加することもできる（動作の保証はない）
import * as THREE from './lib/three.module.min.js';
import { settings, saveSettings } from './settings.js';
import { sfx } from './audio.js';
import { CATALOG_BY_ID, registerFurniture, unregisterFurniture } from './furniture.js';
import { ROOM, ROOM_DEFAULT } from './world.js';

const KEY = 'memory-palace-addons-v1';
export const GITHUB_URL = 'https://github.com/72no6495/A-Personal-Interpretation-of-the-Memory-Palace';
const ID_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- 標準のアドオン ----------
const BUILTIN = {
  jump: {
    id: 'jump', name: 'ジャンプ！', version: '1.0', color: 0xe5534b, builtin: true,
    description: 'ジャンプのボタンと、ジャンプのキー（初期は J）が使えるようになります。低い家具を飛び越えたり、机などの上に乗ったりできます。',
    setup(api) { api.app.addons.jumpOn = true; api.app.ui.setJumpVisible(true); return () => { api.app.addons.jumpOn = false; api.app.ui.setJumpVisible(false); }; },
  },
  sledgehammer: {
    id: 'sledgehammer', name: 'スレッジハンマー', version: '1.0', color: 0x8a8f98, builtin: true,
    description: '手ツールがスレッジハンマーになります。家具を3回続けて叩くと砕け散って消えます（元に戻すで戻せます）。床・壁・天井には亀裂が入りますが、壊れません。VR では右手で振って叩きます。',
    setup(api) { api.app.hammer.enable(); return () => api.app.hammer.disable(); },
  },
  palaceEditor: {
    id: 'palaceEditor', name: '宮殿エディター', version: '1.0', color: 0x4d8dff, builtin: true,
    description: 'ドアをタップしたときに「宮殿のカスタマイズ」が出て、部屋の広さ・壁や床の色・明るさ・フリーカメラを変えられます。',
    setup(api) { api.app.addons.editorOn = true; return () => { api.app.addons.editorOn = false; if (api.app.player.fly) api.app.player.setFly(false, api.world.colliders()); }; },
    // 宮殿の中に残っている設定（消すと、部屋の広さなどが元に戻る）
    inUse: w => !!(w.custom && Object.keys(w.custom).length),
  },
};

// 新しいアドオンのひな形（アドオンを追加する画面に最初から入っている）
export const TEMPLATE = `// アドオンの例：「光る箱」の家具と、ボタンを1つ加えます
addon({
  id: 'glowbox',            // 英字で始まる英数字（ほかのアドオンと重ならないもの）
  name: '光る箱',           // 一覧に出る名前
  version: '1.0',
  description: '床に置ける、光る箱を加えます。',
  color: 0xffb020,          // USB の色

  // 家具（家具の一覧の、mount のタブに出ます）
  furniture: [{
    id: 'box', name: '光る箱', mount: 'floor', tone: 'white', collide: true,
    build({ THREE, color, state }) {
      const g = new THREE.Group();
      const m = new THREE.MeshLambertMaterial({ color, emissive: 0xffb020, emissiveIntensity: 0.6 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), m);
      box.position.y = 0.2; g.add(box);
      return g;
    },
  }],

  // USB を差し込んだとき（宮殿に入ったときも）に呼ばれる。片づける関数を返す
  setup(api) {
    const remove = api.addButton('★', 'こんにちは', () => api.toast('光る箱のアドオンです'));
    return () => remove();
  },

  // 毎フレーム呼ばれる（なくてもよい）
  update(api, dt) {},
});
`;

export class Addons {
  constructor(app) {
    this.app = app;
    this.custom = load();         // サイトに追加したアドオン { id, name, code, added }
    this.compiled = new Map();    // id → 定義（コードを実行して得たもの）
    this.active = new Map();      // 今の宮殿で動いているアドオン id → { def, cleanup }
    this.registered = new Map();  // id → 登録した家具の id の一覧
    this.buttons = [];
    this.jumpOn = false; this.editorOn = false;
    this.applyDev();
  }

  // ---------- 一覧 ----------
  get devOn() { return !!settings.devOptions; }
  list() { return [...Object.values(BUILTIN), ...this.custom.map(c => this.definition(c.id) || { id: c.id, name: c.name, broken: true })]; }
  has(id) { return !!BUILTIN[id] || this.custom.some(c => c.id === id); }
  definition(id) {
    if (BUILTIN[id]) return BUILTIN[id];
    if (this.compiled.has(id)) return this.compiled.get(id);
    const c = this.custom.find(x => x.id === id);
    if (!c) return null;
    try { const d = compile(c.code); this.compiled.set(id, d); return d; } catch (e) { console.warn(e); return null; }
  }
  nameOf(id) { const d = this.definition(id); return d ? d.name : id; }
  isActive(id) { return this.active.has(id); }

  // 開発者オプションに合わせて、USB の穴を一覧に出す・隠す
  applyDev() { if (CATALOG_BY_ID.usbport) CATALOG_BY_ID.usbport.hidden = !this.devOn; }

  // ---------- 宮殿を開く前の確認 ----------
  //   宮殿で使っているアドオンが、このサイトにない・開発者オプションがオフ → 読み込めない
  check(data) {
    const need = (data && Array.isArray(data.addons)) ? data.addons : [];
    if (!need.length) return;
    const names = need.map(a => `「${a.name || a.id}」`).join('・');
    if (!this.devOn) throw new Error(`この宮殿はアドオン ${names} を使っています。設定の「開発者オプション」をオンにして、タイトル画面の「アドオン（開発者オプション）」から同じアドオンを追加してから読み込んでください`);
    const missing = need.filter(a => !this.has(a.id));
    if (missing.length) throw new Error(`アドオン ${missing.map(a => `「${a.name || a.id}」（id：${a.id}）`).join('・')} がこのサイトに追加されていません。タイトル画面の「アドオン（開発者オプション）」の「アドオンを追加する」から同じアドオンを追加してから読み込んでください`);
    const broken = need.filter(a => !this.definition(a.id));
    if (broken.length) throw new Error(`アドオン ${broken.map(a => `「${a.name || a.id}」`).join('・')} のコードにエラーがあるため、読み込めません`);
  }
  // 宮殿を作る前に、使うアドオンの家具を登録しておく（家具が読み込めるように）
  prepare(data) {
    for (const a of (data && data.addons) || []) this.registerFurniture(a.id);
  }

  // ---------- 有効にする・やめる ----------
  // 宮殿の USB の穴の状態に合わせる（宮殿に入ったとき・差し込んだ・抜いたとき）
  sync() {
    const w = this.app.world;
    const want = new Set(w ? w.pluggedAddons().map(a => a.id).filter(id => this.devOn && this.definition(id)) : []);
    for (const id of [...this.active.keys()]) if (!want.has(id)) this.stop(id);
    for (const id of want) if (!this.active.has(id)) this.start(id);
  }
  start(id) {
    const def = this.definition(id);
    if (!def) return;
    this.registerFurniture(id);
    let cleanup = null;
    try { cleanup = def.setup ? def.setup(this.api(id)) : null; } catch (e) { this.fail(def, e); }
    this.active.set(id, { def, cleanup: typeof cleanup === 'function' ? cleanup : null });
  }
  stop(id) {
    const a = this.active.get(id);
    if (!a) return;
    try { a.cleanup && a.cleanup(); } catch (e) { console.warn(e); }
    this.buttons.filter(b => b.addon === id).forEach(b => b.remove());
    this.active.delete(id);
    this.unregisterFurniture(id);
  }
  stopAll() { for (const id of [...this.active.keys()]) this.stop(id); }
  update(dt) {
    for (const [id, a] of this.active) {
      if (!a.def.update) continue;
      try { a.def.update(this.api(id), dt); } catch (e) { this.fail(a.def, e); a.def = { ...a.def, update: null }; }
    }
  }
  fail(def, e) {
    console.error(e);
    this.app.ui.toast(`アドオン「${def.name}」でエラー：${e && e.message ? e.message : e}`, 4200); sfx.error();
  }

  // アドオンの家具を家具の一覧に加える（id は「アドオンid.家具id」）
  furnitureIds(id) { const d = this.definition(id); return d && Array.isArray(d.furniture) ? d.furniture.map(f => `${id}.${f.id}`) : []; }
  registerFurniture(id) {
    const d = this.definition(id);
    if (!d || !Array.isArray(d.furniture) || this.registered.has(id)) return;
    const ids = [];
    for (const f of d.furniture) {
      const fid = `${id}.${f.id}`;
      const mount = ['floor', 'wall', 'ceiling', 'small'].includes(f.mount) ? f.mount : 'floor';
      registerFurniture({ id: fid, name: String(f.name || f.id), mount, tone: f.tone || 'white', collide: !!f.collide, note: `アドオン「${d.name}」`, addon: id }, (t, props) => {
        let g = null;
        try { g = f.build({ THREE, color: t, state: props }); } catch (e) { console.error(e); }
        if (!(g && g.isObject3D)) { // 作れなかったときは、赤い箱で知らせる
          g = new THREE.Group();
          const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshLambertMaterial({ color: 0xd04040 }));
          m.position.y = 0.1; g.add(m);
        }
        return { group: g, surfaces: [] };
      });
      ids.push(fid);
    }
    this.registered.set(id, ids);
  }
  unregisterFurniture(id) {
    for (const fid of this.registered.get(id) || []) unregisterFurniture(fid);
    this.registered.delete(id);
  }

  // アドオンに渡す道具
  api(id) {
    const app = this.app;
    return {
      THREE, app, get world() { return app.world; }, ROOM,
      toast: (m, ms) => app.ui.toast(String(m), ms),
      // 右側にボタンを加える（戻り値の関数で消す）
      addButton: (icon, title, fn) => {
        const b = document.createElement('button'); b.className = 'icon-btn addon-btn'; b.textContent = String(icon).slice(0, 2); b.title = String(title || '');
        b.onclick = () => { sfx.click(); try { fn(); } catch (e) { this.fail(this.definition(id) || { name: id }, e); } };
        document.getElementById('side-buttons').appendChild(b);
        const rec = { addon: id, remove: () => { b.remove(); this.buttons = this.buttons.filter(x => x !== rec); } };
        this.buttons.push(rec);
        return rec.remove;
      },
    };
  }

  // ---------- 宮殿の中に、アドオンの物・設定が残っているか ----------
  inUse(id) {
    const w = this.app.world; if (!w) return false;
    const ids = new Set(this.furnitureIds(id));
    if ([...w.furniture.values()].some(f => ids.has(f.type))) return true;
    const d = this.definition(id);
    return !!(d && d.inUse && d.inUse(w));
  }
  // アドオンの機能と設定を、今の宮殿から強制的に取り除く
  async purge(id) {
    const w = this.app.world; if (!w) return;
    const ids = new Set(this.furnitureIds(id));
    for (const f of [...w.furniture.values()]) if (ids.has(f.type) && w.furniture.has(f.id)) w.removeObject(f);
    for (const f of w.furniture.values()) if (f.type === 'usbport' && f.state.addon === id) this.setPlug(f, null, true);
    this.stop(id);
    this.app.history.clear();
    if (id === 'palaceEditor' && w.custom) { w.custom = null; await this.app.rebuildWorld(); }
    this.app.markDirty(); this.app.save(false);
  }

  // ---------- 差し込む・抜く ----------
  setPlug(port, id, quiet = false) {
    const w = this.app.world;
    const st = { ...port.state };
    if (id) { const d = this.definition(id); st.addon = id; st.addonName = d ? d.name : id; st.addonColor = d && Number.isFinite(d.color) ? d.color : 0x4d8dff; }
    else { delete st.addon; delete st.addonName; delete st.addonColor; }
    w.setState(port, st);
    if (!quiet) { this.sync(); this.app.history.clear(); this.app.markDirty(); this.app.save(false); }
  }

  // =====================================================================
  // 画面
  // =====================================================================
  handleTap(f) {
    if (!f || f.kind !== 'furniture' || f.type !== 'usbport') return false;
    this.openPort(f); return true;
  }

  // 警告を出して「それでも〜」を確かめる
  confirmDanger(title, html, okLabel) {
    return new Promise(resolve => {
      this.app.ui.openModal((box, close) => {
        box.innerHTML = `<h3></h3><div class="addon-warn">${html}</div><div class="row"><button class="btn" data-a="no">やめる</button><button class="btn danger" data-a="ok"></button></div>`;
        box.querySelector('h3').textContent = title; box.querySelector('[data-a=ok]').textContent = okLabel;
        box.querySelector('[data-a=no]').onclick = () => { sfx.click(); close(false); };
        box.querySelector('[data-a=ok]').onclick = () => close(true);
      }, { className: 'addon-modal', onClose: r => resolve(!!r) });
    });
  }

  // 開発者オプションをオンにする前の長い警告（いちばん下までスクロールすると同意できる）
  askDev() {
    return new Promise(resolve => {
      this.app.ui.openModal((box, close) => {
        box.innerHTML = `<h3>開発者オプションについて</h3>
          <div class="dev-terms">
            <p><b>開発者オプションは、上級者向けの実験的な機能です。</b>内容をよく読み、いちばん下までスクロールしてから「同意する」を押してください。</p>
            <h4>1. できるようになること</h4>
            <p>開発者オプションをオンにすると、家具の「壁」タブに「USB の穴」が加わります。USB の穴にアドオンを差し込むと、その宮殿でアドオンの機能が使えるようになります。標準で「ジャンプ！」「スレッジハンマー」「宮殿エディター」のアドオンがあり、自分でコードを書いてアドオンを追加することもできます。</p>
            <h4>2. 実験的な機能です</h4>
            <p>標準のアドオンを含め、アドオンは実験的な機能です。正常に動作しない場合や、表示が崩れる場合、宮殿の内容が意図どおりに保存されない場合があります。大切な宮殿では、使う前に必ずバックアップを作成してください。</p>
            <h4>3. 自分で追加するアドオン</h4>
            <p>自分で追加するアドオンのコードは、このサイトの中でそのまま実行されます。内容を理解していないコードや、信頼できない人から受け取ったコードは絶対に追加しないでください。コードによっては、宮殿のデータを壊したり、動作を重くしたり、このブラウザに保存されている情報を読み取ったりできてしまいます。</p>
            <p>追加したアドオンが正常に動くとは限りません。アドオンを追加・使用したことで生じた不具合・データの消失・その他の問題について、開発者は一切の責任を負いません。</p>
            <h4>4. バックアップと、ほかのブラウザ</h4>
            <p>アドオンを差し込んだ宮殿のバックアップには、アドオンを使っている状態がそのまま含まれます。ほかのブラウザや端末でそのバックアップを読み込むときは、先に開発者オプションをオンにして、同じアドオンをサイトに追加しておく必要があります。準備ができていないと、エラーになって読み込めません。</p>
            <h4>5. アドオンを消す・オフにするとき</h4>
            <p>アドオンで加えた家具や設定が宮殿の中に残っている状態でアドオンを消したりオフにしたりすると、宮殿が正常に読み込まれなくなる可能性があります。その場合は警告が出ます。それでも消すと、アドオンの家具や設定は宮殿から強制的に取り除かれます。</p>
            <h4>6. いつでもオフにできます</h4>
            <p>一度同意すると、設定からいつでも開発者オプションをオン・オフできます。</p>
            <p class="dev-end">以上の内容を理解し、自分の責任で使用することに同意します。</p>
          </div>
          <p class="dev-hint">いちばん下までスクロールすると「同意する」を押せます</p>
          <div class="row"><button class="btn" data-a="no">同意しない</button><button class="btn primary" data-a="ok" disabled>同意する</button></div>`;
        const terms = box.querySelector('.dev-terms'), ok = box.querySelector('[data-a=ok]'), hint = box.querySelector('.dev-hint');
        const check = () => { if (terms.scrollTop + terms.clientHeight >= terms.scrollHeight - 8) { ok.disabled = false; hint.textContent = '最後まで読みました。同意する場合は「同意する」を押してください'; } };
        terms.addEventListener('scroll', check); setTimeout(check, 100);
        box.querySelector('[data-a=no]').onclick = () => { sfx.click(); close(false); };
        ok.onclick = () => { if (!ok.disabled) close(true); };
      }, { className: 'addon-modal dev-modal', dismissable: false, onClose: r => resolve(!!r) });
    });
  }

  // 設定の「開発者オプション」を切り替える（オンにするときは同意が必要。オフにするときは使っているアドオンを確かめる）
  async setDev(on) {
    if (on && !settings.devAgreed) {
      if (!await this.askDev()) return false;
      settings.devAgreed = true;
    }
    if (!on) {
      const used = this.app.world ? this.app.world.pluggedAddons() : [];
      if (used.length) {
        const ok = await this.confirmDanger('開発者オプションをオフにする', `<p>この宮殿では、アドオン ${used.map(a => '「' + esc(a.name) + '」').join('・')} を使っています。</p><p>オフにすると、アドオンで加えた家具や設定がこの宮殿から強制的に取り除かれ、USB が抜かれます。ほかの宮殿でアドオンを使っている場合、その宮殿は開発者オプションをオンに戻すまで読み込めなくなります。宮殿が正常に読み込まれなくなる可能性もあります。</p>`, 'それでもオフにする');
        if (!ok) return false;
        for (const a of used) await this.purge(a.id);
      }
    }
    settings.devOptions = on; saveSettings();
    this.applyDev(); this.sync(); this.app.ui.refreshTitleButtons();
    this.app.ui.updateToolPanel();
    return true;
  }

  // USB の穴：アドオンを選んで差し込む・抜く・追加する・消す
  // タイトル画面の「アドオン」：宮殿の外で、アドオンを追加・消す・書き出す（ほかのブラウザのバックアップを読み込む準備に）
  openManager() { this.openPort(null); }

  // port があれば USB の穴の画面（差し込む・抜くもできる）、なければアドオンの管理（タイトル画面から）
  openPort(port) {
    if (this.app.xr.active) { this.app.xr.notify('アドオンの画面は、VR を終えてから開いてください'); return; }
    if (!this.devOn) { this.app.ui.toast('アドオンを使うには、設定の「開発者オプション」をオンにしてください', 3000); return; }
    let sel = (port && port.state.addon) || 'jump';
    sfx.open();
    this.app.ui.openModal((box, close) => {
      const render = () => {
        if (port && (!this.app.world || !this.app.world.furniture.has(port.id))) { close(); return; }
        const plugged = port ? port.state.addon : null;
        box.innerHTML = `<div class="note-head"><h3>${port ? 'USB の穴（アドオン）' : 'アドオン'}</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
          <p class="addon-note">${port ? 'アドオンを選んで「差し込む」と、この宮殿でその機能が使えるようになります。' : 'このブラウザに追加しているアドオンです。ほかのブラウザで作ったアドオン入りの宮殿（バックアップ）を読み込むときは、先にここで同じアドオンを追加してください。宮殿の中で使うときは、壁に「USB の穴」を置いて差し込みます。'}<b>アドオンは実験的な機能で、正常に動作しない場合があります。</b></p>
          <p class="addon-now"></p>
          <div class="addon-list"></div>
          <div class="addon-actions"></div>`;
        box.querySelector('.addon-now').textContent = !port ? `追加しているアドオン：${this.custom.length} 個（ほかに標準のアドオンが 3 個）` : plugged ? `差し込んでいるアドオン：${this.nameOf(plugged)}` : '今は何も差し込んでいません';
        const list = box.querySelector('.addon-list');
        for (const d of this.list()) {
          const row = document.createElement('button');
          row.className = 'addon-row' + (sel === d.id ? ' on' : '');
          row.innerHTML = `<span class="addon-dot"></span><span class="addon-text"><b></b><small></small></span><span class="addon-tags"></span>`;
          row.querySelector('.addon-dot').style.background = '#' + (Number.isFinite(d.color) ? d.color : 0x9a9aa0).toString(16).padStart(6, '0');
          row.querySelector('b').textContent = d.name;
          row.querySelector('small').textContent = d.broken ? 'コードにエラーがあります（消すか、直して追加し直してください）' : (d.description || '');
          const tags = row.querySelector('.addon-tags');
          const tag = (t, cls = '') => { const s = document.createElement('span'); s.className = 'addon-tag ' + cls; s.textContent = t; tags.appendChild(s); };
          if (d.builtin) tag('標準・実験的', 'exp'); else tag('追加したもの');
          if (this.isActive(d.id)) tag('使用中', 'use');
          row.onclick = () => { sfx.click(); sel = d.id; render(); };
          list.appendChild(row);
        }
        const acts = box.querySelector('.addon-actions');
        const btn = (t, fn, cls = '', dis = false) => { const b = document.createElement('button'); b.className = 'btn small ' + cls; b.textContent = t; b.disabled = dis; b.onclick = fn; acts.appendChild(b); return b; };
        const selDef = this.definition(sel);
        if (port) btn(plugged === sel ? '差し込み中' : '差し込む', () => {
          if (!selDef) { sfx.error(); this.app.ui.toast('このアドオンはコードにエラーがあるため使えません'); return; }
          this.setPlug(port, sel); sfx.paste();
          this.app.ui.toast(`「${selDef.name}」を差し込みました${sel === 'jump' ? '（ジャンプのボタンと J キーが使えます）' : sel === 'palaceEditor' ? '（ドアをタップすると「宮殿のカスタマイズ」が出ます）' : sel === 'sledgehammer' ? '（手ツールで家具を叩けます）' : ''}`, 3200);
          render();
        }, 'primary', plugged === sel);
        if (plugged) btn('抜く', async () => {
          const others = [...this.app.world.furniture.values()].some(f => f !== port && f.type === 'usbport' && f.state.addon === plugged);
          if (!others && this.inUse(plugged)) {
            const ok = await this.confirmDanger('USB を抜く', `<p>アドオン「${esc(this.nameOf(plugged))}」で加えた家具や設定が、この宮殿の中に残っています。</p><p>抜くと宮殿が正常に読み込まれなくなる可能性があります。それでも抜くと、アドオンの家具や設定はこの宮殿から強制的に取り除かれます。</p>`, 'それでも抜く');
            if (!ok) return;
            await this.purge(plugged);
          }
          this.setPlug(port, null); sfx.remove(); render();
        });
        btn('アドオンを追加する', () => this.openEditor(() => render()), port ? '' : 'primary');
        // 追加したアドオンのコードをファイルに書き出す（ほかのブラウザで追加するときに使う）
        const rec = this.custom.find(c => c.id === sel);
        btn('コードを書き出す', () => {
          const blob = new Blob([rec.code], { type: 'text/javascript' });
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${rec.id}.addon.js`;
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          sfx.save(); this.app.ui.toast('アドオンのコードを書き出しました。ほかのブラウザでは「アドオンを追加する」→「ファイルから読み込む」で追加できます', 4000);
        }, '', !rec);
        btn('アドオンを消す', async () => {
          const d = this.list().find(x => x.id === sel);
          if (!d) return;
          if (BUILTIN[sel]) { sfx.error(); this.app.ui.toast('標準のアドオンは消せません（使わないときは USB を抜いてください）', 3000); return; }
          const used = this.app.world && this.app.world.pluggedAddons().some(a => a.id === sel);
          const html = used || this.inUse(sel)
            ? `<p>アドオン「${esc(d.name)}」は、この宮殿で使われています。</p><p>消すと宮殿が正常に読み込まれなくなる可能性があります。それでも消すと、アドオンの家具や設定はこの宮殿から強制的に取り除かれ、USB も抜かれます。ほかの宮殿でこのアドオンを使っている場合、その宮殿は同じアドオンを追加し直すまで読み込めなくなります。</p>`
            : `<p>アドオン「${esc(d.name)}」をこのサイトから消します。ほかの宮殿でこのアドオンを使っている場合、その宮殿は同じアドオンを追加し直すまで読み込めなくなります。</p>`;
          if (!await this.confirmDanger('アドオンを消す', html, 'それでも消す')) return;
          if (used || this.inUse(sel)) await this.purge(sel);
          this.custom = this.custom.filter(c => c.id !== sel); this.compiled.delete(sel); save(this.custom);
          sel = 'jump'; sfx.remove(); this.app.ui.toast(`「${d.name}」を消しました`); render();
        }, 'danger', !!BUILTIN[sel]);
        btn('アドオンの追加の仕方', () => this.openHowTo());
        box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
      };
      render();
    }, { className: 'addon-modal' });
  }

  // コードを書いてアドオンを追加する
  openEditor(after) {
    this.app.ui.openModal((box, close) => {
      box.innerHTML = `<h3>アドオンを追加する</h3>
        <div class="addon-warn"><p><b>注意：</b>ここに書いたコードは、このサイトの中でそのまま実行されます。内容を理解していないコードや、信頼できない人から受け取ったコードは追加しないでください。</p>
        <p>追加したアドオンが正常に動くとは限りません。アドオンを追加・使用したことで生じた不具合や問題について、開発者は一切の責任を負いません。</p></div>
        <textarea class="input addon-code" spellcheck="false" wrap="off"></textarea>
        <p class="addon-err"></p>
        <div class="row"><button class="btn" data-a="file">ファイルから読み込む</button><button class="btn" data-a="how">追加の仕方</button><button class="btn" data-a="cancel">やめる</button><button class="btn primary" data-a="ok">追加する</button></div>`;
      const ta = box.querySelector('textarea'), err = box.querySelector('.addon-err');
      ta.value = TEMPLATE;
      ta.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(ta.selectionEnd); ta.selectionStart = ta.selectionEnd = s + 2; } e.stopPropagation(); });
      box.querySelector('[data-a=how]').onclick = () => this.openHowTo();
      // 書き出したアドオンのファイル（.js / .txt）を読み込んで、エディタに入れる
      box.querySelector('[data-a=file]').onclick = async () => {
        sfx.click();
        const f = await this.app.ui.pickFile('.js,.txt,text/javascript,text/plain');
        if (!f) return;
        if (f.size > 1024 * 1024) { err.textContent = 'エラー：ファイルが大きすぎます（1MB まで）'; sfx.error(); return; }
        ta.value = await f.text(); err.textContent = `「${f.name}」を読み込みました。内容を確かめてから「追加する」を押してください`;
      };
      box.querySelector('[data-a=cancel]').onclick = () => { sfx.click(); close(); };
      box.querySelector('[data-a=ok]').onclick = () => {
        let def;
        try { def = compile(ta.value); } catch (e) { err.textContent = 'エラー：' + (e.message || e); sfx.error(); return; }
        if (BUILTIN[def.id]) { err.textContent = `エラー：id「${def.id}」は標準のアドオンと同じです。別の id にしてください`; sfx.error(); return; }
        const i = this.custom.findIndex(c => c.id === def.id);
        if (i >= 0 && this.isActive(def.id)) { err.textContent = `エラー：「${def.id}」は今この宮殿で使っています。USB を抜いてから追加し直してください`; sfx.error(); return; }
        const rec = { id: def.id, name: def.name, code: ta.value, added: Date.now() };
        if (i >= 0) this.custom[i] = rec; else this.custom.push(rec);
        this.compiled.set(def.id, def); save(this.custom);
        sfx.save(); this.app.ui.toast(`アドオン「${def.name}」を追加しました${i >= 0 ? '（同じ id のアドオンを置き換えました）' : ''}`, 3000);
        close(); after && after();
      };
    }, { className: 'addon-modal addon-editor', dismissable: false });
  }

  // アドオンの追加の仕方
  openHowTo() {
    this.app.ui.openModal((box, close) => {
      box.innerHTML = `<div class="note-head"><h3>アドオンの追加の仕方</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <div class="dev-terms howto">
          <h4>1. 流れ</h4>
          <ol><li>設定で「開発者オプション」をオンにします</li><li>家具の「壁」タブから「USB の穴」を壁に置きます</li><li>USB の穴の「アドオンを追加する」で、コードを書いて「追加する」を押します（このブラウザに保存されます）</li><li>一覧から追加したアドオンを選んで「差し込む」と、その宮殿で使えるようになります</li></ol>
          <h4>2. コードの書き方</h4>
          <p>JavaScript で <code>addon({ ... })</code> を1回呼びます。中身は次のとおりです。</p>
          <ul>
            <li><code>id</code>（必須）：英字で始まる英数字・<code>_</code>・<code>-</code>（32文字まで）。ほかのアドオンと重ならないもの。宮殿には、この id が記録されます</li>
            <li><code>name</code>（必須）：一覧に出る名前。<code>description</code>：説明。<code>version</code>：版。<code>color</code>：USB の色（例 <code>0xffb020</code>）</li>
            <li><code>furniture</code>：家具の配列。それぞれ <code>id</code>・<code>name</code>・<code>mount</code>（<code>'floor'</code> 床／<code>'wall'</code> 壁／<code>'ceiling'</code> 天井／<code>'small'</code> 小物）・<code>tone</code>（初期の色）・<code>collide</code>（ぶつかるか）と、<code>build({ THREE, color, state })</code>。<code>build</code> は three.js の <code>Object3D</code>（<code>Group</code> など）を返します。原点が置く面の上、y が上向き、単位はメートルです。<code>color</code> は選んだ色の数値、<code>state</code> は家具ごとに保存される状態です</li>
            <li><code>setup(api)</code>：USB を差し込んだとき・宮殿に入ったときに呼ばれます。片づける関数を返すと、USB を抜いたときや宮殿を出たときに呼ばれます</li>
            <li><code>update(api, dt)</code>：毎フレーム呼ばれます（<code>dt</code> は秒）</li>
          </ul>
          <h4>3. api でできること</h4>
          <ul>
            <li><code>api.THREE</code>：three.js（r170）</li>
            <li><code>api.world</code>：今の宮殿（<code>api.world.scene</code> に物を足せます。足した物は片づける関数で外してください）</li>
            <li><code>api.app</code>：アプリ全体（<code>api.app.player</code> で位置や向き、<code>api.app.camera</code> でカメラ）。内部の仕組みは予告なく変わることがあります</li>
            <li><code>api.toast(文字)</code>：画面に短いお知らせを出します</li>
            <li><code>api.addButton(記号, 説明, 押したときの関数)</code>：右側にボタンを加えます。戻り値の関数を呼ぶと消えます</li>
            <li><code>api.ROOM</code>：部屋の広さ <code>{ W, D, H }</code>（メートル）</li>
          </ul>
          <h4>4. 例</h4>
          <pre class="addon-example"></pre>
          <h4>5. 注意</h4>
          <ul>
            <li>コードはこのサイトの中でそのまま実行されます。信頼できないコードは追加しないでください</li>
            <li>アドオンが正常に動くとは限りません。アドオンによって生じた不具合や問題について、開発者は一切の責任を負いません</li>
            <li>アドオンを使った宮殿をほかのブラウザで開くには、そちらでも開発者オプションをオンにして、同じ id のアドオンを追加しておく必要があります</li>
            <li>同じ id で追加し直すと、アドオンが置き換わります（使っている宮殿では、USB を抜いてから）</li>
          </ul>
          <h4>6. ソースコード</h4>
          <p>このアプリのソースコードは GitHub で見られます。アドオンから使える仕組み（家具の作り方など）は <code>js/furniture.js</code>・<code>js/addons.js</code> を参考にしてください。</p>
          <p><a class="addon-link" target="_blank" rel="noopener"></a></p>
        </div>`;
      box.querySelector('.addon-example').textContent = TEMPLATE;
      const a = box.querySelector('.addon-link'); a.href = GITHUB_URL; a.textContent = GITHUB_URL;
      box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
    }, { className: 'addon-modal addon-howto' });
  }

  // ---------- ジャンプ！ ----------
  jump() {
    if (!this.jumpOn || this.app.xr.active) return;
    if (this.app.player.jump()) sfx.pick();
  }

  // ---------- 宮殿エディター ----------
  openPalaceEditor() {
    const app = this.app, w = app.world;
    if (!w || !this.editorOn) return;
    const cur = { room: { ...ROOM }, wall: 0xffffff, floor: 0xffffff, ceiling: 0xffffff, light: 1, ...(w.custom || {}) };
    cur.room = { W: ROOM.W, D: ROOM.D, H: ROOM.H };
    const COLORS = [['白', 0xffffff], ['生成り', 0xf3ecdf], ['灰', 0xd9d9dc], ['薄い青', 0xdde8f2], ['薄い緑', 0xe1ece0], ['薄い桃', 0xf4e2e2], ['木', 0xcfae86], ['濃い灰', 0x6b6b70]];
    sfx.open();
    app.ui.openModal((box, close) => {
      const render = () => {
        box.innerHTML = `<div class="note-head"><h3>宮殿のカスタマイズ</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
          <p class="addon-note">アドオン「宮殿エディター」の機能です。<b>実験的な機能なので、正常に動作しない場合があります。</b>大切な宮殿では、先にバックアップを作成してください。</p>
          <div class="pe-rows"></div>
          <div class="row"><button class="btn" data-a="reset">初期の部屋に戻す</button><button class="btn primary" data-a="apply">部屋の広さを反映</button></div>`;
        const rows = box.querySelector('.pe-rows');
        const row = (label, ...kids) => { const r = document.createElement('div'); r.className = 'pe-row'; const l = document.createElement('span'); l.className = 'pe-label'; l.textContent = label; r.appendChild(l); kids.forEach(k => r.appendChild(k)); rows.appendChild(r); };
        const stepper = (key, min, max, step) => {
          const wrap = document.createElement('span'); wrap.className = 'pe-step';
          const v = document.createElement('span'); v.className = 'tp-val'; v.textContent = `${cur.room[key].toFixed(1)} m`;
          const b = (t, d) => { const x = document.createElement('button'); x.className = 'chip'; x.textContent = t; x.onclick = () => { sfx.click(); cur.room[key] = Math.round(Math.max(min, Math.min(max, cur.room[key] + d)) * 10) / 10; render(); }; return x; };
          wrap.append(b('−', -step), v, b('＋', step)); return wrap;
        };
        row('幅', stepper('W', 4, 20, 0.5)); row('奥行', stepper('D', 4, 20, 0.5)); row('高さ', stepper('H', 2.4, 6, 0.2));
        const note = document.createElement('p'); note.className = 'addon-note'; note.textContent = '広さは「部屋の広さを反映」で変わります。壁・床・天井に描いたものは新しい大きさに合わせて伸び縮みし、はみ出した家具は内側に寄せられます。'; rows.appendChild(note);
        const swatches = key => { const s = document.createElement('span'); s.className = 'pe-colors'; for (const [n, c] of COLORS) { const b = document.createElement('button'); b.className = 'tone' + (cur[key] === c ? ' on' : ''); b.title = n; b.style.background = '#' + c.toString(16).padStart(6, '0'); b.onclick = () => { sfx.color(); cur[key] = c; commit(); render(); }; s.appendChild(b); } return s; };
        row('壁の色', swatches('wall')); row('床の色', swatches('floor')); row('天井の色', swatches('ceiling'));
        const lights = document.createElement('span'); lights.className = 'pe-step';
        for (const [n, v] of [['暗め', 0.7], ['ふつう', 1], ['明るめ', 1.3]]) { const b = document.createElement('button'); b.className = 'chip' + (cur.light === v ? ' on' : ''); b.textContent = n; b.onclick = () => { sfx.click(); cur.light = v; commit(); render(); }; lights.appendChild(b); }
        row('部屋の明るさ', lights);
        const fly = document.createElement('span'); fly.className = 'pe-step';
        for (const [n, v] of [['オフ', false], ['オン', true]]) { const b = document.createElement('button'); b.className = 'chip' + (app.player.fly === v ? ' on' : ''); b.textContent = n; b.onclick = () => { sfx.click(); app.player.setFly(v, w.colliders()); app.ui.toast(v ? 'フリーカメラ：見ている方向へ進みます（上を見て進むと上へ）。家具はすり抜けます' : 'フリーカメラをオフにしました', 3000); render(); }; fly.appendChild(b); }
        row('フリーカメラ', fly);
        box.querySelector('[data-a=apply]').onclick = async () => {
          const r = cur.room;
          if (r.W === ROOM.W && r.D === ROOM.D && r.H === ROOM.H) { app.ui.toast('部屋の広さは変わっていません'); return; }
          const ok = await this.confirmDanger('部屋の広さを変える', `<p>部屋を 幅 ${r.W}m・奥行 ${r.D}m・高さ ${r.H}m にします。</p><p>壁・床・天井に描いたものは新しい大きさに合わせて伸び縮みし、はみ出した家具は内側に寄せられます。元に戻す（Ctrl+Z）では戻せません。</p>`, '変える');
          if (!ok) return;
          w.custom = { ...(w.custom || {}), room: { ...r } };
          if (r.W === ROOM_DEFAULT.W && r.D === ROOM_DEFAULT.D && r.H === ROOM_DEFAULT.H) delete w.custom.room;
          close(); await app.rebuildWorld(); app.ui.toast('部屋の広さを変えました');
        };
        box.querySelector('[data-a=reset]').onclick = async () => {
          if (!await this.confirmDanger('初期の部屋に戻す', '<p>部屋の広さ・色・明るさを初期の状態に戻します。</p>', '戻す')) return;
          w.custom = null; close(); await app.rebuildWorld(); app.ui.toast('初期の部屋に戻しました');
        };
        box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
      };
      const commit = () => {
        const c = { ...(w.custom || {}) };
        for (const k of ['wall', 'floor', 'ceiling']) { if (cur[k] === 0xffffff) delete c[k]; else c[k] = cur[k]; }
        if (cur.light === 1) delete c.light; else c.light = cur.light;
        w.custom = Object.keys(c).length ? c : null; w.applyCustom(); app.markDirty();
      };
      render();
    }, { className: 'addon-modal' });
  }
}

// コードを実行して、アドオンの定義を取り出す
export function compile(code) {
  let def = null, calls = 0;
  // eslint-disable-next-line no-new-func
  const fn = new Function('addon', 'THREE', String(code));
  fn(d => { calls++; def = d; }, THREE);
  if (!calls || !def || typeof def !== 'object') throw new Error('addon({ ... }) が呼ばれていません');
  if (!ID_RE.test(String(def.id || ''))) throw new Error('id は英字で始まる英数字（_ と - も可、32文字まで）にしてください');
  if (!def.name || typeof def.name !== 'string') throw new Error('name（名前）を文字で書いてください');
  if (def.furniture != null && !Array.isArray(def.furniture)) throw new Error('furniture は配列にしてください');
  for (const f of def.furniture || []) {
    if (!f || !ID_RE.test(String(f.id || ''))) throw new Error('家具の id は英字で始まる英数字にしてください');
    if (typeof f.build !== 'function') throw new Error(`家具「${f.id}」に build がありません`);
  }
  if (def.setup != null && typeof def.setup !== 'function') throw new Error('setup は関数にしてください');
  if (def.update != null && typeof def.update !== 'function') throw new Error('update は関数にしてください');
  return { ...def, builtin: false, description: String(def.description || ''), name: def.name.slice(0, 30) };
}

function load() { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a.filter(x => x && x.id && x.code) : []; } catch { return []; } }
function save(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* 無視 */ } }
