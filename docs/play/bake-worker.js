// 홀 굽기 일꾼: 화면을 멈추지 않게 따로 계산
import { bakeHole, bakeTransfer } from './bake.js?v=12142200';
onmessage = (e) => {
  const { id, h, PX, step, LOW } = e.data;
  try { const r = bakeHole(h, PX, step, LOW); postMessage({ id, r }, bakeTransfer(r)); }
  catch (err) { postMessage({ id, err: String(err && err.message || err) }); }
};
