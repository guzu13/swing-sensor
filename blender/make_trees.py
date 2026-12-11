# Blender 로 코스 나무(소나무 2 · 활엽수 2 · 덤불 1)를 만들어 GLB 로 내보낸다.
# 잎 · 솔잎 · 나무껍질 그림을 직접 그리고, 잎은 얇은 판(카드)에 입힌다 (게임용 나무 방식).
# 실행: blender -b -P make_trees.py -- <출력.glb>
import bpy, bmesh, math, random, sys
from mathutils import Vector, Matrix, noise

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'trees.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)

# ───────── 그림 그리기 ─────────
class Canvas:
    def __init__(s, w, h):
        s.w, s.h = w, h
        s.px = [0.0] * (w * h * 4)
    def blend(s, x, y, r, g, b, a=1.0):
        if 0 <= x < s.w and 0 <= y < s.h:
            i = (y * s.w + x) * 4
            p = s.px
            ia = 1 - a
            p[i] = p[i] * ia + r * a; p[i + 1] = p[i + 1] * ia + g * a; p[i + 2] = p[i + 2] * ia + b * a
            p[i + 3] = min(1.0, p[i + 3] + a)
    def line(s, x0, y0, x1, y1, col, th=1.0):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        for k in range(n + 1):
            t = k / n
            x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            r = th * (1 - 0.5 * t)
            for dx in range(-int(r), int(r) + 1):
                for dy in range(-int(r), int(r) + 1):
                    if dx * dx + dy * dy <= r * r + 0.3:
                        s.blend(int(x + dx), int(y + dy), *col)
    def ellipse(s, cx, cy, a, b, ang, col, shade=0.25):
        ca, sa = math.cos(ang), math.sin(ang)
        R = int(max(a, b)) + 1
        for dy in range(-R, R + 1):
            for dx in range(-R, R + 1):
                u = (dx * ca + dy * sa) / a
                v = (-dx * sa + dy * ca) / b
                # 끝이 뾰족한 잎 모양
                d = u * u + v * v / max(0.05, (1 - u * u * 0.55))
                if d <= 1:
                    k = 1 - shade * (0.5 + 0.5 * v) - 0.12 * (1 - abs(v) < 0.12)
                    s.blend(int(cx + dx), int(cy + dy), col[0] * k, col[1] * k, col[2] * k, 1.0)
    def image(s, name):
        img = bpy.data.images.new(name, s.w, s.h, alpha=True)
        img.pixels.foreach_set(s.px)
        img.pack()
        return img

rnd = random.Random(11)

def needle_tex():
    c = Canvas(512, 256)
    # 줄기는 왼쪽(나무 쪽)에서 오른쪽 끝까지, 가운데 높이
    for x in range(0, 500, 2):
        t = x / 500
        L = 112 * (1 - t) ** 0.6 + 20
        for side in (-1, 1):
            for j in range(3):
                ang = math.radians(rnd.uniform(35, 70)) * side
                ln = L * rnd.uniform(0.75, 1.05)
                g = rnd.uniform(0.75, 1.15)
                col = (0.07 * g, 0.20 * g + 0.05 * t, 0.08 * g)
                c.line(x, 128, x + math.cos(ang) * ln, 128 + math.sin(ang) * ln, (*col, 0.95), 1.6)
    c.line(0, 128, 505, 128, (0.25, 0.17, 0.10, 1), 3)
    return c.image('needles')

def leaf_tex():
    c = Canvas(512, 512)
    # 잔가지
    for k in range(9):
        a = k / 9 * math.tau + rnd.uniform(-.2, .2)
        c.line(256, 256, 256 + math.cos(a) * 200, 256 + math.sin(a) * 200, (0.22, 0.15, 0.09, 1), 2.2)
    for i in range(1100):
        r = 230 * math.sqrt(rnd.random()) ** 0.8
        a = rnd.random() * math.tau
        x, y = 256 + math.cos(a) * r, 256 + math.sin(a) * r
        g = rnd.uniform(0.7, 1.25)
        hue = rnd.random()
        col = ((0.13 + 0.10 * hue) * g, (0.30 + 0.12 * hue) * g, 0.07 * g)
        c.ellipse(x, y, rnd.uniform(11, 17), rnd.uniform(5, 8), a + rnd.uniform(-0.6, 0.6), col)
    return c.image('leaves')

def bark_tex():
    c = Canvas(128, 256)
    for y in range(256):
        for x in range(128):
            n = noise.noise(Vector((x * 0.11, y * 0.012, 0))) * 0.5 + noise.noise(Vector((x * 0.5, y * 0.05, 3))) * 0.25
            k = 0.75 + n * 0.6
            ridge = 0.85 + 0.15 * math.sin(x * 0.35 + n * 4)
            c.blend(x, y, 0.30 * k * ridge, 0.21 * k * ridge, 0.14 * k * ridge, 1)
    return c.image('bark')

NEEDLE_IMG, LEAF_IMG, BARK_IMG = needle_tex(), leaf_tex(), bark_tex()

def tex_mat(name, img, alpha):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha:
        nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
        m.surface_render_method = 'DITHERED'
        m.use_backface_culling = False
    b.inputs['Roughness'].default_value = 0.85
    return m

BARK = tex_mat('bark', BARK_IMG, False)
NEEDLE = tex_mat('needles', NEEDLE_IMG, True)
LEAF = tex_mat('leaves', LEAF_IMG, True)

# ───────── 모양 만들기 ─────────
def new_obj(name, mats):
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    for m in mats: me.materials.append(m)
    return ob, me

def quad(bm, uv, pts, uvs, mi):
    vs = [bm.verts.new(p) for p in pts]
    f = bm.faces.new(vs)
    f.material_index = mi
    for loop, t in zip(f.loops, uvs): loop[uv].uv = t
    return f

def trunk(bm, uv, h, r0, r1, segs=9, rings=6, bend=0.0, seed=0, mi=0, base=Vector((0, 0, 0)), axis=Vector((0, 0, 1))):
    q = Vector((0, 0, 1)).rotation_difference(axis.normalized())
    rows = []
    for j in range(rings + 1):
        t = j / rings
        r = r0 + (r1 - r0) * t
        off = Vector((noise.noise(Vector((t * 2, seed, 0))), noise.noise(Vector((t * 2, seed, 5))), 0)) * bend * t
        row = []
        for i in range(segs):
            a = i / segs * math.tau
            p = Vector((math.cos(a) * r, math.sin(a) * r, t * h)) + off
            row.append(bm.verts.new(base + q @ p))
        rows.append(row)
    for j in range(rings):
        for i in range(segs):
            a, b = rows[j][i], rows[j][(i + 1) % segs]
            c, d = rows[j + 1][(i + 1) % segs], rows[j + 1][i]
            f = bm.faces.new((a, b, c, d)); f.material_index = mi
            u0, u1 = i / segs * 2, (i + 1) / segs * 2
            for loop, t in zip(f.loops, [(u0, j / rings * h / 3), (u1, j / rings * h / 3), (u1, (j + 1) / rings * h / 3), (u0, (j + 1) / rings * h / 3)]):
                loop[uv].uv = t
    return base + q @ (Vector((0, 0, h)))

def pine(name, H, seed):
    ob, me = new_obj(name, [BARK, NEEDLE])
    bm = bmesh.new(); uv = bm.loops.layers.uv.new()
    r = random.Random(seed)
    trunk(bm, uv, H * 0.96, H * 0.028, H * 0.006, seed=seed, bend=0.15)
    levels = 24
    for lv in range(levels):
        t = lv / (levels - 1)
        z = H * (0.22 + 0.74 * t)
        L = (1 - t) ** 0.85 * H * 0.30 + 0.5
        n = 8 if t < 0.7 else 5
        for k in range(n):
            a = (k / n + r.uniform(-0.08, 0.08) + lv * 0.37) * math.tau
            d = Vector((math.cos(a), math.sin(a), 0))
            side = Vector((-d.y, d.x, 0))
            droop = -0.35 * L - r.uniform(0, 0.2) * L
            w = L * 0.62 + 0.3
            base = Vector((0, 0, z)) + d * 0.1
            tip = base + d * L + Vector((0, 0, droop))
            # 수평 판 + 약간 세운 판 두 장
            for tilt in (0.0, 0.7, -0.5):
                up = (side * math.cos(tilt) + Vector((0, 0, 1)) * math.sin(tilt)) * w / 2
                quad(bm, uv, [base - up * 0.4, tip - up, tip + up, base + up * 0.4],
                     [(0, 0), (1, 0), (1, 1), (0, 1)], 1)
    bm.to_mesh(me); bm.free()
    return ob

def broadleaf(name, H, seed):
    ob, me = new_obj(name, [BARK, LEAF])
    bm = bmesh.new(); uv = bm.loops.layers.uv.new()
    r = random.Random(seed)
    top = trunk(bm, uv, H * 0.5, H * 0.04, H * 0.022, seed=seed, bend=0.4)
    tips = []
    for k in range(5):
        a = k / 5 * math.tau + r.uniform(-0.3, 0.3)
        ax = Vector((math.cos(a), math.sin(a), r.uniform(1.0, 1.8)))
        start = Vector((0, 0, H * r.uniform(0.38, 0.5)))
        end = trunk(bm, uv, H * r.uniform(0.32, 0.42), H * 0.018, H * 0.006, segs=6, rings=3, seed=seed + k, bend=0.3, base=start, axis=ax)
        tips.append(end)
    # 잎 덩어리 여러 개 (가지 끝 + 가운데 위) 표면에 바깥을 보는 잎 카드
    clumps = [(t + Vector((0, 0, H * 0.05)), H * r.uniform(0.17, 0.23)) for t in tips]
    clumps += [(Vector((r.uniform(-.1, .1) * H, r.uniform(-.1, .1) * H, H * 0.83)), H * 0.22),
               (Vector((0, 0, H * 0.66)), H * 0.25)]
    for ci, (cc, R) in enumerate(clumps):
        for i in range(34):
            u = r.uniform(-0.75, 1); th = r.uniform(0, math.tau)
            rr = math.sqrt(1 - u * u)
            nrm = Vector((rr * math.cos(th), rr * math.sin(th), u)).normalized()
            depth = r.uniform(0.6, 1.05)
            c = cc + Vector((nrm.x * R * depth, nrm.y * R * depth, nrm.z * R * 0.8 * depth))
            s = H * r.uniform(0.09, 0.13)
            t1 = nrm.cross(Vector((0, 0, 1)))
            if t1.length < 0.1: t1 = Vector((1, 0, 0))
            t1.normalize(); t2 = nrm.cross(t1)
            rot = r.uniform(0, math.tau)
            a1 = t1 * math.cos(rot) + t2 * math.sin(rot); a2 = nrm.cross(a1)
            quad(bm, uv, [c - a1 * s - a2 * s, c + a1 * s - a2 * s, c + a1 * s + a2 * s, c - a1 * s + a2 * s],
                 [(0, 0), (1, 0), (1, 1), (0, 1)], 1)
    bm.to_mesh(me); bm.free()
    return ob

def bush(name, seed):
    ob, me = new_obj(name, [LEAF])
    bm = bmesh.new(); uv = bm.loops.layers.uv.new()
    r = random.Random(seed)
    for i in range(26):
        th = r.uniform(0, math.tau); u = r.uniform(0.1, 1)
        nrm = Vector((math.cos(th) * (1 - u * u) ** .5, math.sin(th) * (1 - u * u) ** .5, u)).normalized()
        c = Vector((nrm.x * 0.9, nrm.y * 0.9, 0.45 + nrm.z * 0.5))
        s = r.uniform(0.45, 0.6)
        t1 = nrm.cross(Vector((0, 0, 1)))
        if t1.length < .1: t1 = Vector((1, 0, 0))
        t1.normalize(); t2 = nrm.cross(t1)
        quad(bm, uv, [c - t1 * s - t2 * s, c + t1 * s - t2 * s, c + t1 * s + t2 * s, c - t1 * s + t2 * s], [(0, 0), (1, 0), (1, 1), (0, 1)], 0)
    bm.to_mesh(me); bm.free()
    return ob

pine('pine_a', 14, 1); pine('pine_b', 11, 5)
broadleaf('oak_a', 11, 3); broadleaf('oak_b', 9, 9)
bush('bush_a', 4)
for ob in bpy.context.collection.objects:
    for p in ob.data.polygons: p.use_smooth = True

bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_yup=True, export_image_format='WEBP' if False else 'AUTO')
print('완료', out, [o.name for o in bpy.context.collection.objects], sum(len(o.data.polygons) for o in bpy.context.collection.objects), '면')
