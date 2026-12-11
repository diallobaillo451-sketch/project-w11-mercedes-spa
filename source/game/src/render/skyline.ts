/** Nuit · halo de la ville à l'horizon (pollution lumineuse) : un anneau (cylindre ouvert) autour du circuit, dégradé additif
 *  chaud au ras de l'horizon qui s'éteint vers 18° de hauteur, modulé en azimut (quartiers plus ou moins éclairés : centre-ville
 *  de Singapour, Abou Dabi / île de Yas). Un seul appel de rendu, aucun éclairage, dessiné juste après le ciel (pas de brouillard).
 *  Plus quelques reflets de lumières de la ville (points chauds) au niveau de l'horizon. ?skyline=0 pour comparer. */
import * as THREE from 'three'

export function makeSkylineGlow(cx: number, cz: number, R: number, y0: number, warm: THREE.Color, cool: THREE.Color, k = 1, bias = 0) {
  const H = R * Math.tan(18 * Math.PI / 180)
  const g = new THREE.CylinderGeometry(R, R, H, 96, 1, true).translate(0, H / 2 - R * 0.012, 0)
  const mat = new THREE.ShaderMaterial({
    uniforms: { uWarm: { value: warm }, uCool: { value: cool }, uK: { value: k }, uBias: { value: bias }, uH: { value: H } },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uWarm, uCool; uniform float uK, uBias, uH; varying vec3 vP;
      float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
      void main(){
        float t = clamp(vP.y / uH, 0.0, 1.0);
        float az = atan(vP.z, vP.x);
        // quartiers : 2 lobes larges + variation fine (immeubles), orientation propre au circuit
        float lobe = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(az - uBias), 2.0) + 0.12 * sin(az * 7.0 + 1.3);
        float glow = exp(-t * 6.5) * lobe;
        // points de lumière lointains (tours, grues) juste au-dessus de l'horizon
        float cell = floor((az + 3.1416) * 140.0), fr = fract((az + 3.1416) * 140.0);
        float spark = step(0.86, h1(cell)) * smoothstep(0.5, 0.0, abs(fr - 0.5)) * smoothstep(0.05, 0.0, abs(t - 0.015 - 0.03 * h1(cell + 7.0)));
        vec3 col = mix(uCool, uWarm, clamp(lobe - 0.3, 0.0, 1.0)) * glow * uK + vec3(1.0, 0.85, 0.65) * spark * 0.6 * uK;
        gl_FragColor = vec4(col, 1.0);
      }`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false, toneMapped: true,
  })
  const m = new THREE.Mesh(g, mat); m.position.set(cx, y0, cz); m.frustumCulled = false; m.renderOrder = -5; m.name = 'skyline_glow'
  return m
}
