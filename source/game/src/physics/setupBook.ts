import type { Setup } from './vehicle.ts'
import { chassisBase } from './chassis.ts'
import { W11 } from './params.ts'

export type Part = 'nose' | 'tail' | 'front' | 'rear' | 'floor' | 'brakesF' | 'brakesR' | 'diff' | 'tyresF' | 'tyresR' | 'engine'
export type Adjuster = keyof typeof chassisBase | 'wingF' | 'wingR' | 'rideF' | 'rideR' |
  'pressF' | 'pressR' | 'diffOn' | 'diffOff' | 'brakeBias'
export interface Adjustment {
  key:Adjuster
  name:string
  part:Part
  min:number
  max:number
  step:number
  unit:string
  advice:string
  scale:number
  zero:number
}
function item(key:Adjuster,name:string,part:Part,min:number,max:number,step:number,unit:string,advice:string,scale=1,zero=0):Adjustment {
  return {key,name,part,min,max,step,unit,advice,scale,zero}
}
function axle(base:'spring'|'heave'|'arb'|'bump'|'rebound',name:string,lo:number,hi:number,advice:string) {
  return (['F','R'] as const).map(end => item(`${base}${end}`,name+(end==='F'?' avant':' arrière'),end==='F'?'front':'rear',lo,hi,5,'%',advice))
}
export const sections = [
  {name:'Aéro', rows:[
    item('wingF','Aileron avant','nose',1,11,1,'','Plus d’incidence aide le nez à tourner. Surveille la stabilité du train arrière.'),
    item('wingR','Aileron arrière','tail',1,11,1,'','Augmente la stabilité des courbes rapides au prix de la vitesse de pointe.'),
    item('rideF','Hauteur avant','floor',26,40,1,'mm','Un nez plus bas augmente l’appui, jusqu’au décrochage du fond plat en compression.',1,30),
    item('rideR','Hauteur arrière','floor',71,85,1,'mm','Garde une marge sur les vibreurs et contrôle l’inclinaison du fond plat.',1,75),
  ]},
  {name:'Suspension', rows:[
    ...axle('spring','Ressort',75,130,'Plus ferme, la caisse bouge moins. Sur piste bosselée, la roue suit moins bien le sol.'),
    ...axle('arb','Barre',50,160,'Durcir la barre transfère davantage de charge sur la roue extérieure de cet essieu.'),
    ...axle('heave','3ᵉ élément',50,175,'Résiste à l’enfoncement simultané des deux roues sous l’appui aérodynamique.'),
  ]},
  {name:'Amortisseurs', rows:[
    ...axle('bump','Compression',65,145,'Freine la montée de la roue. Assouplis si la voiture saute sur les vibreurs.'),
    ...axle('rebound','Détente',65,145,'Ralentit le retour de la roue. Un excès la déleste après une bosse.'),
  ]},
  {name:'Géométrie', rows:[
    item('camberF','Carrossage avant','tyresF',-4,-2,.1,'°','Plus négatif, il favorise l’épaule intérieure. Contrôle sa température.'),
    item('camberR','Carrossage arrière','tyresR',-3,-1,.1,'°','Moins de carrossage négatif aide à poser la gomme à la réaccélération.'),
    item('toeF','Ouverture avant','tyresF',0,.4,.01,'°','Une ouverture plus forte rend la direction plus vive et chauffe les pneus.'),
    item('toeR','Pincement arrière','tyresR',0,.35,.01,'°','Un peu de pincement stabilise la sortie. Un excès fait frotter la gomme.'),
  ]},
  {name:'Transmission', rows:[
    item('diffOn','Diff. accélération','diff',0,100,5,'%','Plus de verrouillage limite le patinage de la roue intérieure et peut élargir la sortie.',100),
    item('diffOff','Diff. décélération','diff',0,100,5,'%','Plus ouvert, le différentiel laisse davantage tourner la voiture au lever de pied.',100),
    item('preload','Précharge','diff',45,185,5,'N·m','Fixe le couple résistant entre les roues quand tu passes du frein aux gaz.'),
    item('coast','Frein moteur','engine',65,135,5,'%','Plus fort, il ralentit les roues arrière au lever de pied. Prudence sur le mouillé.'),
  ]},
  {name:'Freins', rows:[
    item('brakePower','Pression maximale','brakesF',75,100,1,'%','Limite le couple de freinage à pleine pédale. Réduis si les roues bloquent.'),
    item('brakeBias','Répartition avant','brakesF',50,65,.25,'%','Déplacer le freinage vers l’avant stabilise l’entrée en courbe.',100),
    item('migration','Migration','brakesR',0,3,.2,'pts','En relâchant la pédale, cette part du freinage se déplace vers l’arrière.'),
    item('ductF','Écopes avant','brakesF',70,140,5,'%','Ouvrir les écopes refroidit les disques et ajoute de la traînée.'),
    item('ductR','Écopes arrière','brakesR',70,140,5,'%','Garde les disques dans leur fenêtre malgré la récupération électrique.'),
  ]},
  {name:'Pneus', rows:[
    item('pressF','Pression avant','tyresF',24.5,27.5,.1,'psi','Pression à froid. Une carcasse plus ferme répond plus vite et absorbe moins les chocs.',1,24.5),
    item('pressR','Pression arrière','tyresR',21,24,.1,'psi','Pression à froid. Surveille le patinage et la montée en température du train arrière.',1,21),
  ]},
]
export const adjustments = sections.flatMap(s=>s.rows)
export const mechanicalKeys = adjustments.map(a=>a.key)

/** Une modification au volant ne doit jamais remonter les pneus du départ
 * ni écraser les pièces réglées au garage. Les aides restent accessibles. */
export function applyCockpitSettings(to:Setup,from:Setup) {
  to.brakeBias=from.brakeBias;to.diffOn=from.diffOn;to.diffOff=from.diffOff;to.engineMode=from.engineMode
  to.tc=from.tc;to.abs=from.abs;to.steerAssist=from.steerAssist;to.autoGear=from.autoGear;to.stability=from.stability
}
export function displayValue(s:Setup,a:Adjustment) {
  return +(s[a.key]*a.scale+a.zero).toFixed(4)
}
export function adjust(s:Setup,a:Adjustment,display:number) {
  if(!Number.isFinite(display))return
  const n=a.min + Math.round((display-a.min)/a.step)*a.step
  s[a.key]=+((Math.max(a.min,Math.min(a.max,n))-a.zero)/a.scale).toFixed(6)
}
export type Preset = 'base'|'speed'|'grip'|'wet'
export function applyPreset(s:Setup,preset:Preset) {
  // Les aides, les gommes, le carburant et l'ERS restent au choix du pilote.
  Object.assign(s,chassisBase,{wingF:5,wingR:5,rideF:0,rideR:0,pressF:0,pressR:0,
    diffOn:.45,diffOff:.25,brakeBias:W11.brakeBias})
  if(preset==='speed') Object.assign(s,{wingF:3,wingR:2,heaveF:120,heaveR:115,pressF:.4,pressR:.3,toeF:.16,diffOn:.5})
  if(preset==='grip') Object.assign(s,{wingF:9,wingR:9,heaveF:120,heaveR:125,arbR:90,rideF:1,rideR:2,diffOn:.4,ductF:115})
  if(preset==='wet') Object.assign(s,{wingF:9,wingR:10,rideF:4,rideR:6,springF:90,springR:85,arbF:80,arbR:70,
    bumpF:85,bumpR:80,reboundR:90,preload:75,diffOn:.3,diffOff:.35,brakePower:90,coast:80,camberR:-1.7})
}
export function recallMechanical(s:Setup, raw:unknown) {
  if (!raw || typeof raw!=='object') return false
  let imported=false
  for(const a of adjustments){
    const val=(raw as Partial<Setup>)[a.key]
    if(typeof val==='number' && Number.isFinite(val)) {
      adjust(s,a,val*a.scale+a.zero)
      imported=true
    }
  }
  return imported
}
