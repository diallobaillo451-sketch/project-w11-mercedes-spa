/** Effets visuels de piste et de météo (aucune texture chargée, coût mémoire < 1 Mo) :
 *  - chaussée mouillée : albédo assombri, rugosité très basse (reflets du ciel), flaques en coordonnées monde ;
 *  - ciel couvert : dôme, brouillard, soleil, ambiance ; pluie qui tombe (traits autour de la caméra) ;
 *  - traces de pneus persistantes (anneau de 6000 segments instanciés) : freinage, blocage, patinage, dérive,
 *    terre/herbe ramenées ; - débris physiques (pièces de carbone, roue) ; - gouttes sur la caméra cockpit (calque 2D). */
import { patina } from './finish.ts'
import * as THREE from 'three'
import type { Game } from '../core/game.ts'

export const wetU = { uWet: { value: 0 }, uRainT: { value: 0 }, uRain: { value: 0 } }
const ROAD = /^(road|asph|groove|Parking|kerb|curb|rumble|pit|line|white|paint|concrete-fl|tarmac)/i
/** chaussée : branche le mouillé sur un matériau de piste (une fois) */
export function applyWet(mt: THREE.MeshStandardMaterial) {
  if (mt.userData.mobileGround === 'track') return
  const road = mt.userData.mobileGround === 'kerb' || mt.userData.mobileGround === 'paint' || mt.userData.mobileGround === 'pit'
  if ((!road && !ROAD.test(mt.name || '')) || mt.userData.wet || mt.userData.asph) return // mt.userData.asph : mouillé intégré à l'asphalte 2.0 (asphalt.ts)
  mt.userData.wet = true
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.uniforms.uWet = wetU.uWet; sh.uniforms.uRainT = wetU.uRainT; sh.uniforms.uRain = wetU.uRain
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRW; varying float vRUp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 ww = modelMatrix * vec4(transformed, 1.0); vRW = ww.xyz; vRUp = normalize(mat3(modelMatrix) * objectNormal).y; }')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRW; varying float vRUp; uniform float uWet, uRainT, uRain;
      float rH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float rN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rH(i), rH(i + vec2(1, 0)), f.x), mix(rH(i + vec2(0, 1)), rH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      float wetM = uWet * smoothstep(0.7, 0.95, vRUp);
      float pud = smoothstep(0.55, 0.8, rN(vRW.xz * 0.35) * 0.65 + rN(vRW.xz * 1.7) * 0.35) * smoothstep(0.3, 0.9, uWet);
      diffuseColor.rgb *= mix(1.0, 0.5, wetM) * mix(1.0, 0.8, pud * wetM);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, mix(0.42, 0.12, pud), wetM);`)
      // plan PBR 11 · gouttes qui tombent dans les flaques : anneaux concentriques animés (cellules de 0,6 m, phase aléatoire), perturbation
      // de la normale (les reflets du ciel et des feux ondulent), seulement sous la pluie et dans les flaques
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (uRain > 0.01 && wetM * pud > 0.02) {
        vec2 rp = vRW.xz / 0.6, ci = floor(rp), cf = fract(rp) - 0.5; float ph = rH(ci);
        float t = fract(uRainT * (0.9 + ph * 0.6) + ph), rr = length(cf - (vec2(rH(ci + 3.1), rH(ci + 7.7)) - 0.5) * 0.4);
        float ring = sin((rr - t * 0.5) * 60.0) * smoothstep(0.0, 0.08, t * 0.5 - rr + 0.06) * (1.0 - smoothstep(0.0, 0.5, rr)) * (1.0 - t);
        vec2 dir = normalize(cf + 1e-4) * ring * 0.35 * uRain * pud * wetM;
        normal = normalize(normal + (viewMatrix * vec4(dir.x, 0.0, dir.y, 0.0)).xyz);
      }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|wet2'
  mt.needsUpdate = true
}

/** plan PBR 11 · mouillé physique sur TOUT le reste du décor (murs, rails, tribunes, bâtiments, herbe, panneaux) : pellicule d'eau =
 *  albédo assombri (surfaces horizontales ×0,62, verticales ×0,82 avec coulures), rugosité abaissée, plus de reflets — sans flaques
 *  (réservées à la chaussée). Une variante de programme par matériau (|wetg), aucun coût hors pluie (uWet = 0 → branche sautée). */
export function applyWetGeneric(mt: THREE.MeshStandardMaterial) {
  if (mt.userData.mobileGround === 'track' || ROAD.test(mt.name || '') || mt.userData.wet || mt.userData.asph || mt.transparent || mt.userData.wetg) return
  mt.userData.wetg = true
  const concrete = !mt.userData.detail && (mt.userData.finish === 'concrete' || mt.userData.finish52 === 'concrete')
  const brushed = !mt.userData.detail && (mt.userData.finish === 'steel' || mt.userData.finish52 === 'steel')
  const ground = mt.userData.detail ?? mt.userData.mobileGround
  const wetFloor = mt.userData.tree ? .68 : mt.userData.finish52 === 'rubber' ? .64 : ground === 'grass' ? 0.57 : ground === 'gravel' ? 0.49 : concrete ? 0.46 : 0.35
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.uniforms.uWet = wetU.uWet
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW; varying float vGUp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 gw = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n gw = instanceMatrix * gw;\n#endif\n gw = modelMatrix * gw; vGW = gw.xyz; vGUp = normalize(mat3(modelMatrix) * objectNormal).y; }')
    if (concrete && !mt.normalMap) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        vec3 across = cross(dy,normal), along = cross(normal,dx);
        float det = dot(dx,across);
        vec3 grad = (dFdx(pore)*across + dFdy(pore)*along) * sign(det) / max(abs(det),1e-6);
        normal = normalize(normal - .0009 * nearby * grad);`)
    }
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW; varying float vGUp; uniform float uWet;' + (concrete || brushed ? patina : ''))
      .replace('#include <map_fragment>', `#include <map_fragment>
      ${concrete ? `
      // Vertical rain wash, independent of atlas UVs. No sampler on concrete.
      vec2 wallUV = vGW.xz * 1.65 + vGW.y * vec2(0.13, -0.07);
      float wash = w11patch(wallUV);
      vec2 poreUV = (vGW.xz + vGW.y * vec2(.7,-.7)) * 29.;
      float nearby = (1.-smoothstep(4.,22.,length(vViewPosition))) * (1.-smoothstep(.15,.80,length(fwidth(poreUV))));
      float pore = nearby > 0. ? w11patch(poreUV) : .5;
      diffuseColor.rgb *= 0.92 + 0.14 * wash + (pore - 0.5) * 0.27 * nearby;
      ` : ''}
      ${brushed ? `
      float polish52 = w11patch(vec2(dot(vGW.xz,vec2(.34,.27)),vGW.y*62.));
      polish52 = (polish52-.5)*(1.-smoothstep(.003,.022,fwidth(vGW.y)));
      diffuseColor.rgb *= 1.+polish52*.19;
      ` : ''}
      float gwet = uWet > 0.01 ? uWet * mix(0.55, 1.0, smoothstep(0.3, 0.85, vGUp)) : 0.0;
      float streak = gwet > 0.0 ? (0.7 + 0.3 * sin(vGW.x * 9.0 + sin(vGW.z * 3.0) * 2.0)) * (1.0 - smoothstep(0.3, 0.85, vGUp)) : 0.0;
      diffuseColor.rgb *= mix(1.0, mix(0.82 - 0.08 * streak, 0.62, smoothstep(0.3, 0.85, vGUp)), gwet);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      ${brushed ? 'roughnessFactor = clamp(roughnessFactor+.23*polish52,.28,.8);' : concrete ? 'roughnessFactor = clamp(roughnessFactor+.14*(pore-.5)*nearby,.65,.98);' : ''}
      roughnessFactor = mix(roughnessFactor, min(roughnessFactor, ${wetFloor.toFixed(2)}), gwet);`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|wetg' + wetFloor + (concrete ? (mt.normalMap ? 'wall' : 'wall-relief') : brushed ? 'steel' : '')
  mt.needsUpdate = true
}

/** traces de pneus : segments instanciés (quad à plat), alpha par instance, ancrés au sol (+1 cm) */
export class SkidMarks {
  mesh: THREE.InstancedMesh; private n = 6000; private next = 0; private alpha: Float32Array; private col: Float32Array
  private last: (number[] | null)[] = [null, null, null, null]
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private up = new THREE.Vector3(0, 1, 0)
  constructor() {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    this.alpha = new Float32Array(this.n); this.col = new Float32Array(this.n * 3)
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(this.alpha, 1)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(this.col, 3))
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      vertexShader: `attribute float aA; attribute vec3 aC; varying float vA; varying vec3 vC; varying vec2 vUv;
        #include <fog_pars_vertex>
        void main(){ vA = aA; vC = aC; vUv = uv; vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `varying float vA; varying vec3 vC; varying vec2 vUv;
        #include <fog_pars_fragment>
        void main(){ float e = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.8, vUv.y); float str = 0.8 + 0.2 * fract(sin(floor(vUv.y * 7.0) * 91.7) * 437.5); // bords doux en travers, rainures de gomme dans la largeur
        gl_FragColor = vec4(vC, vA * e * str);
        #include <fog_fragment>
        }` })
    this.mesh = new THREE.InstancedMesh(g, mat, this.n); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 1; this.mesh.name = 'skidmarks'
  }
  /** i : roue ; intensité 0..1 ; kind 0 gomme (noir), 1 terre (brun), 2 herbe arrachée */
  add(i: number, p: number[], width: number, k: number, kind: number) {
    const L = this.last[i]
    if (k <= 0.02) { this.last[i] = null; return }
    if (!L) { this.last[i] = [p[0], p[1], p[2]]; return }
    const dx = p[0] - L[0], dz = p[2] - L[2], len = Math.hypot(dx, dz)
    if (len < 0.35) return
    if (len > 3) { this.last[i] = [p[0], p[1], p[2]]; return }
    const j = this.next; this.next = (this.next + 1) % this.n; this.mesh.count = Math.max(this.mesh.count, this.next === 0 ? this.n : this.next)
    this.v.set((p[0] + L[0]) / 2, (p[1] + L[1]) / 2 + 0.012, (p[2] + L[2]) / 2)
    this.q.setFromAxisAngle(this.up, Math.atan2(dx, dz) + Math.PI / 2)
    this.s.set(len + 0.04, 1, width)
    this.mesh.setMatrixAt(j, this.m.compose(this.v, this.q, this.s))
    this.alpha[j] = Math.min(0.75, k * 0.75)
    const c = kind === 0 ? [0.02, 0.02, 0.02] : kind === 1 ? [0.24, 0.19, 0.13] : [0.16, 0.13, 0.08]
    this.col.set(c, j * 3)
    this.mesh.instanceMatrix.needsUpdate = true
    ;(this.mesh.geometry.attributes.aA as THREE.BufferAttribute).needsUpdate = true; (this.mesh.geometry.attributes.aC as THREE.BufferAttribute).needsUpdate = true
    this.last[i] = [p[0], p[1], p[2]]
  }
  clear() { this.mesh.count = 0; this.next = 0; this.last = [null, null, null, null] }
}

/** pluie : traits autour de la caméra (boîte de 40 m qui suit), vent compris */
export class RainStreaks {
  mesh: THREE.LineSegments; private n = 4200; private p: Float32Array; private base: Float32Array
  constructor() {
    this.p = new Float32Array(this.n * 6); this.base = new Float32Array(this.n * 3)
    for (let i = 0; i < this.n; i++) { this.base[i * 3] = Math.random() * 40 - 20; this.base[i * 3 + 1] = Math.random() * 24; this.base[i * 3 + 2] = Math.random() * 40 - 20 }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage))
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb8c4cc, transparent: true, opacity: 0.2, depthWrite: false, fog: false }))
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 6
  }
  update(cam: THREE.Vector3, t: number, rate: number, wind: number[], carV: number[]) {
    this.mesh.visible = rate > 0.2; if (!this.mesh.visible) return
    const n = Math.min(this.n, Math.round(this.n * Math.min(1, rate / 14))), fall = 9, P = this.p   // forte pluie (9 mm/h) ≈ 2/3, déluge = tout
    ;(this.mesh.material as THREE.LineBasicMaterial).opacity = 0.1 + 0.14 * Math.min(1, rate / 14) // à la télé la pluie se voit peu en traits : surtout en brume et en gerbes
    // traits étirés par la vitesse relative (pluie + vent − voiture), longueur = 1/30 s
    const vx = wind[0] - carV[0], vy = -fall, vz = wind[2] - carV[2], k = Math.min(1 / 30, 0.7 / Math.max(1, Math.hypot(vx, vy, vz))) // longueur ≤ 0,7 m (pose 1/30 s)
    for (let i = 0; i < this.n; i++) {
      const o = i * 6
      if (i >= n) { P[o] = P[o + 3] = 0; P[o + 1] = P[o + 4] = -9999; P[o + 2] = P[o + 5] = 0; continue }
      const y = ((this.base[i * 3 + 1] - t * fall) % 24 + 24) % 24
      const x = cam.x + (((this.base[i * 3] + wind[0] * t - cam.x) % 40) + 60) % 40 - 20, z = cam.z + (((this.base[i * 3 + 2] + wind[2] * t - cam.z) % 40) + 60) % 40 - 20
      P[o] = x; P[o + 1] = cam.y - 6 + y; P[o + 2] = z; P[o + 3] = x - vx * k; P[o + 4] = cam.y - 6 + y - vy * k; P[o + 5] = z - vz * k
    }
    ;(this.mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }
}

/** gouttes sur l'objectif des caméras embarquées (cockpit, T-cam, nez) : calque 2D au-dessus du rendu, 15 Hz.
 *  Comme à la télé : perles qui se posent avec la pluie, assombries sur le bord et éclairées en haut (effet de lentille),
 *  puis chassées par l'air au-delà de ~110 km/h en filets qui filent vers le haut et l'extérieur en laissant une traînée.
 *  `k` : taille / densité relative selon la caméra (T-cam plus petite). */
export class LensDrops {
  cv = document.createElement('canvas'); private g: CanvasRenderingContext2D
  private d: { x: number; y: number; r: number; vx: number; vy: number; life: number; tx: number; ty: number }[] = []; private acc = 0
  constructor() { this.cv.className = 'lensdrops'; this.g = this.cv.getContext('2d')!; document.body.appendChild(this.cv) }
  /** nombre de gouttes affichées (diagnostic / tests) */
  get count() { return this.d.length }
  update(dt: number, on: boolean, rate: number, speed: number, k = 1) {
    this.acc += dt; if (this.acc < 1 / 15) return; const h = Math.min(0.2, this.acc); this.acc = 0
    if (!on || (rate < 0.2 && !this.d.length)) { if (this.cv.style.display !== 'none') { this.cv.style.display = 'none'; this.d = [] } return }
    this.cv.style.display = 'block'   // '' retomberait sur le display:none de la feuille de style : gouttes jamais affichées
    const W = Math.round(innerWidth / 1.5), H = Math.round(innerHeight / 1.5); if (this.cv.width !== W) { this.cv.width = W; this.cv.height = H }
    const g = this.g; g.clearRect(0, 0, W, H)
    const air = Math.max(0, speed - 30)          // m/s au-delà de ~110 km/h : l'air chasse les gouttes
    const spawn = Math.min(rate, 25) * h * 1.8 * k * (1 + Math.min(1.5, speed / 50))
    const cap = Math.round(140 * k)
    for (let i = 0; i < spawn; i++) if (this.d.length < cap && Math.random() < spawn - i) {
      const x = Math.random() * W, y = Math.random() * H * 0.9
      this.d.push({ x, y, r: (2.5 + Math.random() * Math.random() * 11) * k * (H / 400), vx: 0, vy: 0, life: 1, tx: x, ty: y })
    }
    for (const p of this.d) {
      // les grosses gouttes partent en premier ; les petites perles restent collées plus longtemps
      const grip = p.r < 4.5 * k * (H / 400) ? 0.15 : 1
      const a = air * 1.1 * grip
      p.vy -= a * h * (p.r / 3); p.vx += (p.x - W / 2) / W * a * h * 1.4
      p.vy *= 0.92; p.vx *= 0.92
      p.tx += (p.x - p.tx) * Math.min(1, h * 3); p.ty += (p.y - p.ty) * Math.min(1, h * 3)
      p.x += p.vx * h; p.y += p.vy * h
      p.life -= h * (0.07 + speed / 600 + (rate < 0.2 ? 0.25 : 0))
      const al = Math.max(0, Math.min(1, p.life * 1.6))
      const mv = Math.hypot(p.x - p.tx, p.y - p.ty)
      if (mv > p.r * 1.5) {   // filet d'eau : traînée fine derrière la goutte qui file
        g.strokeStyle = `rgba(205,215,225,${0.26 * al})`; g.lineWidth = Math.max(1, p.r * 0.7); g.lineCap = 'round'
        g.beginPath(); g.moveTo(p.tx, p.ty); g.lineTo(p.x, p.y); g.stroke()
      }
      const ry = p.r * (1 + Math.min(1.5, mv / Math.max(2, p.r * 6)))
      // lentille : bord sombre (l'objectif voit le fond retourné et assombri), reflet clair en haut, cœur transparent
      const gr = g.createRadialGradient(p.x - p.r * 0.25, p.y - ry * 0.35, p.r * 0.08, p.x, p.y, Math.max(p.r, ry))
      gr.addColorStop(0, `rgba(255,255,255,${0.85 * al})`); gr.addColorStop(0.2, `rgba(225,233,240,${0.3 * al})`)
      gr.addColorStop(0.7, `rgba(150,160,170,${0.22 * al})`); gr.addColorStop(1, `rgba(10,12,16,${0.62 * al})`)
      g.fillStyle = gr; g.beginPath(); g.ellipse(p.x, p.y, p.r, ry, 0, 0, Math.PI * 2); g.fill()
    }
    this.d = this.d.filter(p => p.life > 0 && p.y > -20 && p.x > -20 && p.x < W + 20)
  }
}

/** débris visibles : éclats de carbone (pièces d'aileron, dérives, déflecteurs) et roue arrachée */
export class DebrisView {
  group = new THREE.Group(); private meshes = new Map<object, THREE.Object3D>()
  private carbon = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.2 })
  private silver = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.3, metalness: 0.6 })
  private tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 })
  update(game: Game) {
    const live = new Set<object>()
    for (const d of game.debris) {
      live.add(d)
      let m = this.meshes.get(d)
      if (!m) {
        if (d.part.startsWith('wheel')) { m = new THREE.Mesh(new THREE.CylinderGeometry(0.335, 0.335, d.part === 'wheel2' || d.part === 'wheel3' ? 0.405 : 0.305, 20).rotateZ(Math.PI / 2), this.tyre) }
        else { const big = d.part === 'frontWing' || d.part === 'rearWing'; m = new THREE.Group()
          for (let k = 0; k < (big ? 3 : 2); k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(big ? 0.5 + Math.random() * 0.4 : 0.25 + Math.random() * 0.2, 0.015, 0.12 + Math.random() * 0.2), k === 0 && big ? this.silver : this.carbon)
            b.position.set((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.3); b.rotation.y = Math.random() * 3; b.castShadow = true; m.add(b) } }
        m.castShadow = true; this.group.add(m); this.meshes.set(d, m)
      }
      m.position.set(d.pos[0], d.pos[1] + (d.part.startsWith('wheel') ? 0.3 : 0), d.pos[2]); m.rotation.set(d.part.startsWith('wheel') ? 0 : d.rot[0] * 0.2, d.rot[1], d.rot[2] * (d.rest ? 0 : 1))
    }
    for (const [k, m] of this.meshes) if (!live.has(k)) { this.group.remove(m); this.meshes.delete(k) }
  }
}
