// 3D 화면: 구름 하늘, 코스 바닥(판정과 같은 그림 + 잔디 결), Blender 나무, 잔디 잎, 깃발, 공, 궤적
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { surfAt, bounds, lineInfo, rng } from './course.js';

const COL = {
  tee: [104, 160, 70], fairway: [98, 158, 60], fairway2: [86, 144, 52], rough: [66, 112, 40], rough2: [60, 104, 36],
  green: [110, 172, 72], green2: [102, 164, 66], fringe: [90, 150, 58], bunker: [222, 204, 158], water: [40, 86, 120], ob: [56, 96, 36],
};
const PX = 0.3;   // 바닥 그림 1px = 0.3m
if (new URLSearchParams(location.search).has('high')) localStorage.removeItem('golfQuality');   // ?high 로 고화질 되돌리기
const LOW = new URLSearchParams(location.search).has('low') || localStorage.getItem('golfQuality') === 'low';

// ── 작은 도구 ──
function valueNoise(seed) {
  const r = rng(seed), N = 256, t = new Float32Array(N * N);
  for (let i = 0; i < t.length; i++) t[i] = r();
  const at = (x, y) => t[((y & 255) << 8) | (x & 255)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
}
// 잔디 결 (반복되는 작은 그림): r = 잎 결, g = 큰 얼룩
function detailTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data, r = rng(3);
  const big = valueNoise(9);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = (y * S + x) * 4;
    const blade = r() * 0.6 + 0.4 * Math.abs(Math.sin((x + r() * 3) * 0.9));
    let b = 0; for (let o = 0, f = 8 / S, a = 0.5; o < 4; o++, f *= 2, a /= 2) b += a * big((x * f * S / 8) % 256 * 1, (y * f * S / 8) % 256 * 1);
    // 가장자리 이음새 없게: 큰 얼룩은 주기 맞춘 값으로
    const bb = 0.5 + 0.5 * Math.sin(x / S * Math.PI * 2 * 2 + Math.cos(y / S * Math.PI * 2) * 1.7) * Math.cos(y / S * Math.PI * 2 * 3);
    d[k] = blade * 255; d[k + 1] = (bb * 0.6 + b * 0.4) * 255; d[k + 2] = 128; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

export function createView(canvas, record) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!record, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, LOW ? 1 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = !LOW;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const FOG = new THREE.Color(0xc3dbee);
  scene.fog = new THREE.Fog(FOG, 250, 2200);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.08, 4000);
  const SUN_DIR = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();

  // ── 하늘: 그라데이션 + 해 + 움직이는 구름 ──
  const skyU = { time: { value: 0 }, sunDir: { value: SUN_DIR } };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: `
      uniform float time; uniform vec3 sunDir; varying vec3 vDir;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<6;i++){ v+=a*n(p); p*=2.03; a*=0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        vec3 top = vec3(0.16,0.38,0.78), mid = vec3(0.46,0.68,0.92), hor = vec3(0.80,0.88,0.95);
        vec3 col = mix(hor, mid, smoothstep(0.0, 0.18, y));
        col = mix(col, top, smoothstep(0.18, 0.75, y));
        float sd = max(dot(d, sunDir), 0.0);
        col += vec3(1.0,0.9,0.7) * (pow(sd, 600.0) * 6.0 + pow(sd, 12.0) * 0.25);
        if (d.y > 0.0) {
          vec2 uv = d.xz / (d.y + 0.12) * 1.4 + vec2(time * 0.006, time * 0.002);
          float c = fbm(uv);
          float cl = smoothstep(0.50, 0.78, c) * smoothstep(0.0, 0.12, d.y);
          vec3 cc = mix(vec3(0.72,0.76,0.82), vec3(1.0), smoothstep(0.5, 0.9, c) + pow(sd, 6.0) * 0.4);
          col = mix(col, cc, cl * 0.92);
        }
        col = mix(col, vec3(0.62,0.70,0.66), smoothstep(0.0, -0.05, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);

  // 하늘을 주변광으로 (금속·물 반사, 부드러운 빛)
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat));
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.55;

  scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x3d5a26, 0.9));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.castShadow = !LOW;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 10; sc.far = 600;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // ── 먼 산 (높낮이 있는 고리) ──
  {
    const geo = new THREE.RingGeometry(800, 2600, 160, 14);
    const pos = geo.attributes.position, cols = [];
    const nz = valueNoise(21), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), r = Math.hypot(x, y), a = Math.atan2(y, x);
      let hgt = 0; for (let o = 0, f = 1, am = 1; o < 5; o++, f *= 2.1, am *= 0.5) hgt += am * nz(a * 6 * f + 50, r / 300 * f);
      hgt = Math.max(0, hgt - 0.42) * 260 * Math.min(1, (r - 800) / 700);
      pos.setZ(i, hgt);
      c.setHSL(0.29 + nz(a * 30, r / 60) * 0.05, 0.38, 0.17 + Math.min(0.15, hgt / 2400) + nz(a * 80, r / 20) * 0.05);
      cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    const hills = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    hills.rotation.x = -Math.PI / 2; hills.position.y = -0.3;
    scene.add(hills);
  }
  // 바깥 넓은 땅
  const detail = detailTexture();
  const farMat = new THREE.MeshStandardMaterial({ color: 0x4f7a30, roughness: 1 });
  addDetail(farMat, 0.9);
  const far = new THREE.Mesh(new THREE.CircleGeometry(820, 64), farMat);
  far.rotation.x = -Math.PI / 2; far.position.y = -0.06; far.receiveShadow = true; scene.add(far);

  function addDetail(mat, strength) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.detailMap = { value: detail };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nuniform sampler2D detailMap;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          float d1 = texture2D(detailMap, vWP.xz / 1.7).r;
          float d2 = texture2D(detailMap, vWP.xz / 23.0).g;
          float d3 = texture2D(detailMap, vWP.zx / 7.3).r;
          float dist = length(vWP - cameraPosition);
          float fine = mix(1.0, 0.80 + 0.32 * d1, smoothstep(90.0, 8.0, dist));
          diffuseColor.rgb *= mix(1.0, fine * (0.86 + 0.24 * d2) * (0.94 + 0.10 * d3), ${strength.toFixed(2)});`);
    };
  }

  const hole = new THREE.Group(); scene.add(hole);

  // ── Blender 나무 불러오기 ──
  const treeParts = {};   // 이름 → [{geometry, material}]
  const ready = new GLTFLoader().loadAsync(new URL('../assets/trees.glb', import.meta.url).href).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      let root = o; while (root.parent && root.parent !== gltf.scene) root = root.parent;
      const name = root.name;
      const m = o.material;
      if (m.map && /needle|lea/i.test(m.name + m.map.name)) {
        m.alphaTest = 0.42; m.transparent = false; m.side = THREE.DoubleSide;
        m.roughness = 0.82; m.envMapIntensity = 0.5;
      }
      const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld);
      (treeParts[name] = treeParts[name] || []).push({ geo, mat: m });
    });
  });

  // ── 공 · 그림자 원 ──
  const BALL_R = 0.0214;   // 실제 공 반지름
  let ballY = 0;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0x333333 }));
  ball.castShadow = true;
  scene.add(ball);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * 1.3, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);

  // ── 궤적: 세로 띠 (뒤에서 봐도 굵게 보임) ──
  const MAXP = 3000;
  const tGeo = new THREE.BufferGeometry();
  tGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 2 * 3), 3));
  const idx = []; for (let i = 0; i < MAXP - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  tGeo.setIndex(idx); tGeo.setDrawRange(0, 0);
  const trailMat = new THREE.MeshBasicMaterial({ color: 0xffe94d, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false, fog: false });
  const trail = new THREE.Mesh(tGeo, trailMat); trail.frustumCulled = false; scene.add(trail);
  const oldTrails = new THREE.Group(); scene.add(oldTrails);

  // ── 겨냥선 · 목표 고리 ──
  const aimGeo = new THREE.BufferGeometry(); aimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const aim = new THREE.Line(aimGeo, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 1.2, gapSize: 0.8, transparent: true, opacity: 0.85 }));
  scene.add(aim);
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; scene.add(ring);

  // ── 잔디 잎 (공 주변만) ──
  const BLADES = LOW ? 4000 : 14000;
  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.012, 0, 0, 0.012, 0, 0, 0.003, 0.6, 0.004, -0.003, 0.6, 0.004, 0, 1, 0.012], 3));
  bladeGeo.setAttribute('color', new THREE.Float32BufferAttribute([0.45, 0.55, 0.4, 0.45, 0.55, 0.4, 0.8, 0.9, 0.75, 0.8, 0.9, 0.75, 1.1, 1.15, 1.0], 3));
  bladeGeo.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4]);
  bladeGeo.computeVertexNormals();
  const grassU = { time: { value: 0 } };
  const bladeMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  bladeMat.onBeforeCompile = (sh) => {
    sh.uniforms.time = grassU.time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float time;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
        float sway = sin(time * 1.7 + wp.x * 0.35 + wp.z * 0.21) * 0.08 + sin(time * 3.1 + wp.x * 1.3) * 0.03;
        transformed.x += sway * position.y * position.y;`);
  };
  const grass = new THREE.InstancedMesh(bladeGeo, bladeMat, BLADES);
  grass.frustumCulled = false; grass.count = 0; grass.receiveShadow = true;
  scene.add(grass);

  let flag = null, mapCanvas = null, H = null;

  function buildHole(h) {
    H = h;
    for (const o of [...hole.children]) { o.traverse((x) => { if (x.geometry && !x.userData.shared) x.geometry.dispose(); }); }
    hole.clear(); oldTrails.clear();
    const b = bounds(h);
    const W = Math.ceil((b.x1 - b.x0) / PX), Hh = Math.ceil((b.z1 - b.z0) / PX);

    // 바닥 그림: 판정 함수로 칠하므로 보이는 것과 판정이 같다
    const c0 = document.createElement('canvas'); c0.width = W; c0.height = Hh;
    const g0 = c0.getContext('2d'), img = g0.createImageData(W, Hh), d = img.data;
    const nr = rng(h.no * 99), blot = valueNoise(h.no * 7);
    for (let j = 0; j < Hh; j++) {
      const z = b.z1 - (j + 0.5) * PX;
      for (let i = 0; i < W; i++) {
        const x = b.x0 + (i + 0.5) * PX;
        const s = surfAt(h, x, z);
        let col;
        if (s === 'fairway') col = Math.floor(lineInfo(h, x, z).s / 12) % 2 ? COL.fairway : COL.fairway2;
        else if (s === 'green') col = Math.floor((x - h.green[0] + (z - h.green[1]) * 0.5) / 3.2) % 2 ? COL.green : COL.green2;
        else if (s === 'rough') col = COL.rough;
        else col = COL[s];
        let k = 1 + (blot(x / 9, z / 9) - 0.5) * (s === 'rough' ? 0.28 : 0.12) + (nr() - 0.5) * 0.05;
        if (s === 'bunker') {   // 벙커 가장자리 그늘
          let m = -9; for (const [bx, bz, r] of h.bunkers) m = Math.max(m, r - Math.hypot(x - bx, z - bz));
          k *= 0.82 + 0.18 * Math.min(1, m / 1.2);
        }
        if (s === 'water') {
          let m = -9; for (const [wx, wz, r] of h.water) m = Math.max(m, r - Math.hypot(x - wx, z - wz));
          k *= 0.75 + 0.25 * Math.min(1, m / 3);
        }
        const p = (j * W + i) * 4;
        d[p] = col[0] * k; d[p + 1] = col[1] * k; d[p + 2] = col[2] * k; d[p + 3] = 255;
      }
    }
    g0.putImageData(img, 0, 0);
    // 경계를 살짝 부드럽게
    const c = document.createElement('canvas'); c.width = W; c.height = Hh;
    const g = c.getContext('2d'); g.filter = 'blur(1.2px)'; g.drawImage(c0, 0, 0); g.filter = 'none';
    mapCanvas = c;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const gMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0 });
    addDetail(gMat, 1);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0), gMat);
    ground.rotation.x = -Math.PI / 2; ground.rotation.z = Math.PI; ground.scale.x = -1;
    ground.position.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
    ground.receiveShadow = true;
    hole.add(ground);

    // 물: 하늘을 비추는 수면
    for (const [wx, wz, r] of h.water) {
      const w = new THREE.Mesh(new THREE.CircleGeometry(r - 0.2, 64), new THREE.MeshStandardMaterial({ color: 0x1d4a66, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.4 }));
      w.rotation.x = -Math.PI / 2; w.position.set(wx, 0.02, wz); hole.add(w);
    }

    // 나무: OB 선 바깥 숲 띠 + 먼 숲
    const tr = rng(h.no * 31 + 5);
    const kinds = ['pine_a', 'pine_b', 'oak_a', 'oak_b'];
    const place = { pine_a: [], pine_b: [], oak_a: [], oak_b: [], bush_a: [] };
    const want = LOW ? 260 : 620;
    let n = 0;
    for (let i = 0; i < 9000 && n < want; i++) {
      const x = b.x0 - 90 + tr() * (b.x1 - b.x0 + 180), z = b.z0 - 30 + tr() * (b.z1 - b.z0 + 120);
      const li = lineInfo(h, x, z);
      const near = li.d - h.ob;
      if (near < 2 || z < -12) continue;
      if (near > 40 && tr() > 0.35) continue;          // 먼 곳은 듬성듬성
      if (Math.hypot(x - h.pin[0], z - h.pin[1]) < h.green[2] + 18) continue;
      const k = kinds[Math.floor(tr() * (near < 20 ? 4 : 2.6))];
      place[k].push([x, z, 0.75 + tr() * 0.6, tr() * Math.PI * 2]); n++;
    }
    // 러프 가장자리 덤불
    for (let i = 0; i < 4000 && place.bush_a.length < 120; i++) {
      const x = b.x0 + tr() * (b.x1 - b.x0), z = b.z0 + tr() * (b.z1 - b.z0);
      const li = lineInfo(h, x, z);
      if (li.d > h.ob - 8 && li.d < h.ob + 2 && z > 10) place.bush_a.push([x, z, 0.7 + tr() * 0.8, tr() * 6.3]);
    }
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    for (const [name, list] of Object.entries(place)) {
      const parts = treeParts[name];
      if (!parts || !list.length) continue;
      for (const pt of parts) {
        const im = new THREE.InstancedMesh(pt.geo, pt.mat, list.length);
        im.userData.shared = true;
        list.forEach(([x, z, s, a], i) => {
          q.setFromAxisAngle(up, a);
          mtx.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * (0.9 + (a % 1) * 0.25), s));
          im.setMatrixAt(i, mtx);
          const v = 0.82 + ((x * 7.13 + z * 3.7) % 1 + 1) % 1 * 0.3;
          im.setColorAt(i, col.setRGB(v, v * (0.97 + (a % 0.1)), v * 0.92));
        });
        im.castShadow = !LOW; im.receiveShadow = false;
        hole.add(im);
      }
    }

    // OB 말뚝
    const pts = [];
    const L = h.line;
    for (let i = 0; i < L.length - 1; i++) {
      const [ax, az] = L[i], [bx, bz] = L[i + 1], len = Math.hypot(bx - ax, bz - az), nx = (bz - az) / len, nz = -(bx - ax) / len;
      for (let s = 0; s < len; s += 16) for (const sd of [1, -1]) {
        const x = ax + (bx - ax) * s / len + nx * h.ob * sd, z = az + (bz - az) * s / len + nz * h.ob * sd;
        if (Math.abs(lineInfo(h, x, z).d - h.ob) < 1) pts.push([x, z]);
      }
    }
    const stM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), pts.length);
    pts.forEach(([x, z], i) => { mtx.makeTranslation(x, 0.55, z); stM.setMatrixAt(i, mtx); });
    stM.castShadow = true; hole.add(stM);

    // 티 마커
    for (const sx of [-2.6, 2.6]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10), new THREE.MeshStandardMaterial({ color: 0x2a5bd7, roughness: 0.3 }));
      m.position.set(h.tee[0] + sx, 0.1, h.tee[1] + 1.2); m.castShadow = true; hole.add(m);
    }

    // 깃발 + 컵
    flag = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.3, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
    pole.position.y = 1.15; pole.castShadow = true; flag.add(pole);
    const clothGeo = new THREE.PlaneGeometry(0.62, 0.42, 12, 4); clothGeo.translate(0.31, 0, 0);
    const cloth = new THREE.Mesh(clothGeo, new THREE.MeshStandardMaterial({ color: 0xe0242b, side: THREE.DoubleSide, roughness: 0.75 }));
    cloth.position.set(0.018, 2.06, 0); cloth.castShadow = true; flag.add(cloth);
    flag.userData.cloth = cloth; flag.userData.base = clothGeo.attributes.position.array.slice();
    const cup = new THREE.Mesh(new THREE.CircleGeometry(0.054, 24), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    cup.rotation.x = -Math.PI / 2; cup.position.y = 0.012; flag.add(cup);
    const liner = new THREE.Mesh(new THREE.RingGeometry(0.054, 0.062, 24), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    liner.rotation.x = -Math.PI / 2; liner.position.y = 0.013; flag.add(liner);
    flag.position.set(h.pin[0], 0, h.pin[1]);
    hole.add(flag);
    return mapCanvas;
  }

  // 공 주변 잔디 잎 다시 깔기
  function placeGrass(center) {
    if (!H) return;
    const r = rng(Math.floor(center[0] * 13 + center[2] * 7) + 1);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
    let n = 0;
    for (let i = 0; i < BLADES * 3 && n < BLADES; i++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.75) * 26;
      const x = center[0] + Math.cos(a) * d, z = center[2] + Math.sin(a) * d;
      const s = surfAt(H, x, z);
      let hgt;
      if (s === 'rough' || s === 'ob') hgt = 0.09 + r() * 0.12;
      else if (s === 'fairway' || s === 'tee') { if (r() > 0.55) continue; hgt = 0.025 + r() * 0.02; }
      else if (s === 'fringe') hgt = 0.035 + r() * 0.02;
      else continue;
      if (Math.hypot(x - center[0], z - center[2]) < 0.25) continue;
      e.set((r() - 0.5) * 0.5, r() * Math.PI, (r() - 0.5) * 0.5);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1 + r() * 0.6, hgt, 1));
      grass.setMatrixAt(n, m);
      const v = s === 'rough' || s === 'ob' ? 0.55 + r() * 0.2 : 0.7 + r() * 0.15;
      grass.setColorAt(n, col.setRGB(v * 0.62, v * 0.95, v * 0.42));
      n++;
    }
    grass.count = n;
    grass.instanceMatrix.needsUpdate = true; if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  }

  let trailN = 0, trailArr = tGeo.attributes.position.array;
  function clearTrail(keep) {
    if (keep && trailN > 1) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(trailArr.slice(0, trailN * 6), 3));
      g.setIndex(idx.slice(0, (trailN - 1) * 6));
      oldTrails.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.35, depthWrite: false })));
    }
    trailN = 0; tGeo.setDrawRange(0, 0);
  }
  function addTrail(p) {
    if (trailN >= MAXP) return;
    const w = 0.07 + Math.min(0.25, p[1] * 0.004);
    trailArr.set([p[0], p[1] + 0.1 - w, p[2], p[0], p[1] + 0.1 + w, p[2]], trailN * 6);
    trailN++;
    tGeo.setDrawRange(0, Math.max(0, (trailN - 1) * 6));
    tGeo.attributes.position.needsUpdate = true;
  }
  function setBall(p) {
    ballY = Math.max(p[1], 0);
    ball.position.set(p[0], ballY + BALL_R * ball.scale.x, p[2]);
    shadow.position.set(p[0], 0.015, p[2]);
    shadow.visible = p[1] > -0.02 && p[1] < 30; shadow.material.opacity = 0.32 * Math.max(0, 1 - p[1] / 30);
    ball.visible = p[1] > -0.03;
  }
  function setAim(from, to, show) {
    aim.visible = ring.visible = show;
    if (!show) return;
    aimGeo.attributes.position.array.set([from[0], 0.05, from[2], to[0], 0.05, to[2]]);
    aimGeo.attributes.position.needsUpdate = true; aim.computeLineDistances();
    ring.position.set(to[0], 0.06, to[2]);
    const r = Math.max(0.2, Math.hypot(to[0] - from[0], to[2] - from[2]) / 40); ring.scale.set(r, r, r);
  }
  // 그림자 범위를 보는 곳에 맞춘다
  const focus = new THREE.Vector3();
  function setFocus(p) { focus.set(p[0], 0, p[2]); }
  function resize(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function render(time) {
    skyU.time.value = time; grassU.time.value = time;
    sky.position.copy(camera.position);
    const bd = camera.position.distanceTo(ball.position);
    // 25m 안은 실제 크기 (홀보다 작게), 멀어지면 보이도록 키움
    const nearPin = H && Math.hypot(ball.position.x - H.pin[0], ball.position.z - H.pin[1]) < 5;
    const bs = Math.max(nearPin ? 1 : 1.8, bd > 25 ? Math.min(14, 1 + (bd - 25) / 8) : 1);
    ball.scale.setScalar(bs); shadow.scale.setScalar(bs);
    ball.position.y = ballY + BALL_R * bs;
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(SUN_DIR, 300);
    if (flag) {   // 깃발 펄럭임
      const g = flag.userData.cloth.geometry, a = g.attributes.position.array, b0 = flag.userData.base;
      for (let i = 0; i < a.length; i += 3) { const u = b0[i] / 0.62; a[i + 2] = Math.sin(time * 5 + u * 5) * 0.06 * u; }
      g.attributes.position.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }
  return { camera, ready, buildHole, placeGrass, setFocus, setBall, addTrail, clearTrail, setAim, resize, render, get mapCanvas() { return mapCanvas; } };
}
