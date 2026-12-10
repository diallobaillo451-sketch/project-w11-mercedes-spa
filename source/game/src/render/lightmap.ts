/** Photoréalisme 5 · éclairage précalculé (Blender Cycles) des décors statiques, prototype Monza (tuile t01 : stands,
 *  tribunes principales, murs, sol autour de la ligne droite). Lightmap 2048² sur un 2e jeu d'UV (xatlas), KTX2 UASTC linéaire :
 *    R = ciel : visibilité du ciel + rebond de la lumière du ciel (1 = sol dégagé) → multiplie l'ambiant / l'IBL diffus
 *    G = rebond du soleil (E/π × 16) → ajouté à l'éclairage indirect, teinté par la couleur du soleil du jeu
 *    B = lumière directe du soleil cuite (visibilité × N·L, disque de 4°) → ombre douce = B / N·L, multiplie la lumière directe
 *  Le soleil, les voitures et leurs ombres restent dynamiques. ?lm=0 pour comparer ; lmk / lms / lmb règlent les 3 termes. */
import * as THREE from 'three'

export interface LMUniforms { uLM: { value: THREE.Texture | null }; uLMSun: { value: THREE.Color }; uLMk: { value: THREE.Vector3 } }
/** tuiles cuites par circuit (tools/lm_*.{mjs,py}, docs : tools/LIGHTMAPS.md) */
export const LM_TILES: Record<string, string[]> = {
  monza: ['t00', 't01', 't02', 't03', 't04', 't05', 't06', 't08', 't09', 't10', 't12', 't13'],
  redbull: ['t00', 't01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10', 't11', 't12', 't13'],
  barcelona: ['t00', 't01', 't02', 't04', 't05', 't06', 't07', 't08', 't09', 't10', 't11'],
  spa: ['t00', 't01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10', 't11'],
  silverstone: [],
  hungaroring: ['t00', 't01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10', 't11', 't12', 't13'],
  imola: ['t00', 't01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10', 't11', 't12', 't13', 't14', 't15', 't16', 't17'],
  albertpark: ['t00', 't01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10', 't11', 't12', 't13']
}
/** anti « effet cuit noir » (retour de Baillo) : planchers de la lumière cuite, jamais de noir — ?lmfloor= (ciel/AO) ?lmshf= (ombre directe) ?lmao= (force de l'AO) pour comparer */
const LMP = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams()
const lmn = (k: string, d: number) => LMP.has(k) ? Number(LMP.get(k)) : d
export const LM_SKY_FLOOR = lmn('lmfloor', 0.55), LM_SHADOW_FLOOR = lmn('lmshf', 0.4), LM_AO_K = lmn('lmao', 0.7)
/** texel neutre (ciel 1, rebond 0, soleil 1) : tuile garée, lightmap pas encore là */
export const LM_NEUTRAL = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 0, 255, 255]), 1, 1); t.needsUpdate = true; return t })()

export function lmUniforms(): LMUniforms {
  const P = new URLSearchParams(location.search), n = (k: string, d: number) => P.has(k) ? Number(P.get(k)) : d
  return { uLM: { value: LM_NEUTRAL }, uLMSun: { value: new THREE.Color(1, 1, 1) }, uLMk: { value: new THREE.Vector3(n('lmk', 1), n('lmb', 1), n('lms', 1)) } }
}

/** branche la lightmap dans les matériaux d'une tuile dont la géométrie porte un 2e jeu d'UV (attribut uv1) */
export function applyLightmap(root: THREE.Object3D, U: LMUniforms): { meshes: number; materials: number } {
  const done = new Map<THREE.Material, THREE.Material>(); let meshes = 0
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const g = m.geometry as THREE.BufferGeometry, uv = g.getAttribute('uv1')
    if (!uv) return
    // UV2 en Uint16 normalisé (4 o/sommet au lieu de 8)
    const src = uv.array as ArrayLike<number>, q = new Uint16Array(uv.count * 2)
    for (let i = 0; i < uv.count; i++) { q[i * 2] = Math.round(THREE.MathUtils.clamp(uv.getX(i), 0, 1) * 65535); q[i * 2 + 1] = Math.round(THREE.MathUtils.clamp(uv.getY(i), 0, 1) * 65535) }
    void src
    g.setAttribute('lmUv', new THREE.BufferAttribute(q, 2, true)); g.deleteAttribute('uv1'); meshes++
    const one = (mt0: THREE.Material) => {
      const s0 = mt0 as THREE.MeshStandardMaterial
      if (!s0.isMeshStandardMaterial) return mt0
      if (done.has(mt0) || s0.userData.lm) return mt0
      // arbres d'origine (cartes du GLB) : aspect de la version d'origine, pas de lightmap (elle les noircissait à Monza) ; ?lmtrees=1 pour comparer
      if (s0.userData.treeOrig && new URLSearchParams(location.search).get('lmtrees') !== '1') return mt0
      // pas de clone (les textures différées sont échangées dans les matériaux d'origine) ; un maillage sans lmUv qui partage
      // ce matériau lit l'attribut par défaut (0,0) exactement : le shader le reconnaît et reste neutre (ciel 1, rebond 0, soleil 1)
      const s = s0; s.userData.lm = true
      const prev = s0.onBeforeCompile, prevKey = s0.customProgramCacheKey
      s.onBeforeCompile = (sh, r) => {
        prev.call(s, sh, r)
        Object.assign(sh.uniforms, U)
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 lmUv;\nvarying vec2 vLmUv;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLmUv = lmUv;')
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLmUv;\nuniform sampler2D uLM;\nuniform vec3 uLMSun, uLMk;\nvec3 lmS;')
          .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
  lmS = dot( vLmUv, vLmUv ) < 1e-12 ? vec3( 1.0, 0.0, 1.0 ) : texture2D( uLM, vLmUv ).rgb;   // sans UV2 (maillage d'une autre tuile) : neutre
  // texel non couvert (0,0,0 : vide de l'atlas, couture) : repli neutre au lieu de noir
  if ( lmS.r + lmS.g + lmS.b < 0.006 ) lmS = vec3( 1.0, 0.0, 1.0 );
  {
    // AO adouci + plancher : le ciel cuit ne descend jamais sous ${LM_SKY_FLOOR.toFixed(2)} (pas de noir sous les murs / bâtiments / asphalte)
    float skyV = mix( 1.0, max( ${LM_SKY_FLOOR.toFixed(3)}, 1.0 - ${LM_AO_K.toFixed(3)} * ( 1.0 - lmS.r ) ), uLMk.x );
    irradiance *= skyV;
    iblIrradiance *= skyV;
    irradiance += uLMSun * ( lmS.g * 0.0625 * PI * uLMk.y );
  }`)
          .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  {
    // B = visibilité × N·L (lumière directe cuite × π) : visibilité = B / |N·L| (faces doubles : le côté éclairé)
    float lmNL = 1.0;
    #if NUM_DIR_LIGHTS > 0
      lmNL = abs( dot( geometryNormal, directionalLights[ 0 ].direction ) );
    #endif
    float lmVis = lmNL < 0.12 ? 1.0 : clamp( lmS.b / lmNL, 0.0, 1.0 );
    lmVis = mix( 1.0, lmVis, smoothstep( 0.12, 0.25, lmNL ) );
    lmVis = mix( ${LM_SHADOW_FLOOR.toFixed(3)}, 1.0, lmVis );   // ombre douce naturelle, plancher (jamais de noir cuit)
    float lmSh = mix( 1.0, lmVis, uLMk.z );
    reflectedLight.directDiffuse *= lmSh; reflectedLight.directSpecular *= lmSh;
  }`)
      }
      s.customProgramCacheKey = () => (prevKey ? prevKey.call(s) : '') + '|lm2'
      s.needsUpdate = true
      done.set(mt0, s); return s
    }
    m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material)
  })
  return { meshes, materials: done.size }
}
