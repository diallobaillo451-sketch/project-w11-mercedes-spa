/** Radio d'ingénieur branchée sur la course réelle : écarts, drapeaux, arrêt, dégâts, météo.
 *  Les phrases qui existent dans la banque audio partent en voix ; les autres en texte (bulle + bip). */
import type { RaceSim, Racer } from './sim.ts'
import { driverById } from '../data/drivers.ts'
import type { Vehicle } from '../physics/vehicle.ts'
import { CLIFF, type TyreLife } from './tyreLife.ts'
import { effTemp } from '../physics/tyre.ts'
import { W11 } from '../physics/params.ts'
const WHEEL = ['avant gauche', 'avant droit', 'arrière gauche', 'arrière droit']

export interface EngineerOut { say?: string; text?: string; critical?: boolean }
export class Engineer {
  private t = 0
  private last: Record<string, number> = {}
  private toldBox = -1
  private toldFlag = ''
  /** paliers d'usure déjà annoncés pour le train en cours (remis à zéro quand le train change) */
  private wearTold = 0; private flatTold = [0, 0, 0, 0]; private grainTold = false; private lifeLaps = -1
  /** radio pneus : mi-vie, approche et passage de la falaise, plat après blocage, graining, surchauffe, crevaison */
  private tyreCall(t: { life: TyreLife; car: Vehicle }, cool: (k: string, s: number) => boolean, laps: number, lapsDone: number): EngineerOut | null {
    const { life, car } = t
    if (life.laps < this.lifeLaps || life.worstWear < 0.02) { this.wearTold = 0; this.flatTold.fill(0); this.grainTold = false }
    this.lifeLaps = life.laps
    for (let i = 0; i < 4; i++) {
      const ty = car.wheels[i].tyre
      if (ty.puncture > 0 && this.flatTold[i] < 9) { this.flatTold[i] = 9; return { text: `Crevaison ${WHEEL[i]} ! Box, box, doucement jusqu’au stand.`, critical: true } }
      if (ty.flatSpot > 0.12 && this.flatTold[i] < 1) { this.flatTold[i] = 1; return { text: `Blocage, plat sur le ${WHEEL[i]}. Ça va vibrer.` } }
      if (ty.flatSpot > 0.4 && this.flatTold[i] < 2) { this.flatTold[i] = 2; return { text: `Le plat ${WHEEL[i]} est gros. On peut rentrer quand tu veux.`, critical: true } }
    }
    const w = life.worstWear, ltc = life.lapsToCliff(car), left = Math.max(0, laps - lapsDone)
    if (w >= CLIFF && this.wearTold < 3) { this.wearTold = 3; return { text: left > 1 ? `Pneus à la falaise (${Math.round(w * 100)} %). Box, box, cette fois.` : 'Pneus finis. Dernier tour, garde-la sur la piste.', critical: true } }
    if (this.wearTold < 2 && !isNaN(ltc) && ltc < 2.2 && left > ltc + 0.5) { this.wearTold = 2; return { text: `Falaise des pneus dans ${ltc < 1 ? 'moins d’un tour' : 'environ ' + Math.round(ltc) + ' tours'}. Prépare l’arrêt.`, critical: true } }
    if (w >= 0.5 && this.wearTold < 1) { this.wearTold = 1; return { text: `Pneus à ${Math.round(w * 100)} %, ${WHEEL[life.worst]} le plus touché.${isNaN(ltc) ? '' : ' Encore ' + Math.max(1, Math.round(ltc)) + ' tours avant la falaise.'}` } }
    let gr = 0, hot = 0
    for (const wh of car.wheels) { gr = Math.max(gr, wh.tyre.graining); if (effTemp(wh.tyre) > W11.tyre.window[car.setup.compound][1] + 12) hot++ }
    if (gr > 0.25 && !this.grainTold) { this.grainTold = true; return { text: 'Graining sur les pneus. Doux sur le volant pendant un tour, ça va se nettoyer.' } }
    if (hot >= 2 && cool('hot', 45)) return { text: 'Pneus trop chauds. Moins de glisse en sortie de virage.' }
    return null
  }
  private startTold = false; private gridPos = 0; private lastPos = 0; private lastLapTold = -1
  tick(sim: RaceSim, dt: number, tyres: { life: TyreLife; car: Vehicle } | null = null): EngineerOut | null {
    this.t += dt
    const p = sim.player, C = sim.ctrl
    const cool = (k: string, s: number) => { if (this.t - (this.last[k] ?? -1e9) < s) return false; this.last[k] = this.t; return true }
    const flag = C.playerFlag()
    if (flag && flag !== this.toldFlag) {
      this.toldFlag = flag
      if (flag === 'yellow') return { say: 'script_flag_yellow', critical: true }
      if (flag === 'double') return { say: 'script_flag_double', critical: true }
      // Le drapeau rouge est traité par le dialogue radio principal, qui donne une consigne d’arrêt sûr.
      if (flag === 'red') return null
      if (flag === 'blue') return { text: 'Bleu, bleu. Laisse-le passer.', critical: true }
      if (flag === 'sc') return { text: 'Safety car. Écart groupé, pas de dépassement. Rentre uniquement si l’équipe te confirme un arrêt.', critical: true }
      if (flag === 'vsc') return { text: 'VSC. Respecte le delta, pas de dépassement.', critical: true }
      if (flag === 'green') return { say: 'script_flag_green' }
    }
    if (!flag) this.toldFlag = ''
    if (p.out && cool('out', 999)) {
      return { text: p.dmg.floor > 0.5 || p.dmg.fw > 0.8 ? 'C’est fini. On ne peut pas rentrer. Les commissaires sortent la voiture — tu peux suivre la course.' : 'Abandon. On te sort.', critical: true }
    }
    if (tyres && C.phase === 'racing' && !p.out) { const tc = this.tyreCall(tyres, cool, sim.kind === 'race' ? sim.laps : 99, p.laps); if (tc) return tc }
    if (sim.kind === 'race' && C.phase === 'racing' && !p.out) {
      // course : bilan du départ, places gagnées / perdues, menace derrière, dernier tour
      const pos = sim.ordered().indexOf(p) + 1
      if (!this.startTold && sim.t - C.goT > 14) { this.startTold = true; const d = this.gridPos - pos
        this.lastPos = pos; return { text: d > 0 ? `Super départ ! P${pos}, ${d} place${d > 1 ? 's' : ''} de gagnée${d > 1 ? 's' : ''}.` : d < 0 ? `P${pos}. On a perdu ${-d} place${d < -1 ? 's' : ''} au départ, reste calme.` : `P${pos}, on garde la position. Bon boulot.` } }
      if (!this.gridPos) this.gridPos = pos
      if (this.startTold && this.lastPos && pos !== this.lastPos && cool('pos', 6)) {
        const was = this.lastPos; this.lastPos = pos
        if (pos === 1) return { text: 'P1 ! Tu mènes la course. Gère l’écart.', critical: true }
        return { text: pos < was ? `Bien joué, P${pos}.` : `On perd P${was}. P${pos} maintenant, on se remobilise.` }
      }
      if (this.startTold) this.lastPos = pos
      if (p.laps === sim.laps - 1 && this.lastLapTold !== p.laps && cool('last', 60)) { this.lastLapTold = p.laps; return { text: `Dernier tour ! P${pos}, tout ce que tu as.`, critical: true } }
      const behind = carBehind(sim, p)
      if (behind && cool('behind', 35)) { const g = sim.road(behind.s, p.s) / Math.max(10, behind.v); if (g > 0 && g < 0.9) return { text: `${behind.code} dans le DRS, ${g.toFixed(1)} s. Défends l’intérieur.` } }
      const ahead = carAhead(sim, p)
      if (ahead && cool('gap', 22)) {
        const g = sim.road(p.s, ahead.s) / Math.max(10, p.v)
        const name = driverById(ahead.id).last
        if (g < 1.2) return { text: `${name} (${ahead.code}, P${ahead.pos}) devant, environ ${g.toFixed(1)} s. Tu peux préparer l’attaque.` }
        if (g < 8) return { text: `${name} (${ahead.code}, P${ahead.pos}) devant : environ ${g.toFixed(1)} s.` }
      }
      const age = p.tyre.age * sim.wearScale
      const cliff = age > 16 && p.tyre.c === 'S' || age > 24 && p.tyre.c === 'M' || age > 32
      if ((C.sc.active || C.vsc) && cliff && p.laps < sim.laps - 1 && this.toldBox !== p.laps && cool('boxsc', 30)) {
        this.toldBox = p.laps
        return { text: C.sc.active ? 'Safety Car : fenêtre d’arrêt, mais confirme que tu veux rentrer et que l’accès est sûr.' : 'VSC : fenêtre d’arrêt; décide si tes pneus justifient de t’arrêter.', critical: true }
      }
      // météo (phase 16) : même logique que le conseil de la capsule pneus (prévision ≈ 1 tour, sinon état de la piste)
      const slk = p.tyre.c === 'S' || p.tyre.c === 'M' || p.tyre.c === 'H', fc = sim.forecast(110), fcL = sim.forecast(260), w = sim.wetness()
      if (slk && w < 0.2 && fc > 6 && cool('rainSoon', 90)) return { text: fc > 16 ? 'Gros orage dans un tour. Prépare-toi à rentrer : on part sur pluie ou intermédiaires selon l’eau.' : 'Averse attendue dans un tour. On a les intermédiaires prêts, rentre à mon signal.', critical: true }
      if (slk && w < 0.2 && fc > 0.8 && fc <= 6 && cool('drizzle', 120)) return { text: 'Quelques gouttes annoncées, rien de durable. Reste en slicks.' }
      if (w > 0.35 && slk && cool('rain', 40)) return { text: 'La pluie arrive; évalue le grip avant de décider si tu veux changer de pneus.', critical: true }
      if (p.tyre.c === 'I' && w > 0.85 && cool('wets', 60)) return { text: 'Il y a trop d’eau pour les intermédiaires. Les pneus pluie sont prêts.', critical: true }
      if (w < 0.12 && !slk && fcL > 1.2 && cool('dryHold', 60)) return { text: 'La piste sèche, mais une autre averse arrive. Garde les intermédiaires.' }
      if (w < 0.12 && !slk && cool('dry', 40)) return { text: 'Une ligne sèche se dessine. On repasse en slicks dès que tu peux.' }
      if (p.fuel < 2.2 && p.laps < sim.laps && cool('fuel', 30)) return { text: 'Essence juste. Lève le pied dans les lignes droites.', critical: true }
      if (p.dmg.fw > 0.35 && cool('wing', 50)) return { say: 'script_damage_front', text: 'Aileron avant touché. Si la voiture devient instable, ralentis et arrête-toi dans un endroit sûr; rejoins les stands seulement si tu gardes le contrôle et que la voie est sûre.' }
      if (p.pen >= 5 && cool('pen', 40)) return { text: `Pénalité de ${p.pen} s à purger au prochain arrêt.` }
    }
    return null
  }
}
function carAhead(sim: RaceSim, r: Racer) {
  let best: Racer | null = null, g = 1e9
  for (const o of sim.cars) {
    if (o === r || !sim.onTrack(o)) continue
    const d = sim.road(r.s, o.s)
    if (d > 0 && d < g) { g = d; best = o }
  }
  return best
}
function carBehind(sim: RaceSim, r: Racer) {
  let best: Racer | null = null, g = 1e9
  for (const c of sim.cars) { if (c === r || c.out || c.mode === 'pit' || c.mode === 'garage') continue; const d = sim.road(c.s, r.s); if (d > 0 && d < g) { g = d; best = c } }
  return best && g < 300 ? best : null
}
