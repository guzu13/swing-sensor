// 홍보 영상 배경 음악을 직접 합성한다 (저작권 걱정 없는 단순한 경쾌한 곡)
// 실행: node music.js <초> <출력.wav>
const fs = require('fs');
const DUR = +(process.argv[2] || 56), OUT = process.argv[3] || 'music.wav';
const SR = 44100, N = Math.floor(DUR * SR);
const L = new Float32Array(N), R = new Float32Array(N);
const BPM = 112, BEAT = 60 / BPM, BAR = BEAT * 4;
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
// I - vi - IV - V (C, Am, F, G)
const CH = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
const BASS = [36, 33, 29, 31];
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;

function add(t0, dur, fn, gain = 1, pan = 0) {
  const s0 = Math.floor(t0 * SR), n = Math.floor(dur * SR);
  const gl = gain * Math.min(1, 1 - pan), gr = gain * Math.min(1, 1 + pan);
  for (let i = 0; i < n && s0 + i < N; i++) { if (s0 + i < 0) continue; const v = fn(i / SR); L[s0 + i] += v * gl; R[s0 + i] += v * gr; }
}
const kick = (t) => Math.sin(2 * Math.PI * (50 * t + 90 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 7);
const clap = (t) => rnd() * Math.exp(-t * 22) * 0.8 + rnd() * Math.exp(-((t - 0.012) ** 2) * 9e5) * 0.3;
const hat = (t) => rnd() * Math.exp(-t * 60) * 0.5;
const pluck = (f) => (t) => (Math.sin(2 * Math.PI * f * t) * 0.6 + Math.sin(4 * Math.PI * f * t) * 0.25 + Math.sin(6 * Math.PI * f * t) * 0.1) * Math.exp(-t * 6) * Math.min(1, t * 400);
const pad = (fs, dur) => (t) => fs.reduce((a, f) => a + Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(2 * Math.PI * f * 1.003 * t), 0) / fs.length * Math.min(1, t / 0.4, (dur - t) / 0.4);
const bass = (f, d) => (t) => (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * Math.min(1, t * 200, (d - t) * 30);

const bars = Math.ceil(DUR / BAR);
const full = (b) => b >= 2 && b < bars - 3;
for (let b = 0; b < bars; b++) {
  const t = b * BAR, c = b % 4;
  add(t, BAR, pad(CH[c].map((m) => hz(m)), BAR), 0.10, 0);
  if (b === 1) add(t, BAR, (u) => rnd() * Math.pow(u / BAR, 3) * 0.35, 1);              // 올라가는 쉿 소리
  if (!full(b)) continue;
  for (let k = 0; k < 4; k++) add(t + k * BEAT, 0.5, kick, 0.9);
  for (const k of [1, 3]) add(t + k * BEAT, 0.25, clap, 0.32);
  for (let k = 0; k < 8; k++) add(t + k * BEAT / 2 + (k % 2 ? 0.012 : 0), 0.08, hat, k % 2 ? 0.22 : 0.12, k % 2 ? 0.3 : -0.3);
  for (let k = 0; k < 8; k++) add(t + k * BEAT / 2, BEAT / 2 * 0.95, bass(hz(BASS[c] + (k % 4 === 3 ? 12 : 0)), BEAT / 2 * 0.95), 0.32);
  const arp = [...CH[c], CH[c][0] + 12, CH[c][1] + 12, CH[c][2], CH[c][1] + 12, CH[c][0] + 12];
  for (let k = 0; k < 8; k++) add(t + k * BEAT / 2, 0.5, pluck(hz(arp[k] + 12)), 0.12, k % 2 ? 0.35 : -0.35);
}
// 마지막: 으뜸화음 한 번 크게
const end = (bars - 3) * BAR;
add(end, 0.6, kick, 1);
add(end, BAR * 2.6, pad(CH[0].map((m) => hz(m + 12)), BAR * 2.6), 0.16);
for (const m of [72, 76, 79, 84]) add(end, 2.5, pluck(hz(m)), 0.1);

// 가볍게 메아리 + 페이드 + 한계
const dl = Math.floor(BEAT * 0.75 * SR);
for (let i = dl; i < N; i++) { L[i] += R[i - dl] * 0.18; R[i] += L[i - dl] * 0.18; }
let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  const f = Math.min(1, i / (SR * 0.5), (N - i) / (SR * 2));
  const g = 0.85 / peak * f;
  buf.writeInt16LE(Math.round(Math.tanh(L[i] * g) * 32000), 44 + i * 4);
  buf.writeInt16LE(Math.round(Math.tanh(R[i] * g) * 32000), 46 + i * 4);
}
fs.writeFileSync(OUT, buf);
console.log('음악', OUT, DUR + '초');
