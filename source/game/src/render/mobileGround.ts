import * as THREE from 'three'
import { asphaltKind } from './asphalt.ts'
import { detailKind } from './detail.ts'

/** One shared tile for Performance. RG = gradient, B = fine aggregate, A = low frequency mottling.
 * No external image decode, no per-vertex track projection, no additional draw pass. */
export function mobileGrain() {
  const size = 256, data = new Uint8Array(size * size * 4)
  let state = 391
  const noise = new Uint8Array(size * size)
  for (let i = 0; i < noise.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    noise[i] = state >>> 24
  }
  const sample = (x: number, y: number) => noise[(y & 255) * size + (x & 255)]
  const coarse = (x: number, y: number) => {
    const i = x >> 4, j = y >> 4, u = (x & 15) / 16, v = (y & 15) / 16
    const a = sample(i & 15, j & 15), b = sample((i + 1) & 15, j & 15)
    const c = sample(i & 15, (j + 1) & 15), d = sample((i + 1) & 15, (j + 1) & 15)
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = (y * size + x) * 4
    data[k] = 128 + (sample(x - 1,y) - sample(x + 1,y)) * .49
    data[k + 1] = 128 + (sample(x,y - 1) - sample(x,y + 1)) * .49
    data[k + 2] = sample(x,y)
    data[k + 3] = coarse(x,y)
  }
  const map = new THREE.DataTexture(data, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

export function applyMobileGround(m: THREE.MeshStandardMaterial, id: string, tex: THREE.Texture) {
  if (m.userData.mobileGround || m.userData.asph || m.userData.detail || m.transparent || m.alphaTest || m.normalMap) return
  const kind = detailKind(m.name, id) ?? asphaltKind(m.name, id)
  if (!kind || kind === 'paint' || kind === 'pit') return
  const turf = kind === 'grass', gravel = kind === 'gravel'
  const scale = turf ? .49 : gravel ? .34 : .64
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey()
  m.userData.mobileGround = kind
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r)
    sh.uniforms.uGrain47 = { value: tex }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGrain47;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vGrain47 = (modelMatrix * vec4(transformed,1.)).xz * ${scale};`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uGrain47; varying vec2 vGrain47;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 micro47 = texture2D(uGrain47, vGrain47) - .5;
        float close47 = 1.0 - smoothstep(12., 55., length(vViewPosition));
        ${turf ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.082,.128,.038), .38 * close47);' : ''}
        diffuseColor.rgb *= 1.0 + close47 * (micro47.b * ${gravel ? '.84' : '.38'} + micro47.a * ${turf ? '.38' : '.15'});`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor - micro47.b * .14 * close47, .08, 1.);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + mat3(viewMatrix) * vec3(micro47.r,0.,micro47.g) * close47 * ${gravel ? '1.1' : '.54'});`)
  }
  m.customProgramCacheKey = () => key + '|mobile47-' + kind
  m.needsUpdate = true
}
