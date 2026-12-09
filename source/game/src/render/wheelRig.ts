/** Roues des voitures IA : pivots de braquage / de rotation retrouvés dans les GLB + angle visuel du braquage.
 *
 *  Deux défauts corrigés ici (cause du « roue bloquée / pas dans le bon sens » vu sur les IA) :
 *  1. three.js retire « . [ ] : / » des noms de nœuds (« W_FL.L1 » devient « W_FLL1 »). Les 9 équipes autres que Mercedes ont des pivots
 *     nommés « W_FL.L1 » : ils n'étaient jamais retrouvés, donc ni rotation ni braquage. On lit le nom d'origine du fichier (userData.name).
 *  2. La simulation compte le braquage + vers la DROITE (physics/vehicle.ts : −1 gauche … +1 droite) alors que rotation.y > 0 tourne vers la
 *     GAUCHE pour une voiture orientée vers −Z : le braquage visuel est l'opposé (comme carRig.update pour la voiture du joueur). */
import type * as THREE from 'three'
import { W11 } from '../physics/params.ts'

export interface WheelRef { spin: THREE.Object3D; steer: THREE.Object3D | null; front: boolean; spin0: number; steer0: number }

/** « W_FL », « W_FL.L1 » (nom d'origine) ou « W_FLL1 » (nom nettoyé par three.js), avec ou sans « _spin » */
const PIVOT = /^W_(FL|FR|RL|RR)(_spin)?(?:\.?L\d+)?$/

export function collectWheels(root: THREE.Object3D): WheelRef[] {
  const steer: Record<string, THREE.Object3D> = {}, spin: Record<string, THREE.Object3D> = {}
  root.traverse(o => {
    const raw = (o.userData as { name?: unknown } | undefined)?.name
    const m = (typeof raw === 'string' ? PIVOT.exec(raw) : null) ?? PIVOT.exec(o.name)
    if (!m) return
    if (m[2]) spin[m[1]] = o; else steer[m[1]] = o
  })
  const wheels: WheelRef[] = []
  for (const w of ['FL', 'FR', 'RL', 'RR']) {
    const sp = spin[w]; if (!sp) continue
    const front = w[0] === 'F', st = steer[w] ?? null
    wheels.push({ spin: sp, steer: front ? st : null, front, spin0: sp.rotation.x, steer0: st?.rotation.y ?? 0 })
  }
  return wheels
}

/** Angle (rad) à ajouter à `rotation.y` du pivot de braquage d'une roue avant.
 *  `steerRad` : angle réel des roues avant (voitures physiques, + = droite) ; sinon `steer` : fraction de la butée (−1 gauche … +1 droite). */
export function wheelSteerAngle(r: { steer?: number; steerRad?: number }): number {
  const lock = W11.steerLock
  const rad = typeof r.steerRad === 'number' && Number.isFinite(r.steerRad) ? r.steerRad
    : (typeof r.steer === 'number' && Number.isFinite(r.steer) ? r.steer : 0) * lock
  return -Math.max(-lock * 1.1, Math.min(lock * 1.1, rad))
}
