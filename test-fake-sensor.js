// 시험용 가짜 센서: 2초마다 스윙 모양 신호를 보낸다.
// 실행: node test-fake-sensor.js  (서버가 켜져 있어야 함)
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const ws = new WebSocket('ws://localhost:8080/ws?role=sensor');
let t0 = Date.now();
ws.onopen = () => {
  console.log('가짜 센서 연결');
  let q = [];
  setInterval(() => {
    const t = Date.now() - t0, p = (t % 2500) / 2500;
    // 0.4~0.6 구간에 큰 회전(다운스윙)
    const bump = Math.exp(-Math.pow((p - 0.5) / 0.04, 2));
    const back = Math.exp(-Math.pow((p - 0.3) / 0.08, 2));
    const n = () => (Math.random() - 0.5) * 8;
    q.push([t, bump * 30 + n() / 4, bump * -12 + n() / 4, back * 4 + n() / 4,
      bump * 1600 - back * 300 + n(), bump * 500 + n(), back * 200 + n(), 0, 9.8, 0]);
  }, 10);
  setInterval(() => { ws.send(JSON.stringify({ type: 's', d: q })); q = []; }, 40);
  setInterval(() => ws.send(JSON.stringify({ type: 'rate', hz: 100 })), 1000);
};
ws.onerror = (e) => console.log('오류', e.message);
