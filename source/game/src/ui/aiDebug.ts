import { Vector3, type PerspectiveCamera } from 'three'
import type { RaceSim } from '../race/sim.ts'
import { CornerTrace } from './cornerTrace.ts'

/** Optional DOM layer. No additional WebGL pass or readback. */
const query=new URLSearchParams(location.search).get('aiDebug')
let enabled=!!query && query!=='0'
let root:HTMLDivElement|undefined, line:SVGLineElement, target:SVGCircleElement, stats:HTMLElement
const from=new Vector3(), to=new Vector3(), candidate=new Vector3()
let trace:CornerTrace

export function debugToggle(button:HTMLButtonElement){
  const label=()=>{
    button.setAttribute('aria-pressed',String(enabled))
    button.textContent=enabled?'Masquer la trajectoire IA':'Afficher la trajectoire IA'
  }
  button.onclick=()=>{ enabled=!enabled; label() }
  label()
}

export function showAiDebug(sim:RaceSim|null,camera?:PerspectiveCamera){
  if(!enabled || !sim || !camera){
    if(root)root.hidden=true
    return
  }
  if(!root){
    root=document.createElement('div')
    root.id='aiDebug'
    root.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:18'
    root.innerHTML='<svg width="100%" height="100%"><line stroke="#73ffe4" stroke-width="2.5"/><circle r="6" fill="#062621" stroke="#73ffe4" stroke-width="3"/></svg><div style="position:absolute;left:50%;transform:translateX(-50%);top:max(9%,env(safe-area-inset-top));padding:7px 12px;border-radius:8px;color:white;background:#091018e6;white-space:pre;text-align:center;font:600 12px/1.45 system-ui;font-variant-numeric:tabular-nums"></div>'
    line=root.querySelector('line')!
    target=root.querySelector('circle')!
    stats=root.querySelector('div')!
    trace=new CornerTrace()
    root.appendChild(trace.canvas)
    document.body.appendChild(root)
  }
  let best=Infinity,driver=null
  for(const r of sim.cars){
    if(r.player || r.out || !sim.driverTelemetry(r))continue
    if(query && query!=='1' && query!=='0' && query.toLowerCase()!==r.id)continue
    candidate.set(r.wx,r.wy+.55,r.wz)
    const distance=candidate.distanceToSquared(camera.position)
    candidate.project(camera)
    const visible=Math.max(Math.abs(candidate.x),Math.abs(candidate.y),Math.abs(candidate.z))<=1
    const score=(r===sim.focus ? -1 : distance)+(visible?0:1e8)
    if(score<best){driver=r;best=score;from.copy(candidate)}
  }
  const d=driver && sim.driverTelemetry(driver)
  if(!driver || !d || !d.look){root.hidden=true;return}
  root.hidden=false
  trace.draw(sim,driver)
  const height=sim.track.centre(sim.wrapS(driver.s+d.look)).y
  to.set(d.x,height+.12,d.z).project(camera)
  const inView=best<1e8 && Math.abs(to.z)<=1 && Math.abs(from.z)<=1
  line.style.display=target.style.display=inView?'':'none'
  if(inView){
    const x=String((1+to.x)*innerWidth/2),y=String((1-to.y)*innerHeight/2)
    line.setAttribute('x1',String((1+from.x)*innerWidth/2))
    line.setAttribute('y1',String((1-from.y)*innerHeight/2))
    line.setAttribute('x2',x);line.setAttribute('y2',y)
    target.setAttribute('cx',x);target.setAttribute('cy',y)
  }
  const label=driver.code+'   '+Math.round(3.6*d.actual)+' km/h   ·   Cible '+Math.round(3.6*d.target)+' km/h\nGaz '+Math.round(d.throttle*100)+' %    Frein '+Math.round(d.brake*100)+' %    Visée '+d.look.toFixed(1)+' m'
  const duel=sim.intelligence.duels[driver.i], pitScore=sim.intelligence.windows[driver.i]
  const rival=duel && sim.cars.find(c=>c.i===duel.front)
  let detail=''
  if(duel && rival && duel.lap===driver.laps && rival.laps===driver.laps && rival.dist>driver.dist){
    const plan=duel.intent>.2?'Préparer l’attaque':duel.intent<-.2?'Garder l’aspiration':'Observer'
    detail='\nML au passage · '+plan+' · '+rival.code
  }
  if(pitScore!==undefined)detail+='\nStands · '+(pitScore>.035?'Fenêtre favorable':'Surveiller l’usure')
  if(stats.textContent!==label+detail)stats.textContent=label+detail
}
