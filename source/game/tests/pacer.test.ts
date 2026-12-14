// Cadenceur : cadence moyenne exacte (60/50/40/30) sur écrans 60 et 120 Hz, gigue de rAF tolérée, pas de rattrapage après pause.
import { FramePacer } from '../src/quality/pacer.ts'
let fails = 0
const ok = (c: boolean, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++ }
function run(hz: number, target: number, sec: number, jitter = 0) {
  const p = new FramePacer(); p.target = target
  let t = 0, n = 0, seed = 7
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5 }
  const per = 1000 / hz
  for (let i = 0; i < hz * sec; i++) { t += per + rnd() * jitter; if (p.tick(t)) n++ }
  return { fps: n / sec, p }
}
for (const hz of [60, 120]) for (const tg of [60, 50, 40, 30]) {
  const { fps, p } = run(hz, tg, 20, 1.5)
  ok(Math.abs(fps - Math.min(tg, hz)) < 0.6, `${hz} Hz → ${tg} i/s : mesuré ${fps.toFixed(2)} (écran estimé ${p.refreshHz} Hz)`)
}
{ // 30 i/s sur 60 Hz : strictement une image sur deux (cadence régulière)
  const p = new FramePacer(); p.target = 30; let t = 0; const seq: number[] = []
  for (let i = 0; i < 120; i++) { t += 1000 / 60; seq.push(p.tick(t) ? 1 : 0) }
  const tail = seq.slice(40); let alt = true; for (let i = 1; i < tail.length; i++) if (tail[i] === tail[i - 1]) alt = false
  ok(alt, '30 i/s sur 60 Hz : alternance stricte rendu / saut')
}
{ // pause de 2 s (onglet masqué) : pas de rafale de rattrapage
  const p = new FramePacer(); p.target = 40; let t = 0
  for (let i = 0; i < 120; i++) { t += 1000 / 60; p.tick(t) }
  t += 2000; p.tick(t); let n = 0
  for (let i = 0; i < 6; i++) { t += 1000 / 60; if (p.tick(t)) n++ }
  ok(n <= 5, `après une pause : ${n} images sur 6 rafraîchissements (pas de rafale)`)
}
{ const { p } = run(60, 40, 5); ok(p.dtMs > 15 && p.dtMs < 35, `dt de simulation = temps depuis la dernière image rendue (${p.dtMs.toFixed(1)} ms)`) }
{
  const p = new FramePacer()
  let t = 0
  p.tick(t)
  for (let i = 0; i < 60; i++) p.tick(t += 1000 / 60)
  ok(p.raceTarget(120, 60, false) === 60, '120 refusé à 60 Hz')
  for (let i = 0; i < 48; i++) p.tick(t += 1000 / 120)
  ok(p.raceTarget(120, 60, false) === 120, '120 après confirmation')
  ok(p.raceTarget(120, 60, true) === 30, 'sécurité prioritaire')
  for (let i = 0; i < 16; i++) p.tick(t += 1000 / 60)
  ok(p.raceTarget(120, 60, false) === 60, 'repli à 60')
}
if (fails) process.exit(1)
