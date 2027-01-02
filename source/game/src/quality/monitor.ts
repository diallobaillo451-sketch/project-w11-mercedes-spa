import {recorder, type Fields} from './recorder.ts'

// Keep only a category and the location in our own compiled bundle. Messages
// and stack text can contain third-party URLs or user-provided strings.
export function fault(error:unknown,where:string){
  if(!recorder.enabled)return
  const e=error instanceof Error?error:null
  const match=e?.stack?.match(/\/assets\/index-[\w-]+\.js:(\d+):(\d+)/)
  const kind=e && /^(Type|Range|Reference|Syntax|Abort|Network|QuotaExceeded|InvalidState|Security|URI|Eval)?Error$/.test(e.name)?e.name:'Error'
  const source=['promesse','erreur','piste','fatal'].includes(where)?where:'jeu'
  recorder.event('error',{kind,source,line:match?Number(match[1]):null,column:match?Number(match[2]):null},true)
}

export function startMonitor(track:string,details:()=>Fields){
  let storage:Storage|undefined
  try{storage=localStorage}catch{ /* private tabs may deny access */ }
  const ua=navigator.userAgent
  const platform=/iPhone|iPad|iPod/.test(ua)||(/Mac/.test(ua)&&navigator.maxTouchPoints>1)?'iOS':
    /Android/.test(ua)?'Android':/Mac/.test(ua)?'macOS':/Windows/.test(ua)?'Windows':'other'
  recorder.start(storage,track,{platform,width:innerWidth,height:innerHeight,dpr:Math.round(devicePixelRatio*10)/10},details)
  const visibility=()=>{
    recorder.flush()
    recorder.event(document.hidden?'hidden':'visible',{},true)
  }
  document.addEventListener('visibilitychange',visibility)
  window.addEventListener('pagehide',()=>{recorder.flush();recorder.event('pagehide',{},true)})
  window.addEventListener('pageshow',e=>{if(e.persisted)visibility()})
  try{
    const observer=new PerformanceObserver(list=>{
      if(!recorder.enabled)return
      for(const row of list.getEntries() as PerformanceResourceTiming[]){
        if(!row.name.startsWith(location.origin+'/'))continue
        const url=row.name.split('?')[0]
        const kind=url.includes('/cars/')?'car':url.includes('/audio/')?'audio':url.includes('/assets/')?'scene':'other'
        recorder.resource(row.duration,row.transferSize||0,row.responseStatus||0,kind)
      }
    })
    observer.observe({type:'resource',buffered:true})
  }catch{ /* Resource Timing is optional */ }
}

interface TimerExtension {TIME_ELAPSED_EXT:number;GPU_DISJOINT_EXT:number}
/** At most one asynchronous timer query in flight, sampled every two
 * seconds. Never wait for readback or use JS time as a substitute. */
export class GpuSampler {
  private ext:TimerExtension|null=null
  private pending:WebGLQuery|null=null
  private open=false
  private next=0
  private gl:WebGL2RenderingContext
  constructor(gl:WebGL2RenderingContext){
    this.gl=gl
    try{this.ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')}catch{ /* unavailable */ }
    if(recorder.enabled)recorder.current.device.gpuTimer=!!this.ext
  }
  begin(now:number):number|null{
    const gl=this.gl,ext=this.ext
    if(!ext || now<this.next)return null
    try{
      if(this.pending){
        if(!gl.getQueryParameter(this.pending,gl.QUERY_RESULT_AVAILABLE)){
          this.next=now+250
          return null
        }
        const ok=!gl.getParameter(ext.GPU_DISJOINT_EXT)
        const ns=ok?gl.getQueryParameter(this.pending,gl.QUERY_RESULT):0
        gl.deleteQuery(this.pending);this.pending=null
        this.next=now+1750
        return ok&&Number.isFinite(ns)?Math.round(ns/100000)/10:null
      }
      this.next=now+250
      if(gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY) || gl.isContextLost())return null
      this.pending=gl.createQuery()
      if(this.pending){
        gl.beginQuery(ext.TIME_ELAPSED_EXT,this.pending)
        this.open=true
      }
    }catch{this.dispose()}
    return null
  }
  end(){
    if(!this.open)return
    this.open=false
    try{this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT)}catch{this.dispose()}
  }
  dispose(){
    this.end()
    try{if(this.pending)this.gl.deleteQuery(this.pending)}catch{ /* context lost */ }
    this.pending=null;this.ext=null
  }
}
