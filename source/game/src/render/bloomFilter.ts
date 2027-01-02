import type { ShaderMaterial } from 'three'

/** r187 UnrealBloomPass already owns a quarter-size bright target in W11.
 * Filter each 2x2 pair before pooling it so a single chrome glint cannot light
 * a large halo, while a broad lamp still fills the footprint. Cost at night:
 * three extra bilinear reads per 16 scene pixels, no extra render target. */
export function filterBloom(material:ShaderMaterial, night:boolean, override:string|null) {
  const cap=override===null ? (night ? 3.6 : 3) : Number(override)
  if (!Number.isFinite(cap) || cap<=0) return
  material.uniforms.uPeak57={value:Math.min(cap,48)}
  material.fragmentShader=/* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float luminosityThreshold;
    uniform float uPeak57;
    varying vec2 vUv;
    vec3 excess(vec2 uv) {
      vec3 rgb = max(texture2D(tDiffuse,uv).rgb,vec3(0.));
      float l = max(luminance(rgb),1e-4);
      float e = max(l-luminosityThreshold,0.);
      ${night ? 'e *= uPeak57/(e+uPeak57);' : 'e = min(e,uPeak57);'}
      return rgb*(e/l);
    }
    void main() {
      ${night ? `
        vec2 d = 1./vec2(textureSize(tDiffuse,0));
        vec3 a = excess(vUv+d)+excess(vUv-d);
        vec3 b = excess(vUv+vec2(-d.x,d.y))+excess(vUv+vec2(d.x,-d.y));
        gl_FragColor = vec4((a+b)*.25,1.);` : 'gl_FragColor = vec4(excess(vUv),1.);'}
    }`
  material.needsUpdate=true
}
