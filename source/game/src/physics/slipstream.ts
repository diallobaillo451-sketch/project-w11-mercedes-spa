import { ramp } from './powertrain.ts'

// Longueurs en mètres. Modèle réduit pour des monoplaces 2020, coefficients
// estimés. Les deux déficits n'ont ni la même largeur ni la même décroissance.
export const WAKE_RANGE = 150
const SPACING = 2, SAMPLES = 80

/** Trace en coordonnées de piste. L'abscisse se déroule au passage de la
 * ligne. La position est interpolée tous les 2 m, indépendamment du pas.
 * Un changement de voie affecte d'abord l'air juste derrière la voiture. */
export class WakeTrail {
  private offsets = new Float32Array(SAMPLES)
  private length = 0
  private head = 0
  private residual = 0
  private lastS = 0
  private lastD = 0
  clear() { this.length = 0 }
  record(s: number, d: number, lap: number) {
    let ds = s - this.lastS
    if (ds < -lap * .5) ds += lap
    if (!this.length || ds < -.01 || ds > 12 || Math.abs(d - this.lastD) > 3) {
      this.residual = this.head = 0
      this.offsets[0] = d
      this.length = 1
    } else if (ds > 0) {
      const distance = this.residual + ds
      for (let x = SPACING; x <= distance; x += SPACING) {
        this.head = (this.head + 1) % SAMPLES
        this.offsets[this.head] = this.lastD + (d - this.lastD) * ((x - this.residual) / ds)
        this.length = Math.min(SAMPLES, this.length + 1)
      }
      this.residual = distance % SPACING
    }
    this.lastS = s
    this.lastD = d
  }
  at(gap: number) {
    if (!this.length) return this.lastD
    const x = (gap - this.residual) / SPACING
    if (x < 0) return this.lastD + (this.offsets[this.head] - this.lastD) * gap / this.residual
    const n = Math.min(this.length - 1, Math.floor(x))
    const i = (this.head + SAMPLES - n) % SAMPLES
    if (n === this.length - 1) return this.offsets[i]
    return this.offsets[i] + (this.offsets[(i + SAMPLES - 1) % SAMPLES] - this.offsets[i]) * (x - n)
  }
}

/** tow = fraction de traînée retirée, wash = intensité des turbulences [0,1].
 * Le cumul quadratique borne les effets d'un train de voitures. Les
 * constantes de temps sont exprimées en secondes et non en images. */
export class Slipstream {
  tow = 0
  wash = 0
  gap = 0
  lat = 0
  private pull2 = 0
  private wash2 = 0
  private strongest = 0
  begin() { this.pull2 = this.wash2 = this.strongest = this.gap = this.lat = 0 }
  reset() { this.begin(); this.tow = this.wash = 0 }

  add(gap: number, offset: number, speed: number, leaderSpeed: number, windRight: number, drs: number) {
    if (gap <= 0 || gap >= WAKE_RANGE || speed < 8 || leaderSpeed < 8) return
    // Transport latéral de l'air depuis le passage de la voiture précédente.
    const drift = windRight * Math.min(1.8, gap / leaderSpeed) * .75
    const y = offset + drift
    const width = 1.36 + .018 * gap
    if (Math.abs(y) > 4 * width) return
    const strength = ramp(Math.min(speed, leaderSpeed), 8, 29) * ramp(gap, 0, 1)
      * (1 - ramp(gap, 115, WAKE_RANGE))
    const core = (y / width) ** 2
    const pull = .245 * strength * Math.exp(-gap / 39 - core) * (1 - .18 * drs)
    const wake = strength * Math.exp(-gap / 29 - .72 * core) * (1 - .09 * drs)
    this.pull2 += pull * pull
    this.wash2 += wake * wake
    if (pull > this.strongest) {
      this.strongest = pull
      this.gap = gap
      this.lat = y
    }
  }
  finish(dt: number) {
    const pull = Math.min(.275, Math.sqrt(this.pull2))
    const wake = Math.min(1, Math.sqrt(this.wash2))
    this.tow += (pull - this.tow) * (1 - Math.exp(-dt / .085))
    this.wash += (wake - this.wash) * (1 - Math.exp(-dt / .055))
    if (this.tow < 1e-6 && !pull) this.tow = 0
    if (this.wash < 1e-6 && !wake) this.wash = 0
  }
  // Source explicite des bancs à une seule voiture, en régime établi.
  steady(gap: number, offset: number, speed: number, leaderSpeed: number) {
    this.begin()
    this.add(gap, offset, speed, leaderSpeed, 0, 0)
    this.tow = Math.sqrt(this.pull2)
    this.wash = Math.sqrt(this.wash2)
  }
}
