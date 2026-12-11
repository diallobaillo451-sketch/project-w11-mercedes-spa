// Safety car en vraie physique (Node) : npx tsx tests/safety_car_phys.test.ts — roues au contact, sur la piste, pas de repli sur rails
// CIRCUIT_ID choisit la piste ; W11_PUBLIC_ASSETS peut pointer vers l’arbre statique gh-pages pour réutiliser ses assets.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

async function run() {
  const selectedId = process.env.CIRCUIT_ID ?? 'spa'
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { search: `?circuit=${encodeURIComponent(selectedId)}`, href: `http://localhost/?circuit=${encodeURIComponent(selectedId)}` },
  })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {} } })
  const [{ CIRCUIT }, { TrackSurface }, { Barriers }, { Pitlane }, { Game }] = await Promise.all([
    import('../src/core/circuit.ts'), import('../src/track/surface.ts'), import('../src/track/barriers.ts'),
    import('../src/track/pitlane.ts'), import('../src/core/game.ts'),
  ])
  if (CIRCUIT.id !== selectedId) throw new Error(`Circuit demandé ${selectedId}, chargé ${CIRCUIT.id}`)

  const publicRoot = resolve(process.env.W11_PUBLIC_ASSETS ?? fileURLToPath(new URL('../public/', import.meta.url)))
  const stripPrefix = (path: string) => path.replace(/^\.\//, '')
  const trackRoot = join(publicRoot, stripPrefix(CIRCUIT.trackDir))
  const rd = (name: string) => readFileSync(join(trackRoot, name))
  const meta = JSON.parse(rd('surface.json').toString()), bin = rd('surface.bin')
  const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
  const barriersPath = join(trackRoot, 'barriers.bin')
  if (CIRCUIT.optionalAssets.barriers && existsSync(barriersPath)) {
    const bb = readFileSync(barriersPath)
    t.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  }
  const g = new Game(t, 'race')
  const pitPath = join(trackRoot, 'pitlane.json')
  if (CIRCUIT.optionalAssets.pitlane && existsSync(pitPath)) g.pit = new Pitlane(JSON.parse(readFileSync(pitPath, 'utf8')), CIRCUIT.pit)
  const postsPath = CIRCUIT.marshals ? join(publicRoot, stripPrefix(CIRCUIT.marshals)) : null
  const posts = postsPath && existsSync(postsPath) ? JSON.parse(readFileSync(postsPath, 'utf8')) : undefined

  const laps = +(process.argv[2] ?? 3), SEC = +(process.argv[3] ?? 60)
  g.start('race')
  const F = g.startField({ kind: 'race', laps, player: process.env.P ?? 'ham', seed: 7, posts })
  F.onMsg = m => console.log(m.t.toFixed(1), m.text)
  F.ctrl.startFormation(); F.ctrl.skipFormation()
  if (process.env.HYBRID === '1') F.hybridOn = true // physique complète pour les IA proches du joueur, comme en jeu
  const p = F.player; let t0 = -1, deployed = false, n = 0, phys = 0, contact = 0, onTrack = 0, maxV = 0, nan = 0
  for (let k = 0; k < 240 * 140; k++) {
    if (F.ctrl.placePlayerRequest) { F.ctrl.placePlayerRequest = false; const gp = F.gridPos(p.slot); g.car.placeAt(gp.s, gp.d, 0); g.snapshot(); F.syncPlayer(g.car); F.ctrl.jumpRef = { s: g.car.s, ok: F.ctrl.phase === 'lights' } }
    g.autopilot = F.ctrl.phase === 'racing'
    g.advance(1 / 240)
    if (F.ctrl.phase === 'racing' && t0 < 0) t0 = F.t
    if (t0 >= 0 && !deployed && F.t - t0 > 20) { F.ctrl.scDeploy('test physique'); deployed = true }
    const S = F.ctrl.sc
    if (deployed && S.active && S.mode !== 'park' && S.mode !== 'in' && k % 24 === 0) {
      n++; if (S.q) phys++
      const V = F.scPhys?.v
      if (V && S.q) { if (V.wheels.filter(w => w.contact).length >= 3) contact++
        const hw = V.d >= 0 ? t.wrR[V.trackIdx] : t.wlR[V.trackIdx]; if (Math.abs(V.d) < hw + 0.3) onTrack++ }
      maxV = Math.max(maxV, S.v); if (![S.wx, S.wy, S.wz, S.v].every(Number.isFinite)) nan++
    }
    if (deployed && F.t - t0 > 120) break
  }
  const pct = (a: number) => (100 * a / Math.max(1, n)).toFixed(1) + ' %'
  console.log(`SC : ${n} échantillons, physique ${pct(phys)}, ≥3 roues au contact ${pct(contact)}, sur la piste ${pct(onTrack)}, vmax ${(maxV * 3.6).toFixed(0)} km/h`)
  const ok = (c: boolean, m: string) => { console.log((c ? 'ok   ' : 'ÉCHEC ') + m); if (!c) process.exitCode = 1 }
  ok(n > 50, 'safety car en piste assez longtemps')
  ok(phys / n > 0.95, 'safety car pilotée par la physique (pas de rails) > 95 %')
  ok(contact / Math.max(1, phys) > 0.97, 'au moins 3 roues au contact > 97 %')
  ok(onTrack / Math.max(1, phys) > 0.97, 'sur la piste > 97 %')
  ok(nan === 0, 'aucune valeur non finie')
  ok(maxV * 3.6 > 120 && maxV * 3.6 < 300, 'vitesse de safety car plausible')
}
void run().catch(error => { console.error(error); process.exitCode = 1 })
