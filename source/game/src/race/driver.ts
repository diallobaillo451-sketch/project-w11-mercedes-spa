import { aiDifficultyTuning } from './ai-difficulty.ts'
import { Pedals } from './pedals.ts'
import { Pedal } from '../track/racingLine.ts'
import { bitePedal } from './launch.ts'
import { dryKerb, slipWeight } from '../physics/kerb.ts'
import { DRIVING } from './data.ts'
import { GRID_END, LAUNCH_SECONDS, mixedGridTracking, trafficLimit } from './pursuit.ts'
/** Pilote des voitures physiques (IA « hybrides » : modèle Vehicle complet, physique de LEUR équipe).
 *  Base : l'autopilote de calibrage (physics/autopilot.ts, tour de référence validé à Spa) : mêmes lois de direction
 *  (poursuite de trajectoire à regard adaptatif, amortissement du lacet, contre-braquage, pas de braquage au-delà du pic de
 *  dérive) et même modulation freinage / accélérateur, au pas de 60 Hz. Ajouts propres au plateau :
 *   · écart latéral voulu par la direction de course (attaque, défense, céder le passage) LISSÉ en vitesse latérale : la
 *     consigne brute saute de plusieurs mètres, et un coup de volant brutal à 80 m/s = tête-à-queue ;
 *   · vitesse visée 0,25 s plus loin (freinage anticipé), déjà plafonnée par la simulation à ce que la voiture sait tenir ;
 *   · gouverneur d'adhérence : sous-virage, survirage ou sortie de piste → on lève le pied, retour progressif ;
 *   · détection de tête-à-queue, voiture immobilisée, épave → renvoyés à la simulation (drapeaux jaunes, SC, abandon). */
import type { Vehicle, Controls } from '../physics/vehicle.ts'
import type { RaceSim, Racer } from './sim.ts'
import { W11 } from '../physics/params.ts'

export interface DriveCmd { vt: number; vtLook?: number; dT: number; cap?: number }
export type PhysEvent = 'spin' | 'stuck' | 'wreck'

const XP = ((globalThis as any).process?.env ?? {}) as Record<string, string | undefined>   // réglages d'essai (Node uniquement)
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
const fin = (x: number) => (Number.isFinite(x) ? x : 0)
export class AiDriver {
  private pedals=new Pedals()
  readonly debug={x:0,z:0,target:0,actual:0,throttle:0,brake:0,look:0}
  /** incident détecté : lu par HybridBank, transmis à RaceSim.physIncident */
  event: PhysEvent | null = null
  /** cap par rapport à la tangente de piste (rad, > 0 : vers la droite) */
  yaw = 0
  private dev = 0
  private devInit = false
  private bScale = 1
  private gS = 1
  private spinT = 0
  private stuckT = 0
  private beachT = 0
  private idleT = 0
  private side = 0
  private hardB = 0
  private trT = -1
  private offT = 0
  private trT2 = -1

  reset() { this.pedals.reset(); this.event = null; this.yaw = 0; this.dev = 0; this.devInit = false; this.hardB = 0; this.bScale = 1; this.gS = 1; this.spinT = 0; this.stuckT = 0; this.beachT = 0; this.idleT = 0; this.side = 0; this.offT = 0 }

  control(sim: RaceSim, r: Racer, car: Vehicle, cmd: DriveCmd, dt: number): Controls {
    const L = sim.line, T = sim.track, N = sim.N, ds = sim.ds
    const v = Math.max(0, car.forwardSpeed())
    const i = car.trackIdx
    const R = car.R
    const skill=aiDifficultyTuning(sim.difficulty).racecraft
    const age=sim.ctrl.goT<0 ? Infinity : sim.t-sim.ctrl.goT
    const grid=r.mode==='race' && r.laps===0 && age<GRID_END && !sim.ctrl.sc.active && !sim.ctrl.vsc
    const launch=grid && age<LAUNCH_SECONDS
    const k240 = dt * 240 // les gains de l'autopilote sont calés par pas de 240 Hz

    // 1. écart latéral voulu par rapport à la ligne de course, lissé (vitesse latérale limitée)
    const goal = clamp(cmd.dT - L.e[i], -9, 9)
    if (!this.devInit) { this.dev = clamp(car.d - L.e[i], -9, 9); this.devInit = true }
    // essai YLD : 1er virage du 1er tour, au freinage, on garde sa ligne (pas de changement de couloir = pas de plongeon)
    const yld = !!XP.YLD && r.laps === 0 && r.dist < +(XP.YLDD ?? 900)
    const rate = (1.0 + 0.03 * v) * (yld && (cmd.vtLook ?? cmd.vt) < v - 2 ? +(XP.YLDR ?? 0.3) : 1)
    this.dev += clamp((goal - this.dev) * Math.min(1, dt * 3), -rate * dt, rate * dt)

    // 1 b. trafic : voiture la plus proche devant dans mon couloir (freinage de suivi) et voisine roue dans roue (on s'écarte)
    let leadG = 1e9, leadV = 0, push = 0, alongV = 1e9
    let merging = 0
    for (const o of sim.cars) {
      if (o === r || !sim.onTrack(o) || o.mode === 'pit' || o.mode === 'garage') continue
      const g = sim.road(r.s, o.s); if (g < -6 || g > (XP.LOOK90 ? 90 : Math.max(90, (v - o.v) * 3.2 + 40))) continue   // voiture lente loin devant (sortie de piste, tête-à-queue) : vue assez tôt pour freiner
      const dd = o.d - car.d, ad = Math.abs(dd)
      // couloir : écart actuel OU écart à l'endroit où j'irai (ma ligne + mon décalage) quand j'arriverai à sa hauteur
      const io = o.idx ?? i, mine = L.e[io % N] + this.dev
      // voiture bien plus lente (accident, retour de piste, épingle bouchée) : couloir élargi, on lève le pied tôt
      const lane = +(XP.LANE ?? 2.1) + Math.min(1.6, Math.max(0, v - o.v - 6) * 0.06)
      // À l'arrêt côte à côte, la ligne idéale peut traverser l'obstacle.
      // Une fois engagé dans le couloir libre, se fier au gabarit et au cap.
      const passingStop = v < 8 && o.v < 3 && g < 9 && ad > 2.65
      if (g > 0 && (ad < lane || (!grid && !passingStop && Math.abs(o.d - mine) < lane)) && g < leadG) { leadG = g; leadV = o.v }
      // de près, dans les virages lents (épingle), l'écart latéral (s, d) trompe : test géométrique dans MON repère (capot vers l'avant)
      if (!XP.NOGEO && Math.abs(g) < 22) {
        const wx = o.wx - car.pos[0], wz = o.wz - car.pos[2], fwd = -(wx * R[6] + wz * R[8]), lat = wx * R[0] + wz * R[2]
        // Watch a staggered rival crossing into our column. Ease the gas
        // before they reach our nose instead of waiting for a full overlap.
        if (launch && fwd>4 && fwd<12 && v>o.v+.25 && Math.abs(lat)>2.25) {
          const across = Math.sign(lat) * ((car.vel[0]-o.hx*o.v)*R[0] + (car.vel[2]-o.hz*o.v)*R[2])
          const space = fwd - .42*(v-o.v)
          if (across>.6 && space<8.5) {
            const overlap = clamp((2.5+.42*across-Math.abs(lat))/1.2,0,1)
            merging = Math.max(merging, overlap * clamp((8.5-space)/2,0,1))
          }
        }
        if (fwd > 2 && Math.abs(lat) < +(XP.GLAT ?? 2.3) && fwd < leadG) { leadG = fwd; const dp = -(o.hx * R[6] + o.hz * R[8]); leadV = o.v * (o.hx || o.hz ? clamp(dp, 0, 1) : 1) }
      }
      if (g > 0 && g < 5.5 && ad >= 1.5 && ad < 3.8 && o.v > 5) alongV = Math.min(alongV, o.v)   // voisin à peine devant, à côté
      if (Math.abs(g) < 5.8 && ad < 2.5) push += -Math.sign(dd || 1) * (2.5 - ad)   // roue dans roue : on garde ~2,5 m d'axe à axe
    }
    if (XP.NOPUSH) push = 0
    this.side += (clamp(push, -2, 2) - this.side) * Math.min(1, dt * 4)
    // 2. direction : poursuite d'un point de la ligne (+ écart), regard raccourci dans les virages serrés
    const baseLook = 5 + v * 0.30
    let curveAhead = 0
    const samples = Math.max(1, Math.ceil(baseLook / 4))
    for (let q = 0; q <= samples; q++) curveAhead = Math.max(curveAhead, Math.abs(L.k[(i + Math.round(q * baseLook / samples / ds)) % N]))
    const look = Math.min(baseLook, 6 + 2.4 / Math.sqrt(Math.max(curveAhead, 0.002)))
    const j = (i + Math.round(look / ds)) % N
    // marge au bord : demi-voie (0,8 m) + pneu + sécurité → les 4 roues restent sur la piste (à 0,9 m, deux roues mordaient l'herbe)
    // Se réserver une marge de sortie en duel rapide ou dans le sillage.
    const reserve = clamp((v - 40) / 23, 0, 1) * clamp((curveAhead * v * v - 4) / 18, 0, 1)
      * Math.min(1, car.mechanics.wake + Math.abs(this.dev) * .22)
    const station=j*ds
    const margin=L.venue==='spa' && station>845 && station<1240 ? 1.68 :
      L.venue==='monza' && station<475 ? 1.9 : 1.35
    // Inside a hairpin the chord to the steering target cuts across the
    // apex. Reserve part of the chord sagitta on the inside only.
    const tight=L.venue==='monza' && ((station>560 && station<710) || (station>1730 && station<1880))
    const deflection=tight?clamp(L.k[j]*look*look*.11,-.94,.94):0
    const edge = XP.EDGE ? +XP.EDGE : margin + .85 * reserve
    const target=L.e[j]+this.dev
    // At low speed a moving racing line can steer a stationary car across its box.
    const straight=grid ? clamp((5-age)/2.8,0,1) : 0
    const left=Math.min(T.wlR[j], T.wl[j]+.15)-edge+Math.min(0,deflection)
    const right=Math.min(T.wrR[j], T.wr[j]+.15)-edge-Math.max(0,deflection)
    let dAbs = clamp(target+(cmd.dT-target)*straight + this.side, -left, right)
    if(L.venue==='silverstone' && v>30){
      // Project lateral motion into the next part of the bend. Bound the
      // correction and keep the tactical offset for side-by-side cars.
      const trend=(car.vel[2]*T.tx[i]-car.vel[0]*T.tz[i])/v
      const predicted=car.d+trend*look
      const pressure=clamp(predicted-clamp(predicted,-left,right),-3,3)
      const drift=clamp((car.d-L.e[i]-this.dev)*.24,-1.2,1.2)
      const mixed=sim.hybridMax<sim.cars.length-1
      const corrected=mixed ? dAbs-(pressure*.5+drift)*(grid?mixedGridTracking(age):1)
                            : dAbs-pressure*.5-drift
      dAbs=clamp(corrected,-left,right)
    }else if(!grid && skill>.5 && r.mode==='race' && !r.err && r.off===null && !r.wantPit &&
        alongV>1e8 && leadG>45 && (car.env?.wetness??0)<.04 && car.wheelsOut===0){
      // Compensate for front tyre slip before reaching the outer edge.
      // Only correct drift away from the turn, so we never straighten a
      // deliberate late apex or steer across the next part of a chicane.
      const drift=car.d-L.e[i]-this.dev
      if(drift*L.k[j]<0 && L.k[i]*L.k[j]>0){
        const weight=skill*clamp((v-34)/19,0,1)*clamp((curveAhead*v*v-10)/20,0,1)
        dAbs=clamp(dAbs-clamp(drift*.34,-.88,.88)*weight,-left,right)
      }
    }
    // Pure pursuit uses the actual chord to the constrained target. The
    // preview measured along the track overestimates this chord in bends.
    const tx=L.x[j]-T.tz[j]*(dAbs-L.e[j])-car.pos[0]
    const tz=L.z[j]+T.tx[j]*(dAbs-L.e[j])-car.pos[2]
    const lx = tx * R[0] + tz * R[2], lz = tx * R[6] + tz * R[8]
    const alpha = Math.atan2(lx, -lz)
    const dist = Math.hypot(lx, lz)
    let delta = Math.atan(2 * W11.wheelbase * Math.sin(alpha) / Math.max(dist, 3))
    const vRef = car.setup.steerAssist >= 2 ? 26 : car.setup.steerAssist >= 1 ? 34 : 1e9
    const lock = W11.steerLock * Math.max(0.11, 1 / (1 + (v * v) / (vRef * vRef)))
    // amortissement du lacet
    const yawDes = -v * 2 * Math.sin(alpha) / Math.max(dist, 3)
    delta += (car.wb[1] - yawDes) * 0.04
    // contre-braquage : aligne les roues avant sur la trajectoire réelle quand l'arrière décroche
    const vr = car.vel[0] * R[0] + car.vel[2] * R[2], vf = -(car.vel[0] * R[6] + car.vel[2] * R[8])
    if (v > 8) delta += Math.atan2(vr, Math.max(vf, 3)) * 0.9
    // pas de braquage au-delà du pic de dérive avant (sinon sous-virage pur)
    const fl = car.wheels[0], fr = car.wheels[1], rl = car.wheels[2], rr = car.wheels[3]
    const aPk = W11.tyre.aPeak, aF = (fl.alpha + fr.alpha) / 2
    const film = car.env?.wetness ?? 0
    const kerb = v > 10 && dryKerb(car.wheels, car.wheelsOut, film)
    const paved = car.wheelsOut === 0 || kerb
    const wl = kerb ? slipWeight(rl.fz, rr.fz) : 1
    const wr = kerb ? slipWeight(rr.fz, rl.fz) : 1
    const aR = (wl * rl.alpha + wr * rr.alpha) / (wl + wr)
    const spinR = Math.max(wl * rl.kappa, wr * rr.kappa)
    const kin = (fl.steer + fr.steer) / 2 + aF
    const aT = aPk * 1.1
    if (v > 12 && Math.sign(delta) === Math.sign(kin + Math.sign(delta) * aT)) {
      const dl = kin + Math.sign(delta) * aT
      if (Math.abs(delta) > Math.abs(dl)) delta = dl
    }
    const steer = clamp(delta / lock, -1, 1)

    // 3. vitesse : consigne de la simulation (0,25 s plus loin), gouverneur d'adhérence, hors piste
    const vCmd = cmd.vtLook ?? cmd.vt
    const latErr = Math.abs(car.d - clamp(L.e[i] + this.dev, -60, 60))
    const slipF = Math.abs(aF) / aPk, slipR = Math.abs(aR) / aPk
    // Missing a geometric apex on a rising profile is not a loss of grip.
    // At expert level keep driving out while the car is stable and has
    // asphalt in reserve. The slip governor and track limits stay active.
    const openingExit = !grid && skill>.5 && paved && film<.04 && vCmd>=cmd.vt-.05 &&
      r.mode==='race' && !r.err && !r.wantPit && leadG>45 && alongV>1e8 &&
      slipF<1 && slipR<.82 && Math.min(T.wl[i]+car.d,T.wr[i]-car.d)>1.4
    const driftLimit = 1.8 + (openingExit ? .8 * skill : 0)
    const trouble = Math.max(0, slipF - 1.3) * 0.8 + Math.max(0, slipR - 1.2) * 1.2 + Math.max(0, latErr - driftLimit) * 0.25
    if (trouble > 0 && v > 15) { const clean = leadG > 60 && alongV > 1e8; this.gS = Math.max(clean ? +(XP.GSF ?? 0.8) : 0.8, this.gS - trouble * dt * 1.5 * (clean ? +(XP.GSK ?? 1) : 1)) }
    // retour du gouverneur : lent en courbe (là où l'on a décroché), rapide en ligne droite où il n'y a rien à perdre
    else this.gS = Math.min(1, this.gS + dt * (XP.GSLOW ? 0.05 : curveAhead < 0.0025 ? 0.5 : +(XP.GSR ?? (.05+.18*skill))))
    const corner=this.pedals.cornerLimit(Math.max(slipF,slipR),curveAhead*v*v,dt)
    let vt = vCmd * Math.min(this.gS,corner)
    vt *= 1 - .04 * reserve
    if (film > .55 && vCmd > 45) {
      const wetSpeed = clamp((film - .55) / .85, 0, 1) * clamp((vCmd - 45) / 20, 0, 1)
      const corner = clamp((vCmd * vCmd * curveAhead - 4) / 14, 0, 1)
      const traffic = clamp(1 - leadG / 65, 0, 1)
      vt *= 1 - wetSpeed * corner * (.08 + .04 * traffic + .02 * Math.min(2, latErr))
    }
    // hors trajectoire en courbe : rayon effectif plus court (ou ligne plus longue) → vitesse de virage réduite (≈ √(1 − k·écart))
    if (!XP.NOCURVE) { const off = Math.abs(this.dev + this.side); if (off > 0.8) vt *= Math.sqrt(Math.max(0.55, 1 - curveAhead * (off - 0.8) * 1.1)) }
    // freinage à deux de front : celui qui est un peu derrière cède et se range derrière (pas de plongeon à l'aveugle)
    if (!XP.NOCEDE && alongV < 1e8 && vCmd < v - 2) vt = Math.min(vt, alongV * 0.97)
    // essai YLD : à deux de front au 1er virage, celui qui est à peine derrière cède franchement (même hors freinage)
    if (yld && alongV < 1e8) vt = Math.min(vt, alongV * +(XP.YLDK ?? 0.9))
    // Same headway model as the speed planner.
    if (leadG < 1e8 && !XP.NOFOLLOW) {
      const limit=trafficLimit(v,leadV,leadG,skill,Math.min(1,film),launch)
      vt=Math.min(vt,limit)
      // Brake for actual closure, not merely a small headway behind an
      // accelerating rival. The reference profile handles common braking zones.
      const spare=Math.max(.35,leadG-6.15),closing=v-leadV
      if(closing>1.2 && (closing*.5>spare || limit<v-2)){
        const need=(v*v-leadV*leadV)/(2*spare)
        if(need>7)this.hardB=Math.min(1,need/(21+.23*v))
      }
    }
    // file du 1er tour dans une épingle : sans voisin à côté et sans chevauchement, la voiture qui suit garde au moins la vitesse
    // de celle de devant (bornée à la vitesse de virage) au lieu de freiner un peu plus qu'elle → la file roule au lieu de s'arrêter
    if (r.laps === 0 && alongV > 1e8 && leadG < 24 && leadG > 8.5 && v < 22 && leadV > v && car.wheelsOut === 0) vt = Math.max(vt, Math.min(vCmd, leadV * +(XP.CF ?? .94)))
    if (car.wheelsOut >= 2 && !kerb && vCmd < v - 3 && !XP.NOOUTB) vt *= 0.9
    // 3-4 roues hors piste : on ralentit jusqu'à ~90 km/h puis on rejoint (avant : min(45, v − 3) recalculé à chaque pas → spirale jusqu'à 50 km/h)
    // roues hors piste : passage bref (vibreur extérieur, dégagement en haut du Raidillon) ≠ vraie sortie → plafond seulement après OFFT s
    this.offT = car.wheelsOut >= 3 ? this.offT + dt : 0
    if (car.wheelsOut >= 3 && this.offT > +(XP.OFFT ?? 0)) vt = Math.min(vt, XP.OUTOLD ? Math.max(14, Math.min(45, v - 3)) : Math.min(45, Math.max(25, v - 3)))
    if (XP.TRACE && XP.TRACE.includes(r.code) && ((sim.t * 2) | 0) !== this.trT) { this.trT = (sim.t * 2) | 0; console.log('TR', r.code, sim.t.toFixed(1), 's', r.s.toFixed(0), 'v', (v * 3.6).toFixed(0), 'cmd', (vCmd * 3.6).toFixed(0), 'vt', (vt * 3.6).toFixed(0), 'gS', this.gS.toFixed(2), 'lead', leadG < 1e8 ? leadG.toFixed(1) + '/' + (leadV * 3.6).toFixed(0) : '-', 'along', alongV < 1e8 ? (alongV * 3.6).toFixed(0) : '-', 'dev', this.dev.toFixed(1), 'side', this.side.toFixed(1), 'out', car.wheelsOut, 'gear', car.gear, 'mode', r.mode, r.err?.kind ?? '') }
    // Correct on measured wheel slip, not an increase in grip. Experienced
    // drivers can release brakes sooner when the front wheels recover.
    const precision = skill * r.sk.craft
    const cleanFast=skill>.5 && v>48 && film<.04 && paved && latErr<.85 &&
      slipF<.87 && slipR<.72 && leadG>Math.max(28,v*.64) && alongV>1e8 && !r.err &&
      this.gS>.985 && r.mode==='race' && !sim.ctrl.vsc && !sim.ctrl.sc.active && !sim.ctrl.yellowAt(r.s)
    // Keep power through shallow bends only when the future profile is
    // level or rising. The driver still lifts if the tyres approach the limit.
    const style=DRIVING[r.id]
    const exit=sim.corners.release[i]
    const pro=clamp((sim.difficulty-100)*.1,0,1)
    const headroom=cleanFast && vCmd>=cmd.vt-.05 && !r.wantPit && !r.manage && corner>.98 ?
      precision*(.62+pro*clamp((v-48)/15,0,1)*clamp((34-curveAhead*v*v)/20,0,1)*
        (1+1.25*clamp((.85-Math.max(slipF,slipR))/.35,0,1))) : 0
    vt+=headroom
    const err = vt - v
    // Anticipate throttle response as steering unwinds. Only feed forward
    // a rising target in clean air, never a braking or neutralised sector.
    const recover=(exit>0 || pro>0) && skill>0 && v>15 && film<.04 && paved &&
      latErr<.82 && slipF<.8 && slipR<.66 && leadG>Math.max(28,v*.64) && alongV>1e8 &&
      !r.err && !r.manage && !r.wantPit && !grid && this.gS>.985 && corner>.98 &&
      (r.mode==='race'||r.mode==='push') && !sim.ctrl.vsc && !sim.ctrl.sc.active &&
      !sim.ctrl.yellowAt(r.s) && vCmd>=cmd.vt-.05 && err>=-.12
    const acceleration=recover?clamp(r.prof.v[(i+Math.max(1,Math.round(v*(.19+.13*pro)/ds)))%N]-r.prof.v[i],0,1.3+.85*pro):0
    const feed=acceleration*Math.max(exit,pro*.85)*skill*(style?.pickup??r.sk.craft)
    const u=this.pedals.demand(v,err+feed,dt,+(XP.BKG ?? (.16+(film<.04 ? .026*precision : 0))),
      this.bScale<.97 || this.hardB>0 || slipR>1 || launch || spinR>W11.tyre.kPeak)
    let throttle = Math.max(0,u), brake = Math.max(0,-u)
    if (r.mode === 'spun' || r.err?.kind === 'launch') {throttle=0;brake=1}
    else if (launch && film<.04 && err>1 && slipR<.55 && v<47) throttle = 1
    else if (cleanFast && err>.1 && headroom>0) throttle=1
    // Small corrections in a measured lift / flat section need only drag.
    // Never suppress an approaching braking zone, traffic or emergency input.
    if(cleanFast && L.road && brake>0 && brake<.11 && err>-.7 && vCmd>=cmd.vt-.05 &&
       L.road.pace[i]>=v-.7 && (L.road.pedal[i]===Pedal.lift || L.road.pedal[i]===Pedal.flat) &&
       r.prof.v[(i+Math.round(v*.35/ds))%N]>=v-.7) brake=0
    if(throttle>0)brake=0
    if (this.hardB > 0) { throttle = 0; brake = Math.max(brake, this.hardB); this.hardB = 0 }   // freinage d'urgence derrière une voiture
    // modulation pilote : pas de blocage et budget d'adhérence combiné en courbe
    // L'ABS module déjà les roues séparément. Éviter de vider tout le
    // circuit de freinage pour une roue intérieure presque délestée.
    const frontLoad = Math.max(1, fl.fz + fr.fz)
    const kF = car.setup.abs
      ? Math.max(-fl.kappa * Math.min(1, 2 * fl.fz / frontLoad), -fr.kappa * Math.min(1, 2 * fr.fz / frontLoad))
      : Math.max(-fl.kappa, -fr.kappa)
    if (brake > 0 && kF > W11.tyre.kPeak * 0.85) this.bScale = Math.max(0.35, this.bScale - 0.01 * k240 * (kF / (W11.tyre.kPeak * 0.85)))
    else this.bScale = Math.min(1, this.bScale + (.015 + precision*.007) * k240)
    const lat = Math.min(1, slipF)
    // A heavily loaded front wheel can trip both the pedal governor
    // and the per-wheel ABS. When the queue is compressing, let the ABS
    // work rather than carrying a stale global release into the next car.
    const closingPack = car.setup.abs && film<.04 && paved && leadG<Math.max(28,v*.72) &&
      v-leadV>3 && err < -4 && brake>.5
    const urgency = closingPack ? clamp((-err-4)/5,0,1) : 0
    brake *= Math.max(this.bScale,.78*urgency) *
      Math.sqrt(Math.max(.08+.42*urgency, 1 - lat * lat * 0.9))
    const latR = Math.min(1, slipR)
    // hors trajectoire : on ne réaccélère pas tant que l'écart n'est pas résorbé
    if (latErr > 1.2 && lat > 0.8) {
      // En repartant dans le gravier, le braquage gonfle l'angle de
      // dérive à très basse vitesse. Laisser passer le couple de démarrage.
      const restart = car.wheelsOut >= 2 && leadG > 12 ? .22 * clamp(1 - v / 7, 0, 1) : 0
      throttle = Math.min(throttle, Math.max(0.15 + restart, 0.6 - 0.08 * latErr))
    }
    // dérive arrière : on dose l'accélérateur ; à très basse vitesse l'angle de dérive n'a plus de sens (épingle bouchée, voiture qui repart)
    { const tc0 = +(XP.TCM ?? (film<.04 && latErr<.8 ? .6+.16*precision : .6)); if (latR > tc0 && (v > 10 || XP.LOWOLD)) throttle *= Math.max(0.3, 1 - (latR - tc0) * 1.5) }
    // The vehicle already cuts wheelspin. Avoid a second torque cut on a
    // straight dry launch, and recover sooner from a clean high-speed bend.
    if (v > 6 && throttle > 0 && !(launch && film<.04 && latR<.55 && car.setup.tc>0)) {
      const slip = spinR / W11.tyre.kPeak
      const reserve = Math.sqrt(Math.max(.12, 1-latR*latR))
      const excess = Math.max(0, slip - reserve*(.95+.12*precision))
      throttle *= 1 - Math.min(.72, excess*(.19+.13*precision))
    }
    // Smooth rear torque demand on a wet track, especially before the first tyre change.
    if (film > .04 && throttle > 0) {
      const slick = rl.tyre.kind === 'slick'
      const rain = Math.min(1, (film - .04) / .46)
      const spin = Math.max(0, Math.max(rl.kappa, rr.kappa) / W11.tyre.kPeak - .65)
      const load = Math.min(1, latR + Math.max(0, 1 - v / 55))
      throttle *= 1 - rain * Math.min(.82, load * (slick ? .58 : .32) + .38 * spin)
    }
    if (r.mode === 'out' || r.mode === 'cool' || r.mode === 'in') throttle = Math.min(throttle, 0.6)
    throttle=this.pedals.apply(throttle,dt,!launch && v>9 && (latR>.45 || lat>.55 || film>.04),film)
    if (launch && !W11.isGT && v < 29) {
      // Meter the torque before the first spin. Poorer starts overshoot
      // the bite point, which costs time through the ordinary vehicle TC.
      const bite = bitePedal(v, film) + (1-skill)*.12
      if (r.err?.kind === 'launch') {
        throttle = r.err.t < 1 ? bite : 0
        brake = 1
      } else throttle = Math.min(throttle, bite)
    }
    if (merging>0) throttle *= 1 - .86*merging
    const dbg=this.debug
    dbg.x=car.pos[0]+tx;dbg.z=car.pos[2]+tz;dbg.look=dist
    dbg.target=vt;dbg.actual=v;dbg.throttle=throttle;dbg.brake=brake

    if (XP.TRACE && XP.TRACE.includes(r.code) && this.trT === ((sim.t * 2) | 0) && this.trT2 !== this.trT) { this.trT2 = this.trT; console.log('TR2', r.code, 'thr', throttle.toFixed(2), 'brk', brake.toFixed(2), 'slipF', slipF.toFixed(2), 'slipR', slipR.toFixed(2), 'latErr', latErr.toFixed(1), 'steer', steer.toFixed(2)) }
    // 4. perte de contrôle, immobilisation, épave : la simulation prend le relais
    const fx = -R[6], fz = -R[8], tcx = T.tx[i], tcz = T.tz[i]
    this.yaw = Math.atan2(tcx * fz - tcz * fx, tcx * fx + tcz * fz)
    const D = car.damage
    if (D.wheelOff.some(x => x) || D.suspension.some(x => x > 0.85) || D.floor > 0.8 || D.total > 0.92 || car.flipped > 0.8) this.event = 'wreck'
    else {
      this.spinT = Math.abs(this.yaw) > 1.9 && v < 45 ? this.spinT + dt : Math.max(0, this.spinT - dt)
      this.stuckT = v < 1.5 && vCmd > 10 && r.err?.kind !== 'launch' ? this.stuckT + dt : Math.max(0, this.stuckT - dt)
      // interblocage : immobile > 6 s même consigne nulle (file arrêtée derrière une voiture elle-même bloquée, voitures
      // emmêlées dans l'épingle) → la simulation la reprend (elle redémarre en 1D et peut être dépassée sous drapeau jaune)
      this.idleT = v < 1.5 && r.err?.kind !== 'launch' && sim.ctrl.phase === 'racing' && !sim.ctrl.red && !sim.ctrl.sc.active ? this.idleT + dt : 0
      if (this.spinT > 0.3) { this.event = 'spin'; if (XP.CDBG) console.log('SPIN', r.code, 's', r.s.toFixed(0), 'v', v.toFixed(1), 'lead', leadG < 1e8 ? leadG.toFixed(1) : '-', 'k', L.k[i].toFixed(4), 'gS', this.gS.toFixed(2), 'wet', (car.env?.wetness ?? 0).toFixed(2), 'out', car.wheelsOut, 'dmg', car.damage.total.toFixed(2)) }
      // ensablée : 3-4 roues dehors, elle n'avance plus qu'au pas (patine dans le gravier) → la simulation la dégage
      this.beachT = car.wheelsOut >= 3 && car.speed < 1 ? this.beachT + dt : Math.max(0, this.beachT - dt * 2)
      // A stopped queue behind a spin is not itself a mechanical failure.
      const queued=leadG<12 && leadV<6
      if (this.stuckT > 4 || (this.beachT > 6 && !XP.NOBEACH) || (this.idleT > (queued ? 14 : 6) && !XP.NOIDLE)) this.event = 'stuck'
    }
    return { throttle: fin(Math.max(0, throttle)), brake: fin(brake), steer: fin(steer), drs: !!(r.drs && sim.inZone(r.s)), noReverse: true }
  }
}
