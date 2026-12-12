// 장비 점검 시연 영상: 점검 화면 시간을 한 칸씩 넘기며 찍고, 라운드 시작 뒤 몇 초를 실시간으로 찍는다.
// 실행: node record.js   (server.js 가 http://localhost:8080 에서 켜져 있어야 함)
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333, W = 1280, H = 720, FPS = 30;
// 선택: --hole=4 (그 홀부터) --holes=4 (그 홀까지) --no-howto (안내 장면 빼기) --out=hole4.mp4
const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const HOLE = +(ARG.hole || 1), HOLES = +(ARG.holes || 2), OUTNAME = ARG.out || 'check-demo.mp4';
const OUT = path.join(__dirname, '..', 'demo');
const FR = path.join(__dirname, 'frames-check');   // 따로 녹화하면 홍보용 장면을 지우지 않게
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
  await go('http://localhost:8080/play.html?checkdemo&course=southcape');
  for (let i = 0; i < 300; i++) { if (await evalJs('!!window.__ckStep')) break; await sleep(200); }
  await evalJs("localStorage.setItem('golfMute','1')");
  await sleep(1500);
  for (let n = 0; n <= FPS * 16; n++) { await evalJs(`__ckStep(${n / FPS})`); await shot(1); }
  // 라운드 시작 뒤: 실시간 5초
  const t0 = Date.now();
  while (frame < FPS * 16 + FPS * 5) {
    const want = FPS * 16 + Math.floor((Date.now() - t0) / 1000 * FPS);
    const k = Math.max(1, want - frame + 1);
    await shot(k);
  }
  console.log('총', frame, '장');
  edge.kill();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(FR, '%05d.jpg'),
    '-c:v', 'libx264', '-crf', '24', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(OUT, OUTNAME)]);
  console.log('완료', path.join(OUT, OUTNAME));
  process.exit(0);
})().catch((e) => { console.error(e); edge.kill(); process.exit(1); });
