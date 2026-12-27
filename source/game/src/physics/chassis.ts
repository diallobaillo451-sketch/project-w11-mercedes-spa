import { ramp } from './powertrain.ts'

// Ratios de raideur et d'amortissement en % du modèle de référence.
// Angles par roue en degrés, précharge en N·m, migration en points de %.
// Les plages et constantes dynamiques sont des estimations de simulation.
export const chassisBase = {
  springF:100, springR:100, arbF:100, arbR:100, heaveF:100, heaveR:100,
  bumpF:100, bumpR:100, reboundF:100, reboundR:100,
  camberF:-3.4, camberR:-2, toeF:.26, toeR:.11,
  preload:105, coast:100, brakePower:100, migration:1.6, ductF:100, ductR:100,
}
export type ChassisSetup = typeof chassisBase
export const DEG = Math.PI / 180
// Réponses exactes des deux pas physiques utilisés par le peloton.
const close240=1-Math.exp(-(1/240)/.021), open240=1-Math.exp(-(1/240)/.085)
const close120=1-Math.exp(-(1/120)/.021), open120=1-Math.exp(-(1/120)/.085)

// Le zéro correspond aux angles en radians du modèle de référence.
export function toeDelta(s:ChassisSetup, front:boolean) {
  return (front ? chassisBase.toeF-s.toeF : s.toeR-chassisBase.toeR)*DEG
}
export function camberDelta(s:ChassisSetup, front:boolean) {
  return (front ? s.camberF-chassisBase.camberF : s.camberR-chassisBase.camberR)*DEG
}

/** État de la plate-forme. Le plancher s'étrangle à faible garde au sol.
 * Une forte inclinaison réduit l'étanchéité latérale. La circulation sous
 * le diffuseur se rétablit plus lentement que le décrochage. */
export class Platform {
  front = 0
  rear = 0
  separation = 0
  transferF = 0
  transferR = 0
  frontShare = 0
  reset() {
    this.front = this.rear = this.separation = 0
    this.transferF = this.transferR = this.frontShare = 0
  }
  update(dt:number, speed:number, front:number, rear:number, roll:number, paved:boolean) {
    this.front = front
    this.rear = rear
    if (!this.separation && (!paved || speed<=12 || (front>=.008 && rear>=.041 && roll<=.028))) return 0
    const throat = 1 - ramp(front, .0005, .008)
    const diffuser = 1 - ramp(rear, .022, .041)
    const seal = ramp(roll, .028, .062) * ramp(speed, 38, 68)
    const loss = paved ? Math.min(1, Math.max(throat, diffuser) + .28 * seal) * ramp(speed, 12, 38) : 0
    if (loss || this.separation) {
      const closing=loss>this.separation
      const response=dt===1/240 ? (closing ? close240 : open240) :
        dt===1/120 ? (closing ? close120 : open120) : 1-Math.exp(-dt/(closing ? .021 : .085))
      this.separation += (loss-this.separation)*response
      if (!loss && this.separation < 1e-6) this.separation = 0
    }
    return this.separation
  }
  loads(fl:number, fr:number, rl:number, rr:number) {
    // Réactions aux pneus après le troisième élément et les barres.
    // Ne jamais réappliquer le transfert déjà résolu par le corps rigide.
    this.transferF = (fr-fl)*.5
    this.transferR = (rr-rl)*.5
    const total = fl+fr+rl+rr
    this.frontShare = total > 0 ? (fl+fr)/total : 0
  }
}
