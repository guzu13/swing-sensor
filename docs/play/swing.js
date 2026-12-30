// 센서 값 → 준비 · 조준 · 연습 스윙 · 실제 스윙(임팩트) · 멀리건 감지
// 샘플: [t(ms), ax, ay, az, gx, gy, gz, Gx, Gy, Gz]   g* = 회전 속도 °/s, G* = 중력 포함 가속도
// 핸드폰은 샤프트를 따라 붙이고(위쪽이 그립 쪽) 화면이 위를 보게 한다.
//   채를 내리면(어드레스) Gy ≈ +9.8, 채를 가로로 들면 Gy ≈ 0, 채를 위로 들면 Gy ≈ -9.8
// 포인터: 채를 화면 쪽으로 수평으로 들면 aimStart, 들고 있는 동안 pointer { yaw: 좌우로 돈 각도(이번 샘플), elev }, 내리면 aimEnd
// 준비: 채를 내리고 readyMs(기본 5초) 가만히. 살짝 움직이면 처음으로 돌아가지 않고 모은 시간(charge)이 천천히 준다
// 거의 준비(soft): 1.5초 넘게 멈췄다가 풀스윙하면 숫자가 남았어도 친 것으로 본다 (퍼팅은 준비가 끝나야만)
const SOFT_MS = 1500, SOFT_PEAK = 430;
export class SwingDetector {
  constructor() { this.putt = false; this.readyMs = 5000; this.reset(); }
  setPutt(on) { this.putt = on; this.reset(); }
  reset() {
    this.ready = false; this.stillSince = null; this.sw = null; this.last = 0;
    this.angle = 0; this.axis = -1; this.sign = 1; this.aiming = false; this.aimSince = null; this.moveSince = null; this.cnt = -1; this.armed = null;
    this.charge = 0; this.soft = false; this.slowFlat = null; this.lifted = false;
  }
  get th() { return this.putt ? { still: 12, start: 30, end: 10 } : { still: 40, start: 330, end: 90 }; }

  push(s) {
    const ev = [], th = this.th;
    const dt = this.last ? Math.min(0.05, Math.max(0, (s[0] - this.last) / 1000)) : 0;
    if (s[0] < this.last - 1000) this.reset();
    this.last = s[0];
    const mag = Math.hypot(s[4], s[5], s[6]);
    const Gy = s[8], Gl = Math.hypot(s[7], s[8], s[9]) || 9.8;
    const elev = Math.asin(Math.max(-1, Math.min(1, -Gy / Gl))) * 180 / Math.PI;   // 채가 수평보다 위로 든 각도
    // 조준은 채를 거의 수평(-12° 위)까지 들어야 시작, 시작하면 -22° 까지 내려도 조준 (왼쪽)
    const up = elev >= 40, flat = !up && elev > (this.aiming ? -22 : -12), down = !this.aiming && elev < -15;
    // 준비된 뒤 채가 움직이기 시작하면(테이크어웨이) 3초 동안은 스윙으로만 본다 (백스윙 꼭대기에서 채가 위를 봐도 준비 유지)
    if (this.ready && this.armed === null && mag > 40) this.armed = s[0];
    // 천천히 올리거나 꼭대기에서 쉬는 사람: 채가 위로 올라갔으면 6초까지
    if (this.armed === null) this.lifted = false;
    else if (up && s[0] - this.armed < 3000) this.lifted = true;
    // 거의 준비: 천천히 수평으로 들고 있으면 스윙이 아니라 조준
    if (this.soft && !this.sw) {
      if (flat && mag < 80) { if (this.slowFlat === null) this.slowFlat = s[0]; } else this.slowFlat = null;
      if (s[0] - this.armed >= (this.lifted ? 6000 : 3000) || (this.slowFlat !== null && s[0] - this.slowFlat > 500)) { this.soft = false; this.armed = null; this.charge = 0; }
    }
    const swinging = (this.ready || this.soft) && this.armed !== null && s[0] - this.armed < (this.lifted ? 6000 : 3000);

    // ── 스윙 중 ──
    if (this.sw) {
      const w = this.sw;
      this.angle += this.sign * s[4 + this.axis] * dt;
      const fwd = this.sign * s[4 + this.axis] > 0;          // 다운스윙 방향
      if (mag > w.peak) { w.peak = mag; w.pAxes = [s[4], s[5], s[6]]; }
      if (fwd && mag > w.fpeak) { w.fpeak = mag; w.axes = [s[4], s[5], s[6]]; }
      if (!w.down && fwd && !this.putt && mag > 380) { w.down = true; ev.push({ type: 'down', real: w.real }); }   // 다운스윙 시작 (바람 소리)
      if (!w.hit && w.fpeak > (w.soft ? SOFT_PEAK : th.start) && fwd && mag < w.fpeak * 0.85 && this.angle > -60) {
        w.hit = true;
        if (w.real) ev.push({ type: 'impact', peak: w.fpeak, axes: w.axes, soft: w.soft });
      }
      // 놓침 방지: 신호가 빠지거나 손목이 돌아 각도·방향을 잘못 읽어도, 최고 속도를 찍고 절반으로 줄었으면 친 것으로 본다
      if (!w.hit && w.real && !this.putt && (w.fpeak > (w.soft ? SOFT_PEAK : 380) ? mag < w.fpeak * 0.5 : w.peak > 500 && mag < w.peak * 0.5)) {
        w.hit = true;
        ev.push({ type: 'impact', soft: w.soft, ...(w.fpeak > (w.soft ? SOFT_PEAK : 380) ? { peak: w.fpeak, axes: w.axes } : { peak: w.peak, axes: w.pAxes }) });
      }
      if (mag < th.end) {
        if (!w.quiet) w.quiet = s[0];
        else if (s[0] - w.quiet > 300 && (w.hit || w.fpeak > th.start || s[0] - w.t0 > 2500)) {
          ev.push(w.real && (w.hit || !w.soft) ? { type: 'end', peak: w.peak } : { type: 'practice', peak: w.peak });
          this.sw = null; this.ready = false; this.stillSince = null; this.soft = false; this.armed = null; this.cnt = -1;
          this.charge = this.putt ? this.charge * 0.5 : 0;      // 퍼터 자리 맞추기는 반만 깎는다
        }
      } else w.quiet = 0;
      return ev;
    }

    // ── 조준: 수평으로 0.3초 넘게 들어야 시작 (백스윙 중 스치는 건 무시) ──
    if (flat && (this.aiming || mag < 80) && !swinging) {
      if (this.aimSince === null) this.aimSince = s[0];
      if (this.aiming || s[0] - this.aimSince > 300) {
        if (!this.aiming) { this.aiming = true; ev.push({ type: 'aimStart', elev }); }
        // 세로축(중력 방향) 둘레로 돈 속도 = 좌우로 가리키는 움직임. 아주 느린 건 흘림(떨림·쏠림)
        const w = (s[4] * s[7] + s[5] * s[8] + s[6] * s[9]) / Gl;
        ev.push({ type: 'pointer', yaw: Math.abs(w) < 3 ? 0 : w * dt, elev, dt });
        this.ready = false; this.stillSince = null; this.angle = 0; this.cnt = -1; this.charge = 0;
        return ev;
      }
    } else this.aimSince = null;
    if (this.aiming && !flat) { this.aiming = false; ev.push({ type: 'aimEnd' }); }

    // ── 채를 위로 세움: 준비 풀림 (멀리건은 화면 버튼을 포인터로) ──
    if (up && !swinging) {
      this.ready = false; this.stillSince = null; this.cnt = -1; this.charge = 0;
      return ev;
    }

    // ── 준비(어드레스 정지) → 스윙 시작 ──
    // 잠깐(0.5초 안) 흔들린 건 봐준다
    const calm = mag < th.still || (this.moveSince !== null && s[0] - this.moveSince < 500 && mag < th.start * 0.25);
    if (mag < th.still) this.moveSince = null; else if (this.moveSince === null) this.moveSince = s[0];
    if (calm && down) {
      if (this.stillSince === null) this.stillSince = s[0];
      if (mag < th.still) { this.armed = null; this.soft = false; }
      if (!this.ready) {
        this.charge += dt * 1000;
        const left = Math.ceil((this.readyMs - this.charge) / 1000);
        if (left <= 0) { this.ready = true; this.angle = 0; this.cnt = -1; ev.push({ type: 'ready' }); }
        else if (left !== this.cnt && s[0] - this.stillSince > 300) { this.cnt = left; ev.push({ type: 'count', n: left }); }
      }
      if (!this.ready) this.angle *= Math.exp(-dt * 4);
    } else {
      if (!this.ready && !this.soft && !this.putt && this.stillSince !== null && this.charge >= SOFT_MS) {   // 거의 준비된 채 움직이기 시작
        this.soft = true; this.armed = s[0]; this.angle = 0; this.slowFlat = null; ev.push({ type: 'soft' });
      }
      this.stillSince = null;
      if (!this.ready && !this.soft && this.charge > 0) {
        this.charge = Math.max(0, this.charge - dt * (mag < th.start * 0.5 ? 500 : 2000));
        if (!this.charge) { if (this.cnt > 0) ev.push({ type: 'count', n: 0 }); this.cnt = -1; }
      }
      if (mag > th.start * 0.18) {
        // 처음 움직임: 가장 큰 축이 스윙 축, 처음 방향이 백스윙(-)
        if (this.axis < 0 || s[0] - (this.lastMove || 0) > 400) {
          const a = [s[4], s[5], s[6]].map(Math.abs);
          this.axis = a.indexOf(Math.max(...a));
          this.sign = s[4 + this.axis] > 0 ? -1 : 1;
          this.moving = true;
        }
        this.angle += this.sign * s[4 + this.axis] * dt;
      }
      if (mag > th.start) this.sw = { t0: s[0], real: this.ready || this.soft, soft: !this.ready && this.soft, peak: mag, fpeak: 0, axes: [s[4], s[5], s[6]], quiet: 0, hit: false };
    }
    if (mag >= th.still) this.lastMove = s[0];
    return ev;
  }
}

// 최고점 축 비율로 출발 방향(경로)·휘어짐(페이스)을 대략 추정 (실제 센서로 보정 예정)
export function swingToShot(sw) {
  const a = sw.axes.map(Math.abs);
  const main = a.indexOf(Math.max(...a));
  const others = [0, 1, 2].filter((i) => i !== main);
  const m = Math.abs(sw.axes[main]) || 1;
  const clamp = (v, l) => Math.max(-l, Math.min(l, v));
  const dirRaw = sw.axes[others[0]] / m * 15, curveRaw = sw.axes[others[1]] / m * 15;   // 실측에서 너무 튀어서 배율 30 → 15
  return {
    omega: sw.peak * Math.PI / 180,
    dirDeg: clamp(dirRaw, 15),      // + 오른쪽 출발
    curveDeg: clamp(curveRaw, 12),    // + 오른쪽으로 휨(슬라이스)
    dirRaw, curveRaw,
  };
}

// ── 시험 신호 ──
const G_DOWN = [0, 9.8, 0];
function sample(t, rates, grav = G_DOWN, rand) {
  const n = () => (rand() - 0.5);
  return [t, n() * 0.1, n() * 0.1, n() * 0.1, rates[0] + n() * 0.6, rates[1] + n() * 0.6, rates[2] + n() * 0.6, grav[0], grav[1], grav[2]];
}
// 어드레스 정지 → 백스윙 → 다운스윙(임팩트에서 최고) → 피니시
export function fakeSwing(t0, peakDeg, dirRatio, curveRatio, rand, opts = {}) {
  const putt = !!opts.putt, out = [];
  let t = t0;
  const still = opts.still ?? 1100;
  for (let k = 0; k < still; k += 10, t += 10) out.push(sample(t, [0, 0, 0], G_DOWN, rand));
  const backDur = putt ? 550 : 850, backDeg = putt ? Math.min(40, peakDeg * 0.16) : 245;
  const Ab = backDeg * Math.PI / (2 * backDur / 1000);
  for (let k = 0; k < backDur; k += 10, t += 10) out.push(sample(t, [-Ab * Math.sin(Math.PI * k / backDur), 0, 0], G_DOWN, rand));
  for (let k = 0; k < 40; k += 10, t += 10) out.push(sample(t, [0, 0, 0], G_DOWN, rand));
  const rise = Math.round(3 * backDeg / peakDeg * 1000 / 10) * 10, fall = putt ? 420 : 700;
  for (let k = 0; k < rise; k += 10, t += 10) {
    const u = k / rise, r = peakDeg * u * u;
    out.push(sample(t, [r, r * dirRatio, r * curveRatio], G_DOWN, rand));
  }
  for (let k = 0; k <= fall; k += 10, t += 10) {
    const u = k / fall, r = peakDeg * Math.pow(1 - u, 2.2);
    out.push(sample(t, [r, r * dirRatio * (1 - u), r * curveRatio * (1 - u)], G_DOWN, rand));
  }
  for (let k = 0; k < 500; k += 10, t += 10) out.push(sample(t, [0, 0, 0], G_DOWN, rand));
  return out;
}
// 연습 스윙 (멈춤 없이 바로)
export function fakePractice(t0, peakDeg, rand) {
  return fakeSwing(t0, peakDeg, 0, 0, rand, { still: 0 }).map((s, i) => s);
}
// 조준: 채를 수평으로 들고 오른쪽(rollDeg<0)·왼쪽을 ms 동안 가리킴
export function fakeAim(t0, rollDeg, ms, rand, elevDeg = 0) {
  const out = []; let t = t0;
  const g = (e) => [0, -Math.sin(e * Math.PI / 180) * 9.8, Math.cos(e * Math.PI / 180) * 9.8];
  for (let k = 0; k < 400; k += 10, t += 10) { const a = (1 - k / 400) * -90; out.push(sample(t, [20, 0, 0], g(a), rand)); }
  for (let k = 0; k < 400; k += 10, t += 10) out.push(sample(t, [0, 0, 0], g(0), rand));
  // 포인터: 좌우로 돌리고(세로축 회전) 위아래로 들어 가리킨 채 ms 동안 머물고 다시 가운데로
  const r = -Math.sign(rollDeg) * Math.min(18, Math.abs(rollDeg) || 18) / 0.3 * (rollDeg ? 1 : 0);
  for (let k = 0; k < 300; k += 10, t += 10) out.push(sample(t, [0, 0, r], g(elevDeg * k / 300), rand));
  for (let k = 0; k < ms; k += 10, t += 10) out.push(sample(t, [0, 0, 0], g(elevDeg), rand));
  for (let k = 0; k < 300; k += 10, t += 10) out.push(sample(t, [0, 0, -r], g(elevDeg * (1 - k / 300)), rand));
  for (let k = 0; k < 400; k += 10, t += 10) { const a = (k / 400) * -90; out.push(sample(t, [-20, 0, 0], g(a), rand)); }
  return out;
}
