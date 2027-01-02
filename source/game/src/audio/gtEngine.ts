/** 296 GT3. The simulation owns the crank, turbo and gearbox. The audio graph
 * only synthesises their sound. No second clutch, wheel-speed RPM or MGU-H. */
export interface GtEngineFrame {
  rpm: number
  throttle: number
  gear: number
  wheelW: number
  boost: number
  turboSpeed: number
  bypass: number
  cockpit: boolean
  doppler: number
}

const unit = (v: number) => Math.min(1, Math.max(0, v))
const teeth = [0, 41, 35, 30, 26, 23, 20]

/** One 720° cycle. Six evenly spaced exhaust events; the two manifolds
 * arrive with slightly different gain and delay. Native PeriodicWave uses
 * band-limited tables, so the top end doesn't fold back into the low mids. */
function pulseTrain(ctx: BaseAudioContext, open: boolean) {
  const re = new Float32Array(121), im = new Float32Array(121)
  const cylinders = [1, .84, .96, .8, 1.04, .88]
  for (let n = 1; n < re.length; n++) {
    const envelope = Math.exp(-n / (open ? 41 : 14)) * (n < 3 ? .4 : 1)
    for (let c = 0; c < 6; c++) {
      const angle = n * (c * Math.PI / 3 + (c % 2) * (open ? .041 : .019))
      const weight = envelope * cylinders[c]
      re[n] += weight * Math.cos(angle)
      im[n] -= weight * Math.sin(angle)
    }
  }
  return ctx.createPeriodicWave(re, im)
}

export class GtEngine {
  private ctx: BaseAudioContext
  private startTime: number
  private sources: AudioScheduledSourceNode[] = []
  private output: GainNode
  private body: OscillatorNode
  private bark: OscillatorNode
  private exhaust: BiquadFilterNode
  private bodyLevel: AudioParam
  private barkLevel: AudioParam
  private jitter: AudioParam
  private breath: AudioParam
  private compressor: BiquadFilterNode
  private compressorLevel: AudioParam
  private returnLevel: AudioParam
  private gearbox: OscillatorNode
  private whine: AudioParam

  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    this.ctx = ctx
    this.output = ctx.createGain()
    const highpass = ctx.createBiquadFilter()
    highpass.type = 'highpass'; highpass.frequency.value = 42; highpass.Q.value = -.5
    this.output.connect(highpass).connect(dest)
    const voice = (source: AudioNode) => {
      const gain = ctx.createGain()
      gain.gain.value = 0
      source.connect(gain).connect(this.output)
      return gain.gain
    }
    const band = (source: AudioNode, frequency: number, q: number) => {
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'; filter.frequency.value = frequency; filter.Q.value = q
      source.connect(filter)
      return filter
    }
    this.body = ctx.createOscillator(); this.bark = ctx.createOscillator()
    this.body.setPeriodicWave(pulseTrain(ctx, false))
    this.bark.setPeriodicWave(pulseTrain(ctx, true))
    this.exhaust = ctx.createBiquadFilter()
    this.exhaust.type = 'lowpass'; this.exhaust.Q.value = .6
    this.body.connect(this.exhaust)
    this.bodyLevel = voice(this.exhaust)
    this.barkLevel = voice(band(this.bark, 1340, .85))

    // One shared turbulence bed. Air recirculation is a short, broad rush
    // proportional to the residual charge, never a fixed-pitch whistle.
    const noise = ctx.createBufferSource()
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 1.37), ctx.sampleRate)
    const pcm = buffer.getChannelData(0)
    let seed = 296
    for (let i = 0; i < pcm.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      pcm[i] = seed / 2147483648 - 1
    }
    noise.buffer = buffer; noise.loop = true
    // Both banks share the same small combustion fluctuations. The band
    // rejects DC so the indicated engine order doesn't drift with time.
    const flutter = ctx.createGain()
    this.jitter = flutter.gain
    band(noise, 38, .85).connect(flutter)
    flutter.connect(this.body.detune)
    flutter.connect(this.bark.detune)
    this.breath = voice(band(noise, 550, .8))
    this.compressor = band(noise, 2100, 3.2)
    this.compressorLevel = voice(this.compressor)
    this.returnLevel = voice(band(noise, 1550, 1.05))
    this.gearbox = ctx.createOscillator()
    this.whine = voice(this.gearbox)
    this.sources.push(this.body, this.bark, noise, this.gearbox)
    this.startTime = ctx.currentTime
    for (const source of this.sources) source.start(this.startTime)
  }

  update(f: GtEngineFrame, at = this.ctx.currentTime) {
    const t = Math.max(this.startTime, at)
    const rpm = Math.max(900, Math.min(8900, f.rpm))
    const speed = unit((rpm - 1300) / 7000)
    const pedal = unit(f.throttle), boost = unit(f.boost), load = pedal * (.7 + .3 * boost)
    const pitch = rpm / 120 * f.doppler
    // rpmVis already resolves gear changes. Smooth control-rate steps only.
    this.body.frequency.setTargetAtTime(pitch, t, .009)
    this.bark.frequency.setTargetAtTime(pitch, t, .009)
    this.jitter.setTargetAtTime(115 + 240 * (1 - speed) * (1 - load), t, .045)
    this.exhaust.frequency.setTargetAtTime(620 + speed * 1100 + load * 1550, t, .032)
    const cabin = f.cockpit
    this.bodyLevel.setTargetAtTime((.112 + .047 * speed + .135 * load) * (cabin ? .84 : 1), t, .014)
    this.barkLevel.setTargetAtTime((.062 + .095 * speed + .39 * load) * (cabin ? .62 : 1), t, .009)
    this.breath.setTargetAtTime(.026 + .052 * load + .042 * speed, t, .025)
    this.compressor.frequency.setTargetAtTime((1380 + 2400 * unit(f.turboSpeed)) * f.doppler, t, .044)
    this.compressorLevel.setTargetAtTime((cabin ? .034 : .022) * boost * load, t, .025)
    this.returnLevel.setTargetAtTime((cabin ? .132 : .085) * unit(f.bypass), t, .009)
    const mesh = Math.abs(f.wheelW) / (2 * Math.PI) * (teeth[Math.abs(f.gear)] ?? 0) * 3.8
    this.gearbox.frequency.setTargetAtTime(Math.max(32, mesh * f.doppler), t, .022)
    this.whine.setTargetAtTime((cabin ? .009 : .002) * unit(mesh / 680) * (1 - .5 * load), t, .03)
  }

  dispose() {
    if (!this.sources.length) return
    const t = this.ctx.currentTime
    this.output.gain.setTargetAtTime(0, t, .006)
    for (const source of this.sources) source.stop(t + .04)
    this.sources[0].onended = () => this.output.disconnect()
    this.sources.length = 0
  }
}
