# Blender 로 골프채 3종(드라이버 · 아이언 · 퍼터)을 만들어 GLB 로 내보낸다.
# 좌표: 그립 끝이 원점, 샤프트는 -Z 방향(아래), 헤드 페이스는 +Y 를 본다 (three 에서 Y-up 으로 바뀜)
# 실행: blender -b -P make_clubs.py -- <출력.glb>
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'clubs.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, rgb, metal, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    return m
STEEL = mat('steel', (0.85, 0.87, 0.9), 1.0, 0.22)
GRIP = mat('grip', (0.05, 0.05, 0.06), 0.0, 0.7)
HEAD = mat('head', (0.08, 0.09, 0.11), 0.6, 0.3)
FACE = mat('face', (0.7, 0.72, 0.75), 1.0, 0.35)

def obj(name):
    me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    for m in (STEEL, GRIP, HEAD, FACE): me.materials.append(m)
    return ob, me

def tube(bm, z0, z1, r0, r1, mi, segs=16):
    res = bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r0, radius2=r1, depth=abs(z1 - z0))
    for v in res['verts']: v.co.z += (z0 + z1) / 2
    for f in {f for v in res['verts'] for f in v.link_faces}: f.material_index = mi

def shaft(bm, L):
    tube(bm, -0.27, 0.0, 0.0125, 0.0145, 1)            # 그립
    tube(bm, -L, -0.27, 0.0045, 0.0105, 0)              # 샤프트
    tube(bm, -L - 0.03, -L + 0.02, 0.0065, 0.0055, 1)   # 호젤 페럴

def place(bm, verts, m):
    for v in verts: v.co = m @ v.co

def driver(L=1.12):
    ob, me = obj('club_driver'); bm = bmesh.new(); shaft(bm, L)
    res = bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=16, radius=1)
    vs = res['verts']
    for v in vs:
        x, y, z = v.co
        # 뒤가 둥글고 앞(페이스)이 평평한 헤드
        y = y * 0.055 + 0.02
        if y > 0.055: y = 0.055 + (y - 0.055) * 0.2
        v.co = Vector((x * 0.062 + 0.045, y, z * 0.028 - 0.005))
    place(bm, vs, Matrix.Translation((0, 0, -L - 0.02)) @ Matrix.Rotation(math.radians(32), 4, 'Y'))
    for f in {f for v in vs for f in v.link_faces}: f.material_index = 2
    bm.to_mesh(me); bm.free(); return ob

def iron(L=0.96):
    ob, me = obj('club_iron'); bm = bmesh.new(); shaft(bm, L)
    res = bmesh.ops.create_cube(bm, size=1)
    vs = res['verts']
    for v in vs:
        x, y, z = v.co
        w = 0.078 * (x + 0.5)
        top = 0.022 + 0.022 * (x + 0.5)          # 토 쪽이 높다
        v.co = Vector((w - 0.005, y * 0.012 + 0.008 - (0.008 if z < 0 else 0), (z + 0.5) * top - 0.025))
    place(bm, vs, Matrix.Translation((0, 0, -L - 0.005)) @ Matrix.Rotation(math.radians(30), 4, 'Y') @ Matrix.Rotation(math.radians(-8), 4, 'X'))
    for f in {f for v in vs for f in v.link_faces}: f.material_index = 3
    bm.to_mesh(me); bm.free(); return ob

def putter(L=0.86):
    ob, me = obj('club_putter'); bm = bmesh.new(); shaft(bm, L)
    res = bmesh.ops.create_cube(bm, size=1)
    vs = res['verts']
    for v in vs:
        x, y, z = v.co
        v.co = Vector((x * 0.105 + 0.035, y * 0.03 - 0.004, z * 0.022 - 0.011))
    place(bm, vs, Matrix.Translation((0, 0, -L - 0.01)) @ Matrix.Rotation(math.radians(20), 4, 'Y'))
    for f in {f for v in vs for f in v.link_faces}: f.material_index = 2
    bm.to_mesh(me); bm.free(); return ob

driver(); iron(); putter()
for ob in bpy.context.collection.objects:
    for p in ob.data.polygons: p.use_smooth = True
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_yup=True)
print('완료', out, [o.name for o in bpy.context.collection.objects])
