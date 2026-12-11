// Usure des pneus : node tests/tyre_wear.test.ts
// Vérifie la loi d'adhérence (falaise), l'usure super-linéaire (pousser use plus), vibreurs / hors-piste, plats de blocage,
// la surchauffe d'un pneu usé et l'étalonnage par tour (modèle physique ≈ falaise 1D).
import { newTyre, tyreThermal, wearGrip, WEAR, muPeak } from '../src/physics/tyre.ts'
let fail = 0
const ok = (c: boolean, m: string) => { console.log((c ? 'OK   ' : 'ÉCHEC ') + m); if (!c) fail++ }
// 1) loi d'adhérence : monotone, douce au début, falaise au-delà de ~62 %
let mono = true; for (let w = 0; w < 1.1; w += 0.01) if (wearGrip(w + 0.01) > wearGrip(w) + 1e-9) mono = false
ok(mono, 'adhérence monotone décroissante avec l’usure')
const early = wearGrip(0) - wearGrip(0.3), late = wearGrip(0.7) - wearGrip(1.0)
ok(early < 0.03 && late > 0.1, `perte 0→30 % = ${(early * 100).toFixed(1)} %, 70→100 % = ${(late * 100).toFixed(1)} % (falaise)`)
// 2) même énergie de glissement, deux styles : glisser fort (2× la puissance, moitié du temps) use plus que glisser souvent
const run = (P: number, t: number, ctx = { mul: 1, kerb: false, off: false, kappa: 0 }) => { const ty = newTyre(false, 'C3'); for (let k = 0; k < t * 240; k++) { ty.temp = 115; ty.core = 115; tyreThermal(ty, P, 60, 20, 30, 1 / 240, 'C3', false, 800, 0, -0.035, false, 0, ctx) } return ty }
const smooth = run(30_000, 20).wear, hard = run(60_000, 10).wear
ok(hard > smooth * 1.15, `glisse appuyée ×${(hard / smooth).toFixed(2)} d’usure pour la même énergie`)
// 3) vibreurs et hors-piste
const base = run(30_000, 5).wear, kerb = run(30_000, 5, { mul: 1, kerb: true, off: false, kappa: 0 }).wear, off = run(30_000, 5, { mul: 1, kerb: false, off: true, kappa: 0 }).wear
ok(Math.abs(kerb / base - WEAR.kerb) < 0.01 && Math.abs(off / base - WEAR.off) < 0.01, `vibreur ×${(kerb / base).toFixed(2)}, hors-piste ×${(off / base).toFixed(2)}`)
// 4) blocage partiel au freinage (κ < −0,55) → plat
const lk = newTyre(true, 'C4'); for (let k = 0; k < 240; k++) tyreThermal(lk, 40_000, 60, 20, 30, 1 / 240, 'C4', true, 800, 0, -0.06, false, 0, { mul: 1, kerb: false, off: false, kappa: -0.8 })
ok(lk.flatSpot > 0.03, `1 s de blocage à 216 km/h → plat ${(lk.flatSpot * 100).toFixed(1)} %`)
// 5) pneu usé : chauffe plus vite (moins de gomme)
const heat = (w: number) => { const ty = newTyre(false, 'C3'); ty.wear = w; const t0 = ty.temp; for (let k = 0; k < 240; k++) tyreThermal(ty, 50_000, 60, 20, 30, 1 / 240, 'C3', false, 800, 0, -0.035, false, 0, { mul: 0, kerb: false, off: false, kappa: 0 }); return ty.temp - t0 }
ok(heat(0.8) > heat(0) * 1.2, `montée en température 1 s : neuf +${heat(0).toFixed(1)} °C, usé à 80 % +${heat(0.8).toFixed(1)} °C`)
// 6) μ de pic intègre la falaise
const t0 = newTyre(false, 'C3'), t1 = newTyre(false, 'C3'); t0.temp = t1.temp = 100; t1.wear = 0.9
ok(muPeak(4000, t1, 'C3', false) / muPeak(4000, t0, 'C3', false) < 0.9, 'μ de pic à 90 % d’usure < 90 % du neuf')
// 7) multiplicateur de séance nul (IA en physique : usure tenue par le modèle 1D) → pas d'usure
ok(run(30_000, 2, { mul: 0, kerb: false, off: false, kappa: 0 }).wear === 0, 'multiplicateur 0 → usure figée')
if (fail) { console.error(fail + ' échec(s)'); process.exit(1) } else console.log('tous les tests usure passent')
