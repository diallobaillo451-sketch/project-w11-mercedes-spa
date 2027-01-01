/** Local performance history. Only game state, coarse capabilities and timings
 * cross the storage boundary. No request URLs, input traces or raw logs. */
export type Fields = Record<string, number|string|boolean|null>
export type Point = Fields & {
  t:number; track:string; mode:string; frames:number; ms:number; fps:number; target:number
  p95:number; worst:number; stalls:number; js:number; sim:number; render:number; gpuMs:number|null
}
type Entry = {t:number; kind:string; track:string; mode:string; data:Fields}
export type Trace = {
  schema:1; build:string; device:Fields; stage:string; bootMs:number|null
  samples:Point[]; events:Entry[]; marks:{event:Entry; samples:Point[]}[]
  transfer:{resources:number; bytes:number; slow:number; longestMs:number}
}
type Store = Pick<Storage,'getItem'|'setItem'|'removeItem'>
const LIVE='gp79.live', OLD='gp79.previous', OFF='gp79.off'
const round=(v:number)=>Math.round(v*10)/10
function decode(value:string|null):Trace|null{
  if(!value || value.length>180000)return null
  try{
    const r=JSON.parse(value)
    if(r?.schema===1 && Array.isArray(r.samples) && Array.isArray(r.events) && Array.isArray(r.marks)
      && r.samples.every((p:Point)=>p && Number.isFinite(p.fps) && Number.isFinite(p.target))
      && r.events.every((e:Entry)=>e && typeof e.kind==='string' && e.data)
      && r.device && r.transfer)return r
  }catch{ /* interrupted or unavailable storage */ }
  return null
}
function fresh(device:Fields):Trace{
  return {schema:1,build:'V93.1',device,stage:'boot',bootMs:null,samples:[],events:[],marks:[],
    transfer:{resources:0,bytes:0,slow:0,longestMs:0}}
}
function noteworthy(r:Trace){
  return r.samples.length || r.marks.length || r.events.some(e=>['session','fatal','shader','error','gpu-lost','timeout','switch'].includes(e.kind))
}
export function summary(r:Trace){
  let frames=0,ms=0,stalls=0,worst:Point|undefined
  for(const p of r.samples){
    frames+=p.frames;ms+=p.ms;stalls+=p.stalls
    if(!worst || p.worst>worst.worst)worst=p
  }
  return {frames,ms,stalls,fps:ms?round(1000*frames/ms):null,worst}
}
/** Whole race, independent of the 90 s rolling diagnostic log. Quarter-ms
 * buckets up to 256 ms, then 1 ms buckets. Preserve the actual time spent
 * in each bucket, including long stalls. No per-frame allocations. */
export class RaceFrames {
  private count=new Uint32Array(2049)
  private times=new Float64Array(2049)
  private frames=0
  private ms=0
  private stalls=0
  private worst=0
  add(dt:number,target:number){
    if(!Number.isFinite(dt) || dt<=0)return
    const bin=dt<256?Math.floor(dt*4):Math.min(2048,768+Math.floor(dt))
    this.count[bin]++
    this.times[bin]+=dt
    this.frames++
    this.ms+=dt
    this.worst=Math.max(dt,this.worst)
    if(dt>=Math.max(50,2000/target))this.stalls++
  }
  stats(){
    if(!this.frames)return null
    const slow=Math.ceil(this.frames/100)
    let remaining=slow,elapsed=0
    for(let i=this.count.length-1;i>=0 && remaining;i--){
      if(!this.count[i])continue
      const n=Math.min(remaining,this.count[i])
      elapsed+=this.times[i]*n/this.count[i]
      remaining-=n
    }
    return {frames:this.frames,ms:round(this.ms),fps:round(1000*this.frames/this.ms),
      low1:round(1000*slow/elapsed),worst:round(this.worst),stalls:this.stalls}
  }
}
export class Recorder {
  private race:RaceFrames|null=null
  raceStats(){return this.race?.stats()??null}
  enabled=true
  persistent=true
  previous:Trace|null=null
  current=fresh({})
  private store?:Store
  private track=''
  private mode=''
  private clock:()=>number
  private lastSave=0
  private queued=false
  private lastFrame=0
  private lastHitch=-Infinity
  private values=new Float32Array(256)
  private n=0
  private elapsed=0
  private work=0
  private advance=0
  private submit=0
  private stalls=0
  private target=0
  private gpuMs:number|null=null
  private peakTriangles=0
  private peakProbe=0
  private details?:()=>Fields
  constructor(clock=()=>performance.now()){this.clock=clock}
  start(store:Store|undefined,track:string,device:Fields,details:()=>Fields){
    this.store=store;this.track=track;this.details=details
    this.current=fresh(device)
    try{
      this.enabled=store?.getItem(OFF)!=='1'
      const live=decode(store?.getItem(LIVE)??null)
      this.previous=decode(store?.getItem(OLD)??null)
      const interrupted=live?.stage==='boot' && live.bootMs==null && live.events.some(e=>e.kind==='loading')
      if(live && (noteworthy(live) || (interrupted && !this.previous))){
        this.previous=live
        store?.setItem(OLD,JSON.stringify(live))
      }
    }catch{this.persistent=false}
    if(!store)this.persistent=false
    this.event('boot',{},true)
  }
  setEnabled(on:boolean){
    this.enabled=on
    this.race=null
    this.resetFrames()
    try{if(on)this.store?.removeItem(OFF);else this.store?.setItem(OFF,'1')}catch{this.persistent=false}
    if(on)this.event('recording',{},true)
  }
  erase(){
    this.race=null
    const {device,stage}=this.current
    this.current=fresh(device); this.current.stage=stage
    this.previous=null;this.resetFrames();this.lastHitch=-Infinity
    try{this.store?.removeItem(LIVE);this.store?.removeItem(OLD)}catch{this.persistent=false}
  }
  private resetFrames(){
    this.n=this.elapsed=this.work=this.advance=this.submit=this.stalls=this.lastFrame=0
    this.peakTriangles=this.peakProbe=0
    this.gpuMs=null
  }
  private entry(kind:string,data:Fields):Entry{
    return {t:Math.round(this.clock()),kind,track:this.track,mode:this.mode,data}
  }
  event(kind:string,data:Fields={},save=false){
    if(!this.enabled)return
    const list=this.current.events
    // A throwing render loop must not write a report every frame.
    const tail=list.at(-1)
    if((kind==='error'||kind==='shader') && tail?.kind===kind && this.clock()-tail.t<2500){
      tail.data.repeat=Number(tail.data.repeat??1)+1
      return
    }
    list.push(this.entry(kind,data))
    if(list.length>64)list.shift()
    if(save)this.save()
  }
  stage(name:string,track=this.track,mode=this.mode){
    this.flush()
    if(name==='session')this.race=this.enabled&&mode==='race'?new RaceFrames():null
    if(name==='switch'||name==='menu'||name==='results')this.race=null
    this.track=track;this.mode=mode;this.current.stage=name
    this.event(name,{},true)
  }
  mark(reason:string){
    if(!this.enabled)return
    this.flush()
    this.current.marks.push({event:this.entry('marker',{reason}),samples:this.current.samples.slice(-8)})
    if(this.current.marks.length>4)this.current.marks.shift()
    this.event('marker',{reason},true)
  }
  save(){
    if(!this.enabled||!this.store)return
    this.lastSave=this.clock()
    try{
      // Limit synchronous work in WebKit. Longer history stays in RAM.
      const r=this.current
      this.store.setItem(LIVE,JSON.stringify({...r,samples:r.samples.slice(-45)}))
      this.persistent=true
    }catch{this.persistent=false}
  }
  private checkpoint(){
    if(this.queued)return
    if(typeof requestIdleCallback!=='function'){this.save();return}
    this.queued=true
    const trace=this.current
    requestIdleCallback(()=>{
      this.queued=false
      if(trace===this.current && this.clock()-this.lastSave>=5000)this.save()
    },{timeout:800})
  }
  resource(duration:number,bytes:number,code:number,kind:string){
    if(!this.enabled)return
    const net=this.current.transfer
    net.resources++;net.bytes+=bytes
    net.longestMs=Math.max(net.longestMs,Math.round(duration))
    if(duration>=2000)net.slow++
    if(code>=400)this.event('http',{status:code,kind})
  }
  // RAF timestamps include deliberate skipped frames. A menu, load, or
  // background interval is never counted against the driving frame budget.
  frame(now:number,target:number,work:number,advance:number,submit:number,gpu:number|null,triangles=0,probeTriangles=0){
    if(!this.enabled)return
    const delta=now-this.lastFrame
    if(!this.lastFrame || delta<=0){this.lastFrame=now;return}
    this.lastFrame=now
    this.values[this.n++]=delta
    if(this.current.stage==='drive')this.race?.add(delta,target)
    this.peakTriangles=Math.max(this.peakTriangles,triangles)
    this.peakProbe=Math.max(this.peakProbe,probeTriangles)
    this.target=target
    this.elapsed+=delta;this.work+=work;this.advance+=advance;this.submit+=submit
    if(delta>=Math.max(50,2000/target))this.stalls++
    if(gpu!=null)this.gpuMs=gpu
    if(this.elapsed>=1000 || this.n===this.values.length){
      this.flush()
      this.lastFrame=now
      if(now-this.lastSave>=5000)this.checkpoint()
    }
  }
  flush(){
    this.lastFrame=0
    if(!this.enabled||!this.n)return
    const times=this.values.subarray(0,this.n).sort()
    let context:Fields={}
    try{context=this.details?.()??{}}catch{ /* renderer may have been disposed */ }
    const p:Point={...context,t:Math.round(this.clock()),track:this.track,mode:this.mode,
      peakTriangles:this.peakTriangles,peakProbeTriangles:this.peakProbe,
      frames:this.n,ms:round(this.elapsed),target:this.target,fps:round(1000*this.n/this.elapsed),
      p95:round(times[Math.ceil(this.n*.95)-1]),worst:round(times[this.n-1]),stalls:this.stalls,
      js:round(this.work/this.n),sim:round(this.advance/this.n),render:round(this.submit/this.n),gpuMs:this.gpuMs}
    const samples=this.current.samples
    samples.push(p)
    while(samples.length>90 || samples[0].t<p.t-90000)samples.shift()
    if(p.worst>=100 && p.t-this.lastHitch>=4000){
      this.lastHitch=p.t
      this.event('hitch',{ms:p.worst,at:p.metres??null,camera:p.camera??null})
    }
    this.resetFrames()
  }
}
export const recorder=new Recorder()
