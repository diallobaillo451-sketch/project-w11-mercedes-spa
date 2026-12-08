/** Animation des lignes LED bleues de Yas Marina, appliquée seulement aux matériaux glTF `extras.w11_led`. */
import type * as THREE from 'three'

const LED_TIME = { value: 0 }
let clockStarted = false
function startClock() {
  if (clockStarted || typeof requestAnimationFrame === 'undefined') return
  clockStarted = true
  const start = performance.now()
  const tick = () => {
    LED_TIME.value = (performance.now() - start) / 1000
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const VERT_DECL = '#include <common>\nvarying vec3 vLedWorld;'
const VERT_BODY = `#include <project_vertex>
  { vec4 ledLocal = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      ledLocal = instanceMatrix * ledLocal;
    #endif
    vLedWorld = (modelMatrix * ledLocal).xyz; }`
const FRAG_DECL = `#include <common>
  uniform float uLedTime;
  varying vec3 vLedWorld;
  float ledHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  vec3 ledPalette(float h) {
    vec3 a = vec3(0.02, 0.20, 1.00), b = vec3(0.00, 0.78, 1.00);
    vec3 c = vec3(0.46, 0.12, 1.00), d = vec3(0.70, 0.88, 1.00);
    h = fract(h) * 4.0;
    vec3 col = mix(a, b, smoothstep(0.0, 1.0, h));
    col = mix(col, c, smoothstep(1.0, 2.0, h));
    col = mix(col, d, smoothstep(2.0, 3.0, h));
    return mix(col, a, smoothstep(3.0, 4.0, h));
  }`
const FRAG_BODY = `#include <emissivemap_fragment>
  {
    vec3 P = vLedWorld;
    float T = uLedTime;
    float along = dot(P.xz, vec2(0.62, 0.78));
    float u1 = along / 6.0 + P.y / 4.6;
    float u2 = along / 6.0 - P.y / 4.6;
    float d1 = abs(fract(u1) - 0.5), d2 = abs(fract(u2) - 0.5);
    float core = max(1.0 - smoothstep(0.0, 0.035, d1), 1.0 - smoothstep(0.0, 0.035, d2));
    float halo = max(1.0 - smoothstep(0.0, 0.13, d1), 1.0 - smoothstep(0.0, 0.13, d2));
    float node = (1.0 - smoothstep(0.0, 0.10, d1)) * (1.0 - smoothstep(0.0, 0.10, d2));
    float band = pow(max(0.0, sin(6.2831853 * fract(along / 60.0 - T * 0.12))), 3.0);
    float sweep = pow(max(0.0, sin(6.2831853 * fract(P.y / 14.0 - T * 0.25 + along / 110.0))), 4.0);
    vec2 cell = floor(vec2(along / 6.0, P.y / 4.6) + 0.5);
    float rnd = ledHash(vec3(cell, 1.0));
    float twinkle = step(0.88, fract(rnd * 9.0 + T * (0.25 + 0.3 * rnd)));
    float hue = 0.03 + 0.20 * (0.5 + 0.5 * sin(T * 0.07 + along / 90.0)) + 0.08 * rnd;
    vec3 col = ledPalette(hue);
    float intensity = 0.45 + 3.0 * band + 1.8 * sweep + 2.4 * twinkle;
    totalEmissiveRadiance += col * (core * intensity + halo * 0.30 * intensity + node * (1.6 + 2.2 * twinkle))
      + ledPalette(hue + 0.04) * 0.05 * (0.5 + band);
  }`

/** Ajoute le shader en chaînant les hooks éventuellement déjà posés sur le matériau. */
export function applyLedShow(material: THREE.MeshStandardMaterial): boolean {
  const data = material.userData as { ledShowApplied?: boolean }
  if (data.ledShowApplied) return false
  data.ledShowApplied = true
  startClock()
  const previousCompile = material.onBeforeCompile
  const previousKey = material.customProgramCacheKey
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer)
    shader.uniforms.uLedTime = LED_TIME
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERT_DECL).replace('#include <project_vertex>', VERT_BODY)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', FRAG_DECL).replace('#include <emissivemap_fragment>', FRAG_BODY)
  }
  material.customProgramCacheKey = () => 'yas-led-show|' + previousKey.call(material)
  material.needsUpdate = true
  return true
}
