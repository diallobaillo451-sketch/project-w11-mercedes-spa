/** Embruns de pluie (« rooster tail ») et feu de pluie rouge des voitures, joueur et IA.
 *  - brume : points à fusion normale, plus dense avec l'eau sous la voiture et la vitesse, qui grossit puis retombe ;
 *  - lueur rouge : les mêmes gouttes, en additif, teintées près du feu de pluie du diffuseur (éclairées par l'arrière) ;
 *  - feux : un point lumineux additif par voiture (visible surtout de l'arrière, caché par la carrosserie grâce au test de profondeur),
 *    plus une flaque rouge qui se reflète sur la piste mouillée derrière la voiture.
 *  Pool fixe, aucune allocation par image ; l'émission baisse avec la distance à la caméra (rien au-delà de 140 m, les feux restent visibles). */
import * as THREE from 'three'
import { TyreJets } from './tyreJets.ts'

export interface SprayWeather { rainRate: number; wetness: number; wind: ArrayLike<number> }

/** identifiants d'émetteurs : 0 … 19 = IA (Racer.i), 31 = voiture du joueur */
export const SPRAY_PLAYER = 31
const MAXC = 32
/** arrière du diffuseur derrière l'origine de la voiture (m) : les GLB des voitures s'arrêtent à z ≈ +2,5 */
const REAR = 2.615   // LED de pluie du modèle (« EXT_Decals_Lights ») : z = +2,615 m, h = 0,442 m au-dessus du sol (mesuré)
const LED_H = 0.442
const AXLE = 1.8
const DRAG = 1.5, GRAV = 0.55, GROW = 2.6
const GLOW_REACH = 1.5 // 1/m : la brume n'est rouge que tout près du feu (≈ 1 m)
const NEAR = 45, FAR = 140
const RATE = 260

// R8, 21 KiB including mips. One filtered lookup instead of per-pixel
// trigonometric hashes in every overlapping plume.
function mistNoise(){
  const n=128,pixels=new Uint8Array(n*n)
  let seed=76
  const grid=Float32Array.from({length:n*n},()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const smooth=(x:number)=>x*x*(3-2*x)
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let sum=0,amp=.48
    for(let m=8;m<=128;m*=2){
      const u=x*m/n,v=y*m/n,i=u|0,j=v|0,a=smooth(u-i),b=smooth(v-j)
      const l=j*m,h=((j+1)%m)*m,k=(i+1)%m
      sum+=amp*((1-b)*((1-a)*grid[l+i]+a*grid[l+k])+b*((1-a)*grid[h+i]+a*grid[h+k]))
      amp*=.54
    }
    pixels[y*n+x]=Math.min(255,255*sum)
  }
  const tex=new THREE.DataTexture(pixels,n,n,THREE.RedFormat)
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping
  tex.minFilter=THREE.LinearMipmapLinearFilter;tex.magFilter=THREE.LinearFilter
  tex.generateMipmaps=true;tex.needsUpdate=true
  return tex
}

const mistVS = (glow: boolean) => /* glsl */`
attribute float aLife; attribute float aSize; attribute float aAlpha; attribute float aLit;
varying float vLife; varying float vAlpha; varying float vLit; varying float vFade; varying float vSeed;
uniform float uScale;
void main() {
  vLife = aLife; vAlpha = aAlpha; vLit = aLit; vSeed = fract(float(gl_VertexID) * .618034);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(0.1, -mv.z);
  vFade = smoothstep(0.8, 4.5, dist); // pas de voile blanc collé à la caméra
  bool live = aLife > 0.0${glow ? ' && aLit > 0.02' : ''};
  gl_PointSize = live ? clamp(aSize * ${glow ? '0.85' : '1.0'} * uScale / dist, 0.0, min(410.,uScale*.63)) : 0.0;
  gl_Position = live ? projectionMatrix * mv : vec4(2.,2.,2.,1.);
}`
const mistFS = /* glsl */`
varying float vLife; varying float vAlpha; varying float vLit; varying float vFade; varying float vSeed;
uniform vec3 uTint;
uniform sampler2D mist76;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard;
  // bouffée d'embrun : bord doux déchiqueté par un bruit propre à chaque goutte (pas de disque parfait), cœur un peu plus clair en haut (ciel)
  vec2 q = p*.31+vec2(vSeed,fract(vSeed*7.))+.16*vLife;
  float n = texture2D(mist76,q).r;
  float soft = clamp((1.-r)*(.04+1.56*n)-.045,0.,1.);
  vec3 c = uTint * (0.92 + 0.14 * (0.5 - p.y * 0.5));
  gl_FragColor = vec4(c, soft * clamp(vLife*1.65,0.,1.) * vAlpha * vFade);
  #include <colorspace_fragment>
}`
const glowFS = /* glsl */`
varying float vLife; varying float vAlpha; varying float vLit; varying float vFade; varying float vSeed;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard;
  float soft = (1.0 - r) * (1.0 - r);
  float a = soft * clamp(vLife * 1.6, 0.0, 1.0) * vLit * vFade * 0.11;   // lueur seulement dans l'embrun tout près du feu (pas de nuage rose)
  gl_FragColor = vec4(vec3(1.0, 0.07, 0.04) * 1.6, a);
}`
const ledVS = /* glsl */`
attribute float aI; varying float vI; uniform float uScale, uSize;
void main() {
  vI = aI; vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(0.5, -mv.z);
  gl_PointSize = aI > 0.01 ? clamp(uSize * uScale / dist, 4.0, 150.0) : 0.0;
  gl_Position = projectionMatrix * mv;
}`
const ledFS = /* glsl */`
varying float vI;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0; float r2 = dot(p, p); if (r2 > 1.0) discard;
  float a = (exp(-r2 * 16.0) + exp(-r2 * 3.2) * 0.22) * vI;
  gl_FragColor = vec4(vec3(1.0, 0.09, 0.05) * 2.6, clamp(a, 0.0, 1.0));
}`
const poolVS = /* glsl */`
attribute float aI; varying float vI; varying vec2 vUv;
void main() { vI = aI; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`
const poolFS = /* glsl */`
varying float vI; varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float t = 1.0 - vUv.y; // 0 côté voiture … 1 au bout de la flaque
  float along = smoothstep(0.0, 0.14, t) * pow(1.0 - t, 1.6);
  float streak = exp(-p.x * p.x * 9.0) + 0.3 * max(0.0, 1.0 - p.x * p.x); // trait étroit sous le feu + halo large
  gl_FragColor = vec4(vec3(1.0, 0.06, 0.03) * 0.85, clamp(along * streak, 0.0, 1.0) * vI);
}`

export class CarSpray {
  group = new THREE.Group()
  readonly n: number
  private pos: Float32Array; private vel: Float32Array; private life: Float32Array; private dec: Float32Array
  private size: Float32Array; private alpha: Float32Array; private lit: Float32Array; private own: Int8Array
  private geo = new THREE.BufferGeometry(); private next = 0
  private mist: THREE.Points; private glow: THREE.Points; private leds: THREE.Points; private pools: THREE.InstancedMesh
  private lightPos = new Float32Array(MAXC * 3); private lightI = new Float32Array(MAXC); private litK = new Float32Array(MAXC)
  private poolI = new Float32Array(MAXC)
  private em = new Float32Array(MAXC * 8); private ne = 0
  private acc = new Float32Array(MAXC)
  private scales: { value: number }[] = []
  private texture=mistNoise()
  private jets:TyreJets
  private storm=0
  private weight=new Float32Array(MAXC)
  private sequence=new Uint8Array(MAXC)
  fxLevel=0
  wake=0
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p3 = new THREE.Vector3(); private s3 = new THREE.Vector3(); private up = new THREE.Vector3(0, 1, 0)
  /** nombre de voitures dont le feu de pluie est allumé à la dernière image (diagnostic / tests) */
  lightsOn = 0

  constructor(budget: number) {
    const n = this.n = Math.max(600, Math.min(6000, Math.round(budget)))
    this.jets=new TyreJets(n)
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.dec = new Float32Array(n)
    this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.lit = new Float32Array(n); this.own = new Int8Array(n).fill(-1)
    const dyn = (a: Float32Array, k: number) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage)
    this.geo.setAttribute('position', dyn(this.pos, 3)); this.geo.setAttribute('aLife', dyn(this.life, 1)); this.geo.setAttribute('aSize', dyn(this.size, 1))
    this.geo.setAttribute('aAlpha', dyn(this.alpha, 1)); this.geo.setAttribute('aLit', dyn(this.lit, 1))
    const sc = { value: 300 }; this.scales.push(sc)
    const mistMat = new THREE.ShaderMaterial({ vertexShader: mistVS(false), fragmentShader: mistFS, transparent: true, depthWrite: false,
      uniforms: { uScale: sc, mist76:{value:this.texture}, uTint: { value: new THREE.Color(0.74, 0.77, 0.8) } } })
    const glowMat = new THREE.ShaderMaterial({ vertexShader: mistVS(true), fragmentShader: glowFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uScale: sc } })
    this.mist = new THREE.Points(this.geo, mistMat); this.glow = new THREE.Points(this.geo, glowMat)
    for (const [o, name, order] of [[this.mist, 'rain_spray', 5], [this.glow, 'rain_spray_glow', 6]] as const) { o.frustumCulled = false; o.renderOrder = order; o.name = name }
    // feux de pluie : un point par voiture
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', dyn(this.lightPos, 3)); lg.setAttribute('aI', dyn(this.lightI, 1))
    const ledScale = { value: 300 }; this.scales.push(ledScale)
    this.leds = new THREE.Points(lg, new THREE.ShaderMaterial({ vertexShader: ledVS, fragmentShader: ledFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uScale: ledScale, uSize: { value: 0.42 } } }))
    this.leds.frustumCulled = false; this.leds.renderOrder = 7; this.leds.name = 'rain_lights'
    // reflet rouge sur la piste mouillée
    const pg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    pg.setAttribute('aI', new THREE.InstancedBufferAttribute(this.poolI, 1).setUsage(THREE.DynamicDrawUsage))
    this.pools = new THREE.InstancedMesh(pg, new THREE.ShaderMaterial({ vertexShader: poolVS, fragmentShader: poolFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAXC)
    this.pools.frustumCulled = false; this.pools.renderOrder = 4; this.pools.name = 'rain_light_pools'
    this.group.name = 'car_spray'; this.group.add(this.jets.mesh, this.pools, this.mist, this.glow, this.leds)
  }

  /** même convention que Effects.setScale : hauteur du canevas en pixels réels */
  setScale(h: number) { for (const s of this.scales) s.value = h * 0.9 }

  begin() { this.ne = 0 }
  /** une voiture en mouvement : origine au sol (milieu d'empattement), avant unitaire horizontal, vitesse (m/s), eau sous la voiture (TrackEnv.water) */
  push(id: number, x: number, y: number, z: number, fx: number, fz: number, speed: number, water: number) {
    if (this.ne >= MAXC || id < 0 || id >= MAXC || !(Number.isFinite(x + y + z + fx + fz + speed + water))) return
    const o = this.ne++ * 8, e = this.em
    e[o] = id; e[o + 1] = x; e[o + 2] = y; e[o + 3] = z; e[o + 4] = fx; e[o + 5] = fz; e[o + 6] = speed; e[o + 7] = water
  }
  /** nouvelle session / retour au menu : plus aucune goutte ni feu */
  clear() {
    this.life.fill(0); this.lit.fill(0); this.own.fill(-1); this.next = 0; this.acc.fill(0); this.lightI.fill(0); this.poolI.fill(0); this.litK.fill(0); this.ne = 0
    this.jets.clear()
    this.wake=0
    this.sequence.fill(0)
    this.flag()
  }
  /** nombre de gouttes en vie (diagnostic / tests) */
  alive() { let k = 0; for (let i = 0; i < this.n; i++) if (this.life[i] > 0) k++; return k }
  /** teinte appliquée à la brume (diagnostic / tests) */
  mistColor() { return (this.mist.material as THREE.ShaderMaterial).uniforms.uTint.value as THREE.Color }

  private emit(id: number, x: number, y: number, z: number, fx: number, fz: number, rx: number, rz: number, sp: number, amount: number, dt: number) {
    const i = this.next; this.next = (this.next + 1) % this.n
    const R = Math.random
    let back: number, lat: number, h: number, up: number, spread: number, dec: number, sz: number, al: number, carry = 0.5 + R() * 0.22, side = 0
    // Stratify each car separately. Even a small particle pool must sample
    // both shoulders and the column illuminated directly by the rain light.
    const sector=(this.sequence[id]++ + id)&3
    const t=sector===0 ? .65 : sector===1 ? .85 : .55*R()
    const am=Math.min(1,amount),storm=this.storm,speed=THREE.MathUtils.smoothstep(sp,12,65)
    if (id === SPRAY_PLAYER && t < 0.14) {          // roues avant du joueur : gerbe latérale vue du cockpit / de la T-cam
      back = -AXLE + 0.1 - R() * 0.3; lat = (R() < 0.5 ? -1 : 1) * (0.85 + R() * 0.1); h = 0.15 + R() * 0.25; up = 1.0 + R() * 1.8; spread = 1.2
      dec = 1.1 + R() * 0.4; sz = 0.35 + R() * 0.35; al = 0.10 + 0.12 * am; carry = 0.35 + R() * 0.2; side = 2 + R() * 2.5
    } else if (t < 0.55) {                           // « rooster tail » des roues arrière : jet dense qui monte à 3–5 m
      back = AXLE + 0.1 + R() * 0.35; lat = (R() < 0.5 ? -1 : 1) * (0.78 + R() * 0.1); h = 0.1 + R() * 0.35; up = 2.2 + R() * 3.4; spread = 2.4
      dec = 0.75 + R() * 0.2; sz = 0.55 + R() * 0.45; al = 0.14 + 0.16 * am
    } else if (t < 0.78) {                           // panache du diffuseur, au centre
      back = 2.24 + R() * .28; lat = (R() - .5) * .70; h = .21 + R() * .30; up = .8 + R() * 2.2; spread = 1.8
      dec = 0.6 + R() * 0.15; sz = 0.9 + R() * 0.6; al = 0.10 + 0.12 * am
    } else {                                         // rideau qui reste en suspension et bouche la vue des suivants
      back = 2.4 + R() * 1.5; lat = (R() - 0.5) * 2.6; h = 0.6 + R() * 1.2; up = 0.2 + R() * 0.9; spread = 1.4
      dec = 0.32 + R() * 0.12; sz = 1.6 + R() * 1.0; al = 0.05 + 0.07 * am; carry = 0.45 + R() * 0.15
    }
    // Three regimes: lateral tyre mist, lifted floor spray and low-speed
    // drifting fog. The narrow, ballistic sheets are handled by TyreJets.
    const lift=speed*(.69+.45*storm)
    if(back>0){
      up*=.55+.70*lift
      spread*=.83+.45*lift
      side+=(t<.55?1.9:.5)*lift
      if(t>=.78){carry=.26+.2*R();sz*=1+.21*storm}
      al*= (.55+.45*am)*(.79+.92*storm)
    }else{
      sz*=.78
      al*=.65+.55*storm
    }
    // Integration below advances the full time step. Subtract the time
    // before birth, so a newly shed drop cannot move ahead of its wheel.
    const u = (carry+(1-carry)*R()) * dt * sp
    const k = carry, i3 = i * 3, sl = lat < 0 ? -1 : 1
    this.pos[i3] = x - fx * (back + u) + rx * lat; this.pos[i3 + 1] = y + h; this.pos[i3 + 2] = z - fz * (back + u) + rz * lat
    this.vel[i3] = fx * sp * k + (R() - 0.5) * spread + rx * (lat * 0.8 + sl * side); this.vel[i3 + 1] = up; this.vel[i3 + 2] = fz * sp * k + (R() - 0.5) * spread + rz * (lat * 0.8 + sl * side)
    this.life[i] = 0.85 + R() * 0.15; this.dec[i] = dec
    this.size[i] = sz; this.alpha[i] = al
    this.lit[i] = 0; this.own[i] = id
  }

  update(dt: number, cam: THREE.Vector3, w: SprayWeather, brightness = 1) {
    dt = Math.max(0, Math.min(dt, 0.05))
    const rain = w.rainRate, wetK = Math.min(1, Math.max(w.wetness / 0.35, rain > 0 ? 0.55 + rain / 20 : 0))
    const lightsOn = rain > 0.2 || w.wetness > 0.2 // FIA : feu de pluie allumé quand la séance est déclarée mouillée
    const storm=this.storm=THREE.MathUtils.smoothstep(rain,8,25)
    this.jets.update(this.em,this.ne,cam,dt,w.wind,storm,brightness,this.fxLevel)
    const light=brightness*(.91-.17*storm)
    this.mistColor().setRGB(.71*light,.755*light,.80*light)
    this.lightI.fill(0); this.poolI.fill(0); this.litK.fill(0); this.lightsOn = 0
    const e = this.em, wetPool = wetK * wetK
    // A dense grid otherwise overwrites the entire history in 0.15 s on
    // mobile. Bound emissions over the grid, with priority to close cars.
    let demand=0,wake=0
    for(let k=0;k<this.ne;k++){
      const o=k*8,dist=Math.hypot(e[o+1]-cam.x,e[o+3]-cam.z)
      const water=e[o+7],v=e[o+6]
      const near=1-THREE.MathUtils.smoothstep(dist,14,66)
      const lod=1-THREE.MathUtils.smoothstep(dist,NEAR,FAR)
      const film=Math.min(1.35,Math.sqrt(Math.max(0,water)*.85))
      this.weight[k]=water>.04 && v>12 ? film*Math.min(1,v/58)*lod*(.15+.85*near)*(.85+.25*storm) : 0
      demand+=this.weight[k]
      if(e[o]!==SPRAY_PLAYER && this.weight[k]>.02 && dist<48){
        const dx=e[o+1]-cam.x,dz=e[o+3]-cam.z
        const behind=dx*e[o+4]+dz*e[o+5],offset=Math.abs(dx*e[o+5]-dz*e[o+4])
        const plume=1-THREE.MathUtils.smoothstep(offset,1,1.9+.08*Math.max(0,behind))
        if(behind>2)wake=Math.max(wake,plume*this.weight[k]*(1-THREE.MathUtils.smoothstep(behind,10,48)))
      }
    }
    this.wake+=(Math.min(1,wake)-this.wake)*(1-Math.exp(-dt*(wake>this.wake?8:2)))
    const rate=Math.min(RATE,this.n/(.84*Math.max(demand,.001)))
    for (let kk = 0; kk < this.ne; kk++) {
      const o = kk * 8, id = e[o] | 0, x = e[o + 1], y = e[o + 2], z = e[o + 3], fx = e[o + 4], fz = e[o + 5], sp = e[o + 6], wa = e[o + 7]
      const rx = -fz, rz = fx
      const dist = Math.hypot(x - cam.x, z - cam.z)
      // feu de pluie : sur l'axe, à l'arrière du diffuseur ; se voit surtout depuis l'arrière
      const lx = x - fx * REAR, ly = y + LED_H, lz = z - fz * REAR
      this.lightPos[id * 3] = lx; this.lightPos[id * 3 + 1] = ly; this.lightPos[id * 3 + 2] = lz
      const cx = cam.x - lx, cy = cam.y - ly, cz = cam.z - lz, cl = Math.hypot(cx, cy, cz) || 1
      const dir = Math.min(1, Math.max(0, ((-fx * cx - fz * cz) / cl + 0.1) / 0.65))
      if (lightsOn) {
        this.lightsOn++
        // At chase distance the actual LED and the model's halo are resolved.
        // Fade in the billboard only once they occupy a few pixels.
        const proxy = THREE.MathUtils.smoothstep(dist, 8.5, 12)
        this.lightI[id] = dir * proxy * (dist < 250 ? 1 : dist < 400 ? 1 - (dist - 250) / 150 : 0)
        this.poolI[id] = wetPool * (0.32 + 0.68 * proxy) * (0.25 + 0.75 * dir) * 0.32 * (dist < 120 ? 1 : dist < 200 ? 1 - (dist - 120) / 80 : 0)
        this.litK[id] = dist < 160 ? 0.35 + 0.65 * dir : 0
        // reflet sur la chaussée : de l'arrière du diffuseur à ~7 m derrière
        const d = REAR + 3.5
        this.p3.set(x - fx * d, y + 0.03, z - fz * d); this.q.setFromAxisAngle(this.up, Math.atan2(-fx, -fz)); this.s3.set(3, 1, 7)
        this.pools.setMatrixAt(id, this.m4.compose(this.p3, this.q, this.s3))
      }
      // émission
      const amount=Math.min(1,wa)*Math.min(1,sp/43)
      if(this.weight[kk]>0){
        this.acc[id] += rate*this.weight[kk]*dt
        const cnt = Math.min(40, Math.floor(this.acc[id])); this.acc[id] -= cnt
        for (let j = 0; j < cnt; j++) this.emit(id, x, y, z, fx, fz, rx, rz, sp, amount, dt)
      } else this.acc[id] = 0
    }
    // intégration des gouttes
    const n = this.n, pos = this.pos, vel = this.vel, life = this.life, dec = this.dec, size = this.size, lit = this.lit, own = this.own
    const k = Math.exp(-DRAG * dt), g = GRAV * dt, grow = GROW * dt, wdx = (w.wind[0] || 0) * 0.6 * dt, wdz = (w.wind[2] || 0) * 0.6 * dt
    for (let i = 0; i < n; i++) {
      if (life[i] <= 0) continue
      life[i] -= dt * dec[i]
      if (life[i] <= 0) { life[i] = 0; lit[i] = 0; continue }
      const i3 = i * 3
      vel[i3 + 1] -= g
      vel[i3] *= k; vel[i3 + 1] *= k; vel[i3 + 2] *= k
      pos[i3] += vel[i3] * dt + wdx; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt + wdz
      size[i] += grow * (.48+.30*size[i])
      const o = own[i], lk = o >= 0 ? this.litK[o] : 0
      if (lk > 0) {
        const dx = pos[i3] - this.lightPos[o * 3], dy = pos[i3 + 1] - this.lightPos[o * 3 + 1], dz = pos[i3 + 2] - this.lightPos[o * 3 + 2]
        lit[i] = lk * Math.exp(-Math.sqrt(dx * dx + dy * dy + dz * dz) * GLOW_REACH)
      } else lit[i] = 0
    }
    if (lightsOn) this.pools.instanceMatrix.needsUpdate = true
    this.flag()
  }
  private flag() {
    for (const k of ['position', 'aLife', 'aSize', 'aAlpha', 'aLit']) (this.geo.attributes[k] as THREE.BufferAttribute).needsUpdate = true
    ;(this.leds.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true; (this.leds.geometry.attributes.aI as THREE.BufferAttribute).needsUpdate = true
    ;(this.pools.geometry.attributes.aI as THREE.BufferAttribute).needsUpdate = true
  }
  /** libère les buffers non-Mesh (Points) et l’instance d’eau à la destruction du Renderer */
  dispose() {
    this.group.removeFromParent()
    this.texture.dispose();this.jets.dispose()
    this.geo.dispose()
    this.leds.geometry.dispose(); (this.leds.material as THREE.Material).dispose()
    this.pools.dispose(); this.pools.geometry.dispose(); (this.pools.material as THREE.Material).dispose()
    ;(this.mist.material as THREE.Material).dispose(); (this.glow.material as THREE.Material).dispose()
  }
}
