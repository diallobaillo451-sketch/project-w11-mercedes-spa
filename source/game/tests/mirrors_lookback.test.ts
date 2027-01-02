// Vue arrière (bouton ARR) et rétroviseurs du cockpit.   node tests/mirrors_lookback.test.ts
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CameraRig } from '../src/render/cameras.ts'
import { Mirrors } from '../src/render/mirrors.ts'

// ── 1. caméras : regarder derrière
const cams = new CameraRig(2.16, 1500, { length: 0 } as never)
const car = new THREE.Group(); car.rotation.y = 0.6; car.position.set(10, 0, -20); car.updateMatrixWorld(true)
const eye = new THREE.Vector3(0, 1.34, -0.13), tcam = new THREE.Vector3(0, 1.2, 0.15)
const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(car.quaternion)
const camDir = () => new THREE.Vector3(0, 0, -1).applyQuaternion(cams.cam.quaternion)
const run = (n: number) => { for (let i = 0; i < n; i++) cams.update(car, eye, tcam, 50, 1 / 60, 0, 0) }
cams.setMode('tcam'); run(30)
assert.ok(camDir().dot(fwd) > 0.95, 'T-cam : regarde vers l\'avant')
cams.lookBack = true; run(5); assert.ok(cams.rear > 0 && cams.rear < 1, 'fondu en cours (pas de saut)')
run(60); assert.equal(cams.rear, 1, 'vue arrière complète')
assert.ok(camDir().dot(fwd) < -0.95, 'T-cam : regarde vers l\'arrière')
assert.ok(cams.cam.position.distanceTo(tcam.clone().applyMatrix4(car.matrixWorld)) < 0.05, 'la caméra reste sur le point T-cam')
cams.lookBack = false; run(80); assert.equal(cams.rear, 0); assert.ok(camDir().dot(fwd) > 0.95, 'retour vers l\'avant')
cams.setMode('cockpit'); run(40)
const eyeW = eye.clone().applyMatrix4(car.matrixWorld)
assert.ok(cams.cam.position.distanceTo(eyeW) < 0.08, 'cockpit : la caméra est à l\'œil du pilote')
cams.lookBack = true; run(80)
assert.ok(camDir().dot(fwd) < -0.95, 'cockpit : vue arrière')
assert.ok(cams.cam.position.distanceTo(tcam.clone().applyMatrix4(car.matrixWorld)) < 0.08, 'cockpit : la caméra monte au point T-cam pour voir derrière')
cams.setMode('chase'); assert.equal(cams.lookBack, false, 'changer de caméra annule la vue arrière'); assert.equal(cams.rear, 0)
cams.setMode('chase'); run(60); const ahead0 = cams.cam.position.clone().sub(car.position).dot(fwd); assert.ok(ahead0 < 0, 'poursuite : la caméra est derrière la voiture')
cams.lookBack = true; run(90); const ahead1 = cams.cam.position.clone().sub(car.position).dot(fwd); assert.ok(ahead1 > 3, `poursuite arrière : la caméra passe devant la voiture (${ahead1.toFixed(1)} m)`)
cams.lookBack = false; run(120); assert.ok(cams.cam.position.clone().sub(car.position).dot(fwd) < -3, 'retour derrière la voiture')

// ── 2. rétroviseurs (renderer simulé : pas de GPU)
type Call = { pos: THREE.Vector3; dir: THREE.Vector3; shadow: boolean; hiddenOk: boolean; auto: boolean }
const calls: Call[] = []; let curRT: unknown = null
const hideObj = new THREE.Object3D(), hideObj2 = new THREE.Object3D(); hideObj2.visible = false
const scene = new THREE.Scene()
const fake = { extensions: { has: () => true }, shadowMap: { autoUpdate: true }, getRenderTarget: () => curRT, setRenderTarget: (t: unknown) => { curRT = t },
  render: (s: THREE.Scene, c: THREE.Camera) => { calls.push({ pos: c.position.clone(), dir: new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), shadow: fake.shadowMap.autoUpdate, hiddenOk: !hideObj.visible && !hideObj2.visible, auto: s.matrixWorldAutoUpdate }) } }
const M = new Mirrors(fake as unknown as THREE.WebGLRenderer)
const follow = new THREE.Group(); follow.position.set(5, 0, -3); follow.rotation.y = 0.8; follow.updateMatrixWorld(true)
const mainCam = new THREE.PerspectiveCamera(60, 2.16, 0.08, 800); mainCam.position.set(5, 1.3, -3)
const passes: string[] = []; const pass = { begin: (h: number, fov: number) => passes.push(`b${h}@${fov}`), end: () => passes.push('e') }
const up = (q: 'off' | 'low' | 'high', cockpit = true, rear = 0) => { M.setQuality(q); M.update(scene, follow, mainCam, cockpit, rear, [hideObj, hideObj2], pass); return M.lastRenders }

assert.equal(up('off'), 0, 'Off : aucun rendu'); assert.equal(M.group.visible, false)
assert.equal(up('low', false), 0, 'hors cockpit : aucun rendu'); assert.equal(M.group.visible, false)
assert.equal(up('low', true, 0.5), 0, 'en vue arrière : aucun rendu'); assert.equal(M.group.visible, false)
assert.equal(up('low'), 2, 'Standard : les deux rétroviseurs à la 1re image'); assert.equal(M.group.visible, true)
assert.deepEqual([up('low'), up('low'), up('low'), up('low')], [1, 1, 1, 1], 'Standard : un rétroviseur sur deux par image (alternance)')
assert.equal(up('high'), 2, 'Haute : les deux à chaque image'); assert.equal(up('high'), 2)
assert.ok(calls.every(c => c.shadow === false && c.hiddenOk), 'pendant les rendus : ombres figées, foule/herbe/pluie masquées')
assert.equal(fake.shadowMap.autoUpdate, true, 'ombres restaurées'); assert.equal(hideObj.visible, true, 'visibilité restaurée'); assert.equal(hideObj2.visible, false, 'objet déjà masqué reste masqué')
assert.equal(scene.matrixWorldAutoUpdate, true, 'mise à jour des matrices restaurée'); assert.equal(curRT, null, 'cible de rendu restaurée')
// 1re vue : la scène se met à jour ; 2e vue : réutilise
up('high'); const two = calls.slice(-2); assert.equal(two[0].auto, true); assert.equal(two[1].auto, false)

// pose des caméras de rétroviseur : à l'endroit du verre, tournées vers l'arrière, un peu vers l'extérieur
up('high'); const [L, R] = calls.slice(-2)
const inv = follow.quaternion.clone().invert()
const dl = L.dir.clone().applyQuaternion(inv), dr = R.dir.clone().applyQuaternion(inv)
assert.ok(dl.z > 0.9 && dr.z > 0.9, 'les deux rétroviseurs regardent vers l\'arrière'); assert.ok(dl.x < -0.2, 'gauche : vers l\'extérieur gauche'); assert.ok(dr.x > 0.2, 'droite : vers l\'extérieur droit')
const pl = follow.worldToLocal(L.pos.clone()), pr = follow.worldToLocal(R.pos.clone())
assert.ok(Math.abs(pl.x + 0.505) < 1e-6 && Math.abs(pr.x - 0.505) < 1e-6 && Math.abs(pl.y - 0.768) < 1e-6, 'à la position du verre des rétroviseurs du modèle W11')
// particules : la taille des points suit la hauteur de la petite cible
assert.ok(passes.some(p => /^b112@30$|^b168@30$/.test(p)) && passes.filter(p => p === 'e').length === passes.filter(p => p[0] === 'b').length, 'début/fin de passe appariés')
// taille de cible selon l'option, image inversée gauche-droite
const rt = (M as unknown as { rts: THREE.WebGLRenderTarget[] }).rts
assert.equal(rt[0].width, 384); assert.equal(rt[0].texture.repeat.x, -1, 'image inversée comme un miroir')
up('low'); assert.equal((M as unknown as { rts: THREE.WebGLRenderTarget[] }).rts[0].width, 256, 'Standard : cible 256 px')
let feed: THREE.Texture | null = null
M.monitor = { rearCamera(texture) { feed = texture } }
assert.equal(up('high'), 1, 'GT : une seule caméra arrière')
assert.equal(M.group.visible, false)
assert.equal(follow.visible, true)
assert.ok(feed)
assert.equal(up('off'), 0)
assert.equal(feed, null, 'GT : retour aux températures de frein')
M.monitor = undefined
assert.equal(up('high'), 2, 'retour aux deux rétroviseurs F1')
console.log('ok : vue arrière et rétroviseurs')
