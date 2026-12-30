import seatMasks from './seatMasks.json' with { type: 'json' }
/** Public des tribunes (tous circuits) : places détectées sur la géométrie réelle des gradins (crowdfix/gen.py : marche plus
 *  basse côté piste, plus haute derrière, rien au-dessus — places flottantes / enterrées retirées, tribunes vides remplies),
 *  personnes instanciées par blocs de 40 m. Corps détaillé ou simplifié selon la taille à l'écran,
 *  puis 2 quads par personne au loin. Variété de maillots (dont couleurs d'équipes),
 *  casquettes sur une partie du public, teintes de peau, tailles. Animation dans le shader (aucun coût CPU par personne) :
 *  balancement, et bras levés / public debout pendant les temps forts (départ, dépassement, drapeau à damier, safety car).
 *  Drapeaux agités (≈ 3 % du public, une seule InstancedMesh, tissu ondulant au vertex shader). La nuit, les gradins sont
 *  éclairés par les projecteurs (léger relevé ambiant). ?crowd=0 pour comparer. */
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

const SHIRTS = [0xf26b1d, 0xd81e1e, 0xf2f2f2, 0x1a1a1a, 0x1f4fa8, 0x00a19c, 0xffd200, 0x3a3a3a, 0x8a1538, 0x2e7d32, 0xffffff, 0x0b2a5b,
  0xff8000, 0xdc0000, 0x00d2be, 0x0600ef, 0x9b0000, 0x6cd3bf, 0xb6babd, 0xf596c8]
const SKIN = [0xe0b394, 0xc68e6a, 0x8d5a3b, 0xf1c9a5, 0xa86f4c]
const FLAGS = [[0xdc0000, 0xffffff], [0xff8000, 0x1f4fa8], [0x00d2be, 0x111111], [0x0600ef, 0xffd200], [0xffffff, 0x0b2a5b], [0x2e7d32, 0xffffff], [0xffd200, 0x111111], [0xd81e1e, 0xffd200]]
const CLOTH = [0x354151,0x939698,0xe6e1d7,0x384264,0x76504b,0x213044,0xbeb9b1,0x505054]
const HOME: Record<string,number[]> = {
  monza:[0xb41814,0xd42119,0x951617],imola:[0xaf1716,0xc41c14],
  redbull:[0xd46017,0xe57818,0x242e48],spa:[0xe66c1c,0x293449,0x9c2020],
  interlagos:[0xd8ad20,0x215745,0x374364],silverstone:[0x1e3657,0xbf2828,0xd46121],
}

/** aFix : 0 maillot (couleur d'instance), 1 couleur fixe (pantalon), 2 peau, 3 casquette ; aArm : 1 = bras (levé quand le public exulte) */
function part(g: THREE.BufferGeometry, col: number, fixed: number, arm = 0) {
  const ng = g.index ? g.toNonIndexed() : g
  const n = ng.getAttribute('position').count, c = new THREE.Color(col), C = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b }
  ng.setAttribute('color', new THREE.BufferAttribute(C, 3)); ng.setAttribute('aFix', new THREE.BufferAttribute(new Float32Array(n).fill(fixed), 1))
  ng.setAttribute('aArm', new THREE.BufferAttribute(new Float32Array(n).fill(arm), 1)); ng.deleteAttribute('uv')
  return ng
}
// Horizontal cross sections of a seated figure. Share smooth normals between
// rings and omit hidden joints. The old box silhouette used 104 triangles.
type Ring = [y:number,z:number,rx:number,rz:number,x?:number]
function form(sides:number,rings:Ring[],cap=false) {
  const pos:number[]=[],tri:number[]=[]
  rings.forEach(([y,z,rx,rz,x=0],r)=>{
    for(let i=0;i<sides;i++){
      const a=2*Math.PI*i/sides
      pos.push(x+rx*Math.sin(a),y,z+rz*Math.cos(a))
      const k=r*sides+i,j=r*sides+(i+1)%sides
      if(r)tri.push(k-sides,j-sides,k,k,j-sides,j)
    }
  })
  if(cap){
    const start=(rings.length-1)*sides
    for(let i=1;i<sides-1;i++)tri.push(start,start+i,start+i+1)
  }
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3))
  g.setIndex(tri)
  g.computeVertexNormals()
  return g
}
function nearGeo() {
  const arm=(side:number)=>part(form(3,[
    [.48,.27,.059,.067,side*.164],[.65,.015,.066,.09,side*.235],[.925,-.012,.077,.089,side*.184],
  ]),0xffffff,0,1)
  return mergeGeometries([
    part(form(4,[[.04,.37,.175,.094],[.34,.235,.215,.29],[.46,.16,.213,.282]],true),0x293345,1),
    part(form(6,[[.397,.017,.19,.133],[.865,.011,.233,.152],[1.028,.04,.102,.091]],true),0xffffff,0),
    arm(-1),arm(1),
    part(new THREE.IcosahedronGeometry(.115).scale(.86,1.08,1.02).translate(0,1.114,.062),0xffffff,2),
    part(form(4,[[1.163,.09,.124,.159],[1.234,.053,.085,.085]],true),0xffffff,3),
  ])!
}
// A spectator at 40 m is about 13 pixels tall at 844×390. Retain the
// shoulder, seated legs, head, cap and independently animated arms. Unlike
// a flat card the profile stays visible when driving along a stand.
function compactGeo() {
  const arm=(side:number)=>part(new THREE.PlaneGeometry(.112,.48)
    .rotateX(-.56).translate(side*.205,.706,.157),0xffffff,0,1)
  return mergeGeometries([
    part(form(3,[[.05,.35,.175,.1],[.435,.185,.238,.32]],true),0x293345,1),
    part(form(4,[[.384,.037,.202,.162],[.981,.04,.249,.181]],true),0xffffff,0),
    arm(-1),arm(1),
    part(form(4,[[.962,.062,.105,.106],[1.161,.062,.119,.122]]),0xffffff,2),
    part(form(3,[[1.151,.075,.144,.172],[1.239,.057,.066,.085]],true),0xffffff,3),
  ])!
}
function farGeo() {
  return mergeGeometries([
    part(new THREE.PlaneGeometry(0.42, 0.95).translate(0, 0.5, 0.05), 0xffffff, 0),
    part(new THREE.PlaneGeometry(0.2, 0.24).translate(0, 1.15, 0.05), 0xffffff, 2),
  ])!
}
// One immutable set of indexed vertices per crowd. The only per-block
// geometry data are instance attributes and an independent draw range.
function block(source:THREE.BufferGeometry){
  const g=new THREE.BufferGeometry()
  g.setIndex(source.index)
  for(const name in source.attributes)g.setAttribute(name,source.attributes[name])
  return g
}
const U = { uTime: { value: 0 }, uCheer: { value: 0 }, uNight: { value: 0 } }
const VS_HEAD = `#include <common>
attribute float aFix; attribute float aArm; attribute vec3 aSkin; attribute vec3 aCap;
uniform float uTime, uCheer, uNight; varying float vLift;
attribute vec2 aPhase;`
const VS_BEGIN = `#include <begin_vertex>
  float ph = aPhase.x * 6.2832, who = aPhase.y;
  // balancement permanent (léger) ; temps forts : une majorité se lève et lève les bras, en vagues décalées
  float cheer = uCheer * step(0.25, who) * (0.6 + 0.4 * sin(uTime * 7.0 + ph));
  float stand = smoothstep(0.0, 0.6, uCheer) * step(0.35, who);
  transformed.x += sin(uTime * 1.3 + ph) * 0.025 * (transformed.y);
  if (aArm > .5) {
    // Swing through the spectator's front plane around the shoulder rather
    // than scaling arms through zero at half cheer.
    float angle72 = clamp(cheer * (1.1 + .26*who),0.,1.)*2.39;
    float s72=sin(angle72),c72=cos(angle72);
    transformed.yz=vec2(.913,0.)+mat2(c72,-s72,s72,c72)*(transformed.yz-vec2(.913,0.));
    transformed.x*=1.+.25*cheer;
  }
  transformed.z += (.085*who-.036)*smoothstep(.42,1.14,position.y);
  transformed.y += stand * (transformed.y > 0.3 ? 0.28 : 0.1) + cheer * 0.06 * max(0.0, sin(uTime * 9.0 + ph));
  vLift = uNight;`
export class Crowd {
  group = new THREE.Group()
  chunks: { c: THREE.Vector3; im: THREE.InstancedMesh; far: boolean; r: number }[] = []
  flags: THREE.InstancedMesh | null = null
  private near: number
  private far: number
  private cheerT = 0; private cheerK = 0
  constructor(buf: ArrayBuffer, circuit = 'spa', mobile = false, rows: number[][] = [], compact=false) {
    const raw = new Uint32Array(buf, 0, 1)[0], source = new Float32Array(buf, 4, raw * 4)
    const row = (seatMasks as Record<string, (string | number)[]>)[circuit]
    const mask = row && row[0] === raw ? atob(String(row[1])) : ''
    const offsets = mask && row[2] ? atob(String(row[2])) : ''
    const extra = rows.reduce((n,r)=>n+Math.max(0,Math.floor((r[5]-66)/66)),0)
    const A = new Float32Array((raw+extra)*4)
    // Existing seats take precedence. Check neighbouring cells at the same
    // elevation to preserve double-decker stands and leave aisles clear.
    const filled=new Map<number,number>()
    let n=0
    const put=(x:number,y:number,z:number,yaw:number,added:boolean)=>{
      if(extra){
        const gx=Math.floor(x*1.6),gz=Math.floor(z*1.6)
        const key=gx*65536+gz
        if(added)for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
          const j=filled.get(key+dx*65536+dz)
          if(j!==undefined && (A[j]-x)**2+(A[j+2]-z)**2<.54**2 && Math.abs(A[j+1]-y)<.7)return
        }
        filled.set(key,n*4)
      }
      A[n*4]=x; A[n*4+1]=y; A[n*4+2]=z; A[n*4+3]=yaw; n++
    }
    for(let i=0;i<raw;i++){
      if(mask && !(mask.charCodeAt(i>>3)&(1<<(i&7))))continue
      const dy=offsets?(offsets.charCodeAt(i)<<24>>24)/100:0
      put(source[i*4],source[i*4+1]+dy,source[i*4+2],source[i*4+3],false)
    }
    for(const [x,y,z,dx,dz,length] of rows){
      const count=Math.floor((length-66)/66),yaw=Math.atan2(dz,dx)
      for(let j=0;j<count;j++){
        const f=(j-(count-1)*.5)*.66/10000
        put(x/100+dx*f,y/100,z/100+dz*f,yaw,true)
      }
    }
    this.near = compact ? 39 : mobile ? 68 : 110
    this.far = mobile ? 430 : 700
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 })
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U)
      sh.vertexShader = sh.vertexShader.replace('#include <common>', VS_HEAD).replace('#include <begin_vertex>', VS_BEGIN)
        .replace('#include <color_vertex>', `#include <color_vertex>
          #ifdef USE_INSTANCING_COLOR
            vColor.xyz = aFix < 0.5 ? instanceColor.xyz : aFix < 1.5 ? color.xyz : aFix < 2.5 ? aSkin : aCap;
            if(aArm>.5 && position.y<.68)vColor.xyz=aSkin;
            if(aFix<.5 && position.y<.25)vColor.xyz=vec3(.024,.033,.052);
            float occlusion72=.34+.66*smoothstep(.27,1.05,position.y);
            // Cloth is darker inside the folds, just below the arms.
            if(aFix<.5)vColor.xyz*=.84+.16*abs(normal.z);
            if(aFix>1.5 && aFix<2.5)occlusion72*=.68+.26*smoothstep(1.02,1.16,position.y);
            vColor.xyz*=occlusion72;
          #endif`)
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLift;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vLift * 0.22;')
    }
    if(compact)mat.side=THREE.DoubleSide
    mat.customProgramCacheKey = () => 'w11crowd4' + this.near
    // circuits-fix (perf) : bascule proche / lointain PAR SPECTATEUR dans le shader (seuil commun CPU et GPU) →
    // les blocs lointains peuvent être 4× plus grands (≈ 16 fois moins d'appels de rendu) sans trou ni double affichage
    const base = mat.onBeforeCompile
    const sw = (far: boolean) => (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => { base.call(mat, sh, r)
      // Turn distant quads towards the camera around Y. At oblique angles
      // the original flat cards became subpixel slivers and flickered.
      const projection=far ? `
          vec3 seat81=(modelMatrix*instanceMatrix[3]).xyz;
          vec2 toEye81=cameraPosition.xz-seat81.xz;
          vec2 right81=vec2(toEye81.y,-toEye81.x)*inversesqrt(max(.01,dot(toEye81,toEye81)));
          vec3 stand81=seat81;
          stand81.xz+=right81*transformed.x*length(instanceMatrix[0].xyz);
          stand81.y+=transformed.y*length(instanceMatrix[1].xyz);
          vec4 mvPosition=viewMatrix*vec4(stand81,1.);
          gl_Position=projectionMatrix*mvPosition;
          ` : '#include <project_vertex>'
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `${projection}
        { vec3 wc = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; vec3 delta = wc - cameraPosition; float dc = dot(delta, delta);
          if (${far ? 'dc < ' + this.near ** 2 + '.0 || dc >= '+this.far**2+'.0' : 'dc >= ' + this.near ** 2 + '.0'}) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }`) }
    mat.onBeforeCompile = sw(false)
    const matFar = mat.clone(); matFar.side = THREE.DoubleSide; matFar.onBeforeCompile = sw(true); matFar.customProgramCacheKey = () => 'w11crowd4F' + this.near
    const simple=compactGeo(), fine=compact ? null : nearGeo()
    this.fineCount=fine?.attributes.position.count??0
    this.midCount=simple.attributes.position.count
    // Merge only identical attributes, preserving seams at sleeves and caps.
    const gN=mergeVertices(fine ? mergeGeometries([fine,simple])! : simple,1e-6)
    const gF=mergeVertices(farGeo(),1e-6)
    const home=HOME[circuit]
    const cellsOf = (sz: number) => { const cells = new Map<string, number[]>()
      for (let i = 0; i < n; i++) {
        const k = Math.floor(A[i * 4] / sz) + ',' + Math.floor(A[i * 4 + 2] / sz); let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(i) }
      return cells }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color()
    const hash = (i: number, k: number) => { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ k * 0x27d4eb2f; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return ((h ^ (h >>> 12)) >>> 0) / 4294967296 }
    const flagIds: number[] = []
    const sz=40
    for (const ids of cellsOf(sz).values()) {
      const g = block(gN), skin = new Uint8Array(ids.length * 3), cap = new Uint8Array(ids.length * 3)
      g.setDrawRange(0,this.fineCount||this.midCount)
      const im = new THREE.InstancedMesh(g, mat, ids.length)
      const c = new THREE.Vector3()
      const phase = new Uint8Array(ids.length * 2)
      g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 2, true))
      ids.forEach((id, k) => {
        phase[2*k] = hash(id, 12) * 256
        phase[2*k+1] = hash(id, 13) * 256
        p.set(A[id * 4], A[id * 4 + 1], A[id * 4 + 2]); c.add(p)
        q.setFromAxisAngle(Y, Math.PI - A[id * 4 + 3] + (hash(id, 1) - 0.5) * 0.5)
        const sc = 0.9 + hash(id, 2) * 0.2; s.set(sc*(.81+hash(id,16)*.32), sc * (0.935 + hash(id, 3) * .13), sc)
        m.compose(p, q, s); im.setMatrixAt(k, m)
        const section=hash(Math.floor(p.x/12)*65537+Math.floor(p.z/12),18)
        const fan=hash(id,19)
        const palette=home && fan<.10+.26*section ? home : fan>.61 ? CLOTH : SHIRTS
        col.setHex(palette[Math.floor(hash(id, 4)*palette.length)]).multiplyScalar(.38+hash(id, 5)*.34)
        const cloth=.213*col.r+.715*col.g+.072*col.b
        col.multiplyScalar(.81).addScalar(.19*cloth)
        im.setColorAt(k, col)
        col.setHex(SKIN[Math.floor(hash(id, 6) * SKIN.length)]); skin[k * 3] = col.r * 255 + .49; skin[k * 3 + 1] = col.g * 255 + .49; skin[k * 3 + 2] = col.b * 255 + .49
        // casquette : 45 % du public (couleur d'équipe), sinon cheveux sombres
        if (hash(id, 7) < 0.45) col.setHex(SHIRTS[Math.floor(hash(id, 8) * SHIRTS.length)]).multiplyScalar(0.7); else col.setRGB(0.05 + hash(id, 9) * 0.12, 0.04 + hash(id, 9) * 0.08, 0.03)
        cap[k * 3] = col.r * 255 + .49; cap[k * 3 + 1] = col.g * 255 + .49; cap[k * 3 + 2] = col.b * 255 + .49
        if (hash(id, 10) < 0.03) flagIds.push(id)
      })
      c.divideScalar(ids.length)
      im.geometry.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3,true)); im.geometry.setAttribute('aCap', new THREE.InstancedBufferAttribute(cap, 3,true)); im.computeBoundingSphere()
      im.receiveShadow = true; im.castShadow = false; im.visible = false; this.group.add(im)
      const bs = im.boundingSphere; if (bs) c.copy(bs.center).applyMatrix4(im.matrixWorld)
      this.chunks.push({ c, im, far:false, r: bs?.radius ?? sz })
      const coarse = block(gF)
      for(const name of ['aSkin','aCap','aPhase'])coarse.setAttribute(name,g.getAttribute(name))
      const far=new THREE.InstancedMesh(coarse,matFar,0)
      far.count=im.count;far.instanceMatrix=im.instanceMatrix;far.instanceColor=im.instanceColor
      far.boundingSphere=bs?.clone()??null;far.visible=false;far.receiveShadow=true
      this.group.add(far)
      this.chunks.push({ c, im:far, far:true, r:bs?.radius??sz })
    }
    if (flagIds.length) this.flags = this.buildFlags(A, flagIds, hash, compact)
    this.group.name = 'crowd'
    this.group.userData.seatOcclusion=true
  }
  /** drapeaux tenus à bout de bras : hampe + tissu bicolore qui ondule (vertex shader), visibles jusqu'à 500 m */
  private buildFlags(A: Float32Array, ids: number[], hash: (i: number, k: number) => number, compact:boolean) {
    const cloth = new THREE.PlaneGeometry(0.9, 0.6, compact ? 3 : 5, 1).translate(0.47, 1.95, 0)
    // Subpixel pole seen from both sides. Crossed strips avoid a box per seat.
    const strip=new THREE.PlaneGeometry(.025,1.3)
    const pole = (compact ? strip : mergeGeometries([strip,strip.clone().rotateY(Math.PI/2)])!).translate(0, 1.6, 0)
    const cw = cloth.getAttribute('position').count, pw = pole.getAttribute('position').count
    cloth.setAttribute('aPole', new THREE.BufferAttribute(new Float32Array(cw).fill(0), 1)); pole.setAttribute('aPole', new THREE.BufferAttribute(new Float32Array(pw).fill(1), 1))
    cloth.deleteAttribute('normal'); pole.deleteAttribute('normal'); pole.deleteAttribute('uv')
    const cuv = cloth.getAttribute('uv'); cloth.deleteAttribute('uv'); cloth.setAttribute('uv', cuv)
    pole.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pw * 2), 2))
    const g = mergeGeometries([cloth,pole])!
    const c1 = new Float32Array(ids.length * 3), c2 = new Float32Array(ids.length * 3), col = new THREE.Color()
    const mat = new THREE.ShaderMaterial({ uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: U.uTime, uNight: U.uNight }, side: THREE.DoubleSide, fog: true,
      vertexShader: `#include <common>
        #include <fog_pars_vertex>
        attribute float aPole; attribute vec3 aC1; attribute vec3 aC2; uniform float uTime; varying vec2 vUv; varying vec3 vC1; varying vec3 vC2; varying float vPole;
        void main(){ vUv = uv; vC1 = aC1; vC2 = aC2; vPole = aPole; vec3 p = position;
          float ph = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
          if (aPole < 0.5) { float u = uv.x; float fold=sin(uTime*6.+ph-u*5.);
            p.z += fold*.12*u; p.y += sin(uTime * 4.0 + ph - u * 3.0) * 0.04 * u;
            vC1*=.85+.17*fold; vC2*=.85+.17*fold; }
          float sw = sin(uTime * 1.8 + ph) * 0.35; vec3 q = p; q.x = p.x * cos(sw) - (p.y - 1.0) * sin(sw) * 0.25; p = q;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <fog_pars_fragment>
        uniform float uNight; varying vec2 vUv; varying vec3 vC1; varying vec3 vC2; varying float vPole;
        void main(){ vec3 c = vPole > 0.5 ? vec3(0.15) : (vUv.y > 0.5 ? vC1 : vC2); c *= 0.75 * (1.0 - uNight * 0.55); gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }` })
    const im = new THREE.InstancedMesh(g, mat, ids.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0)
    ids.forEach((id, k) => {
      p.set(A[id * 4], A[id * 4 + 1], A[id * 4 + 2]); q.setFromAxisAngle(Y, Math.PI - A[id * 4 + 3] + Math.PI / 2 * (hash(id, 11) - 0.5)); m.compose(p, q, s); im.setMatrixAt(k, m)
      const F = FLAGS[Math.floor(hash(id, 12) * FLAGS.length)]
      col.setHex(F[0]).toArray(c1,k*3);col.setHex(F[1]).toArray(c2,k*3) })
    g.setAttribute('aC1', new THREE.InstancedBufferAttribute(c1, 3)); g.setAttribute('aC2', new THREE.InstancedBufferAttribute(c2, 3))
    im.computeBoundingSphere(); im.frustumCulled = true; im.name = 'crowd_flags'; this.group.add(im)
    return im
  }
  /** temps fort : k (0..1) pendant dur s */
  cheer(k: number, dur: number) { this.cheerK = Math.max(this.cheerK, k); this.cheerT = Math.max(this.cheerT, dur) }
  setNight(n: number) { U.uNight.value = n }
  private readonly fineCount:number
  private readonly midCount:number
  update(cam: THREE.Vector3, dt = 1 / 60, focalPixels=0) {
    U.uTime.value += dt
    this.cheerT = Math.max(0, this.cheerT - dt); const target = this.cheerT > 0 ? this.cheerK : 0
    if (this.cheerT <= 0) this.cheerK = 0
    U.uCheer.value += (target - U.uCheer.value) * Math.min(1, dt * (target > U.uCheer.value ? 4 : 1.2))
    // Distances are shared by both levels. Only switch the near geometry
    // when even the closest seated figure in the block is small on screen.
    for(let i=0;i<this.chunks.length;i+=2){
      const k=this.chunks[i], d=k.c.distanceTo(cam), closest=d-k.r
      this.chunks[i+1].im.visible=d+k.r>=this.near && closest<this.far
      k.im.visible=closest<this.near
      if(!k.im.visible || !this.fineCount)continue
      const g=k.im.geometry
      const mid=focalPixels>0 && closest>0 && 1.35*focalPixels < closest*(g.drawRange.start ? 28 : 22)
      g.setDrawRange(mid?this.fineCount:0,mid?this.midCount:this.fineCount)
    }
  }
}
