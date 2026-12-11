// 골프 스윙 센서 중계 서버 (외부 패키지 없음)
// 핸드폰(센서) → 이 서버 → 패드(화면). 같은 와이파이 안에서만 오간다.
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = 8443;
const PUB = path.join(__dirname, 'docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serveFile(req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('없음'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}

const server = https.createServer({
  key: fs.readFileSync(path.join(__dirname, 'cert', 'key.pem')),
  cert: fs.readFileSync(path.join(__dirname, 'cert', 'cert.pem')),
}, serveFile);
// 이 PC 에서만 열리는 http (PC 브라우저 확인용)
const local = http.createServer(serveFile);

// ── 최소 WebSocket ──
const clients = new Set();

function onUpgrade(req, socket) {
  if (req.url.split('?')[0] !== '/ws') return socket.destroy();
  const key = req.headers['sec-websocket-key'];
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const role = new URL(req.url, 'https://x').searchParams.get('role') || 'view';
  const client = { socket, role, buf: Buffer.alloc(0) };
  clients.add(client);
  status();

  socket.on('data', (chunk) => {
    client.buf = Buffer.concat([client.buf, chunk]);
    let frame;
    while ((frame = readFrame(client))) {
      if (frame.op === 0x8) { socket.end(); return; }          // 닫기
      if (frame.op === 0x9) { socket.write(makeFrame(frame.data, 0xA)); continue; } // ping
      if (frame.op === 0x1) relay(client, frame.data.toString('utf8'));
    }
  });
  const drop = () => { if (clients.delete(client)) status(); };
  socket.on('close', drop);
  socket.on('error', drop);
}
server.on('upgrade', onUpgrade);
local.on('upgrade', onUpgrade);

function readFrame(c) {
  const b = c.buf;
  if (b.length < 2) return null;
  const op = b[0] & 0x0f;
  const masked = (b[1] & 0x80) !== 0;
  let len = b[1] & 0x7f, off = 2;
  if (len === 126) { if (b.length < 4) return null; len = b.readUInt16BE(2); off = 4; }
  else if (len === 127) { if (b.length < 10) return null; len = Number(b.readBigUInt64BE(2)); off = 10; }
  const maskOff = off; if (masked) off += 4;
  if (b.length < off + len) return null;
  const data = Buffer.from(b.subarray(off, off + len));
  if (masked) for (let i = 0; i < len; i++) data[i] ^= b[maskOff + (i & 3)];
  c.buf = b.subarray(off + len);
  return { op, data };
}

function makeFrame(data, op = 0x1) {
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | op, n]);
  else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, payload]);
}

// 센서가 보낸 것은 화면들에게, 화면이 보낸 것(명령)은 센서들에게
function relay(from, text) {
  const to = from.role === 'sensor' ? 'view' : 'sensor';
  const f = makeFrame(text);
  for (const c of clients) if (c.role === to && !c.socket.destroyed) c.socket.write(f);
}

function status() {
  const n = { sensor: 0, view: 0 };
  for (const c of clients) n[c.role] = (n[c.role] || 0) + 1;
  const f = makeFrame(JSON.stringify({ type: 'status', ...n }));
  for (const c of clients) if (!c.socket.destroyed) c.socket.write(f);
  console.log(`연결: 센서 ${n.sensor} · 화면 ${n.view}`);
}

local.listen(8080, '127.0.0.1');
server.listen(PORT, '0.0.0.0', () => {
  console.log('골프 센서 서버 시작. 핸드폰·패드에서 아래 주소 중 하나로 접속:');
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  https://${a.address}:${PORT}`);
  console.log('이 PC 에서는: http://localhost:8080');
});
