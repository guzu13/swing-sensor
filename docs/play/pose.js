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

// 판정 기준 = 프로 스윙 585개(GolfDB 뒤쪽 옆모습 영상, CC BY-NC 4.0)를 같은 포즈 모델·같은 식으로 잰 분포
//   good: 프로 10~90% 구간, warn: 5~95% 구간을 조금 넓힌 것. 밖이면 '고쳐요'.
//   (뽑은 방법: tools/golfdb_pose.py → tools/golfdb_stats.py, 결과 tools/golfdb-stats.txt)
const PRO = {
  head: { good: [-13, 9], warn: [-17, 13], show: '프로 -13~+9cm' },
  keep: { good: [-11, 7], warn: [-15, 11], show: '프로 -7~+11°' },     // 값 표시 부호가 반대(-는 일어남)라 범위도 뒤집어 보여 줌
  push: { good: [-6, 7], warn: [-10, 10], show: '프로 -6~+7cm' },
  bend: { good: [16, 28], warn: [12, 32], show: '프로 16~28°' },
  flex: { good: [7, 25], warn: [4, 30], show: '프로 7~25°' },
  turn: { good: [0.3, 9], warn: [0.2, 9], show: '' },
  tall: { good: [-99, 22], warn: [-99, 27], show: '프로 22° 이하' },
};
// 퍼팅은 자료가 없어 일반 기준
const PUTT = { head: { good: [-99, 2], warn: [-99, 4], show: '기준 2cm 이하' }, body: { good: [-99, 2], warn: [-99, 4], show: '기준 2cm 이하' } };
function grade(x, t) {
  const [g0, g1] = t.good, [w0, w1] = t.warn;
  if (x >= g0 && x <= g1) return { lv: 0, sev: 0, dir: 0 };
  const dir = x > g1 ? 1 : -1;
  const over = dir > 0 ? (x - g1) / (w1 - g1 || 1) : (g0 - x) / (g0 - w0 || 1);
  return { lv: over <= 1 ? 1 : 2, sev: over, dir };
}
// 가장 먼저 고칠 한 가지 + 연습법
const COACH = {
  keep: { t: '척추각 지키기', d: '엉덩이 뒤에 의자를 두고, 임팩트까지 엉덩이가 의자에 닿은 채로 빈 스윙 10번' },
  push: { t: '엉덩이는 뒤에', d: '엉덩이 뒤에 의자를 두고, 임팩트까지 엉덩이가 의자에 닿은 채로 빈 스윙 10번' },
  head: { t: '머리 높이 지키기', d: '공 뒤 바닥 한 점을 임팩트가 지나갈 때까지 보고 있기. 하프 스윙부터' },
  bend: { t: '어드레스 다시 잡기', d: '채를 허벅지 앞에 대고, 엉덩이를 뒤로 빼며 고관절에서 숙이기. 팔은 어깨 아래로 툭' },
  flex: { t: '무릎은 살짝만', d: '무릎은 앉는 느낌이 아니라 "살짝 풀기". 체중은 발 앞쪽 가운데' },
  turn: { t: '끝까지 돌기', d: '피니시에서 배꼽이 목표를 보게, 오른발 뒤꿈치 들고 3초 버티기' },
  tall: { t: '피니시에서 일어서기', d: '피니시에서 몸을 세우고 3초 버티기. 버틸 수 있는 세기로만' },
  body: { t: '하체 고정', d: '무릎을 살짝 조이고 어깨만 시계추처럼. 1m 퍼팅 10번' },
};
// 같은 연습법이 겹치면(척추각·골반) 한 번만
function finishResult(rows, putt) {
  const bad = rows.filter((r) => r.lv).sort((a, b) => b.sev - a.sev);
  const top = bad[0];
  const focus = top ? { ...COACH[top.id], why: top.tip } : null;
  const score = Math.round(100 * rows.filter((r) => !r.lv).length / rows.length);
  return { rows, focus, score, putt };
}

export function createPose() {
  let video = null, stream = null, lm = null, running = false, lastT = -1;
  const buf = [];                 // { t, p: 관절[] } 최근 8초
  let status = 'off';            // off · loading · on · error
  const listeners = [];
  const set = (s, msg) => { status = s; listeners.forEach((f) => f(s, msg)); };
  const shots = {};               // 장면 그림 (어드레스·임팩트·피니시)
  const marks = {};
  let fake = null;                // 시험용 가짜 관절 흐름 (t → 관절[])
  // 게임 중에는 카메라 그림만 모아 두고, 스윙이 끝난 뒤 필요한 장면만 분석한다 (분석이 무거워 화면이 끊기지 않게)
  const frames = [];              // { t, c: canvas } 최근 10초
  let tsc = 0;                    // 분석기에 넣는 시각 (늘 커져야 함)

  async function start() {
    if (running || status === 'loading') return;
    set('loading');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, zoom: true }, audio: false });
      // 배율 조절이 되는 카메라면 가장 넓게
      const tr = stream.getVideoTracks()[0], cap = tr.getCapabilities ? tr.getCapabilities() : {};
      if (cap.zoom && cap.zoom.min != null) await tr.applyConstraints({ advanced: [{ zoom: cap.zoom.min }] }).catch(() => {});
      const st = tr.getSettings ? tr.getSettings() : {};
      api.camInfo = { w: st.width, h: st.height, zoom: cap.zoom ? st.zoom : null };
      video = document.createElement('video');
      video.playsInline = true; video.muted = true; video.srcObject = stream;
      await video.play();
      const vision = await import(`${CDN}/vision_bundle.mjs`);
      const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      const opts = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1 });
      try { lm = await vision.PoseLandmarker.createFromOptions(files, opts('GPU')); }
      catch (_) { lm = await vision.PoseLandmarker.createFromOptions(files, opts('CPU')); }
      try { detect(video, performance.now()); } catch (_) {}     // 첫 분석은 오래 걸려서 미리 한 번 (켤 때만 멈칫)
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
  function detect(src, t) {
    const t0 = performance.now();
    tsc = Math.max(tsc + 1, Math.round(t0));
    const r = lm.detectForVideo(src, tsc);
    api.ms = Math.max(api.ms || 0, performance.now() - t0);
    return r.landmarks && r.landmarks[0];
  }
  // 1초에 12번 카메라 그림 저장. live(점검 화면)일 때만 바로 분석
  function loop() {
    if (!running) return;
    const now = performance.now();
    if (video && video.readyState >= 2 && now - lastT > 80) {
      lastT = now;
      const old = frames.length && now - frames[0].t > 10000 ? frames.shift().c : null;
      const c = old || document.createElement('canvas');
      c.width = 320; c.height = Math.round(320 * (video.videoHeight || 480) / (video.videoWidth || 640));
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      frames.push({ t: now, c });
      if (api.live) { try { push(now, detect(video, now)); } catch (_) {} }
    }
    setTimeout(loop, 20);
  }
  function push(t, p) {
    const f = p ? { t, p: p.map((q) => ({ x: q.x, y: q.y, v: q.visibility ?? 1 })) } : { t, p: null };
    let i = buf.length; while (i && buf[i - 1].t > t) i--;
    buf.splice(i, 0, f);
    while (buf.length && buf[buf.length - 1].t - buf[0].t > 10000) buf.shift();
  }
  const frameAt = (t) => { let b = null; for (const f of frames) if (!b || Math.abs(f.t - t) < Math.abs(b.t - t)) b = f; return b; };
  // 스윙 뒤: 어드레스~임팩트 사이 몇 장 + 피니시만 골라 분석 (한 장씩 쉬어 가며)
  async function process() {
    if (fake || !lm) return;
    const a = marks.address, i = marks.impact, f = marks.finish;
    const want = [a];
    for (let k = 1; k < 8; k++) want.push(a + (i - a) * k / 8);
    want.push(i, f);
    const pick = [...new Set(want.map(frameAt).filter(Boolean))].sort((x, y) => x.t - y.t);
    for (const fr of pick) {
      if (buf.some((b) => b.t === fr.t)) continue;
      await new Promise((r) => setTimeout(r, 30));
      try { push(fr.t, detect(fr.c, fr.t)); } catch (_) {}
    }
  }
  const latest = () => (fake ? { t: performance.now(), p: fake(fakeU(performance.now())) } : buf[buf.length - 1]);
  // 몸 전체(머리~발목)가 화면 안에 보이는지
  function fullBody() {
    const f = latest();
    if (!f || !f.p) return { ok: false, msg: '사람이 안 보여요' };
    const seen = (i) => f.p[i].v >= 0.5 && f.p[i].x > 0.02 && f.p[i].x < 0.98 && f.p[i].y > 0.02 && f.p[i].y < 0.98;
    // 옆모습은 한쪽 관절이 가려지기 쉬워서 좌우 중 하나만 보이면 됨
    const out = !seen(NOSE) || !(seen(LS) || seen(RS)) || !(seen(LH) || seen(RH)) || !(seen(LA) || seen(RA));
    if (out) {
      const head = seen(NOSE), feet = seen(LA) || seen(RA);
      if (head && !feet) return { ok: false, msg: f.p[NOSE].y > 0.25 ? '발이 안 보여요 · 화면을 앞으로 숙이기' : '발이 안 보여요 · 뒤로 두 걸음' };
      if (!head && feet) return { ok: false, msg: '머리가 안 보여요 · 화면을 뒤로 젖히기' };
      return { ok: false, msg: '머리부터 발끝까지 보이게 뒤로' };
    }
    const h = Math.max(f.p[LA].y, f.p[RA].y) - f.p[NOSE].y;
    if (h < 0.45) return { ok: false, msg: '조금 더 가까이' };
    return { ok: true, msg: '좋아요' };
  }
  // 시험용 가짜: 시각 t 를 스윙 진행도 u 로 (0 어드레스, 1 임팩트, 1.6 피니시)
  const fakeU = (t) => {
    const a = marks.address ?? t, i = marks.impact;
    if (i == null) return marks.address == null ? 0 : -Math.min(1, (t - a) / 700);   // 음수 = 백스윙 (카메라 창 움직임용)
    if (t <= i) return (t - a) / Math.max(1, i - a);
    return 1 + (t - i) / 1000;
  };
  const at = (t) => {
    if (fake) return fake(fakeU(t));
    let best = null;
    for (const f of buf) if (f.p && (!best || Math.abs(f.t - t) < Math.abs(best.t - t))) best = f;
    return best && Math.abs(best.t - t) < 400 ? best.p : null;
  };

  // 장면 찍기: 카메라 그림 + 뼈대 (세로로 잘라 몸 위주)
  function snap(p, t) {
    const c = document.createElement('canvas'); c.width = 120; c.height = 150;
    const g = c.getContext('2d');
    g.fillStyle = '#0b1712'; g.fillRect(0, 0, c.width, c.height);
    let cx = 0.5;
    if (p) cx = (p[LH].x + p[RH].x) / 2;
    const src = (t != null && frameAt(t)) ? frameAt(t).c : video;
    const vw = src ? (src.videoWidth || src.width) : 640, vh = src ? (src.videoHeight || src.height) : 480;
    const sw = vh * 0.8, sx = Math.max(0, Math.min(vw - sw, cx * vw - sw / 2));
    if (src) g.drawImage(src, sx, 0, sw, vh, 0, 0, c.width, c.height);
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
    if (f && f.p && (api.live || fake)) drawBones(g, f.p, (x) => (1 - x) * W, (y) => y * H, 2.5);
  }

  // t: 실제 그 동작이 있었던 시각 (센서 신호가 늦게 와도 맞게)
  function mark(kind, t = performance.now()) {
    marks[kind] = t;
    if (kind === 'address') { delete marks.impact; delete marks.end; delete marks.finish; delete shots.address; delete shots.impact; delete shots.finish; }
    if (kind === 'impact' && marks.address != null) marks.address = Math.max(marks.address, t - 2500);   // 오래 기다렸다 치면 직전 모습을 어드레스로
    if (kind !== 'end') return Promise.resolve();
    return new Promise((res) => setTimeout(async () => {
      marks.finish = t + 350;
      if (marks.address != null && marks.impact != null) {
        await process();
        shots.address = snap(at(marks.address), marks.address);
        shots.impact = snap(at(marks.impact), marks.impact);
        shots.finish = snap(at(marks.finish), marks.finish);
      }
      res();
    }, Math.max(0, t + 400 - performance.now())));
  }

  // 지표 계산 (목표 쪽에서 본 옆모습). putt: 퍼팅
  function analyze({ putt = false } = {}) {
    if (marks.address == null || marks.impact == null) return null;
    // 가로세로 비율 보정 (카메라 4:3 이면 x 를 4/3 배) — 각도가 틀어지지 않게
    const asp = fake || !video || !video.videoHeight ? 1 : video.videoWidth / video.videoHeight;
    const sq = (p) => p && p.map((q) => ({ x: q.x * asp, y: q.y, v: q.v }));
    const p0 = sq(at(marks.address)), pi = sq(at(marks.impact)), pf = sq(at(marks.finish ?? marks.impact + 600));
    if (!p0 || !pi) return null;
    const hip = (p) => mid(p[LH], p[RH]), sh = (p) => mid(p[LS], p[RS]);
    const torso = Math.hypot(sh(p0).x - hip(p0).x, sh(p0).y - hip(p0).y) || 0.15;
    const cm = (d) => d / torso * TORSO_CM;
    const fwd = Math.sign(p0[NOSE].x - sh(p0).x) || 1;           // 공 쪽 (화면 x 방향)
    // 상체 숙임: 골반→어깨 선이 세로에서 공 쪽으로 기운 각도
    const bend = (p) => Math.atan2((sh(p).x - hip(p).x) * fwd, hip(p).y - sh(p).y) * 180 / Math.PI;
    const seq = (fake ? [0, 0.25, 0.5, 0.75, 1].map((u) => fake(u)) : buf.filter((f) => f.p && f.t >= marks.address && f.t <= marks.impact).map((f) => f.p)).map(sq);
    let up = 0, down = 0, side = 0;
    for (const p of seq) {
      const dy = cm(p0[NOSE].y - p[NOSE].y);                      // + 들림
      up = Math.max(up, dy); down = Math.max(down, -dy);
      side = Math.max(side, Math.abs(cm(p[NOSE].x - p0[NOSE].x)));
    }
    const rows = [];
    const add = (id, k, v, x, t, fix) => { const g = grade(x, t); rows.push({ id, k, v, lv: g.lv, sev: g.sev, pro: t.show, tip: g.lv ? fix(g.dir) : '' }); };
    if (putt) {
      add('head', '머리 고정', `${Math.max(up, down).toFixed(0)}cm`, Math.max(up, down), PUTT.head, () => '머리가 움직였어요');
      const move = Math.max(side, Math.abs(cm(hip(pi).x - hip(p0).x)));
      add('body', '몸 고정', `${move.toFixed(0)}cm`, move, PUTT.body, () => '몸이 흔들렸어요');
      return { ...finishResult(rows, true), shots: { ...shots } };
    }
    // 1) 머리: 프로도 다운스윙에서 조금 내려간다. 들리는 것과 많이 내려가는 것만 본다
    const headV = up >= down ? up : -down;
    add('head', '머리 높이', `${headV >= 0 ? '+' : ''}${headV.toFixed(0)}cm`, headV, PRO.head, (d) => (d > 0 ? '머리가 들렸어요' : '머리가 많이 숙여졌어요'));
    // 2) 척추각 유지 (얼리 익스텐션): 어드레스 숙임 - 임팩트 숙임
    const b0 = bend(p0), bi = bend(pi), keep = b0 - bi;
    add('keep', '척추각 유지', `${keep >= 0 ? '-' : '+'}${Math.abs(keep).toFixed(0)}°`, keep, PRO.keep, (d) => (d > 0 ? '임팩트 때 상체가 일어났어요' : '상체가 더 숙여졌어요'));
    // 3) 골반 밀림 (배치기)
    const push = cm((hip(pi).x - hip(p0).x) * fwd);
    add('push', '골반 위치', `${push >= 0 ? '+' : ''}${push.toFixed(0)}cm`, push, PRO.push, (d) => (d > 0 ? '골반이 공 쪽으로 나왔어요' : '골반이 뒤로 빠졌어요'));
    // 4) 어드레스 숙임 · 무릎
    const knee = (h, k, a) => { const v1 = [h.x - k.x, h.y - k.y], v2 = [a.x - k.x, a.y - k.y]; return Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1)))) * 180 / Math.PI; };
    const flex = 180 - (knee(p0[LH], p0[LK], p0[LA]) + knee(p0[RH], p0[RK], p0[RA])) / 2;
    add('bend', '어드레스 숙임', `${b0.toFixed(0)}°`, b0, PRO.bend, (d) => (d > 0 ? '상체가 많이 숙여졌어요' : '상체가 서 있어요'));
    add('flex', '무릎 굽힘', `${flex.toFixed(0)}°`, flex, PRO.flex, (d) => (d > 0 ? '무릎이 많이 굽었어요' : '무릎이 펴져 있어요'));
    // 5) 피니시: 다 돌았는지 (어깨가 넓게 보임) · 일어섰는지
    if (pf) {
      const turn = Math.abs(pf[LS].x - pf[RS].x) / torso;
      add('turn', '피니시 회전', turn >= 0.3 ? '다 돎' : '덜 돎', turn, PRO.turn, () => '몸이 덜 돌았어요');
      add('tall', '피니시 자세', `${bend(pf).toFixed(0)}°`, bend(pf), PRO.tall, () => '피니시에서 상체가 숙여져 있어요');
    }
    return { ...finishResult(rows, false), shots: { ...shots } };
  }

  const api = {
    ms: 0, live: true,
    start, stop, draw, mark, analyze, fullBody,
    get status() { return status; },
    onStatus(f) { listeners.push(f); },
    // 시험용: 가짜 관절 흐름 넣기
    setFake(fn) { fake = fn; set(fn ? 'on' : 'off'); },
  };
  return api;
}

// 시험용 가짜 스윙 (목표 쪽에서 본 오른손잡이 옆모습, 공은 화면 오른쪽): u 0 어드레스 → 1 임팩트 → 1.6 피니시
export function fakeBody(opt = {}) {
  const { rise = -0.01, push = 0.01, bendUp = 0, putt = false } = opt;
  return (u) => {
    const k = Math.max(0, Math.min(1, u)), f = putt ? 0 : Math.max(0, Math.min(1, (u - 1) / 0.3));
    const P = [];
    for (let i = 0; i < 33; i++) P.push({ x: 0.5, y: 0.5, v: 1 });
    const hx = 0.46 + push * k, hy = 0.55;
    // 상체 숙임: 어드레스 35° → 임팩트 33° → 피니시 거의 섬
    const ang = (22 - 2 * k - 14 * f + bendUp * k) * Math.PI / 180, L = 0.25;
    const sx = hx + Math.sin(ang) * L, sy = hy - Math.cos(ang) * L - rise * k;
    const sw = 0.02 + 0.16 * f;                            // 피니시에서 가슴이 카메라 쪽으로 → 어깨 넓게
    P[NOSE] = { x: sx + 0.05 * Math.cos(f * 1.4), y: sy - 0.06, v: 1 };
    P[LS] = { x: sx - sw / 2, y: sy, v: 1 }; P[RS] = { x: sx + sw / 2, y: sy + 0.005, v: 1 };
    P[LH] = { x: hx - 0.01 - 0.04 * f, y: hy, v: 1 }; P[RH] = { x: hx + 0.01 + 0.04 * f, y: hy, v: 1 };
    P[LK] = { x: hx + 0.03, y: 0.73, v: 1 }; P[RK] = { x: hx + 0.03, y: 0.73, v: 1 };
    P[LA] = { x: hx + 0.01, y: 0.92, v: 1 }; P[RA] = { x: hx + 0.01, y: 0.92, v: 1 };
    P[13] = { x: sx + 0.05, y: sy + 0.12, v: 1 }; P[14] = { x: sx + 0.06, y: sy + 0.12, v: 1 };
    P[LW] = { x: sx + 0.07, y: sy + 0.24, v: 1 }; P[RW] = { x: sx + 0.07, y: sy + 0.25, v: 1 };
    if (u < 0 && !putt) {                         // 백스윙: 손이 뒤로·위로
      const b = -u, wx = sx + 0.07 - 0.17 * b, wy = sy + 0.24 - 0.3 * b;
      P[LW] = { x: wx, y: wy, v: 1 }; P[RW] = { x: wx + 0.01, y: wy + 0.01, v: 1 };
      P[13] = { x: (sx + wx) / 2 + 0.03, y: (sy + wy) / 2 + 0.03, v: 1 }; P[14] = { x: (sx + wx) / 2 + 0.04, y: (sy + wy) / 2 + 0.04, v: 1 };
    }
    return P;
  };
}
