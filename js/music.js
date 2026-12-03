// 環境音と音楽（すべて WebAudio でその場で合成。音声ファイルは使わない）
import * as THREE from './lib/three.module.min.js';
import { audioContext, onAudioReady, buses } from './audio.js';
import { settings } from './settings.js';

const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];

let noiseBuf = null;
function noise(c) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

// ============================================================
// 楽器（out：出力先ノード, t：開始時刻）
// ============================================================
function env(c, g, t, a, peak, d, sustain = 0, rel = null) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
  if (rel === null) g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  else {
    g.gain.exponentialRampToValueAtTime(Math.max(sustain, 0.0002), t + a + d);
    g.gain.setValueAtTime(Math.max(sustain, 0.0002), t + rel);
    g.gain.exponentialRampToValueAtTime(0.0001, t + rel + 0.25);
  }
}

function osc(c, type, f, t, stop, out) {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
  o.connect(out); o.start(t); o.stop(stop);
  return o;
}

function noiseSrc(c, t, dur, out) {
  const s = c.createBufferSource(); s.buffer = noise(c);
  s.loop = true; // ノイズは2秒分しかないので、長い音（風・ライザーなど）のために繰り返す
  s.connect(out); s.start(t, Math.random() * 1.5); s.stop(t + dur);
  return s;
}

const I = {
  kick(c, out, t, vol = 1, hard = false) {
    const g = c.createGain(); g.connect(out);
    const o = osc(c, 'sine', hard ? 170 : 130, t, t + 0.5, g);
    o.frequency.exponentialRampToValueAtTime(hard ? 42 : 48, t + (hard ? 0.09 : 0.12));
    env(c, g, t, 0.002, 0.9 * vol, hard ? 0.38 : 0.3);
    if (hard) { // アタックのクリック
      const cg = c.createGain(); cg.connect(out);
      const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500; f.connect(cg);
      noiseSrc(c, t, 0.02, f); env(c, cg, t, 0.001, 0.35 * vol, 0.015);
    }
  },
  snare(c, out, t, vol = 1, tight = false) {
    const g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = tight ? 2600 : 1900; f.Q.value = 0.7; f.connect(g);
    noiseSrc(c, t, 0.3, f); env(c, g, t, 0.001, 0.55 * vol, tight ? 0.12 : 0.2);
    const tg = c.createGain(); tg.connect(out);
    osc(c, 'triangle', 190, t, t + 0.15, tg); env(c, tg, t, 0.001, 0.3 * vol, 0.08);
  },
  hat(c, out, t, vol = 1, open = false) {
    const g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7200; f.connect(g);
    noiseSrc(c, t, open ? 0.4 : 0.08, f); env(c, g, t, 0.001, 0.28 * vol, open ? 0.28 : 0.045);
  },
  ride(c, out, t, vol = 1) {
    const g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 6200; f.Q.value = 0.6; f.connect(g);
    noiseSrc(c, t, 0.9, f); env(c, g, t, 0.002, 0.16 * vol, 0.7);
    const pg = c.createGain(); pg.connect(out);
    for (const r of [1, 1.47, 2.09]) osc(c, 'square', 420 * r, t, t + 0.6, pg);
    env(c, pg, t, 0.002, 0.012 * vol, 0.5);
  },
  crash(c, out, t, vol = 1) {
    const g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 4000; f.connect(g);
    noiseSrc(c, t, 2, f); env(c, g, t, 0.003, 0.35 * vol, 1.6);
  },
  brush(c, out, t, dur, vol = 1) {
    const g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 0.4; f.connect(g);
    noiseSrc(c, t, dur + 0.1, f);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05 * vol, t + dur * 0.5); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  },
  tom(c, out, t, f0, vol = 1) {
    const g = c.createGain(); g.connect(out);
    const o = osc(c, 'sine', f0 * 1.6, t, t + 0.5, g); o.frequency.exponentialRampToValueAtTime(f0, t + 0.08);
    env(c, g, t, 0.002, 0.7 * vol, 0.32);
  },
  bass(c, out, t, m, dur, vol = 1) {
    const g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.connect(g);
    osc(c, 'triangle', mtof(m), t, t + dur + 0.3, f);
    osc(c, 'sine', mtof(m - 12), t, t + dur + 0.3, f);
    env(c, g, t, 0.006, 0.5 * vol, 0.12, 0.25 * vol, t + dur);
  },
  epiano(c, out, t, notes, dur, vol = 1) {
    for (const m of notes) {
      const g = c.createGain(); g.connect(out);
      osc(c, 'sine', mtof(m), t, t + dur + 0.6, g);
      const hg = c.createGain(); hg.gain.value = 0.25; hg.connect(g);
      osc(c, 'sine', mtof(m) * 2.001, t, t + dur + 0.6, hg);
      env(c, g, t, 0.005, 0.09 * vol, 0.4, 0.04 * vol, t + dur);
    }
  },
  pluck(c, out, t, m, vol = 1, type = 'triangle', dur = 0.5) {
    const g = c.createGain(); g.connect(out);
    osc(c, type, mtof(m), t, t + dur + 0.1, g);
    env(c, g, t, 0.004, 0.12 * vol, dur);
  },
  vibe(c, out, t, m, vol = 1) {
    const g = c.createGain(); g.connect(out);
    osc(c, 'sine', mtof(m), t, t + 1.6, g);
    const h = c.createGain(); h.gain.value = 0.18; h.connect(g); osc(c, 'sine', mtof(m) * 4, t, t + 0.4, h);
    env(c, g, t, 0.003, 0.13 * vol, 1.4);
  },
  pad(c, out, t, notes, dur, vol = 1) {
    for (const m of notes) {
      const g = c.createGain(); g.connect(out);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.connect(g);
      for (const d of [-6, 6]) { const o = osc(c, 'sawtooth', mtof(m), t, t + dur + 3, f); o.detune.value = d; }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.03 * vol, t + dur * 0.4);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 2.5);
    }
  },
  bell(c, out, t, m, vol = 1) {
    const g = c.createGain(); g.connect(out);
    for (const [r, a] of [[1, 1], [2.76, 0.35], [5.4, 0.12]]) {
      const hg = c.createGain(); hg.gain.value = a; hg.connect(g);
      osc(c, 'sine', mtof(m) * r, t, t + 4, hg);
    }
    env(c, g, t, 0.004, 0.07 * vol, 3.5);
  },
  // ---- ドラムンベース用：重ねて厚みを出したキック・スネア ----
  dnbKick(c, out, t, vol = 1) {
    // 胴（ピッチが下がるサイン）＋芯（短い三角波）＋アタック（高域のノイズ）
    const g = c.createGain(); g.connect(out);
    const o = osc(c, 'sine', 160, t, t + 0.45, g); o.frequency.exponentialRampToValueAtTime(46, t + 0.07);
    env(c, g, t, 0.0015, 1.0 * vol, 0.34);
    const pg = c.createGain(); pg.connect(out);
    const p = osc(c, 'triangle', 320, t, t + 0.05, pg); p.frequency.exponentialRampToValueAtTime(110, t + 0.03);
    env(c, pg, t, 0.001, 0.32 * vol, 0.035);
    const cg = c.createGain(); cg.connect(out);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3500; f.Q.value = 0.8; f.connect(cg);
    noiseSrc(c, t, 0.02, f); env(c, cg, t, 0.0008, 0.3 * vol, 0.012);
  },
  dnbSnare(c, out, wet, t, vol = 1, ghost = false) {
    // 胴鳴り（2つの音程）＋スナッピー（帯域ノイズ）＋クラック（高域ノイズ）＋少しの残響
    const body = c.createGain(); body.connect(out);
    for (const [fq, a] of [[185, 1], [330, 0.5]]) { const hg = c.createGain(); hg.gain.value = a; hg.connect(body); const o = osc(c, 'triangle', fq * 1.3, t, t + 0.2, hg); o.frequency.exponentialRampToValueAtTime(fq, t + 0.03); }
    env(c, body, t, 0.001, (ghost ? 0.12 : 0.42) * vol, ghost ? 0.06 : 0.11);
    const sn = c.createGain(); sn.connect(out);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.6; bp.connect(sn);
    noiseSrc(c, t, 0.35, bp); env(c, sn, t, 0.001, (ghost ? 0.16 : 0.62) * vol, ghost ? 0.07 : 0.2);
    const cr = c.createGain(); cr.connect(out);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6000; hp.connect(cr);
    noiseSrc(c, t, 0.05, hp); env(c, cr, t, 0.0005, (ghost ? 0.08 : 0.3) * vol, 0.03);
    if (!ghost && wet) { const wg = c.createGain(); wg.connect(wet); const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 1800; wf.connect(wg); noiseSrc(c, t, 0.2, wf); env(c, wg, t, 0.001, 0.25 * vol, 0.12); }
  },
  // 重いリース・ベース（ずらした2本のノコギリ波＋サブ）
  reese(c, out, t, m, dur, cutoff = 420, vol = 1) {
    const g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2.5; f.connect(g);
    f.frequency.setValueAtTime(cutoff * 0.6, t); f.frequency.linearRampToValueAtTime(cutoff * 1.6, t + dur * 0.5); f.frequency.linearRampToValueAtTime(cutoff * 0.7, t + dur);
    for (const dt of [-14, 14]) { const o = osc(c, 'sawtooth', mtof(m), t, t + dur + 0.1, f); o.detune.value = dt; }
    const sg = c.createGain(); sg.gain.value = 0.9; sg.connect(g); osc(c, 'sine', mtof(m - 12), t, t + dur + 0.1, sg);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * vol, t + 0.012);
    g.gain.setValueAtTime(0.22 * vol, t + dur - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
  },
  // オルゴール（金属の歯をはじいた音：倍音が少しずれていて、すぐ減衰する）
  musicbox(c, out, t, m, vol = 1) {
    const g = c.createGain(); g.connect(out);
    const f0 = mtof(m) * (1 + (Math.random() - 0.5) * 0.002);
    for (const [r, a, d] of [[1, 1, 1.6], [3.94, 0.28, 0.5], [8.7, 0.08, 0.18], [2.0, 0.12, 0.8]]) {
      const hg = c.createGain(); hg.connect(g);
      osc(c, 'sine', f0 * r, t, t + d + 0.1, hg);
      hg.gain.setValueAtTime(0.0001, t); hg.gain.exponentialRampToValueAtTime(a, t + 0.002); hg.gain.exponentialRampToValueAtTime(0.0001, t + d);
    }
    // はじいた瞬間の小さなカチッという音
    const cg = c.createGain(); cg.connect(out);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000; hp.connect(cg);
    noiseSrc(c, t, 0.01, hp); env(c, cg, t, 0.0005, 0.02 * vol, 0.006);
    g.gain.value = 0.11 * vol;
  },
  // 長くのびる、音程がゆっくり沈んでいく音（時間がゆがむ感じ）
  sink(c, out, t, m, dur, bend = -0.7, vol = 1) {
    const g = c.createGain(); g.connect(out);
    for (const [type, dt, a] of [['sine', 0, 1], ['triangle', 7, 0.35]]) {
      const hg = c.createGain(); hg.gain.value = a; hg.connect(g);
      const o = osc(c, type, mtof(m), t, t + dur + 0.2, hg); o.detune.value = dt;
      o.frequency.setValueAtTime(mtof(m), t + dur * 0.35); o.frequency.exponentialRampToValueAtTime(mtof(m + bend), t + dur);
    }
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07 * vol, t + dur * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  },
  acid(c, out, t, m, dur, cutoff, accent, slideFrom = null) {
    const g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = accent ? 18 : 12; f.connect(g);
    const o = osc(c, 'sawtooth', mtof(slideFrom ?? m), t, t + dur + 0.05, f);
    if (slideFrom !== null) o.frequency.exponentialRampToValueAtTime(mtof(m), t + dur * 0.6);
    f.frequency.setValueAtTime(cutoff * (accent ? 5 : 3), t);
    f.frequency.exponentialRampToValueAtTime(cutoff, t + dur * 0.9);
    env(c, g, t, 0.003, (accent ? 0.26 : 0.17), dur * 0.95);
  },
};

// ============================================================
// 曲
// ============================================================
// 各曲は bpm と 1拍あたりの刻み数を持ち、step(i, t, d) で i 番目の刻みを予約する
class Track {
  constructor(player) { this.attach(player); }
  // 書き出し先（区切りごとの音声コンテキスト）を付け替える
  attach(player) { this.p = player; this.c = player.c; }
  get out() { return this.p.dry; }
  get wet() { return this.p.wet; }
}

// ---- 1. アンビエント ----
class AmbientTrack extends Track {
  constructor(p) { super(p); this.bpm = 60; this.spb = 1; this.chords = [[50, 57, 62, 64, 69], [48, 55, 60, 64, 67], [45, 52, 57, 60, 64], [47, 54, 59, 62, 66]]; }
  step(i, t, d) {
    const c = this.c;
    if (i % 8 === 0) {
      const ch = this.chords[(i / 8) % this.chords.length];
      I.pad(c, this.wet, t, ch, d * 8, 1);
      I.bass(c, this.wet, t, ch[0] - 12, d * 7, 0.35);
    }
    if (Math.random() < 0.45) {
      const ch = this.chords[Math.floor(i / 8) % this.chords.length];
      I.bell(c, this.wet, t + rnd(0, d * 0.5), pick(ch) + 24, 0.8);
    }
    if (i % 16 === 12 && Math.random() < 0.6) I.brush(c, this.wet, t, d * 3, 0.6);
  }
}

// ---- 2. スロージャズ（三連の刻み） ----
const JAZZ_SLOW = [ // Fメジャー：| Gm7 | C7 | Fmaj7 | D7 | Gm7 | C7 | Am7 D7 | Gm7 C7 |
  [[55, 58, 62, 65], 43], [[52, 58, 60, 64], 36], [[53, 57, 60, 64], 41], [[54, 57, 60, 62], 38],
  [[55, 58, 62, 65], 43], [[52, 58, 60, 64], 36], [[55, 60, 64, 67], 45], [[52, 58, 60, 64], 36],
];
class SlowJazz extends Track {
  constructor(p) { super(p); this.bpm = 72; this.spb = 3; }
  step(i, t, d) {
    const c = this.c, beat = Math.floor(i / 3), sub = i % 3, bar = Math.floor(beat / 4), b = beat % 4;
    const [chord, root] = JAZZ_SLOW[bar % JAZZ_SLOW.length];
    const [, nextRoot] = JAZZ_SLOW[(bar + 1) % JAZZ_SLOW.length];
    // ライド：チン、チンチキ、チン、チンチキ
    if (sub === 0) I.ride(c, this.out, t, 0.55);
    if (sub === 2 && (b === 1 || b === 3)) I.ride(c, this.out, t, 0.4);
    if (sub === 0 && (b === 1 || b === 3)) I.hat(c, this.out, t, 0.35);
    if (sub === 0) I.brush(c, this.out, t, d * 2.6, 0.7);
    // ウォーキングベース
    if (sub === 0) {
      const tones = [root, root + 4 + (chord[1] - chord[0] === 3 ? -1 : 0), root + 7, nextRoot + pick([-1, 1, -2])];
      I.bass(c, this.out, t, b === 3 ? tones[3] : b === 0 ? root : tones[b] + (Math.random() < 0.3 ? 12 : 0), d * 2.6, 0.9);
    }
    // エレピのコンピング
    if ((b === 0 && sub === 2 && Math.random() < 0.6) || (b === 1 && sub === 2 && Math.random() < 0.5) || (b === 3 && sub === 0 && Math.random() < 0.35)) {
      I.epiano(c, this.wet, t, chord, d * rnd(2, 5), 1);
    }
    // ときどきビブラフォンのメロディ
    if (sub !== 1 && Math.random() < 0.18 && bar % 4 !== 3) {
      const scale = [65, 67, 69, 70, 72, 74, 76, 77];
      I.vibe(c, this.wet, t, pick(chord) + 12 + (Math.random() < 0.3 ? pick([2, -1]) : 0) || pick(scale), 0.9);
    }
  }
}

// ---- 3. 速いスウィング ----
const SWING = [ // B♭：| B♭maj7 G7 | Cm7 F7 | Dm7 G7 | Cm7 F7 | E♭maj7 E°7 | B♭/F G7 | Cm7 F7 | B♭6 |
  [[50, 53, 57, 58], 46], [[53, 55, 59, 62], 43], [[51, 55, 58, 60], 48], [[51, 53, 57, 58], 41],
  [[53, 57, 60, 62], 50], [[53, 55, 59, 62], 43], [[51, 55, 58, 60], 48], [[51, 53, 57, 58], 41],
  [[50, 55, 58, 63], 51], [[49, 55, 58, 64], 52], [[50, 53, 58, 62], 53], [[53, 55, 59, 62], 43],
  [[51, 55, 58, 60], 48], [[51, 53, 57, 58], 41], [[50, 53, 55, 58], 46], [[50, 53, 55, 58], 46],
];
class FastSwing extends Track {
  constructor(p) { super(p); this.bpm = 208; this.spb = 3; this.melody = 70; }
  step(i, t, d) {
    const c = this.c, beat = Math.floor(i / 3), sub = i % 3, b = beat % 4;
    const half = Math.floor(beat / 2); // 2拍ごとにコード
    const [chord, root] = SWING[half % SWING.length];
    const [, nextRoot] = SWING[(half + 1) % SWING.length];
    if (sub === 0) I.ride(c, this.out, t, 0.6);
    if (sub === 2 && (b === 1 || b === 3)) I.ride(c, this.out, t, 0.45);
    if (sub === 0 && (b === 1 || b === 3)) I.hat(c, this.out, t, 0.45);
    if (sub === 0) I.kick(c, this.out, t, 0.18);
    // スネアのコンピング（三連の裏）
    if (sub === 2 && Math.random() < 0.22) I.snare(c, this.out, t, 0.35, true);
    if (beat % 32 === 31 && sub === 0) I.crash(c, this.out, t + d * 3, 0.6);
    // ウォーキングベース（4分音符）
    if (sub === 0) {
      const opts = beat % 2 === 0 ? [root, root + 12] : [nextRoot + pick([-1, 1]), root + 7, root + pick([3, 4])];
      I.bass(c, this.out, t, pick(opts), d * 2.4, 1);
    }
    // チャールストンのリズムでピアノ
    if ((b === 0 && sub === 0) || (b === 1 && sub === 2)) I.epiano(c, this.out, t, chord.map(m => m + 12), d * 1.4, 0.9);
    // ビバップ風の8分音符のライン（2小節ごとに休む）
    const bar = Math.floor(beat / 4);
    if (bar % 4 < 3 && sub !== 1) {
      const scale = chord.map(m => m + 12).concat(chord.map(m => m + 24));
      if (Math.random() < 0.85) {
        let target = pick(scale);
        if (Math.abs(target - this.melody) > 7) target = this.melody + Math.sign(target - this.melody) * pick([1, 2, 3, 4]);
        this.melody = Math.max(65, Math.min(86, target));
        I.pluck(c, this.wet, t + (sub === 2 ? d * 0.08 : 0), this.melody, sub === 0 ? 1 : 0.7, 'triangle', 0.22);
      }
    }
  }
}

// ---- 4. サイケデリックテクノ（16分・ドラムを激しく） ----
class PsyTechno extends Track {
  constructor(p) {
    super(p);
    this.bpm = 144; this.spb = 4;
    this.build();
    this.newPattern();
  }
  attach(p) { super.attach(p); if (this.bpm) this.build(); }
  build() {
    const c = this.c, p = this.p;
    // 歪み
    this.drive = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let k = 0; k < 1024; k++) { const x = k / 512 - 1; curve[k] = Math.tanh(x * 3.2); }
    this.drive.curve = curve;
    this.drive.connect(p.dry);
    // ディレイ（サイケなアルペジオ用）
    this.delay = c.createDelay(1); this.delay.delayTime.value = (60 / this.bpm) * 0.75;
    const fb = c.createGain(); fb.gain.value = 0.45;
    const df = c.createBiquadFilter(); df.type = 'bandpass'; df.frequency.value = 1800;
    this.delay.connect(df); df.connect(fb); fb.connect(this.delay); df.connect(p.wet);
    this.arpIn = c.createGain(); this.arpIn.connect(this.delay); this.arpIn.connect(p.dry);
  }
  newPattern() {
    const scale = [33, 34, 36, 38, 40, 41, 43, 45]; // A フリジアン
    this.bassPat = Array.from({ length: 16 }, (_, i) => ({
      on: i % 4 === 2 || Math.random() < 0.55,
      m: i % 4 === 2 ? 33 : pick(scale) + (Math.random() < 0.25 ? 12 : 0),
      acc: Math.random() < 0.3, slide: Math.random() < 0.2,
    }));
    this.arpPat = Array.from({ length: 16 }, () => pick([57, 58, 60, 64, 65, 69, 70, 72, 76]));
  }
  step(i, t, d) {
    const c = this.c, s = i % 16, bar = Math.floor(i / 16), phrase = bar % 8, D = this.drive;
    if (s === 0 && bar % 4 === 0) this.newPattern();
    const fill = phrase === 7 && s >= 8;
    const breakdown = bar % 32 >= 28;
    // キック：4つ打ち＋フィルで連打
    if (!breakdown && (s % 4 === 0 || (fill && s % 2 === 0) || (Math.random() < 0.08 && s % 4 === 3))) I.kick(c, D, t, 1, true);
    if (s === 0 && phrase === 0) I.crash(c, this.out, t, 0.9);
    // ハイハット：16分＋32分のロール＋裏のオープン
    if (!fill) {
      I.hat(c, this.out, t, s % 2 ? 0.55 : 0.85, s % 4 === 2);
      if (Math.random() < 0.35) I.hat(c, this.out, t + d / 2, 0.45);
      if (Math.random() < 0.12) { I.hat(c, this.out, t + d / 3, 0.4); I.hat(c, this.out, t + d * 2 / 3, 0.4); }
    }
    // スネア：2・4拍＋ゴースト＋小節の終わりのロール
    if (s === 4 || s === 12) I.snare(c, D, t, 1, true);
    else if (Math.random() < 0.18) I.snare(c, this.out, t, 0.3, true);
    if (bar % 2 === 1 && s >= 14) { I.snare(c, D, t, 0.6, true); I.snare(c, D, t + d / 2, 0.7, true); }
    // フィル：スネアの32分連打とタムの駆け下り
    if (fill) {
      const k = (s - 8) / 8;
      I.snare(c, D, t, 0.5 + k * 0.5, true); I.snare(c, D, t + d / 2, 0.5 + k * 0.5, true);
      if (s >= 12) I.tom(c, D, t, [220, 180, 150, 120][s - 12], 0.9);
    }
    if (Math.random() < 0.06) I.tom(c, D, t, pick([130, 170, 210]), 0.6);
    // アシッドベース：カットオフをゆっくり揺らしてうねらせる
    if (!breakdown || bar % 2 === 1) {
      const n = this.bassPat[s];
      if (n.on) {
        const lfo = 300 + 1400 * (0.5 + 0.5 * Math.sin((i / 64) * Math.PI * 2));
        const prev = this.bassPat[(s + 15) % 16];
        I.acid(c, D, t, n.m, d * (n.slide ? 1.6 : 0.9), lfo, n.acc, n.slide && prev.on ? prev.m : null);
      }
    }
    // サイケなアルペジオ（後半8小節だけ）
    if (bar % 16 >= 8) I.pluck(c, this.arpIn, t, this.arpPat[s] + (bar % 2 ? 12 : 0), 0.7, 'square', 0.12);
    // ブレイク前のノイズの上昇音
    if (bar % 8 === 7 && s === 0) {
      const g = c.createGain(); g.connect(this.wet);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3; f.connect(g);
      f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(8000, t + d * 16);
      noiseSrc(c, t, d * 16, f);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + d * 15.5); g.gain.linearRampToValueAtTime(0.0001, t + d * 16);
    }
  }
}

// ---- 5. ドラムンベース（174 BPM・16分） ----
// F マイナー：| Fm | D♭ | A♭ | E♭ |（2小節ずつ）
const DNB = [[41, [65, 68, 72]], [37, [65, 68, 73]], [44, [63, 68, 72]], [39, [63, 67, 70]]];
class DrumNBass extends Track {
  constructor(p) { super(p); this.bpm = 174; this.spb = 4; this.fill = false; }
  step(i, t, d) {
    const c = this.c, s = i % 16, bar = Math.floor(i / 16), sec = bar % 48;
    const intro = sec < 8, drop = (sec >= 8 && sec < 32) || sec >= 40, breakdown = sec >= 32 && sec < 40;
    const [root, chord] = DNB[Math.floor(bar / 2) % DNB.length];
    const swing = s % 2 ? d * 0.06 : 0; // 16分の裏を少し遅らせて、機械っぽさを減らす
    const tt = t + swing;
    // パッド（2小節ごと）
    if (s === 0 && bar % 2 === 0) I.pad(c, this.wet, t, chord.map(m => m - 12), d * 32, breakdown ? 1.4 : 0.9);
    // ハイハット：8分＋16分の裏はごく小さく。強弱をつける
    if (!breakdown) {
      const v = s % 4 === 2 ? 0.75 : s % 2 === 0 ? 0.45 : 0.18 + Math.random() * 0.1;
      I.hat(c, this.out, tt, v * (intro ? 0.7 : 1), s === 14 && bar % 4 === 3);
      if (drop && s === 6 && Math.random() < 0.3) I.hat(c, this.out, tt + d / 2, 0.2);
    }
    if (!(drop || (intro && sec >= 4))) return;
    // 2ステップ：キックは 1 と 3拍目の裏、スネアは 2・4拍目
    const alt = bar % 4 === 3;
    if (drop && (s === 0 || s === 10 || (alt && s === 7 && Math.random() < 0.6))) I.dnbKick(c, this.out, t, 1);
    if (s === 4 || s === 12) I.dnbSnare(c, this.out, this.wet, t, intro ? 0.7 : 1);
    // ゴーストノート（小さなスネア）でブレイクビーツらしく
    if (drop && ((s === 7 && !alt) || s === 9 || s === 15) && Math.random() < 0.55) I.dnbSnare(c, this.out, null, tt, 0.6, true);
    // 4小節ごとのフィル
    if (drop && bar % 8 === 7 && s >= 12) { I.dnbSnare(c, this.out, null, t + d / 2, 0.5 + (s - 12) * 0.12, true); }
    if (drop && bar % 16 === 0 && s === 0) I.crash(c, this.out, t, 0.5);
    if (drop && s % 4 === 0 && bar % 2 === 1) I.ride(c, this.out, tt, 0.25);
    // リース・ベース
    if (drop && (s === 0 || s === 10)) I.reese(c, this.out, t, root - 12 + (s === 10 && bar % 2 ? 3 : 0), d * (s === 0 ? 9.5 : 5.5), 380 + 260 * Math.sin(bar * 0.7), 1);
    // ときどき高いところに短いフレーズ
    if (drop && bar % 4 === 2 && (s === 2 || s === 5 || s === 8)) I.pluck(c, this.wet, t, chord[(s / 3) | 0] + 12, 0.55, 'triangle', 0.3);
  }
}

// ---- 6. 反芻思考（実験音楽） ----
// ゆっくりした和音に、ぶつかり合う音と重低音が混ざる。同じ音がときどき、不規則に何度も繰り返される
const RUMI = [[50, 57, 62, 65], [49, 56, 61, 64], [46, 53, 58, 62], [47, 52, 59, 63]];
class Rumination extends Track {
  constructor(p) { super(p); this.bpm = 52; this.spb = 4; this.motif = 74; }
  step(i, t, d) {
    const c = this.c, s = i % 16, bar = Math.floor(i / 16);
    const ch = RUMI[bar % RUMI.length];
    if (s === 0) {
      I.pad(c, this.wet, t, ch, d * 16, 1.1);
      // 重低音（ゆっくりふくらんでしぼむ）
      const g = c.createGain(); g.connect(this.out);
      osc(c, 'sine', mtof(ch[0] - 24), t, t + d * 16 + 0.5, g);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.42, t + d * 6); g.gain.linearRampToValueAtTime(0.0001, t + d * 16);
      // 不協和音：和音に半音・増4度でぶつかる音を少しだけ重ねる
      if (bar % 2 === 1) I.sink(c, this.wet, t + d * 4, ch[2] + 1, d * 12, -0.6, 0.9);
      if (bar % 4 === 2) I.sink(c, this.wet, t + d * 2, ch[1] + 6, d * 10, -1.1, 0.7);
    }
    // ゆっくりしたメロディ（ときどき、音程が沈んでいく）
    if ((s === 0 || s === 8 || s === 12) && Math.random() < 0.55) {
      const cand = ch.map(m => m + 12).concat([ch[0] + 24]);
      let m = cand[Math.floor(Math.random() * cand.length)];
      if (Math.abs(m - this.motif) > 5) m = this.motif + Math.sign(m - this.motif) * 2;
      this.motif = m;
      if (Math.random() < 0.3) I.sink(c, this.wet, t, m, d * 6, -0.4, 1.2);
      else I.vibe(c, this.wet, t, m, 0.8);
    }
    // 不規則に同じ音を繰り返すドラム：一度鳴ると、間隔を変えながら何度も繰り返す
    if (s === 0 || Math.random() < 0.07) {
      if (Math.random() < 0.55) {
        const n = 3 + Math.floor(Math.random() * 9), kind = Math.floor(Math.random() * 3);
        let tt = t, gap = d * (0.25 + Math.random() * 0.9);
        const accel = Math.random() < 0.5 ? 0.78 : 1.18;
        for (let k = 0; k < n; k++) {
          const v = 0.9 - k * 0.6 / n;
          if (kind === 0) I.tom(c, this.out, tt, 95, v * 0.8);
          else if (kind === 1) I.dnbSnare(c, this.out, this.wet, tt, v * 0.5, true);
          else { // 金属的なクリック
            const g = c.createGain(); g.connect(this.wet);
            for (const r of [1, 1.47, 2.31]) osc(c, 'square', 620 * r, tt, tt + 0.08, g);
            env(c, g, tt, 0.001, 0.03 * v, 0.06);
          }
          tt += gap; gap = Math.max(d * 0.06, Math.min(d * 2.5, gap * accel));
        }
      }
    }
  }
}

// ---- 7. 白いタオル（ミニマルミュージック） ----
// 単調なオルゴールの短いメロディ（8音）がずっとくり返す。その下に、ベース・やわらかいドラム・
// アンビエンス（パッドと、かすかなレコードのノイズ）が出たり入ったりする。64小節（約3分）でひとめぐり
//   前半（A）  0〜3：オルゴールとアンビエンスだけ / 4〜7：ベース / 8〜23：ドラム（16〜23 はうしろでそっと別のメロディ）
//             24〜27：ドラムが抜ける / 28〜31：もう一度ドラム
//   後半（B）  32〜39：和音が変わり、軽いドラムとうしろのメロディ / 40〜47：いちばんにぎやか
//             48〜55：ドラムが抜けて、オルゴールとうしろのメロディだけ / 56〜61：前半の和音に戻る / 62〜63：ドラムが抜けて、最初へ
//   メロディは8小節ごとに少しだけ変わる
const TOWEL_CHORDS = [ // | Fmaj7 | G6 | Em7 | Am7 |（ルート, パッド）
  [41, [57, 60, 64, 65]], [43, [55, 59, 62, 64]], [40, [55, 59, 62, 64]], [45, [55, 57, 60, 64]],
];
const TOWEL_CHORDS_B = [ // | B♭maj7 | Am7 | Gm7 | C |
  [46, [58, 62, 65, 69]], [45, [57, 60, 64, 67]], [43, [55, 58, 62, 65]], [48, [55, 60, 64, 67]],
];
const TOWEL_BOX = [ // オルゴールのメロディ（8分音符×8 = 1小節）。どの和音にも合う音だけ
  [76, 79, 84, 79, 76, 74, 72, 74],
  [76, 79, 84, 79, 81, 79, 76, 74],
  [76, 79, 84, 86, 84, 79, 76, 79],
];
const TOWEL_BOX_B = [ // 後半のオルゴール（同じリズムで、後半の和音に合う音）
  [74, 77, 81, 77, 74, 72, 69, 72],
  [74, 77, 81, 84, 81, 77, 74, 72],
];
// うしろのメロディ：1小節に2つの長い音（2分音符）。オルゴールより低く、やわらかく
const TOWEL_BACK = [[69, 67], [71, 67], [67, 64], [69, 72]];
const TOWEL_BACK_B = [[69, 65], [67, 64], [65, 62], [64, 67]];
class WhiteTowel extends Track {
  constructor(p) { super(p); this.bpm = 84; this.spb = 4; this.var = 0; } // 16分音符で刻む
  // うしろのメロディの音（ゆっくり立ち上がる、少しゆれるやわらかい音）
  back(t, m, dur, vol) {
    const c = this.c, g = c.createGain(); g.connect(this.wet);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800; f.connect(g);
    const o = osc(c, 'sine', mtof(m), t, t + dur + 1.2, f);
    const o2 = osc(c, 'triangle', mtof(m) * 1.002, t, t + dur + 1.2, f);
    const lfo = c.createOscillator(); lfo.frequency.value = 4.6; const lg = c.createGain(); lg.gain.value = 3; lfo.connect(lg); lg.connect(o.detune); lg.connect(o2.detune); lfo.start(t); lfo.stop(t + dur + 1.2);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05 * vol, t + Math.min(0.35, dur * 0.4));
    g.gain.setValueAtTime(0.05 * vol, t + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur + 1.1);
  }
  step(i, t, d) {
    const c = this.c, s = i % 16, bar = Math.floor(i / 16), sec = bar % 64;
    const partB = sec >= 32 && sec < 56; // 和音とオルゴールが変わるところ
    const [root, pad] = (partB ? TOWEL_CHORDS_B : TOWEL_CHORDS)[bar % 4];
    const human = () => (Math.random() - 0.5) * d * 0.06;
    // 各部分で鳴るもの
    const bass = sec >= 4;
    const drums = (sec >= 8 && sec < 24) || (sec >= 28 && sec < 48) || (sec >= 56 && sec < 62);
    const lightDrums = sec >= 32 && sec < 40;                                 // 後半の入り：軽いドラム
    const backOn = (sec >= 16 && sec < 24) || (sec >= 32 && sec < 62);        // うしろのメロディ
    const backVol = sec < 24 ? 0.6 : sec >= 48 && sec < 56 ? 1.15 : 0.9;
    const fill = sec === 23 || sec === 31 || sec === 39 || sec === 47 || sec === 55;
    const longBass = sec >= 48 && sec < 56;                                   // ひと休み：長いベースだけ
    // メロディの形：8小節ごとに変わる（いつも同じ形から始めて、ときどき少しだけ違う形に）
    const boxes = partB ? TOWEL_BOX_B : TOWEL_BOX;
    if (s === 0 && sec % 8 === 0) this.var = (sec === 0 || sec === 32) ? 0 : (Math.random() < 0.6 ? 0 : 1 + Math.floor(Math.random() * (boxes.length - 1)));
    const box = boxes[Math.min(this.var, boxes.length - 1)];
    // オルゴール：8分音符で、同じ8音をくり返す
    if (s % 2 === 0) {
      const m = box[s / 2];
      I.musicbox(c, this.wet, t + human(), m, s === 0 ? 1.45 : 1.2);
      // ドラムがないところでは、1オクターブ下でそっと重ねる
      if (!drums && s % 4 === 0) I.musicbox(c, this.wet, t + human(), m - 12, 0.55);
    }
    if (s === 0) {
      // アンビエンス：パッド（ゆっくりふくらむ）と、かすかなレコードのノイズ
      I.pad(c, this.wet, t, pad, d * 16, partB ? 0.65 : 0.55);
      const ng = c.createGain(); ng.connect(this.out);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.connect(ng);
      noiseSrc(c, t, d * 16 + 0.2, lp); ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.012, t + d * 2); ng.gain.setValueAtTime(0.012, t + d * 14); ng.gain.linearRampToValueAtTime(0.0001, t + d * 16 + 0.2);
      // ベース：小節の頭と3拍目のウラ（ゆったり）。ひと休みのところは長い音だけ
      if (bass) I.bass(c, this.out, t, root, d * (longBass ? 15 : 9), longBass ? 0.36 : 0.42);
    }
    if (bass && !longBass && s === 10) I.bass(c, this.out, t, root + (bar % 2 ? 7 : 12), d * 5, 0.3);
    // うしろのメロディ：目立ちすぎないよう、小さく遠くで
    if (backOn && (s === 0 || s === 8)) {
      const m = (partB ? TOWEL_BACK_B : TOWEL_BACK)[bar % 4][s / 8];
      this.back(t + human(), m, d * 7.5, backVol);
    }
    // レコードのプチッという音
    if (Math.random() < 0.025) {
      const g = c.createGain(); g.connect(this.out);
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000; hp.connect(g);
      const tc = t + Math.random() * d; noiseSrc(c, tc, 0.01, hp); env(c, g, tc, 0.0005, 0.05, 0.006);
    }
    // ドラム：やわらかく、すき間の多いビート（後半の入りは、さらに軽く）
    if (drums && lightDrums) {
      if (s === 0) I.kick(c, this.out, t, 0.36);
      if (s === 8) { // リムショット（カツッ）
        const g = c.createGain(); g.connect(this.wet);
        for (const r of [1, 1.62]) osc(c, 'triangle', 820 * r, t, t + 0.06, g);
        env(c, g, t, 0.001, 0.05, 0.05);
      }
      if (s % 4 === 2) I.hat(c, this.out, t + human(), 0.22);
    } else if (drums) {
      if (s === 0 || s === 7 || (s === 10 && bar % 2 === 1)) I.kick(c, this.out, t, s === 0 ? 0.42 : 0.3);
      if (s === 4 || s === 12) { I.snare(c, this.wet, t + human(), 0.2, true); I.snare(c, this.out, t, 0.07, true); }
      if (s % 2 === 0) I.hat(c, this.out, t + human(), s % 4 === 2 ? 0.3 : 0.16);
      else if (Math.random() < 0.35) I.hat(c, this.out, t + human(), 0.1); // 16分のかすかな刻み
      if (s === 14 && bar % 4 === 3) I.hat(c, this.out, t, 0.32, true);
      // いちばんにぎやかなところ：ウラ拍の軽いオープンハイハットと、ときどきのシンバル
      if (sec >= 40 && sec < 48) {
        if (s === 6 && bar % 2 === 0) I.hat(c, this.out, t, 0.18, true);
        if (s === 0 && sec === 40) I.crash(c, this.wet, t, 0.25);
      }
    }
    // つなぎ：次の区切りへ向けて、タムを軽く
    if (fill && s >= 12) I.tom(c, this.wet, t, [130, 110, 98, 82][s - 12], 0.45);
    // ときどき、高いオルゴールの音がひとつ
    if (s === 6 && sec % 8 === 5 && Math.random() < 0.7) I.musicbox(c, this.wet, t + d, partB ? 89 : 91, 0.45);
  }
}

// 曲ごとの音量差をならす
const TRACK_LEVEL = { ambient: 2.8, slowjazz: 1.45, swing: 0.8, psytechno: 0.85, dnb: 1.2, rumination: 1.5, towel: 2.0 };

// name：曲名、genre：ジャンル（小さく添える）
export const TRACKS = [
  { id: 'ambient', name: '澄んだ水面', genre: 'アンビエント', cls: AmbientTrack },
  { id: 'slowjazz', name: 'あなただけの時間', genre: 'スロージャズ', cls: SlowJazz },
  { id: 'swing', name: 'ひらめいた！', genre: 'スウィング', cls: FastSwing },
  { id: 'psytechno', name: '深層心理のスポンジ', genre: 'サイケデリックテクノ', cls: PsyTechno },
  { id: 'dnb', name: '駆け巡るシナプス', genre: 'ドラムンベース', cls: DrumNBass },
  { id: 'rumination', name: '反芻思考', genre: '実験音楽', cls: Rumination },
  { id: 'towel', name: '白いタオル', genre: 'ミニマルミュージック', cls: WhiteTowel },
];

// ============================================================
// 1台のグラモフォンの再生
//   音をひとつずつリアルタイムで合成すると、スマホでは処理が追いつかずにプツプツ途切れる。
//   そこで曲を数秒ずつ裏で音声データに書き出し（OfflineAudioContext）、それを順につないで流す。
//   区切りをまたぐ音の余韻は、次の区切りと重ねて鳴らすので切れ目は聞こえない。
// ============================================================
const CHUNK = { ambient: 16, rumination: 16 };   // 1回に書き出す長さ（秒）。指定がなければ 8 秒
const TAIL = { ambient: 15, psytechno: 11, rumination: 16, dnb: 10 }; // 区切りの後ろに残す余韻（秒）。指定がなければ 8 秒
const LEAD = 6;                  // これだけ先まで書き出しておく（秒）

class Player {
  constructor(c, trackId) {
    this.c = c;
    this.trackId = trackId;
    // 出力：書き出した音 → 音量 → 立体音響（家具の位置から聞こえる） → 音楽の出力
    this.panner = c.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 1.4; this.panner.rolloffFactor = 0.9; this.panner.maxDistance = 30;
    this.panner.connect(buses.music);
    // 曲ごとの音量差をならす
    this.level = TRACK_LEVEL[trackId] || 1;
    this.out = c.createGain(); this.out.gain.value = 0.0001; this.out.connect(this.panner);
    this.started = false;
    const T = TRACKS.find(x => x.id === trackId) || TRACKS[0];
    this.chunk = CHUNK[trackId] || 8;
    this.tail = TAIL[trackId] || 8;
    this.track = new T.cls(this.makeGraph(1));
    this.d = 60 / this.track.bpm / this.track.spb;
    this.step = 0;
    this.next = c.currentTime + 0.25;   // 次に予約する刻みの時刻（実際の時計で）
    this.sources = [];
    this.rendering = false;
    this.stopped = false;
    // 最初は短く書き出して、すぐ鳴り始めるようにする
    this.renderNext(Math.min(3, this.chunk));
    this.timer = setInterval(() => this.pump(), 200);
  }
  // 書き出し用の音声コンテキストと、曲の出力（dry / wet ＋残響＋蓄音機らしい帯域）を作る
  makeGraph(seconds) {
    const sr = this.c.sampleRate;
    const oc = new OfflineAudioContext(1, Math.max(1, Math.ceil(seconds * sr)), sr);
    const tone = oc.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = this.trackId === 'psytechno' ? 16000 : 9000;
    tone.connect(oc.destination);
    const dry = oc.createGain(); dry.connect(tone);
    const rev = oc.createConvolver(); rev.buffer = buses.reverb.buffer;
    const wet = oc.createGain(); wet.connect(dry); wet.connect(rev);
    const rg = oc.createGain(); rg.gain.value = 0.35; rev.connect(rg); rg.connect(tone);
    return { c: oc, dry, wet };
  }
  pump() {
    if (this.stopped || this.rendering) return;
    if (this.next < this.c.currentTime + LEAD) this.renderNext(this.chunk);
    // 鳴り終わった音声データを片付ける
    const now = this.c.currentTime;
    this.sources = this.sources.filter(s => s.end > now);
  }
  async renderNext(len) {
    this.rendering = true;
    const start0 = this.next, end = start0 + len;
    const g = this.makeGraph(len + this.tail);
    this.track.attach(g);
    while (this.next < end) {
      try { this.track.step(this.step, this.next - start0, this.d); } catch (e) { console.warn(e); }
      this.step++; this.next += this.d;
    }
    let buf;
    try { buf = await g.c.startRendering(); } catch (e) { console.warn(e); this.rendering = false; return; }
    this.rendering = false;
    if (this.stopped) return;
    const c = this.c, now = c.currentTime;
    let start = start0;
    // 最初の区切り：書き出しが遅れたら、曲の頭から鳴るように全体を後ろへずらす
    if (!this.started && start < now + 0.05) { const shift = now + 0.05 - start; start += shift; this.next += shift; }
    const src = c.createBufferSource(); src.buffer = buf; src.connect(this.out);
    // 書き出しが間に合わなかったときは、ずれないように途中から鳴らす
    if (start >= now) src.start(start);
    else if (now - start < buf.duration) src.start(now, now - start);
    else { this.pump(); return; }
    this.sources.push({ src, end: start + buf.duration });
    if (!this.started) { this.started = true; this.out.gain.setTargetAtTime(this.level, Math.max(start, now), 0.4); }
    // まだ先読みが足りなければ続けて書き出す
    this.pump();
  }
  setPosition(p) {
    const t = this.c.currentTime;
    this.panner.positionX.setTargetAtTime(p.x, t, 0.05);
    this.panner.positionY.setTargetAtTime(p.y, t, 0.05);
    this.panner.positionZ.setTargetAtTime(p.z, t, 0.05);
  }
  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    const t = this.c.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0.0001, t, 0.15);
    const srcs = this.sources;
    setTimeout(() => {
      for (const s of srcs) { try { s.src.stop(); s.src.disconnect(); } catch { /* 無視 */ } }
      try { this.panner.disconnect(); } catch { /* 無視 */ }
    }, 1500);
  }
}

// ============================================================
// 曲を音声データとして書き出す（動画づくりなど用。リアルタイムの再生と同じ作曲エンジン）
// ============================================================
export async function renderTrackOffline(trackId, seconds, sampleRate = 48000, volume = 0.5) {
  const c = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
  comp.connect(c.destination);
  const master = c.createGain(); master.gain.value = volume * (TRACK_LEVEL[trackId] || 1); master.connect(comp);
  master.gain.setValueAtTime(master.gain.value, Math.max(0, seconds - 1.5));
  master.gain.linearRampToValueAtTime(0.0001, seconds);
  const tone = c.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = trackId === 'psytechno' ? 16000 : 9000; tone.connect(master);
  const dry = c.createGain(); dry.connect(tone);
  const rev = c.createConvolver();
  const len = Math.floor(sampleRate * 3.2), ir = c.createBuffer(2, len, sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4); }
  rev.buffer = ir;
  const wet = c.createGain(); wet.connect(dry); wet.connect(rev);
  const rg = c.createGain(); rg.gain.value = 0.35; rev.connect(rg); rg.connect(tone);
  const T = TRACKS.find(x => x.id === trackId) || TRACKS[0];
  const track = new T.cls({ c, dry, wet });
  const d = 60 / track.bpm / track.spb;
  for (let i = 0, t = 0.05; t < seconds - 0.2; i++, t += d) track.step(i, t, d);
  return c.startRendering();
}

// ============================================================
// グラモフォンの管理（同時に鳴らすのは1台）
// ============================================================
export class MusicManager {
  constructor(app) {
    this.app = app;
    this.furn = null;
    this.player = null;
    this.ambient = new AmbientEngine(app);
  }
  isPlaying(furn) { return this.furn === furn && !!this.player; }

  play(furn, trackId) {
    const c = audioContext();
    if (!c) return;
    // ほかのグラモフォンは止める
    for (const f of this.app.world ? this.app.world.furniture.values() : []) if (f !== furn && f.state.track) f.state.track = null;
    this.stopPlayer();
    furn.state.track = trackId;
    furn.state.lastTrack = trackId;
    this.furn = furn;
    const start = () => {
      if (this.furn !== furn || furn.state.track !== trackId || this.player) return;
      this.player = new Player(c, trackId);
      this.update();
      this.ambient.duck(true);
    };
    if (c.state === 'running') start(); else onAudioReady(start);
    this.app.markDirty && this.app.markDirty();
  }

  stop(furn = this.furn) {
    if (furn) furn.state.track = null;
    if (furn === this.furn) { this.stopPlayer(); this.furn = null; }
  }

  stopPlayer() {
    if (this.player) { this.player.stop(); this.player = null; }
    this.ambient.duck(false);
  }

  toggle(furn) {
    if (furn.state.track) this.stop(furn);
    else this.play(furn, furn.state.lastTrack || TRACKS[0].id);
    this.app.markDirty();
  }

  // 宮殿に入ったとき：再生中だったグラモフォンを鳴らし直す
  syncFromWorld() {
    this.stopAll();
    if (!this.app.world) return;
    const f = [...this.app.world.furniture.values()].find(f => f.type === 'gramophone' && f.state.track);
    if (f) this.play(f, f.state.track);
  }

  stopAll() { this.stopPlayer(); this.furn = null; }

  // 毎フレーム：聞く位置（カメラ）と音の出る位置（ラッパ）を更新
  update() {
    if (this.furn) {
      const w = this.app.world;
      if (!w || !w.furniture.has(this.furn.id) || !this.furn.root.parent) { this.stop(); }
      else if (!this.furn.state.track) { this.stop(); }
    }
    const c = this.player ? this.player.c : this.ambient.c;
    if (!c) return;
    // 聞く位置（カメラ）を更新：音楽も環境音も、物の位置から聞こえる
    const cam = this.app.camera;
    const p = new THREE.Vector3(); cam.getWorldPosition(p);
    const f = new THREE.Vector3(); cam.getWorldDirection(f);
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    const L = c.listener, t = c.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(p.x, t, 0.03); L.positionY.setTargetAtTime(p.y, t, 0.03); L.positionZ.setTargetAtTime(p.z, t, 0.03);
      L.forwardX.setTargetAtTime(f.x, t, 0.03); L.forwardY.setTargetAtTime(f.y, t, 0.03); L.forwardZ.setTargetAtTime(f.z, t, 0.03);
      L.upX.setTargetAtTime(u.x, t, 0.03); L.upY.setTargetAtTime(u.y, t, 0.03); L.upZ.setTargetAtTime(u.z, t, 0.03);
    } else {
      L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
    if (this.player && this.furn) {
      const src = this.furn.inner.getObjectByName('horn-mouth') || this.furn.root;
      const sp = new THREE.Vector3(); src.getWorldPosition(sp);
      this.player.setPosition(sp);
    }
  }
}

// ============================================================
// 環境音：不規則な間隔で、断片的な音が鳴る
//   部屋全体：低音・重低音・風
//   置いてある家具から：木の家具のきしみ・時計の音・点いているライトの音
// ============================================================
const WOODEN = new Set(['chair', 'stool', 'sofa', 'bed', 'bookshelf', 'cabinet', 'tansu', 'nightstand', 'wardrobe', 'desk', 'table', 'lowtable', 'wallshelf', 'wallcabinet', 'pedestal', 'storagebox', 'standboard', 'notecase', 'notecaseW']);
const CLOCKS = new Set(['clock', 'clockS']);
const PAPER = new Set(['bookshelf', 'books', 'notebook', 'diary', 'techo', 'notecase', 'notecaseW', 'notecaseS']);
const PLANTS = new Set(['plant', 'succulent', 'vase']);

class AmbientEngine {
  constructor(app) {
    this.app = app;
    this.ducked = false;
    this.started = false;
    onAudioReady(c => this.start(c));
  }
  start(c) {
    if (this.started) return;
    this.started = true;
    this.c = c;
    this.out = c.createGain(); this.out.gain.value = 1; this.out.connect(buses.ambient);
    this.schedule(rnd(3000, 12000));
  }
  duck(on) {
    this.ducked = on;
    if (this.out) this.out.gain.setTargetAtTime(on ? 0.25 : 1, this.c.currentTime, 1.5);
  }
  schedule(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.tick(), ms); }

  // 次までの間隔：平均20秒ほどの不規則な間隔（指数分布）に、
  // ときどき続けざまに鳴ったり、長く静かになったりする揺らぎを加える
  nextDelay() {
    const r = Math.random();
    if (r < 0.1) return rnd(1200, 5000);          // 続けて鳴る
    if (r < 0.2) return rnd(45000, 95000);        // 長い静けさ
    const mean = 22000;
    return Math.min(75000, 4000 + -Math.log(1 - Math.random()) * mean);
  }

  tick() {
    try {
      if (settings.ambient && settings.ambientVolume > 0 && document.visibilityState === 'visible' && Math.random() < 0.92) this.fragment();
    } catch (e) { console.warn(e); }
    this.schedule(this.nextDelay());
  }

  // 今の宮殿に置いてある家具から、鳴らせる音の候補を集める
  candidates() {
    // 部屋全体：低音・重低音・風・遠くの雨・家鳴り・換気の音・遠雷
    const list = [
      { kind: 'low', w: 3 }, { kind: 'sub', w: 2 }, { kind: 'wind', w: 3 },
      { kind: 'rain', w: 1.2 }, { kind: 'knock', w: 1.5 }, { kind: 'air', w: 1.2 }, { kind: 'thunder', w: 0.5 },
    ];
    const w = this.app.inGame && this.app.world;
    if (!w) return list;
    const wood = [], clocks = [], lights = [], paper = [], plants = [], fans = [], birds = [], windows = [];
    for (const f of w.furniture.values()) {
      if (!f.root.parent) continue;
      if (WOODEN.has(f.type)) wood.push(f);
      if (CLOCKS.has(f.type)) clocks.push(f);
      if (w.hasLight(f) && f.state.light !== false) lights.push(f);
      if (PAPER.has(f.type)) paper.push(f);
      if (PLANTS.has(f.type)) plants.push(f);
      if (f.type === 'fan') fans.push(f);
      if (f.type === 'drinkingbird') birds.push(f);
      if (f.type === 'window') windows.push(f);
    }
    if (wood.length) list.push({ kind: 'creak', w: 1.5 + Math.min(wood.length, 4) * 0.5, from: wood });
    if (clocks.length) list.push({ kind: 'clock', w: 2.5, from: clocks });
    if (lights.length) list.push({ kind: 'light', w: 1.5 + Math.min(lights.length, 3) * 0.3, from: lights });
    if (paper.length) list.push({ kind: 'pages', w: 1.2, from: paper });
    if (plants.length) list.push({ kind: 'leaves', w: 1.2, from: plants });
    if (fans.length) list.push({ kind: 'fan', w: 1.5, from: fans });
    if (birds.length) list.push({ kind: 'bird', w: 2, from: birds });
    // 窓があれば、雨は窓のガラスから聞こえる
    if (windows.length) { const r = list.find(x => x.kind === 'rain'); r.from = windows; r.w = 1.8; }
    // ドアはいつもある
    if (w.door) list.push({ kind: 'door', w: 1, from: [{ door: w.door }] });
    return list;
  }

  fragment(kind = null) {
    const list = this.candidates();
    let cand = kind ? list.find(x => x.kind === kind) : null;
    if (!cand) {
      let r = Math.random() * list.reduce((a, x) => a + x.w, 0);
      cand = list.find(x => (r -= x.w) <= 0) || list[0];
    }
    const c = this.c, t = c.currentTime + 0.05;
    if (cand.from) {
      const f = pick(cand.from);
      const out = this.at(f);
      this[cand.kind](out, t, f);
      return cand.kind;
    }
    // 部屋全体の音（左右に少し振る）
    const out = c.createGain();
    const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    if (pan) { pan.pan.value = rnd(-0.6, 0.6); out.connect(pan); pan.connect(this.out); } else out.connect(this.out);
    const send = c.createGain(); send.gain.value = 0.4; out.connect(send); send.connect(buses.reverb);
    this[cand.kind](out, t);
    return cand.kind;
  }

  // 家具の位置から鳴らす出力
  at(f) {
    const c = this.c;
    const pan = c.createPanner();
    pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 1.2; pan.rolloffFactor = 1.1;
    const p = new THREE.Vector3();
    if (f.door) { f.door.getWorldPosition(p); p.y = 1.6; }
    else { f.root.getWorldPosition(p); if (f.def.mount === 'floor') p.y += 0.4; }
    if (pan.positionX) { pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z; } else pan.setPosition(p.x, p.y, p.z);
    pan.connect(this.out);
    const out = c.createGain(); out.connect(pan);
    const send = c.createGain(); send.gain.value = 0.25; out.connect(send); send.connect(buses.reverb);
    setTimeout(() => { try { pan.disconnect(); } catch { /* 無視 */ } }, 20000);
    return out;
  }

  // ---- 部屋全体 ----
  low(out, t) { // 低い響き（ゆっくりふくらんで消える）
    const c = this.c, g = c.createGain(); g.connect(out);
    const r = pick([40, 41, 43, 45, 47]), dur = rnd(6, 11);
    for (const m of [r, r + pick([7, 12])]) { const o = osc(c, 'sine', mtof(m), t, t + dur, g); o.detune.value = rnd(-5, 5); }
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(rnd(0.05, 0.08), t + dur * rnd(0.3, 0.5)); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  }
  sub(out, t) { // 重低音のうなり（遠くの地鳴りのような）
    const c = this.c, g = c.createGain(); g.connect(out);
    const dur = rnd(5, 10);
    const o = osc(c, 'sine', rnd(28, 38), t, t + dur, g);
    o.frequency.linearRampToValueAtTime(rnd(26, 40), t + dur);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 90; lp.connect(g);
    noiseSrc(c, t, dur, lp);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(rnd(0.12, 0.18), t + dur * 0.45); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  }
  wind(out, t) { // 壁の向こうの風
    const c = this.c, g = c.createGain(); g.connect(out);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = rnd(1.5, 3); f.connect(g);
    const dur = rnd(5, 12);
    f.frequency.setValueAtTime(rnd(250, 500), t);
    let tt = t;
    while (tt < t + dur) { tt += rnd(1, 2.5); f.frequency.linearRampToValueAtTime(rnd(300, 1300), Math.min(tt, t + dur)); }
    noiseSrc(c, t, dur, f);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(rnd(0.12, 0.18), t + dur * rnd(0.3, 0.6)); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  }

  rain(out, t) { // 遠くの雨：ざーっという音に、ぽつぽつと粒の音が混じる
    const c = this.c, dur = rnd(10, 16), g = c.createGain(); g.connect(out);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
    hp.connect(lp); lp.connect(g);
    noiseSrc(c, t, dur, hp);
    const peak = rnd(0.07, 0.1);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + dur * 0.35); g.gain.setValueAtTime(peak, t + dur * 0.65); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const n = Math.floor(dur * 10);
    for (let k = 0; k < n; k++) {
      const tt = t + rnd(0.5, dur - 0.5), env = Math.sin(Math.PI * (tt - t) / dur);
      const dg = c.createGain(); dg.connect(out);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = rnd(2200, 5500); bp.Q.value = 3; bp.connect(dg);
      noiseSrc(c, tt, 0.03, bp);
      dg.gain.setValueAtTime(0.0001, tt); dg.gain.exponentialRampToValueAtTime(rnd(0.08, 0.25) * env + 0.01, tt + 0.002); dg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.025);
    }
  }
  knock(out, t) { // 家鳴り：建物がコツッ、ピシッと鳴る
    const c = this.c, n = Math.random() < 0.4 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const tt = t + k * rnd(0.12, 0.5), g = c.createGain(); g.connect(out);
      const o = osc(c, 'sine', rnd(160, 320), tt, tt + 0.2, g); o.frequency.exponentialRampToValueAtTime(rnd(90, 140), tt + 0.12);
      g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(rnd(0.2, 0.35), tt + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.16);
      const cg = c.createGain(); cg.connect(out);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = rnd(900, 1800); bp.Q.value = 4; bp.connect(cg);
      noiseSrc(c, tt, 0.04, bp);
      cg.gain.setValueAtTime(0.0001, tt); cg.gain.exponentialRampToValueAtTime(0.25, tt + 0.002); cg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.035);
    }
  }
  air(out, t) { // 換気・空調のかすかな音
    const c = this.c, dur = rnd(8, 13), g = c.createGain(); g.connect(out);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(rnd(500, 800), t); lp.frequency.linearRampToValueAtTime(rnd(700, 1100), t + dur); lp.Q.value = 0.5; lp.connect(g);
    noiseSrc(c, t, dur, lp);
    const h = c.createGain(); h.gain.value = 0.25; h.connect(g); osc(c, 'sine', rnd(110, 130), t, t + dur, h);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(rnd(0.08, 0.1), t + 3); g.gain.setValueAtTime(0.09, t + dur - 3); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  }
  thunder(out, t) { // 遠雷：遠くでゴロゴロと何度か響く
    const c = this.c, dur = rnd(6, 9), g = c.createGain(); g.connect(out);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = rnd(140, 220); lp.Q.value = 0.7; lp.connect(g);
    noiseSrc(c, t, dur, lp);
    g.gain.setValueAtTime(0.0001, t);
    let tt = t;
    for (let k = 0; k < 5; k++) {
      tt += rnd(0.4, 1.4);
      if (tt > t + dur - 1) break;
      g.gain.linearRampToValueAtTime(rnd(0.25, 0.55) * (1 - k * 0.12), tt);
      g.gain.linearRampToValueAtTime(rnd(0.06, 0.15), tt + rnd(0.4, 0.9));
    }
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
  }

  // ---- 家具から ----
  door(out, t) { // ドアの蝶番がギィ…ときしむ
    const c = this.c, dur = rnd(0.9, 1.7), g = c.createGain(); g.connect(out);
    const b1 = c.createBiquadFilter(); b1.type = 'bandpass'; b1.frequency.value = rnd(700, 1100); b1.Q.value = 16; b1.connect(g);
    const b2 = c.createBiquadFilter(); b2.type = 'bandpass'; b2.frequency.value = rnd(1600, 2300); b2.Q.value = 12; b2.connect(g);
    const o = osc(c, 'sawtooth', rnd(14, 22), t, t + dur, b1); o.connect(b2);
    o.frequency.linearRampToValueAtTime(rnd(35, 55), t + dur * 0.6); o.frequency.linearRampToValueAtTime(rnd(20, 30), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(rnd(0.5, 0.7), t + dur * 0.25); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  }
  bird(out, t) { // 水飲み鳥：くちばしがコップに当たるコツンと、水のポチャ
    const c = this.c;
    const g = c.createGain(); g.connect(out);
    const f0 = rnd(2100, 2700);
    osc(c, 'sine', f0, t, t + 0.6, g);
    const h = c.createGain(); h.gain.value = 0.3; h.connect(g); osc(c, 'sine', f0 * 2.7, t, t + 0.3, h);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    const tt = t + rnd(0.12, 0.25), wg = c.createGain(); wg.connect(out);
    const o = osc(c, 'sine', rnd(500, 700), tt, tt + 0.12, wg); o.frequency.exponentialRampToValueAtTime(rnd(1300, 1800), tt + 0.07);
    wg.gain.setValueAtTime(0.0001, tt); wg.gain.exponentialRampToValueAtTime(0.22, tt + 0.01); wg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.09);
  }
  pages(out, t) { // 本やノートの紙がかさっとめくれる
    const c = this.c, n = Math.floor(rnd(2, 5));
    let tt = t;
    for (let k = 0; k < n; k++) {
      const d = rnd(0.12, 0.3), g = c.createGain(); g.connect(out);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = rnd(2500, 4500); bp.Q.value = 0.8; bp.connect(g);
      noiseSrc(c, tt, d, bp);
      g.gain.setValueAtTime(0.0001, tt); g.gain.linearRampToValueAtTime(rnd(0.2, 0.35), tt + d * 0.3); g.gain.linearRampToValueAtTime(0.0001, tt + d);
      tt += d + rnd(0.05, 0.25);
    }
  }
  leaves(out, t) { // 観葉植物の葉ずれ
    const c = this.c, dur = rnd(1.8, 3.2), g = c.createGain(); g.connect(out);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = rnd(2500, 3800); bp.Q.value = 1.2; bp.connect(g);
    noiseSrc(c, t, dur, bp);
    g.gain.setValueAtTime(0.0001, t);
    for (let tt = t; tt < t + dur; tt += rnd(0.08, 0.2)) g.gain.linearRampToValueAtTime(rnd(0.08, 0.36) * Math.sin(Math.PI * (tt - t) / dur), tt);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
  }
  fan(out, t) { // シーリングファンの羽根が空気を切る音
    const c = this.c, dur = rnd(6, 10), g = c.createGain(); g.connect(out);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 450; bp.Q.value = 0.9; bp.connect(g);
    noiseSrc(c, t, dur, bp);
    g.gain.setValueAtTime(0.0001, t);
    const rate = 0.9; // 羽根4枚 × 約0.22回転/秒
    for (let tt = t; tt < t + dur; tt += 1 / rate) {
      const e = Math.sin(Math.PI * (tt - t) / dur) * 0.42 + 0.02;
      g.gain.linearRampToValueAtTime(e, tt + 0.25 / rate); g.gain.linearRampToValueAtTime(e * 0.25, tt + 1 / rate);
    }
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
  }
  creak(out, t) { // 木がきしむ音：細かい摩擦の連続を、木の響き（共鳴）に通す
    const c = this.c, n = Math.random() < 0.35 ? 2 : 1;
    let tt = t;
    for (let k = 0; k < n; k++) {
      const dur = rnd(0.25, 0.9);
      const g = c.createGain(); g.connect(out);
      const b1 = c.createBiquadFilter(); b1.type = 'bandpass'; b1.frequency.value = rnd(350, 900); b1.Q.value = rnd(6, 14); b1.connect(g);
      const b2 = c.createBiquadFilter(); b2.type = 'bandpass'; b2.frequency.value = rnd(1300, 2600); b2.Q.value = 9; b2.connect(g);
      const o = osc(c, 'sawtooth', rnd(18, 45), tt, tt + dur, b1); o.connect(b2);
      o.frequency.linearRampToValueAtTime(rnd(25, 70), tt + dur * rnd(0.4, 1));
      g.gain.setValueAtTime(0.0001, tt); g.gain.linearRampToValueAtTime(rnd(0.5, 0.8), tt + dur * 0.3); g.gain.linearRampToValueAtTime(0.0001, tt + dur);
      tt += dur + rnd(0.15, 0.6);
    }
  }
  clock(out, t) { // 時計：しばらくのあいだ、チク・タクと聞こえる
    const c = this.c, n = Math.floor(rnd(5, 13));
    for (let k = 0; k < n; k++) {
      const tt = t + k * 1.0 + rnd(-0.005, 0.005);
      const g = c.createGain(); g.connect(out);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = k % 2 ? 2600 : 3300; f.Q.value = 12; f.connect(g);
      noiseSrc(c, tt, 0.03, f);
      const fade = Math.sin(Math.PI * (k + 0.5) / n); // 聞こえ始めと終わりは小さく
      g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(2.6 * fade + 0.2, tt + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.03);
    }
  }
  light(out, t, f) { // ライト：電球のかすかなジーという音と、ときどきのチリッという音
    const c = this.c;
    if (f.type === 'candle') { // キャンドルは芯のパチッという音
      for (let k = 0; k < Math.floor(rnd(1, 4)); k++) {
        const tt = t + rnd(0, 1.5), g = c.createGain(); g.connect(out);
        const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800; hp.connect(g);
        noiseSrc(c, tt, 0.02, hp); g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.9, tt + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.018);
      }
      return;
    }
    const dur = rnd(3, 7), g = c.createGain(); g.connect(out);
    const lp = c.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 480; lp.Q.value = 0.8; lp.connect(g);
    const base = pick([100, 120]);
    osc(c, 'sawtooth', base, t, t + dur, lp);
    const h = c.createGain(); h.gain.value = 0.5; h.connect(lp); osc(c, 'sine', base * 2, t, t + dur, h);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(rnd(0.07, 0.1), t + dur * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    if (Math.random() < 0.6) { // フィラメントのチリッ
      const tt = t + rnd(0.5, dur - 0.5), cg = c.createGain(); cg.connect(out);
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500; hp.connect(cg);
      noiseSrc(c, tt, 0.06, hp);
      cg.gain.setValueAtTime(0.0001, tt); cg.gain.exponentialRampToValueAtTime(0.35, tt + 0.002); cg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.05);
    }
  }
}
