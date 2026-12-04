import assert from 'node:assert/strict'
import { AdaptiveResolution, buildLevels } from '../src/quality/quality.ts'

const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
}

const mobileAuto = new AdaptiveResolution()
mobileAuto.configure({ mobile: true, gtao: false, bloom: false, mode: 'auto', presetFps: 60, sig: 'test-mobile' })
assert.equal(mobileAuto.level.fps, 30, 'mobile Auto démarre en cadence régulière 30 i/s')
assert.equal(buildLevels(true, { gtao: false, bloom: false }, 'auto', 60).at(-1).scale, 0.6, 'le plancher mobile est 0,6')
assert.ok(buildLevels(true, { gtao: false, bloom: false }, '30', 60).every(level => level.fps === 30), 'le mode 30 ne crée que des paliers 30 i/s')
const sixtyDefault = buildLevels(true, { gtao: false, bloom: false }, '60', 60)
assert.equal(sixtyDefault[0].fps, 60, 'le mode 60 démarre à 60 i/s')
assert.ok(sixtyDefault.some(level => level.fps === 30), 'le mode 60 garde un repli à 30 i/s si l’appareil ne suit pas')
const sixtyMode = buildLevels(true, { gtao: false, bloom: false }, '60', 30)
assert.equal(sixtyMode[0].fps, 60, 'le mode 60 prend le pas sur un préréglage 30 i/s')
storage.set('w11.lvl', JSON.stringify({ sig: 'test-switch', k: 'auto/30/1/0' }))
const switched = new AdaptiveResolution()
switched.configure({ mobile: true, gtao: false, bloom: false, mode: '60', presetFps: 30, sig: 'test-switch' })
assert.equal(switched.level.fps, 60, 'un ancien palier mémorisé Auto à 30 ne bloque pas le changement vers 60')
for (let i = 0; i < 20; i++) switched.sample(50)
assert.equal(switched.level.fps, 30, 'le contrôleur revient rapidement à 30 si les images sont bien trop lentes')
const beforePause = mobileAuto.idx
mobileAuto.interrupt(1500)
for (let i = 0; i < 60; i++) mobileAuto.sample(1000 / 60)
assert.equal(mobileAuto.idx, beforePause, 'les mesures juste après une interruption sont ignorées')

const sample = { fps: 58, p95: 18, worst: 24, late: 0, fp: 30, sc: 1, fx: 0, calls: 420, tri: 900000, geo: 300, tex: 90, gpu: 410, scr: 'drive' }
const first = (await import('../src/perf/blackbox.ts?integration-first')).blackbox
first.begin(['Appareil : test local'])
for (let i = 0; i < 58; i++) {
  const frame = first.frame(1000 / 58)
  if (frame) first.tick({ ...frame, ...sample })
}
first.event('tuile test chargée')
first.markCrash('contexte WebGL perdu')
first.end('pagehide')

const second = (await import('../src/perf/blackbox.ts?integration-second')).blackbox
second.begin(['Appareil : test local'])
assert.equal(second.prevCrashed, true, 'la session précédente est identifiée comme interrompue')
assert.equal(second.crashCount, 1, 'un arrêt est conservé')
assert.match(second.report(), /ARRÊT DÉCLENCHÉ PAR LE JEU — contexte WebGL perdu/)
assert.match(second.report(), /tuile test chargée/)
second.end('pagehide')

console.log('Tous les tests d’intégration des performances passent.')
