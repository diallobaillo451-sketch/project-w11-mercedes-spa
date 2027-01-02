/** Rétroviseurs du cockpit : deux vues arrière rendues en direct dans de petites textures, affichées en bas à gauche et à droite de l'image
 *  comme sur une caméra embarquée de F1 (avec la caméra cockpit actuelle, les vrais rétroviseurs du modèle W11 sont sous le bord de l'écran).
 *
 *  Coût maîtrisé : deux petites cibles (256 × 112 en « Standard », 384 × 168 en « Haute »), un rétroviseur sur deux par image en « Standard »,
 *  distance de vue réduite, ombres non recalculées, foule / herbe / pluie masquées pendant ces rendus. Désactivé hors cockpit, en vue arrière,
 *  et avec l'option « Off ». */
import * as THREE from 'three'

export type MirrorQuality = 'off' | 'low' | 'high'
const PRESET = {
  low: { w: 256, h: 112, every: 2, far: 220 },
  high: { w: 384, h: 168, every: 1, far: 450 },
} as const
/** verre des rétroviseurs du modèle W11 (repère voiture), mesuré sur le GLB : (±0,505 ; 0,768 ; −0,695). La caméra est reculée de 12 cm pour sortir du boîtier. */
const GLASS = [new THREE.Vector3(-0.505, 0.768, -0.575), new THREE.Vector3(0.505, 0.768, -0.575)]
const OUT = 0.31 // rad : chaque rétroviseur regarde vers l'arrière et un peu vers l'extérieur
const PITCH = -0.04
const FOV = 30 // champ vertical de la vue arrière (≈ 58° en largeur)
/** disposition à l'écran : fraction de la largeur occupée par un rétroviseur, marge au bord, hauteur du centre (−1 = bas de l'écran, 0 = milieu) */
const SCREEN = { w: 0.19, edge: 0.014, cy: -0.24, dist: 0.6 }

/** hooks du renderer : les particules en « points » dépendent de la hauteur d'image, à adapter pendant ces rendus */
export interface MirrorPass { begin(rtHeight: number, fov: number): void; end(): void }

const GT_CAMERA = new THREE.Vector3(0, .87, 2.27)
const GT_BACK = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.065, Math.PI, 0, 'YXZ'))

export class Mirrors {
  monitor?: { rearCamera(texture: THREE.Texture | null): void }
  readonly group = new THREE.Group()
  quality: MirrorQuality = 'low'
  /** vrai quand les rétroviseurs sont affichés à cette image (diagnostic / tests) */
  shown = false
  /** nombre de rendus de rétroviseurs faits à la dernière image (diagnostic / tests) */
  lastRenders = 0
  get bytes() { return this.rts.reduce((sum,t) => sum + t.width*t.height*(t.texture.type === THREE.HalfFloatType ? 12 : 8),0) }
  private rts: THREE.WebGLRenderTarget[] = []
  private cams = [0, 1].map(() => new THREE.PerspectiveCamera(FOV, 256 / 112, 0.1, 220))
  private qL = [new THREE.Quaternion().setFromEuler(new THREE.Euler(PITCH, Math.PI - OUT, 0, 'YXZ')), new THREE.Quaternion().setFromEuler(new THREE.Euler(PITCH, Math.PI + OUT, 0, 'YXZ'))]
  private glass: THREE.Mesh[] = []; private bezel: THREE.Mesh[] = []
  private size = ''; private n = 0; private fresh = true
  private p = new THREE.Vector3(); private q = new THREE.Quaternion()

  private r: THREE.WebGLRenderer
  constructor(r: THREE.WebGLRenderer) {
    this.r = r
    this.group.name = 'mirrors'; this.group.visible = false
    for (let i = 0; i < 2; i++) {
      const bz = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x060708, transparent: true, opacity: 0.94, depthTest: false, depthWrite: false, fog: false }))
      const gl = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthTest: false, depthWrite: false, fog: false }))
      for (const [m, order] of [[bz, 999], [gl, 1000]] as const) { m.renderOrder = order; m.frustumCulled = false; this.group.add(m) }
      this.bezel.push(bz); this.glass.push(gl)
    }
  }

  setQuality(q: MirrorQuality) { if (q !== this.quality) { this.quality = q; this.fresh = true } }

  private static rounded(w: number, h: number, rad: number) {
    const s = new THREE.Shape(), x = -w / 2, y = -h / 2
    s.moveTo(x + rad, y); s.lineTo(x + w - rad, y); s.quadraticCurveTo(x + w, y, x + w, y + rad); s.lineTo(x + w, y + h - rad); s.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
    s.lineTo(x + rad, y + h); s.quadraticCurveTo(x, y + h, x, y + h - rad); s.lineTo(x, y + rad); s.quadraticCurveTo(x, y, x + rad, y)
    const g = new THREE.ShapeGeometry(s, 5), pos = g.attributes.position, uv = g.attributes.uv
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5)
    return g
  }

  /** (re)crée les cibles et les formes si la taille de l'option change */
  private ensure(w: number, h: number) {
    const count = this.monitor ? 1 : 2
    const key = w + 'x' + h + ':' + count; if (key === this.size) return
    this.size = key
    for (const t of this.rts) t.dispose(); this.rts = []
    const half = this.r.extensions.has('EXT_color_buffer_half_float') || this.r.extensions.has('EXT_color_buffer_float')
    for (let i = 0; i < count; i++) {
      const t = new THREE.WebGLRenderTarget(w, h, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: true, samples: 0, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
      t.texture.colorSpace = THREE.LinearSRGBColorSpace
      t.texture.repeat.x = -1; t.texture.offset.x = 1 // un miroir inverse gauche et droite
      this.rts.push(t); this.cams[i].aspect = w / h; this.cams[i].updateProjectionMatrix()
      const gm = this.glass[i].material as THREE.MeshBasicMaterial; gm.map = t.texture; gm.color.set(0xffffff); gm.needsUpdate = true
      this.glass[i].geometry.dispose(); this.bezel[i].geometry.dispose()
      this.glass[i].geometry = Mirrors.rounded(1, h / w, 0.045); this.bezel[i].geometry = Mirrors.rounded(1.045, h / w + 0.045, 0.06)
    }
    this.fresh = true
  }

  /** place les deux cadres en bas de l'image, dans le repère de la caméra principale (suivent son champ et son format) */
  private layout(cam: THREE.PerspectiveCamera) {
    const d = SCREEN.dist, Hh = 2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2), Hw = Hh * cam.aspect
    const w = SCREEN.w * Hw, cx = (0.5 - SCREEN.edge - SCREEN.w / 2) * Hw, cy = SCREEN.cy * Hh / 2
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1
      for (const m of [this.glass[i], this.bezel[i]]) { m.position.set(s * cx, cy, -d); m.scale.setScalar(w) }
    }
    this.group.position.copy(cam.position); this.group.quaternion.copy(cam.quaternion)
  }

  /** À appeler avant le rendu principal. `rear` : part de vue arrière (0 = vers l'avant). `hide` : objets masqués pendant ces rendus. */
  update(scene: THREE.Scene, follow: THREE.Object3D, cam: THREE.PerspectiveCamera, cockpit: boolean, rear: number, hide: THREE.Object3D[], pass: MirrorPass | null) {
    this.lastRenders = 0
    const on = this.quality !== 'off' && cockpit && rear < 0.02
    if (on !== this.shown) { this.shown = on; if (on) this.fresh = true }
    const monitor = this.monitor
    this.group.visible = on && !monitor
    if (!on || this.quality === 'off') { monitor?.rearCamera(null); return }
    const P = PRESET[this.quality]
    // A single real rear feed replaces the two floating F1 mirrors.
    this.ensure(monitor ? Math.round(P.h * 1.78) : P.w, P.h)
    if (monitor) monitor.rearCamera(this.rts[0].texture)
    else this.layout(cam)
    const idx: number[] = []
    for (let i = 0; i < this.rts.length; i++) if (this.fresh || P.every === 1 || (this.n + i) % P.every === 0) idx.push(i)
    this.n++; this.fresh = false
    if (!idx.length) return
    const r = this.r, prevRT = r.getRenderTarget(), prevShadow = r.shadowMap.autoUpdate, prevMat = scene.matrixWorldAutoUpdate
    const wasVisible = follow.visible
    const vis = hide.map(o => o.visible)
    if (monitor) follow.visible = false
    hide.forEach(o => { o.visible = false })
    this.group.visible = false
    follow.updateMatrixWorld(true)
    r.shadowMap.autoUpdate = false
    try {
      let first = true
      for (const i of idx) {
        const mc = this.cams[i]
        mc.far = P.far; mc.updateProjectionMatrix()
        this.p.copy(monitor ? GT_CAMERA : GLASS[i]).applyMatrix4(follow.matrixWorld); mc.position.copy(this.p)
        follow.getWorldQuaternion(this.q); mc.quaternion.copy(this.q).multiply(monitor ? GT_BACK : this.qL[i])
        let begun = false
        try {
          pass?.begin(P.h, FOV); begun = !!pass
          scene.matrixWorldAutoUpdate = first // la 1re vue met la scène à jour, la 2e réutilise
          r.setRenderTarget(this.rts[i]); r.render(scene, mc)
          first = false; this.lastRenders++
        } finally { if (begun) pass?.end() }
      }
    } finally {
      scene.matrixWorldAutoUpdate = prevMat
      r.setRenderTarget(prevRT)
      r.shadowMap.autoUpdate = prevShadow
      hide.forEach((o, k) => { o.visible = vis[k] })
      if (monitor) follow.visible = wasVisible
      this.group.visible = on && !monitor
    }
  }

  dispose() { for (const t of this.rts) t.dispose(); this.rts = []; this.size = '' }
}
