import type { Setup } from '../physics/vehicle.ts'
import type { Settings } from './settings.ts'
import { CARS2020 } from '../physics/cars2020.ts'
import { adjust, applyPreset, displayValue, mechanicalKeys, recallMechanical, sections, type Adjustment, type Part, type Preset } from '../physics/setupBook.ts'
import type { SetupView } from '../render/setupView.ts'
import { h, haptic } from './kit.ts'
import { emblem } from './identity.ts'
import { testSetup } from '../physics/setupTest.ts'

type Session = Pick<Settings,'blanketF'|'blanketR'|'autoDrs'|'ersMode'|'weather'>
export interface WorkshopHost {
  car:string; track:string; trackName:string; initial:Setup; fuel:number; fuelAdvice:number
  options:Session; garage:boolean; lockedCompound?:string
  preview(stage:HTMLElement):SetupView
  commit(draft:Setup,fuel:number,options:Session):void
  cancel():void
}

const fixed=(x:number)=>String(+x.toFixed(2)).replace('.',',')
function fill(input:HTMLInputElement,v:number){
  input.value=String(v)
  input.style.setProperty('--p',100*(+input.value- +input.min)/(+input.max- +input.min)+'%')
}
const value=(s:Setup,a:Adjustment)=>fixed(displayValue(s,a))+(a.unit==='°'?'':' ')+a.unit
const parts:Record<Part,string>={
  nose:'Aileron avant',tail:'Aileron arrière',front:'Train avant', rear:'Train arrière',floor:'Fond plat',
  brakesF:'Frein avant',brakesR:'Frein arrière',tyresF:'Roue avant',tyresR:'Roue arrière',diff:'Différentiel',engine:'Groupe motopropulseur',
}
function button(label:string, action:()=>void, cls='') {
  const b=h('button',cls); b.textContent=label;b.type='button'
  b.onclick=()=>{haptic();action()}
  return b
}
const select=(choices:string[][],initial:string,onChange:(v:string)=>void)=>{
  const el=h('select')
  for (const [id,label] of choices)el.add(new Option(label,id))
  el.value=initial
  el.onchange=()=>{haptic();onChange(el.value)}
  return el
}
export function setupStudio(panel:HTMLElement,host:WorkshopHost) {
  const draft={...host.initial}, opt={...host.options}
  const slot='w11.mechanical.'+host.car+'.'+host.track
  let fuel=host.fuel, page=0, focus:Part='nose', exploded=false
  const body=panel.querySelector<HTMLElement>('#panelBody')!, close=panel.querySelector<HTMLElement>('#panelClose')!
  const title=panel.querySelector<HTMLElement>('#panelTitle')!, header=title.parentElement!
  const back=button('Annuler',host.cancel,'tuneCancel')
  const car=CARS2020[host.car]
  panel.classList.add('setup70')
  body.replaceChildren()
  title.innerHTML=emblem(car.team)
  const name=h('strong');name.textContent=car.chassis.split(' (')[0].replace('Mercedes-AMG F1 W11 EQ Performance','Mercedes W11')
  const track=h('span');track.textContent=host.trackName
  title.append(name,track)
  const saveText=close.textContent
  close.textContent=host.garage?'Valider le projet':'Appliquer'
  header.prepend(back)
  const nav=h('nav','tuneNav'), rail=h('div','tuneRail'), list=h('div','tuneList')
  const stage=h('div','tuneStage'), target=h('div','tuneOrbit ap-drag')
  const tools=h('div','tuneTools'), note=h('div','tuneNote'), detail=h('p'), label=h('strong'), reset=h('div','tuneReset')
  const current=h('span','tuneCurrent'), mode=h('span','tuneMode')
  const info=h('div','tuneInfo')
  info.append(mode,label,current)
  note.append(info,detail)
  stage.append(target,tools,note)
  rail.append(reset,list)
  body.append(nav,rail,stage)
  const view=host.preview(target)
  const sectionsNames=[...sections.map(s=>s.name),'Départ']
  const tabs=sectionsNames.map((name,i)=>button(name,()=>jump(i)))
  nav.append(...tabs)
  let active:Adjustment|undefined, advice='', selected:HTMLElement|undefined
  const whole=button('Ensemble',()=>{view.overview=!view.overview;view.zoom=1;sync()})
  const split=button('Vue éclatée',()=>{exploded=!exploded;view.overview=false;view.zoom=1;sync()})
  const minus=button('−',()=>{view.zoom=Math.max(.7,view.zoom-.15);sync()},'lens')
  const plus=button('+',()=>{view.zoom=Math.min(1.9,view.zoom+.15);sync()},'lens')
  minus.setAttribute('aria-label','Reculer');plus.setAttribute('aria-label','Agrandir')
  const results=h('section','tuneResults')
  results.hidden=true
  results.setAttribute('aria-live','polite')
  stage.append(results)
  let frame=0
  const stopTest=()=>{
    cancelAnimationFrame(frame);frame=0
    results.hidden=true
    test.setAttribute('aria-pressed','false')
  }
  const test=button('Banc',()=>{
    if(!results.hidden) {stopTest();return}
    test.setAttribute('aria-pressed','true')
    results.textContent='Simulation en ligne droite…'
    results.hidden=false
    // Deux véhicules privés. Les calculs sont découpés pour laisser la main
    // aux contrôles tactiles et à la caméra, même au premier essai.
    const trials=[testSetup(host.initial,host.fuel,host.options.blanketF,host.options.blanketR),
      testSetup(draft,fuel,opt.blanketF,opt.blanketR)]
    const values:Record<string,number>[]=[]
    function tick(){
      const end=performance.now()+4
      do {
        const step=trials[values.length].next()
        if(step.done)values.push(step.value)
      } while(values.length<2 && performance.now()<end)
      if(values.length<2){ frame=requestAnimationFrame(tick);return }
      const table=h('table')
      const header=table.insertRow()
      for (const t of ['Banc sur sec','Initial','Projet','Écart'])header.insertCell().textContent=t
      for(const [key,name] of [['down','Appui · kN'],['drag','Traînée · kN'],['balance','Part avant · %'],['accel','100 → 200 · s'],['braking','250 → 100 · m']]) {
        // L'écart doit être lisible à la précision des deux valeurs affichées.
        const tr=table.insertRow(), precision=key==='accel'?3:2
        const a=+values[0][key].toFixed(precision), b=+values[1][key].toFixed(precision)
        const fmt=(n:number)=>Number.isFinite(n)?n.toFixed(precision).replace('.',','):'—'
        tr.insertCell().textContent=name
        for(const v of [a,b])tr.insertCell().textContent=fmt(v)
        tr.insertCell().textContent=(b>a?'+':'')+fmt(b-a)
      }
      results.replaceChildren(table,h('small','','Vitesses en km/h · aéro à 250 km/h à hauteur statique · DRS fermé · boîte auto · pneus neufs.'))
    }
    frame=requestAnimationFrame(tick)
  })
  test.setAttribute('aria-label','Banc d’essai')
  tools.append(whole,split,test,minus,plus)
  const preset=select([['','Réglages rapides'],['base','Équilibré'],['speed','Vitesse de pointe'],['grip','Appui élevé'],['wet','Pluie'],['saved','Rappeler ma fiche'],['undo','Valeurs à l’ouverture']], '',v=>{
    if(!v)return
    preset.value=''
    if(v==='saved'){
      try {
        if(!recallMechanical(draft,JSON.parse(localStorage.getItem(slot)??'null'))){
          detail.textContent='Aucune fiche enregistrée pour cette voiture sur ce circuit.';return
        }
      } catch {detail.textContent='Fiche indisponible sur cet appareil.';return}
    }else if(v==='undo'){Object.assign(draft,host.initial);Object.assign(opt,host.options);fuel=host.fuel}
    else applyPreset(draft,v as Preset)
    jump(page)
  })
  preset.setAttribute('aria-label','Réglages rapides')
  const save=button('Sauver la fiche',()=>{
    try {
      localStorage.setItem(slot, JSON.stringify(Object.fromEntries(mechanicalKeys.map(key=>[key,draft[key]]))))
      detail.textContent='Fiche mécanique enregistrée pour cette monoplace et ce circuit.'
    } catch {detail.textContent='Stockage local indisponible.'}
  })
  reset.append(preset,save)
  const links=new Map<Adjustment,{range:HTMLInputElement;val:HTMLElement;row:HTMLElement}>()
  function sync(){
    stopTest()
    const canSplit=focus!=='floor' && focus!=='engine'
    split.hidden=!canSplit
    split.setAttribute('aria-pressed',String(canSplit&&exploded&&!view.overview))
    whole.setAttribute('aria-pressed',String(view.overview))
    view.update(draft,focus,canSplit&&exploded)
    for (const [a,{val,range,row}] of links){
      fill(range,displayValue(draft,a))
      val.textContent=value(draft,a)
      row.classList.toggle('changed',draft[a.key]!==host.initial[a.key])
      row.classList.toggle('focused',a===active)
    }
    const cut=view.exploded && ['front','rear','brakesF','brakesR','diff'].includes(focus)
    mode.textContent=view.overview?'Vue d’ensemble':cut?'Coupe illustrative':'Vue 3D'
    label.textContent=active?.name??parts[focus]
    current.textContent=active?value(draft,active):''
    detail.textContent=advice
  }
  function point(a:Adjustment){
    if(focus!==a.part) view.zoom=1
    active=a;focus=a.part;advice=a.advice
    view.overview=false
    sync()
  }
  function slider(a:Adjustment){
    const row=h('div','tuneItem'), head=h('div','tuneLine')
    row.dataset.key=a.key
    const name=button(a.name,()=>point(a),'tuneName')
    const val=h('output')
    const range=h('input'); range.type='range'
    range.setAttribute('aria-label',a.name)
    range.min=String(a.min);range.max=String(a.max);range.step=String(a.step)
    const update=(v:number)=>{adjust(draft,a,v);point(a)}
    const step=(d:number)=>{
      const b=button(d<0?'−':'+',()=>update(displayValue(draft,a)+a.step*d),'step')
      b.setAttribute('aria-label',(d<0?'Diminuer ':'Augmenter ')+a.name);return b
    }
    range.oninput=()=>update(Number(range.value))
    range.onpointerdown=()=>point(a)
    range.onfocus=()=>point(a)
    const line=h('div','tuneScale');line.append(step(-1),range,step(1))
    head.append(name,val);row.append(head,line)
    links.set(a,{val,range,row});list.append(row)
  }
  function choice<T extends string>(name:string,choices:string[][],initial:T,part:Part,tip:string,fn:(v:T)=>void) {
    const row=h('label','tuneChoice'), title=h('span');title.textContent=name
    const focusRow=()=>{active=undefined;focus=part;advice=tip;view.overview=false;sync()}
    const c=select(choices,initial,v=>{fn(v as T);focusRow()})
    c.onfocus=focusRow;c.setAttribute('aria-label',name)
    row.append(title,c);list.append(row);return c
  }
  function amount(name:string,min:number,max:number,step:number,get:()=>number,write:(v:number)=>void,unit:string,part:Part,tip:string) {
    const row=h('div','tuneItem'), line=h('div','tuneLine'), scale=h('div','tuneScale'), val=h('output')
    const input=h('input');input.type='range';input.min=String(min);input.max=String(max);input.step=String(step)
    input.setAttribute('aria-label',name)
    const show=()=>{fill(input,get());val.textContent=fixed(get())+' '+unit}
    const reveal=()=>{active=undefined;focus=part;view.overview=false;advice=tip;sync()
      label.textContent=name;current.textContent=val.textContent}
    const change=(x:number)=>{write(Math.min(max,Math.max(min,x)));show();reveal()}
    input.oninput=()=>change(+input.value);input.onfocus=reveal
    line.append(button(name,reveal,'tuneName'),val)
    scale.append(button('−',()=>change(get()-step),'step'),input,button('+',()=>change(get()+step),'step'))
    row.append(line,scale);list.append(row);show()
  }
  function jump(i:number) {
    page=i;view.zoom=1;links.clear();list.replaceChildren();list.scrollTop=0;selected=tabs[i]
    for(const t of tabs)t.setAttribute('aria-pressed',String(t===selected))
    nav.scrollLeft=selected.offsetLeft+selected.offsetWidth/2-nav.clientWidth/2
    const section=sections[i]
    if(section){
      if(section.name==='Pneus'){
        if(host.lockedCompound)draft.compound=host.lockedCompound as Setup['compound']
        const c=choice('Gomme', [['C1','C1 · Très dur'],['C2','C2 · Dur'],['C3','C3 · Medium'],['C4','C4 · Tendre'],['C5','C5 · Très tendre'],['I','Intermédiaire'],['W','Pluie']],draft.compound,'tyresF','Le composé modifie la température de fonctionnement, l’usure et le drainage.',v=>{draft.compound=v})
        if(host.lockedCompound){c.disabled=true;list.append(h('small','','Départ avec les pneus de Q2.'))}
      }
      for(const row of section.rows)slider(row)
      if(section.name==='Pneus'&&!host.garage){
        amount('Couvertures avant',50,100,5,()=>opt.blanketF,v=>opt.blanketF=v,'°C','tyresF','Température initiale des pneus slicks avant.')
        amount('Couvertures arrière',50,80,5,()=>opt.blanketR,v=>opt.blanketR=v,'°C','tyresR','Température initiale des pneus slicks arrière.')
      }
      point(section.rows[0])
    } else {
      active=undefined;focus='engine';advice='Carburant conseillé pour cette séance · '+fixed(host.fuelAdvice)+' kg. Une charge insuffisante peut provoquer une panne.'
      amount('Carburant',1,110,.5,()=>fuel,v=>fuel=v,'kg','engine',advice)
      if(!host.garage){
        choice('Cartographie',[['quali','Qualification'],['race','Course'],['save','Économie']],draft.engineMode,'engine','Ajuste la consommation et la puissance thermique.',v=>draft.engineMode=v)
        choice('ERS',[['hotlap','Tour rapide'],['overtake','Dépassement'],['balanced','Équilibré'],['charge','Recharge']],opt.ersMode,'engine','Choisis comment utiliser la batterie au départ.',v=>opt.ersMode=v)
        choice('DRS',[['manual','Manuel'],['auto','Automatique'],['off','Désactivé']],!draft.drsAllowed?'off':opt.autoDrs?'auto':'manual','tail','Le DRS reste soumis aux zones et à la direction de course.',v=>{draft.drsAllowed=v!=='off';opt.autoDrs=v==='auto'})
        if(host.car==='w11')choice('DAS',[['1','Activé'],['0','Désactivé']],draft.dasEnabled?'1':'0','tyresF','Le DAS réduit l’ouverture en ligne droite.',v=>draft.dasEnabled=v==='1')
        choice('Conditions',[['dry','Sec'],['damp','Humide'],['wet','Mouillé'],['rain','Pluie'],['deluge','Déluge']],opt.weather,'tyresR','Sélectionne les gommes adaptées avant le départ.',v=>opt.weather=v)
      }
      list.append(h('small','','Après le départ, les pièces sont verrouillées. Ajuste au volant le freinage, le différentiel et la stratégie moteur et ERS. Les pneus se changent aux stands.'))
      sync()
    }
  }
  jump(0)
  return (apply:boolean)=>{
    stopTest()
    panel.classList.remove('setup70');back.remove();close.textContent=saveText
    title.replaceChildren();body.replaceChildren()
    if(apply)host.commit(draft,fuel,opt)
  }
}
