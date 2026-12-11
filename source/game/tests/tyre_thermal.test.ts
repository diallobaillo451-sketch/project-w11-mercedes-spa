// Thermique pneus (DOK-10) : node tests/tyre_thermal.test.ts
// Montée en température, inertie (pas de retour à froid en ligne droite), adhérence ∝ fenêtre, composés, usure thermique.
import { newTyre, tyreThermal, tempFactor, effTemp, muPeak } from '../src/physics/tyre.ts'
import { W11 } from '../src/physics/params.ts'
let fail = 0
const ok = (c: boolean, m: string) => { console.log((c ? 'OK   ' : 'ÉCHEC ') + m); if (!c) fail++ }
const DT = 1 / 120, ctx = { mul: 1, kerb: false, off: false, kappa: 0 }
// tour synthétique : 6 s de virage (glissement 85 kW, 45 m/s) puis 9 s de ligne droite (2 kW, 80 m/s)
const lap = (ty: ReturnType<typeof newTyre>, c: any, n = 1, push = 1) => { for (let l = 0; l < n; l++) { for (let k = 0; k < 6 * 120; k++) tyreThermal(ty, 85_000 * push, 45, 22, 32, DT, c, false, 7000 * 45 * 0.002, 6000, -0.035, false, 0, ctx); for (let k = 0; k < 9 * 120; k++) tyreThermal(ty, 2_000, 80, 22, 32, DT, c, false, 7500 * 80 * 0.002, 0, -0.035, false, 0, ctx) } }
// 1) un pneu froid (30 °C) entre dans la fenêtre en quelques « tours » de 15 s et y reste
const cold = newTyre(false, 'C3', 30); let tIn = -1
for (let i = 1; i <= 20; i++) { lap(cold, 'C3'); if (tIn < 0 && effTemp(cold) >= W11.tyre.window.C3[0]) tIn = i * 15 }
ok(tIn > 0 && tIn <= 200, `C3 froid 30 °C → fenêtre en ${tIn} s de roulage appuyé`)
const [lo3, hi3] = W11.tyre.window.C3
ok(effTemp(cold) >= lo3 && effTemp(cold) <= hi3 + 4, `régime établi ${effTemp(cold).toFixed(0)} °C (fenêtre C3 ${lo3}–${hi3})`)
// 2) inertie : 15 s de ligne droite à 300 km/h sans glisser → la température effective perd peu ; la carcasse presque rien
const e0 = effTemp(cold), c0 = cold.core
for (let k = 0; k < 15 * 120; k++) tyreThermal(cold, 0, 85, 22, 32, DT, 'C3', false, 3000 * 85 * 0.002, 0, -0.035, false, 0, ctx)
ok(e0 - effTemp(cold) < 14 && c0 - cold.core < 6, `15 s de ligne droite : effective −${(e0 - effTemp(cold)).toFixed(1)} °C, carcasse −${(c0 - cold.core).toFixed(1)} °C`)
ok(effTemp(cold) > lo3 - 12, 'après la ligne droite le pneu n’est pas redevenu froid')
// 3) 60 s au ralenti (drapeau jaune, 30 m/s) : refroidissement progressif, pas instantané
const e1 = effTemp(cold); for (let k = 0; k < 60 * 120; k++) tyreThermal(cold, 500, 30, 22, 32, DT, 'C3', false, 2500 * 30 * 0.002, 0, -0.035, false, 0, ctx)
ok(e1 - effTemp(cold) > 4 && e1 - effTemp(cold) < 35, `60 s au ralenti : −${(e1 - effTemp(cold)).toFixed(1)} °C (inertie réelle)`)
// 4) adhérence selon la température : froid < fenêtre, surchauffe < fenêtre, continue
for (const c of ['C1', 'C3', 'C5'] as const) { const [lo, hi] = W11.tyre.window[c]
  ok(tempFactor(lo - 40, c) < 0.85 && tempFactor((lo + hi) / 2, c) === 1 && tempFactor(hi + 25, c) < 0.92, `${c} : froid ${tempFactor(lo - 40, c).toFixed(2)}, fenêtre 1,00, surchauffe ${tempFactor(hi + 25, c).toFixed(2)}`)
  ok(Math.abs(tempFactor(lo - 0.01, c) - 1) < 0.01 && Math.abs(tempFactor(hi + 0.01, c) - 1) < 0.01, `${c} : pas de marche aux bords de fenêtre`) }
// 5) composés : tendre > médium > dur en adhérence de base, et usure inverse
const G = W11.tyre.gripC, Wc = W11.tyre.wearC
ok(G.C5 > G.C4 && G.C4 > G.C3 && G.C3 > G.C2 && G.C2 > G.C1, 'adhérence de base C5 > C4 > C3 > C2 > C1')
ok(Wc.C5 > Wc.C4 && Wc.C4 > Wc.C3 && Wc.C3 > Wc.C2 && Wc.C2 > Wc.C1, 'usure C5 > C4 > C3 > C2 > C1')
const at = (c: any) => { const t = newTyre(false, c); const [lo, hi] = W11.tyre.window[c]; t.temp = t.core = (lo + hi) / 2; return muPeak(4000, t, c, false) }
ok(at('C5') > at('C3') && at('C3') > at('C1'), `μ dans la fenêtre : C5 ${at('C5').toFixed(3)} > C3 ${at('C3').toFixed(3)} > C1 ${at('C1').toFixed(3)}`)
// 6) surchauffe : use plus vite à glissement égal
const wearAt = (T: number) => { const t = newTyre(false, 'C3'); for (let k = 0; k < 10 * 120; k++) { t.temp = t.core = T; tyreThermal(t, 30_000, 60, 22, 32, DT, 'C3', false, 800, 0, -0.035, false, 0, ctx) } return t.wear }
ok(wearAt(hi3 + 20) > wearAt((lo3 + hi3) / 2) * 1.4, `surchauffe +20 °C : usure ×${(wearAt(hi3 + 20) / wearAt((lo3 + hi3) / 2)).toFixed(2)}`)
// 7) le soft chauffe dans sa fenêtre avant le dur au même rythme (fenêtre plus basse)
const s5 = newTyre(false, 'C5', 40), s1 = newTyre(false, 'C1', 40); let i5 = -1, i1 = -1
for (let i = 1; i <= 30; i++) { lap(s5, 'C5'); lap(s1, 'C1'); if (i5 < 0 && effTemp(s5) >= W11.tyre.window.C5[0]) i5 = i; if (i1 < 0 && effTemp(s1) >= W11.tyre.window.C1[0]) i1 = i }
ok(i5 > 0 && (i1 < 0 || i5 < i1), `fenêtre atteinte : C5 au tour ${i5}, C1 au tour ${i1 < 0 ? '>30' : i1}`)
// 8) jeu : tendre (C4) < médium (C3) < dur (C2) pour la mise en température ; usure inverse
const tw = (c: any) => { const t = newTyre(false, c, 40); for (let i = 1; i <= 40; i++) { lap(t, c); if (effTemp(t) >= W11.tyre.window[c][0]) return i } return 99 }
const wr = (c: any) => { const t = newTyre(false, c, 100); lap(t, c, 10); return t.wear }
ok(tw('C4') <= tw('C3') && tw('C3') <= tw('C2') && tw('C4') < tw('C2'), `mise en température S/M/H : ${tw('C4')}/${tw('C3')}/${tw('C2')} tours`)
ok(wr('C4') > wr('C3') && wr('C3') > wr('C2'), `usure 10 tours S/M/H : ${(wr('C4') * 100).toFixed(1)}/${(wr('C3') * 100).toFixed(1)}/${(wr('C2') * 100).toFixed(1)} %`)
if (fail) { console.error(fail + ' échec(s)'); process.exit(1) } else console.log('tous les tests thermiques passent')
