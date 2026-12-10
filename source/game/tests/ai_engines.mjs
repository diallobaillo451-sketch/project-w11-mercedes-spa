// Moteurs des IA (phase 6), vérification HORS LIGNE : une voiture de chaque PU passe devant la caméra à 290 km/h
// (de la gauche vers la droite, à 12 m) → OfflineAudioContext stéréo → WAV + mesures : balance G/D (le son traverse),
// hauteur avant / après le passage (Doppler), crête, silences.
//   BASE=http://127.0.0.1:5200/ OUT=/workspace/w11-shots/phase6/audio/ node tests/ai_engines.mjs
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', OUT = process.env.OUT || '/tmp/ai_eng/'
fs.mkdirSync(OUT, { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
const p = await (await b.newContext({ viewport: { width: 640, height: 300 } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', e.message))
await p.goto(base + '?q=low'); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
let fail = 0
for (const pu of ['mercedes', 'ferrari', 'honda', 'renault']) {
  const r = await p.evaluate(async pu => {
    const SR = 44100, T = 6, V = 80, DT = 1 / 60
    const oc = new OfflineAudioContext(2, SR * T, SR)
    const ae = new window.__w11.AudioEngine(); await ae.init('./audio/engine/', oc)
    for (const k of ['ambG', 'windG', 'rainG', 'rainLowG', 'hissG', 'tyreG', 'idleG', 'turboG', 'mgukG', 'mguhG', 'transG', 'intakeG']) if (ae[k]) ae[k].gain.value = 0   // on n'écoute que l'IA (ambiance du joueur coupée)
    if (ae.crowd?.out) ae.crowd.out.gain.value = 0
    const car = t => ({ id: 'x', pu, rpm: 11500 + 300 * Math.sin(t * 2), throttle: 1, x: -V * T / 2 + V * t, y: 0.5, z: -12 })
    for (let i = 0; i < 80 && !(ae.aiEng.active.length && ae.aiEng.active[0].layers); i++) { await ae.updateNearby([car(0)], [0, 0, 0]); await new Promise(r => setTimeout(r, 50)) }
    const layers = ae.aiEng.active[0]?.layers ?? 0
    for (let k = 1; k < T / DT; k++) oc.suspend(k * DT).then(() => { ae.aiEng.update([car(k * DT)], [0, 0, 0], DT); oc.resume() })
    const buf = await oc.startRendering()
    const L = buf.getChannelData(0), R = buf.getChannelData(1)
    const win = SR / 10, bal = [], rms = []
    for (let i = 0; i + win <= L.length; i += win) { let a = 0, c = 0; for (let j = i; j < i + win; j++) { a += L[j] * L[j]; c += R[j] * R[j] } bal.push(+((Math.sqrt(c) - Math.sqrt(a)) / (Math.sqrt(a) + Math.sqrt(c) + 1e-9)).toFixed(2)); rms.push(Math.sqrt((a + c) / (2 * win))) }
    let peak = 0; for (const x of L) peak = Math.max(peak, Math.abs(x)); for (const x of R) peak = Math.max(peak, Math.abs(x))
    const i16 = new Int16Array(L.length * 2); for (let i = 0; i < L.length; i++) { i16[2 * i] = Math.max(-32768, Math.min(32767, L[i] * 32767)); i16[2 * i + 1] = Math.max(-32768, Math.min(32767, R[i] * 32767)) }
    let s = ''; const u8 = new Uint8Array(i16.buffer); for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
    return { layers, bal, rms, peak, pcm: btoa(s), SR }
  }, pu)
  const pcm = Buffer.from(r.pcm, 'base64'), wav = Buffer.alloc(44 + pcm.length)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + pcm.length, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22)
  wav.writeUInt32LE(r.SR, 24); wav.writeUInt32LE(r.SR * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(pcm.length, 40); pcm.copy(wav, 44)
  fs.writeFileSync(`${OUT}passage_${pu}.wav`, wav)
  const early = r.bal.slice(5, 20), late = r.bal.slice(-20, -5), avg = a => a.reduce((x, y) => x + y, 0) / a.length
  const loudest = r.rms.indexOf(Math.max(...r.rms)) / 10
  const ok = r.layers >= 3 && avg(early) < -0.15 && avg(late) > 0.15 && Math.abs(loudest - 3) < 0.8 && r.peak < 0.99
  if (!ok) fail++
  console.log("   rms 0.5 s / 3 s / 5.5 s :", r.rms[5].toFixed(4), r.rms[30].toFixed(4), r.rms[55].toFixed(4))
  console.log(`${ok ? "OK " : "ÉCHEC"} ${pu} : ${r.layers} boucles, balance avant ${avg(early).toFixed(2)} / après ${avg(late).toFixed(2)}, plus fort à ${loudest.toFixed(1)} s (passage à 3 s), crête ${r.peak.toFixed(2)}`)
}
await b.close()
process.exitCode = fail ? 1 : 0
