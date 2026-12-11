/**
 * Plan de l'arrêt aux stands — fonctions pures (aucune dépendance WebGL, testables sous Node).
 *
 * Chronologie de référence (voir source/docs/RESEARCH_PITSTOP.md) : un arrêt F1 dure ~2,2 s une fois la voiture
 * immobile. Les clips d'animation (Blender) sont écrits sur cette échelle ; le jeu les met à l'échelle selon
 * l'équipe (PIT_CREW) : t_ref = progression_de_l'arrêt × T0.
 *
 * Repère « garage » : x vers l'entrée de la voie, z vers la voie, y vers le haut ; la voiture roule vers −x.
 * Repère voiture : u = vers l'avant, v = vers la gauche (pilote), origine au sol au milieu de l'empattement.
 */

export const T0 = 2.2                   // durée de référence d'un arrêt (s)
export const LIFT_MAX = 0.085           // hauteur de levage de la voiture (m)

const sm = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (t * (6 * t - 15) + 10) }
/** levage de la voiture : montée 0,10 → 0,40 s, descente 2,05 → 2,22 s (mêmes courbes que les clips Blender) */
export function liftAt(tRef: number): number { return LIFT_MAX * (sm((tRef - 0.10) / 0.30) - sm((tRef - 2.05) / 0.17)) }

export const PHASE_NAMES = ['stop', 'jack', 'guns', 'off', 'on', 'drop', 'go'] as const
export type Phase = typeof PHASE_NAMES[number]
/** instants de référence (s) : fin de « stop », « jack », « guns », « off », « on », « drop » */
export const PHASE_MARKS = [0.10, 0.40, 0.60, 1.10, 1.75, 2.20] as const
export function phaseAt(tRef: number): Phase {
  for (let i = 0; i < PHASE_MARKS.length; i++) if (tRef < PHASE_MARKS[i]) return PHASE_NAMES[i]
  return 'go'
}

/** instants de référence où les roues changent de main (utilisés pour cacher/montrer la roue de la voiture) */
export const EV = {
  oldWheelOff: 0.52,      // la roue usagée quitte le moyeu : la roue de la voiture est remplacée par l'accessoire tenu
  newWheelOn: 1.20,       // la roue neuve est sur le moyeu : l'accessoire disparaît, la roue de la voiture revient (gomme neuve)
} as const

// ------------------------------------------------------------------ géométrie
export interface V2 { x: number; z: number }
export interface CarFrame { x: number; z: number; fx: number; fz: number }          // fx,fz : avant (unitaire)
export interface Pose { x: number; z: number; yaw: number }
export const leftOf = (f: CarFrame): V2 => ({ x: f.fz, z: -f.fx })                    // gauche = haut × avant
export const yawTo = (dx: number, dz: number) => Math.atan2(dx, dz)                  // yaw three.js : face à (sin, cos)
export const toWorld = (f: CarFrame, u: number, v: number): V2 => { const L = leftOf(f); return { x: f.x + u * f.fx + v * L.x, z: f.z + u * f.fz + v * L.z } }
export const toCar = (f: CarFrame, p: V2) => { const L = leftOf(f), dx = p.x - f.x, dz = p.z - f.z; return { u: dx * f.fx + dz * f.fz, v: dx * L.x + dz * L.z } }

/** moyeux dans le repère voiture, ordre FL, FR, RL, RR */
export interface CarGeom { u: number[]; v: number[] }
export const DEFAULT_GEOM: CarGeom = { u: [1.82, 1.82, -1.82, -1.82], v: [0.796, -0.796, 0.776, -0.776] }

/** distance plan de roue → mécanicien (écrou à 0,70 m de la face extérieure d'un pneu de 0,305 m) */
export const D_CENTER = 0.8525
/** décalage longitudinal des mécaniciens « roue retirée » (+) / « roue posée » (−) par rapport au moyeu (côté gauche : + = vers l'avant) */
export const OFFSET_OFF = 0.30, OFFSET_ON = -0.30
export const JACK_F_FWD = 1.0             // point de levage avant : 1,0 m devant l'essieu avant
export const JACK_R_BACK = 0.55           // point de levage arrière : 0,55 m derrière l'essieu arrière
export const JACK_F_REACH = 2.28, JACK_R_REACH = 2.065   // distance mécanicien → bout du cric (mesurée sur les clips)

export type Kind = 'gun' | 'off' | 'on' | 'jackF' | 'jackR' | 'stab' | 'wing' | 'board'
export interface Role { id: string; kind: Kind; corner?: 0 | 1 | 2 | 3; side: 1 | -1 }
const C = ['FL', 'FR', 'RL', 'RR']
export const ROLES: Role[] = [
  ...([0, 1, 2, 3] as const).flatMap(c => (['gun', 'off', 'on'] as const).map(k => ({ id: `${C[c]}_${k}`, kind: k, corner: c, side: (c % 2 === 0 ? 1 : -1) as 1 | -1 }))),
  { id: 'jackF', kind: 'jackF', side: 1 }, { id: 'jackR', kind: 'jackR', side: 1 },
  { id: 'stabL', kind: 'stab', side: 1 }, { id: 'stabR', kind: 'stab', side: -1 },
  { id: 'wingL', kind: 'wing', side: 1 }, { id: 'wingR', kind: 'wing', side: -1 },
  { id: 'board', kind: 'board', side: 1 },
]

/** poste de travail d'un rôle dans le repère garage, pour une voiture arrêtée dans le repère f */
export function stationOf(r: Role, f: CarFrame, g: CarGeom = DEFAULT_GEOM): Pose {
  const L = leftOf(f)
  const uFa = (g.u[0] + g.u[1]) / 2, uRa = (g.u[2] + g.u[3]) / 2
  let u = 0, v = 0, dir: V2 = { x: 0, z: 0 }
  if (r.corner !== undefined) {
    const i = r.corner, s = r.side
    u = g.u[i] + (r.kind === 'off' ? OFFSET_OFF * s : r.kind === 'on' ? OFFSET_ON * s : 0)
    v = g.v[i] + s * D_CENTER
    dir = { x: -s * L.x, z: -s * L.z }                                    // face à la voiture
  } else if (r.kind === 'jackF') { u = uFa + JACK_F_FWD + JACK_F_REACH; v = 0; dir = { x: -f.fx, z: -f.fz } }
  else if (r.kind === 'jackR') { u = uRa - JACK_R_BACK - JACK_R_REACH; v = 0; dir = { x: f.fx, z: f.fz } }
  else if (r.kind === 'stab') { u = (uFa + uRa) / 2 + 0.25; v = r.side * 1.26; dir = { x: -r.side * L.x, z: -r.side * L.z } }
  else if (r.kind === 'wing') { u = uFa + 1.35 + 0.66; v = r.side * 0.55; dir = { x: -f.fx, z: -f.fz } }
  else { u = uFa + 4.6; v = 0.9; dir = { x: -f.fx, z: -f.fz } }           // panneau d'arrêt
  const p = toWorld(f, u, v)
  return { x: p.x, z: p.z, yaw: yawTo(dir.x, dir.z) }
}

/** poste d'attente avant l'arrêt : le mécanicien du cric arrière attend sur le côté et ne se place qu'après le passage de la voiture */
export function waitingOf(r: Role, f: CarFrame, g: CarGeom = DEFAULT_GEOM): Pose {
  if (r.kind !== 'jackR') return stationOf(r, f, g)
  const st = stationOf(r, f, g), L = leftOf(f)
  return { x: st.x + 2.4 * L.x, z: st.z + 2.4 * L.z, yaw: st.yaw }
}

// ------------------------------------------------------------------ chemins
export function chaikin(pts: V2[], it = 2): V2[] {
  let p = pts
  for (let k = 0; k < it; k++) {
    if (p.length < 3) return p
    const q: V2[] = [p[0]]
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1]
      q.push({ x: 0.75 * a.x + 0.25 * b.x, z: 0.75 * a.z + 0.25 * b.z }, { x: 0.25 * a.x + 0.75 * b.x, z: 0.25 * a.z + 0.75 * b.z })
    }
    q.push(p[p.length - 1]); p = q
  }
  return p
}
export interface Path { pts: V2[]; cum: number[]; len: number }
export function makePath(pts: V2[], smooth = 2): Path {
  const p = chaikin(pts, smooth); const cum = [0]
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z))
  return { pts: p, cum, len: cum[cum.length - 1] }
}
export function sampleAt(path: Path, s: number): Pose {
  const { pts, cum, len } = path
  s = Math.min(len, Math.max(0, s))
  let i = 1; while (i < pts.length - 1 && cum[i] < s) i++
  const a = pts[i - 1], b = pts[i], seg = Math.max(1e-6, cum[i] - cum[i - 1]), t = (s - cum[i - 1]) / seg
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: yawTo(b.x - a.x, b.z - a.z) }
}
/** angle le plus court de a vers b */
export const angDiff = (a: number, b: number) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d }

// ------------------------------------------------------------------ garage (repère garage, mesuré sur garage_player.glb)
export const STACK_X = 4.14
export const STACKS = { front: { z: -1.50, FL: 0.17, FR: 0.50 }, rear: { z: -2.35, RL: 0.22, RR: 0.65 } }
export const GUN_X = 9.33
export const GUN_Z = [-1.00, -1.45, -1.90, -2.35]       // pistolets 1..4 → FL, FR, RL, RR
/** où se tient un mécanicien debout face à un accessoire posé (les clips de ramassage placent l'accessoire 0,52 m devant / 0,46 m devant) */
export const PICK_WHEEL_REACH = 0.52, PICK_GUN_REACH = 0.46

/** attente dans le garage (le cric arrière et le cric avant sont garés au fond à gauche) */
export const HOME: Record<string, Pose> = {
  FL_gun: { x: 7.0, z: -0.8, yaw: Math.PI / 2 }, FR_gun: { x: 7.0, z: -1.7, yaw: Math.PI / 2 }, RL_gun: { x: 7.0, z: -2.6, yaw: Math.PI / 2 }, RR_gun: { x: 7.0, z: -3.5, yaw: Math.PI / 2 },
  FL_on: { x: 2.3, z: -0.7, yaw: Math.PI / 2 }, FR_on: { x: 2.3, z: -1.5, yaw: Math.PI / 2 }, RL_on: { x: 2.3, z: -2.3, yaw: Math.PI / 2 }, RR_on: { x: 2.3, z: -3.1, yaw: Math.PI / 2 },
  FL_off: { x: 0.8, z: -0.9, yaw: 0 }, FR_off: { x: -0.4, z: -0.9, yaw: 0 }, RL_off: { x: -1.6, z: -0.9, yaw: 0 }, RR_off: { x: -2.8, z: -0.9, yaw: 0 },
  stabL: { x: -3.6, z: -1.8, yaw: 0 }, stabR: { x: -4.6, z: -1.8, yaw: 0 }, wingL: { x: -3.6, z: -0.8, yaw: 0 }, wingR: { x: -4.6, z: -0.8, yaw: 0 },
  board: { x: -2.2, z: -1.9, yaw: 0 },
  jackF: { x: -7.2, z: -3.5, yaw: 0 }, jackR: { x: -5.9, z: -3.5, yaw: 0 },
}
