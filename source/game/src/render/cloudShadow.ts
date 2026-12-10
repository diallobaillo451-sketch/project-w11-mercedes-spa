/** Phase 9 · ombres de nuages qui défilent sur la piste et le décor (immersion § 8.2 n° 9) : bruit de valeur en coordonnées
 *  monde, déplacé par le vent, qui atténue la lumière directe (soleil) de 0 à ~35 %. Aucune texture, une seule fonction de bruit.
 *  De jour seulement ; ?clouds=0 pour couper, ?clouds=0.6 pour forcer la force. */
import * as THREE from 'three'
export const cloudU = { uCl: { value: new THREE.Vector4(0, 0, 0.3, 1 / 260) } }   // x,z : décalage du vent ; z : force ; w : échelle (1/m)
export function applyCloudShadow(mt: THREE.MeshStandardMaterial) {
  if (mt.userData.cloud || mt.transparent) return
  mt.userData.cloud = true
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => { prev.call(mt, sh, r)
    sh.uniforms.uCl = cloudU.uCl
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vClW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 cw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cw = instanceMatrix * cw;
        #endif
        vClW = (modelMatrix * cw).xz; }`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vClW; uniform vec4 uCl;
      float clH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float clN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(clH(i), clH(i + vec2(1, 0)), f.x), mix(clH(i + vec2(0, 1)), clH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if (uCl.z > 0.0) { vec2 cp = (vClW + uCl.xy) * uCl.w; float cn = clN(cp) * 0.65 + clN(cp * 2.3 + 7.1) * 0.35;
        float cs = 1.0 - uCl.z * smoothstep(0.52, 0.72, cn);
        reflectedLight.directDiffuse *= cs; reflectedLight.directSpecular *= cs; }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|cloud'
  mt.needsUpdate = true
}
/** vent : ~6 m/s, direction fixe par circuit */
export function updateClouds(dt: number, strength: number) {
  const v = cloudU.uCl.value; v.x += dt * 5.2; v.y += dt * 3.1; v.z = strength
}
