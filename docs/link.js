// 핸드폰 ↔ 패드 직접 연결 (WebRTC, PeerJS).
// 처음 서로 찾을 때만 PeerJS 공개 중개 서버를 거치고, 센서 데이터는 두 기기 사이로만 간다.
(function () {
  const PREFIX = 'swingsensor-k7q-';           // 다른 사람 코드와 겹치지 않게
  const newCode = () => String(Math.floor(1000 + Math.random() * 9000));

  // 패드(화면) 쪽: 코드를 만들고 센서를 기다린다
  function host(onMsg, onState) {
    let code = localStorage.getItem('swingCode') || newCode();
    let peer, conns = new Set();
    const report = () => onState({ code, sensor: conns.size, online: peer && !peer.disconnected });

    function start() {
      peer = new Peer(PREFIX + code, { debug: 0 });
      peer.on('open', () => { localStorage.setItem('swingCode', code); report(); });
      peer.on('connection', (c) => {
        c.on('open', () => { conns.add(c); c.send({ type: 'status', view: 1 }); report(); });
        c.on('data', (m) => onMsg(m));
        const drop = () => { conns.delete(c); report(); };
        c.on('close', drop); c.on('error', drop);
      });
      peer.on('disconnected', () => { report(); setTimeout(() => { if (peer.disconnected && !peer.destroyed) peer.reconnect(); }, 1500); });
      peer.on('error', (e) => {
        if (e.type === 'unavailable-id') {          // 이미 쓰는 코드면 새로
          peer.destroy(); code = newCode(); start();
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
          report(); setTimeout(() => { if (peer.destroyed) start(); else if (peer.disconnected) peer.reconnect(); }, 3000);
        }
      });
    }
    start();
    return {
      get code() { return code; },
      send(m) { for (const c of conns) if (c.open) c.send(m); },
      renew() { localStorage.removeItem('swingCode'); for (const c of conns) c.close(); peer.destroy(); conns.clear(); code = newCode(); start(); },
    };
  }

  // 핸드폰(센서) 쪽: 코드로 패드에 붙는다
  function join(code, onMsg, onState) {
    let peer, conn = null, stopped = false, timer = null;
    const report = (s) => onState(s);

    function connect() {
      if (stopped) return;
      if (!peer || peer.destroyed) {
        peer = new Peer(undefined, { debug: 0 });
        peer.on('open', connect);
        peer.on('disconnected', () => { if (!stopped) setTimeout(() => { if (peer.disconnected && !peer.destroyed) peer.reconnect(); }, 1500); });
        peer.on('error', (e) => {
          report(e.type === 'peer-unavailable' ? 'nohost' : 'error');
          retry();
        });
        return;
      }
      if (!peer.open) return;
      report('connecting');
      conn = peer.connect(PREFIX + code, { reliable: false, serialization: 'json' });
      conn.on('open', () => { clearTimeout(timer); report('open'); });
      conn.on('data', (m) => onMsg(m));
      conn.on('close', () => { report('closed'); retry(); });
    }
    function retry() { clearTimeout(timer); timer = setTimeout(connect, 2500); }
    connect();
    return {
      send(m) { if (conn && conn.open) conn.send(m); },
      get open() { return !!(conn && conn.open); },
      stop() { stopped = true; clearTimeout(timer); if (peer) peer.destroy(); },
    };
  }

  window.Link = { host, join };
})();
