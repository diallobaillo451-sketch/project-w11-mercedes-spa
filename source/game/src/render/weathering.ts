/** Bâtiments « trop blancs » : albédo ramené à une valeur de béton/peinture extérieure réelle et salissure procédurale
 *  en coordonnées monde (aucune texture, aucun mémoire GPU en plus) : variation de teinte basse fréquence, coulures
 *  verticales, encrassement plus marqué sur les surfaces horizontales tournées vers le haut. ?weather=0 pour comparer. */
import { urlQ } from '../urlq.ts'
import * as THREE from 'three'

// matériaux clairs du modèle (moyenne sRGB des textures 0,64–0,90, cf. rapport) → facteur d'albédo
const BUILD: [RegExp, number][] = [
  [/^(houses\d+|main-gstand|box1-ppix|box1_map|box1_multimap|box-door|marshal-post)$/, 0.78],
  [/^(concrete-barrie-raw)$/, 0.82],
]
export function weatherKind(name: string): number { const n = name.replace(/\.\d+$/, ''); for (const [re, f] of BUILD) if (re.test(n)) return f; return 0 }

/** phase 9 · murs et rails : traces de gomme laissées par les roues (bandes horizontales sombres, par plaques) */
const WSKIP = (() => { try { const v = urlQ().get('wskip'); return v ? new RegExp(v) : null } catch { return null } })()
const BARRIER_RE = /concrete-barrie|barrier|guard_?rail|armco|tecpro|wall_?(con|bar)/i

/** factor : facteur d'albédo propre au circuit (trackFixes.ts BRIGHT_ALBEDO) quand le nom n'est pas dans BUILD */
export function applyWeathering(mt: THREE.MeshStandardMaterial, factor = 0) {
  const barrier = BARRIER_RE.test(mt.name)
  const cast=/^concrete-barrie-raw(\.|$)/i.test(mt.name) && !mt.roughnessMap && !mt.metalnessMap
  const f = weatherKind(mt.name) || factor || (barrier ? 1 : 0); if (!f || mt.userData.weather) return false
  if (WSKIP && WSKIP.test(mt.name)) return false   // diagnostic : ?wskip=<regex> exclut des matériaux de la salissure
  mt.userData.weather = true
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.uniforms.wF = { value: f }; sh.uniforms.wB = { value: barrier ? 1 : 0 }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWW; varying vec3 vWN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 ww = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          ww = instanceMatrix * ww;
        #endif
        vWW = (modelMatrix * ww).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal); }`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWW; varying vec3 vWN; uniform float wF; uniform float wB;
      float wH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wH(i), wH(i + vec2(1, 0)), f.x), mix(wH(i + vec2(0, 1)), wH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 hp = vec2(vWW.x + vWW.z * 0.7, vWW.z - vWW.x * 0.3);
        float big = wN(hp * 0.045) * 0.6 + wN(hp * 0.21 + vWW.y * 0.1) * 0.4;   // taches / reprises de peinture
        float streak = wN(vec2((vWW.x + vWW.z) * 2.3, vWW.y * 0.12)) * wN(vec2((vWW.x - vWW.z) * 0.9, vWW.y * 0.05));
        float up = smoothstep(0.6, 0.95, vWN.y);                              // dessus horizontaux : dépôts
        float g = wF * (0.90 + 0.16 * big) * (1.0 - 0.22 * streak * (1.0 - up)) * (1.0 - 0.15 * up * wN(hp * 0.8));
        diffuseColor.rgb *= g * mix(vec3(1.0), vec3(1.0, 0.97, 0.92), 0.6 * big);  // léger jaunissement
        if (wB > 0.5) {
          // traces de gomme : plaques de 2–6 m le long du mur, stries horizontales, faces verticales seulement
          float side = 1.0 - smoothstep(0.25, 0.5, abs(vWN.y));
          // Avoid discontinuities at panel normals and on curved runs.
          vec2 dir76=vec2(vWN.z,-vWN.x);
          vec2 pos76=abs(dir76.x)>abs(dir76.y)?vWW.xz:vWW.zx;
          float along=pos76.x+.28*pos76.y;
          float wPatch=smoothstep(.70,.89,wN(hp*.29));
          vec2 scale76=vec2(along*.71,vWW.y*8.6);
          float detail76=1.-smoothstep(.20,.74,max(fwidth(scale76.x),fwidth(scale76.y)));
          float str=smoothstep(.49,.77,wN(scale76)) * detail76;
          diffuseColor.rgb*=1.-.19*side*wPatch*str;
          ${cast?`
          // The source walls have 32 to 128 texels of vertical resolution.
          // Ground the pores and aggregate in metres, not stretched atlas UV.
          vec2 cast76=vec2(along,vWW.y)+.07*hp;
          float px76=max(fwidth(cast76.x),fwidth(cast76.y));
          float grain76=1.-smoothstep(.027,.105,px76);
          if(grain76>0.){
            float fleck76=wN(cast76*15.);
            float void76=smoothstep(.74,.92,fleck76);
            diffuseColor.rgb*=1.+grain76*(.145*(fleck76-.5)-.27*void76);
          }`:''}
        }
      }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + (cast?'|cast76':'|wth76')
  mt.needsUpdate = true
  return true
}

/** phase 9 · vitres réfléchissantes : rugosité quasi nulle, reflet du ciel renforcé et opacité de Fresnel (une vitre vue de
 *  biais devient un miroir, de face elle reste transparente). Matériaux nommés glass / window(s) ou de classe « glass ». ?glass=0 pour comparer. */
const GLASS_RE = /glass|window/i
export function applyGlass(mt: THREE.MeshStandardMaterial, cid: string) {
  const cls = (mt.userData as { w11_class?: string }).w11_class
  if (cid === 'yas' || mt.userData.glass || !(GLASS_RE.test(mt.name) || cls === 'glass')) return false   // Yas : éclairage traité en fin de projet
  mt.userData.glass = true
  if (!mt.roughnessMap && !mt.userData.finish52) mt.roughness = THREE.MathUtils.clamp(mt.roughness, .09, .24)
  if (!mt.metalnessMap) mt.metalness = 0
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => { prev.call(mt, sh, r)
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
        float gFr = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 5.0);
        diffuseColor.a = mix(diffuseColor.a, 1.0, clamp(0.08 + gFr * 0.85, 0.0, 1.0));
      }
      #include <opaque_fragment>`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|glass'
  mt.needsUpdate = true
  return true
}
