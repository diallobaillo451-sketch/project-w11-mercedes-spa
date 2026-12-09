// Braquage visuel des IA vs sens réel du virage, sur Spa : modèle 1D puis physique hybride.   npx tsx tests/ai_steer.test.ts [secondes]
// Corrélation(angle visuel des roues (rotation.y, + = gauche), taux de lacet (+ = gauche)) doit être nettement positive, et les deux sens utilisés.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

async function run(hybrid: boolean, SEC: number) {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { search: '?circuit=spa', href: 'http://localhost/?circuit=spa' } })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {} } })
  const [{ CIRCUIT }, { TrackSurface }, { Barriers }, { Pitlane }, { Game }, { wheelSteerAngle }] = await Promise.all([
    import('../src/core/circuit.ts'), import('../src/track/surface.ts'), import('../src/track/barriers.ts'),
    import('../src/track/pitlane.ts'), import('../src/core/game.ts'), import('../src/render/wheelRig.ts'),
  ])
  const root = join(resolve(fileURLToPath(new URL('../public/', import.meta.url))), CIRCUIT.trackDir.replace(/^\.\//, ''))
  const rd = (n: string) => readFileSync(join(root, n))
  const meta = JSON.parse(rd('surface.json').toString()), bin = rd('surface.bin')
  const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
  if (CIRCUIT.optionalAssets.barriers && existsSync(join(root, 'barriers.bin'))) { const bb = rd('barriers.bin'); t.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength)) }
  const g = new Game(t, 'race')
  if (CIRCUIT.optionalAssets.pitlane && existsSync(join(root, 'pitlane.json'))) g.pit = new Pitlane(JSON.parse(rd('pitlane.json').toString()), CIRCUIT.pit)
  g.start('race')
  const F = g.startField({ kind: 'race', laps: 3, player: 'ham', seed: 7 })
  F.ctrl.startFormation(); F.ctrl.skipFormation()
  if (hybrid) F.hybridOn = true
  const prev = new Map<number, { hx: number; hz: number; t: number }>()
  // un jeu de cumuls par mode (physique / 1D) ; « old » = l'ancien rendu (r.steer tel quel, borné à ±0,42) pour prouver que le test détecte le défaut
  const mk = () => ({ n: 0, left: 0, right: 0, sxy: 0, sxx: 0, syy: 0, oxy: 0, oxx: 0 })
  const A = { oneD: mk(), phys: mk() }
  let t0 = -1
  for (let k = 0; k < 240 * (SEC + 25); k++) {
    if (F.ctrl.placePlayerRequest) { F.ctrl.placePlayerRequest = false; const gp = F.gridPos(F.player.slot); g.car.placeAt(gp.s, gp.d, 0); g.snapshot(); F.syncPlayer(g.car); F.ctrl.jumpRef = { s: g.car.s, ok: F.ctrl.phase === 'lights' } }
    g.autopilot = F.ctrl.phase === 'racing'
    g.advance(1 / 240)
    if (F.ctrl.phase === 'racing' && t0 < 0) t0 = F.t
    if (t0 < 0) continue
    if (F.t - t0 > SEC) break
    if (k % 12 !== 0) continue
    for (const r of F.cars) {
      if (r.player) continue
      const p = prev.get(r.i); prev.set(r.i, { hx: r.hx, hz: r.hz, t: F.t })
      if (!p || F.t - p.t < 0.02 || r.v < 20 || r.mode !== 'race') continue
      const turn = (p.hz * r.hx - p.hx * r.hz) / (F.t - p.t) // + = gauche
      const vis = wheelSteerAngle(r) // rotation.y des roues avant : + = gauche
      const old = Math.max(-0.42, Math.min(0.42, r.steer ?? 0)) // ancien rendu
      const a = r.q ? A.phys : A.oneD
      a.n++
      if (vis > 0.004) a.left++; if (vis < -0.004) a.right++
      a.sxy += vis * turn; a.sxx += vis * vis; a.syy += turn * turn; a.oxy += old * turn; a.oxx += old * old
    }
  }
  for (const [name, a] of Object.entries(A)) {
    if (a.n < 400) { if (name === 'oneD' && !hybrid) assert.fail('pas assez de voitures 1D mesurées'); continue }
    const syy = a.syy
    const c = a.sxy / Math.sqrt(Math.max(1e-12, a.sxx * syy)), cOld = a.oxy / Math.sqrt(Math.max(1e-12, a.oxx * syy))
    console.log(`${hybrid ? 'hybride' : '1D     '} / ${name === 'phys' ? 'physique' : '1D      '} : ${a.n} mesures, roues à gauche ${a.left} / à droite ${a.right}, corrélation ${c.toFixed(2)} (ancien rendu : ${cOld.toFixed(2)})`)
    // physique : lien fort (≈ 0,86) ; 1D : braquage estimé grossièrement (courbure de la ligne), lien plus faible mais toujours dans le bon sens
    const min = name === 'phys' ? 0.5 : 0.15
    assert.ok(c > min, `${name} : les roues avant tournent dans le sens du virage (corrélation ${c.toFixed(2)} > ${min})`)
    assert.ok(cOld < 0, `${name} : l'ancien rendu était bien à l'envers (${cOld.toFixed(2)}) : le test détecte le défaut`)
    assert.ok(a.left > a.n * 0.08 && a.right > a.n * 0.08, `${name} : les deux sens de braquage sont utilisés (pas de blocage d'un seul côté)`)
  }
  if (hybrid) assert.ok(A.phys.n > 100, 'des voitures physiques sont bien mesurées')
}
const SEC = +(process.argv[2] ?? 45)
await run(false, SEC)
await run(true, SEC)
console.log('ok : braquage visuel des IA')
