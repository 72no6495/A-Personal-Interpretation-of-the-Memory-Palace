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
};
export const BIRD_ROWS = [
  ['head', '頭', 'color'], ['liquid', '体の液', 'color'], ['beak', 'くちばし', 'color'],
  ['hat', '帽子', 'kind'], ['hatColor', '帽子の色', 'color'], ['eyes', '目', 'kind'], ['extra', '飾り', 'kind'],
];
export const BIRD_DEFAULT = { head: 'red', liquid: 'red', beak: 'yellow', hat: 'top', hatColor: 'black', eyes: 'round', extra: 'none' };

// 足りない項目は最初の見た目で補う
export function birdLook(state) {
  const b = { ...BIRD_DEFAULT, ...((state && state.bird) || {}) };
  for (const [k, , type] of BIRD_ROWS) {
    const table = type === 'color' ? BIRD_COLORS[k] : BIRD_KINDS[k];
    if (!table[b[k]]) b[k] = BIRD_DEFAULT[k];
  }
  return b;
}

export function randomLook() {
  const pick = o => { const k = Object.keys(o); return k[Math.floor(Math.random() * k.length)]; };
  const b = {};
  for (const [k, , type] of BIRD_ROWS) b[k] = pick(type === 'color' ? BIRD_COLORS[k] : BIRD_KINDS[k]);
  return b;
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
    if (key === 'tone') { w.setTone(this.furn, value); }
    else w.setState(this.furn, { ...this.furn.state, bird: { ...this.look, [key]: value } });
    this.app.markDirty();
  }
  setAll(bird, tone = null) {
    const w = this.app.world;
    if (tone) w.setTone(this.furn, tone);
    w.setState(this.furn, { ...this.furn.state, bird: { ...bird } });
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
