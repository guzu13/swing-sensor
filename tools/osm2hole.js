// 오픈스트리트맵 골프장 자료(Overpass JSON) → 게임 코스 한 홀
// 실행: node osm2hole.js <overpass.json> <홀번호> [게임 홀 번호] [이름] [파]   → 코스 자료(JS 객체)를 출력 (지도에 파가 없으면 넣기)
// 좌표: 티를 (0,0), 티→그린 방향을 +z 로 돌려 맞춘다 (게임 화면은 +x 가 왼쪽). 자료 © OpenStreetMap 기여자 (ODbL)
const fs = require('fs');
const [, , file, ref, no = '4', name, parArg] = process.argv;
const J = JSON.parse(fs.readFileSync(file, 'utf8')).elements;
const hole = J.find((e) => e.tags && e.tags.golf === 'hole' && String(e.tags.ref) === String(ref));
if (!hole) throw new Error('홀 없음: ' + ref);
const lat0 = hole.geometry[0].lat, lon0 = hole.geometry[0].lon, kx = Math.cos(lat0 * Math.PI / 180) * 111320, kz = 110540;
const en = (p) => [(p.lon - lon0) * kx, (p.lat - lat0) * kz];
const end = en(hole.geometry[hole.geometry.length - 1]), L = Math.hypot(...end), de = end[0] / L, dn = end[1] / L;
const loc = (p) => { const [e, n] = en(p); return [+(-(e * dn - n * de)).toFixed(1), +(e * de + n * dn).toFixed(1)]; };   // 화면에서 +x 가 왼쪽이라 실제 지도와 같게 뒤집음
const line = hole.geometry.map(loc);
const OB = 45;
// 중심선까지 거리
function lineD(x, z) {
  let d = 1e9;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    d = Math.min(d, Math.hypot(x - ax - dx * u, z - az - dz * u));
  }
  return d;
}
const poly = (e) => { let p = e.geometry.map(loc); if (p.length > 2 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop(); return p; };
const near = (p, m) => p.some(([x, z]) => lineD(x, z) < m);
const bb = (p) => [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];
const shape = (p) => ({ bb: bb(p), pts: p });
const area = (p) => Math.abs(p.reduce((s, [x, z], i) => { const [x2, z2] = p[(i + 1) % p.length]; return s + x * z2 - x2 * z; }, 0)) / 2;
const centroid = (p) => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const closed = (e) => e.geometry.length > 3;

const ways = J.filter((e) => e.type === 'way' && e.tags && e.geometry && closed(e));
const greens = ways.filter((e) => e.tags.golf === 'green').map(poly);
const last = line[line.length - 1];
const greenPts = greens.sort((a, b) => Math.hypot(...centroid(a).map((v, i) => v - last[i])) - Math.hypot(...centroid(b).map((v, i) => v - last[i])))[0];
const gc = centroid(greenPts), gr = Math.sqrt(area(greenPts) / Math.PI);
const fairways = ways.filter((e) => e.tags.golf === 'fairway').map(poly).filter((p) => near(p, 20));
const bunkers = ways.filter((e) => e.tags.golf === 'bunker').map(poly).filter((p) => near(p, OB) && area(p) > 4);
const water = ways.filter((e) => /water_hazard/.test(e.tags.golf || '') || e.tags.natural === 'water').map(poly).filter((p) => near(p, OB + 10));
// 한 홀에 그린이 둘이면 안 쓰는 그린은 짧은 잔디(페어웨이)로
for (const p of greens) if (p !== greenPts && Math.hypot(...centroid(p).map((v, i) => v - gc[i])) < 70 && near(p, OB)) fairways.push(p);
// 그린과 겹치는 물·벙커: 그린 둘레를 도려낸다 (물은 4m, 벙커는 1.5m)
const inside = (p, [x, z]) => p.reduce((c, [bx, bz], i) => { const [ax, az] = p[(i + p.length - 1) % p.length]; return (bz > z) !== (az > z) && x < (ax - bx) * (z - bz) / (az - bz) + bx ? !c : c; }, false);
const cut = (m) => (p) => (p.some((q) => inside(greenPts, q)) || greenPts.some((q) => inside(p, q)) ? { ...shape(p), cut: m } : shape(p));
// 핀: 그린 가운데에서 살짝 뒤
const pv = [gc[0] - line[line.length - 2][0], gc[1] - line[line.length - 2][1]], pl = Math.hypot(...pv) || 1;
const pin = [+(gc[0] + pv[0] / pl * gr * 0.3).toFixed(1), +(gc[1] + pv[1] / pl * gr * 0.3).toFixed(1)];
line[line.length - 1] = [+gc[0].toFixed(1), +gc[1].toFixed(1)];
const out = {
  no: +no, par: +(parArg || hole.tags.par), name: name || `OSM ${ref}번`, osm: true,
  tee: [0, 0], line, fwStart: 0, fwHalf: 16, ob: OB,
  green: [+gc[0].toFixed(1), +gc[1].toFixed(1), +gr.toFixed(1)], greenPoly: shape(greenPts), pin,
  fairways: fairways.map(shape), bunkers: bunkers.map(cut(1.5)), water: water.map(cut(4)),
  wind: [0.9, -0.7], slope: [-0.014, 0.012],
};
console.error(`홀 ${ref} 파${out.par} 길이 ${Math.round(L)}m · 그린 반지름 ${gr.toFixed(1)}m · 페어웨이 ${fairways.length} · 벙커 ${bunkers.length} · 물 ${water.length}`);
console.log(JSON.stringify(out));
