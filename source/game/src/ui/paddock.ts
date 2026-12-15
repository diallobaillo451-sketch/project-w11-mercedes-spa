import {h,ICON,haptic} from './kit.ts'
import {TEAMS,teamAccent, type Circuit} from '../data/drivers.ts'
import {trackForGrandPrix} from '../core/circuit.ts'
import paths from './outlines.json'

export function action(label:string, html:string, fn:()=>void, cls=''){
  const b=h('button','pd '+cls,html)
  b.setAttribute('aria-label',label)
  b.onclick=()=>{haptic();fn()}
  return b
}
export function icon(name:string){return '<i class="pd-icon">'+ICON[name]+'</i>'}
const flags:Record<string,string>={AUT:'🇦🇹',HUN:'🇭🇺',GBR:'🇬🇧',ESP:'🇪🇸',BEL:'🇧🇪',ITA:'🇮🇹',GER:'🇩🇪',BHR:'🇧🇭',UAE:'🇦🇪',AUS:'🇦🇺',CHN:'🇨🇳',CAN:'🇨🇦',FRA:'🇫🇷',BRA:'🇧🇷',SGP:'🇸🇬',MYS:'🇲🇾'}
export function preview(c:Circuit){
  const key=trackForGrandPrix(c.id)
  if(!key)return ''
  return `<img loading="lazy" alt="" src="./shots/${key}.webp"><div class="pd-caption"><strong>${flags[c.country]} ${c.name}</strong><small>${c.gp} · ${c.km.toFixed(3).replace('.',',')} km</small></div><svg class="pd-map" viewBox="0 0 160 96" aria-hidden="true"><path d="${paths[key]}"/></svg>`
}
// Centres of the emblems on the supplied 1536 × 768 team board.
const badges:Record<string,number>={mercedes:165,redbull:312,ferrari:460,mclaren:608,williams:1030,haas:1179}
const vector:Record<string,string>={
 renault:'<path fill="#ffe000" d="M32 2 53 32 32 62 11 32Zm0 10L20 32l12 20 12-20Z" fill-rule="evenodd"/>',
 alphatauri:'<circle cx="32" cy="32" r="24" fill="none" stroke="white" stroke-width="4"/><text x="32" y="40" font-size="24">AT</text>',
 racingpoint:'<path fill="#ef89be" d="M4 13h56L46 25H8zm8 16h31L28 42H16zm8 17h12L23 55Z"/>',
 alfaromeo:'<circle cx="32" cy="32" r="27" stroke="#ddd" stroke-width="2" fill="#822136"/><text x="32" y="40" font-size="24" font-style="italic">AR</text>'
}
export function emblem(team:string){
 const x=badges[team]
 return x ? `<i class="pd-logo" style="background-position:${100*(x-34)/1468}% ${100*(591-25)/718}%"></i>` :
 `<svg class="pd-logo" viewBox="0 0 64 64" text-anchor="middle" fill="white" font-weight="800">${vector[team]??''}</svg>`
}
export function teamButton(team:string, current:boolean, choose:()=>void){
 const b=action(TEAMS[team].name,emblem(team)+'<b>'+TEAMS[team].short+'</b>',choose,'pd-team')
 b.style.setProperty('--team',teamAccent(team))
 b.setAttribute('aria-pressed',String(current))
 return b
}
export function rail(items:HTMLElement[],name:string){
 const list=h('div','pd-list')
 list.append(...items)
 const wrap=h('div','pd-rail')
 const move=(d:number)=>list.scrollBy({left:d*list.clientWidth*.8,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
 wrap.append(action(name+' précédents','‹',()=>move(-1),'pd-arrow'),list,action(name+' suivants','›',()=>move(1),'pd-arrow'))
 requestAnimationFrame(()=>{
    const active=list.querySelector<HTMLElement>('[aria-pressed=true]')
    if(active)list.scrollLeft=active.offsetLeft-Math.floor((list.clientWidth/active.offsetWidth-1)*.5+.15)*(active.offsetWidth+innerWidth*.01)
 })
 return wrap
}
