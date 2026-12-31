// 효과음: 실제 녹음 소리 (docs/assets/sfx, 출처는 그 폴더 CREDITS.txt)
// resolve(이름, 옵션) → { file, gain } · 게임에서는 여기서 틀고, 녹화 영상은 record/sfxmix.js 가 같은 표로 섞는다.

export const BASE = new URL('../assets/sfx/', import.meta.url).href;
const CROWD = { cheer: ['cheer', 1], clap: ['clap', 0.9], polite: ['polite', 0.8], groan: ['groan', 0.95], aww: ['groan', 0.55] };
const HIT = { driver: 'driver', iron: 'iron', putter: 'putter' };

export function resolve(name, o = {}) {
  if (name === 'hit') {
    const s = o.speed ?? (o.kind === 'putter' ? 2 : 35);
    const g = o.kind === 'putter' ? 0.45 + 0.55 * Math.min(1, s / 3) : 0.65 + 0.35 * Math.min(1, s / 40);
    return { file: HIT[o.kind] || 'iron', gain: g };
  }
  if (name === 'crowd') { const [f, g] = CROWD[o.type] || CROWD.clap; return { file: f, gain: g }; }
  if (name === 'whoosh') return { file: 'whoosh', gain: 0.8 * Math.min(1, (o.speed ?? 40) / 40) };
  return { file: name, gain: 1 };                   // cup · rewind
}
export const FILES = ['whoosh', 'rewind', 'driver', 'iron', 'putter', 'cup', 'cheer', 'clap', 'polite', 'groan'];

// ── 게임에서 틀기 ──  (브라우저는 화면을 한 번 눌러야 소리를 낼 수 있다)
export function createSfx({ clock, record }) {
  let ctx = null, loading = null;
  let muted = localStorage.getItem('golfMute') === '1';
  const log = [], bufs = new Map(), listeners = [];
  const changed = () => listeners.forEach((f) => f());
  function load() {
    if (loading || !ctx) return loading;
    loading = Promise.all(FILES.map(async (f) => {
      try { const ab = await (await fetch(BASE + f + '.mp3')).arrayBuffer(); bufs.set(f, await ctx.decodeAudioData(ab)); } catch (_) {}
    }));
    return loading;
  }
  function unlock() {
    if (record) return;
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      load();
      if (ctx.state !== 'running') ctx.resume().then(changed, () => {});
    } catch (_) {}
    changed();
  }
  if (!record) {
    unlock();
    for (const e of ['pointerdown', 'keydown', 'touchstart']) addEventListener(e, unlock, { passive: true });
  }
  function play(name, o = {}, delay = 0) {
    if (record) { log.push({ t: clock() + delay, name, o }); return; }
    if (muted || !ctx || ctx.state !== 'running') return;
    const { file, gain } = resolve(name, o), b = bufs.get(file);
    if (!b) return;
    const s = ctx.createBufferSource(); s.buffer = b;
    const g = ctx.createGain(); g.gain.value = gain;
    s.connect(g).connect(ctx.destination);
    s.start(ctx.currentTime + delay);
  }
  // 두근두근 (들어갈 듯한 퍼팅): 파일 없이 만들어 냄
  function heart() {
    if (record || muted || !ctx || ctx.state !== 'running') return;
    for (const [d, f] of [[0, 62], [0.17, 50], [0.75, 66], [0.92, 52]]) {
      const t = ctx.currentTime + d, o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(f * 1.5, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.22);
    }
  }
  return {
    play, heart, unlock, log, warm: load,
    get muted() { return muted; },
    get locked() { return !record && (!ctx || ctx.state !== 'running'); },
    setMuted(m) { muted = m; localStorage.setItem('golfMute', m ? '1' : '0'); if (!m) unlock(); changed(); },
    onChange(f) { listeners.push(f); },
  };
}
