// 녹화 영상용 효과음 트랙: 게임이 남긴 소리 기록(시각·이름)을 실제 녹음 파일로 섞어 wav 로 만든다.
// mixSfx(events[{t,name,o}], 길이초, 출력.wav)   · 소리 표는 게임과 같은 docs/play/sfx.js 의 resolve 를 쓴다.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const SR = 44100;
const DIR = path.join(__dirname, '..', 'docs', 'assets', 'sfx');
const cache = new Map();
function decode(file) {
  if (!cache.has(file)) {
    const b = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', path.join(DIR, file + '.mp3'), '-ac', '2', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
    cache.set(file, new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
  }
  return cache.get(file);
}

async function mixSfx(events, dur, out, gain = 1) {
  const { resolve } = await import(pathToFileURL(path.join(__dirname, '..', 'docs', 'play', 'sfx.js')).href);
  const n = Math.ceil(dur * SR), mix = new Float32Array(n * 2);
  for (const e of events) {
    const { file, gain: g } = resolve(e.name, e.o), x = decode(file);
    const s0 = Math.round(e.t * SR) * 2, skip = e.skip ? Math.round(e.skip * SR) * 2 : 0;
    for (let i = skip; i < x.length; i++) { const k = s0 + i - skip; if (k >= 0 && k < mix.length) mix[k] += x[i] * g * gain; }
  }
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n * 2; i++) buf.writeInt16LE(Math.round(Math.tanh(mix[i]) * 32000), 44 + i * 2);
  fs.writeFileSync(out, buf);
}
module.exports = { mixSfx };
