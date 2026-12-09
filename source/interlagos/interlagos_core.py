# -*- coding: utf-8 -*-
"""Interlagos : lecture du GLB et reconstruction de la ligne centrale (partagé par la physique et la scène).

Modèle : « (failed import) Interlagos Circuit 2023 layout » (Dave Love, CC BY 4.0), 1 unité = 1 m, Y vers le haut.
Les 100 matériaux du modèle s'appellent rmbla.004[_N] : leur nom ne dit rien, toute la classification passe donc par la
table explicite de interlagos_tables.py (indice de matériau → classe), établie en regardant chaque texture ET la position
réelle de ses triangles par rapport à la piste.

Sens de course : ANTIHORAIRE (vu de dessus, X à droite, Z vers le bas) — c'est le sens réel d'Interlagos.
"""
import io, json, os, struct
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree


# ───────────────────────────── GLB ─────────────────────────────
class Glb:
    def __init__(self, path):
        self.path = path
        with open(path, 'rb') as f:
            magic, _ver, _len = struct.unpack('<III', f.read(12))
            if magic != 0x46546C67:
                raise SystemExit('pas un GLB : ' + path)
            clen, _ = struct.unpack('<II', f.read(8))
            self.js = json.loads(f.read(clen))
            blen, _ = struct.unpack('<II', f.read(8))
            off = f.tell()
        self.bin = np.memmap(path, dtype=np.uint8, mode='r', offset=off, shape=(blen,))

    def accessor(self, ai):
        a = self.js['accessors'][ai]
        v = self.js['bufferViews'][a['bufferView']]
        ct = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8, 5122: np.int16, 5120: np.int8}[a['componentType']]
        nc = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        isz = np.dtype(ct).itemsize
        base = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = v.get('byteStride') or isz * nc
        raw = np.asarray(self.bin[base:base + (a['count'] - 1) * stride + isz * nc]).tobytes()
        if stride == isz * nc:
            return np.frombuffer(raw, dtype=ct).reshape(a['count'], nc).copy()
        return np.ndarray((a['count'], nc), dtype=ct, buffer=raw, strides=(stride, isz)).copy()

    def node_matrix(self, n):
        if 'matrix' in n:
            return np.array(n['matrix'], float).reshape(4, 4).T
        t = n.get('translation', [0, 0, 0]); q = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
        x, y, z, w = q
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        M = np.eye(4); M[:3, :3] = R * np.array(s); M[:3, 3] = t
        return M

    def world_primitives(self):
        """liste de (indice_matériau, sommets monde Nx3 float64, triangles Mx3, uv|None, {mesh, prim, N = normales monde|None})"""
        out = []
        js = self.js
        sc = js['scenes'][js.get('scene', 0)]
        stack = [(i, np.eye(4)) for i in sc['nodes']]
        while stack:
            ni, P = stack.pop()
            n = js['nodes'][ni]
            M = P @ self.node_matrix(n)
            for c in n.get('children', []):
                stack.append((c, M))
            if 'mesh' in n:
                for pi, p in enumerate(js['meshes'][n['mesh']]['primitives']):
                    if p.get('mode', 4) != 4:
                        continue
                    V = self.accessor(p['attributes']['POSITION']).astype(np.float64)
                    W = V @ M[:3, :3].T + M[:3, 3]
                    NR = None
                    if 'NORMAL' in p['attributes']:
                        NR = self.accessor(p['attributes']['NORMAL']).astype(np.float64) @ M[:3, :3].T
                        NR /= np.linalg.norm(NR, axis=1)[:, None] + 1e-12
                    F = self.accessor(p['indices']).reshape(-1, 3).astype(np.int64) if 'indices' in p else np.arange(len(V)).reshape(-1, 3)
                    UV = self.accessor(p['attributes']['TEXCOORD_0']).astype(np.float32) if 'TEXCOORD_0' in p['attributes'] else None
                    out.append((p.get('material'), W, F, UV, dict(mesh=n['mesh'], prim=pi, N=NR)))
        return out

    # ── textures ──
    def material_texture(self, mi):
        """(image PIL, KHR_texture_transform {offset, rotation, scale}, sampler) de la texture de couleur du matériau, ou (None, None, None)"""
        from PIL import Image
        m = self.js['materials'][mi]
        bct = m.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if not bct:
            return None, None, None
        t = self.js['textures'][bct['index']]
        im = self.js['images'][t['source']]
        bv = self.js['bufferViews'][im['bufferView']]
        off = bv.get('byteOffset', 0)
        raw = np.asarray(self.bin[off:off + bv['byteLength']]).tobytes()
        img = Image.open(io.BytesIO(raw)); img.load()
        tt = (bct.get('extensions') or {}).get('KHR_texture_transform') or {}
        smp = self.js['samplers'][t['sampler']] if 'sampler' in t and self.js.get('samplers') else {}
        return img, tt, smp


def triangles_by_material(prims):
    """dict matériau → (tris Nx3x3 monde, normale_y_normalisée N, aire N)"""
    acc = {}
    for mat, W, F, _uv, _id in prims:
        A, B, C = W[F[:, 0]], W[F[:, 1]], W[F[:, 2]]
        n = np.cross(B - A, C - A)
        nl = np.linalg.norm(n, axis=1) + 1e-12
        acc.setdefault(mat, []).append((np.stack([A, B, C], 1), n[:, 1] / nl, nl / 2))
    out = {}
    for m, lst in acc.items():
        out[m] = (np.concatenate([x[0] for x in lst]), np.concatenate([x[1] for x in lst]), np.concatenate([x[2] for x in lst]))
    return out


def join_parts(parts_glob_dir, prefix, dest):
    """reconstitue le GLB depuis ses morceaux <prefix>.001, .002 … (limite d'envoi de 25 Mo) ; renvoie le chemin"""
    names = sorted(n for n in os.listdir(parts_glob_dir) if n.startswith(prefix + '.') and n[len(prefix) + 1:].isdigit())
    if not names:
        raise SystemExit('aucun morceau %s.NNN dans %s' % (prefix, parts_glob_dir))
    with open(dest, 'wb') as out:
        for n in names:
            with open(os.path.join(parts_glob_dir, n), 'rb') as f:
                while True:
                    b = f.read(1 << 22)
                    if not b:
                        break
                    out.write(b)
    return dest


# ───────────────────────────── squelette ─────────────────────────────
def zhang_suen(img):
    im = img.astype(np.uint8)
    im[0, :] = 0; im[-1, :] = 0; im[:, 0] = 0; im[:, -1] = 0
    changed = True
    while changed:
        changed = False
        for step in (0, 1):
            P = np.pad(im, 1)
            p2 = P[:-2, 1:-1]; p3 = P[:-2, 2:]; p4 = P[1:-1, 2:]; p5 = P[2:, 2:]
            p6 = P[2:, 1:-1]; p7 = P[2:, :-2]; p8 = P[1:-1, :-2]; p9 = P[:-2, :-2]
            nbs = [p2, p3, p4, p5, p6, p7, p8, p9]
            B = sum(x.astype(np.int16) for x in nbs)
            seq = nbs + [p2]
            A = sum(((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.int16) for i in range(8))
            c = ((p2 * p4 * p6 == 0) & (p4 * p6 * p8 == 0)) if step == 0 else ((p2 * p4 * p8 == 0) & (p2 * p6 * p8 == 0))
            rem = (im == 1) & (B >= 2) & (B <= 6) & (A == 1) & c
            if rem.any():
                im[rem] = 0; changed = True
    return im.astype(bool)


def paint_mask(tris, x0, z0, W, H, S, value=255):
    img = np.zeros((H, W), np.uint8)
    SH = 4
    for k in range(len(tris)):
        pts = np.stack([(tris[k, :, 0] - x0) / S, (tris[k, :, 2] - z0) / S], 1)
        cv2.fillConvexPoly(img, (pts * (1 << SH)).astype(np.int32), value, lineType=cv2.LINE_8, shift=SH)
    return img


def resample_closed(P, step):
    Q = np.vstack([P, P[:1]])
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]
    L = d[-1]
    n = int(round(L / step))
    u = np.linspace(0, L, n, endpoint=False)
    return np.stack([np.interp(u, d, Q[:, 0]), np.interp(u, d, Q[:, 1])], 1), L


def _prune_spurs(sk, iters):
    """supprime les branches parasites du squelette (extrémités) sur `iters` pixels ; une boucle fermée n'est pas touchée"""
    sk = sk.copy()
    k = np.ones((3, 3), np.uint8)
    for _ in range(iters):
        nb = cv2.filter2D(sk.astype(np.uint8), -1, k, borderType=cv2.BORDER_CONSTANT) - sk.astype(np.uint8)
        ends = sk & (nb <= 1)
        if not ends.any():
            break
        sk[ends] = False
    return sk


def build_centerline(overlay_tris, S=0.5, sigma=2.5, step=1.0, ccw=True):
    """ligne centrale fermée à 1 m depuis l'emprise de la piste (surcouche de gomme) ; sens antihoraire (vue de dessus) si ccw"""
    allp = overlay_tris[:, :, [0, 2]].reshape(-1, 2)
    x0 = np.floor(allp[:, 0].min() / 10) * 10 - 20; z0 = np.floor(allp[:, 1].min() / 10) * 10 - 20
    x1 = np.ceil(allp[:, 0].max() / 10) * 10 + 20; z1 = np.ceil(allp[:, 1].max() / 10) * 10 + 20
    W = int((x1 - x0) / S); H = int((z1 - z0) / S)
    ov = paint_mask(overlay_tris, x0, z0, W, H, S)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    m = cv2.morphologyEx(ov, cv2.MORPH_CLOSE, k)
    cnts, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    for i, c in enumerate(cnts):
        if hier[0][i][3] >= 0 and cv2.contourArea(c) < 1600:
            cv2.drawContours(m, [c], -1, 255, -1)
    sk = zhang_suen(m > 0)
    sk = _prune_spurs(sk, 24)
    ys, xs = np.nonzero(sk)
    XY = np.stack([xs, ys], 1).astype(float)
    tree = cKDTree(XY)
    n = len(XY)
    visited = np.zeros(n, bool)
    order = [0]; visited[0] = True; cur = 0; heading = None
    while True:
        cand = [j for j in tree.query_ball_point(XY[cur], r=3.0) if not visited[j]]
        if not cand:
            break
        c = XY[cand] - XY[cur]; dist = np.linalg.norm(c, axis=1) + 1e-9
        score = -dist if heading is None else (c @ heading) / dist * 2.0 - dist * 0.35
        j = cand[int(np.argmax(score))]
        for q in tree.query_ball_point(XY[j], r=1.6):
            visited[q] = True
        order.append(j)
        if len(order) >= 8:
            h = XY[order[-1]] - XY[order[-8]]; heading = h / (np.linalg.norm(h) + 1e-9)
        cur = j
    path = XY[order]
    gap = np.linalg.norm(path[-1] - path[0]) * S
    left = int((~visited).sum())
    if gap > 4.0 or left > 0.02 * n:
        raise SystemExit('ligne centrale non fermée : trou %.1f m, %d points non visités' % (gap, left))
    XZ = np.stack([x0 + (path[:, 0] + 0.5) * S, z0 + (path[:, 1] + 0.5) * S], 1)
    R, _ = resample_closed(XZ, 0.5)
    Sm = np.stack([gaussian_filter1d(R[:, 0], sigma / 0.5, mode='wrap'), gaussian_filter1d(R[:, 1], sigma / 0.5, mode='wrap')], 1)
    C, L = resample_closed(Sm, step)
    # sens de course : angle de la tangente (atan2(z, x), Z vers le bas) — il DÉCROÎT en tournant dans le sens antihoraire à l'écran
    T = np.roll(C, -1, axis=0) - np.roll(C, 1, axis=0)
    th = np.unwrap(np.arctan2(T[:, 1], T[:, 0]))
    net = th[-1] - th[0]
    if (ccw and net > 0) or ((not ccw) and net < 0):
        C = C[::-1].copy()
    mask_info = dict(mask=m, x0=x0, z0=z0, S=S)
    return C, L, mask_info


def tangents(C):
    T = np.roll(C, -1, axis=0) - np.roll(C, 1, axis=0)
    return T / np.linalg.norm(T, axis=1)[:, None]


def locate_point(C, xz):
    """indice de la ligne centrale le plus proche du point (x, z)"""
    d = np.linalg.norm(C - np.asarray(xz, float), axis=1)
    i = int(np.argmin(d))
    return i, float(d[i])
