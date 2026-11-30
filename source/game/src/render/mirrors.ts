/** Vrais rétroviseurs : les glaces du matériau « Mirror » de la voiture (2 × 14 × 5 cm sur la W11) reflètent le MONDE derrière la voiture
 *  au lieu d'un reflet de ciel flou. Aucun rendu de scène supplémentaire : on échantillonne la cube-map HDR de la sonde de réflexion
 *  (déjà rendue à la position de la voiture, une face par image), nette (non préfiltrée), selon la direction réfléchie par la glace.
 *  Les voitures qui arrivent derrière apparaissent donc dans les rétros, avec le retard de la sonde (≈ 6 images par face).
 *  Appliqué seulement une fois la sonde validée (attachProbe) ; restauré si elle est invalidée. */
import * as THREE from 'three'

export const mirrorU = { tCube: { value: null as THREE.Texture | null }, uK: { value: 0.86 } }
const VS = 'varying vec3 vWP, vN; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * wp; }'
const FS = /* glsl */`
uniform samplerCube tCube; uniform float uK; varying vec3 vWP, vN;
void main() {
  vec3 V = normalize(vWP - cameraPosition), N = normalize(vN);
  if (dot(N, V) > 0.0) N = -N;
  gl_FragColor = vec4(textureCube(tCube, reflect(V, N)).rgb * uK, 1.0);
}`
type Mats = THREE.Material | THREE.Material[]
export function applyMirrors(root: THREE.Object3D, cube: THREE.Texture): number {
  mirrorU.tCube.value = cube; let n = 0
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return
    const list = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.Material[]
    list.forEach((mt, i) => {
      if (!/^mirror$/i.test(mt.name) || mt.userData.w11mirror) return
      const sm = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: mirrorU, side: THREE.DoubleSide })
      sm.name = mt.name; sm.userData.w11mirror = true; sm.userData.orig = mt
      if (Array.isArray(m.material)) (m.material as THREE.Material[])[i] = sm; else m.material = sm as Mats as THREE.Material
      n++
    })
  })
  return n
}
export function restoreMirrors(root: THREE.Object3D) {
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return
    const list = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.Material[]
    list.forEach((mt, i) => { const orig = mt.userData?.orig as THREE.Material | undefined; if (!mt.userData?.w11mirror || !orig) return; if (Array.isArray(m.material)) (m.material as THREE.Material[])[i] = orig; else m.material = orig; mt.dispose() })
  })
}
