// 플레이 화면: 홀 진행 · 센서 스윙 → 샷 · 카메라 · 화면 표시
import * as THREE from 'three';
import { HOLES, surfAt as surfOf, holeLength, lineInfo, linePoint, lineLength, bounds, rng } from './course.js';
import { CLUBS, clubById, autoClub, launch, simulate, simulatePutt, LIE_FACTOR, SURF } from './physics.js';
import { SwingDetector, swingToShot, fakeSwing } from './swing.js';
import { createView } from './scene.js';

const params = new URLSearchParams(location.search);
const RECORD = params.has('record');
const DEMO = params.has('demo') || RECORD;
const TEST = params.has('test');
const $ = (id) => document.getElementById(id);
const PX = 0.3;
const GIMME = 1.0;

const view = createView($('c'), RECORD);
const det = new SwingDetector();
const rand = rng(2026);

// ── 게임 시간 · 예약 ──
let now = 0;
let timers = [];
const after = (sec, fn) => timers.push({ t: now + sec, fn });

// ── 상태 ──
const G = {
  hi: 0, h: null, ball: [0, 0, 0], prev: [0, 0, 0], prevLie: 'tee', strokes: 0, scores: [],
  lie: 'tee', aim: 0, club: 'DR', mode: 'load', res: null, ft: 0, introT: 0, shots: [], shotInfo: null,
};
const surf = (x, z) => surfOf(G.h, x, z);
const pin3 = () => [G.h.pin[0], 0, G.h.pin[1]];
const distTo = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const remain = () => distTo(G.ball, pin3());
const isPutt = () => G.lie === 'green';

// ── 센서 ──
let fakeQ = [];
let sensorOn = false;
function onSample(s) {
  if (G.mode !== 'address') return;
  for (const ev of det.push(s)) {
    if (ev.type === 'ready') setStatus('ok', isPutt() ? '준비 완료 · 퍼팅하세요' : '준비 완료 · 스윙!');
    if (ev.type === 'swing') shoot(swingToShot(ev));
  }
}
if (!DEMO) {
  const link = Link.host((m) => { if (m.type === 's') for (const s of m.d) onSample(s); }, (st) => {
    sensorOn = st.sensor > 0;
    $('code').textContent = st.code;
    $('dot').className = 'dot ' + (sensorOn ? 'ok' : st.online ? 'wait' : '');
    $('conn').innerHTML = sensorOn ? '센서 연결됨' : `센서 연결 코드 <b id="code">${st.code}</b>`;
    if (G.mode === 'address') addressStatus();
  });
} else {
  $('codeBox').classList.add('hide');
  $('tag').textContent = '시험 신호로 플레이';
}
if (TEST) { $('testBtn').classList.remove('hide'); $('tag').textContent = '시험 스윙 버튼 사용 중'; }

// ── 홀 시작 ──
let mapBase = null;
function startHole(i) {
  G.hi = i; G.h = HOLES[i];
  mapBase = view.buildHole(G.h);
  G.ball = [G.h.tee[0], 0, G.h.tee[1]];
  G.strokes = 0; G.lie = 'tee'; G.shots = [];
  view.setBall(G.ball); view.clearTrail(false);
  $('shotBox').style.opacity = 0;
  hud();
  G.mode = 'intro'; G.introT = 0;
  banner(`${G.h.no}번 홀`, `PAR ${G.h.par} · ${holeLength(G.h)}m`, true);
  after(4.4, () => { hideBanner(); toAddress(); });
}

function defaultAim() {
  const b = G.ball;
  if (isPutt()) return Math.atan2(G.h.pin[0] - b[0], G.h.pin[1] - b[2]);
  const c = clubById(G.club), reach = c.carry * LIE_FACTOR[G.lie] * 1.05;
  if (remain() <= reach * 1.08) return Math.atan2(G.h.pin[0] - b[0], G.h.pin[1] - b[2]);
  const s = lineInfo(G.h, b[0], b[2]).s;
  // 중심선 위에서 클럽 거리만큼 떨어진 점을 찾는다
  let best = null;
  for (let t = s; t < lineLength(G.h) + 40; t += 2) {
    const p = linePoint(G.h, t);
    if (Math.hypot(p[0] - b[0], p[1] - b[2]) >= reach * 0.97) { best = p; break; }
  }
  best = best || [G.h.pin[0], G.h.pin[1]];
  return Math.atan2(best[0] - b[0], best[1] - b[2]);
}
function aimTarget() {
  const b = G.ball, dx = Math.sin(G.aim), dz = Math.cos(G.aim);
  const len = isPutt() ? remain() : Math.min(clubById(G.club).carry * LIE_FACTOR[G.lie], remain() + 5);
  return [b[0] + dx * len, 0, b[2] + dz * len];
}

function toAddress() {
  G.mode = 'address';
  G.club = isPutt() ? 'PT' : autoClub(remain() / LIE_FACTOR[G.lie], G.lie, G.lie === 'tee');
  G.aim = defaultAim();
  det.setPutt(isPutt());
  view.setAim(G.ball, aimTarget(), true);
  view.placeGrass(G.ball); view.setFocus(G.ball);
  camAddress(true);
  hud(); addressStatus();
  for (const el of ['aimL', 'aimR']) $(el).classList.remove('hide');
  if (DEMO) after(0.9, demoSwing);
}
function addressStatus() {
  if (DEMO || TEST || sensorOn) setStatus('wait', isPutt() ? '퍼터를 대고 잠시 멈추세요' : '어드레스 후 잠시 멈추세요');
  else setStatus('', '핸드폰 센서를 연결하세요');
}

// ── 샷 ──
function shoot(sh) {
  if (G.mode !== 'address') return;
  G.mode = 'flight'; G.ft = 0;
  G.strokes++; G.prev = [...G.ball]; G.prevLie = G.lie;
  for (const el of ['aimL', 'aimR']) $(el).classList.add('hide');
  view.setAim(null, null, false);
  view.clearTrail(true);
  const c = clubById(G.club);
  const head = sh.omega * c.R;
  if (isPutt()) {
    const dir = G.aim + sh.dirDeg * 0.12 * Math.PI / 180;
    G.res = simulatePutt(G.ball, head, dir, pin3(), surf);
    G.shotInfo = { putt: true, head, dist: distTo(G.ball, G.res.end) };
    setStatus('', '퍼팅');
  } else {
    const l = launch(G.club, head, sh.dirDeg, sh.curveDeg, G.aim, LIE_FACTOR[G.lie]);
    G.res = simulate(G.ball, l, G.h.wind, surf);
    G.shotInfo = { head, ball: l.ballSpeed, launch: l.launchDeg, spin: Math.round(l.spin), carry: G.res.carry, total: G.res.total };
    setStatus('', '나이스 스윙');
  }
  G.shots.push({ from: [...G.ball], path: G.res.path.filter((_, i) => i % 6 === 0).map((p) => p.p) });
}

function flightStep(dt) {
  G.ft += dt;
  const path = G.res.path;
  let i = G.flightI || 0;
  while (i < path.length - 1 && path[i + 1].t <= G.ft) { i++; if (i % 2 === 0) view.addTrail(path[i].p); }
  G.flightI = i;
  const p = path[i].p;
  G.cur = p;
  view.setBall(p); view.setFocus(p);
  if (i >= path.length - 1) { G.flightI = 0; landed(); }
}

function landed() {
  const r = G.res;
  G.mode = 'result';
  showShot();
  const lateral = (() => {           // 겨냥선 기준 좌우 (m)
    const dx = r.end[0] - G.prev[0], dz = r.end[2] - G.prev[2];
    return dx * Math.cos(G.aim) - dz * Math.sin(G.aim);
  })();
  G.shotInfo.side = lateral;
  showShot();
  let next = 2.8;
  if (r.holed) { G.ball = [...pin3()]; return holeOut(false); }
  if (r.rest === 'water') {
    G.strokes++;
    banner('해저드', '1벌타 · 들어간 곳 근처에서', false, '#5ab4ff');
    // 물에 들어가기 전 마지막 땅 위치에서 3m 뒤
    let k = r.path.length - 1;
    while (k > 0 && (r.path[k].p[1] > 0.05 || surf(r.path[k].p[0], r.path[k].p[2]) === 'water')) k--;
    const q = r.path[k].p, dx = G.prev[0] - q[0], dz = G.prev[2] - q[2], L = Math.hypot(dx, dz) || 1;
    G.ball = [q[0] + dx / L * 3, 0, q[2] + dz / L * 3];
    let tries = 0;
    while (surf(G.ball[0], G.ball[2]) === 'water' && tries++ < 40) { G.ball[0] += dx / L; G.ball[2] += dz / L; }
    G.lie = surf(G.ball[0], G.ball[2]);
    next = 3.2;
  } else if (r.rest === 'ob') {
    G.strokes++;
    banner('OB', '1벌타 · 친 자리에서 다시', false, '#ff7b7b');
    G.ball = [...G.prev]; G.lie = G.prevLie;
    next = 3.2;
  } else {
    G.ball = [...r.end]; G.lie = r.rest;
    if (G.lie === 'green' && remain() <= GIMME) {
      after(0.8, () => { banner('컨시드 OK', `홀까지 ${remain().toFixed(1)}m`, false, '#ffe27a'); G.strokes++; after(1.6, () => holeOut(true)); });
      return;
    }
    if (G.shotInfo.putt) banner('', `남은 거리 ${remain().toFixed(1)}m`);
    else if (G.lie === 'green') banner('온 그린', `홀까지 ${remain().toFixed(1)}m`, false, '#9fff9f');
    else if (G.prevLie === 'tee' && G.lie === 'fairway') banner('나이스 샷', `${Math.round(r.total)}m · 페어웨이`);
    else if (G.lie === 'bunker') banner('벙커', '', false, '#ffe0a0');
    else banner('', `${SURF[G.lie].name} · 남은 거리 ${Math.round(remain())}m`);
  }
  hud();
  after(next - 0.4, hideBanner);
  after(next, toAddress);
}

const SCORE_NAME = { '-3': '알바트로스', '-2': '이글', '-1': '버디', 0: '파', 1: '보기', 2: '더블 보기', 3: '트리플 보기' };
function holeOut(gimme) {
  G.mode = 'holed';
  const d = G.strokes - G.h.par;
  G.scores[G.hi] = G.strokes;
  hud();
  const name = SCORE_NAME[d] || (d > 0 ? `+${d}` : `${d}`);
  if (!gimme) after(0.2, () => banner(name + '!', `${G.strokes}타 · ${G.h.no}번 홀`, false, d < 0 ? '#ffd84a' : '#ffffff'));
  else banner(name, `${G.strokes}타 · ${G.h.no}번 홀`, false, d < 0 ? '#ffd84a' : '#ffffff');
  after(2.8, () => { hideBanner(); showCard(true); });
  after(6.6, () => {
    showCard(false);
    const lastHole = DEMO ? Math.min(HOLES.length, +(params.get('holes') || 2)) - 1 : HOLES.length - 1;
    if (G.hi < lastHole) startHole(G.hi + 1);
    else { showCard(true, true); window.__demoDone = true; }
  });
}

// ── 카메라 ──
const cam = view.camera;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), curLook = new THREE.Vector3();
function camAddress(cut) {
  const b = G.ball, dx = Math.sin(G.aim), dz = Math.cos(G.aim);
  if (isPutt()) {
    const L = Math.min(remain(), 10);
    camPos.set(b[0] - dx * 2.6, 1.5, b[2] - dz * 2.6);
    camLook.set(b[0] + dx * L * 0.6, -0.4, b[2] + dz * L * 0.6);
  } else {
    camPos.set(b[0] - dx * 4.2, 1.75, b[2] - dz * 4.2);
    camLook.set(b[0] + dx * 40, -5.0, b[2] + dz * 40);
  }
  if (cut) { cam.position.copy(camPos); curLook.copy(camLook); }
}
function camUpdate(dt) {
  const h = G.h;
  if (G.mode === 'intro') {
    const L = lineLength(h) + 10, u = Math.min(1, G.introT / 4.0);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    const s = -30 + e * (L + 10);
    const p = linePoint(h, Math.max(0, s)), q = linePoint(h, Math.max(0, s) + 40);
    const fx = q[0] - p[0], fz = q[1] - p[1], fl = Math.hypot(fx, fz) || 1;
    camPos.set(p[0] - fx / fl * 50, 46 - e * 14, p[1] - fz / fl * 50 + (s < 0 ? s : 0));
    camLook.set(p[0] + fx / fl * 70, 0, p[1] + fz / fl * 70);
    if (G.introT === 0) { cam.position.copy(camPos); curLook.copy(camLook); }
    view.setFocus([camLook.x, 0, camLook.z]);
    G.introT += dt;
  } else if (G.mode === 'flight' && G.cur) {
    const p = G.cur;
    if (G.shotInfo.putt) {
      camLook.set(p[0], 0, p[2]);
    } else {
      const fx = p[0] - G.prev[0], fz = p[2] - G.prev[2], fl = Math.hypot(fx, fz);
      if (fl > 3) {
        camPos.set(p[0] - fx / fl * 16, Math.max(3, p[1] * 0.75 + 5), p[2] - fz / fl * 16);
        camLook.set(p[0] + fx / fl * 20, p[1] * 0.7, p[2] + fz / fl * 20);
      }
    }
  } else if (G.mode === 'result' || G.mode === 'holed') {
    const p = G.cur || G.ball;
    camLook.set(p[0], 0, p[2]);
  }
  const k = 1 - Math.exp(-(G.mode === 'flight' ? 4.5 : 2.5) * dt);
  cam.position.lerp(camPos, k);
  curLook.lerp(camLook, k);
  cam.lookAt(curLook);
}

// ── 화면 표시 ──
function hud() {
  const h = G.h;
  $('hNo').textContent = h.no; $('hPar').textContent = h.par; $('hLen').textContent = holeLength(h);
  $('hStroke').textContent = G.mode === 'holed' ? G.strokes : G.strokes + 1;
  $('hRemain').textContent = isPutt() ? remain().toFixed(1) : Math.round(remain());
  $('hLie').textContent = SURF[G.lie] ? SURF[G.lie].name : G.lie;
  $('club').textContent = clubById(G.club).name;
  let tot = 0; G.scores.forEach((s, i) => { if (s) tot += s - HOLES[i].par; });
  $('total').textContent = tot === 0 ? 'E' : (tot > 0 ? '+' + tot : tot);
  const [wx, wz] = h.wind;
  $('windSp').textContent = Math.hypot(wx, wz).toFixed(1);
  const rel = Math.atan2(wx, wz) - G.aim;
  $('windArrow').style.transform = `rotate(${rel * 180 / Math.PI}deg)`;
  drawMap();
}
function setStatus(dot, text) { $('rdot').className = 'dot ' + dot; $('statusT').textContent = text; }
function banner(t, s, intro, color) {
  $('bT').textContent = t; $('bS').textContent = s || '';
  $('bT').style.color = color || '#fff';
  $('banner').className = 'show' + (intro ? ' intro' : '');
}
function hideBanner() { $('banner').className = ''; }
function showShot() {
  const s = G.shotInfo;
  $('shotBox').style.opacity = 1;
  if (s.putt) {
    $('shotTitle').textContent = '퍼팅';
    $('sCarry').textContent = s.dist.toFixed(1);
    $('sTotal').textContent = '-'; $('sBall').textContent = '-'; $('sLaunch').textContent = '-'; $('sSpin').textContent = '-';
    $('sHead').textContent = s.head.toFixed(1) + ' m/s';
    $('sDir').textContent = '-';
    return;
  }
  $('shotTitle').textContent = `샷 데이터 · ${clubById(G.club).name}`;
  $('sCarry').textContent = Math.round(s.carry);
  $('sTotal').textContent = Math.round(s.total) + ' m';
  $('sBall').textContent = s.ball.toFixed(1) + ' m/s';
  $('sHead').textContent = s.head.toFixed(1) + ' m/s';
  $('sLaunch').textContent = s.launch.toFixed(1) + '°';
  $('sSpin').textContent = s.spin.toLocaleString() + ' rpm';
  $('sDir').textContent = s.side == null ? '-' : Math.abs(s.side) < 1 ? '정면' : `${s.side > 0 ? '오른쪽' : '왼쪽'} ${Math.abs(s.side).toFixed(0)}m`;
}
function showCard(show, final) {
  const c = $('card');
  if (!show) { c.style.display = 'none'; return; }
  const n = HOLES.length;
  let tP = 0, tS = 0;
  let r1 = '<tr><th>홀</th>', r2 = '<tr><th>PAR</th>', r3 = '<tr><th>스코어</th>';
  for (let i = 0; i < n; i++) {
    const s = G.scores[i], p = HOLES[i].par; tP += p;
    r1 += `<th>${i + 1}</th>`; r2 += `<td>${p}</td>`;
    const cls = s == null ? '' : s - p <= -2 ? 's-m2' : s - p === -1 ? 's-m1' : s - p >= 1 ? 's-p1' : '';
    r3 += `<td><span class="${cls}">${s == null ? '' : s}</span></td>`;
    if (s != null) tS += s - p;
  }
  r1 += '<th>합계</th></tr>'; r2 += `<td>${tP}</td></tr>`; r3 += `<td><b>${tS === 0 ? 'E' : tS > 0 ? '+' + tS : tS}</b></td></tr>`;
  $('cardT').innerHTML = r1 + r2 + r3;
  c.querySelector('h3').textContent = final ? '라운드 종료' : '스코어카드';
  c.style.display = 'block';
}

// 미니맵: 코스 그림 + 공 · 깃발 · 겨냥선 · 지난 샷
function drawMap() {
  const m = $('map'), g = m.getContext('2d');
  g.fillStyle = '#163a1e'; g.fillRect(0, 0, m.width, m.height);
  if (!mapBase) return;
  const b = bounds(G.h);
  const sc = Math.min(m.width / mapBase.width, m.height / mapBase.height);
  const ox = (m.width - mapBase.width * sc) / 2, oy = (m.height - mapBase.height * sc) / 2;
  g.drawImage(mapBase, ox, oy, mapBase.width * sc, mapBase.height * sc);
  const P = (x, z) => [ox + (x - b.x0) / PX * sc, oy + (b.z1 - z) / PX * sc];
  g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.8)';
  for (const s of G.shots) { g.beginPath(); s.path.forEach((p, i) => { const [x, y] = P(p[0], p[2]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
  if (G.mode === 'address') {
    const t = aimTarget(); const [x0, y0] = P(G.ball[0], G.ball[2]); const [x1, y1] = P(t[0], t[2]);
    g.setLineDash([6, 5]); g.strokeStyle = '#ffe14a'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]);
  }
  const [px, py] = P(G.h.pin[0], G.h.pin[1]);
  g.fillStyle = '#e52b2b'; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - 16); g.lineTo(px + 10, py - 12); g.lineTo(px, py - 9); g.fill();
  g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - 16); g.stroke();
  const bp = G.mode === 'flight' && G.cur ? G.cur : G.ball;
  const [bx, by] = P(bp[0], bp[2]);
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.arc(bx, by, 5, 0, Math.PI * 2); g.fill(); g.stroke();
}

// ── 조작 ──
function changeClub(d) {
  if (G.mode !== 'address') return;
  const i = CLUBS.findIndex((c) => c.id === G.club);
  G.club = CLUBS[(i + d + CLUBS.length) % CLUBS.length].id;
  view.setAim(G.ball, aimTarget(), true); hud();
}
function turnAim(d) {
  if (G.mode !== 'address') return;
  G.aim += d * (isPutt() ? 0.6 : 1.5) * Math.PI / 180;
  view.setAim(G.ball, aimTarget(), true); camAddress(false); hud();
}
$('clubPrev').onclick = () => changeClub(-1);
$('clubNext').onclick = () => changeClub(1);
$('aimL').onclick = () => turnAim(-1);
$('aimR').onclick = () => turnAim(1);
$('testBtn').onclick = () => { if (G.mode === 'address') testSwing({ dir: (rand() - 0.5) * 5, curve: (rand() - 0.5) * 6, err: (rand() - 0.5) * 16 }); };
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') turnAim(-1); if (e.key === 'ArrowRight') turnAim(1);
  if (e.key === 'ArrowUp') changeClub(-1); if (e.key === 'ArrowDown') changeClub(1);
});

// ── 시험 신호 (데모 · 시험 스윙) ──
// 목표 지점까지 가려면 헤드 속도가 얼마여야 하는지 거꾸로 찾아, 그 세기의 가짜 센서 신호를 만든다
function planHead(dirDeg, curveDeg, want) {
  const c = clubById(G.club);
  if (isPutt()) return Math.sqrt(2 * SURF.green.roll * Math.max(0.3, want)) / 1.5;
  let lo = 5, hi = 60;
  for (let k = 0; k < 22; k++) {
    const mid = (lo + hi) / 2;
    const r = simulate(G.ball, launch(G.club, mid, dirDeg, curveDeg, G.aim, LIE_FACTOR[G.lie]), G.h.wind, surf, 1 / 60);
    if (r.total < want) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
function testSwing(o) {
  const c = clubById(G.club);
  const want = (isPutt() ? remain() + 0.3 : Math.hypot(...[aimTarget()].map((t) => [t[0] - G.ball[0], t[2] - G.ball[2]])[0])) + (o.err || 0);
  const head = Math.min(planHead(o.dir || 0, o.curve || 0, want), isPutt() ? 8 : 52);
  const peakDeg = head / c.R * 180 / Math.PI;
  const r = isPutt() ? 0 : 1 / 30;
  const t0 = now * 1000 + 50;
  fakeQ.push(...fakeSwing(t0, peakDeg, (o.dir || 0) * r, (o.curve || 0) * r, rand, isPutt()));
}
const DEMO_SCRIPT = [
  { dir: -0.8, curve: 1.8, err: 4 },      // 1번 티샷: 살짝 페이드
  { dir: -0.9, curve: 0.9, err: -1 },     // 1번 세컨드: 핀 앞
  { err: 0 },                             // 1번 퍼트
  { err: 0 },
  { dir: 0.6, curve: -0.8, err: -3 },     // 2번 티샷
  { err: 0 }, { err: 0 }, { err: 0 },
  { dir: 0.5, curve: 1.2, err: 5 }, { dir: -0.5, curve: 0.6, err: -10 }, { dir: 0.4, curve: -0.5, err: -3 }, { err: 0 }, { err: 0 }, { err: 0 },
];
let demoI = 0;
function demoSwing() { testSwing(DEMO_SCRIPT[Math.min(demoI++, DEMO_SCRIPT.length - 1)]); }

// ── 반복 ──
function resize() { view.resize(innerWidth, innerHeight); }
addEventListener('resize', resize); resize();

function step(dt) {
  now += dt;
  const due = timers.filter((t) => t.t <= now); timers = timers.filter((t) => t.t > now);
  due.forEach((t) => t.fn());
  while (fakeQ.length && fakeQ[0][0] <= now * 1000) onSample(fakeQ.shift());
  if (G.mode === 'flight') flightStep(dt);
  if (G.mode === 'flight' || G.mode === 'intro') drawMap();
  camUpdate(dt);
  view.render(now);
}

await view.ready;
startHole(0);
window.__ready = true;
if (RECORD) {
  window.__advance = (dt, n = 1) => { for (let i = 0; i < n; i++) step(dt / n); };
} else {
  let last = performance.now();
  // 처음 몇 초 동안 화면 속도를 재서, 느리면 가벼운 모드로 다시 연다
  let fpsN = 0, fpsT = 0;
  const lowNow = params.has('low') || localStorage.getItem('golfQuality') === 'low';
  const loop = (t) => {
    const raw = (t - last) / 1000, dt = Math.min(0.05, raw); last = t; step(dt);
    if (!lowNow && now > 1.5 && fpsT < 5) {
      fpsN++; fpsT += raw;
      if (fpsT >= 5 && fpsN / fpsT < 28) { localStorage.setItem('golfQuality', 'low'); location.reload(); return; }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
