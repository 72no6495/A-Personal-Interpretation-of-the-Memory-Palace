// 水飲み鳥の見た目（頭・体の液・くちばし・帽子・目・飾り）
//   家具の状態 state.bird に保存する。台の色は家具の色（tone）を使う

export const BIRD_COLORS = {
  head: { red: ['赤', 0xd8473f], blue: ['青', 0x3f6fd8], green: ['緑', 0x3f9d5a], yellow: ['黄', 0xe8c13a], pink: ['桃', 0xe88aa6], purple: ['紫', 0x8a5cc4], black: ['黒', 0x2a2a2c], white: ['白', 0xf2f0ea] },
  liquid: { red: ['赤', 0xc9322c], blue: ['青', 0x2c6fc9], green: ['緑', 0x2ca35a], purple: ['紫', 0x7b3fc9], yellow: ['黄', 0xe0b32a], pink: ['桃', 0xe0679a], aqua: ['水色', 0x7cc6e0] },
  beak: { yellow: ['黄', 0xf2b632], orange: ['だいだい', 0xe8822a], red: ['赤', 0xc9433a], black: ['黒', 0x2a2a2c] },
  hatColor: { black: ['黒', 0x1e1e20], navy: ['紺', 0x2d3b5c], brown: ['茶', 0x6b4a32], red: ['赤', 0xb3302a], white: ['白', 0xf2f0ea], green: ['緑', 0x3f6b4f] },
};
export const BIRD_KINDS = {
  hat: { top: 'シルクハット', bowler: '山高帽', beret: 'ベレー帽', straw: '麦わら帽', knit: 'ニット帽', crown: '王冠', none: 'なし' },
  eyes: { round: 'ぱっちり', sleepy: 'ねむそう', smile: 'にっこり', dot: 'つぶら', shades: 'サングラス' },
  extra: { none: 'なし', bowtie: '蝶ネクタイ', scarf: 'マフラー', flower: '花' },
  cup: { glass: 'グラス', mug: 'マグ', beaker: 'ビーカー', jar: '瓶', wine: 'ワイン', yunomi: '湯のみ' },
  namePos: { side: '横', base: '台の手前', top: '上に浮かぶ' },
  drink: { water: '水', tea: 'お茶', coffee: 'コーヒー', juice: 'オレンジ', milk: '牛乳', soda: 'ソーダ', grape: 'ぶどう' },
};
// 飲み物の色と透明度
export const DRINKS = {
  water: [0x9fcfee, 0.45], tea: [0xa3b23f, 0.7], coffee: [0x3b2418, 0.95], juice: [0xf29b30, 0.88],
  milk: [0xf4f1ea, 0.97], soda: [0xcfe9d8, 0.5], grape: [0x6a2a6e, 0.88],
};
export const NAME_MAX = 10;
export const BIRD_ROWS = [
  ['head', '頭', 'color'], ['liquid', '体の液', 'color'], ['beak', 'くちばし', 'color'],
  ['hat', '帽子', 'kind'], ['hatColor', '帽子の色', 'color'], ['eyes', '目', 'kind'], ['extra', '飾り', 'kind'],
  ['cup', 'コップ', 'kind'], ['drink', '中身', 'kind'], ['namePos', '名前の位置', 'kind'],
];
export const BIRD_DEFAULT = { head: 'red', liquid: 'red', beak: 'yellow', hat: 'top', hatColor: 'black', eyes: 'round', extra: 'none', cup: 'glass', drink: 'water', namePos: 'side', name: '' };

// 足りない項目は最初の見た目で補う
export function birdLook(state) {
  const b = { ...BIRD_DEFAULT, ...((state && state.bird) || {}) };
  for (const [k, , type] of BIRD_ROWS) {
    const table = type === 'color' ? BIRD_COLORS[k] : BIRD_KINDS[k];
    if (!table[b[k]]) b[k] = BIRD_DEFAULT[k];
  }
  b.name = Array.from(String(b.name || '')).slice(0, NAME_MAX).join('');
  return b;
}

export function randomLook() {
  const pick = o => { const k = Object.keys(o); return k[Math.floor(Math.random() * k.length)]; };
  const b = {};
  for (const [k, , type] of BIRD_ROWS) if (k !== 'namePos') b[k] = pick(type === 'color' ? BIRD_COLORS[k] : BIRD_KINDS[k]);
  return b; // 名前と名前の位置は変えない（呼び出し側で残す）
}

export const colorOf = (key, value) => BIRD_COLORS[key][value][1];
export const hexOf = (key, value) => '#' + colorOf(key, value).toString(16).padStart(6, '0');

// 見た目の変更：変えるたびにすぐ反映し、「元に戻す」の記録は編集を終えたときに1回だけ残す
export class BirdEditor {
  constructor(app, furn) {
    this.app = app; this.furn = furn;
    this.before = { tone: furn.tone, bird: birdLook(furn.state) };
  }
  get look() { return birdLook(this.furn.state); }
  set(key, value) {
    const w = this.app.world;
    if (key === 'name') value = Array.from(String(value || '').trim()).slice(0, NAME_MAX).join('');
    if (key === 'tone') { w.setTone(this.furn, value); }
    else w.setState(this.furn, { ...this.furn.state, bird: { ...this.look, [key]: value } });
    this.app.markDirty();
  }
  setAll(bird, tone = null) {
    const w = this.app.world;
    if (tone) w.setTone(this.furn, tone);
    w.setState(this.furn, { ...this.furn.state, bird: { ...bird, name: this.look.name } });
    this.app.markDirty();
  }
  finish() {
    const f = this.furn, w = this.app.world, before = this.before;
    const after = { tone: f.tone, bird: birdLook(f.state) };
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const apply = v => { if (!w.furniture.has(f.id)) return; w.setTone(f, v.tone); w.setState(f, { ...f.state, bird: { ...v.bird } }); this.app.ui.onSelectionChange && this.app.ui.onSelectionChange(f); };
    this.app.history.push({ undo: () => apply(before), redo: () => apply(after) });
    this.before = after; // 2回呼ばれても記録は1回
  }
}

// 鳥ごとの個体差：保存した seed から、水を飲む間隔のくせを決める
export function birdPeriod(seed) { return 7.2 + (seed || 0) * 4.2; } // 秒（1回のおじぎの平均）
export const SIP_ML = 0.6; // 1回で飲む量（mL）
export function birdLabel(state, index = 0) {
  const n = state && state.bird && state.bird.name;
  return n || `水飲み鳥 ${index + 1}`;
}
