// Cohérence des circuits Magny-Cours et Montréal : registre (core/circuit.ts) ↔ données de piste (public/track_<id>/) ↔ rythme de l'IA (race/data.ts).
//   node tests/new_circuits.test.ts
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { CIRCUITS, CIRCUIT_GP_CODE } from '../src/core/circuit.ts'
import { POLE_2020 } from '../src/race/data.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Pitlane } from '../src/track/pitlane.ts'

// longueurs officielles (m) : la ligne centrale reconstruite doit rester à moins de 3 %
const OFFICIAL: Record<string, number> = { magnycours: 4411, montreal: 4361 }
const GP: Record<string, string> = { magnycours: 'mgc', montreal: 'can' }

for (const id of ['magnycours', 'montreal'] as const) {
  const c = CIRCUITS[id]
  assert.ok(c, `${id} : absent du registre`)
  assert.equal(c.trackDir, `./track_${id}/`); assert.equal(c.sceneDir, `./assets/${id}/`)
  assert.equal(c.optionalAssets.pitlane, true, `${id} : stands praticables`)
  assert.equal(c.optionalAssets.barriers, true)
  assert.equal(CIRCUIT_GP_CODE[id], GP[id], `${id} : code de Grand Prix`)
  assert.ok(POLE_2020[GP[id]] > 55 && POLE_2020[GP[id]] < 120, `${id} : pole de référence`)

  const dir = new URL(`../public/track_${id}/`, import.meta.url)
  for (const f of ['surface.json', 'surface.bin', 'grassmask.bin', 'barriers.bin', 'pitlane.json']) assert.ok(existsSync(new URL(f, dir)), `${id} : ${f} manquant`)
  const meta = JSON.parse(readFileSync(new URL('surface.json', dir), 'utf8'))
  const bin = readFileSync(new URL('surface.bin', dir))
  const tr = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
  const bb = readFileSync(new URL('barriers.bin', dir)); tr.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  const L = tr.length
  assert.ok(Math.abs(L / OFFICIAL[id] - 1) < 0.03, `${id} : longueur ${L.toFixed(1)} m (officielle ${OFFICIAL[id]} m)`)
  assert.equal(meta.N, Math.round(L)); assert.equal(bin.byteLength, meta.N * meta.ND * 2, `${id} : taille de surface.bin`)

  // départ : la grille (150 m avant la ligne) et la ligne sont sur l'asphalte, dans la largeur de piste
  let bad = 0
  for (let i = 0; i < meta.N; i++) { if (!(tr.wl[i] > 2.2 && tr.wr[i] > 2.2 && tr.wl[i] < 15 && tr.wr[i] < 15)) bad++ }
  assert.equal(bad, 0, `${id} : largeur de piste hors bornes sur ${bad} sections`)
  for (let k = -150; k <= 20; k += 5) {
    const i = (k + meta.N) % meta.N
    assert.equal(meta.types[1], 'asphalt')
    const col = Math.round((0 - meta.D0) / meta.DSTEP), cell = new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2)[i * meta.ND + col] & 7
    assert.equal(cell, 1, `${id} : le centre de piste à s=${i} n'est pas de l'asphalte (type ${cell})`)
  }

  // secteurs et DRS
  assert.equal(c.gates.length, 2); assert.ok(0 < c.gates[0] && c.gates[0] < c.gates[1] && c.gates[1] < L, `${id} : secteurs`)
  const z = c.drs(L)
  assert.ok(z.length >= 2, `${id} : au moins deux zones DRS`)
  for (const [a, b] of z) assert.ok(a >= 0 && b <= L + 0.5 && b > a, `${id} : zone DRS [${a}, ${b}]`)

  // stands : chemin continu, sur du sol roulable, limiteur réglé sur le registre
  const pl = JSON.parse(readFileSync(new URL('pitlane.json', dir), 'utf8'))
  assert.equal(pl.x.length, pl.z.length); assert.equal(pl.x.length, pl.s.length); assert.equal(pl.x.length, pl.d.length)
  let maxStep = 0, wallCells = 0
  for (let i = 0; i < pl.x.length; i++) {
    if (i) maxStep = Math.max(maxStep, Math.hypot(pl.x[i] - pl.x[i - 1], pl.z[i] - pl.z[i - 1]))
    const col = Math.round((pl.d[i] - meta.D0) / meta.DSTEP), cell = new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2)[((pl.s[i] % meta.N) * meta.ND) + col] & 7
    if (col < 0 || col >= meta.ND || cell === 7 || cell === 0) wallCells++
  }
  assert.ok(maxStep < 3.2, `${id} : pas max du chemin des stands ${maxStep.toFixed(2)} m`)
  assert.equal(wallCells, 0, `${id} : ${wallCells} points du chemin des stands sur du mur / hors grille`)
  const P = new Pitlane(pl, c.pit)
  assert.ok(P.iIn > 0 && P.iOut > P.iIn && P.iOut < P.n - 1, `${id} : zone de limiteur introuvable (limitFromS/limitToS)`)
  let zoneLen = 0; for (let i = P.iIn + 1; i <= P.iOut; i++) zoneLen += Math.hypot(P.x[i] - P.x[i - 1], P.z[i] - P.z[i - 1])
  assert.ok(zoneLen > 220 && zoneLen < 900, `${id} : zone limitée de ${zoneLen.toFixed(0)} m`)
  assert.ok(Math.abs(pl.d[0]) < 3 && Math.abs(pl.d[pl.d.length - 1]) < 3, `${id} : le chemin des stands part et arrive sur la piste`)
  console.log(`OK ${id} : ${L.toFixed(1)} m, ${tr.barriers.n} barrières, stands ${pl.length} m dont ${zoneLen.toFixed(0)} m limités, DRS ${z.length} zones`)
}
