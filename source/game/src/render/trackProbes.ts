/** Photoréalisme 3 · sondes de reflets le long de la piste, pour Safari / iPhone (où la sonde cube PMREM de probe.ts rend la
 *  carrosserie noire et reste coupée) : une cube-map de 48 px en sRGB 8 bits (≈ 73 Ko avec ses mipmaps, pas de PMREM) tous les
 *  150 m, rendue à 1 m au-dessus du centre de la piste UNE face par image à l'approche, portée de 700 m, ombres figées. La
 *  carrosserie (base et vernis) lit les deux sondes qui l'encadrent, mélangées selon la position, au niveau de mipmap de sa
 *  rugosité : tribunes, stands, arbres et rails dans les reflets au lieu du seul ciel. 4 sondes gardées au plus (≈ 0,3 Mo).
 *  Sert aussi l'adaptation de l'œil : luminance moyenne de l'environnement relevée sur chaque sonde terminée (une lecture
 *  asynchrone de 48×48 par face, sans bloquer la course). ?tprobe=0 pour comparer, ?tprobe=1 pour forcer hors Safari. */
import * as THREE from 'three'
import { probeGain } from './livery.ts'
import { urlQ } from '../urlq.ts'
import type { TrackSurface } from '../track/surface.ts'

const STEP = 150, SIZE = 48
interface Probe { k: number; rt: THREE.WebGLCubeRenderTarget; face: number; ready: boolean; fade: number; lum: number; amb: Float32Array }
const _smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }

export class TrackProbes {
  private probes = new Map<number, Probe>()
  private cam: THREE.CubeCamera
  private hint = -1
  private lastS = NaN
  private reverse = false
  private studio = false
  setStudio(active: boolean) {
    this.studio = active
    if (active) this.u.uPW.value = this.u.uAW.value = 0
  }
  /** partagé par tous les matériaux patchés */
  readonly u = { uPA: { value: null as THREE.Texture | null }, uPB: { value: null as THREE.Texture | null }, uPT: { value: 0 }, uPW: { value: 0 }, uPI: { value: 1 }, uAmb: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0.3, 0.3, 0.3)) }, uAW: { value: 0 } }
  /** luminance moyenne de l'environnement autour de la voiture (pour l'adaptation de l'œil), -1 tant qu'inconnue */
  envLum = -1
  err = ""
  private reading = false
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
  }
  private make(k: number): Probe {
    const rt = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace })
    const p = { k, rt, face: 0, ready:false, fade:0, lum: -1, amb: new Float32Array(18).fill(.3) }; this.probes.set(k, p); return p
  }
  /** une face au plus par image ; at = position de la voiture */
  update(r: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, hide: THREE.Object3D[]) {
    const S = this.surf, L = S.length
    S.sample(at.x, at.z, this.hint, _smp); this.hint = _smp.i
    const nK = Math.max(1, Math.round(L / STEP)), u = _smp.s * nK / L
    const k0 = ((Math.floor(u) % nK) + nK) % nK, k1 = (k0 + 1) % nK, t = u - Math.floor(u)
    if (this.studio) return
    const ds = _smp.s - this.lastS
    if (Math.abs(ds) > .05) this.reverse = Math.abs(ds) > L/2 ? ds > 0 : ds < 0
    this.lastS = _smp.s
    // Keep an extra probe in each direction for reversals and lap crossings.
    const ahead = (k1 + 1) % nK, behind = (k0+nK-1) % nK
    for (const [k,p] of this.probes) {
      if (k !== k0 && k !== k1 && k !== ahead && k !== behind) {
        this.probes.delete(k)
        p.rt.dispose()
      }
    }
    const pa = this.probes.get(k0) ?? this.make(k0), pb = this.probes.get(k1) ?? this.make(k1)
    const priority = this.reverse ? pb : pa, other = this.reverse ? pa : pb
    let todo = priority.face < 6 ? priority : other.face < 6 ? other : null
    if (!todo && (this.reverse ? t < .55 : t > .45)) {
      const next = this.reverse ? behind : ahead
      const upcoming = this.probes.get(next) ?? this.make(next)
      if (upcoming.face < 6) todo = upcoming
    }
    if (todo && !this.reading) this.renderFace(r, scene, todo, hide)
    const ra = pa.ready, rb = pb.ready
    if (ra) pa.fade = Math.min(1,pa.fade+.1)
    if (rb) pb.fade = Math.min(1,pb.fade+.1)
    this.u.uPA.value = ra ? pa.rt.texture : rb ? pb.rt.texture : null
    this.u.uPB.value = rb ? pb.rt.texture : ra ? pa.rt.texture : null
    // Fade in a neighbouring capture, even when arriving mid-sector after a teleport.
    const blend = t*t*(3-2*t)
    const wa = (1-blend)*pa.fade, wb = blend*pb.fade
    const weight = wa + wb > 0 ? wb/(wa+wb) : blend
    this.u.uPT.value = weight
    const w = ra || rb ? 1 : 0
    this.u.uPW.value = w ? this.u.uPW.value + (1-this.u.uPW.value)*.1 : 0   // fondu à l'apparition (aucun saut)
    // plan PBR 19 · GI le long de la piste : « cube d'ambiance » (6 couleurs moyennes, une par face) de chaque sonde, interpolé entre
    // les deux sondes qui encadrent la voiture → la carrosserie prend la teinte locale (herbe verte dessous, murs, tribunes, tunnel)
    if (ra || rb) { const A = ra && rb ? null : (ra ? pa : pb).amb; const U = this.u.uAmb.value
      for (let f = 0; f < 6; f++) { if (A) U[f].set(A[f * 3], A[f * 3 + 1], A[f * 3 + 2]); else U[f].set(pa.amb[f * 3] + (pb.amb[f * 3] - pa.amb[f * 3]) * weight, pa.amb[f * 3 + 1] + (pb.amb[f * 3 + 1] - pa.amb[f * 3 + 1]) * weight, pa.amb[f * 3 + 2] + (pb.amb[f * 3 + 2] - pa.amb[f * 3 + 2]) * weight) } }
    this.u.uAW.value = this.u.uPW.value
    if (ra && rb && pa.lum >= 0 && pb.lum >= 0) this.envLum = pa.lum + (pb.lum - pa.lum) * weight
    else this.envLum = ra ? pa.lum : rb ? pb.lum : -1
  }
  private renderFace(r: THREE.WebGLRenderer, scene: THREE.Scene, p: Probe, hide: THREE.Object3D[]) {
    const c = this.surf.centre(p.k * this.surf.length / Math.max(1, Math.round(this.surf.length / STEP)))
    this.cam.position.set(c.x, c.y + 1.0, c.z); this.cam.updateMatrixWorld(true)
    if (this.cam.coordinateSystem !== r.coordinateSystem) { this.cam.coordinateSystem = r.coordinateSystem; this.cam.updateCoordinateSystem() }
    const prev = r.getRenderTarget(), cube = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel()
    const au = r.shadowMap.autoUpdate, needed = r.shadowMap.needsUpdate, vis = hide.map(o => o.visible)
    hide.forEach(o => { o.visible = false }); r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false
    const face = p.face
    try {
      // No partially generated cube is sampled. Build its mip chain only once.
      p.rt.texture.mipmapsAutoUpdate = face === 5
      r.setRenderTarget(p.rt, face)
      r.render(scene, this.cam.children[face] as THREE.Camera)
      p.face++
    } catch (error) {
      this.err = String(error)
      p.face = 6
      return
    } finally {
      r.setRenderTarget(prev,cube,mip); r.shadowMap.autoUpdate = au; r.shadowMap.needsUpdate = needed
      hide.forEach((o, i) => { o.visible = vis[i] })
    }
    // Read one face asynchronously. Restore the main framebuffer before issuing
    // the query and never let a late read update an evicted probe.
    this.reading = true
    void r.readRenderTargetPixelsAsync(p.rt, 0, 0, SIZE, SIZE, this.pix, face).then(() => {
      if (this.probes.get(p.k) !== p) return
      const rgb = new THREE.Color(), sum = new THREE.Vector3()
      for (let i = 0; i < this.pix.length; i += 32) {
        rgb.setRGB(this.pix[i]/255, this.pix[i+1]/255, this.pix[i+2]/255, THREE.SRGBColorSpace)
        sum.x += rgb.r; sum.y += rgb.g; sum.z += rgb.b
      }
      sum.multiplyScalar(32 / this.pix.length)
      sum.toArray(p.amb, face * 3)
      if (face !== 3) p.lum = Math.max(0, p.lum) + (.2126*sum.x + .7152*sum.y + .0722*sum.z)/5
      if (face === 5) {
        p.ready = p.lum > 0
        if (!p.ready) this.err = 'Sonde noire'
      }
    }).catch(error => { this.err = String(error); p.face = 6 }).finally(() => { this.reading = false })
  }
  /** branche la lecture des sondes dans un matériau de carrosserie (MeshStandard/Physical) */
  patch(mt: THREE.MeshStandardMaterial) {
    const ud = mt.userData as { tprobe?: boolean }
    if (ud.tprobe || !mt.isMeshStandardMaterial) return
    const gain = urlQ().get('balance') === '0' ? 1 : Math.sqrt(probeGain(mt.name))
    ud.tprobe = true
    const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey, U = this.u
    mt.onBeforeCompile = (sh, rr) => {
      prev.call(mt, sh, rr)
      Object.assign(sh.uniforms, U)
      sh.uniforms.uSurfaceGain = { value: gain }
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform samplerCube uPA, uPB; uniform float uPT, uPW, uPI, uAW, uSurfaceGain; uniform vec3 uAmb[ 6 ];\nvec3 w11Probe( vec3 v, vec3 n, float rough ) { vec3 rv = inverseTransformDirection( reflect( -v, n ), viewMatrix ); float lod = clamp( rough * 4.2, 0.0, 5.0 ); return mix( textureLod( uPA, rv, lod ).rgb, textureLod( uPB, rv, lod ).rgb, uPT ) * uPI * uSurfaceGain; }')
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  if ( uPW > 0.001 ) {
    radiance = mix( radiance, w11Probe( geometryViewDir, geometryNormal, material.roughness ) * envMapIntensity, uPW );
    #ifdef USE_CLEARCOAT
      clearcoatRadiance = mix( clearcoatRadiance, w11Probe( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * envMapIntensity, uPW );
    #endif
  }
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  if ( uAW > 0.001 ) {
    vec3 nw = inverseTransformDirection( geometryNormal, viewMatrix ), n2 = nw * nw;
    vec3 amb = n2.x * ( nw.x > 0.0 ? uAmb[ 0 ] : uAmb[ 1 ] ) + n2.y * ( nw.y > 0.0 ? uAmb[ 2 ] : uAmb[ 3 ] ) + n2.z * ( nw.z > 0.0 ? uAmb[ 4 ] : uAmb[ 5 ] );
    iblIrradiance = mix( iblIrradiance, amb * PI * uPI * envMapIntensity, uAW * 0.55 );
  }
#endif`)
    }
    mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|tprobe2'
    mt.needsUpdate = true
  }
  dispose() { for (const p of this.probes.values()) p.rt.dispose(); this.probes.clear(); this.dummy.dispose() }
  bytes() { return this.probes.size * SIZE * SIZE * 6 * (4 * 4/3 + 4) }
}
