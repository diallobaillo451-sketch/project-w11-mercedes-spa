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
  building: { k: 1, lo: 1, hi: 1 }, cutout: { k: 1.9, lo: 0.7, hi: 1.5 }, stand: { k: 2.0, lo: 0.7, hi: 1.5 }, crowd: { k: 1.5, lo: 0.8, hi: 1.4 },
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

const WIN_GLSL = `
uniform float uWin, uWash;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`

const P = () => new URLSearchParams(location.search)
const num = (k: string, d: number) => { const v = P().get(k); return v !== null && v !== '' ? Number(v) : d }

function patch(mt: THREE.MeshStandardMaterial, lm: NightLM, L: NightClassLook, kerb: boolean, bld = false) {
  const gk = num('nlk', 1), lo = num('nllo', L.lo), hi = num('nlhi', L.hi)
  mt.emissiveIntensity = L.k * gk
  if (L.d && !mt.userData.nld) { mt.userData.nld = true; mt.color.multiplyScalar(num('nld', 1) * L.d) }   // asphalte plus sombre : les lignes blanches et les vibreurs ressortent
  // 11001Mtl_93 = lignes / marquages du modèle (alpha ≤ 0,3 dans la texture : quasi invisibles) → opacité ×3 : traits blancs nets
  if ((mt.userData as { w11_src?: string }).w11_src === '11001Mtl_93') mt.opacity = num('lop', 3.2)
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  const U = { uNL: { value: lm.tex }, uNLB: { value: lm.box }, uNLG: { value: new THREE.Vector2(lo, hi) }, uKW: { value: num('kw', 0.8) }, uWin: { value: num('wn', 1.7) }, uWash: { value: num('wc', 1.0) } }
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
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vNLW; uniform sampler2D uNL; uniform vec4 uNLB; uniform vec2 uNLG;${kerb ? '\nvarying float vKS; uniform float uKW;' : ''}${bld ? WIN_GLSL : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float nl = texture2D(uNL, (vNLW.xz - uNLB.xy) * uNLB.zw).r;
        ${kerb ? `float kb = mod(floor(vKS / uKW), 2.0);
        float el = dot(totalEmissiveRadiance, vec3(0.3, 0.55, 0.15));
        totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(el * 1.9), kb);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.6), kb);` : ''}
        totalEmissiveRadiance *= mix(uNLG.x, uNLG.y, nl);
        ${bld ? `{ // fenêtres de bureaux allumées (grille 3,2 × 3,6 m sur les façades verticales, seulement sur les parties sombres = vitrage)
          vec3 nWd = inverseTransformDirection(normal, viewMatrix);
          if (abs(nWd.y) < 0.4 && vNLW.y > 2.5) {
            vec2 t = normalize(vec2(-nWd.z, nWd.x) + 1e-5);
            vec2 q = vec2(dot(vNLW.xz, t) / 3.2, vNLW.y / 3.6);
            vec2 id = floor(q), f = fract(q);
            float seed = floor(dot(vNLW.xz, vec2(nWd.x, nWd.z)) * 0.5);
            float r1 = h21(id + seed * 7.13), r2 = h21(id.yx * 1.7 + seed * 3.31);
            float win = smoothstep(0.10, 0.20, f.x) * smoothstep(0.10, 0.20, 1.0 - f.x) * smoothstep(0.16, 0.26, f.y) * smoothstep(0.10, 0.20, 1.0 - f.y);
            float aa = smoothstep(0.22, 0.6, fwidth(q.x) + fwidth(q.y) * 0.5);
            float on = step(0.5, r1);
            float pat = mix(win * on, 0.2, aa);
            vec3 wc = mix(vec3(1.0, 0.78, 0.5), vec3(0.72, 0.86, 1.0), step(0.62, r2));
            float glass = 1.0 - smoothstep(0.32, 0.58, dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)));
            totalEmissiveRadiance += wc * pat * glass * uWin;
            // façades colorées (LED) : ~30 % des immeubles (zones de 55 m) ont leur propre couleur de lumière sur le vitrage, plus forte en hauteur
            vec2 bc = floor(vNLW.xz / 55.0);
            float hb = h21(bc + 3.7);
            if (hb > 0.7) {
              float kc = fract(hb * 9.0);
              vec3 lc = kc < 0.2 ? vec3(0.08, 0.3, 1.0) : kc < 0.4 ? vec3(0.9, 0.1, 0.65) : kc < 0.6 ? vec3(0.03, 0.8, 0.72) : kc < 0.8 ? vec3(1.0, 0.5, 0.05) : vec3(0.45, 0.15, 1.0);
              totalEmissiveRadiance += lc * glass * (0.08 + 0.5 * smoothstep(4.0, 70.0, vNLW.y)) * uWash;
            }
          }
        }` : ''}
      }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + (kerb ? '|nlk' : bld ? '|nlb' : '|nl')
  mt.needsUpdate = true
}


/** Façades de nuit : les textures du modèle sont des photos de jour. On en dérive une carte d'émission « fenêtres » : fenêtres jaunes/orangées (déjà
 *  allumées sur la photo) très lumineuses, vitrages sombres / verts / bleus faiblement lumineux (reflet), murs clairs sans émission.
 *  Réglages : ?bn=0 (désactive) · ?bk= (gain des fenêtres, 1.1) · ?bd= (facteur de diffuse des façades, 0.55) */
function windowEmissive(map: THREE.Texture): THREE.Texture | null {
  const img = map.image as (CanvasImageSource & { width: number; height: number }) | undefined
  if (!img || !img.width || !img.height) return null
  const w = Math.min(512, img.width), h = Math.min(512, img.height)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const x = c.getContext('2d', { willReadFrequently: true }); if (!x) return null
  x.drawImage(img, 0, 0, w, h)
  const d = x.getImageData(0, 0, w, h), p = d.data
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i] / 255, g = p[i + 1] / 255, b = p[i + 2] / 255
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx, sat = mx > 0 ? (mx - mn) / mx : 0
    let hue = 0
    if (mx > mn) { const dd = mx - mn; hue = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4; hue *= 60; if (hue < 0) hue += 360 }
    let k = 0, R = r, G = g, B = b
    if (hue >= 18 && hue <= 64 && sat >= 0.26 && v >= 0.48) k = 1                     // fenêtre allumée (jaune / orangé)
    else if (v < 0.3) { k = 0.18; B = Math.min(1, b * 1.3 + 0.05) }                    // vitre sombre : reflet bleuté
    else if (sat >= 0.15 && v >= 0.2 && v <= 0.78 && hue >= 85 && hue <= 255) k = 0.3   // vitrage vert / bleu (tours de verre)
    p[i] = Math.min(255, R * k * 255); p[i + 1] = Math.min(255, G * k * 255); p[i + 2] = Math.min(255, B * k * 255); p[i + 3] = 255
  }
  x.putImageData(d, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = map.flipY; t.wrapS = map.wrapS; t.wrapT = map.wrapT; t.channel = map.channel; t.anisotropy = map.anisotropy
  t.needsUpdate = true
  return t
}

function nightBuilding(mt: THREE.MeshStandardMaterial) {
  if (mt.userData.nlb || !mt.map) return
  mt.userData.nlb = true
  const t = windowEmissive(mt.map); if (!t) return
  mt.emissiveMap = t; mt.emissive.setRGB(1, 1, 1); mt.emissiveIntensity = num('bk', 1.3)
  mt.color.multiplyScalar(num('bd', 0.6)); mt.needsUpdate = true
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
      if (!mt.userData.nlU) { patch(mt, lm, L, kerb, cls === 'building' && (mt.userData as { mid?: number }).mid !== 1 && num('bn', 1) !== 0); n++ }
      if (cls === 'building' && num('bn', 1) !== 0 && (mt.userData as { mid?: number }).mid !== 1) nightBuilding(mt)   // mid 1 = sol de fond (pas une façade)
    }
  })
  return n
}
