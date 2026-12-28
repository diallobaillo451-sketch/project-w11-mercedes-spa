import {summary, type Trace} from '../quality/recorder.ts'

export function describe(r:Trace){
  const s=summary(r),p=s.worst,last=r.events.at(-1),lines=[
    'Grand Prix 2020 · '+r.build+' · '+r.device.platform,
    (last?.track||'—')+' · '+(last?.mode||r.stage)+' · '+s.frames+' images',
    'Démarrage '+(r.bootMs==null?'inachevé':(r.bootMs/1000).toFixed(1)+' s')
  ]
  if(p){
    lines.push('Moyenne '+s.fps+' i/s · '+s.stalls+' images lentes',
      'Pire intervalle '+p.worst+' ms à '+p.track+' vers '+p.metres+' m · '+p.kph+' km/h · '+p.car+' · '+p.camera+' · '+p.weather,
      'Sur cet intervalle de mesure, JS '+p.js+' ms · simulation '+p.sim+' ms · rendu JS '+p.render+' ms · GPU '+(p.gpuMs==null?'indisponible':p.gpuMs+' ms'),
      p.quality+' · '+p.width+'×'+p.height+' · '+p.calls+' appels · '+p.triangles+' triangles · GPU estimé '+(p.gpuEstimateMiB==null?'indisponible':p.gpuEstimateMiB+' Mio'))
  }
  const latest=r.samples.at(-1)
  if(latest?.audioState)lines.push('Audio · '+latest.audioState+' · '+latest.audioPU+' · '+latest.audioLoops+' boucles · '+latest.audioFailures+' échecs')
  for(const e of r.events.filter(e=>['marker','gpu-lost','fatal','error','shader','first-frame','timeout','http'].includes(e.kind)).slice(-8)){
    lines.push(Math.round(e.t/1000)+' s · '+e.track+' · '+e.kind+' · '+JSON.stringify(e.data))
  }
  return lines.join('\n')
}
function fileOf(r:Trace){
  const file={...r,summary:describe(r),units:{
    t:'ms since navigation',ms:'driving frame intervals in sample, ms',p95:'frame time ms',worst:'longest frame interval ms',
    stalls:'frames >= max(50 ms, 2 target intervals)',js:'mean JS frame work ms',
    sim:'game.advance JS ms',render:'renderer.frame JS ms',gpuMs:'sampled renderer GPU ms, null if unavailable',
    gpuEstimateMiB:'last engine estimate, not hardware usage',metres:'track position at sample end',
    transfer:'same-origin Resource Timing, bytes transferred when exposed'
  }}
  return new File([JSON.stringify(file,null,2)],'Grand-Prix-diagnostic-'+new Date().toISOString().slice(0,19).replaceAll(':','-')+'.json',{type:'application/json'})
}
export function downloadTrace(r:Trace){
  const f=fileOf(r),url=URL.createObjectURL(f),a=document.createElement('a')
  a.href=url;a.download=f.name;a.target='_blank';a.rel='noopener'
  document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
export async function shareTrace(r:Trace){
  const files=[fileOf(r)]
  if(navigator.share && navigator.canShare?.({files})){
    await navigator.share({files,title:'Grand Prix 2020 · Diagnostic'})
    return 'Partage terminé.'
  }
  downloadTrace(r)
  return 'Fichier JSON prêt. Joins-le à la conversation.'
}
