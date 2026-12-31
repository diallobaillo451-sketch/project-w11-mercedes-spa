/** Livrées 2020 : association des matériaux LOD aux matériaux haute définition.
 *  Le nom exact rate souvent (suffixe .L1, rôle seul). On retombe alors sur le rôle
 *  (peinture, carbone, pneu, jante, décal, feu). Une peinture à metalness 0,8 sous le ciel
 *  HDRI sort argentée : on la ramène à une peinture vernie (métal bas + clearcoat). */
import * as THREE from 'three'
import { linearMaps } from './optics.ts'
import { urlQ } from '../urlq.ts'

export type Pbr = THREE.MeshStandardMaterial

export function matRole(name: string): string {
  const n = name.toLowerCase()
  if (/paint|merc1|livery/.test(n)) return 'paint'
  if (/carbon/.test(n)) return 'carbon'
  if (/tyre|tire|pneu/.test(n)) return 'tyre'
  if (/hub|rim/.test(n) && !/blur/.test(n)) return 'hub'
  if (/decal|logo|number|stripe|werace/.test(n)) return 'decal'
  if (/light|led|lamp/.test(n)) return 'light'
  if (/disc|brake/.test(n)) return 'disc'
  if (/glass|visor/.test(n)) return 'glass'
  if (/caliper/.test(n)) return 'caliper'
  return 'other'
}
export function normMat(name: string) {
  return name.toLowerCase().replace(/(\.\d+)+$/g, '').replace(/\.l\d+$/i, '').replace(/_l\d+$/i, '')
}

/** Paint response is selected by finish and graphics tier. */
type Tier = 'low' | 'medium' | 'high' | 'ultra'
let TIER: Tier = 'high'
export function setPaintTier(t: string) { TIER = (['low', 'medium', 'high', 'ultra'].includes(t) ? t : 'high') as Tier }
const rich = () => TIER === 'high' || TIER === 'ultra'
let peel: THREE.DataTexture | null = null, weave: THREE.DataTexture | null = null
/** bruit lisse périodique → carte normale (peau d'orange du vernis) */
function peelTex() {
  if (peel) return peel
  const N = 128, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let o = 0; o < 3; o++) { const g = 8 << o, G = new Float32Array(g * g).map(() => rnd())
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const fx = x / N * g, fy = y / N * g, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0
      const s = (a: number, b: number) => G[((b % g) * g) + (a % g)], sm = (t: number) => t * t * (3 - 2 * t)
      h[y * N + x] += (s(x0, y0) * (1 - sm(tx)) + s(x0 + 1, y0) * sm(tx)) * (1 - sm(ty)) + (s(x0, y0 + 1) * (1 - sm(tx)) + s(x0 + 1, y0 + 1) * sm(tx)) * sm(ty) } }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]
    const v = new THREE.Vector3(-dx * 2, -dy * 2, 1).normalize(), i = (y * N + x) * 4
    d[i] = (v.x * 0.5 + 0.5) * 255; d[i + 1] = (v.y * 0.5 + 0.5) * 255; d[i + 2] = (v.z * 0.5 + 0.5) * 255; d[i + 3] = 255 }
  peel = new THREE.DataTexture(d, N, N); peel.wrapS = peel.wrapT = THREE.RepeatWrapping; peel.repeat.set(6, 6); peel.generateMipmaps = true; peel.minFilter = THREE.LinearMipmapLinearFilter; peel.magFilter = THREE.LinearFilter; peel.needsUpdate = true
  return peel
}
/** sergé 2×2 (twill) : brins alternés, bombés → carte normale */
function weaveTex() {
  if (weave) return weave
  const N = 64, C = 8, d = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const cx = Math.floor(x / C), cy = Math.floor(y / C), over = ((cx + cy) >> 1) & 1   // décalage diagonal = sergé
    const u = (x % C + 0.5) / C - 0.5, v = (y % C + 0.5) / C - 0.5
    // brin horizontal (over) ou vertical : bombé dans sa largeur, pincé à ses extrémités
    const nx = over ? u * 0.25 : u * 1.6, ny = over ? v * 1.6 : v * 0.25
    const n = new THREE.Vector3(-nx, -ny, 1).normalize(), i = (y * N + x) * 4
    d[i] = (n.x * 0.5 + 0.5) * 255; d[i + 1] = (n.y * 0.5 + 0.5) * 255; d[i + 2] = (n.z * 0.5 + 0.5) * 255; d[i + 3] = 255 }
  weave = new THREE.DataTexture(d, N, N); weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.repeat.set(40, 40); weave.generateMipmaps = true; weave.minFilter = THREE.LinearMipmapLinearFilter; weave.magFilter = THREE.LinearFilter; weave.needsUpdate = true
  return weave
}
// Visual targets for the 2020 liveries, not measured factory paint specifications.
// Metallic flakes sit under a dielectric coat. Keep bright printed marks dielectric.
const finishes = {
  graphite: { rough: .445, metal: .115, coat: .34, blur: .285, spec: .58 },
  satin: { rough: .495, metal: .015, coat: .27, blur: .315, spec: .74 },
  pearl: { rough: .385, metal: .14, coat: .53, blur: .21, spec: .75 },
  gloss: { rough: .365, metal: .02, coat: .58, blur: .195, spec: .76 },
}
export function paintFinish(name: string) {
  if (/^(merc1|mercedes_paint)/i.test(name)) return finishes.graphite
  if (/^(redbull|ferrari|alphatauri)_paint/i.test(name)) return finishes.satin
  if (/^(racingpoint|alfaromeo|mclaren)_paint/i.test(name)) return finishes.pearl
  return finishes.gloss
}
export const beadWet = { value: 0 }

/** Rain beads in clearcoat UV coordinates, locked to the moving bodywork.
 * Fade when a cell occupies less than a few pixels. No extra texture unit. */
function coatWeather(p: THREE.MeshPhysicalMaterial) {
  const prior = p.onBeforeCompile, priorKey = p.customProgramCacheKey
  p.onBeforeCompile = (sh, renderer) => {
    prior.call(p, sh, renderer)
    sh.uniforms.w11BeadWet = beadWet
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float w11BeadWet;')
      .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
      #if defined(USE_CLEARCOAT_NORMALMAP) && defined(USE_CLEARCOAT)
        vec2 coatFootprint = fwidth(vClearcoatNormalMapUv);
        float peelWeight = 1. - smoothstep(.018,.11,max(coatFootprint.x,coatFootprint.y));
        clearcoatNormal = normalize(mix(nonPerturbedNormal,clearcoatNormal,peelWeight));
        if (w11BeadWet > 0.01) {
          vec2 uvDrop = vClearcoatNormalMapUv * 42.0;
          vec2 du = fwidth(uvDrop);
          float detailDrop = 1.0 - smoothstep(0.06, 0.25, max(du.x, du.y));
          if (detailDrop > 0.0) {
            vec3 seedDrop = fract(floor(uvDrop).xyx * vec3(0.1031,0.1030,0.0973));
            seedDrop += dot(seedDrop, seedDrop.yzx + 33.33);
            vec3 rndDrop = fract((seedDrop.xxy + seedDrop.yzz) * seedDrop.zyx);
            vec2 radial = fract(uvDrop) - 0.5 - (rndDrop.xy - 0.5) * 0.46;
            float radiusDrop = mix(0.05, 0.24, rndDrop.z);
            float capDrop = 1.0 - smoothstep(0.5 * radiusDrop, radiusDrop, length(radial));
            clearcoatNormal = normalize(clearcoatNormal + tbn2 * vec3(radial, 0.0)
              * (capDrop * w11BeadWet * detailDrop * 2.8));
          }
        }
      #endif`)
  }
  p.customProgramCacheKey = () => priorKey.call(p) + '|coat-weather'
}
export function glossPaint(mt: Pbr) {
  if (mt.userData.liv) return
  mt.userData.liv = 1
  const role = matRole(mt.name), p = mt as THREE.MeshPhysicalMaterial
  linearMaps(mt)
  if (role === 'carbon') { carbon(mt); return }
  if (role === 'hub') { rim(mt); return }
  // Preserve the tyre wear shader, transparency, decals and emissive brake animation.
  if (role === 'tyre') {
    mt.metalness = 0
    if (!mt.roughnessMap) mt.roughness = 0.63
    return
  }
  if (role === 'disc' && !/safety|gt296/i.test(mt.name)) {
    // Carbon-carbon brake rotor, with an existing normal map on EXT_Disc.
    if (!mt.metalnessMap) mt.metalness = 0.04
    if (!mt.roughnessMap) mt.roughness = 0.53
    return
  }
  if (role === 'caliper') {
    if (!mt.metalnessMap) mt.metalness = 0.48
    if (!mt.roughnessMap) mt.roughness = 0.38
    return
  }
  if (role === 'glass' && !/strip|tearoff/i.test(mt.name)) {
    if (!mt.roughnessMap) mt.roughness = THREE.MathUtils.clamp(mt.roughness, 0.07, 0.18)
    if (!mt.metalnessMap) mt.metalness = 0
    return
  }
  if (role !== 'paint') return
  if (/safety/i.test(mt.name)) { mt.metalness = Math.min(mt.metalness, 0.5); mt.roughness = Math.max(mt.roughness, 0.28); return }
  const finish = paintFinish(mt.name)
  const lacquer = urlQ().get('lacquer') !== '0'
  const graphite = finish === finishes.graphite
  const grain=TIER!=='low' ? `
        #ifdef USE_MAP
          // Metallic flakes in atlas space. Cut the modulation before its
          // footprint becomes subpixel so the highlight stays stable.
          vec2 cell60=vMapUv*3072.;
          vec2 footprint60=fwidth(cell60);
          float detail60=(1.-smoothstep(.7,1.85,max(footprint60.x,footprint60.y)))*
            (1.-smoothstep(2.,6.,length(vViewPosition)))*(1.-coverage);
          vec3 hash60=fract(floor(cell60).xyx*vec3(.1031,.103,.0973));
          hash60+=dot(hash60,hash60.yzx+33.33);
          float flake60=(fract((hash60.x+hash60.y)*hash60.z)-.5)*detail60;
          roughnessFactor=clamp(roughnessFactor-.085*flake60,.15,1.);
          diffuseColor.rgb*=1.+.085*flake60;
        #endif` : ''
  mt.metalness = finish.metal
  mt.roughness = Math.max(finish.rough, TIER === 'low' ? .4 : 0)
  if (mt.map) {
    const prior = mt.onBeforeCompile, priorKey = mt.customProgramCacheKey
    mt.onBeforeCompile = (sh, renderer) => {
      prior.call(mt, sh, renderer)
      sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        // Approximate ink coverage from neutral bright pixels in the existing linear atlas.
        float inkHi = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        float inkLo = min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        float ink = smoothstep(0.24, 0.74, inkLo) * (1.0 - smoothstep(0.06, 0.25, inkHi - inkLo));
        // Bright coloured sponsor inks also cover the metallic base. They
        // share the continuous upper clearcoat but not the graphite lobe.
        float pigment = smoothstep(.065,.24,inkHi-inkLo)*smoothstep(.15,.43,inkHi);
        // Vivid base paint is not automatically an ink. Keep the satin
        // diffuse lobe on red and the pearl reflection on papaya.
        float coverage = max(ink,pigment*${graphite ? '1.' : '.18'});
        // Saturated racing pigments need headroom for the reflected sky.
        // Leave white lettering untouched and soften the brightest dye.
        float dye63=pigment*(1.-ink)*smoothstep(.20,.89,inkHi);
        diffuseColor.rgb*=1.-dye63*.22;
        metalnessFactor *= 1.0 - coverage;
        roughnessFactor = mix(roughnessFactor, 0.43, coverage);
        ${grain}`)
        .replace('#include <lights_physical_fragment>', `
          // Filter each lobe once in lights_physical_fragment. Applying
          // the base normal variance again here smears the lacquer.
          #include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            // Do not undo the anti-aliasing floor on sub-pixel decals.
            float film63=ink*.32*(1.-smoothstep(.06,.13,material.clearcoatRoughness));
            material.clearcoatRoughness=mix(material.clearcoatRoughness,.04,film63);
          #endif`)
        .replace('#include <opaque_fragment>', `
          // Compress the specular lobe continuously without tinting the base print.
          vec3 shine = max(outgoingLight - totalDiffuse - totalEmissiveRadiance, vec3(0.0));
          float peakShine = max(max(shine.r, shine.g), shine.b);
          // Allow a real sky reflection to pass into HDR bloom. Roll
          // off only high radiance spikes, preserving the specular hue.
          float excessShine = max(peakShine - 0.86, 0.0);
          outgoingLight -= shine * (excessShine / (2.1 + excessShine)) * (excessShine / max(peakShine, 0.001));
          #include <opaque_fragment>`)
    }
    mt.customProgramCacheKey = () => priorKey.call(mt) + '|pigment86:'+Number(graphite)+':'+Number(!!grain)
  }
  mt.envMapIntensity = TIER === 'low' ? .74 : .8
  if (p.isMeshPhysicalMaterial) {
    // Preserve a broad graphite base and resolve the narrower lacquer reflection separately.
    p.ior = 1.5
    p.clearcoat = lacquer ? 1 : finish.coat
    p.clearcoatRoughness = lacquer ? (graphite ? .049 : finish === finishes.satin ? .060 : finish === finishes.pearl ? .043 : .035) : finish.blur
    p.specularIntensity = finish.spec
    if (rich() && !p.clearcoatNormalMap) {
      // Sub-degree orange peel. Large tilts scatter the reflected roofline
      // into isolated patches across the nose. Rain beads have their own slope.
      p.clearcoatNormalMap = peelTex()
      p.clearcoatNormalScale = new THREE.Vector2(.023,.023)
      coatWeather(p)
    }
  }
  mt.userData.w11Paint = { r: mt.roughness, cr: p.clearcoatRoughness ?? 0, coat: p.clearcoat ?? 0 }
}
/** pneus v2 · jantes : magnésium forgé peint (satiné, non métallique sous la peinture), vernis fin en Haute/Ultra, voile de poussière
 *  de frein (base un peu plus mate et plus terne) ; les cache-jantes chromés éventuels gardent leur métal. Toutes les équipes. */
function rim(mt: Pbr) {
  const p = mt as THREE.MeshPhysicalMaterial
  if (mt.metalness < 0.6) { mt.metalness = Math.min(mt.metalness, 0.1); mt.roughness = THREE.MathUtils.clamp(mt.roughness, 0.36, 0.6) }
  else mt.roughness = THREE.MathUtils.clamp(mt.roughness, 0.22, 0.45)
  // Generic team atlases contain a bright silver wheel face.
  const teamHub = /_wheel_hub$/i.test(mt.name) && !/merc/i.test(mt.name)
  mt.color.multiplyScalar(teamHub ? .12 : .94)
  mt.envMapIntensity = teamHub ? .56 : 1
  if (teamHub && !/alphatauri/i.test(mt.name)) {
    mt.metalness=.16; mt.roughness=.41
    const prior=mt.onBeforeCompile,key=mt.customProgramCacheKey()
    mt.onBeforeCompile=(sh,r)=>{
      prior.call(mt,sh,r)
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vRim59;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRim59=vec2(length(position.yz),abs(position.x));')
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vRim59;')
        .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
          float lock59=1.-smoothstep(.026,.034,vRim59.x);
          float lip59=smoothstep(.147,.154,vRim59.x)*(1.-smoothstep(.161,.167,vRim59.x));
          float recess59=(1.-smoothstep(.04,.15,vRim59.y))*(1.-smoothstep(.166,.19,vRim59.x));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.29,.268,.24),lock59)*(.96+.46*lip59);
          metalnessFactor=mix(metalnessFactor,.81,lock59);
          roughnessFactor=mix(roughnessFactor+.09*recess59,.31,max(lock59,lip59));`)
        .replace('#include <aomap_fragment>',`#include <aomap_fragment>
          reflectedLight.indirectDiffuse*=1.-.71*recess59;
          reflectedLight.indirectSpecular*=1.-.82*recess59;`)
    }
    mt.customProgramCacheKey=()=>key+'|forged59'
  }
  if (p.isMeshPhysicalMaterial && TIER !== 'low') { p.clearcoat = 0.35; p.clearcoatRoughness = 0.18 }
}
function carbon(mt: Pbr) {
  const p = mt as THREE.MeshPhysicalMaterial
  mt.metalness = 0
  mt.roughness = THREE.MathUtils.clamp(mt.roughness, 0.4, 0.52)
  mt.envMapIntensity = 1
  if (!mt.normalMap && TIER !== 'low') { mt.normalMap = weaveTex(); mt.normalScale = new THREE.Vector2(0.22, 0.22) }
  if (weave && mt.normalMap === weave) {
    const prior = mt.onBeforeCompile, key = mt.customProgramCacheKey()
    mt.onBeforeCompile = (sh, r) => {
      prior.call(mt,sh,r)
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_NORMALMAP
          vec2 fibrePx = fwidth(vNormalMapUv) * 8.;
          float unresolved = smoothstep(.23,.82,max(fibrePx.x,fibrePx.y));
          vec3 yarn60=normal-nonPerturbedNormal;
          float strand60=(1.-unresolved)*(1.-smoothstep(2.,5.,length(vViewPosition)));
          float resin60=clamp(8.*dot(yarn60,yarn60),0.,1.)*strand60;
          roughnessFactor=clamp(roughnessFactor-.085*resin60,.24,1.);
          diffuseColor.rgb*=1.+.24*resin60;
          normal = normalize(mix(normal,nonPerturbedNormal,unresolved));
        #endif`)
    }
    mt.customProgramCacheKey = () => key + '|carbon60'
  }
  // Resin over woven carbon has a broader highlight than polished bodywork.
  if (p.isMeshPhysicalMaterial) {
    p.clearcoat = 0.28
    p.clearcoatRoughness = rich() ? 0.265 : 0.3
    p.specularIntensity = 0.62
  }
  mt.userData.w11Paint = { r: mt.roughness, cr: p.clearcoatRoughness ?? 0, coat: p.clearcoat ?? 0 }
}
/** voitures mouillées (point 11, toutes les équipes) : la pellicule d'eau lisse la base (rugosité ↓) et le vernis */
const wetMats = new Set<Pbr>()
let lastWet = -1
function applyWetness(mt: Pbr, w: number) {
  const dry = mt.userData.w11Paint as { r: number; cr: number; coat: number }
  mt.roughness = dry.r * (1 - ((mt as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial ? 0.12 : 0.38) * w)
  const p = mt as THREE.MeshPhysicalMaterial
  if (p.isMeshPhysicalMaterial) {
    p.clearcoat = dry.coat + (1 - dry.coat) * .75 * w
    // Do not turn polished clearcoat matte when a film of water forms.
    p.clearcoatRoughness = THREE.MathUtils.lerp(dry.cr, Math.min(.15,dry.cr*.72), w)
  }
}
function forgetWetMaterial(event: { target: THREE.Material }) {
  wetMats.delete(event.target as Pbr)
  event.target.removeEventListener('dispose', forgetWetMaterial)
}
export function trackWetMaterial(mt: Pbr) {
  if (!mt.userData.w11Paint || wetMats.has(mt)) return
  wetMats.add(mt)
  mt.addEventListener('dispose', forgetWetMaterial)
  if (lastWet >= 0) applyWetness(mt, lastWet)
}
export function setCarWetness(w: number) {
  w = THREE.MathUtils.clamp(w, 0, 1)
  if (w === lastWet || (w > 0 && w < 1 && Math.abs(w - lastWet) < 0.02)) return
  lastWet = w
  beadWet.value = w
  for (const mt of wetMats) applyWetness(mt, w)
}
export function readableLivery(mt: Pbr) { glossPaint(mt); trackWetMaterial(mt) }

export function bindLivery(root: THREE.Object3D, mats: Pbr[], shared: Set<THREE.Material>) {
  const byName = new Map<string, Pbr>()
  const byRole = new Map<string, Pbr>()
  for (const m of mats) {
    if (!m) continue
    byName.set(m.name, m)
    byName.set(normMat(m.name), m)
    const role = matRole(m.name)
    const prev = byRole.get(role)
    if (!prev || (!!m.map && !prev.map)) byRole.set(role, m)
  }
  const trash = new Set<THREE.Material>()
  let hit = 0, miss = 0
  root.traverse(o => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const cur = mesh.material as Pbr
    if (!cur?.isMeshStandardMaterial) return
    const hi = byName.get(cur.name) ?? byName.get(normMat(cur.name)) ?? (matRole(cur.name) !== 'other' ? byRole.get(matRole(cur.name)) : undefined)
    if (hi && hi !== cur) {
      if (!shared.has(cur)) trash.add(cur)
      mesh.material = hi
      hit++
    } else miss++
    const now = mesh.material as Pbr
    if (now?.isMeshStandardMaterial && !shared.has(now)) readableLivery(now)
  })
  for (const mt of trash) mt.dispose()
  return { hit, miss }
}

// Relative to a calibrated scene probe. Never reuse the previous probe's gain as a baseline.
export function probeGain(name: string) {
  switch (matRole(name)) {
    case 'paint': return 1.65
    case 'carbon': return 1.14
    case 'glass': return 1.42
    case 'hub': return 1.25
    case 'tyre': return .82
    default: return 1
  }
}
