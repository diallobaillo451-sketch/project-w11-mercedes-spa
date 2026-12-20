import assert from 'node:assert/strict'
import { DriveHaptics } from '../src/controls/haptics.ts'
import type { AudioFrame } from '../src/audio/audio.ts'

const frame: AudioFrame = {
  rpm: 5200, throttle: .3, speed: 30, slip: 0, kerb: 0, gravel: 0, scrape: 0,
  impact: 0, shift: 0, gear: 3, limiter: false, ers: 0, inside: true, pan: 0, dist: 1, radialV: 0,
}
const pulses: { intensity: number; sharpness: number; duration?: number }[] = []
const basic: number[] = []
const hd = new DriveHaptics({
  haptic: ([p]) => { pulses.push(p) },
  vibrate: ms => { basic.push(ms); return true },
})
const step = (ms: number, patch: Partial<AudioFrame> = {}) => hd.update({ ...frame, ...patch }, 4000, 12150, ms)
step(10, { throttle: 0, speed: 0, rpm: 4000 })
assert.equal(pulses.length, 0)
step(100)
step(300, { rpm: 11600 })
step(500, { rpm: 11600, throttle: 1 })
assert.ok(pulses[1].sharpness > pulses[0].sharpness)
assert.ok(pulses[1].intensity > pulses[0].intensity)
assert.ok(pulses[2].intensity > pulses[1].intensity)
assert.ok(pulses[2].duration! < pulses[0].duration!)
step(501, { shift: 1 })
step(511)
assert.equal(pulses.length, 4)
step(625, { shift: -1 })
assert.ok(pulses[3].sharpness > pulses[4].sharpness)
assert.equal(pulses[3].duration, undefined)
step(632, { impact: 1, hitKind: 1 })
step(670, { kerb: .5 })
assert.equal(pulses.length, 6)
step(862, { impact: .6, hitKind: 2 })
assert.ok(pulses[6].sharpness > pulses[5].sharpness)
assert.ok(pulses[6].intensity < pulses[5].intensity)
assert.equal(basic.length, 0)
hd.configure(true, .8, 0)
step(1110)
assert.equal(pulses.length, 7)
step(1210, { lock: 1 })
step(1320, { kerb: .5 })
step(1440, { gravel: 1 })
assert.equal(pulses.length, 10)
hd.configure(false, .8, .65)
hd.menuTap(); hd.test(); step(1600, { impact: 1 })
assert.equal(pulses.length, 10)
hd.configure(true, 1, 1)
for (let t = 0; t < 1000; t += 4) step(t, { rpm: 12200, throttle: 1 })
assert.ok(pulses.length - 10 <= 17)
assert.ok(pulses.every(p => p.intensity > 0 && p.intensity <= 1 && p.sharpness >= 0 && p.sharpness <= 1 && (!p.duration || p.duration <= 86)))

const fallback = new DriveHaptics({
  haptic() { throw Error('Bridge unavailable') },
  vibrate(ms) { basic.push(ms); return true },
})
fallback.update({ ...frame, shift: 1 }, 4000, 12150, 0)
fallback.stop()
assert.ok(basic[0] > 0)
assert.equal(basic[1], 0)
console.log('OK · engine, shifts, collisions, kerbs, grip, mute, cadence and fallback')
