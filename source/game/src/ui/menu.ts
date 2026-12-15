import {action,icon,preview,emblem,rail,teamButton} from './paddock.ts'
/** Menu principal « style Apple » : panneau de verre + navigation en pile (ressorts), vitrine 3D à droite.
 *  Accueil → Mode → Pilote → Circuit → Voiture → Réglages de session → Départ. */
import { CARS, CIRCUITS, DRIVERS, TEAMS, driverById, teamAccent, carOfTeam } from '../data/drivers.ts'
import { CARS2020, GT_CARS, isGT } from '../physics/cars2020.ts'
import { BACK, alertBox, ctl, ctlCol, footnote, fmtTime, group, h, haptic, header, row, seg, stepper, toggle } from './kit.ts'
import { REAL_MIN, WK_LABEL, WK_SHORT, type Weather } from '../core/weekend.ts'
import { loadCareer, playerPos, table, leaders, careerCalendar, type CareerWeather } from '../core/career.ts'
import type { ShowShot } from '../render/showroom.ts'
import { isGrandPrixSelectable, trackForGrandPrix } from '../core/circuit.ts'

export interface Profile {
  driver: string; circuit: string; car: string; mode: 'quick' | 'weekend'; laps: number
  fpMin: [number, number, number]; qMin: [number, number, number]; raceLaps: number; shortWeekend: boolean; difficulty: number; careerWeather: CareerWeather
}
export const defaultProfile = (): Profile => ({ driver: 'ham', circuit: 'bel', car: 'w11', mode: 'quick', laps: 5, fpMin: [20, 20, 15], qMin: [12, 10, 8], raceLaps: 10, shortWeekend: false, difficulty: 85, careerWeather: 'dynamic' })
export interface MenuHost {
  profile: Profile; weather: Weather; weatherMode: 'dynamic' | 'fixed'; damage: 'off' | 'visual' | 'real'
  save(): void
  setDriver(id: string): void
  /** charge la piste physique associée à une manche; true si la page va être rechargée */
  selectCircuit(id: string, resume:boolean): boolean
  /** voiture affichée/pilotée (id de CARS) */
  setCar(id: string): void
  shot(s: ShowShot): void
  startQuick(): void
  startWeekend(fresh: boolean): void
  weekendInProgress(): string | null
  startLegacy(k: 'timetrial' | 'practice' | 'demo'): void
  openPanel(w: 'setup' | 'options' | 'about'): void
  bestLap(): number | null
  /** carrière : libellé court (manche en cours) ou null si pas commencée */
  careerLabel(): string | null
  startCareer(fresh?: boolean): void
}
const FLAG: Record<string, string> = { GBR: 'GB', FIN: 'FI', NED: 'NL', THA: 'TH', MON: 'MC', GER: 'DE', ESP: 'ES', AUS: 'AU', FRA: 'FR', MEX: 'MX', CAN: 'CA', RUS: 'RU', ITA: 'IT', DEN: 'DK' }
export const flagEmoji = (nat: string) => [...(FLAG[nat] ?? '')].map(c => String.fromCodePoint(0x1f1a5 + c.charCodeAt(0))).join('')
const LAP_STEPS = [1, 2, 3, 5, 8, 10, 12, 15, 22, 30, 44]
const MIN_STEPS = [3, 5, 8, 10, 12, 15, 18, 20, 25, 30, 45, 60, 90]
type PageId = 'home' | 'mode' | 'driver' | 'circuit' | 'car' | 'quick' | 'weekend' | 'career' | 'careerTeam' | 'careerDriver'
interface Page { id: PageId; el: HTMLElement; title: string; shot: ShowShot }

export class Menu {
  root: HTMLElement; private panel: HTMLElement; private nav: HTMLElement; private stack: HTMLElement; private foot: HTMLElement; private hero: HTMLElement; private top: HTMLElement
  private pages: Page[] = []; private flow: PageId[] | null = null; private careerTeam = ''
  dragEl: HTMLElement
  private H: MenuHost
  constructor(root: HTMLElement, H: MenuHost) {
    this.H = H; this.root = root; root.className = 'ap'; root.innerHTML = ''
    this.dragEl = h('div', 'ap-drag'); root.append(this.dragEl)
    this.panel = h('div', 'ap-panel'); this.nav = h('div', 'ap-nav'); this.stack = h('div', 'ap-stack'); this.foot = h('div', 'ap-foot')
    this.panel.append(this.nav, this.stack, this.foot)
    this.hero = h('div', 'ap-hero'); this.top = h('div', 'ap-top')
    root.append(this.panel, this.hero, this.top, h('div', 'ap-hint', 'Glisse pour faire tourner la voiture'))
    this.reset()
    const url=new URL(location.href)
    if(url.searchParams.get('prepare')==='1'){
      url.searchParams.delete('prepare')
      history.replaceState(history.state,'',url)
      this.flow=['driver','circuit','car',H.profile.mode]
      this.push('driver',false);this.push('circuit',false);this.push('car',false)
    }
  }
  /** retour à l'accueil (sans animation) */
  reset() { this.stack.innerHTML = ''; this.pages = []; this.flow = null; this.push('home', false); this.updHero() }
  refresh() { const p = this.pages[this.pages.length - 1]; if (!p) return; const n = this.build(p.id); p.el.replaceWith(n.el); p.el = n.el; this.chrome(); this.updHero() }
  private updHero() {
    const d = driverById(this.H.profile.driver), t = TEAMS[d.team], tc = teamAccent(d.team)
    this.root.style.setProperty('--tc', tc)
    this.hero.innerHTML = `<div class="num">${d.num}</div><div class="first">${flagEmoji(d.nat)} ${d.first}</div><div class="last">${d.last}</div><div class="team"><i></i>${t.name}</div>`
    this.hero.style.animation = 'none'; void this.hero.offsetWidth; this.hero.style.animation = ''
    const b = this.H.bestLap()
    this.top.innerHTML = ''
    const circuit = CIRCUITS.find(x => x.id === this.H.profile.circuit)
    const c = h('div', 'ap-chip'); c.textContent = b ? `Record ${circuit?.name ?? 'Spa'} · ` + fmtTime(b) : 'Saison 2020'; this.top.append(c)
  }
  private chrome() {
    const n = this.pages.length, cur = this.pages[n - 1]
    this.root.dataset.page=cur.id
    this.nav.innerHTML = ''
    if (n > 1) { const b = h('button', 'back', BACK + '<span></span>'); b.querySelector('span')!.textContent = this.pages[n - 2].title; b.addEventListener('click', () => { haptic(); this.pop() }); this.nav.append(b) }
    const t = h('div', 't'); t.textContent = cur.title; this.nav.append(t)
    this.nav.classList.toggle('sc', cur.el.scrollTop > 40)
    cur.el.onscroll = () => this.nav.classList.toggle('sc', cur.el.scrollTop > 40)
    this.footer(cur.id)
    this.H.shot(cur.shot)
  }
  private footer(id: PageId) {
    const F = this.foot; F.innerHTML = ''
    const P = this.H.profile
    if(id==='car'||id==='circuit')return
    if(!this.flow && id==='driver'){F.append(action('Confirmer','Confirmer',()=>this.pop(),'lit'));return}
    if (!this.flow || id === 'home' || id === 'mode' || id === 'careerTeam') return
    const i = this.flow.indexOf(id), last = i === this.flow.length - 1
    if (i < 0) { const b = h('button', 'ap-btn', 'OK'); b.addEventListener('click', () => { haptic(); this.pop() }); F.append(b); return }
    if (last) {
      if (id === 'careerDriver') {
        const d = driverById(P.driver), team = this.careerTeam || d.team, cal = careerCalendar()
        const s = h('div', 'sum'); s.textContent = `${TEAMS[team]?.name ?? team} · ${d.first} ${d.last} · ${cal.length} circuits jouables`
        const b = h('button', 'ap-btn', 'Démarrer la carrière')
        b.addEventListener('click', () => {
          haptic()
          const start = () => this.H.startCareer(true)
          if (loadCareer()) alertBox('Nouvelle carrière ?', 'Ta saison actuelle sera effacée. Tout repart à zéro.', [{ label: 'Annuler' }, { label: 'Repartir à zéro', red: true, on: start }])
          else start()
        })
        F.append(s, b); return
      }
      const s = h('div', 'sum'), d = driverById(P.driver), circuit = CIRCUITS.find(x => x.id === P.circuit)
      s.textContent = P.mode === 'quick' ? `${d.first[0]}. ${d.last} · ${circuit?.name ?? 'Circuit'} · ${P.laps} tour${P.laps > 1 ? 's' : ''}` : `${d.first[0]}. ${d.last} · ${circuit?.name ?? 'Circuit'} · EL ${P.shortWeekend ? '3' : '1-2-3'} · Q1-Q3 · ${P.raceLaps} tours`
      const b = h('button', 'ap-btn', P.mode === 'quick' ? 'Démarrer la course' : 'Commencer le week-end')
      b.addEventListener('click', () => { haptic(); if (P.mode === 'quick') this.H.startQuick(); else this.startWk() })
      F.append(s, b)
    } else { const b = h('button', 'ap-btn', 'Continuer'); b.addEventListener('click', () => { haptic(); this.push(this.flow![i + 1]) }); F.append(b) }
  }
  private startWk() {
    const cur = this.H.weekendInProgress()
    if (cur) alertBox('Remplacer le week-end ?', `Un week-end est en cours (${cur}). Il sera effacé.`, [{ label: 'Annuler' }, { label: 'Remplacer', red: true, on: () => this.H.startWeekend(true) }])
    else this.H.startWeekend(true)
  }
  push(id: PageId, anim = true) {
    const p = this.build(id), prev = this.pages[this.pages.length - 1]
    this.pages.push(p); this.stack.append(p.el)
    if (anim && prev) { p.el.classList.add('out-r'); void p.el.offsetWidth; p.el.classList.remove('out-r'); prev.el.classList.add('out-l') }
    else if (prev) prev.el.classList.add('out-l')
    this.chrome()
  }
  pop() {
    if (this.pages.length < 2) return
    const p = this.pages.pop()!, prev = this.pages[this.pages.length - 1]
    if (prev.id === 'home' || prev.id === 'career'||prev.id==='mode') this.flow = null
    p.el.classList.add('out-r'); prev.el.classList.remove('out-l')
    setTimeout(() => p.el.remove(), 550)
    // la page précédente reflète les choix faits (pilote, circuit…)
    const n = this.build(prev.id); n.el.className = prev.el.className; prev.el.replaceWith(n.el); prev.el = n.el
    this.chrome(); this.updHero()
  }
  private build(id: PageId): Page {
    const el = h('div', 'ap-page pd-'+id), P = this.H.profile, H = this.H
    const title = (eye: string, t: string, sub?: string) => { el.append(h('div', 'ap-eyebrow', eye)); const l = h('div', 'ap-large'); l.textContent = t; el.append(l); if (sub) { const s = h('div', 'ap-subtitle'); s.textContent = sub; el.append(s) } }
    const save = () => H.save()
    if(id==='quick'||id==='weekend'){
      const circuit=CIRCUITS.find(x=>x.id===P.circuit)
      if(circuit)el.append(h('div','pd-summary',preview(circuit)))
    }
    switch (id) {
      case 'home': {
        const c = CIRCUITS.find(x=>x.id===P.circuit)!, d=driverById(P.driver)
        const gt=isGT(P.car), wk=H.weekendInProgress()
        const race = (mode:Profile['mode'])=>{
          P.mode=mode;save()
          this.flow=['driver','circuit','car',mode];this.push('driver')
        }
        const nav=h('div','pd-nav')
        const top=h('div','pd-head','<div class="pd-brand"><em>W11</em>  /  20</div>')
        const profile=action('Pilote',`<img alt="" src="./drivers/thumb/${d.id}.webp"> ${d.last} · ${d.num}`,()=>this.push('driver'),'pd-profile')
        nav.append(action('Accueil','Accueil',()=>this.reset(),'lit'),action('Modes','Modes',()=>this.push('mode')),action('Carrière','Carrière',()=>this.push(gt?'car':'career')),action('Garage','Garage',()=>this.push('car')))
        top.append(nav,profile)
        const hero=h('div','pd-intro')
        const team=gt?'Ferrari':TEAMS[d.team].short
        hero.innerHTML=`<small>SAISON 2020</small><h1>${team}</h1><span>${gt?'296 GT3':CARS.find(x=>x.id===P.car)?.name.replace('Mercedes-AMG F1 W11 EQ Performance','W11 EQ Performance')}</span>`
        hero.append(action('Jouer',icon('play')+'Jouer',()=>this.push('mode'),'pd-play lit'))
        const circuit=action('Circuit · '+c.name,preview(c),()=>this.push('circuit'),'pd-current')
        const modes=h('div','pd-modes')
        const tile=(key:string,name:string,sub:string,fn:()=>void,disabled=false)=>{
          const b=action(name,'<i></i><b>'+name+'</b><small>'+sub+'</small>',fn,'pd-tile '+key)
          b.disabled=disabled;modes.append(b)
        }
        tile('helmet','Carrière',H.careerLabel()??'Saison · météo au choix',()=>this.push('career'),gt)
        tile('flag',wk?'Reprendre':'Grand Prix',wk??'Week-end complet',()=>wk?H.startWeekend(false):race('weekend'),gt)
        tile('race','Course rapide',gt?'Monoplaces uniquement':P.laps+' tour'+(P.laps>1?'s':''),()=>race('quick'),gt)
        tile('time','Chrono','Contre-la-montre',()=>H.startLegacy('timetrial'))
        tile('free','Essais libres','Rouler en piste',()=>H.startLegacy('practice'))
        const dock=h('div','pd-dock')
        const item=(key:string,label:string,fn:()=>void)=>action(label,icon(key)+label,fn)
        dock.append(item('car','Écuries',()=>this.push('car')),item('helmet','Pilotes',()=>this.push('driver')),item('pin','Circuits',()=>this.push('circuit')),item('wrench','Réglages',()=>H.openPanel('setup')),item('gear','Options',()=>H.openPanel('options')),item('eye','Démo',()=>H.startLegacy('demo')))
        el.append(top,hero,circuit,modes,dock)
        return {id,el,title:'Accueil',shot:'hero'}
      }
      case 'mode': {
        title('Saison 2020','Modes de jeu')
        const start=(mode:Profile['mode'])=>{P.mode=mode;save();this.flow=['driver','circuit','car',mode];this.push('driver')}
        const gt=isGT(P.car)
        if(gt)el.append(footnote('Sélectionne une monoplace pour courir face au plateau de F1.'))
        if(H.weekendInProgress()&&!gt)el.append(group(row({title:'Reprendre le week-end',sub:H.weekendInProgress()!,onTap:()=>H.startWeekend(false)})))
        el.append(group(
          row({icon:'flag',title:'Course rapide',sub:'Départ sur la grille',disabled:gt,onTap:()=>start('quick')}),
          row({icon:'cal',title:'Nouveau Grand Prix',sub:'Essais, qualifications et course',disabled:gt,onTap:()=>start('weekend')}),
          row({icon:'helmet',title:'Carrière 2020',disabled:gt,onTap:()=>this.push('career')}),
          row({icon:'timer',title:'Contre-la-montre',onTap:()=>H.startLegacy('timetrial')}),
          row({icon:'road',title:'Essais libres',onTap:()=>H.startLegacy('practice')}),
          row({icon:'eye',title:'Tour de démonstration',onTap:()=>H.startLegacy('demo')}),
          row({icon:'info',title:'À propos',onTap:()=>H.openPanel('about')})
        ))
        return {id,el,title:'Modes',shot:'side'}
      }
      case 'driver': {
        const cards=DRIVERS.map(d=>{
          const b=action(d.first+' '+d.last,`<img loading="lazy" alt="" src="./drivers/thumb/${d.id}.webp">${emblem(d.team)}<small>${flagEmoji(d.nat)} ${d.first}</small><strong>${d.last}</strong><b>${d.num}</b>`,()=>{
            P.driver=d.id;P.car=carOfTeam(d.team);save();H.setDriver(d.id);H.setCar(P.car)
            this.refresh();H.shot('helmet')
            clearTimeout(this.shotT);this.shotT=window.setTimeout(()=>{if(this.pages.at(-1)?.id==='driver')H.shot('driver')},2600)
          },'pd-driver')
          b.style.setProperty('--team',teamAccent(d.team));b.setAttribute('aria-pressed',String(d.id===P.driver))
          return b
        })
        el.append(rail(cards,'Pilotes'))
        return {id,el,title:'Choisir un pilote',shot:'driver'}
      }
      case 'circuit': {
        const tracks=CIRCUITS.filter(c=>isGrandPrixSelectable(c.id))
        const tabs=h('div','pd-nav'), body=h('div','pd-gallery')
        let choice=P.circuit
        const update=(region:string)=>{
          const cards=tracks.filter(c=>region==='Tous'||region===regionOf(c.country)).map(c=>{
            const b=action(c.name+' · '+c.gp,preview(c)+`<small>${c.laps} tours · ${c.night?'Nuit':'Jour'}</small>`,()=>{
              choice=c.id
              body.querySelectorAll('button[aria-pressed]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))
              selected.textContent=c.name+' · '+c.gp
            },'pd-track')
            b.setAttribute('aria-pressed',String(choice===c.id))
            return b
          })
          body.replaceChildren(rail(cards,'Circuits'))
          for(const tab of tabs.children)tab.classList.toggle('lit',tab.textContent===region)
        }
        const regionOf=(code:string)=>['CAN','BRA'].includes(code)?'Amériques':['BHR','UAE'].includes(code)?'Moyen-Orient':['SGP','MYS','CHN','AUS'].includes(code)?'Asie-Pacifique':'Europe'
        const selected=h('span','',tracks.find(c=>c.id===choice)?.name)
        for(const zone of new Set(['Tous',...tracks.map(c=>regionOf(c.country))]))tabs.append(action(zone,zone,()=>update(zone)))
        const bar=h('div','pd-confirm')
        bar.append(selected,action('Confirmer le circuit',this.flow?'Continuer ›':'Choisir ›',()=>{
          P.circuit=choice;save()
          if(H.selectCircuit(choice,!!this.flow))return
          if(this.flow)this.push('car');else this.pop()
        },'lit'))
        el.append(tabs,body,bar);update('Tous')
        return {id,el,title:'Sélection du circuit',shot:'side'}
      }
      case 'careerTeam':
      case 'car': {
        const career=id==='careerTeam', d=driverById(P.driver)
        const gt=isGT(P.car)&&!career
        const team=gt?'ferrari':d.team
        const current=CARS.find(c=>c.team===team)!
        const info=h('div','pd-info',emblem(team)+'<h2>'+TEAMS[team].name+'</h2><strong>'+(gt?GT_CARS[P.car].name:current.name)+'</strong>')
        if(!gt)for(const pilot of DRIVERS.filter(x=>x.team===team)){
          info.append(action(pilot.last,`<img src="./drivers/thumb/${pilot.id}.webp" alt="">${pilot.num} · ${pilot.last}`,()=>{
            P.driver=pilot.id;P.car=carOfTeam(team);save();H.setDriver(pilot.id);H.setCar(P.car);this.refresh()
          },pilot.id===P.driver?'lit':''))
        }
        else info.append(h('small','','Essais, chrono et démo'))
        const teams=CARS.map(c=>{
          const b=teamButton(c.team,c.id===P.car,()=>{
            if(driverById(P.driver).team!==c.team){P.driver=DRIVERS.find(x=>x.team===c.team)!.id;H.setDriver(P.driver)}
            P.car=c.id;save();H.setCar(c.id);this.refresh()
          })
          b.disabled=!c.available
          return b
        })
        if(!this.flow&&!career)for(const g of Object.values(GT_CARS)){
          const b=action(g.name,emblem('ferrari')+'<b>296 GT3</b>',()=>{P.car=g.id;save();H.setCar(g.id);this.refresh()},'pd-team')
          b.setAttribute('aria-pressed',String(P.car===g.id));teams.push(b)
        }
        const model=CARS2020[current.id]
        if(!gt&&model){
          const specs=h('div','pd-specs')
          const values:[string,number,string,number][]=[
            ['Appui · ClA',model.ClA,' m²',6.5],
            ['Vitesse à Spa',model.spaTrap,' km/h',350],
            ['Masse min.',model.massMin,' kg',900]
          ]
          for(const [label,value,unit,limit] of values)specs.append(h('div','',label+'<i><span style="width:'+100*value/limit+'%"></span></i><b>'+value.toLocaleString('fr-FR')+unit+'</b>'))
          info.append(specs)
        }
        const bar=h('div','pd-cars')
        bar.append(rail(teams,'Écuries'),action('Choisir', 'Choisir ›',()=>{
          if(career){this.careerTeam=team;if(isGT(P.car)){P.car=current.id;save();H.setCar(P.car)}this.push('careerDriver')}
          else if(this.flow)this.push(P.mode)
          else this.pop()
        },'lit'))
        el.append(info,bar)
        return {id,el,title:'Écuries',shot:'hero'}
      }
      case 'quick': {
        title('Étape 4 sur 4', 'Course rapide', 'Départ arrêté · grille de 20 voitures')
        const presets = h('div'); presets.style.cssText = 'display:flex;gap:6px'
        const circuit = CIRCUITS.find(x => x.id === P.circuit)
        let st: HTMLElement & { set?: (x: number) => void }
        const setLaps = (v: number) => { P.laps = v; save(); st.set?.(v); this.footer('quick') }
        st = stepper(P.laps, LAP_STEPS, v => `${v} tour${v > 1 ? 's' : ''}`, v => { P.laps = v; save(); this.footer('quick') })
        el.append(header('Course'), group(ctl('Tours', st), ctlCol('Distance', seg<number>([[3, 'Sprint'], [11, '25 %'], [22, '50 %'], [44, '100 %']], P.laps, setLaps), `${(P.laps * (circuit?.km ?? 7.004)).toFixed(1).replace('.', ',')} km`)))
        this.conditions(el)
        el.append(header('Adversaires'), group(
          row({ title: 'Plateau', sub: '19 adversaires', value: '20 voitures' }),
          ctl('Niveau des adversaires', stepper(P.difficulty, { min: 40, max: 110, step: 5 }, v => `${v} %`, v => { P.difficulty = v; save() }), '40 facile · 85 rapide · 100 très rapide · 110 légende'),
        ))
        el.append(footnote('Aides et commandes : Accueil → Options.'))
        return { id, el, title: 'Course rapide', shot: 'rear' }
      }
      case 'weekend': {
        title('Étape 4 sur 4', 'Week-end de GP', 'Programme du vendredi au dimanche')
        const fp = (i: 0 | 1 | 2) => ctl(WK_LABEL[(['FP1', 'FP2', 'FP3'] as const)[i]], stepper(P.fpMin[i], MIN_STEPS, v => v + ' min', v => { P.fpMin[i] = v; save() }), `réel ${REAL_MIN[(['FP1', 'FP2', 'FP3'] as const)[i]]}`)
        const fpg = group(...(P.shortWeekend ? [fp(2)] : [fp(0), fp(1), fp(2)]))
        el.append(header('Vendredi · Samedi — Essais libres'), fpg)
        el.append(group(ctl('Week-end court (une séance d’essais)', toggle(P.shortWeekend, v => { P.shortWeekend = v; save(); this.refresh() }))))
        const qs = [0, 1, 2].map(i => stepper(P.qMin[i], MIN_STEPS, v => v + ' min', v => { P.qMin[i] = v; save() }) as HTMLElement & { set?: (x: number) => void })
        const qFmt = P.qMin.join('/') === '18/15/12' ? 'real' : P.qMin.join('/') === '6/5/4' ? 'short' : P.qMin.join('/') === '12/10/8' ? 'mid' : 'custom'
        el.append(header('Samedi — Qualifications'), group(
          ctlCol('Format', seg<string>([['short', 'Court'], ['mid', 'Moyen'], ['real', 'Réel'], ['custom', 'Perso']], qFmt, v => { const m: Record<string, number[]> = { short: [6, 5, 4], mid: [12, 10, 8], real: [18, 15, 12] }; if (m[v]) { P.qMin = m[v] as [number, number, number]; qs.forEach((s, i) => s.set?.(P.qMin[i])); save() } })),
          ...(['Q1', 'Q2', 'Q3'] as const).map((q, i) => ctl(q, qs[i], `réel ${REAL_MIN[q]}`))))
        let rs: HTMLElement & { set?: (x: number) => void }
        rs = stepper(P.raceLaps, LAP_STEPS, v => `${v} tour${v > 1 ? 's' : ''}`, v => { P.raceLaps = v; save(); this.footer('weekend') })
        el.append(header('Dimanche — Course'), group(ctl('Tours', rs), ctlCol('Distance', seg<number>([[5, 'Courte'], [11, '25 %'], [22, '50 %'], [44, '100 %']], P.raceLaps, v => { P.raceLaps = v; save(); rs.set?.(v); this.footer('weekend') }), 'réel 44 tours')))
        this.conditions(el)
        el.append(footnote('Entre les séances, tu rentres au garage. L’ingénieur te propose des réglages, les mécaniciens les montent. Le temps de séance continue de tourner.'))
        void WK_SHORT
        return { id, el, title: 'Week-end', shot: 'rear' }
      }
      case 'careerDriver': {
        const team = this.careerTeam || driverById(P.driver).team
        title('Étape 2 sur 2', 'Choisis ton pilote', TEAMS[team]?.name ?? team)
        const g = h('div', 'ap-drivers')
        for (const d of DRIVERS.filter(x => x.team === team)) {
          const b = h('button', 'ap-drv' + (d.id === P.driver ? ' sel' : ''))
          b.style.setProperty('--tc', teamAccent(team))
          b.innerHTML = `<img alt="" loading="lazy" src="./drivers/thumb/${d.id}.webp"><span class="nm"><small>${flagEmoji(d.nat)} ${d.first}</small><b></b></span><span class="no">${d.num}</span>`
          b.querySelector('b')!.textContent = d.last
          b.addEventListener('click', () => {
            haptic(); P.driver = d.id; P.car = carOfTeam(team); save(); H.setDriver(d.id); H.setCar(P.car)
            g.querySelectorAll('.ap-drv').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); this.updHero(); H.shot('helmet')
          })
          g.append(b)
        }
        el.append(g, footnote('Tu gardes cette voiture toute la saison.'))
        return { id, el, title: 'Pilote', shot: 'driver' }
      }
      case 'career': {
        const cal = careerCalendar()
        title('Championnat 2020', 'Carrière', `${cal.length} Grands Prix · points 2020 · météo selon le circuit`)
        // carte de saison : pilote, position, points, progression, prochaine manche
        {
          const sv = loadCareer(), me = driverById(sv?.driver ?? P.driver), tc = teamAccent(me.team)
          const pos = sv ? playerPos(sv) : 0, pts = sv ? (sv.points[sv.driver] ?? 0) : 0, done = sv ? Math.min(sv.round, cal.length) : 0
          const nx = cal[done], lead = sv ? leaders(sv.points)[0] : undefined, gapLead = sv && lead ? lead[1] - pts : 0
          const card = h('div', 'cr-card')
          card.style.setProperty('--tc', tc)
          card.innerHTML = `<div class="cr-top"><span class="cr-num">${me.num}</span><div class="cr-who"><b>${me.first} ${me.last}</b><small>${TEAMS[me.team]?.name ?? ''}</small></div>
            <div class="cr-pos"><b>${sv ? 'P' + pos : '—'}</b><small>${sv ? pts + ' pt' + (pts === 1 ? '' : 's') : 'saison à lancer'}</small></div></div>
            <div class="cr-prog"><i style="width:${(done / Math.max(1, cal.length) * 100).toFixed(1)}%"></i></div>
            <div class="cr-meta"><span>Manche ${Math.min(done + 1, cal.length)}/${cal.length}</span><span>${sv && gapLead > 0 ? `${gapLead} pts du leader` : sv && pos === 1 ? 'Leader du championnat' : `Difficulté ${P.difficulty} %`}</span></div>
            ${nx ? `<div class="cr-next"><small>${sv ? 'Prochaine manche' : 'Première manche'}</small><b>GP ${nx.gp}</b><span>${nx.name} · ${nx.km.toFixed(3).replace('.', ',')} km · ${nx.laps} tours</span></div>` : '<div class="cr-next"><b>Saison terminée</b></div>'}`
          el.append(card)
          // calendrier : pastilles des manches (résultat, prochaine, à venir), défilement horizontal
          const strip = h('div', 'cr-cal')
          cal.forEach((c, k) => {
            const r = sv?.results[k], st = r ? 'done' : k === done ? 'next' : ''
            const chip = h('div', 'cr-r ' + st)
            chip.innerHTML = `<small>${String(k + 1).padStart(2, '0')}</small><b>${c.gp.slice(0, 3).toUpperCase()}</b><span>${r ? (r.dnf ? 'ABD' : 'P' + r.pos) : k === done ? 'Suivant' : c.laps + ' t.'}</span>`
            strip.append(chip)
          })
          el.append(header('Calendrier'), strip)
          requestAnimationFrame(() => { const n = strip.children[done] as HTMLElement | undefined; if (n) strip.scrollLeft = Math.max(0, n.offsetLeft - 40) })
        }
        el.append(header('Météo du championnat'), group(ctlCol('Conditions', seg<CareerWeather>([
          ['dynamic', 'Variable'], ['dry', 'Sec'], ['damp', 'Humide'], ['wet', 'Pluie légère'], ['rain', 'Forte pluie'], ['deluge', 'Déluge'],
        ], P.careerWeather, v => { P.careerWeather = v; save() }))), footnote('Variable : la météo change comme sur place, averses comprises. Sinon, la même tout le week-end.'))
        const saved = loadCareer()
        if (saved) {
          const pilots = table(saved.points)
          const teams = table(saved.constructors)
          const completed = saved.round >= cal.length
          if (completed) {
            const dp = leaders(saved.points), tp = leaders(saved.constructors)
            const driverNames = dp.map(([id]) => { const d = driverById(id); return `${d.first} ${d.last}` }).join(' / ')
            const teamNames = tp.map(([id]) => TEAMS[id]?.name ?? id).join(' / ')
            el.append(header('Champions de la saison'), group(
              row({ title: 'Champion pilotes', sub: driverNames, value: `${dp[0]?.[1] ?? 0} pts` }),
              row({ title: 'Champion constructeurs', sub: teamNames, value: `${tp[0]?.[1] ?? 0} pts` }),
            ))
          }
          el.append(header('Pilotes'))
          el.append(group(...pilots.map(([id, pts], i) => { const d = driverById(id); return row({ title: `${i + 1}. ${d.first} ${d.last}`, sub: TEAMS[d.team].name, value: `${pts} pt${pts === 1 ? '' : 's'}`, check: id === saved.driver }) })))
          el.append(header('Constructeurs'))
          el.append(group(...teams.map(([id, pts], i) => row({ title: `${i + 1}. ${TEAMS[id]?.name ?? id}`, value: `${pts} pt${pts === 1 ? '' : 's'}`, check: id === leaders(saved.constructors)[0]?.[0] }))))
          const nxt = cal[saved.round]
          if (nxt) el.append(footnote(`Prochaine manche : ${nxt.gp} · ${saved.round + 1}/${cal.length} · toi P${playerPos(saved)}.`))
        }
        const openNewCareer = () => { haptic(); this.careerTeam = ''; this.flow = ['careerTeam', 'careerDriver']; this.push('careerTeam') }
        if (saved && saved.round < cal.length) {
          const resume = h('button', 'ap-btn', 'Reprendre la saison')
          resume.addEventListener('click', () => { haptic(); H.startCareer() })
          const fresh = h('button', 'ap-btn sec', 'Nouvelle carrière · choisir une équipe')
          fresh.addEventListener('click', openNewCareer)
          el.append(resume, fresh)
        } else {
          const fresh = h('button', 'ap-btn', 'Choisir une équipe et commencer')
          fresh.addEventListener('click', openNewCareer)
          el.append(fresh)
        }
        return { id, el, title: 'Carrière', shot: 'side' }
      }
      default: return this.build('home')
    }
  }
  private shotT = 0
  private conditions(el: HTMLElement) {
    const H = this.H
    el.append(header('Conditions'), group(
      ctlCol('Météo', seg<Weather>([['dry', 'Sec'], ['damp', 'Humide'], ['wet', 'Mouillé'], ['rain', 'Pluie'], ['deluge', 'Déluge']], H.weather, v => { H.weather = v; H.save() })),
      ctlCol('Météo qui change', seg<'dynamic' | 'fixed'>([['dynamic', 'Variable'], ['fixed', 'Fixe']], H.weatherMode, v => { H.weatherMode = v; H.save() })),
      ctlCol('Dégâts', seg<'off' | 'visual' | 'real'>([['off', 'Aucun'], ['visual', 'Visuels'], ['real', 'Réalistes']], H.damage, v => { H.damage = v; H.save() }))))
  }
}
