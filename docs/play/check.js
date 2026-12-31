// 라운드 시작 전 장비 점검: ① 센서 연결 ② 채 방향 ③ 시험 스윙 ④ 카메라(선택) ⑤ 설정·코스
import { SwingDetector } from './swing.js?v=12311700';

const D2R = Math.PI / 180;
export function createCheck({ sfx, pose, courses, courseId, onStart, demo = null }) {
  const el = document.getElementById('check');
  const S = { conn: false, code: '----', rate: 0, n: 0, t0: performance.now(), down: false, flat: false, tilt: false, swings: [], cam: 'skip', open: false };
  const det = new SwingDetector();
  const again = !demo && localStorage.getItem('golfChecked') === '1';
  let tiltWant = 1;                       // 오른쪽으로 기울이기 → 조준이 오른쪽으로 가야 함

  el.innerHTML = `
    <div class="ck panel">
      <div class="ckHd"><span class="kick">ROUND SETUP <small style="opacity:.5;letter-spacing:1px">v${window.LINK_VER || '?'}</small></span><h2>장비 점검</h2></div>
      <div class="ckGrid">
        <section id="ck1"><b class="n">1</b><h4>센서 연결</h4><p id="ck1t"></p><i class="st"></i></section>
        <section id="ck2"><b class="n">2</b><h4>채 방향</h4><p id="ck2t"></p>
          <div class="steps"><span id="ck2a">채 내리기</span><span id="ck2b">화면 쪽으로 수평 들기</span><span id="ck2c">채끝으로 오른쪽 가리키기</span></div><i class="st"></i></section>
        <section id="ck3"><b class="n">3</b><h4>시험 스윙</h4><p id="ck3t"></p><div id="ck3v" class="num"></div><i class="st"></i></section>
        <section id="ck4"><b class="n">4</b><h4>카메라 <small>선택 · 패드를 목표 쪽에</small></h4>
          <canvas id="ckCam" width="240" height="180"></canvas><p id="ck4t"></p>
          <div class="row"><button class="btn" id="ckCamOn">카메라 켜기</button><button class="btn ghost" id="ckCamOff">안 쓰기</button></div><i class="st"></i></section>
        <section id="ck5"><b class="n">5</b><h4>코스 · 설정</h4>
          <div class="row" id="ckCourse"></div>
          <label><input type="checkbox" id="ckMount"> 핸드폰 거꾸로 묶음</label>
          <label><input type="checkbox" id="ckFlip"> 포인터 좌우 반대로</label>
          <label><input type="checkbox" id="ckLefty"> 왼손잡이</label>
          <label><input type="checkbox" id="ckSnd"> 소리</label></section>
      </div>
      <div class="ckFt"><span id="ckMsg"></span><button class="btn ghost" id="ckHome">홈으로</button><button class="btn" id="ckSkip">점검 건너뛰기</button><button class="btn go" id="ckGo">라운드 시작 ▶</button></div>
    </div>`;
  const $ = (id) => document.getElementById(id);
  // 코스 고르기
  for (const [id, c] of Object.entries(courses)) {
    const b = document.createElement('button');
    b.className = 'btn chip' + (id === courseId ? ' on' : ''); b.textContent = c.name;
    b.onclick = () => { if (id === courseId) return; localStorage.setItem('golfCourse', id); const u = new URL(location.href); u.searchParams.set('course', id); location.href = u; };
    $('ckCourse').appendChild(b);
  }
  $('ckMount').checked = localStorage.getItem('golfMount') === '1';
  $('ckMount').onchange = () => localStorage.setItem('golfMount', $('ckMount').checked ? '1' : '0');
  $('ckFlip').checked = localStorage.getItem('golfPtrFlip') === '1';
  $('ckFlip').onchange = () => localStorage.setItem('golfPtrFlip', $('ckFlip').checked ? '1' : '0');
  $('ckLefty').checked = localStorage.getItem('golfLefty') === '1';
  $('ckLefty').onchange = () => localStorage.setItem('golfLefty', $('ckLefty').checked ? '1' : '0');
  $('ckSnd').checked = !sfx.muted;
  $('ckSnd').onchange = () => sfx.setMuted(!$('ckSnd').checked);
  S.cam = localStorage.getItem('golfCam') === '1' ? 'want' : 'skip';
  $('ckCamOn').onclick = () => { localStorage.setItem('golfCam', '1'); S.cam = 'want'; pose.start(); };
  $('ckCamOff').onclick = () => { localStorage.setItem('golfCam', '0'); S.cam = 'skip'; pose.stop(); };
  if (demo) S.cam = 'skip';
  if (S.cam === 'want') pose.start();
  $('ckHome').onclick = () => { location.href = './'; };
  $('ckSkip').onclick = () => finish();
  $('ckGo').onclick = () => finish();

  function finish() {
    localStorage.setItem('golfChecked', '1');
    S.open = false; el.classList.remove('show');
    onStart();
  }
  const flip = () => (localStorage.getItem('golfAimFlip') === '1' ? -1 : 1);

  function onSample(s, raw = s) {
    S.n++;
    if (!S.open) return;
    const G = Math.hypot(s[7], s[8], s[9]) || 9.8, gy = s[8] / G;
    const mag = Math.hypot(s[4], s[5], s[6]);
    // 채를 내렸는데 '위'로 잡히면 핸드폰을 거꾸로 묶은 것 → 뒤집기
    if (!S.down && mag < 40 && Math.abs(gy) > 0.7) {
      S.downT = (S.downT || 0) + 1;
      if (S.downT > 40) {
        if (gy < 0) { const f = localStorage.getItem('golfMount') !== '1'; localStorage.setItem('golfMount', f ? '1' : '0'); $('ckMount').checked = f; S.mounted = true; }
        S.down = true;
      }
    } else if (!S.down) S.downT = 0;
    if (S.down && Math.abs(gy) < 0.25) S.flat = true;
    // 수평으로 든 채 오른쪽으로 돌리면, 세로축 둘레로 돈 각도를 모아 포인터 좌우를 맞춘다
    if (S.flat && !S.tilt) {
      if (Math.abs(gy) < 0.4) {
        const w = (s[4] * s[7] + s[5] * s[8] + s[6] * s[9]) / G;
        const dt = S.lastT ? Math.min(0.05, (s[0] - S.lastT) / 1000) : 0;
        S.yaw = (S.yaw || 0) + (Math.abs(w) < 3 ? 0 : w * dt);
        if (Math.abs(S.yaw) > 20) {
          const f = S.yaw < 0;                       // 오른쪽으로 돌렸는데 - 로 잡히면 반대
          localStorage.setItem('golfPtrFlip', f ? '1' : '0'); $('ckFlip').checked = f; S.flipped = f;
          S.tilt = true;
        }
      } else S.yaw = 0;
    }
    S.lastT = s[0];
    for (const ev of det.push(s)) {
      if (ev.type === 'practice' || ev.type === 'impact') S.swings.push({ peak: ev.peak, axes: ev.axes });
    }
  }
  function onStatus(st) { if (demo) return; S.conn = st.sensor > 0; S.code = st.code || '----'; S.online = st.online; }

  function mark(id, state, text) {
    const sec = $(id); sec.className = state;
    if (text != null) $(id + 't').innerHTML = text;
  }
  function tick() {
    if (!S.open) return;
    const now = performance.now();
    if (!demo && now - S.t0 > 1000) { S.rate = S.n / ((now - S.t0) / 1000); S.n = 0; S.t0 = now; }
    // 1
    mark('ck1', S.conn ? (S.rate > 20 ? 'ok' : 'wait') : 'todo',
      S.conn ? `연결됨 · 신호 <b>${Math.round(S.rate)}</b>회/초${S.rate > 0 && S.rate < 20 ? ' (느려요: 핸드폰 화면을 켜 두세요)' : ''}` : `핸드폰 <b>sensor</b> 페이지에서 코드 <b class="code">${S.code}</b> 입력`);
    // 2
    for (const [k, v] of [['ck2a', S.down], ['ck2b', S.flat], ['ck2c', S.tilt]]) $(k).className = v ? 'ok' : '';
    mark('ck2', S.tilt ? 'ok' : S.conn ? 'wait' : 'todo', S.tilt ? (S.flipped || S.mounted ? '방향 자동으로 맞춤' : '방향 확인') : !S.down ? '채를 어드레스처럼 내려 보세요' : !S.flat ? '채를 화면 쪽으로 수평이 되게 들어 보세요' : '채끝으로 화면 오른쪽을 가리켜 보세요');
    // 3
    const sw = S.swings.slice(-2);
    mark('ck3', sw.length >= 2 ? 'ok' : S.conn ? 'wait' : 'todo', sw.length >= 2 ? '좋아요' : `빈 스윙 ${2 - sw.length}번 더`);
    $('ck3v').innerHTML = sw.map((w) => `${(w.peak * D2R * 1.1).toFixed(1)}<small>m/s</small>`).join(' · ');
    if (sw.length && sw[sw.length - 1].peak * D2R * 1.1 < 12) $('ck3t').innerHTML = '스윙이 약하게 잡혀요: 핸드폰을 샤프트에 단단히';
    // 4
    const cs = pose.status;
    if (S.cam === 'skip') mark('ck4', 'skip', '안 씀 (자세 분석 없이)');
    else if (cs === 'loading') mark('ck4', 'wait', '카메라 준비 중…');
    else if (cs === 'error') mark('ck4', 'todo', '카메라를 켜지 못했어요');
    else if (cs !== 'on') mark('ck4', 'wait', '카메라 준비 중…');
    else if (cs === 'on') { const fb = pose.fullBody(); mark('ck4', fb.ok ? 'ok' : 'wait', fb.ok ? '옆모습 전신 보임 · 자세 분석 켜짐' : fb.msg); }
    if (S.cam === 'want' && cs !== 'off') pose.draw($('ckCam'));
    const ready = S.conn && S.tilt && sw.length >= 2;
    $('ckGo').disabled = !(ready || again);
    $('ckMsg').textContent = ready ? '준비 완료!' : again ? '지난번 점검을 통과했어요' : '1~3을 마치면 시작할 수 있어요';
    if (!demo) requestAnimationFrame(tick);
  }

  // 시연: 시간 t(초)에 맞춰 점검이 차례로 통과되는 모습 (?checkdemo)
  if (demo) {
    const press = (id) => { const b = $(id); b.classList.add('press'); setTimeout(() => b.classList.remove('press'), 250); };
    const done = new Set();
    const once = (k, t, at, f) => { if (t >= at && !done.has(k)) { done.add(k); f(); } };
    window.__ckStep = (t) => {
      S.code = '5558';
      once('conn', t, 2, () => { S.conn = true; S.rate = 98; });
      if (S.conn) S.rate = 96 + Math.round(4 * Math.sin(t * 3));
      once('down', t, 3.6, () => (S.down = true));
      once('flat', t, 5.0, () => (S.flat = true));
      once('tilt', t, 6.4, () => (S.tilt = true));
      once('sw1', t, 8.0, () => S.swings.push({ peak: 31.4 / 1.1 / D2R }));
      once('sw2', t, 9.8, () => S.swings.push({ peak: 33.2 / 1.1 / D2R }));
      once('cam', t, 11.2, () => { press('ckCamOn'); S.cam = 'want'; });
      once('camOn', t, 12.6, () => demo.camOn());
      once('go', t, 15.6, () => press('ckGo'));
      once('fin', t, 16.0, () => finish());
      tick();
    };
  }

  return {
    open() { S.open = true; el.classList.add('show'); tick(); },
    get isOpen() { return S.open; },
    onSample, onStatus,
  };
}
