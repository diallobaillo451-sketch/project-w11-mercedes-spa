import {recorder,summary,type Trace} from '../quality/recorder.ts'
import {describe,downloadTrace,shareTrace} from './shareTrace.ts'

const labels:Record<string,string>={
  'gpu-lost':'Contexte graphique perdu',shader:'Erreur de shader',error:'Erreur du jeu',fatal:'Interruption',timeout:'Démarrage bloqué',
  hitch:'Image longue',marker:'Repère',session:'Lancement',switch:'Changement de circuit',ready:'Jeu prêt',
  'first-frame':'Première image',http:'Ressource indisponible',hidden:'Arrière-plan',visible:'Retour au jeu',
  loading:'Chargement',teams:'Écuries',pause:'Pause',menu:'Accueil',drive:'Conduite',boot:'Ouverture',pagehide:'Page quittée'
}
function plot(svg:SVGSVGElement,r:Trace){
  const points=r.samples
  const limit=Math.max(30,...points.map(p=>Math.max(p.target,p.fps)))
  const y=(v:number)=>58-54*v/limit
  const x=(i:number)=>points.length<2?300:i*600/(points.length-1)
  const path=(key:'fps'|'target')=>points.map((p,i)=>(i?'L':'M')+x(i)+' '+y(p[key])).join(' ')
  svg.replaceChildren()
  if(!points.length)return
  const el=(name:string,attr:Record<string,string|number>)=>{
    const e=document.createElementNS('http://www.w3.org/2000/svg',name)
    for(const [k,v] of Object.entries(attr))e.setAttribute(k,String(v))
    svg.append(e)
  }
  for(let i=1;i<=3;i++)el('path',{d:'M0 '+i*15+'h600',stroke:'#ffffff18'})
  el('path',{d:path('target'),stroke:'#9d9ea9','stroke-dasharray':'5 5',fill:'none'})
  el('path',{d:path('fps'),stroke:'#ff675b','stroke-width':2.4,fill:'none','stroke-linejoin':'round'})
  points.forEach((p,i)=>{
    if(p.worst>=100 || points.length===1)el('circle',{cx:x(i),cy:y(p.fps),r:3,fill:'#ffe0a6'})
  })
}
export function recorderPanel(root:HTMLElement){
  root.className='trace79'
  root.innerHTML=`
    <div class="trHead"><div class="trTabs"><button id="trNow">Actuel</button><button id="trOld">Précédent</button></div>
      <label id="trLabel"><input type="checkbox" id="trOn"><span>Enregistrement local</span></label></div>
    <div id="trCaption"></div>
    <div class="trMetrics"></div>
    <div id="trGraph">
      <svg viewBox="-4 0 608 62" preserveAspectRatio="none" role="img" aria-label="Cadence en rouge et cible en pointillés"></svg>
      <div class="trLegend"><span>Cadence · cible en pointillés</span><span id="trPeriod"></span></div>
    </div>
    <div id="trEmpty"></div>
    <div class="trActions"><button id="trSend">Partager</button><button id="trFile">Exporter JSON</button>
      <button id="trCopy">Copier le résumé</button><button id="trMark">Marquer un souci</button></div>
    <div id="trReasons" hidden><span>Que s’est-il passé ?</span><button>Saccade</button><button>Affichage</button><button>Rebond</button><button>Audio</button><button>Autre</button></div>
    <div id="trStatus" role="status" aria-live="polite"></div><textarea hidden readonly aria-label="Résumé à copier"></textarea>
    <p id="trHelp"></p>
    <details><summary>Chronologie et mesures</summary><div id="trMore"></div><ol></ol></details>
    <div class="trPrivacy"><span>Sur cet appareil uniquement. Aucun envoi automatique.</span><button id="trErase">Effacer les relevés</button></div>
    <div id="trConfirm" hidden><span>Supprimer les deux relevés et leurs repères ?</span><button id="trYes">Supprimer</button><button id="trNo">Annuler</button></div>`
  const get=(id:string)=>root.querySelector<HTMLElement>('#'+id)!
  const notice=(s:string)=>{get('trStatus').textContent=s}
  const textbox=root.querySelector('textarea')!
  const on=get('trOn') as HTMLInputElement
  const old=recorder.previous
  let previous=!!old && !recorder.current.samples.length && !!(old.samples.length || old.stage==='boot' || old.events.some(e=>['error','gpu-lost','timeout','fatal','shader','session'].includes(e.kind)))
  const selected=()=>previous&&recorder.previous?recorder.previous:recorder.current
  const render=()=>{
    const r=selected(),s=summary(r),p=r.samples.at(-1),w=s.worst,last=r.events.at(-1)
    get('trOld').hidden=!recorder.previous
    get('trOld').setAttribute('aria-pressed',String(previous))
    get('trNow').setAttribute('aria-pressed',String(!previous))
    on.checked=recorder.enabled
    get('trCaption').textContent=[p?.track||last?.track,p?.mode||last?.mode,p?.camera,p?.quality,r.device.platform].filter(Boolean).join('   /   ')
    const metrics=root.querySelector('.trMetrics')!
    metrics.replaceChildren()
    const metric=(title:string,value:string)=>{
      const box=document.createElement('div'),b=document.createElement('b'),small=document.createElement('span')
      b.textContent=value;small.textContent=title;box.append(small,b);metrics.append(box)
    }
    metric('Moyenne',s.fps==null?'—':s.fps+' i/s')
    metric('Pire image',w?w.worst+' ms':'—')
    metric('Images lentes',p?String(s.stalls):'—')
    metric('GPU estimé',p?.gpuEstimateMiB!=null?p.gpuEstimateMiB+' Mio':'—')
    get('trGraph').hidden=!p
    get('trPeriod').textContent=(s.ms/1000).toFixed(1)+' s de conduite'
    plot(root.querySelector('svg')!,r)
    get('trEmpty').hidden=!!p
    get('trEmpty').textContent=previous?'Seules les étapes précédant la conduite sont disponibles.':
      recorder.enabled?'Lance une séance, puis reviens ici depuis Pause pour lire les mesures.':'Enregistrement désactivé.'
    get('trMark').hidden=previous||!recorder.enabled||!p
    get('trReasons').hidden=true
    get('trConfirm').hidden=true
    textbox.hidden=true;notice('')
    get('trHelp').textContent=(recorder.persistent?'':'Stockage indisponible. Exporte avant de quitter. ')+
      (previous?'Relevé récupéré au dernier lancement. Une interruption ne prouve pas un crash. ':
      'Historique de 90 s en conduite, dont 45 s au maximum sauvegardées localement. ')+
      'Joins le fichier JSON à la conversation pour analyse.'
    const gpu=r.samples.filter(v=>v.gpuMs!=null).at(-1)?.gpuMs
    get('trMore').textContent=[
      r.bootMs==null?'Démarrage incomplet':'Démarrage en '+(r.bootMs/1000).toFixed(1)+' s',
      (r.transfer.bytes/1048576).toFixed(1)+' Mio transférés mesurés · '+r.transfer.slow+' ressources de plus de 2 s',
      w?'Pire intervalle sur '+w.track+' vers '+w.metres+' m à '+w.kph+' km/h · '+w.weather:'',
      p?'Dernier échantillon · p95 '+p.p95+' ms · JS '+p.js+' ms dont simulation '+p.sim+' ms et rendu '+p.render+' ms':'',
      gpu==null?'Temps GPU indisponible':'Dernier temps GPU mesuré · '+gpu+' ms',
      p?.audioState?'Audio · '+p.audioState+' · '+p.audioPU+' · '+p.audioLoops+' boucles · '+p.audioVoices+' adversaires · '+p.audioFailures+' échecs':'',
      'Une image lente dépasse le double du temps cible avec un seuil minimal de 50 ms.'
    ].filter(Boolean).join('\n')
    const ol=root.querySelector('ol')!
    ol.replaceChildren()
    for(const e of r.events.slice().reverse()){
      const li=document.createElement('li')
      li.textContent=[(e.t/1000).toFixed(1)+' s',labels[e.kind]||e.kind,e.track,e.data.reason||e.data.step||e.data.kind,
        e.data.ms!=null?e.data.ms+' ms':'',e.data.status].filter(Boolean).join(' · ')
      ol.append(li)
    }
  }
  get('trOld').onclick=()=>{previous=true;render()}
  get('trNow').onclick=()=>{previous=false;render()}
  on.onchange=()=>{recorder.setEnabled(on.checked);render()}
  get('trSend').onclick=async()=>{
    try{notice(await shareTrace(selected()))}
    catch(e){notice((e as Error).name==='AbortError'?'Partage annulé.':'Utilise Exporter JSON ou Copier le résumé.')}
  }
  get('trFile').onclick=()=>{
    try{downloadTrace(selected());notice('Export demandé. Joins le fichier JSON à la conversation.')}
    catch{notice('Export indisponible. Utilise Copier le résumé.')}
  }
  get('trCopy').onclick=async()=>{
    const text=describe(selected())
    try{await navigator.clipboard.writeText(text);notice('Résumé copié.')}
    catch{textbox.value=text;textbox.hidden=false;textbox.select();notice('Copie le texte sélectionné.')}
  }
  get('trMark').onclick=()=>{get('trReasons').hidden=!get('trReasons').hidden}
  get('trReasons').querySelectorAll('button').forEach(b=>b.onclick=()=>{
    recorder.mark(b.textContent!);render();notice('Repère ajouté avec les derniers échantillons. Les quatre derniers repères sont conservés.')
  })
  get('trErase').onclick=()=>{get('trConfirm').hidden=false}
  get('trNo').onclick=()=>{get('trConfirm').hidden=true}
  get('trYes').onclick=()=>{recorder.erase();previous=false;render();notice(recorder.persistent?'Relevés effacés.':'Relevés en mémoire effacés. Stockage local inaccessible.')}
  render()
}
