import { W11 } from './params.ts'
import { engineBrakeTorque, fuelFlowMax, icePower, ramp, throttleMap } from './powertrain.ts'
import type { Vehicle, Wheel } from './vehicle.ts'

// Variables d'état propres à chaque monoplace. Couples en N·m, puissances en W,
// températures en °C. Les constantes transitoires sont des estimations.
export class Mechanics {
  boost = 0
  // GT: normalised shaft speed and air recirculated on a real pedal lift.
  turboSpeed = 0
  bypass = 0
  private lastPedal = 0
  iceW = 0
  fuelKgS = 0
  clutch = 0
  clutchT = 85
  diffT = 85
  diffTorque = 0
  diffLock = 0
  private diffLoaded = false
  regenTorque = 0 // par roue arrière, côté roue
  bias = 0
  frontLoad = 0
  rearLoad = 0
  wake = 0
  tow = 0

  place(speed: number) {
    this.boost = .75 * ramp(speed, 5, 50)
    this.turboSpeed = this.boost
    this.bypass = this.lastPedal = 0
    this.clutch = ramp(speed, 0, 20)
    this.iceW = this.fuelKgS = this.diffTorque = this.regenTorque = 0
    this.frontLoad = this.rearLoad = this.wake = this.tow = 0
    this.bias = W11.brakeBias
    this.diffLoaded = false
    this.diffLock = 0
  }

  /** Moteur, embrayage et coupure de boîte. Le limiteur agit en amont du
   * débit et du déploiement. Le patinage dissipe la différence de puissance. */
  crank(v: Vehicle, dt: number, gas: number, brake: number, speed: number,
        rpm: number, wheelRpm: number, cut: number) {
    const gt = W11.isGT, load = v.limiter || gas <= .01 || (v.fuel <= 0 && (!gt || v.consumeFuel)) ? 0 : gas
    const unloaded = v.gear === 0 || (brake > .7 && Math.abs(speed) < 1 && v.gear === 1)
    let fill: number
    if (gt) {
      // The dyno curve already includes both turbos. Only subtract the
      // temporarily missing charge. A shift cuts combustion, not the pedal.
      const flow = ramp(rpm, 1550, 4150)
      const target = load * (.12 + .88 * flow) * (unloaded ? .18 : 1)
      const drive = target * (.55 + .45 * cut)
      const tau = drive > this.turboSpeed ? W11.spoolTime * (1.55 - .8 * flow) : .43
      this.turboSpeed += (drive - this.turboSpeed) * (1 - Math.exp(-dt / tau))
      const pressure = Math.min(target, this.turboSpeed)
      const release = Math.max(0, this.lastPedal - gas) * this.boost
      this.bypass = Math.min(1, this.bypass * Math.exp(-dt / .085) + release)
      this.lastPedal = gas
      this.boost += (pressure - this.boost) * (1 - Math.exp(-dt / (pressure > this.boost ? .049 : .033)))
      fill = 1 - .34 * Math.max(0, target - this.boost)
    } else {
      const target = load * (.65 + .35 * ramp(rpm, 4000, 9000)) * (v.gear === 0 ? .25 : 1)
      const tau = target > this.boost ? W11.spoolTime : .32
      this.boost += (target - this.boost) * (1 - Math.exp(-dt / tau))
      fill = 1 - .29 * Math.max(0, target - this.boost)
    }
    // Régulation de l'embrayage au départ. La capacité remonte une fois
    // les arbres synchronisés. Pas de couple entre la boîte et le point mort.
    const bite = 1 - .36 * ramp(this.clutchT, 360, 600)
    const targetClutch = unloaded || (gas <= .02 && wheelRpm < W11.rpmIdle * 1.15)
      ? 0 : v.clutchSlip ? Math.min(1, .53 + .47 * wheelRpm / rpm) * bite : 1
    this.clutch = gt ? (unloaded ? 0 : Math.min(bite, this.clutch + dt * 16)) : Math.min(targetClutch, this.clutch + dt * 10)
    const coupling = cut * this.clutch
    const omega = rpm * Math.PI / 30
    const air = v.env ? Math.pow(v.env.rho / W11.rho, W11.airExp) : 1
    const requested = icePower(rpm, load, v.setup.engineMode) * air * (1 - .12 * v.heatDerate) * fill
    // Moteur débrayé aux feux ou au point mort. Le maintien du régime
    // consomme du carburant sans échauffer les disques ni débiter la batterie.
    const flow = unloaded ? .00036 + .0021 * load
      : gt ? Math.min(requested * cut / (W11.fuelLHV * W11.fuelEff), W11.fuelFlowCap)
      : fuelFlowMax(rpm) / 3600 * throttleMap(load) * fill * coupling * (v.setup.engineMode === 'save' ? .93 : 1)
    const supply = (gt && !v.consumeFuel) || flow === 0 ? 1 : Math.min(1, Math.max(0, v.fuel) / (dt * flow))
    this.fuelKgS = flow * supply
    if (v.consumeFuel) v.fuel = supply < 1 ? 0 : Math.max(0, v.fuel - this.fuelKgS * dt)
    this.iceW = requested * coupling * supply
    const motorW = v.ers.deploy(load, rpm, speed, dt,
      v.gear > 0 && brake <= .02 && !v.pitLim ? coupling * supply : 0, this.boost * coupling * supply)
    let tq = (this.iceW + motorW) / omega
    if (!v.limiter && wheelRpm >= W11.rpmIdle * 1.15) {
      const overrun = gt ? 1 - ramp(load, .005, .085) : 1 - ramp(load, .005, .125)
      tq += engineBrakeTorque(rpm) * coupling * overrun * (gt ? 1 : v.setup.coast*.01)
    }
    const heat = Math.max(0, tq * (rpm - wheelRpm) * Math.PI / 30)
    this.clutchT += dt * (heat / 2250 - (this.clutchT - v.airT - 50) * (.028 + .0005 * speed))
    return tq
  }

  /** Brake-by-wire. Les deux roues partagent un générateur. Le côté qui
   * accepte le moins de freinage borne sa consigne. Les disques complètent. */
  brakes(v: Vehicle, pedal: number, axle: number, ratio: number, rearOmega: number,
         speed: number, dt: number) {
    const fl = v.wheels[0], fr = v.wheels[1], rl = v.wheels[2], rr = v.wheels[3]
    const gt = W11.isGT
    const demand = pedal * (W11.brakeTorqueF + W11.brakeTorqueR) * (gt ? 1 : v.setup.brakePower*.01)
    this.bias = v.setup.brakeBias - (gt ? 0 : v.setup.migration*.01 * (1 - ramp(pedal, .12, .9)))
    const front = Math.min(demand * this.bias, W11.brakeTorqueF * 1.25)
    const rear = Math.min(demand * (1 - this.bias), W11.brakeTorqueR * 1.4)
    const eb = Math.max(0, -axle / 2)
    const left = Math.max(0, rear * rl.absF - eb)
    const right = Math.max(0, rear * rr.absF - eb)
    let regen = 0
    if (!gt && v.gear > 0 && speed > 5 && rearOmega > 0 && v.throttleApplied <= .01 &&
        rl.omega > 0 && rr.omega > 0 && rl.contact && rr.contact &&
        !(v.damageMode === 'real' && (v.damage.wheelOff[2] || v.damage.wheelOff[3]))) {
      const liftW = v.ers.mode === 'charge' ? 60000 : 25000
      const request = pedal > 0 ? Math.min(left, right) : liftW * ramp(speed, 12, 24) / (2 * rearOmega)
      const accept = (1 - v.ebCut) * ramp(rearOmega * ratio * 30 / Math.PI, W11.rpmIdle, 5800)
      const ceiling = Math.min(W11.mgukTorque * ratio, v.ers.harvestLimit(dt) / rearOmega) / (2 * W11.driveEff)
      regen = Math.min(request, ceiling) * accept
    }
    this.regenTorque = regen
    disc(fl, front * fl.absF, 0)
    disc(fr, front * fr.absF, 0)
    disc(rl, gt ? Math.max(0, rear - eb) * rl.absF : left - regen, regen)
    disc(rr, gt ? Math.max(0, rear - eb) * rr.absF : right - regen, regen)
  }

  /** Embrayages du différentiel. L'impulsion est bornée à la synchronisation
   * des arbres. Le travail de glissement perdu se transforme en chaleur. */
  differential(v: Vehicle, dt: number, gas: number, axle: number) {
    const l = v.wheels[2], r = v.wheels[3], setup = v.setup
    const drive = ramp(gas, .015, .24)
    const command = setup.diffOff + drive * (setup.diffOn - setup.diffOff)
    // L'actionneur hydraulique ne peut pas passer instantanément d'une
    // consigne à l'autre. Montée en pression et détente distinctes (E).
    if (!this.diffLoaded) { this.diffLock = command; this.diffLoaded = true }
    else if(command!==this.diffLock) this.diffLock += (command - this.diffLock) *
      (1 - Math.exp(-dt / (command > this.diffLock ? .052 : .032)))
    const lock = this.diffLock
    const clamp = setup.preload + lock * (.78 * Math.abs(axle) + (1 - drive) * (790 + this.regenTorque))
    const capacity = W11.isGT
      ? 120 + (gas > .05 ? setup.diffOn : setup.diffOff) * (.9 * Math.abs(axle) + (gas <= .05 ? 900 : 0))
      : clamp * (1 - .3 * ramp(this.diffT, 145, 195))
    const dw = l.omega - r.omega, inertia = l.I * r.I / (l.I + r.I)
    const impulse = Math.max(-capacity * dt, Math.min(capacity * dt, dw * inertia))
    l.omega -= impulse / l.I
    r.omega += impulse / r.I
    this.diffTorque = impulse / dt
    const heat = impulse * (dw - .5 * impulse / inertia)
    this.diffT += heat / 8000 - dt * (this.diffT - v.airT - 55) * (.012 + .00045 * v.speed)
  }
}

function disc(w: Wheel, hydraulic: number, electric: number) {
  const t = w.brakeT
  const fade = t < W11.brakeOptLo ? .72 + .28 * Math.max(0, t - 100) / (W11.brakeOptLo - 100)
    : t > W11.brakeFadeT ? Math.max(.55, 1 - (t - W11.brakeFadeT) / 600) : 1
  w.discTq = Math.max(0, hydraulic) * fade
  w.brakeTq = w.discTq + electric
  w.omegaStart = w.omega
}
