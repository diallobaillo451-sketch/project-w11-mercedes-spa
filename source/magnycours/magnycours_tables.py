# -*- coding: utf-8 -*-
"""Tables de classification du modèle « Circuit de Nevers Magny-Cours — 2019 layout » (indices glTF des 100 matériaux « TYREWALLD1.004_N »).

Les noms de matériaux du modèle ne disent rien (TYREWALLD1.004_13 est l'asphalte) : TOUT passe par les tables ci-dessous, établies sur les textures
(couleur, définition), l'aire des faces tournées vers le haut et la distance à l'asphalte de la piste. AUCUN matériau n'est renommé dans le glTF produit.
Types de surface physiques du jeu (3 bits dans surface.bin) :
  0 vide · 1 asphalte · 2 vibreur · 3 tapis (zone de dégagement peinte) · 4 herbe · 5 gravier/sable · 6 eau · 7 mur
"""

# ── physique ─────────────────────────────────────────────────────────────────────────────────────────────────────
GROUND = {
    17: 1,                       # asphalte de la piste (67 000 m²)
    40: 1,                       # lignes blanches de rive (bandes fines posées sur l'asphalte)
    14: 1,                       # dégagements goudronnés (gris foncé), très larges au Lycée et à l'Adélaïde
    13: 1, 9: 1, 85: 1, 87: 1, 88: 1, 80: 1, 81: 1,       # béton et asphalte des routes de service, du paddock et des stands (85, 87, 88 : aussi tabliers de passerelle)
    15: 2, 11: 2, 10: 2,         # vibreurs rouge et blanc
    8: 4, 4: 4,                  # herbe ; dalles gazon des parkings
    16: 4, 12: 4,                # bandes vertes le long des lignes blanches (herbe tondue)
    7: 5,                        # gravier (bacs à graviers, beige)
    6: 7,                        # étang : jamais roulable
}
GROUND_LOW = (85, 87, 88)           # sol secondaire : les passerelles au-dessus de la piste sont en béton beige (85, 87, 88), jamais prises pour le sol de la piste
TYPE_NAMES = ['void', 'asphalt', 'kerb', 'carpet', 'grass', 'gravel', 'water', 'wall']

ROAD_MASK = (17, 40)             # emprise de la piste (asphalte + lignes) pour la largeur de roulage
SPLIT_BY_WALLS = True            # le muret des stands sépare la piste de la voie des stands (même asphalte)
RECENTER = False                 # la ligne centrale vient déjà du milieu de l'asphalte
WIDTH_MAX = 14.0

# murs et obstacles verticaux (hauteur ≥ 0,3 m) : à confirmer par l'analyse « premier mur » (build_magnycours.py --analyze)
WALL = (0, 53, 44, 47, 43, 46, 19, 63, 50, 85, 5, 23, 28, 29, 25, 27, 24, 48, 54, 76, 77, 75)
# type de barrière réelle (barriers.bin) : 1 pneus · 2 rail · 3 béton · 4 objet
BARRIER_KIND = {0: 2, 53: 2, 44: 1, 47: 1, 43: 1, 46: 1, 19: 4, 63: 4, 50: 2, 85: 3, 5: 3, 23: 3, 28: 4, 29: 4, 25: 4, 27: 4, 24: 4, 48: 3, 54: 3, 76: 3, 77: 3, 75: 3}
WALL_PRIORITY = (28, 29, 25, 27, 24, 63, 19, 48, 54, 76, 77, 75, 5, 23, 85, 50, 53, 0, 43, 46, 44, 47)
BARRIER_MAXD = {m: 32.0 for m in WALL}
DROP_UNDER = ((4, 2), (4, 3))

# ── ligne centrale ───────────────────────────────────────────────────────────────────────────────────────────────
# L'asphalte du modèle contient piste, voie des stands, routes de liaison et de service : le squelette est un graphe. La boucle est parcourue par plus courts
# chemins entre ces points de passage (x, z du modèle), dans l'ordre de course. Le circuit tourne dans le sens horaire (vue de dessus, X droite, Z bas).
# Ligne droite des stands : on la parcourt vers le nord-ouest ; la ligne de départ est le trait blanc au bout de la grille (passerelle).
START_XZ = (-107.0, 168.0)
WAYPOINTS = [
    (-115, 172), (-200, 12), (-380, -38), (-545, -130), (-460, -215), (-350, -262), (-100, -270), (170, -222), (390, -145), (405, -118),
    (310, -112), (110, -140), (-110, -145), (-300, -195), (-430, -140), (-340, -97), (-130, -85), (100, -75), (260, -35), (380, -28),
    (470, -5), (380, 100), (230, 215), (130, 345), (88, 452), (-20, 325),
]
# zone où les murs (muret des stands) séparent la voie des stands de la piste dans le masque de la ligne centrale : (x0, z0, x1, z1)
PIT_CUT_BOX = (-190.0, 120.0, 60.0, 390.0)

# voie des stands (circuitlib/pit.py) : À GAUCHE du sens de course sur la ligne droite des stands (côté sud-ouest), entre le muret et les garages
PIT = dict(name='Magny-Cours', side=-1, s_range=[(4278, 4481), (0, 320)], min_w=5.0, min_len=150, lead_in=110, lead_out=110,
           # route d'entrée lue sur le plan (le calcul automatique lui préfère une bande de service parallèle) : bifurcation sur la piste avant le Lycée, puis vers la voie
           entry_via=[(0.0, 388.0), (-17.0, 372.0), (-17.0, 358.0), (-14.0, 347.0)], entry_lead=22,
           # sortie : le couloir entre le mur de gauche et la pointe du muret des stands (≈ 6 m), puis la chaussée qui s'élargit vers le virage de gauche
           exit_via=[(-138.5, 153.0), (-141.4, 145.0), (-141.8, 135.0), (-150.0, 105.0)], exit_lead=25,
           gate_tail=20, gate_head=0)     # les 20 derniers mètres de la voie (pied de passerelle, coin des garages) s'ouvrent comme la sortie : porte de 7 m dans les rails

# ── scène 3D ─────────────────────────────────────────────────────────────────────────────────────────────────────
DROP = (21, 38)                              # 21 : fond panoramique photographié (cylindre, ≈ 9 m par pixel : flou) ; 38 : cartes d'herbe sur fond noir opaque
DROP_FAR = {}
FOLIAGE = {91: 'tree', 92: 'tree', 93: 'tree', 94: 'tree', 95: 'tree', 96: 'tree', 97: 'tree',     # arbres : cartes à découpe (alphaMode MASK)
           98: 'bush', 39: 'bush',                                                                    # touffes d'herbe
           90: 'crowd'}                                                                               # public du modèle : 231 000 triangles de silhouettes (BLEND → MASK)
CUTOUT = (19, 63, 20)                        # grillages
KEEP_BLEND = (1, 65, 68)                     # vitres et bandes translucides restent en transparence
CLASS_DEFAULT = 'building'
CLASS = {17: 'road', 14: 'road', 13: 'road', 9: 'road', 85: 'road', 87: 'road', 88: 'road', 80: 'road', 81: 'road', 40: 'paint',
         15: 'kerb', 11: 'kerb', 10: 'kerb', 8: 'grass', 4: 'grass', 16: 'grass', 12: 'grass', 7: 'gravel', 6: 'water',
         19: 'cutout', 63: 'cutout', 20: 'cutout', 1: 'glass', 65: 'glass', 68: 'glass',
         44: 'barrier', 47: 'barrier', 43: 'barrier', 46: 'barrier', 53: 'barrier', 0: 'barrier'}
CLASS.update(FOLIAGE)
ALIAS = {'grass': 'GRASS', 'gravel': 'sand_new', 'tree': 'trees1', 'bush': 'bushesB'}
PBR_FIX = {'water': {'metallicFactor': 0.0, 'roughnessFactor': 0.35}}
TEX_CAP = 512
TEX_CAP_CLASS = {'road': 512, 'grass': 512, 'crowd': 2048, 'tree': 512, 'building': 512}
BAND = 350.0
TILE_TRIS = 70000
COPYRIGHT = 'Circuit de Nevers Magny-Cours (2019 layout) — Dave Love SketchFab / Tyler_Dave (CC BY 4.0) — https://sketchfab.com/3d-models/circuit-de-nevers-magny-cours-2019-layout-d3328a7386494aeebf503e9781ed56f8'
