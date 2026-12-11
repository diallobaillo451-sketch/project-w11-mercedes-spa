# Convertit les textures WebP d'un circuit en KTX2 UASTC+zstd (ASTC sur iPhone, BC7/ETC2 ailleurs : ~4x moins de mémoire GPU
# que le WebP décodé en RGBA, et plus de copie décodée côté CPU). Les .webp restent en place (repli automatique dans renderer.ts).
# Écrit tex/ktx2.json = { nom: [largeur, hauteur] } des textures disponibles en KTX2.
#   python3 tools/make_ktx2.py <dossier scène (assets/<circuit>)> [<sortie tex/>] [--quality 1]
# Les textures « données » (normales, rugosité/métal, occlusion) sont encodées en linéaire, les couleurs en sRGB.
# Outil : KTX-Software 4.4.2 (ktx create) ; chemin par KTX_HOME (défaut /workspace/w11-tools/KTX-Software-4.4.2-Linux-x86_64).
import json, os, subprocess, sys, tempfile, glob, struct
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
K = os.environ.get('KTX_HOME', '/workspace/w11-tools/KTX-Software-4.4.2-Linux-x86_64')
env = dict(os.environ, LD_LIBRARY_PATH=K + '/lib')
scene = sys.argv[1]; out_dir = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith('--') else os.path.join(scene, 'tex')
Q = sys.argv[sys.argv.index('--quality') + 1] if '--quality' in sys.argv else '1'
os.makedirs(out_dir, exist_ok=True)


def gltf(f):
    if f.endswith('.glb'):
        b = open(f, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; return json.loads(b[20:20 + n])
    return json.load(open(f))


# usage de chaque image : couleur (sRGB) ou données (linéaire)
use = {}
for f in glob.glob(os.path.join(scene, '*.gl*')):
    try: j = gltf(f)
    except Exception: continue
    tex, imgs = j.get('textures', []), j.get('images', [])
    def mark(ti, kind):
        if ti is None or ti >= len(tex): return
        si = tex[ti].get('source', tex[ti].get('extensions', {}).get('EXT_texture_webp', {}).get('source'))
        if si is None or si >= len(imgs) or 'uri' not in imgs[si]: return
        use.setdefault(os.path.basename(imgs[si]['uri']), set()).add(kind)
    for m in j.get('materials', []):
        pb = m.get('pbrMetallicRoughness', {})
        mark(pb.get('baseColorTexture', {}).get('index'), 'color'); mark(m.get('emissiveTexture', {}).get('index'), 'color')
        mark(pb.get('metallicRoughnessTexture', {}).get('index'), 'data'); mark(m.get('normalTexture', {}).get('index'), 'data')
        mark(m.get('occlusionTexture', {}).get('index'), 'data')
        sp = m.get('extensions', {}).get('KHR_materials_specular', {})
        mark(sp.get('specularTexture', {}).get('index'), 'data'); mark(sp.get('specularColorTexture', {}).get('index'), 'color')
src = os.path.join(scene, 'tex')
names = sorted(f for f in use if f.endswith('.webp') and os.path.exists(os.path.join(src, f)))


def one(f):
    im = Image.open(os.path.join(src, f)); w, h = im.size
    if w * h < 16 or w < 4 or h < 4: return None
    lin = 'data' in use[f] and 'color' not in use[f]
    dst = os.path.join(out_dir, f[:-5] + '.ktx2')
    if not os.path.exists(dst):
        with tempfile.NamedTemporaryFile(suffix='.png') as t:
            im.convert('RGBA' if im.mode in ('RGBA', 'LA', 'P') else 'RGB').save(t.name)
            cmd = [K + '/bin/ktx', 'create', '--format', 'R8G8B8A8_UNORM' if lin else 'R8G8B8A8_SRGB', '--assign-tf', 'linear' if lin else 'srgb',
                   '--encode', 'uastc', '--uastc-quality', Q, '--uastc-rdo', '--uastc-rdo-l', os.environ.get('RDO_L', '1'), '--zstd', '19', '--generate-mipmap', '--threads', '2', t.name, dst + '.tmp']
            subprocess.run(cmd, check=True, env=env, stderr=subprocess.DEVNULL); os.replace(dst + '.tmp', dst)
    return f[:-5], [w, h], os.path.getsize(dst)


res = {}; tot = 0
with ThreadPoolExecutor(4) as ex:
    for r in ex.map(one, names):
        if r: res[r[0]] = r[1]; tot += r[2]
json.dump(res, open(os.path.join(out_dir, 'ktx2.json'), 'w'))
print(os.path.basename(scene.rstrip('/')), 'KTX2', len(res), '/', len(names), 'textures,', round(tot / 2**20, 1), 'Mo')
