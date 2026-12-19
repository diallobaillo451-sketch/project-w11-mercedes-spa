import * as THREE from 'three'

/** Same dimensions for the player and grid. The plane's +V is the nose (-Z). */
export const CONTACT_WIDTH = 2.3, CONTACT_LENGTH = 5.6

/** Occlusion in model metres. Wheel centres measured on W_FL / W_RL of
 * w11_lh2020_high.glb. Soft penumbra around a denser tyre contact patch.
 * Deterministic on WebKit too, independent of Canvas2D blur support. */
export function blobTex() {
  const width = 64, height = 128
  const pixels = new Uint8Array(width * height * 4)
  const smooth = THREE.MathUtils.smoothstep
  for (let row = 0; row < height; row++) {
    const z = (0.5 - (row + 0.5) / height) * CONTACT_LENGTH
    const front = z < 0
    const axle = Math.abs(z) - 1.821
    const halfTrack = front ? 0.787 : 0.776
    const floorWidth = 0.7 - 0.46 * (1 - smooth(z, -1.6, -0.5))
    for (let col = 0; col < width; col++) {
      const x = Math.abs(((col + 0.5) / width - 0.5) * CONTACT_WIDTH)
      const dx = (x - halfTrack) / (front ? 0.16 : 0.205)
      const tread = dx * dx + axle * axle / 0.038
      const tyre = 0.65 * Math.exp(-tread) + 0.29 * Math.exp(-tread * 0.28)
      const floor = 0.74 * (1 - smooth(x, floorWidth * 0.5, floorWidth + 0.29))
        * (1 - smooth(Math.abs(z), 1.54, 2.42))
      const wing = 0.3 * (1 - smooth(x, 0.66, 1.09)) * Math.exp(-((z + 2.46) ** 2) / 0.063)
      const edge = (1 - smooth(x, 1, CONTACT_WIDTH / 2)) * (1 - smooth(Math.abs(z), 2.58, CONTACT_LENGTH / 2))
      pixels[(row * width + col) * 4 + 3] = Math.round(255 * edge * (1 - (1 - floor) * (1 - tyre) * (1 - wing)))
    }
  }
  const t = new THREE.DataTexture(pixels, width, height)
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}
