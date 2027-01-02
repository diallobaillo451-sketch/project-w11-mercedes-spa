import type { Controls } from '../physics/vehicle.ts'
import type { Phase } from './control.ts'

const unit = (v: number) => Math.min(1, Math.max(0, v))

/** Pedal ceiling for the existing slipping clutch, speed in m/s.
 * The player and physical AI both have to transmit this through the tyres. */
export function bitePedal(speed: number, film: number) {
  const rain = unit((film - .04) / .46)
  return Math.min(1, .68 - .21 * rain + .48 * unit((speed - 9) / 20) + .21 * rain * unit(speed / 29))
}

export type StartState = 'off' | 'waiting' | 'early' | 'staged' | 'release' | 'lift' | 'go' | 'driving'

/** On the grid only, the brake doubles as the clutch paddle. Inputs are
 * sampled before the automatic grid hold so a held accelerator cannot
 * start the car by itself when the lights go out. */
export class GridLaunch {
  state: StartState = 'off'
  reactionMs = 0
  private elapsed = 0
  private prepared = false
  private heldGas = false
  private readonly out: Controls = { throttle: 0, brake: 0, steer: 0 }

  get prompt(): StartState {
    return this.state === 'driving' && this.elapsed > 1.4 ? 'off' : this.state
  }

  reset() {
    this.state = 'off'
    this.elapsed = this.reactionMs = 0
    this.prepared = this.heldGas = false
  }

  apply(raw: Controls, phase: Phase, speed: number, film: number, dt: number): Controls {
    if ((phase !== 'lights' && phase !== 'racing') ||
        (this.state !== 'driving' && Math.abs(speed) > 3)) {
      this.reset()
      return raw
    }
    if (phase === 'racing' && this.state === 'off') return raw
    const c = Object.assign(this.out, raw)
    const clutch = raw.brake >= .12
    const gas = raw.throttle > .05
    const limit = bitePedal(speed, film)
    c.noReverse = true
    if (phase === 'lights') {
      this.elapsed = this.reactionMs = 0
      this.heldGas = gas
      this.prepared = clutch && gas
      this.state = this.prepared ? 'staged' : gas ? 'early' : 'waiting'
      c.shiftUp = c.shiftDown = false
      c.throttle = this.prepared ? Math.min(raw.throttle, limit) : 0
      c.brake = 1
      return c
    }
    if (this.state !== 'driving') {
      if (!gas) this.heldGas = this.prepared = false
      if (this.prepared && clutch) this.state = 'release'
      else if (this.heldGas && !this.prepared) this.state = 'lift'
      else if (clutch || !gas) this.state = 'go'
      else {
        this.state = 'driving'
        this.reactionMs = Math.round(this.elapsed * 1000)
      }
      if (this.state !== 'driving') {
        this.elapsed += dt
        c.shiftUp = c.shiftDown = false
        c.brake = 1
        c.throttle = this.prepared ? Math.min(raw.throttle, limit) : 0
        return c
      }
      this.elapsed = 0
    }
    this.elapsed += dt
    if (this.prepared) c.throttle = Math.min(raw.throttle, limit)
    if (clutch || !gas || speed >= 29 || this.elapsed >= 3.5) this.reset()
    return c
  }
}
