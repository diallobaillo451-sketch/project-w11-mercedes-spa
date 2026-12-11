/** Circuit actif : choisi au démarrage (?circuit=<id>, mémorisé dans le navigateur) ; changer de circuit = recharger la page.
 *  Hors navigateur (tests Node) : Spa. Configurations reprises du bundle live gh-pages, sans réestimation des valeurs. */
import type { NightLook } from '../render/night.ts'

export type CircuitId = 'spa' | 'monza' | 'barcelona' | 'sepang' | 'silverstone' | 'marina' | 'redbull' | 'bahrain' | 'hungaroring' | 'interlagos' | 'imola' | 'albertpark' | 'nurburgring' | 'shanghai' | 'yas' | 'magnycours' | 'montreal'

export interface Circuit {
  id: CircuitId
  name: string
  /** surface, barrières, voie des stands, herbe, public */
  trackDir: string
  /** tuiles 3D (tiles.json, *.gltf, tex/) */
  sceneDir: string
  /** postes de commissaires (JSON), null : aucun */
  marshals: string | null
  /** stands 3D de Spa (garages, PNJ, feux de sortie, lampes de commissaires) : Spa seulement */
  spaPits: boolean
  /** ressources spécifiques présentes sur disque (évite les requêtes 404 facultatives) */
  optionalAssets: { barriers: boolean; pitlane: boolean; grassmask: boolean; crowd: boolean; lightmap?: boolean; floods?: boolean }
  /** les tuiles ont des variantes géométriques simplifiées pour le streaming lointain */
  hasLods: boolean
  /** début et fin de la limitation à 80 km/h dans la voie des stands (s piste) */
  pit: { limitFromS: number; limitToS: number }
  /** fins des secteurs 1 et 2 (s piste) */
  gates: [number, number]
  /** zones DRS [début, fin] en s piste (une zone qui passe la ligne est coupée en deux) */
  drs: (length: number) => [number, number][]
  /** dossier du ciel (sky.json, sky_4k.webp) ; absent : ./assets/sky/ (ciel de jour commun) */
  skyDir?: string
  /** circuit de nuit (Marina Bay) : lune, ciel, lampadaires ; absent : jour */
  night?: NightLook
}

// Chemins et paramètres ci-dessous sont ceux du bundle publié sur gh-pages ; ils n'ont pas été re-mesurés ici.
export const CIRCUITS: Record<CircuitId, Circuit> = {
  spa: {
    id: 'spa', name: 'Spa-Francorchamps', trackDir: './track/', sceneDir: './assets/spa/', marshals: './assets/spa_pits/marshals.json', spaPits: true,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: true,
    pit: { limitFromS: 6790, limitToS: 200 }, gates: [2050, 5000],
    drs: length => { const k = length / 7001.7; return [[1380 * k, 2230 * k], [6790 * k, length], [0, 190 * k]] },
  },
  monza: {
    id: 'monza', name: 'Monza', trackDir: './track_monza/', sceneDir: './assets/monza/', marshals: './track_monza/marshals.json', spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: true,
    pit: { limitFromS: 5405, limitToS: 70 }, gates: [1600, 3950],
    drs: length => [[2738, 3560], [5589, length], [0, 480]],
  },
  barcelona: {
    id: 'barcelona', name: 'Barcelone-Catalogne', trackDir: './track_barcelona/', sceneDir: './assets/barcelona/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: true,
    pit: { limitFromS: 4245, limitToS: 329 }, gates: [1610, 3384],
    drs: length => { const k = length / 4642.814; return [[4412 * k, length], [0, 555 * k], [2966 * k, 3266 * k]] },
  },
  sepang: {
    id: 'sepang', name: 'Sepang', trackDir: './track_sepang/', sceneDir: './assets/sepang/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 5322, limitToS: 395 }, gates: [1790, 3690],
    drs: length => [[4290, 5040], [5250, length], [0, 520]],
  },
  silverstone: {
    id: 'silverstone', name: 'Silverstone', trackDir: './track_silverstone/', sceneDir: './assets/silverstone/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: false, crowd: true }, hasLods: false,   // barriers.bin : murs réels extraits de la scène (tools/extract_barriers.mjs)
    pit: { limitFromS: 5678, limitToS: 320 }, gates: [1750, 4500],
    drs: length => { const k = length / 5905.6; return [[5700 * k, length], [0, 200 * k], [1150 * k, 1700 * k]] },
  },
  marina: {
    id: 'marina', name: 'Marina Bay (nuit)', trackDir: './track_marina/', sceneDir: './assets/marina/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 4880, limitToS: 180 }, gates: [1600, 3350],
    drs: length => { const k = length / 5022.6; return [[4880 * k, length], [0, 255 * k], [2985 * k, 3400 * k], [945 * k, 1290 * k]] },
    skyDir: './assets/marina/sky/',
    night: { moon: 2.0, moonColor: 0xdfe8ff, exp: 0.8, env: 0.65, hemi: 0.25, skyI: 0.4, fog: 0.0008, moonDisk: 0.35, glow: 1.3, glowSize: 1.6, lampI: 350, lampRange: 70,
      // projecteurs LED du vrai circuit (≈ 1 500 sur ~230 mâts, ≈ 3 000 lux sur la piste) : lumière blanche, plus forte que les lampadaires de la ville
      floodI: 3, floodGlow: 1.6, lampColor: 0xffe6c4, floodColor: 0xf4f7ff, sat: 1.25, con: 1.12 },
  },
  redbull: {
    id: 'redbull', name: 'Red Bull Ring', trackDir: './track_redbull/', sceneDir: './assets/redbull/', marshals: null, spaPits: false,
    // scène refaite (tools/rbr-rebuild/assemble.sh) : 13 tuiles groupées par matériau + LOD lointains
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: true,
    pit: { limitFromS: 0, limitToS: 0 }, gates: [1352, 2705],
    drs: length => { const k = length / 4057.8; return [[3600 * k, length], [0, 230 * k], [500 * k, 1060 * k], [1420 * k, 1830 * k]] },
  },
  bahrain: {
    id: 'bahrain', name: 'Bahrain International Circuit', trackDir: './track_bahrain/', sceneDir: './assets/bahrain/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 0, limitToS: 0 }, gates: [1794, 3588],
    drs: length => { const k = length / 5382.0; return [[5030 * k, length], [0, 690 * k], [1150 * k, 1490 * k], [4440 * k, 4880 * k]] },
  },
  hungaroring: {
    id: 'hungaroring', name: 'Hungaroring', trackDir: './track_hungaroring/', sceneDir: './assets/hungaroring/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 0, limitToS: 0 }, gates: [1454, 2909],
    drs: length => { const k = length / 4363.2; return [[4040 * k, length], [0, 380 * k], [1230 * k, 1560 * k]] },
  },
  // Interlagos : reconstruit depuis le GLB fourni ; valeurs alignées sur track_interlagos/meta.json.
  // Longueur mesurée 4 322,4 m (longueur officielle FIA/F1 : 4 309 m), sens antihoraire.
  // Secteurs et zones DRS ci-dessous estimés à partir de la géométrie, pas des positions officielles publiées.
  interlagos: {
    id: 'interlagos', name: 'Interlagos', trackDir: './track_interlagos/', sceneDir: './assets/interlagos/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 4268, limitToS: 281 }, gates: [1431, 3300],
    drs: length => [[761, 1235], [3744, length], [0, 167]],
  },
  imola: {
    id: 'imola', name: 'Imola', trackDir: './track_imola_2024/', sceneDir: './assets/imola_2024/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 0, limitToS: 0 }, gates: [1628, 3257],
    drs: length => { const k = length / 4885.2; return [[4270 * k, length], [0, 620 * k], [870 * k, 1350 * k]] },
  },
  albertpark: {
    id: 'albertpark', name: 'Albert Park (Melbourne)', trackDir: './track_albert_park_2018/', sceneDir: './assets/albert_park_2018/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 0, limitToS: 0 }, gates: [1766, 3531],
    drs: length => { const k = length / 5297.4; return [[5043 * k, length], [0, 430 * k], [820 * k, 1170 * k], [3030 * k, 3470 * k]] },
  },
  nurburgring: {
    id: 'nurburgring', name: 'Nürburgring GP', trackDir: './track_nurburgring/', sceneDir: './assets/nurburgring/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 0, limitToS: 0 }, gates: [1716, 3432],
    // zones DRS (m, de la piste de 5 148,6 m) : ligne droite des stands après la dernière chicane, et ligne droite du haut avant le dernier virage
    drs: length => { const k = length / 5148.6; return [[30 * k, 510 * k], [3970 * k, 4690 * k]] },
  },
  shanghai: {
    id: 'shanghai', name: 'Shanghai International Circuit', trackDir: './track_shanghai/', sceneDir: './assets/shanghai/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,   // barriers.bin : murs réels extraits de la scène (tools/extract_barriers.mjs)
    pit: { limitFromS: 0, limitToS: 0 }, gates: [1817, 3635],
    // zones DRS (m, de la piste de 5 452,3 m) : ligne droite des stands (elle franchit la ligne) et ligne droite arrière (virage 13 → épingle)
    drs: length => { const k = length / 5452.3; return [[5050 * k, length], [0, 480 * k], [3400 * k, 4570 * k]] },
  },
  // Yas Marina 2021 : la grille livrée mesure 5 281 stations de 1 m ; DRS, secteurs et limites stands sont estimés depuis cette géométrie.
  yas: {
    id: 'yas', name: 'Yas Marina (nuit)', trackDir: './track_yas/', sceneDir: './assets/yas/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true, lightmap: true, floods: true }, hasLods: false,
    // 80 km/h jusqu'à la sortie du tunnel des stands (ligne de sortie après le virage 2, phase 14)
    pit: { limitFromS: 4906, limitToS: 505 }, gates: [1240, 3590],
    drs: length => { const k = length / 5281; return [[1330 * k, 2400 * k], [2790 * k, 3380 * k]] },
    skyDir: './assets/yas/sky/',
    night: { moon: 1.0, moonColor: 0xb8c8ff, exp: 1.0, env: 0.9, hemi: 0.35, skyI: 0.05, fog: 0.0003, moonDisk: 0, glow: 1.3, glowSize: 2.4, lampI: 2800, lampRange: 90, lampColor: 0xe8f0ff, floodColor: 0xe4edff, floodI: 2.2, floodGlow: 1.4, sat: 1.12, con: 1.08 },
  },
  // Magny-Cours et Montréal : import du paquet utilisateur (circuitlib, 10 déc.)
  magnycours: {
    id: 'magnycours', name: 'Circuit de Nevers Magny-Cours', trackDir: './track_magnycours/', sceneDir: './assets/magnycours/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 4232, limitToS: 43 }, gates: [1494, 2987],
    // zones DRS (m, de la piste de 4 480,8 m) : ligne droite des stands (elle franchit la ligne), ligne droite du haut et grande diagonale avant l'épingle du bas
    drs: length => { const k = length / 4480.8; return [[4290 * k, length], [0, 130 * k], [1240 * k, 1590 * k], [3880 * k, 4100 * k]] },
  },
  montreal: {
    id: 'montreal', name: 'Circuit Gilles-Villeneuve', trackDir: './track_montreal/', sceneDir: './assets/montreal/', marshals: null, spaPits: false,
    optionalAssets: { barriers: true, pitlane: true, grassmask: true, crowd: true }, hasLods: false,
    pit: { limitFromS: 3982, limitToS: 127 }, gates: [1454, 2907],
    // zones DRS (m, de la piste de 4 361,1 m) : ligne droite des stands (elle franchit la ligne) et ligne droite arrière (épingle → dernière chicane)
    drs: length => { const k = length / 4361.1; return [[4000 * k, length], [0, 230 * k], [2870 * k, 3880 * k]] },
  },
}

/** code GP 2020 utilisé par la simulation IA ; valeurs inconnues conservées avec le fallback existant de Spa. */
export const CIRCUIT_GP_CODE: Record<CircuitId, string> = {
  spa: 'bel', monza: 'ita', barcelona: 'esp', sepang: 'mys', silverstone: 'gbr', marina: 'sgp',
  redbull: 'aut', bahrain: 'bhr', hungaroring: 'hun', interlagos: 'bra', imola: 'emi', albertpark: 'mel', nurburgring: 'eif', shanghai: 'chn', yas: 'abu', magnycours: 'mgc', montreal: 'can',
}

const GP_TO_CIRCUIT: Partial<Record<string, CircuitId>> = Object.fromEntries(
  Object.entries(CIRCUIT_GP_CODE).map(([id, gp]) => [gp, id as CircuitId]),
)
// Deux manches du calendrier 2020 réutilisent un circuit déjà présent.
GP_TO_CIRCUIT.sty = 'redbull'
GP_TO_CIRCUIT['70a'] = 'silverstone'

const KEY = 'w11.circuit'
const ENV = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}
/** circuits proposés par le bouton seulement si le build a leurs données ; ?circuit=<id> reste accepté. */
const ENABLED: Record<CircuitId, boolean> = {
  spa: true, monza: true, barcelona: true,
  sepang: ENV.VITE_SEPANG === '1', silverstone: ENV.VITE_SILVERSTONE === '1', marina: ENV.VITE_MARINA === '1',
  redbull: ENV.VITE_REDBULL === '1', bahrain: ENV.VITE_BAHRAIN === '1', hungaroring: ENV.VITE_HUNGARORING === '1',
  interlagos: ENV.VITE_INTERLAGOS === '1', imola: ENV.VITE_IMOLA === '1', albertpark: ENV.VITE_ALBERT_PARK === '1',
  nurburgring: ENV.VITE_NURBURGRING === '1', shanghai: ENV.VITE_SHANGHAI === '1', yas: ENV.VITE_YAS === '1', magnycours: ENV.VITE_MAGNYCOURS === '1', montreal: ENV.VITE_MONTREAL === '1',
}
/** Piste physique correspondant au code d’une manche du calendrier 2020. */
export function trackForGrandPrix(gp: string): CircuitId | null { return GP_TO_CIRCUIT[gp] ?? null }
/** Vrai seulement si la piste et ses ressources sont incluses dans ce build. */
export function isCircuitEnabled(id: CircuitId): boolean { return ENABLED[id] }
/** Mémorise le circuit utilisé par la carrière sans modifier le sélecteur ni forcer une navigation. */
export function rememberCircuit(id: CircuitId) { try { localStorage.setItem(KEY, id) } catch { /* stockage indisponible */ } }
/** Utilisé par le menu de sélection (distinct de la carrière, qui peut simuler une manche). */
export function isGrandPrixSelectable(gp: string): boolean {
  const id = trackForGrandPrix(gp)
  return !!id && isCircuitEnabled(id)
}
function isCircuitId(id: string | null): id is CircuitId { return id !== null && Object.prototype.hasOwnProperty.call(CIRCUITS, id) }
function pick(): CircuitId {
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('circuit') : null
    if (isCircuitId(q)) { localStorage.setItem(KEY, q); return q }
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    if (isCircuitId(stored) && ENABLED[stored]) return stored
  } catch { /* stockage indisponible : Spa */ }
  return 'spa'
}
export const CIRCUIT: Circuit = CIRCUITS[pick()]
/** bascule dans l'ordre du bundle live, parmi les circuits assemblés, puis recharge la page. */
export function switchCircuit() {
  const ids = (Object.keys(CIRCUITS) as CircuitId[]).filter(id => ENABLED[id])
  const index = ids.indexOf(CIRCUIT.id)
  const next = ids[(index + 1 + ids.length) % ids.length] ?? 'spa'
  try { localStorage.setItem(KEY, next) } catch { /* ignoré */ }
  const u = new URL(location.href); u.searchParams.set('circuit', next); location.href = u.toString()
}
