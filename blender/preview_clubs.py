import bpy, sys, math
args = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=args[0])
obs = sorted([o for o in bpy.context.scene.objects if o.type == 'MESH'], key=lambda o: o.name)
for i, o in enumerate(obs): o.location = ((i - 1) * 0.35, 0, 1.2)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam)
cam.location = (0.9, -1.6, 0.35); cam.rotation_euler = (math.radians(83), 0, math.radians(30)); bpy.context.scene.camera = cam
cam.data.lens = 50
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 5
sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(40)); bpy.context.collection.objects.link(sun)
w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.35, 0.45, 0.55, 1)
s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y = 900, 500; s.render.filepath = args[1]
bpy.ops.render.render(write_still=True)
