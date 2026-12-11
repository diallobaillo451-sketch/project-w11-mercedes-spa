/** Phase 9 · voiture qui se salit : poussière de freins / gomme / terre sur le bas de caisse, qui monte au fil de la course
 *  et d'un coup après un passage dans l'herbe ou le gravier (état « dirt » des pneus) ; mouillée = plus sombre.
 *  Aucune texture : bruit en espace objet, masque par hauteur au-dessus du sol (monde). ?cardirt=0 pour couper. */
import { urlQ } from '../urlq.ts'
import * as THREE from 'three'
import type { Vehicle } from '../physics/vehicle.ts'
export const carDirtU = { uCD: { value: new THREE.Vector3(0, 0, 0) } }   // x : saleté 0..1, y : mouillé 0..1, z : altitude du sol sous la voiture
const st = { base: 0, acc: 0, force: -1 }
export function applyCarDirt(root: THREE.Object3D) {
  const qv = typeof location !== 'undefined' ? urlQ().get('cardirt') : null
  if (qv === '0') return
  if (qv && +qv > 0) st.force = +qv   // ?cardirt=0.6 : niveau imposé (captures)
  root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
    for (const mt0 of Array.isArray(m.material) ? m.material : [m.material]) { const mt = mt0 as THREE.MeshStandardMaterial
      if (!mt.isMeshStandardMaterial || mt.transparent || mt.userData.carDirt || /tyre|tire|rubber|visor|glass|screen|led|light/i.test(mt.name)) continue
      mt.userData.carDirt = true
      const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
      mt.onBeforeCompile = (sh, r) => { prev.call(mt, sh, r)
        sh.uniforms.uCD = carDirtU.uCD
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCDo; varying float vCDh; uniform vec3 uCD;')
          .replace('#include <project_vertex>', '#include <project_vertex>\n vCDo = position; vCDh = (modelMatrix * vec4(transformed, 1.0)).y - uCD.z;')
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vCDo; varying float vCDh; uniform vec3 uCD;
          float cdH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          float cdN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(cdH(i), cdH(i + vec3(1,0,0)), f.x), mix(cdH(i + vec3(0,1,0)), cdH(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(cdH(i + vec3(0,0,1)), cdH(i + vec3(1,0,1)), f.x), mix(cdH(i + vec3(0,1,1)), cdH(i + vec3(1,1,1)), f.x), f.y), f.z); }
          float cdM() { if (uCD.x < 0.005) return 0.0;
            float low = 1.0 - smoothstep(0.06, 0.34 + 0.3 * uCD.x, vCDh);
            float n = cdN(vCDo * 9.0) * 0.6 + cdN(vCDo * 31.0) * 0.4;
            return clamp(low * smoothstep(0.25, 0.85, n + uCD.x * 0.55) * uCD.x, 0.0, 0.85); }`)
          .replace('#include <map_fragment>', `#include <map_fragment>
          { float cm = cdM(); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.18, 0.15) * (1.0 - 0.35 * uCD.y), cm); }`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, mix(0.92, 0.45, uCD.y), cdM());`)
      }
      mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|carDirt'
      mt.needsUpdate = true
    }
  })
}
/** à chaque image : saleté de fond (~0,3 après 40 min) + terre après une sortie (décroît lentement), mouillé sous la pluie */
export function updateCarDirt(car: Vehicle, dt: number, groundY: number) {
  let d = 0; for (const w of car.wheels) d += w.tyre.dirt; d /= Math.max(1, car.wheels.length)
  st.base = Math.min(0.3, st.base + dt / 8000)
  st.acc = Math.min(0.55, Math.max(0, st.acc + dt * (d * 0.25 - 0.0015)))
  carDirtU.uCD.value.set(st.force >= 0 ? st.force : Math.min(1, st.base + st.acc), Math.min(1, Math.max(0, 1 - car.wetGrip) * 3), groundY)
}
export function resetCarDirt() { st.base = 0; st.acc = 0 }
