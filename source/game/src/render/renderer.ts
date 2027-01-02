import { airTransfer } from './air.ts'
import { GridReflections, appleDevice } from './gridReflections.ts'
import { DirectResolve } from './edgeResolve.ts'
import { attachHistory } from './temporal.ts'
import { repairWheelNormals } from './wheelSurface.ts'
import { bindFieldOcclusion, fieldTeams, loadFieldOcclusion, shadeShell } from './fieldOcclusion.ts'
import { filmic58, hdrResolve, linearGrade } from './hdrResolve.ts'
import { filterBloom } from './bloomFilter.ts'
import { finishArchitecture } from './architecture.ts'
import { facadeBase, windowFrames } from './facades.ts'
import { bindPitSignal } from './pitSignals.ts'
import { TrackBoards } from './trackBoards.ts'
import { gridPaint } from './gridPaint.ts'
import { finishStructure } from './finish.ts'
import { attachSteering, layouts } from './steering.ts'
import { followSun } from './shadowGrid.ts'
import { CarShadow } from './carShadow.ts'
/** Rendu three.js : éclairage hybride (raster temps réel + éclairage précalculé), PAS de ray tracing temps réel.
 *  IBL ciel physique (Sky → PMREM), soleil directionnel à ombres douces qui suivent la voiture (texels stabilisés),
 *  sonde de réflexion cube dynamique pour la voiture (src/render/probe.ts), AO précalculée Cycles sur la piste
 *  (src/render/bakedAO.ts), tone mapping ACES, GTAO (occlusion ambiante écran), bloom léger, niveaux de qualité. */
import { urlQ } from '../urlq.ts'
import { releaseMipData, capMips, capModelTextures } from './texCap.ts'
import { applyLedShow } from './ledshow.ts'
import * as THREE from 'three'
import { hookTimeTower } from './timeTower.ts'
/** éclaircissement des revêtements hors piste (matériaux « road » sans shader d'asphalte), par circuit */
// (le profil w11-look du RBR assombrit toute la classe « road » ×0,48 pour calibrer la piste : les allées, plus sombres à l'origine, tombaient presque au noir)
const OFFPAVE: Record<string, number> = { redbull: 1.7 }
const WALLK: Record<string, [RegExp, number][]> = { redbull: [[/_44$/, 1.35]] }
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { diag, dlog, leger, lite } from '../diag.ts'
import { GpuSampler } from '../quality/monitor.ts'
import { recorder } from '../quality/recorder.ts'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { Sky } from 'three/addons/objects/Sky.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { CircuitAO as GTAOPass } from './circuitAO.ts'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { PostFx } from './postFx.ts'
import { buildTrackEdge } from './trackEdge.ts'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { renderRatio, resolveProfile, type ResName, type QualityName, type QualityPreset } from '../quality/quality.ts'
import { CarRig } from './carRig.ts'
import { Showroom } from './showroom.ts'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { CameraRig } from './cameras.ts'
import { Effects } from './effects.ts'
import { mobileGrain, applyMobileGround } from './mobileGround.ts'
import { loadPavement, preparePavement, type Pavement } from './pavement.ts'
import { resolveLook, finishGround } from './circuitFinish.ts'
import { Grass } from './grass.ts'
import { Grove } from './flora/grove.ts'
import { meadowCards } from './flora/terrain.ts'
import { venues } from './flora/venues.ts'
import { Crowd } from './crowd.ts'
import { applyWeathering, applyGlass } from './weathering.ts'
import { applyCloudShadow, updateClouds } from './cloudShadow.ts'
import { restoreRoadside, removeSurveyCube, brightAlbedo, applyDecalOffset, applyLumaCutout, applyCatchFence, wireCoverage, wantsCastShadow, fixAccidentalMetal, clipTall, clipWaterInTunnel } from './trackFixes.ts'
import { SkyDome, loadSky } from './skydome.ts'
import { NightLamps, loadLamps } from './night.ts'
import { loadNightLM, applyNightTile, type NightLM } from './nightlight.ts'
import { loadKerbs, buildKerbs } from './kerbs.ts'
import { loadDetail, applyDetail, type DetailSet } from './detail.ts'
import { classifyGround, resetGround, tintGround, GROUND_KEEP, setTexMeans, groundRole } from './groundRoles.ts'
import { matRole, probeGain, setPaintTier } from './livery.ts'
import { makeSkylineGlow } from './skyline.ts'
import { adaptExposure, WeatherGrade, OutputGrade, DirectWeatherGrade, directGrade, patchChunk } from './grade.ts'
import { SunFlare } from './sunflare.ts'
import { PlanarWet } from './planarWet.ts'
import { blobTex, playerShadow } from './contactShadow.ts'
import { bindRelief, footprint, parseRelief, readRelief, type Relief } from './relief.ts'
import { CarFxPlus, type FxCar } from './carFxPlus.ts'
import { TrackVisibility } from './trackVisibility.ts'
import { TileCache } from './tileCache.ts'
import { newSample } from '../track/surface.ts'
/** halo de ville de nuit : couleurs (linéaires) chaude / froide et azimut du centre-ville */
const SKYLINE: Record<string, { warm: [number, number, number]; cool: [number, number, number]; az: number }> = {
  marina: { warm: [0.55, 0.3, 0.12], cool: [0.12, 0.16, 0.3], az: 2.2 }, yas: { warm: [0.5, 0.26, 0.14], cool: [0.14, 0.13, 0.28], az: -0.6 } }
import { Mirrors, type MirrorPass } from './mirrors.ts'
import { asphaltKind, loadAsphalt, applyAsphalt, annotateSD, TrackState, asphaltU, setAsphaltFull, type AsphaltSet } from './asphalt.ts'
import { linearMaps, roadLight, roadSampler, roadTextureRole } from './optics.ts'
import { wheelExposure } from './wheelExposure.ts'
import { setTyreFiltering } from './tyreWearAi.ts'
import { applyBakedAO, stripBakedAO, BAKED_AO_DEFAULT } from './bakedAO.ts'
import { ReflectionProbe } from './probe.ts'
import { loadBodyVisibility, bindBodyVisibility, shadeBodyVisibility } from './bodyVisibility.ts'
import { Irradiance } from './irradiance.ts'
import { CompactReflections, RouteLighting } from './routeLighting.ts'
import { TrackProbes } from './trackProbes.ts'
import { applyLightmap, lmUniforms, LM_TILES, LM_NEUTRAL, type LMUniforms } from './lightmap.ts'
/** luminance moyenne d'environnement « plein jour, terrain dégagé » (sondes de piste, linéaire) : au-dessous, l'œil s'ouvre */
const ADAPT_REF = 0.45
import * as TreesOrig from './treesOrig.ts'
import { REMOVED, TREE_RE, prepTreeGeometry, prepTreeMaterial, treeUniforms, loadTreeKit, plantTrees, TREE_MIX, isClassTree, finishTreeBatch, updateTreeBatches, type TreeKit } from './trees.ts'
import { applyWet, applyWetGeneric, wetU, SkidMarks, RainStreaks, LensDrops, DebrisView } from './weatherfx.ts'
import { CarSpray, SPRAY_PLAYER } from './carSpray.ts'
import type { Game, Pose } from '../core/game.ts'
import type { TrackSurface } from '../track/surface.ts'
import { CIRCUIT, type Circuit } from '../core/circuit.ts'

export type Progress = (label: string, frac: number) => void
/** Téléchargement avec progression (fetch + flux), puis analyse glTF (meshopt). */
/** libère géométries, matériaux et textures d'un sous-arbre (hors pilote W11 déplacé avant l'appel) */
export function disposeTree(root: THREE.Object3D) {
  const tx = new Set<THREE.Texture>()
  root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose()
    for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.Material[]) {
      if (mt.userData.sharedCircuitPrint) continue
      for (const v of Object.values(mt)) if ((v as THREE.Texture)?.isTexture) tx.add(v as THREE.Texture)
      mt.dispose()
    }
  })
  for (const t of tx) t.dispose()
}
export async function loadGLB(url: string, onp: ((f: number) => void) | null, ktx: KTX2Loader | null = null, signal?:AbortSignal): Promise<GLTF> {
  const r = await fetch(url,{signal}); if (!r.ok) throw new Error(url + ' : HTTP ' + r.status)
  const total = Number(r.headers.get('content-length')) || 0
  let buf: ArrayBuffer
  if (onp && r.body && total && total < 64*1024*1024 && !r.headers.get('content-encoding')) {
    // Stream progress without retaining every chunk and a second joined GLB.
    const dest=new Uint8Array(total),reader=r.body.getReader()
    let got=0
    for (;;) {
      const {done,value}=await reader.read()
      if(done)break
      dest.set(value,got);got+=value.length
      onp(got/total)
    }
    if(got!==total)throw new Error('GLB incomplet · '+url)
    buf=dest.buffer
  } else { buf=await r.arrayBuffer(); onp?.(1) }
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); if (ktx) loader.setKTX2Loader(ktx)
  return await new Promise((res, rej) => loader.parse(buf, url.replace(/[^/]*$/, ''), res, rej))
}

/** multiplicateur d'albédo, intensité spéculaire max (valeurs E, calées visuellement sur photos de Spa) */
const ALBEDO_FIX: Record<string, [number, number]> = {
  'road-ext-tile': [0.36, 0.3], 'asph-grv': [0.55, 0.3], 'asph_pitlane_old': [0.6, 0.3], 'asph-pitlane-old': [0.5, 0.3],
  'asph_new': [0.95, 0.3], 'groove1': [0.85, 0.35], 'groove2': [0.85, 0.35], 'groove3': [0.85, 0.35], 'groove_custom': [0.85, 0.35],
  'Parking': [0.8, 0.3], 'sand': [0.7, 0.2], 'misc': [0.8, 0.5], 'walls': [0.85, 0.4], 'new_AO': [0.85, 0.5],
}
/** matériaux propres au Nürburgring : albédo calibré sur la correction Spa du shader commun */
const NURBURGRING_ALBEDO_FIX: Record<string, [number, number]> = {
  asph: [0.43, 0.3], asph_mid: [0.56, 0.3], asph_old: [0.58, 0.3], asph_ext_new: [0.3, 0.3],   // phase 10 : un peu plus sombre (asphalte GP réel ≈ 0,08–0,12 linéaire)
}
/** plan PBR 4 · intensité spéculaire minimale de l'asphalte (l'ancien plafond 0,3 éteignait le reflet rasant du ciel) */
const FRESNEL_FLOOR: Record<string, number> = { low: 0.45, medium: 0.75, high: 0.75, ultra: 0.85 }
const q0Name = (n: string) => n === 'high' || n === 'ultra'
const HOT: Record<string, number> = { bahrain: 1, sepang: 0.8, hungaroring: 0.6, barcelona: 0.6, interlagos: 0.5, albertpark: 0.5, monza: 0.5, imola: 0.4, shanghai: 0.4, montreal: 0.4, magnycours: 0.45 }
const BASE_FOG = THREE.ShaderChunk.fog_fragment
const BASE_OUTPUT = THREE.ShaderChunk.colorspace_fragment
const BASE_TONEMAPPING = THREE.ShaderChunk.tonemapping_fragment
const BASE_TONE_FUNCTIONS = THREE.ShaderChunk.tonemapping_pars_fragment
const BASE_PHYSICAL_LIGHTS = THREE.ShaderChunk.lights_physical_fragment
let rendererSerial = 0
const CANCELLED_CACHES = new Set<string>()
/** tuiles chargées avant le départ : décor global + celles dont la sphère englobante passe à moins de NEAR_M m de la voiture (au moins 3) ; E */
const NEAR_M = 150
// Les rayons englobants incluent souvent des tribunes ou un autre virage.
// Secteurs relevés sur les maillages de la chaussée, de l'approche du départ
// jusqu'à la sortie de grille, avec les stands visibles depuis les voitures.
// À revoir lors d'un redécoupage des pistes. Spa et Sepang gardent le tri spatial.
const GRID_TILES: Partial<Record<Circuit['id'], string[]>> = {
  redbull: ['t07', 't02', 't05', 't01', 't03'],
  montreal: ['t08', 't09', 't00'],
  magnycours: ['t12', 't13', 't00'],
  hungaroring: ['t04', 't01'],
  interlagos: ['t01', 't05', 't06', 't09'],
  albertpark: ['t07', 't04'],
  imola: ['t12', 't10', 't09'],
  nurburgring: ['t56', 't57', 't65', 't66'],
  shanghai: ['t26', 't27', 't19', 't20'],
  silverstone: ['t05', 't06'],
  yas: ['t15', 't00'],
  bahrain: ['t13', 't11'],
  marina: ['t12', 't00'],
  barcelona: ['t11', 't00', 't07'],
  monza: ['t01', 't13', 't06', 't10'],
}

export interface TileInfo { id: string; file: string; nodes: number; tris: number; cx: number; cz: number; r: number; geoBytes: number; tex: string[] }
export interface TileManifest { version: number; tiles: TileInfo[]; texSizes: Record<string, number> }
/** matériaux partagés entre tuiles (extras.mid) → chaque texture n'est décodée et envoyée au GPU qu'une fois */
const SHARED_MATS = new Map<string, Promise<THREE.Material>>()
const SHARED_TEX = new Map<string, Promise<THREE.Texture>>()
function clearSharedAssets(namespace: string) {
  CANCELLED_CACHES.add(namespace)
  for (const [k, p] of SHARED_MATS) if (k.startsWith(namespace + '|')) { SHARED_MATS.delete(k); void p.then(m => m.dispose()).catch(() => {}) }
  for (const [k, p] of SHARED_TEX) if (k.startsWith(namespace + '|')) { SHARED_TEX.delete(k); void p.then(t => t.dispose()).catch(() => {}) }
  for (const [k, t] of PH_READY) if (k.startsWith(namespace + '|')) { PH_READY.delete(k); t.dispose() }
  for (const k of PH_WAIT) if (k.startsWith(namespace + '|')) PH_WAIT.delete(k)
}
/** KTX2 UASTC (tools/make_ktx2.py) : transcodé en ASTC (iPhone) / BC7 / ETC2 → ~4× moins de mémoire GPU que le WebP
 *  décodé en RGBA, et pas de copie décodée côté CPU. Repli automatique sur le WebP si le transcodage échoue. */
/** TKTX : chargeur KTX2 des tuiles de piste et des lightmaps, actif aussi sur ordinateur (le déploiement ne garde
 *  qu'une copie WebP/PNG réduite de secours quand un jumeau .ktx2 existe) ; KTX reste réservé au mobile / ?ktx=1. */
let TKTX: KTX2Loader | null = null
let KTX: KTX2Loader | null = null, KTX_LIST: Record<string, [number, number]> = {}
const GL_FILTER: Record<number, THREE.TextureFilter> = { 9728: THREE.NearestFilter, 9729: THREE.LinearFilter, 9984: THREE.NearestMipmapNearestFilter, 9985: THREE.LinearMipmapNearestFilter, 9986: THREE.NearestMipmapLinearFilter, 9987: THREE.LinearMipmapLinearFilter }
const GL_WRAP: Record<number, THREE.Wrapping> = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping }
function modeTerrain(m:THREE.MeshStandardMaterial,id:string){
  if(id==='spa'&&m.name==='construction_dirt.001')return true
  if(id==='redbull'&&/^Acuredbullring1051Mtl\.003_(30|93)$/.test(m.name))return true
  const role=groundRole(id,m.name)
  if(role&&role!=='grass')return false
  if(id==='redbull'&&/_10$/.test(m.name))return false
  return m.userData.detail==='grass'||m.userData.mobileGround==='grass'||m.userData.gtint==='grass'||m.userData.w11_class==='grass'
}
function texBytes(t: THREE.Texture) {
  if (t.userData.gpuBytes) return t.userData.gpuBytes as number
  const c = t as THREE.CompressedTexture
  if (c.isCompressedTexture) return c.mipmaps.reduce((a, m) => a + ((m as { data: ArrayBufferView }).data?.byteLength ?? 0), 0)
  const im = t.image as { width?: number; height?: number } | undefined
  return im?.width && im.height ? im.width * im.height * 4 * 1.33 : 0
}
/** iPhone : une fois la texture envoyée au GPU, la copie CPU (mips ASTC ou image décodée) ne sert plus → libérée
 *  (Renderer.freeUploaded). Safari compte les deux dans la limite de l'onglet (~1,5 Go) : ~200 Mo en double à Yas.
 *  La perte du contexte WebGL recharge la page : aucun renvoi n'est nécessaire. ?keepcpu=1 pour comparer. */
const KEEP_CPU = (() => { try { return urlQ().get('keepcpu') === '1' } catch { return false } })()
export const cpuFreed = { bytes: 0, n: 0 }
async function loadKtx(url: string, sampler: { magFilter?: number; minFilter?: number; wrapS?: number; wrapT?: number }): Promise<THREE.Texture> {
  const t = await TKTX!.loadAsync(url)
  t.flipY = false
  t.magFilter = (GL_FILTER[sampler.magFilter ?? 9729] ?? THREE.LinearFilter) as THREE.MagnificationTextureFilter
  t.minFilter = t.mipmaps.length > 1 ? (GL_FILTER[sampler.minFilter ?? 9987] ?? THREE.LinearMipmapLinearFilter) : THREE.LinearFilter
  t.wrapS = GL_WRAP[sampler.wrapS ?? 10497] ?? THREE.RepeatWrapping; t.wrapT = GL_WRAP[sampler.wrapT ?? 10497] ?? THREE.RepeatWrapping
  t.userData.mimeType = 'image/ktx2'
  return t
}
/** démarrage progressif (mobile) : les grosses textures KTX2 ne bloquent pas le départ ; un gris neutre 4×4 les
 *  remplace le temps du téléchargement, puis elles sont échangées dans les matériaux (sans recompilation). */
let LAZY = false
// grosses textures différées : téléchargées une par une APRÈS « Prêt » (ne volent pas la bande passante du démarrage)
let lazyGo: () => void = () => {}
let LAZY_CHAIN: Promise<unknown> = new Promise<void>(r => { lazyGo = r })
const PH_READY = new Map<string, THREE.Texture>(), PH_WAIT = new Set<string>()
let onLazyReady: ((key: string) => void) | null = null
function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal?.aborted) { resolve(); return }
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve() }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })
}
function placeholder(key: string) {
  const t = new THREE.DataTexture(new Uint8Array(64).fill(150), 4, 4); t.flipY = false; t.needsUpdate = true
  t.userData.ph = key; return t
}
function tileLoader(sceneDir: string, namespace: string): GLTFLoader {
  const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder)
  l.register(parser => {
    // textures partagées entre tuiles, clé = fichier + échantillonneur (sinon une copie GPU par tuile)
    const orig = parser.loadTextureImage.bind(parser)
    parser.loadTextureImage = (ti: number, si: number, ld: THREE.Loader) => {
      const sd = parser.json.images[si], td = parser.json.textures[ti]
      if (typeof sd.uri !== 'string') return orig(ti, si, ld)
      const key = namespace + '|' + sd.uri + '|' + JSON.stringify(parser.json.samplers?.[td.sampler] ?? {})
      let p = SHARED_TEX.get(key)
      if (!p) {
        const m = /tex\/([0-9a-f]+)\.webp$/.exec(sd.uri)
        if (m && TKTX && KTX_LIST[m[1]] && LAZY) {
          const url = sceneDir + 'tex/' + m[1] + '.ktx2', smp = parser.json.samplers?.[td.sampler] ?? {}
          PH_WAIT.add(key)
          const job = LAZY_CHAIN.then(() => loadKtx(url, smp)); LAZY_CHAIN = job.catch(() => {})
          void job.catch(e => { dlog('KTX2 → repli WebP ' + m[1] + ' : ' + (e as Error).message); return orig(ti, si, ld) })
            .then(t => { PH_WAIT.delete(key); if (CANCELLED_CACHES.has(namespace)) { t.dispose(); return }
              t.userData.texHash = m[1]; diag.texBytes += texBytes(t); PH_READY.set(key, t); SHARED_TEX.set(key, Promise.resolve(t)); onLazyReady?.(key) })
            .catch(e => { PH_WAIT.delete(key); dlog('texture ' + m[1] + ' : ' + (e as Error).message) })
          p = Promise.resolve(placeholder(key) as THREE.Texture)
          SHARED_TEX.set(key, p)
          return p
        }
        p = (m && TKTX && KTX_LIST[m[1]]) ? loadKtx(sceneDir + 'tex/' + m[1] + '.ktx2', parser.json.samplers?.[td.sampler] ?? {}).catch(e => { dlog('KTX2 → repli WebP ' + m[1] + ' : ' + (e as Error).message); return orig(ti, si, ld) }) : orig(ti, si, ld)
        p = p.then(t => { if (CANCELLED_CACHES.has(namespace)) { t.dispose(); return t } if (m) t.userData.texHash = m[1]; diag.texBytes += texBytes(t); return t })
        SHARED_TEX.set(key, p)
      }
      return p
    }
    return { name: 'w11_shared_materials', loadMaterial(i: number) {
    const mid = (parser.json.materials?.[i]?.extras as { mid?: number } | undefined)?.mid
    if (mid == null) return null
    const key = namespace + '|mat:' + mid
    let p = SHARED_MATS.get(key); if (!p) { p = parser.loadMaterial(i); SHARED_MATS.set(key, p) }
    return p
  },
  // alias d'exécution : le fichier garde ses noms de matériaux d'origine (la physique en dépend, on ne les renomme jamais) ;
  // extras.w11_alias demande au jeu de traiter le matériau comme un autre (herbe / gravier de Sepang → GRASS / sand_new de Monza : mêmes détails de proche)
  afterRoot(g: { scene: THREE.Object3D }) {
    g.scene.traverse(o => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
      for (const mt of Array.isArray(m) ? m : m ? [m] : []) {
        const a = (mt.userData as { w11_alias?: string } | undefined)?.w11_alias; if (a) mt.name = a
        if ((mt.userData as { w11_led?: boolean } | undefined)?.w11_led) applyLedShow(mt as THREE.MeshStandardMaterial)
      }
    })
  } } as never })
  return l
}
// Garde-fous NaN dans les shaders (WebKit : points noirs sur la carrosserie) : normale nulle/dégénérée → normalize(0) = NaN
// sur les GPU qui suivent strictement la norme (Metal sur iPhone aussi). On remplace par une normale valide.
{ const C = THREE.ShaderChunk as unknown as Record<string, string>
  if (!C.normal_fragment_begin.includes('w11nan')) {
    // matériaux double face : gl_FrontFacing peut être faux sur certains fragments (pilotes WebKit/ANGLE) → normale inversée → point noir.
    // On le recoupe avec la normale de sommet interpolée quand celle-ci est franche (|n·v| > 0,2).
    C.normal_fragment_begin = C.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;\n#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )\n{ float w11fd = dot( normalize( vNormal ), normalize( vViewPosition ) ); if ( abs( w11fd ) > 0.2 ) faceDirection = sign( w11fd ); }\n#endif')
    C.normal_fragment_begin = C.normal_fragment_begin.replace('vec3 nonPerturbedNormal = normal;', '/*w11nan*/ if (any(isnan(normal)) || dot(normal, normal) < 1e-8) normal = vec3(0.0, 0.0, 1.0);\nvec3 nonPerturbedNormal = normal;')
    C.normal_fragment_maps += '\nif (any(isnan(normal)) || dot(normal, normal) < 1e-8 || dot(normal, nonPerturbedNormal) < 0.35) normal = nonPerturbedNormal;'
    // termes d'éclairage : un terme NaN (spéculaire GGX dégénéré, IBL) est mis à zéro au lieu de noircir le pixel ; sortie finale protégée
    C.lights_fragment_end += '\nif (any(isnan(reflectedLight.directSpecular)) || any(isinf(reflectedLight.directSpecular))) reflectedLight.directSpecular = vec3(0.0);\nif (any(isnan(reflectedLight.indirectSpecular)) || any(isinf(reflectedLight.indirectSpecular))) reflectedLight.indirectSpecular = vec3(0.0);\nif (any(isnan(reflectedLight.directDiffuse))) reflectedLight.directDiffuse = vec3(0.0);\nif (any(isnan(reflectedLight.indirectDiffuse))) reflectedLight.indirectDiffuse = diffuseColor.rgb * 0.05;'
    C.opaque_fragment = C.opaque_fragment.replace('gl_FragColor', 'if (any(isnan(outgoingLight)) || any(isinf(outgoingLight))) outgoingLight = diffuseColor.rgb * 0.3;\ngl_FragColor')
    C.clearcoat_normal_fragment_maps += '\n#ifdef USE_CLEARCOAT\nif (any(isnan(clearcoatNormal)) || dot(clearcoatNormal, clearcoatNormal) < 1e-8) clearcoatNormal = nonPerturbedNormal;\n#endif'
  } }
/** netteté adaptative AMD CAS (0 = aucune, 0,125…0,2 = douce) ; ?cas=0 pour comparer */
const STILL76=[0,0,0]
const CAS = (() => { const v = urlQ().get('cas'); return v !== null ? THREE.MathUtils.clamp(Number(v) || 0, 0, .20) : .152 })()
const DBG_OVR = urlQ().get('ovr')
// arbres D'ORIGINE par défaut (demande de Baillo : « remets les arbres comme avant ») : cartes du GLB à leur place, avec le shader
// d'arbres de la version publiée d'origine (treesOrig.ts = trees.ts de fbaad5e, déploiement 6d7936d), sans retrait ni arbres 3D.
// Les retouches restent testables : ?trees=new (nouveau shader), ?trees3d=1 (arbres 3D Blender, avec trees=new), ?tclear=1 (retrait) ; ?trees=0 : aucun shader
const P0trees = () => urlQ().get('trees') === 'new'
const ORIGtrees = () => { const v = urlQ().get('trees'); return v !== '0' && v !== 'new' }
const tmpGlow = new THREE.Vector3(), tmpGlow2 = new THREE.Vector3()
export class Renderer {
  readonly pitOpen={value:1}
  private boards = new TrackBoards()
  readonly gpuSample:GpuSampler
  canvas: HTMLCanvasElement; r: THREE.WebGLRenderer; scene = new THREE.Scene()
  readonly circuit: Circuit
  private cacheNamespace: string
  private disposed = false
  readonly trackVisibility = new TrackVisibility()
  probeTriangles = 0
  private tightCull = urlQ().get('tightCull') !== '0'
  private streamToken = 0
  private streamTask: Promise<void> | null = null
  private streamAbort = new AbortController()
  private prefetchTask: Promise<void> | null = null
  private prefetchAbort = new AbortController()
  private contextLostHandler: ((e: Event) => void) | null = null
  // Uploaded assets may no longer have a CPU copy. Recovery rebuilds the
  // renderer from source assets instead of resubmitting this scene.
  contextLost = false
  q: QualityPreset; sun = new THREE.DirectionalLight(0xfff1e0, 3.1); hemi = new THREE.HemisphereLight(0xbfd6ff, 0x4a4632, 0.25)
  sunDir = new THREE.Vector3()
  composer: EffectComposer | null = null; gtao: GTAOPass | null = null; bloom: UnrealBloomPass | null = null
  car = new THREE.Group(); rig: CarRig | null = null; cams!: CameraRig; fx!: Effects; carSpray: CarSpray | null = null
  mirrors!: Mirrors; private mirrorPass: MirrorPass | null = null; private fxH = 600; private mHide: THREE.Object3D[] = []
  track: THREE.Group | null = null
  /** tuile ajoutée : le jeu y cherche les ancres de la voie des stands */
  onTile: ((root: THREE.Object3D) => void) | null = null
  tiles: { man: TileManifest; loaded: Set<string>; total: number; bytes: number } | null = null
  fxLevel = 0
  tilesAtStart = 0
  /** point de streaming imposé (replay) ; null = voiture du joueur */
  streamFocus: THREE.Vector3 | null = null
  private roadAn = 1
  private an = 1; private streaming = false
  /** cran d'économie MÉMOIRE après un plantage (0-3) : fenêtre de tuiles plus courte, ombre ≤ 1024 ; jamais la résolution ni les textures */
  memTier = 0
  scale = 1
  mobile = false
  probeSize = 0
  lastTile = '—'
  readonly parked = new TileCache()
  irradiance: Irradiance | null = null
  routeLight: RouteLighting | null = null
  compactReflections: CompactReflections | null = null
  private gridShadowTick = 0
  private lastGridShadow = new THREE.Vector3()
  private useRouteCar = false
  private readonly lightingRequest = new AbortController()
  private readonly routeAllowed: boolean
  fieldBake:Promise<ArrayBuffer|null>|null=null
  private relief:Relief|null=null
  reliefVertices=0
  footprintData:Uint8Array|null=null
  private contactPatch?:ReturnType<typeof playerShadow>
  private readonly carShadow=urlQ().get('carsh')==='all'?null:new CarShadow()
  readonly reflections=new GridReflections()
  appleGPU=false
  lightRival(m:THREE.MeshStandardMaterial) {
    // On compact GPUs reserve the extra local panorama reads for the shell.
    // Wheels keep volume lighting, including night lamps.
    const compact=this.mobile || this.q.name==='low'
    const role=matRole(m.name)
    this.reflections.patch(m)
    if(!compact || role==='paint')this.routeLight?.patchRival(m,this.appleGPU)
    if(!compact || role==='paint' || role==='hub' || role==='tyre')this.irradiance?.patch(m,true)
    this.directWeather?.patch(m)
  }
  probe: ReflectionProbe | null = null
  tprobes: TrackProbes | null = null
  patchProbes(root: THREE.Object3D) {
    const tp = this.useRouteCar ? this.routeLight : this.compactReflections ?? this.tprobes
    if (!tp && !this.irradiance && !this.reflections.limit) return
    root.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      for (const mt of [m.material].flat() as THREE.MeshStandardMaterial[]) {
        if (!mt.isMeshStandardMaterial) continue
        this.reflections.patch(mt)
        tp?.patch(mt)
        this.irradiance?.patch(mt,true)
      }
    })
  }
  bakedAO: { meshes: number; materials: number } | null = null
  look: ReturnType<typeof resolveLook>
  private outputGrade: OutputGrade | DirectWeatherGrade | null = null
  private directWeather: DirectWeatherGrade | null = null
  private readonly maxBuffer: number
  private readonly mainSamples: number
  private readonly canvasSamples: number
  camFollow: THREE.Object3D | null = null
  /** replay : réécrit la pose du joueur après syncCar (la physique est figée) */
  poseHook: ((car: THREE.Object3D) => void) | null = null
  /** replay : réécrit rotation / braquage des roues du joueur (la physique est figée) */
  wheelHook: ((w: { c: number; angle: number; steer: number }[], dt: number) => void) | null = null
  private pose: Pose = { pos: [0, 0, 0], q: [0, 0, 0, 1] }
  private cgOff = new THREE.Vector3(); private v3 = new THREE.Vector3()
  private ckPrev = false
  private wheelsBuf: { c: number; angle: number; steer: number }[] = []
  constructor(canvas: HTMLCanvasElement, quality: QualityName, opt: { safe?: boolean; mobile?: boolean; ktx?: boolean; onLost?: () => void; memTier?: number; res?: ResName } = {}, circuit: Circuit = CIRCUIT) {
    this.canvas = canvas
    this.circuit = circuit
    this.cacheNamespace = `${circuit.id}:${++rendererSerial}`
    this.q = resolveProfile(quality,{...opt,light:leger(),direct:urlQ().get('direct') === '1'})
    setPaintTier(this.q.name)
    // MSAA du canevas inutile quand le rendu passe par le composeur (sa cible a son propre MSAA) → mémoire économisée
    const post = this.q.bloom || this.q.gtao
    this.r = new THREE.WebGLRenderer({ canvas, antialias: this.q.msaa && !post, depth: true, powerPreference: 'high-performance', alpha: false, stencil: false })
    const gl = this.r.getContext() as WebGL2RenderingContext
    this.gpuSample=new GpuSampler(gl)
    this.r.debug.onShaderError=(ctx,program,vertex,fragment)=>{
      const vs=ctx.getShaderInfoLog(vertex)||'',fs=ctx.getShaderInfoLog(fragment)||''
      const link=ctx.getProgramInfoLog(program)||''
      const lines=(s:string)=>s.match(/ERROR: \d+:\d+/g)?.slice(0,4).join(',')??''
      recorder.event('shader',{vertex:lines(vs),fragment:lines(fs),link:!!link,
        duplicate:/redefinition|redeclared/i.test(vs+fs)},true)
      console.error('WebGL shader error',link,vs,fs)
    }
    const apple=urlQ().get('appleGpu')
    const debug=gl.getExtension('WEBGL_debug_renderer_info')
    this.appleGPU=apple==='1'||(apple!=='0' && appleDevice(navigator.userAgent,navigator.platform,navigator.maxTouchPoints,
      debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : ''))
    this.reflections.limit=urlQ().get('gridReflection')==='0'?0:opt.mobile||this.appleGPU||this.q.name==='low'?2:5
    this.maxBuffer = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), this.r.capabilities.maxTextureSize)
    this.canvasSamples = gl.getParameter(gl.SAMPLES)
    if (post && !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
      this.q.gtao = this.q.bloom = false
      dlog('HDR indisponible · rendu direct')
    }
    const supported = this.q.gtao || this.q.bloom ? Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array) : []
    const desired = urlQ().get('samples') === '0' ? 0 : urlQ().get('samples') === '2' ? 2 : 4
    this.mainSamples = this.q.msaa ? Math.max(0,...supported.filter(n => n <= desired)) : 0
    // Cutout coverage needs real samples. Use the alpha-test path when a
    // requested canvas or half-float MSAA configuration was unavailable.
    this.q.msaa = (this.q.gtao || this.q.bloom ? this.mainSamples : this.canvasSamples) > 1
    this.routeAllowed = !opt.safe && (opt.memTier ?? 0)<2 && this.r.capabilities.maxTextureSize >= 4096 &&
      this.r.capabilities.maxTextures >= 16 && typeof createImageBitmap === 'function' && urlQ().get('transfer')!=='0'
    this.mobile = !!opt.mobile
    this.memTier = Math.max(0, Math.min(3, opt.memTier ?? 0))
    LAZY = false // plus de textures grises provisoires : une tuile n'entre dans la scène qu'avec ses vraies textures
    onLazyReady = () => { if (this.track) this.swapPlaceholders(this.track) }
    this.contextLostHandler = e => {
      e.preventDefault()
      if (this.contextLost || this.disposed) return
      this.contextLost = true
      void this.stopStreaming()
      this.pendingCar?.request.abort()
      this.lightingRequest.abort()
      dlog('contexte WebGL perdu')
      opt.onLost?.()
    }
    canvas.addEventListener('webglcontextlost', this.contextLostHandler)
    // Un pool de transcodage par page, y compris après un changement de circuit.
    try {
      TKTX ??= new KTX2Loader().setTranscoderPath('./basis/').setWorkerLimit(opt.mobile ? 1 : 4)
      TKTX.detectSupport(this.r)
    } catch (e) {
      TKTX?.dispose(); TKTX = null
      dlog('KTX2 indisponible : ' + (e as Error).message)
    }
    KTX = opt.ktx ? TKTX : null
    this.r.outputColorSpace = THREE.SRGBColorSpace
    this.r.info.autoReset = false // compteurs sur l'image complète (toutes les passes), remis à zéro dans frame()
    // réglages d'éclairage surchargeables par l'URL (?tm=aces|agx&exp=&sun=&env=&hemi=) pour les comparaisons
    const P = urlQ(), NT = this.circuit.night
    this.look = resolveLook(this.circuit,P)
    if (!this.q.gtao && !this.q.bloom && !opt.safe && this.memTier < 2 && !leger() && P.get('aa') !== '0')
      this.directResolve = new DirectResolve()
    if (!this.q.gtao && !this.q.bloom && P.get('lut')!=='0')
      this.outputGrade = this.directWeather = new DirectWeatherGrade(!!NT)
    this.sun.color.setHex(this.look.tint)
    this.r.toneMapping = this.look.tm === 'agx' ? THREE.AgXToneMapping : this.look.tm === 'neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping   // « gt7 » : remplace le corps d'ACES (ci-dessous)
    this.r.toneMappingExposure = this.look.exp
    // rendu direct (iPhone : sans composeur) → même étalonnage que la passe HDR (saturation, contraste) dans le shader, avant ACES
    { const C = THREE.ShaderChunk as unknown as Record<string, string>, f = (v: number) => v.toFixed(4)
      C.colorspace_fragment = BASE_OUTPUT + (P.get('lut') === '0' ? '' : directGrade(!!NT))
      C.tonemapping_fragment = patchChunk(BASE_TONEMAPPING,'gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );',
        `${linearGrade('gl_FragColor.rgb',f(this.look.sat),f(this.look.con))}\n\tgl_FragColor.rgb = toneMapping( gl_FragColor.rgb );`,dlog) }
    const air=airTransfer(THREE.ShaderChunk.tonemapping_fragment,BASE_FOG,!NT && P.get('aerial')!=='0')
    THREE.ShaderChunk.fog_fragment=air.fog
    THREE.ShaderChunk.tonemapping_fragment=air.tone
    // ?curve=57 : ancienne courbe de tons « GT » (Uchimura, Gran Turismo Sport / GT7) à la place d'ACES : section linéaire autour du gris moyen,
    // pied et épaule doux ; appliquée à la luminance (la teinte est gardée : plus de rouges qui virent à l'orange ni de bleus cyan) puis
    // mélangée à 40 % avec la version par canal (les très hautes lumières blanchissent naturellement). Gris moyen calé sur ACES (× 1,15).
    // ?tm=aces pour comparer. Même fonction dans le rendu direct (iPhone) et dans la passe de sortie du composeur. Coût : ~30 instructions/pixel.
    THREE.ShaderChunk.tonemapping_pars_fragment = BASE_TONE_FUNCTIONS
    if (this.look.tm === 'gt7') { const C = THREE.ShaderChunk as unknown as Record<string, string>
      C.tonemapping_pars_fragment = patchChunk(BASE_TONE_FUNCTIONS,'vec3 ACESFilmicToneMapping( vec3 color ) {', P.get('curve') === '57' ? `
float w11GTc( float x ) {
  const float P = 1.0, a = 1.0, m = 0.22, l = 0.2, c = 1.33;
  const float l0 = ( ( P - m ) * l ) / a, S0 = m + l0, S1 = m + a * l0, C2 = ( a * P ) / ( P - S1 ), CP = -C2 / P;
  float w0 = 1.0 - smoothstep( 0.0, m, x ), w2 = step( m + l0, x ), w1 = 1.0 - w0 - w2;
  float T = m * pow( max( x, 0.0 ) / m, c ), S = P - ( P - S1 ) * exp( CP * ( x - S0 ) ), L = m + a * ( x - m );
  return T * w0 + L * w1 + S * w2;
}
vec3 w11GT( vec3 color ) {
  color = max( color * toneMappingExposure * 1.15, 0.0 );
  vec3 pc = vec3( w11GTc( color.r ), w11GTc( color.g ), w11GTc( color.b ) );
  float Y = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ), Yt = w11GTc( Y );
  vec3 hc = color * ( Yt / max( Y, 1e-5 ) );
  float over = max( max( hc.r, hc.g ), hc.b );
  hc = over > 1.0 ? mix( hc / over, pc, 0.5 ) : hc;   // couleur saturée trop lumineuse : on garde la teinte et on blanchit
  return saturate( mix( hc, pc, 0.4 ) );
}
vec3 ACESFilmicToneMapping( vec3 color ) { return w11GT( color ); }
vec3 w11ACES_orig( vec3 color ) {` : filmic58,dlog) }
    // photoréalisme 2 · anticrénelage spéculaire (Tokuyoshi & Kaplanyan 2019) : la variation à l'écran de la normale ÉCLAIRÉE (avec la carte
    // de normales, que three ignore : il ne mesure que la normale géométrique) élargit le lobe spéculaire → fin du scintillement des reflets
    // sur l'asphalte grenu, les vibreurs, les grillages et la carrosserie au loin. 2 dérivées + 6 opérations par pixel. ?saa=0 pour comparer.
    THREE.ShaderChunk.lights_physical_fragment = BASE_PHYSICAL_LIGHTS
    if (P.get('saa') !== '0') { const C = THREE.ShaderChunk as unknown as Record<string, string>
      const filtered = patchChunk(BASE_PHYSICAL_LIGHTS,'material.roughness = min( material.roughness, 1.0 );',
        `material.roughness = min( material.roughness, 1.0 );
{ /*w11SAA*/ vec3 snx = dFdx( normal ), sny = dFdy( normal ); float k2 = min( 0.5 * ( dot( snx, snx ) + dot( sny, sny ) ), 0.18 );
  float a2 = material.roughness * material.roughness; material.roughness = min( sqrt( sqrt( a2 * a2 + k2 ) ), 1.0 ); }`,dlog)
      C.lights_physical_fragment = patchChunk(filtered,'material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );',
        `material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#ifdef USE_CLEARCOAT_NORMALMAP
  vec3 coatDx = dFdx(clearcoatNormal - nonPerturbedNormal);
  vec3 coatDy = dFdy(clearcoatNormal - nonPerturbedNormal);
  float varianceCoat = min(.35 * (dot(coatDx,coatDx)+dot(coatDy,coatDy)),.045);
  float coatA = material.clearcoatRoughness * material.clearcoatRoughness;
  material.clearcoatRoughness = min(sqrt(sqrt(coatA*coatA + varianceCoat)),1.);
#endif`,dlog) }
    this.sun.intensity = this.look.sun; this.hemi.intensity = this.look.hemi
    if (NT) this.sun.color.setHex(NT.moonColor) // lumière de lune bleutée
    this.r.shadowMap.enabled = true
    this.r.shadowMap.type = THREE.PCFShadowMap // r18x : PCF filtré (radius) ; PCFSoft n'existe plus
    this.scene.add(this.hemi, this.sun, this.sun.target, this.car)
  }
  /** Ciel physique (Preetham) + IBL préfiltrée (PMREM) — soleil réaliste ~38° de haut, après-midi à Spa. */
  buildSky() {
    const sky = new Sky(); sky.scale.setScalar(9000)
    const u = sky.material.uniforms
    u.turbidity.value = 4.5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.0035; u.mieDirectionalG.value = 0.8
    this.sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 38), THREE.MathUtils.degToRad(215))
    u.sunPosition.value.copy(this.sunDir)
    const pm = new THREE.PMREMGenerator(this.r)
    const envScene = new THREE.Scene(); const sky2 = new Sky(); sky2.scale.setScalar(1000)
    Object.assign(sky2.material.uniforms.sunPosition.value, this.sunDir)
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'] as const) sky2.material.uniforms[k].value = u[k].value
    envScene.add(sky2)
    // sol neutre pour l'IBL (sinon l'hémisphère bas est noir → reflets du dessous de caisse irréalistes)
    const ground = new THREE.Mesh(new THREE.CircleGeometry(900, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2c2e26 }))
    ground.position.y = -2; envScene.add(ground)
    this.fallbackEnv = pm.fromScene(envScene, 0.02)
    disposeTree(envScene)
    this.scene.environment = this.fallbackEnv.texture; this.scene.environmentIntensity = this.look.env * this.q.envIntensity
    this.scene.add(sky); sky.frustumCulled = false
    pm.dispose()
    this.setupSun()
  }
  private fallbackEnv: THREE.WebGLRenderTarget | null = null
  dome: SkyDome | null = null
  /** nuit : halos et lumières des lampadaires (circuits de nuit seulement) */
  night: NightLamps | null = null
  /** nuit : carte de lumière des projecteurs (chargée avant les premières tuiles), appliquée aux matériaux de chaque tuile (nightlight.ts) */
  nlmP: Promise<NightLM | null> | null = null
  /** Marina Bay : rubans de vibreurs générés depuis la géométrie de surface. */
  kerbs: THREE.Mesh | null = null
  private shadowFocus=new THREE.Vector3()
  private shadowAhead=new THREE.Vector3()
  setupSun() {
    this.sun.castShadow = true
    const s = this.sun.shadow; s.mapSize.set(this.q.shadowMap, this.q.shadowMap)
    const R = this.q.shadowRange; Object.assign(s.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 400 }); s.camera.updateProjectionMatrix()
    const P=urlQ()
    // Bias measured in shadow texels. The original 10 cm world offset
    // detached the feet of walls and cast the same penumbra at every scale.
    const texel=2*R/s.mapSize.x
    s.bias=P.has('sb')?Number(P.get('sb')):-texel*.78/(s.camera.far-s.camera.near)
    s.normalBias=P.has('snb')?Number(P.get('snb')):texel*.86
    s.radius=this.q.name==='ultra'?2.15:1.55
    if(P.get('sh')==='0')this.sun.castShadow=false
  }
  async load(game: Game, track: TrackSurface, prog: Progress) {
    // ciel photographique HDRI (CC0) ; repli : ciel physique Preetham (?sky=0 pour comparer)
    const P0 = urlQ(), n0 = (k: string, d: number) => P0.has(k) ? Number(P0.get(k)) : d
    const signal = this.lightingRequest.signal
    const sceneDir=this.circuit.sceneDir
    // Overlap small metadata requests with the sky probe and irradiance.
    const metadata=Promise.all(['tiles.json','tex/means.json','tex/ktx2.json'].map(async path=>{
      if(!TKTX && path.endsWith('ktx2.json'))return null
      try{
        const r=await fetch(sceneDir+path,{signal})
        return r.ok?await r.json():null
      }catch{return null}
    }))
    const reliefOn=!diag.safe && P0.get('relief')!=='0'
    const relief=reliefOn ? readRelief(this.circuit.id,signal).then(parseRelief) : null
    const formation=reliefOn ? readRelief('formation',signal) : null
    // Shared by both drivers of each team and the selectable player cars.
    if(this.routeAllowed && this.reflections.limit)
      void this.reflections.load(signal).catch(()=>dlog('Reflets du plateau en mode simplifié'))
    if(this.routeAllowed && P0.get('fieldAO')!=='0') this.fieldBake=loadFieldOcclusion(signal)
    const baked = this.routeAllowed ? RouteLighting.load(this.circuit.id,track,!!this.circuit.night,signal)
      .catch(e=>{dlog('Éclairage de piste indisponible · '+String(e));return null}) : null
    const recovery=this.mobile && (diag.safe || this.memTier>=2 || this.q.name==='low')
    const local=!this.routeAllowed && recovery && !P0.has('probe') && !P0.has('tprobe') &&
      P0.get('transfer')!=='0' && typeof createImageBitmap==='function' && this.r.capabilities.maxTextures>=16
      ? CompactReflections.load(this.circuit.id,track,!!this.circuit.night,signal)
        .catch(()=>{dlog('Reflets du ciel en mode de secours');return null}) : null
    const shell = this.routeAllowed && P0.get('shell')!=='0' ? loadBodyVisibility(signal) : null
    const bounce = this.routeAllowed && P0.get('volume')!=='0'
      ? Irradiance.load(this.circuit.id,!!this.circuit.night,signal,this.circuit.night?.lampColor)
        .catch(e=>{dlog('Éclairage indirect indisponible · '+String(e));return null}) : null
    prog('Préparation du ciel',.035)
    let skyOk = false
    if (P0.get('sky') !== '0') {
      try {
        const { tex, meta } = await loadSky(this.circuit.skyDir ?? './assets/sky/', false, Math.min(this.r.capabilities.getMaxAnisotropy(), 4), this.circuit.skyDir ? null : KTX /* ciel dédié (nuit) : WebP seulement, pas de .ktx2 à essayer */)
        const NT = this.circuit.night
        this.dome = new SkyDome(tex, meta, 215, n0('skyI', NT?.skyI ?? 2.64), !NT)
        { const DU = this.dome.mat.uniforms; DU.uCir.value = NT || this.q.name === 'low' ? 0 : 1; DU.uVol.value = this.q.name === 'ultra' ? 1 : 0 }   // ultra #9
        if (NT) this.dome.mat.uniforms.uSunI.value = n0('moonDisk', NT.moonDisk) // disque lunaire (même direction que la lumière directionnelle)
        this.sunDir.copy(this.dome.sunDir)
        this.scene.add(this.dome.mesh)
        this.scene.environment = this.dome.envMap(this.r, NT || P0.get('envg') === '0' ? 0x2c2e26 : 0x4a5240)
        this.scene.environmentIntensity = this.look.envH * this.q.envIntensity
        // phase 9 · perspective atmosphérique par circuit (jour) : brume chaude et poussiéreuse à Bahreïn, humide à Sepang,
        // pollution à Shanghai, brume de forêt à Spa et au Nürburgring ; densité × et teinte mêlée à la couleur du ciel
        const HZ: Record<string, [number, number, number, number, number]> = { bahrain: [1.9, 0.86, 0.74, 0.56, 0.35], sepang: [1.7, 0.80, 0.84, 0.82, 0.3], shanghai: [2.0, 0.74, 0.74, 0.72, 0.35],
          spa: [1.3, 0.78, 0.82, 0.86, 0.2], nurburgring: [1.3, 0.78, 0.82, 0.86, 0.2], hungaroring: [1.25, 0.86, 0.82, 0.72, 0.2], interlagos: [1.3, 0.8, 0.8, 0.78, 0.2] }
        const hz = !NT && P0.get('haze') !== '0' ? HZ[this.circuit.id] : undefined
        const fogC = this.dome.fogColor(); if (hz) fogC.lerp(new THREE.Color(hz[1], hz[2], hz[3]), hz[4])
        this.scene.fog = new THREE.FogExp2(fogC, n0('fog', (NT?.fog ?? 0.00032) * (hz ? hz[0] : 1)))
        if (NT && P0.get('skyline') !== '0') { const sk = SKYLINE[this.circuit.id] ?? SKYLINE.marina
          this.skyline = makeSkylineGlow(0, 0, 1300, -2, new THREE.Color(...sk.warm), new THREE.Color(...sk.cool), n0('skyline', 1), sk.az); this.scene.add(this.skyline) }
        if (!NT && (q0Name(this.q.name)) && P0.get('flare') !== '0') { this.flare = new SunFlare(); this.scene.add(this.flare.flare) }
        this.setupSun(); skyOk = true; dlog('ciel HDRI actif (soleil ' + THREE.MathUtils.radToDeg(Math.asin(this.sunDir.y)).toFixed(1) + '°)')
      } catch (e) { dlog('ciel HDRI indisponible : ' + (e as Error).message) }
    }
    if (!skyOk) this.buildSky()
    const q = this.q
    // piste PLEINE QUALITÉ pour tous les niveaux (source la plus détaillée : 1,18 M triangles, textures natives jusqu'à
    // 8192×1024, AO Cycles cuite) découpée en 13 tuiles (tools/build_track_tiles.mjs) : décor global + tuiles proches
    // chargés avant le départ, le reste en arrière-plan, du plus proche au plus loin. Textures partagées (une seule copie GPU).
    // voiture : version KTX2 (59 textures en ASTC, ~60 Mo GPU au lieu de ~235 Mo de WebP décodé) dès que KTX2 est actif
    const cu = `./assets/w11_lh2020_${q.car}.glb`, cuK = `./assets/w11_lh2020_${q.car}_ktx2.glb`
    prog('Géométrie du circuit',.115)
    const [manifest,means,compressed]=await metadata
    const man=manifest as TileManifest
    if(!man?.tiles?.length)throw new Error('Données de circuit indisponibles · '+this.circuit.name)
    this.tiles = { man, loaded: new Set(), total: man.tiles.length, bytes: 0 }
    // couleurs moyennes précalculées des textures (tools/tex_means.py) : teinte du sol sans lire les pixels (KTX2 / copie CPU libérée)
    resetGround(this.circuit.id)
    if(means)setTexMeans(means)
    if (TKTX) {
      try {
        if(!compressed)throw new Error('manifest')
        KTX_LIST = compressed
        diag.ktx = true; dlog('KTX2 actif (' + Object.keys(KTX_LIST).length + ' textures)')
      } catch {
        // Manifeste absent = textures de piste en WebP, pas absence de support KTX2.
        // Garder KTX pour la W11 et les textures communes évite un pic mémoire sur mobile.
        KTX_LIST = {}; diag.ktx = true
        dlog('ktx2.json absent → piste WebP; KTX2 voiture conservée')
      }
    }
    const pos = game.pose(this.pose).pos, d = (t: TileInfo) => t.id === 'base' ? -1e9 : Math.hypot(t.cx - pos[0], t.cz - pos[2]) - t.r
    const srt = [...man.tiles].sort((a, b) => d(a) - d(b))
    const first = srt.filter((t, i) => this.mobile ? i < 3 : (i < 4 || d(t) < NEAR_M))
    const gridIds = this.mobile && GRID_TILES[this.circuit.id]
    if (gridIds) {
      const grid = srt.filter(t => t.id === 'base' || gridIds.includes(t.id))
      if (grid.length === gridIds.length + 1 && grid.some(t => t.id !== 'base' && d(t) < NEAR_M))
        first.splice(0, first.length, ...grid)
    }
    const w = (t: TileInfo) => t.geoBytes + t.tex.reduce((a, u) => a + (man.texSizes[u] ?? 0), 0)
    const W = first.reduce((a, t) => a + w(t), 0) * 1.15
    let ft = 0, fc = 0
    const upd = () => prog('Voiture et piste',.17+.72*(Math.min(1,ft/W)*.84+fc*.16))
    const carProgress=(f:number)=>{fc=f;upd()}
    const compact=this.mobile && (q.name==='low'||leger()||this.memTier>0) && P0.get('carcap')!=='0'
    const player=(KTX && compact ? loadGLB('./cars/grid78/player.glb',carProgress,KTX)
      .catch(()=>loadGLB(cuK,carProgress,KTX)) : KTX ? loadGLB(cuK,carProgress,KTX) : loadGLB(cu,carProgress))
      .catch(e=>{
        if(!KTX)throw e
        dlog('Voiture · repli WebP '+String(e))
        return loadGLB(cu,carProgress)
      })
    // Optional scenery can take longer than the download. Observe failures
    // immediately and propagate them through the awaited Promise.all below.
    void player.catch(()=>{})
    this.track = new THREE.Group(); this.track.name = 'track'
    const an = Math.min(this.r.capabilities.getMaxAnisotropy(), q.anisotropy); this.an = an
    this.roadAn = Math.max(1,Math.min(16,this.r.capabilities.getMaxAnisotropy()))
    setTyreFiltering(this.roadAn)
    const mode66=urlQ().get('flora')
    const low=q.name==='low'
    const signage=P0.get('boards')==='0'?null:
      this.boards.load(this.circuit.id,this.roadAn,this.mobile||low,!!this.circuit.night,signal)
        .catch(e=>dlog('Panneaux du circuit indisponibles · '+String(e)))
    const paving=!diag.safe && urlQ().get('pave')!=='0' && urlQ().get(low?'grain':'asph')!=='0'
      ? loadPavement(this.circuit.id,low,this.roadAn) : null
    const use66=!urlQ().has('trees')&&!urlQ().has('trees3d')&&!diag.safe &&
      (mode66==='on'||mode66==='sector'&&this.circuit.id==='spa'||
       mode66===null && Object.hasOwn(venues,this.circuit.id))
    const forest=use66?Grove.load(this.circuit.id,q.name,q.msaa,!!this.circuit.night,mode66==='sector'?'t00':undefined)
      .catch(e=>{dlog('Végétation d’origine · '+String(e));return null}):null
    // détail gravier / herbe de près (CC0) : chargé avant les tuiles pour être appliqué dès la première ; ?det=0 pour comparer
    if (q.name !== 'low' && urlQ().get('det') !== '0') {
      try { this.detail = await loadDetail('./assets/detail/', KTX, an); dlog('détail gravier/herbe actif') } catch (e) { dlog('détail indisponible : ' + (e as Error).message) }
    }
    // arbres 3D (Blender) : chargés avant les tuiles ; ?trees3d=0 pour garder les cartes d'origine
    if (q.name !== 'low' && urlQ().get('trees3d') === '1' && TREE_MIX[this.circuit.id] !== undefined) {
      try { this.treeKit = await loadTreeKit('./assets/trees/trees_w11.glb', this.q.msaa, u => loadGLB(u, () => {})); dlog('arbres 3D actifs') } catch (e) { dlog('arbres 3D indisponibles : ' + (e as Error).message) }
    }
    // asphalte 2.0 : grain PBR + état de piste de la physique envoyé au GPU ; chargé avant les tuiles pour être appliqué dès la première
    this.surf = track
    // Fetch during sky preparation, but charge only time actually waiting
    // for the maps. A long first PMREM compilation can block bitmap callbacks.
    const deadline = setTimeout(()=>this.lightingRequest.abort(),6000)
    const [volume,route,bodyData,maps,reliefData,contactData,,compactLight] = await Promise.all([bounce,baked,shell,paving,relief,formation,this.fieldBake,local,signage])
      .finally(()=>clearTimeout(deadline))
    if (this.disposed || this.contextLost) {
      compactLight?.dispose()
      maps?.dispose()
      volume?.dispose()
      route?.dispose()
      return
    }
    this.irradiance = volume
    this.paving=maps
    this.routeLight = route
    this.compactReflections=compactLight
    if (route) roadSampler(route.uniforms.uFinish57.value,this.roadAn)
    this.relief=reliefData
    this.footprintData=contactData
    this.routeLight?.prepareWet(game.env.wetness,this.fxLevel)
    if (this.routeLight) dlog('Éclairage de piste · '+this.routeLight.uniforms.uRoute57.value.y+' panoramas')
    if (q.name === 'low' && urlQ().get('grain') !== '0') {
      this.grain47 = mobileGrain()
      roadSampler(this.grain47,this.roadAn)
      this.trkState = new TrackState(game.env, s2 => game.track.centre(s2))
    }
    if (q.name !== 'low' && urlQ().get('asph') !== '0') {
      try { this.asph = await loadAsphalt('./assets/asphalt/', KTX, this.roadAn, q.name); this.trkState = new TrackState(game.env, s2 => game.track.centre(s2)); dlog(`asphalte 2.0 actif (${this.asph.format}, état de piste ${this.trkState.NS}×26)`) } catch (e) { dlog('asphalte 2.0 indisponible : ' + (e as Error).message) }
    }
    if (this.circuit.night && this.circuit.optionalAssets.lightmap !== false) this.nlmP = loadNightLM(this.circuit.trackDir)
    if(forest){
      this.flora=await forest
      if(this.flora){
        if(this.disposed){this.flora.dispose();this.flora=null;return}
        if (!this.circuit.night && urlQ().get('clouds')!=='0')
          this.flora.group.traverse(o=>{if(o instanceof THREE.Mesh)applyCloudShadow(o.material)})
        this.scene.add(this.flora.group)
        this.trees3d=this.flora.stats.sites
      }
    }
    this.memLog('avant chargement')
    const [cg] = await Promise.all([player,
      // tuiles du départ : 2 à la fois sur mobile (pic de mémoire = décodage + envoi GPU simultanés ; c'était une cause des plantages
      // qui affichent « Qualité réduite »), toutes en parallèle sur ordinateur
      (async () => { const lim = this.mobile ? (this.memTier || leger() ? 1 : 2) : Math.min(5,first.length), queue = first.slice()
        await Promise.all(Array.from({ length: Math.min(lim, queue.length) }, async () => { for (let t = queue.shift(); t; t = queue.shift()) { await this.loadTile(t); ft += w(t); upd() } })) })()])
    // v41 : téléphone → textures de la voiture du joueur plafonnées à 1024 px (4 × 2048² compressées = 21 Mo → 5 Mo ; casque idem)
    if (compact) await capModelTextures(cg.scene, 1024)
    prog('Préparation des décors', .91)
    this.memLog('piste + voiture analysées')
    this.tilesAtStart = this.tiles.loaded.size
    this.scene.add(this.track)
    if (this.circuit.id === 'imola' || this.circuit.id === 'interlagos') this.track.add(gridPaint(track, this.circuit.id === 'imola' ? 'emi' : 'bra'))
    // Marina Bay : les vibreurs générés ont une géométrie séparée, mais partagent la grille physique surface.bin.
    // circuits-fix : Barcelone aussi (sorties de virage sans vibreur dans le modèle : virages 1, 2, 3 — fin du secteur 1 —, 4, 5, 6, 10, 14, 15)
    if ((this.circuit.id === 'marina' || this.circuit.id === 'barcelona') && this.surf) {
      const kd = await loadKerbs(this.circuit.trackDir + 'kerbs.json')
      if (kd) {
        this.kerbs = buildKerbs(kd, this.surf, this.circuit.night ? 0.55 : 0.04)
        if (this.kerbs) { this.scene.add(this.kerbs); dlog(`vibreurs générés : ${kd.seg.length} segments`) }
        else dlog('vibreurs ignorés : kerbs.json ne correspond pas à surface.json')
      }
    }
    // gomme « marbles » hors trajectoire, générée depuis la grille physique
    if (this.surf) {
      try { const e = buildTrackEdge(this.surf, this.circuit.id); if (e) { this.scene.add(e); this.edge = e } } catch (er) { dlog('bords de piste : ' + (er as Error).message) }
    }
    // nuit : halos des lampadaires + quelques lumières réelles réaffectées aux lampadaires voisins (nombre FIXE → pas de recompilation des shaders) ; ?lamps=0 pour comparer
    if (this.circuit.night && P0.get('lamps') !== '0') {
      const ld = await loadLamps(this.circuit.trackDir + 'lamps.json')
      if (ld) { this.night = new NightLamps(ld, this.circuit.night, q.name === 'low' ? 1 : this.mobile ? 3 : 6); this.scene.add(this.night.group); dlog(`lampadaires : ${this.night.n} sources, ${this.night.lights.length} lumières`) }
    }
    const bodyCount = bodyData ? bindBodyVisibility(cg,bodyData) : 0
    if (bodyCount) dlog('Visibilité carrosserie · '+bodyCount+' sommets')
    this.rig = new CarRig(cg, an); this.w11G = cg; this.w11Rig = this.rig
    if(bodyCount) this.rig.root.traverse(o=>{
      const mesh=o as THREE.Mesh
      if(mesh.isMesh && mesh.geometry.hasAttribute('bodyCone58')){
        for(const m of [mesh.material].flat())shadeBodyVisibility(m as THREE.MeshStandardMaterial)
      }
    })
    this.car.add(this.rig.root)
    this.contactPatch=playerShadow(footprint(contactData,'w11')??blobTex())
    this.car.add(this.contactPatch)
    // reflets réels de l'environnement sur la voiture (sonde cube dynamique), sinon IBL du ciel seul
    const P = urlQ()
    // WebKit (Safari, donc tout navigateur iPhone) : la sonde cube filtrée PMREM rend la carrosserie NOIRE (vu dans
    // Playwright WebKit, cause interne non trouvée) → reflets de l'IBL du ciel HDRI, propres. ?probe=128 pour forcer.
    const webkit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Firefox|Edg\//.test(navigator.userAgent)
    const hdr = this.r.extensions.has('EXT_color_buffer_float') || this.r.extensions.has('EXT_color_buffer_half_float')
    this.useRouteCar = !!this.routeLight && (q.name !== 'ultra' || webkit || !hdr || P.get('transfer')==='full')
      && !P.has('probe') && !P.has('tprobe')
    const requested = this.useRouteCar ? 0 : P.has('probe') ? Number(P.get('probe')) : webkit || recovery ? 0 : q.probe
    const ps = hdr && requested >= 16 && P.get('tprobe') !== '1' ? Math.min(256, requested) : 0
    this.probeSize = ps
    // Safari / iPhone (sonde dynamique coupée) : sondes fixes le long de la piste (trackProbes.ts)
    const tp = P.get('tprobe')
    if (!this.useRouteCar && this.surf && (tp === '1' || (!recovery && ps === 0 && tp !== '0'))) { this.tprobes = new TrackProbes(this.surf, 1.05 / Math.max(0.05, this.scene.environmentIntensity || 1)) }
    this.patchProbes(this.rig.root)

    this.cgOff.set(game.car.cg[0], game.car.cg[1], game.car.cg[2])
    this.cams = new CameraRig(innerWidth / innerHeight, q.drawDistance, track)
    this.fx = new Effects(q.particles); this.scene.add(this.fx.group)
    this.carSpray = new CarSpray(q.particles * 6, track); this.scene.add(this.carSpray.group) // embruns de pluie et feux arrière des IA / joueur
    this.mirrors = new Mirrors(this.r); this.scene.add(this.mirrors.group)
    this.mirrorPass = { begin: (h, fov) => { const k = h / (2 * Math.tan(fov * Math.PI / 360)) / 0.9; this.fx.setScale(k); this.carSpray?.setScale(k) }, end: () => { this.fx.setScale(this.fxH); this.carSpray?.setScale(this.fxH) } }
    this.skid = new SkidMarks(this.mobile || q.name==='low' ? 4096 : 6000); this.rain = new RainStreaks(q.name==='ultra'?7400:q.name==='high'?5400:q.name==='medium'?3800:2850,!!this.circuit.night); this.drops = new LensDrops(); this.debrisV = new DebrisView()
    this.scene.add(this.skid.mesh, this.rain.mesh, this.debrisV.group)
    this.rig.onPartLost = (_w, p) => { for (let i = 0; i < 4; i++) this.fx.spark([p.x, p.y, p.z], game.car.vel, 2) }
    // herbe 3D en bord de piste (pas en qualité basse ; ?grass=0 pour comparer)
    if (q.name !== 'low' && urlQ().get('grass') !== '0') {
      const gm = this.circuit.optionalAssets.grassmask
        ? await fetch(this.circuit.trackDir + 'grassmask.bin').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null)
        : null
      // ultra : herbe 3D plus dense (×1,6) et plus loin (42 m) : les brins masquent le sol vu en rasant
      const ultra = q.name === 'ultra'
      if (gm || this.circuit.id === 'silverstone') {
        this.grass = new Grass(track, gm, ultra ? 1.6 : 1, ultra ? 28000 : 14000, ultra ? 42 : 34, this.detail?.tex.grass ?? null, this.flora?venues[this.circuit.id].ground:undefined, this.flora?.wind)
        this.scene.add(this.grass.mesh)
        dlog(`herbe 3D : ${this.grass.n} touffes (fenêtre ≤ ${this.grass.cap})`)
      }
    }
    // public des tribunes (toutes qualités : ≤ 36 triangles par personne près, 4 loin)
    if (this.circuit.optionalAssets.crowd && urlQ().get('crowd') !== '0') {
      const more = ['barcelona','montreal','shanghai','sepang','marina','yas'].includes(this.circuit.id)
      const [cb,rows] = await Promise.all([
        fetch(this.circuit.trackDir + 'crowd.bin').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null),
        more ? fetch(this.circuit.trackDir + 'stands65.json').then(r=>r.ok?r.json():[]).catch(()=>[]) : []
      ])
      if (cb) { this.crowd = new Crowd(cb, this.circuit.id, this.mobile, rows, recovery); this.scene.add(this.crowd.group); dlog(`public : ${this.crowd.chunks.length} blocs`) }
    }
    // mobile : démarrage SANS composeur (cibles HalfFloat MSAA), sans sonde cube, ombre 1024 → upgrade() après stabilité
    // qualité complète dès le départ, mobile compris (composeur MSAA, ombre pleine, sonde) : le « démarrage léger »
    // rendait sans anticrénelage ni effets sur iPhone. La mémoire reste ≈ 200 Mo grâce aux textures ASTC.
    this.directWeather?.bind(this.scene)
    this.setupPost(); this.upgraded = true
    this.resize()
    // compile tous les shaders avant la première image (évite les saccades au premier virage)
    prog('Préparation de l’image', 1)
    this.syncCar(game, 0)
    this.cams.update(this.car, this.rig.eye, this.rig.tcam, 0, 0.016, 0, 0)
    await this.r.compileAsync(this.scene, this.cams.cam)
    if (ps > 0) this.attachProbe(ps)
    this.memLog('shaders compilés')
  }
  /** mobile : montée en qualité progressive une fois le jeu démarré et stable (composeur → ombre → sonde). */
  upgraded = false
  async upgrade() {
    if (this.upgraded || !this.mobile) return
    this.upgraded = true
    const q = this.q, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
    if (q.bloom || q.gtao) { this.setupPost(); this.resize(); const f = this.fxLevel; this.fxLevel = -1; this.setFx(f); this.memLog('qualité ↑ effets (composeur)'); await wait(1500) }
    const s = this.sun.shadow; if (s.mapSize.x !== q.shadowMap && this.fxLevel < 3) { s.mapSize.set(q.shadowMap, q.shadowMap); s.map?.dispose(); s.map = null; this.memLog('qualité ↑ ombre ' + q.shadowMap); await wait(1500) }
    if (this.probeSize > 0 && this.rig && !this.probe) {
      this.attachProbe(this.probeSize)
      this.memLog('qualité ↑ reflets sonde ' + this.probeSize)
    }
  }
  private bindCarEnvironment() {
    if (!this.rig) return
    this.routeLight?.setStudio(this.show.active)
    this.compactReflections?.setStudio(this.show.active)
    this.tprobes?.setStudio(this.show.active)
    const env = this.show.active ? null : this.probe?.texture ?? null
    const intensity = this.look.env * this.q.envIntensity
    const balanced = urlQ().get('balance') !== '0'
    this.rig.root.traverse(o => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      for (const mat of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) {
        if (!('envMap' in mat) || mat.envMap === env) continue
        mat.envMap = env
        mat.envMapIntensity = env ? intensity * (balanced ? probeGain(mat.name) : 1) : 1
        mat.needsUpdate = true
      }
    })
  }
  attachProbe(size: number) {
    if (!this.rig) return
    const probe = new ReflectionProbe(size, this.q.probeEvery)
    this.probe = probe
    probe.onReady = () => this.bindCarEnvironment()
    probe.onFail = reason => {
      dlog('reflets du ciel · ' + reason)
      this.probe = null
      this.bindCarEnvironment()
      probe.dispose()
    }
  }
  /** estimation mémoire GPU des objets dans la scène (textures uniques par source, géométries, cibles, ombre). */
  gpuEstimate() {
    const src = new Set<unknown>(), geos = new Set<THREE.BufferGeometry>(); let tex = 0, geo = 0
    this.scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      if (!geos.has(m.geometry)) { geos.add(m.geometry); for (const a of Object.values(m.geometry.attributes)) geo += (a as THREE.BufferAttribute).array?.byteLength ?? 0; geo += m.geometry.index?.array.byteLength ?? 0 }
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as unknown as Record<string, unknown>[]) for (const v of Object.values(mt)) {
        const t = v as THREE.Texture; if (!t || !(t as THREE.Texture).isTexture || t.isRenderTargetTexture || src.has(t.source)) continue; src.add(t.source); tex += texBytes(t) } })
    tex += this.routeLight?.bytes ?? 0
    tex += this.compactReflections?.bytes ?? 0
    tex += this.irradiance?.bytes ?? 0
    tex += this.reflections.bytes
    tex += this.flora?.auxiliaryBytes ?? 0
    if(this.paving)tex+=texBytes(this.paving.road)+(this.paving.gravel?texBytes(this.paving.gravel):0)
    const c = this.canvas, px = c.width * c.height
    const canvasBytes = px * 8 * Math.max(1,this.canvasSamples)
    const rt = canvasBytes + (this.directResolve?.bytes ?? 0) + (this.history?.bytes ?? 0) + (this.composer ? px * 8 + px * 12 * (1+this.mainSamples) + (this.gtao ? this.gtao.width * this.gtao.height * 28 : 0) + (this.bloom ? px * 7.3 : 0) : 0)
    const sh = this.sun.shadow.mapSize.x ** 2 * 4, probe = (this.probe?.bytes ?? 0) + (this.tprobes?.bytes() ?? 0)
    const targets = rt + (this.planar?.bytes ?? 0) + (this.mirrors?.bytes ?? 0)
    return { tex, geo, rt: targets, sh: sh + probe, total: tex + geo + targets + sh + probe }
  }
  private memLogT = 0
  memLog(lbl: string) {
    // en jeu, une tuile qui entre ou sort ne doit pas relancer un parcours complet de la scène (pic d'image au pire moment) : au plus une estimation toutes les 20 s
    if (this.cams && lbl.startsWith('tuile ')) { const now = performance.now(); if (now - this.memLogT < 20000) return; this.memLogT = now }
    const m = this.r.info.memory, e = this.gpuEstimate(), M = (b: number) => (b / 1048576).toFixed(0)
    dlog(`${lbl} · GPU ≈ ${M(e.total)} Mo (tex ${M(e.tex)}, géo ${M(e.geo)}, cibles ${M(e.rt)}, ombre ${M(e.sh)}) · info.memory géo ${m.geometries} tex ${m.textures} · tuile ${this.lastTile}`)
    diag.gpu = e
  }
  /** charge une tuile, applique corrections d'albédo, AO cuite et ombres, précompile ses shaders puis l'ajoute. */
  async loadTile(t: TileInfo, lod = false) {
    // photoréalisme 5 · tuile à éclairage précalculé (lightmap Cycles sur UV2) : géométrie dépliée t??_lm.gltf + lm/t??_lm.ktx2
    const useLM0 = !lod && !this.circuit.night && (LM_TILES[this.circuit.id] ?? []).includes(t.id)
    if (useLM0 && urlQ().get('lm') !== '0') { this.lmU ??= lmUniforms(); this.lmLoad(t.id) }
    const ld = tileLoader(this.circuit.sceneDir, this.cacheNamespace), base = this.circuit.sceneDir + (lod ? t.file.replace('.gltf', '_lod.gltf') : t.file)
    let useLM = useLM0
    const lmUrl = this.circuit.sceneDir + t.file.replace('.gltf', '_lm.gltf')
    // 2 essais sur la géométrie _lm : le déploiement ne publie plus la tuile d'origine en double pour ces tuiles
    const g = useLM ? await ld.loadAsync(lmUrl).catch(() => ld.loadAsync(lmUrl)).catch(() => { useLM = false; dlog('lightmap ' + t.id + ' absente : tuile d’origine'); return ld.loadAsync(base) }) : await ld.loadAsync(base)
    const root = g.scene, q = this.q, an = this.an, cid = this.circuit.id
    if (this.disposed || this.contextLost) { disposeTree(root); return }
    // Full and reduced tiles reference one persistent set of world-space
    // anchors. Detach just the verified card meshes before the AO passes.
    if(this.flora){
      const cards: THREE.Mesh[]=[]
      root.traverse(o=>{
        const m=o as THREE.Mesh
        if(m.isMesh&&!Array.isArray(m.material)&&this.flora!.replaces(t.id,m.material.name))cards.push(m)
      })
      for(const m of cards){
        if(m.children.length)m.visible=false
        else m.removeFromParent()
      }
    }
    // v41 : téléphone → textures de piste plafonnées à 2048 px (asphalte 4096² = 21 Mo → 5 Mo)
    // v43 : téléphone → toujours un plafond de SURFACE (2048² px : 4096² → 2048², bandes 8192×1024 → 4096×512, pas de flou sur les bandes) ;
    // mode allégé → plafond sur la plus grande dimension (2048)
    if (this.mobile && lite() && urlQ().get('trackcap') !== '0') root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || !m.material) return
      for (const mt of [m.material].flat() as unknown as Record<string, unknown>[]) for (const v of Object.values(mt)) { const t = v as THREE.Texture; if (t && t.isTexture) { capMips(t, leger() || this.memTier ? 1024 : this.q.name==='low' ? 1536 : 2048, true) } } })
    const tsh = urlQ().get('tsh') !== '0'
    root.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.matrixAutoUpdate = false; m.updateMatrix()
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) {
        const s = mt as THREE.MeshPhysicalMaterial
        if(s.isMeshStandardMaterial) linearMaps(s)
        const surface = roadTextureRole(s) || (s.isMeshStandardMaterial && asphaltKind(s.name,cid))
        for(const tex of [s.map,s.normalMap,s.roughnessMap,s.metalnessMap,s.aoMap,s.alphaMap,s.bumpMap,s.clearcoatNormalMap,s.clearcoatRoughnessMap]){
          if(!tex || tex.userData.cpuFreed)continue
          if(surface) roadSampler(tex,this.roadAn)
          else if(s.userData.w11_class==='barrier'||s.userData.w11_class==='building'||s.userData.w11_class==='banner'||/^(buildings?|concrete-barrie|grail|guardrail|grandstand|hotel|sponsor|advert|banner|billboard)/i.test(s.name))
            tex.anisotropy=Math.max(tex.anisotropy,Math.min(this.roadAn,q.name==='low'?8:16))
          else if(tex.anisotropy<an) tex.anisotropy=an
        }
        // correction d'albédo PBR : textures d'asphalte trop claires (moy. sRGB 180 ≈ 0,46 linéaire ; asphalte réel ≈ 0,08–0,15)
        const matName = s.name.replace(/\.\d+$/, '')
        const fix = this.circuit.id === 'nurburgring' ? (NURBURGRING_ALBEDO_FIX[matName] ?? ALBEDO_FIX[matName]) : ALBEDO_FIX[matName]
        if (fix && !s.userData.fixed) { s.userData.fixed = true; s.color.multiplyScalar(fix[0]); if ('specularIntensity' in s) s.specularIntensity = Math.min(s.specularIntensity ?? 1, Math.max(fix[1], FRESNEL_FLOOR[q.name] ?? 0.5)) }   // plan PBR 4 : plus de plafond à 0,3 → reflet rasant (Fresnel) de l'asphalte
        // vibreurs / lignes / gomme : priorité de profondeur (sinon ils disparaissent au loin, surtout de nuit) ; Spa (référence) inchangé
        if(cid==='interlagos' && s.userData.w11_src==='rmbla.004 M94')removeSurveyCube(m)
        if(s.isMeshStandardMaterial)restoreRoadside(s,cid)
        if(cid==='redbull' && s.isMeshStandardMaterial && s.name==='Acuredbullring1051Mtl.003_90')meadowCards(s,q.msaa)
        if (cid !== 'spa') applyDecalOffset(s)
        if (s.isMeshStandardMaterial && cid !== 'spa') fixAccidentalMetal(s)   // grillages au fond noir opaque, panneaux M82 (Interlagos)
      }
      // ombres portées : tout sur Ultra ; sur Haute, bâtiments / murs / tribunes compacts seulement (trackFixes.ts, ?tsh=0 pour comparer)
      m.receiveShadow = !lod
      const compact = (m.geometry.index?.count ?? m.geometry.attributes.position.count) < 12000
      const smallBuilding = q.name==='low' && (m.geometry.index?.count??m.geometry.attributes.position.count)<24000 && !Array.isArray(m.material)
        && /building|house|hotel|grandstand|garage|gstand|tribune|^box\d/i.test(m.material.userData.w11_class || m.material.name)
      const caster = q.name==='high' || (q.name==='medium' && compact) || smallBuilding
      const source=Array.isArray(m.material)?m.material[0]:m.material
      const clipped=source?.userData
      m.castShadow = !lod && tsh && !clipped?.catchFence && !clipped?.luma && !clipped?.clipTall &&
        (q.name==='ultra' || (caster && wantsCastShadow(m)))
    })
    // arbres : normales sphériques, alpha-to-coverage affûté, vent, translucidité (src/render/trees.ts) ; ?trees=0 pour comparer
    const treesToPlant: THREE.Mesh[] = [], strictT = new Set<THREE.Mesh>()
    // décalques plats mal nommés « bushesB » (traces noires de Barcelone) : masqués même avec les arbres d'origine
    if (urlQ().get('flatbush') !== '1') root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      const mt = m.material as THREE.MeshStandardMaterial; if (!TREE_RE.test(mt.name || '')) return; const nr = m.geometry.getAttribute('normal'); if (!nr) return
      let up = 0; const st = Math.max(1, Math.floor(nr.count / 400)); for (let i = 0; i < nr.count; i += st) if (Math.abs(nr.getY(i)) > 0.85) up++
      if (up / Math.ceil(nr.count / st) > 0.85) m.visible = false })
    if (ORIGtrees()) root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || !m.visible) return
      const nm = (m.name || '') + ' ' + (o.parent?.name || ''), mt = m.material as THREE.MeshStandardMaterial
      if (!TreesOrig.TREE_RE.test(mt.name || '') && !TreesOrig.TREE_RE.test(nm)) return
      TreesOrig.prepTreeGeometry(m.geometry, /bush/i.test(mt.name)); TreesOrig.prepTreeMaterial(mt, this.q.msaa); mt.userData.treeOrig = true
      if (m.castShadow) { m.customDepthMaterial = this.treeShadows.depth; m.customDistanceMaterial = this.treeShadows.distance }
    })
    if (P0trees()) root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      const nm = (m.name || '') + ' ' + (o.parent?.name || ''), mt = m.material as THREE.MeshStandardMaterial
      // décalque plat mal nommé « bushesB » (Barcelone : traces de pneus noires MOTOROLA_66/67, albédo 0, alpha MASK) : rendu en
      // taches noires dures sur la piste (capture de Baillo) → masqué. ?flatbush=1 pour comparer
      if (TREE_RE.test(mt.name || '') && urlQ().get('flatbush') !== '1') { const nr = m.geometry.getAttribute('normal')
        // couché au sol : ≥ 85 % des normales vers le haut (une carte d'arbre est verticale) — le relief de la piste rend la boîte haute
        if (nr) { let up = 0; const st = Math.max(1, Math.floor(nr.count / 400)); for (let i = 0; i < nr.count; i += st) if (Math.abs(nr.getY(i)) > 0.85) up++
          if (up / Math.ceil(nr.count / st) > 0.85) { m.visible = false; return } } }
      if (!TREE_RE.test(mt.name || '') && !TREE_RE.test(nm)) {
        if (this.treeKit && isClassTree(mt, this.circuit.id)) { prepTreeGeometry(m.geometry, false, true); treesToPlant.push(m); strictT.add(m) }
        return }
      prepTreeGeometry(m.geometry, /bush/i.test(mt.name)); prepTreeMaterial(mt, this.q.msaa)
      if (this.treeKit && !/bush/i.test(mt.name)) treesToPlant.push(m) })
    // tuiles proches : 3D < 150 m puis imposteurs ; tuiles LOD lointaines : imposteurs seuls (plus aucune ancienne carte d'arbre)
    const allow = P0trees() && urlQ().get('tclear') === '1' ? this.treeAllow() : undefined
    for (const m of treesToPlant) this.trees3d += plantTrees(m, this.treeKit!, TREE_MIX[this.circuit.id] ?? { broad: 1 }, { strict: strictT.has(m), farOnly: lod, root, allow })
    if (this.treeKit && treesToPlant.length) finishTreeBatch(root, this.treeKit, lod)
    // AO précalculée Cycles (COLOR_0) → éclairage indirect ; ?bao=0 pour comparer sans
    const P = urlQ(), n = (k: string, d: number) => P.has(k) ? Number(P.get(k)) : d
    if (P.get('bao') !== '0') {
      const r = applyBakedAO(root, { strength: n('aok', BAKED_AO_DEFAULT.strength), ground: n('aog', BAKED_AO_DEFAULT.ground), direct: n('aod', BAKED_AO_DEFAULT.direct), floor: n('aof', BAKED_AO_DEFAULT.floor) })
      this.bakedAO = { meshes: (this.bakedAO?.meshes ?? 0) + r.meshes, materials: (this.bakedAO?.materials ?? 0) + r.materials }
    } else stripBakedAO(root)
    // phase 10 · rôles des sols lus dans la physique (?groles=0 pour comparer), puis teinte calibrée par circuit
    const gRoles = this.surf && P.get('groles') !== '0'
    if (gRoles && !lod) classifyGround(root, this.surf!, this.circuit.id)
    root.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      for (const mt of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!(mt instanceof THREE.MeshStandardMaterial)) continue
        if (gRoles) tintGround(mt, this.circuit.id)
        finishGround(mt, this.circuit.id)
        finishArchitecture(mt, this.circuit.id)
        if (this.paving && (this.grain47 || this.asph)) preparePavement(mt, this.circuit.id)
        if (this.grain47) applyMobileGround(mt, this.circuit.id, this.grain47, this.paving)
      }
    })
    if (this.grain47 && this.surf) annotateSD(root, this.surf, this.circuit.id)
    if (this.detail && !lod) { const det = this.detail, cidD = gRoles ? this.circuit.id : undefined; root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) applyDetail(mt as THREE.MeshStandardMaterial, det, cidD, !!gRoles && !GROUND_KEEP.has(this.circuit.id)) }) }
    if (this.asph && this.surf) { // coordonnées de piste (s, d) par sommet de route, puis shader d'asphalte 2.0 (aussi sur les tuiles LOD : mêmes matériaux partagés)
      annotateSD(root, this.surf, this.circuit.id)
      root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) if ((mt as THREE.MeshStandardMaterial).isMeshStandardMaterial) applyAsphalt(mt as THREE.MeshStandardMaterial, this.circuit.id, this.paving) })
    }
    root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) if ((mt as THREE.MeshStandardMaterial).isMeshStandardMaterial) { finishStructure(mt as THREE.MeshStandardMaterial); applyWet(mt as THREE.MeshStandardMaterial); if (this.q.name !== 'low' || mt.userData.finish52 || mt.userData.finish || mt.userData.mobileGround) applyWetGeneric(mt as THREE.MeshStandardMaterial) } })
    hookTimeTower(root, this.circuit.id, this.circuit.sceneDir)
    // revêtements hors piste (allées de service derrière les rails, paddock) : la texture d'origine est un gris très sombre et uniforme
    // qui se lit comme un trou entre l'herbe et les tribunes (Red Bull Ring, capture 1 de Baillo) → même clarté que l'asphalte de la piste
    { const k = OFFPAVE[this.circuit.id]; if (k && P.get('offpave') !== '0') root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
        if (!mt.isMeshStandardMaterial || mt.userData.offpave || mt.userData.w11_class !== 'road' ||
          mt.userData.mobileGround==='track' || mt.userData.asph || mt.userData.pavement67) continue
        mt.userData.offpave = true; mt.color.multiplyScalar(k); const o = mt.userData.w11o; if (o) { o.r *= k; o.g *= k; o.b *= k } } }) }
    // béton gris clair rendu trop sombre (muret sous la tribune de la ligne droite, RBR) : même mécanisme, par nom de matériau
    { const W = WALLK[this.circuit.id]; if (W && P.get('offpave') !== '0') root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
        if (!mt.isMeshStandardMaterial || mt.userData.wallk) continue; const hit = W.find(([re]) => re.test(mt.name || '')); if (!hit) continue
        mt.userData.wallk = true; mt.color.multiplyScalar(hit[1]); const o = mt.userData.w11o; if (o) { o.r *= hit[1]; o.g *= hit[1]; o.b *= hit[1] } } }) }
    root.updateMatrixWorld(true)
    // grillages au fond opaque, panneaux M82, écran M68 (Interlagos) : APRÈS l'AO cuite, qui remplace onBeforeCompile au lieu de l'enchaîner
    root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; const mt = m.material as THREE.MeshStandardMaterial
      if (mt.isMeshStandardMaterial && (applyLumaCutout(mt, cid, q.msaa) || applyCatchFence(mt, cid, q.msaa))) m.castShadow = false
      if (mt.isMeshStandardMaterial) wireCoverage(mt,q.msaa)
      clipTall(m, cid, this.surf); if (mt.isMeshStandardMaterial) clipWaterInTunnel(mt, this.surf?.tunnel) })
    if (urlQ().get('weather') !== '0') root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) if ((mt as THREE.MeshStandardMaterial).isMeshStandardMaterial) applyWeathering(mt as THREE.MeshStandardMaterial, brightAlbedo(cid, mt.name)) })
    if (!this.circuit.night && urlQ().get('clouds') !== '0') root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) if ((mt as THREE.MeshStandardMaterial).isMeshStandardMaterial) applyCloudShadow(mt as THREE.MeshStandardMaterial) })
    if (urlQ().get('glass') !== '0') root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) if ((mt as THREE.MeshStandardMaterial).isMeshStandardMaterial) applyGlass(mt as THREE.MeshStandardMaterial, cid) })
    if (this.nlmP) { const nlm = await this.nlmP; if (nlm) applyNightTile(root, nlm, this.surf ?? null, this.circuit.id === 'yas') }   // nuit : lightmap d'émission; vibreurs rayés Marina uniquement
    if (useLM && this.lmU && urlQ().get('lm') !== '0') { const e = this.lmTiles.get(t.id)!, r = applyLightmap(root, e.U); this.lmStat = { tiles: this.lmTiles.size, meshes: (this.lmStat?.meshes ?? 0) + r.meshes, materials: (this.lmStat?.materials ?? 0) + r.materials }; dlog(`lightmap ${t.id} : ${r.meshes} maillages, ${r.materials} matériaux`) }
    if(!lod && this.relief) this.reliefVertices+=bindRelief(g,t.id,this.relief)
    const light = this.routeLight
    root.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      for (const mat of [m.material].flat()) {
        if (m.geometry.hasAttribute('aSD')) light?.patch(mat as THREE.MeshStandardMaterial,true)
        if(mat.userData.foot74)facadeBase(m)
        light?.patchStructure(mat as THREE.MeshStandardMaterial)
        this.irradiance?.patch(mat as THREE.MeshStandardMaterial)
        // r187 EON diffuse on coarse substrates. Keep the compact Lambert
        // path on phones, and respect authored maps and layered sign paint.
        const p=mat as THREE.MeshPhysicalMaterial
        bindPitSignal(p,cid,t.id,this.pitOpen)
        const road=p.userData.mobileGround || p.userData.asph
        // The sky alone has no local occlusion from buildings and trees.
        // Compensate for that extra sky energy on the fallback material.
        if(!light && road==='track' && p.isMeshPhysicalMaterial && !p.specularIntensityMap)
          p.specularIntensity=Math.max(p.specularIntensity,.55)
        // Keep texture headroom for lightmapped and multi-map GLTFs on
        // 16-unit GPUs. Reuse the live print and let closer cars occlude it.
        if(road==='track' && this.boards.print && !diag.safe && P.get('gantry')!=='0'){
          const extra=Number(!!p.normalMap)+Number(!!p.roughnessMap)+Number(!!p.metalnessMap)+
            Number(!!p.emissiveMap)+Number(!!p.aoMap)+Number(!!p.lightMap)+Number(!!p.userData.lm)
          if(this.r.capabilities.maxTextures>=15+extra+Number(!p.userData.mobileGround))
            this.boards.lighting.patch(p,this.boards.print,!!p.userData.mobileGround,!!this.circuit.night,cid==='interlagos')
        }
        if(this.routeAllowed && P.get('carImages')!=='0'){
          if(road==='track' && (q.name==='low'||q.name==='medium'||(this.mobile && q.name==='high')))
            this.reflections.patchReceiver(p,p.userData.mobileGround?'compact':'road')
          else if(p.userData.finish52==='glass'||p.userData.finish52==='suite')
            this.reflections.patchReceiver(p,'window')
        }
        if(road==='track'||road==='pit'||road==='kerb')
          roadLight(p,this.look.envH*this.q.envIntensity,!!this.circuit.night)
        if(this.flora&&p.isMeshStandardMaterial&&modeTerrain(p,cid)){
          this.flora.ground(p,cid==='redbull'&&/_(30|93)$/.test(p.name))
        }
        if(!this.mobile && (q.name==='high'||q.name==='ultra') && p.isMeshPhysicalMaterial &&
          !p.diffuseRoughnessMap && !p.transparent && P.get('eon')!=='0'){
          const u=p.userData
          const role=u.route57 || u.detail || u.finish52 || u.w11_class
          if(role==='track')p.diffuseRoughness=.46
          else if(role==='gravel' || role==='concrete' || role==='stone')p.diffuseRoughness=.61
          else if(role==='kerb')p.diffuseRoughness=.27
        }
      }
    })
    if(!lod && !diag.safe)windowFrames(root,cid,tsh && (q.name==='high'||q.name==='ultra'))
    this.boards.attach(root,t.id)
    this.directWeather?.bind(root)
    root.name = 'tile_' + t.id + (lod ? '_lod' : '')
    root.updateMatrixWorld(true)
    if (this.cams) { // streaming en jeu : shaders compilés et textures envoyées au GPU avant l'ajout (pas de saccade visible)
      await this.r.compileAsync(root, this.cams.cam, this.scene)
      const texs = new Set<THREE.Texture>()
      root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
        for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap'] as const) if (mt[k]) texs.add(mt[k]!) })
      // envoi au GPU étalé : une grosse texture d'un coup = un pic d'image ; on travaille ~4 ms puis on rend la main (les images continuent d'être dessinées)
      let tu = performance.now()
      for (const tx of texs) {
        if(this.disposed || this.contextLost){disposeTree(root);return}
        this.r.initTexture(tx)
        if (performance.now() - tu > (this.mobile?2:4)) {
          await new Promise<void>(res => setTimeout(res,0))
          tu=performance.now()
        }
      }
      this.freeUploaded(root)
    }
    if (this.disposed || this.contextLost) { disposeTree(root); return }
    this.swapPlaceholders(root)
    this.track!.add(root)
    this.onTile?.(root)
    if (this.tightCull) this.trackVisibility.register(root)
    if (lod) this.lodIn.set(t.id, root); else { this.tiles!.loaded.add(t.id); this.tiles!.bytes += t.geoBytes }
    this.lastTile = t.id + (lod ? ' (LOD)' : '')
    if (this.cams) this.memLog('tuile ' + this.lastTile + ' ajoutée')
  }
  /** libère la copie CPU des textures de piste/voiture déjà envoyées au GPU (version à jour), voir KEEP_CPU */
  freeUploaded(root: THREE.Object3D = this.scene) {
    if (KEEP_CPU) return
    const seen = new Set<THREE.Texture>(), materials=new Set<THREE.Material>()
    root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || !m.material) return
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) {
        if(materials.has(mt))continue
        materials.add(mt)
        for (const v of Object.values(mt)) {
        const t = v as THREE.Texture; if (!t || !t.isTexture || seen.has(t)) continue; seen.add(t)
        if (t.userData.cpuFreed || t.userData.keepCpu || (t as THREE.CanvasTexture).isCanvasTexture || (t as THREE.DataTexture).isDataTexture || t.userData.ph) continue
        const pr = this.r.properties.get(t) as { __webglTexture?: unknown; __version?: number }
        if (!pr.__webglTexture || pr.__version !== t.version) continue
        const c = t as THREE.CompressedTexture
        if (c.isCompressedTexture) { if (!c.mipmaps?.length) continue; const b = texBytes(t), n = releaseMipData(c)
          t.userData.gpuBytes = b; t.userData.cpuFreed = true; cpuFreed.bytes += n; cpuFreed.n++ }
        else if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap && t.image.width > 0) { const b = texBytes(t); t.userData.gpuBytes = b; t.image.close(); t.userData.cpuFreed = true; cpuFreed.bytes += b; cpuFreed.n++ }
        }
      }
    })
  }
  private freeT = 0
  /** v43 : après le lancement d'une séance, les copies CPU des textures envoyées au GPU sont libérées toutes les 1,2 s (au lieu de 8 s) pendant 25 s : le pic CPU+GPU du départ est plus court */
  fastFreeUntil = 0
  lodIn = new Map<string, THREE.Object3D>(); dbgDone = false
  skid!: SkidMarks; rain!: RainStreaks; drops!: LensDrops; debrisV!: DebrisView
  private wx: { sid: number; base: { skyI: number; sunI: number; haze: number; fog: number; fogC: THREE.Color; sun: number; env: number; hemi: number } | null; cloud: number; nDeb: number; w?: string } = { sid: -1, base: null, cloud: -1, nDeb: 0 }
  /** météo visuelle : ciel couvert, brouillard, soleil voilé, chaussée mouillée ; traces, gerbes, pluie, gouttes, débris */
  private skyEnvCov = 0; private skyEnvT = 0
  /** recalcule la lumière ambiante / les reflets (IBL) à partir du ciel ACTUEL quand la couverture nuageuse a changé de façon sensible
   *  (au plus une fois toutes les 4 s ; le générateur PMREM est conservé donc sans recompilation de shaders) */
  private refreshSkyEnv(co: number) {
    const now = performance.now()
    if (!this.dome || this.q.name === 'low' || Math.abs(co - this.skyEnvCov) < 0.07 || now - this.skyEnvT < 4000) return
    this.skyEnvCov = co; this.skyEnvT = now
    this.scene.environment = this.dome.envMap(this.r, 0x2c2e26, this.mobile ? 96 : 128) // cube réduit : le ciel est lisse, le coût d'un rafraîchissement reste de l'ordre de la milliseconde
  }
  private weatherFrame(game: Game, dt: number) {
    const e = game.env, c = game.car, X = this.wx
    if (X.sid !== game.sessionId) { X.sid = game.sessionId; this.skid.clear(); this.carSpray?.clear(); X.nDeb = 0 }
    if (!X.base) { const fog = this.scene.fog as THREE.FogExp2 | null
      X.base = { skyI: this.dome?.mat.uniforms.uI.value ?? 1, sunI: this.dome?.mat.uniforms.uSunI.value ?? 1, haze: this.dome?.mat.uniforms.uHaze.value ?? 0.35, fog: fog?.density ?? 0.0003, fogC: fog ? fog.color.clone() : new THREE.Color(0.6, 0.65, 0.7), sun: this.sun.intensity, env: this.scene.environmentIntensity, hemi: this.hemi.intensity } }
    const B = X.base
    const snap = X.w !== e.weather; X.w = e.weather // changement de météo (réglage) : ciel et chaussée basculent tout de suite
    X.cloud = X.cloud < 0 || snap ? e.cloud : X.cloud + (e.cloud - X.cloud) * Math.min(1, dt * 0.5)
    // météo dynamique : le directeur est déjà lissé ; quand les images sont lentes (dt plafonné à 0,1 s, rendu logiciel) ce lissage-ci
    // prenait du retard sur env.cloud (nuages 0,88 côté physique, 0,34 côté ciel) → on borne l'écart
    if (game.wx && Math.abs(e.cloud - X.cloud) > 0.04) X.cloud = e.cloud + Math.sign(X.cloud - e.cloud) * 0.04
    const co = Math.max(0, (X.cloud - 0.3) / 0.7), dl = Math.min(1, Math.max(0, e.rainRate - 9) / 16)   // dl : déluge (0 forte pluie → 1 déluge)
    if (this.dome) {
      const U = this.dome.mat.uniforms
      U.uI.value = B.skyI * (1 - 0.55 * co) * (1 - 0.3 * dl); U.uHaze.value = B.haze + 0.5 * co
      // ciel 2.0 : nuages procéduraux animés (seulement quand le temps se couvre), plus sombres sous la pluie ; le disque solaire disparaît derrière
      U.uCov.value = co; U.uDark.value = Math.min(1, 0.2 * co + 0.6 * Math.min(1, e.rainRate / 6) + .2 * dl); U.uCT.value = (performance.now() / 1000) % 3600
      U.uSunI.value = B.sunI * (1 - 0.97 * co)
      this.refreshSkyEnv(co)
    }
    const fog = this.scene.fog as THREE.FogExp2 | null
    if (fog) { fog.density = B.fog * (1 + 2 * co * co + 2.5 * Math.min(1, e.rainRate / 9) + 10 * dl); fog.color.copy(B.fogC).lerp(new THREE.Color(0.36, 0.38, 0.41), co).multiplyScalar(1 - 0.32 * dl) }   // déluge : rideau de pluie, on voit à peine le virage suivant
    // perspective aérienne (nouveau rendu) : diffusion de Mie vers l'avant — face au soleil, le voile du lointain se réchauffe et
    // s'éclaircit (lobe Henyey-Greenstein g ≈ 0,75), dos au soleil il reste bleuté ; plus fort quand le soleil est bas. Coût : CPU seulement.
    if (fog && !this.circuit.night && urlQ().get('aerial') !== '0') {
      const md = this.v3.set(0, 0, -1).applyQuaternion(this.cams.cam.quaternion).dot(this.sunDir), g = 0.75
      const hg = (1 - g * g) / Math.pow(1 + g * g - 2 * g * md, 1.5) / ((1 - g * g) / Math.pow((1 - g) * (1 - g), 1.5))   // 0…1 (1 = plein soleil)
      const low = 0.45 + 0.55 * (1 - THREE.MathUtils.smoothstep(this.sunDir.y, 0.15, 0.8)), k = Math.min(0.3, hg * 2.4) * low * (1 - co)
      fog.color.lerp(this.aerialC.setRGB(1.0, 0.86, 0.66).multiplyScalar(Math.max(fog.color.r, fog.color.g, fog.color.b) * 1.05), k)
    }
    // Weather changes the colour of the air at the horizon as well as
    // the track. Keep the two in linear light, including night venues.
    if (fog && this.dome) this.dome.mat.uniforms.uFog.value.set(fog.color.r,fog.color.g,fog.color.b)
    // Let clear weather separate the sunlit faces from the cool sky fill.
    // Keep the existing overcast and lamp balance as the sun disappears.
    const clear=this.circuit.night?0:1-co
    this.sun.intensity = B.sun * (1 - .9*co) * (1 + .11*clear)
    this.scene.environmentIntensity = B.env * (1 - (this.circuit.night ? .50 : .34)*co) * (1 - .075*clear)
    this.hemi.intensity = B.hemi * (1 + (this.circuit.night ? 1.1 : 2.15)*co) * (1 - .2*dl) * (1 - .10*clear)
    wetU.uCloudFilm.value = this.circuit.night ? 0 : co*co*(1-.28*dl)
    { const q = urlQ(), f = q.get('treefill'), sp = q.get('treespec')
      TreesOrig.treeUniforms.uFill.value = 0.1 * this.scene.environmentIntensity
      treeUniforms.uFill.value = (f !== null ? +f : 0.1) * this.scene.environmentIntensity; if (sp !== null) treeUniforms.uSpec.value = +sp; const tr = q.get('treetrans'), db = q.get('treedbg'); if (tr !== null) treeUniforms.uTrans.value = +tr; if (db !== null) treeUniforms.uDbg.value = +db }
    const wetT = Math.min(1, Math.max(e.wetness / 0.35, 0.55 * Math.min(1, e.rainRate / 0.8) + e.rainRate / 20)) // continu : plus de marche quand la pluie commence
    wetU.uRainT.value += dt * 1.2; wetU.uRain.value = Math.min(1, (game.env.rainRate ?? 0) / 4)
    wetU.uWet.value = snap ? wetT : wetU.uWet.value + (wetT - wetU.uWet.value) * Math.min(1, dt * 0.3)

    { const AU = asphaltU.uAR.value; AU.x = Math.min(1, e.rainRate / 9); AU.y = (performance.now() / 1000) % 1000; this.trkState?.update(e, dt) } // asphalte 2.0 : pluie, rides, état de piste (4 Hz)
    this.skid.update(c.wheels,c.speed,e,this.surf,game.paused?0:dt,
      game.field,this.cams.cam.position,this.mobile || this.q.name==='low' || this.fxLevel>1)
    const fixedRain=this.cams.mode==='tv'||this.cams.mode==='trackside'
    this.rain.update(this.cams.cam.position, game.time, e.rainRate, e.wind, fixedRain?STILL76:c.vel, this.canvas.width, this.canvas.height, this.fxLevel)
    const onBoard=this.cams.mode==='cockpit'||this.cams.mode==='tcam'||this.cams.mode==='nose'||this.cams.mode==='helmet'
    const lens=this.composer?this.resolvePass?.uniforms.uLens76.value:this.directResolve?.lens
    const refract=lens && this.fxLevel<2 && (this.composer || this.canvas.width*this.canvas.height<=2200000)
    const supply=Math.min(1,.035*e.rainRate+.36*(this.carSpray?.wake??0))
    if(lens)lens.set(game.time,refract && onBoard && !this.show.active?supply:0,
      THREE.MathUtils.smoothstep(c.speed,14,74),this.cams.mode==='cockpit' ? 1 : .81)
    this.drops.update(dt,!refract && onBoard && !game.paused,e.rainRate,c.speed,this.cams.mode==='cockpit'?1:.7)
    // débris : apparition → étincelles + fumée ; roue arrachée → la coque racle
    if (game.debris.length > X.nDeb) { for (const d of game.debris.slice(X.nDeb)) { this.fx.spark(d.pos, c.vel, 2.5); this.fx.burst(d.pos, c.vel, 6) } }
    X.nDeb = game.debris.length
    this.debrisV.update(game)
  }
  /** embruns + feux de pluie du diffuseur (joueur et IA), après la mise à jour de la caméra */
  sprayFrame(game: Game, dt: number, pushAi: ((s: CarSpray) => void) | null) {
    const S = this.carSpray; if (!S) return
    const e = game.env, c = game.car
    S.fxLevel=this.fxLevel
    S.begin()
    // pose RENDUE (interpolée) de la voiture, origine au sol : le feu de pluie est posé exactement sur la LED du modèle, sans retard
    const M = this.car.matrixWorld.elements, hl = Math.hypot(M[8], M[10]) || 1
    S.push(SPRAY_PLAYER, M[12], M[13], M[14], -M[8] / hl, -M[10] / hl, c.speed, e.water[e.idx(c.s, c.d)] ?? 0, M, c.brakeApplied)
    pushAi?.(S)
    const co = Math.max(0, (this.wx.cloud - 0.3) / 0.7)
    S.update(game.paused ? 0 : dt, this.cams.cam.position, e, (this.circuit.night ? 0.3 : 1) * (1 - 0.25 * co))
  }
  show = new Showroom(); showPanel = 0.46
  private studioEnv: THREE.WebGLRenderTarget | null = null
  private resetContact() {
    this.contactPatch?.resetGround()
  }
  /** studio : environnement « boîtes à lumière » (RoomEnvironment → PMREM, ~3 Mo) créé à l'entrée du menu, libéré avant la course */
  enterShowroom() {
    if (!this.rig) return
    this.resetContact()
    if (!this.studioEnv) { const pm = new THREE.PMREMGenerator(this.r); const room = new RoomEnvironment(); this.studioEnv = pm.fromScene(room, .035, .1, 100, {size:this.mobile?64:128}); pm.dispose(); room.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } }) }
    this.show.enter(this.car, this.studioEnv.texture); this.bindCarEnvironment(); this.rig.setCockpit(false); this.ckPrev = false; this.resize()
  }
  exitShowroom() { this.show.exit(this.car); this.resize(); this.bindCarEnvironment(); this.studioEnv?.dispose(); this.studioEnv = null }
  /** image du menu : studio seul (la piste n'est pas dessinée), même chaîne de rendu que la course */
  showroomFrame(dt: number) {
    const S = this.show
    S.update(dt, innerWidth / innerHeight, this.showPanel)
    this.reflections.uniforms.uCount60.value=0
    this.reflections.uniforms.uReceivers75.value=0
    if(this.resolvePass)this.resolvePass.uniforms.uLens76.value.y=0
    if(this.directResolve)this.directResolve.lens.y=0
    this.irradiance?.update(0,0,true)
    this.r.info.reset()
    if (this.composer) {
      // The race AO and temporal buffer belong to the track camera. Rendering
      // them here would also draw the entire circuit behind the showroom.
      const C=this.composer,rp=C.passes[0] as unknown as {scene:THREE.Scene;camera:THREE.Camera}
      const scene=rp.scene,camera=rp.camera,ao=this.gtao?.enabled
      rp.scene=S.scene;rp.camera=S.cam
      if(this.gtao)this.gtao.enabled=false
      try { C.readBuffer=C.renderTarget1;C.writeBuffer=C.renderTarget2;C.render(dt) }
      finally {rp.scene=scene;rp.camera=camera;if(this.gtao)this.gtao.enabled=!!ao}
    }
    else {
      this.r.render(S.scene, S.cam)
      this.directResolve?.render(this.r,this.fxLevel,CAS)
    }
  }
  private drvKtx: KTX2Loader | null = null
  /** textures pilote (KTX2 dans tous les cas : les fichiers PNG ne sont pas publiés) */
  loadDriverTex = (url: string): Promise<THREE.Texture> => {
    const L = KTX ?? TKTX ?? (this.drvKtx ??= new KTX2Loader().setTranscoderPath('./basis/').setWorkerLimit(2).detectSupport(this.r))
    return L.loadAsync(url) as Promise<THREE.Texture>
  }
  setDriver(id: string, hasSuit = true) { return this.rig?.setDriver(id, this.loadDriverTex, hasSuit) ?? Promise.resolve() }
  // Cars keep their own steering assembly. Only the driver skeleton is shared.
  /** casques des IA (fieldView) : maillages du casque de la W11 (géométrie partagée) */
  helmetSource(): THREE.Object3D | null { return this.w11G?.scene ?? null }
  carId = 'w11'; private w11G: { scene: THREE.Object3D; animations: THREE.AnimationClip[] } | null = null; private w11Rig: CarRig | null = null
  private carSeq = 0
  private pendingCar?: {id:string; request:AbortController; task:Promise<void>}
  /** rigs déjà décodés (2 max) : le retour sur une voiture déjà vue est instantané, et un chargement périmé ne s'affiche pas */
  private park = new Map<string, { rig: CarRig; seat: number[] }>()
  private drvHome: { o: THREE.Object3D; parent: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[] = []
  onCarChanged: (() => void) | null = null
  carMeta: Record<string, unknown> | null = null
  /** nuit : applique la carte de lumière aux objets ajoutés hors tuiles (matériaux marqués userData.w11_class) */
  async applyNight(root: THREE.Object3D) { if (!this.nlmP) return; const nlm = await this.nlmP; if (nlm) applyNightTile(root, nlm, this.surf ?? null, this.circuit.id === 'yas') }
  ktxAny() { return KTX ?? TKTX ?? (this.drvKtx ??= new KTX2Loader().setTranscoderPath('./basis/').setWorkerLimit(2).detectSupport(this.r)) }
  private moveDriver(dst: THREE.Object3D | null, seat: number[]) {
    const src = this.w11Rig!.root
    if(!this.drvHome.length){
      const o=src.getObjectByName('DRV_rig')
      if(o)this.drvHome.push({o,parent:o.parent!,p:o.position.clone(),q:o.quaternion.clone(),s:o.scale.clone()})
    }
    if (!dst) { for (const h of this.drvHome) { h.parent.add(h.o); h.o.position.copy(h.p); h.o.quaternion.copy(h.q); h.o.scale.copy(h.s) } return }
    // pose de référence : la pièce remise chez la W11, matrice relative à la racine W11 → même matrice relative au siège
    for (const h of this.drvHome) { h.parent.add(h.o); h.o.position.copy(h.p); h.o.quaternion.copy(h.q); h.o.scale.copy(h.s) }
    src.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(src.matrixWorld).invert()
    const seatG=dst.getObjectByName('driver_seat')??new THREE.Group()
    seatG.name='driver_seat';seatG.position.fromArray(seat)
    if(!seatG.parent)dst.add(seatG)
    for(const h of this.drvHome){
      const m=new THREE.Matrix4().multiplyMatrices(inv,h.o.matrixWorld)
      seatG.add(h.o)
      m.decompose(h.o.position,h.o.quaternion,h.o.scale)
    }
  }
  async setCar(id: string) {
    if(this.disposed)return
    if(this.pendingCar?.id===id)return this.pendingCar.task
    this.pendingCar?.request.abort()
    const seq = ++this.carSeq
    this.pendingCar=undefined
    if(id===this.carId)return
    const request=new AbortController()
    const task=this.switchCar(id,seq,request.signal)
    this.pendingCar={id,request,task}
    try { await task }
    finally { if(this.pendingCar?.request===request)this.pendingCar=undefined }
  }
  private async switchCar(id:string,seq:number,signal:AbortSignal){
    if (!this.rig || !this.w11Rig || !this.w11G) return
    const prevId = this.carId
    const prevSeat = [ ...(((this.carMeta as { seat_gltf?: number[] } | null)?.seat_gltf) ?? [0, 0, 0]) ]
    let rig: CarRig
    let seat: number[] = [0, 0, 0]
    if (id === 'w11') { this.moveDriver(null, [0, 0, 0]); rig = this.w11Rig; this.carMeta = null }
    else if (this.park.has(id)) {
      const hit = this.park.get(id)!; this.park.delete(id)
      seat = hit.seat; this.carMeta={seat_gltf:seat}; this.moveDriver(hit.rig.noDriver ? null : hit.rig.root, seat); rig = hit.rig
    } else {
      const meta = await (await fetch(`./cars/${id}.json`,{signal})).json() as { seat_gltf: number[]; tcam_gltf: number[]; driver?: boolean; eye_gltf?: number[] }
      const g = await loadGLB(`./cars/${id}_hi.glb`, null, this.ktxAny(),signal)
      // Parsing may finish even after fetch has been cancelled.
      if(signal.aborted){disposeTree(g.scene);return}
      if(fieldTeams.includes(id)){
        repairWheelNormals(g.scene)
        const bake=await this.fieldBake
        if(bake && bindFieldOcclusion(g,id,0,bake))shadeShell(g.scene)
      }
      seat = meta.seat_gltf
      if(meta.driver!==false && Object.hasOwn(layouts,id)){
        const embedded=g.scene.getObjectByName('STEERING_WHEEL')
        if(embedded)embedded.userData.team=id
        else {
          try{
            const part=await loadGLB(`./cars/steering77/${id}.glb`,null,null,signal)
            attachSteering(g.scene,id,part.scene,seat)
          }catch(error){
            disposeTree(g.scene)
            throw error
          }
        }
      }
      // GT : le modèle a son propre casque / volant (meta.driver === false) → pas de pilote F1 greffé, œil de la caméra cockpit sur le casque
      const mk = () => new CarRig({ scene: g.scene, animations: this.w11G!.animations }, this.an, { tcam: meta.tcam_gltf, eye: meta.eye_gltf, noDriver: meta.driver === false })
      if (seq !== this.carSeq) { disposeTree(g.scene); return }
      this.moveDriver(meta.driver === false ? null : g.scene, meta.seat_gltf)
      rig = mk()
      this.carMeta = meta
    }
    if (seq !== this.carSeq) { if (id !== 'w11') this.stash(id, rig!, seat); return }
    const old = this.rig
    if (old !== this.w11Rig && old !== rig!) { if (prevId !== 'w11' && prevId !== id) this.stash(prevId, old, prevSeat) }
    rig!.adoptDriver(old); rig!.onPartLost = old.onPartLost
    this.car.remove(old.root); this.car.add(rig!.root); this.rig = rig!
    this.ckPrev=(this.cams.mode==='cockpit'||this.cams.mode==='helmet') && !this.show.active
    this.rig.setCockpit(this.ckPrev)
    const contact=this.contactPatch
    if(contact){
      this.resetContact()
      contact.scale.z=id==='gt296'?2.66/3.641:1
      contact.material.map?.dispose()
      contact.material.map=footprint(this.footprintData,id)??blobTex()
    }
    this.patchProbes(rig!.root)
    this.directWeather?.bind(rig!.root)
    this.bindCarEnvironment()
    if (this.show.active) {
      rig!.setCockpit(false)
      this.show.refit(this.car)
      this.show.workshop?.switchCar(rig!)
    }
    this.carId = id
    this.cams.cockpitPitch = id === 'gt296' ? .112 : .02
    dlog('voiture : ' + id); this.onCarChanged?.()
  }
  private stash(id: string, rig: CarRig, seat: number[]) {
    if (this.park.has(id)) return
    this.park.set(id, { rig, seat })
    while (this.park.size > (this.mobile?1:2)) { const k = this.park.keys().next().value!; const old = this.park.get(k)!; this.park.delete(k); disposeTree(old.rig.root) }
  }
  /** libère les voitures en cache au départ en course (mémoire iPhone) */
  releaseCarCache() { for (const [, v] of this.park) disposeTree(v.rig.root); this.park.clear() }
  detail: DetailSet | null = null
  /** asphalte 2.0 (grain PBR + état de piste simulé : gomme, eau, gravillons) ; ?asph=0 pour comparer */
  history: ReturnType<typeof attachHistory> | null = null
  directResolve: DirectResolve | null = null
  resolvePass: ShaderPass | null = null
  edge: THREE.Group | null = null;
  postFx: PostFx | null = null; private exBox: THREE.Box3 | null = null; private exP = new THREE.Vector3(); private exQ = new THREE.Vector3()
  hazeU = new THREE.Vector4(0, 0.5, 0, 0); tvEV = 0
  skyline: THREE.Mesh | null = null
  grade: WeatherGrade | null = null
  flare: SunFlare | null = null
  planar: PlanarWet | null = null
  private fxPlus: CarFxPlus | null = null; private fxCars: FxCar[] = []; private fxSmp = newSample()
  private probeHide: THREE.Object3D[] | null = null
  private treeShadows = TreesOrig.treeShadowMaterials()
  treeKit: TreeKit | null = null; trees3d = 0
  private aerialC = new THREE.Color()
  asph: AsphaltSet | null = null; trkState: TrackState | null = null; surf: TrackSurface | null = null
  private grain47: THREE.DataTexture | null = null
  private paving: Pavement = null
  flora: Grove | null = null
  grass: Grass | null = null
  crowd: Crowd | null = null
  /** remplace les textures provisoires dont la vraie version est arrivée (y compris les clones « texture transform ») */
  swapPlaceholders(root: THREE.Object3D) {
    const SLOTS = ['map', 'specularIntensityMap', 'specularColorMap', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap'] as const
    root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshPhysicalMaterial[]) for (const k of SLOTS) {
        const ph = mt[k] as THREE.Texture | null | undefined, key = ph?.userData?.ph as string | undefined
        if (!key) continue
        const real = PH_READY.get(key); if (!real) continue
        let t = real
        if (real.userData.used) { t = real.clone(); t.userData = { ...real.userData } } // autre réglage (UV, transformée) → clone partageant la même source GPU
        real.userData.used = true
        t.colorSpace = ph!.colorSpace; t.channel = ph!.channel
        t.offset.copy(ph!.offset); t.repeat.copy(ph!.repeat); t.rotation = ph!.rotation; t.center.copy(ph!.center)
        if (k === 'map' || k === 'normalMap' || k === 'roughnessMap') t.anisotropy = this.an
        ;(mt as unknown as Record<string, THREE.Texture>)[k] = t
        ph!.dispose()
      } })
  }
  get texturesPending() { return PH_WAIT.size }
  /** après « Prêt » : toutes les textures KTX2 de la piste téléchargées en arrière-plan (3 à la fois) dans le cache HTTP /
   *  service worker → les tuiles suivantes arrivent complètes sans attendre le réseau. Aucun envoi au GPU ici. */
  prefetched = 0
  private async prefetchTextures(signal: AbortSignal) {
    if (!TKTX || this.disposed || urlQ().get('prefetch') !== 'all') return
    const ids = Object.keys(KTX_LIST); let i = 0
    const one = async () => { while (i < ids.length && !signal.aborted && !this.disposed) { const id = ids[i++]; try { const r = await fetch(this.circuit.sceneDir + 'tex/' + id + '.ktx2', { signal }); await r.arrayBuffer(); this.prefetched++ } catch { if (!signal.aborted) dlog('préchargement texture interrompu; reprise au besoin') } } }
    await Promise.all([one(), one(), one()])
    if (!signal.aborted) dlog('textures piste en cache : ' + this.prefetched + '/' + ids.length)
  }
  /** tuiles restantes en arrière-plan, la plus proche de la voiture d'abord (recalculé à chaque tuile). */
  async streamTiles(game: Game) {
    if (this.streaming || !this.tiles || this.disposed || this.contextLost) return
    this.streaming = true
    const token = ++this.streamToken
    this.streamAbort = new AbortController(); this.prefetchAbort = new AbortController()
    lazyGo()
    const prefetch = this.prefetchTextures(this.prefetchAbort.signal).catch(e => { if (!this.prefetchAbort.signal.aborted) dlog('préchargement textures : ' + (e as Error).message) })
    this.prefetchTask = prefetch
    // toutes les plateformes : tuiles proches en pleine qualité, le lointain en LOD (le frustum ne charge pas 1,3 M de triangles)
    const task = this.streamNear(game, token).finally(() => { if (token === this.streamToken) this.streaming = false; if (this.streamTask === task) this.streamTask = null })
    this.streamTask = task
    return task
  }
  /** arrête le streaming avant un changement de piste et attend toute injection déjà en cours. */
  async stopStreaming() {
    this.streaming = false; this.streamToken++
    this.streamAbort.abort(); this.prefetchAbort.abort()
    await Promise.allSettled([this.streamTask, this.prefetchTask].filter((p): p is Promise<void> => !!p))
    this.streamTask = null; this.prefetchTask = null
  }
  /** mobile : seules les tuiles à moins de NEAR_MOB m de la voiture sont dans la scène (au GPU) ; au-delà de FAR_MOB elles
   *  sont retirées et leurs tampons GPU libérés (géométrie gardée en mémoire JS → ré-ajout sans nouveau téléchargement).
   *  Une seule opération par pas (≥ 250 ms) → envois au GPU étalés sur plusieurs images. Le décor « base » reste. */
  private async streamNear(game: Game, token: number) {
    // pleine qualité < FULL m ; LOD (géométrie simplifiée, mêmes textures) jusqu'à AHEAD m devant / BEHIND m derrière ; au-delà retirée
    const mobile = this.mobile, hasLods = this.circuit.hasLods
    // cran mémoire (plantage précédent) : fenêtre réduite (moins de tuiles résidentes), la qualité de ce qui est affiché ne change pas
    const mk = [1, 0.85, 0.75, 0.65][this.memTier]
    const lean=mobile && (this.q.name==='low'||this.memTier>0)
    const FULL = (lean && hasLods ? 460 : mobile ? 600 : 850) * mk
    const AHEAD = (lean ? 1220 : mobile ? 1500 : 2000) * mk
    const BEHIND = (lean ? 630 : mobile ? 800 : 1100) * mk, HYST = 200
    const T = this.tiles!, wait = (ms: number) => delay(ms, this.streamAbort.signal)
    const parkingBudget=mobile?(this.memTier?16:32)*1048576:Infinity
    const park=(t:TileInfo)=>{
      const root=this.track!.getObjectByName('tile_'+t.id)
      if(!root)return
      drop(root)
      this.parked.put(t.id,root,t.geoBytes,parkingBudget,T)
    }
    let prev: number[] | null = null, fx = 0, fz = 1
    const drop = (root: THREE.Object3D) => { this.track!.remove(root); this.lmRelease(root); root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose() }) }
    for (;;) {
      await wait(250)
      if (!this.streaming || token !== this.streamToken || this.disposed) return
      if (!this.track || document.hidden || (mobile && this.show.active)) continue
      const sf = this.streamFocus, p = sf ? [sf.x, sf.y, sf.z] : game.pose(this.pose).pos // replay : tuiles autour de la voiture suivie, pas de la voiture garée à l'arrivée
      if (prev) { const dx = p[0] - prev[0], dz = p[2] - prev[2], l = Math.hypot(dx, dz); if (l > 2) { fx = dx / l; fz = dz / l; prev = [p[0], p[1], p[2]] } } else prev = [p[0], p[1], p[2]]
      const d = (t: TileInfo) => Math.max(0, Math.hypot(t.cx - p[0], t.cz - p[2]) - t.r)
      const ahead = (t: TileInfo) => (t.cx-p[0])*fx + (t.cz-p[2])*fz >= 0
      const lim = (t: TileInfo) => ahead(t) || this.cams.rear ? AHEAD : BEHIND
      // Give a fast approaching tile up to three seconds of lead time.
      // Keep the 160 m safety radius omnidirectional for reversals and replay cuts.
      const lead = Math.min(290, game.car.speed*3)
      const priority = (t: TileInfo) => {
        const gap = d(t)
        if (gap < 160) return gap
        return Math.max(160,gap - (ahead(t) !== !!this.cams.rear ? lead : 0))
      }
      const tl = T.man.tiles.filter(t => t.id !== 'base'), full = (t: TileInfo) => T.loaded.has(t.id) && !this.parked.has(t.id)
      // Ne pas retarder une tuile proche pour évacuer un décor éloigné après un saut de replay.
      const urgent = tl.some(t => !full(t) && d(t) < 160)
      // 1) retirer ce qui sort de la fenêtre
      const out = tl.find(t => (full(t) || this.lodIn.has(t.id)) && d(t) > lim(t) + HYST)
      if (out && !urgent) { if (full(out))park(out)
        const l = this.lodIn.get(out.id); if (l) { drop(l); this.lodIn.delete(out.id) }
        this.memLog('tuile ' + out.id + ' retirée (loin)'); continue }
      // 2) pleine qualité pour la plus proche qui en manque (puis on retire son LOD)
      const near = tl.filter(t => !full(t) && d(t) < FULL).sort((a,b) => priority(a)-priority(b))[0]
      if (near) {
        const pk = this.parked.take(near.id)
        if (pk) { if (this.lmTiles.has(near.id)) this.lmLoad(near.id); this.swapPlaceholders(pk); this.track.add(pk); this.lastTile = near.id; this.memLog('tuile ' + near.id + ' remise') }
        else try { await this.loadTile(near) } catch (e) { if (!this.streaming || token !== this.streamToken) return; dlog('tuile ' + near.id + ' : ' + (e as Error).message); await wait(3000); continue }
        if (!this.streaming || token !== this.streamToken || this.disposed) return
        const l = this.lodIn.get(near.id); if (l) { drop(l); this.lodIn.delete(near.id) }
        continue
      }
      // 3) LOD pour les tuiles lointaines visibles qui n'ont rien
      const lodT = hasLods ? tl.filter(t => !full(t) && !this.lodIn.has(t.id) && d(t) < lim(t)).sort((a,b) => priority(a)-priority(b))[0] : undefined
      if (lodT) { try { await this.loadTile(lodT, true) } catch (e) { if (!this.streaming || token !== this.streamToken) return; dlog('LOD ' + lodT.id + ' : ' + (e as Error).message); await wait(3000) } if (!this.streaming || token !== this.streamToken || this.disposed) return; continue }
      // 4) pleine qualité → LOD quand la tuile s'éloigne
      const dn = tl.find(t => full(t) && d(t) > FULL + HYST && d(t) < lim(t))
      if (hasLods && dn) { if (!this.lodIn.has(dn.id)) try { await this.loadTile(dn, true) } catch (e) { if (!this.streaming || token !== this.streamToken) return; dlog('LOD ' + dn.id + ' : ' + (e as Error).message); await wait(1000); continue }
        if (!this.streaming || token !== this.streamToken || this.disposed) return
        park(dn);this.memLog('tuile ' + dn.id + ' → LOD'); continue }
      await wait(game.car.speed > 45 ? 150 : 750)
    }
  }
  get tilesInScene() { return this.track ? this.track.children.length : 0 }
  /** effets adaptatifs (jamais la géométrie ni les textures de la piste) : 0 = tout ; 1 = sans GTAO ; 2 = + sans bloom ;
   *  3 = + carte d'ombre ÷ 2 et sonde de réflexion 2× moins souvent. */
  setFx(level: number) {
    level = Math.max(0, Math.min(3, level | 0)); if (level === this.fxLevel) return
    this.fxLevel = level
    if (this.gtao) this.gtao.enabled = level < 1
    if (this.bloom) this.bloom.enabled = level < 2
    let sm = level >= 3 ? this.q.shadowMap / 2 : this.q.shadowMap; const s = this.sun.shadow
    if (this.memTier >= 2) sm = Math.min(1024, sm)
    if (this.mobile && !this.upgraded) sm = Math.min(1024, sm) // iPhone : ombre ≤ 1024 tant que la montée en qualité n'est pas faite
    if (s.mapSize.x !== sm) { s.mapSize.set(sm, sm); s.map?.dispose(); s.map = null }
    this.probe?.setEvery(level >= 3 ? this.q.probeEvery * 2 : this.q.probeEvery)
    setAsphaltFull(level < 3) // asphalte : fissures, réparations et rides seulement tant que le budget le permet
  }
  setupPost() {
    const q = this.q
    if (!q.bloom && !q.gtao) { this.composer = null; return }
    // mémoire : un seul tampon MSAA ×4 + profondeur (la scène y est toujours rendue, cf. frame()) ; le second tampon de
    // l'enchaînement est simple et sans profondeur (avant : deux tampons MSAA ×4 + profondeur clonés → ~115 Mo de plus à 2121×980)
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.mainSamples })
    this.composer = new EffectComposer(this.r, rt)
    this.composer.setPixelRatio(1) // setSize receives actual drawing-buffer pixels
    const rt2 = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0, depthBuffer: false })
    this.composer.renderTarget2.dispose(); this.composer.renderTarget2 = rt2
    this.composer.addPass(new RenderPass(this.scene, this.cams.cam))
    if (q.gtao) {
      this.gtao = new GTAOPass(this.scene, this.cams.cam, 1, 1)
      // The depth override would rasterize the untransformed instanced
      // quads at world origin. Water never writes opaque normals.
      const drawAO=this.gtao.render.bind(this.gtao)
      this.gtao.render=(...args)=>{
        const rain=this.rain.mesh, spray=this.carSpray?.group
        const visible=rain.visible, active=spray?.visible
        rain.visible=false
        if(spray)spray.visible=false
        try{drawAO(...args)}
        finally{rain.visible=visible;if(spray)spray.visible=!!active}
      }
      const sizeAO = this.gtao.setSize.bind(this.gtao)
      this.gtao.setSize = (w, h) => sizeAO(Math.max(1,Math.round(w*q.gtaoScale)), Math.max(1,Math.round(h*q.gtaoScale)))
      this.gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.2, scale: 1, samples: q.name === 'ultra' ? 16 : 8 })
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 })
      this.gtao.blendIntensity = q.name==='ultra' ? .55 : .64
      this.composer.addPass(this.gtao)
    }
    // ultra #3/#10 : brume d'échappement, miroitement d'asphalte, profondeur de champ et étalonnage TV (Haute / Haute qualité)
    if ((q.name === 'ultra' || urlQ().get('postfx') === '1') && urlQ().get('postfx') !== '0') { this.postFx = new PostFx(); this.composer.addPass(this.postFx.pass) }
    this.resolvePass = hdrResolve(this.look.sat,this.look.con,CAS,this.hazeU)
    if (!this.mobile && this.gtao && CAS>0 && urlQ().get('temporal')!=='0')
      this.history=attachHistory(this.resolvePass,this.cams.cam,this.gtao,this.car)
    this.composer.addPass(this.resolvePass)
    // plan PBR 17 · bloom HDR au quart de résolution : Ultra toujours, Haute la nuit seulement (feux, projecteurs, façades) ; seuil HDR
    // (seules les vraies sources : feux arrière, lampes, LED, soleil sur le vernis) ; ?bloom=0 pour comparer
    const night = !!this.circuit.night, PB = urlQ()
    if ((q.bloom || q.name === 'ultra' || (q.name === 'high' && night)) && PB.get('bloom') !== '0') {
      // Only HDR sources above diffuse white contribute.
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), night ? 0.27 : 0.15, night ? 0.42 : 0.3, night ? 1.5 : 1.88)
      const highPass = (this.bloom as unknown as { materialHighPassFilter: THREE.ShaderMaterial }).materialHighPassFilter
      filterBloom(highPass,night,PB.get('bcap'))
      const bs = this.bloom.setSize.bind(this.bloom); this.bloom.setSize = (w: number, h: number) => bs(Math.max(64, w / 2), Math.max(64, h / 2))   // la passe divise déjà par 2 → ¼
      this.composer.addPass(this.bloom)
    }
    const output = new OutputPass()
    const preset = PB.get('lut')
    if (preset !== '0' && preset !== 'legacy') {
      try { this.outputGrade = new OutputGrade(output.material,night) }
      catch (error) { dlog(String(error)); this.grade = new WeatherGrade(1) }
    }
    if (preset === 'legacy') this.grade = new WeatherGrade(1)
    this.composer.addPass(output)
    if (this.grade) this.composer.addPass(this.grade.pass)
  }
  /** phase 9 · brume de chaleur (miroitement au ras de l'horizon, circuits chauds, de jour) et exposition « TV » : diaphragme
   *  automatique lent comme une caméra de retransmission (ciel / soleil dans le cadre → on ferme, regard vers la piste → on ouvre).
   *  ?heat=0 / ?tvexp=0 pour comparer. */
  private lookFrame(dt: number, game: Game) {
    const P = this.lookP ??= urlQ(), cam = this.cams.cam, night = !!this.circuit.night
    this.perfFrame(dt)
    // copies CPU des textures déjà sur le GPU : balayage toutes les 8 s (tuiles du départ, voiture, plateau, arbres)
    { const now = performance.now(); if (now - this.freeT > (now < this.fastFreeUntil ? 1200 : 8000)) { this.freeT = now; this.freeUploaded() } }   // horloge réelle (dt = 0 en pause)
    const fw = this.v3.set(0, 0, -1).applyQuaternion(cam.quaternion)
    // phase 16 : brume de chaleur selon la température de piste et le soleil (nulle sous les nuages / la pluie) ; ombres des nuages selon la
    // couverture (maximales en ciel de traîne 0,4–0,8, faibles en plein soleil, absentes en ciel couvert : plus de soleil direct)
    const E = game.env, sunK = Math.max(0, 1 - E.cloud * 1.15) * (1 - Math.min(1, E.rainRate / 1.5))
    const heat = night || P.get('heat') === '0' ? 0 : (HOT[this.circuit.id] ?? 0.25) * THREE.MathUtils.clamp((E.trackT - 22) / 18, 0.25, 1.5) * sunK
    { const cq = P.get('clouds'), cs = 0.15 + 0.75 * THREE.MathUtils.smoothstep(E.cloud, 0.15, 0.55) * (1 - THREE.MathUtils.smoothstep(E.cloud, 0.8, 0.97))
      updateClouds(dt, night || cq === '0' ? 0 : cq ? +cq : cs) }
    if (heat > 0) { const hp = tmpGlow.copy(cam.position).addScaledVector(tmpGlow2.set(fw.x, 0, fw.z).normalize(), 800).project(cam)
      this.hazeU.set(0.0011 * heat * (1 - Math.min(1, Math.abs(fw.y) * 4)), hp.y * 0.5 + 0.5, performance.now() / 1000, 0) } else this.hazeU.x = 0
    // photoréalisme 4 · adaptation de l'œil (GT7) : tunnel (Yas : la voiture sous la piste) et sous-bois (luminance moyenne de
    // l'environnement relevée par les sondes de piste) ; l'œil s'ouvre lentement dans le noir (≈ 2,5 s), se referme vite (≈ 0,7 s).
    // ?adapt=0 pour comparer.
    let adapt = 0
    if (P.get('adapt') !== '0') {
      const T = this.surf?.tunnel, cp = this.car.position
      if (T) { const h = T.project(cp.x, cp.z, this.tunH); if (h && h.k >= T.cov[0] && h.k < T.cov[1] && h.l > -h.wl - 1 && h.l < h.wr + 1 && cp.y - h.y < 2.5) adapt = night ? -0.3 : 1.0 }   // la nuit le tunnel éclairé est plus clair que dehors : l’œil se referme un peu
      const el = this.tprobes?.envLum ?? -1
      if (!night && el > 0 && adapt === 0) adapt = ( THREE.MathUtils.clamp(0.5 * Math.log2(ADAPT_REF / el), -0.25, 0.7))
    }
    this.adaptEV=adaptExposure(this.adaptEV,adapt,dt,2.5,.7)
    if (night || P.get('tvexp') === '0') { this.r.toneMappingExposure = this.look.exp * Math.pow(2, this.adaptEV); return }
    const tv = ['tv', 'trackside', 'heli', 'cine'].includes(this.cams.mode) ? 1 : 0.5
    const sky = THREE.MathUtils.clamp(0.35 + fw.y * 2.2, 0, 1), sun = Math.max(0, fw.dot(this.sunDir) - 0.6) / 0.4
    // Estimate scene brightness in linear light. An occluded sun should
    // not darken an overcast cockpit when the camera turns towards it.
    const diffuse=1-.17*E.cloud
    const metered=diffuse*(.94+.28*sky)+sunK*sun*sun*(.42+.2*Math.min(1,E.wetness))
    const target=THREE.MathUtils.clamp(-.88*Math.log2(Math.max(.5,metered)),-.62,.19)*tv
    const trim76=-.105*(1.-E.cloud)-.12*THREE.MathUtils.smoothstep(E.rainRate,9,25)
    this.tvEV=adaptExposure(this.tvEV,target+trim76,dt,1.3,.38)
    this.r.toneMappingExposure = this.look.exp * Math.pow(2, this.tvEV + this.adaptEV)
  }
  private lookP: URLSearchParams | null = null
  lmU: LMUniforms | null = null; lmStat: { tiles: number; meshes: number; materials: number } | null = null
  /** lightmaps par tuile : chargées avec la tuile pleine qualité, libérées quand elle est garée (sortie de fenêtre ou passage en LOD) */
  lmTiles = new Map<string, { U: LMUniforms; tex: THREE.Texture | null; bytes: number; ref: number; gen: number }>()
  lmPeak = 0; lmPeakRef = 0
  get treesRemoved() { return REMOVED }
  /** dégagement des arbres (?tclear=0 pour comparer) : jamais sur la piste, un vibreur, le gravier, un dégagement asphalté ni entre
   *  la piste et le mur ; tronc + couronne à ≥ 7 m du bord de piste. Grille physique (types par cellule, ±45 m) + bords et murs. */
  private treeAllow(): ((x: number, z: number, r: number) => boolean) | undefined {
    const S = this.surf; if (!S) return undefined
    const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }, BAD = new Set([1, 2, 3, 5]), lim = S.D0 + S.ND * S.DS
    return (x, z, r) => {
      r = Math.min(Math.max(r, 1.5), 8)
      S.sample(x, z, -1, smp); const ad = Math.abs(smp.d), i = smp.i, left = smp.d < 0
      const edge = left ? S.wl[i] : S.wr[i], wall = left ? S.WL[i] : S.WR[i]
      const R = REMOVED as unknown as Record<string, number>, no = (k: string) => { R[k] = (R[k] ?? 0) + 1; return false }
      if (ad - r < edge + 7) return no('bord')
      if (wall < 25 && ad < wall + r + 1.5) return no('mur')
      if (ad < lim) { if (BAD.has(smp.type)) return no('sol' + smp.type)
        // bord de la couronne côté piste
        const k = (ad - r) / ad, C = S.centre(smp.s), ex = C.x + (x - C.x) * k, ez = C.z + (z - C.z) * k
        S.sample(ex, ez, i, smp); if (BAD.has(smp.type)) return no('couronne' + smp.type) }
      return true
    }
  }
  get lmBytes() { let b = 0; for (const e of this.lmTiles.values()) if (e.tex) b += e.bytes; return b }
  lmLoad(id: string) {
    const S = this.lmU!; let e = this.lmTiles.get(id)
    if (!e) { e = { U: { uLM: { value: LM_NEUTRAL }, uLMSun: S.uLMSun, uLMk: S.uLMk }, tex: null, bytes: 0, ref: 0, gen: 0 }; this.lmTiles.set(id, e) }
    if (e.tex) return
    const E = e, gen = ++E.gen, url = this.circuit.sceneDir + 'lm/' + id + '_lm'
    ;(TKTX ? loadKtx(url + '.ktx2', { wrapS: 33071, wrapT: 33071 }).catch(() => null) : Promise.resolve(null))
      .then(tx => tx ?? new THREE.TextureLoader().loadAsync(url + '.webp').then(p => { p.flipY = false; p.wrapS = p.wrapT = THREE.ClampToEdgeWrapping; return p as THREE.Texture }).catch(() => null))
      .then(tx => { if (!tx) return; if (gen !== E.gen || this.disposed || this.contextLost) { tx.dispose(); return }
        tx.colorSpace = THREE.NoColorSpace; const w = (tx.image as { width?: number })?.width ?? 1024
        const cmp = !!(tx as THREE.CompressedTexture).isCompressedTexture; E.bytes = w * w * (cmp ? 1 : 4) * 1.33
        tx.onUpdate = () => {
          tx.onUpdate = null
          if (cmp) releaseMipData(tx as THREE.CompressedTexture)
          else (tx as { image: unknown }).image = null
        }
        E.tex = tx; E.U.uLM.value = tx; E.ref = w * w * 1.33
        // plafond : ≤ LM_BUDGET d’équivalent iPhone (ASTC 1 o/texel) ; au-delà on rend la lightmap de la tuile la plus éloignée.
        // 18 Mo (et non 13) : à Monza les trois tuiles 2048² (t01, t10, t13) bordent toutes la ligne droite des stands — avec 13 Mo l'une
        // d'elles serait rendue sous les yeux du joueur (tuile soudain sans éclairage cuit). 3 × 5,3 + 1,3 = 17,3 Mo ≈ 0,4 % de la mémoire
        // utilisable par une page sur iPhone 13 ; la géométrie UV2 (≈ 12 Mo) n'en dépend pas. Le plafond s'applique désormais même sans manifeste.
        const LM_BUDGET = 18 * 1048576, pc = this.car.position, tl = this.tiles?.man.tiles ?? []
        for (;;) { let ref = 0; for (const x of this.lmTiles.values()) if (x.tex) ref += x.ref; if (ref <= LM_BUDGET) break
          let far: string | null = null, fd = -1
          for (const [k, x] of this.lmTiles) if (x.tex && k !== id) { const ti = tl.find(q => q.id === k); const dd = ti ? Math.hypot(ti.cx - pc.x, ti.cz - pc.z) - ti.r : 0; if (dd > fd) { fd = dd; far = k } }
          if (!far) break; const x = this.lmTiles.get(far)!; x.gen++; x.tex!.dispose(); x.tex = null; x.U.uLM.value = LM_NEUTRAL; dlog('lightmap ' + far + ' rendue (budget)') }
        this.lmPeak = Math.max(this.lmPeak, this.lmBytes); { let ref = 0; for (const x of this.lmTiles.values()) if (x.tex) ref += x.ref; this.lmPeakRef = Math.max(this.lmPeakRef, ref) } dlog(`lightmap ${id} chargée · ${(this.lmBytes / 1048576).toFixed(1)} Mo résidents`) })
  }
  lmRelease(root: THREE.Object3D) { const id = root.name.replace(/^tile_/, ''), e = this.lmTiles.get(id); if (!e) return; e.gen++; if (e.tex) { e.tex.dispose(); e.tex = null } e.U.uLM.value = LM_NEUTRAL }
  adaptEV = 0; private tunH = { k: 0, t: 0, u: 0, l: 0, y: 0, slope: 0, tx: 0, tz: 1, wl: 0, wr: 0 }
  /** liste libre § 3.3 n° 10 · écran « Performance » (?perf=1) : i/s, appels de rendu, triangles, mémoire GPU, arbres 3D — en direct */
  private perfEl: HTMLDivElement | null = null; private perfT = 0; private perfN = 0
  private perfFrame(dt: number) {
    if (!this.perfEl) { if (this.lookP?.get('perf') !== '1') return
      const d = this.perfEl = document.createElement('div'); d.id = 'perfHud'
      d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;padding:6px 9px;border-radius:10px;background:rgba(20,20,24,.72);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:#fff;font:600 11px/1.35 -apple-system,system-ui,sans-serif;pointer-events:none;white-space:pre'
      document.body.appendChild(d); this.r.info.autoReset = false }
    this.perfT += dt; this.perfN++
    if (this.perfT >= 0.5) { const i = this.r.info, n = this.perfN
      this.perfEl.textContent = `${(n / this.perfT).toFixed(0)} i/s · ${(1000 * this.perfT / n).toFixed(1)} ms\n${Math.round(i.render.calls / n)} appels · ${(i.render.triangles / n / 1e6).toFixed(2)} M tri\n${i.memory.geometries} géom. · ${i.memory.textures} tex. · ${this.trees3d} arbres 3D`
      this.perfT = 0; this.perfN = 0; i.reset() }
  }
  resize() {
    const w = Math.max(1,innerWidth), h = Math.max(1,innerHeight)
    const base = this.basePR() * this.scale
    // Supersample a small low-DPI showroom without growing race targets.
    // Retina devices already exceed this density. Keep system limits intact.
    const pr=this.show.active && !this.composer && !diag.safe
      ? Math.max(base,Math.min(1.65,Math.sqrt(1000000/(w*h)),this.maxBuffer/w,this.maxBuffer/h))
      : base
    const width = Math.max(1,Math.floor(w*pr)), height = Math.max(1,Math.floor(h*pr))
    if (this.canvas.width !== width || this.canvas.height !== height) this.r.setDrawingBufferSize(w,h,pr)
    if (this.cams) { this.cams.cam.aspect = w / h; this.cams.cam.updateProjectionMatrix() }
    const target = this.composer?.renderTarget1
    if (target && (target.width !== width || target.height !== height)) this.composer!.setSize(this.canvas.width, this.canvas.height)
    this.planar?.setSize(this.canvas.width, this.canvas.height)
    this.fxH = this.canvas.height
    if (this.fx) this.fx.setScale(this.fxH)
    this.carSpray?.setScale(this.fxH)
  }
  /** densité de pixels : préréglage plafonné à 1,5 MP en mode allégé mobile pour réduire les cibles GPU. */
  basePR() { return renderRatio(this.q,innerWidth,innerHeight,window.devicePixelRatio,this.maxBuffer) }
  setScale(s: number) { this.scale = s; this.resize() }
  /** Pose interpolée : physique (CG) → origine du modèle (sol, milieu d'empattement). */
  syncCar(game: Game, _dt: number) {
    const p = game.pose(this.pose)
    this.car.quaternion.set(p.q[0], p.q[1], p.q[2], p.q[3])
    this.v3.copy(this.cgOff).applyQuaternion(this.car.quaternion)
    this.car.position.set(p.pos[0] - this.v3.x, p.pos[1] - this.v3.y + (game.pitShow?.lift ?? 0), p.pos[2] - this.v3.z)
    if (this.poseHook) this.poseHook(this.car)
    this.car.updateMatrixWorld(true)
  }
  private plHide: THREE.Object3D[] = []
  private planarHide() { const h = this.plHide; h.length = 0; h.push(...this.mirrorHide(), this.fx.group, this.mirrors.group); if (this.flare) h.push(this.flare.flare); return h }
  private mirrorHide() { const h = this.mHide; h.length = 0; h.push(this.rain.mesh); if (this.crowd) h.push(this.crowd.group); if (this.flare) h.push(this.flare.flare); if (this.grass) h.push(this.grass.mesh); return h }
  frame(game: Game, dt: number, shake: number) {
    if (!this.rig || this.contextLost || this.disposed) return
    this.r.info.reset()
    this.syncCar(game, dt)
    const a = game.alpha, c = game.car
    const wheels = this.wheelsBuf // pas d'allocation par image
    for (let i = 0; i < c.wheels.length; i++) { const w = c.wheels[i], p = game.prevWheels[i] ?? w, o = wheels[i] ?? (wheels[i] = { c: 0, angle: 0, steer: 0 })
      o.c = p.c + (w.c - p.c) * a; o.angle = p.angle + (w.angle - p.angle) * a; o.steer = p.steer + (w.steer - p.steer) * a }
    if (this.wheelHook) this.wheelHook(wheels, dt)
    wheelExposure.value = Math.min(1/48,Math.max(0,dt)*.5)
    this.rig.update(c, wheels, dt)
    // Let the shadow follow the contact plane, not chassis roll or garage jacks.
    // Same interpolated travel and ride-height reference as the wheel meshes.
    const patch=this.contactPatch
    if(patch && this.carId!=='gt296'){
      patch.followGround(wheels,c.wheels,c.setup.rideF,c.setup.rideR,game.pitShow?.lift??0,dt)
    }
    // particules : plancher qui frotte → étincelles ; blocage / patinage → fumée
    if (game.maxScrape > 0.05) this.fx.spark(c.scrapePos, c.vel, game.maxScrape)
    if (game.maxImpact > 0.5) this.fx.spark(c.impactPos, c.vel, 2)
    for (const w of c.wheels) {
      if (!w.contact) continue
      const sl = Math.abs(w.slipVel ?? 0)
      if (sl > 6 && w.type < 4) this.fx.puff(w.px, w.py, w.pz, c.vel, Math.min(1, (sl - 6) / 14))
      else if (w.type >= 4 && w.type <= 5 && c.speed > 4) this.fx.offroad(w.px, w.py, w.pz, c.vel, c.speed, w.type)
    }
    this.weatherFrame(game, dt)
    if (this.surf && !game.paused) { // étincelles des patins + tourbillons d'aileron (toutes les voitures proches)
      this.fxPlus ??= new CarFxPlus(this.fx, this.surf)
      const L = this.fxCars; let n = 0
      const put = (x: number, y: number, z: number, fx: number, fz: number, v: number, s: number, id: number) => { const o = L[n] ??= { x: 0, y: 0, z: 0, fx: 0, fz: -1, v: 0, s: 0, id: 0 }; o.x = x; o.y = y; o.z = z; o.fx = fx; o.fz = fz; o.v = v; o.s = s; o.id = id; o.off = false; n++ }
      const M = this.car.matrixWorld.elements, hl = Math.hypot(M[8], M[10]) || 1
      put(M[12], M[13], M[14], -M[8] / hl, -M[10] / hl, c.speed, (() => { const sm = this.surf!.sample(M[12], M[14], this.fxSmp.i, this.fxSmp); return sm.s })(), -1)
      for (const r of game.field?.cars ?? []) if (!r.player && !r.out && r.mode !== 'garage') { put(r.wx, r.wy, r.wz, r.hx, r.hz, r.v, r.s, r.i); L[n - 1].off = r.off !== null }
      L.length = n
      const humid = Math.max(Math.min(1, game.env.rainRate / 2), THREE.MathUtils.smoothstep(wetU.uWet.value, 0.2, 0.6) * 0.8)
      this.fxPlus.night = this.circuit.night ? 1 : 0; this.fxPlus.density = this.q.name === 'low' ? 0.5 : 1
      this.fxPlus.update(L, this.cams.cam.position.x, this.cams.cam.position.z, dt, humid, this.fxLevel < 3)
    }
    this.fx.update(dt)
    treeUniforms.uTime.value = performance.now() / 1000; TreesOrig.treeUniforms.uTime.value = treeUniforms.uTime.value
    updateTreeBatches(this.cams.cam.position)
    this.cams.shake = shake
    const follow = this.camFollow ?? this.car
    this.cams.update(follow, this.rig.eye, this.rig.tcam, c.speed, dt, c.gLat, c.gLong)
    this.lookFrame(dt, game)
    if (this.postFx) {
      const cam = this.cams.cam, m = this.cams.mode, tvm = m === 'tv' || m === 'trackside' || m === 'heli' || m === 'cine'
      if (!this.exBox) { this.car.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(this.rig.root); const inv = this.car.matrixWorld.clone().invert(); this.exBox = b.applyMatrix4(inv) }
      // échappement du joueur : centre arrière, sous l'aileron ; panache plus visible lent (l'air ne le disperse pas)
      const inside = m === 'cockpit' || m === 'helmet' || m === 'tcam' || m === 'nose' || m === 'wheel'
      this.exP.set(0, this.exBox.min.y + 0.5, this.exBox.max.z - 0.3).applyMatrix4(this.car.matrixWorld)
      this.postFx.exhaust('uEx', inside ? null : this.exP, cam, 1 - 0.55 * Math.min(1, c.speed / 70))
      // voiture la plus proche devant la caméra (≤ 45 m) : son panache se voit quand on la suit
      let best: { wx: number; wy: number; wz: number; hx: number; hz: number; v: number } | null = null, bd = 45 * 45
      const fwd = this.exQ.set(0, 0, -1).applyQuaternion(cam.quaternion)
      for (const r of game.field?.cars ?? []) { if (r.player || r.out) continue; const dx = r.wx - cam.position.x, dz = r.wz - cam.position.z, d = dx * dx + dz * dz
        if (d < bd && dx * fwd.x + dz * fwd.z > 0) { bd = d; best = r } }
      if (best) { const hl = Math.hypot(best.hx, best.hz) || 1; this.exQ.set(best.wx - best.hx / hl * 2.3, best.wy + 0.5, best.wz - best.hz / hl * 2.3) }
      this.postFx.exhaust('uEx2', best ? this.exQ : null, cam, 1 - 0.55 * Math.min(1, (best?.v ?? 0) / 70))
      // profondeur de champ TV : retirée (demande de l'utilisateur — rien n'est flou)
      // ultra #9 : rayons crépusculaires quand le soleil (bas) est dans le champ ou juste au bord
      { const sp = this.exQ.copy(cam.position).addScaledVector(this.sunDir, 2000).project(cam), sd = this.v3.set(0, 0, -1).applyQuaternion(cam.quaternion).dot(this.sunDir)
        const low = 1 - THREE.MathUtils.smoothstep(this.sunDir.y, 0.25, 0.75), vis = THREE.MathUtils.smoothstep(sd, 0.2, 0.7) * (1 - Math.min(1, game.env.cloud * 1.2))
        this.postFx.sun(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5, this.circuit.night ? 0 : low * vis * 0.3) }
      this.postFx.frame(performance.now() / 1000, cam.aspect, this.hazeU.x > 0 && !inside ? this.hazeU.x * 0.9 * Math.min(1, c.speed / 25) : 0, tvm ? 1 : 0)
    }
    if(this.resolvePass){
      const U=this.resolvePass.uniforms
      U.uK.value=this.fxLevel<2?this.cams.speedFx:0
      U.uAsp.value=this.cams.cam.aspect
      U.cas.value=this.fxLevel<2?CAS*(this.q.name==='ultra' ? 1.16 : 1):0
    }
    this.routeLight?.update(this.car.position,game.env.cloud,this.fxLevel,game.env.wetness)
    if(this.track && this.boards.print && this.routeLight){
      const walls=game.env.wetness>.16 && this.fxLevel<2
      this.boards.lighting.update(this.track,this.cams.cam.position,walls?this.routeLight.uniforms.uAnchor57.value:undefined)
    }
    this.compactReflections?.update(this.car.position,game.env.cloud)
    this.irradiance?.update(game.env.cloud,this.fxLevel,this.show.active)
    this.car.userData.rain75=this.rig.root.userData.rain75
    this.car.userData.rear91=this.rig.root.userData.rear91
    this.car.userData.noWing91=this.rig.root.userData.noWing91
    this.reflections.update(this.scene,this.car,this.carId,this.cams.cam,this.show.active?3:this.fxLevel)
    this.night?.update(this.car.position, this.cams.cam, this.canvas.height, dt, this.irradiance?.uniforms.uBanks58.value)
    if (this.flare) this.flare.update(this.cams.cam.position, this.sunDir, 1 - Math.min(1, Math.max(0, (game.env.cloud - 0.5) / 0.4)))
    if (this.outputGrade || this.grade) (this.outputGrade ?? this.grade)!.update(WeatherGrade.mood(game.env, !!this.circuit.night))
    if (this.skyline) { const cp = this.cams.cam.position; this.skyline.position.set(cp.x, Math.min(cp.y - 20, this.car.position.y - 6), cp.z) }
    if (this.crowd) {
      this.crowd.setNight(this.circuit.night ? 1 : 0)
      const cam=this.cams.cam
      this.crowd.update(cam.position,game.paused ? 0 : dt,this.canvas.height*cam.projectionMatrix.elements[5]*.5)
    }
    if(this.flora){
      const cam=this.cams.cam
      this.flora.group.visible=!this.show.active
      if(!this.show.active){
        cam.updateMatrixWorld()
        this.flora.update(cam,this.canvas.height,dt,game.env,this.sunDir,this.fxLevel)
      }
    }
    this.grass?.update(this.cams.cam.position, Math.max(0, this.grass.lastI), performance.now() / 1000)
    // pilote masqué en cockpit (la caméra est dans sa tête)
    const ck = this.cams.mode === 'cockpit' || this.cams.mode === 'helmet'; if (ck !== this.ckPrev) { this.ckPrev = ck; this.rig.setCockpit(ck) }
    // ombres : la caméra d'ombre suit la voiture, recalée sur la grille de texels (pas de scintillement)
    // Spend more texels ahead, with the same snapped light-space grid.
    const onboard77=this.cams.mode==='tcam'||this.cams.mode==='cockpit'||this.cams.mode==='nose'
    const focus77=this.shadowFocus.copy(follow.position)
    if(onboard77){
      const fw=follow.matrixWorld.elements
      focus77.addScaledVector(this.shadowAhead.set(-fw[8],-fw[9],-fw[10]).normalize(),.39*this.q.shadowRange)
    }
    followSun(this.sun,this.sunDir,focus77)
    if(!this.show.active && (this.mobile || this.q.name==='low' || this.q.name==='medium'))
      this.carShadow?.advance(this.rig.root,this.sun)
    // On the stationary grid the same depth map was drawn every frame.
    // Invalidate on any change of focus, map allocation or launch. Keep
    // refreshing steering and foliage at a lower rate while stopped.
    const fixedShadow=this.mobile && !this.show.active && game.field?.ctrl.phase==='lights' &&
      c.speed<.1 && !this.camFollow && !this.contextLost
    const shadow=this.sun.shadow
    shadow.autoUpdate=!fixedShadow
    if(fixedShadow) {
      shadow.needsUpdate=!shadow.map || this.gridShadowTick++%8===0 ||
        this.lastGridShadow.distanceToSquared(this.sun.target.position)>.0001
      if(shadow.needsUpdate)this.lastGridShadow.copy(this.sun.target.position)
    }else this.gridShadowTick=0
    treeUniforms.uSunV.value.copy(this.sunDir).transformDirection(this.cams.cam.matrixWorldInverse); TreesOrig.treeUniforms.uSunV.value.copy(treeUniforms.uSunV.value)
    const ph = this.probeHide ??= [this.car, this.fx.group, this.mirrors.group, this.rain.mesh, ...(this.carSpray ? [this.carSpray.group] : []), ...(this.flare ? [this.flare.flare] : [])]
    const beforeProbes=this.r.info.render.triangles
    this.probe?.update(this.r, this.scene, this.car.position, ph)
    this.tprobes?.update(this.r, this.scene, this.car.position, ph)
    this.probeTriangles=Math.max(0,this.r.info.render.triangles-beforeProbes)
    if (this.lmU) this.lmU.uLMSun.value.copy(this.sun.color).multiplyScalar(this.sun.intensity)
    // The local mirror is only visible inside pools (>1.9 mm). A thin
    // film gets the cross sections alone, including after a drying lap.
    const mirrorWater = this.fxLevel<2 && game.env.wetness>.68 ? wetU.uWet.value : 0
    if (!diag.safe && (this.q.name === 'ultra' || (this.q.name === 'high' && !this.mobile)) && this.asph && !this.planar && mirrorWater > .2 && urlQ().get('planar') !== '0') this.planar = new PlanarWet(this.canvas.width, this.canvas.height)
    if (this.planar && this.surf) this.planar.update(this.r, this.scene, this.cams.cam, this.car.position, this.surf, mirrorWater, this.planarHide(), dt)
    this.mirrors.update(this.scene, follow, this.cams.cam, (this.cams.mode === 'cockpit' || (this.carId === 'gt296' && this.cams.mode === 'helmet')) && !this.show.active, this.cams.rear, this.mirrorHide(), this.mirrorPass)
    if (DBG_OVR === 'nomap' && !this.dbgDone) { this.dbgDone = true; this.rig.root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as unknown as Record<string, unknown>[]) { for (const k of Object.keys(mt)) if ((mt[k] as THREE.Texture)?.isTexture) mt[k] = null; (mt as unknown as THREE.Material).needsUpdate = true } }) }
    if ((DBG_OVR === 'an1' || DBG_OVR === 'nomip') && !this.dbgDone) { this.dbgDone = true; this.rig.root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as unknown as Record<string, unknown>[]) { for (const k of Object.keys(mt)) { const t = mt[k] as THREE.Texture; if (t?.isTexture) { t.anisotropy = 1; if (DBG_OVR === 'nomip') t.minFilter = THREE.LinearFilter; t.needsUpdate = true } } } }) }
    if (DBG_OVR === 'fs' && !this.dbgDone) { this.dbgDone = true; this.rig.root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; for (const mt of (Array.isArray(m.material) ? m.material : [m.material])) { mt.side = THREE.FrontSide; mt.needsUpdate = true } }) }
    if (DBG_OVR && DBG_OVR.length === 1 && !this.scene.overrideMaterial) this.scene.overrideMaterial = DBG_OVR === 'n' ? new THREE.MeshNormalMaterial() : DBG_OVR === 's' ? new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.4, metalness: 0.5 }) : DBG_OVR === 'd' ? new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide }) : DBG_OVR === 'l' ? new THREE.MeshLambertMaterial({ color: 0xcccccc }) : new THREE.MeshBasicMaterial({ color: 0xffffff })
    // Only the main view. Probes and mirrors need their own frusta.
    const visibility = this.tightCull && this.track ? this.trackVisibility : null
    try {
      if (visibility) visibility.begin(this.track!, this.cams.cam)
      if (this.composer) this.renderComposer(dt)
      else {
        this.r.render(this.scene, this.cams.cam)
        this.directResolve?.render(this.r,this.fxLevel,CAS,this.cams.speedFx)
      }
    } finally { visibility?.end() }
  }
  /** Apply the subpixel pattern only to the race camera. */
  renderComposer(dt:number) {
    const C=this.composer!
    C.readBuffer=C.renderTarget1
    C.writeBuffer=C.renderTarget2
    this.history?.begin(C.readBuffer.width,C.readBuffer.height,dt)
    try { C.render(dt) }
    finally { this.history?.restore() }
  }
  /** libère une piste entière avant de réutiliser le même canvas et son contexte WebGL. */
  async dispose() {
    if (this.disposed) return
    const stopped=this.stopStreaming()
    // On loss, detach Three's restore handler synchronously. In-flight
    // downloads already guard against publishing into this dead renderer.
    if(!this.contextLost)await stopped
    this.disposed = true
    this.gpuSample.dispose()
    this.carSeq++
    this.pendingCar?.request.abort()
    this.lightingRequest.abort()
    this.reflections.dispose()
    if (this.contextLostHandler) this.canvas.removeEventListener('webglcontextlost', this.contextLostHandler)
    if (this.show.active) this.exitShowroom()
    else { this.studioEnv?.dispose(); this.studioEnv = null }
    this.releaseCarCache()
    if (this.w11Rig && this.w11Rig.root.parent !== this.car) disposeTree(this.w11Rig.root)
    this.parked.clear(disposeTree); this.lodIn.clear()
    this.irradiance?.dispose(); this.irradiance = null
    this.routeLight?.dispose(); this.routeLight = null
    this.compactReflections?.dispose(); this.compactReflections = null
    this.relief=null;this.footprintData=null;this.contactPatch=undefined
    this.probe?.dispose(); this.probe = null
    this.tprobes?.dispose(); this.tprobes = null
    this.scene.environment = null
    this.dome?.dispose(); this.dome = null
    this.fallbackEnv?.dispose(); this.fallbackEnv = null
    this.planar?.dispose(); this.planar = null
    this.grade?.disposeTexture(); this.grade = null
    this.night?.group.removeFromParent()
    this.night?.dispose(); this.night = null
    if (this.nlmP) { void this.nlmP.then(lm => lm?.tex.dispose()); this.nlmP = null }
    this.flora?.dispose();this.flora=null
    this.boards.dispose()
    this.skid?.dispose()
    this.treeShadows.depth.dispose(); this.treeShadows.distance.dispose()
    this.grain47?.dispose(); this.grain47 = null
    this.paving?.dispose(); this.paving=null
    this.trkState?.dispose(); this.trkState = null
    if (this.asph) { this.asph.mic.dispose(); asphaltU.uAMic.value = null; this.asph = null }
    if (this.detail) {
      for (const pair of Object.values(this.detail.tex)) { pair.col.dispose(); pair.nrm.dispose() }
      this.detail = null
    }
    this.scene.overrideMaterial?.dispose(); this.scene.overrideMaterial = null
    if (this.composer) {
      for (const pass of this.composer.passes) (pass as unknown as { dispose?: () => void }).dispose?.()
      this.composer.dispose(); this.composer = null
    }
    this.carSpray?.dispose(); this.carSpray = null
    this.rain?.dispose()
    this.drops?.cv.remove()
    this.directResolve?.dispose(); this.directResolve=null
    this.mirrors?.dispose()
    disposeTree(this.scene); this.scene.clear()
    clearSharedAssets(this.cacheNamespace)
    // The next circuit reuses this canvas and its WebGL context.
    if(!this.contextLost)this.r.resetState()
    this.r.dispose()
    this.track = null; this.tiles = null; this.kerbs = null
    await stopped
  }
}
