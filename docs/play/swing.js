// 센서 값 → 어드레스(준비) · 스윙 감지
// 샘플: [t(ms), ax, ay, az, gx, gy, gz, ...]  g* = 회전 속도 °/s
export class SwingDetector {
  constructor() { this.putt = false; this.reset(); }
  setPutt(on) { this.putt = on; this.reset(); }
  reset() { this.ready = false; this.stillSince = null; this.swing = null; this.last = 0; }
  get th() { return this.putt ? { still: 8, start: 30, end: 10 } : { still: 25, start: 400, end: 90 }; }

  // 이벤트 배열을 돌려준다: {type:'ready'} {type:'unready'} {type:'swing', peak, axes, dur}
  push(s) {
    const ev = [], th = this.th;
    const mag = Math.hypot(s[4], s[5], s[6]);
    if (s[0] < this.last - 1000) this.reset();
    this.last = s[0];

    if (this.swing) {
      const w = this.swing;
      if (mag > w.peak) { w.peak = mag; w.axes = [s[4], s[5], s[6]]; }
      if (mag < th.end) {
        if (!w.quiet) w.quiet = s[0];
        else if (s[0] - w.quiet > 220) {
          ev.push({ type: 'swing', peak: w.peak, axes: w.axes, dur: w.quiet - w.t0 });
          this.swing = null; this.ready = false; this.stillSince = null;
        }
      } else w.quiet = 0;
      return ev;
    }
    if (mag < th.still) {
      if (this.stillSince === null) this.stillSince = s[0];
      if (!this.ready && s[0] - this.stillSince > 700) { this.ready = true; ev.push({ type: 'ready' }); }
    } else {
      this.stillSince = null;
      if (this.ready && mag > th.start) this.swing = { t0: s[0], peak: mag, axes: [s[4], s[5], s[6]], quiet: 0 };
    }
    return ev;
  }
}

// 최고점에서 세 축 비율로 출발 방향·휘어짐을 대략 추정 (3단계에서 보정 예정)
export function swingToShot(sw) {
  const a = sw.axes.map(Math.abs);
  const main = a.indexOf(Math.max(...a));
  const others = [0, 1, 2].filter((i) => i !== main);
  const m = Math.abs(sw.axes[main]) || 1;
  const clamp = (v, l) => Math.max(-l, Math.min(l, v));
  return {
    omega: sw.peak * Math.PI / 180,                         // rad/s
    dirDeg: clamp(sw.axes[others[0]] / m * 30, 15),
    curveDeg: clamp(sw.axes[others[1]] / m * 30, 12),
  };
}

// 시험 신호: 어드레스 정지 → 백스윙 → 다운스윙 모양 샘플을 만든다
export function fakeSwing(t0, peakDeg, dirRatio, curveRatio, rand, putt = false) {
  const out = [], n = () => (rand() - 0.5) * (putt ? 1 : 4);
  const still = 1100, dur = putt ? 1400 : 1300;
  for (let t = 0; t < still; t += 10) out.push([t0 + t, n() / 20, n() / 20, n() / 20, n() * 0.3, n() * 0.3, n() * 0.3, 0, 9.8, 0]);
  for (let t = 0; t < dur; t += 10) {
    const p = t / dur;
    const w = putt ? 0.09 : 0.045;
    const bump = Math.exp(-Math.pow((p - 0.55) / w, 2));
    const back = Math.exp(-Math.pow((p - 0.28) / 0.09, 2)) * (putt ? 0.25 : 0.22);
    const g = bump * peakDeg - back * peakDeg;
    out.push([t0 + still + t, bump * 30 + n() / 8, bump * -12 + n() / 8, n() / 8,
      g + n() * 0.5, bump * peakDeg * dirRatio + n() * 0.5, bump * peakDeg * curveRatio + n() * 0.5, 0, 9.8, 0]);
  }
  return out;
}
