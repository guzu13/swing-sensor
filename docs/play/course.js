// 코스 자료와 바닥 판정. 좌표: z 앞, 단위 m (화면에서 +x 는 왼쪽).
import { OSM_HOLES } from './osm-holes.js?v=12301600';
import { NINE_HOLES } from './osm-nine.js?v=12301600';
const SOL = [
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
// 코스 고르기: ?course=sol|southcape, 없으면 지난번 고른 코스 (데모·녹화는 솔바람)
export const COURSES = { southcape: { name: '사우스케이프 18홀', holes: OSM_HOLES }, nine: { name: '더나인 9홀', holes: NINE_HOLES }, sol: { name: '솔바람 3홀', holes: SOL } };
const _q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const _saved = typeof localStorage !== 'undefined' ? localStorage.getItem('golfCourse') : null;
export const COURSE_ID = COURSES[_q.get('course')] ? _q.get('course') : (_q.has('demo') || _q.has('record')) ? 'sol' : COURSES[_saved] ? _saved : 'southcape';
export const HOLES = COURSES[COURSE_ID].holes;

// 중심선까지 거리(d), 중심선을 따라 간 거리(s), 오른쪽 + / 왼쪽 - (side)
export function lineInfo(h, x, z) {
  let bd2 = 1e18, bs = 0, bside = 0, acc = 0;
  const Ln = h.line;
  for (let i = 0; i < Ln.length - 1; i++) {
    const ax = Ln[i][0], az = Ln[i][1], bx = Ln[i + 1][0], bz = Ln[i + 1][1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
    let u = ((x - ax) * dx + (z - az) * dz) / L2; u = u < 0 ? 0 : u > 1 ? 1 : u;
    const ex = x - ax - dx * u, ez = z - az - dz * u, d2 = ex * ex + ez * ez;
    if (d2 < bd2) { bd2 = d2; bs = acc + u * L; bside = -Math.sign(dx * (z - az) - dz * (x - ax)); }
    acc += L;
  }
  return { d: Math.sqrt(bd2), s: bs, side: bside };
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

// ── 모양: 원 [x, z, r] 또는 다각형 { pts: [[x, z], ...] } ──
// 부호 있는 거리: 안쪽이면 음수 (원은 중심거리 - 반지름)
export function sd(shape, x, z) {
  if (Array.isArray(shape)) return Math.hypot(x - shape[0], z - shape[1]) - shape[2];
  const P = shape.pts;
  if (shape.bb && (x < shape.bb[0] - 40 || x > shape.bb[2] + 40 || z < shape.bb[1] - 40 || z > shape.bb[3] + 40)) return 40;
  let d2 = 1e18, inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[j], b = P[i], ax = a[0], az = a[1], bx = b[0], bz = b[1];
    if ((bz > z) !== (az > z) && x < (ax - bx) * (z - bz) / (az - bz) + bx) inside = !inside;
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    let u = ((x - ax) * dx + (z - az) * dz) / L2; u = u < 0 ? 0 : u > 1 ? 1 : u;
    const ex = x - ax - dx * u, ez = z - az - dz * u, e2 = ex * ex + ez * ez;
    if (e2 < d2) d2 = e2;
  }
  const d = Math.sqrt(d2);
  return inside ? -d : d;
}
// cut: 그린과 겹치는 물·벙커(아일랜드 그린 등) → 그린 둘레 cut m 안쪽은 도려낸다
const hzSd = (h, s, x, z) => { const e = sd(s, x, z); return s.cut && e < 6 ? Math.max(e, (s.cut - greenSd(h, x, z)) * 2) : e; };
const minSd = (list, x, z) => { let m = 1e9; for (const s of list) m = Math.min(m, sd(s, x, z)); return m; };
export const greenSd = (h, x, z) => sd(h.greenPoly || h.green, x, z);
export const bunkerSd = (h, x, z) => { let m = 1e9; for (const s of h.bunkers) m = Math.min(m, hzSd(h, s, x, z)); return m; };
export const waterSd = (h, x, z) => { let m = 1e9; for (const s of h.water) m = Math.min(m, hzSd(h, s, x, z)); return m; };

export function surfAt(h, x, z) {
  if (Math.abs(x - h.tee[0]) < 4 && z > h.tee[1] - 5 && z < h.tee[1] + 5) return 'tee';
  const gd = greenSd(h, x, z);
  if (gd < 0) return 'green';
  if (bunkerSd(h, x, z) < 0) return 'bunker';
  if (waterSd(h, x, z) < 0) return 'water';
  if (gd < 2.5) return 'fringe';
  const li = lineInfo(h, x, z);
  if (li.d > h.ob || z < -15) return 'ob';
  if (h.fairways) return minSd(h.fairways, x, z) < 0 ? 'fairway' : 'rough';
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

export function heightAt(h, x, z, noWater) {
  const n = vnoise(h.no * 13 + 1);
  const li = lineInfo(h, x, z);
  // 큰 굴곡 + 작은 굴곡
  const A = h.osm ? 0.45 : 1;          // 실제 코스: 굴곡을 덜 (물이 보이게)
  let y = (n(x / 70, z / 70) * 2.2 + n(x / 26 + 40, z / 26) * 0.7) * A;
  // 페어웨이 쪽은 완만하게, 바깥은 언덕
  const edge = smooth(h.fwHalf - 4, h.ob + 10, li.d);
  y = y * (0.45 + edge * 0.9) + smooth(h.ob - 10, h.ob + 30, li.d) * (3 + n(x / 18, z / 18 + 9) * 2.5);
  // 진행 방향으로 살짝 내리막 (홀 전체 기울기)
  if (!h.osm) y += -li.s * 0.006;
  // 티: 평평하게 살짝 높임
  const td = Math.max(Math.abs(x - h.tee[0]) - 4, Math.abs(z - h.tee[1]) - 5);
  if (td < 6) { const base = heightTeeBase(h); y = y + (base + 0.45 - y) * (1 - smooth(0, 6, td)); }
  // 그린: 한쪽으로 기운 평면 + 작은 굴곡, 둘레는 부드럽게 이어짐
  const [gx, gz] = h.green;
  const gd = greenSd(h, x, z);
  if (gd < 9) {
    const gb = greenBase(h);
    const [sx, sz] = h.slope || [0.012, -0.018];
    const gy = gb + (x - gx) * sx + (z - gz) * sz + n(x / 8 + 7, z / 8) * 0.05;
    y = y + (gy - y) * (1 - smooth(0, 9, gd));
  }
  // 벙커: 움푹 + 둘레 턱
  for (const b of h.bunkers) {
    const e = hzSd(h, b, x, z);
    if (e < 1.6) {
      if (!Array.isArray(b)) { if (e < 0) y -= 0.55 * Math.sqrt(1 - Math.pow(1 - Math.min(1, -e / 2.5), 2)) + 0.05; else y += 0.22 * Math.sin(Math.PI * e / 1.6); continue; }
      const r = b[2], d = e + r;
      if (d < r) y -= 0.55 * Math.sqrt(1 - (d / r) * (d / r)) + 0.05;
      else y += 0.22 * Math.sin(Math.PI * (d - r) / 1.6);
    }
  }
  // 물: 둑을 따라 내려감
  if (noWater) return y;
  for (const w of h.water) {
    const e = hzSd(h, w, x, z);
    if (e < 6) y = y + (waterBed(h, w) - y) * (1 - smooth(-1.5, 6, e));
  }
  return y;
}
// 물 바닥 높이: 원은 -0.9 고정, 다각형(실제 코스)은 둘레 땅 높이보다 0.8m 아래
export function waterBed(h, w) {
  if (Array.isArray(w)) return -0.9;
  if (w.bed == null) { let m = 1e9; for (const [x, z] of w.pts) m = Math.min(m, heightAt(h, x, z, true)); w.bed = m - 0.8; }
  return w.bed;
}
export const waterLevel = (h, w) => waterBed(h, w) + 0.45;
const _tb = {}, _gb = {};
function heightTeeBase(h) {
  if (_tb[h.name] == null) { const n = vnoise(h.no * 13 + 1); _tb[h.name] = (n(h.tee[0] / 70, h.tee[1] / 70) * 2.2 * 0.45 + n(h.tee[0] / 26 + 40, h.tee[1] / 26) * 0.7 * 0.45) * (h.osm ? 0.45 : 1); }
  return _tb[h.name];
}
function greenBase(h) {
  if (_gb[h.name] == null) {
    const n = vnoise(h.no * 13 + 1), [gx, gz] = h.green, li = lineInfo(h, gx, gz);
    _gb[h.name] = (n(gx / 70, gz / 70) * 2.2 + n(gx / 26 + 40, gz / 26) * 0.7) * 0.45 * (h.osm ? 0.45 : 1) - (h.osm ? 0 : li.s * 0.006) + 0.3;
  }
  return _gb[h.name];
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
