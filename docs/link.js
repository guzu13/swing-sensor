// 핸드폰 ↔ 패드 직접 연결 (WebRTC, PeerJS).
// 처음 서로 찾을 때만 PeerJS 공개 중개 서버를 거치고, 센서 데이터는 두 기기 사이로만 간다.
(function () {
  const PREFIX = 'swingsensor-k7q-';           // 다른 사람 코드와 겹치지 않게
  const newCode = () => String(Math.floor(1000 + Math.random() * 9000));

  // ── 예비 길: 집 와이파이에서 두 기기가 직접 못 붙을 때 공개 MQTT 중계로 보낸다 (센서 숫자만 오감) ──
  window.LINK_VER = '12131815b';
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  const enc = new TextEncoder(), dec = new TextDecoder();
  const len = (n) => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; o.push(b); } while (n); return o; };
  const str = (t) => { const b = enc.encode(t); return [b.length >> 8, b.length & 255, ...b]; };
  const pkt = (type, body) => new Uint8Array([type, ...len(body.length), ...body]);
  function relay(subTopic, onMsg, onState) {
    let ws = null, bi = 0, ping = null, closed = false, ready = false;
    function open() {
      if (closed) return;
      ws = new WebSocket(BROKERS[bi % BROKERS.length], 'mqtt'); ws.binaryType = 'arraybuffer';
      let buf = new Uint8Array(0);
      ws.onopen = () => ws.send(pkt(0x10, [...str('MQTT'), 4, 2, 0, 30, ...str('ss' + Math.random().toString(36).slice(2, 12))]));
      ws.onmessage = (e) => {
        const nb = new Uint8Array(buf.length + e.data.byteLength); nb.set(buf); nb.set(new Uint8Array(e.data), buf.length); buf = nb;
        for (;;) {
          if (buf.length < 2) break;
          let n = 0, m = 1, i = 1, b;
          do { if (i >= buf.length) return; b = buf[i++]; n += (b & 127) * m; m *= 128; } while (b & 128);
          if (buf.length < i + n) break;
          const t = buf[0] >> 4, body = buf.slice(i, i + n); buf = buf.slice(i + n);
          if (t === 2) {                                  // CONNACK
            if (subTopic) ws.send(pkt(0x82, [0, 1, ...str(subTopic), 0]));
            ready = true; onState && onState(true);
            ping = setInterval(() => { if (ws.readyState === 1) ws.send(new Uint8Array([0xc0, 0])); }, 20000);
          } else if (t === 3) {                           // PUBLISH (QoS 0)
            const tl = (body[0] << 8) | body[1];
            try { onMsg(JSON.parse(dec.decode(body.slice(2 + tl)))); } catch (_) {}
          }
        }
      };
      const down = () => { ready = false; clearInterval(ping); onState && onState(false); if (!closed) { bi++; setTimeout(open, 2000); } };
      ws.onclose = down; ws.onerror = () => { try { ws.close(); } catch (_) {} };
    }
    open();
    return {
      pub(topic, m) { if (ready && ws.readyState === 1) ws.send(pkt(0x30, [...str(topic), ...enc.encode(JSON.stringify(m))])); },
      get ready() { return ready; },
      close() { closed = true; clearInterval(ping); if (ws) try { ws.close(); } catch (_) {} },
    };
  }
  const T = (code, dir) => `${PREFIX}${code}/${dir}`;

  // 패드(화면) 쪽: 코드를 만들고 센서를 기다린다
  function host(onMsg, onState) {
    let code = localStorage.getItem('swingCode') || newCode();
    let peer, conns = new Set(), rl = null, relayT = 0, relayOn = false;
    const report = () => onState({ code, sensor: conns.size + (relayOn ? 1 : 0), via: conns.size ? 'p2p' : relayOn ? 'relay' : '', online: peer && !peer.disconnected });
    // 예비 길: 핸드폰이 중계로 보내면 받는다. 2초마다 '나 여기 있어' 알림
    function startRelay() {
      if (rl) rl.close();
      rl = relay(T(code, 'up'), (m) => { relayT = Date.now(); if (!relayOn) { relayOn = true; report(); } if (!conns.size) onMsg(m); }, () => {});
    }
    setInterval(() => {
      if (rl) rl.pub(T(code, 'down'), { type: 'hello' });
      if (relayOn && Date.now() - relayT > 4000) { relayOn = false; report(); }
    }, 2000);

    function start() {
      peer = new Peer(PREFIX + code, { debug: 0 });
      peer.on('open', () => { localStorage.setItem('swingCode', code); startRelay(); report(); });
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
      watch(m) { if (rl) rl.pub(PREFIX + 'watch', { ...m, code }); },      // 원격으로 상태 살펴보기용 (숫자만)
      renew() { localStorage.removeItem('swingCode'); for (const c of conns) c.close(); peer.destroy(); conns.clear(); code = newCode(); start(); },
    };
  }

  // 핸드폰(센서) 쪽: 코드로 패드에 붙는다. 7초 안에 직접 연결이 안 열리면 중계로도 보낸다
  function join(code, onMsg, onState) {
    let peer, conn = null, stopped = false, timer = null, rl = null, hostSeen = 0, viaRelay = false, out = [], fb = null;
    const report = (s) => onState(s);
    const p2p = () => !!(conn && conn.open);
    function useRelay() {
      if (rl || stopped) return;
      rl = relay(T(code, 'down'), (m) => {
        if (m.type !== 'hello') return;
        hostSeen = Date.now();
        if (!p2p() && !viaRelay) { viaRelay = true; report('relay'); }
      }, (ok) => { if (!p2p() && !viaRelay) report(ok ? 'relaywait' : 'relayfail'); });
      setInterval(() => { if (viaRelay && Date.now() - hostSeen > 6000) { viaRelay = false; if (!p2p()) report('connecting'); } }, 2000);
      // 중계는 0.1초씩 묶어서
      setInterval(() => { if (!out.length || p2p() || !rl) return; const d = out.flatMap((m) => (m.type === 's' ? m.d : [])); const other = out.filter((m) => m.type !== 's'); out = []; if (d.length) rl.pub(T(code, 'up'), { type: 's', d }); other.forEach((m) => rl.pub(T(code, 'up'), m)); }, 100);
    }
    function connect() {
      if (stopped) return;
      if (!peer || peer.destroyed) {
        peer = new Peer(undefined, { debug: 0 });
        peer.on('open', connect);
        peer.on('disconnected', () => { if (!stopped) setTimeout(() => { if (peer.disconnected && !peer.destroyed) peer.reconnect(); }, 1500); });
        peer.on('error', (e) => {
          if (!viaRelay) report(e.type === 'peer-unavailable' ? 'nohost' : 'error');
          retry();
        });
        return;
      }
      if (!peer.open) return;
      if (!viaRelay) report('connecting');
      if (conn) { const old = conn; conn = null; try { old.close(); } catch (_) {} }
      const c = conn = peer.connect(PREFIX + code, { reliable: false, serialization: 'json' });
      clearTimeout(fb);
      fb = setTimeout(() => { if (!c.open) { useRelay(); retry(15000); } }, 7000);   // 직접 연결이 안 되면 중계 + 나중에 다시 직접 시도
      c.on('open', () => { clearTimeout(timer); clearTimeout(fb); report('open'); });
      c.on('data', (m) => onMsg(m));
      c.on('close', () => { if (c !== conn) return; report(viaRelay ? 'relay' : 'closed'); retry(); });
    }
    function retry(ms = 2500) { clearTimeout(timer); timer = setTimeout(connect, ms); }
    connect();
    return {
      send(m) { if (p2p()) conn.send(m); else if (rl) out.push(m); },
      get open() { return p2p() || viaRelay; },
      stop() { stopped = true; clearTimeout(timer); clearTimeout(fb); if (peer) peer.destroy(); if (rl) rl.close(); },
    };
  }

  window.Link = { host, join };
})();
