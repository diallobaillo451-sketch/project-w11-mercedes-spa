// Public des tribunes, vérification HORS LIGNE (pas une écoute) : OfflineAudioContext, auditeur à 60 m d'une tribune de Silverstone,
// ambiance puis réaction « départ » : niveau d'ambiance raisonnable, réaction audible, retard ≈ distance / 343 m/s, pas de saturation,
// silence total sur un circuit sans fichier de tribunes.   BASE=http://127.0.0.1:5200/ node tests/crowd_audio.mjs
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5200/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required'] })
const p = await (await b.newContext()).newPage(); p.on('pageerror', e => console.log('PAGEERR', e.message))
await p.goto(base + '?q=low'); await p.waitForFunction(() => window.__w11?.CrowdAudio, null, { timeout: 240000 })
const r = await p.evaluate(async () => {
  const SR = 44100, T = 12, run = async (dir, react) => {
    const ctx = new OfflineAudioContext(2, SR * T, SR), C = new window.__w11.CrowdAudio(ctx, ctx.destination)
    await C.load(dir); if (!C.count) return { count: 0, rms: 0 }
    const j = await (await fetch(dir + 'crowd_audio.json')).json(), s = { x: j.p[0], y: j.p[1], z: j.p[2] }
    const lis = [s.x + 60, s.y - 6, s.z]; const L = ctx.listener; L.positionX.value = lis[0]; L.positionY.value = lis[1]; L.positionZ.value = lis[2]
    C.update(lis, false, 'racing', 0.25); C.update(lis, false, 'racing', 0.25)
    if (react) ctx.suspend(4).then(() => { C.react('start', s.x, s.z, lis); ctx.resume() })
    const buf = await ctx.startRendering(), d = buf.getChannelData(0), win = SR / 10, env = []
    for (let i = 0; i + win <= d.length; i += win) { let a = 0; for (let k = 0; k < win; k++) a += d[i + k] ** 2; env.push(Math.sqrt(a / win)) }
    let peak = 0; for (const x of d) peak = Math.max(peak, Math.abs(x))
    const db = x => 20 * Math.log10(x + 1e-9), bed = env.slice(20, 38).reduce((a, b) => a + b, 0) / 18, after = Math.max(...env.slice(40, 80))
    const onset = env.findIndex((x, i) => i >= 40 && x > bed * 1.6) / 10
    return { count: C.count, bedDb: +db(bed).toFixed(1), reactDb: +db(after).toFixed(1), peakDb: +db(peak).toFixed(1), onset, expect: +(4 + Math.hypot(60, 6) / 343).toFixed(2) }
  }
  return { silverstone: await run('./track_silverstone/', true), none: await run('./track_nope/', false) }
})
console.log(JSON.stringify(r))
const s = r.silverstone; let ok = true
const check = (c, m) => { console.log(c ? 'OK  ' : 'ÉCHEC', m); ok &&= c }
check(s.count > 3, `tribunes chargées : ${s.count}`)
check(s.bedDb > -45 && s.bedDb < -18, `ambiance à 60 m : ${s.bedDb} dB (attendu −45…−18 : présente mais discrète)`)
check(s.reactDb > s.bedDb + 4, `réaction au départ : ${s.reactDb} dB (> ambiance + 4 dB)`)
check(s.onset >= 4 && s.onset < 4.9, `retard de la réaction : ${s.onset} s (son à 343 m/s : ${s.expect} s + montée)`)
check(s.peakDb < -1, `crête ${s.peakDb} dBFS (pas de saturation)`)
check(r.none.count === 0, 'circuit sans tribunes : aucun public inventé')
await b.close(); process.exit(ok ? 0 : 1)
