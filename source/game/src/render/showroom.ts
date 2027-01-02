/** Vitrine 3D du menu : la VRAIE voiture du jeu (même maillage, mêmes textures → aucune mémoire en plus) posée dans un
 *  studio (sol laqué à fondu radial, fond dégradé, éclairage clé / contre-jour / remplissage, ombre douce), plateau
 *  tournant et caméra « ressort » (cadrages voiture / pilote / casque), glisser pour tourner. Thème clair / sombre. */
import * as THREE from 'three'
import type { SetupView } from './setupView.ts'

export type ShowShot = 'hero' | 'driver' | 'helmet' | 'side' | 'rear'
const SHOTS: Record<ShowShot, { yaw: number; pitch: number; dist: number; tgt: [number, number, number]; fov: number }> = {
  hero:   { yaw: 1.01, pitch: 0.205, dist: 9.7, tgt: [0, 0.4, -0.1], fov: 28 },
  side:   { yaw: 1.57, pitch: 0.08, dist: 11.5, tgt: [0, 0.45, 0], fov: 26 },
  rear:   { yaw: 2.45, pitch: 0.18, dist: 9.6, tgt: [0, 0.45, 0.2], fov: 28 },
  driver: { yaw: 0.95, pitch: 0.28, dist: 3.3, tgt: [0, 0.75, 0.2], fov: 26 },
  helmet: { yaw: 0.75, pitch: 0.16, dist: 1.25, tgt: [0, 0.0, 0], fov: 24 },
}
export class Showroom {
  workshop:SetupView|null=null
  scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(28, 1, 0.05, 200); active = false
  private key = new THREE.DirectionalLight(0xfff8ef, 2.45); private rim = new THREE.DirectionalLight(0xe0e7ff, 3.3); private fill = new THREE.DirectionalLight(0xf2f9ff, 1.1)
  private hemi = new THREE.HemisphereLight(0xdfe8ff, 0x1a1a1f, 0.35)
  floor: THREE.Mesh; private bg: THREE.Mesh
  private floorM: THREE.MeshPhysicalMaterial
  private yaw = 1.01; private pitch = 0.205; private dist = 9.7; private tgt = new THREE.Vector3(0, 0.45, -0.2); private fov = 28
  private vYaw = 0; private vPitch = 0; private vDist = 0; private vTgt = new THREE.Vector3(); private vFov = 0
  shot: ShowShot = 'hero'; spin = true; private userYaw = 0; private dragging = false; private idleT = 0
  private carParent: THREE.Object3D | null = null; private carPos = new THREE.Vector3(); private carQ = new THREE.Quaternion()
  helmet: THREE.Object3D | null = null
  /** voiture sur cales (garage) */
  lift = 0; private liftY = 0; private liftV = 0; private carRef: THREE.Object3D | null = null
  light = false
  constructor() {
    const g = new THREE.CircleGeometry(14, 96).rotateX(-Math.PI / 2)
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x = cv.getContext('2d')!
    const gr = x.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, '#fff'); gr.addColorStop(1, '#000'); x.fillStyle = gr; x.fillRect(0, 0, 256, 256)
    const am = new THREE.CanvasTexture(cv)
    this.floorM = new THREE.MeshPhysicalMaterial({ color: 0x18191c, roughness: 0.5, metalness: 0, clearcoat: 0.035, clearcoatRoughness: 0.38, specularIntensity: 0.5, envMapIntensity: 0.05, transparent: true, alphaMap: am, depthWrite: false })
    this.floor = new THREE.Mesh(g, this.floorM); this.floor.receiveShadow = true; this.floor.renderOrder = -1
    // ombre de contact douce sous la voiture (le sol sombre rend l'ombre portée peu lisible)
    const cs = document.createElement('canvas'); cs.width = cs.height = 128; const y = cs.getContext('2d')!
    const rg = y.createRadialGradient(64, 64, 2, 64, 64, 63); rg.addColorStop(0, 'rgba(0,0,0,0.8)'); rg.addColorStop(0.5, 'rgba(0,0,0,0.5)'); rg.addColorStop(1, 'rgba(0,0,0,0)')
    y.fillStyle = rg; y.fillRect(0, 0, 128, 128)
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 6.8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cs), transparent: true, depthWrite: false, opacity: 0.9 }))
    blob.position.y = 0.003; blob.renderOrder = 0; this.floor.add(blob)
    // Soft tyre contacts on the same floor as the chassis shadow.
    for(const z of [-1.76,1.81])for(const x of [-.82,.82]) {
      const touch=blob.clone()
      touch.scale.set(.36,1,.21)
      touch.position.set(x,.004,z)
      this.floor.add(touch)
    }
    const seam=new THREE.Mesh(new THREE.RingGeometry(3.54,3.555,192).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:0xfff9f8,transparent:true,opacity:.22,depthWrite:false}))
    seam.position.y=.002
    this.floor.add(seam)
    const sg = new THREE.SphereGeometry(60, 48, 24)
    this.bg = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false }))
    this.setTheme(false)
    this.key.position.set(5, 8, -4); this.key.castShadow = true
    const S = this.key.shadow; S.mapSize.set(1024, 1024); S.camera.left = S.camera.bottom = -4; S.camera.right = S.camera.top = 4; S.camera.near = 1; S.camera.far = 25; S.radius = 6; S.bias = -0.0004; S.normalBias = 0.02
    this.rim.position.set(-6, 3, 5); this.fill.position.set(-2, 3, -6)
    this.scene.add(this.floor, this.bg, this.key, this.key.target, this.rim, this.fill, this.hemi)
    this.spin=!matchMedia('(prefers-reduced-motion: reduce)').matches
  }
  setTheme(light: boolean) {
    this.light = light
    this.paintStudio(light)
    this.hemi.intensity = light ? .64 : .55
  }
  /** Cyclorama de studio (dégradé filtré), pas le blob blanc de l'IBL basse résolution. */
  private paintStudio(light: boolean) {
    const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 1024
    const x = cv.getContext('2d')!
    const gr = x.createLinearGradient(0,0,0,1024)
    for(const [v,color] of [[0,'#03060a'],[.33,'#0a111b'],[.405,'#1c1c24'],[.456,'#484856'],[.49,'#989aa2'],[.511,'#bababe'],[.538,'#50505a'],[.57,'#292831'],[.69,'#080e18'],[1,'#030508']] as const)gr.addColorStop(v,color)
    x.fillStyle=gr;x.fillRect(0,0,2048,1024)
    // Long light banks around a continuous cyclorama. The texture is built
    // once, including bloom and diffusion, instead of filtering every frame.
    for(let i=0;i<8;i++){
      const left=i*256
      const glow=x.createRadialGradient(left+128,491,0,left+128,491,127)
      glow.addColorStop(0,i%2?'#ffb29c33':'#dee3ff46');glow.addColorStop(1,'#30507800')
      x.fillStyle=glow;x.fillRect(left,360,256,256)
      x.fillStyle='#edffffad';x.fillRect(left+9,494,238,1.5)
      x.fillStyle='#e3faff3b';x.fillRect(left+9,498,238,.8)
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.mapping = THREE.EquirectangularReflectionMapping
    const prev = (this.bg.material as THREE.MeshBasicMaterial).map
    ;(this.bg.material as THREE.MeshBasicMaterial).map = tex; (this.bg.material as THREE.MeshBasicMaterial).needsUpdate = true
    prev?.dispose()
    this.scene.background = tex
    this.floorM.color.set(light ? 0x98969a : 0x38363a)
    this.floorM.roughness = light ? 0.55 : 0.64
  }
  enter(car: THREE.Object3D, env: THREE.Texture | null) {
    if (this.active) return
    this.active = true; this.carParent = car.parent; this.carPos.copy(car.position); this.carQ.copy(car.quaternion)
    this.carRef = car; this.liftY = 0; this.scene.add(car); car.position.set(0, 0, 0); car.quaternion.identity(); car.updateMatrixWorld(true)
    this.scene.environment = env; this.scene.environmentIntensity = this.light ? 0.35 : 0.46; this.floorM.envMap = env; this.floorM.envMapIntensity = 0.04
    this.refit(car)
  }
  /** après changement de voiture : casque visé par le plan « casque » et sol replacé sous les pneus */
  refit(car: THREE.Object3D) {
    car.updateMatrixWorld(true)
    this.helmet = null; car.traverse(o => { if (!this.helmet && /^Helmet_Base/.test(o.name)) this.helmet = o })
    // sol posé sous les pneus (l'origine du groupe voiture est au centre de gravité)
    let minY = Infinity; const bb = new THREE.Box3()
    car.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.visible && /tyre|tire|wheel|pneu|rim/i.test(m.name)) { m.geometry.computeBoundingBox(); bb.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld); minY = Math.min(minY, bb.min.y) } })
    this.floor.position.y = isFinite(minY) && minY > -0.6 ? minY : -0.29
  }
  exit(car: THREE.Object3D) {
    if (!this.active) return
    this.workshop?.dispose(); this.workshop=null
    this.scene.environment = null; this.floorM.envMap = null
    this.active = false; (this.carParent ?? this.scene).add(car); car.position.copy(this.carPos); car.quaternion.copy(this.carQ); car.updateMatrixWorld(true)
    this.key.shadow.map?.dispose(); (this.key.shadow as unknown as { map: null }).map = null // ombre du studio libérée en course
  }
  setShot(s: ShowShot) { if(s!==this.shot)this.userYaw=0; this.shot = s; this.idleT = 0 }
  drag(dx: number, dy: number) { this.dragging = true; this.userYaw -= dx * 0.008; this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.004, 0.02, 0.6); this.idleT = 0 }
  release() { this.dragging = false }
  private h = new THREE.Vector3()
  private corner=new THREE.Vector3()
  private stage:HTMLElement|null=null
  update(dt: number, aspect: number, leftPanel: number) {
    const view=this.workshop, S = view?.shot ?? SHOTS[this.shot]
    const tg = this.h.fromArray(S.tgt)
    if (this.shot === 'helmet' && this.helmet) { this.helmet.getWorldPosition(tg); tg.y += 0.02 }
    else if (this.shot === 'driver' && this.helmet) { this.helmet.getWorldPosition(tg); tg.y -= 0.12 }
    this.idleT += dt
    if (!view && this.spin && !this.dragging && this.idleT > 5 && (this.shot === 'hero')) this.userYaw += dt * .062
    if (!view && this.shot !== 'hero' && !this.dragging) this.userYaw *= Math.exp(-dt * 1.5)
    // ressort critique amorti (sensation « UIKit spring ») vers le cadrage voulu
    const k = 60, c = 2 * Math.sqrt(k) * 0.92, step = (x: number, v: number, to: number) => { const a = k * (to - x) - c * v; v += a * dt; return [x + v * dt, v] }
    ;[this.yaw, this.vYaw] = step(this.yaw, this.vYaw, S.yaw + this.userYaw); [this.pitch, this.vPitch] = this.dragging ? [this.pitch, 0] : step(this.pitch, this.vPitch, S.pitch)
    ;[this.dist, this.vDist] = step(this.dist, this.vDist, S.dist); [this.fov, this.vFov] = step(this.fov, this.vFov, S.fov)
    for (const ax of ['x', 'y', 'z'] as const) { const [p, v] = step(this.tgt[ax], this.vTgt[ax], tg[ax]); this.tgt[ax] = p; this.vTgt[ax] = v }
    ;[this.liftY, this.liftV] = step(this.liftY, this.liftV, this.lift * 0.06); if (this.carRef) this.carRef.position.y = this.liftY
    const cp = Math.cos(this.pitch)
    this.cam.position.set(this.tgt.x + Math.sin(this.yaw) * cp * this.dist, this.tgt.y + Math.sin(this.pitch) * this.dist, this.tgt.z - Math.cos(this.yaw) * cp * this.dist)
    this.cam.lookAt(this.tgt)
    // Project the footprint and top of the airbox into the actual available
    // viewport. This also accounts for the asymmetry of the nose at 3/4.
    const W=innerWidth,H=innerHeight
    this.stage??=document.querySelector<HTMLElement>('#menu .ap-hero')
    const rect=(view?.stage ?? this.stage)?.getBoundingClientRect()
    const menu=rect && rect.width>0
    const left=menu?rect.left:W*leftPanel
    const width=menu?rect.width:W-left
    const top=menu?rect.top:0
    const height=menu?rect.height:H
    this.cam.clearViewOffset();this.cam.fov=this.fov;this.cam.aspect=aspect
    this.cam.zoom=1;this.cam.updateProjectionMatrix();this.cam.updateMatrixWorld()
    let ox=0,oy=0
    if(this.dist>5 && this.shot!=='driver' && this.shot!=='helmet') {
      let x0=1e6,x1=-1e6,y0=1e6,y1=-1e6
      for(let i=0;i<12;i++){
        const upper=i>=8
        const x=(i&1?1:-1)*(upper?.24:1.04)
        const z=upper?(i&2?.85:-.3):(i&2?2.77:-3.04)
        const y=this.floor.position.y+(upper?1.14:i&4?z>0?.96:.63:0)
        const p=this.corner.set(x,y,z).project(this.cam)
        x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);y0=Math.min(y0,p.y);y1=Math.max(y1,p.y)
      }
      const zoom=Math.min(width*1.94/(W*(x1-x0)),height*1.56/(H*(y1-y0)),2.8)
      this.cam.zoom=zoom;ox=(x0+x1)*zoom*W*.25;oy=(y0+y1)*zoom*H*.25
    } else this.cam.zoom=Math.min(1,width/W*1.35)
    if(view) {
      if(this.dist<=5)this.cam.zoom=Math.min(height/H,width/W*1.6)
      this.cam.zoom*=view.zoom;ox*=view.zoom;oy*=view.zoom
    }
    this.cam.setViewOffset(W,H,W*.5-(left+width*.5)+ox,H*.5-(top+height*.52)-oy,W,H)
    this.cam.updateProjectionMatrix()
  }
}
