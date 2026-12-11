// 코스 자료와 바닥 판정. 좌표: x 오른쪽, z 앞, 단위 m.
export const HOLES = [
  {
    no: 1, par: 4, name: '솔바람 1번',
    tee: [0, 0], line: [[0, 0], [0, 200], [22, 322]],
    fwStart: 35, fwHalf: 17, ob: 46,
    green: [22, 322, 14], pin: [19, 327],
    bunkers: [[17, 206, 7], [-15, 232, 6], [35, 314, 5], [8, 330, 4.5]],
    water: [], wind: [-1.6, -1.2], slope: [0.010, -0.022],
  },
  {
    no: 2, par: 3, name: '솔바람 2번',
    tee: [0, 0], line: [[0, 0], [2, 140]],
    fwStart: 118, fwHalf: 13, ob: 40,
    green: [3, 140, 13], pin: [5, 137],
    bunkers: [[-12, 150, 5], [17, 136, 4.5]],
    water: [[1, 106, 13]], wind: [0.8, 0.9], slope: [-0.018, 0.012],
  },
  {
    no: 3, par: 5, name: '솔바람 3번',
    tee: [0, 0], line: [[0, 0], [0, 230], [-40, 360], [-48, 440]],
    fwStart: 40, fwHalf: 18, ob: 52,
    green: [-48, 445, 15], pin: [-44, 449],
    bunkers: [[-17, 252, 7], [13, 236, 6], [-33, 431, 5], [-63, 451, 5]],
    water: [[-4, 340, 13]], wind: [1.2, -0.6], slope: [0.016, 0.014],
  },
];

// 중심선까지 거리(d), 중심선을 따라 간 거리(s), 오른쪽 + / 왼쪽 - (side)
export function lineInfo(h, x, z) {
  let best = { d: 1e9, s: 0, side: 0 }, acc = 0;
  for (let i = 0; i < h.line.length - 1; i++) {
    const [ax, az] = h.line[i], [bx, bz] = h.line[i + 1];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    let u = ((x - ax) * dx + (z - az) * dz) / (L * L); u = Math.max(0, Math.min(1, u));
    const px = ax + dx * u, pz = az + dz * u, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, s: acc + u * L, side: Math.sign(dx * (z - az) - dz * (x - ax)) * -1 };
    acc += L;
  }
  return best;
}
export function lineLength(h) {
  let L = 0; for (let i = 0; i < h.line.length - 1; i++) L += Math.hypot(h.line[i + 1][0] - h.line[i][0], h.line[i + 1][1] - h.line[i][1]); return L;
}
// 중심선 위 s 지점
export function linePoint(h, s) {
  for (let i = 0; i < h.line.length - 1; i++) {
    const [ax, az] = h.line[i], [bx, bz] = h.line[i + 1], L = Math.hypot(bx - ax, bz - az);
    if (s <= L || i === h.line.length - 2) { const u = Math.max(0, Math.min(1, s / L)); return [ax + (bx - ax) * u, az + (bz - az) * u]; }
    s -= L;
  }
}
export function holeLength(h) { return Math.round(lineLength(h) + Math.hypot(h.pin[0] - h.line[h.line.length - 1][0], h.pin[1] - h.line[h.line.length - 1][1])); }

export function surfAt(h, x, z) {
  if (Math.abs(x - h.tee[0]) < 4 && z > h.tee[1] - 5 && z < h.tee[1] + 5) return 'tee';
  const gd = Math.hypot(x - h.green[0], z - h.green[1]);
  if (gd < h.green[2]) return 'green';
  for (const [bx, bz, r] of h.bunkers) if (Math.hypot(x - bx, z - bz) < r) return 'bunker';
  for (const [wx, wz, r] of h.water) if (Math.hypot(x - wx, z - wz) < r) return 'water';
  if (gd < h.green[2] + 2.5) return 'fringe';
  const li = lineInfo(h, x, z);
  if (li.d > h.ob || z < -15) return 'ob';
  if (li.d < h.fwHalf && li.s > h.fwStart) return 'fairway';
  return 'rough';
}

// 코스 범위 (지도 그리기용)
export function bounds(h) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of [...h.line, h.pin]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const m = h.ob + 25;
  return { x0: x0 - m, x1: x1 + m, z0: z0 - 25, z1: z1 + 45 };
}

// 정해진 씨앗으로 같은 난수 (나무 배치·시험 신호가 매번 같게)
export function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ───────── 지형 높낮이 ─────────
// 부드러운 잡음 (홀마다 다른 씨앗)
const _vn = {};
function vnoise(seed) {
  if (_vn[seed]) return _vn[seed];
  const r = rng(seed), N = 256, t = new Float32Array(N * N);
  for (let i = 0; i < t.length; i++) t[i] = r() * 2 - 1;
  const at = (x, y) => t[((y & 255) << 8) | (x & 255)];
  return (_vn[seed] = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  });
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function heightAt(h, x, z) {
  const n = vnoise(h.no * 13 + 1);
  const li = lineInfo(h, x, z);
  // 큰 굴곡 + 작은 굴곡
  let y = n(x / 70, z / 70) * 2.2 + n(x / 26 + 40, z / 26) * 0.7;
  // 페어웨이 쪽은 완만하게, 바깥은 언덕
  const edge = smooth(h.fwHalf - 4, h.ob + 10, li.d);
  y = y * (0.45 + edge * 0.9) + smooth(h.ob - 10, h.ob + 30, li.d) * (3 + n(x / 18, z / 18 + 9) * 2.5);
  // 진행 방향으로 살짝 내리막 (홀 전체 기울기)
  y += -li.s * 0.006;
  // 티: 평평하게 살짝 높임
  const td = Math.max(Math.abs(x - h.tee[0]) - 4, Math.abs(z - h.tee[1]) - 5);
  if (td < 6) { const base = heightTeeBase(h); y = y + (base + 0.45 - y) * (1 - smooth(0, 6, td)); }
  // 그린: 한쪽으로 기운 평면 + 작은 굴곡, 둘레는 부드럽게 이어짐
  const [gx, gz, gr] = h.green;
  const gd = Math.hypot(x - gx, z - gz);
  if (gd < gr + 9) {
    const gb = greenBase(h);
    const [sx, sz] = h.slope || [0.012, -0.018];
    const gy = gb + (x - gx) * sx + (z - gz) * sz + n(x / 8 + 7, z / 8) * 0.05;
    y = y + (gy - y) * (1 - smooth(gr, gr + 9, gd));
  }
  // 벙커: 움푹 + 둘레 턱
  for (const [bx, bz, r] of h.bunkers) {
    const d = Math.hypot(x - bx, z - bz);
    if (d < r + 1.6) {
      if (d < r) y -= 0.55 * Math.sqrt(1 - (d / r) * (d / r)) + 0.05;
      else y += 0.22 * Math.sin(Math.PI * (d - r) / 1.6);
    }
  }
  // 물: 둑을 따라 내려감
  for (const [wx, wz, r] of h.water) {
    const d = Math.hypot(x - wx, z - wz);
    if (d < r + 6) y = y + (-0.9 - y) * (1 - smooth(r - 1.5, r + 6, d));
  }
  return y;
}
const _tb = {}, _gb = {};
function heightTeeBase(h) {
  if (_tb[h.no] == null) { const n = vnoise(h.no * 13 + 1); _tb[h.no] = n(h.tee[0] / 70, h.tee[1] / 70) * 2.2 * 0.45 + n(h.tee[0] / 26 + 40, h.tee[1] / 26) * 0.7 * 0.45; }
  return _tb[h.no];
}
function greenBase(h) {
  if (_gb[h.no] == null) {
    const n = vnoise(h.no * 13 + 1), [gx, gz] = h.green, li = lineInfo(h, gx, gz);
    _gb[h.no] = (n(gx / 70, gz / 70) * 2.2 + n(gx / 26 + 40, gz / 26) * 0.7) * 0.45 - li.s * 0.006 + 0.3;
  }
  return _gb[h.no];
}
// 경사 (dh/dx, dh/dz)
export function gradAt(h, x, z) {
  const e = 0.25;
  return [(heightAt(h, x + e, z) - heightAt(h, x - e, z)) / (2 * e), (heightAt(h, x, z + e) - heightAt(h, x, z - e)) / (2 * e)];
}
// 물리 계산에 넘기는 땅 정보
export function ground(h) {
  return { h: (x, z) => heightAt(h, x, z), grad: (x, z) => gradAt(h, x, z), surf: (x, z) => surfAt(h, x, z) };
}
