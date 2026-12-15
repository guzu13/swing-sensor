// 카메라 조준: 화면 네 귀퉁이 자홍색 표시를 찾아, 카메라 가운데가 화면 어디를 보는지 계산한다.
// 왼쪽 위 표시가 가장 크다 → 핸드폰이 돌아가 있어도 순서를 안다.
// 결과 u,v: 표시 중심 기준 (왼쪽 위 0,0 · 오른쪽 아래 1,1)
(function (root) {
  function solve(A, b) {                    // 가우스 소거 (8x8)
    const n = b.length;
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = c + 1; r < n; r++) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const x = new Array(n);
    for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
    return x;
  }
  // 네 점 src → dst 로 보내는 사영 변환
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const h = solve(A, b);
    if (!h) return null;
    return (x, y) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
  }
  const isMag = (r, g, b) => r > 110 && b > 90 && r - g > 55 && b - g > 45;

  // rgba: 이미지 픽셀, w·h: 크기. 돌려줌: { n: 찾은 표시 수, u, v } (u,v 는 4개 다 찾았을 때만)
  function detect(rgba, w, h) {
    const N = w * h, lab = new Int32Array(N), stack = new Int32Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) lab[i] = isMag(rgba[j], rgba[j + 1], rgba[j + 2]) ? -1 : 0;
    const blobs = [];
    let id = 0;
    for (let i = 0; i < N; i++) {
      if (lab[i] !== -1) continue;
      id++; let sp = 0, a = 0, sx = 0, sy = 0;
      stack[sp++] = i; lab[i] = id;
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p - x) / w;
        a++; sx += x; sy += y;
        if (x > 0 && lab[p - 1] === -1) { lab[p - 1] = id; stack[sp++] = p - 1; }
        if (x < w - 1 && lab[p + 1] === -1) { lab[p + 1] = id; stack[sp++] = p + 1; }
        if (y > 0 && lab[p - w] === -1) { lab[p - w] = id; stack[sp++] = p - w; }
        if (y < h - 1 && lab[p + w] === -1) { lab[p + w] = id; stack[sp++] = p + w; }
      }
      if (a >= 4) blobs.push({ a, x: sx / a + 0.5, y: sy / a + 0.5 });
    }
    blobs.sort((p, q) => q.a - p.a);
    const n = Math.min(4, blobs.length);
    if (blobs.length < 4) return { n };
    const B = blobs.slice(0, 4);
    if (B[0].a < B[1].a * 1.35 || B[0].a > B[3].a * 12) return { n: 3 };     // 왼쪽 위가 안 구분되거나 엉뚱한 것
    const cx = B.reduce((s, p) => s + p.x, 0) / 4, cy = B.reduce((s, p) => s + p.y, 0) / 4;
    const big = B[0];
    B.sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));   // 시계 방향
    const k = B.indexOf(big), Q = [0, 1, 2, 3].map((i) => B[(k + i) % 4]);           // 왼쪽 위, 오른쪽 위, 오른쪽 아래, 왼쪽 아래
    const H = homography(Q.map((p) => [p.x, p.y]), [[0, 0], [1, 0], [1, 1], [0, 1]]);
    if (!H) return { n: 3 };
    const [u, v] = H(w / 2, h / 2);
    if (!isFinite(u) || !isFinite(v)) return { n: 3 };
    return { n: 4, u, v, pts: Q };
  }
  root.CamAim = { detect, homography };
})(typeof window !== 'undefined' ? window : globalThis);
