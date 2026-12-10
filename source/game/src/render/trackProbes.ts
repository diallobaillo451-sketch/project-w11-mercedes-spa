/** Photoréalisme 3 · sondes de reflets le long de la piste, pour Safari / iPhone (où la sonde cube PMREM de probe.ts rend la
 *  carrosserie noire et reste coupée) : une cube-map de 48 px en sRGB 8 bits (≈ 73 Ko avec ses mipmaps, pas de PMREM) tous les
 *  150 m, rendue à 1 m au-dessus du centre de la piste UNE face par image à l'approche, portée de 700 m, ombres figées. La
 *  carrosserie (base et vernis) lit les deux sondes qui l'encadrent, mélangées selon la position, au niveau de mipmap de sa
 *  rugosité : tribunes, stands, arbres et rails dans les reflets au lieu du seul ciel. 4 sondes gardées au plus (≈ 0,3 Mo).
 *  Sert aussi l'adaptation de l'œil : luminance moyenne de l'environnement relevée sur chaque sonde terminée (une lecture
 *  de 48×48 px par sonde, soit une tous les 150 m). ?tprobe=0 pour comparer, ?tprobe=1 pour forcer hors Safari. */
import * as THREE from 'three'
import type { TrackSurface } from '../track/surface.ts'

const STEP = 150, SIZE = 48, KEEP = 4
interface Probe { k: number; rt: THREE.WebGLCubeRenderTarget; face: number; lum: number }
const _smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
const BLACK = (() => { const t = new THREE.CubeTexture(); return t })()

export class TrackProbes {
  private probes = new Map<number, Probe>()
  private cam: THREE.CubeCamera
  private hint = -1
  /** partagé par tous les matériaux patchés */
  readonly u = { uPA: { value: null as THREE.Texture | null }, uPB: { value: null as THREE.Texture | null }, uPT: { value: 0 }, uPW: { value: 0 }, uPI: { value: 1 } }
  /** luminance moyenne de l'environnement autour de la voiture (pour l'adaptation de l'œil), -1 tant qu'inconnue */
  envLum = -1
  err = ""
  private pix = new Uint8Array(SIZE * SIZE * 4)
  private dummy: THREE.WebGLCubeRenderTarget
  readonly surf: TrackSurface
  /** état de debug */
  get state() { return [...this.probes.values()].map(p => [p.k, p.face, +p.lum.toFixed(3)]) }
  constructor(surf: TrackSurface, intensity = 1) {
    this.surf = surf
    this.dummy = new THREE.WebGLCubeRenderTarget(4)
    this.cam = new THREE.CubeCamera(0.5, 700, this.dummy)
    this.u.uPI.value = intensity
    void BLACK
  }
  private make(k: number): Probe {
    const rt = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace })
    const p = { k, rt, face: 0, lum: -1 }; this.probes.set(k, p); return p
  }
  /** une face au plus par image ; at = position de la voiture */
  update(r: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, hide: THREE.Object3D[]) {
    const S = this.surf, L = S.length
    S.sample(at.x, at.z, this.hint, _smp); this.hint = _smp.i
    const u = _smp.s / STEP, nK = Math.max(1, Math.round(L / STEP))
    const k0 = ((Math.floor(u) % nK) + nK) % nK, k1 = (k0 + 1) % nK, t = u - Math.floor(u)
    // garder les sondes proches, libérer les autres
    for (const [k, p] of this.probes) { const dk = Math.min(Math.abs(k - k0), nK - Math.abs(k - k0)); if (dk > KEEP / 2) { p.rt.dispose(); this.probes.delete(k) } }
    const pa = this.probes.get(k0) ?? this.make(k0), pb = this.probes.get(k1) ?? this.make(k1)
    const todo = pa.face < 6 ? pa : pb.face < 6 ? pb : null
    if (todo) this.renderFace(r, scene, todo, hide)
    const ra = pa.face >= 6, rb = pb.face >= 6
    this.u.uPA.value = ra ? pa.rt.texture : rb ? pb.rt.texture : null
    this.u.uPB.value = rb ? pb.rt.texture : ra ? pa.rt.texture : null
    this.u.uPT.value = t
    const w = ra || rb ? 1 : 0
    this.u.uPW.value += (w - this.u.uPW.value) * 0.1   // fondu à l'apparition (aucun saut)
    if (ra && rb && pa.lum >= 0 && pb.lum >= 0) this.envLum = pa.lum + (pb.lum - pa.lum) * t
    else if (ra && pa.lum >= 0) this.envLum = pa.lum
  }
  private renderFace(r: THREE.WebGLRenderer, scene: THREE.Scene, p: Probe, hide: THREE.Object3D[]) {
    const c = this.surf.centre(p.k * STEP)
    if (p.face === 0) { this.cam.position.set(c.x, c.y + 1.0, c.z); this.cam.updateMatrixWorld(true) }
    if (this.cam.coordinateSystem !== r.coordinateSystem) { this.cam.coordinateSystem = r.coordinateSystem; this.cam.updateCoordinateSystem() }
    const prev = r.getRenderTarget(), au = r.shadowMap.autoUpdate, vis = hide.map(o => o.visible), tm = r.toneMapping
    hide.forEach(o => { o.visible = false }); r.shadowMap.autoUpdate = false
    r.setRenderTarget(p.rt, p.face); r.render(scene, this.cam.children[p.face] as THREE.Camera)
    // luminance des 4 faces latérales et du ciel (pas du sol) : lecture 48×48 une fois par face
    if (p.face !== 3) {
      try { const gl = r.getContext(); gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, this.pix); let s = 0; const a = this.pix
        for (let i = 0; i < a.length; i += 16) { const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; s += 0.2126 * lin(a[i]) + 0.7152 * lin(a[i + 1]) + 0.0722 * lin(a[i + 2]) }
        const m = s / (a.length / 16); p.lum = p.lum < 0 ? m / 5 : p.lum + m / 5 } catch (e) { this.err = String(e) /* lecture impossible : pas d’adaptation */ }
    }
    r.setRenderTarget(prev); r.shadowMap.autoUpdate = au; r.toneMapping = tm; hide.forEach((o, i) => { o.visible = vis[i] })
    p.face++
  }
  /** branche la lecture des sondes dans un matériau de carrosserie (MeshStandard/Physical) */
  patch(mt: THREE.MeshStandardMaterial) {
    const ud = mt.userData as { tprobe?: boolean }
    if (ud.tprobe || !mt.isMeshStandardMaterial) return
    ud.tprobe = true
    const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey, U = this.u
    mt.onBeforeCompile = (sh, rr) => {
      prev.call(mt, sh, rr)
      Object.assign(sh.uniforms, U)
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform samplerCube uPA, uPB; uniform float uPT, uPW, uPI;\nvec3 w11Probe( vec3 v, vec3 n, float rough ) { vec3 rv = inverseTransformDirection( reflect( -v, n ), viewMatrix ); float lod = clamp( rough * 4.2, 0.0, 5.0 ); return mix( textureLod( uPA, rv, lod ).rgb, textureLod( uPB, rv, lod ).rgb, uPT ) * uPI; }')
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  if ( uPW > 0.001 ) {
    radiance = mix( radiance, w11Probe( geometryViewDir, geometryNormal, material.roughness ) * envMapIntensity, uPW );
    #ifdef USE_CLEARCOAT
      clearcoatRadiance = mix( clearcoatRadiance, w11Probe( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * envMapIntensity, uPW );
    #endif
  }
#endif`)
    }
    mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|tprobe'
    mt.needsUpdate = true
  }
  dispose() { for (const p of this.probes.values()) p.rt.dispose(); this.probes.clear(); this.dummy.dispose() }
  bytes() { return this.probes.size * SIZE * SIZE * 6 * 4 * 1.33 }
}
