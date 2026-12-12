// 카메라 자세 분석 (MediaPipe 포즈, 영상은 이 기기 안에서만 처리하고 어디에도 보내지 않음)
// 카메라 = 패드 = 목표 방향(스크린 자리). 그래서 골퍼는 옆모습으로 잡힌다 (목표 쪽에서 본 모습).
// 흐름: start() 로 카메라 켜기 → 센서가 mark('address'|'impact'|'end') 를 알려 주면
//       그 순간 장면을 찍어 두고, 끝나면 analyze() 가 지표를 계산한다.
// 화면 좌표: 카메라 원본. 공(가슴) 쪽이 화면 어느 쪽인지는 어드레스 때 코 위치로 스스로 판단한다.

const VER = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
// 관절 번호
const NOSE = 0, LS = 11, RS = 12, LW = 15, RW = 16, LH = 23, RH = 24, LA = 27, RA = 28;
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [0, 11], [0, 12]];
const TORSO_CM = 50;             // 골반~어깨 길이를 50cm 로 보고 거리 환산 (대략)
const LK = 25, RK = 26;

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
    const seen = (i) => f.p[i].v >= 0.5 && f.p[i].x > 0.02 && f.p[i].x < 0.98 && f.p[i].y > 0.02 && f.p[i].y < 0.98;
    // 옆모습은 한쪽 관절이 가려지기 쉬워서 좌우 중 하나만 보이면 됨
    const out = !seen(NOSE) || !(seen(LS) || seen(RS)) || !(seen(LH) || seen(RH)) || !(seen(LA) || seen(RA));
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

  // 지표 계산 (목표 쪽에서 본 옆모습). putt: 퍼팅
  function analyze({ putt = false } = {}) {
    if (marks.address == null || marks.impact == null) return null;
    const p0 = at(marks.address), pi = at(marks.impact), pf = at(marks.finish ?? marks.impact + 600);
    if (!p0 || !pi) return null;
    const hip = (p) => mid(p[LH], p[RH]), sh = (p) => mid(p[LS], p[RS]);
    const torso = Math.hypot(sh(p0).x - hip(p0).x, sh(p0).y - hip(p0).y) || 0.15;
    const cm = (d) => d / torso * TORSO_CM;
    const fwd = Math.sign(p0[NOSE].x - sh(p0).x) || 1;           // 공 쪽 (화면 x 방향)
    // 상체 숙임: 골반→어깨 선이 세로에서 공 쪽으로 기운 각도
    const bend = (p) => Math.atan2((sh(p).x - hip(p).x) * fwd, hip(p).y - sh(p).y) * 180 / Math.PI;
    const rows = [];
    const seq = fake ? [0, 0.25, 0.5, 0.75, 1].map((u) => fake(u)) : buf.filter((f) => f.p && f.t >= marks.address && f.t <= marks.impact).map((f) => f.p);
    // 1) 머리 높이: 어드레스 대비 임팩트까지 가장 많이 들리거나 내려간 정도
    let up = 0, down = 0, side = 0;
    for (const p of seq) {
      const dy = cm(p0[NOSE].y - p[NOSE].y);                      // + 들림
      up = Math.max(up, dy); down = Math.max(down, -dy);
      side = Math.max(side, Math.abs(cm(p[NOSE].x - p0[NOSE].x)));
    }
    const headLim = putt ? 2 : 6;
    const head = up >= down ? up : -down;
    rows.push({ k: '머리 높이', v: `${head >= 0 ? '+' : ''}${head.toFixed(0)}cm`, ok: Math.abs(head) <= headLim,
      tip: head > headLim ? '머리가 들렸어요: 공을 끝까지 보세요' : head < -headLim ? '머리가 내려갔어요' : '' });
    if (putt) {
      const move = Math.max(side, Math.abs(cm(hip(pi).x - hip(p0).x)));
      rows.push({ k: '몸 고정', v: `${move.toFixed(0)}cm`, ok: move <= 2, tip: move <= 2 ? '' : '몸이 흔들렸어요' });
      return { rows, shots: { ...shots } };
    }
    // 2) 척추각 유지: 임팩트 때 상체가 일어났는지
    const b0 = bend(p0), bi = bend(pi), keep = b0 - bi;
    rows.push({ k: '척추각 유지', v: `${keep >= 0 ? '-' : '+'}${Math.abs(keep).toFixed(0)}°`, ok: Math.abs(keep) <= 8,
      tip: keep > 8 ? '임팩트 때 상체가 일어났어요' : keep < -8 ? '상체가 더 숙여졌어요' : '' });
    // 3) 골반 밀림(배치기): 임팩트 때 골반이 공 쪽으로 나온 거리
    const push = cm((hip(pi).x - hip(p0).x) * fwd);
    rows.push({ k: '골반 위치', v: `${push >= 0 ? '+' : ''}${push.toFixed(0)}cm`, ok: push <= 6,
      tip: push > 6 ? '골반이 공 쪽으로 나왔어요 (엉덩이를 뒤에 두세요)' : '' });
    // 4) 어드레스: 상체 숙임 · 무릎 굽힘
    const knee = (h, k, a) => { const v1 = [h.x - k.x, h.y - k.y], v2 = [a.x - k.x, a.y - k.y]; return Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1)))) * 180 / Math.PI; };
    const kv = (knee(p0[LH], p0[LK], p0[LA]) + knee(p0[RH], p0[RK], p0[RA])) / 2, flex = 180 - kv;
    const addrOk = b0 >= 25 && b0 <= 50 && flex >= 10 && flex <= 40;
    rows.push({ k: '어드레스', v: `숙임 ${b0.toFixed(0)}° · 무릎 ${flex.toFixed(0)}°`, ok: addrOk,
      tip: b0 < 25 ? '상체를 조금 더 숙여요' : b0 > 50 ? '상체가 너무 숙여졌어요' : flex < 10 ? '무릎을 살짝 굽혀요' : flex > 40 ? '무릎을 덜 굽혀요' : '' });
    // 5) 피니시: 몸이 목표(카메라)를 보도록 끝까지 돌았는지 — 어깨가 넓게 보이면 정면으로 돈 것
    if (pf) {
      const turn = Math.abs(pf[LS].x - pf[RS].x) / torso;
      const tall = bend(pf);
      rows.push({ k: '피니시', v: turn >= 0.55 ? '목표 보기 ✓' : '덜 돌았어요', ok: turn >= 0.55 && tall < 25,
        tip: turn < 0.55 ? '가슴이 목표를 볼 때까지 끝까지 돌아요' : tall >= 25 ? '피니시에서 일어서서 균형 잡아요' : '' });
    }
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

// 시험용 가짜 스윙 (목표 쪽에서 본 오른손잡이 옆모습, 공은 화면 오른쪽): u 0 어드레스 → 1 임팩트 → 1.6 피니시
export function fakeBody(opt = {}) {
  const { rise = 0.01, push = 0.015 } = opt;
  return (u) => {
    const k = Math.max(0, Math.min(1, u)), f = Math.max(0, Math.min(1, (u - 1) / 0.3));
    const P = [];
    for (let i = 0; i < 33; i++) P.push({ x: 0.5, y: 0.5, v: 1 });
    const hx = 0.46 + push * k, hy = 0.55;
    // 상체 숙임: 어드레스 35° → 임팩트 33° → 피니시 거의 섬
    const ang = (35 - 2 * k - 28 * f) * Math.PI / 180, L = 0.25;
    const sx = hx + Math.sin(ang) * L, sy = hy - Math.cos(ang) * L - rise * k;
    const sw = 0.02 + 0.16 * f;                            // 피니시에서 가슴이 카메라 쪽으로 → 어깨 넓게
    P[NOSE] = { x: sx + 0.05 * Math.cos(f * 1.4), y: sy - 0.06, v: 1 };
    P[LS] = { x: sx - sw / 2, y: sy, v: 1 }; P[RS] = { x: sx + sw / 2, y: sy + 0.005, v: 1 };
    P[LH] = { x: hx - 0.01 - 0.04 * f, y: hy, v: 1 }; P[RH] = { x: hx + 0.01 + 0.04 * f, y: hy, v: 1 };
    P[LK] = { x: hx + 0.05, y: 0.73, v: 1 }; P[RK] = { x: hx + 0.05, y: 0.73, v: 1 };
    P[LA] = { x: hx + 0.01, y: 0.92, v: 1 }; P[RA] = { x: hx + 0.01, y: 0.92, v: 1 };
    P[13] = { x: sx + 0.05, y: sy + 0.12, v: 1 }; P[14] = { x: sx + 0.06, y: sy + 0.12, v: 1 };
    P[LW] = { x: sx + 0.07, y: sy + 0.24, v: 1 }; P[RW] = { x: sx + 0.07, y: sy + 0.25, v: 1 };
    return P;
  };
}
