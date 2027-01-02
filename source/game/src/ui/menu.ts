import { action, championshipBoard, emblem, glyph, outline, wordmark } from './paddock.ts'
/** Menu principal « style Apple » : panneau de verre + navigation en pile (ressorts), vitrine 3D à droite.
 *  Accueil → Mode → Pilote → Circuit → Voiture → Réglages de session → Départ. */
import { CARS, CIRCUITS, DRIVERS, TEAMS, driverById, teamAccent, carOfTeam } from '../data/drivers.ts'
import { GT_CARS, isGT } from '../physics/cars2020.ts'
import { BACK, alertBox, ctl, ctlCol, footnote, fmtTime, group, h, haptic, header, row, seg, stepper, toggle } from './kit.ts'
import { REAL_MIN, WK_LABEL, WK_SHORT, type Weather } from '../core/weekend.ts'
import { loadCareer, playerPos, table, leaders, careerCalendar, type CareerWeather } from '../core/career.ts'
import type { ShowShot } from '../render/showroom.ts'
import { isGrandPrixSelectable, trackForGrandPrix } from '../core/circuit.ts'

export interface Profile {
  driver: string; circuit: string; car: string; mode: 'quick' | 'weekend'; laps: number
  fpMin: [number, number, number]; qMin: [number, number, number]; raceLaps: number; shortWeekend: boolean; difficulty: number; careerWeather: CareerWeather
}
export const defaultProfile = (): Profile => ({ driver: 'ham', circuit: 'bel', car: 'w11', mode: 'quick', laps: 5, fpMin: [20, 20, 15], qMin: [12, 10, 8], raceLaps: 10, shortWeekend: false, difficulty: 110, careerWeather: 'dynamic' })
export interface MenuHost {
  profile: Profile; weather: Weather; weatherMode: 'dynamic' | 'fixed'; damage: 'off' | 'visual' | 'real'
  save(): void
  setDriver(id: string): void
  /** charge la piste physique associée à une manche; true si la page va être rechargée */
  selectCircuit(id: string): boolean
  /** voiture affichée/pilotée (id de CARS) */
  setCar(id: string): void
  shot(s: ShowShot): void
  prepareField(): void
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
    root.append(this.panel, this.hero, this.top)
    this.reset()
  }
  /** retour à l'accueil (sans animation) */
  reset() { this.stack.innerHTML = ''; this.pages = []; this.flow = null; this.push('home', false) }
  refresh() { const p = this.pages[this.pages.length - 1]; if (!p) return; const y = p.el.scrollTop, n = this.build(p.id); p.el.replaceWith(n.el); p.el = n.el; n.el.scrollTop=y; this.chrome() }
  private updHero() {
    const P=this.H.profile,d=driverById(P.driver),team=TEAMS[d.team],gt=isGT(P.car)
    const car=P.car==='w11'?'Mercedes W11':gt?GT_CARS[P.car]?.name:CARS.find(c=>c.id===P.car)?.name
    const c=CIRCUITS.find(c=>c.id===P.circuit)??CIRCUITS[0]
    const id=this.pages.at(-1)?.id??'home'
    this.root.dataset.page=id
    this.root.style.setProperty('--tc',teamAccent(d.team))
    this.hero.replaceChildren()
    const badge=h('button','driver61',`${emblem(gt?'ferrari':d.team)}<span><small>${gt?'GT3':team.short}</small><b>${gt?car:d.first+' '+d.last}</b></span>${gt?'':'<i>'+d.num+'</i>'}`)
    badge.onclick=()=>this.push(gt?'car':'driver')
    const circuit=h('button','track61',`${outline(trackForGrandPrix(c.id)??'')}<span><small>Grand Prix · ${c.gp}</small><b>${c.name}</b></span>`)
    circuit.onclick=()=>this.push('circuit')
    const best=this.H.bestLap()
    if(best)circuit.title='Record · '+fmtTime(best)
    const detail=h('div','model61',`${emblem(gt?'ferrari':d.team)}<span><small>${gt?'GT3':d.first+' '+d.last+' · '+d.num}</small><b>${car}</b></span>`)
    this.hero.append(badge,circuit,detail)
    const controls=h('div','angles61')
    for(const [shot,label] of [['hero','3/4'],['side','Profil'],['rear','Arrière']] as const){
      const b=h('button','',label)
      b.setAttribute('aria-pressed',String(shot===this.pages.at(-1)?.shot))
      b.onclick=()=>{this.H.shot(shot);for(const el of controls.children)el.setAttribute('aria-pressed',String(el===b))}
      controls.append(b)
    }
    const expand=action('view','Voir la voiture en plein écran',()=>{
      const open=this.root.classList.toggle('expanded61')
      expand.innerHTML=glyph(open?'close':'view')
      expand.setAttribute('aria-label',open?'Fermer la vue 3D':'Voir la voiture en plein écran')
      this.H.shot('hero')
      for(const b of controls.children)b.setAttribute('aria-pressed',String(b===controls.firstChild))
    })
    this.hero.append(controls,expand)
    this.top.replaceChildren()
    const logo=h('button','logo61',wordmark)
    logo.title='Accueil';logo.onclick=()=>this.reset()
    const tabs=h('div','tabs61')
    for(const [target,label,icon] of [['home','Accueil','race'],['car','Voitures','car'],['driver','Pilotes','pilot'],['circuit','Circuits','road']] as const) {
      const b=h('button','',`${target==='circuit'?outline(trackForGrandPrix(c.id)??'spa'):glyph(icon)}<span>${label}</span>`)
      b.setAttribute('aria-pressed',String(id===target));b.setAttribute('aria-label',label)
      b.onclick=()=>{if(id===target)return;this.reset();if(target!=='home')this.push(target,false)}
      tabs.append(b)
    }
    const tools=h('div','tools61')
    tools.append(action('tune','Réglages voiture',()=>this.H.openPanel('setup')),action('gear','Options',()=>this.H.openPanel('options')))
    tools.children[0].setAttribute('data-act','setup')
    tools.children[1].setAttribute('data-act','options')
    this.top.append(logo,tabs,tools)
    if(id==='circuit')this.previewTrack(c)
  }
  private previewTrack(c:typeof CIRCUITS[number]) {
    const track=trackForGrandPrix(c.id)
    if(!track)return
    const card=h('div','preview61')
    card.style.backgroundImage=`linear-gradient(180deg,#070709c9,transparent 48%,#070709db),url("./race78/${track}.webp")`
    card.innerHTML=`<div><small>Grand Prix · ${c.gp}</small><h2>${c.name}</h2></div>${outline(track)}
       <div class="km61"><b>${c.km.toFixed(3).replace('.',',')} km</b><span>${c.laps} tours</span><span>${c.night?'Nuit':'Jour'}</span></div>`
    this.hero.querySelector('.preview61')?.remove()
    this.hero.append(card)
  }
  private chrome() {
    const n = this.pages.length, cur = this.pages[n - 1]
    this.nav.innerHTML = ''
    if (n > 1) { const b = h('button', 'back', BACK + '<span></span>'); b.querySelector('span')!.textContent = this.pages[n - 2].title; b.addEventListener('click', () => { haptic(); this.pop() }); this.nav.append(b) }
    const t = h('div', 't'); t.textContent = cur.title; this.nav.append(t)
    this.nav.classList.toggle('sc', cur.el.scrollTop > 40)
    cur.el.onscroll = () => this.nav.classList.toggle('sc', cur.el.scrollTop > 40)
    this.footer(cur.id)
    this.H.shot(cur.shot)
    this.root.classList.remove('expanded61')
    this.root.classList.toggle('flow61',!!this.flow)
    this.updHero()
  }
  private footer(id: PageId) {
    const F = this.foot; F.innerHTML = ''
    const P = this.H.profile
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
    if(prev){prev.el.inert=true;prev.el.hidden=true}
    this.pages.push(p); this.stack.append(p.el)
    if (anim && prev && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      p.el.animate?.([{opacity:.55,transform:'translateX(15px)'},{opacity:1,transform:'none'}],{duration:220,easing:'ease-out'})
    }

    this.chrome()
  }
  pop() {
    if (this.pages.length < 2) return
    const p = this.pages.pop()!, prev = this.pages[this.pages.length - 1]
    if (prev.id === 'home' || prev.id === 'career' || prev.id === 'mode') this.flow = null
    p.el.inert=true;p.el.hidden=true; prev.el.inert=false;prev.el.hidden=false
    p.el.remove()
    // la page précédente reflète les choix faits (pilote, circuit…)
    const n = this.build(prev.id); prev.el.replaceWith(n.el); prev.el = n.el
    this.chrome()
  }
  private build(id: PageId): Page {
    const el = h('div', 'ap-page page-'+id), P = this.H.profile, H = this.H
    const title = (eye: string, t: string, sub?: string) => { el.append(h('div', 'ap-eyebrow', eye)); const l = h('div', 'ap-large'); l.textContent = t; el.append(l); if (sub) { const s = h('div', 'ap-subtitle'); s.textContent = sub; el.append(s) } }
    const save = () => H.save()
    switch (id) {
      case 'home': {
        const wk=H.weekendInProgress(), gt=isGT(P.car)
        const launch=(quick:boolean)=>{
          P.mode=quick?'quick':'weekend';save()
          this.flow=['driver','circuit','car',P.mode]
          this.push('driver')
        }
        const modes=h('section','mode-list')
        const item=(icon:string,name:string,sub:string,tap:()=>void,locked=false)=>{
          const b=action(icon,name,()=>{haptic();tap()},'mode61')
          b.dataset.act=icon==='timer'?'mode':icon
          b.disabled=locked
          const text=h('span','',`<b>${name}</b><small></small>`)
          text.querySelector('small')!.textContent=locked?'Monoplaces uniquement':sub
          b.append(text);b.insertAdjacentHTML('beforeend',glyph('next'));modes.append(b)
        }
        el.append(h('div','welcome61','<small>Saison 2020</small><h1>En piste</h1>'))
        item('race','Course rapide',`${P.laps} tour${P.laps>1?'s':''} · Départ arrêté`,()=>launch(true),gt)
        item('calendar',wk?'Reprendre':'Week-end',wk||'Essais, qualifs et course',()=>wk?H.startWeekend(false):launch(false),gt)
        item('trophy','Championnat',H.careerLabel()||`${careerCalendar().length} GP · météo au choix`,()=>this.push('career'),gt)
        item('timer','Autres modes','Chrono, essais et démo',()=>this.push('mode'))
        el.append(modes)
        return {id,el,title:'Accueil',shot:'hero'}
      }
      case 'mode': {
        title('En piste','Autres modes')
        el.append(group(
          row({icon:'timer',title:'Contre-la-montre',chev:true,act:'timetrial',onTap:()=>H.startLegacy('timetrial')}),
          row({icon:'road',title:'Essais libres',chev:true,act:'practice',onTap:()=>H.startLegacy('practice')}),
          row({icon:'eye',title:'Tour de démonstration',chev:true,act:'demo',onTap:()=>H.startLegacy('demo')}),
        ))
        if(H.weekendInProgress()&&!isGT(P.car))el.append(group(row({icon:'cal',title:'Nouveau week-end',chev:true,onTap:()=>{
          P.mode='weekend';save();this.flow=['driver','circuit','car','weekend'];this.push('driver')
        }})))
        el.append(group(row({icon:'info',title:'À propos',chev:true,act:'about',onTap:()=>H.openPanel('about')})))
        return {id,el,title:'Modes',shot:'side'}
      }
      case 'driver': {
        title(this.flow ? 'Étape 1 sur 4' : 'Grille 2020', 'Choisis ton pilote', '20 pilotes · casques et combinaisons 2020')
        const teams = Object.keys(TEAMS)
        for (const tk of teams) {
          const T = TEAMS[tk], tc = teamAccent(tk)
          const heading=header(T.name);heading.insertAdjacentHTML('afterbegin',emblem(tk));el.append(heading)
          const g = h('div', 'ap-drivers')
          for (const d of DRIVERS.filter(x => x.team === tk)) {
            const b = h('button', 'ap-drv' + (d.id === P.driver ? ' sel' : ''))
            b.style.setProperty('--tc', tc)
            b.innerHTML = `<img alt="" decoding="async" src="./drivers/thumb/${d.id}.webp"><span class="nm"><small>${flagEmoji(d.nat)} ${d.first}</small><b></b></span><span class="no">${d.num}</span>`
            b.querySelector('b')!.textContent = d.last
            b.addEventListener('click', () => {
              haptic(); P.driver = d.id; P.car = carOfTeam(d.team); save(); H.setDriver(d.id); H.setCar(P.car)
              el.querySelectorAll('.ap-drv').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); this.updHero(); H.shot('helmet')
              clearTimeout(this.shotT); this.shotT = window.setTimeout(() => { if (this.pages[this.pages.length - 1]?.id === 'driver') H.shot('driver') }, 2600)
            })
            g.append(b)
          }
          el.append(g)
        }
        el.append(footnote('Casques et combinaisons inspirés de la saison 2020. Couleurs approchées.'))
        return { id, el, title: 'Pilote', shot: 'driver' }
      }
      case 'circuit': {
        const circuits=CIRCUITS.filter(c=>isGrandPrixSelectable(c.id))
        title(this.flow?'Étape 2 sur 4':'Calendrier','Circuits',new Set(circuits.map(c=>trackForGrandPrix(c.id))).size+' tracés disponibles')
        const list=group()
        for(const c of circuits) {
          const track=trackForGrandPrix(c.id)!
          const b=h('button','mapRow61',`<img loading="lazy" decoding="async" alt="" src="./race78/small/${track}.webp">
            <span><b>${c.name}</b><small>${c.gp} · ${c.km.toFixed(3).replace('.',',')} km</small></span>${outline(track)}`)
          b.setAttribute('aria-pressed',String(c.id===P.circuit))
          b.onpointerenter=e=>{if(e.pointerType==='mouse')this.previewTrack(c)}
          b.onfocus=()=>this.previewTrack(c)
          b.onclick=()=>{
            haptic()
            for(const r of list.children)r.setAttribute('aria-pressed',String(r===b))
            this.previewTrack(c)
            if(P.circuit!==c.id)this.H.selectCircuit(c.id)
          }
          list.append(b)
        }
        list.onpointerleave=()=>this.previewTrack(circuits.find(c=>c.id===P.circuit)??circuits[0])
        el.append(list)
        const chosen=list.querySelector<HTMLElement>('[aria-pressed=true]')
        if(chosen)requestAnimationFrame(()=>{if(el.isConnected && chosen.offsetTop>el.clientHeight-70)el.scrollTop=chosen.offsetTop-64})
        return { id, el, title: 'Circuit', shot: 'side' }
      }
      case 'car': {
        if(this.flow)H.prepareField()
        title(this.flow ? 'Étape 3 sur 4' : 'Garage', 'Voiture', 'Monoplaces 2020')
        el.append(group(...CARS.map(c => row({ team:c.team, title: c.name, sub: TEAMS[c.team].name, check: c.id === P.car, disabled: !c.available, badge: c.available ? undefined : 'Bientôt', onTap: () => { P.car = c.id; if (driverById(P.driver).team !== c.team) { P.driver = DRIVERS.find(d => d.team === c.team)!.id; H.setDriver(P.driver) } save(); H.setCar(c.id); this.refresh() } }))))
        if (!this.flow) el.append(header('GT3'), group(...Object.values(GT_CARS).map(g => row({ title: g.name, sub: g.chassis, check: g.id === P.car, onTap: () => { P.car = g.id; save(); H.setCar(g.id); this.refresh() } }))),
          footnote('GT3 : essais, chrono et démo, sans adversaires pour l’instant.'))
        el.append(footnote('Chaque pilote a la voiture de son équipe. Crédits des modèles 3D : « À propos ».'))
        return { id, el, title: 'Voiture', shot: 'rear' }
      }
      case 'quick': {
        H.prepareField()
        title('Étape 4 sur 4', 'Course rapide', 'Tu pars en tête, aux feux')
        el.append(group(row({title:'Préparer la voiture', sub:'Réglages 3D · pneus · carburant',onTap:()=>H.openPanel('setup')})))
        el.append(header('Course'), this.distanceControls('quick'))
        this.conditions(el)
        el.append(header('Adversaires'), group(
          row({ title: 'Plateau', sub: '19 adversaires', value: '20 voitures' }),
          ctlCol('Niveau des adversaires', stepper(P.difficulty, { min: 40, max: 110, step: 5 }, v => `${v} %`, v => { P.difficulty = v; save() }), '40 facile · 85 rapide · 100 très rapide · 110 légende'),
        ))
        el.append(footnote('Aides et commandes : Accueil → Options.'))
        return { id, el, title: 'Course rapide', shot: 'rear' }
      }
      case 'weekend': {
        H.prepareField()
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
        el.append(header('Dimanche — Course'), this.distanceControls('weekend'))
        this.conditions(el)
        el.append(footnote('Entre les séances, tu rentres au garage. L’ingénieur te propose des réglages, les mécaniciens les montent. Le temps de séance continue de tourner.'))
        void WK_SHORT
        return { id, el, title: 'Week-end', shot: 'rear' }
      }
      case 'careerTeam': {
        title('Étape 1 sur 2', 'Choisis ton équipe', 'Tu auras ses deux pilotes et sa voiture.')
        const teams = Object.entries(TEAMS).map(([team, T]) => {
          const drivers = DRIVERS.filter(d => d.team === team).map(d => `${d.first} ${d.last}`).join(' · ')
          const car = CARS.find(c => c.team === team)
          return row({ team, title: T.name, sub: `${drivers}${car ? ` · ${car.name}` : ''}`, check: team === this.careerTeam, onTap: () => {
            this.careerTeam = team
            const d = DRIVERS.find(x => x.team === team && x.id === P.driver) ?? DRIVERS.find(x => x.team === team)
            if (d) { P.driver = d.id; P.car = carOfTeam(team); save(); H.setDriver(d.id); H.setCar(P.car); this.updHero() }
            this.push('careerDriver')
          } })
        })
        el.append(group(...teams))
        return { id, el, title: 'Équipe', shot: 'rear' }
      }
      case 'careerDriver': {
        const team = this.careerTeam || driverById(P.driver).team
        title('Étape 2 sur 2', 'Choisis ton pilote', TEAMS[team]?.name ?? team)
        const g = h('div', 'ap-drivers')
        for (const d of DRIVERS.filter(x => x.team === team)) {
          const b = h('button', 'ap-drv' + (d.id === P.driver ? ' sel' : ''))
          b.style.setProperty('--tc', teamAccent(team))
          b.innerHTML = `<img alt="" decoding="async" src="./drivers/thumb/${d.id}.webp"><span class="nm"><small>${flagEmoji(d.nat)} ${d.first}</small><b></b></span><span class="no">${d.num}</span>`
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
          card.innerHTML = `<div class="cr-top">${emblem(me.team)}<div class="cr-who"><b>${me.first} ${me.last}</b><small>${TEAMS[me.team]?.name ?? ''}</small></div>
            <div class="cr-pos"><b>${sv ? 'P' + pos : '—'}</b><small>${sv ? pts + ' pt' + (pts === 1 ? '' : 's') : 'début'}</small></div></div>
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
          const view=h('button','ap-btn sec','Voir le classement complet')
          view.onclick=()=>championshipBoard(saved)
          el.prepend(view)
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
          el.append(group(...pilots.map(([id, pts], i) => { const d = driverById(id); return row({ team:d.team, title: `${i + 1}. ${d.first} ${d.last}`, sub: TEAMS[d.team].name, value: `${pts} pt${pts === 1 ? '' : 's'}`, check: id === saved.driver }) })))
          el.append(header('Constructeurs'))
          el.append(group(...teams.map(([id, pts], i) => row({ team:id, title: `${i + 1}. ${TEAMS[id]?.name ?? id}`, value: `${pts} pt${pts === 1 ? '' : 's'}`, check: id === leaders(saved.constructors)[0]?.[0] }))))
          const nxt = cal[saved.round]
          if (nxt) el.append(footnote(`Prochaine manche : ${nxt.gp} · ${saved.round + 1}/${cal.length} · toi P${playerPos(saved)}.`))
        }
        const openNewCareer = () => { haptic(); this.careerTeam = ''; this.flow = ['careerTeam', 'careerDriver']; this.push('careerTeam') }
        if (saved && saved.round < cal.length) {
          const resume = h('button', 'ap-btn', 'Reprendre la saison')
          resume.addEventListener('click', () => { haptic(); H.startCareer() })
          const fresh = h('button', 'ap-btn sec', 'Nouvelle carrière · choisir une équipe')
          fresh.addEventListener('click', openNewCareer)
          el.prepend(resume);el.append(fresh)
        } else {
          const fresh = h('button', 'ap-btn', 'Choisir une équipe et commencer')
          fresh.addEventListener('click', openNewCareer)
          el.querySelector('.cr-card')?.after(fresh)
          if(!fresh.parentElement)el.append(fresh)
        }
        return { id, el, title: 'Carrière', shot: 'side' }
      }
      default: return this.build('home')
    }
  }
  private shotT = 0
  private distanceControls(mode:'quick'|'weekend') {
    const p=this.H.profile, c=CIRCUITS.find(x=>x.id===p.circuit)??CIRCUITS[0]
    const key=mode==='quick'?'laps':'raceLaps'
    const preset:[number,string][]=[
      mode==='quick'?[3,'Sprint']:[5,'Courte'],
      [Math.round(c.laps*.25),'25 %'],[Math.round(c.laps*.5),'50 %'],[c.laps,'100 %'],
    ]
    const steps=Array.from(new Set([...LAP_STEPS,...preset.map(x=>x[0]),p[key]])).sort((a,b)=>a-b)
    const update=(v:number)=>{
      p[key]=v
      this.H.save()
      laps.set(v)
      buttons.set(v)
      distance.textContent=(v*c.km).toFixed(1).replace('.',',')+' km'
      this.footer(mode)
    }
    const laps=stepper(p[key],steps,v=>v+(v>1?' tours':' tour'),update)
    const buttons=seg<number>(preset,p[key],update)
    const summary=ctlCol('Distance',buttons,' ')
    const distance=summary.querySelector('small')!
    distance.textContent=(p[key]*c.km).toFixed(1).replace('.',',')+' km'
    return group(ctl('Tours',laps),summary)
  }
  private conditions(el: HTMLElement) {
    const H = this.H
    el.append(header('Conditions'), group(
      ctlCol('Météo', seg<Weather>([['dry', 'Sec'], ['damp', 'Humide'], ['wet', 'Mouillé'], ['rain', 'Pluie'], ['deluge', 'Déluge']], H.weather, v => { H.weather = v; H.save() })),
      ctlCol('Météo qui change', seg<'dynamic' | 'fixed'>([['dynamic', 'Variable'], ['fixed', 'Fixe']], H.weatherMode, v => { H.weatherMode = v; H.save() })),
      ctlCol('Dégâts', seg<'off' | 'visual' | 'real'>([['off', 'Aucun'], ['visual', 'Visuels'], ['real', 'Réalistes']], H.damage, v => { H.damage = v; H.save() }))))
  }
}
