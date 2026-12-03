// キーボードの割り当て（PC）
//   操作ごとに既定のキーを決め、設定で自由に変えられる（変えた分だけ settings.keyBindings に保存）
//   キーは KeyboardEvent.code で表し、組み合わせは "Ctrl+Shift+KeyZ" のように書く（Ctrl は Mac の ⌘ も含む）
import { settings, saveSettings } from './settings.js';

// hold: 押しているあいだ効く操作（修飾キーは見ない）
// ctx: 'game'（ふだん）/ 'photo'（撮影モード）。同じ ctx の中でキーが重ならないようにする
export const KEY_ACTIONS = [
  // 移動
  { id: 'forward', group: '移動', name: '前へ', keys: ['KeyW', 'ArrowUp'], hold: true },
  { id: 'back', group: '移動', name: '後ろへ', keys: ['KeyS', 'ArrowDown'], hold: true },
  { id: 'left', group: '移動', name: '左へ', keys: ['KeyA', 'ArrowLeft'], hold: true },
  { id: 'right', group: '移動', name: '右へ', keys: ['KeyD', 'ArrowRight'], hold: true },
  { id: 'run', group: '移動', name: '走る（押しているあいだ）', keys: ['ShiftLeft'], hold: true },
  { id: 'turnLeft', group: '移動', name: '左を向く', keys: [], hold: true },
  { id: 'turnRight', group: '移動', name: '右を向く', keys: [], hold: true },
  { id: 'jump', group: '移動', name: 'ジャンプ（アドオン「ジャンプ！」を差し込んでいるとき）', keys: ['KeyJ'], shiftOk: true },
  { id: 'crouch', group: '移動', name: 'しゃがむ・立つ（設定の「しゃがむ」がオンのとき）', keys: ['KeyV'], shiftOk: true },
  // ツール
  { id: 'tool_hand', group: 'ツール', name: '手', keys: ['Digit1'] },
  { id: 'tool_pen', group: 'ツール', name: 'ペン', keys: ['Digit2'] },
  { id: 'tool_eraser', group: 'ツール', name: '消しゴム', keys: ['Digit3'] },
  { id: 'tool_text', group: 'ツール', name: '文字', keys: ['Digit4'] },
  { id: 'tool_image', group: 'ツール', name: '画像', keys: ['Digit5'] },
  { id: 'tool_furniture', group: 'ツール', name: '家具', keys: ['Digit6'] },
  { id: 'think', group: 'ツール', name: '思考モード', keys: ['Digit7'] },
  { id: 'prevTool', group: 'ツール', name: '前のツール', keys: ['KeyQ'] },
  { id: 'nextTool', group: 'ツール', name: '次のツール', keys: ['KeyE'] },
  // 編集
  { id: 'interact', group: '編集', name: '調べる・使う（ドア・引き出し・明かり・ノートなど）', keys: ['Space'] },
  { id: 'undo', group: '編集', name: '元に戻す', keys: ['Ctrl+KeyZ'] },
  { id: 'redo', group: '編集', name: 'やり直す', keys: ['Ctrl+KeyY', 'Ctrl+Shift+KeyZ'] },
  { id: 'copy', group: '編集', name: 'コピー', keys: ['Ctrl+KeyC'] },
  { id: 'paste', group: '編集', name: '貼り付け（照準・カーソルの位置へ）', keys: ['Ctrl+KeyV'] },
  { id: 'duplicate', group: '編集', name: '複製', keys: ['Ctrl+KeyD'] },
  { id: 'delete', group: '編集', name: '削除', keys: ['Delete', 'Backspace', 'KeyX'] },
  { id: 'deselect', group: '編集', name: '選択を解除（Esc でも解除）', keys: [] },
  { id: 'rotate', group: '編集', name: '回転', keys: ['KeyR'] },
  { id: 'rotateBack', group: '編集', name: '逆に回転', keys: ['Shift+KeyR'] },
  { id: 'bigger', group: '編集', name: '太く・大きく', keys: ['BracketRight'] },
  { id: 'smaller', group: '編集', name: '細く・小さく', keys: ['BracketLeft'] },
  { id: 'nextColor', group: '編集', name: 'ペンの色（次）', keys: ['KeyC'] },
  { id: 'prevColor', group: '編集', name: 'ペンの色（前）', keys: ['Shift+KeyC'] },
  { id: 'nextTone', group: '編集', name: '家具の色', keys: ['KeyT'] },
  { id: 'hammer', group: '編集', name: 'スレッジハンマー ⇄ 手（アドオン「スレッジハンマー」を差し込んでいるとき）', keys: ['KeyN'] },
  { id: 'penAir', group: '編集', name: 'ペンの浮遊モード（空中に描く）', keys: ['KeyB'] },
  { id: 'place', group: '編集', name: '照準の位置に置く・貼る（家具・画像）', keys: ['Enter'] },
  // 手ツールで選んでいる物
  { id: 'scaleUp', group: '手（選んでいる物）', name: '拡大', keys: ['Equal'] },
  { id: 'scaleDown', group: '手（選んでいる物）', name: '縮小', keys: ['Minus'] },
  { id: 'openClose', group: '手（選んでいる物）', name: '扉・引き出しを開ける・閉める', keys: ['KeyO'] },
  { id: 'light', group: '手（選んでいる物）', name: '明かりを点ける・消す', keys: ['KeyL'] },
  { id: 'tiltForward', group: '手（選んでいる物）', name: '前に傾ける', keys: ['Period'] },
  { id: 'tiltBack', group: '手（選んでいる物）', name: '後ろに傾ける', keys: ['Comma'] },
  { id: 'tiltLeft', group: '手（選んでいる物）', name: '左に傾ける', keys: ['Shift+Comma'] },
  { id: 'tiltRight', group: '手（選んでいる物）', name: '右に傾ける', keys: ['Shift+Period'] },
  { id: 'liftUp', group: '手（選んでいる物）', name: '浮かせる（上げる）', keys: ['PageUp'] },
  { id: 'liftDown', group: '手（選んでいる物）', name: '下げる', keys: ['PageDown'] },
  { id: 'resetPose', group: '手（選んでいる物）', name: '水平・元の高さに戻す', keys: ['Home'] },
  { id: 'nudgeLeft', group: '手（選んでいる物）', name: '少し左へ', keys: ['Alt+ArrowLeft'] },
  { id: 'nudgeRight', group: '手（選んでいる物）', name: '少し右へ', keys: ['Alt+ArrowRight'] },
  { id: 'nudgeUp', group: '手（選んでいる物）', name: '少し奥・上へ', keys: ['Alt+ArrowUp'] },
  { id: 'nudgeDown', group: '手（選んでいる物）', name: '少し手前・下へ', keys: ['Alt+ArrowDown'] },
  { id: 'selectContents', group: '手（選んでいる物）', name: '上に載っている物も選ぶ', keys: ['Ctrl+KeyA'] },
  { id: 'group', group: '手（選んでいる物）', name: 'グループにする', keys: ['Ctrl+KeyG'] },
  { id: 'ungroup', group: '手（選んでいる物）', name: 'グループを解除', keys: ['Ctrl+Shift+KeyG'] },
  { id: 'clearDrawing', group: '手（選んでいる物）', name: '描いた線を消す', keys: [] },
  { id: 'sit', group: '手（選んでいる物）', name: '座る・立つ', keys: [] },
  // 表示・その他
  { id: 'toggleMode', group: '表示・その他', name: '照準モード ⇄ カーソルモード', keys: ['KeyF'] },
  { id: 'face', group: '表示・その他', name: '見ている面の正面を向く', keys: ['KeyG'] },
  { id: 'zoom', group: '表示・その他', name: 'ズーム', keys: ['KeyZ'] },
  { id: 'hud', group: '表示・その他', name: '表示を隠す', keys: ['Tab'] },
  { id: 'help', group: '表示・その他', name: '操作説明', keys: ['KeyH'] },
  { id: 'keys', group: '表示・その他', name: 'キーの割り当て', keys: ['Shift+Slash', 'KeyK'] },
  { id: 'photo', group: '表示・その他', name: '撮影モード', keys: ['KeyP'] },
  { id: 'music', group: '表示・その他', name: '音楽の再生・停止（グラモフォン）', keys: ['KeyM'] },
  { id: 'fullscreen', group: '表示・その他', name: '全画面表示', keys: ['Shift+KeyF'] },
  { id: 'save', group: '表示・その他', name: '保存', keys: ['Ctrl+KeyS'] },
  { id: 'backup', group: '表示・その他', name: 'バックアップを作成', keys: ['Ctrl+KeyB'] },
  // 撮影モード
  { id: 'shutter', group: '撮影モード', name: '撮影・録画', keys: ['Space', 'Enter'], ctx: 'photo' },
  { id: 'photoMedia', group: '撮影モード', name: '写真 ⇄ 動画', keys: ['KeyV'], ctx: 'photo' },
  { id: 'photoCamera', group: '撮影モード', name: 'カメラの切り替え', keys: ['KeyC'], ctx: 'photo' },
  { id: 'photoExit', group: '撮影モード', name: '撮影モードを終える', keys: ['KeyP'], ctx: 'photo' },
];
export const ACTION_BY_ID = Object.fromEntries(KEY_ACTIONS.map(a => [a.id, a]));
export const KEY_GROUPS = [...new Set(KEY_ACTIONS.map(a => a.group))];
// 割り当てられないキー（Esc はメニュー・取り消しに使う）
const RESERVED = new Set(['Escape']);
const MODS = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight']);

export const ctxOf = a => a.ctx || 'game';
export function keysOf(id) {
  const o = settings.keyBindings && settings.keyBindings[id];
  return Array.isArray(o) ? o : ACTION_BY_ID[id].keys;
}

// キーボードのイベント → "Ctrl+Shift+KeyZ"
export function comboOf(e) {
  const p = [];
  if (e.ctrlKey || e.metaKey) p.push('Ctrl');
  if (e.altKey) p.push('Alt');
  if (e.shiftKey && !MODS.has(e.code)) p.push('Shift');
  p.push(e.code);
  return p.join('+');
}
export const isModifier = code => MODS.has(code);
export const isReserved = code => RESERVED.has(code);

// 押したキーの組み合わせに割り当てた操作（hold の操作は除く）
let table = null;
function build() {
  table = { game: new Map(), photo: new Map() };
  for (const a of KEY_ACTIONS) if (!a.hold) for (const k of keysOf(a.id)) table[ctxOf(a)].set(k, a.id);
}
export function actionFor(e, ctx = 'game') {
  if (!table) build();
  const id = table[ctx].get(comboOf(e));
  if (id) return id;
  // 走りながら（Shift を押したまま）でも効く操作（ジャンプ・しゃがむ）
  if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const id2 = table[ctx].get(e.code);
    if (id2 && ACTION_BY_ID[id2] && ACTION_BY_ID[id2].shiftOk) return id2;
  }
  return null;
}
// 押しているキー（code の集合）で、hold の操作が効いているか
export function held(id, codes) {
  return keysOf(id).some(k => codes.has(k.split('+').pop()));
}

// 割り当てを変える。同じ場面の別の操作に同じキーがあれば、そちらから外す（外した操作の名前を返す）
export function assign(id, index, combo) {
  const a = ACTION_BY_ID[id], removedFrom = [];
  const kb = { ...(settings.keyBindings || {}) };
  for (const b of KEY_ACTIONS) {
    if (b.id === id || ctxOf(b) !== ctxOf(a)) continue;
    const ks = Array.isArray(kb[b.id]) ? kb[b.id] : b.keys;
    if (ks.includes(combo)) { kb[b.id] = ks.filter(k => k !== combo); removedFrom.push(b.name); }
  }
  const mine = [...(Array.isArray(kb[id]) ? kb[id] : a.keys)];
  if (index == null || index >= mine.length) { if (!mine.includes(combo)) mine.push(combo); }
  else mine[index] = combo;
  kb[id] = [...new Set(mine)].slice(0, 3);
  store(kb);
  return removedFrom;
}
export function unassign(id, index) {
  const kb = { ...(settings.keyBindings || {}) };
  const mine = [...keysOf(id)];
  mine.splice(index, 1);
  kb[id] = mine;
  store(kb);
}
export function resetKeys() { store({}); }
function store(kb) {
  // 既定と同じものは保存しない
  for (const [id, ks] of Object.entries(kb)) if (ACTION_BY_ID[id] && JSON.stringify(ks) === JSON.stringify(ACTION_BY_ID[id].keys)) delete kb[id];
  settings.keyBindings = kb;
  saveSettings();
  table = null;
  window.dispatchEvent(new Event('keys-changed'));
}
export function keysChanged() { table = null; }
window.addEventListener('keys-changed', () => { table = null; });

// ---------- 表示用の名前 ----------
const NAMES = {
  Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'BS', Delete: 'Del', Escape: 'Esc', Insert: 'Ins', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  BracketLeft: '[', BracketRight: ']', Backquote: '`', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Backslash: '\\', Comma: ',', Period: '.', Slash: '/', IntlRo: '_', IntlYen: '¥',
  ShiftLeft: '左Shift', ShiftRight: '右Shift', ControlLeft: '左Ctrl', ControlRight: '右Ctrl', AltLeft: '左Alt', AltRight: '右Alt', CapsLock: 'Caps',
};
export function keyLabel(combo) {
  return combo.split('+').map(p => {
    if (p === 'Ctrl' || p === 'Shift' || p === 'Alt') return p;
    if (NAMES[p]) return NAMES[p];
    if (/^Key[A-Z]$/.test(p)) return p.slice(3);
    if (/^Digit\d$/.test(p)) return p.slice(5);
    if (/^Numpad/.test(p)) return 'テンキー' + p.slice(6);
    return p;
  }).join('+');
}
// 操作のキーの表示（"W / ↑"）。割り当てがなければ空
export function labelOf(id, max = 2) { return keysOf(id).slice(0, max).map(keyLabel).join(' / '); }
