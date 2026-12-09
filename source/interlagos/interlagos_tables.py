# -*- coding: utf-8 -*-
"""Tables de classification du modèle Interlagos (indices glTF des matériaux « rmbla.004[_N] » / « Merged_materials »).

Les noms d'origine ne veulent rien dire : chaque indice a été classé en regardant (1) sa texture, (2) la position réelle de
ses triangles par rapport à la ligne centrale (vue de dessus, coupes transversales tous les ~400 m, surfaces verticales par
bande de distance) et (3) ses statistiques (aire horizontale / verticale, hauteur, taille des triangles).

Types de surface physiques du jeu (3 bits dans surface.bin) :
  0 vide · 1 asphalte · 2 vibreur · 3 tapis (zone de dégagement peinte) · 4 herbe · 5 gravier/sable · 6 eau · 7 mur
"""

# ───────────────────────── physique ─────────────────────────
# indice de matériau → type physique (surfaces horizontales sur lesquelles on peut rouler)
GROUND = {
    # asphalte / béton roulable
    90: 1,                                  # asphalte de base (piste, voie des stands, routes) : 48 000 triangles, 2 couches par endroits
    13: 1,                                  # surcouche sombre semi-transparente (gomme) posée ~2 cm au-dessus : surface réellement visible
    95: 1, 66: 1, 9: 1, 60: 1, 46: 1, 36: 1, 86: 1,        # aires de dégagement asphaltées, anneau extérieur, voie de travail des stands, chemins béton
    94: 1, 88: 1, 91: 1, 87: 1,                              # lignes blanches de rive, marquage de grille / de stands
    54: 1, 55: 1, 56: 1,                                     # caniveaux à grille (affleurants)
    # vibreurs
    53: 2,
    # zones de dégagement peintes (vert / turquoise / hachures)
    92: 3, 93: 3, 89: 3,
    # herbe
    85: 4, 96: 4, 97: 4, 29: 4,                              # 97 = photo satellite au sol, 29 = terrain lointain
    # gravier
    8: 5,
    # eau (lac / bassin ; le lac est loin de la piste, le bassin à ~20 m du virage 4)
    57: 6, 5: 6,
}
TYPE_NAMES = ['void', 'asphalt', 'kerb', 'carpet', 'grass', 'gravel', 'water', 'wall']

# surcouche qui donne l'emprise de la piste (largeur + ligne centrale) ; relevée de 2 cm pour éviter le z-fighting avec l'asphalte dessous
OVERLAY = (13,)
LIFT = {13: 0.02, 52: 0.02}
# lignes blanches de rive : comptées dans la largeur de piste (bord extérieur de la ligne)
EDGE_LINES = (94, 88)

# grille de départ : emplacements peints (M91). La ligne d'arrivée est la fine ligne transversale 2,4 m devant l'avant de la pole.
GRID = 91
START_AHEAD = 2.4

# murs et grillages (surfaces verticales) vus par la physique ; barrières réelles = mêmes matériaux
WALL = (68, 74, 83, 62, 14, 16, 19, 15, 72, 17, 2)
# du moins au plus prioritaire ; type du jeu : 1 pneus, 2 rail / grillage, 3 béton, 4 objet
WALL_PRIORITY = (2, 17, 15, 16, 14, 19, 62, 83, 74, 72, 68)
BARRIER_KIND = {2: 2, 17: 2, 15: 2, 16: 2, 14: 2, 19: 2, 62: 3, 83: 3, 74: 3, 72: 1, 68: 3}

# tribunes : marches de sièges (le public s'assoit dessus, tourné vers la piste)
SEATS = (18,)

# ───────────────────────── scène ─────────────────────────
# à ne pas afficher : plaque de remerciements du mod d'origine, logo « Reiza » (panneaux), triangles minuscules d'un seul niveau
DROP = (6, 35, 84)
# effacement d'inscriptions héritées de Silverstone dans l'atlas des tribunes temporaires (M10), en pixels (x0, y0, x1, y1) de la texture 512²
TEX_BLANK = {10: [(0, 0, 512, 42), (74, 190, 232, 252), (232, 246, 272, 272)]}

# classe visuelle de chaque matériau utilisé : (classe, facteur d'albédo, rugosité, spéculaire)
#   facteur = multiplicateur de baseColorFactor ramenant la moyenne linéaire de la texture vers l'albédo réel de la matière
#   (asphalte 0,08–0,15 ; béton 0,25–0,35 ; herbe ≈ 0,08), comme Barcelone (w11_albedo_factor)
V = {}
def _v(ms, cls, f=1.0, rough=0.9, spec=0.2):
    for m in ms:
        V[m] = (cls, f, rough, spec)

_v([90], 'road', 0.50, 0.88, 0.2)                 # moy. lin. 0,28 → 0,14 (puis assombri par la gomme M13)
_v([13], 'groove', 1.0, 0.9, 0.0)
_v([95], 'road', 0.80, 0.88, 0.2)
_v([66], 'concrete-fl', 0.58, 0.9, 0.2)           # anneau extérieur / aires béton crème
_v([9], 'concrete-fl', 0.60, 0.9, 0.2)
_v([60, 46, 36], 'concrete-fl', 0.85, 0.9, 0.2)
_v([86], 'concrete-fl', 0.55, 0.9, 0.2)
_v([94, 88, 91, 87], 'line', 0.9, 0.84, 0.0)
_v([89], 'carpet', 0.9, 0.86, 0.0)
_v([92], 'carpet', 0.85, 0.86, 0.0)
_v([93], 'carpet', 0.45, 0.86, 0.0)               # vert très vif (G linéaire 0,55) → peinture réelle
_v([53], 'kerb', 0.9, 0.86, 0.0)
_v([52], 'groove', 0.9, 0.9, 0.0)                 # liseré de bord (fondu piste/herbe), alpha
_v([54, 55, 56], 'concrete-fl', 0.9, 0.9, 0.2)
_v([85], 'grass', 1.0, 0.9, 0.0)
_v([96], 'grass', 0.65, 0.9, 0.0)                 # moy. lin. 0,12 → 0,08 (comme GRASS.001 de Barcelone)
_v([97], 'grass', 0.75, 0.92, 0.0)                # photo satellite : reçoit le détail d'herbe de près
_v([29], 'terrain', 0.75, 0.92, 0.0)
_v([8], 'gravel', 1.0, 0.9, 0.0)
_v([5], 'water', 1.0, 0.05, 0.6)                  # lac (plan sombre translucide)
_v([57], 'water', 0.9, 0.15, 0.6)
_v([68, 74, 83, 62], 'barrier', 0.82, 0.9, 0.2)
_v([38, 20, 21, 42, 37, 70], 'building', 1.0, 0.9, 0.2)
_v([14, 16, 2, 17, 19], 'fence', 1.0, 0.7, 0.2)
_v([15, 67], 'fence', 1.0, 0.85, 0.1)
_v([72], 'tyres', 1.0, 0.95, 0.0)
_v([98, 99], 'trees', 1.0, 0.9, 0.0)
_v([28, 31], 'houses', 0.8, 0.8, 0.2)             # immeubles clairs (moy. lin. 0,40)
_v([24, 25, 26, 27, 30, 33, 47, 50], 'houses', 1.0, 0.8, 0.2)
_v([18], 'seats', 1.0, 0.8, 0.2)
_v([10, 12], 'grandstand', 1.0, 0.8, 0.2)
_v([41, 44, 34, 78, 80, 39, 73, 75, 76, 63, 64, 65, 69, 58, 59, 32, 45, 51, 48, 49, 1, 3, 4, 7, 22, 11, 61, 81], 'building', 1.0, 0.85, 0.2)
_v([0, 23, 40, 43, 71, 77, 79, 82], 'props', 1.0, 0.8, 0.2)

# matériaux traversés par les arbres / feuillages : alphaMode MASK (alpha-to-coverage côté jeu)
FOLIAGE = (98, 99)
# alpha à découper (MASK) : grillages, tribunes, panneaux ; alpha à mélanger (BLEND) : surcouches et lac
CUTOUT = (2, 14, 16, 17, 10, 12, 68, 76, 98, 99)
BLEND = (13, 52, 5)
CUTOFF = {98: 0.42, 99: 0.42, 10: 0.5, 12: 0.5, 14: 0.5, 16: 0.5, 2: 0.5, 17: 0.5, 68: 0.5, 76: 0.5}

# noms canoniques : le jeu applique ses ombrages d'après ces noms (détail herbe/gravier, pluie, arbres, vieillissement)
CANON = {
    'road': 'asph', 'groove': 'groove', 'line': 'line', 'kerb': 'kerb_new', 'carpet': 'carpet', 'concrete-fl': 'concrete-fl',
    'grass': 'GRASS', 'gravel': 'sand_new', 'terrain': 'terrain', 'water': 'water', 'barrier': 'concrete-barrie-raw',
    'fence': 'fences', 'tyres': 'tyre-wall', 'trees': 'trees1_', 'houses': 'houses', 'building': 'buildings', 'grandstand': 'grandstand',
    'seats': 'seats', 'props': 'props',
}

# relèvement du noir (valeur sRGB mini des canaux) : les textures de lignes / de grille du modèle ont un fond d'un noir absolu (0) alors que
# l'asphalte voisin (M90 × 0,5) est à ≈ 0,14 linéaire. Le noir devient la couleur de l'asphalte, les lignes blanches ne bougent pas.
TEX_FLOOR = {91: 110, 94: 110, 88: 110, 87: 100}

# plafond de taille des textures (px) selon la classe (mémoire GPU de l'iPhone) ; le décor lointain est réduit, ce qui se voit de près
# (piste, herbe, vibreurs, grillages, murs, façades des garages) est conservé. Les textures quasi unies passent à 32 px (voir build_scene).
TEX_CAP = {'road': 1024, 'kerb': 1024, 'grass': 1024, 'groove': 512, 'line': 512, 'gravel': 512, 'fence': 512, 'tyres': 512,
           'barrier': 512, 'grandstand': 512, 'trees': 512, 'seats': 512, 'carpet': 256, 'terrain': 256, 'water': 128,
           'concrete-fl': 256, 'building': 256, 'houses': 256, 'props': 256}
TEX_CAP_DEFAULT = 256
# exceptions par matériau : façades / panneaux visibles depuis la voie des stands
TEX_CAP_MAT = {3: 512, 4: 512, 1: 512, 7: 512, 20: 512, 21: 512, 49: 512, 66: 512, 9: 512}
