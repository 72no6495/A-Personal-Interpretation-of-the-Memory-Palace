import * as THREE from './lib/three.module.min.js';
// 画面・HUD・パネル・モーダル
import { settings, saveSettings, resetSettings, isTouchDevice } from './settings.js';
import { PEN_COLORS, SHAPES, FONTS, TOOL_ORDER, TOOL_INFO } from './tools.js';
import { CATALOG, TONES, TONE_KEYS, MOUNT_NAMES, CATALOG_TABS, tabOf, PRIM_DIMS, primDims, currentMonth, tonesFor, VARIANTS } from './furniture.js';
import { isNoteType } from './notes.js';
import { BIRD_COLORS, BIRD_KINDS, BIRD_ROWS, BIRD_DEFAULT, BirdEditor, randomLook, hexOf } from './bird.js';
import { TRACKS } from './music.js';
import { PAGES as MONITOR_PAGES } from './monitors.js';
import { sfx } from './audio.js';
import { downloadBlob, thumbFileName } from './storage.js';
import { helpTabs } from './help.js';
import { KEY_ACTIONS, KEY_GROUPS, keysOf, keyLabel, labelOf, assign, unassign, resetKeys, comboOf, isModifier, isReserved } from './keys.js';

// 版と製作（タイトル画面と操作説明に出す）
export const APP_VERSION = 'v1.0';
export const OFFICIAL_SITE = 'https://72no6495.web.fc2.com/';

const svg = (inner, vb = '0 0 24 24') => `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
export const ICONS = {
  hand: svg('<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v6"/><path d="M17 11a1.5 1.5 0 0 1 3 0v3a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.7L4.3 14a1.6 1.6 0 0 1 2.6-1.9L8 13.5"/>'),
  pen: svg('<path d="M15.5 4.5l4 4L9 19l-5 1 1-5z"/><path d="M13.5 6.5l4 4"/>'),
  eraser: svg('<path d="M8 20h12"/><path d="M4.6 15.6l9.9-9.9a2 2 0 0 1 2.8 0l2.1 2.1a2 2 0 0 1 0 2.8L12 18H7.4z"/><path d="M9.5 10.7l4.8 4.8"/>'),
  text: svg('<path d="M5 6V4.5h14V6"/><path d="M12 4.5v15"/><path d="M9 19.5h6"/>'),
  image: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="9.5" r="1.6"/><path d="M20.5 15.5l-4.5-4.5-9 8.5"/>'),
  furniture: svg('<path d="M6 11V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5"/><path d="M4 11h16v5H4z"/><path d="M6 16v4M18 16v4"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  undo: svg('<path d="M9 7L4.5 11.5 9 16"/><path d="M5 11.5h9.5a5 5 0 0 1 0 10H12"/>'),
  redo: svg('<path d="M15 7l4.5 4.5L15 16"/><path d="M19 11.5H9.5a5 5 0 0 0 0 10H12"/>'),
  jump: svg('<circle cx="12" cy="4.5" r="2"/><path d="M12 7v6"/><path d="M12 9l-4-2M12 9l4-2"/><path d="M12 13l-3 4M12 13l3 4"/><path d="M6 21h12"/><path d="M4 17.5l2-1.5M20 17.5l-2-1.5"/>'),
  crouch: svg('<circle cx="12" cy="5" r="2"/><path d="M12 7.5v5l4 1.5v5"/><path d="M12 12.5l-4.5 2.5 2 4"/><path d="M12 9l-3.5 2"/><path d="M4 20.5h16"/>'),
  zoom: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/><path d="M10.5 8v5M8 10.5h5"/>'),
  face: svg('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="2.2"/>'),
  cursor: svg('<path d="M5 3.5l13 7-5.6 1.6L10 18z"/>'),
  crosshair: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.6v.6"/><path d="M12 17.2v.1"/>'),
  move: svg('<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>'),
  rotL: svg('<path d="M4 5v5h5"/><path d="M5 14a7.5 7.5 0 1 0 1.8-7.5L4 10"/>'),
  rotR: svg('<path d="M20 5v5h-5"/><path d="M19 14a7.5 7.5 0 1 1-1.8-7.5L20 10"/>'),
  fullscreen: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  fullscreenExit: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  camera: svg('<path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  vr: svg('<path d="M3 8.5a1.5 1.5 0 0 1 1.5-1.5h15A1.5 1.5 0 0 1 21 8.5v7a1.5 1.5 0 0 1-1.5 1.5h-4l-2-2.5h-3l-2 2.5h-4A1.5 1.5 0 0 1 3 15.5z"/><circle cx="8" cy="11.5" r="1.6"/><circle cx="16" cy="11.5" r="1.6"/>'),
  think: svg('<path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2v.5h5v-.5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z"/><path d="M9.8 19.5h4.4M10.5 21.5h3"/>'),
  chevron: svg('<path d="M7 10l5 5 5-5"/>'),
};

// ダイアログを開いてから選べるようになるまでの時間
const ARM_MS = 450, ARM_AFTER_UP_MS = 250;
const downPointers = new Map(); // pointerId → 押した時刻
window.addEventListener('pointerdown', e => { downPointers.set(e.pointerId, performance.now()); }, true);
const forget = e => downPointers.delete(e.pointerId);
window.addEventListener('pointerup', forget, true);
window.addEventListener('pointercancel', forget, true);

const STICKY_COLORS = ['#fff1a6', '#ffd3dd', '#cfe5ff', '#d5f3cf', '#ffe1bd'];

export class UI {
  constructor(app) {
    this.app = app;
    this.modals = [];
    this.$ = id => document.getElementById(id);
    this.panelCollapsed = false;
    this.catalogMount = 'floor';
    this.thumbs = new Map();
    this.hudHidden = false;
    if (isTouchDevice) document.body.classList.add('touch');
    this.setupTitle();
    this.setupHud();
    this.applyDisplaySettings();
  }

  // ================= 共通 =================
  get modalOpen() { return this.modals.length > 0 || this.overlay; }

  openModal(build, { dismissable = true, onClose = null, className = '' } = {}) {
    const back = document.createElement('div');
    back.className = 'modal-back';
    const box = document.createElement('div');
    box.className = 'modal ' + className;
    back.appendChild(box);
    const entry = { back, box, onClose, dismissable };
    const close = (result) => {
      const i = this.modals.indexOf(entry);
      if (i < 0) return;
      this.modals.splice(i, 1);
      back.remove();
      onClose && onClose(result);
      if (!this.modals.length) this.app.onModalsClosed();
    };
    entry.close = close;
    // 開いた直後は操作を受け付けない（ドアなどをタップした指の「離す／クリック」で
    // 選択肢が押されてしまわないように）。指が離れてから少し待って有効にする。
    const opened = performance.now();
    // 開いた時点で押されていた指（1.5 秒以上前のものは取りこぼしとみなして無視）
    const held = new Set([...downPointers].filter(([, t]) => opened - t < 1500).map(([id]) => id));
    let releasedAt = 0;
    const onRelease = e => { if (held.delete(e.pointerId)) releasedAt = performance.now(); };
    window.addEventListener('pointerup', onRelease, true);
    window.addEventListener('pointercancel', onRelease, true);
    const ready = () => {
      const now = performance.now();
      return now - opened >= ARM_MS && (held.size === 0 || now - opened > 2500) && now - releasedAt >= ARM_AFTER_UP_MS;
    };
    const guard = e => { if (!ready()) { e.stopPropagation(); e.preventDefault(); } };
    for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend']) back.addEventListener(t, guard, true);
    back.classList.add('arming');
    const arm = () => {
      if (!back.isConnected) return;
      if (ready()) {
        back.classList.remove('arming');
        window.removeEventListener('pointerup', onRelease, true);
        window.removeEventListener('pointercancel', onRelease, true);
      } else setTimeout(arm, 60);
    };
    setTimeout(arm, ARM_MS);
    if (dismissable) back.addEventListener('pointerdown', e => { if (e.target === back) close(); });
    build(box, close);
    this.$('modals').appendChild(back);
    this.modals.push(entry);
    this.app.onModalOpened();
    return { box, close };
  }

  closeTopModal() {
    const m = this.modals[this.modals.length - 1];
    if (m && m.dismissable) m.close();
  }

  closeAllModals() { [...this.modals].reverse().forEach(m => m.close()); }

  // お知らせ（OK だけ）
  alert(title, msg) {
    return new Promise(resolve => {
      this.openModal((box, close) => {
        box.innerHTML = `<h3></h3><p></p><div class="row"><button class="btn primary" data-a="ok">OK</button></div>`;
        box.querySelector('h3').textContent = title; box.querySelector('p').textContent = msg;
        box.querySelector('[data-a=ok]').onclick = () => close();
      }, { onClose: () => resolve() });
    });
  }
  confirm(title, msg, okLabel = 'OK', danger = false) {
    return new Promise(resolve => {
      this.openModal((box, close) => {
        box.innerHTML = `<h3></h3><p></p><div class="row"><button class="btn" data-a="no">キャンセル</button><button class="btn primary ${danger ? 'danger-bg' : ''}" data-a="ok"></button></div>`;
        box.querySelector('h3').textContent = title;
        box.querySelector('p').textContent = msg;
        const ok = box.querySelector('[data-a=ok]'); ok.textContent = okLabel;
        if (danger) { ok.style.background = 'var(--danger)'; ok.style.borderColor = 'var(--danger)'; }
        box.querySelector('[data-a=no]').onclick = () => close(false);
        ok.onclick = () => close(true);
      }, { onClose: r => resolve(!!r) });
    });
  }

  prompt(title, msg, value = '', okLabel = 'OK') {
    return new Promise(resolve => {
      this.openModal((box, close) => {
        box.innerHTML = `<h3></h3><p></p><input type="text" maxlength="60"><div class="row"><button class="btn" data-a="no">キャンセル</button><button class="btn primary" data-a="ok"></button></div>`;
        box.querySelector('h3').textContent = title;
        const p = box.querySelector('p'); if (msg) p.textContent = msg; else p.remove();
        const inp = box.querySelector('input'); inp.value = value;
        box.querySelector('[data-a=ok]').textContent = okLabel;
        const submit = () => close(inp.value.trim() || value);
        box.querySelector('[data-a=no]').onclick = () => close(null);
        box.querySelector('[data-a=ok]').onclick = submit;
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
        setTimeout(() => { inp.focus(); inp.select(); }, 60);
      }, { onClose: r => resolve(r === undefined ? null : r) });
    });
  }

  toast(msg, ms = 2600) {
    if (this.app.xr && this.app.xr.active) this.app.xr.notify(msg);
    const el = document.createElement('div');
    el.className = 'toast-item';
    el.textContent = msg;
    this.$('toast').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .4s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 420); }, ms);
  }

  busy(on, msg = '') {
    this.$('busy').classList.toggle('hidden', !on);
    this.$('busy').querySelector('p').textContent = msg;
  }

  pickFile(accept) {
    return new Promise(resolve => {
      const inp = this.$('file-input');
      inp.value = '';
      inp.accept = accept;
      let done = false;
      const finish = f => { if (done) return; done = true; window.removeEventListener('focus', onFocus); resolve(f); };
      const onFocus = () => setTimeout(() => { if (!inp.files || !inp.files.length) finish(null); }, 800);
      inp.onchange = () => finish(inp.files && inp.files[0] ? inp.files[0] : null);
      inp.oncancel = () => finish(null);
      window.addEventListener('focus', onFocus);
      this.app.input.exitLock();
      inp.click();
    });
  }

  fade(on) { this.$('fade').classList.toggle('on', on); }

  // ================= タイトル =================
  setupTitle() {
    const t = this.$('title');
    const ver = this.$('title-ver'); if (ver) ver.textContent = APP_VERSION;
    t.querySelectorAll('[data-action]').forEach(b => {
      b.addEventListener('pointerenter', () => sfx.hover());
      b.addEventListener('click', () => {
        sfx.click();
        const a = b.dataset.action;
        if (a === 'new') this.app.startNew();
        if (a === 'load') this.showScreen('load');
        if (a === 'settings') this.showScreen('settings');
        if (a === 'help') this.toggleHelp();
        if (a === 'addons') this.app.addons.openManager();
      });
    });
    this.$('load').querySelector('[data-action=back]').onclick = () => { sfx.click(); this.showScreen('title'); };
    this.$('load').querySelector('[data-action=import]').onclick = () => { sfx.click(); this.app.importBackup(); };
    this.$('settings').querySelector('[data-action=back]').onclick = () => {
      sfx.click();
      if (this.overlay) { this.overlay = false; this.showScreen(null); this.app.onModalsClosed(); }
      else this.showScreen('title');
    };
  }

  // ゲーム中に設定を開く
  openSettingsOverlay() {
    this.overlay = true;
    this.app.onModalOpened();
    this.showScreen('settings');
  }

  // タイトルの「アドオン」は、開発者オプションがオンのときだけ出す
  refreshTitleButtons() { const b = this.$('title').querySelector('[data-action=addons]'); if (b) b.classList.toggle('hidden', !settings.devOptions); }

  showScreen(name) {
    for (const id of ['title', 'load', 'settings']) this.$(id).classList.toggle('hidden', id !== name);
    if (name === 'title') this.refreshTitleButtons();
    if (name === 'load') this.renderPalaceList();
    if (name === 'settings') this.renderSettings(this.$('settings-form'));
  }

  async renderPalaceList() {
    const list = this.$('palace-list');
    list.innerHTML = '<div class="empty">読み込み中…</div>';
    let items = [];
    try { items = await this.app.listPalaces(); } catch (e) { console.warn(e); }
    list.innerHTML = '';
    if (!items.length) {
      list.innerHTML = '<div class="empty">保存された宮殿はまだありません。<br>新しい宮殿を作るか、バックアップファイルを読み込んでください。</div>';
      return;
    }
    for (const m of items) {
      const card = document.createElement('div');
      card.className = 'palace-card';
      card.innerHTML = `<div class="thumb"></div><div class="info"><div class="name"></div><div class="meta"></div></div>
        <div class="actions"><button class="btn primary" data-a="open">入る</button><button class="btn" data-a="backup">バックアップ</button><button class="btn" data-a="rename">名前</button><button class="btn" data-a="thumbimg">画像</button><button class="btn danger" data-a="del">削除</button></div>`;
      if (m.thumb) card.querySelector('.thumb').style.backgroundImage = `url("${m.thumb}")`;
      card.querySelector('.name').textContent = m.name;
      const c = m.counts || {};
      card.querySelector('.meta').textContent = `${formatDate(m.updated)} ・ 家具 ${c.furniture || 0} ・ 画像 ${c.images || 0}`;
      const on = (a, fn) => card.querySelector(`[data-a=${a}]`).onclick = () => { sfx.click(); fn(); };
      card.querySelector('.thumb').onclick = () => { sfx.click(); this.app.openPalace(m.id); };
      on('open', () => this.app.openPalace(m.id));
      on('backup', () => this.app.backupById(m.id));
      // 保存してあるサムネイルを画像として保存
      const tb = card.querySelector('[data-a=thumbimg]');
      tb.title = 'サムネイル画像を保存';
      if (!m.thumb) tb.disabled = true;
      on('thumbimg', async () => {
        const blob = await (await fetch(m.thumb)).blob();
        const r = await downloadBlob(blob, thumbFileName(m.updated).replace(/\.png$/, '.jpg'), 'image/jpeg');
        if (r !== 'cancelled') this.toast('サムネイル画像を保存しました');
      });
      on('rename', async () => {
        const n = await this.prompt('名前を変更', '', m.name);
        if (n) { await this.app.renamePalace(m.id, n); this.renderPalaceList(); }
      });
      on('del', async () => {
        if (await this.confirm('宮殿を削除', `「${m.name}」を削除します。元に戻せません。必要ならバックアップを作成してから削除してください。`, '削除', true)) {
          await this.app.deletePalace(m.id); sfx.remove(); this.renderPalaceList();
        }
      });
      list.appendChild(card);
    }
  }

  // ================= 設定 =================
  renderSettings(root) {
    root.innerHTML = '';
    const section = t => { const h = document.createElement('div'); h.className = 'set-section'; h.textContent = t; root.appendChild(h); };
    const row = (label, note, ctl) => {
      const r = document.createElement('div'); r.className = 'set-row';
      const l = document.createElement('label'); l.textContent = label;
      if (note) { const s = document.createElement('small'); s.textContent = note; l.appendChild(s); }
      const c = document.createElement('div'); c.className = 'ctl'; c.appendChild(ctl);
      r.append(l, c); root.appendChild(r);
    };
    const changed = () => { saveSettings(); this.app.applySettings(); };
    const range = (key, min, max, step, fmt = v => v.toFixed(1)) => {
      const wrap = document.createElement('div'); wrap.style.display = 'flex'; wrap.style.alignItems = 'center'; wrap.style.gap = '8px';
      const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = settings[key];
      const o = document.createElement('output'); o.textContent = fmt(settings[key]);
      r.oninput = () => { settings[key] = parseFloat(r.value); o.textContent = fmt(settings[key]); changed(); };
      r.onchange = () => sfx.click();
      wrap.append(r, o); return wrap;
    };
    const toggle = key => {
      const l = document.createElement('label'); l.className = 'switch';
      l.innerHTML = '<input type="checkbox"><span></span>';
      const i = l.querySelector('input'); i.checked = !!settings[key];
      i.onchange = () => { settings[key] = i.checked; sfx.click(); changed(); };
      return l;
    };
    const seg = (key, opts) => {
      const s = document.createElement('div'); s.className = 'seg';
      for (const [v, name] of opts) {
        const b = document.createElement('button'); b.textContent = name;
        b.classList.toggle('on', settings[key] === v);
        b.onclick = () => { settings[key] = v; sfx.click(); s.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); changed(); };
        s.appendChild(b);
      }
      return s;
    };
    const pct = v => Math.round(v * 100) + '%';

    section('視点');
    row('マウス感度', 'PC', range('mouseSensitivity', 0.2, 3, 0.1));
    row('タッチ感度', 'スマホ・タブレット', range('touchSensitivity', 0.2, 3, 0.1));
    row('上下反転', null, toggle('invertY'));
    row('視野角', null, range('fov', 50, 100, 1, v => Math.round(v) + '°'));
    row('描画中の視点感度', 'PCで照準を使って描くとき、細かく描けるよう視点を遅くします', range('drawSensitivity', 0.1, 1, 0.05, pct));
    section('移動');
    row('移動速度', null, range('moveSpeed', 0.4, 2, 0.1));
    row('移動スティック', 'スマホ・タブレット。「固定」は左下に常に薄く表示されます', seg('stickMode', [['float', '触った場所'], ['fixed', '固定']]));
    row('足音', null, toggle('footsteps'));
    row('しゃがむ', `オンにすると、右側の「しゃがむ」ボタンと ${labelOf('crouch', 1) || 'キー'} でしゃがめます。低いところが見やすく、ゆっくり歩きます（VR では自分でしゃがめます）`, toggle('crouch'));
    section('描画');
    row('描画の解像度', '高いほど細かく描けますがメモリを使います（次に宮殿を開いたときに反映）', seg('quality', [['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '最高']]));
    row('手ぶれ補正（初期値）', 'ペンの線をなめらかにします', range('smoothing', 0, 0.9, 0.05, pct));
    section('表示');
    const fs = document.createElement('button'); fs.className = 'btn small';
    fs.textContent = isFullscreen() ? '全画面を終了' : '全画面にする';
    fs.onclick = async () => { sfx.click(); await toggleFullscreen(this); fs.textContent = isFullscreen() ? '全画面を終了' : '全画面にする'; };
    row('全画面表示', null, fs);
    row('照準を表示', null, toggle('showCrosshair'));
    row('操作ヒントを表示', null, toggle('showHints'));
    row('画質', '低いほど動作が軽くなります', seg('pixelRatio', [[1, '軽量'], [1.5, '標準'], [2, '高精細']]));
    section('軽量化');
    const lite = document.createElement('button'); lite.className = 'btn small'; lite.textContent = 'まとめて軽くする';
    lite.onclick = () => { Object.assign(settings, { pixelRatio: 1, fpsCap: 30, animation: 'reduced', cullFar: true, antialias: false }); sfx.click(); changed(); this.toast('軽くする設定にしました（「線をなめらかにする」は、ページを開き直したときに反映）', 3200); const y = root.scrollTop; this.renderSettings(root); root.scrollTop = y; };
    row('まとめて軽くする', '画質・描く回数・アニメーション・遠くの小物・なめらかな線を、軽い設定にまとめて変えます', lite);
    row('1秒に描く回数', '少ないほど電池と発熱を抑えられます（VR では制限しません）', seg('fpsCap', [[0, '制限なし'], [60, '60回'], [30, '30回']]));
    row('動く家具のアニメーション', '時計・水飲み鳥・モニターの波形など。「止める」でも郵便ポストとエッグタイマーは動きます', seg('animation', [['full', 'すべて'], ['reduced', '間引く'], ['off', '止める']]));
    row('遠くの小物を描かない', `${4.5}m より遠くの小物（カップ・本など）を描かずに軽くします`, toggle('cullFar'));
    row('線をなめらかにする', 'アンチエイリアス。切ると軽くなります（ページを開き直したときに反映）', toggle('antialias'));
    section('キーボード（PC）');
    const kb = document.createElement('button'); kb.className = 'btn small'; kb.textContent = 'キーの割り当てを変える';
    kb.onclick = () => { sfx.click(); this.openKeyBindings(); };
    row('キーの割り当て', '移動・ツール・編集などのキーを自由に変えられます（? キーでも開けます）', kb);
    section('音');
    row('効果音の音量', null, range('volume', 0, 1, 0.05, pct));
    row('環境音', '低音・風・雨などの音と、置いてある家具やドアから聞こえる音', toggle('ambient'));
    row('環境音の音量', null, range('ambientVolume', 0, 1, 0.05, pct));
    row('音楽の音量', 'グラモフォンの音楽', range('musicVolume', 0, 1, 0.05, pct));
    section('VR');
    row('VR の画質', 'VR ヘッドセットで入ったときの画質。次に VR に入ったときに反映されます', seg('vrQuality', [['low', '軽量'], ['standard', '標準'], ['high', '高精細'], ['ultra', '最高']]));
    section('保存');
    row('自動保存', '約1分ごとに自動で保存します', toggle('autosave'));
    const reset = document.createElement('button'); reset.className = 'btn small'; reset.textContent = '初期設定に戻す';
    reset.onclick = async () => {
      if (await this.confirm('設定をリセット', 'すべての設定を初期値に戻します。', '戻す')) { resetSettings(); this.app.applySettings(); this.renderSettings(root); }
    };
    row('リセット', null, reset);
    section('開発者');
    // 開発者オプション：オンにするときは長い警告に同意が必要（同意したあとは自由にオン・オフ）
    const dev = document.createElement('label'); dev.className = 'switch';
    dev.innerHTML = '<input type="checkbox"><span></span>';
    const di = dev.querySelector('input'); di.checked = !!settings.devOptions;
    di.onchange = async () => { sfx.click(); const want = di.checked; di.checked = !!settings.devOptions; const ok = await this.app.addons.setDev(want); di.checked = !!settings.devOptions; if (ok && want) this.toast('開発者オプションをオンにしました。家具の「壁」に「USB の穴」が加わりました', 3200); };
    row('開発者オプションをオンにする', '上級者向けの実験的な機能です。オンにすると家具の「壁」に「USB の穴」が加わり、アドオンで機能を追加できます（オンにするときに注意事項が出ます）', dev);
  }

  applyDisplaySettings() {
    this.$('crosshair').classList.toggle('off', !settings.showCrosshair);
    this.$('btn-crouch').classList.toggle('hidden', !settings.crouch); // しゃがむボタンは設定でオンにしたときだけ
    this.$('hint').classList.toggle('hidden', !settings.showHints);
  }

  // ================= HUD =================
  // ツールのボタンに、割り当てたキーを表示する
  refreshKeyLabels() {
    document.querySelectorAll('#toolbar .tool-btn[data-tool]').forEach(b => {
      const k = labelOf('tool_' + b.dataset.tool, 1);
      b.querySelector('kbd').textContent = k;
      b.title = `${TOOL_INFO[b.dataset.tool].name}（${TOOL_INFO[b.dataset.tool].desc}）${k ? ' ' + k : ''}`;
    });
    const th = document.getElementById('btn-think');
    if (th) { const k = labelOf('think', 1); th.title = '思考（ボタンを消して、歩き回りながら考える）' + (k ? ' ' + k : ''); }
    this.updateHint();
  }

  toggleFullscreen() { return toggleFullscreen(this); }

  setupHud() {
    window.addEventListener('keys-changed', () => this.refreshKeyLabels());
    requestAnimationFrame(() => this.refreshKeyLabels());
    const tb = this.$('toolbar');
    for (const name of TOOL_ORDER) {
      const b = document.createElement('button');
      b.className = 'tool-btn'; b.dataset.tool = name;
      b.innerHTML = `${ICONS[name]}<span>${TOOL_INFO[name].name}</span><kbd></kbd>`;
      if (name === 'pen' || name === 'text') b.insertAdjacentHTML('beforeend', '<i class="swatch-dot"></i>');
      b.title = `${TOOL_INFO[name].name}（${TOOL_INFO[name].desc}）`;
      b.onclick = () => { this.app.tools.select(name); };
      tb.appendChild(b);
    }
    // 思考モード（ツールではなく、画面を静かにするモード）
    const th = document.createElement('button');
    th.className = 'tool-btn think-btn'; th.id = 'btn-think';
    th.innerHTML = `${ICONS.think}<span>思考</span>`;
    th.title = '思考（ボタンを消して、歩き回りながら考える）';
    th.onclick = () => this.app.enterThink();
    tb.appendChild(th);
    const ib = (id, icon, fn) => { const b = this.$(id); b.innerHTML = ICONS[icon]; b.onclick = () => { sfx.click(); fn(); }; };
    ib('btn-menu', 'menu', () => this.app.openPauseMenu());
    ib('btn-undo', 'undo', () => this.app.undo());
    ib('btn-redo', 'redo', () => this.app.redo());
    ib('btn-face', 'face', () => this.app.faceSurface());
    ib('btn-zoom', 'zoom', () => this.app.toggleZoom());
    ib('btn-crouch', 'crouch', () => this.app.toggleCrouch());
    // ジャンプ：押した瞬間に跳ぶ（スマホで移動スティックを触りながらでも押せるように、click ではなく pointerdown で）
    { const jb = this.$('btn-jump'); jb.innerHTML = ICONS.jump; jb.style.touchAction = 'none';
      jb.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.app.addons.jump(); }); }
    ib('btn-help', 'help', () => this.toggleHelp());
    ib('btn-fullscreen', 'fullscreen', () => toggleFullscreen(this));
    ib('btn-photo', 'camera', () => this.app.photo.toggle());
    ib('btn-vr', 'vr', () => this.app.xr.enter());
    const tfs = this.$('btn-title-fullscreen');
    tfs.innerHTML = ICONS.fullscreen;
    tfs.onclick = () => { sfx.click(); toggleFullscreen(this); };
    const onFs = () => {
      const on = isFullscreen();
      for (const b of [this.$('btn-fullscreen'), tfs]) {
        b.innerHTML = on ? ICONS.fullscreenExit : ICONS.fullscreen;
        b.title = on ? '全画面を終了' : '全画面にする';
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    ib('btn-mode', 'cursor', () => this.app.input.toggleMode());
    const dm = this.$('btn-drawmode');
    dm.onclick = () => { sfx.click(); this.setDrawMode(!this.app.input.drawMode); };
    // パネル上の操作が視点に伝わらないように
    for (const id of ['dock', 'topbar', 'side-buttons', 'btn-drawmode']) {
      this.$(id).addEventListener('pointerdown', e => e.stopPropagation());
    }
    if (isTouchDevice) this.$('door-hint').textContent = 'タップでドアを開く';
  }

  showHud(on) {
    this.$('hud').classList.toggle('hidden', !on);
    this.updateStick();
  }

  toggleHud() {
    this.hudHidden = !this.hudHidden;
    for (const id of ['topbar', 'side-buttons', 'dock', 'hint']) this.$(id).style.visibility = this.hudHidden ? 'hidden' : '';
  }

  setPalaceName(n) { this.$('palace-name').textContent = n; }
  setSaveStatus(t) { this.$('save-status').textContent = t; }

  updateUndo() {
    const h = this.app.history;
    this.$('btn-undo').disabled = !h.canUndo;
    this.$('btn-redo').disabled = !h.canRedo;
  }

  setLocked(locked) {
    this.$('lock-hint').classList.toggle('hidden', locked || isTouchDevice || this.app.input.mode !== 'lock' || !this.app.inGame || this.modalOpen);
  }

  refreshLockHint() { this.setLocked(this.app.input.locked); }

  setInputMode(mode) {
    this.$('crosshair').classList.toggle('cursor-mode', mode === 'cursor');
    this.$('btn-mode').classList.toggle('on', mode === 'cursor');
    this.$('btn-mode').innerHTML = mode === 'cursor' ? ICONS.cursor : ICONS.crosshair;
    this.$('btn-mode').title = mode === 'cursor' ? 'カーソルモード中（Fで照準モードへ）' : '照準モード中（Fでカーソルモードへ）';
    this.refreshLockHint();
    this.updateHint();
  }

  setDoorHint(on) {
    this.$('door-hint').classList.toggle('hidden', !on);
  }

  setDragging(on) { document.body.classList.toggle('dragging', on); }

  setXRAvailable(on) {
    this.$('btn-vr').classList.toggle('hidden', !on);
    document.body.classList.toggle('xr-ok', on);
  }

  setZoom(on) { this.$('btn-zoom').classList.toggle('on', on); }
  setJumpVisible(on) { this.$('btn-jump').classList.toggle('hidden', !on); }
  setCrouch(on) { this.$('btn-crouch').classList.toggle('on', on); }

  // ---- スティック ----
  showStick(x, y) {
    const s = this.$('stick');
    s.style.left = x + 'px'; s.style.top = y + 'px';
    s.classList.remove('hidden', 'idle');
    this.moveStick(0, 0);
  }
  moveStick(vx, vy) { this.$('stick-knob').style.transform = `translate(${vx * 36}px, ${vy * 36}px)`; }
  hideStick() {
    this.moveStick(0, 0);
    this.updateStick();
  }

  // 固定スティックの中心（画面座標）
  stickCenter() {
    const R = 56, m = 26;
    const w = window.innerWidth, h = window.innerHeight;
    const { l: sl, b: sb } = safeInsets();
    const x = R + m + sl;
    if (w > h) return { x, y: h - R - m - sb };
    const dock = this.$('dock').getBoundingClientRect();
    return { x, y: Math.min(h - R - m - sb, dock.top - R - 22) };
  }

  // 固定スティックは触っていないときも薄く表示する
  updateStick() {
    const input = this.app.input;
    if (!input || input.stick.active) return;
    const s = this.$('stick');
    const fixed = isTouchDevice && settings.stickMode === 'fixed' && this.app.inGame && !input.drawMode && !this.modalOpen;
    document.body.classList.toggle('fixed-stick', isTouchDevice && settings.stickMode === 'fixed');
    if (!fixed) { s.classList.add('hidden'); s.classList.remove('idle'); return; }
    const c = this.stickCenter();
    s.style.left = c.x + 'px'; s.style.top = c.y + 'px';
    s.classList.remove('hidden');
    s.classList.add('idle');
  }

  // ---- 描画モード（スマホ） ----
  setDrawMode(on) {
    this.app.input.drawMode = on;
    const b = this.$('btn-drawmode');
    b.classList.toggle('on', on);
    b.innerHTML = on ? `${ICONS.pen}<span>描画中</span>` : `${ICONS.move}<span>移動中</span>`;
    if (on) this.toast('描画モード：1本指で描く／2本指で視点', 1800);
    this.updateStick();
  }

  // ---- ツール ----
  onToolChange(name) {
    this.$('toolbar').querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('on', b.dataset.tool === name));
    const draw = name === 'pen' || name === 'eraser';
    if (isTouchDevice) {
      this.$('btn-drawmode').classList.toggle('hidden', !draw);
      this.setDrawMode(draw);
    }
    this.setDoorHint(false);
    this.updateToolPanel();
    this.updateHint();
    this.updateSwatchDots();
  }

  onSelectionChange() {
    if (this.app.tools && this.app.tools.current === 'hand') this.updateToolPanel();
  }

  showCatalog() { this.updateToolPanel(); }

  updateSwatchDots() {
    this.$('toolbar').querySelectorAll('.swatch-dot').forEach(d => { d.style.background = this.app.tools.state.color; });
  }

  updateToolPanel() {
    const p = this.$('tool-panel');
    const tools = this.app.tools;
    if (!tools) return;
    const st = tools.state;
    const name = tools.current;
    const sl = p.scrollLeft;
    p.innerHTML = '';
    p.classList.toggle('collapsed', this.panelCollapsed);

    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const group = (...kids) => { const g = el('div', 'tp-group'); kids.forEach(k => k && g.appendChild(k)); p.appendChild(g); return g; };
    const sep = () => p.appendChild(el('div', 'tp-sep'));
    const label = t => el('span', 'tp-label', t);
    const chip = (text, on, fn, cls = '') => { const b = el('button', 'chip ' + cls + (on ? ' on' : ''), text); if (cls.includes('disabled')) b.disabled = true; b.onclick = () => { sfx.click(); fn(); }; return b; };
    const slider = (min, max, value, fmt, onInput, log = false) => {
      const r = el('input', 'tp-range'); r.type = 'range';
      const toS = v => log ? (Math.log(v) - Math.log(min)) / (Math.log(max) - Math.log(min)) * 100 : (v - min) / (max - min) * 100;
      const fromS = s => log ? Math.exp(Math.log(min) + s / 100 * (Math.log(max) - Math.log(min))) : min + s / 100 * (max - min);
      r.min = 0; r.max = 100; r.step = 0.5; r.value = toS(value);
      const o = el('span', 'tp-val', fmt(value));
      r.oninput = () => { const v = fromS(parseFloat(r.value)); onInput(v); o.textContent = fmt(v); };
      return [r, o];
    };
    const colors = () => {
      const g = group();
      PEN_COLORS.forEach((c, i) => {
        const b = el('button', 'swatch' + (st.color === c.hex ? ' on' : ''));
        b.style.background = c.hex; b.title = `${c.name}（C）`;
        b.onclick = () => { st.color = c.hex; sfx.color(); this.updateToolPanel(); this.updateSwatchDots(); };
        g.appendChild(b);
      });
    };

    if (isTouchDevice) {
      const cb = el('button', 'chip collapse-btn');
      cb.innerHTML = this.panelCollapsed ? '▴ 設定' : '▾';
      cb.onclick = () => { this.panelCollapsed = !this.panelCollapsed; sfx.click(); this.updateToolPanel(); };
      p.appendChild(cb);
    }

    if (name === 'pen') {
      colors(); sep();
      group(label('形'), ...SHAPES.map(s => chip(s.name, st.shape === s.id, () => { st.shape = s.id; this.updateToolPanel(); })));
      sep();
      // 浮遊モード：専用の切り替えボタン（形と組み合わせて使える）
      { const k = labelOf('penAir', 1); const ab = chip(st.air ? '浮遊モード：オン' : '浮遊モード', st.air, () => this.app.tools.toggleAir(), 'air-btn'); ab.title = '空中に描く（壁や家具には描かない）' + (k ? `（${k}）` : ''); group(ab); }
      sep();
      group(label('太さ'), ...slider(0.15, 15, st.penSize, v => v < 1 ? v.toFixed(2) + 'cm' : v.toFixed(1) + 'cm', v => { st.penSize = v; }, true));
      group(label('濃さ'), ...slider(0.1, 1, st.opacity, v => Math.round(v * 100) + '%', v => { st.opacity = v; }));
      group(label('補正'), ...slider(0, 0.9, st.smoothing, v => Math.round(v * 100) + '%', v => { st.smoothing = v; }));
      if (st.air) {
        // 浮遊モード：空中に描く。描いた線には当たり判定がないので、消すのはここから
        sep();
        group(label('距離'), ...slider(0.3, 4, st.airDist, v => v.toFixed(2) + 'm', v => { st.airDist = v; }));
        const w = this.app.world, n = w ? w.airStrokes.size : 0;
        group(chip('最後の浮遊線を消す', false, () => this.app.removeAirStrokes(false), n ? '' : 'disabled'), chip('浮遊線をすべて消す', false, () => this.app.removeAirStrokes(true), n ? '' : 'disabled'));
      }
    } else if (name === 'eraser') {
      group(label('太さ'), ...slider(0.5, 60, st.eraserSize, v => v.toFixed(1) + 'cm', v => { st.eraserSize = v; }, true));
      group(label(isTouchDevice ? '面の正面を向くと消しやすくなります' : 'Shift: 直線で消す ／ ホイール: 太さ'));
    } else if (name === 'text') {
      colors(); sep();
      group(label('大きさ'), ...slider(1, 80, st.textSize, v => v.toFixed(1) + 'cm', v => { st.textSize = v; }, true));
      group(label('書体'), ...FONTS.map(f => chip(f.name, st.font === f.id, () => { st.font = f.id; this.updateToolPanel(); })));
      group(label('画質'), chip('高画質', st.textHQ, () => { st.textHQ = true; this.updateToolPanel(); }), chip('面に直接', !st.textHQ, () => { st.textHQ = false; this.updateToolPanel(); }));
      group(label('濃さ'), ...slider(0.1, 1, st.opacity, v => Math.round(v * 100) + '%', v => { st.opacity = v; }));
    } else if (name === 'image') {
      const it = tools.tools.image;
      group(chip(it.pending && !it.pending.sticky ? '別の画像を選ぶ' : '画像ファイルを選ぶ', false, () => it.choose()));
      const sg = group(label('付箋'));
      for (const c of STICKY_COLORS) {
        const b = el('button', 'swatch' + (it.pending && it.pending.sticky && it.pending.src && it._stickyColor === c ? ' on' : ''));
        b.style.background = c; b.style.borderRadius = '4px'; b.title = '付箋';
        b.onclick = () => { it._stickyColor = c; it.sticky(c).then(() => this.updateToolPanel()); };
        sg.appendChild(b);
      }
      if (!it.pending || !it.pending.sticky) group(label('大きさ'), ...slider(0.15, 4, st.imageSize, v => v.toFixed(2) + 'm', v => { st.imageSize = v; }, true));
      if (it.pending) {
        group(chip('照準の位置に貼る' + (isTouchDevice || !labelOf('place', 1) ? '' : `（${labelOf('place', 1)}）`), true, () => { it.hover({ x: 0, y: 0 }); it.place(); }));
        group(label(isTouchDevice ? '貼りたい場所をタップ' : '貼りたい場所をクリック'));
      }
    } else if (name === 'furniture') {
      this.buildCatalog(p);
    } else if (name === 'hand' && this.app.hammer && this.app.hammer.active) {
      // スレッジハンマー（アドオン）を使っているあいだは、選ぶ代わりに叩く
      group(el('span', 'sel-title', 'スレッジハンマー'));
      sep();
      { const k = labelOf('hammer', 1); group(chip('手に持ちかえる' + (k && !isTouchDevice ? `（${k}）` : ''), false, () => this.app.hammer.setHolding(false))); sep(); }
      group(label(isTouchDevice ? 'タップした家具を叩く。同じ家具を3回続けて叩くと砕け散ります（元に戻すで戻せます）。床・壁・天井には亀裂が入ります' : 'クリックした家具を叩く。同じ家具を3回続けて叩くと砕け散ります（元に戻すで戻せます）。床・壁・天井には亀裂が入ります'));
    } else if (name === 'hand') {
      const o = tools.selected;
      // スレッジハンマーのアドオンを差し込んでいて、手に持ちかえているとき
      if (this.app.hammer && this.app.hammer.on) { const k = labelOf('hammer', 1); group(chip('スレッジハンマーを持つ' + (k && !isTouchDevice ? `（${k}）` : ''), false, () => this.app.hammer.setHolding(true))); sep(); }
      const multiChip = () => isTouchDevice ? chip(tools.multiMode ? '複数選択中' : '複数選択', tools.multiMode, () => { tools.multiMode = !tools.multiMode; this.toast(tools.multiMode ? 'タップで選択に足す・外す' : '複数選択を終えました', 1500); this.updateToolPanel(); }) : null;
      if (!o) {
        group(label(isTouchDevice ? 'タップで選択／選択中のものはドラッグで移動／ドアをタップで退出' : 'クリックで選択・ドラッグで移動・Shift＋クリックで複数選択／ドアをクリックで退出'));
        if (isTouchDevice) group(multiChip());
      } else if (tools.multi.length) {
        // 複数選んでいるとき：まとめて動かす・グループ・複製・削除
        const sel = tools.selection, grouped = sel.some(x => tools.groupOf(x));
        const allOneGroup = grouped && sel.every(x => tools.groupOf(x) && tools.groupOf(x) === tools.groupOf(sel[0]));
        group(el('span', 'sel-title', `${sel.length} 個を選択中${allOneGroup ? '（グループ）' : ''}`));
        sep();
        group(label('ドラッグでまとめて移動'));
        { const ib2 = (icon, t2, fn) => { const b = el('button', 'chip'); b.innerHTML = icon; b.title = t2; b.style.padding = '4px 7px'; b.querySelector('svg').style.cssText = 'width:18px;height:18px;display:block'; b.onclick = () => fn(); return b; };
          group(label('まとめて回転'), ib2(ICONS.rotL, '左に回転 (Shift+R)', () => tools.rotateSelected(-1)), ib2(ICONS.rotR, '右に回転 (R)', () => tools.rotateSelected(1))); }
        group(chip('上の物も選ぶ', false, () => tools.selectContents()), multiChip());
        group(allOneGroup ? chip('グループを解除', false, () => tools.ungroupSelected()) : chip('グループにする', false, () => tools.groupSelected()), grouped && !allOneGroup ? chip('グループを解除', false, () => tools.ungroupSelected()) : null);
        sep();
        group(chip('まとめて複製', false, () => tools.duplicateSelected()), chip('まとめて削除', false, () => tools.deleteSelected(), 'danger'));
        group(chip('選択解除', false, () => tools.setSelected(null)));
      } else {
        const title = o.kind === 'image' ? (o.isText ? '文字' : o.isSticky ? '付箋' : '画像') : o.def.name;
        group(el('span', 'sel-title', title));
        sep();
        // 座る（すぐ押せるよう、いちばん左に）
        if (o.kind === 'furniture' && this.app.seatOf(o)) { group(chip('座る', true, () => this.app.sitOn(o))); sep(); }
        // 便箋・封筒・郵便ポスト
        if (o.kind === 'furniture') {
          const L = this.app.letters;
          if (o.type === 'letter') { group(chip(o.state.text ? '書き足す・直す' : '書く', false, () => L.openLetter(o)), o.state.text ? chip('封筒に入れる', true, () => L.openDesign(o)) : null); sep(); }
          if (o.type === 'envelope') {
            group(o.state.letter ? chip(o.state.opened ? '読む' : '開けて読む', true, () => { L.openSeal(o); L.openReader(o); }) : null,
              o.state.letter && o.state.opened ? chip('便箋を取り出す', false, () => L.takeOut(o)) : null,
              o.state.letter && !o.state.delivered ? chip('ポストに入れる', false, () => L.openSend(o)) : null);
            sep();
          }
          if (o.type === 'mailbox') { group(chip('出した手紙', false, () => L.openMailbox(o))); sep(); }
        }
        const ib = (icon, t, fn) => { const b = el('button', 'chip'); b.innerHTML = icon; b.title = t; b.style.padding = '4px 7px'; b.querySelector('svg').style.cssText = 'width:18px;height:18px;display:block'; b.onclick = () => { fn(); }; return b; };
        group(ib(ICONS.rotL, '左に回転 (Shift+R)', () => tools.rotateSelected(-1)), ib(ICONS.rotR, '右に回転 (R)', () => tools.rotateSelected(1)));
        group(chip('縮小', false, () => tools.scaleSelected(1 / 1.12)), chip('拡大', false, () => tools.scaleSelected(1.12)));
        // 色：「色を変える」を押すと選択肢が開く（色を変えられない家具には出さない）
        if (o.kind === 'furniture' && tonesFor(o.def).length) {
          sep();
          if (this.toneFor !== o) { this.toneFor = o; this.toneOpen = false; }
          const open = this.toneOpen;
          const tb = chip(open ? '色を閉じる' : '色を変える', open, () => { this.toneOpen = !this.toneOpen; this.updateToolPanel(); });
          const dot = el('span', 'tone-dot'); dot.style.background = '#' + (TONES[o.tone] || TONES.white).color.toString(16).padStart(6, '0'); tb.prepend(dot);
          const g = group(tb);
          if (open) for (const k of tonesFor(o.def)) {
            const b = el('button', 'tone' + (o.tone === k ? ' on' : ''));
            b.style.background = '#' + TONES[k].color.toString(16).padStart(6, '0'); b.title = TONES[k].name;
            b.onclick = () => tools.setToneSelected(k);
            g.appendChild(b);
          }
        }
        sep();
        const world = this.app.world;
        // 位置の微調整（画面で見た向きに動く）
        { const st2 = tools.state, mv = (sx, sy) => () => tools.nudgeSelected(sx, sy);
          group(label('位置'), chip('←', false, mv(-1, 0)), chip('→', false, mv(1, 0)), chip('↑', false, mv(0, 1)), chip('↓', false, mv(0, -1)),
            chip(st2.nudgeStep >= 0.05 ? '5cm' : '1cm', false, () => { st2.nudgeStep = st2.nudgeStep >= 0.05 ? 0.01 : 0.05; this.updateToolPanel(); })); }
        // ネームプレートの文字・額縁の写真・ラグの柄
        if (o.kind === 'furniture' && o.type === 'nameplate') group(chip(o.state.plateText ? '文字を変える' : '文字を入れる', false, () => tools.setPlateText(o)), o.state.plateText ? chip('文字を消す', false, () => tools.setPose(o, { plateText: null }, true)) : null);
        if (o.kind === 'furniture' && ['frameS', 'frameP', 'frameL', 'photostand'].includes(o.type)) {
          const ph = o.state.photo;
          group(chip(ph ? '写真を変える' : '写真を選ぶ', !ph, () => tools.choosePhoto(o)));
          if (ph) group(label('合わせ方'), chip('フィット', ph.fit === 'cover', () => tools.setPhotoFit(o, 'cover')), chip('全体を中央に', ph.fit === 'contain', () => tools.setPhotoFit(o, 'contain')),
            chip('フレームを写真に合わせる', ph.fit === 'frame', () => tools.setPhotoFit(o, 'frame')), chip('写真を外す', false, () => tools.removePhoto(o)));
        }
        if (o.kind === 'furniture' && VARIANTS[o.type]) { const vr = VARIANTS[o.type], first = Object.keys(vr.opts)[0]; group(label(vr.label), ...Object.entries(vr.opts).map(([k, n]) => chip(n, (o.state[vr.key] || first) === k, () => tools.setVariant(o, k)))); }
        // 角度・高さ（空中に固定）、オブジェクトの寸法
        if (o.kind === 'furniture') {
          const deg = v => Math.round((v || 0) * 180 / Math.PI) + '°';
          group(label('傾き'), chip('前', false, () => tools.tiltSelected('x', 1)), chip('後', false, () => tools.tiltSelected('x', -1)),
            chip('左', false, () => tools.tiltSelected('y', -1)), chip('右', false, () => tools.tiltSelected('y', 1)),
            el('span', 'tp-val', `${deg(o.state.tiltX)} / ${deg(o.state.tiltY)}`));
          group(label('高さ'), chip('下げる', false, () => tools.liftSelected(-1)), chip('上げる', false, () => tools.liftSelected(1)),
            el('span', 'tp-val', o.state.lift ? `+${Math.round(o.state.lift * 100)}cm` : '面の上'));
          if (o.state.tiltX || o.state.tiltY || o.state.lift) group(chip('水平・元の高さに戻す', false, () => tools.resetPoseSelected()));
          if (PRIM_DIMS[o.type]) {
            const dm = primDims(o.type, o.state), use = PRIM_DIMS[o.type].use;
            const names = primDimNames(o.type);
            for (const k of use) group(label(names[k]), chip('−', false, () => tools.resizeSelected(k, -1)), el('span', 'tp-val', fmtCm(dm[k])), chip('＋', false, () => tools.resizeSelected(k, 1)));
          }
          // オブジェクトの当たり判定（オフにすると通り抜けられる）
          if (o.def.prim) group(label('当たり判定'), chip('オン', !o.state.noCollide, () => tools.setCollide(o, true)), chip('オフ', !!o.state.noCollide, () => tools.setCollide(o, false)));
          sep();
        }
        // 水飲み鳥の見た目
        if (o.kind === 'furniture' && o.type === 'drinkingbird') { group(chip('見た目を変える', false, () => this.openBirdEditor(o))); sep(); }
        // ノートと本棚
        if (this.app.notes.isNoteThing(o)) {
          const N = this.app.notes;
          if (isNoteType(o.type)) group(chip('読む', false, () => N.openReader({ furn: o })), chip('編集', false, () => N.openEditor({ furn: o })), chip('本棚にしまう', false, () => N.chooseShelf(o)));
          else group(chip('中のノート', false, () => N.openShelf(o)));
          sep();
        }
        if (this.app.monitors.isMonitor(o)) {
          sep();
          const cur = o.state.monitorPage || 'auto';
          group(label('画面'), ...MONITOR_PAGES.map(pg => chip(pg.name, cur === pg.id, () => { this.app.monitors.setPage(o, pg.id); this.updateToolPanel(); })));
        }
        if (o.kind === 'furniture' && o.type === 'gramophone') {
          sep();
          const playing = this.app.music.isPlaying(o) ? o.state.track : null;
          group(label('曲'), ...TRACKS.map(tr => { const b = chip('', playing === tr.id, () => { this.app.music.play(o, tr.id); this.updateToolPanel(); }, 'track-chip'); b.innerHTML = `<span></span><small></small>`; b.querySelector('span').textContent = tr.name; b.querySelector('small').textContent = tr.genre; b.title = `${tr.name}（${tr.genre}）`; return b; }),
            chip('停止', false, () => { this.app.music.stop(o); this.app.markDirty(); this.updateToolPanel(); }));
        }
        if (o.kind === 'furniture' && (world.isOpenable(o) || world.hasLight(o) || o.type === 'calendar')) {
          sep();
          if (world.isOpenable(o)) {
            const opened = world.anyOpen(o);
            group(chip(opened ? '閉める' : '開ける', false, () => {
              world.setAllOpen(o, !opened); (opened ? sfx.closeDrawer : sfx.openDrawer).call(sfx); this.app.markDirty(); this.updateToolPanel();
            }));
          }
          if (world.hasLight(o)) {
            const on = o.state.light !== false;
            const isMon = this.app.monitors.isMonitor(o);
            group(chip(isMon ? (on ? '電源を切る' : '電源を入れる') : (on ? '消灯' : '点灯'), false, () => {
              world.setLight(o, !on); (on ? sfx.lightOff : sfx.lightOn).call(sfx); this.app.markDirty(); this.updateToolPanel();
            }));
          }
          if (o.type === 'calendar') {
            const [y, m] = o.state.month.split('-').map(Number);
            const shift = d => { world.setProp(o, 'month', currentMonth(d, o.state.month)); sfx.click(); this.app.markDirty(); this.updateToolPanel(); };
            group(chip('‹ 前の月', false, () => shift(-1)), el('span', 'tp-val', `${y}/${m}`), chip('次の月 ›', false, () => shift(1)));
          }
        }
        const hasDraw = o.kind === 'image' || Object.keys(o.surfaces).length > 0;
        group(chip('複製', false, () => tools.duplicateSelected()), hasDraw ? chip('描いた線を消す', false, () => tools.clearSelectedDrawing()) : null, chip('削除', false, () => tools.deleteSelected(), 'danger'));
        group(this.app.world.collectTree(o).length > 1 ? chip('上の物も選ぶ', false, () => tools.selectContents()) : null, multiChip(), tools.groupOf(o) ? chip('グループを解除', false, () => tools.ungroupSelected()) : null);
        group(chip('選択解除', false, () => tools.setSelected(null)));
      }
    }
    p.scrollLeft = sl;
  }

  buildCatalog(p) {
    const tools = this.app.tools, st = tools.state;
    const ft = tools.tools.furniture;
    const wrap = document.createElement('div'); wrap.id = 'catalog';
    const tabs = document.createElement('div'); tabs.className = 'cat-tabs';
    for (const m of CATALOG_TABS) {
      const b = document.createElement('button');
      b.className = 'chip' + (this.catalogMount === m ? ' on' : '');
      b.textContent = MOUNT_NAMES[m];
      b.onclick = () => { sfx.click(); this.catalogMount = m; this.updateToolPanel(); };
      tabs.appendChild(b);
    }
    const sepEl = document.createElement('div'); sepEl.className = 'tp-sep'; tabs.appendChild(sepEl);
    // 色：「色を変える」を押すと選択肢が開く（色を変えられない家具には出さない）
    const curDef = st.furnitureType ? CATALOG.find(c => c.id === st.furnitureType) : null;
    const catTones = tonesFor(curDef);
    if (curDef && catTones.length) {
      const cur0 = st.furnitureTone || curDef.tone;
      const tb = document.createElement('button'); tb.className = 'chip' + (this.catToneOpen ? ' on' : ''); tb.textContent = this.catToneOpen ? '色を閉じる' : '色を変える';
      const dot = document.createElement('span'); dot.className = 'tone-dot'; dot.style.background = '#' + (TONES[cur0] || TONES.white).color.toString(16).padStart(6, '0'); tb.prepend(dot);
      tb.onclick = () => { sfx.click(); this.catToneOpen = !this.catToneOpen; this.updateToolPanel(); };
      tabs.appendChild(tb);
    }
    for (const k of curDef && this.catToneOpen ? catTones : []) {
      const b = document.createElement('button');
      const cur = st.furnitureTone || (st.furnitureType ? CATALOG.find(c => c.id === st.furnitureType).tone : null);
      b.className = 'tone' + (cur === k ? ' on' : '');
      b.style.background = '#' + TONES[k].color.toString(16).padStart(6, '0'); b.title = TONES[k].name;
      b.onclick = () => { sfx.color(); st.furnitureTone = k; this.updateToolPanel(); };
      tabs.appendChild(b);
    }
    if (st.furnitureType) {
      const s2 = document.createElement('div'); s2.className = 'tp-sep'; tabs.appendChild(s2);
      const rl = document.createElement('button'); rl.className = 'chip'; rl.textContent = '回転'; rl.title = 'R / 右クリック / ホイール';
      rl.onclick = () => ft.rotate(1);
      tabs.appendChild(rl);
      // オブジェクトは置く前に寸法を決められる（置いたら初期値に戻る）
      if (PRIM_DIMS[st.furnitureType]) {
        const dm = primDims(st.furnitureType, { dims: st.primDims[st.furnitureType] || {} }), use = PRIM_DIMS[st.furnitureType].use;
        const names = primDimNames(st.furnitureType);
        for (const k of use) {
          const s3 = document.createElement('div'); s3.className = 'tp-sep'; tabs.appendChild(s3);
          const lb = document.createElement('span'); lb.className = 'tp-label'; lb.textContent = names[k]; tabs.appendChild(lb);
          const mk = (t, d) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = t; b.onclick = () => ft.resizeBefore(k, d); return b; };
          const val = document.createElement('span'); val.className = 'tp-val'; val.textContent = fmtCm(dm[k]);
          tabs.append(mk('−', -1), val, mk('＋', 1));
        }
      }
      // ラグの柄・植物の種類は置く前に選べる
      if (VARIANTS[st.furnitureType]) {
        const vr = VARIANTS[st.furnitureType], ty = st.furnitureType, first = Object.keys(vr.opts)[0];
        const s3 = document.createElement('div'); s3.className = 'tp-sep'; tabs.appendChild(s3);
        const lb = document.createElement('span'); lb.className = 'tp-label'; lb.textContent = vr.label; tabs.appendChild(lb);
        for (const [k, n] of Object.entries(vr.opts)) {
          const b = document.createElement('button'); b.className = 'chip' + ((st.variants[ty] || first) === k ? ' on' : ''); b.textContent = n;
          b.onclick = () => { sfx.click(); st.variants[ty] = k; this.updateToolPanel(); };
          tabs.appendChild(b);
        }
      }
      // 照準（画面の中心）の位置に置く（スマホ・PC）
      const pl = document.createElement('button'); pl.className = 'chip on'; pl.textContent = '照準の位置に置く' + (isTouchDevice || !labelOf('place', 1) ? '' : `（${labelOf('place', 1)}）`);
      pl.onclick = () => { ft.hover({ x: 0, y: 0 }); ft.place(); };
      tabs.appendChild(pl);
    }
    const grid = document.createElement('div'); grid.className = 'cat-grid';
    for (const c of CATALOG.filter(c => tabOf(c) === this.catalogMount && !c.hidden)) {
      const b = document.createElement('button');
      b.className = 'cat-item' + (st.furnitureType === c.id ? ' on' : '');
      const img = document.createElement('img'); img.alt = '';
      img.src = this.thumb(c.id);
      const nm = document.createElement('span'); nm.textContent = c.name;
      const note = document.createElement('small'); note.textContent = c.note || '';
      b.append(img, nm, note);
      b.title = c.name + (c.note ? '（' + c.note + '）' : '');
      b.onclick = () => {
        sfx.click();
        if (st.furnitureType === c.id) { st.furnitureType = null; }
        else { st.furnitureType = c.id; st.furnitureTone = null; ft.rotOffset = 0; }
        st.furnitureState = null; st.fromShelf = null;
        this.updateToolPanel(); this.updateHint();
      };
      grid.appendChild(b);
    }
    wrap.append(tabs, grid);
    p.appendChild(wrap);
    const sl = this._catScroll || 0;
    requestAnimationFrame(() => { grid.scrollLeft = sl; });
    grid.addEventListener('scroll', () => { this._catScroll = grid.scrollLeft; });
  }

  // 水飲み鳥の見た目を変える画面（変えるとすぐ部屋の鳥にも反映される）
  openBirdEditor(furn) {
    const ed = new BirdEditor(this.app, furn);
    sfx.open();
    this.openModal((box, close) => {
      box.innerHTML = `<div class="note-head"><h3>水飲み鳥の見た目</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <div class="bird-preview"><img alt=""></div>
        <label class="bird-name">名前<input type="text" maxlength="10" placeholder="名前をつける（10文字まで）"></label>
        <div class="bird-rows"></div>
        <div class="row"><button class="btn" data-a="random">おまかせ</button><button class="btn" data-a="reset">最初の見た目</button><button class="btn primary" data-a="ok">決定</button></div>`;
      const img = box.querySelector('img'), rows = box.querySelector('.bird-rows');
      // 名前：台の手前のネームプレートに書かれる（最大10文字）
      const nameIn = box.querySelector('.bird-name input');
      nameIn.value = ed.look.name || '';
      let nameT = null;
      nameIn.addEventListener('input', () => {
        clearTimeout(nameT);
        nameT = setTimeout(() => { ed.set('name', Array.from(nameIn.value.trim()).slice(0, 10).join('')); preview(); }, 350);
      });
      const preview = () => { img.src = this.app.renderThumb('drinkingbird', { tone: furn.tone, props: furn.state, size: 360, fit: 0.6, dir: new THREE.Vector3(0.55, 0.2, 1) }); };
      const render = () => {
        rows.innerHTML = '';
        const look = ed.look;
        const row = (label, items) => {
          const r = document.createElement('div'); r.className = 'bird-row';
          const l = document.createElement('span'); l.className = 'bird-label'; l.textContent = label;
          const c = document.createElement('div'); c.className = 'bird-opts';
          items.forEach(it => c.appendChild(it));
          r.append(l, c); rows.appendChild(r);
        };
        const pickBtn = (key, value, on, html, title, color) => {
          const b = document.createElement('button');
          b.className = (color ? 'tone' : 'chip') + (on ? ' on' : '');
          if (color) { b.style.background = color; b.title = title; } else b.textContent = html;
          b.onclick = () => { (color ? sfx.color : sfx.click).call(sfx); ed.set(key, value); render(); preview(); };
          return b;
        };
        for (const [k, label, type] of BIRD_ROWS) {
          if (k === 'hatColor' && (look.hat === 'none' || look.hat === 'crown')) continue;
          if (k === 'namePos' && !look.name) continue;
          const items = type === 'color'
            ? Object.entries(BIRD_COLORS[k]).map(([v, [n]]) => pickBtn(k, v, look[k] === v, '', n, hexOf(k, v)))
            : Object.entries(BIRD_KINDS[k]).map(([v, n]) => pickBtn(k, v, look[k] === v, n));
          row(label, items);
        }
        row('台', TONE_KEYS.map(k => pickBtn('tone', k, furn.tone === k, '', TONES[k].name, '#' + TONES[k].color.toString(16).padStart(6, '0'))));
      };
      const done = () => { clearTimeout(nameT); const n = Array.from(nameIn.value.trim()).slice(0, 10).join(''); if (n !== ed.look.name) ed.set('name', n); ed.finish(); this.onSelectionChange(furn); close(); };
      box.querySelector('.note-x').onclick = () => { sfx.click(); done(); };
      box.querySelector('[data-a=ok]').onclick = () => { sfx.click(); done(); };
      box.querySelector('[data-a=random]').onclick = () => { sfx.color(); ed.setAll(randomLook(), TONE_KEYS[Math.floor(Math.random() * TONE_KEYS.length)]); render(); preview(); };
      box.querySelector('[data-a=reset]').onclick = () => { sfx.click(); ed.setAll({ ...BIRD_DEFAULT }, 'oak'); render(); preview(); };
      // 名前が決まっていない鳥のタイトル
      box.querySelector('h3').textContent = ed.look.name ? `${ed.look.name}の見た目` : '水飲み鳥の見た目';
      render(); preview();
    }, { className: 'note-modal bird-modal', onClose: () => ed.finish() });
  }

  thumb(type) {
    if (!this.thumbs.has(type)) this.thumbs.set(type, this.app.renderThumb(type));
    return this.thumbs.get(type);
  }

  cycleColor(dir) {
    const st = this.app.tools.state;
    const i = PEN_COLORS.findIndex(c => c.hex === st.color);
    st.color = PEN_COLORS[(i + dir + PEN_COLORS.length) % PEN_COLORS.length].hex;
    sfx.color();
    this.updateToolPanel(); this.updateSwatchDots();
    this.toast('色：' + PEN_COLORS.find(c => c.hex === st.color).name, 900);
  }

  adjustSize(dir) {
    const st = this.app.tools.state;
    if (this.app.tools.current === 'eraser') st.eraserSize = clamp(st.eraserSize * (dir > 0 ? 1.15 : 1 / 1.15), 0.5, 60);
    else st.penSize = clamp(st.penSize * (dir > 0 ? 1.15 : 1 / 1.15), 0.15, 15);
    this.updateToolPanel();
  }
  adjustTextSize(dir) { const st = this.app.tools.state; st.textSize = clamp(st.textSize * (dir > 0 ? 1.1 : 1 / 1.1), 1, 80); this.updateToolPanel(); }
  adjustImageSize(dir) { const st = this.app.tools.state; st.imageSize = clamp(st.imageSize * (dir > 0 ? 1.1 : 1 / 1.1), 0.15, 4); this.updateToolPanel(); }

  updateHint() {
    const h = this.$('hint');
    if (isTouchDevice || !this.app.tools) { h.innerHTML = ''; return; }
    const mode = this.app.input.mode;
    const L = id => labelOf(id, 1) || '—';
    const mv = ['forward', 'left', 'back', 'right'].map(id => labelOf(id, 1)).join('');
    const lines = [`${mv} 移動　${L('prevTool')}/${L('nextTool')}・${L('tool_hand')}〜${L('tool_furniture')} ツール　${L('interact')} 調べる`];
    const n = this.app.tools.current;
    if (n === 'pen') lines.push(`クリックで描く　Shift 直線　${L('nextColor')} 色　ホイール 太さ`);
    if (n === 'eraser') lines.push('クリックで消す　ホイール 太さ');
    if (n === 'hand') lines.push(`クリック 選択　ドラッグ 移動　${L('rotate')} 回転　${L('delete')} 削除　${L('copy')}/${L('paste')} コピー・貼り付け`);
    if (n === 'furniture') lines.push(`クリックで置く　${L('rotate')}・右クリック 回転`);
    if (n === 'image') lines.push('クリックで貼る　ホイール 大きさ');
    if (n === 'text') lines.push('クリックした場所に文字を書く');
    lines.push(mode === 'lock' ? `${L('toggleMode')} カーソルモード（文字を書くのに便利）` : `${L('toggleMode')} 照準モード　右ドラッグ 視点`);
    lines.push(`${L('face')} 正面を向く　${L('zoom')} ズーム　${L('undo')} 元に戻す　${L('help')} ヘルプ　${L('keys')} キー`);
    h.innerHTML = lines.map(l => `<div>${l}</div>`).join('');
  }

  // ---------- キーの割り当て ----------
  openKeyBindings() {
    if (this.modals.find(m => m.box.classList.contains('keys-modal'))) return;
    sfx.open();
    this.openModal((box, close) => {
      box.innerHTML = `<div class="note-head"><h3>キーの割り当て</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <p>キーを押すと、その操作になります。キーを押して変えられます（右クリックで外す、＋で追加）。Esc はメニュー・選択の解除に使うので割り当てられません。</p>
        <div class="keys-list"></div>
        <div class="row"><button class="btn" data-a="reset">初期設定に戻す</button><button class="btn primary" data-a="close">閉じる</button></div>`;
      const list = box.querySelector('.keys-list');
      let capturing = null; // { id, index, el }
      const render = () => {
        list.innerHTML = '';
        for (const g of KEY_GROUPS) {
          const h = document.createElement('div'); h.className = 'set-section'; h.textContent = g; list.appendChild(h);
          for (const a of KEY_ACTIONS.filter(a => a.group === g)) {
            const r = document.createElement('div'); r.className = 'key-row';
            const n = document.createElement('span'); n.className = 'key-name'; n.textContent = a.name;
            const ks = document.createElement('div'); ks.className = 'key-chips';
            keysOf(a.id).forEach((k, i) => {
              const b = document.createElement('button'); b.className = 'key-chip'; b.textContent = keyLabel(k);
              b.title = 'クリックして別のキーを押すと変わります。右クリックで外します';
              b.onclick = () => startCapture(a.id, i, b);
              b.oncontextmenu = ev => { ev.preventDefault(); unassign(a.id, i); sfx.remove(); render(); };
              ks.appendChild(b);
            });
            if (keysOf(a.id).length < 3) {
              const add = document.createElement('button'); add.className = 'key-chip add'; add.textContent = keysOf(a.id).length ? '＋' : '未設定 ＋';
              add.onclick = () => startCapture(a.id, null, add);
              ks.appendChild(add);
            }
            r.append(n, ks); list.appendChild(r);
          }
        }
      };
      const startCapture = (id, index, el) => {
        if (capturing) capturing.el.classList.remove('wait');
        capturing = { id, index, el };
        el.classList.add('wait'); el.textContent = 'キーを押す…';
        sfx.click();
      };
      const onKey = e => {
        if (!box.isConnected) { window.removeEventListener('keydown', onKey, true); return; }
        if (!capturing) return;
        e.preventDefault(); e.stopPropagation();
        if (isReserved(e.code)) { capturing = null; render(); return; } // Esc：やめる
        const a = KEY_ACTIONS.find(x => x.id === capturing.id);
        // 修飾キーだけ押したとき：押しているあいだ効く操作（走るなど）にはそのまま使う。ほかは次のキーを待つ
        if (isModifier(e.code) && !a.hold) return;
        const combo = a.hold ? e.code : comboOf(e);
        const removed = assign(capturing.id, capturing.index, combo);
        capturing = null;
        sfx.color();
        if (removed.length) this.toast(`${keyLabel(combo)} を「${removed.join('」「')}」から外しました`, 2600);
        render();
      };
      window.addEventListener('keydown', onKey, true);
      box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
      box.querySelector('[data-a=close]').onclick = () => { sfx.click(); close(); };
      box.querySelector('[data-a=reset]').onclick = async () => {
        if (await this.confirm('キーの割り当てを初期設定に戻す', 'すべての操作のキーを最初の割り当てに戻します。', '戻す')) { resetKeys(); render(); }
      };
      render();
    }, { className: 'keys-modal' });
  }

  toggleHelp() {
    if (this.modals.find(m => m.box.classList.contains('help'))) { this.closeTopModal(); return; }
    const L = id => labelOf(id) || '（未設定）';
    const desk = [
      [['forward', 'left', 'back', 'right'].map(id => labelOf(id, 1)).join(' '), '移動'], [L('run'), '走る（押しているあいだ）'], ['マウス', '視点'], ['クリック', 'ツールを使う'],
      [`${L('prevTool')} / ${L('nextTool')}`, 'ツール切替'], [`${labelOf('tool_hand', 1)}〜${labelOf('tool_furniture', 1)}`, 'ツールを選ぶ'], [L('think'), '思考モード'],
      [L('interact'), '照準（カーソル）の先を調べる・使う：ドア・引き出し・明かり・ノート・本棚など'],
      [L('toggleMode'), '照準モード ⇄ カーソルモード'], ['右ドラッグ', '視点（カーソルモード）'], [L('face'), '見ている面の正面を向く'], [L('zoom'), 'ズーム'],
      [`${L('nextColor')} / ${L('prevColor')}`, 'ペンの色'], [`ホイール / ${L('smaller')} ${L('bigger')}`, '太さ・大きさ'], ['Shift+ドラッグ', '直線'], [`${L('rotate')} / ${L('rotateBack')}`, '回転'],
      [L('nextTone'), '家具の色'], [L('delete'), '削除'], ['Esc', '選択の解除（選択していなければメニュー）'],
      [`${L('copy')} / ${L('paste')}`, 'コピー / 照準（カーソル）の場所に貼り付け'], [L('duplicate'), '複製'],
      [`${L('undo')} / ${L('redo')}`, '元に戻す / やり直す'], [L('save'), '保存'], [L('backup'), 'バックアップを作成'],
      [L('photo'), '撮影モード（クリック／スペースで撮影・録画）'], [`${L('photoMedia')} / ${L('photoCamera')}（撮影中）`, '写真⇄動画 / カメラの切り替え'],
      [L('music'), '音楽の再生・停止（近くのグラモフォン）'], [L('fullscreen'), '全画面表示'],
      ['クリック（手）', '扉・引き出し・ふたの開閉、明かりの点灯'], ['VR のボタン', 'VR ヘッドセットで入る（対応端末のみ）'],
      [L('hud'), '表示を隠す'], [L('help'), '操作説明'], [L('keys'), 'キーの割り当て（変更できます）'],
    ];
    const touch = [
      ['画面の左側', 'タッチした場所にスティック → 移動'], ['画面の右側', 'スワイプで視点'], ['タップ', 'ツールを使う'],
      ['ペン・消しゴム', '描画モード：1本指で描く'], ['描画モード中', '2本指で視点'], ['「描画中／移動中」', 'モード切替'],
      ['手ツール', 'タップで選択、選択中のものをドラッグで移動。扉・引き出し・明かりはタップで開閉・点灯'], ['カメラのボタン', '撮影モード（写真・動画、定点・手ブレ・シアターカメラ）'], ['思考ボタン', 'ボタンを消して歩き回る（ドアをタップで戻る）'], ['VR のボタン', 'VR ヘッドセットで入る（対応端末のみ）'], ['右上のボタン', '正面を向く・ズーム・操作説明'], ['ドア', 'タップでバックアップ・退出'],
    ];
    const tabs = helpTabs(L, { desk, touch });
    let cur = this._helpTab && tabs.some(t => t.id === this._helpTab) ? this._helpTab : 'start';
    this.openModal((box, close) => {
      box.innerHTML = `<h3>操作説明</h3><div class="help-tabs"></div><div class="help-body"></div>
        <div class="row"><button class="btn" data-a="keys">キーの割り当てを変える</button><button class="btn primary" data-a="close">閉じる</button></div>
        <div class="help-credit">A Personal Interpretation of the Memory Palace（メモパラス）${APP_VERSION}<br>製作：夏之虫叫号エンターテイメント ／ 公式サイト <a href="${OFFICIAL_SITE}" target="_blank" rel="noopener">${OFFICIAL_SITE}</a></div>`;
      box.querySelector('[data-a=keys]').onclick = () => { sfx.click(); close(); this.openKeyBindings(); };
      const bar = box.querySelector('.help-tabs'), body = box.querySelector('.help-body');
      const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      const render = () => {
        bar.innerHTML = '';
        for (const t of tabs) {
          const b = document.createElement('button'); b.className = 'chip' + (t.id === cur ? ' on' : ''); b.textContent = t.name;
          b.onclick = () => { cur = t.id; this._helpTab = cur; sfx.click(); render(); body.scrollTop = 0; };
          bar.appendChild(b);
        }
        const tab = tabs.find(t => t.id === cur);
        body.innerHTML = tab.sections.map(sec => {
          let h = `<h4>${esc(sec.h)}</h4>`;
          if (sec.items) h += `<ul>${sec.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`;
          if (sec.keys) h += `<div class="help-grid">${sec.keys.map(([k, v]) => `<div><kbd>${esc(k)}</kbd></div><div>${esc(v)}</div>`).join('')}</div>`;
          if (sec.note) h += `<p class="help-note">${esc(sec.note)}</p>`;
          return h;
        }).join('');
        // 選んだタブが見えるように
        const on = bar.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
      };
      render();
      box.querySelector('[data-a=close]').onclick = () => { sfx.click(); close(); };
    }, { className: 'help' });
  }

  // ---- 文字入力 ----
  openTextDialog(onSubmit) {
    const st = this.app.tools.state;
    this.openModal((box, close) => {
      box.innerHTML = `<h3>文字を書く</h3><textarea placeholder="ここに入力（改行できます）"></textarea>
        <div class="opts"></div>
        <div class="row"><button class="btn" data-a="no">キャンセル</button><button class="btn primary" data-a="ok">書く</button></div>`;
      const ta = box.querySelector('textarea');
      ta.value = this._lastText || '';
      const opts = box.querySelector('.opts');
      const renderOpts = () => {
        opts.innerHTML = '';
        PEN_COLORS.forEach(c => {
          const b = document.createElement('button'); b.className = 'swatch' + (st.color === c.hex ? ' on' : '');
          b.style.background = c.hex; b.onclick = () => { st.color = c.hex; sfx.color(); renderOpts(); this.updateToolPanel(); this.updateSwatchDots(); };
          opts.appendChild(b);
        });
        FONTS.forEach(f => {
          const b = document.createElement('button'); b.className = 'chip' + (st.font === f.id ? ' on' : ''); b.textContent = f.name;
          b.onclick = () => { st.font = f.id; sfx.click(); renderOpts(); this.updateToolPanel(); };
          opts.appendChild(b);
        });
        ta.style.fontFamily = (FONTS.find(f => f.id === st.font) || FONTS[0]).css;
        ta.style.color = st.color === '#ffffff' ? '#999' : st.color;
      };
      renderOpts();
      const submit = () => { const v = ta.value; this._lastText = ''; close(); onSubmit(v); };
      box.querySelector('[data-a=no]').onclick = () => { this._lastText = ta.value; close(); };
      box.querySelector('[data-a=ok]').onclick = submit;
      ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); });
      setTimeout(() => ta.focus(), 60);
    });
  }
}

// ---- 全画面 ----
export function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
export function canFullscreen() {
  const el = document.documentElement;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
}
export async function toggleFullscreen(ui) {
  try {
    if (isFullscreen()) {
      await (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen());
    } else if (canFullscreen()) {
      const el = document.documentElement;
      await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen());
    } else {
      ui.toast('このブラウザでは全画面にできません。共有メニューの「ホーム画面に追加」から開くと、全画面で使えます', 5000);
    }
  } catch {
    ui.toast('全画面にできませんでした');
  }
}

// env(safe-area-inset-*) を実際のピクセルで取得
let insetProbe = null;
function safeInsets() {
  if (!insetProbe) {
    insetProbe = document.createElement('div');
    insetProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
    document.body.appendChild(insetProbe);
  }
  const cs = getComputedStyle(insetProbe);
  return { l: parseFloat(cs.paddingLeft) || 0, b: parseFloat(cs.paddingBottom) || 0 };
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function formatDate(t) {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// オブジェクトの寸法の呼び名
function primDimNames(type) {
  const n = { w: ['rod', 'cylinder', 'cone'].includes(type) ? '太さ' : '幅', h: type === 'rod' ? '長さ' : ['plank', 'ring'].includes(type) ? '厚み' : '高さ', d: '奥行' };
  if (type === 'ring') n.w = '直径';
  return n;
}
function fmtCm(m) { return m >= 1 ? (Math.round(m * 100) / 100) + 'm' : (Math.round(m * 1000) / 10) + 'cm'; }
