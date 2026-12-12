// 정면 카메라 자세 분석 (MediaPipe 포즈, 영상은 이 기기 안에서만 처리하고 어디에도 보내지 않음)
// 흐름: start() 로 카메라 켜기 → 센서가 mark('address'|'impact'|'end') 를 알려 주면
//       그 순간 장면을 찍어 두고, 끝나면 analyze() 가 몇 가지 지표를 계산한다.
// 화면 좌표: 카메라 원본(좌우 반전 안 함). 오른손잡이는 몸 왼쪽 = 화면 오른쪽 = 목표 방향.

const VER = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
// 관절 번호
const NOSE = 0, LS = 11, RS = 12, LW = 15, RW = 16, LH = 23, RH = 24, LA = 27, RA = 28;
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [0, 11], [0, 12]];
const SHOULDER_CM = 40;          // 어깨 너비를 40cm 로 보고 거리 환산 (대략)

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function createPose() {
  let video = null, stream = null, lm = null, running = false, lastT = -1;
  const buf = [];                 // { t, p: 관절[] } 최근 8초
  let status = 'off';            // off · loading · on · error
  const listeners = [];
  const set = (s, msg) => { status = s; listeners.forEach((f) => f(s, msg)); };
  const shots = {};               // 장면 그림 (어드레스·임팩트·피니시)
  const marks = {};
  let fake = null;                // 시험용 가짜 관절 흐름 (t → 관절[])

  async function start() {
    if (running || status === 'loading') return;
    set('loading');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      video = document.createElement('video');
      video.playsInline = true; video.muted = true; video.srcObject = stream;
      await video.play();
      const vision = await import(`${CDN}/vision_bundle.mjs`);
      const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      const opts = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1 });
      try { lm = await vision.PoseLandmarker.createFromOptions(files, opts('GPU')); }
      catch (_) { lm = await vision.PoseLandmarker.createFromOptions(files, opts('CPU')); }
      running = true; set('on');
      loop();
    } catch (e) {
      stop();
      set('error', e && e.name === 'NotAllowedError' ? '카메라 권한이 필요해요' : e && e.name === 'NotFoundError' ? '카메라가 없어요' : '카메라를 켜지 못했어요');
    }
  }
  function stop() {
    running = false;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; video = null;
    if (status !== 'error') set('off');
  }
  // 1초에 15번쯤만 분석 (게임 화면이 버벅이지 않게)
  function loop() {
    if (!running) return;
    const now = performance.now();
    if (video && video.readyState >= 2 && now - lastT > 66) {
      lastT = now;
      try {
        const r = lm.detectForVideo(video, now);
        push(now, r.landmarks && r.landmarks[0]);
      } catch (_) {}
    }
    requestAnimationFrame(loop);
  }
  function push(t, p) {
    if (!p) { buf.push({ t, p: null }); }
    else buf.push({ t, p: p.map((q) => ({ x: q.x, y: q.y, v: q.visibility ?? 1 })) });
    while (buf.length && t - buf[0].t > 8000) buf.shift();
  }
  const latest = () => (fake ? { t: performance.now(), p: fake(fakeU(performance.now())) } : buf[buf.length - 1]);
  // 몸 전체(머리~발목)가 화면 안에 보이는지
  function fullBody() {
    const f = latest();
    if (!f || !f.p) return { ok: false, msg: '사람이 안 보여요' };
    const need = [NOSE, LS, RS, LH, RH, LA, RA];
    const out = need.some((i) => f.p[i].v < 0.5 || f.p[i].x < 0.02 || f.p[i].x > 0.98 || f.p[i].y < 0.02 || f.p[i].y > 0.98);
    if (out) return { ok: false, msg: '머리부터 발끝까지 보이게' };
    const h = Math.max(f.p[LA].y, f.p[RA].y) - f.p[NOSE].y;
    if (h < 0.45) return { ok: false, msg: '조금 더 가까이' };
    return { ok: true, msg: '좋아요' };
  }
  // 시험용 가짜: 시각 t 를 스윙 진행도 u 로 (0 어드레스, 1 임팩트, 1.6 피니시)
  const fakeU = (t) => {
    const a = marks.address ?? t, i = marks.impact;
    if (i == null || t <= i) return i == null ? 0 : (t - a) / Math.max(1, i - a);
    return 1 + (t - i) / 1000;
  };
  const at = (t) => {
    if (fake) return fake(fakeU(t));
    let best = null;
    for (const f of buf) if (f.p && (!best || Math.abs(f.t - t) < Math.abs(best.t - t))) best = f;
    return best && Math.abs(best.t - t) < 400 ? best.p : null;
  };

  // 장면 찍기: 카메라 그림 + 뼈대 (세로로 잘라 몸 위주)
  function snap(p) {
    const c = document.createElement('canvas'); c.width = 120; c.height = 150;
    const g = c.getContext('2d');
    g.fillStyle = '#0b1712'; g.fillRect(0, 0, c.width, c.height);
    let cx = 0.5;
    if (p) cx = (p[LH].x + p[RH].x) / 2;
    const vw = video ? video.videoWidth : 640, vh = video ? video.videoHeight : 480;
    const sw = vh * 0.8, sx = Math.max(0, Math.min(vw - sw, cx * vw - sw / 2));
    if (video) g.drawImage(video, sx, 0, sw, vh, 0, 0, c.width, c.height);
    if (p) drawBones(g, p, (x) => (x * vw - sx) / sw * c.width, (y) => y * c.height, 2);
    return c;
  }
  function drawBones(g, p, X, Y, w) {
    g.lineWidth = w; g.lineCap = 'round'; g.strokeStyle = 'rgba(79,216,255,.95)';
    for (const [a, b] of BONES) { if (p[a].v < 0.4 || p[b].v < 0.4) continue; g.beginPath(); g.moveTo(X(p[a].x), Y(p[a].y)); g.lineTo(X(p[b].x), Y(p[b].y)); g.stroke(); }
    g.fillStyle = '#ffc83d';
    for (const i of [NOSE, LW, RW, LH, RH]) { if (p[i].v < 0.4) continue; g.beginPath(); g.arc(X(p[i].x), Y(p[i].y), w * 1.4, 0, 7); g.fill(); }
  }
  // 미리보기 그리기 (게임 화면 구석의 작은 창)
  function draw(canvas) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    g.fillStyle = '#0b1712'; g.fillRect(0, 0, W, H);
    if (video && video.videoWidth) {
      // 거울처럼 보이게 좌우 반전해서 그림 (분석 좌표는 그대로)
      g.save(); g.translate(W, 0); g.scale(-1, 1); g.drawImage(video, 0, 0, W, H); g.restore();
    }
    const f = latest();
    if (f && f.p) drawBones(g, f.p, (x) => (1 - x) * W, (y) => y * H, 2.5);
  }

  function mark(kind) {
    const t = performance.now();
    marks[kind] = t;
    if (kind === 'address') { delete marks.impact; delete marks.end; delete shots.impact; delete shots.finish; }
    if (kind === 'address') shots.address = snap(at(t));
    if (kind === 'impact') shots.impact = snap(at(t));
    if (kind === 'end') setTimeout(() => { marks.finish = performance.now(); shots.finish = snap(at(marks.finish)); }, 350);
  }

  // 지표 계산. lefty: 왼손잡이, putt: 퍼팅
  function analyze({ lefty = false, putt = false } = {}) {
    if (marks.address == null || marks.impact == null) return null;
    const dirT = lefty ? -1 : 1;                       // 목표 방향 (화면 x)
    const p0 = at(marks.address), pi = at(marks.impact), pf = at(marks.finish ?? marks.impact + 600);
    if (!p0 || !pi) return null;
    const shW = Math.abs(p0[LS].x - p0[RS].x) || 0.1, cm = (dx) => dx / shW * SHOULDER_CM;
    const hip0 = mid(p0[LH], p0[RH]), sh0 = mid(p0[LS], p0[RS]);
    const rows = [];
    // 1) 머리 흔들림: 어드레스부터 임팩트까지 코가 옆으로 가장 많이 간 거리
    let sway = 0;
    const src = fake ? null : buf.filter((f) => f.p && f.t >= marks.address && f.t <= marks.impact);
    const seq = src ? src.map((f) => f.p) : [0, 0.25, 0.5, 0.75, 1].map((u) => fake(u));
    for (const p of seq) sway = Math.max(sway, Math.abs(cm(p[NOSE].x - p0[NOSE].x)));
    const swayLim = putt ? 2 : 8;
    rows.push({ k: '머리 고정', v: `${sway.toFixed(0)}cm`, ok: sway <= swayLim, tip: sway <= swayLim ? '' : '머리가 많이 움직였어요' });
    if (putt) {
      const hipMove = Math.abs(cm(mid(pi[LH], pi[RH]).x - hip0.x));
      rows.push({ k: '몸 고정', v: `${hipMove.toFixed(0)}cm`, ok: hipMove <= 2, tip: hipMove <= 2 ? '' : '하체가 흔들렸어요' });
      return { rows, shots: { ...shots } };
    }
    // 2) 체중 이동: 임팩트 때 골반이 목표 쪽으로 간 거리
    const slide = cm((mid(pi[LH], pi[RH]).x - hip0.x) * dirT);
    rows.push({ k: '체중 이동', v: `${slide >= 0 ? '+' : ''}${slide.toFixed(0)}cm`, ok: slide >= 2 && slide <= 18,
      tip: slide < 2 ? '임팩트 때 왼쪽으로 체중을 더 실어요' : slide > 18 ? '골반이 너무 밀렸어요' : '' });
    // 3) 척추 기울기 (임팩트): 목표 반대쪽으로 살짝 기울어야 좋음
    const hipI = mid(pi[LH], pi[RH]), shI = mid(pi[LS], pi[RS]);
    const tilt = Math.atan2(-(shI.x - hipI.x) * dirT, hipI.y - shI.y) * 180 / Math.PI;
    rows.push({ k: '척추 기울기', v: `${tilt.toFixed(0)}°`, ok: tilt >= 3 && tilt <= 25, tip: tilt < 3 ? '상체가 목표 쪽으로 덮였어요' : tilt > 25 ? '상체가 뒤로 많이 누웠어요' : '' });
    // 4) 피니시 균형: 골반이 앞발 위에 섰는지
    if (pf) {
      const lead = lefty ? pf[RA] : pf[LA], trail = lefty ? pf[LA] : pf[RA];
      const stance = Math.abs(lead.x - trail.x) || shW;
      const over = ((mid(pf[LH], pf[RH]).x - trail.x) * dirT) / stance;   // 0 뒷발 ~ 1 앞발
      rows.push({ k: '피니시', v: `${Math.round(Math.max(0, Math.min(1.2, over)) * 100)}%`, ok: over >= 0.6, tip: over >= 0.6 ? '' : '피니시에서 앞발로 끝까지 올라서요' });
    }
    // 5) 스탠스 너비 (어드레스, 어깨 대비)
    const st = Math.abs(p0[LA].x - p0[RA].x) / shW;
    rows.push({ k: '스탠스', v: `어깨의 ${st.toFixed(1)}배`, ok: st >= 0.9 && st <= 1.7, tip: st < 0.9 ? '발을 조금 더 벌려요' : st > 1.7 ? '발을 조금 좁혀요' : '' });
    return { rows, shots: { ...shots } };
  }

  return {
    start, stop, draw, mark, analyze, fullBody,
    get status() { return status; },
    onStatus(f) { listeners.push(f); },
    // 시험용: 가짜 관절 흐름 넣기
    setFake(fn) { fake = fn; set(fn ? 'on' : 'off'); },
  };
}

// 시험용 가짜 스윙 (오른손잡이 정면): 0 어드레스 → 1 임팩트 → 1.6 피니시
export function fakeBody(opt = {}) {
  const { sway = 0.01, slide = 0.04, tilt = 0.03 } = opt;
  return (u) => {
    const k = Math.max(0, Math.min(1, u)), f = Math.max(0, Math.min(1, (u - 1) / 0.6));
    const P = [];
    for (let i = 0; i < 33; i++) P.push({ x: 0.5, y: 0.5, v: 1 });
    const hx = 0.5 + slide * k + 0.05 * f, sx = hx - tilt * k + 0.04 * f;
    P[NOSE] = { x: sx + sway * Math.sin(k * Math.PI), y: 0.18, v: 1 };
    P[LS] = { x: sx + 0.07, y: 0.3, v: 1 }; P[RS] = { x: sx - 0.07, y: 0.3, v: 1 };
    P[LH] = { x: hx + 0.05, y: 0.55, v: 1 }; P[RH] = { x: hx - 0.05, y: 0.55, v: 1 };
    P[LA] = { x: 0.58, y: 0.92, v: 1 }; P[RA] = { x: 0.42, y: 0.92, v: 1 };
    P[13] = { x: sx + 0.06, y: 0.42, v: 1 }; P[14] = { x: sx - 0.06, y: 0.42, v: 1 };
    P[LW] = { x: 0.5, y: 0.55, v: 1 }; P[RW] = { x: 0.5, y: 0.56, v: 1 };
    P[25] = { x: hx + 0.05, y: 0.74, v: 1 }; P[26] = { x: hx - 0.05, y: 0.74, v: 1 };
    return P;
  };
}
