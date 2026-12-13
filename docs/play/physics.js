// 공 비행 · 구름 계산. 좌표: x 오른쪽, y 위, z 앞(목표 쪽), 단위 m.
export const CLUBS = [
  // R: 회전 중심 ~ 헤드 거리(m). 센서 회전 속도 × R = 헤드 속도
  { id: 'DR', name: '드라이버',  R: 1.75, smash: 1.48, launch: 13, spin: 2500, carry: 185 },
  { id: '3W', name: '3번 우드',  R: 1.70, smash: 1.42, launch: 12, spin: 3600, carry: 168 },
  { id: '5I', name: '5번 아이언', R: 1.60, smash: 1.36, launch: 15, spin: 5000, carry: 148 },
  { id: '7I', name: '7번 아이언', R: 1.55, smash: 1.33, launch: 18, spin: 6500, carry: 132 },
  { id: '9I', name: '9번 아이언', R: 1.50, smash: 1.28, launch: 23, spin: 8000, carry: 116 },
  { id: 'PW', name: '피칭 웨지', R: 1.48, smash: 1.24, launch: 27, spin: 9000, carry: 104 },
  { id: 'SW', name: '샌드 웨지', R: 1.45, smash: 1.05, launch: 34, spin: 10000, carry: 74 },
  { id: 'PT', name: '퍼터',     R: 0.95, smash: 1.0, launch: 0, spin: 0, carry: 0 },
];
export const clubById = (id) => CLUBS.find((c) => c.id === id);

// 남은 거리에 맞는 클럽 자동 선택 (스크린골프처럼)
// carryOf: 채별 거리 (내가 실제로 친 거리를 넘기면 그걸로 고른다)
export function autoClub(remain, lie, isTee, carryOf = (c) => c.carry) {
  if (lie === 'green') return 'PT';
  const list = CLUBS.filter((c) => c.id !== 'PT' && (isTee || c.id !== 'DR'));
  for (let i = list.length - 1; i >= 0; i--) if (carryOf(list[i]) >= remain * 0.92) return list[i].id;
  return list[0].id;
}

const RHO = 1.2, AREA = 0.001432, MASS = 0.0459, RADIUS = 0.02135, G = 9.81;

// 샷 출발 조건
// headSpeed m/s, dirDeg: 출발 방향(+오른쪽), curveDeg: 휘어짐(+슬라이스), aimDeg: 겨냥 방향
export function launch(club, headSpeed, dirDeg, curveDeg, aimRad, lieFactor = 1) {
  const c = clubById(club);
  const ball = headSpeed * c.smash * lieFactor;
  const la = c.launch * Math.PI / 180;
  const yaw = aimRad + dirDeg * Math.PI / 180;
  return {
    v: [Math.sin(yaw) * Math.cos(la) * ball, Math.sin(la) * ball, Math.cos(yaw) * Math.cos(la) * ball],
    spin: c.spin * (0.85 + 0.15 * headSpeed / 40),          // rpm
    tilt: curveDeg * Math.PI / 180 * 2.2,                    // 회전축 기울기
    ballSpeed: ball, launchDeg: c.launch,
  };
}

// 한 걸음 (공중). wind: [x, z] m/s
export function stepAir(st, dt, wind) {
  const [vx, vy, vz] = st.v;
  const rx = vx - wind[0], ry = vy, rz = vz - wind[1];
  const sp = Math.hypot(rx, ry, rz) || 1e-6;
  const omega = st.spin * 2 * Math.PI / 60;
  const S = omega * RADIUS / sp;                       // 회전 비
  const cd = 0.22 + 0.30 * S;
  const cl = Math.min(0.30, 0.10 + 0.7 * S);
  const k = 0.5 * RHO * AREA * sp / MASS;
  // 양력 방향: 진행방향 수직(위) 을 회전축 기울기만큼 옆으로
  const hx = rx / sp, hy = ry / sp, hz = rz / sp;
  // 위쪽 수직 벡터 u = up - (up·h)h
  let ux = -hy * hx, uy = 1 - hy * hy, uz = -hy * hz;
  const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  // 옆 벡터 s = h × up 방향 (오른쪽)
  let sx = hz, sz = -hx; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
  const ct = Math.cos(st.tilt), stt = Math.sin(st.tilt);
  const lx = ux * ct + sx * stt, ly = uy * ct, lz = uz * ct + sz * stt;
  st.v[0] += (-k * cd * rx + k * cl * sp * lx) * dt;
  st.v[1] += (-k * cd * ry + k * cl * sp * ly - G) * dt;
  st.v[2] += (-k * cd * rz + k * cl * sp * lz) * dt;
  st.p[0] += st.v[0] * dt; st.p[1] += st.v[1] * dt; st.p[2] += st.v[2] * dt;
  st.spin *= Math.exp(-0.04 * dt);
}

// 바닥별 성질: 튐(e), 미끄러짐 마찰(bf), 구름 감속(m/s²)
export const SURF = {
  tee:     { e: 0.32, bf: 0.62, roll: 1.6, name: '티' },
  fairway: { e: 0.32, bf: 0.62, roll: 1.6, name: '페어웨이' },
  rough:   { e: 0.18, bf: 0.40, roll: 3.8, name: '러프' },
  bunker:  { e: 0.04, bf: 0.10, roll: 9.0, name: '벙커' },
  green:   { e: 0.28, bf: 0.55, roll: 0.75, name: '그린' },
  fringe:  { e: 0.28, bf: 0.55, roll: 1.2, name: '에이프런' },
  water:   { e: 0, bf: 0, roll: 99, name: '해저드' },
  ob:      { e: 0.18, bf: 0.40, roll: 3.8, name: 'OB' },
};
// 다음 샷에서 거리 손실
export const LIE_FACTOR = { tee: 1, fairway: 1, fringe: 0.97, green: 1, rough: 0.88, bunker: 0.72, ob: 1, water: 1 };

// 전체 시뮬레이션: 매 프레임 상태를 기록한 경로를 돌려준다
// gr = { h(x,z) 높이, grad(x,z) 경사, surf(x,z) 바닥 }
const SPIN_STOP = 0.9;
export function simulate(start, l, wind, gr, dt = 1 / 120) {
  const st = { p: [...start], v: [...l.v], spin: l.spin, tilt: l.tilt };
  const path = [];
  let t = 0, carry = null, apex = start[1], phase = 'air', landed = null;
  while (t < 30) {
    if (phase === 'air') {
      stepAir(st, dt, wind);
      apex = Math.max(apex, st.p[1]);
      const gh = gr.h(st.p[0], st.p[2]);
      if (st.p[1] <= gh && st.v[1] < 0) {
        st.p[1] = gh;
        const s = gr.surf(st.p[0], st.p[2]);
        if (carry === null) { carry = [st.p[0], st.p[2]]; landed = s; }
        if (s === 'water') { path.push({ t, p: [...st.p], ev: 'water' }); return finish('water'); }
        const S = SURF[s];
        // 경사면 법선 기준으로 튐
        const [gx, gz] = gr.grad(st.p[0], st.p[2]);
        const nl = Math.hypot(gx, 1, gz), n = [-gx / nl, 1 / nl, -gz / nl];
        const vn = st.v[0] * n[0] + st.v[1] * n[1] + st.v[2] * n[2];
        const vt = [st.v[0] - vn * n[0], st.v[1] - vn * n[1], st.v[2] - vn * n[2]];
        const bf = S.bf * (1 - Math.min(0.55, st.spin / 14000));      // 백스핀이 많으면 덜 구른다
        st.v = [vt[0] * bf - vn * S.e * n[0], vt[1] * bf - vn * S.e * n[1], vt[2] * bf - vn * S.e * n[2]];
        st.spin *= 0.5;
        if (-vn * S.e < 0.9) phase = 'roll';
      }
    } else {
      if (rollStep(st.p, st.v, dt, gr)) { path.push({ t, p: [...st.p] }); return finish(gr.surf(st.p[0], st.p[2])); }
      if (gr.surf(st.p[0], st.p[2]) === 'water') { path.push({ t, p: [...st.p], ev: 'water' }); return finish('water'); }
    }
    path.push({ t, p: [...st.p] });
    t += dt;
  }
  return finish(gr.surf(st.p[0], st.p[2]));

  function finish(rest) {
    const c = carry || [st.p[0], st.p[2]];
    return { path, rest, end: [st.p[0], st.p[1], st.p[2]], carryPt: c, landed, apex: apex - start[1],
      carry: Math.hypot(c[0] - start[0], c[1] - start[2]),
      total: Math.hypot(st.p[0] - start[0], st.p[2] - start[2]) };
  }
}

// 땅 위에서 한 걸음 구르기: 경사로 미끄러짐 + 바닥 마찰. 멈추면 true
function rollStep(p, v, dt, gr) {
  const s = gr.surf(p[0], p[2]);
  const roll = SURF[s] ? SURF[s].roll : 3;
  const [gx, gz] = gr.grad(p[0], p[2]);
  let vx = v[0] - G * gx * dt * 0.71, vz = v[2] - G * gz * dt * 0.71;     // 구르는 공은 5/7
  const sp = Math.hypot(vx, vz);
  const slopeAcc = G * Math.hypot(gx, gz) * 0.71;
  if (sp < 0.03 && slopeAcc < roll * SPIN_STOP) { v[0] = v[1] = v[2] = 0; p[1] = gr.h(p[0], p[2]); return true; }
  const ns = Math.max(0, sp - roll * dt);
  vx *= ns / (sp || 1); vz *= ns / (sp || 1);
  v[0] = vx; v[1] = 0; v[2] = vz;
  p[0] += vx * dt; p[2] += vz * dt; p[1] = gr.h(p[0], p[2]);
  return false;
}

// 퍼팅: 헤드 속도 → 굴러가는 거리 (경사로 휨). 컵 반경 안을 느리게 지나면 들어감
export function simulatePutt(start, headSpeed, dirRad, hole, gr, dt = 1 / 120) {
  const v = [Math.sin(dirRad) * headSpeed * 1.5, 0, Math.cos(dirRad) * headSpeed * 1.5];
  const p = [...start];
  const path = [];
  let t = 0;
  while (t < 25) {
    const stop = rollStep(p, v, dt, gr);
    path.push({ t, p: [...p] });
    const d = Math.hypot(p[0] - hole[0], p[2] - hole[2]);
    if (d < 0.06 && Math.hypot(v[0], v[2]) < 1.6) {
      path.push({ t: t + dt, p: [hole[0], gr.h(hole[0], hole[2]) - 0.08, hole[2]], ev: 'cup' });
      return { path, holed: true, end: [hole[0], gr.h(hole[0], hole[2]), hole[2]], rest: 'green' };
    }
    if (stop) break;
    if (gr.surf(p[0], p[2]) === 'water') return { path, holed: false, end: [...p], rest: 'water' };
    t += dt;
  }
  return { path, holed: false, end: [...p], rest: gr.surf(p[0], p[2]) };
}
