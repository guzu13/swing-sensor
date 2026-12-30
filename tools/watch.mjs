// 게임 화면이 중계로 보내는 상태를 받아 한 줄씩 찍는다: node tools/watch.mjs
const enc = new TextEncoder(), dec = new TextDecoder();
const len = (n) => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; o.push(b); } while (n); return o; };
const str = (t) => { const b = enc.encode(t); return [b.length >> 8, b.length & 255, ...b]; };
const pkt = (type, body) => new Uint8Array([type, ...len(body.length), ...body]);
process.on('uncaughtException', (e) => console.log('오류 ' + (e && e.message)));      // 인터넷이 끊겨도 멈추지 않게
process.on('unhandledRejection', (e) => console.log('오류 ' + (e && e.message)));
const seen = new Set();
for (const url of ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt']) watch(url);
function watch(url) {
const ws = new WebSocket(url, 'mqtt'); ws.binaryType = 'arraybuffer';
let buf = new Uint8Array(0);
ws.onopen = () => ws.send(pkt(0x10, [...str('MQTT'), 4, 2, 0, 60, ...str('w' + Math.random().toString(36).slice(2, 10))]));
setInterval(() => ws.readyState === 1 && ws.send(new Uint8Array([0xc0, 0])), 30000);
ws.onclose = () => { console.log('끊김 ' + url); setTimeout(() => watch(url), 3000); };
ws.onmessage = (e) => {
  const nb = new Uint8Array(buf.length + e.data.byteLength); nb.set(buf); nb.set(new Uint8Array(e.data), buf.length); buf = nb;
  for (;;) {
    if (buf.length < 2) break;
    let n = 0, m = 1, i = 1, b;
    do { if (i >= buf.length) return; b = buf[i++]; n += (b & 127) * m; m *= 128; } while (b & 128);
    if (buf.length < i + n) break;
    const t = buf[0] >> 4, body = buf.slice(i, i + n); buf = buf.slice(i + n);
    if (t === 2) { ws.send(pkt(0x82, [0, 1, ...str('swingsensor-k7q-watch'), 0])); console.log('대기 중 ' + url); }
    if (t === 3) {
      const tl = (body[0] << 8) | body[1], topic = dec.decode(body.slice(2, 2 + tl));
      try {
        const m = JSON.parse(dec.decode(body.slice(2 + tl)));
        const k = m.code + ':' + m.t; if (seen.has(k)) continue; seen.add(k);
        const tm = new Date(m.t).toTimeString().slice(0, 8);
        const ev = (m.ev || []).map((x) => JSON.stringify(x)).join(' ');
        if (m.gpu && m.gpu !== globalThis.lastGpu) { globalThis.lastGpu = m.gpu; console.log("GPU " + m.gpu); }
        console.log(`${tm} ${m.code} hz=${m.hz} gap=${m.gap} pgap=${m.pgap} fps=${m.fps} sc=${m.sc} fgap=${m.fgap} step=${m.step} pms=${m.pms} ${m.w}x${m.h}@${m.px} ${m.vis} via=${m.via} ${m.mode}${m.chk ? '/점검' : ''} "${m.st}" mount=${m.mount} flip=${m.flip} low=${m.low} pose=${m.pose} ${ev}`);
      } catch (_) {}
    }
  }
};
}
