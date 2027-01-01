// node tests/gt_audio.mjs — offline, no audio output device or track server.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { chromium } from '@playwright/test'

const entry = fileURLToPath(new URL('../src/audio/gtEngine.ts', import.meta.url))
const bundle = await build({ configFile: false, publicDir: false, logLevel: 'error',
  build: { write: false, lib: { entry, name: 'GT', formats: ['iife'] } } })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: [bundle].flat()[0].output[0].code })
  for (const hz of [44100, 48000]) {
    const result = await page.evaluate(async sampleRate => {
      const ctx = new OfflineAudioContext(1, 2 * sampleRate, sampleRate)
      const engine = new GT.GtEngine(ctx, ctx.destination)
      const neutral = { gear: 0, wheelW: 0, boost: 0, turboSpeed: 0, bypass: 0, cockpit: true, doppler: 1 }
      engine.update({ ...neutral, rpm: 1300, throttle: 0 }, 0)
      engine.update({ ...neutral, rpm: 6000, throttle: .7 }, 1)
      const x = (await ctx.startRendering()).getChannelData(0)
      // Correlate with the firing order (6 events per 2 revolutions) and
      // adjacent bins. The stationary wheels must not drive pitch.
      function energy(t, f) {
        let c = 0, s = 0
        for (let i=0; i<sampleRate/2; i++) {
          const phase = i * 2 * Math.PI * f / sampleRate
          const v = x[Math.round(t * sampleRate) + i]
          c += v * Math.cos(phase)
          s += v * Math.sin(phase)
        }
        return Math.hypot(c,s) * 4 / sampleRate
      }
      let peak = 0
      for (const v of x) peak = Math.max(peak, Math.abs(v))
      return { peak, orders: [[.3,65],[1.3,300]].map(([t,f]) =>
        [energy(t,f), Math.max(energy(t,f-20), energy(t,f+20))]) }
    }, hz)
    assert.ok(result.peak > .01 && result.peak < 1)
    for (const [component, side] of result.orders) assert.ok(component > .001 && component > 4 * side)
    console.log('GT3',hz,'Hz',result)
  }
} finally { await browser.close() }
