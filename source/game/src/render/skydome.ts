/** Ciel photographique HDRI (Poly Haven « Kloofendal 48d Partly Cloudy (Pure Sky) », CC0 ; tools/make_sky.py).
 *  Dôme collé au plan lointain (z = w, rotation de vue seule), décodage HDR x/(1+x) → radiance linéaire avant tone mapping, soleil analytique
 *  (le disque photographié est retiré : la lumière directe vient de la DirectionalLight, pas de double compte),
 *  légère brume d'horizon accordée au brouillard de la scène. Même shader (sans soleil) pour l'IBL préfiltrée (PMREM). */
import * as THREE from 'three'

export interface SkyMeta { scale: number; vMax: number; sun: { u: number; v: number; elev: number }; horizon: number[] }
const VS = /* glsl */`
varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position.z = gl_Position.w; } // indépendant de la position de la caméra (sondes cube comprises)`
const FS = /* glsl */`
uniform sampler2D tSky; uniform float uS, uVMax, uUOff, uI, uSunI, uHaze; uniform vec3 uSunDir, uFog;
uniform float uSolarScale;
uniform float uCov, uDark, uCT; uniform vec2 uWind; uniform float uCir, uVol;   // ultra #9 : cirrus d'altitude (toujours, sauf Performance) ; uVol : nuages en couches (Haute qualité)   // nuages : couverture 0..1, noirceur (orage), temps (s), dérive du vent
varying vec3 vDir;
const float PI = 3.141592653589793;
float cH3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float cN3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cH3(i), cH3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(cH3(i + vec3(0.0, 1.0, 0.0)), cH3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(cH3(i + vec3(0.0, 0.0, 1.0)), cH3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(cH3(i + vec3(0.0, 1.0, 1.0)), cH3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float cF(vec3 p, int oct) { float a = 0.55, s = 0.0; for (int i = 0; i < 5; i++) { if (i >= oct) break; s += a * cN3(p); p = p * 2.04 + vec3(3.1, 1.7, 5.3); a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float el = asin(clamp(d.y, -1.0, 1.0));
  float u = atan(d.z, d.x) / (2.0 * PI) + 0.5 + uUOff;
  // Match the photographed halo to the light and its PMREM. A vertical
  // scale on the direction leaves the entire horizon and zenith fixed.
  float photoEl=atan(d.y*uSolarScale,length(d.xz));
  float vr = clamp((PI * 0.5 - photoEl) / PI / uVMax, 0.0, 0.999);
  vec2 uv = vec2(u, 1.0 - vr), gx = dFdx(uv), gy = dFdy(uv);
  gx.x -= floor(gx.x + 0.5); gy.x -= floor(gy.x + 0.5); // pas de couture à la jonction 0/1 de l'équirectangulaire
  vec3 e = min(textureGrad(tSky, uv, gx, gy).rgb, vec3(0.996));
  vec3 L = e / (1.0 - e) * uS * uI;
  // Soft polarisation of the clear blue sky. Preserve the solar halo,
  // neutral clouds and moonlight. PMREM is generated from this same dome.
  #ifdef DAY_DOME
    float mu72=dot(d,uSunDir);
    float blue72=smoothstep(.04,.31,(L.b-L.r)/max(.001,L.b));
    float scatter72=blue72*(1.-mu72*mu72)*(1.-uCov)*smoothstep(.0,.32,el);
    L*=1.-scatter72*vec3(.39,.25,.13);
  #endif
  // sous l'horizon (rarement visible : relief, arbres) : ligne d'horizon assombrie
  L *= mix(0.55, 1.0, smoothstep(-0.10, 0.0, el));
  // brume d'horizon (perspective aérienne) : même couleur que le brouillard de la scène
  L = mix(L, uFog, uHaze * exp(-max(el, 0.0) * 9.0));
  // nuages procéduraux (seulement quand le temps se couvre : par temps sec le ciel photographié est intact) : couche 3D
  // animée par le vent, lumière = différence de densité vers le soleil (face éclairée / face sombre), liseré argenté
  float sunVis = 1.0;
  if (uCov > 0.01) {
    float hy = max(d.y, 0.0), hor = smoothstep(0.03, 0.22, hy);
    if (hor > 0.0) {
      vec2 P = d.xz / max(hy, 0.04) * 0.65 + uWind * uCT;
      vec3 q = vec3(P, uCT * 0.012) * 0.9;
      float n = cF(q, 5), thr = mix(0.78, 0.16, uCov);
      // ultra #9 : « volume » — deux tranches supplémentaires plus haut dans la couche (épaisseur, bords effilochés, dessous plus dense)
      if (uVol > 0.5) { float n1 = cF(q * 1.07 + vec3(0.0, 0.0, 0.35), 4), n2 = cF(q * 1.15 + vec3(0.0, 0.0, 0.7), 3); n = n * 0.5 + n1 * 0.3 + n2 * 0.2 + (n - n1) * 0.15; }
      float dens = smoothstep(thr, thr + 0.26, n) * hor;
      if (dens > 0.002) {
        vec3 sl = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-4));
        float n2 = cF(q + vec3(sl.xz * 0.2, 0.0), 3);
        float shade = clamp(0.62 + (n - n2) * 2.6, 0.0, 1.0), thick = clamp(dens * (0.5 + n), 0.0, 1.0);
        vec3 sunC = vec3(1.0, 0.96, 0.88) * uI * 1.35, ambC = vec3(0.62, 0.68, 0.78) * uI * 0.62;
        vec3 base = mix(ambC, sunC, shade) * (1.0 - 0.62 * uDark * thick);
        base += sunC * pow(max(dot(d, uSunDir), 0.0), 8.0) * (1.0 - thick) * 0.55 * (1.0 - uDark);
        L = mix(L, base, clamp(dens * (0.78 + 0.22 * uCov), 0.0, 1.0));
        sunVis = 1.0 - dens;
      }
    }
    // entre les nuages le ciel vire au gris : plus de bleu pur sous la pluie
    L = mix(L, vec3(dot(L, vec3(0.2126, 0.7152, 0.0722))) * 0.9, 0.75 * smoothstep(0.55, 1.0, uCov));
  }
  // ultra #9 : voile de cirrus très haut (filaments étirés dans le sens du vent), éclairé par le soleil, rosé quand il est bas
  if (uCir > 0.0 && d.y > 0.02) {
    float hy = d.y, hor = smoothstep(0.02, 0.3, hy);
    vec2 P = d.xz / hy * 0.22 + uWind * uCT * 0.35;
    vec2 Q = vec2(P.x * 0.9 + P.y * 0.45, (P.y * 0.9 - P.x * 0.45) * 4.0);
    float n = cF(vec3(Q * 1.3, uCT * 0.004), 4);
    float cir = smoothstep(0.56, 0.86, n) * hor * uCir * (1.0 - uCov);
    float lowSun = 1.0 - smoothstep(0.05, 0.45, uSunDir.y);
    vec3 cc = mix(vec3(1.0, 0.98, 0.95), vec3(1.0, 0.72, 0.55), lowSun) * uI * (1.05 + 0.6 * pow(max(dot(d, uSunDir), 0.0), 6.0));
    L = mix(L, cc, cir * 0.42);
  }
  #ifdef DAY_DOME
    // Keep detail in the bright, forward-facing cloud deck under ACES.
    // The PMREM clone has no sun disk, so this is a camera-only adjustment.
    float forward74=smoothstep(.57,1.,dot(d,uSunDir));
    L*=1.-vec3(.39,.30,.15)*forward74*(1.-uCov)*clamp(uSunI,0.,1.);
    // Preserve cloud structure and prevent a white solar opening in a storm.
    float storm76=smoothstep(.76,1.,uDark)*uCov;
    L=mix(L,L*vec3(.66,.735,.81)/(1.+.27*L),storm76);
  #endif
  // soleil : disque (0,27°) + halo serré (le bloom fait l'éblouissement) ; masqué par les nuages
  float c = dot(d, uSunDir);
  L += uSunI * sunVis * (smoothstep(0.999985, 0.999992, c) * 60.0 + pow(max(c, 0.0), 1800.0) * 3.0 + pow(max(c, 0.0), 90.0) * 0.12);
  gl_FragColor = vec4(L, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

export class SkyDome {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial; meta: SkyMeta; tex: THREE.Texture
  /** One direction for the solar disc, shadows and indirect light. */
  sunDir = new THREE.Vector3()
  constructor(tex: THREE.Texture, meta: SkyMeta, azimuthDeg: number, intensity: number, day=true) {
    this.tex = tex; this.meta = meta
    const source = THREE.MathUtils.degToRad(meta.sun.elev)
    const el = day ? THREE.MathUtils.degToRad(31) : source
    this.sunDir.setFromSphericalCoords(1, Math.PI / 2 - el, THREE.MathUtils.degToRad(azimuthDeg))
    // décalage u pour que le soleil photographié tombe sur sunDir : u(d) = atan(z, x)/2π + 0,5 + off
    const uWant = Math.atan2(this.sunDir.z, this.sunDir.x) / (2 * Math.PI) + 0.5
    const hz = meta.horizon
    this.mat = new THREE.ShaderMaterial({ defines:day?{DAY_DOME:1}:{},vertexShader: VS, fragmentShader: FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
      uniforms: { uSolarScale:{value:day ? Math.tan(source)/Math.tan(el) : 1}, tSky: { value: tex }, uS: { value: meta.scale }, uVMax: { value: meta.vMax }, uUOff: { value: meta.sun.u - uWant }, uI: { value: intensity },
        uSunI: { value: 1 }, uHaze: { value: 0.35 }, uCov: { value: 0 }, uDark: { value: 0 }, uCir: { value: 1 }, uVol: { value: 0 }, uCT: { value: 0 }, uWind: { value: new THREE.Vector2(0.021, 0.008) }, uSunDir: { value: this.sunDir }, uFog: { value: new THREE.Vector3(hz[0], hz[1], hz[2]).multiplyScalar(intensity) } } })
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), this.mat)
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -10; this.mesh.name = 'skydome'
  }
  /** couleur de brouillard (linéaire, avant tone mapping) = horizon photographié */
  fogColor(): THREE.Color { const v = this.mat.uniforms.uFog.value as THREE.Vector3; return new THREE.Color(v.x, v.y, v.z) }
  /** IBL : cube préfiltré depuis le même ciel, sans soleil, avec un sol neutre */
  private pm: THREE.PMREMGenerator | null = null; private envRT: THREE.WebGLRenderTarget | null = null
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose(); this.mat.dispose(); this.tex.dispose()
    this.envRT?.dispose(); this.pm?.dispose()
  }
  envMap(r: THREE.WebGLRenderer, groundColor: number, size = 256): THREE.Texture {
    const pm = this.pm ??= new THREE.PMREMGenerator(r), sc = new THREE.Scene()
    const m2 = this.mat.clone(); m2.uniforms.tSky.value = this.tex; m2.uniforms.uSunI.value = 0; m2.uniforms.uHaze.value = 0.2
    sc.add(new THREE.Mesh(this.mesh.geometry, m2))
    const g = new THREE.Mesh(new THREE.CircleGeometry(90, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: groundColor })); g.position.y = -2; sc.add(g)
    const old = this.envRT; this.envRT = pm.fromScene(sc, 0.02, 0.1, 100, { size })
    m2.dispose(); g.geometry.dispose(); (g.material as THREE.Material).dispose(); old?.dispose()
    return this.envRT.texture
  }
}

export async function loadSky(base: string, mobile: boolean, an: number, ktx?: { loadAsync(u: string): Promise<THREE.Texture> } | null): Promise<{ tex: THREE.Texture; meta: SkyMeta }> {
  const meta = await (await fetch(base + 'sky.json')).json() as SkyMeta
  // ciel 4K en KTX2 (ASTC/BC7 côté GPU : ~6 Mo au lieu de ~24 Mo de WebP décodé), WebP en secours
  let tex: THREE.Texture | null = null
  if (ktx && !mobile) { try { tex = await ktx.loadAsync(base + 'sky_4k.ktx2'); tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping; tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = an; return { tex, meta } } catch { tex = null } }
  tex = await new THREE.TextureLoader().loadAsync(base + (mobile ? 'sky_2k.webp' : 'sky_4k.webp'))
  tex.colorSpace = THREE.NoColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = an; tex.generateMipmaps = true
  return { tex, meta }
}
