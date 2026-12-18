import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

/** One cube face per update. Keep the sky until the first complete, filtered
 * capture has passed a small asynchronous finite/luminance check. */
export class ReflectionProbe {
  readonly rt: THREE.WebGLCubeRenderTarget
  readonly cam: THREE.CubeCamera
  private face = 0
  private every: number
  private tick = 0
  private pm: THREE.PMREMGenerator | null = null
  private filtered: ReturnType<THREE.PMREMGenerator["fromCubemap"]> | null = null
  private verifying = false
  private disposed = false
  private visibility: boolean[] = []
  ok: boolean | null = null
  onReady?: () => void
  onFail?: (reason: string) => void

  constructor(size: number, every = 1) {
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false })
    this.cam = new THREE.CubeCamera(.3, 9800, this.rt)
    this.every = Math.max(1, every)
  }
  get texture() { return this.ok ? this.filtered?.texture ?? null : null }
  get bytes() {
    // RGBA16F + depth on six faces, plus two mipmapped RGBA16F cubes (PMREM and scratch).
    return this.rt.width ** 2 * 6 * 12 + (this.filtered ? this.filtered.width * this.filtered.height * 128 : 0)
  }
  private fail(error: unknown) {
    if (this.disposed) return
    this.ok = false
    this.onFail?.(String(error))
  }
  private async validate(r: THREE.WebGLRenderer, source: THREE.WebGLCubeRenderTarget) {
    this.verifying = true
    // RGBA8 is readable on WebGL2 even where reading HALF_FLOAT is unsupported.
    const sample = new THREE.WebGLRenderTarget(24,16,{depthBuffer:false})
    const mat = new THREE.ShaderMaterial({
      uniforms: { image: { value: source.texture } },
      vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `varying vec2 v; uniform samplerCube image;
        void main(){
          // r187 stores PMREM as six faces. Sample an 8x8 grid per face.
          vec2 uv = v * vec2(3.,2.);
          vec2 p = fract(uv) * 2. - 1.;
          float axis = floor(uv.x), signZ = uv.y < 1. ? -1. : 1.;
          vec3 dir = axis < .5 ? vec3(signZ,p) : axis < 1.5 ? vec3(p.x,signZ,p.y) : vec3(p,signZ);
          vec3 a = textureLod(image,dir,0.).rgb;
          float bad = any(isnan(a)) || any(isinf(a)) ? 1. : 0.;
          gl_FragColor = vec4(clamp(a * 32.,0.,1.),bad);
        }`,
      depthTest:false, depthWrite:false, toneMapped:false,
    })
    const quad = new FullScreenQuad(mat)
    const previous = r.getRenderTarget()
    try {
      try { r.setRenderTarget(sample); quad.render(r) }
      finally { r.setRenderTarget(previous) }
      const bytes = new Uint8Array(sample.width * sample.height * 4)
      await r.readRenderTargetPixelsAsync(sample,0,0,sample.width,sample.height,bytes)
      if (this.disposed) return
      let lit = 0
      for (let i=0; i<bytes.length; i+=4) {
        if (bytes[i+3]) throw new Error('PMREM non finie')
        if (bytes[i] + bytes[i+1] + bytes[i+2] > 0) lit++
      }
      if (!lit) throw new Error('PMREM noire')
      this.ok = true
      this.onReady?.()
    } catch (error) { this.fail(error) }
    finally {
      this.verifying = false
      sample.dispose()
      mat.dispose()
      quad.dispose()
    }
  }
  setEvery(n: number) { this.every = Math.max(1, n | 0) }
  update(r: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, hide: THREE.Object3D[]) {
    if (this.disposed || this.verifying || this.ok === false) return
    if (this.ok && ++this.tick % this.every) return
    if (this.cam.coordinateSystem !== r.coordinateSystem) {
      this.cam.coordinateSystem = r.coordinateSystem
      this.cam.updateCoordinateSystem()
    }
    if (this.face === 0 || this.cam.position.distanceToSquared(at) > 80 ** 2) {
      this.face = 0
      this.cam.position.copy(at)
      this.cam.position.y += .55
      this.cam.updateMatrixWorld(true)
    }
    const previous = r.getRenderTarget(), shadow = r.shadowMap
    const auto = shadow.autoUpdate, needed = shadow.needsUpdate
    const face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel()
    for (let i=0; i<hide.length; i++) {
      this.visibility[i] = hide[i].visible
      hide[i].visible = false
    }
    shadow.autoUpdate = shadow.needsUpdate = false
    try {
      r.setRenderTarget(this.rt,this.face)
      r.render(scene,this.cam.children[this.face] as THREE.Camera)
      this.face = (this.face + 1) % 6
      if (this.face === 0) {
        this.pm ??= new THREE.PMREMGenerator(r)
        this.filtered = this.pm.fromCubemap(this.rt.texture as THREE.CubeTexture, this.filtered ?? undefined)
      }
    } catch (error) { this.fail(error) }
    finally {
      r.setRenderTarget(previous, face, mip)
      shadow.autoUpdate = auto
      shadow.needsUpdate = needed
      for (let i=hide.length-1; i>=0; i--) hide[i].visible = this.visibility[i]
    }
    if (this.ok === null && this.filtered) void this.validate(r,this.filtered)
  }
  dispose() {
    this.disposed = true
    this.pm?.dispose()
    this.filtered?.dispose()
    this.rt.dispose()
    this.onReady = this.onFail = undefined
  }
}
