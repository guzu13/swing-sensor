// 코스 자료와 바닥 판정. 좌표: x 오른쪽, z 앞, 단위 m.
export const HOLES = [
  {
    no: 1, par: 4, name: '솔바람 1번',
    tee: [0, 0], line: [[0, 0], [0, 200], [22, 322]],
    fwStart: 35, fwHalf: 17, ob: 46,
    green: [22, 322, 14], pin: [19, 327],
    bunkers: [[17, 206, 7], [-15, 232, 6], [35, 314, 5], [8, 330, 4.5]],
    water: [], wind: [-1.6, -1.2],
  },
  {
    no: 2, par: 3, name: '솔바람 2번',
    tee: [0, 0], line: [[0, 0], [2, 140]],
    fwStart: 118, fwHalf: 13, ob: 40,
    green: [3, 140, 13], pin: [5, 137],
    bunkers: [[-12, 150, 5], [17, 136, 4.5]],
    water: [[1, 106, 13]], wind: [0.8, 0.9],
  },
  {
    no: 3, par: 5, name: '솔바람 3번',
    tee: [0, 0], line: [[0, 0], [0, 230], [-40, 360], [-48, 440]],
    fwStart: 40, fwHalf: 18, ob: 52,
    green: [-48, 445, 15], pin: [-44, 449],
    bunkers: [[-17, 252, 7], [13, 236, 6], [-33, 431, 5], [-63, 451, 5]],
    water: [[-4, 340, 13]], wind: [1.2, -0.6],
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
