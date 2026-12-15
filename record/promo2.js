// 홍보 영상 만들기: record.js 가 남긴 플레이 장면(frames/)에 자막·타이틀을 입혀 한 장씩 찍고, 합성 음악을 붙인다.
// 실행: node promo.js <플레이 방법 장면 수>   (record.js 실행 로그의 '안내 장면 N 장')
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { mixSfx } = require('./sfxmix.js');

const H = +(process.argv[2] || 0);
const ROOT = path.join(__dirname, '..');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9336, WEB = 8098, W = 1280, FH = 720, FPS = 30;
const OUT = path.join(ROOT, 'demo');
const FR = path.join(__dirname, 'promo2-frames');
const PROFILE = path.join(process.env.TEMP, 'golf-promo2-profile');

// 이 폴더만 보여 주는 작은 서버
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.png': 'image/png' };
const web = http.createServer((q, s) => {
  const p = path.normalize(path.join(ROOT, decodeURIComponent(q.url.split('?')[0])));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(s);
}).listen(WEB, '127.0.0.1');

fs.rmSync(FR, { recursive: true, force: true }); fs.mkdirSync(FR, { recursive: true });
const edge = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check',
  `--window-size=${W + 40},${FH + 140}`, '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--app=about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, seq = 0; const wait = new Map();
// 응답이 15초 넘게 없으면 실패로 보고 다시 시도한다 (창이 가려져 멈추는 경우)
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq; wait.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
  setTimeout(() => { if (wait.has(id)) { wait.delete(id); rej(new Error('timeout ' + method)); } }, 15000);
});
async function retry(fn) { for (let k = 0; ; k++) { try { return await fn(); } catch (e) { if (k >= 4) throw e; console.log('  다시 시도', e.message); await sleep(500); } } }
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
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
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: FH, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${WEB}/record/promo2.html` });
  for (let i = 0; i < 100; i++) { await sleep(200); try { if (await evalJs('!!window.__ready')) break; } catch (_) {} }
  const total = await evalJs('window.TOTAL');
  const n = Math.round(total * FPS);
  console.log('길이', total.toFixed(1), '초 ·', n, '장');
  for (let f = 0; f < n; f++) {
    const r = await retry(async () => { await evalJs(`render(${f / FPS})`); return send('Page.captureScreenshot', { format: 'jpeg', quality: 93, clip: { x: 0, y: 0, width: W, height: FH, scale: 1 } }); });
    fs.writeFileSync(path.join(FR, String(f).padStart(5, '0') + '.jpg'), Buffer.from(r.data, 'base64'));
    if (f % 300 === 0) console.log(' ', (f / FPS).toFixed(0), '초');
  }
  // 효과음: 게임이 흘러가는 장면에서 그 시각의 소리를 놓는다 (장면이 막 시작될 때 직전 0.6초 안의 소리는 앞당겨 넣음)
  const { log } = JSON.parse(fs.readFileSync(path.join(__dirname, 'sfx-log-promo2-play.json'), 'utf8'));
  const sfx = [];
  let prev = null;
  for (let t = 0; t < total; t += 1 / 240) {
    const cur = await evalJs(`gAt(${t})`);
    if (prev && prev.i === cur.i && cur.g > prev.g && cur.g - prev.g < 0.05) {
      for (const e of log) if (e.t > prev.g && e.t <= cur.g) sfx.push({ ...e, t });
    } else if (!prev || cur.g !== prev.g) {
      for (const e of log) if (e.name === 'crowd' && e.t > cur.g - 0.6 && e.t <= cur.g) sfx.push({ ...e, t, skip: cur.g - e.t });
    }
    prev = cur;
  }
  console.log('효과음', sfx.length, '개');
  edge.kill(); web.close();

  const wav = path.join(__dirname, 'promo2-music.wav');
  execFileSync('node', [path.join(__dirname, 'music.js'), String(total), wav], { stdio: 'inherit' });
  const sfxWav = path.join(__dirname, 'promo2-sfx.wav');
  await mixSfx(sfx, total, sfxWav, 0.9);
  const mixWav = path.join(__dirname, 'promo2-mix.wav');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-i', sfxWav, '-filter_complex', '[0]volume=0.6[m];[1]volume=1.0[s];[m][s]amix=inputs=2:normalize=0,alimiter=limit=0.95', mixWav], { stdio: 'inherit' });
  const out = path.join(OUT, 'promo2.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(FR, '%05d.jpg'), '-i', mixWav,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], { stdio: 'inherit' });
  console.log('완료', out);
  process.exit(0);
})().catch((e) => { console.error(e); edge.kill(); web.close(); process.exit(1); });
