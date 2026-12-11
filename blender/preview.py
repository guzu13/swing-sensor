# GLB 를 불러와 한 줄로 세우고 미리보기 PNG 렌더
import bpy, sys, math
args = sys.argv[sys.argv.index('--') + 1:]
src, out = args[0], args[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for i, o in enumerate(sorted(obs, key=lambda o: o.name)):
    o.location = ((i - (len(obs) - 1) / 2) * 9, 0, 0)
bpy.ops.mesh.primitive_plane_add(size=200)
g = bpy.context.object; m = bpy.data.materials.new('g'); m.use_nodes = True
m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.15, 0.35, 0.1, 1); g.data.materials.append(m)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam)
cam.location = (0, -42, 9); cam.rotation_euler = (math.radians(82), 0, 0); bpy.context.scene.camera = cam
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4
sun.rotation_euler = (math.radians(50), math.radians(20), math.radians(30)); bpy.context.collection.objects.link(sun)
w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.75, 0.95, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.8
s = bpy.context.scene; s.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
s.render.resolution_x, s.render.resolution_y = 1000, 420
s.render.filepath = out
bpy.ops.render.render(write_still=True)
print('렌더 완료', out)
