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
  road: { k: 2.0, lo: 0.4, hi: 1.95, d: 0.5 }, kerb: { k: 3.3, lo: 0.7, hi: 1.5 }, paint: { k: 3.4, lo: 0.7, hi: 1.5 },
  barrier: { k: 3.0, lo: 0.6, hi: 1.6 }, banner: { k: 1.5, lo: 0.7, hi: 1.45 }, grass: { k: 2.3, lo: 0.5, hi: 1.5 }, gravel: { k: 2.3, lo: 0.5, hi: 1.5 },
  building: { k: 1.5, lo: 0.7, hi: 1.5 }, cutout: { k: 1.9, lo: 0.7, hi: 1.5 }, stand: { k: 2.0, lo: 0.7, hi: 1.5 }, crowd: { k: 1.5, lo: 0.8, hi: 1.4 },
  other: { k: 1.9, lo: 0.7, hi: 1.5 }, tree: { k: 2.0, lo: 0.5, hi: 1.4 }, bush: { k: 2.0, lo: 0.5, hi: 1.4 },
}

/** Yas uses emissive factors authored in its GLTFs; keep their baseline and only modulate with the lamp-derived lightmap. */
const YAS_NIGHT_CLASS: Record<string, NightClassLook> = {
  ...NIGHT_CLASS,
  // asphalte / vibreurs / dégagements : émission du modèle (facteurs 1,5–1,9 × texture) ramenée à un asphalte éclairé par projecteurs ;
  // à k = 1 la piste saturait en blanc moucheté (« des trucs sur la piste »)
  road: { k: 0.34, lo: 0.42, hi: 2.3 }, kerb: { k: 0.6, lo: 0.6, hi: 1.75 }, paint: { k: 0.8, lo: 1.0, hi: 1.8 },
  barrier: { k: 1.0, lo: 1.0, hi: 1.8 }, banner: { k: 1.0, lo: 1.0, hi: 1.55 }, grass: { k: 1.0, lo: 1.0, hi: 1.5 }, gravel: { k: 1.0, lo: 1.0, hi: 1.5 },
  building: { k: 1.0, lo: 1.0, hi: 1.5 }, cutout: { k: 1.0, lo: 1.0, hi: 1.5 }, stand: { k: 1.0, lo: 1.0, hi: 1.4 }, crowd: { k: 1.0, lo: 1.0, hi: 1.35 },
  other: { k: 1.0, lo: 1.0, hi: 1.5 }, tree: { k: 1.0, lo: 1.0, hi: 1.35 }, bush: { k: 1.0, lo: 1.0, hi: 1.35 },
  carpet: { k: 0.6, lo: 1.0, hi: 1.7 }, fence: { k: 1.0, lo: 0.15, hi: 1.75 }, glass: { k: 1.0, lo: 0.25, hi: 1.6 },
  lamp: { k: 1.0, lo: 1.0, hi: 1.8 }, overlay: { k: 1.0, lo: 0.15, hi: 1.6 }, water: { k: 1.0, lo: 1.0, hi: 1.4 },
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

/** Yas fences, glass and overlays have no baked emissive factor; let their albedo respond gently to the same lightmap. */
function prepareYasEmission(mt: THREE.MeshStandardMaterial) {
  if (mt.userData.yasNightEmission) return
  mt.userData.yasNightEmission = true
  if (!mt.emissiveMap && mt.map) mt.emissiveMap = mt.map
  if (mt.emissive.r + mt.emissive.g + mt.emissive.b < 0.03) mt.emissive.copy(mt.color).multiplyScalar(0.12)
  mt.needsUpdate = true
}

/** surcouche nuit (ultra-réalisme) : façades / tribunes jamais noires (éclairage d'ambiance des projecteurs, relevé par la carte),
 *  asphalte plus lisse la nuit → les tribunes et façades éclairées se reflètent dans la piste (sondes de reflets) */
const FACADE: Record<string, number> = { building: 0.2, stand: 0.16, other: 0.1, cutout: 0.12, barrier: 0.06, banner: 0.08, glass: 0.06 }
function patch(mt: THREE.MeshStandardMaterial, lm: NightLM, L: NightClassLook, kerb: boolean, win = false, cls = '') {
  const fac = P().get('facade') === '0' ? 0 : (FACADE[cls] ?? 0)
  if ((cls === 'road' || cls === 'paint' || cls === 'kerb') && !mt.userData.nlSheen) { mt.userData.nlSheen = true; mt.roughness = Math.min(mt.roughness, cls === 'road' ? 0.62 : 0.66); const ph = mt as THREE.MeshPhysicalMaterial; if ('specularIntensity' in ph) ph.specularIntensity = Math.max(ph.specularIntensity ?? 1, 0.85) }
  const gk = num('nlk', 1), lo = num('nllo', L.lo), hi = num('nlhi', L.hi)
  mt.emissiveIntensity = L.k * gk
  if (L.d && !mt.userData.nld) { mt.userData.nld = true; mt.color.multiplyScalar(num('nld', 1) * L.d) }   // asphalte plus sombre : les lignes blanches et les vibreurs ressortent
  // 11001Mtl_93 = lignes / marquages du modèle (alpha ≤ 0,3 dans la texture : quasi invisibles) → opacité ×3 : traits blancs nets
  if ((mt.userData as { w11_src?: string }).w11_src === '11001Mtl_93') mt.opacity = num('lop', 3.2)
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  const U = { uNL: { value: lm.tex }, uNLB: { value: lm.box }, uNLG: { value: new THREE.Vector2(lo, hi) }, uKW: { value: num('kw', 0.8) }, uWin: { value: num('win', 1) } }
  mt.userData.nlU = U
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    Object.assign(sh.uniforms, U)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vNLW;${win ? ' varying vec3 vNLN;' : ''}${kerb ? '\nattribute float aKS; varying float vKS;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 nw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          nw = instanceMatrix * nw;
        #endif
        vNLW = (modelMatrix * nw).xyz; ${kerb ? 'vKS = aKS;' : ''}${win ? ' vNLN = normalize(mat3(modelMatrix) * objectNormal);' : ''} }`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vNLW; uniform sampler2D uNL; uniform vec4 uNLB; uniform vec2 uNLG;${kerb ? '\nvarying float vKS; uniform float uKW;' : ''}${win ? '\nvarying vec3 vNLN; uniform float uWin;' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        // carte RVB par zones (tools/night_zones.py) : intensité × couleur de la lumière (piste 5 700 K neutre, ponts/tunnels/ville plus chauds,
        // dessous de l'hôtel W bleuté) ; une ancienne carte en niveaux de gris donne r = g = b : même rendu qu'avant
        vec3 nl = texture2D(uNL, (vNLW.xz - uNLB.xy) * uNLB.zw).rgb;
        ${kerb ? `float kb = mod(floor(vKS / uKW), 2.0);
        float el = dot(totalEmissiveRadiance, vec3(0.3, 0.55, 0.15));
        totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(el * 1.9), kb);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.6), kb);` : ''}
        totalEmissiveRadiance *= mix(vec3(uNLG.x), vec3(uNLG.y), nl);
        ${fac > 0 ? `{ float nlum = dot(nl, vec3(0.33)); float hgt = clamp(1.0 - (vNLW.y - 2.0) / 60.0, 0.25, 1.0);
          totalEmissiveRadiance += diffuseColor.rgb * mix(vec3(0.55, 0.62, 0.85), vec3(1.0, 0.86, 0.66), nlum) * ${fac.toFixed(3)} * (0.45 + 1.6 * nlum) * hgt; }` : ''}
        ${win ? `{
          // phase 14 : fenêtres éclairées des façades (bureaux, hôtels, tours) : grille d'étages 3,4 m × baies 2,6 m sur les faces verticales
          // au-dessus de 6 m, ~55 % allumées au hasard (graine = case), teintes 2 700 K / 4 000 K / 6 000 K, quelques étages entiers éteints ;
          // loin (case < ~2 px) la grille est remplacée par sa moyenne (pas de scintillement). Désactivable : ?win=0, intensité ?win=1.5
          float vert = 1.0 - abs(vNLN.y);
          if (vert > 0.75 && vNLW.y > 6.0) {
            vec2 hz = normalize(vec2(-vNLN.z, vNLN.x) + 1e-5);
            vec2 tc = vec2(dot(vNLW.xz, hz), vNLW.y) / vec2(2.6, 3.4);
            vec2 cl = floor(tc), fr = fract(tc);
            float h = fract(sin(dot(cl, vec2(12.9898, 78.233))) * 43758.5453), hf = fract(sin(cl.y * 91.7 + floor(cl.x / 9.0) * 17.3) * 3758.5);
            float lit = step(0.45, h) * step(0.12, hf);
            float pane = step(0.16, fr.x) * step(fr.x, 0.84) * step(0.22, fr.y) * step(fr.y, 0.82);
            float h2 = fract(h * 13.7);
            vec3 wc = h2 < 0.55 ? vec3(1.0, 0.72, 0.42) : h2 < 0.88 ? vec3(1.0, 0.88, 0.7) : vec3(0.78, 0.88, 1.0);
            float aa = clamp(1.6 - 1.2 * max(fwidth(tc.x), fwidth(tc.y)), 0.0, 1.0);
            vec3 w = mix(vec3(1.0, 0.8, 0.55) * 0.2, wc * lit * pane * (0.55 + 0.45 * h2), aa);
            totalEmissiveRadiance += w * uWin * smoothstep(0.75, 0.95, vert) * (0.35 + 0.65 * (1.0 - diffuseColor.g));
          }
        }` : ''}
      }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + (kerb ? '|nlk3' : '|nl3') + (win ? 'w' : '') + (fac > 0 ? 'f' + fac : '')
  mt.needsUpdate = true
}

/** Résille LED de l'hôtel W (Yas) : ~5 000 luminaires RGBW qui jouent des vagues lentes (Asymptote / Arup : « ambiant, éthéré »,
 *  pas un écran de Las Vegas). Ici : émission = texture du modèle × palette bleu nuit → violet → magenta → blanc qui défile en vagues
 *  le long du bâtiment (position monde + temps). Une seule uniforme mise à jour par image (onBeforeRender), aucun coût de lumière. */
const LED_T = { value: 0 }
function patchLedShow(m: THREE.Mesh, mt: THREE.MeshStandardMaterial) {
  if (mt.userData.ledShow) return
  mt.userData.ledShow = true
  if (!mt.emissiveMap && mt.map) mt.emissiveMap = mt.map
  mt.emissive.setRGB(1, 1, 1); mt.emissiveIntensity = num('led', 1.3)
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.uniforms.uLedT = LED_T
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLedW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 lw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          lw = instanceMatrix * lw;
        #endif
        vLedW = (modelMatrix * lw).xyz; }`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLedW; uniform float uLedT;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        // palette des soirs de course : bleu profond dominant, violet, passages blancs ; magenta rare (vague lente, ~1 cycle / 40 s)
        float ph = fract(vLedW.z * 0.004 + vLedW.y * 0.008 - uLedT * 0.025);
        vec3 a = vec3(0.06, 0.20, 1.0), b = vec3(0.42, 0.20, 1.0), c = vec3(0.95, 0.30, 0.85), d = vec3(0.90, 0.95, 1.0);
        vec3 pal = ph < 0.45 ? mix(a, b, smoothstep(0.0, 0.45, ph)) : ph < 0.7 ? mix(b, d, smoothstep(0.45, 0.7, ph)) : ph < 0.85 ? mix(d, c, smoothstep(0.7, 0.85, ph)) : mix(c, a, smoothstep(0.85, 1.0, ph));
        float wave = 0.6 + 0.4 * sin(vLedW.z * 0.045 + vLedW.y * 0.2 - uLedT * 0.5);
        float lum = dot(totalEmissiveRadiance, vec3(0.33));
        totalEmissiveRadiance = pow(lum, 1.6) * pal * wave * 1.6;   // garde les traits de la résille (contraste), sans délaver
      }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|led'
  mt.needsUpdate = true
  m.onBeforeRender = () => { LED_T.value = performance.now() / 1000 }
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

/** applique la carte de lumière à une tuile fraîchement chargée ; rayures de vibreurs Marina uniquement */
export function applyNightTile(root: THREE.Object3D, lm: NightLM, surf: TrackSurface | null, yas = false): number {
  let n = 0
  root.updateMatrixWorld(true)
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return
    for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
      const ud = mt.userData as { w11_class?: string; w11_src?: string }
      const cls = ud.w11_src === '11001Mtl_16' ? 'kerb' : ud.w11_class        // bandes orange du modèle = vibreurs, même dans les tuiles déjà déployées (classe « paint »)
      // la baie : le modèle l'exporte « métal 1, rugosité 0 » = un miroir de ciel noir ; une eau de nuit est bleu sombre, brillante, avec des reflets de lumières
      if (!yas && cls === 'water' && mt.isMeshStandardMaterial && !mt.userData.nlWater) {
        mt.userData.nlWater = true; mt.metalness = 0.15; mt.roughness = 0.2; mt.color.setHex(0x0b2a3a)
        mt.emissiveMap = null; mt.emissive.setHex(0x07202e); mt.emissiveIntensity = 1; mt.needsUpdate = true
      }
      if (yas && cls === 'ledshow' && mt.isMeshStandardMaterial && m.getWorldPosition(new THREE.Vector3()).y > 8 && P().get('led') !== '0') { patchLedShow(m, mt); n++; continue }   // résille de l'hôtel seulement (pas les marquages au sol de même classe)
      const L = cls ? (yas ? YAS_NIGHT_CLASS[cls] : NIGHT_CLASS[cls]) : undefined
      if (!L || !mt.isMeshStandardMaterial) continue
      const kerb = cls === 'kerb' && !yas
      if (kerb) { if (!surf) continue; annotateKerbS(m, surf) }
      if (!mt.userData.nlU) { if (yas) prepareYasEmission(mt); patch(mt, lm, L, kerb, (cls === 'building' || (yas && cls === 'glass')) && P().get('win') !== '0', cls); n++ }   // Yas : les verrières de l'hôtel W (classe glass) reçoivent aussi les chambres éclairées
    }
  })
  return n
}
