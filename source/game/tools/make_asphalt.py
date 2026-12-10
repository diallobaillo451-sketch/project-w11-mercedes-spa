#!/usr/bin/env python3
"""W11 Asphalt System 2.0 — texture de micro-détail d'asphalte (procédurale, sans licence : généré par ce script, graine fixe).

Sortie (public/assets/asphalt/) : asph_micro.webp (sans perte) + asph_micro.ktx2 (UASTC, linéaire) + asph_micro_preview.png
Canaux RGBA (linéaires, NON sRGB) :
  R, G = normale OpenGL (x, y) du grain, 0.5 = plat
  B    = rugosité relative (sommet de granulat poli = bas, liant/cavités = haut)
  A    = modulation de luminance (0.5 = neutre) : cavités sombres, teinte propre à chaque granulat
Motif tileable 1,5 m × 1,5 m en 1024² (≈ 1,5 mm/px) : granulats 4–12 mm, liant bitumineux, pores, grain fin.
Si l'on dispose un jour de scans CC0 (Poly Haven Asphalt Track…), `--src dossier` remplace le motif par leurs cartes
(normale GL + rugosité + AO) empaquetées dans le même format : le moteur n'a rien à changer.

Usage : python3 tools/make_asphalt.py [--src DOSSIER_PBR] [--size 1024] [--ktx /chemin/ktx]
"""
import argparse, os, subprocess, sys
import numpy as np
from scipy import ndimage as ndi
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('--size', type=int, default=1024)
ap.add_argument('--src', default='')
ap.add_argument('--ktx', default=os.environ.get('KTX', '/home/claude/ktx/KTX-Software-4.4.2-Linux-x86_64/bin/ktx'))
ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'asphalt'))
a = ap.parse_args()
N = a.size
rng = np.random.default_rng(20261127)
os.makedirs(a.out, exist_ok=True)


def periodic_noise(n, beta, seed, lo=0.0, hi=None):
    """bruit périodique (tileable) de spectre 1/f^beta par filtrage FFT d'un bruit blanc"""
    r = np.random.default_rng(seed)
    F = np.fft.fft2(r.standard_normal((n, n)))
    fy = np.fft.fftfreq(n)[:, None]; fx = np.fft.fftfreq(n)[None, :]
    f = np.sqrt(fx * fx + fy * fy); f[0, 0] = 1.0
    amp = 1.0 / np.power(f, beta)
    amp[0, 0] = 0.0
    if lo > 0: amp *= (f >= lo)
    if hi is not None: amp *= (f <= hi)
    o = np.real(np.fft.ifft2(F * amp))
    o -= o.mean(); o /= (o.std() + 1e-9)
    return o.astype(np.float32)


def aggregate(n, g, rmin, rmax, seed):
    """granulats : ellipsoïdes jointifs sur grille jitterée, repliement toroïdal ; renvoie hauteur 0..1 et teinte par pierre"""
    r = np.random.default_rng(seed)
    H = np.zeros((n, n), np.float32); T = np.zeros((n, n), np.float32); ID = np.zeros((n, n), np.float32)
    ng = n // g
    for gy in range(ng):
        for gx in range(ng):
            if r.random() < 0.07: continue  # pores : quelques granulats absents
            cx = (gx + r.random()) * g; cy = (gy + r.random()) * g
            A = r.uniform(rmin, rmax); B = A * r.uniform(0.62, 1.0); th = r.uniform(0, np.pi)
            h0 = r.uniform(0.40, 1.0); tint = r.normal(0, 1)
            R = int(max(A, B)) + 2
            xs = np.arange(int(cx) - R, int(cx) + R + 1); ys = np.arange(int(cy) - R, int(cy) + R + 1)
            X, Y = np.meshgrid(xs - cx, ys - cy)
            c, s = np.cos(th), np.sin(th)
            u = (X * c + Y * s) / A; v = (-X * s + Y * c) / B
            q = u * u + v * v
            prof = np.sqrt(np.clip(1 - q, 0, 1)) * h0
            # facettes : arêtes anguleuses (granulat concassé) plutôt que billes lisses
            prof = np.minimum(prof, (1 - 0.55 * np.maximum(np.abs(u), np.abs(v))) * h0 * 1.15)
            m = (q < 1) & (prof > 0)
            idx = np.ix_(ys % n, xs % n)
            cur = H[idx]; win = m & (prof > cur)
            H[idx] = np.where(win, prof, cur); T[idx] = np.where(win, tint, T[idx])
    return H, T


if a.src:
    # --- mode scans CC0 : Poly Haven / ambientCG (NormalGL + Roughness + AO) rééchantillonnés en 1024² ---
    def find(*keys):
        for f in sorted(os.listdir(a.src)):
            if all(k.lower() in f.lower() for k in keys): return os.path.join(a.src, f)
        raise SystemExit('carte introuvable : ' + ' '.join(keys))
    def load(path, mode):
        im = Image.open(path).convert(mode).resize((N, N), Image.LANCZOS)
        return np.asarray(im, np.float32) / 255.0
    nrm = load(find('nor'), 'RGB'); rough = load(find('rough'), 'L')
    try: ao = load(find('ao'), 'L')
    except SystemExit: ao = np.ones((N, N), np.float32)
    nx, ny, bch = nrm[..., 0], nrm[..., 1], np.clip(rough, 0, 1)
    lum = np.clip(0.5 + (ao - ao.mean()) * 0.9, 0, 1)
else:
    # --- mode procédural ---
    Hs, T = aggregate(N, 9, 3.4, 6.4, 7)            # granulats (≈ 5–9 mm de diamètre)
    Hs2, T2 = aggregate(N, 5, 1.6, 3.0, 19)         # sable / petits granulats dans les creux
    binder = 0.16 + 0.05 * periodic_noise(N, 1.2, 3)  # liant bitumineux : fond légèrement bosselé
    H = np.maximum(np.maximum(Hs * 0.92, Hs2 * 0.5), binder)
    H += 0.050 * periodic_noise(N, 0.2, 5)           # grain fin
    H += 0.030 * periodic_noise(N, 1.0, 6)           # ondulation
    H = ndi.gaussian_filter(H, 0.55, mode='wrap')    # adoucit les arêtes (pas d'aliasing)
    Hn = (H - H.min()) / (H.max() - H.min())
    # normale : gradient périodique ; la force est choisie pour des pentes ≤ ~0,6 (rendu doux à 1,5 mm/px)
    k = 4.2
    gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * 0.5 * k * N / 256.0
    gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * 0.5 * k * N / 256.0
    ln = np.sqrt(gx * gx + gy * gy + 1.0)
    nx = 0.5 + 0.5 * (-gx / ln); ny = 0.5 + 0.5 * (-gy / ln)
    # rugosité : sommets polis (bas) ↔ liant et cavités (haut)
    bch = np.clip(0.30 + 0.62 * (1 - Hn) ** 0.8 + 0.06 * periodic_noise(N, 0.6, 11), 0, 1)
    # luminance : cavités sombres + teinte par granulat (gris, brun, quelques pierres claires)
    cav = (Hn - 0.35) * 0.9
    tint = np.where(Hs > Hs2 * 0.5, T, T2) * 0.10
    lum = np.clip(0.5 + cav * 0.55 + tint + 0.05 * periodic_noise(N, 0.5, 13), 0, 1)
    lum = np.clip(0.5 + (lum - lum.mean()) * 1.0, 0, 1)

rgba = np.stack([nx, ny, bch, lum], -1)
rgba8 = np.clip(rgba * 255 + 0.5, 0, 255).astype(np.uint8)
img = Image.fromarray(rgba8, 'RGBA')
webp = os.path.join(a.out, 'asph_micro.webp'); png = os.path.join(a.out, 'asph_micro.png')
img.save(webp, lossless=True, quality=100, method=6)
img.save(png)
print('webp', os.path.getsize(webp) // 1024, 'Ko')
# aperçu éclairé (lumière rasante) : contrôle visuel du relief
Lx, Ly, Lz = 0.55, 0.45, 0.70
n = np.stack([(nx - 0.5) * 2, (ny - 0.5) * 2, np.sqrt(np.clip(1 - ((nx - 0.5) * 2) ** 2 - ((ny - 0.5) * 2) ** 2, 0, 1))], -1)
lam = np.clip(n[..., 0] * Lx + n[..., 1] * Ly + n[..., 2] * Lz, 0, 1)
shade = np.clip(lam * (0.35 + 1.1 * lum) * 0.55, 0, 1)
prev = np.stack([shade * 0.92, shade * 0.9, shade * 0.88], -1)
Image.fromarray((prev * 255).astype(np.uint8)).crop((0, 0, 512, 512)).save(os.path.join(os.path.dirname(__file__), 'asph_micro_preview.png'))
if os.path.exists(a.ktx):
    k2 = os.path.join(a.out, 'asph_micro.ktx2')
    subprocess.run([a.ktx, 'create', '--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear', '--encode', 'uastc', '--uastc-quality', '2', '--zstd', '19', '--generate-mipmap', png, k2], check=True)
    print('ktx2', os.path.getsize(k2) // 1024, 'Ko')
else:
    print('ktx introuvable : seul le WebP est produit (le moteur retombe dessus)')
os.remove(png)
