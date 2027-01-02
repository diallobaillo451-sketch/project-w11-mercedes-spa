// Phase 6 : plateau IA 100 % physique par difficulté (DIFF), pluie (RAIN_AT s) : npx tsx tests/ai_field_phase6.test.ts
// CIRCUIT_ID choisit la piste ; W11_PUBLIC_ASSETS peut pointer vers l’arbre statique gh-pages pour réutiliser ses assets.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// CORRIDOR=590,710 measures an interval in metres at 10 Hz. Use the same
// seed for the field and stochastic damage when comparing two builds.
const random=Math.random
async function run() {
  const corridor=process.env.CORRIDOR?.split(',').map(Number)
  if(corridor || process.env.SOLO){
    if(corridor && (corridor.length!==2 || !corridor.every(Number.isFinite) || corridor[0]<0 || corridor[0]>=corridor[1]))
      throw new Error('CORRIDOR doit contenir deux abscisses croissantes en mètres')
    let fixed=Number(process.env.SEED??7)
    Math.random=()=>((fixed=(Math.imul(fixed,1664525)+1013904223)>>>0)/4294967296)
  }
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
  const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2),true,CIRCUIT.id)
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

  // ── phase 6 : plateau 100 % physique, une difficulté, pluie optionnelle
  const DIFF = +(process.env.DIFF ?? 85), LAPS = +(process.env.LAPS ?? 3), RAIN_AT = +(process.env.RAIN_AT ?? -1), SEC = +(process.env.SEC ?? 400)
  g.start('race')
  if (process.env.START_W) g.setWeather(process.env.START_W as any)
  if (process.env.PLAYER_TYRE === 'W' || process.env.PLAYER_TYRE === 'I') g.car.fitTyres(process.env.PLAYER_TYRE)
  const F = g.startField({ kind: 'race', laps: LAPS, player: process.env.P ?? 'ham', seed: +(process.env.SEED ?? 7), posts, exclude: process.env.EXCL ? process.env.EXCL.split(',') : undefined })
  F.difficulty = DIFF
  F.intelligence.enabled = process.env.ML !== '0'
  F.planRace()   // comme main.ts : gommes de départ et plan d'arrêts
  const msgs: string[] = []
  F.onMsg = m => { msgs.push(m.text); if (process.env.V) console.log(m.t.toFixed(1), m.text) }
  // Flying lap to isolate the pedals from overtaking, traffic and the start.
  // Example: CIRCUIT_ID=monza SOLO=ver SEED=7 DIFF=110
  if(process.env.SOLO){
    const r=F.cars.find(c=>!c.player && c.id===process.env.SOLO)
    if(!r)throw new Error('Choisir un pilote IA engagé')
    F.hybridOn=true
    F.ctrl.phase='racing';F.ctrl.goT=0;F.t=21
    for(const other of F.cars)if(other!==r){other.mode='garage';other.out='garage'}
    Object.assign(r,{mode:'race',laps:0,v:68,s:0,d:F.line.e[0],idx:0,dist:0,lastS:0,lapT0:F.t,sector:0,err:null})
    F.focus=r
    const start=F.t
    // Optional lap trace for comparing the measured pass with the line.
    // Keep every physical step for the boundary checks, sample the chart
    // every three metres (including the real XZ position in a slide).
    const trace=process.env.SOLO_TRACE
    const samples:number[][]=[]
    let nextS=0
    let outside=0,fourOut=0,nearEdge=0,minimum=Infinity,locking=0
    for(let n=0;n<60*200 && r.laps<1 && !r.out;n++){
      F.step(1/60)
      const i=F.idxOf(r.s),margin=Math.min(t.wr[i]-r.d,t.wl[i]+r.d)
      if(margin<0)outside++
      if(margin<1)nearEdge++
      minimum=Math.min(minimum,margin)
      const car=F.vehicleOf(r)
      const aim=F.driverTelemetry(r)
      if(!car || !aim || !Number.isFinite(aim.target+aim.actual+aim.look+aim.x+aim.z) ||
        !(aim.throttle>=0 && aim.throttle<=1 && aim.brake>=0 && aim.brake<=1) || aim.throttle*aim.brake>0)
        throw new Error('Pilotage physique ou télémétrie invalide')
      if(car.wheelsOut===4)fourOut++
      if(trace && r.s>=nextS){
        const l=F.line
        samples.push([r.s,car.pos[0],car.pos[2],l.x[i],l.z[i],t.cx[i]+t.tz[i]*t.wl[i],
          t.cz[i]-t.tx[i]*t.wl[i],t.cx[i]-t.tz[i]*t.wr[i],t.cz[i]+t.tx[i]*t.wr[i],
          r.v*3.6,aim.target*3.6,aim.brake,aim.throttle,margin,r.d-l.e[i]].map(x=>+x.toFixed(2)))
        nextS+=3
      }
      if(car?.wheels.some(w=>w.contact && w.kappa<-.3))locking++
    }
    console.log('SOLO '+JSON.stringify({circuit:CIRCUIT.id,id:r.id,lap:+(F.t-start).toFixed(3),
      outside,fourOut,nearEdge,minimum,locking}))
    if(r.laps!==1 || r.out || !Number.isFinite(minimum))throw new Error('Tour de référence incomplet')
    if(trace)writeFileSync(trace,JSON.stringify({name:CIRCUIT.name,id:CIRCUIT.id,driver:r.id,difficulty:DIFF,
      lap:F.t-start,length:t.length,ds:t.ds,turns:F.corners.turns,columns:['metres','x','z','lineX','lineZ',
        'leftX','leftZ','rightX','rightZ','kmh','targetKmh','brake','throttle','margin','offset'],samples}))
    if(process.env.CLEAN_SOLO==='1' && (outside || fourOut))throw new Error('Sortie de piste en tour lancé')
    return
  }
  F.ctrl.startFormation(); F.ctrl.skipFormation()
  F.hybridOn = process.env.HYB !== '0'; F.hybridMax = +(process.env.HMAX ?? 19)
  const inc = { spin: 0, stuck: 0, wreck: 0 }
  const pi = F.physIncident.bind(F)
  F.physIncident = (r, k, y) => {
    inc[k]++
    if (process.env.INCIDENTS) console.log('INCIDENT', k, r.code, 's(m)', Math.round(r.s), 't(s)', F.t.toFixed(2))
    return pi(r, k, y)
  }
  const p = F.player; let offSum = 0, offN = 0, t0 = -1, passes = 0, prev = new Map<string, number>(), rained = false, physMs = 0, physN = 0
  const prevPit = new Set<number>()
  let samples=0, edgeExcursions=0
  let observed=0, outside=0, nearEdge=0, speedSum=0, physical=0, fourOut=0
  const toFinish=process.env.TO_FINISH==='1'
  let resets=0, stoppedTime=0, longestStop=0
  // The original benchmark feeds one physics tick at a time. Exercise
  // frame accumulation as well for a full race at 60 rendered frames/s.
  const fps=toFinish?60:240
  const seen=new Set<number>()
  const PROF = !!process.env.PROF, prof = new Map<string, number>()
  if (PROF) console.log('PHYSK', (F as any).physK)
  for (let k = 0; k < fps * (SEC + 20); k++) {
    if (F.ctrl.placePlayerRequest) { F.ctrl.placePlayerRequest = false; const gp = F.gridPos(p.slot); g.car.placeAt(gp.s, gp.d, 0); g.snapshot(); F.syncPlayer(g.car); F.ctrl.jumpRef = { s: g.car.s, ok: F.ctrl.phase === 'lights' } }
    g.autopilot = F.ctrl.phase === 'racing' || (toFinish && F.ctrl.phase==='chequered')
    const a = performance.now(); g.advance(1 / fps); physMs += performance.now() - a; physN+=240/fps
    if (F.ctrl.phase === 'racing' && t0 < 0) t0 = F.t
    if (t0 < 0) continue
    if(toFinish){
      if(g.events.reset)resets++
      const stopped=F.ctrl.phase==='racing' && g.car.speed<1 && g.car.offTrack && !g.inPit
      stoppedTime=stopped?stoppedTime+1/fps:0
      longestStop=Math.max(longestStop,stoppedTime)
    }
    const el = F.t - t0
    if(corridor && k%(fps/10)===0){
      for(const r of F.cars){
        if(r.player || r.mode!=='race' || r.inPit || (r.err && r.err.kind!=='launch'))continue
        if(r.s<corridor[0] || r.s>=corridor[1])continue
        const i=F.idxOf(r.s)
        const room=Math.min(t.wr[i]-r.d,t.wl[i]+r.d)
        if(room<0)outside++
        const car=F.vehicleOf(r)
        if(car){physical++;if(car.wheelsOut===4)fourOut++}
        if(room<1)nearEdge++
        speedSum+=3.6*r.v
        observed++
        seen.add(r.i)
      }
    }
    if (RAIN_AT >= 0 && !rained && el > RAIN_AT) { rained = true; g.weatherTarget = (process.env.RAIN_W ?? 'wet') as any; console.log(`pluie à t+${el.toFixed(0)} s`) }
    if (k % (fps/4) === 0) {   // dépassements entre IA (changement d'ordre en piste, hors arrêts)
      const ord = F.ordered().filter(r => !r.player && F.onTrack(r) && r.mode === 'race')
      if (process.env.PIT_TRACE) for (const r of F.cars) if (r.wantPit && r.mode === "pit" && !prevPit.has(r.i)) { console.log("PIT", r.code, r.wantPit); prevPit.add(r.i) }
      for (const r of ord) {
        const i=F.idxOf(r.s)
        if (!r.inPit && r.laps>0) {
          samples++
          if (r.d+1>t.wr[i] || 1-r.d>t.wl[i]) edgeExcursions++
        }
        offSum += Math.abs(r.d - F.line.e[F.idxOf(r.s)]); offN++ }
      ord.forEach((r, q) => { const o = prev.get(r.code); if (o !== undefined && q < o && el > 20) passes += o - q; prev.set(r.code, q) })
    }
    if (process.env.WATCH && k % (fps * 5) === 0) for (const c of process.env.WATCH.split(',')) { const r = F.cars.find(x => x.code === c.toUpperCase()); if (r) console.log(`  ${r.code} t+${el.toFixed(0)} mode ${r.mode} s ${r.s.toFixed(0)} v ${(r.v * 3.6).toFixed(0)} pneu ${r.tyre.c} wantPit ${r.wantPit ?? '-'} tours ${r.laps} phys ${F.drives(r)}`) }
    if (process.env.SPD && k % (240 * 4) === 0) { const A = F.cars.filter(r => !r.player && F.onTrack(r)); const vs = A.map(r => r.v * 3.6).sort((x, y) => x - y); console.log(`SPD t+${el.toFixed(0)} v med ${vs[vs.length >> 1]?.toFixed(0)} min ${vs[0]?.toFixed(0)} | s tête ${Math.max(...A.map(r => r.dist)).toFixed(0)} queue ${Math.min(...A.map(r => r.dist)).toFixed(0)} | lents: ${A.filter(r => r.v < 15).map(r => r.code + '@' + r.s.toFixed(0) + (F.drives(r) ? '' : '*') + r.mode).join(' ')}`) }
    if (PROF) for (const r of F.cars) { if (r.laps > 2 || !F.onTrack(r)) continue; const key = r.code + ':' + r.laps + ':' + Math.floor(r.s / 200); prof.set(key, (prof.get(key) ?? 0) + 1 / fps) }
    if (k % (fps * 30) === 0) console.log(`t+${el.toFixed(0)} pluie ${F.wetness().toFixed(2)} | ` + F.ordered().slice(0, 6).map(r => `${r.code}${r.tyre.c}`).join(' '))
    if ((toFinish ? p.finished || !!p.out : F.ordered()[0].laps >= LAPS) || el > SEC) break
  }
  const ai = F.cars.filter(r => !r.player)
  const bests = ai.map(r => r.best).filter(Number.isFinite).sort((a, b) => a - b)
  const med = bests[bests.length >> 1]
  const wetTyres = ai.filter(r => r.tyre.c === 'I' || r.tyre.c === 'W').length
  const dnf = ai.filter(r => r.mode === 'dnf').length
  const dmgd = ai.filter(r => r.dmg.fw > 0.6 || r.dmg.rw > 0.6).length
  const res = { samples, edgeExcursions, DIFF, rain: RAIN_AT >= 0 || g.env.wetness > .3, best: +bests[0]?.toFixed(3), median: +med?.toFixed(3), passes, spins: inc.spin, stuck: inc.stuck, wrecks: inc.wreck, dnf, dmgParts: dmgd, wetTyres, pits: ai.reduce((total,r)=>total+r.stops,0), pitMessages: msgs.filter(m => /stand|pit/i.test(m)).length, physUsPerStep: +(physMs * 1000 / physN).toFixed(0), horsLigne: +(offSum / Math.max(1, offN)).toFixed(2) }
  if (process.env.LAPT) for (const r of ai) console.log('  tours', r.code, F.drives(r) ? 'phys' : '1D', (r.lapTimes ?? []).map((x: number) => x.toFixed(1)).join(' '))
  if (PROF) { const lines: string[] = []; for (const [k2, v2] of prof) lines.push(k2 + ' ' + v2.toFixed(3)); console.log('PROF ' + lines.join(';')) }
  console.log('RESULT ' + JSON.stringify(res))
  console.log('ML ' + JSON.stringify(F.intelligence.stats))
  if(corridor){
    if(!observed)throw new Error('Aucun passage observé')
    console.log('CORRIDOR '+JSON.stringify({circuit:CIRCUIT.id,corridor,drivers:seen.size,observed,outside,nearEdge,physical,fourOut,kmh:+(speedSum/observed).toFixed(1)}))
  }
  let ok = true
  if(toFinish){
    console.log('FINISH '+JSON.stringify({laps:p.laps,finished:p.finished,out:p.out,time:F.t,
      seconds:p.finishT-F.ctrl.goT,position:p.pos,metres:g.car.s,speed:g.car.speed,
      damage:g.car.damage.total,resets,longestStop}))
    if(!p.finished || p.out || !Number.isFinite(p.finishT))ok=false
    if(process.env.CLEAN_FINISH==='1' && (resets || p.laps!==LAPS))ok=false
  }
  if (!(bests.length >= 15)) { console.error('ÉCHEC : trop peu de tours chronométrés', bests.length); ok = false }
  if (RAIN_AT >= 0 && wetTyres < 10) { console.error('ÉCHEC : sous la pluie, seulement', wetTyres, 'IA en pneus pluie/inter'); ok = false }
  if (dnf > 4) { console.error('ÉCHEC : trop d’abandons', dnf); ok = false }
  // A long queue can recover and still satisfy the timed-lap and DNF checks.
  // Set a comparison budget explicitly for each circuit, seed and race length.
  if (process.env.MAX_STUCK !== undefined) {
    const limit = Number(process.env.MAX_STUCK)
    if (!Number.isInteger(limit) || limit < 0) throw new Error('MAX_STUCK doit être un entier positif ou nul')
    if (inc.stuck > limit) { console.error('ÉCHEC : signalements de blocage', inc.stuck, 'maximum', limit); ok = false }
  }
  if (!ok) process.exitCode = 1
}

void run().catch(error => { console.error(error); process.exitCode = 1 }).finally(()=>{ Math.random=random })
