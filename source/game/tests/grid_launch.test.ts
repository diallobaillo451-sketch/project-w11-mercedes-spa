// Reproduce a race start from P16 with the Williams. HMAX selects the physical AI budget.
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
  const {SPA_GRID}=await import('../src/race/data.ts')
  const {applyCarPhysics}=await import('../src/physics/cars2020.ts')
  applyCarPhysics('williams')
  const grid=SPA_GRID.filter(x=>x!=='lat')
  grid.splice(15,0,'lat')
  const g = new Game(t, 'race')
  const pitPath = join(trackRoot, 'pitlane.json')
  if (CIRCUIT.optionalAssets.pitlane && existsSync(pitPath)) g.pit = new Pitlane(JSON.parse(readFileSync(pitPath, 'utf8')), CIRCUIT.pit)
  const postsPath = CIRCUIT.marshals ? join(publicRoot, stripPrefix(CIRCUIT.marshals)) : null
  const posts = postsPath && existsSync(postsPath) ? JSON.parse(readFileSync(postsPath, 'utf8')) : undefined


  const DIFF = +(process.env.DIFF ?? 110), LAPS = +(process.env.LAPS ?? 3), SEC = +(process.env.SEC ?? 26)
  g.start('race')
  if (process.env.START_W) g.setWeather(process.env.START_W as any)
  if (process.env.PLAYER_TYRE === 'W' || process.env.PLAYER_TYRE === 'I') g.car.fitTyres(process.env.PLAYER_TYRE)
  const F = g.startField({ kind: 'race', laps: LAPS, player:'lat',grid, seed: +(process.env.SEED ?? 7), posts, exclude: process.env.EXCL ? process.env.EXCL.split(',') : undefined })
  F.difficulty = DIFF
  F.planRace()   // comme main.ts : gommes de départ et plan d'arrêts
  if(process.env.SOLO)for(const r of F.cars)if(!r.player&&r.id!=='ham'){r.mode='garage';r.out='Éliminé'}
  F.ctrl.startFormation()
  F.ctrl.skipFormation()
  F.hybridOn=true
  F.hybridMax=Number(process.env.HMAX??10)
  const p=F.player
  if(process.env.SOLO)p.mode="garage"
  const checkpoints:number[][]=[]
  // BENCH=1 HZ=60 HMAX=10 SEC=32 node tests/grid_launch.test.ts
  // Durée de simulation seule, feux éteints. Aucune conversion en FPS GPU.
  const costs:number[] | null = process.env.BENCH === '1' ? [] : null
  const log=F.cars.map(r=>({driver:r.id,slot:r.slot+1,t100:0,t200:0,loss:0,peak:0,brake:0,vmax:0}))
  let green=-1,frames=0,incidents=0
  const incident=F.physIncident.bind(F)
  F.physIncident=(r,k,y)=>{incidents++;if(process.env.V)console.error(r.id,k,Math.round(r.dist),Math.round(F.t-green));return incident(r,k,y)}
  const hz=Number(process.env.HZ??60)
  const startMode=process.env.START_MODE
  if(startMode && startMode!=='pinned' && startMode!=='clutch')throw Error('Use START_MODE=clutch or pinned')
  // CIRCUIT_ID=redbull SOLO=1 CHECK_T9=1 SEC=202 node tests/grid_launch.test.ts
  const checkT9=process.env.CHECK_T9==='1'
  // CIRCUIT_ID=nurburgring SOLO=1 START_W=rain CHECK_T2=1 SEC=30 node tests/grid_launch.test.ts
  const checkT2=process.env.CHECK_T2==='1'
  if(checkT2 && (!process.env.SOLO || selectedId!=='nurburgring' || !['rain','wet'].includes(process.env.START_W??'')))
    throw Error('T2 requires a wet solo run at the Nürburgring')
  const exits=new Set<number>()
  if(checkT9 && (!process.env.SOLO || selectedId!=='redbull'))throw Error('T9 requires a solo Red Bull Ring run')
  // Frame zero records lights-out after the last red physics step.
  const releaseFrame=1+Math.round(hz*.2)
  for(let n=0;n<hz*(SEC+16);n++){
    if(F.ctrl.placePlayerRequest){
      F.ctrl.placePlayerRequest=false
      const spot=F.gridPos(p.slot)
      g.car.placeAt(spot.s,spot.d,0);g.snapshot();F.syncPlayer(g.car)
      F.ctrl.jumpRef={s:g.car.s,ok:F.ctrl.phase==='lights'}
    }
    // Same deterministic inputs policy on both builds. Drive without
    // the demonstration autopilot's 0.85 s traffic gap.
    if(startMode && (green<0 || frames<releaseFrame)) {
      g.ctl.throttle=1
      g.ctl.brake=startMode==='clutch'?1:0
    } else if (startMode==='pinned' && frames===releaseFrame) {
      if (g.car.speed>.5 || g.launch.state!=='lift') throw Error('Held throttle launched at green')
      g.ctl.throttle=0
    } else if(green>=0 && !process.env.SOLO){
      const input=g.auto.control(g.car)
      if(!process.env.STRESS) {
        for(const other of F.cars) {
          if(other===p||!F.onTrack(other))continue
          const gap=F.road(p.s,other.s)
          if(gap<=0 || Math.abs(other.d-p.d)>2.35)continue
          const dv=p.v-other.v, space=gap-6.1-.1*p.v
          if(dv>0 && space<dv*(p.v+other.v)/38){
            input.throttle=0
            input.brake=Math.max(input.brake,Math.min(1,dv*(p.v+other.v)/Math.max(1,44*space)))
          }
        }
      }
      Object.assign(g.ctl,input)
    }
    const begin = costs && green >= 0 ? performance.now() : 0
    g.advance(1/hz)
    if (costs && green >= 0) costs.push(performance.now()-begin)
    if(F.ctrl.phase==='racing'&&green<0)green=F.t
    if(green<0)continue
    const elapsed=F.t-green
    if(startMode && frames===releaseFrame+3) {
      const expected=(releaseFrame-1+(startMode==='pinned'?1:0))*1000/hz
      if(Math.abs(g.launch.reactionMs-expected)>5)throw Error('Incorrect launch time: '+g.launch.reactionMs)
    }
    if(elapsed>SEC)break
    for(const r of F.cars){
      const o=log[r.i],v=r.v*3.6
      if(!o.t100&&v>100)o.t100=+elapsed.toFixed(3)
      if(!o.t200&&v>200)o.t200=+elapsed.toFixed(3)
      if(elapsed<4) {o.peak=Math.max(o.peak,v);o.loss=Math.max(o.loss,o.peak-v)}
      if(!o.brake && o.vmax>130 && v<o.vmax-3)o.brake=Math.round(r.dist)
      o.vmax=Math.max(o.vmax,v)
    }
    if(process.env.SOLO && frames%(hz/20)===0){
      const car=F.cars.find(r=>r.id==='ham')!
      const v=F.vehicleOf(car)
      if(checkT2 && car.s>=1050 && car.s<=1250){
        if(!v || v.wheelsOut>=4)throw Error('Wet T2 exit failed at '+car.s)
        if(car.s>1235)exits.add(car.laps)
      }
      if(checkT9 && car.s>=3370 && car.s<=3540 && car.laps<3){
        if(!v || v.wheelsOut>=4)throw Error('T9 exit failed on lap '+(car.laps+1))
        if(car.s>3525)exits.add(car.laps)
      }
      if(v)checkpoints.push([+elapsed.toFixed(2),car.laps,+car.dist.toFixed(1),+(car.v*3.6).toFixed(2),+v.throttleApplied.toFixed(3),+v.brakeApplied.toFixed(3),+F.line.k[car.idx].toFixed(4),v.wheelsOut])
    }
    if(frames++%(hz/2)===0 && !process.env.SOLO){
      const field=F.cars.filter(r=>!r.player).sort((a,b)=>a.v-b.v)
      checkpoints.push([+elapsed.toFixed(1),p.pos,Math.round(p.dist),...[p,field[0],field[9],field[18]].map(r=>Math.round(r.v*3.6))])
    }
  }
  if(checkT9 && exits.size!==3)throw Error('Expected three measured T9 exits')
  if(checkT2 && !exits.has(0))throw Error('Missing first wet T2 exit')
  if(green<0||p.slot!==15||F.cars.length!==20||log.some(x=>!Number.isFinite(x.vmax)))throw Error('Invalid start')
  if (costs?.length) {
    costs.sort((a,b)=>a-b)
    const ms=(q:number)=>Number(costs[Math.floor(costs.length*q)].toFixed(3))
    console.log(JSON.stringify({circuit:selectedId, hz, cap:F.hybridMax, n:costs.length,
      simulationMs:{median:ms(.5), p95:ms(.95), p99:ms(.99)}}))
  }
  if (process.env.MAX_DIP && log.some(r=>r.driver!=='lat' && r.loss>Number(process.env.MAX_DIP))) throw Error('Early speed loss exceeded limit')
  console.log(JSON.stringify({circuit:selectedId,diff:DIFF,cap:F.hybridMax,incidents,damaged:F.cars.filter(r=>!r.player&&r.dmg.fw+r.dmg.rw>.2).length,damage:g.car.damage.total,checkpoints,log}))
}
await run()
