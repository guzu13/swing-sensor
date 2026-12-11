# 스윙 센서

연습용 골프채에 핸드폰(나중엔 ESP32)을 달아 패드 화면으로 스윙을 보는 DIY 프로젝트.

- 패드: `view.html` 을 열면 4자리 연결 코드가 뜬다
- 핸드폰: `sensor.html` 에서 코드 입력 → 센서 시작
- 둘은 WebRTC(PeerJS)로 직접 연결된다. 처음 찾을 때만 PeerJS 공개 중개 서버를 거친다
- 페이지는 `docs/` (GitHub Pages)
- `server.js`: PC 에서 시험할 때 쓰는 로컬 서버 (`node server.js` → http://localhost:8080)
- 핸드폰 없이 시험: `sensor.html?test` 의 시험 신호 버튼
