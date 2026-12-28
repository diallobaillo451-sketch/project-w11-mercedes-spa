/** Référence conducteur : caméra placée au point œil, horizon presque au centre, FOV vertical modéré. npx tsx tests/camera-cockpit.test.ts */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CameraRig } from '../src/render/cameras.ts'
import type { TrackSurface } from '../src/track/surface.ts'

const track = { length: 0 } as TrackSurface
const rig = new CameraRig(844 / 390, 2000, track)
const car = new THREE.Object3D()
car.position.set(4, 0, -7)
car.rotation.y = 0.35
car.updateMatrixWorld(true)
const eye = new THREE.Vector3(0, 0.96, -0.12)
rig.setMode('cockpit')
rig.update(car, eye, new THREE.Vector3(0, 1.2, 0.15), 0, 1 / 60, 0, 0)

const expectedEye = eye.clone().applyMatrix4(car.matrixWorld)
const eyeOffset = rig.cam.position.distanceTo(expectedEye)
assert.ok(eyeOffset < 0.001, `la caméra reste au point œil du casque à 1 mm près malgré les micro-vibrations (${eyeOffset})`)
const localForward = new THREE.Vector3(0, 0, -1).applyQuaternion(car.quaternion.clone().invert().multiply(rig.cam.quaternion))
const pitch = Math.atan2(localForward.y, Math.hypot(localForward.x, localForward.z))
assert.ok(pitch < 0 && pitch > -0.03, `la visée reste quasi horizontale, légère pente vers la piste (${pitch})`)
assert.equal(rig.cam.fov, 52, 'FOV vertical de référence cockpit')
// Vers l'avant (−Z dans la voiture) au freinage, puis retour au point œil.
// Une translation en sens inverse faisait traverser la cagoule à la caméra.
for (const hz of [30, 60, 120]) {
  const mount = new THREE.Vector3(0, 1.2, 0.15)
  let delta = 0
  for (const g of [-5.4, 0]) {
    for (let i = 0; i < hz; i++) {
      rig.update(car, eye, mount, 36, 1 / hz, 0, g)
      delta = car.worldToLocal(rig.cam.position.clone()).z - eye.z
      assert.ok(Math.abs(delta) < .027, 'déplacement limité dans le casque')
    }
    if (g < 0) assert.ok(delta < -.015 && delta > -.023, 'le regard avance au freinage')
    else assert.ok(Math.abs(delta) < .002, 'retour au point œil')
  }
}
console.log('OK cockpit : point œil, horizon quasi au centre et FOV 52°')
