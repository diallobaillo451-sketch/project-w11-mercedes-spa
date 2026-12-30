import * as THREE from 'three'
import type { Vehicle } from '../physics/vehicle.ts'
import { tyreDeflection } from '../physics/tyre.ts'
import { collectWheels } from './wheelRig.ts'
import { bindRimExposure } from './wheelExposure.ts'
import { applyWearState, installTyreWear, newWearUniforms, tyreDims, type TyreWearUniforms } from './tyreWearAi.ts'

type Material = THREE.MeshStandardMaterial
export interface FieldTyre { rims?: Material[]; index: number; u: TyreWearUniforms; flat: number; zSign: number }

/** Share each individual wheel across the two articulated levels. Do not edit the prototype
 * or install a wheel-local shader on a distant merged chassis. */
export function bindFieldTyres(root: THREE.Object3D, materials: Material[], detail: number, mid?:THREE.Object3D) {
  const result: FieldTyre[] = []
  const wheels = collectWheels(root)
  if (wheels.length !== 4) return result
  const second=mid ? collectWheels(mid) : []
  wheels.forEach(({ spin }, index) => {
    const copies = new Map<Material, Material>()
    const bind=(o:THREE.Object3D)=>{
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || Array.isArray(mesh.material)) return
      const src = mesh.material as Material
      if (!materials.includes(src)) return
      // Right-hand lettering runs backwards on the shared 2020 team atlas.
      // Reflect only the symmetric rubber mesh, never its steering or spin pivot.
      if (index % 2 && /^(alfaromeo|ferrari|haas|mclaren|racingpoint|redbull|renault|williams)_tyre$/i.test(src.name)) {
        mesh.scale.z = -Math.abs(mesh.scale.z)
        mesh.updateMatrix()
      }
      let mat = copies.get(src)
      if (!mat) {
        const d = tyreDims(mesh), u = newWearUniforms(d.halfW, detail,index)
        u.uRad.value = d.rad
        // Ground the flattened footprint on the fixed-height AI axle.
        const centre=root.worldToLocal(mesh.getWorldPosition(new THREE.Vector3()))
        const radius=d.rad * mesh.getWorldScale(new THREE.Vector3()).y / root.getWorldScale(new THREE.Vector3()).y
        u.uSeatDepth.value=THREE.MathUtils.clamp(centre.y/radius-1,0,.045)
        u.uSide.value = index % 2 ? 1 : -1
        mat = src.clone()
        installTyreWear(mat, u)
        materials.push(mat)
        copies.set(src, mat)
        result.push({ index, u, flat: 0, zSign: Math.sign(mesh.scale.z) })
      }
      mesh.material = mat
    }
    spin.traverse(bind)
    if(second.length===4)second[index].spin.traverse(bind)
    const tyre=result.find(t=>t.index===index)
    if(tyre && detail>0) {
      tyre.rims=[]
      bindRimExposure(spin,tyre.u.uSpin,tyre.rims)
    }
  })
  return result
}

export function updateFieldTyres(tyres: FieldTyre[], car: Vehicle | null, wear: number, flat: number,
  speed: number, spin: number, jacked: boolean, dt: number, heat=.5) {
  for (const t of tyres) {
    const u = t.u, wheel = car?.wheels[t.index]
    if (wheel) {
      applyWearState(u, wheel.tyre, dt)
      u.uSpin.value = Math.abs(wheel.omega * wheel.r)
      u.uSquash.value = wheel.contact && car ? tyreDeflection(wheel.fz,wheel.r,wheel.front,wheel.tyre,car.setup.compound) : 0
    } else {
      // RaceSim applies this same front/rear distribution when entering hybrid simulation.
      u.uWear.value = THREE.MathUtils.clamp(wear*(t.index<2?1.04:.96),0,1)
      u.uTemperature.value=THREE.MathUtils.clamp(heat,0,1)
      u.uFlat.value = flat * .8
      u.uGrain.value = u.uBlister.value = u.uPickup.value = u.uDirt.value = u.uZone.value = 0
      u.uSpin.value = Math.abs(speed)
      u.uSquash.value = .024 + .046 * Math.min(1, (speed / 80) ** 2)
    }
    if (jacked) u.uSquash.value = 0
    if (u.uFlat.value > t.flat + .002) {
      u.uFlatDir.value.set(-Math.cos(spin), Math.sin(spin) * t.zSign)
      t.flat = u.uFlat.value
    } else if (u.uFlat.value < t.flat) t.flat = u.uFlat.value
  }
}
