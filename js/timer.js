// エッグタイマー：タップして時間をセットすると、時間になったら5回鳴る
//   セットしたとき：カチカチと数回鳴って、あとは静か
//   終わる数秒前：小さなカチカチが少しずつ聞こえてくる
//   時間になったら：大きく5回鳴る（タップですぐ止められる。5回で自動で止まる）
//   時刻（endsAt）で保存するので、宮殿を開き直しても続きから数える
import * as THREE from './lib/three.module.min.js';
import { audioContext, sfxBus, sfx } from './audio.js';
import { isTouchDevice } from './settings.js';

const LEAD_MS = 6000;     // 終わる何ミリ秒前からカチカチが聞こえ始めるか
const RINGS = 5;          // 鳴る回数
const RING_GAP = 0.85;    // 鳴る間隔（秒）
const LATE_MS = 15000;    // 開き直したとき、これ以上過ぎていたら鳴らさない

export const isTimer = f => !!f && f.kind === 'furniture' && f.type === 'eggtimer';

export class EggTimers {
  constructor(app) {
    this.app = app;
    this.live = new Map(); // furn.id → { lastTick, ringAt, rings }
  }

  // ---------- 音（タイマーの位置から聞こえる） ----------
  out(f) {
    const c = audioContext();
    if (!c || c.state !== 'running') return null;
    const p = c.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 1; p.rolloffFactor = 0.8;
    const v = f.root.getWorldPosition(new THREE.Vector3());
    if (p.positionX) { p.positionX.value = v.x; p.positionY.value = v.y; p.positionZ.value = v.z; } else p.setPosition(v.x, v.y, v.z);
    p.connect(sfxBus());
    setTimeout(() => { try { p.disconnect(); } catch { /* 無視 */ } }, 3000);
    return { c, p };
  }
  // ゼンマイのカチッという音
  tick(f, vol = 1, when = 0) {
    const o = this.out(f); if (!o) return;
    const { c, p } = o, t = c.currentTime + when;
    const g = c.createGain(); g.connect(p);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200 + Math.random() * 400; bp.Q.value = 3; bp.connect(g);
    const n = c.createBufferSource(); n.buffer = noiseBuffer(c); n.connect(bp); n.start(t); n.stop(t + 0.03);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * vol, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
    const tg = c.createGain(); tg.connect(p);
    const os = c.createOscillator(); os.type = 'triangle'; os.frequency.value = 1900; os.connect(tg); os.start(t); os.stop(t + 0.02);
    tg.gain.setValueAtTime(0.0001, t); tg.gain.exponentialRampToValueAtTime(0.06 * vol, t + 0.001); tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
  }
  // ベル（小さなハンマーが速く打つ「ジリリリ」）
  ring(f) {
    const o = this.out(f); if (!o) return;
    const { c, p } = o, t0 = c.currentTime;
    for (let k = 0; k < 16; k++) {
      const t = t0 + k * 0.032;
      for (const [fq, a] of [[2093, 1], [2637, 0.6], [5450, 0.25]]) {
        const g = c.createGain(); g.connect(p);
        const os = c.createOscillator(); os.type = 'sine'; os.frequency.value = fq * (1 + (k % 2) * 0.003); os.connect(g); os.start(t); os.stop(t + 0.25);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * a, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      }
    }
  }

  // ---------- セット・止める ----------
  set(f, sec) {
    sec = Math.max(1, Math.min(99 * 60 + 59, Math.round(sec)));
    f.state.timer = { endsAt: Date.now() + sec * 1000, total: sec };
    f.state.ringing = false;
    this.live.set(f.id, { lastTick: 0, rings: 0, ringAt: 0 });
    // ゼンマイを巻く音：カチカチと数回
    for (let k = 0; k < 6; k++) this.tick(f, 0.9 - k * 0.08, k * 0.11 + Math.random() * 0.02);
    this.app.markDirty();
    this.app.ui.toast(`${fmt(sec)} 後に鳴ります`, 1800);
  }
  stop(f, quiet = false) {
    delete f.state.timer;
    f.state.ringing = false;
    this.live.delete(f.id);
    this.app.markDirty();
    if (!quiet) { sfx.click(); this.app.ui.toast('タイマーを止めました', 1300); }
  }
  remaining(f) { return f.state.timer ? f.state.timer.endsAt - Date.now() : 0; }

  // 手ツールでタップしたとき：鳴っていれば止める。止まっていれば時間を決める画面
  handleTap(f) {
    if (!isTimer(f)) return false;
    if (f.state.ringing) { this.stop(f); return true; }
    this.openDialog(f);
    return true;
  }

  // ---------- 毎フレーム ----------
  update() {
    const w = this.app.world;
    if (!w) return;
    const now = Date.now();
    for (const f of w.furniture.values()) {
      if (!isTimer(f) || !f.state.timer) continue;
      let L = this.live.get(f.id);
      if (!L) {
        // 宮殿を開いたときにすでに時間を大きく過ぎていたら、鳴らさずに終える
        if (now - f.state.timer.endsAt > LATE_MS) { this.stop(f, true); continue; }
        L = { lastTick: 0, rings: 0, ringAt: 0 }; this.live.set(f.id, L);
      }
      const rem = f.state.timer.endsAt - now;
      if (rem > 0) {
        // 終わる少し前から、カチカチが少しずつ聞こえてくる（だんだん大きく、少し速く）
        if (rem < LEAD_MS) {
          const k = 1 - rem / LEAD_MS, gap = 520 - 220 * k;
          if (now - L.lastTick > gap) { L.lastTick = now; this.tick(f, 0.12 + 0.75 * k * k); }
        }
      } else {
        // 時間になった：大きく5回鳴る
        if (!f.state.ringing) { f.state.ringing = true; L.rings = 0; L.ringAt = 0; this.app.ui.toast(`${f.def.name}が鳴っています${isTouchDevice ? '（タップで止める）' : '（クリックで止める）'}`, 2600); }
        const t = performance.now() / 1000;
        if (t - L.ringAt >= RING_GAP) {
          if (L.rings >= RINGS) { this.stop(f, true); continue; }
          L.ringAt = t; L.rings++;
          this.ring(f);
        }
      }
    }
  }

  // ---------- 時間を決める画面 ----------
  openDialog(f) {
    if (this.app.xr.active) { this.app.xr.openTimer(f); return; }
    sfx.open();
    this.app.ui.openModal((box, close) => {
      const last = f.state.lastSec || 180;
      box.innerHTML = `<div class="note-head"><h3>エッグタイマー</h3><button class="icon-btn note-x" aria-label="閉じる">✕</button></div>
        <div class="timer-run hidden"><div class="timer-left"></div><div class="row"><button class="btn danger" data-a="cancel">止める</button><button class="btn" data-a="again">セットし直す</button></div></div>
        <div class="timer-set">
          <p>何分何秒後に鳴らすかを決めてください。</p>
          <div class="timer-inputs">
            <label><button class="btn small" data-d="-60">−</button><input type="number" class="t-min" min="0" max="99" inputmode="numeric"><span>分</span><button class="btn small" data-d="60">＋</button></label>
            <label><button class="btn small" data-d="-10">−</button><input type="number" class="t-sec" min="0" max="59" step="1" inputmode="numeric"><span>秒</span><button class="btn small" data-d="10">＋</button></label>
          </div>
          <div class="timer-presets"></div>
          <div class="row"><button class="btn" data-a="close">やめる</button><button class="btn primary" data-a="set">セット</button></div>
        </div>`;
      const mi = box.querySelector('.t-min'), si = box.querySelector('.t-sec');
      const put = sec => { sec = Math.max(0, Math.min(99 * 60 + 59, sec)); mi.value = Math.floor(sec / 60); si.value = sec % 60; };
      const get = () => (parseInt(mi.value, 10) || 0) * 60 + (parseInt(si.value, 10) || 0);
      put(last);
      box.querySelectorAll('[data-d]').forEach(b => { b.onclick = () => { sfx.click(); put(get() + parseInt(b.dataset.d, 10)); }; });
      const pre = box.querySelector('.timer-presets');
      for (const sec of [30, 60, 180, 300, 600, 900]) {
        const b = document.createElement('button'); b.className = 'chip'; b.textContent = sec < 60 ? `${sec}秒` : `${sec / 60}分`;
        b.onclick = () => { sfx.click(); put(sec); };
        pre.appendChild(b);
      }
      const run = box.querySelector('.timer-run'), setv = box.querySelector('.timer-set'), left = box.querySelector('.timer-left');
      const view = () => {
        const on = !!f.state.timer;
        run.classList.toggle('hidden', !on); setv.classList.toggle('hidden', on);
        if (on) left.textContent = `のこり ${fmt(Math.max(0, Math.ceil(this.remaining(f) / 1000)))}`;
      };
      const iv = setInterval(() => { if (!box.isConnected) { clearInterval(iv); return; } view(); }, 250);
      box.querySelector('[data-a=set]').onclick = () => {
        const sec = get();
        if (sec <= 0) { sfx.error(); this.app.ui.toast('1秒以上にしてください'); return; }
        f.state.lastSec = sec;
        this.set(f, sec); close();
      };
      box.querySelector('[data-a=cancel]').onclick = () => { this.stop(f); view(); };
      box.querySelector('[data-a=again]').onclick = () => { sfx.click(); run.classList.add('hidden'); setv.classList.remove('hidden'); put(f.state.timer ? Math.ceil(this.remaining(f) / 1000) : last); };
      box.querySelector('[data-a=close]').onclick = () => { sfx.click(); close(); };
      box.querySelector('.note-x').onclick = () => { sfx.click(); close(); };
      view();
    }, { className: 'timer-modal' });
  }
}

export function fmt(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? (s ? `${m}分${s}秒` : `${m}分`) : `${s}秒`;
}

let noiseBuf = null;
function noiseBuffer(c) {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 0.1), c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}
