// 데모 영상 자동 녹화: Edge 를 원격 조종해 게임 시간을 한 칸씩 넘기며 화면을 찍고 ffmpeg 로 합친다.
// 실행: node record.js   (server.js 가 http://localhost:8080 에서 켜져 있어야 함)
const { spawn, execFileSync } = require('child_process');
const { mixSfx } = require('./sfxmix.js');
const fs = require('fs');
const path = require('path');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333, W = 1280, H = 720, FPS = 30;
// 선택: --hole=4 (그 홀부터) --holes=4 (그 홀까지) --no-howto (안내 장면 빼기) --out=hole4.mp4
const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const HOLE = +(ARG.hole || 1), HOLES = +(ARG.holes || 2), OUTNAME = ARG.out || 'play-demo.mp4';
const OUT = path.join(__dirname, '..', 'demo');
const FR = path.join(__dirname, ARG.out ? 'frames-' + path.parse(ARG.out).name : 'frames');   // 따로 녹화하면 홍보용 장면을 지우지 않게
const PROFILE = path.join(process.env.TEMP, 'golf-rec-profile');

fs.rmSync(FR, { recursive: true, force: true }); fs.mkdirSync(FR, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const edge = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check',
  `--window-size=${W + 40},${H + 140}`, '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--app=about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, seq = 0; const wait = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; wait.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}
let frame = 0;
async function shot(copies = 1) {
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 93, clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  const buf = Buffer.from(r.data, 'base64');
  for (let i = 0; i < copies; i++) fs.writeFileSync(path.join(FR, String(frame++).padStart(5, '0') + '.jpg'), buf);
}
async function go(url) {
  await send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) { await sleep(200); try { if (await evalJs('document.readyState') === 'complete') break; } catch (_) {} }
}

(async () => {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); } catch (_) {}
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

  // 1) 플레이 방법 3장
  if (!ARG['no-howto']) await go('http://localhost:8080/howto.html?record');
  await sleep(800);
  for (let k = 0; k < (ARG['no-howto'] ? 0 : 4); k++) {
    await evalJs(`show(${k})`);
    const t0 = Date.now();
    while (Date.now() - t0 < 500) { await shot(1); }          // 넘어가는 장면
    await sleep(100);
    await shot(FPS * 3.2);                                        // 3.2초 머무름
  }
  console.log('안내 장면', frame, '장');
  const HF = frame;

  // 2) 실제 플레이 (게임 시간을 1/30초씩 넘김)
  await go(`http://localhost:8080/play.html?record&hole=${HOLE}&holes=${HOLES}${ARG.pose ? '&posetest' : ''}${ARG.course ? '&course=' + ARG.course : ''}`);
  for (let i = 0; i < 900; i++) { if (await evalJs('!!window.__ready')) break; await sleep(200); }
  await sleep(500);
  let done = 0, n = 0;
  const MAXS = +(ARG.max || 160);
  while (n < FPS * MAXS) {
    await evalJs(`__advance(${1 / FPS}, 4)`);
    await shot(1); n++;
    if (!done && await evalJs('!!window.__demoDone')) done = n;
    if (done && n - done > FPS * 3) break;
    if (n % 150 === 0) console.log('플레이', (n / FPS).toFixed(0), '초');
  }
  console.log('총', frame, '장');
  // 효과음: 게임 시간 g 의 장면은 (H-1)/30 + g 초에 나온다
  const log = await evalJs('window.__sfx.log');
  fs.writeFileSync(path.join(__dirname, ARG.out ? 'sfx-log-' + path.parse(ARG.out).name + '.json' : 'sfx-log.json'), JSON.stringify({ H: HF, log }));
  edge.kill();
  const wav = path.join(__dirname, 'demo-sfx.wav');
  await mixSfx(log.map((e) => ({ ...e, t: e.t + (HF - 1) / FPS })), frame / FPS + 0.5, wav);

  const out = path.join(OUT, OUTNAME);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(FR, '%05d.jpg'), '-i', wav,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', out], { stdio: 'inherit' });
  console.log('완료', out);
  process.exit(0);
})().catch((e) => { console.error(e); edge.kill(); process.exit(1); });
