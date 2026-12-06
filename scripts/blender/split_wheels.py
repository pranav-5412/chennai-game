# Split baked-in wheels out of a vehicle mesh so the game can spin / steer them.
# blender -b --factory-startup --python split_wheels.py -- <in.gltf|glb> <out.glb> <wheels json>
# wheels json: [{"name": "wheel_f", "c": [x, y, z], "r": 0.24, "hw": 0.08}, ...] in glTF axes (+y up, metres).
# Every face whose centre lies inside a wheel's cylinder (radius r round its x axis, half width hw)
# moves to its own object named after the wheel; the rest stays the body. Exported as one glb.
# Faces are picked by their centre: picking by vertex would also grab body faces that touch the tyre.
import bpy, bmesh, json, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
src, out, wheels = argv[0], argv[1], json.loads(argv[2])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
bpy.ops.object.select_all(action='DESELECT')
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
# Bake transforms so face centres are in world space.
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if len(meshes) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body_name = body.name

def to_blender(c):  # glTF (x, y, z) -> Blender (x, -z, y)
    return Vector((c[0], -c[2], c[1]))

for w in wheels:
    c = to_blender(w['c'])
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(body.data)
    bpy.ops.mesh.select_all(action='DESELECT')
    n = 0
    for f in bm.faces:
        p = f.calc_center_median() - c
        # Wheel axle is Blender x; the disc lies in Blender y / z.
        if abs(p.x) <= w['hw'] and (p.y * p.y + p.z * p.z) <= w['r'] * w['r']:
            f.select = True
            n += 1
    bmesh.update_edit_mesh(body.data)
    if n:
        bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')
    new = [o for o in bpy.context.selected_objects if o != body]
    if new:
        new[0].name = w['name']
        new[0].data.name = w['name']
    print(f"[split] {w['name']}: {n} faces")

body.name = body_name
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True)
print('[split] wrote', out)
