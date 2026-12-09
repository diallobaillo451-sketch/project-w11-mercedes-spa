# -*- coding: utf-8 -*-
"""Scène visuelle d'Interlagos : tuiles glTF + textures WebP, au format lu par source/game/src/render/renderer.ts.

Même organisation que Barcelone / Silverstone :
  assets/interlagos/tiles.json        manifeste (une entrée par tuile : sphère englobante, triangles, octets, textures)
  assets/interlagos/base.gltf/.bin    décor toujours chargé (terrain lointain, plans géants)
  assets/interlagos/t00.gltf/.bin …   tuiles chargées à la demande selon la distance (partition k-d équilibrée)
  assets/interlagos/tex/<hash>.webp   textures partagées entre tuiles (clé = nom de fichier → une seule copie GPU)
  assets/interlagos/tex/ktx2.json     manifeste KTX2 vide (pas de transcodage disponible en CI : repli WebP)

Les matériaux portent les NOMS CANONIQUES du jeu (asph, groove, line, kerb_new, GRASS, sand_new, concrete-barrie-raw, houses…,
trees1_…) pour que ses ombrages s'appliquent sans changer le code : détail herbe/gravier de près, pluie sur la piste, arbres,
vieillissement des bâtiments. L'albédo est calibré dans le matériau (baseColorFactor), comme à Barcelone.
La scène est décalée de l'origine de surface.json (ligne d'arrivée) : monde du jeu = monde du GLB − origine.
"""
import hashlib, io, json, os, struct, time
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
import interlagos_tables as TB

BIG = 140.0            # m : un triangle plus grand que ça va dans le décor de base
TILE_TARGET = 44000    # triangles visés par tuile (partition k-d)
CREDIT = ('Interlagos Circuit 2023 layout (Dave Love, https://sketchfab.com/Tyler_Dave), CC BY 4.0 — modifié : recentré, '
          'matériaux renommés/calibrés, inscriptions de Silverstone effacées, tuilé')


def _lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


# ───────────────────────────── textures ─────────────────────────────
class Textures:
    def __init__(self, glb, texdir, log=print):
        self.glb = glb; self.dir = texdir; self.log = log
        self.cache = {}; self.files = {}; self.mean = {}
        os.makedirs(texdir, exist_ok=True)

    def get(self, mi, cls, keep_alpha):
        """(uri, transformation, moyenne linéaire alpha-pondérée) de la texture de couleur du matériau mi"""
        glb = self.glb
        bct = glb.js['materials'][mi].get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if not bct:
            return None
        src = glb.js['textures'][bct['index']]['source']
        cap = TB.TEX_CAP_MAT.get(mi, TB.TEX_CAP.get(cls, TB.TEX_CAP_DEFAULT))
        key = (src, tuple(map(tuple, TB.TEX_BLANK.get(mi, []))), TB.TEX_FLOOR.get(mi, 0), cap, keep_alpha, cls in ('road', 'groove', 'line', 'kerb', 'carpet', 'concrete-fl'))
        if key not in self.cache:
            img, tt, _s = glb.material_texture(mi)
            im = img.convert('RGBA')
            w0, h0 = im.size
            if mi in TB.TEX_BLANK:
                a = np.array(im)
                for (x0, y0, x1, y1) in TB.TEX_BLANK[mi]:
                    a[int(y0 * h0 / 512):int(y1 * h0 / 512), int(x0 * w0 / 512):int(x1 * w0 / 512), 3] = 0
                im = Image.fromarray(a)
            if mi in TB.TEX_FLOOR:
                a = np.array(im); a[..., :3] = np.maximum(a[..., :3], TB.TEX_FLOOR[mi]); im = Image.fromarray(a)
            if max(im.size) > cap:
                k = cap / max(im.size)
                im = im.resize((max(1, int(round(im.size[0] * k))), max(1, int(round(im.size[1] * k)))), Image.LANCZOS)
            a = np.array(im)
            if not keep_alpha and a[..., :3].reshape(-1, 3).std(0).max() < 7.0 and max(im.size) > 32:
                im = im.resize((32, 32), Image.BOX); a = np.array(im)        # texture quasi unie (peinture, eau) : 32 px suffisent
            if keep_alpha:
                opaque = a[..., 3] > 8
                if opaque.any() and not opaque.all():       # « alpha bleed » : pas de frange sombre dans les mips ni sous l'alpha-to-coverage
                    idx = distance_transform_edt(~opaque, return_distances=False, return_indices=True)
                    a2 = a.copy(); w = ~opaque
                    a2[w, :3] = a[idx[0][w], idx[1][w], :3]
                    a = a2
                im = Image.fromarray(a, 'RGBA')
            else:
                im = Image.fromarray(a[..., :3], 'RGB')
            q = 92 if key[5] else 84
            buf = io.BytesIO()
            if keep_alpha:
                im.save(buf, 'WEBP', quality=q, method=4, alpha_quality=100)
            else:
                im.save(buf, 'WEBP', quality=q, method=4)
            data = buf.getvalue()
            uri = 'tex/%s.webp' % hashlib.sha1(data).hexdigest()[:16]
            if uri not in self.files:
                self.files[uri] = data
                with open(os.path.join(self.dir, uri.split('/')[1]), 'wb') as f:
                    f.write(data)
            rgba = np.array(im.convert('RGBA')).astype(float)
            wgt = rgba[..., 3:4] / 255.0 + 1e-9
            mean = (_lin(rgba[..., :3]) * wgt).sum((0, 1)) / wgt.sum()
            self.cache[key] = (uri, im.size, mean)
        uri, size, mean = self.cache[key]
        tt = (bct.get('extensions') or {}).get('KHR_texture_transform')
        return uri, size, mean, tt

    def gpu_bytes(self):
        tot = 0
        for (uri, size, _m) in {v[0]: v for v in self.cache.values()}.values():
            tot += int(size[0] * size[1] * 4 * 1.34)
        return tot


# ───────────────────────────── géométrie ─────────────────────────────
def kd_partition(C, target):
    """partition k-d équilibrée en nombre de triangles : K = ceil(n / target) tuiles, découpes proportionnelles (pas seulement par 2)"""
    K = max(1, int(np.ceil(len(C) / target)))
    leaves = []
    stack = [(np.arange(len(C)), K)]
    while stack:
        ix, k = stack.pop()
        if k == 1:
            leaves.append(ix); continue
        pts = C[ix]
        ext = pts.max(0) - pts.min(0)
        ax = 0 if ext[0] >= ext[1] else 1
        o = ix[np.argsort(pts[:, ax], kind='stable')]
        k1 = k // 2
        cut = int(round(len(o) * k1 / k))
        stack.append((o[cut:], k - k1)); stack.append((o[:cut], k1))
    leaves.sort(key=lambda a: (round(float(C[a][:, 1].mean()) / 400), float(C[a][:, 0].mean())))
    return leaves


class Group:
    """sommets / indices d'un matériau dans une tuile"""
    def __init__(self):
        self.P = []; self.N = []; self.U = []; self.I = []; self.n = 0
    def add(self, P, N, U, F):
        self.P.append(P); self.N.append(N); self.U.append(U); self.I.append(F + self.n); self.n += len(P)
    def arrays(self):
        return np.concatenate(self.P).astype(np.float32), np.concatenate(self.N).astype(np.float32), np.concatenate(self.U).astype(np.float32), np.concatenate(self.I).astype(np.uint32)


def build_scene(glb, prims, origin, outdir, log=print):
    t0 = time.time()
    ox, oy, oz = origin
    texdir = os.path.join(outdir, 'tex')
    os.makedirs(outdir, exist_ok=True)
    T = Textures(glb, texdir, log)
    mats_js = glb.js['materials']

    # 1. triangles utiles : décalage, relèvement des surcouches, suppression des triangles dégénérés
    P_all = []; recs = []                     # recs : (indice de primitive, triangles retenus)
    cen = []; ext = []; owner = []
    kept = 0; dropped = 0; degenerate = 0
    for pi, (mat, W, F, UV, info) in enumerate(prims):
        if mat is None or mat in TB.DROP:
            dropped += len(F); continue
        Wg = W.copy()
        Wg[:, 1] += TB.LIFT.get(mat, 0.0)
        Wg -= np.array([ox, oy, oz])
        A, B, C = Wg[F[:, 0]], Wg[F[:, 1]], Wg[F[:, 2]]
        area = np.linalg.norm(np.cross(B - A, C - A), axis=1) / 2
        ok = area > 2e-6
        degenerate += int((~ok).sum())
        F2 = F[ok]
        A, B, C = A[ok], B[ok], C[ok]
        recs.append((pi, F2, Wg))
        cen.append(((A + B + C) / 3)[:, [0, 2]])
        mn = np.minimum(np.minimum(A, B), C); mx = np.maximum(np.maximum(A, B), C)
        ext.append(np.maximum(mx[:, 0] - mn[:, 0], mx[:, 2] - mn[:, 2]))
        owner.append(np.full(len(F2), len(recs) - 1))
        kept += len(F2)
    log('scène : %d triangles retenus, %d supprimés (matériaux écartés), %d dégénérés' % (kept, dropped, degenerate))
    cen = np.concatenate(cen); ext = np.concatenate(ext); owner = np.concatenate(owner)
    local = np.concatenate([np.arange(len(r[1])) for r in recs])
    matof = np.array([prims[recs[o][0]][0] for o in range(len(recs))])[owner]
    # 2. base : triangles géants et terrain lointain ; le reste est partitionné
    is_base = (ext > BIG) | (matof == 29)
    ix_base = np.nonzero(is_base)[0]; ix_rest = np.nonzero(~is_base)[0]
    leaves = kd_partition(cen[ix_rest], TILE_TARGET)
    groups_of = [('base', ix_base)] + [('t%02d' % k, ix_rest[l]) for k, l in enumerate(leaves)]
    log('partition : base (%d triangles) + %d tuiles (%s triangles)' % (len(ix_base), len(leaves), ', '.join(str(len(l)) for l in leaves)))

    # 3. classe, nom canonique et matériau glTF de chaque indice utilisé
    names = {}; counters = {}; minfo = {}
    for mi in sorted({int(m) for m in matof}):
        cls, f, rough, spec = TB.V[mi]
        base = TB.CANON[cls]
        if cls == 'trees':
            nm = 'trees1_%d.001' % mi
        elif cls == 'houses':
            nm = 'houses%d' % (100 + mi)
        else:
            counters[base] = counters.get(base, 0) + 1
            nm = '%s.%03d' % (base, counters[base])
        names[mi] = nm
        alpha = 'BLEND' if mi in TB.BLEND else ('MASK' if mi in TB.CUTOUT else 'OPAQUE')
        tx = T.get(mi, cls, alpha != 'OPAQUE')
        minfo[mi] = dict(cls=cls, f=f, rough=rough, spec=spec, alpha=alpha, tex=tx)

    tiles = []; texsizes = {}
    for tid, ix in groups_of:
        if len(ix) == 0:
            continue
        grp = {}
        # 4. une primitive par matériau : on extrait les sommets utiles de chaque primitive source
        order = np.argsort(owner[ix], kind='stable')
        ixo = ix[order]
        ow = owner[ixo]
        splits = np.nonzero(np.diff(ow))[0] + 1
        for chunk in np.split(ixo, splits):
            r = recs[owner[chunk[0]]]
            pi, F2, Wg = r
            mat, W0, F0, UV, info = prims[pi]
            tri = F2[local[chunk]]
            used, inv = np.unique(tri.reshape(-1), return_inverse=True)
            P = Wg[used]
            Nn = info['N'][used] if info['N'] is not None else np.tile([0.0, 1.0, 0.0], (len(used), 1))
            U = UV[used] if UV is not None else np.zeros((len(used), 2), np.float32)
            grp.setdefault(mat, Group()).add(P, Nn, U, inv.reshape(-1, 3))
        files = write_tile(outdir, tid, grp, names, minfo, T, mats_js, texsizes)
        tiles.append(files)
        log('  %-5s %6d triangles, %2d matériaux, %5.2f Mo de géométrie, %2d textures, sphère (%.0f, %.0f) r=%.0f' %
            (tid, files['tris'], files['nodes'], files['geoBytes'] / 1e6, len(files['tex']), files['cx'], files['cz'], files['r']))
    man = dict(version=1, source=CREDIT, tiles=tiles, texSizes=texsizes)
    with open(os.path.join(outdir, 'tiles.json'), 'w') as f:
        json.dump(man, f, separators=(',', ':'))
    with open(os.path.join(texdir, 'ktx2.json'), 'w') as f:
        f.write('{}')
    with open(os.path.join(outdir, 'CREDITS.txt'), 'w', encoding='utf-8') as f:
        f.write("Circuit d'Interlagos (Autódromo José Carlos Pace)\n\n"
                'Modèle 3D : « (failed import) Interlagos Circuit 2023 layout » par Dave Love\n'
                '  https://sketchfab.com/3d-models/failed-import-interlagos-circuit-2023-layout-4e5f0ebb2f2b48d289d5f6231c22512b\n'
                'Licence : CC BY 4.0 — http://creativecommons.org/licenses/by/4.0/\n\n'
                'Modifications pour le jeu : conversion en tuiles glTF, recentrage sur la ligne d\'arrivée, matériaux renommés et albédo '
                'calibré, textures recompressées (WebP) et plafonnées, inscriptions « SILVERSTONE » / « BROOKLANDS » effacées de l\'atlas des '
                'tribunes temporaires, plaque de remerciements et logo publicitaire retirés, triangles dégénérés supprimés.\n'
                '(Crédit du modèle d\'origine : voir la page Sketchfab ci-dessus.)\n')
    total_geo = sum(t['geoBytes'] for t in tiles); total_tex = sum(len(v) for v in T.files.values())
    log('scène : %d tuiles + base, géométrie %.1f Mo, %d textures %.1f Mo (≈ %.0f Mo en mémoire GPU) en %.1fs' %
        (len(tiles) - 1, total_geo / 1e6, len(T.files), total_tex / 1e6, T.gpu_bytes() / 1e6, time.time() - t0))
    return dict(tiles=tiles, names=names, minfo=minfo, gpu=T.gpu_bytes(), tex_bytes=total_tex, geo_bytes=total_geo, ntex=len(T.files))


# ───────────────────────────── écriture glTF ─────────────────────────────
def write_tile(outdir, tid, grp, names, minfo, T, mats_js, texsizes):
    binb = bytearray(); views = []; accs = []; meshes = []; nodes = []; materials = []; images = []; textures = []
    matidx = {}; imgidx = {}
    tris_total = 0; xs = []; zs = []

    def add_view(data, target):
        while len(binb) % 4:
            binb.append(0)
        views.append(dict(buffer=0, byteOffset=len(binb), byteLength=len(data), target=target))
        binb.extend(data)
        return len(views) - 1

    for mat in sorted(grp, key=lambda m: (minfo[m]['alpha'] != 'OPAQUE', minfo[m]['cls'], m)):
        P, N, U, I = grp[mat].arrays()
        xs.append(P[:, 0]); zs.append(P[:, 2])
        info = minfo[mat]
        if mat not in matidx:
            src = mats_js[mat]; pbr = src.get('pbrMetallicRoughness', {})
            bc = list(pbr.get('baseColorFactor', [1, 1, 1, 1])); f = info['f']
            m = dict(name=names[mat], doubleSided=True)
            pm = dict(metallicFactor=0.0, roughnessFactor=info['rough'])
            fc = [round(bc[0] * f, 4), round(bc[1] * f, 4), round(bc[2] * f, 4), round(bc[3], 4)]
            if fc != [1, 1, 1, 1]:
                pm['baseColorFactor'] = fc
            mean = None
            if info['tex']:
                uri, size, mean, tt = info['tex']
                if uri not in imgidx:
                    imgidx[uri] = len(images)
                    images.append(dict(name='C_%d' % len(images), mimeType='image/webp', uri=uri))
                    textures.append(dict(sampler=0, source=imgidx[uri]))
                    texsizes[uri] = len(T.files[uri])
                bt = dict(index=imgidx[uri])
                if tt:
                    bt['extensions'] = {'KHR_texture_transform': tt}
                pm['baseColorTexture'] = bt
            m['pbrMetallicRoughness'] = pm
            if info['alpha'] != 'OPAQUE':
                m['alphaMode'] = info['alpha']
                if info['alpha'] == 'MASK':
                    m['alphaCutoff'] = TB.CUTOFF.get(mat, 0.5)
            m['extensions'] = {'KHR_materials_specular': {'specularFactor': info['spec']}}
            m['extras'] = dict(mid=int(mat), w11_src='rmbla.004 M%d' % mat, w11_class=info['cls'], w11_albedo_factor=f,
                               **({'w11_albedo_mean': round(float(mean.mean()), 3)} if mean is not None else {}))
            matidx[mat] = len(materials); materials.append(m)
        vp = add_view(P.tobytes(), 34962); vn = add_view(N.tobytes(), 34962); vu = add_view(U.tobytes(), 34962)
        big = len(P) > 65535
        vi = add_view(I.astype(np.uint32 if big else np.uint16).tobytes(), 34963)
        a0 = len(accs)
        accs.append(dict(bufferView=vp, componentType=5126, count=len(P), type='VEC3', min=[float(v) for v in P.min(0)], max=[float(v) for v in P.max(0)]))
        accs.append(dict(bufferView=vn, componentType=5126, count=len(P), type='VEC3'))
        accs.append(dict(bufferView=vu, componentType=5126, count=len(P), type='VEC2'))
        accs.append(dict(bufferView=vi, componentType=5125 if big else 5123, count=int(I.size), type='SCALAR'))
        meshes.append(dict(name='%s_%d' % (names[mat].split('.')[0], mat),
                           primitives=[dict(attributes=dict(POSITION=a0, NORMAL=a0 + 1, TEXCOORD_0=a0 + 2), indices=a0 + 3, material=matidx[mat], mode=4)]))
        nodes.append(dict(name=meshes[-1]['name'], mesh=len(meshes) - 1))
        tris_total += int(I.size // 3)
    js = dict(asset=dict(version='2.0', generator='source/interlagos/build_scene.py', copyright=CREDIT),
              extensionsUsed=['KHR_materials_specular', 'KHR_texture_transform'],
              scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, materials=materials,
              samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)],
              textures=textures, images=images, accessors=accs, bufferViews=views,
              buffers=[dict(uri=tid + '.bin', byteLength=len(binb))])
    if not textures:
        for k in ('textures', 'images', 'samplers'):
            js.pop(k)
    with open(os.path.join(outdir, tid + '.bin'), 'wb') as f:
        f.write(binb)
    with open(os.path.join(outdir, tid + '.gltf'), 'w') as f:
        json.dump(js, f, separators=(',', ':'))
    X = np.concatenate(xs); Z = np.concatenate(zs)
    cx = float((X.min() + X.max()) / 2); cz = float((Z.min() + Z.max()) / 2)
    r = float(np.sqrt(((X - cx) ** 2 + (Z - cz) ** 2).max()))
    return dict(id=tid, file=tid + '.gltf', nodes=len(nodes), tris=tris_total, cx=round(cx, 1), cz=round(cz, 1), r=round(r, 1),
                geoBytes=len(binb), tex=[im['uri'] for im in images])
