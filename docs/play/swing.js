// 센서 값 → 준비 · 조준 · 연습 스윙 · 실제 스윙(임팩트) · 멀리건 감지
// 샘플: [t(ms), ax, ay, az, gx, gy, gz, Gx, Gy, Gz]   g* = 회전 속도 °/s, G* = 중력 포함 가속도
// 핸드폰은 샤프트를 따라 붙이고(위쪽이 그립 쪽) 화면이 위를 보게 한다.
//   채를 내리면(어드레스) Gy ≈ +9.8, 채를 가로로 들면 Gy ≈ 0, 채를 위로 들면 Gy ≈ -9.8
// 조준: 채를 앞으로 수평으로 들고, 위로 살짝 들었다 돌아오면 오른쪽 한 칸, 아래로 살짝 내렸다 돌아오면 왼쪽 한 칸
//       (계속 들고 있으면 0.35초마다 한 칸씩). aimStep dir +1 = 오른쪽
// 준비: 채를 내리고 readyMs(기본 5초) 가만히
export class SwingDetector {
  constructor() { this.putt = false; this.readyMs = 5000; this.reset(); }
  setPutt(on) { this.putt = on; this.reset(); }
  reset() {
    this.ready = false; this.stillSince = null; this.sw = null; this.last = 0;
    this.angle = 0; this.axis = -1; this.sign = 1; this.aiming = false; this.shakes = []; this.upSince = null; this.aimSince = null; this.moveSince = null; this.cnt = -1; this.armed = null; this.tap = 0; this.tapT = 0; this.tapN = 0;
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
    const swinging = this.ready && this.armed !== null && s[0] - this.armed < 3000;

    // ── 스윙 중 ──
    if (this.sw) {
      const w = this.sw;
      this.angle += this.sign * s[4 + this.axis] * dt;
      const fwd = this.sign * s[4 + this.axis] > 0;          // 다운스윙 방향
      if (mag > w.peak) w.peak = mag;
      if (fwd && mag > w.fpeak) { w.fpeak = mag; w.axes = [s[4], s[5], s[6]]; }
      if (!w.down && fwd && !this.putt && mag > 380) { w.down = true; ev.push({ type: 'down', real: w.real }); }   // 다운스윙 시작 (바람 소리)
      if (!w.hit && w.fpeak > th.start && fwd && mag < w.fpeak * 0.85 && this.angle > -60) {
        w.hit = true;
        if (w.real) ev.push({ type: 'impact', peak: w.fpeak, axes: w.axes });
      }
      if (mag < th.end) {
        if (!w.quiet) w.quiet = s[0];
        else if (s[0] - w.quiet > 300 && (w.hit || w.fpeak > th.start || s[0] - w.t0 > 2500)) {
          ev.push(w.real ? { type: 'end' } : { type: 'practice', peak: w.peak });
          this.sw = null; this.ready = false; this.stillSince = null;
        }
      } else w.quiet = 0;
      return ev;
    }

    // ── 조준: 수평으로 0.3초 넘게 들어야 시작 (백스윙 중 스치는 건 무시) ──
    if (flat && (this.aiming || mag < 80) && !swinging) {
      if (this.aimSince === null) this.aimSince = s[0];
      if (this.aiming || s[0] - this.aimSince > 300) {
        if (!this.aiming) { this.aiming = true; this.tap = 0; ev.push({ type: 'aimStart' }); }
        // 위(+10° 넘게)·아래(-9° 넘게)로 갔다가 수평(±5°)으로 돌아오면 한 칸. 오래 머물면 이어서
        const z = elev > 10 ? 1 : elev < -9 ? -1 : Math.abs(elev) < 5 ? 0 : this.tap;
        if (z !== this.tap) {
          if (z === 0 && this.tapN === 0) ev.push({ type: 'aimStep', dir: this.tap });
          this.tap = z; this.tapT = s[0]; this.tapN = 0;
        } else if (z !== 0 && s[0] - this.tapT > 700 + this.tapN * 350) { this.tapN++; ev.push({ type: 'aimStep', dir: z }); }
        ev.push({ type: 'aim', roll: -elev, dt });
        this.ready = false; this.stillSince = null; this.angle = 0; this.cnt = -1;
        return ev;
      }
    } else this.aimSince = null;
    if (this.aiming && !flat) { this.aiming = false; ev.push({ type: 'aimEnd' }); }

    // ── 멀리건: 채를 위로 들고 두 번 흔들기 ──
    if (up && !swinging) {
      // 흔들기 한 번 = 빨라졌다가(200°/s↑) 다시 느려짐(80°/s↓). 느린 백스윙이 길게 빠른 건 한 번으로만
      if (mag > 200 && !this.shakeHi) { this.shakeHi = true; this.shakes.push(s[0]); }
      if (mag < 80) this.shakeHi = false;
      this.shakes = this.shakes.filter((t) => s[0] - t < 1500);
      // 두 번 흔든 뒤에도 채가 위에 0.4초 머물러야 멀리건 (연습 스윙의 다운스윙과 구별)
      if (this.shakes.length >= 2 && !this.mullAt) this.mullAt = s[0];
      if (this.mullAt && s[0] - this.mullAt > 400 && mag < 200) { this.shakes = []; this.mullAt = null; ev.push({ type: 'mulligan' }); }
      this.ready = false; this.stillSince = null; this.cnt = -1;
      return ev;
    }

    this.mullAt = null;
    // ── 준비(어드레스 정지) → 스윙 시작 ──
    // 잠깐(0.5초 안) 흔들린 건 봐준다
    const calm = mag < th.still || (this.moveSince !== null && s[0] - this.moveSince < 500 && mag < th.start * 0.25);
    if (mag < th.still) this.moveSince = null; else if (this.moveSince === null) this.moveSince = s[0];
    if (calm && down) {
      if (this.stillSince === null) this.stillSince = s[0];
      if (mag < th.still) this.armed = null;
      if (!this.ready) {
        const left = Math.ceil((this.readyMs - (s[0] - this.stillSince)) / 1000);
        if (left <= 0) { this.ready = true; this.angle = 0; this.cnt = -1; ev.push({ type: 'ready' }); }
        else if (left !== this.cnt && s[0] - this.stillSince > 300) { this.cnt = left; ev.push({ type: 'count', n: left }); }
      }
      if (!this.ready) this.angle *= Math.exp(-dt * 4);
    } else {
      if (this.stillSince !== null && !this.ready && this.cnt > 0) ev.push({ type: 'count', n: 0 });
      this.stillSince = null; this.cnt = -1;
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
      if (mag > th.start) this.sw = { t0: s[0], real: this.ready, peak: mag, fpeak: 0, axes: [s[4], s[5], s[6]], quiet: 0, hit: false };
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
  const dirRaw = sw.axes[others[0]] / m * 30, curveRaw = sw.axes[others[1]] / m * 30;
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
// 조준: 채를 수평으로 들고 위(rollDeg<0, 오른쪽)·아래로 ms/500 번 툭툭
export function fakeAim(t0, rollDeg, ms, rand) {
  const out = []; let t = t0;
  const g = (e) => [0, -Math.sin(e * Math.PI / 180) * 9.8, Math.cos(e * Math.PI / 180) * 9.8];
  for (let k = 0; k < 400; k += 10, t += 10) { const a = (1 - k / 400) * -90; out.push(sample(t, [20, 0, 0], g(a), rand)); }
  for (let k = 0; k < 400; k += 10, t += 10) out.push(sample(t, [0, 0, 0], g(0), rand));
  const n = Math.max(1, Math.round(ms / 500)), e = -Math.sign(rollDeg) * 18;
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < 250; k += 10, t += 10) out.push(sample(t, [0, 0, 0], g(e), rand));
    for (let k = 0; k < 250; k += 10, t += 10) out.push(sample(t, [0, 0, 0], g(0), rand));
  }
  for (let k = 0; k < 400; k += 10, t += 10) { const a = (k / 400) * -90; out.push(sample(t, [-20, 0, 0], g(a), rand)); }
  return out;
}
