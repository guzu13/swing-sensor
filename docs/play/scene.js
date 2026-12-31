// 3D 화면: 구름 하늘, 코스 바닥(판정과 같은 그림 + 잔디 결), Blender 나무, 잔디 잎, 깃발, 공, 궤적
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { surfAt, bounds, lineInfo, rng, heightAt, waterLevel } from './course.js?v=12311700';
import { valueNoise, gridAt, bakeHole, SURFS } from './bake.js?v=12311700';

const PX = 0.3;   // 바닥 그림 1px = 0.3m
if (new URLSearchParams(location.search).has('high')) localStorage.removeItem('golfQuality');   // ?high 로 고화질 되돌리기
const LOW = new URLSearchParams(location.search).has('low') || localStorage.getItem('golfQuality') === 'low';

// ── 작은 도구 ──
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
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW, preserveDrawingBuffer: !!record, powerPreference: 'high-performance' });
  const baseRatio = Math.min(devicePixelRatio || 1, LOW ? 1 : 1.75);
  let scale = Math.max(0.5, Math.min(1, +localStorage.getItem('golfScale2') || (LOW ? 0.75 : 1)));
  renderer.setPixelRatio(baseRatio * scale);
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
    const geo = new THREE.RingGeometry(760, 2600, 160, 14);
    const pos = geo.attributes.position, cols = [];
    const nz = valueNoise(21), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), r = Math.hypot(x, y), a = Math.atan2(y, x);
      let hgt = 0; for (let o = 0, f = 1, am = 1; o < 5; o++, f *= 2.1, am *= 0.5) hgt += am * nz(a * 6 * f + 50, r / 300 * f);
      hgt = 4 + Math.max(0, hgt - 0.42) * 260 * Math.min(1, (r - 760) / 700);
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
  // 가벼운 모드: 반사 계산 없는 재질 (하늘빛 몫은 색을 밝혀서 대신)
  const matte = (o, lift) => {
    if (!LOW) return new THREE.MeshStandardMaterial(o);
    const { roughness, metalness, ...q } = o, m = new THREE.MeshLambertMaterial(q);
    m.color.multiplyScalar(lift); return m;
  };
  const farMat = matte({ color: 0x4f7a30, roughness: 1 }, 0.92);
  addDetail(farMat, 0.9);
  const clipBox = { value: new THREE.Vector4() };   // 코스 바닥이 덮는 곳 (x0, z0, x1, z1)
  const outerMat = matte({ color: 0x4f7a30, roughness: 1 }, 0.92);
  addDetail(outerMat, 0.9, clipBox);
  const far = new THREE.Mesh(new THREE.CircleGeometry(820, 64), farMat);
  far.rotation.x = -Math.PI / 2; far.position.y = -2.5; far.receiveShadow = true; scene.add(far);

  function addDetail(mat, strength, clip) {
    mat.customProgramCacheKey = () => 'detail' + strength + (clip ? 'clip' : '');
    mat.onBeforeCompile = (sh) => {
      if (clip) sh.uniforms.clipBox = clip;
      sh.uniforms.detailMap = { value: detail };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nuniform sampler2D detailMap;' + (clip ? '\nuniform vec4 clipBox;' : ''))
        .replace('#include <map_fragment>', `#include <map_fragment>
          ${clip ? 'if (vWP.x > clipBox.x && vWP.z > clipBox.y && vWP.x < clipBox.z && vWP.z < clipBox.w) discard;' : ''}
          float d1 = texture2D(detailMap, vWP.xz / 1.7).r;
          float d2 = texture2D(detailMap, vWP.xz / 23.0).g;
          float d3 = texture2D(detailMap, vWP.zx / 7.3).r;
          float dist = length(vWP - cameraPosition);
          float fine = mix(1.0, 0.80 + 0.32 * d1, smoothstep(90.0, 8.0, dist));
          diffuseColor.rgb *= mix(1.0, fine * (0.86 + 0.24 * d2) * (0.94 + 0.10 * d3), ${strength.toFixed(2)});`);
    };
  }

  const hole = new THREE.Group(); scene.add(hole);

  // 높낮이 있는 땅 격자 (uv 는 코스 그림 범위 기준)
  function terrainGeo(gr, ub, cut) {   // cut: 이 범위 안에 다 들어가는 칸은 뺀다
    const { x0, x1, z0, z1, nx, nz, hts } = gr;
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2);
    let k = 0, q = 0, t = 0;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz;
      pos[k++] = x; pos[k++] = hts[t++]; pos[k++] = z;
      uv[q++] = ub ? (x - ub.x0) / (ub.x1 - ub.x0) : 0; uv[q++] = ub ? (z - ub.z0) / (ub.z1 - ub.z0) : 0;
    }
    const idx = [];
    const gx = (i) => x0 + (x1 - x0) * i / nx, gz = (j) => z0 + (z1 - z0) * j / nz;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (cut && gx(i) > cut.x0 && gx(i + 1) < cut.x1 && gz(j) > cut.z0 && gz(j + 1) < cut.z1) continue;
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  // 화면용 높이: 구운 격자에서 (바닥 그물과 같은 높이)
  const hy = (x, z) => (BK && BK.no === H.no ? (x >= BK.grid.x0 && x <= BK.grid.x1 && z >= BK.grid.z0 && z <= BK.grid.z1 ? gridAt(BK.grid, x, z) : gridAt(BK.outer, x, z) + 0.25) : H ? heightAt(H, x, z) : 0);
  const surfQ = (x, z) => {   // 표면: 구운 칸에서
    const b = BK.b, i = Math.floor((x - b.x0) / BK.PX), j = Math.floor((b.z1 - z) / BK.PX);
    return i >= 0 && j >= 0 && i < BK.W && j < BK.Hh ? SURFS[BK.surf[j * BK.W + i]] : surfAt(H, x, z);
  };

  // ── Blender 나무 불러오기 ──
  const treeParts = {};   // 이름 → [{geometry, material}]
  const ready = new GLTFLoader().loadAsync(new URL('../assets/trees.glb', import.meta.url).href).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      let root = o; while (root.parent && root.parent !== gltf.scene) root = root.parent;
      const name = root.name;
      let m = o.material;
      if (LOW) m = matte({ color: m.color, map: m.map, emissive: 0x5a6a4c, emissiveMap: m.map }, 1.4);   // 그늘진 쪽이 까맣지 않게
      if (m.map && /needle|lea/i.test(o.material.name + m.map.name)) {
        m.alphaTest = 0.42; m.transparent = false; m.side = THREE.DoubleSide;
        if (!LOW) { m.roughness = 0.82; m.envMapIntensity = 0.5; }
      }
      const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld);
      (treeParts[name] = treeParts[name] || []).push({ geo, mat: m });
    });
  });

  // ── 먼 나무: 미리 찍어 둔 그림 한 장으로 (가벼운 모드) ──
  const NEAR = 60;            // 이 거리 안은 진짜 나무
  const cards = {};           // 이름 → { geo, mat }
  function treeCard(name) {
    if (cards[name]) return cards[name];
    const box = new THREE.Box3(), sc2 = new THREE.Scene();
    for (const pt of treeParts[name]) { pt.geo.computeBoundingBox(); box.union(pt.geo.boundingBox); sc2.add(new THREE.Mesh(pt.geo, pt.mat)); }
    const r = Math.max(-box.min.x, box.max.x), y0 = Math.min(0, box.min.y), y1 = box.max.y;
    const l = sun.clone(); l.castShadow = false; l.position.copy(SUN_DIR).multiplyScalar(50); l.target = new THREE.Object3D();
    sc2.add(l, l.target, new THREE.HemisphereLight(0xcfe6ff, 0x3d5a26, 0.9));
    const cm = new THREE.OrthographicCamera(-r, r, (y1 - y0) / 2, -(y1 - y0) / 2, 1, 100);
    cm.position.set(0, (y0 + y1) / 2, -50); cm.lookAt(0, (y0 + y1) / 2, 0);
    const rt = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const oc = renderer.getClearColor(new THREE.Color()), oa = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc2, cm);
    renderer.setRenderTarget(null); renderer.setClearColor(oc, oa);
    const geo = new THREE.PlaneGeometry(2 * r, y1 - y0); geo.translate(0, (y0 + y1) / 2, 0);
    const mat = new THREE.MeshBasicMaterial({ map: rt.texture, alphaTest: 0.4 });
    mat.customProgramCacheKey = () => 'treecard';
    mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'vec4 tc = texture2D(map, vMapUv); diffuseColor.rgb *= tc.rgb / max(tc.a, 0.05); diffuseColor.a = tc.a;'); };
    return (cards[name] = { geo, mat });
  }
  let lod = [];               // 홀마다: { list, parts: [InstancedMesh], card }
  const lodAt = new THREE.Vector3(1e9, 0, 0);
  function updateTrees(cp) {
    if (!lod.length || cp.distanceToSquared(lodAt) < 9) return;
    lodAt.copy(cp);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3();
    for (const g of lod) {
      let a = 0, c = 0;
      for (const t of g.list) {
        P.set(t.x, t.y, t.z); S.set(t.s, t.sy, t.s);
        if (P.distanceToSquared(cp) < NEAR * NEAR) {
          q.setFromAxisAngle(up, t.a); m.compose(P, q, S);
          for (const im of g.parts) { im.setMatrixAt(a, m); im.setColorAt(a, t.col); }
          a++;
        } else {
          q.setFromAxisAngle(up, Math.atan2(cp.x - t.x, cp.z - t.z)); m.compose(P, q, S);
          g.card.setMatrixAt(c, m); g.card.setColorAt(c++, t.col);
        }
      }
      for (const im of [...g.parts, g.card]) { im.count = im === g.card ? c : a; im.visible = im.count > 0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    }
  }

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
  trailMat.customProgramCacheKey = () => 'trail';   // 카메라 코앞의 띠는 흐려서 화면을 가리지 않게
  trailMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.a *= smoothstep(4.0, 10.0, 1.0 / gl_FragCoord.w);'); };
  const trail = new THREE.Mesh(tGeo, trailMat); trail.frustumCulled = false; scene.add(trail);
  const oldTrails = new THREE.Group(); scene.add(oldTrails);

  // ── 겨냥선 · 목표 고리 ──
  const AIM_N = 60;
  const aimGeo = new THREE.BufferGeometry(); aimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(AIM_N * 3), 3));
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
  const bladeMat = new THREE.MeshLambertMaterial({ color: 0xb0c0a4, vertexColors: true, side: THREE.DoubleSide });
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

  let BK = null;     // 구운 홀 (높이 격자·표면 칸)
  function buildHole(h, bk) {
    H = h;
    if (!bk || bk.no !== h.no || bk.name !== h.name) bk = bakeHole(h, PX, LOW ? 2.5 : 1.25, LOW);
    BK = bk;
    for (const o of [...hole.children]) { o.traverse((x) => { if (x.geometry && !x.userData.shared) x.geometry.dispose(); if (x.isInstancedMesh) x.dispose(); }); }
    hole.clear(); lod = []; lodAt.set(1e9, 0, 0); oldTrails.clear();
    const b = bk.b, W = bk.W, Hh = bk.Hh;

    // 바닥 그림: 판정 함수로 칠하므로 보이는 것과 판정이 같다 (계산은 bake.js)
    const c0 = document.createElement('canvas'); c0.width = W; c0.height = Hh;
    c0.getContext('2d').putImageData(new ImageData(bk.rgba, W, Hh), 0, 0);
    // 경계를 살짝 부드럽게
    const c = document.createElement('canvas'); c.width = W; c.height = Hh;
    const g = c.getContext('2d'); g.filter = 'blur(1.2px)'; g.drawImage(c0, 0, 0); g.filter = 'none';
    mapCanvas = c;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const gMat = matte({ map: tex, roughness: 0.96, metalness: 0 }, 1.18);
    addDetail(gMat, 1);
    clipBox.value.set(b.x0 + 0.4, b.z0 + 0.4, b.x1 - 0.4, b.z1 - 0.4);
    const ground = new THREE.Mesh(terrainGeo(bk.grid, b), gMat);
    ground.receiveShadow = true;
    hole.add(ground);
    // 코스 바깥 땅 (거칠게, 살짝 아래로 → 코스 바닥과 겹쳐도 안 보임)
    const outer = new THREE.Mesh(terrainGeo(bk.outer, null, b), outerMat);
    outer.receiveShadow = true; hole.add(outer);

    // 물: 하늘을 비추는 수면
    // 먼 바닥판은 물보다 아래로 (실제 코스는 물이 낮을 수 있음)
    far.position.y = Math.min(-2.5, ...h.water.map((wa) => waterLevel(h, wa) - 1.5));
    for (const wa of h.water) {
      const wm = Array.isArray(wa) ? new THREE.MeshStandardMaterial({ color: 0x1d4a66, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.4 }) : new THREE.MeshStandardMaterial({ color: 0x1f5f8a, roughness: 0.1, metalness: 0.35, envMapIntensity: 1.1 });
      let w;
      if (Array.isArray(wa)) { w = new THREE.Mesh(new THREE.CircleGeometry(wa[2] + 2.5, 64), wm); w.position.set(wa[0], -0.45, wa[1]); }
      else {   // 실제 코스 물: 모양 그대로
        // 1m 넓히고 수면을 낮춰, 물가가 판정 경계에서 땅과 자연스럽게 만나게
        const P = wa.pts, N = P.length;
        let ar = 0; for (let i = 0; i < N; i++) { const p = P[i], q = P[(i + 1) % N]; ar += p[0] * q[1] - q[0] * p[1]; }
        const sg = ar > 0 ? 1 : -1;
        const sh = new THREE.Shape(P.map(([x, z], i) => {
          const p = P[(i + N - 1) % N], q = P[(i + 1) % N], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1;
          return new THREE.Vector2(x + dz / l * sg, -(z - dx / l * sg));
        }));
        w = new THREE.Mesh(new THREE.ShapeGeometry(sh), wm); w.position.y = waterLevel(h, wa) - 0.29;
      }
      w.rotation.x = -Math.PI / 2; hole.add(w);
    }

    // 나무: 자리는 bake.js 에서 계산
    const place = bk.place;
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    for (const [name, list] of Object.entries(place)) {
      const parts = treeParts[name];
      if (!parts || !list.length) continue;
      if (LOW && name !== 'bush_a') {   // 가까이는 진짜, 멀리는 그림 (updateTrees 가 나눔)
        const c = treeCard(name), mk = (geo, mat) => { const im = new THREE.InstancedMesh(geo, mat, list.length); im.userData.shared = true; im.frustumCulled = false; hole.add(im); return im; };
        lod.push({
          parts: parts.map((pt) => mk(pt.geo, pt.mat)), card: mk(c.geo, c.mat),
          list: list.map(([x, z, s, a, y]) => { const v = 0.82 + ((x * 7.13 + z * 3.7) % 1 + 1) % 1 * 0.3; return { x, y, z, s, a, sy: s * (0.9 + (a % 1) * 0.25), col: new THREE.Color(v, v * (0.97 + (a % 0.1)), v * 0.92) }; }),
        });
        continue;
      }
      for (const pt of parts) {
        const im = new THREE.InstancedMesh(pt.geo, pt.mat, list.length);
        im.userData.shared = true;
        list.forEach(([x, z, s, a, y], i) => {
          q.setFromAxisAngle(up, a);
          mtx.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s * (0.9 + (a % 1) * 0.25), s));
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
    pts.forEach(([x, z], i) => { mtx.makeTranslation(x, heightAt(h, x, z) + 0.5, z); stM.setMatrixAt(i, mtx); });
    stM.castShadow = true; hole.add(stM);

    // 티 마커
    for (const sx of [-2.6, 2.6]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10), new THREE.MeshStandardMaterial({ color: 0x2a5bd7, roughness: 0.3 }));
      m.position.set(h.tee[0] + sx, heightAt(h, h.tee[0] + sx, h.tee[1] + 1.2) + 0.1, h.tee[1] + 1.2); m.castShadow = true; hole.add(m);
    }

    // 깃발 + 컵 (흰·빨강 깃대, 홀 번호 깃발이 바람 부는 쪽으로 펄럭임, 깊이감 있는 컵)
    flag = new THREE.Group();
    const pc = document.createElement('canvas'); pc.width = 8; pc.height = 256;
    const px = pc.getContext('2d');
    for (let k = 0; k < 8; k++) { px.fillStyle = k % 2 ? '#d8262e' : '#fbfbf6'; px.fillRect(0, k * 32, 8, 32); }
    const poleTex = new THREE.CanvasTexture(pc); poleTex.colorSpace = THREE.SRGBColorSpace;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0135, 2.13, 12), new THREE.MeshStandardMaterial({ map: poleTex, roughness: 0.35, metalness: 0.05 }));
    pole.position.y = 1.065 - 0.04; pole.castShadow = true; flag.add(pole);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 8), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.3 }));
    cap.position.y = 2.1; flag.add(cap);
    // 깃발 천: 노랑 바탕 + 홀 번호, 바람 방향으로
    const fc = document.createElement('canvas'); fc.width = 256; fc.height = 176;
    const fx = fc.getContext('2d');
    const fg = fx.createLinearGradient(0, 0, 0, 176); fg.addColorStop(0, '#ffd83a'); fg.addColorStop(1, '#f2b705');
    fx.fillStyle = fg; fx.fillRect(0, 0, 256, 176);
    fx.fillStyle = 'rgba(0,0,0,.12)'; fx.fillRect(0, 0, 14, 176); fx.fillRect(0, 0, 256, 5); fx.fillRect(0, 171, 256, 5); fx.fillRect(251, 0, 5, 176);
    fx.fillStyle = '#c8161d'; fx.font = '900 120px "Arial Black", Arial, sans-serif'; fx.textAlign = 'center'; fx.textBaseline = 'middle';
    fx.fillText(String(h.no), 136, 94);
    const flagTex = new THREE.CanvasTexture(fc); flagTex.colorSpace = THREE.SRGBColorSpace; flagTex.anisotropy = 4;
    const FL = 0.56, FH = 0.38;
    const clothGeo = new THREE.PlaneGeometry(FL, FH, 24, 8); clothGeo.translate(FL / 2, -FH / 2, 0);
    const cloth = new THREE.Mesh(clothGeo, new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.85 }));
    cloth.castShadow = true;
    const clothG = new THREE.Group(); clothG.position.set(0, 2.08, 0);
    const wv = h.wind || [0, 0], ws = Math.hypot(wv[0], wv[1]);
    clothG.rotation.y = ws > 0.05 ? Math.atan2(-wv[1], wv[0]) : 0;
    clothG.add(cloth); flag.add(clothG);
    flag.userData.cloth = cloth; flag.userData.base = clothGeo.attributes.position.array.slice(); flag.userData.ws = ws; flag.userData.FL = FL;
    // 컵: 가운데로 갈수록 어두워지는 구멍 + 흰 라이너 + 잘린 흙 테두리
    const cc = document.createElement('canvas'); cc.width = cc.height = 128;
    const cx = cc.getContext('2d');
    const cg = cx.createRadialGradient(64, 70, 4, 64, 64, 64);
    cg.addColorStop(0, '#020302'); cg.addColorStop(0.62, '#0b0d0a'); cg.addColorStop(0.8, '#3a3f36'); cg.addColorStop(0.86, '#f4f4ef'); cg.addColorStop(0.93, '#d9dbd2'); cg.addColorStop(0.95, '#5b4630'); cg.addColorStop(1, 'rgba(70,55,35,0)');
    cx.fillStyle = cg; cx.fillRect(0, 0, 128, 128);
    const cupTex = new THREE.CanvasTexture(cc); cupTex.colorSpace = THREE.SRGBColorSpace;
    const cup = new THREE.Mesh(new THREE.CircleGeometry(0.066, 32), new THREE.MeshBasicMaterial({ map: cupTex, transparent: true, depthWrite: false }));
    cup.rotation.x = -Math.PI / 2; cup.position.y = 0.012; cup.renderOrder = 2; flag.add(cup);
    flag.position.set(h.pin[0], heightAt(h, h.pin[0], h.pin[1]), h.pin[1]);
    hole.add(flag);
    buildSlope(h, bk.slope);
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
      const s = surfQ(x, z);
      let hgt;
      if (s === 'rough' || s === 'ob') hgt = 0.09 + r() * 0.12;
      else if (s === 'fairway' || s === 'tee') { if (r() > 0.55) continue; hgt = 0.025 + r() * 0.02; }
      else if (s === 'fringe') hgt = 0.035 + r() * 0.02;
      else continue;
      if (Math.hypot(x - center[0], z - center[2]) < 0.25) continue;
      e.set((r() - 0.5) * 0.5, r() * Math.PI, (r() - 0.5) * 0.5);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, hy(x, z) - 0.01, z), q, new THREE.Vector3(1 + r() * 0.6, hgt, 1));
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
  let boost = 1;      // 연출 시점: 공을 더 크게, 궤적은 가늘게
  function setBoost(k) { boost = k; }
  function addTrail(p) {
    if (trailN >= MAXP) return;
    const w = (0.07 + Math.min(0.25, p[1] * 0.004)) / (boost > 1 ? 2.4 : 1);
    trailArr.set([p[0], p[1] + 0.1 - w, p[2], p[0], p[1] + 0.1 + w, p[2]], trailN * 6);
    trailN++;
    tGeo.setDrawRange(0, Math.max(0, (trailN - 1) * 6));
    tGeo.attributes.position.needsUpdate = true;
  }
  function setBall(p) {
    const gyy = hy(p[0], p[2]);
    ballY = Math.max(p[1], gyy - 0.2);
    ball.position.set(p[0], ballY + BALL_R * ball.scale.x, p[2]);
    const air = p[1] - gyy;
    shadow.position.set(p[0], gyy + 0.02, p[2]);
    shadow.visible = air > -0.02 && air < 30; shadow.material.opacity = 0.32 * Math.max(0, 1 - air / 30);
    ball.visible = air > -0.05;
  }
  function setAim(from, to, show) {
    aim.visible = ring.visible = show;
    if (!show) return;
    const a = aimGeo.attributes.position.array;
    for (let i = 0; i < AIM_N; i++) {
      const u = i / (AIM_N - 1), x = from[0] + (to[0] - from[0]) * u, z = from[2] + (to[2] - from[2]) * u;
      a[i * 3] = x; a[i * 3 + 1] = hy(x, z) + 0.06; a[i * 3 + 2] = z;
    }
    aimGeo.attributes.position.needsUpdate = true; aim.computeLineDistances();
    ring.position.set(to[0], hy(to[0], to[2]) + 0.07, to[2]);
    const r = Math.max(0.2, Math.hypot(to[0] - from[0], to[2] - from[2]) / 40); ring.scale.set(r, r, r);
  }
  // ── 반투명 골프채 (Blender 모델) + 잔상 ──
  const clubModels = {};
  const ghostMat = (o) => new THREE.MeshStandardMaterial({ color: 0xe8f7ff, emissive: 0x2a5a70, emissiveIntensity: 0.6, roughness: 0.25, metalness: 0.3, transparent: true, opacity: o, depthWrite: false });
  const clubRoot = new THREE.Group(); scene.add(clubRoot);
  const ghosts = [];          // [0] = 본체, 1.. = 잔상
  const clubReady = new GLTFLoader().loadAsync(new URL('../assets/clubs.glb', import.meta.url).href).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    for (const kind of ['driver', 'iron', 'putter']) {
      const src = gltf.scene.getObjectByName('club_' + kind);
      const geos = [];
      src.traverse((o) => { if (o.isMesh) { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); geos.push(g); } });
      let len = 0; for (const g of geos) { g.computeBoundingBox(); len = Math.max(len, -g.boundingBox.min.y); }
      for (const g of geos) {            // 헤드를 뺀 샤프트·그립은 2.5배 굵게
        const a = g.attributes.position.array;
        for (let i = 0; i < a.length; i += 3) if (a[i + 1] > -len + 0.06 && Math.hypot(a[i], a[i + 2]) < 0.03) { a[i] *= 2.5; a[i + 2] *= 2.5; }
        g.attributes.position.needsUpdate = true; g.computeBoundingSphere();
      }
      clubModels[kind] = { geos, len };
    }
    for (let i = 0; i < 5; i++) {
      const grp = new THREE.Group(); grp.visible = false; grp.userData.op = i ? 0.16 / i : 0.5;
      clubRoot.add(grp); ghosts.push(grp);
    }
  });
  let clubKind = null;
  function useClub(kind) {
    if (clubKind === kind || !clubModels[kind]) return;
    clubKind = kind;
    ghosts.forEach((grp) => { grp.clear(); for (const g of clubModels[kind].geos) grp.add(new THREE.Mesh(g, ghostMat(grp.userData.op))); });
  }
  // 채 자세: 공 옆에 선 오른손잡이 기준. 어깨를 중심으로 스윙 면에서 angle(도)만큼 돈다 (−: 백스윙, +: 팔로)
  const hist = [];
  let pipInfo = null, pipRect = null;
  const pipCam = new THREE.PerspectiveCamera(58, 1, 0.05, 3000);
  function setPip(r) { pipRect = r; }
  const ARC_N = 60, arcHist = [];
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_N * 2 * 3), 3));
  arcGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ARC_N * 2 * 3), 3));
  { const ix = []; for (let i = 0; i < ARC_N - 1; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } arcGeo.setIndex(ix); }
  const arc = new THREE.Mesh(arcGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  arc.frustumCulled = false; scene.add(arc);
  function drawArc(t) {
    while (arcHist.length && t - arcHist[0].t > 0.7) arcHist.shift();
    const P = arcGeo.attributes.position.array, C = arcGeo.attributes.color.array, n = arcHist.length;
    for (let i = 0; i < ARC_N; i++) {
      const e = arcHist[Math.max(0, n - ARC_N + i)] || arcHist[n - 1];
      if (!e) break;
      P.set([...e.head, ...e.inner], i * 6);
      const k = n ? Math.max(0, 1 - (t - e.t) / 0.7) * Math.min(1, e.sp / 300) : 0;
      C.set([0.3 * k, 0.85 * k, 1 * k, 0, 0, 0], i * 6);
    }
    arc.visible = n > 1;
    arcGeo.attributes.position.needsUpdate = true; arcGeo.attributes.color.needsUpdate = true;
  }
  const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
  function setClub(o) {
    if (!ghosts.length) return;
    if (!o || !o.show) { ghosts.forEach((g) => (g.visible = false)); hist.length = 0; arcHist.length = 0; arc.visible = false; return; }
    useClub(o.kind);
    const model = clubModels[o.kind];
    const B = new THREE.Vector3(o.ball[0], hy(o.ball[0], o.ball[2]), o.ball[2]);
    const T = new THREE.Vector3(Math.sin(o.aim), 0, Math.cos(o.aim));
    const R = new THREE.Vector3(-Math.cos(o.aim), 0, Math.sin(o.aim));      // 화면 오른쪽
    const side = R.clone().negate();                                         // 사람은 공의 왼쪽(화면 기준)에 선다
    const putt = o.kind === 'putter';
    const S = B.clone().addScaledVector(side, putt ? 0.42 : 0.78).add(new THREE.Vector3(0, putt ? 1.3 : 1.42, 0));     // 어깨
    const hands0 = B.clone().addScaledVector(side, putt ? 0.3 : 0.55).add(new THREE.Vector3(0, putt ? 0.82 : 0.76, 0));
    const head0 = B.clone().addScaledVector(side, 0.02).add(new THREE.Vector3(0, 0.015, 0));
    const v = head0.clone().sub(S);
    const n = new THREE.Vector3().crossVectors(v, T).normalize();
    // 어드레스 때 채 방향: +Y = 헤드→그립, -Z = 페이스(목표 쪽)
    const yA = hands0.clone().sub(head0).normalize();
    const zA = T.clone().negate().addScaledVector(yA, T.dot(yA)).normalize();
    const xA = new THREE.Vector3().crossVectors(yA, zA);
    const basis = new THREE.Matrix4().makeBasis(xA, yA, zA);
    const scl = hands0.distanceTo(head0) / model.len;
    const pose = (deg, face) => {
      _q.setFromAxisAngle(n, deg * Math.PI / 180);
      const hands = hands0.clone().sub(S).applyQuaternion(_q).add(S);
      const rot = new THREE.Matrix4().makeRotationFromQuaternion(_q).multiply(basis)
        .multiply(new THREE.Matrix4().makeRotationY((face || 0) * Math.PI / 180));
      return { hands, rot };
    };
    pipInfo = { B, side, putt };
    const cur = pose(o.angle, o.face);
    hist.unshift(cur); if (hist.length > 12) hist.length = 12;
    const fast = Math.abs(o.speed || 0) > 250;
    {
      const d = new THREE.Vector3(0, -1, 0).applyMatrix4(cur.rot), L = model.len * scl;
      if (Math.abs(o.speed || 0) > 60) arcHist.push({ t: o.time || 0, sp: Math.abs(o.speed), head: cur.hands.clone().addScaledVector(d, L).toArray(), inner: cur.hands.clone().addScaledVector(d, L - 0.32).toArray() });
      drawArc(o.time || 0);
    }
    ghosts.forEach((g, i) => {
      const pz = i === 0 ? cur : hist[i * 2];
      g.visible = !!pz && (i === 0 || fast);
      if (!g.visible) return;
      g.position.copy(pz.hands); g.quaternion.setFromRotationMatrix(pz.rot); g.scale.setScalar(scl);
      const op = (i === 0 ? 0.5 : 0.18 / i) * (o.opacity ?? 1);
      g.children.forEach((m) => (m.material.opacity = op));
    });
  }

  // ── 퍼팅 가이드: 땅을 따라 점 · 1m 눈금 · 2m 거리 숫자 ──
  const guide = new THREE.Group(); scene.add(guide);
  const dotGeo = new THREE.CircleGeometry(0.035, 10); dotGeo.rotateX(-Math.PI / 2);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
  const tickGeo = new THREE.PlaneGeometry(0.34, 0.035); tickGeo.rotateX(-Math.PI / 2);
  const tickMat = new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.95, depthWrite: false });
  const labelCache = {};
  function label(text) {
    if (labelCache[text]) return labelCache[text];
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    g.font = '800 44px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(text, 64, 34); g.fillStyle = '#ffe14a'; g.fillText(text, 64, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return (labelCache[text] = new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  }
  function setPuttGuide(from, aimRad, len, show) {
    guide.clear();
    guide.visible = !!show;
    if (!show) return;
    const dx = Math.sin(aimRad), dz = Math.cos(aimRad);
    const total = len + 1.5;
    for (let d = 0.3; d <= total; d += 0.25) {
      const x = from[0] + dx * d, z = from[2] + dz * d;
      const m = new THREE.Mesh(dotGeo, dotMat); m.position.set(x, hy(x, z) + 0.012, z); guide.add(m);
    }
    for (let d = 1; d <= total; d += 1) {
      const x = from[0] + dx * d, z = from[2] + dz * d;
      const t = new THREE.Mesh(tickGeo, tickMat); t.position.set(x, hy(x, z) + 0.014, z); t.rotation.y = aimRad; guide.add(t);
      if (d % 2 === 0) {
        const sp = new THREE.Sprite(label(d + 'm')); sp.position.set(x - dz * 0.45, hy(x, z) + 0.12, z + dx * 0.45); sp.scale.set(0.5, 0.25, 1); guide.add(sp);
      }
    }
  }

  // ── 그린 경사: 내리막 쪽으로 흐르는 점 (퍼팅 때만) ──
  let slopeDots = null, slopeData = null;
  function buildSlope(h, pts) {
    if (slopeDots) { scene.remove(slopeDots); slopeDots.geometry.dispose(); }
    const g = new THREE.CircleGeometry(0.075, 8); g.rotateX(-Math.PI / 2);
    slopeDots = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }), pts.length);
    slopeDots.frustumCulled = false; slopeDots.visible = false;
    const col = new THREE.Color();
    pts.forEach((p, i) => { const k = Math.min(1, p[4] / 0.04); slopeDots.setColorAt(i, col.setRGB(0.6 + 0.4 * k, 1 - 0.55 * k, 1 - 0.8 * k)); });
    slopeData = pts; scene.add(slopeDots);
  }
  function showSlope(on) { if (slopeDots) slopeDots.visible = on; }
  function animSlope(time) {
    if (!slopeDots || !slopeDots.visible) return;
    const m = new THREE.Matrix4();
    slopeData.forEach(([x, z, dx, dz, k], i) => {
      const ph = ((time * (0.35 + k * 10)) + (x * 0.37 + z * 0.21)) % 1;
      const px = x + dx * ph * 0.9, pz = z + dz * ph * 0.9;
      m.makeTranslation(px, hy(px, pz) + 0.015, pz); slopeDots.setMatrixAt(i, m);
    });
    slopeDots.instanceMatrix.needsUpdate = true;
  }

  // ── 홀 효과: 들어갈 듯할 때 숨 쉬는 고리, 들어가면 빛 알갱이 ──
  const fxMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
  const glow = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), fxMat(0xffd76a, 0)); m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 3; scene.add(m); return m; });
  const SPK = 90, spkV = new Float32Array(SPK * 3), spkG = new THREE.BufferGeometry();
  spkG.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPK * 3), 3));
  const spk = new THREE.Points(spkG, new THREE.PointsMaterial({ color: 0xffdc7a, size: 0.06, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
  spk.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_particle_fragment>', 'diffuseColor.a *= smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));'); };
  spk.visible = false; spk.frustumCulled = false; scene.add(spk);
  let glowOn = false, burstT = -1, fxT = 0;
  function cupGlow(on) { glowOn = on; }
  function cupBurst() {
    burstT = 0; glowOn = false;
    for (let i = 0; i < SPK; i++) { const a = Math.random() * 6.283, r = 0.15 + Math.random() * 0.75; spkV[i * 3] = Math.cos(a) * r; spkV[i * 3 + 1] = 1.2 + Math.random() * 1.9; spkV[i * 3 + 2] = Math.sin(a) * r; }
  }
  function cupFx(time) {
    const dt = Math.max(0, Math.min(0.1, time - fxT)); fxT = time;
    if (!H || (!glowOn && burstT < 0)) { glow[0].visible = glow[1].visible = spk.visible = false; return; }
    const [px, pz] = H.pin, y = hy(px, pz);
    if (burstT >= 0) burstT += dt;
    glow.forEach((m, i) => {
      const u = burstT >= 0 ? Math.min(1, burstT / (0.7 + i * 0.35)) : (time * 1.1 + i * 0.5) % 1;
      const s = burstT >= 0 ? 0.08 + u * (0.9 + i * 0.5) : 0.42 - 0.32 * u;   // 들어갈 듯: 홀로 모여듦 / 들어감: 퍼져 나감
      m.position.set(px, y + 0.03, pz); m.scale.setScalar(s); m.visible = u < 1;
      m.material.opacity = burstT >= 0 ? 0.9 * (1 - u) : 0.75 * Math.sin(Math.PI * u);
    });
    spk.visible = burstT >= 0 && burstT < 1.5;
    if (spk.visible) {
      const a = spkG.attributes.position.array, t = burstT;
      for (let i = 0; i < SPK; i++) { a[i * 3] = px + spkV[i * 3] * t; a[i * 3 + 1] = Math.max(y + 0.01, y + spkV[i * 3 + 1] * t - 2.4 * t * t); a[i * 3 + 2] = pz + spkV[i * 3 + 2] * t; }
      spkG.attributes.position.needsUpdate = true; spk.material.opacity = Math.min(1, (1.5 - t) * 1.6);
    }
    if (burstT > 1.6) burstT = -1;
  }

  // 그림자 범위를 보는 곳에 맞춘다
  const focus = new THREE.Vector3();
  function setFocus(p) { focus.set(p[0], 0, p[2]); }
  // 화면이 느리면 그리는 해상도를 낮춘다 (0.5~1배)
  function setScale(k) { k = Math.max(0.5, Math.min(1, k)); if (Math.abs(k - scale) < 0.01) return; scale = k; localStorage.setItem('golfScale2', k.toFixed(2)); renderer.setPixelRatio(baseRatio * k); const c = renderer.domElement; renderer.setSize(c.clientWidth, c.clientHeight, false); }
  function resize(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function render(time) {
    skyU.time.value = time; grassU.time.value = time;
    sky.position.copy(camera.position);
    const bd = camera.position.distanceTo(ball.position);
    // 25m 안은 실제 크기 (홀보다 작게), 멀어지면 보이도록 키움
    const nearPin = H && Math.hypot(ball.position.x - H.pin[0], ball.position.z - H.pin[1]) < 5;
    let bs = Math.max(nearPin ? 1 : 1.8, bd > 25 ? Math.min(14, 1 + (bd - 25) / 8) : 1);
    if (boost > 1) bs = Math.max(bs, Math.min(8, bd * 0.32));
    ball.scale.setScalar(bs); shadow.scale.setScalar(bs);
    ball.position.y = ballY + BALL_R * bs;
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(SUN_DIR, 300);
    if (flag) {   // 깃발 펄럭임
      const g = flag.userData.cloth.geometry, a = g.attributes.position.array, b0 = flag.userData.base;
      const ws = flag.userData.ws, FL = flag.userData.FL;
      const droop = Math.max(0.15, 1.1 - ws * 0.35), sp = 5 + ws * 1.8, amp = 0.035 + ws * 0.02;
      for (let i = 0; i < a.length; i += 3) {
        const x = b0[i], y = b0[i + 1], u = x / FL;
        const d = droop * u * (0.8 + 0.2 * Math.sin(time * 1.3));
        a[i] = x * Math.cos(d);
        a[i + 1] = y - x * Math.sin(d) * 0.85;
        a[i + 2] = (Math.sin(time * sp - u * 7) * amp + Math.sin(time * sp * 1.7 - u * 13 + y * 6) * amp * 0.35) * (0.15 + u);
      }
      g.computeVertexNormals();
      g.attributes.position.needsUpdate = true;
    }
    animSlope(time);
    updateTrees(camera.position);
    cupFx(time);
    renderer.render(scene, camera);
    // 작은 화면: 채를 정면에서 본 모습
    if (pipRect && pipInfo && ghosts[0] && ghosts[0].visible) {
      const { B, side, putt } = pipInfo, d = putt ? 2.1 : 3.3;
      pipCam.position.copy(B).addScaledVector(side, -d + 0.4).add(new THREE.Vector3(0, putt ? 0.7 : 1.15, 0));
      pipCam.lookAt(B.clone().addScaledVector(side, 0.4).add(new THREE.Vector3(0, putt ? 0.55 : 1.0, 0)));
      pipCam.aspect = pipRect.w / pipRect.h; pipCam.updateProjectionMatrix();
      const H = renderer.domElement.clientHeight;
      renderer.setScissorTest(true);
      renderer.setViewport(pipRect.x, H - pipRect.y - pipRect.h, pipRect.w, pipRect.h);
      renderer.setScissor(pipRect.x, H - pipRect.y - pipRect.h, pipRect.w, pipRect.h);
      sky.position.copy(pipCam.position);
      renderer.render(scene, pipCam);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, renderer.domElement.clientWidth, H);
    }
  }
  return { bakeOpts: { PX, step: LOW ? 2.5 : 1.25, LOW }, scene, camera, ready: Promise.all([ready, clubReady]), setClub, setPip, get pipOn() { return !!(pipRect && ghosts[0] && ghosts[0].visible); }, setPuttGuide, setBoost, cupGlow, cupBurst, buildSlope, showSlope, groundY: (x, z) => hy(x, z), buildHole, placeGrass, setFocus, setBall, addTrail, clearTrail, setAim, resize, render, setScale, get scale() { return scale; }, get mapCanvas() { return mapCanvas; } };
}
