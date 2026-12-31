// 플레이 화면: 홀 진행 · 센서 스윙 → 샷 · 조준 · 연습 스윙 · 멀리건 · 퍼팅 가이드 · 반투명 채 · 카메라 · 화면 표시
import * as THREE from 'three';
import { HOLES, COURSES, COURSE_ID, surfAt as surfOf, holeLength, lineInfo, linePoint, lineLength, bounds, rng, heightAt, ground } from './course.js?v=12311700';
import { CLUBS, clubById, autoClub, launch, simulate, simulatePutt, LIE_FACTOR, SURF } from './physics.js?v=12311700';
import { SwingDetector, swingToShot, fakeSwing, fakeAim } from './swing.js?v=12311700';
import { createView } from './scene.js?v=12311700';
import { createSfx } from './sfx.js?v=12311700';
import { createPose, fakeBody } from './pose.js?v=12311700';
import { createCheck } from './check.js?v=12311700';

const params = new URLSearchParams(location.search);
const RECORD = params.has('record');
const DEMO = params.has('demo') || RECORD;
const TEST = params.has('test');
const aimFlip = () => (localStorage.getItem('golfAimFlip') === '1' ? -1 : 1);   // 기울기 방향 반대로 (점검 화면에서 자동으로 맞춤)
const LEFTY = () => localStorage.getItem('golfLefty') === '1';
const $ = (id) => document.getElementById(id);
const PX = 0.3;
const GIMME = 1.0;
const D2R = Math.PI / 180;

const view = createView($('c'), RECORD);
const det = new SwingDetector();
if (DEMO || TEST) det.readyMs = 700;
// 조준 방식이 '비틀기'에서 '위·아래'로 바뀜 → 예전 방향 설정은 버린다
if (localStorage.getItem('golfAimMode') !== 'elev') { localStorage.removeItem('golfAimFlip'); localStorage.setItem('golfAimMode', 'elev'); }
const rand = rng(2026);
const sfx = createSfx({ clock: () => now, record: RECORD });
window.__sfx = sfx;
const pose = createPose();
window.__pose = pose;

// ── 게임 시간 · 예약 ──
let now = 0;
let timers = [];
const after = (sec, fn) => timers.push({ t: now + sec, fn });

// ── 상태 ──
const G = {
  hi: 0, h: null, gr: null, ball: [0, 0, 0], prev: [0, 0, 0], prevLie: 'tee', strokes: 0, scores: [],
  lie: 'tee', aim: 0, club: 'DR', rec: 'DR', mode: 'load', res: null, ft: 0, introT: 0, shots: [], shotInfo: null,
  snap: null, aiming: false, roll: 0, swingT: -9, face: 0, rate: 0,
};
const surf = (x, z) => surfOf(G.h, x, z);
const gy = (x, z) => heightAt(G.h, x, z);
const pin3 = () => [G.h.pin[0], gy(G.h.pin[0], G.h.pin[1]), G.h.pin[1]];
const distTo = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const remain = () => distTo(G.ball, pin3());
const isPutt = () => G.club === 'PT';
const isTee = () => G.lie === 'tee' && G.strokes === 0;
const clubKind = (id) => (id === 'PT' ? 'putter' : id === 'DR' || id === '3W' ? 'driver' : 'iron');

// ── 센서 ──
let fakeQ = [];
let sensorOn = false;
let check = null, lastSt = null;
// 핸드폰을 위아래 거꾸로 묶었으면 (화면 위쪽이 헤드 쪽) x·y 축을 뒤집어 쓴다
const mountFlip = () => localStorage.getItem('golfMount') === '1';
const fixMount = (s) => (mountFlip() ? [s[0], -s[1], -s[2], s[3], -s[4], -s[5], s[6], -s[7], -s[8], s[9]] : s);
// 자동으로 알아채기: 가만히 든 채가 '위'를 향해 3초 넘게 있고, 아래로 1초 가만히 있던 적이 없으면 거꾸로 묶은 것
const mountGuess = { upT: 0, downT: 0, sure: false, last: 0 };
function guessMount(s) {
  if (mountGuess.sure) return;
  const g = fixMount(s), G = Math.hypot(g[7], g[8], g[9]) || 9.8, gy = g[8] / G, still = Math.hypot(g[4], g[5], g[6]) < 25;
  const dt = mountGuess.last ? Math.min(0.1, (s[0] - mountGuess.last) / 1000) : 0; mountGuess.last = s[0];
  mountGuess.upT = still && gy < -0.75 ? mountGuess.upT + dt : 0;
  if (still && gy > 0.75) { mountGuess.downT += dt; if (mountGuess.downT > 1.5) mountGuess.sure = true; }
  if (mountGuess.upT > 3) {
    localStorage.setItem('golfMount', mountFlip() ? '0' : '1');
    mountGuess.sure = true; det.reset && det.reset();
    toast('핸드폰 방향을 뒤집어 맞췄어요');
  }
}
if (DEMO || TEST) window.__feed = (raw) => onSample(raw);   // 시험용
if (DEMO || TEST) window.__cam = (m) => camMsg(m);
// ── 원격 살펴보기: 1초마다 받는 속도·끊김·화면 속도를 중계로 알림 ──
const W = { n: 0, gap: 0, last: 0, pgap: 0, plast: 0, fr: 0, ev: [], fgap: 0, step: 0, gpu: '', gapAvg: 150 };
try { const gl = document.createElement('canvas').getContext('webgl'), x = gl.getExtension('WEBGL_debug_renderer_info'); W.gpu = gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER); } catch (_) {}
function wpush(o) { W.ev.push(o); }
// 받은 신호를 핸드폰 시각대로 고르게 풀어 준다 (중계로 0.1초씩 뭉쳐 와도 채가 매끄럽게)
const Q = []; let qOff = null;
function enqueue(raw) {
  const t = performance.now();
  if (W.last) { W.gap = Math.max(W.gap, t - W.last); W.gapAvg = Math.max(Math.min(500, t - W.last), W.gapAvg * 0.997); } W.last = t; W.n++;
  if (W.plast) W.pgap = Math.max(W.pgap, raw[0] - W.plast); W.plast = raw[0];
  const o = t - raw[0];
  if (qOff === null || o < qOff || o - qOff > 5000) qOff = o; else qOff += (o - qOff) * 0.002;
  Q.push(raw);
}
setInterval(() => {
  const delay = lastSt && lastSt.via === 'relay' ? Math.min(400, Math.max(170, W.gapAvg + 40)) : 40, t = performance.now();
  if (Q.length > 300) Q.splice(0, Q.length - 30);
  while (Q.length && Q[0][0] + qOff + delay <= t) onSample(Q.shift());
}, 8);
let evT = 0;                    // 지금 처리 중인 신호가 실제로 찍힌 시각 (내 시계 기준)
function onSample(raw) {
  evT = qOff != null && !(DEMO || TEST) ? raw[0] + qOff : performance.now();
  guessMount(raw);
  const s = fixMount(raw);
  if (check && check.isOpen) return check.onSample(s, raw);
  const evs = det.push(s);
  for (const ev of evs) { if (ev.type === 'end') poseEnd(); if (ev.type !== 'pointer') wpush({ e: ev.type, pk: ev.peak && Math.round(ev.peak), m: G.mode, ry: Math.round(s[8] * 10) / 10, ...(ev.soft ? { soft: 1 } : {}) }); }
  G.rate = Math.hypot(s[4], s[5], s[6]);
  if (G.rate > 120) G.face = Math.max(-12, Math.min(12, (s[6] / (Math.abs(s[4]) || 1)) * 30));
  if (menuOn) return menuSensor(evs);
  if (G.mode !== 'address') return;
  for (const ev of evs) {
    if (ev.type === 'soft') poseMark('address');
    if (ev.type === 'ready') { setStatus('ok', isPutt() ? '준비 완료 · 퍼팅하세요' : '준비 완료 · 스윙!'); poseMark('address'); }
    if (ev.type === 'count') setStatus('wait', ev.n ? `준비 ${ev.n}` : (isPutt() ? '퍼터를 대고 5초 멈추세요' : '채를 내리고 5초 멈추세요'));
    if (ev.type === 'down') sfx.play('whoosh', { speed: 40 });
    if (ev.type === 'impact') { G.swingT = now; poseMark('impact'); shoot(unbias(swingToShot(ev))); }
    if (ev.type === 'practice') {
      const head = ev.peak * D2R * clubById(G.club).R;
      if (isPutt()) { if (ev.peak > 60) toast('아직 준비 전이에요'); }          // 퍼터 자리 맞추기
      else toast(`연습 스윙 · 헤드 <b>${head.toFixed(1)}</b> m/s`);
      addressStatus();
    }
    if (ev.type === 'aimStart') { G.aiming = true; $('aimMeter').classList.remove('hide'); setStatus('wait', '조준 중'); ptrStart(ev.elev); }
    if (ev.type === 'pointer') ptrMove(ev);
    if (ev.type === 'aimEnd') { G.aiming = false; ptrEnd(); $('aimMeter').classList.add('hide'); addressStatus(); if (G.demoAim != null) { G.aim = G.demoAim; G.demoAim = null; refreshAim(); } }
    if (ev.type === 'mulligan') mulligan();
  }
}
// ── 포인터: 핸드폰(채)을 마우스처럼. 좌우로 돌리면 좌우, 위아래로 들면 위아래. 1초 가만히 = 누름 ──
const PTGT = ['bigL', 'bigR', 'bigMull', 'bigMenu'], MBTN = ['mGo', 'mEnd', 'mNew', 'mHome'];
const ptrFlip = () => (localStorage.getItem('golfPtrFlip') === '1' ? -1 : 1);
const P = { x: 0.5, y: 0.5, e0: 0, tgt: null, dwell: 0, fired: false, lastAim: 0, camN: 0 };
// 카메라 조준: 핸드폰 카메라가 화면 귀퉁이 표시를 보고 가리키는 곳(u,v)을 보내 준다
const CAM = { seen: 0, t: 0, u: 0, v: 0 };
function camMsg(m) {
  CAM.seen = Date.now();
  $('ptrLayer').classList.add('cam');
  if (m.u == null) return;
  const a = $('cmk0').getBoundingClientRect(), b = $('cmk2').getBoundingClientRect();
  const x0 = (a.left + a.right) / 2, y0 = (a.top + a.bottom) / 2, x1 = (b.left + b.right) / 2, y1 = (b.top + b.bottom) / 2;
  if (!(x1 > x0)) return;                                   // 조준 화면이 안 떠 있을 때
  Object.assign(CAM, { t: Date.now(), u: (x0 + m.u * (x1 - x0)) / innerWidth, v: (y0 + m.v * (y1 - y0)) / innerHeight });
}
setInterval(() => { if (Date.now() - CAM.seen > 4000) $('ptrLayer').classList.remove('cam'); }, 1000);
function ptrStart(elev) {
  Object.assign(P, { x: 0.5, y: 0.5, e0: elev || 0, tgt: null, dwell: 0, fired: false, camN: 0 });
  $('bigMull').classList.toggle('hide', !G.snap);
  $('ptrLayer').classList.remove('hide');
  ptrDraw();
}
function ptrEnd() {
  if (P.camN) wpush({ e: 'cam', n: P.camN });
  $('ptrLayer').classList.add('hide');
  for (const id of PTGT) $(id).classList.remove('on');
  refreshAim(); hud();
}
function ptrDraw() {
  const el = $('ptr');
  el.style.transform = `translate(${P.x * innerWidth}px, ${P.y * innerHeight}px)`;
  el.style.setProperty('--p', P.tgt ? Math.min(1, P.dwell / (P.tgt === 'bigL' || P.tgt === 'bigR' ? 0.4 : P.tgt === 'bigMull' ? 1 : 1.5)) : 0);
}
function ptrMove(ev) {
  P.elev = ev.elev;
  if (Date.now() - CAM.t < 300) {                                             // 카메라가 화면을 보고 있으면 그 자리로
    P.x = Math.max(0.02, Math.min(0.98, P.x + (CAM.u - P.x) * 0.3));
    P.y = Math.max(0.03, Math.min(0.97, P.y + (CAM.v - P.y) * 0.3));
    P.e0 = ev.elev - (0.5 - P.y) * 40; P.camN++;                              // 카메라를 놓쳐도 그 자리에서 자이로로 이어서
  } else {
    P.x = Math.max(0.02, Math.min(0.98, P.x + ev.yaw * ptrFlip() / 40));          // 20° 돌리면 화면 끝
    P.y = Math.max(0.03, Math.min(0.97, 0.5 - (ev.elev - P.e0) / 40));          // 20° 들면 화면 위 끝
  }
  const px = P.x * innerWidth, py = P.y * innerHeight;
  let hit = null;
  for (const id of menuOn ? MBTN : PTGT) {
    const el = $(id); if (el.classList.contains('hide')) continue;
    const r = el.getBoundingClientRect(), m = menuOn ? 8 : 24; if (!r.width) continue;
    if (px > r.left - m && px < r.right + m && py > r.top - m && py < r.bottom + m) hit = id;
  }
  if (hit !== P.tgt) { if (P.tgt) $(P.tgt).classList.remove('on'); if (hit) $(hit).classList.add('on'); P.tgt = hit; P.dwell = 0; P.fired = false; }
  else if (hit) P.dwell += ev.dt;
  if (hit && hit !== 'bigL' && hit !== 'bigR' && hit !== 'bigMull' && P.dwell >= 1.5 && !P.fired) {
    P.fired = true; wpush({ e: 'ptr', t: hit });
    if (hit === 'bigMenu') openMenu(); else $(hit).click();
  }
  if (hit === 'bigMull' && P.dwell >= 1 && !P.fired) { P.fired = true; wpush({ e: 'ptr', t: 'mull' }); if (DEMO) fakeQ.length = 0; ptrEnd(); G.aiming = false; $('aimMeter').classList.add('hide'); det.reset(); mulligan(); }
  if ((hit === 'bigL' || hit === 'bigR') && P.dwell >= 0.4) {
    // 가리키는 동안 계속 돈다 (처음 1초는 천천히)
    const sp = (isPutt() ? 1 : 4) * (P.dwell > 1.4 ? 2 : 1);
    G.aim += (hit === 'bigL' ? 1 : -1) * sp * ev.dt * D2R; G.aimTouched = true;
    if (now - P.lastAim > 0.1) { P.lastAim = now; refreshAim(); }
    if (!P.fired) { P.fired = true; wpush({ e: 'ptr', t: hit === 'bigL' ? 'L' : 'R' }); }
  }
  ptrDraw();
}
if (!DEMO) {
  window.__link = Link.host((m) => { if (m.type === 's') for (const s of m.d) enqueue(s); else if (m.type === 'cam') camMsg(m); }, (st) => {
    sensorOn = st.sensor > 0;
    $('dot').className = 'dot ' + (sensorOn ? 'ok' : st.online ? 'wait' : '');
    $('conn').innerHTML = sensorOn ? (st.via === 'relay' ? '센서 연결됨 (인터넷 경유)' : '센서 연결됨') : `센서 코드 <b id="code">${st.code || '----'}</b>`;
    if (G.mode === 'address') addressStatus();
    lastSt = st; if (check) check.onStatus(st);
  });
} else {
  $('codeBox').classList.add('hide');
  $('tag').textContent = RECORD ? '' : '시험 신호로 플레이';
}
// ── 카메라 자세 분석 ──
const poseOn = () => pose.status === 'on';
// 시험·시연용 가짜 자세: 샷마다 돌아가며 (나쁜 예·좋은 예)
const FAKE_SWINGS = [{ rise: 0.04, push: 0.05, bendUp: -12 }, {}, { rise: 0.035 }, { push: 0.03, bendUp: -4 }];
let fakeN = 0;
function poseMark(k) {
  if (!poseOn()) return;
  if (k === 'address' && params.has('posetest') && params.get('posetest') !== 'bad')
    pose.setFake(fakeBody(isPutt() ? { rise: 0, push: 0, putt: true } : FAKE_SWINGS[fakeN++ % FAKE_SWINGS.length]));
  pose.mark(k, evT);
  if (k === 'address') $('poseCard').classList.remove('show');
}
let poseShotPutt = false;
function poseEnd() {
  if (!poseOn()) return;
  poseShotPutt = isPutt() || (G.shotInfo && G.shotInfo.putt);
  pose.mark('end', evT).then(showPose);
}
function showPose() {
  const r = pose.analyze({ putt: poseShotPutt });
  if (!r) return;
  const c = $('poseCard');
  const mk = ['✓', '!', '✕'], cl = ['ok', 'no', 'bad'];
  c.innerHTML = `<div class="hd">${poseShotPutt ? 'PUTTING' : 'SWING'} 자세<span class="sc">${r.score}<small>점</small></span></div><div class="shots"></div>` +
    r.rows.map((x) => `<div class="r"><span class="m ${cl[x.lv]}">${mk[x.lv]}</span>${x.k}${x.pro ? `<i>${x.pro}</i>` : ''}<b>${x.v}</b></div>${x.tip ? `<div class="tip">${x.tip}</div>` : ''}`).join('') +
    (r.focus ? `<div class="focus"><em>이번 샷 한 가지 · ${r.focus.t}</em>${r.focus.d}</div>` : `<div class="focus good"><em>${r.putt ? '기준 안이에요' : '프로 범위 안이에요'}</em>지금 자세 그대로!</div>`);
  const box = c.querySelector('.shots');
  for (const [k, n] of [['address', '어드레스'], ['impact', '임팩트'], ['finish', '피니시']]) {
    const cv = r.shots[k]; if (!cv) continue;
    const d = document.createElement('div'); d.appendChild(cv); d.appendChild(document.createTextNode(n)); box.appendChild(d);
  }
  c.classList.add('show');
}
pose.onStatus((st) => { if (st === 'on' && pose.camInfo) wpush({ e: 'camera', ...pose.camInfo }); });
pose.onStatus((st) => $('cam').classList.toggle('hide', st !== 'on' || (RECORD && !params.has('posetest'))));
let camT = 0;

// 소리 버튼: 브라우저는 화면을 한 번 눌러야 소리가 난다
function sndBtn() {
  const b = $('snd');
  if (RECORD) { b.classList.add('hide'); return; }
  const need = !sfx.muted && sfx.locked;
  b.className = 'hud btn panel' + (need ? ' need' : '');
  b.innerHTML = sfx.muted ? '🔇' : need ? '🔈<small>눌러서 소리 켜기</small>' : '🔊';
}
$('snd').onclick = () => { if (sfx.locked && !sfx.muted) sfx.unlock(); else sfx.setMuted(!sfx.muted); sfx.warm(); sndBtn(); };
sfx.onChange(() => { sndBtn(); sfx.warm(); });
sndBtn();
if (TEST) { $('testBtn').classList.remove('hide'); $('tag').textContent = '시험 스윙 버튼 사용 중'; }

// ── 홀 시작 ──
let mapBase = null;
// 홀 바닥은 일꾼이 미리 굽는다 (화면이 멈추지 않게, 다음 홀은 치는 동안 미리)
const bakes = new Map();
let baker = null, bakeId = 0;
const bakeWait = {};
if (!RECORD) {
  try {
    baker = new Worker(new URL('./bake-worker.js?v=12311700', import.meta.url), { type: 'module' });
    baker.onmessage = (e) => { const w = bakeWait[e.data.id]; delete bakeWait[e.data.id]; if (w) (e.data.err ? w.no(new Error(e.data.err)) : w.ok(e.data.r)); };
    baker.onerror = () => { baker = null; };
  } catch (_) { baker = null; }
}
function bakeFor(i) {
  if (i < 0 || i >= HOLES.length) return Promise.resolve(null);
  if (!bakes.has(i)) {
    const o = view.bakeOpts;
    const p = baker
      ? new Promise((ok, no) => { const id = ++bakeId; bakeWait[id] = { ok, no }; baker.postMessage({ id, h: HOLES[i], ...o }); }).catch(() => null)
      : Promise.resolve(null);
    bakes.set(i, p);
  }
  for (const k of bakes.keys()) if (k < i - 1 || k > i + 1) bakes.delete(k);
  return bakes.get(i);
}
async function startHole(i) {
  $('poseCard').classList.remove('show');
  const t0 = performance.now();
  const bk = await bakeFor(i);
  if (G.mode === 'over') return;                        // 굽는 사이에 게임 종료
  G.hi = i; G.h = HOLES[i]; G.gr = ground(G.h);
  mapBase = view.buildHole(G.h, bk);
  wpush({ e: 'hole', no: G.h.no, bake: Math.round(performance.now() - t0), w: bk ? 1 : 0 });
  setTimeout(() => bakeFor(i + 1), 3000);
  document.querySelector('#mapBox .lbl').textContent = G.h.osm ? '코스 · © OpenStreetMap' : '코스';
  G.ball = [G.h.tee[0], gy(G.h.tee[0], G.h.tee[1]), G.h.tee[1]];
  G.strokes = 0; G.lie = 'tee'; G.shots = []; G.snap = null;
  view.setBall(G.ball); view.clearTrail(false);
  view.setPuttGuide(null, 0, 0, false); view.showSlope(false);
  $('shotBox').classList.add('off');
  hud();
  G.mode = 'intro'; G.introT = 0;
  banner(`${G.h.no}번 홀`, `PAR ${G.h.par} · ${holeLength(G.h)}m`, { intro: true, pre: G.h.name.toUpperCase() });
  after(4.4, () => { hideBanner(); toAddress(); });
}

// ── 내 거리: 실제로 친 캐리를 쌓아 채별 거리로 (처음엔 표준 거리 × 내 비율) ──
const MY_KEY = 'golfMyCarry';
function myData() { try { return JSON.parse(localStorage.getItem(MY_KEY)) || { k: 1, n: 0, per: {} }; } catch (_) { return { k: 1, n: 0, per: {} }; } }
function myCarry(id) {
  const c = clubById(id); if (!c || !c.carry) return 0;
  if (DEMO || TEST) return c.carry;
  const d = myData(), p = d.per[id];
  return p && p.n >= 2 ? p.c : c.carry * d.k;
}
function learnCarry(id, carry, head) {
  if (DEMO || TEST || id === 'PT' || head < 8) return;              // 헛스윙·톡 친 건 빼고
  const nominal = clubById(id).carry, d = myData();
  const r = Math.max(0.15, Math.min(1.3, carry / nominal));
  d.n = Math.min(d.n + 1, 10); d.k += (r - d.k) / d.n;
  const p = d.per[id] || (d.per[id] = { c: carry, n: 0 });
  p.n = Math.min(p.n + 1, 8); p.c += (carry - p.c) / p.n;
  localStorage.setItem(MY_KEY, JSON.stringify(d));
  wpush({ e: 'my', club: id, carry: Math.round(carry), k: Math.round(d.k * 100) / 100, avg: Math.round(p.c), n: p.n });
}
function defaultAim() {
  const b = G.ball;
  if (isPutt() || remain() <= myCarry(G.club) * LIE_FACTOR[G.lie] * 1.1) return Math.atan2(G.h.pin[0] - b[0], G.h.pin[1] - b[2]);
  const reach = myCarry(G.club) * LIE_FACTOR[G.lie] * 1.05;
  const s = lineInfo(G.h, b[0], b[2]).s;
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
  const len = isPutt() ? remain() : Math.min(myCarry(G.club) * LIE_FACTOR[G.lie], remain() + 5);
  const x = b[0] + dx * len, z = b[2] + dz * len;
  return [x, gy(x, z), z];
}
// 쓸 수 있는 채: 드라이버는 첫 티샷만
const allowed = (id) => (id === 'DR' ? isTee() : true);
function recommend() {
  if (G.lie === 'green' || (G.lie === 'fringe' && remain() < 25) || (G.lie === 'fairway' && remain() < 10)) return 'PT';
  return autoClub(remain() / LIE_FACTOR[G.lie], G.lie, isTee(), (c) => myCarry(c.id));
}

function toAddress() {
  G.mode = 'address';
  $('pipT').textContent = '';
  $('shotBox').classList.add('off');
  G.rec = recommend();
  setClub(G.rec, true);
  view.setBoost(1); view.placeGrass(G.ball); view.setFocus(G.ball);
  camAddress(true);
  addressStatus();
  for (const el of ['aimL', 'aimR']) $(el).classList.remove('hide');
  $('mull').classList.toggle('hide', !G.snap);
  if (DEMO) { if (G.demoMull) { G.demoMull = false; demoMullGesture(); } else demoTurn(); }
}
function setClub(id, fresh) {
  G.club = id;
  if (fresh || !G.aimTouched) G.aim = defaultAim();
  det.setPutt(isPutt());
  view.showSlope(isPutt());
  refreshAim();
  camAddress(fresh);
  hud();
}
function refreshAim() {
  if (G.mode !== 'address') return;
  if (isPutt()) {
    view.setAim(null, null, false);
    view.setPuttGuide(G.ball, G.aim, remain(), true);
    puttBar(remain(), null);
  } else {
    view.setPuttGuide(null, 0, 0, false);
    view.setAim(G.ball, aimTarget(), true);
    $('puttBar').classList.add('hide');
  }
  camAddress(false);
  const off = (defaultAim() - G.aim) / D2R;     // + 오른쪽
  $('aimVal').textContent = Math.abs(off) < 0.25 ? '추천 방향' : `${off > 0 ? '오른쪽' : '왼쪽'} ${Math.abs(off).toFixed(isPutt() ? 1 : 0)}°`;
  drawMap();
}
function addressStatus() {
  if (G.aiming) return;
  if (DEMO || TEST || sensorOn) setStatus('wait', det.readyMs < 2000 ? (isPutt() ? '퍼터를 대고 잠시 멈추세요' : '어드레스 후 잠시 멈추세요') : (isPutt() ? '퍼터를 대고 5초 멈추세요' : '채를 내리고 5초 멈추세요'));
  else setStatus('', '핸드폰 센서를 연결하세요');
}

// ── 퍼팅 세기 막대: 남은 거리에 맞는 세기(파랑) · 실제 친 세기(금색) ──
const PUTT_MAX = 15;
function puttBar(d, actual) {
  $('puttBar').classList.remove('hide');
  $('pbRec').style.width = Math.min(100, d / PUTT_MAX * 100) + '%';
  $('pbLabel').textContent = d.toFixed(1) + 'm';
  const act = $('pbAct');
  if (actual == null) act.classList.add('hide');
  else { act.classList.remove('hide'); act.style.left = Math.min(100, actual / PUTT_MAX * 100) + '%'; }
}

// ── 샷 ──
function shoot(sh) {
  if (G.mode !== 'address') return;
  G.snap = { ball: [...G.ball], strokes: G.strokes, lie: G.lie, shots: G.shots.length, aim: G.aim, club: G.club };
  G.mode = 'flight'; G.ft = 0; G.cur = null; G.cine = null; G.puttDir = null; G.clean = false;
  G.strokes++; G.prev = [...G.ball]; G.prevLie = G.lie;
  for (const el of ['aimL', 'aimR', 'mull', 'aimMeter']) $(el).classList.add('hide');
  view.setAim(null, null, false);
  view.clearTrail(true);
  const c = clubById(G.club);
  const head = sh.omega * c.R;
  sfx.play('hit', { kind: clubKind(G.club), speed: isPutt() ? Math.round(head * 2) / 2 : Math.round(head / 5) * 5 });
  if (isPutt()) {
    const dir = G.aim + sh.dirDeg * 0.12 * D2R;
    G.res = simulatePutt(G.ball, head, dir, pin3(), G.gr);
    const flat = Math.max(0, (head * 1.5) ** 2 / (2 * SURF.green.roll) - 0.3);
    G.shotInfo = { putt: true, head, dist: distTo(G.ball, G.res.end), flat, want: remain() };
    G.close = closeCall(G.res, remain());
    puttBar(remain(), flat);
    setStatus('', '퍼팅');
    $('pipT').textContent = `${head.toFixed(2)} m/s · ${faceText(sh.dirDeg * 0.12)}`;
  } else {
    view.setPuttGuide(null, 0, 0, false);
    const l = launch(G.club, head, sh.dirDeg, sh.curveDeg, G.aim, LIE_FACTOR[G.lie]);
    G.res = simulate(G.ball, l, G.h.wind, G.gr);
    G.shotInfo = { head, ball: l.ballSpeed, launch: l.launchDeg, spin: Math.round(l.spin), carry: G.res.carry, total: G.res.total, face: sh.curveDeg };
    learnCarry(G.club, G.res.carry / (LIE_FACTOR[G.lie] || 1), head);
    wpush({ e: 'shot', club: G.club, head: +head.toFixed(1), dir: +sh.dirDeg.toFixed(1), curve: +sh.curveDeg.toFixed(1), carry: Math.round(G.res.carry), aim: Math.round((defaultAim() - G.aim) / D2R) });
    G.close = null;
    G.cine = greatShot(G.res) ? cinePlan(G.res) : null;
    view.setBoost(G.cine ? 2 : 1);
    setStatus('', G.cine ? '굿 샷!' : '나이스 스윙');
    $('pipT').textContent = `${head.toFixed(1)} m/s · ${faceText(sh.curveDeg)}`;
  }
  G.shots.push({ from: [...G.ball], path: G.res.path.filter((_, i) => i % 6 === 0).map((p) => p.p) });
  // 갤러리는 공이 처음 땅에 닿을 때 반응한다
  if (!isPutt()) {
    const res = G.res, land = res.path.find((q) => q.t > 0.4 && q.p[1] <= gy(q.p[0], q.p[2]) + 0.12);
    after(land ? land.t : 2, () => { if (G.res === res) shotCrowd(res); });
  }
}
// 들어갈 듯한 퍼팅: 홀 45cm 안을 지나면 { t: 효과 시작, t1: 가장 가까운 때 }
function closeCall(r, want) {
  if (want < 1.5) return null;
  const pin = pin3(); let m = 1e9, k = 0;
  r.path.forEach((q, i) => { const d = distTo(q.p, pin); if (d < m) { m = d; k = i; } });
  if (!r.holed && m > 0.45) return null;
  let j = k; while (j > 0 && distTo(r.path[j].p, pin) < 1) j--;
  return { t: r.path[j].t, t1: r.path[k].t };
}
// 잘 맞은 샷: 그린에 올렸거나, 페어웨이로 제 거리만큼
function greatShot(r) {
  if (r.carry < 50) return false;
  return r.holed || r.rest === 'green' || (r.rest === 'fairway' && r.carry >= myCarry(G.club) * (LIE_FACTOR[G.lie] || 1) * 0.85);
}
// 떨어지는 곳 앞에 세울 카메라 자리 (나무·물을 피해 좌우 중 하나, 없으면 null)
function cinePlan(r) {
  const land = r.path.find((q) => q.t > 0.4 && q.p[1] <= gy(q.p[0], q.p[2]) + 0.12);
  if (!land || land.t < 2.6) return null;
  const e = r.end, dx = e[0] - G.ball[0], dz = e[2] - G.ball[2], l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l;
  let at = null;
  for (const [f, s] of [[8, 4.5], [8, -4.5], [4, 7], [4, -7]]) {
    const x = e[0] + fx * f + fz * s, z = e[2] + fz * f - fx * s, sf = surf(x, z);
    if (sf !== 'ob' && sf !== 'water') { at = [x, gy(x, z) + 1.9, z]; break; }
  }
  return { land: land.t, at, side: G.strokes % 2 ? 1 : -1, cut: false };
}
// 샷 결과 → 갤러리 소리
function shotCrowd(r) {
  if (r.holed) return;                                           // 홀아웃에서 따로
  if (r.rest === 'ob' || r.rest === 'water') return sfx.play('crowd', { type: 'groan' });
  if (r.rest === 'green') return sfx.play('crowd', { type: distTo(r.end, pin3()) < 3 ? 'cheer' : 'clap' });
  if (r.rest === 'fairway' && G.prevLie === 'tee') return sfx.play('crowd', { type: 'clap' });
  if (r.rest === 'bunker') return sfx.play('crowd', { type: 'aww' });
}

function flightStep(dt) {
  const path0 = G.res.path, cl = G.close;
  if (cl && G.ft >= cl.t && G.ft < cl.t1 + 0.15) {   // 들어갈 듯: 숨죽이는 느린 화면 (이미 느린 공은 그대로)
    if (!cl.on) { cl.on = true; $('hush').classList.add('show'); view.cupGlow(true); sfx.heart(); }
    const i = G.flightI || 0, a = path0[Math.max(0, i - 12)], b = path0[i], v = b.t > a.t ? distTo(a.p, b.p) / (b.t - a.t) : 1;
    dt *= Math.max(0.4, Math.min(1, 1 - (v - 0.25) * 0.8));
  } else if (cl && cl.on) hushOff();
  G.ft += dt;
  const path = G.res.path;
  let i = G.flightI || 0;
  while (i < path.length - 1 && path[i + 1].t <= G.ft) { i++; if (i % 2 === 0 && !G.shotInfo.putt && path[i].p[1] > gy(path[i].p[0], path[i].p[2]) + 0.25) view.addTrail(path[i].p); }
  G.flightI = i;
  const p = path[i].p;
  G.cur = p;
  view.setBall(p); view.setFocus(p);
  if (i >= path.length - 1) { G.flightI = 0; landed(); }
}

function hushOff() { if (G.close) G.close.on = false; $('hush').classList.remove('show'); view.cupGlow(false); }
function landed() {
  const r = G.res, close = G.close;
  if (close) { hushOff(); G.close = null; }
  G.mode = 'result';
  const dx = r.end[0] - G.prev[0], dz = r.end[2] - G.prev[2];
  G.shotInfo.side = dx * Math.cos(G.aim) - dz * Math.sin(G.aim);
  showShot();
  let next = 2.8;
  if (r.holed) { view.cupBurst(); G.ball = pin3(); G.snap = null; return holeOut(false); }
  if (r.rest === 'water') {
    G.strokes++;
    banner('해저드', '1벌타 · 들어간 곳 근처에서', { color: 'blue', pre: 'PENALTY' });
    let k = r.path.length - 1;
    while (k > 0 && (r.path[k].p[1] > gy(r.path[k].p[0], r.path[k].p[2]) + 0.05 || surf(r.path[k].p[0], r.path[k].p[2]) === 'water')) k--;
    const q = r.path[k].p, ddx = G.prev[0] - q[0], ddz = G.prev[2] - q[2], L = Math.hypot(ddx, ddz) || 1;
    G.ball = [q[0] + ddx / L * 3, 0, q[2] + ddz / L * 3];
    if (surf(G.ball[0], G.ball[2]) === 'water' && surf(q[0], q[2]) !== 'water') G.ball = [q[0], 0, q[2]];   // 아일랜드 그린: 마지막으로 닿은 마른 땅
    let tries = 0;
    while (surf(G.ball[0], G.ball[2]) === 'water' && tries++ < 40) { G.ball[0] += ddx / L; G.ball[2] += ddz / L; }
    G.ball[1] = gy(G.ball[0], G.ball[2]);
    G.lie = surf(G.ball[0], G.ball[2]);
    next = 3.2;
  } else if (r.rest === 'ob') {
    G.strokes++;
    banner('OB', '1벌타 · 친 자리에서 다시', { color: 'red', pre: 'OUT OF BOUNDS' });
    G.ball = [...G.prev]; G.lie = G.prevLie;
    next = 3.2;
  } else {
    G.ball = [...r.end]; G.ball[1] = gy(G.ball[0], G.ball[2]); G.lie = r.rest;
    if (G.lie === 'green' && remain() <= GIMME) {
      G.snap = null;
      after(0.8, () => { banner('컨시드', `홀까지 ${remain().toFixed(1)}m`, { color: 'gold', pre: 'OK' }); G.strokes++; after(1.6, () => holeOut(true)); });
      return;
    }
    const tot = Math.round(r.total);
    if (G.shotInfo.putt && remain() < 1.5 && G.shotInfo.want > 1.5) sfx.play('crowd', { type: 'aww' });
    if (G.shotInfo.putt && close) banner('아깝다!', `남은 거리 ${remain().toFixed(1)}m`, { color: 'gold', pre: 'SO CLOSE' });
    else if (G.shotInfo.putt) banner('', `남은 거리 ${remain().toFixed(1)}m`);
    else if (G.lie === 'green') banner('온 그린', `홀까지 ${remain().toFixed(1)}m`, { color: 'green', pre: 'ON THE GREEN' });
    else if (G.prevLie === 'tee' && G.lie === 'fairway') banner('나이스 샷', `${tot}m · 페어웨이`, { color: 'green', pre: 'FAIRWAY' });
    else if (G.lie === 'bunker') banner('벙커', `${tot}m`, { color: 'sand', pre: 'BUNKER' });
    else if (G.lie === 'rough') banner('러프', `${tot}m · 남은 거리 ${Math.round(remain())}m`, { color: 'sand' });
    else banner('', `${SURF[G.lie].name} · 남은 거리 ${Math.round(remain())}m`);
  }
  hud();
  after(next - 0.4, hideBanner);
  after(next, toAddress);
}

// 멀리건: 방금 친 샷을 없던 일로
function mulligan() {
  if (G.mode !== 'address' || !G.snap) return;
  const s = G.snap; G.snap = null;
  G.ball = [...s.ball]; G.strokes = s.strokes; G.lie = s.lie; G.shots.length = s.shots;
  view.clearTrail(false); view.setBall(G.ball);
  $('shotBox').classList.add('off');
  banner('멀리건', '한 번 더!', { color: 'blue', pre: 'MULLIGAN' });
  sfx.play('rewind');
  after(1.6, hideBanner);
  G.mode = 'wait';
  after(0.4, toAddress);
}

const SCORE_NAME = { '-3': '알바트로스', '-2': '이글', '-1': '버디', 0: '파', 1: '보기', 2: '더블 보기', 3: '트리플 보기' };
function holeOut(gimme) {
  G.mode = 'holed';
  const d = G.strokes - G.h.par;
  G.scores[G.hi] = G.strokes;
  hud();
  $('puttBar').classList.add('hide'); view.setPuttGuide(null, 0, 0, false); view.showSlope(false);
  const name = SCORE_NAME[d] || (d > 0 ? `+${d}` : `${d}`);
  const color = d < 0 ? 'gold' : d === 0 ? 'green' : '';
  if (!gimme) sfx.play('cup');
  sfx.play('crowd', { type: d < 0 ? 'cheer' : d === 0 ? 'clap' : 'polite' }, gimme ? 0 : 0.3);
  after(gimme ? 0 : 0.25, () => banner(name + (d < 0 ? '!' : ''), `${G.strokes}타 · ${G.h.no}번 홀`, { color, pre: d < 0 ? 'GREAT' : d === 0 ? 'NICE' : '' }));
  after(2.8, () => { hideBanner(); showCard(true); });
  after(6.6, () => {
    showCard(false);
    const lastHole = DEMO ? Math.min(HOLES.length, +(params.get('holes') || 2)) - 1 : HOLES.length - 1;
    if (G.hi < lastHole) startHole(G.hi + 1);
    else if (DEMO) { showCard(true, true); window.__demoDone = true; }
    else endRound();
  });
}

// ── 카메라 ──
const cam = view.camera;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), curLook = new THREE.Vector3();
function camAddress(cut) {
  const b = G.ball, dx = Math.sin(G.aim), dz = Math.cos(G.aim);
  if (isPutt()) {
    const L = Math.min(remain(), 10);
    camPos.set(b[0] - dx * 2.6, b[1] + 1.55, b[2] - dz * 2.6);
    camLook.set(b[0] + dx * L * 0.6, b[1] - 0.4, b[2] + dz * L * 0.6);
  } else {
    camPos.set(b[0] - dx * 4.2, b[1] + 1.75, b[2] - dz * 4.2);
    camLook.set(b[0] + dx * 40, b[1] - 5.0, b[2] + dz * 40);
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
      camPutt(p);
    } else if (G.cine && camCine(p)) {
      // 잘 맞은 샷 시점
    } else if (G.ft > 0.35) {
      const fx = p[0] - G.prev[0], fz = p[2] - G.prev[2], fl = Math.hypot(fx, fz);
      if (fl > 3) {
        const g0 = gy(p[0], p[2]);
        camPos.set(p[0] - fx / fl * 16, Math.max(g0 + 3, p[1] * 0.75 + 5), p[2] - fz / fl * 16);
        camLook.set(p[0] + fx / fl * 20, p[1] * 0.7 + g0 * 0.3, p[2] + fz / fl * 20);
      }
    }
  } else if (G.mode === 'result' || G.mode === 'holed') {
    const p = G.cur || G.ball;
    camLook.set(p[0], p[1], p[2]);
  }
  const k = 1 - Math.exp(-(G.mode === 'flight' ? (G.cine && !G.shotInfo.putt ? 9 : 4.5) : 2.5) * dt);
  cam.position.lerp(camPos, k);
  curLook.lerp(camLook, k);
  cam.lookAt(curLook);
}

// 퍼팅: 공 바로 뒤를 따라가다가, 홀 가까이에서는 옆으로 비켜 공과 홀을 같이 보여 줌
function camPutt(p) {
  if (G.ft < 0.3 || G.shotInfo.want < 1) { camLook.set(p[0], p[1], p[2]); return; }
  if (!G.clean) { G.clean = true; view.setPuttGuide(null, 0, 0, false); view.showSlope(false); }   // 구르는 동안은 안내 표시 숨김
  const pin = pin3(), d = distTo(p, pin);
  if (G.ft < 0.35 || !G.puttDir) G.puttDir = [Math.sin(G.aim), Math.cos(G.aim), 0];
  const D = G.puttDir;
  if (d > 1.6 && !D[2]) { const k = 0.06; D[0] += ((pin[0] - p[0]) / d - D[0]) * k; D[1] += ((pin[2] - p[2]) / d - D[1]) * k; }
  else D[2] = 1;                                   // 홀 근처: 방향 고정
  const a = D[2] ? 0.6 : 0, c = Math.cos(a), s = Math.sin(a), l = Math.hypot(D[0], D[1]) || 1;
  const fx = (D[0] * c + D[1] * s) / l, fz = (D[1] * c - D[0] * s) / l;
  const back = D[2] ? 1.7 : 2.1, up = D[2] ? 0.85 : 1.0;
  camPos.set(p[0] - fx * back, gy(p[0] - fx * back, p[2] - fz * back) + up, p[2] - fz * back);
  const w = D[2] ? (d < 1.6 ? 0.4 : 0) : Math.min(0.25, 1.2 / d);     // 홀 쪽을 조금 더 보기
  camLook.set(p[0] + (pin[0] - p[0]) * w, p[1] + 0.05, p[2] + (pin[2] - p[2]) * w);
}
// 잘 맞은 샷: 낮은 자리에서 뜨는 공 올려다보기 → 옆으로 돌며 따라가기 → 떨어지는 곳에서 맞이하기
function camCine(p) {
  const c = G.cine, fx0 = p[0] - G.prev[0], fz0 = p[2] - G.prev[2], fl = Math.hypot(fx0, fz0);
  if (fl < 3) return false;
  const fx = fx0 / fl, fz = fz0 / fl;
  if (c.at && G.ft > c.land - 1.2) {
    camPos.set(...c.at); camLook.set(p[0], p[1], p[2]);
    if (!c.cut) { c.cut = true; cam.position.copy(camPos); curLook.copy(camLook); }
    return true;
  }
  if (G.ft < 0.95) {
    const b = G.prev;
    camPos.set(b[0] - fx * 3.2 + fz * 1.3 * c.side, b[1] + 0.55, b[2] - fz * 3.2 - fx * 1.3 * c.side);
    camLook.set(p[0], p[1] + 1, p[2]);
    return true;
  }
  const u = Math.min(1, (G.ft - 0.95) / Math.max(1, c.land - 2.4)), a = (0.15 + 0.95 * u * u * (3 - 2 * u)) * c.side, r = 13;
  const bx = fx * Math.cos(a) - fz * Math.sin(a), bz = fz * Math.cos(a) + fx * Math.sin(a), g0 = gy(p[0], p[2]);
  camPos.set(p[0] - bx * r, Math.max(g0 + 3, p[1] + 2.5 - 1.5 * u), p[2] - bz * r);
  camLook.set(p[0] + fx * 5, p[1] - 1.5, p[2] + fz * 5);
  if (!c.chase) { c.chase = true; cam.position.copy(camPos); curLook.copy(camLook); }
  return true;
}

// ── 반투명 채: 어드레스·스윙 동작을 따라 움직임 ──
function clubUpdate() {
  const swingAge = now - G.swingT;
  const show = (G.mode === 'address' && !G.aiming) || ((G.mode === 'flight' || G.mode === 'result') && swingAge < 1.6 && distTo(cam.position.toArray(), G.prev) < 8);
  if (!show) { pipUpdate(false); return view.setClub(null); }
  const a = Math.max(-215, Math.min(200, det.angle));
  const fade = G.mode === 'address' ? 1 : Math.max(0, 1 - Math.max(0, swingAge - 0.9) / 0.7);
  pipUpdate(true);
  view.setClub({ show: true, kind: clubKind(G.club), ball: G.mode === 'address' ? G.ball : G.prev, aim: G.aim, angle: a, face: G.face, speed: G.rate, opacity: fade, time: now });
}

// 작은 화면(정면 스윙 뷰) 자리
function pipUpdate(on) {
  const el = $('pip');
  el.classList.toggle('hide', !on);
  if (!on) return view.setPip(null);
  const r = el.getBoundingClientRect();
  view.setPip({ x: r.left, y: r.top, w: r.width, h: r.height });
}
function faceText(c) {
  if (Math.abs(c) < 1.5) return '페이스 스퀘어';
  return `페이스 ${c > 0 ? '열림' : '닫힘'} ${Math.abs(c).toFixed(0)}°`;
}

// ── 화면 표시 ──
function hud() {
  const h = G.h;
  $('hNo').textContent = h.no; $('hPar').textContent = h.par; $('hLen').textContent = holeLength(h);
  $('hName').textContent = h.name;
  $('hStroke').textContent = G.mode === 'holed' ? G.strokes : G.strokes + 1;
  $('hRemain').textContent = G.lie === 'green' ? remain().toFixed(1) : Math.round(remain());
  $('hLie').textContent = SURF[G.lie] ? SURF[G.lie].name : G.lie;
  $('hLie').className = 'chip lie-' + G.lie;
  const c = clubById(G.club);
  $('club').textContent = c.name; $('clubAbbr').textContent = c.id;
  $('clubCarry').textContent = c.id === 'PT' ? (G.lie === 'green' ? `${remain().toFixed(1)}m` : '-') : `${Math.round(myCarry(c.id) * (LIE_FACTOR[G.lie] || 1))}m`;
  rail();
  let tot = 0; G.scores.forEach((s, i) => { if (s) tot += s - HOLES[i].par; });
  $('total').textContent = tot === 0 ? 'E' : (tot > 0 ? '+' + tot : tot);
  $('total').style.color = tot < 0 ? 'var(--gold)' : tot > 0 ? '#ffb3b5' : '#fff';
  const [wx, wz] = h.wind;
  $('windSp').textContent = Math.hypot(wx, wz).toFixed(1);
  $('windArrow').style.transform = `rotate(${(Math.atan2(wx, wz) - G.aim) / D2R}deg)`;
  drawMap();
}
// 채 목록: 거리 · 추천 · 고른 채
function rail() {
  const el = $('rail');
  if (!el.children.length) {
    for (const c of CLUBS) {
      const b = document.createElement('button');
      b.dataset.id = c.id;
      b.innerHTML = `<b>${c.id}</b><span>${c.name.replace(' 아이언', 'I').replace(' 웨지', '').replace('번 우드', 'W')}</span><i></i>`;
      b.onclick = () => pickClub(c.id);
      el.appendChild(b);
    }
  }
  for (const b of el.children) {
    const c = clubById(b.dataset.id);
    b.className = (c.id === G.club ? 'sel ' : '') + (c.id === G.rec && G.mode === 'address' ? 'rec ' : '') + (allowed(c.id) ? '' : 'off');
    b.querySelector('i').textContent = c.id === 'PT' ? '' : Math.round(myCarry(c.id) * (LIE_FACTOR[G.lie] || 1));
  }
}
setInterval(() => {
  if (!window.__link) { W.ev = []; return; }
  window.__link.watch({ t: Date.now(), hz: W.n, gap: Math.round(W.gap), pgap: Math.round(W.pgap), fps: W.fr, sc: view.scale, fgap: Math.round(W.fgap), step: Math.round(W.step * 10) / 10, pms: Math.round(pose.ms || 0), gpu: W.gpu, px: devicePixelRatio, w: innerWidth, h: innerHeight, vis: document.visibilityState, via: lastSt && lastSt.via, mode: G.mode, chk: !!(check && check.isOpen), st: $('statusT').textContent, mount: localStorage.getItem('golfMount'), flip: localStorage.getItem('golfAimFlip'), low: localStorage.getItem('golfQuality'), pose: pose.status, ev: W.ev });
  W.n = 0; W.gap = 0; W.pgap = 0; W.fr = 0; W.ev = []; W.fgap = 0; W.step = 0; pose.ms = 0;
}, 1000);
// 출발 방향·휨 치우침 보정: 핸드폰을 묶은 각도 때문에 한쪽으로 쏠리므로, 내 실제 스윙 평균을 '똑바로'로 본다
function unbias(sh) {
  if (DEMO || TEST || sh.dirRaw == null) return sh;
  const key = isPutt() ? 'golfBiasP2' : 'golfBias2';
  let b = null; try { b = JSON.parse(localStorage.getItem(key)); } catch (_) {}
  if (!b) b = { d: sh.dirRaw, c: sh.curveRaw, n: 0 };
  const clamp = (v, l) => Math.max(-l, Math.min(l, v));
  const out = { ...sh, dirDeg: clamp(sh.dirRaw - b.d, 15), curveDeg: clamp(sh.curveRaw - b.c, 12) };
  b.n = Math.min(b.n + 1, 12);
  b.d += (sh.dirRaw - b.d) / b.n; b.c += (sh.curveRaw - b.c) / b.n;
  localStorage.setItem(key, JSON.stringify(b));
  wpush({ e: 'bias', d: Math.round(b.d * 10) / 10, c: Math.round(b.c * 10) / 10, raw: Math.round(sh.dirRaw * 10) / 10 });
  return out;
}
function setStatus(dot, text) {
  $('rdot').className = 'dot ' + dot; $('statusT').textContent = text;
  $('status').classList.toggle('ready', dot === 'ok');
}
function banner(t, s, o = {}) {
  $('bT').textContent = t; $('bS').textContent = s || ''; $('bPre').textContent = o.pre || '';
  const b = $('banner');
  b.className = '';
  void b.offsetWidth;                    // 다시 등장 효과
  b.className = 'show' + (o.intro ? ' intro' : '') + (o.color ? ' ' + o.color : '');
}
function hideBanner() { $('banner').classList.remove('show'); }
let toastT = null;
function toast(html) {
  const t = $('toast'); t.innerHTML = html; t.classList.add('show');
  if (toastT) toastT.t = -1;
  toastT = { t: now + 2.4 }; const me = toastT;
  after(2.4, () => { if (toastT === me) t.classList.remove('show'); });
}
function showShot() {
  const s = G.shotInfo;
  $('shotBox').classList.remove('off');
  $('shotNo').textContent = `${G.strokes}타`;
  const side = s.side == null ? '-' : Math.abs(s.side) < (s.putt ? 0.1 : 1) ? '정면' : `${s.side > 0 ? '오른쪽' : '왼쪽'} ${Math.abs(s.side).toFixed(s.putt ? 1 : 0)}m`;
  if (s.putt) {
    $('shotTitle').textContent = '퍼팅';
    $('sBigLbl').textContent = '굴러간 거리';
    $('sCarry').innerHTML = `${s.dist.toFixed(1)}<small>m</small>`;
    $('sTotal').textContent = `${s.want.toFixed(1)} m`; $('sDir').textContent = side;
    $('sBall').textContent = '-'; $('sLaunch').textContent = '-'; $('sSpin').textContent = '-';
    $('sHead').textContent = s.head.toFixed(1) + ' m/s';
    $('sTotal').previousElementSibling.textContent = '목표 거리';
    return;
  }
  $('sTotal').previousElementSibling.textContent = '총 거리';
  $('shotTitle').textContent = clubById(G.club).name;
  $('sBigLbl').textContent = '캐리';
  $('sCarry').innerHTML = `${Math.round(s.carry)}<small>m</small>`;
  $('sTotal').textContent = Math.round(s.total) + ' m';
  $('sBall').textContent = s.ball.toFixed(1) + ' m/s';
  $('sHead').textContent = s.head.toFixed(1) + ' m/s';
  $('sLaunch').textContent = s.launch.toFixed(1) + '°';
  $('sSpin').textContent = s.spin.toLocaleString();
  $('sDir').textContent = side;
}
function showCard(show, final) {
  const c = $('card');
  if (!show) { c.classList.remove('show'); return; }
  // 9홀씩 끊어서 (18홀이면 OUT · IN 두 줄)
  const fmt = (d) => (d === 0 ? 'E' : d > 0 ? '+' + d : String(d));
  let html = '', allP = 0, allD = 0;
  for (let a = 0; a < HOLES.length; a += 9) {
    const part = HOLES.slice(a, a + 9), last = a + 9 >= HOLES.length;
    let r1 = '<tr><th>HOLE</th>', r2 = '<tr><td>PAR</td>', r3 = '<tr><td>SCORE</td>', tP = 0, tS = 0, tD = 0;
    part.forEach((h, k) => {
      const i = a + k, s = G.scores[i], p = h.par; tP += p;
      r1 += `<th>${i + 1}</th>`; r2 += `<td>${p}</td>`;
      const d = s == null ? 0 : s - p;
      const cls = s == null ? '' : d <= -2 ? 's-m2' : d === -1 ? 's-m1' : d === 1 ? 's-p1' : d >= 2 ? 's-p2' : '';
      r3 += `<td><span class="sc ${cls}">${s == null ? '' : s}</span></td>`;
      if (s != null) { tS += s; tD += d; }
    });
    allP += tP; allD += tD;
    const name = HOLES.length > 9 ? (a === 0 ? 'OUT' : 'IN') : 'SUM';
    r1 += `<th>${name}</th>`; r2 += `<td>${tP}</td>`; r3 += `<td>${tS || ''}</td>`;
    if (last) { r1 += '<th>TOTAL</th>'; r2 += `<td>${allP}</td>`; r3 += `<td><b style="color:${allD < 0 ? 'var(--gold)' : '#fff'}">${fmt(allD)}</b></td>`; }
    html += `<table class="half">${r1}</tr>${r2}</tr>${r3}</tr></table>`;
  }
  $('cardT').outerHTML = `<div id="cardT">${html}</div>`;
  c.querySelector('h3').textContent = final ? '라운드 종료' : '스코어카드';
  c.classList.add('show');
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
  g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,.85)';
  for (const s of G.shots) { g.beginPath(); s.path.forEach((p, i) => { const [x, y] = P(p[0], p[2]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
  if (G.mode === 'address' && !isPutt()) {
    const t = aimTarget(); const [x0, y0] = P(G.ball[0], G.ball[2]); const [x1, y1] = P(t[0], t[2]);
    g.setLineDash([7, 6]); g.strokeStyle = '#ffc83d'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.arc(x1, y1, 7, 0, Math.PI * 2); g.stroke();
  }
  const [px, py] = P(G.h.pin[0], G.h.pin[1]);
  g.fillStyle = '#ff4d4f'; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - 18); g.lineTo(px + 12, py - 13.5); g.lineTo(px, py - 9); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - 18); g.stroke();
  const bp = G.mode === 'flight' && G.cur ? G.cur : G.ball;
  const [bx, by] = P(bp[0], bp[2]);
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.arc(bx, by, 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
}

// ── 게임 메뉴 · 라운드 끝 ── (화면 버튼, Esc, 채로 가리키기)
let menuOn = false;
function menuMode(on) {
  menuOn = on;
  $('menu').classList.toggle('show', on); $('ptrLayer').classList.toggle('menu', on);
  if (P.tgt) $(P.tgt).classList.remove('on');
  Object.assign(P, { x: 0.5, y: on ? 0.3 : 0.5, tgt: null, dwell: 0, fired: false }); P.e0 = (P.elev || 0) - (0.5 - P.y) * 40;
  $('aimMeter').classList.toggle('hide', on || !G.aiming || G.mode !== 'address');
}
function openMenu() { if (!menuOn && G.mode !== 'load') menuMode(true); }
function closeMenu() {
  if (!menuOn || G.mode === 'over') return;
  menuMode(false);
  if (G.aiming) { if (G.mode !== 'address') { G.aiming = false; ptrEnd(); } }
  else { det.reset(); if (G.mode === 'address') addressStatus(); }
}
function menuSensor(evs) {                                // 메뉴가 떠 있는 동안 스윙은 무시, 포인터만
  for (const ev of evs) {
    if (!menuOn) return;
    if (ev.type === 'pointer') { if (!G.aiming) { G.aiming = true; ptrStart(ev.elev); } ptrMove(ev); }
    if (ev.type === 'aimEnd' && G.aiming) { G.aiming = false; ptrEnd(); if (G.mode === 'address') addressStatus(); }
  }
}
function endRound() {
  timers = []; G.mode = 'over'; hushOff();
  hideBanner(); $('toast').classList.remove('show');
  for (const id of ['aimL', 'aimR', 'mull', 'aimMeter', 'puttBar', 'status', 'menuBtn']) $(id).classList.add('hide');
  $('poseCard').classList.remove('show'); $('shotBox').classList.add('off');
  view.setAim(null, null, false); view.setPuttGuide(null, 0, 0, false);
  showCard(true, true);
  $('menu').classList.add('end'); menuMode(true);
}
$('menuBtn').onclick = () => openMenu();
$('mGo').onclick = () => closeMenu();
$('mEnd').onclick = () => endRound();
$('mNew').onclick = () => location.reload();
$('mHome').onclick = () => { location.href = './'; };

// ── 조작 (패드 화면 · 키보드) ──
function pickClub(id) {
  if (G.mode !== 'address' || !allowed(id)) return;
  G.aimTouched = false;
  setClub(id);
}
function changeClub(d) {
  if (G.mode !== 'address') return;
  let i = CLUBS.findIndex((c) => c.id === G.club);
  for (let k = 0; k < CLUBS.length; k++) { i = (i + d + CLUBS.length) % CLUBS.length; if (allowed(CLUBS[i].id)) break; }
  pickClub(CLUBS[i].id);
}
function turnAim(d) {
  if (G.mode !== 'address') return;
  G.aim += d * (isPutt() ? 0.5 : 1.5) * D2R; G.aimTouched = true;
  refreshAim(); hud();
}
$('clubPrev').onclick = () => changeClub(-1);
$('clubNext').onclick = () => changeClub(1);
$('aimL').onclick = () => turnAim(1);
$('aimR').onclick = () => turnAim(-1);
$('mull').onclick = () => mulligan();
$('testBtn').onclick = () => { if (G.mode === 'address') testSwing({ dir: (rand() - 0.5) * 5, curve: (rand() - 0.5) * 6, err: (rand() - 0.5) * 16 }); };
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !(check && check.isOpen)) return menuOn ? closeMenu() : openMenu();
  if (menuOn) return;
  if (e.key === 'ArrowLeft') turnAim(1); if (e.key === 'ArrowRight') turnAim(-1);
  if (e.key === 'ArrowUp') changeClub(-1); if (e.key === 'ArrowDown') changeClub(1);
  if (e.key === 'm' || e.key === 'M') mulligan();
});

// ── 시험 신호 (데모 · 시험 스윙) ──
// 목표까지 가려면 헤드 속도가 얼마여야 하는지 거꾸로 찾아, 그 세기의 가짜 센서 신호를 만든다
function planHead(dirDeg, curveDeg, want) {
  let lo = 5, hi = 60;
  for (let k = 0; k < 22; k++) {
    const mid = (lo + hi) / 2;
    const r = simulate(G.ball, launch(G.club, mid, dirDeg, curveDeg, G.aim, LIE_FACTOR[G.lie]), G.h.wind, G.gr, 1 / 60);
    if (r.total < want) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
// 퍼팅: 경사를 읽어 들어가는 방향과 세기를 찾는다
function planPutt(err) {
  const pin = pin3(), base = Math.atan2(pin[0] - G.ball[0], pin[2] - G.ball[2]), d = remain();
  let best = { aim: base, head: Math.sqrt(2 * SURF.green.roll * (d + 0.3)) / 1.5, miss: 1e9 };
  for (let a = -8; a <= 8; a += 0.5) {
    const aim = base + a * D2R;
    let lo = 0.3, hi = 8;
    for (let k = 0; k < 16; k++) {
      const mid = (lo + hi) / 2, r = simulatePutt(G.ball, mid, aim, pin, G.gr, 1 / 60);
      if (r.holed) { lo = hi = mid; break; }
      const e = r.end, along = (e[0] - G.ball[0]) * Math.sin(base) + (e[2] - G.ball[2]) * Math.cos(base);
      if (along < d) lo = mid; else hi = mid;
    }
    const head = (lo + hi) / 2, r = simulatePutt(G.ball, head, aim, pin, G.gr, 1 / 60);
    const miss = r.holed ? 0 : distTo(r.end, pin);
    if (miss < best.miss) best = { aim, head, miss };
    if (miss === 0) break;
  }
  best.head *= 1 + (err || 0) * 0.01;
  return best;
}
function testSwing(o) {
  const c = clubById(G.club);
  let head;
  if (isPutt()) {
    const p = planPutt(o.err);
    head = p.head;
    if (Math.abs(p.aim - G.aim) > 0.002) { G.demoAim = p.aim; }
  } else {
    const t = aimTarget();
    head = Math.min(planHead(o.dir || 0, o.curve || 0, Math.hypot(t[0] - G.ball[0], t[2] - G.ball[2]) + (o.err || 0)), 52);
  }
  const peakDeg = head / c.R * 180 / Math.PI;
  const r = isPutt() ? 0 : 1 / 30;
  let t0 = Math.max(now * 1000 + 50, fakeQ.length ? fakeQ[fakeQ.length - 1][0] + 10 : 0);
  if (G.demoAim != null) {                // 조준 동작: 채를 들어 기울였다가 내림
    const deg = (G.demoAim - G.aim) / D2R;
    const ms = Math.round(Math.min(2600, 500 + Math.abs(deg) / 2.5 * 1000) / 10) * 10;
    const s = fakeAim(t0, Math.sign(deg) * 18 * aimFlip(), ms, rand);
    fakeQ.push(...s); t0 = s[s.length - 1][0] + 10;
  }
  fakeQ.push(...fakeSwing(t0, peakDeg, (o.dir || 0) * r, (o.curve || 0) * r, rand, { putt: isPutt() }));
}
// 데모 대본 (홀마다): 샷은 차례로, 퍼팅은 따로
//  1번 홀: 연습 스윙 → 티샷, 세컨드는 조준을 조금 돌리고 / 2번 홀: 티샷 슬라이스 → 멀리건 → 다시
const DEMO_SCRIPT = [
  { shots: [{ practice: 1, dir: -0.8, curve: 1.8, err: 4 }, { aimDeg: -3, dir: -0.6, curve: 0.9, err: -1 }], putts: [{ err: 0 }] },
  { shots: [{ dir: 5, curve: 10, err: 8, mull: 1 }, { dir: 0.6, curve: -0.8, err: -3 }], putts: [{ err: -30 }, { err: 0 }] },
  { shots: [{ dir: 0.5, curve: 1.2, err: 5 }, { dir: -0.5, curve: 0.6, err: -10 }, { dir: 0.4, curve: -0.5, err: -3 }], putts: [{ err: 0 }] },
];
const demoUse = {};
function demoTurn() {
  const sc = DEMO_SCRIPT[G.hi] || DEMO_SCRIPT[0], key = G.hi + (isPutt() ? 'p' : 's');
  const list = isPutt() ? sc.putts : sc.shots, i = demoUse[key] = (demoUse[key] ?? -1) + 1;
  const o = list[Math.min(i, list.length - 1)];
  let t0 = now * 1000 + 600;
  if (o.practice) {
    fakeQ.push(...fakeSwing(t0, 900, 0, 0, rand, { still: 0 }));
    t0 = fakeQ[fakeQ.length - 1][0] + 600;
  }
  if (o.aimDeg) {
    G.demoAim = G.aim + o.aimDeg * D2R;
    const ms = Math.round((500 + Math.abs(o.aimDeg) / 6 * 1000) / 10) * 10;
    const s = fakeAim(t0, Math.sign(o.aimDeg) * 18 * aimFlip(), 450 + Math.abs(o.aimDeg) * 250, rand);
    fakeQ.push(...s); t0 = s[s.length - 1][0] + 10;
  }
  after(Math.max(0.9, (t0 / 1000) - now), () => {
    if (G.mode !== 'address') return;
    testSwing(o);
    if (o.mull) G.demoMull = true;
  });
}
// 멀리건 동작 (데모): 결과를 본 뒤 채를 들어 두 번 흔들기
function demoMullGesture() {
  // 결과를 본 뒤 채를 앞으로 들어 멀리건 버튼(위)을 가리키고 1초 넘게 멈춤
  fakeQ.push(...fakeAim(now * 1000 + 400, 0, 1500, rand, 15));
}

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
  clubUpdate();
  view.render(now);
  pose.live = !!(check && check.isOpen);
  if (poseOn() && now - camT > 0.06) { camT = now; pose.draw($('camC')); }
}

await view.ready;
const firstHole = Math.max(0, Math.min(HOLES.length - 1, (+params.get('hole') || 1) - 1));   // ?hole=4 로 바로 그 홀부터
bakeFor(firstHole);   // 점검 화면 동안 첫 홀을 미리 굽기
if (params.has('posetest')) pose.setFake(fakeBody(params.get('posetest') === 'bad' ? { rise: 0.04, push: 0.05, bendUp: -12 } : {}));        // 카메라 없이 자세 카드 시험
if (!DEMO && !TEST && !params.has('nocheck')) {
  const demo = params.has('checkdemo') ? { camOn: () => pose.setFake(fakeBody()) } : null;
  check = createCheck({ sfx, pose, courses: COURSES, courseId: COURSE_ID, onStart: () => startHole(firstHole), demo });
  if (lastSt) check.onStatus(lastSt);
  check.open();
} else startHole(firstHole);
window.__ready = true;
window.__g = { G, det, view, cam };
if (TEST) window.__advance = (dt, n = 1) => { for (let i = 0; i < n; i++) step(dt / n); };
if (RECORD || DEMO) $('menuBtn').classList.add('hide');
if (RECORD) {
  window.__advance = (dt, n = 1) => { for (let i = 0; i < n; i++) step(dt / n); };
} else {
  let last = performance.now();
  // 처음 몇 초 동안 화면 속도를 재서, 느리면 가벼운 모드로 다시 연다
  let fpsN = 0, fpsT = 0, scN = 0, scT = 0, scCap = 1, scCapT = 0;
  const lowNow = params.has('low') || localStorage.getItem('golfQuality') === 'low';
  const loop = (t) => {
    const raw = (t - last) / 1000, dt = Math.min(0.05, raw); last = t;
    const t1 = performance.now(); step(dt); W.step = Math.max(W.step, performance.now() - t1); W.fr++; W.fgap = Math.max(W.fgap, raw * 1000);
    // 2초마다 화면 속도를 보고 해상도를 조절 (느리면 낮추고, 넉넉하면 올림)
    if (raw > 0.4) { scN = 0; scT = 0; } else { scN++; scT += raw; }   // 창이 가려졌거나 홀을 여는 중이면 다시 재기
    // 올렸다가 느려지면 그 배율은 1분 동안 다시 안 올림 (왔다 갔다 방지)
    if (scT >= 2) {
      const fps = scN / scT;
      if (fps < 30) { scCap = view.scale * 0.95; scCapT = now + 60; view.setScale(view.scale * 0.88); }
      else if (fps > 44) { const k = view.scale * 1.08; if (now > scCapT || k < scCap) view.setScale(k); }
      scN = 0; scT = 0;
    }
    if (!lowNow && now > 1.5 && fpsT < 5) {
      fpsN++; fpsT += raw;
      if (fpsT >= 5 && fpsN / fpsT < 28) { localStorage.setItem('golfQuality', 'low'); location.reload(); return; }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
