/** Usure visible des pneus (pilotée par l'état RÉEL de la physique : physics/tyre.ts).
 *  - grainage (déchirement de la gomme à froid) : micro-relief et surface mate, plus claire ;
 *  - cloquage (carcasse trop chaude, irréversible) : bosses en relief de 5–8 mm, de plus en plus nombreuses ;
 *  - usure générale : gomme grisée et rugueuse, motif de la bande de roulement qui s'efface ;
 *  - gravillons de gomme collés (pickup) et terre/herbe (dirt).
 *  Le relief est calculé par dérivées d'écran sur une hauteur procédurale en MÈTRES (pente physique), estompé avec la distance (aucune
 *  texture, aucune géométrie ajoutée). La bande de roulement est reconnue à sa normale : l'axe de l'essieu est l'axe X local du maillage ;
 *  les flancs (lettrage Pirelli) restent intacts. Les 4 pneus partagent un matériau par voiture : on affiche donc l'état moyen
 *  (grain et cloques : le pire des 4). Actif seulement sur la voiture du joueur (matériaux clonés par voiture). */
import * as THREE from 'three'
import type { Vehicle } from '../physics/vehicle.ts'

export const tyreWearU = { uTW: { value: new THREE.Vector4(0, 0, 0, 0) }, uTD: { value: new THREE.Vector2(0, 0) } }

const FRAG = /* glsl */`
varying vec3 vTP; varying float vTrd; uniform vec4 uTW; uniform vec2 uTD;
float tH3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float tN3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(tH3(i), tH3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(tH3(i + vec3(0.0, 1.0, 0.0)), tH3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(tH3(i + vec3(0.0, 0.0, 1.0)), tH3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(tH3(i + vec3(0.0, 1.0, 1.0)), tH3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
// cloques : un renflement par cellule de ~18 mm, la fraction de cellules touchées croît avec le cloquage
float tBlister(vec3 p, float dens) {
  vec3 q = p * 55.0, id = floor(q), f = fract(q) - 0.5;
  float r = length(f + (vec3(tH3(id + 1.7), tH3(id + 4.1), tH3(id + 8.3)) - 0.5) * 0.3);
  return step(1.0 - dens, tH3(id)) * smoothstep(0.42, 0.0, r);
}
float tHeight(vec3 p) {   // mètres
  float grain = tN3(p * 420.0) * 0.6 + tN3(p * 900.0) * 0.4;
  return uTW.y * 0.0007 * grain + uTW.z * 0.0016 * tBlister(p, 0.10 + 0.55 * uTW.z);
}
vec3 tBump(vec3 sp, vec3 sn, float h) {
  vec3 dpdx = dFdx(sp), dpdy = dFdy(sp), r1 = cross(dpdy, sn), r2 = cross(sn, dpdx);
  float det = dot(dpdx, r1); vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * sn - grad);
}
float tTrd, tFade;`

export function applyTyreWear(mats: THREE.MeshStandardMaterial[]) {
  for (const mt of mats) {
    if (mt.userData.tyreWear) continue
    mt.userData.tyreWear = true
    const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
    mt.onBeforeCompile = (sh, r) => {
      prev.call(mt, sh, r)
      sh.uniforms.uTW = tyreWearU.uTW; sh.uniforms.uTD = tyreWearU.uTD
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTP; varying float vTrd;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vTP = position; vTrd = 1.0 - smoothstep(0.55, 0.85, abs(objectNormal.x));')
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG)
        .replace('#include <map_fragment>', `#include <map_fragment>
          {
            tTrd = vTrd; tFade = 1.0 - smoothstep(5.0, 16.0, length(vViewPosition));
            float w = uTW.x, g = uTW.y, pk = uTW.w, nz = tN3(vTP * 38.0);
            vec3 col = diffuseColor.rgb;
            col += vec3(0.020, 0.021, 0.022) * tTrd * (w * 0.9 + g * 0.8) * (0.4 + nz);          // gomme usée / poussiéreuse : plus claire, plus grise
            col *= 1.0 - 0.55 * tTrd * pk * step(0.8, tH3(floor(vTP * 70.0)));                   // gravillons de gomme collés
            col = mix(col, vec3(0.05, 0.036, 0.022), tTrd * uTD.x * (0.4 + 0.6 * nz));            // terre / herbe
            diffuseColor.rgb = col;
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.97, tTrd * clamp(uTW.y * 0.7 + uTW.x * 0.35 + uTD.x * 0.5, 0.0, 1.0));`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          if (tFade > 0.0 && (uTW.y + uTW.z) > 0.01) normal = tBump(-vViewPosition, normal, tHeight(vTP) * tTrd * tFade);`)
    }
    mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|tyreWear'
    mt.needsUpdate = true
  }
}

/** état de la physique → uniformes (à appeler à chaque image, coût nul) */
export function updateTyreWear(car: Vehicle) {
  let w = 0, p = 0, d = 0, g = 0, b = 0
  for (const x of car.wheels) { const t = x.tyre; w += t.wear; p += t.pickup; d += t.dirt; g = Math.max(g, t.graining); b = Math.max(b, t.blister) }
  const n = Math.max(1, car.wheels.length), c = (v: number) => Math.min(1, Math.max(0, v))
  tyreWearU.uTW.value.set(c(w / n), c(g), c(b), c(p / n)); tyreWearU.uTD.value.set(c(d / n), 0)
}
