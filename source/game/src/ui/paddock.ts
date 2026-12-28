import { wordmark, outline, emblem } from './identity.ts'
export { wordmark, outline, emblem }
import { TEAMS, driverById, teamAccent } from '../data/drivers.ts'
import { careerCalendar, table, type CareerState } from '../core/career.ts'
import { h } from './kit.ts'

const icons:Record<string,string>={
  race:'<path d="M5 22V4c6-5 9 5 16 0v11c-8 5-10-5-16 0"/><path fill="currentColor" stroke="none" d="M5 4l5-1v5H5zm5 4 5 2v5l-5-2zm5-2 6-2v5l-6 1z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="4"/><path d="M7 3v4m10-4v4M3 10h18M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1"/>',
  trophy:'<path d="M7 4h10v5c0 4-2 7-5 7s-5-3-5-7ZM7 6H3c0 4 1 6 5 7m9-7h4c0 4-1 6-5 7m-4 3v4m-4 1h8"/>',
  more:'<circle cx="12" cy="12" r="9"/><path d="M7.8 12H8m3.9 0h.2m3.9 0h.2" stroke-width="2.6"/>',
  car:'<path d="M3 16v-4l2-2 2-5h10l2 5 2 2v4zM5 10h14m-13 3h2m8 0h2M5 17v2m14-2v2"/>',
  pilot:'<path d="M4 19c-3-7-1-16 8-16 5 0 9 4 9 9v5l-9 1-3 3z M21 10H10l3 4h8"/>',
  tune:'<path d="M4 7h9m5 0h2M4 17h3m5 0h8"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="9.5" cy="17" r="2.5"/>',
  gear:'<path d="m9 4 .8-2h4.4l.8 2 2 .9 2-.4 2.4 4-1.6 1.8v3.4l1.6 1.8-2.4 4-2-.4-2 .9-.8 2H9.8L9 20l-2-.9-2 .4-2.4-4 1.6-1.8v-3.4L2.6 8.5l2.4-4 2 .4z"/><circle cx="12" cy="12" r="3.6"/>',
  view:'<path d="M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4M3 15v4a2 2 0 0 0 2 2h4m6 0h4a2 2 0 0 0 2-2v-4"/>',
  close:'<path d="M6 6l12 12M6 18 18 6"/>',
  prev:'<path d="m15 6-6 6 6 6"/>',
  play:'<path d="M8 4v16l12-8z" fill="currentColor"/>',
  back:'<path d="m14 5-7 7 7 7"/>',
  next:'<path d="m10 5 7 7-7 7"/>',
  eye:'<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  timer:'<circle cx="12" cy="13" r="8"/><path d="M10 2h4m-2 3V2m6 5 2-2m-8 8 3-4"/>',
  camera:'<rect x="2" y="6" width="14" height="12" rx="3"/><path d="m16 10 6-3v10l-6-3z"/>',
  pause:'<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  radio:'<path d="M4 14V9a8 8 0 0 1 16 0v5M6 10H4a2 2 0 0 0-2 2v3q0 2 2 2h2zm12 0h2q2 0 2 2v3q0 2-2 2h-2zm2 7q0 4-7 4"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.25"/>',
}
export function glyph(k:string) {
  return `<svg class="symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[k]??icons.more}</svg>`
}
export function action(icon:string,title:string,tap:()=>void,cls='round61') {
  const b=h('button',cls,glyph(icon))
  b.type='button'; b.title=title; b.setAttribute('aria-label',title); b.onclick=tap
  return b
}

/** Read-only snapshot. Only the explicit primary action starts a session. */
export function championshipBoard(state:CareerState,onStart?:()=>void,cta='Accéder au garage') {
  const current=document.getElementById('championship')
  if(current?.hasAttribute('open'))return
  current?.remove()
  const cal=careerCalendar(), round=cal[state.round], driver=driverById(state.driver)
  const modal=h('dialog','ap standings61')
  modal.id='championship'; modal.setAttribute('aria-label','Classement du championnat')
  const cover=h('section','race-cover')
  if(round)cover.style.backgroundImage=`linear-gradient(180deg,#040b1460,#090f19bd 48%,#070d17f2),url("./race78/${round.trackId}.webp")`
  cover.innerHTML=`<div>${wordmark}<p>Saison 2020 · ${round?'Manche '+(state.round+1)+' / '+cal.length:'Classement final'}</p><h1>${round?'GP · '+round.gp:'Fin de saison'}</h1>
    <p>${round?round.name+' · '+round.laps+' tours officiels':'Championnat du monde'}</p></div>${round?outline(round.trackId):glyph('trophy')}
    <div class="my61">${emblem(driver.team)}<div><b>${driver.first} ${driver.last}</b><small>${TEAMS[driver.team].short} · N° ${driver.num}</small></div></div>`
  const content=h('section','rank61'), top=h('div','rankTop61','<h2>Championnat</h2>')
  const close=()=>modal.close()
  top.append(action('close','Fermer',close))
  const tabs=h('div','tabs61'),list=h('div','table61')
  const show=(teams:boolean)=>{
    for(const [i,el] of Array.from(tabs.children).entries())el.setAttribute('aria-pressed',String(i===Number(teams)))
    const rows=table(teams?state.constructors:state.points)
    list.innerHTML=rows.map(([id,pts],i)=>{
      const d=teams?null:driverById(id),team=d?.team??id
      const mine=teams?team===driver.team:id===driver.id
      return `<div class="rankRow61${mine?' mine':''}" style="--tc:${teamAccent(team)}">
      <span>${state.round===0?'–':i+1}</span>${emblem(team)}<div><b>${d?d.first+' '+d.last:TEAMS[team].short}</b>
      <small>${d?TEAMS[team].short:TEAMS[team].name}</small></div><strong>${pts} <small>pts</small></strong></div>`
    }).join('')
    list.scrollTop=0
  }
  for(const name of ['Pilotes','Constructeurs']){const b=h('button','',name);b.onclick=()=>show(name==='Constructeurs');tabs.append(b)}
  show(false)
  const go=h('button','ap-btn',onStart?cta:'Retour')
  go.onclick=()=>{close();onStart?.()}
  content.append(top,tabs,list,go)
  modal.append(cover,content);document.body.append(modal)
  modal.addEventListener('close',()=>modal.remove(),{once:true})
  modal.showModal()
}
