/** Nuit (Marina Bay) : éclairage « projecteurs » cuit dans l'émission des matériaux, et vibreurs rayés.
 *
 *  Le vrai circuit est éclairé par ~1 500 projecteurs LED (≈ 3 000 lux sur la piste, 4× un stade) : la piste, les murs, l'herbe et les
 *  façades proches sont donc lumineux et très lisibles, sans zones d'ombre entre les lampadaires. Ici :
 *   - lightmap.png (source/marina/marina_night.py) = éclairement vu de dessus, 1 texel = `res` m, repère du jeu ;
 *   - chaque matériau de la scène (classe extras.w11_class) reçoit un shader qui multiplie son émission par mix(lo, hi, carte(x, z)) :
 *     aucune lumière dynamique, donc le même rendu à tous les niveaux de qualité (mobile compris) ; les vraies lumières (night.ts) s'ajoutent ;
 *   - classe « kerb » (bandes orange du modèle = vibreurs) : bandes alternées orange / blanc le long de la piste (s par sommet, aKS).
 *  Réglages en direct : ?nl=0 (désactive) · ?nlk=1.2 (gain global) · ?nllo= ?nlhi= (bornes de la carte) · ?kw=0.8 (largeur des bandes, m). */
import * as THREE from 'three'
import { newSample, type TrackSurface } from '../track/surface.ts'

export interface NightLM { tex: THREE.Texture; box: THREE.Vector4 }

/** k : facteur sur l'émission cuite dans le glTF (marina_tables.NIGHT_EMISSIVE) ; lo/hi : multiplicateur là où la carte vaut 0 / 1 */
export interface NightClassLook { k: number; lo: number; hi: number; d?: number }
export const NIGHT_CLASS: Record<string, NightClassLook> = {
  road: { k: 2.0, lo: 0.62, hi: 1.55, d: 0.55 }, kerb: { k: 3.3, lo: 0.7, hi: 1.5 }, paint: { k: 3.4, lo: 0.7, hi: 1.5 },
  barrier: { k: 3.0, lo: 0.6, hi: 1.6 }, banner: { k: 1.5, lo: 0.7, hi: 1.45 }, grass: { k: 2.3, lo: 0.5, hi: 1.5 }, gravel: { k: 2.3, lo: 0.5, hi: 1.5 },
  building: { k: 1.5, lo: 0.7, hi: 1.5 }, cutout: { k: 1.9, lo: 0.7, hi: 1.5 }, stand: { k: 2.0, lo: 0.7, hi: 1.5 }, crowd: { k: 1.5, lo: 0.8, hi: 1.4 },
  other: { k: 1.9, lo: 0.7, hi: 1.5 }, tree: { k: 2.0, lo: 0.5, hi: 1.4 }, bush: { k: 2.0, lo: 0.5, hi: 1.4 },
}

export async function loadNightLM(trackDir: string): Promise<NightLM | null> {
  try {
    if (new URLSearchParams(location.search).get('nl') === '0') return null
    const r = await fetch(trackDir + 'lightmap.json'); if (!r.ok) return null
    const m = await r.json() as { x0: number; z0: number; w: number; h: number; res: number }
    const tex = await new THREE.TextureLoader().loadAsync(trackDir + 'lightmap.png')
    tex.colorSpace = THREE.NoColorSpace; tex.flipY = false; tex.generateMipmaps = false
    tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
    return { tex, box: new THREE.Vector4(m.x0, m.z0, 1 / (m.w * m.res), 1 / (m.h * m.res)) }
  } catch { return null }
}

const P = () => new URLSearchParams(location.search)
const num = (k: string, d: number) => { const v = P().get(k); return v !== null && v !== '' ? Number(v) : d }

function patch(mt: THREE.MeshStandardMaterial, lm: NightLM, L: NightClassLook, kerb: boolean) {
  const gk = num('nlk', 1), lo = num('nllo', L.lo), hi = num('nlhi', L.hi)
  mt.emissiveIntensity = L.k * gk
  if (L.d && !mt.userData.nld) { mt.userData.nld = true; mt.color.multiplyScalar(num('nld', 1) * L.d) }   // asphalte plus sombre : les lignes blanches et les vibreurs ressortent
  // 11001Mtl_93 = lignes / marquages du modèle (alpha ≤ 0,3 dans la texture : quasi invisibles) → opacité ×3 : traits blancs nets
  if ((mt.userData as { w11_src?: string }).w11_src === '11001Mtl_93') mt.opacity = num('lop', 3.2)
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  const U = { uNL: { value: lm.tex }, uNLB: { value: lm.box }, uNLG: { value: new THREE.Vector2(lo, hi) }, uKW: { value: num('kw', 0.8) } }
  mt.userData.nlU = U
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    Object.assign(sh.uniforms, U)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vNLW;${kerb ? '\nattribute float aKS; varying float vKS;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 nw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          nw = instanceMatrix * nw;
        #endif
        vNLW = (modelMatrix * nw).xyz; ${kerb ? 'vKS = aKS;' : ''} }`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vNLW; uniform sampler2D uNL; uniform vec4 uNLB; uniform vec2 uNLG;${kerb ? '\nvarying float vKS; uniform float uKW;' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float nl = texture2D(uNL, (vNLW.xz - uNLB.xy) * uNLB.zw).r;
        ${kerb ? `float kb = mod(floor(vKS / uKW), 2.0);
        float el = dot(totalEmissiveRadiance, vec3(0.3, 0.55, 0.15));
        totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(el * 1.9), kb);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.6), kb);` : ''}
        totalEmissiveRadiance *= mix(uNLG.x, uNLG.y, nl);
      }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + (kerb ? '|nlk' : '|nl')
  mt.needsUpdate = true
}

/** distance le long de la piste (s, m) par sommet pour les meshes de classe « kerb » : les bandes d'un vibreur sont perpendiculaires à la piste */
function annotateKerbS(m: THREE.Mesh, surf: TrackSurface) {
  const g = m.geometry as THREE.BufferGeometry, pos = g.getAttribute('position')
  if (!pos || g.getAttribute('aKS')) return
  const tmp = newSample(), v = new THREE.Vector3(), L = surf.length, a = new Float32Array(pos.count)
  let hint = -1, s0 = 0
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)
    const sm = surf.sample(v.x, v.z, hint, tmp); hint = sm.i
    let s = sm.s
    if (i === 0) s0 = s; else { let ds = s - s0; ds -= Math.round(ds / L) * L; s = s0 + ds }
    a[i] = s
  }
  g.setAttribute('aKS', new THREE.BufferAttribute(a, 1))
}

/** applique la carte de lumière (et les vibreurs rayés) à une tuile fraîchement chargée ; les matériaux partagés ne sont traités qu'une fois */
export function applyNightTile(root: THREE.Object3D, lm: NightLM, surf: TrackSurface | null): number {
  let n = 0
  root.updateMatrixWorld(true)
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return
    for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
      const ud = mt.userData as { w11_class?: string; w11_src?: string }
      const cls = ud.w11_src === '11001Mtl_16' ? 'kerb' : ud.w11_class        // bandes orange du modèle = vibreurs, même dans les tuiles déjà déployées (classe « paint »)
      // la baie : le modèle l'exporte « métal 1, rugosité 0 » = un miroir de ciel noir ; une eau de nuit est bleu sombre, brillante, avec des reflets de lumières
      if (cls === 'water' && mt.isMeshStandardMaterial && !mt.userData.nlWater) {
        mt.userData.nlWater = true; mt.metalness = 0.15; mt.roughness = 0.2; mt.color.setHex(0x0b2a3a)
        mt.emissiveMap = null; mt.emissive.setHex(0x07202e); mt.emissiveIntensity = 1; mt.needsUpdate = true
      }
      const L = cls ? NIGHT_CLASS[cls] : undefined
      if (!L || !mt.isMeshStandardMaterial) continue
      const kerb = cls === 'kerb'
      if (kerb) { if (!surf) continue; annotateKerbS(m, surf) }
      if (!mt.userData.nlU) { patch(mt, lm, L, kerb); n++ }
    }
  })
  return n
}
