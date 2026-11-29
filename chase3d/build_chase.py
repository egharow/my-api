"""Builds a stylised 3D model of Chase (police pup) bust and exports GLB/OBJ/STL."""
import numpy as np, trimesh
from trimesh.visual.material import PBRMaterial
from trimesh.transformations import rotation_matrix as R, translation_matrix as T

def mat(rgb, rough=0.6, metal=0.0, emissive=None):
    c = [int(x) for x in rgb] + [255]
    return PBRMaterial(baseColorFactor=c, roughnessFactor=rough, metallicFactor=metal,
                       emissiveFactor=emissive)

M = dict(
    brown=mat((150, 98, 52)), dark=mat((88, 56, 32)), mask=mat((112, 70, 38)),
    tan=mat((222, 180, 120)), cream=mat((245, 226, 188)), black=mat((18, 18, 22), 0.3),
    white=mat((255, 255, 255), 0.2), iris=mat((84, 46, 22), 0.2), pink=mat((232, 110, 130)),
    navy=mat((24, 40, 100)), navy2=mat((16, 28, 78)), silver=mat((200, 205, 215), 0.25, 0.9),
    gold=mat((245, 195, 40), 0.3, 0.8), yellow=mat((240, 200, 50)),
    bg=mat((40, 150, 235), 0.9, emissive=[0.05, 0.25, 0.45]),
    ring=mat((190, 235, 255), 0.5, emissive=[0.3, 0.6, 0.8]),
    mouth=mat((70, 20, 30)),
)
parts = []
def add(mesh, m, name):
    mesh.visual = trimesh.visual.TextureVisuals(material=M[m])
    mesh.metadata["name"] = name
    parts.append((name, mesh))
    return mesh

def ell(r, s, pos, m, name, rot=None):
    me = trimesh.creation.icosphere(subdivisions=4, radius=1.0)
    me.apply_scale(s) if np.ndim(s) else me.apply_scale([r*s]*3)
    if r != 1 and np.ndim(s): me.apply_scale(r)
    if rot is not None: me.apply_transform(rot)
    me.apply_translation(pos)
    return add(me, m, name)

def smooth(me): 
    return me

# ---------- Head (y up, +z toward viewer; whole head tilted later) ----------
head = []
ell(1, [1.0, 0.88, 0.92], [0, 1.65, 0], "brown", "skull")
ell(1, [0.92, 0.5, 0.5], [0, 1.78, 0.45], "mask", "mask_brow_patch")
ell(1, [0.62, 0.40, 0.55], [0, 1.38, 0.78], "cream", "muzzle")
ell(1, [0.40, 0.30, 0.40], [-0.62, 1.35, 0.45], "tan", "cheek_L")
ell(1, [0.40, 0.30, 0.40], [0.62, 1.35, 0.45], "tan", "cheek_R")
ell(1, [0.55, 0.20, 0.50], [0, 1.12, 0.72], "cream", "lower_jaw_chin")
ell(1, [0.40, 0.07, 0.34], [0, 1.22, 0.80], "mouth", "mouth_inside")
ell(1, [0.22, 0.07, 0.24], [0, 1.19, 0.92], "pink", "tongue")
ell(1, [0.19, 0.13, 0.15], [0, 1.58, 1.28], "black", "nose")
ell(1, [0.05, 0.03, 0.04], [-0.05, 1.64, 1.38], "white", "nose_highlight")
# smirk corners
for sx in (-1, 1):
    ell(1, [0.05, 0.05, 0.05], [sx*0.46, 1.29, 1.02], "dark", f"smirk_{sx}")
# teeth
for sx in (-1, 1):
    t = trimesh.creation.box([0.05, 0.07, 0.03]); t.apply_translation([sx*0.14, 1.26, 1.13]); add(t, "white", f"tooth_{sx}")
# Eyes
for sx in (-1, 1):
    ex = sx*0.36
    ell(1, [0.19, 0.22, 0.12], [ex, 1.82, 0.80], "white", f"eye_white_{sx}")
    ell(1, [0.14, 0.17, 0.08], [ex, 1.82, 0.89], "iris", f"iris_{sx}")
    ell(1, [0.075, 0.095, 0.05], [ex, 1.82, 0.95], "black", f"pupil_{sx}")
    ell(1, [0.035, 0.04, 0.03], [ex + sx*0.04, 1.89, 0.98], "white", f"eye_highlight_{sx}")
    b = trimesh.creation.box([0.34, 0.07, 0.07])
    b.apply_transform(R(sx*np.radians(-14), [0, 0, 1])); b.apply_translation([ex, 2.07, 0.83])
    add(b, "dark", f"brow_{sx}")
# Ears (tall pointed), poking out from under the cap
for sx in (-1, 1):
    for (rad, hgt, zs, col, nm, dz, dy) in ((0.40, 1.15, 0.5, "dark", "ear", 0, 0), (0.26, 0.8, 0.35, "tan", "ear_inner", 0.1, 0.03)):
        e = trimesh.creation.cone(radius=rad, height=hgt, sections=32)
        e.apply_transform(R(np.radians(-90), [1, 0, 0]))
        e.apply_scale([1, 1, zs])
        e.apply_transform(R(sx*np.radians(-32), [0, 0, 1]))
        e.apply_translation([sx*0.80, 1.75+dy, -0.05+dz]); add(e, col, f"{nm}_{sx}")

# ---------- Cap ----------
cap = trimesh.creation.cylinder(radius=0.98, height=0.42, sections=48); cap.apply_transform(R(np.radians(90),[1,0,0]))
cap.apply_translation([0, 2.38, 0.02]); add(cap, "navy", "cap_crown")
band = trimesh.creation.cylinder(radius=1.0, height=0.14, sections=48); band.apply_transform(R(np.radians(90),[1,0,0]))
band.apply_translation([0, 2.20, 0.02]); add(band, "navy2", "cap_band")
top = trimesh.creation.cylinder(radius=1.04, height=0.07, sections=48); top.apply_transform(R(np.radians(90),[1,0,0]))
top.apply_translation([0, 2.62, 0.02]); add(top, "navy", "cap_top")
visor = trimesh.creation.cylinder(radius=0.95, height=0.07, sections=48); visor.apply_transform(R(np.radians(90),[1,0,0]))
visor.apply_scale([1, 1, 0.85]); visor.apply_translation([0, 2.16, 0.62])
visor.apply_transform(R(np.radians(8), [1, 0, 0]))
add(visor, "black", "cap_visor")
badge = trimesh.creation.cylinder(radius=0.19, height=0.05, sections=32)
badge.apply_translation([0, 2.38, 1.01])
add(badge, "silver", "cap_badge")
for dx, dz in ((-0.07, 0), (0.07, 0), (0, 0.06)):   # paw print
    p = trimesh.creation.icosphere(subdivisions=2, radius=0.045); p.apply_translation([dx, 2.40 + (0.07 if dz == 0 else -0.05), 1.05]); add(p, "navy", "paw_toe")

# ---------- Neck, collar, torso ----------
ell(1, [0.62, 0.55, 0.60], [0, 0.85, 0.1], "cream", "neck")
collar = trimesh.creation.torus(0.62, 0.11, major_sections=48, minor_sections=16)
collar.apply_transform(R(np.radians(90), [1, 0, 0])); collar.apply_translation([0, 0.78, 0.15])
add(collar, "navy2", "collar")
tag = trimesh.creation.icosphere(subdivisions=3, radius=0.1); tag.apply_translation([0, 0.62, 0.78]); add(tag, "silver", "collar_tag")
ell(1, [1.25, 0.95, 0.85], [0, -0.05, -0.05], "navy", "torso_shirt")
ell(1, [0.55, 0.62, 0.30], [0, 0.18, 0.62], "cream", "chest_fur")
for sx in (-1, 1):
    ell(1, [0.55, 0.45, 0.5], [sx*1.05, 0.25, -0.05], "navy", f"shoulder_{sx}")
tr = trimesh.creation.box([0.9, 0.05, 0.04]); tr.apply_translation([0, -0.28, 0.8]); add(tr, "yellow", "trim_line")

# gold star badge on our-right chest
def star(R_out=0.26, R_in=0.11, depth=0.05):
    pts = []
    for k in range(10):
        a = np.pi/2 + k*np.pi/5; r = R_out if k % 2 == 0 else R_in
        pts.append([r*np.cos(a), r*np.sin(a)])
    v = [[0, 0, depth/2], [0, 0, -depth/2]]
    for x, y in pts: v += [[x, y, depth/2], [x, y, -depth/2]]
    f = []
    for k in range(10):
        a, b = 2+2*k, 2+2*((k+1) % 10)
        f += [[0, a, b], [1, b+1, a+1], [a, a+1, b+1], [a, b+1, b]]
    return trimesh.Trimesh(v, f, process=True)
st = star(); st.fix_normals(); st.apply_translation([0.62, 0.05, 0.84]); add(st, "gold", "star_badge")

# backpack + speaker (cut off on right-hand side)
bp = trimesh.creation.box([0.7, 0.9, 0.5]); bp.apply_translation([1.15, 0.05, -0.65]); add(bp, "navy2", "backpack")
strap = trimesh.creation.box([0.18, 1.3, 0.1]); strap.apply_transform(R(np.radians(-18), [0, 0, 1])); strap.apply_translation([0.95, 0.25, 0.55]); add(strap, "navy2", "strap")
spk = trimesh.creation.cylinder(radius=0.14, height=0.07, sections=32)
spk.apply_translation([0.97, 0.3, 0.64]); add(spk, "silver", "speaker")

# ---------- Background hologram disc ----------
bgd = trimesh.creation.cylinder(radius=4.2, height=0.05, sections=96)
bgd.apply_translation([0, 1.2, -1.6]); add(bgd, "bg", "backdrop")
for i, r in enumerate((1.6, 2.4, 3.2, 3.9)):
    t = trimesh.creation.torus(r, 0.015, major_sections=96, minor_sections=8)
    t.apply_translation([0, 1.2, -1.55]); add(t, "ring", f"hud_ring_{i}")
for k in range(8):
    ln = trimesh.creation.box([3.9, 0.012, 0.012]); ln.apply_transform(R(k*np.pi/8, [0, 0, 1])); ln.apply_translation([0, 1.2, -1.55]); add(ln, "ring", f"hud_line_{k}")

# ---------- Pose: tilt head group slightly ----------
head_names = ("skull","mask","muzzle","cheek","jaw","mouth","tongue","nose","smirk","tooth","eye","iris","pupil","brow","ear","cap","paw","visor","band","badge")
scene = trimesh.Scene()
tilt = R(np.radians(-7), [0, 0, 1])
tilt = T([0, 0.9, 0]) @ tilt @ T([0, -0.9, 0])
body_rot = R(np.radians(-18), [0, 1, 0])
for name, me in parts:
    is_head = any(name.startswith(h) for h in head_names) or name.startswith(("ear","eye"))
    is_bg = name.startswith(("backdrop","hud"))
    me = me.copy()
    if is_head: me.apply_transform(tilt)
    if not is_bg: me.apply_transform(R(np.radians(-15), [0, 1, 0]))
    scene.add_geometry(me, node_name=name, geom_name=name)

out = "/home/user/my-api/chase3d/"
scene.export(out + "chase.glb")
trimesh.util.concatenate([g for g in scene.dump()]).export(out + "chase.stl")
print("ok", len(parts), "parts")
