# Bake a many-material model down to one mesh, one material and one atlas texture, and decimate it.
# blender -b --factory-startup --python bake_atlas.py -- <in.gltf|glb> <out.glb> <target tris> [atlas px]
# Steps: join every mesh, collapse-decimate to the target, Smart UV project a new 'atlas' UV map,
# bake each material's base colour (Cycles DIFFUSE, colour pass only: no light baked in) from its
# own UVs into the atlas, then swap all materials for one that reads the atlas. Glass comes out
# as its flat colour (opaque), which is how the game draws distant windows anyway.
import bpy, sys

argv = sys.argv[sys.argv.index('--') + 1:]
src, out, target = argv[0], argv[1], int(argv[2])
size = int(argv[3]) if len(argv) > 3 else 2048
MARGIN = 4  # px of bleed round each island so mipmaps don't pull in the background
ISLAND_GAP = 0.003

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
obj.name = obj.data.name = 'body'  # imported.ts finds the body by this name
for o in [o for o in bpy.context.scene.objects if o != obj]:
    bpy.data.objects.remove(o)

# Every material's textures read the first UV map (glTF TEXCOORD_0) unless they name one.
src_uv = obj.data.uv_layers[0].name if obj.data.uv_layers else None
if not src_uv:
    obj.data.uv_layers.new(name='UVMap')
    src_uv = 'UVMap'
for uv in list(obj.data.uv_layers):
    if uv.name != src_uv:
        obj.data.uv_layers.remove(uv)

# Decimate before unwrapping: Smart UV on the final faces gives fewer, larger islands.
tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
if tris > target:
    mod = obj.modifiers.new('dec', 'DECIMATE')
    mod.ratio = target / tris
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
print(f'[atlas] tris {tris} -> {sum(len(p.vertices) - 2 for p in obj.data.polygons)}')

atlas_uv = obj.data.uv_layers.new(name='atlas')
obj.data.uv_layers.active = atlas_uv            # bake target
obj.data.uv_layers[src_uv].active_render = True  # what the material textures read
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=ISLAND_GAP)
bpy.ops.object.mode_set(mode='OBJECT')

img = bpy.data.images.new('atlas', size, size, alpha=False)
for slot in obj.material_slots:
    m = slot.material
    if not m:
        continue
    m.use_nodes = True
    n = m.node_tree.nodes.new('ShaderNodeTexImage')
    n.image = img
    m.node_tree.nodes.active = n  # Cycles bakes into the active image node of each material

sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 4  # the colour pass has no lighting or noise: a few samples only anti-alias the edges
sc.cycles.device = 'CPU'
bk = sc.render.bake
bk.use_pass_direct = False
bk.use_pass_indirect = False
bk.use_pass_color = True
bk.margin = MARGIN
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_clear=True, margin=MARGIN)
print('[atlas] baked', size)

# One material on the atlas UVs.
mat = bpy.data.materials.new('atlas')
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes.get('Principled BSDF')
tex = nt.nodes.new('ShaderNodeTexImage')
tex.image = img
uvn = nt.nodes.new('ShaderNodeUVMap')
uvn.uv_map = 'atlas'
nt.links.new(uvn.outputs['UV'], tex.inputs['Vector'])
nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.6
bsdf.inputs['Metallic'].default_value = 0.0
obj.data.materials.clear()
obj.data.materials.append(mat)
obj.data.uv_layers.remove(obj.data.uv_layers[src_uv])
img.pack()

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_image_format='JPEG')
print('[atlas] wrote', out)
