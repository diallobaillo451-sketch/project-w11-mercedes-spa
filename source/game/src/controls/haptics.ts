import type { AudioFrame } from '../audio/audio.ts'

/** https://web3kev.github.io/Brrrowser/#api
 * Omit duration for a transient. Continuous envelopes are in milliseconds. */
interface Pulse { intensity: number; sharpness: number; duration?: number }
interface Output {
  haptic?: (pattern: Pulse[]) => void | boolean | Promise<unknown>
  vibrate?: (pattern: number) => boolean
  getGamepads?: () => (Gamepad | null)[]
}
const unit = (v: number) => Math.min(1, Math.max(0, v))

/** One shared clock. A shift or a strike can pre-empt the road and engine.
 * No background loop, no queued feedback when a frame is late. */
export class DriveHaptics {
  private out: Output
  private hdFailed = false
  private next = 0
  private nextBasic = 0
  private nextPad = 0
  private surge = 0
  private lastLoad = 0
  private lastTime = 0
  private vibrating = false
  private pads = false
  private gain = 0.8
  private engine = 0.65
  constructor(out: Output) { this.out = out }

  configure(enabled: boolean, strength: number, engine: number) {
    this.gain = enabled ? unit(strength) : 0
    this.engine = unit(engine)
    if (!this.gain) this.stop()
  }
  get device() {
    if (!this.gain) return 'Vibrations désactivées'
    if (this.hd) return 'Brrrowser · retour haptique HD'
    if (this.out.vibrate) return 'Vibration standard'
    return 'Vibrations du téléphone indisponibles'
  }
  private get hd() { return !this.hdFailed && typeof this.out.haptic === 'function' }
  private send(force: number, sharpness: number, duration: number, now: number, priority = false, menu = false) {
    const intensity = unit(force * this.gain)
    if (!intensity) return
    if (this.hd) {
      const pulse: Pulse = { intensity, sharpness: unit(sharpness) }
      if (duration) pulse.duration = duration
      try {
        const sent = this.out.haptic!([pulse])
        if (sent !== false) {
          if (sent && typeof sent === 'object') void sent.catch(() => { this.hdFailed = true })
          return
        }
      } catch { /* use the standard API if the native bridge is unavailable */ }
      this.hdFailed = true
    }
    // Standard vibration has no amplitude control. Use short sparse taps.
    if (!this.out.vibrate || (!priority && (now < this.nextBasic || intensity < .12))) return
    this.nextBasic = now + 145
    try {
      this.vibrating = this.out.vibrate(menu ? 7 : Math.round(4 + intensity * (priority ? 37 : 12)))
    } catch { /* blocked by browser policy */ }
  }
  private pad(force: number, sharpness: number, duration: number) {
    try {
      for (const gp of this.out.getGamepads?.() ?? []) {
        const a = gp?.vibrationActuator
        if (!a?.playEffect) continue
        this.pads = true
        const k = unit(force * this.gain)
        void a.playEffect('dual-rumble', { duration, strongMagnitude: k * (1 - .6 * sharpness), weakMagnitude: k * (.25 + .75 * sharpness) }).catch(() => {})
      }
    } catch { /* gamepad not available */ }
  }
  menuTap() { this.send(.24, .73, 0, performance.now(), true, true) }
  test() {
    if (!this.gain) return
    this.send(.9, .8, 0, performance.now(), true)
    this.pad(.9, .8, 85)
  }
  stop() {
    // Core Haptics envelopes expire on their own (at most 86 ms).
    if (this.vibrating) { try { this.out.vibrate?.(0) } catch { /* optional API */ } }
    if (this.pads) {
      try { for (const gp of this.out.getGamepads?.() ?? []) void gp?.vibrationActuator?.reset?.().catch(() => {}) } catch { /* disconnected */ }
    }
    this.vibrating = this.pads = false
    this.next = this.nextBasic = this.nextPad = this.lastTime = this.lastLoad = this.surge = 0
    this.hdFailed = false
  }

  update(a: AudioFrame, idle: number, upshift: number, now: number) {
    if (!this.gain) return
    const rpm = unit((a.rpm - idle) / Math.max(1, upshift - idle))
    const load = unit(a.throttle + Math.max(0, a.ers) * .09)
    const fresh = this.lastTime > 0 && now - this.lastTime < 250
    this.surge = fresh ? Math.max(this.surge * unit(1 - (now - this.lastTime) / 170), unit((load - this.lastLoad) * 1.65)) : 0
    this.lastTime = now
    this.lastLoad = load
    let force: number, sharp: number, gap: number, duration = 0
    const priority = a.impact > 0 || !!a.shift
    if (a.impact > 0) {
      // Soft tyre wall, metal rail, another car, rigid concrete.
      sharp = a.hitKind === 1 ? .17 : a.hitKind === 2 ? .93 : a.hitKind === 5 ? .68 : .51
      force = .32 + .68 * Math.sqrt(unit(a.impact))
      gap = 95 + 95 * unit(a.impact)
      if (a.hitKind === 1) duration = 68
    } else if (a.shift) {
      const down = a.shift < 0
      force = (down ? .52 : .66) + .21 * rpm + .09 * load
      sharp = down ? .46 : .94
      gap = down ? 104 : 78
    } else {
      if (now < this.next) return
      const speed = unit(a.speed / 24)
      const kerb = Math.sqrt(a.kerb) * speed
      const loose = Math.sqrt(a.gravel + .45 * (a.grass ?? 0)) * speed
      const slide = Math.max(a.lock ?? 0, unit((a.slip - 3) / 12), unit(a.scrape)) * speed
      const road = Math.max(kerb, loose, slide * .83)
      // RPM shapes the texture. Applied torque and the onset of throttle
      // drive the envelope. Keep headroom for kerbs and shifts.
      const motor = this.engine * (.075 + .16 * rpm + (.16 + .22 * rpm) * load + .24 * this.surge)
      if (road > .08) {
        force = .58 * road + .48 * motor
        sharp = road === kerb ? .76 : road === loose ? .39 : .88
        gap = road === kerb ? 110 - speed * 54 : 86
        duration = road === loose ? 48 : 0
      } else if (a.limiter && this.engine) {
        force = .69 * this.engine; sharp = .9; gap = 83
      } else {
        if (!this.engine || (a.speed < 1 && load < .03 && rpm < .08)) return
        force = motor
        sharp = .12 + .64 * rpm
        gap = 145 - 73 * rpm - 12 * load
        duration = Math.min(86, Math.round(gap * (.56 + .34 * load)))
      }
    }
    this.surge = 0
    this.next = now + gap
    this.send(force, sharp, duration, now, priority)
    if (priority || now >= this.nextPad) {
      this.pad(force, sharp, Math.min(150, Math.round(Math.max(gap, 95))))
      this.nextPad = now + 90
    }
  }
}

export const haptics = new DriveHaptics(globalThis.navigator ?? {})
