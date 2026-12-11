# -*- coding: utf-8 -*-
"""Tables de classification du modèle « Circuit Gilles Villeneuve — Montréal 2019 layout » (indices glTF des 25 matériaux nommés).

AUCUN matériau n'est renommé : les noms d'origine (AsphaltMat, KerbMat, WallMat…) restent dans le glTF, la classe d'exécution est
ajoutée en `extras`. La physique (surface.bin) vient de ces tables, pas des noms.
Types de surface physiques du jeu (3 bits dans surface.bin) :
  0 vide · 1 asphalte · 2 vibreur · 3 tapis (zone de dégagement peinte) · 4 herbe · 5 gravier/sable · 6 eau · 7 mur
"""

# ── physique ─────────────────────────────────────────────────────────────────────────────────────────────────────
# GradientMat (16) : texture moitié herbe (v < 0,58), moitié asphalte (v > 0,6) → classée triangle par triangle (voir build_montreal.py)
GRADIENT = 16
GRADIENT_ASPHALT, GRADIENT_GRASS = 200, 201          # matériaux virtuels créés au chargement (jamais écrits dans le glTF)

GROUND = {
    18: 1, 15: 1, 17: 1,     # AsphaltMat / Asphalt02Mat / Asphalt03Mat : asphalte (piste, voie des stands, dégagements)
    0: 1,                    # groove_01 : surcouche de gomme posée sur l'asphalte
    23: 1,                   # MarksMat : lignes peintes (grille, voie des stands)
    GRADIENT_ASPHALT: 1, GRADIENT_GRASS: 4,
    4: 2,                    # KerbMat : vibreurs
    6: 5,                    # GravelMat : gravier
    7: 3, 8: 3, 13: 3,       # RunoffgreenMat / RunoffredMat / GrassbetonredMat : dégagements peints
    12: 4, 14: 4,            # GrassMat / GrassbetonMat : herbe (dalles gazon)
    2: 7,                    # Water : jamais roulable
}
TYPE_NAMES = ['void', 'asphalt', 'kerb', 'carpet', 'grass', 'gravel', 'water', 'wall']

# emprise de la piste (largeur de roulage de part et d'autre de la ligne centrale) : AsphaltMat + gomme + lignes
ROAD_MASK = (18, 0, 23)
SPLIT_BY_WALLS = True        # le muret des stands sépare la piste de la voie des stands (même asphalte)
WIDTH_MAX = 13.0
RECENTER = True            # la surcouche de gomme suit la trajectoire usée : la ligne centrale est recentrée sur la largeur réelle de l'asphalte

# murs et obstacles verticaux (hauteur ≥ 0,3 m) : béton, rails, pneus, tôle, grillages, bâtiments
WALL = (9, 5, 11, 19, 3, 20, 10, 1)
# type de barrière réelle (barriers.bin) : 1 pneus · 2 rail · 3 béton · 4 objet
BARRIER_KIND = {9: 3, 5: 2, 11: 1, 19: 2, 3: 4, 20: 3, 10: 4, 1: 4}
# du moins au plus prioritaire (un type plus prioritaire écrase l'autre sur le même segment)
WALL_PRIORITY = (20, 1, 10, 3, 19, 5, 11, 9)

# portée (m depuis la ligne centrale) par matériau pour les barrières de collision : le décor lointain n'a pas besoin de collision
BARRIER_MAXD = {20: 22.0, 19: 26.0, 3: 26.0, 10: 30.0, 1: 22.0, 9: 45.0, 11: 45.0, 5: 45.0}
# (soft, hard) : un grillage (4) posé sur un mur béton (3) est retiré, le mur porte la collision
DROP_UNDER = ((4, 3),)

# voie des stands (circuitlib/pit.py) : À GAUCHE du sens de course sur la ligne droite des stands (côté est), derrière le muret ; recherche limitée aux sections voisines de la ligne d'arrivée
PIT = dict(name='Montréal', side=-1, s_range=[(3850, 4361), (0, 92)], min_w=6.0, min_len=200, lead_in=120, lead_out=120)

# ── scène 3D ─────────────────────────────────────────────────────────────────────────────────────────────────────
DROP = ()                                   # rien à retirer : le modèle n'a ni fond photo ni géométrie de collision invisible
DROP_FAR = {20: 1500.0}                     # EnvironmentMat : la ligne d'horizon de la ville est gardée jusqu'à 1,5 km, le reste est retiré
FOLIAGE = {21: 'tree', 22: 'tree', 24: 'bush'}   # trees_02 / trees_01 / grass_straws_01 : cartes à découpe (alphaMode MASK)
CUTOUT = (3,)                               # GitterMat : grillage, découpe (BLEND d'origine → MASK : pas de tri de transparence sur 157 000 triangles)
KEEP_BLEND = (0, 1)                         # groove_01 (surcouche de gomme) et Glass_Black restent en transparence
CLASS_DEFAULT = 'building'
CLASS = {18: 'road', 15: 'road', 17: 'road', 16: 'road', 0: 'overlay', 23: 'paint', 4: 'kerb', 6: 'gravel', 12: 'grass', 14: 'grass',
         7: 'carpet', 8: 'carpet', 13: 'carpet', 9: 'barrier', 5: 'barrier', 19: 'barrier', 11: 'barrier', 3: 'cutout', 2: 'water',
         1: 'glass', 20: 'building', 10: 'building'}
CLASS.update({m: c for m, c in FOLIAGE.items()})
# le jeu applique aux matériaux « alias » les mêmes détails de proche que Monza (herbe, gravier) et le vent des arbres
ALIAS = {'grass': 'GRASS', 'gravel': 'sand_new', 'tree': 'trees1', 'bush': 'bushesB'}
PBR_FIX = {'overlay': {'metallicFactor': 0.0, 'roughnessFactor': 0.85}, 'water': {'metallicFactor': 0.0, 'roughnessFactor': 0.35}}
# plafond de définition des textures (px) : mémoire GPU de l'ordre de 60 Mo ; la route garde 1024 (traits de rive), le décor 512
TEX_CAP = 512
TEX_CAP_CLASS = {'road': 1024, 'overlay': 1024, 'grass': 1024, 'building': 2048, 'glass': 2048, 'tree': 1024, 'bush': 512, 'kerb': 512, 'paint': 1024, 'carpet': 512}
BAND = 350.0
TILE_TRIS = 60000
COPYRIGHT = 'Circuit Gilles Villeneuve (Montréal, 2019 layout) — Dave Love SketchFab / Tyler_Dave (CC BY 4.0) — https://sketchfab.com/3d-models/circuit-gilles-villeneuve-montreal-2019-layout-5875d33d5ddb44f4a6c1188ed6776fa8'
