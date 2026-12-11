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
export function autoClub(remain, lie, isTee) {
  if (lie === 'green') return 'PT';
  const list = CLUBS.filter((c) => c.id !== 'PT' && (isTee || c.id !== 'DR'));
  for (let i = list.length - 1; i >= 0; i--) if (list[i].carry >= remain * 0.92) return list[i].id;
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
// surfAt(x,z) → 바닥 이름
export function simulate(start, l, wind, surfAt, dt = 1 / 120) {
  const st = { p: [...start], v: [...l.v], spin: l.spin, tilt: l.tilt };
  const path = [];
  let t = 0, carry = null, apex = 0, phase = 'air', landed = null;
  while (t < 30) {
    if (phase === 'air') {
      stepAir(st, dt, wind);
      apex = Math.max(apex, st.p[1]);
      if (st.p[1] <= 0) {
        st.p[1] = 0;
        const s = surfAt(st.p[0], st.p[2]);
        if (carry === null) { carry = [st.p[0], st.p[2]]; landed = s; }
        if (s === 'water') { path.push({ t, p: [...st.p], ev: 'water' }); return finish('water'); }
        const S = SURF[s];
        st.v[1] = -st.v[1] * S.e;
        const bf = S.bf * (1 - Math.min(0.55, st.spin / 14000));   // 백스핀이 많으면 덜 구른다
        st.v[0] *= bf; st.v[2] *= bf;
        st.spin *= 0.5;
        if (st.v[1] < 0.8) { st.v[1] = 0; phase = 'roll'; }
      }
    } else {
      const s = surfAt(st.p[0], st.p[2]);
      if (s === 'water') { path.push({ t, p: [...st.p], ev: 'water' }); return finish('water'); }
      const sp = Math.hypot(st.v[0], st.v[2]);
      const ns = Math.max(0, sp - SURF[s].roll * dt);
      if (ns <= 0.02) { path.push({ t, p: [...st.p] }); return finish(s); }
      st.v[0] *= ns / sp; st.v[2] *= ns / sp;
      st.p[0] += st.v[0] * dt; st.p[2] += st.v[2] * dt;
    }
    path.push({ t, p: [...st.p] });
    t += dt;
  }
  return finish(surfAt(st.p[0], st.p[2]));

  function finish(rest) {
    const c = carry || [st.p[0], st.p[2]];
    return { path, rest, end: [st.p[0], 0, st.p[2]], carryPt: c, landed, apex,
      carry: Math.hypot(c[0] - start[0], c[1] - start[2]),
      total: Math.hypot(st.p[0] - start[0], st.p[2] - start[2]) };
  }
}

// 퍼팅: 헤드 속도 → 굴러가는 거리. 컵 반경 안을 느리게 지나면 들어감
export function simulatePutt(start, headSpeed, dirRad, hole, surfAt, dt = 1 / 120) {
  let v = headSpeed * 1.5;
  const dx = Math.sin(dirRad), dz = Math.cos(dirRad);
  const p = [...start];
  const path = [];
  let t = 0;
  while (v > 0.01 && t < 20) {
    const s = surfAt(p[0], p[2]);
    v = Math.max(0, v - SURF[s === 'green' ? 'green' : s].roll * dt);
    p[0] += dx * v * dt; p[2] += dz * v * dt;
    path.push({ t, p: [...p] });
    const d = Math.hypot(p[0] - hole[0], p[2] - hole[2]);
    if (d < 0.06 && v < 1.6) { path.push({ t: t + dt, p: [hole[0], -0.05, hole[2]], ev: 'cup' }); return { path, holed: true, end: [hole[0], 0, hole[2]], rest: 'green' }; }
    t += dt;
  }
  return { path, holed: false, end: [p[0], 0, p[2]], rest: surfAt(p[0], p[2]) };
}
