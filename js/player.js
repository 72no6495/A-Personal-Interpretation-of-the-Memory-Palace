// プレイヤー（一人称カメラ・移動・当たり判定）
import * as THREE from './lib/three.module.min.js';
import { ROOM } from './world.js';
import { settings } from './settings.js';
import { sfx } from './audio.js';

const EYE = 1.6;
const RADIUS = 0.28;
const SPEED = 2.4;
const CROUCH_EYE = 0.95;   // しゃがんだときの目の高さ
const CROUCH_SPEED = 0.45; // しゃがんで歩く速さ（立っているときの割合）
const JUMP_V = 4.3;        // ジャンプの初速（m/s）：約 0.95m の高さまで（机くらいなら乗れる）
const GRAVITY = 9.8;
const STEP = 0.03;         // これより低い段差は、そのまま上に乗る
const BODY = 1.75;         // 体の高さ（頭より上に浮いている物にはぶつからない）

export class Player {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3(0, EYE, 2.4);
    this.vel = new THREE.Vector3();
    this.yaw = 0;    // 0 = -Z 方向
    this.pitch = 0;
    this.move = { x: 0, y: 0 }; // x: 右, y: 前
    this.stepDist = 0;
    this.bob = 0;
    this.eyeOffset = 0; // 降り立つ演出
    this.zoom = 1;
    this.zoomTarget = 1;
    this.frozen = false;
    this.crouch = false; // しゃがんでいる（当たり判定は立っているときと同じ：家具の下はくぐれない）
    this.crouchK = 0;    // 0 = 立っている、1 = しゃがみきった
    // 足の高さ（床なら 0、家具の上に乗っていればその高さ）と、上下の速さ。ジャンプ（アドオン「ジャンプ！」）で家具の上に乗れる
    this.jumpY = 0; this.vy = 0; this.onGround = true;
    this.fly = false; this.flyY = EYE; // フリーカメラ（アドオン「宮殿エディター」）：見ている方向へ自由に飛ぶ。家具はすり抜ける
    this.camera.rotation.order = 'YXZ';
    this.apply();
  }

  set(state) {
    if (!state) return;
    this.seat = null;
    this.crouch = false; this.crouchK = 0; this.jumpY = 0; this.vy = 0; this.onGround = true; this.prevFoot = 0; this.flyY = EYE;
    this.pos.set(state.x ?? 0, EYE, state.z ?? 2.4);
    this.yaw = state.yaw ?? 0;
    this.pitch = state.pitch ?? 0;
    this.apply();
  }

  state() {
    return { x: round(this.pos.x), z: round(this.pos.z), yaw: round(this.yaw), pitch: round(this.pitch) };
  }

  look(dx, dy) {
    if (this.lookLocked) return; // 定点・シアターカメラ中
    dx /= this.zoom; dy /= this.zoom;
    this.yaw -= dx;
    this.pitch -= dy * (settings.invertY ? -1 : 1);
    const lim = Math.PI / 2 - 0.01;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    this.apply();
  }

  // 面の法線の逆向きを見る
  faceDirection(dir, animate = true) {
    const yaw = Math.atan2(-dir.x, -dir.z);
    const horiz = Math.hypot(dir.x, dir.z);
    let pitch = Math.atan2(dir.y, horiz);
    const lim = Math.PI / 2 - 0.01;
    pitch = Math.max(-lim, Math.min(lim, pitch));
    if (Math.abs(dir.y) > 0.98) {
      this.turn = { yaw: this.yaw, pitch, t: 0, fromYaw: this.yaw, fromPitch: this.pitch };
    } else {
      let dy = yaw - this.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      this.turn = { yaw: this.yaw + dy, pitch, t: 0, fromYaw: this.yaw, fromPitch: this.pitch };
    }
    if (!animate) { this.yaw = this.turn.yaw; this.pitch = this.turn.pitch; this.turn = null; this.apply(); }
  }

  // 座る：座面の上で目の高さを下げ、前を向く。動こうとすると立ち上がる
  sitAt(seat) {
    this.seat = seat;
    this.crouch = false; this.crouchK = 0; this.fly = false; this.jumpY = 0; this.vy = 0; this.onGround = true; this.prevFoot = 0;
    this.pos.x = seat.x; this.pos.z = seat.z;
    this.vel.set(0, 0, 0);
    this.face(seat.yaw, -0.08);
    this.apply();
  }
  standUp(colliders) {
    const s = this.seat;
    if (!s) return;
    this.seat = null; this.jumpY = 0; this.vy = 0; this.onGround = true; this.prevFoot = 0;
    // 座っていた家具の前へ出る
    this.pos.x = s.x - Math.sin(s.yaw) * 0.55; this.pos.z = s.z - Math.cos(s.yaw) * 0.55;
    if (colliders) this.collide(colliders);
    this.apply();
  }
  face(yaw, pitch) { this.yaw = yaw; this.pitch = pitch; }
  // ジャンプ：地面にいるときだけ跳べる（しゃがみ・座り・フリーカメラ中は跳ばない）
  jump() {
    if (this.seat || this.fly || this.crouch || this.xr || !this.onGround || this.frozen) return false;
    this.vy = JUMP_V; this.onGround = false; return true;
  }
  // フリーカメラのオン・オフ（オフにすると床に降りて、家具から押し出される）
  setFly(on, colliders) {
    if (on === this.fly) return;
    this.fly = on; this.crouch = false; this.jumpY = 0; this.vy = 0; this.onGround = true; this.prevFoot = 0;
    if (on) this.flyY = this.camera.position.y;
    else if (colliders) this.collide(colliders);
    this.apply();
  }

  update(dt, colliders) {
    if (this.seat) {
      if (this.move.x || this.move.y) { this.standUp(colliders); sfx.step(); }
      else {
        if (this.spin && !this.frozen) this.yaw += this.spin * dt * 2.0;
        this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-dt * 10));
        const fov = settings.fov / this.zoom;
        if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
        this.apply();
        return;
      }
    }
    if (this.turn) {
      this.turn.t = Math.min(1, this.turn.t + dt * 3.5);
      const k = easeInOut(this.turn.t);
      this.yaw = this.turn.fromYaw + (this.turn.yaw - this.turn.fromYaw) * k;
      this.pitch = this.turn.fromPitch + (this.turn.pitch - this.turn.fromPitch) * k;
      if (this.turn.t >= 1) this.turn = null;
    }
    // キーで向きを変える・走る
    if (this.spin && !this.frozen && !this.xr) { this.yaw += this.spin * dt * 2.0; this.apply(); }
    // しゃがむ・立つ（なめらかに）。しゃがんでいるあいだはゆっくり歩き、走らない
    this.crouchK += ((this.crouch && !this.xr ? 1 : 0) - this.crouchK) * (1 - Math.exp(-dt * 9));
    if (Math.abs(this.crouchK - (this.crouch ? 1 : 0)) < 0.001) this.crouchK = this.crouch ? 1 : 0;
    const speed = SPEED * settings.moveSpeed * (this.crouch ? CROUCH_SPEED : this.run ? 1.8 : 1);
    // 上下の動き（重力）。前のフレームの足の高さを覚えておき、それより下にある家具の上に着地する
    this.prevFoot = this.jumpY;
    if (!this.onGround || this.vy > 0) {
      this.vy -= GRAVITY * dt; this.jumpY += this.vy * dt;
      const top = ROOM.H - 0.08 - EYE; // 頭が天井にぶつかる
      if (this.jumpY > top) { this.jumpY = top; this.vy = Math.min(0, this.vy); }
    }
    // フリーカメラ：見ている方向（上下も）へ進む。部屋の中だけ
    if (this.fly) {
      let mx = this.frozen ? 0 : this.move.x, my = this.frozen ? 0 : this.move.y;
      const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
      const sp = SPEED * settings.moveSpeed * (this.run ? 1.8 : 1) * dt, cp = Math.cos(this.pitch);
      this.pos.x += (-Math.sin(this.yaw) * cp * my + Math.cos(this.yaw) * mx) * sp;
      this.pos.z += (-Math.cos(this.yaw) * cp * my - Math.sin(this.yaw) * mx) * sp;
      this.flyY = Math.max(0.15, Math.min(ROOM.H - 0.1, this.flyY + Math.sin(this.pitch) * my * sp));
      this.collide([]);
      this.vel.set(0, 0, 0);
      this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-dt * 10));
      const fov = settings.fov / this.zoom;
      if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
      this.apply();
      return;
    }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let mx = this.move.x, my = this.move.y;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    if (this.frozen) { mx = 0; my = 0; }
    const tvx = (fx * my + rx * mx) * speed;
    const tvz = (fz * my + rz * mx) * speed;
    const k = 1 - Math.exp(-dt * 12);
    this.vel.x += (tvx - this.vel.x) * k;
    this.vel.z += (tvz - this.vel.z) * k;

    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.collide(colliders);
    this.land(colliders);
    const moved = Math.hypot(this.pos.x - ox, this.pos.z - oz);
    if (moved > 0.0005) {
      this.stepDist += moved;
      this.bob += moved * 6.5;
      if (this.stepDist > 0.62) { this.stepDist = 0; sfx.step(); }
    } else {
      this.bob *= 0.9;
    }
    this.eyeOffset *= Math.exp(-dt * 1.6);
    this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-dt * 10));
    const fov = settings.fov / this.zoom;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.apply();
  }

  // 足もとの高さ（床か、足の下にある家具のいちばん高い上面）に着地する。家具の端から出ると落ちる
  land(colliders) {
    const prev = this.prevFoot ?? this.jumpY;
    let ground = 0;
    for (const b of colliders) {
      if (b.max.y > prev + STEP) continue; // 足より上の物には乗らない（横からぶつかる）
      // 体の中心が家具の上（少しはみ出しても乗れる）にあるとき
      const m = RADIUS * 0.45;
      if (this.pos.x < b.min.x - m || this.pos.x > b.max.x + m || this.pos.z < b.min.z - m || this.pos.z > b.max.z + m) continue;
      ground = Math.max(ground, b.max.y);
    }
    if (this.jumpY <= ground + 0.001) {
      if (!this.onGround && this.vy < -2) sfx.step();
      this.jumpY = ground; this.vy = 0; this.onGround = true;
    } else this.onGround = false;
    this.prevFoot = this.jumpY;
  }

  collide(colliders) {
    const lim = (v, m) => Math.max(-m, Math.min(m, v));
    this.pos.x = lim(this.pos.x, ROOM.W / 2 - RADIUS);
    this.pos.z = lim(this.pos.z, ROOM.D / 2 - RADIUS);
    const foot = Math.max(this.jumpY, this.prevFoot ?? this.jumpY);
    for (const b of colliders) {
      // 足より低い家具（乗っている・飛び越えている）と、頭より上の物にはぶつからない
      if (foot >= b.max.y - STEP || b.min.y > this.jumpY + BODY) continue;
      const cx = Math.max(b.min.x, Math.min(this.pos.x, b.max.x));
      const cz = Math.max(b.min.z, Math.min(this.pos.z, b.max.z));
      const dx = this.pos.x - cx, dz = this.pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < RADIUS * RADIUS) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          this.pos.x = cx + dx / d * RADIUS;
          this.pos.z = cz + dz / d * RADIUS;
        } else {
          // 中に入り込んだ場合は一番近い辺へ押し出す
          const opts = [
            [b.min.x - RADIUS - this.pos.x, 0], [b.max.x + RADIUS - this.pos.x, 0],
            [0, b.min.z - RADIUS - this.pos.z], [0, b.max.z + RADIUS - this.pos.z],
          ].sort((a, c) => Math.hypot(...a) - Math.hypot(...c));
          this.pos.x += opts[0][0]; this.pos.z += opts[0][1];
        }
      }
    }
    this.pos.x = lim(this.pos.x, ROOM.W / 2 - RADIUS);
    this.pos.z = lim(this.pos.z, ROOM.D / 2 - RADIUS);
  }

  // 箱（当たり判定）に体がめり込んでいるか（collide と同じ考え方：真上から見て、体の円が箱にかかる）
  overlaps(b) {
    if (this.jumpY >= b.max.y - STEP) return false; // 上に乗っている
    const cx = Math.max(b.min.x, Math.min(this.pos.x, b.max.x));
    const cz = Math.max(b.min.z, Math.min(this.pos.z, b.max.z));
    return Math.hypot(this.pos.x - cx, this.pos.z - cz) < RADIUS - 0.005;
  }

  apply() {
    if (this.xr) return; // VR 中はヘッドセットがカメラを動かす
    const bobY = Math.sin(this.bob) * 0.018 * (1 - 0.5 * this.crouchK) * Math.min(1, Math.hypot(this.vel.x, this.vel.z));
    if (this.fly) { this.camera.position.set(this.pos.x, this.flyY, this.pos.z); this.camera.rotation.set(this.pitch, this.yaw, 0); return; }
    const eye = this.seat ? this.seat.eye : EYE - (EYE - CROUCH_EYE) * this.crouchK + this.jumpY;
    this.camera.position.set(this.pos.x, eye + (this.seat || !this.onGround ? 0 : bobY) + this.eyeOffset, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}

function round(v) { return Math.round(v * 1000) / 1000; }
function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
