// 홀 바닥 미리 굽기: 바닥 그림·표면 칸·높이 격자·나무 자리·그린 경사를 한 번에 계산
// 무거운 계산이라 일꾼(bake-worker.js)에서 돌리고, 결과만 화면 쪽으로 넘긴다.
import { surfAt, bounds, lineInfo, rng, heightAt, gradAt, bunkerSd, waterSd } from './course.js?v=12302300';

export const COL = {
  tee: [104, 160, 70], fairway: [98, 158, 60], fairway2: [86, 144, 52], rough: [66, 112, 40], rough2: [60, 104, 36],
  green: [110, 172, 72], green2: [102, 164, 66], fringe: [90, 150, 58], bunker: [222, 204, 158], water: [40, 86, 120], ob: [56, 96, 36],
};
export const SURFS = ['tee', 'fairway', 'rough', 'green', 'fringe', 'bunker', 'water', 'ob'];
const CODE = Object.fromEntries(SURFS.map((s, i) => [s, i]));

export function valueNoise(seed) {
  const r = rng(seed), N = 256, t = new Float32Array(N * N);
  for (let i = 0; i < t.length; i++) t[i] = r();
  const at = (x, y) => t[((y & 255) << 8) | (x & 255)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
}

// 높이 격자 (terrainGeo 와 같은 점들)
export function heightGrid(h, x0, x1, z0, z1, step, drop = 0) {
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step);
  const hts = new Float32Array((nx + 1) * (nz + 1));
  let k = 0;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) hts[k++] = heightAt(h, x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz) - drop;
  return { x0, x1, z0, z1, nx, nz, hts };
}
// 격자에서 높이 읽기 (삼각형 대신 사각 보간: 화면용으로 충분)
export function gridAt(g, x, z) {
  const fx = Math.max(0, Math.min(g.nx - 1e-6, (x - g.x0) / (g.x1 - g.x0) * g.nx));
  const fz = Math.max(0, Math.min(g.nz - 1e-6, (z - g.z0) / (g.z1 - g.z0) * g.nz));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, w = g.nx + 1, a = g.hts;
  const p = j * w + i;
  return (a[p] * (1 - u) + a[p + 1] * u) * (1 - v) + (a[p + w] * (1 - u) + a[p + w + 1] * u) * v;
}

export function bakeHole(h, PX, step, LOW) {
  const b = bounds(h);
  const W = Math.ceil((b.x1 - b.x0) / PX), Hh = Math.ceil((b.z1 - b.z0) / PX);
  const grid = heightGrid(h, b.x0, b.x1, b.z0, b.z1, step);
  const outer = heightGrid(h, b.x0 - 700, b.x1 + 700, b.z0 - 600, b.z1 + 700, 14, 0.25);

  // 경사 음영: 높이 격자의 기울기
  const { nx, nz, hts } = grid, gw = nx + 1, dxs = (b.x1 - b.x0) / nx, dzs = (b.z1 - b.z0) / nz;
  const shade = { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, nx, nz, hts: new Float32Array(hts.length) };
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const il = Math.max(0, i - 1), ir = Math.min(nx, i + 1), jd = Math.max(0, j - 1), ju = Math.min(nz, j + 1);
    const ggx = (hts[j * gw + ir] - hts[j * gw + il]) / ((ir - il) * dxs);
    const ggz = (hts[ju * gw + i] - hts[jd * gw + i]) / ((ju - jd) * dzs);
    shade.hts[j * gw + i] = 1 + (ggx * -0.45 + ggz * -0.6) * 0.9;
  }

  // 표면 판정: 4칸마다 재고, 네 귀가 같으면 안쪽은 그대로 채움 (경계 칸만 하나하나)
  const surf = new Uint8Array(W * Hh);
  const B = 4, cw = Math.ceil((W - 1) / B) + 1, chh = Math.ceil((Hh - 1) / B) + 1;
  const px = (i) => b.x0 + (i + 0.5) * PX, pz = (j) => b.z1 - (j + 0.5) * PX;
  const corner = new Uint8Array(cw * chh);
  for (let cj = 0; cj < chh; cj++) for (let ci = 0; ci < cw; ci++) {
    const i = Math.min(ci * B, W - 1), j = Math.min(cj * B, Hh - 1);
    corner[cj * cw + ci] = CODE[surfAt(h, px(i), pz(j))];
  }
  for (let cj = 0; cj < chh - 1; cj++) for (let ci = 0; ci < cw - 1; ci++) {
    const a = corner[cj * cw + ci], same = a === corner[cj * cw + ci + 1] && a === corner[(cj + 1) * cw + ci] && a === corner[(cj + 1) * cw + ci + 1];
    const i0 = ci * B, j0 = cj * B, i1 = ci === cw - 2 ? W : i0 + B, j1 = cj === chh - 2 ? Hh : j0 + B;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) surf[j * W + i] = same ? a : CODE[surfAt(h, px(i), pz(j))];
  }

  // 바닥 그림
  const rgba = new Uint8ClampedArray(W * Hh * 4);
  const nr = rng(h.no * 99), blot = valueNoise(h.no * 7);
  for (let j = 0; j < Hh; j++) {
    const z = pz(j);
    for (let i = 0; i < W; i++) {
      const x = px(i), s = SURFS[surf[j * W + i]];
      let col;
      if (s === 'fairway') col = Math.floor(lineInfo(h, x, z).s / 12) % 2 ? COL.fairway : COL.fairway2;
      else if (s === 'green') col = Math.floor((x - h.green[0] + (z - h.green[1]) * 0.5) / 3.2) % 2 ? COL.green : COL.green2;
      else col = COL[s];
      const rough = s === 'rough' || s === 'ob';
      let k = 1 + (blot(x / 9, z / 9) - 0.5) * (rough ? 0.2 : 0.1) + (rough ? (blot(x / 2.2 + 30, z / 2.2) - 0.5) * 0.16 + (blot(x / 0.8, z / 0.8 + 60) - 0.5) * 0.16 : 0) + (nr() - 0.5) * (rough ? 0.1 : 0.05);
      let wet = 0;   // 물가: 젖은 흙 띠
      if (h.water.length && s !== 'water' && s !== 'green' && s !== 'tee') { const e = waterSd(h, x, z); if (e < 1.6) wet = 1 - Math.max(0, e + (blot(x / 1.4, z / 1.4) - 0.5)) / 1.6; }
      k *= gridAt(shade, x, z);
      if (s === 'bunker') {   // 벙커 가장자리 그늘
        const m = -bunkerSd(h, x, z);
        k *= (0.80 + 0.2 * Math.min(1, m / 1.4)) * (0.96 + 0.05 * Math.sin((x * 0.6 + z * 0.8) * 5.5 + blot(x / 3, z / 3) * 3));
      }
      if (s === 'water') { const m = -waterSd(h, x, z); k *= 0.75 + 0.25 * Math.min(1, m / 3); }
      const p = (j * W + i) * 4;
      const dry = rough ? (blot(x / 31 + 80, z / 31) - 0.5) * 0.22 : 0;   // 러프는 군데군데 누렇게
      let cr = col[0] * (1 + dry), cg = col[1], cb = col[2];
      if (wet > 0) { const w = Math.min(1, wet) * 0.8; cr += (92 - cr) * w; cg += (84 - cg) * w; cb += (56 - cb) * w; }
      rgba[p] = cr * k; rgba[p + 1] = cg * k; rgba[p + 2] = cb * k; rgba[p + 3] = 255;
    }
  }

  // 나무: OB 선 바깥 숲 띠 + 먼 숲, 러프 가장자리 덤불
  const tr = rng(h.no * 31 + 5);
  const kinds = ['pine_a', 'pine_b', 'oak_a', 'oak_b'];
  const place = { pine_a: [], pine_b: [], oak_a: [], oak_b: [], bush_a: [] };
  const want = LOW ? 260 : 620;
  let n = 0;
  for (let i = 0; i < 9000 && n < want; i++) {
    const x = b.x0 - 90 + tr() * (b.x1 - b.x0 + 180), z = b.z0 - 30 + tr() * (b.z1 - b.z0 + 120);
    const near = lineInfo(h, x, z).d - h.ob;
    if (near < 2 || z < -12) continue;
    if (near > 40 && tr() > 0.35) continue;
    if (Math.hypot(x - h.pin[0], z - h.pin[1]) < h.green[2] + 18) continue;
    if (h.water.length && waterSd(h, x, z) < 4) continue;
    const k = kinds[Math.floor(tr() * (near < 20 ? 4 : 2.6))];
    place[k].push([x, z, 0.75 + tr() * 0.6, tr() * Math.PI * 2, heightAt(h, x, z) - 0.1]); n++;
  }
  for (let i = 0; i < 4000 && place.bush_a.length < 120; i++) {
    const x = b.x0 + tr() * (b.x1 - b.x0), z = b.z0 + tr() * (b.z1 - b.z0);
    const li = lineInfo(h, x, z);
    if (li.d > h.ob - 8 && li.d < h.ob + 2 && z > 10 && !(h.water.length && waterSd(h, x, z) < 3)) place.bush_a.push([x, z, 0.7 + tr() * 0.8, tr() * 6.3, heightAt(h, x, z) - 0.1]);
  }

  if (LOW) shadeTrees();   // 그림자를 안 그리는 모드: 나무 그늘을 바닥 그림에
  function shadeTrees() {
    const S = new Float32Array(W * Hh);
    const DX = 0.575, DZ = 0.818, LEN = 1.26;   // 해 반대쪽 방향, 높이 1m 당 그늘 길이 (scene.js SUN_DIR)
    const SHP = { pine_a: [4.6, 13.4], pine_b: [3.8, 10.6], oak_a: [4.7, 8, 3.6], oak_b: [4, 6.5, 2.9], bush_a: [1.1, 0.6, 0.6] };   // [반지름, 키] 또는 [반지름, 잎 가운데 높이, 잎 반높이]
    for (const [name, list] of Object.entries(place)) {
      const [r0, h0, hh] = SHP[name];
      for (const [tx, tz, s] of list) {
        const r = r0 * s, L = h0 * s * LEN, a = hh ? Math.hypot(hh * s * LEN, r * 0.75) : 0, end = hh ? L + a : L, R = r + 1;
        const ex = tx + DX * end, ez = tz + DZ * end;
        const i0 = Math.max(0, Math.floor((Math.min(tx, ex) - R - b.x0) / PX)), i1 = Math.min(W - 1, Math.ceil((Math.max(tx, ex) + R - b.x0) / PX));
        const j0 = Math.max(0, Math.floor((b.z1 - Math.max(tz, ez) - R) / PX)), j1 = Math.min(Hh - 1, Math.ceil((b.z1 - Math.min(tz, ez) + R) / PX));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = px(i), z = pz(j), dx = x - tx, dz = z - tz, u = dx * DX + dz * DZ, v = Math.abs(dx * DZ - dz * DX);
          let e;   // 그늘 가장자리까지 거리 (안쪽 +)
          if (hh) { const q = Math.hypot((u - L) / a, v / r); e = (1 - q) * r; if (u > 0 && u < L) e = Math.max(e, 0.35 * s - v); }
          else { const w = u < 0 ? (u > -r ? r * Math.sqrt(1 - (u / r) * (u / r)) : -1) : r * (1 - u / L); e = w - v; }
          e += (blot(x / 0.9 + 11, z / 0.9) - 0.5) * (name === 'bush_a' ? 0.4 : 1.5);
          if (e <= 0) continue;
          const d = Math.min(1, e / 0.8) * (0.85 + 0.3 * (blot(x / 0.7, z / 0.7 + 33) - 0.5)), p = j * W + i;
          if (d > S[p]) S[p] = d;
        }
      }
    }
    for (let p = 0; p < S.length; p++) if (S[p]) { const d = S[p], q = p * 4; rgba[q] *= 1 - 0.56 * d; rgba[q + 1] *= 1 - 0.50 * d; rgba[q + 2] *= 1 - 0.36 * d; }
  }

  // 그린 경사 점
  const slope = [], [gx, gz, gr] = h.green;
  for (let x = gx - gr; x <= gx + gr; x += 1.2) for (let z = gz - gr; z <= gz + gr; z += 1.2) {
    if (Math.hypot(x - gx, z - gz) > gr - 0.6) continue;
    const [a, c] = gradAt(h, x, z), m = Math.hypot(a, c);
    slope.push([x, z, -a / (m || 1), -c / (m || 1), m]);
  }

  return { no: h.no, name: h.name, b, PX, W, Hh, rgba, surf, grid, outer, place, slope };
}
export const bakeTransfer = (r) => [r.rgba.buffer, r.surf.buffer, r.grid.hts.buffer, r.outer.hts.buffer];
