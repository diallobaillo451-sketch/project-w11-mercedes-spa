/** Plan PBR 13 · éblouissement solaire + reflets d'objectif (Lensflare de three, test d'occlusion GPU intégré : le reflet s'éteint
 *  quand un bâtiment, un arbre ou une voiture masque le soleil). Haute / Ultra, de jour seulement. Textures générées (aucun fichier). */
import * as THREE from 'three'
import { Lensflare, LensflareElement } from 'three/addons/objects/Lensflare.js'

function radial(size: number, stops: [number, number][], ring = 0) {
  const d = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size / 2)
    let a = 0
    if (ring) a = Math.exp(-Math.pow((r - ring) / 0.05, 2)) * 0.8
    else for (let k = 0; k < stops.length - 1; k++) { const [r0, a0] = stops[k], [r1, a1] = stops[k + 1]; if (r >= r0 && r <= r1) a = a0 + (a1 - a0) * (r - r0) / (r1 - r0) }
    const i = (y * size + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.max(0, Math.min(255, a * 255))
  }
  const t = new THREE.DataTexture(d, size, size); t.needsUpdate = true; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.LinearFilter; return t
}
export class SunFlare {
  flare = new Lensflare()
  constructor() {
    const core = radial(128, [[0, 1], [0.08, 0.9], [0.3, 0.25], [1, 0]]), disc = radial(64, [[0, 0.5], [0.7, 0.35], [1, 0]]), ring = radial(128, [], 0.8)
    // éblouissement resserré (520 px → 300 px, ×0,5) : l'ancien halo délavait la voiture quand le soleil était juste au-dessus
    this.flare.addElement(new LensflareElement(core, 300, 0, new THREE.Color(0.5, 0.47, 0.42)))
    this.flare.addElement(new LensflareElement(disc, 60, 0.45, new THREE.Color(0.6, 0.8, 1.0)))
    this.flare.addElement(new LensflareElement(disc, 90, 0.62, new THREE.Color(0.9, 0.7, 1.0)))
    this.flare.addElement(new LensflareElement(ring, 240, 0.85, new THREE.Color(0.3, 0.42, 0.55)))
    this.flare.addElement(new LensflareElement(disc, 40, 1.0, new THREE.Color(1.0, 0.85, 0.6)))
    this.flare.name = 'sun_flare'; this.flare.renderOrder = 20
  }
  /** place la source au loin dans la direction du soleil (suit la caméra) ; k = intensité (nuages) */
  update(cam: THREE.Vector3, sunDir: THREE.Vector3, k: number) {
    this.flare.position.copy(cam).addScaledVector(sunDir, 1500)
    this.flare.visible = k > 0.05 && sunDir.y > 0.02
  }
}
