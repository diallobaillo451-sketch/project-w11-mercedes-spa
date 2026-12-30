import assert from 'node:assert/strict'
import {Recorder,summary,recorder} from '../src/quality/recorder.ts'
import {GpuSampler,fault} from '../src/quality/monitor.ts'
import {describe} from '../src/ui/shareTrace.ts'

let t=1000
const values=new Map<string,string>()
const store={
  getItem:(k:string)=>values.get(k)??null,
  setItem:(k:string,v:string)=>values.set(k,v),
  removeItem:(k:string)=>values.delete(k)
}
function boot(){
  const r=new Recorder(()=>t)
  r.start(store,'spa',{platform:'iOS'},()=>({car:'ferrari',metres:420,quality:'low'}))
  return r
}
let r=boot()
{
  const race=new Recorder()
  race.stage('session','spa','race')
  race.stage('drive')
  let time=100
  const render=(dt:number)=>race.frame(time+=dt,60,1,1,1,null)
  render(0)
  for(let n=0;n<198;n++)render(10)
  render(100)
  race.stage('pause')
  time+=60000
  race.stage('drive')
  render(0)
  render(300)
  assert.deepEqual(race.raceStats(),{frames:200,ms:2380,fps:84,low1:5,worst:300,stalls:2})
  for(let n=0;n<10000;n++)render(10)
  assert.equal(race.raceStats()?.frames,10200)
  assert.equal(race.raceStats()?.worst,300)
  assert.ok(race.current.samples.length<=90)
  race.stage('session','spa','race')
  assert.equal(race.raceStats(),null)
  race.stage('drive')
  render(0);render(11)
  race.setEnabled(false)
  assert.equal(race.raceStats(),null)
}
{
  const check=boot()
  check.frame(1000,30,4,1,3,null)
  check.frame(1050,30,4,1,3,null,2000000,870000)
  check.frame(1100,30,4,1,3,null,710000,0)
  check.flush()
  assert.equal(check.current.samples[0].peakProbeTriangles,870000)
  assert.equal(check.current.samples[0].peakTriangles,2000000)
  check.frame(1200,30,4,1,3,null)
  check.frame(1300,30,4,1,3,null,340000,0)
  check.flush()
  assert.equal(check.current.samples[1].peakProbeTriangles,0)
  assert.equal(check.current.samples[1].peakTriangles,340000)
}
const frame=(delta=20)=>r.frame(t+=delta,50,5,1,3,null)
r.stage('session','spa','race')
r.stage('drive')
frame()
for(let i=0;i<50;i++)frame()
const p=r.current.samples[0]
assert.equal(p.fps,50)
assert.equal(p.frames,50)
assert.equal(p.stalls,0)
assert.equal(p.gpuMs,null)
assert.equal(p.js,5)
assert.equal(p.sim,1)
assert.equal(p.render,3)
for(let i=0;i<40;i++)frame()
frame(200)
assert.equal(r.current.samples.at(-1)?.worst,200)
assert.equal(r.current.samples.at(-1)?.p95,20)
assert.equal(summary(r.current).fps,45.5)
assert.equal(summary(r.current).stalls,1)
assert.equal(r.current.events.at(-1)?.kind,'hitch')
r.stage('pause')
t+=60000
r.stage('drive')
frame()
for(let i=0;i<50;i++)frame()
assert.equal(r.current.samples.at(-1)?.worst,20)
for(let i=0;i<5;i++)r.mark('saccade '+i)
assert.equal(r.current.marks.length,4)
for(let i=0;i<5100;i++)frame()
assert.equal(r.current.samples.length,90)
assert.equal(r.current.marks[0].samples[0].track,'spa')
r.resource(2700,1234,404,'car')
assert.equal(r.current.transfer.slow,1)
r.event('gpu-lost',{},true)
assert(values.get('gp79.live')!.length<100000)
// New document, no unload event. An intervening boot must not erase the incident.
r=boot()
assert.equal(r.previous?.samples.length,45)
assert.equal(r.previous?.events.at(-1)?.kind,'gpu-lost')
assert(describe(r.previous!).includes('gpu-lost'))
r.stage('menu')
r=boot()
assert.equal(r.previous?.marks.length,4)
r.setEnabled(false)
const old=store.getItem('gp79.live')
for(let i=0;i<500;i++)frame()
r.event('shader',{},true)
assert.equal(store.getItem('gp79.live'),old)
r.erase()
r=boot()
assert(!r.enabled)
assert.equal(r.previous,null)
assert.equal(values.size,1)
r.setEnabled(true)
for(let i=0;i<120;i++)r.event('http',{status:404})
assert.equal(r.current.events.length,64)
for(const corrupt of ['{','[3]','{"schema":1,"events":[]}']){
  store.setItem('gp79.live',corrupt)
  assert.doesNotThrow(boot)
}
const blocked=new Recorder(()=>t)
blocked.start({getItem(){throw Error()},removeItem(){throw Error()},setItem(){throw Error()}},'spa',{},()=>({}))
assert.equal(blocked.persistent,false)
blocked.stage('session')
assert.equal(blocked.current.events.at(-1)?.kind,'session')
recorder.start(store,'spa',{},()=>({}))
fault(new TypeError('https://example.org/private?secret=1234'),'erreur')
assert(!JSON.stringify(recorder.current).includes('secret'))
assert.equal(recorder.current.events.at(-1)?.data.kind,'TypeError')

let ready=false,disjoint=false,reads=0,deleted=0
const gl={
  QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,
  getExtension:()=>({TIME_ELAPSED_EXT:3,GPU_DISJOINT_EXT:4}),
  getQuery:()=>null,isContextLost:()=>false,createQuery:()=>({}),
  beginQuery(){},endQuery(){},getParameter:()=>disjoint,
  getQueryParameter(_q:unknown,id:number){if(id===1)return ready;reads++;return 4560000},
  deleteQuery(){deleted++}
}
const gpu=new GpuSampler(gl as unknown as WebGL2RenderingContext)
assert.equal(gpu.begin(0),null);gpu.end()
assert.equal(gpu.begin(300),null);assert.equal(reads,0)
ready=true
assert.equal(gpu.begin(600),4.6)
assert.equal(gpu.begin(2700),null);gpu.end()
disjoint=true
assert.equal(gpu.begin(3000),null)
assert.equal(reads,1);assert.equal(deleted,2)
gpu.dispose()
console.log('OK · cadence, long frames, pause, recovery, storage limits, privacy, disjoint GPU timings')
