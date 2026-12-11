/** Suivi du train de pneus du joueur : tours sur le train, usure par tour (moyenne glissante pondérée) roue par roue,
 *  prédiction des tours restants avant la falaise (≈ 66 % d'usure, cf. wearGrip) et avant la toile (100 %).
 *  Partagé par le HUD, l'écran du volant et l'ingénieur radio. Aucune allocation par image. */
import type { Vehicle } from '../physics/vehicle.ts'
export const CLIFF = 0.66
export class TyreLife {
  /** tours complets sur ce train */
  laps = 0
  /** usure gagnée au dernier tour, par roue */
  lastDelta = [0, 0, 0, 0]
  /** usure par tour (moyenne glissante), par roue */
  rate = [0, 0, 0, 0]
  /** usure au début du tour en cours */
  private lap0 = [0, 0, 0, 0]
  private prevMax = 0
  compound = ''
  /** roue la plus usée (0 AVG … 3 ARD) et son usure */
  worst = 0; worstWear = 0
  /** appelé à chaque image ; lapDone = un tour vient d'être bouclé */
  update(c: Vehicle, lapDone: boolean) {
    let m = 0, wi = 0
    for (let i = 0; i < 4; i++) { const w = c.wheels[i].tyre.wear; if (w > m) { m = w; wi = i } }
    // train neuf (arrêt au stand, changement de gomme) : l'usure retombe
    if (m < this.prevMax - 0.03 || c.setup.compound !== this.compound) this.reset(c)
    this.prevMax = m; this.worst = wi; this.worstWear = m
    if (lapDone) {
      for (let i = 0; i < 4; i++) {
        const w = c.wheels[i].tyre.wear, d = Math.max(0, w - this.lap0[i])
        this.lastDelta[i] = d; this.rate[i] = this.laps === 0 ? d : this.rate[i] * 0.55 + d * 0.45; this.lap0[i] = w
      }
      this.laps++
    }
  }
  reset(c: Vehicle) {
    this.laps = 0; this.compound = c.setup.compound
    for (let i = 0; i < 4; i++) { this.lap0[i] = c.wheels[i].tyre.wear; this.rate[i] = 0; this.lastDelta[i] = 0 }
    this.prevMax = 0
  }
  /** tours restants avant la falaise pour la roue la plus pénalisée (NaN tant qu'aucun tour n'a été mesuré) */
  lapsToCliff(c: Vehicle): number {
    let best = Infinity
    for (let i = 0; i < 4; i++) { const r = this.rate[i]; if (r <= 1e-4) continue; best = Math.min(best, (CLIFF - c.wheels[i].tyre.wear) / r) }
    return Number.isFinite(best) ? best : NaN
  }
}
