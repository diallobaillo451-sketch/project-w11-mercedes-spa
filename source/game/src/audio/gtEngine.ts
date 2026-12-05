/**
 * Moteur sonore de la GT : synthèse Engine_Sim (V6 twin-turbo « v6tt », sans échantillon) pilotée par la physique du jeu.
 *
 * Engine_Sim simule le groupe motopropulseur (moteur, embrayage, boîte, jeu de transmission, turbos, soupape de décharge) mais ici
 * la vitesse des roues motrices vient de vehicle.ts (setExternalWheelSpeed) : le régime entendu est donc celui de la voiture,
 * pas celui d'une seconde simulation. Les rapports de boîte et le rayon des roues sont ceux de la voiture (powertrain.ts / W11).
 */
import { GEAR_RATIOS } from '../physics/powertrain.ts'
import { W11 } from '../physics/params.ts'
import type { EngineSim } from './enginesim/engine-sim.js'

export interface GtEngineFrame { throttle: number; brake: number; gear: number; wheelW: number }

/** niveau de sortie : le V6 de synthèse sortait ≈ 8 dB sous les boucles F1 sur le bus moteur (RMS ≈ 0,03 contre ≈ 0,07 mesurés dans le jeu) */
const GT_OUT_GAIN = 2

export class GtEngine {
  private sim: EngineSim | null = null
  private out: GainNode | null = null
  private gear = 0
  ready = false
  /** charge Engine_Sim à la demande (chunk séparé) et branche sa sortie sur le bus moteur du jeu */
  async start(ctx: BaseAudioContext, dest: AudioNode) {
    const { EngineSim } = await import('./enginesim/engine-sim.js')
    const fd = 3.8 // rapport final fictif : seul le produit final × rapport compte (identique à GEAR_RATIOS)
    const vehicle = {
      label: 'GT3', mass: W11.massMin + W11.fuelQuali, wheelRadius: W11.wheelRadiusR, finalDrive: fd,
      gearRatios: GEAR_RATIOS.map(g => g / fd), dragArea: W11.CdA, rollingResistance: 0.012, brakeForce: 15000,
      gearbox: 'dct', shiftTimeMs: 60, gearTeeth: [41, 35, 30, 26, 23, 20, 18].slice(0, GEAR_RATIOS.length), // dct : lancement et passages sans pilotage d'embrayage
    }
    const out = ctx.createGain(); out.gain.value = GT_OUT_GAIN; out.connect(dest); this.out = out
    const sim = new EngineSim(ctx, { engine: 'v6tt', vehicle: 'supercar', turbo: true, gearing: 'stock', destination: out })
    sim.profile.idleRpm = W11.rpmIdle; sim.profile.redlineRpm = W11.rpmMax // limiteur et ralenti de la voiture
    sim.setVehicleProfile(vehicle)
    sim.setAutoShift(false) // les rapports viennent de la physique du jeu
    await sim.start()
    this.sim = sim; this.ready = true
  }
  update(f: GtEngineFrame, dt: number) {
    const s = this.sim
    if (!s) return
    s.setThrottle(f.throttle); s.setBrake(f.brake)
    if (f.gear > 0 && f.gear !== this.gear) { if (s.setGear(f.gear) !== false) this.gear = f.gear }
    s.setExternalWheelSpeed(f.wheelW)
    s.update(dt)
  }
  dispose() { try { this.sim?.stop(); this.sim?.dispose(); this.out?.disconnect() } catch { /* déjà arrêté */ } this.sim = null; this.out = null; this.ready = false }
}
