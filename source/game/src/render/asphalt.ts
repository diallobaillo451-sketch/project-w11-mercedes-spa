/** W11 Asphalt System 2.0 — revêtement de piste « type simulateur ».
 *
 *  Le circuit livre des textures d'asphalte en couleur seule (bande de 1024×4096 pour tout le tracé, vibreurs 64×256,
 *  lignes 32×256) : aucune normale ni rugosité → piste « plate ». Ce module ajoute, SANS toucher aux fichiers du circuit
 *  ni à la physique :
 *   1. un grain PBR (granulats, liant, pores) projeté en coordonnées monde, 2 échelles tournées l'une par rapport à
 *      l'autre (pas de répétition visible), fondu avec la distance (tools/make_asphalt.py → public/assets/asphalt/) ;
 *   2. l'ÉTAT RÉEL DE LA PISTE issu de la simulation (physics/env.ts) : gomme déposée par les pneus, gravillons
 *      (« marbles »), terre ramenée de l'herbe, film d'eau et flaques. La grille (s, d) de la physique est envoyée au GPU
 *      comme une petite texture (26 × ~900 texels, 90 Ko) ; chaque sommet de route reçoit ses coordonnées (s, d) une
 *      fois à la création de la tuile (attribut aSD) → la trajectoire gommée, la trajectoire sèche sous la pluie, les
 *      flaques et les gravillons apparaissent EXACTEMENT là où la physique les calcule ;
 *   3. des réparations (rapiéçages avec joint scellé), des fissures et une patine de grande échelle, procédurales ;
 *   4. des rides de gouttes de pluie sur l'eau.
 *  Qualité adaptative : « lite » (grain + gomme + eau) / « full » (+ fissures, réparations, rides). Coût : 2 lectures du
 *  grain + 1 de l'état de piste par pixel de route ; mémoire GPU ≈ 1,3 Mo (KTX2) + 0,1 Mo.
 *  Matériaux traités (noms d'origine conservés, la physique en dépend) : voir KIND. */
import * as THREE from 'three'
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { newSample, type TrackSurface } from '../track/surface.ts'
import { TRACK_GRID, type TrackEnv } from '../physics/env.ts'
import { roadFinish, waterRoughness } from './roadFinish.ts'
import { wetU } from './weatherfx.ts'
import { groundRole, GROUND_KEEP } from './groundRoles.ts'
import { binder67, mineralBed, surveyedRoad, type Pavement } from './pavement.ts'

export type AsphaltKind = 'track' | 'pit' | 'kerb' | 'paint'
const KIND: [RegExp, AsphaltKind][] = [
  [/^(asph_new|asph-grv|asph_patch_joint|groove\d?|groove_custom|road-ext-tile)(\.\d+)?$/, 'track'],
  [/^(asph[-_]pitlane[-_]old(-red)?|Parking)(\.\d+)?$/, 'pit'],
  [/^(kerb_new|curb_b|curb_b_yellow|curbs_new|curbs|kerbmat|curb)(\.\d+)?$/i, 'kerb'],
  [/^(line|doted_line)(\.\d+)?$/, 'paint'],
]
const NURBURGRING_TRACK = new Set(['asph', 'asph_mid', 'asph_old', 'asph_ext_new'])
export function asphaltKind(name: string, circuitId?: string): AsphaltKind | null {
  // The full 210 m starting grid is a single opaque road atlas.
  if (circuitId === 'interlagos' && name === 'line.003') return 'track'
  if (circuitId === 'redbull' && /^Acuredbullring1051Mtl\.003_(29|37)$/.test(name)) return 'track'
  if (circuitId === 'sepang') {
    if (/^Sepang691Mtl_(20|85|86)$/.test(name)) return null
    if (name === 'Sepang691Mtl_22') return 'track'
    if (/^Sepang691Mtl_(88|90)$/.test(name)) return 'kerb'
  }
  if (circuitId === 'nurburgring') {
    if (/^(lines(_yellow)?|redline)(\.\d+)?$/.test(name)) return 'paint'
    if (/^(grille|walls_new|paddock_roof|tiles|pavement_brick_2)(\.\d+)?$/.test(name)) return null
    if (/^curb_misc_new(\.\d+)?$/.test(name)) return 'kerb'
  }
  for (const [re, k] of KIND) if (re.test(name)) return k
  if (circuitId === 'nurburgring' && NURBURGRING_TRACK.has(name.replace(/\.\d+$/, ''))) return 'track'
  // phase 10 · rôle lu dans la physique (groundRoles.ts) pour les circuits aux noms de matériaux génériques ;
  // circuits de référence (Spa, Barcelone, Silverstone) inchangés
  if (circuitId && !GROUND_KEEP.has(circuitId)) {
    const r = groundRole(circuitId, name)
    if (r === 'track') return 'track'
    if (r === 'kerb') return 'kerb'
    if (r === 'paint') return 'paint'
    if (r === 'runoff') return 'pit'
  }
  // Fallback for tiles streamed before the ground vote is conclusive.
  if (circuitId && surveyedRoad(circuitId,name)) return 'track'
  if (/^(asph|asph_old|asphalt|asphalt_dark|Asphalt(02|03)?Mat)(\.\d+)?$/i.test(name)) return 'track'
  return null
}
/** familles qui reçoivent l'état de piste (coordonnées s, d par sommet) : tout ce qui est dans le couloir de la piste */
const USES_SD = (k: AsphaltKind) => k === 'track' || k === 'kerb' || k === 'paint'
/** force du grain (normale, albédo) par famille */
const KS: Record<AsphaltKind, [number, number]> = { track: [0.72, 0.91], pit: [0.85, 0.85], kerb: [0.55, 0.5], paint: [0.45, 0.4] }
/** grain de la piste du Nürburgring : même texture PBR, relief/contraste plus doux pour éviter un aspect gravillonné */
const NURBURGRING_TRACK_GRAIN: [number, number] = [0.64, 0.81]   // phase 10 : grain plus net (piste « terne » auparavant)

/** uniformes communs à tous les matériaux d'asphalte (modifiés en direct : pluie, temps, qualité) */
export const asphaltU = {
  uAMic: { value: null as THREE.Texture | null },
  uATrk: { value: null as THREE.Texture | null },
  /** traces de freinage : intensité par tranche de s (NS × 1, R) */
  uABrk: { value: null as THREE.Texture | null },
  /** d0 (m), 1/largeur de la table (m⁻¹), 1/longueur de la table (m⁻¹), — */
  uATP: { value: new THREE.Vector4(TRACK_GRID.D0, 1 / (TRACK_GRID.NB * TRACK_GRID.DD), 1 / 7000, 0) },
  /** fondu du grain : début (m), fin (m), force normale, force albédo */
  uAF: { value: new THREE.Vector4(22, 75, 1, 1) },
  /** pluie 0..1, temps (s), « full » (1) ou « lite » (0), — */
  uAR: { value: new THREE.Vector4(0, 0, 1, 0) },
  /** plan PBR 16 · reflet plan de la chaussée mouillée (Ultra) : texture, matrice de projection, poids */
  uRoadPlane: { value: new THREE.Vector4(0,1,0,0) }, uPlR: { value: null as THREE.Texture | null }, uPlM: { value: new THREE.Matrix4() }, uPlW: { value: 0 },
}
let dummy: THREE.DataTexture | null = null
const dummyTex = () => dummy ??= (() => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t })()
asphaltU.uATrk.value = dummyTex()
asphaltU.uABrk.value = dummyTex()
asphaltU.uPlR.value = dummyTex()

export interface AsphaltSet { mic: THREE.Texture; format: 'ktx2' | 'webp' }
export async function loadAsphalt(base: string, ktx: KTX2Loader | null, an: number, quality: string): Promise<AsphaltSet> {
  const webp = () => new THREE.TextureLoader().loadAsync(base + 'asph_micro.webp')
  let t: THREE.Texture, format: AsphaltSet['format'] = 'webp'
  if (ktx) { try { t = await ktx.loadAsync(base + 'asph_micro.ktx2'); format = 'ktx2' } catch { t = await webp() } } else t = await webp()
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = an; t.colorSpace = THREE.NoColorSpace
  t.flipY = false // KTX2 et WebP orientés pareil : la normale (G = +v) du générateur vaut pour les deux
  if (!(t as THREE.CompressedTexture).isCompressedTexture) { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter }
  t.needsUpdate = true
  asphaltU.uAMic.value = t
  const F: Record<string, [number, number, number, number]> = { medium: [22, 75, 1, 1], high: [22, 75, 1, 1], ultra: [30, 110, 1.05, 1] }
  asphaltU.uAF.value.set(...(F[quality] ?? F.high))
  asphaltU.uAR.value.z = 1
  return { mic: t, format }
}
/** niveau « full » (fissures, réparations, rides) ou « lite » : suit l'échelle d'effets adaptative du moteur */
export function setAsphaltFull(on: boolean) { asphaltU.uAR.value.z = on ? 1 : 0 }

/** Phase 9 · traces de freinage : zones de freinage déduites de la courbure du tracé (vitesse de virage √(μg/k), freinage
 *  à ~35 m/s² en remontant). Intensité plus forte au début du freinage (roues qui bloquent à haute vitesse), nulle hors zone. */
export function brakeZones(NS: number, SS: number, centre: (s: number) => { x: number; z: number }): THREE.DataTexture {
  const L = NS * SS, h = new Float32Array(NS), vmax = new Float32Array(NS), vb = new Float32Array(NS)
  for (let i = 0; i < NS; i++) { const a = centre(i * SS), b = centre(((i + 1) % NS) * SS); h[i] = Math.atan2(b.x - a.x, b.z - a.z) }
  for (let i = 0; i < NS; i++) {
    // courbure lissée sur ±12 m
    const w = Math.max(1, Math.round(12 / SS)); let dh = h[(i + w) % NS] - h[(i - w + NS) % NS]; dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI
    const k = Math.abs(dh) / (2 * w * SS) + 1e-5
    vmax[i] = Math.min(92, Math.sqrt(2.6 * 9.81 / k))
  }
  for (let i = 0; i < NS; i++) vb[i] = vmax[i]
  for (let pass = 0; pass < 2; pass++) for (let i = NS - 1; i >= 0; i--) { const n = vb[(i + 1) % NS]; vb[i] = Math.min(vb[i], Math.sqrt(n * n + 2 * 35 * SS)) }
  const data = new Uint8Array(NS * 4)
  for (let i = 0; i < NS; i++) {
    const brk = vb[i] < 91.5 && vb[(i + 1) % NS] < vb[i] - 0.05
    const hard = Math.max(0, Math.min(1, (vb[i] - 30) / 50))
    data[i * 4] = brk ? Math.round(255 * (0.35 + 0.65 * hard)) : 0
    // Lap-periodic lateral wander in the unused byte. Stays fixed to the
    // road, continuous across sector boundaries and independent of the camera.
    const phase=2*Math.PI*i/NS
    const wander=.62*Math.sin(phase*Math.round(L/141)+.6)+.38*Math.sin(phase*Math.round(L/53))
    data[i*4+3]=Math.round(127.5*(1+wander))
  }
  const t = new THREE.DataTexture(data, 1, NS, THREE.RGBAFormat, THREE.UnsignedByteType)
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter
  t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.needsUpdate = true
  return t
}

/** Reuse the two spare channels of the brake texture. A lateral centroid
 * follows the deposited rubber even when the racing line moves. */
export function packGroove(data: Uint8Array, rubber: ArrayLike<number>) {
  const { NB, D0, DD } = TRACK_GRID
  for (let i = 0; i < data.length / 4; i++) {
    let mass = 0, moment = 0, peak = 0
    for (let j = 0; j < NB; j++) {
      const r = rubber[i * NB + j], weight = r * r
      peak = Math.max(peak, r)
      mass += weight
      moment += weight * (D0 + DD * (j + 0.5))
    }
    const offset = mass > 0 ? moment / mass : 0
    data[i * 4 + 1] = Math.round(127.5 + offset * 12.75)
    data[i * 4 + 2] = Math.round(255 * Math.min(1, peak))
  }
}

/** État de la piste côté GPU : une texture 26 (latéral) × NS (longitudinal) RGBA8 = gomme, gravillons, eau (÷ 4 mm), terre.
 *  Même disposition que les tableaux de la physique (i·NB + j) → copie directe, sans rééchantillonnage. */
export class TrackState {
  tex: THREE.DataTexture; private data: Uint8Array; private acc = 99
  readonly NS: number
  brakeTex: THREE.DataTexture | null = null
  constructor(env: TrackEnv, centre?: (s: number) => { x: number; z: number }) {
    if (centre) this.brakeTex = brakeZones(env.NS, TRACK_GRID.SS, centre)
    if (this.brakeTex) asphaltU.uABrk.value = this.brakeTex
    this.NS = env.NS
    this.data = new Uint8Array(TRACK_GRID.NB * this.NS * 4)
    const t = this.tex = new THREE.DataTexture(this.data, TRACK_GRID.NB, this.NS, THREE.RGBAFormat, THREE.UnsignedByteType)
    t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter
    t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace; t.flipY = false
    asphaltU.uATP.value.set(TRACK_GRID.D0, 1 / (TRACK_GRID.NB * TRACK_GRID.DD), 1 / (this.NS * TRACK_GRID.SS), 1)
    asphaltU.uATrk.value = t
    this.sync(env)
  }
  /** 4 Hz suffisent : la gomme, l'eau et les gravillons évoluent sur des dizaines de secondes */
  update(env: TrackEnv, dt: number) { this.acc += dt; if (this.acc < 0.25) return; this.acc = 0; this.sync(env) }
  dispose() {
    if (asphaltU.uATrk.value === this.tex) {
      asphaltU.uATrk.value = dummyTex()
      asphaltU.uATP.value.w = 0
    }
    if (asphaltU.uABrk.value === this.brakeTex) asphaltU.uABrk.value = null
    this.tex.dispose(); this.brakeTex?.dispose()
  }
  sync(env: TrackEnv) {
    const d = this.data, n = this.NS * TRACK_GRID.NB, R = env.rubber, M = env.marbles, W = env.water, D = env.dirt
    for (let k = 0, o = 0; k < n; k++, o += 4) {
      d[o] = Math.min(255, R[k] * 255); d[o + 1] = Math.min(255, M[k] * 255)
      d[o + 2] = Math.min(255, Math.max(0, W[k]) * 63.75); d[o + 3] = Math.min(255, D[k] * 255)
    }
    if (this.brakeTex) {
      packGroove(this.brakeTex.image.data as Uint8Array, R)
      this.brakeTex.needsUpdate = true
    }
    this.tex.needsUpdate = true
  }
}

/** Coordonnées de piste (s, d, 1) de chaque sommet des routes d'une tuile (attribut aSD). s est déroulé autour du premier
 *  sommet (pas de saut au passage de la ligne de départ : la texture d'état se répète en s). Retourne le nombre de sommets. */
export function annotateSD(root: THREE.Object3D, surf: TrackSurface, circuitId?: string): number {
  const tmp = newSample(), v = new THREE.Vector3(), L = surf.length; let nv = 0
  root.updateMatrixWorld(true)
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.Material[]
    if (!mats.some(mt => { const k = asphaltKind(mt.name, circuitId); return !!k && USES_SD(k) })) return
    const g = m.geometry as THREE.BufferGeometry, pos = g.getAttribute('position')
    if (!pos || g.getAttribute('aSD')) return
    const a = new Float32Array(pos.count * 3); let hint = -1, s0 = 0
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)
      const sm = surf.sample(v.x, v.z, hint, tmp); hint = sm.i
      let s = sm.s
      if (i === 0) s0 = s; else { let ds = s - s0; ds -= Math.round(ds / L) * L; s = s0 + ds }
      a[i * 3] = s; a[i * 3 + 1] = sm.d; a[i * 3 + 2] = Number.isFinite(sm.s + sm.d + sm.h) && Math.abs(sm.h-v.y) < 1.25 ? 1 : 0
    }
    g.setAttribute('aSD', new THREE.BufferAttribute(a, 3)); nv += pos.count
  })
  return nv
}

const FRAG_COMMON = (trk: boolean) => /* glsl */`
varying vec3 vAW; varying float vAUp;
${trk ? 'varying vec3 vASD;' : ''}
uniform sampler2D uAMic; uniform sampler2D uATrk; uniform sampler2D uABrk; uniform vec4 uATP; uniform vec4 uAF; uniform vec4 uAR; uniform float uWet; uniform sampler2D uPlR; uniform mat4 uPlM; uniform float uPlW; uniform vec4 uRoadPlane;
${waterRoughness}
float aH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float aN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(aH(i), aH(i + vec2(1.0, 0.0)), f.x), mix(aH(i + vec2(0.0, 1.0)), aH(i + vec2(1.0, 1.0)), f.x), f.y); }
// onde annulaire d'une goutte : pente radiale (cellules de 1 m, une goutte par cellule et par cycle)
vec2 aRip(vec2 p, float t) {
  vec2 id = floor(p), f = fract(p) - 0.5;
  float h = aH(id), ph = fract(t * (0.55 + 0.5 * h) + h * 7.0);
  vec2 d = f - (vec2(aH(id + 1.3), aH(id + 5.7)) - 0.5) * 0.5; float r = length(d), R = ph * 0.45;
  float rq = (r - R) * 24.0, w = exp(-rq * rq) * (1.0 - ph) * (1.0 - ph);
  return d / max(r, 1e-3) * sin((r - R) * 80.0) * w;
}
float aBinder52, aSeal52, aPolish, aWear, aJoint, aRib, aFade, aWetM, aPud, aWmm, aRub, aMb, aDirt, aDist; vec4 aMic;`

function patchMaterial(mt: THREE.MeshStandardMaterial, kind: AsphaltKind, circuitId?: string, maps?: Pavement) {
  const base = maps && kind === 'track' ? mt.userData.pavement67 : 0
  const [frequency, dryRoughness] = roadFinish(circuitId)
  const trk = USES_SD(kind), [baseKN, baseKA] = KS[kind]
  const [KN, KA] = circuitId === 'nurburgring' && kind === 'track'
    ? [baseKN * NURBURGRING_TRACK_GRAIN[0], baseKA * NURBURGRING_TRACK_GRAIN[1]]
    : [baseKN, baseKA]
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.uniforms.uAMic = base && maps ? {value:maps.road} : asphaltU.uAMic
    sh.uniforms.uCloudFilm = wetU.uCloudFilm
    sh.uniforms.uATrk = asphaltU.uATrk; sh.uniforms.uABrk = asphaltU.uABrk; sh.uniforms.uATP = asphaltU.uATP
    sh.uniforms.uAF = asphaltU.uAF; sh.uniforms.uAR = asphaltU.uAR; sh.uniforms.uWet = wetU.uWet; sh.uniforms.uPlR = asphaltU.uPlR; sh.uniforms.uPlM = asphaltU.uPlM; sh.uniforms.uPlW = asphaltU.uPlW; sh.uniforms.uRoadPlane = asphaltU.uRoadPlane
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vAW; varying float vAUp;
      ${trk ? 'attribute vec3 aSD; varying vec3 vASD;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vAW = (modelMatrix * vec4(transformed, 1.0)).xyz; vAUp = normalize(mat3(modelMatrix) * objectNormal).y; ${trk ? 'vASD = aSD;' : ''} }`)
    const track = trk ? /* glsl */`
      vec3 sd = vASD;
      inC = (1.0 - smoothstep(8.6, 10.2, abs(sd.y))) * up * sd.z * uATP.w;
      vec4 T = texture2D(uATrk, vec2((sd.y - uATP.x) * uATP.y, sd.x * uATP.z));
      aRub = T.r * inC; mar = T.g * inC; aDirt = T.a * inC;
      aWmm = mix(wmmG, T.b * 4.0, inC);` : ''
    const albedoTrack = trk ? /* glsl */`
      // gomme : bandes longitudinales (bruit étiré dans le sens de la piste), plus sombres et plus lisses
      float rn = 0.55 + 0.9 * aN(vec2(sd.x * 0.30, sd.y * 4.5));
      aRub = clamp(aRub * rn, 0.0, 1.0);
      col *= 1.0 - ${kind==='track'?'.09':'.27'} * aRub;
      ${kind === 'track' ? `
      // Longitudinal texture follows the road even as the world projection turns.
      float roller = aN(vec2(sd.x * .034, sd.y * .76));
      float fines = secondary.a - .5;
      float resolveLines = 1.0 - smoothstep(.018, .10, fwidth(sd.y));
      col *= 1.0 + ((roller - .5) * .17 + fines * .32 * resolveLines) * inC;
      ` : ''}
      // gravillons de gomme (« marbles ») : petites boulettes sombres hors trajectoire
      // Irregular, sub-centimetre fragments. Fade below pixel size rather than aliasing a square grid.
      vec2 cell = p * 38.0;
      float seed = aH(floor(cell));
      vec2 local = fract(cell) - vec2(.32 + .36 * fract(seed * 13.3), .32 + .36 * fract(seed * 41.7));
      float sizePx = max(length(dFdx(cell)), length(dFdy(cell)));
      float fleck = 1.0 - smoothstep(.08, .23 + min(.19, sizePx * .42), length(local * vec2(.89, 1.35)));
      aMb = mar * smoothstep(.60, .82, seed) * fleck * (1.0 - smoothstep(.18, .92, sizePx));
      col *= 1.0 - 0.5 * aMb;
      // traces de freinage (phase 9) : stries fines et longues sur la trajectoire, dans les zones de freinage
      ${kind === 'track' ? `
      braking = texture2D(uABrk, vec2(0.5, sd.x * uATP.z));
      float offset = sd.y - (braking.g - 0.5) * 20.0;
      vec3 film81=roadPass81(uAMic,sd.xy,offset,braking,inC,aWetM);
      float deposit77=film81.x;
      aPud=filledBed90(aPud,aWmm,.64*(big-.5)+fines,film81.z);
      aPud=brokenFilm(aPud,aWmm,offset,deposit77,aMic.a-.5);
      filmSlope90=shallowSlope90(secondary.rg-.5,aWetM,aPud,aWmm);
      col = rubber77(col,deposit77,aMic.a-.5,aDist,aWetM,film81.z,film81.y);
      aPolish=clamp(.41*max(0.,deposit77)+film81.y*(.98-.48*film81.z),0.,1.);
      ${base ? `
      vec2 span90=fwidth(p);
      bed90=mineralBed90(aMic.a-.5,aMic.b-.5,film81.z,max(span90.x,span90.y),
        aPolish,up*(1.-aWetM)*(1.-max(aDirt,aMb)));
      col=mineralDiffuse90(col,bed90);` : ''}
      ` : ''}
      // terre / herbe ramenées en piste
      col = mix(col, vec3(0.21, 0.16, 0.10), aDirt * (0.35 + 0.5 * aN(p * 1.7)));` : ''
    const repairs = kind === 'track' ? /* glsl */`
      if (uAR.z > 0.5) {
        // réparations : rectangles de 17 m × 3 m (une cellule sur ~18), joint scellé sombre sur le pourtour
        vec2 q = vec2(sd.x / 17.0, sd.y / 3.1 + 0.37), qi = floor(q), qf = fract(q);
        vec2 footprint52 = fwidth(sd.xy);
        float filter52 = max(footprint52.x, footprint52.y);
        if (aH(qi + 3.3) > 0.945 && inC > 0.0) {
          vec2 lo = vec2(aH(qi + 1.7), aH(qi + 5.3)) * 0.40, hi = lo + vec2(0.22 + 0.30 * aH(qi + 2.9), 0.30 + 0.40 * aH(qi + 8.1));
          vec2 e = min(qf - lo, hi - qf) * vec2(17.0, 3.1); float ed = min(e.x, e.y);
          aBinder52 = smoothstep(-filter52, .04+filter52, ed) * inC;
          aSeal52 = (1.-smoothstep(.004,.035+filter52,abs(ed-.018))) * (1.-smoothstep(.015,.16,filter52)) * inC;
          col *= (1.-.19*aBinder52)*(1.-.42*aSeal52);
        }
        // fissures : courbes de niveau d'un bruit gauchi, là où l'asphalte vieillit (hors trajectoire gommée), de près seulement
        vec2 pw = p * 1.35 + 0.30 * vec2(aN(p * 4.7), aN(p * 4.7 + 9.1));
        float ridge = 1.0 - abs(2.0 * aN(pw) - 1.0);
        float crackPx = max(.001,fwidth(ridge));
        float age = smoothstep(0.55, 0.85, aN(p * 0.05 + 17.0)) * (1.0 - aRub) * (1.0 - smoothstep(6.0, 22.0, aDist));
        col *= 1.0 - 0.28 * smoothstep(.975-crackPx,1.+crackPx,ridge)*(.025/(.025+crackPx))*age;
      }` : ''
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_COMMON(trk)}
      ${kind==='track'?'vec4 braking; vec2 filmSlope90;':''}
      ${base?mineralBed:''}
      const float A_KN = ${KN.toFixed(3)}, A_KA = ${KA.toFixed(3)};`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        aDist = length(vAW - cameraPosition);
        aFade = 1.0 - smoothstep(uAF.x, uAF.y, aDist);
        vec2 p = vAW.xz;
        vec2 grainUV = p * ${kind === 'track' ? frequency.toFixed(2) : '1.'};
        mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
        vec4 secondary = texture2D(uAMic, turn * grainUV * 0.36 + 0.37);
        secondary.rg = 0.5 + transpose(turn) * (secondary.rg - 0.5);
        aMic = mix(texture2D(uAMic, grainUV * .94), secondary, 0.34);
        float big = aN(p * 0.045) * 0.6 + aN(p * 0.21) * 0.4;
        float up = smoothstep(0.7, 0.95, vAUp);
        // eau : repli global (flaques en coordonnées monde) hors du couloir de la piste ; état simulé dedans
        float pudG = 0.;
        if (uWet > .3) pudG = smoothstep(0.55, 0.8, aN(p * 0.35) * 0.65 + aN(p * 1.7) * 0.35) * smoothstep(0.3, 0.9, uWet);
        float wmmG = uWet * (0.25 + 2.8 * pudG) * up;
        aBinder52 = 0.0; aSeal52 = 0.0; aPolish = 0.0; aWear = 0.0; aJoint = 0.0; aRib = 0.0; aWmm = wmmG; aRub = 0.0; aMb = 0.0; aDirt = 0.0;
        float mar = 0.0, inC = 0.0;
        ${track}
        aWetM = smoothstep(0.03, 0.5, aWmm);
        aPud = roadPool(aWmm, .5 + .83*(big-.5) + .36*(.5-aMic.a)) * aWetM;
        vec3 col = diffuseColor.rgb;
        col *= 0.86 + 0.28 * big;
        ${base ? binder67(base,'col',mt.userData.grid98) : kind === 'track' ? `
        // Preserve painted artwork. Neutralise only grey, upward-facing road texels.
        float gray = dot(col, vec3(.2126,.7152,.0722));
        float chroma = max(max(col.r,col.g),col.b) - min(min(col.r,col.g),col.b);
        float binder = up * (1.0 - smoothstep(.02,.085,chroma)) * smoothstep(.008,.04,gray) * (1.0 - smoothstep(.26,.46,gray));
        col = mix(col, vec3(.975, .994, 1.02) * (.034 + .55 * gray), binder * .68);
        ` : ''}                                                                          // patine de grande échelle
        col *= 1.0 + (aMic.a - 0.5) * 1.33 * A_KA * uAF.w * aFade * (1.0 - 0.7 * aWetM);                   // grain : granulats, cavités
        ${albedoTrack}
        ${repairs}
        ${kind === 'kerb' ? /* glsl */`
        // phase 9 · vibreurs usés : traces de gomme noires (passages de roues, plus marquées au centre du vibreur) et
        // peinture écaillée (taches où l'asphalte gris réapparaît), de près surtout
        {
          float tm = aN(vec2(p.x * 0.9 + p.y * 0.3, p.y * 0.9 - p.x * 0.3) * 1.3) * 0.6 + aN(p * 5.0) * 0.4;
          col *= 1.0 - 0.45 * smoothstep(0.5, 0.85, tm);
          // Encoches filtrées en mètres, sans déplacement de la surface physique.
          float phase = sd.x / 0.8;
          float widthPx = max(fwidth(phase), 0.001);
          float seam = abs(fract(phase + 0.5) - 0.5);
          aJoint = (1.0 - smoothstep(0.006, 0.042 + widthPx, seam))
            * (1.0 - smoothstep(0.04, 0.23, widthPx)) * sd.z;
          // Asymmetric moulded ramp, filtered with distance. Relief is visual only.
          float ramp = fract(phase);
          aRib = smoothstep(.01,.20,ramp) * (1.0 - smoothstep(.35,.99,ramp))
            * (1.0 - smoothstep(.035,.21,widthPx)) * sd.z;
          col *= .94 + .10 * aRib;
          float chip = smoothstep(0.74, 0.91, tm * 0.45 + aMic.a * 0.55 + 0.2 * aJoint) * aFade;
          float shoulder = smoothstep(.53, .87, tm * .62 + aMic.a * .38);
          chip = max(chip, shoulder * (.14 + .66 * aRub) * aFade);
          aWear = max(chip, aJoint);
          col *= 1.0 - 0.38 * aJoint;
          col = mix(col, vec3(0.16, 0.16, 0.155), chip * 0.8);
        }` : ''}
        ${kind === 'paint' ? /* glsl */`
        // phase 9 · lignes blanches : peinture usée (gomme et salissure), légèrement moins blanche par endroits
        col *= 1.0 - 0.28 * smoothstep(0.55, 0.9, aN(p * 2.3) * 0.7 + aN(p * 9.0) * 0.3);` : ''}
        col *= mix(1.,.55,aWetM) * mix(1.,.84,aPud);
        diffuseColor.rgb = col;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      {
        float rb = clamp(roughnessFactor, ${kind === 'track' ? '0.61' : kind === 'pit' ? '0.56' : '0.42'}, 0.93);
        ${kind === 'track' ? `rb = mix(rb,${dryRoughness.toFixed(2)},.55);` : ''}
        rb *= 1.0 - 0.24 * aPolish;
        rb = mix(rb,.71+.09*(aMic.b-.5),aBinder52);
        rb = mix(rb,.47,aSeal52);
        ${kind === 'kerb' ? 'rb = mix(rb * 0.82, 0.95, aWear);' : ''}
        rb *= mix(1.0, 0.80 + 0.45 * aMic.b, aFade * A_KN);                                                 // sommets de granulats polis / liant mat
        ${kind==='track' ? 'rb = roadDry(rb,.5+(aMic.b-.5)*aFade,aRub+.52*aPolish,aMb+aDirt);' :
          'rb = max(.43, rb*(1.-.32*aRub)); rb=mix(rb,.97,clamp(aMb+aDirt,0.,1.));'}
        ${kind === 'paint' ? 'rb *= 0.72;' : ''}                                                              // peinture plus lisse que l'asphalte (reflet, glisse sous la pluie)
        float wr = roadWaterRoughness(aWmm, aPud, aDist);                  // film mince → rugueux, flaque → miroir
        ${kind === 'kerb' ? 'wr = max(wr, 0.31 + 0.16 * aWear);' : ''}
        roughnessFactor = clamp(mix(rb, wr, aWetM), 0.04, 1.0);
      }`)
      .replace('#include <opaque_fragment>',kind==='track' ?
        'outgoingLight=dryRoad77(outgoingLight,aWetM,smoothstep(.70,.95,vAUp));\noutgoingLight=cloudFilm(outgoingLight,aWetM*smoothstep(.70,.95,vAUp),aPud,roughnessFactor,dot(normal,geometryViewDir),aMic.a-.5);\n#include <opaque_fragment>' : '#include <opaque_fragment>')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      #if defined( RE_IndirectSpecular )
      #define ROAD_PLANE_COVERAGE
      float planeCoverage=0.;
      if (uPlW > 0.001 && aPud > 0.01 && aDist < 160.0) {
        // reflet plan : projection de la position monde dans la vue miroir, légère distorsion par la normale (ondulations, grain)
        vec4 pc = uPlM * vec4(vAW, 1.0); vec3 nW = inverseTransformDirection(normal, viewMatrix);
        vec3 slope = nW-uRoadPlane.xyz;
        vec2 puv = pc.xy / max(pc.w, .0001) + (mat3(viewMatrix)*slope).xy * (.018+.033*(1.-aPud));
        float deviation = abs(dot(uRoadPlane,vec4(vAW,1.)));
        float agreement = dot(inverseTransformDirection(nonPerturbedNormal,viewMatrix),uRoadPlane.xyz);
        float wk = uPlW*aPud*smoothstep(.991,.9995,agreement)*(1.-smoothstep(.08,.38,deviation))*(1.-smoothstep(42.,116.,aDist));
        vec2 edge = min(puv, 1.0 - puv);
        planeCoverage=wk*smoothstep(0.,.045,min(edge.x,edge.y))*step(.001,pc.w);
        if(planeCoverage>.001)radiance=mix(radiance,textureLod(uPlR,puv,0.).rgb,planeCoverage);
      }
      #endif`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float k = uAF.z * A_KN * aFade * (1.0 - clamp(aWetM * 0.81 + aPud * 0.19 + aRub * 0.25, 0.0, 0.995));
        ${kind === 'kerb' ? `
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        vec3 rx = cross(dy, normal), ry = cross(normal, dx);
        float detJ = dot(dx, rx);
        float profile = aJoint - 3.2 * aRib;
        vec3 gradient = dFdx(profile) * rx + dFdy(profile) * ry;
        normal = normalize(normal + gradient * (0.005 / max(abs(detJ), 1e-8)) * sign(detJ));
        ` : ''}
        vec2 tn = aMic.rg * 2.0 - 1.0;
        vec2 dGrain = fwidth(vAW.xz);
        ${base ? `
        roughnessFactor=mineralGloss90(roughnessFactor,bed90,aPolish);
        k*=1.+.34*bed90.y+.19*bed90.z;` : ''}
        k *= 1.-smoothstep(.035,.18,max(dGrain.x,dGrain.y));
        vec3 grit52 = mat3(viewMatrix) * vec3(tn.x,0.,tn.y);
        grit52*=k*(1.-.26*aBinder52-.5*aSeal52);
        ${kind==='track'?`grit52+=mat3(viewMatrix)*vec3(filmSlope90.x,0.,filmSlope90.y)*aFade;`:''}
        normal = normalize(normal + (grit52-normal*dot(grit52,normal)));
        if (uAR.x > 0.02 && uAR.z > 0.5 && aWetM > 0.2 && aDist < 45.0) {
          vec2 rr = aRip(vAW.xz * 3.1, uAR.y) + 0.7 * aRip(vAW.xz * 5.3 + 7.7, uAR.y * 1.3 + 3.0);
          normal = normalize(normal + (viewMatrix * vec4(rr.x, 0.0, rr.y, 0.0)).xyz * 0.16 * uAR.x * aWetM * (0.35 + 0.65 * aPud) * (1.0 - smoothstep(12.0, 45.0, aDist)));
        }
      }`)
  }
  const circuitVariant = circuitId === 'nurburgring' && kind === 'track' ? '|nurburgring-natural' : ''
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|asph47' + kind + circuitVariant + (kind === 'track' ? '|' + circuitId : '') + (base?'|surface67':'') + (mt.userData.grid98?'|grid98':'')
  mt.needsUpdate = true
}

/** branche l'asphalte 2.0 sur un matériau de route (une fois) ; retourne la famille ou null */
export function applyAsphalt(mt: THREE.MeshStandardMaterial, circuitId?: string, maps?: Pavement): AsphaltKind | null {
  const kind = asphaltKind(mt.name, circuitId); if (!kind || mt.userData.detail || mt.userData.asph) return null
  if (mt.userData.decal67 || maps && kind === 'track' && mt.transparent) return null
  mt.userData.asph = kind
  patchMaterial(mt, kind, circuitId, maps)
  return kind
}
