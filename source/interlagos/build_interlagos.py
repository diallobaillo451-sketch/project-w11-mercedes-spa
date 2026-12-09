# -*- coding: utf-8 -*-
"""Conversion complète d'Interlagos : GLB (ou ses morceaux .glb.001 …) → track_interlagos/ + assets/interlagos/.

    python3 build_interlagos.py <modèle.glb | dossier contenant modèle.glb.001 …> <dossier de sortie> [--debug]

Sortie :
    <sortie>/track_interlagos/  surface.json surface.bin grassmask.bin crowd.bin barriers.bin pitlane.json meta.json
    <sortie>/assets/interlagos/ tiles.json base.gltf t00.gltf … tex/*.webp tex/ktx2.json CREDITS.txt

Aucun fichier du modèle précédent n'est réutilisé : tout est recalculé depuis le GLB. Dépendances : numpy, scipy, opencv-python-headless, pillow.
"""
import json, os, re, sys, tempfile, time
import numpy as np
from scipy.ndimage import gaussian_filter1d

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import interlagos_core as K
import build_physics as BP
import build_extras as BE
import build_scene as BS

OFFICIAL_LENGTH = 4309.0       # m, longueur officielle du circuit (F1)
PIT_SPEED = 80                 # km/h


def corners(phys, rmax=260.0):
    """virages détectés sur la ligne centrale : (s début, s fin, angle signé en °, rayon mini, sens) ; gauche > 0"""
    C = phys['C']; N = phys['N']
    T = np.roll(C, -1, 0) - np.roll(C, 1, 0); T /= np.linalg.norm(T, axis=1)[:, None]
    th = np.unwrap(np.arctan2(T[:, 1], T[:, 0]))
    k = -np.gradient(gaussian_filter1d(th, 6, mode='nearest'))
    big = np.abs(k) > 1.0 / rmax
    segs = []; st = None
    for i in range(N + 1):
        v = big[i % N] if i < N else False
        if v and st is None:
            st = i
        if not v and st is not None:
            segs.append([st, i - 1]); st = None
    m = []
    for a, b in segs:
        if m and a - m[-1][1] < 25 and np.sign(k[(a + b) // 2]) == np.sign(k[(m[-1][0] + m[-1][1]) // 2]):
            m[-1][1] = b
        else:
            m.append([a, b])
    out = []
    for a, b in m:
        ang = float(np.degrees(k[a:b + 1].sum()))
        out.append(dict(s0=int(a), s1=int(b), angle=round(ang, 1), rmin=round(float(1 / np.abs(k[a:b + 1]).max()), 1), dir='gauche' if ang > 0 else 'droite'))
    return out


def gameplay(phys, pitzone, log=print):
    """zones DRS, fins de secteurs et noms de virages déduits de la géométrie ; vérifie que le tracé reconnu est bien Interlagos"""
    L = phys['L']; N = phys['N']
    cs = corners(phys)
    big = [c for c in cs if abs(c['angle']) >= 80]
    # Senna S : premier grand virage gauche après la ligne (≈ 120°, rayon ≈ 30 m) suivi d'un droite (≈ 76°)
    t1 = next((c for c in cs if c['s0'] > 100 and c['angle'] > 80 and c['rmin'] < 60), None)
    t2 = next((c for c in cs if t1 and c['s0'] > t1['s1'] and c['angle'] < -50), None)
    # Curva do Sol : grande courbe à gauche, rayon mini ~100 m, juste après la Senna S
    t3 = next((c for c in cs if t2 and c['s0'] > t2['s1'] and c['angle'] > 80 and c['rmin'] > 80), None)
    if not (t1 and t2 and t3):
        raise SystemExit("tracé non reconnu : Senna S / Curva do Sol introuvables")
    # Reta Oposta : la plus longue droite (≥ 500 m) après la Curva do Sol ; Descida do Lago = virage à gauche qui la termine
    t4 = next((c for c in cs if c['s0'] > t3['s1'] + 400 and c['angle'] > 60), None)
    if not t4 or t4['s0'] - t3['s1'] < 500:
        raise SystemExit('Reta Oposta introuvable')
    # montée des stands : derniers grands virages à gauche avant la ligne (Junção puis Subida dos Boxes)
    last_left = [c for c in cs if c['angle'] > 30 and c['s0'] > 0.7 * N]
    if not last_left:
        raise SystemExit('Subida dos Boxes introuvable')
    sub = last_left[-1]
    juncs = [c for c in cs if c['angle'] > 80 and 0.65 * N < c['s0'] < sub['s0']]
    junc = juncs[-1] if juncs else None                  # le dernier grand virage à gauche avant la montée (Mergulho est le précédent)
    if not junc:
        raise SystemExit('Junção introuvable')
    drs = [[t3['s1'] + 30, t4['s0'] - 105], [sub['s1'] + 30, int(N) - 1], [0, t1['s0'] - 90]]
    gates = [t4['s1'], junc['s1']]
    names = [dict(name='S do Senna', s0=t1['s0'], s1=t2['s1']), dict(name='Curva do Sol', s0=t3['s0'], s1=t3['s1']),
             dict(name='Reta Oposta', s0=t3['s1'], s1=t4['s0']), dict(name='Descida do Lago', s0=t4['s0'], s1=t4['s1']),
             dict(name='Junção', s0=junc['s0'], s1=junc['s1']), dict(name='Subida dos Boxes', s0=junc['s1'], s1=sub['s1'])]
    log('DRS : %s ; secteurs : %s ; Reta Oposta %d m' % (drs, gates, t4['s0'] - t3['s1']))
    return dict(corners=cs, drs=drs, gates=gates, names=names)


def checks(phys, pitzone, scene, log=print):
    """garde-fous : toute dérive du modèle ou du convertisseur arrête la construction"""
    L = phys['L']; N = phys['N']
    assert abs(L - OFFICIAL_LENGTH) / OFFICIAL_LENGTH < 0.01, 'longueur %.1f m : écart > 1 %% avec les 4309 m officiels' % L
    assert 4000 < N < 4700
    ox, oy, oz = phys['origin']
    h = phys['cy']
    assert 38.0 < h.max() - h.min() < 48.0, 'dénivelé %.1f m (officiel ≈ 43 m)' % (h.max() - h.min())
    T = phys['T']; assert abs(T[0, 1] - 1.0) < 0.05, 'cap de la ligne d\'arrivée inattendu'
    assert pitzone['entry_s'] > 0.8 * N and pitzone['exit_s'] < 0.3 * N, 'voie des stands hors de la zone attendue'
    assert len(scene['tiles']) >= 6
    log('contrôles : longueur %.1f m (officielle %.0f), dénivelé %.1f m, cap de départ OK, voie des stands %d → %d' % (L, OFFICIAL_LENGTH, h.max() - h.min(), pitzone['entry_s'], pitzone['exit_s']))


def resolve_model(arg):
    if os.path.isdir(arg):
        parts = sorted(n for n in os.listdir(arg) if re.search(r'\.glb\.\d+$', n))
        if parts:
            prefix = re.sub(r'\.\d+$', '', parts[0])
            tmp = os.path.join(tempfile.gettempdir(), 'interlagos_joined.glb')
            return K.join_parts(arg, prefix, tmp)
        glbs = [n for n in os.listdir(arg) if n.endswith('.glb')]
        if not glbs:
            raise SystemExit('aucun modèle .glb ni morceaux .glb.001 dans ' + arg)
        return os.path.join(arg, glbs[0])
    return arg


def main(argv):
    if len(argv) < 3:
        raise SystemExit(__doc__)
    t0 = time.time()
    model = resolve_model(argv[1]); out = argv[2]
    dbg = os.path.join(out, 'debug') if '--debug' in argv else None
    trackdir = os.path.join(out, 'track_interlagos'); scenedir = os.path.join(out, 'assets', 'interlagos')
    print('modèle :', model, '(%.1f Mo)' % (os.path.getsize(model) / 1e6))
    ph = BP.build_physics(model, trackdir, dbg)
    zone, path = BE.build_pitlane(ph, trackdir)
    ox, oy, oz = ph['origin']
    clear = np.stack([np.array(path['x']) + ox, np.array(path['z']) + oz], 1)
    BE.build_crowd(ph['tm'], ph['Cglb'], ph['origin'], trackdir)
    BE.build_barriers(ph['tm'], ph, ph['mi'], ph['origin'], trackdir, keep_clear=clear)
    scene = BS.build_scene(ph['glb'], ph['prims'], ph['origin'], scenedir)
    checks(ph, zone, scene)
    gp = gameplay(ph, zone)
    meta = dict(
        circuit='Autódromo José Carlos Pace (Interlagos)', source=BS.CREDIT, license='CC BY 4.0',
        length_m=round(float(ph['L']), 1), length_official_m=OFFICIAL_LENGTH, stations=int(ph['N']), direction='antihoraire',
        elevation_range_m=round(float(ph['cy'].max() - ph['cy'].min()), 1),
        start=dict(note='ligne d\'arrivée = fine ligne transversale 2,4 m devant la grille peinte ; monde du jeu = monde du GLB − origine', origin=dict(x=ox, y=oy, z=oz)),
        pit=dict(speed_kmh=PIT_SPEED, entry_s=zone['entry_s'], exit_s=zone['exit_s'], wall_from_s=zone['wall_from'], wall_to_s=zone['wall_to'],
                 limitFromS=zone['limitFromS'], limitToS=zone['limitToS'], path_length_m=path['length']),
        drs_estimated=gp['drs'], gates_estimated=gp['gates'], named_sections=gp['names'], corners_detected=gp['corners'],
        measured=['géométrie du tracé (ligne centrale, largeur, altitude)', 'types de surface', 'murs et barrières', 'voie des stands (axe, entrée, sortie, zone du muret)'],
        estimated=['zones DRS (déduites des virages ; FIA : activation 30 m après T3 et T13)', 'fins de secteurs (aucune donnée officielle de position)'],
        not_modelled=['postes de commissaires', 'LOD des tuiles', 'AO cuite', 'côté de la pole (droite en réel, gauche dans le jeu)'])
    with open(os.path.join(trackdir, 'meta.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    n = 0
    for root, _d, files in os.walk(out):
        n += sum(os.path.getsize(os.path.join(root, x)) for x in files)
    print('\nCOPIE POUR circuit.ts :\n  pit: { limitFromS: %d, limitToS: %d }, gates: [%d, %d],\n  drs: length => [%s],' %
          (zone['limitFromS'], zone['limitToS'], gp['gates'][0], gp['gates'][1], ', '.join('[%d, %s]' % (a, 'length' if b >= ph['N'] - 1 else b) for a, b in gp['drs'])))
    print('\nINTERLAGOS OK — %.1f Mo écrits en %.1fs' % (n / 1e6, time.time() - t0))


if __name__ == '__main__':
    main(sys.argv)
