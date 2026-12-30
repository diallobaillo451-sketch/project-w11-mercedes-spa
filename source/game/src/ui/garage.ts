import { emblem } from './identity.ts'
/** Garage (entre les séances du week-end) et écran de résultats, même langage visuel que le menu. */
import type { Setup } from '../physics/vehicle.ts'
import { adjust, adjustments, displayValue, mechanicalKeys, type Adjuster } from '../physics/setupBook.ts'
import type { Compound } from '../physics/params.ts'
import { WK_ORDER, WK_SHORT, WK_LABEL, WK_DAY, preparationMinutes, applyProposal, engineerProposals, type Proposal, type SessionResult, type Telemetry, type Weekend, type WkSessionId } from '../core/weekend.ts'
import { driverById, teamAccent, TEAMS } from '../data/drivers.ts'
import { ctl, ctlCol, footnote, fmtClock, fmtTime, group, h, haptic, header, row, seg, stepper, toggle } from './kit.ts'
import type { ShowShot } from '../render/showroom.ts'

export interface GarageHost {
  wk: Weekend; setup: Setup; weather: string
  edit(s:Setup,kg:number,save:(draft:Setup,kg:number)=>void):void
  fuel(): number; setFuel(kg: number): void
  telemetry(): Telemetry; laps(): { time: number; sectors: number[]; valid: boolean }[]; best(): number | null
  remaining(): number; spend(sec: number): void; started(): boolean
  goOut(): void; endSession(): void; menu(): void; save(): void
  shot(s: ShowShot): void; lift(on: boolean): void; say(id: string): void
}
const ENG: Record<string, { name: string; photo: boolean }> = { ham: { name: 'Peter « Bono » Bonnington', photo: true }, bot: { name: 'Riccardo Musconi', photo: false } }
type Tab = 'eng' | 'setup' | 'laps'
export class Garage {
  root: HTMLElement; private G: GarageHost; private tab: Tab = 'eng'; private draft: Setup; private draftFuel = 0; private props: Proposal[] = []; private text = ''
  private panel!: HTMLElement; private body!: HTMLElement; private foot!: HTMLElement; private clock!: HTMLElement; busy = false
  constructor(root: HTMLElement, G: GarageHost) { this.root = root; this.G = G; this.draft = { ...G.setup }; this.draftFuel = G.fuel() }
  open() {
    const G = this.G, r = this.root; r.className = 'ap'; r.innerHTML = ''
    this.draft = { ...G.setup }; this.draftFuel = G.fuel()
    const cur = G.wk.cur, nxt = G.started() ? cur : cur
    const pr = engineerProposals(G.telemetry(), G.setup, nxt, G.wk.st.plan.weather, G.fuel(), G.wk.st.plan.raceLaps)
    const locked=G.wk.startCompound(G.weather)
    if(locked)this.draft.compound=locked
    this.props = locked ? pr.list.filter(p=>p.key!=='compound') : pr.list
    this.text = pr.text
    const d = driverById(G.wk.st.plan.driver)
    r.style.setProperty('--tc', teamAccent(d.team))
    r.append(h('div', 'ap-drag'))
    this.panel = h('div', 'ap-panel'); const nav = h('div', 'ap-nav'), st = h('div', 'ap-stack'); this.body = h('div', 'ap-page'); this.foot = h('div', 'ap-foot')
    st.append(this.body); this.panel.append(nav, st, this.foot)
    const mb = h('button', 'back', '<svg viewBox="0 0 12 20"><path d="M10 2L2 10l8 8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Menu</span>')
    mb.addEventListener('click', () => { haptic(); G.save(); G.menu() }); nav.append(mb)
    const sg = seg<Tab>([['eng', 'Ingénieur'], ['setup', 'Réglages'], ['laps', 'Temps']], this.tab, v => { this.tab = v; this.render() }); sg.style.cssText = 'margin-left:auto;max-width:250px'; nav.append(sg)
    // en-tête de droite : programme du week-end + chrono de séance
    const top = h('div', 'gx-top'), tl = h('div', 'gx-tl')
    for (const id of WK_ORDER) { if (G.wk.st.plan.skip.includes(id)) continue; const s = h('span', id === cur ? 'cur' : G.wk.result(id) ? 'done' : ''); s.textContent = WK_SHORT[id]; tl.append(s) }
    this.clock = h('div', 'ap-chip gx-clock'); top.append(tl, this.clock)
    const cta = h('div', 'gx-cta'), end = h('button', 'ap-btn sec', 'Fin de séance'), go = h('button', 'ap-btn', G.started() ? 'Retour en piste' : 'Sortir en piste')
    end.addEventListener('click', () => { haptic(); if (!this.busy) G.endSession() }); go.addEventListener('click', () => { haptic(); if (this.busy) return; if (this.pending().length) this.prepare(() => G.goOut()); else G.goOut() })
    cta.append(end, go)
    r.append(this.panel, top, cta)
    this.tick(); this.render(); G.shot('rear')
  }
  tick() { if (!this.clock) return; const G = this.G, id = G.wk.cur; this.clock.textContent = `${WK_DAY[id]} · ${WK_SHORT[id]} · ${id === 'RACE' ? G.wk.st.plan.raceLaps + ' tours' : fmtClock(G.remaining()) + ' restantes'}` }
  /** différences brouillon ↔ réglage monté sur la voiture */
  private pending(): (keyof Setup | 'fuel')[] {
    const k: (keyof Setup | 'fuel')[] = [...mechanicalKeys,'compound']
    const out = k.filter(x => (this.draft as unknown as Record<string, unknown>)[x] !== (this.G.setup as unknown as Record<string, unknown>)[x])
    if (Math.abs(this.draftFuel-this.G.fuel())>.001) out.push('fuel')
    return out
  }
  private workMin() { return preparationMinutes(this.pending()) }
  private render() {
    const B = this.body, G = this.G; B.innerHTML = ''; B.scrollTop = 0
    const id = G.wk.cur, d = driverById(G.wk.st.plan.driver)
    B.append(h('div', 'ap-eyebrow', `${emblem(d.team)}${WK_DAY[id]} · Garage ${TEAMS[d.team].name.split(' ')[0]}`)); const t = h('div', 'ap-large'); t.textContent = WK_LABEL[id]; B.append(t)
    if (this.tab === 'eng') {
      const e = ENG[d.id] ?? { name: 'Ingénieur de course', photo: false }
      const eng = h('div', 'gx-eng'), im = h('img'); im.src = './radio/engineer.webp'; im.onerror = () => { im.style.visibility = 'hidden' }
      const bub = h('div', 'gx-bub'); const nm = h('b'); nm.textContent = e.name; bub.append(nm, document.createTextNode(this.text)); eng.append(im, bub); B.append(eng)
      if (this.props.length) {
        B.append(header('Propositions'))
        B.append(group(...this.props.map(p => { const r = row({ title: p.label, sub: p.why }); r.classList.add('gx-prop'); const dl = h('span', 'gx-delta'); dl.innerHTML = `<em>${p.from}</em> → ${p.to}`; r.insertBefore(dl, null); r.append(toggle(p.on, v => { p.on = v })); return r })))
        const b = h('button', 'ap-btn'); b.style.marginTop = '10px'; b.textContent = 'Appliquer et préparer la voiture'
        b.addEventListener('click', () => { haptic(); if (this.busy) return; for (const p of this.props) if (p.on) applyProposal(this.draft, p, kg => { this.draftFuel = kg }); this.props = this.props.filter(p => !p.on); this.prepare(() => this.render()) })
        B.append(b)
      } else B.append(footnote('Pas de changement proposé pour l’instant.'))
      B.append(footnote('L’ingénieur regarde ton équilibre en virage, ta vitesse, tes pneus et tes freinages.'))
    } else if (this.tab === 'setup') this.setupForm(B)
    else this.lapsTab(B)
    this.footer()
  }
  private footer() {
    const F = this.foot; F.innerHTML = ''; const n = this.pending().length
    if (!n) return
    const s = h('div', 'sum'), over = this.G.wk.cur !== 'RACE' && this.workMin() * 60 > this.G.remaining(); s.textContent = `${n} modification${n > 1 ? 's' : ''} · ≈ ${this.workMin()} min de travail` + (over ? ' · plus long que le temps restant : la séance finira au garage' : '')
    const b = h('button', 'ap-btn', 'Préparer la voiture'); b.addEventListener('click', () => { haptic(); this.prepare(() => this.render()) })
    F.append(s, b)
  }
  private setupForm(B: HTMLElement) {
    const editor=h('button','ap-btn','Atelier 3D · Tous les réglages')
    editor.onclick=()=>{if(!this.busy)this.G.edit(this.draft,this.draftFuel,(s,fuel)=>{
      this.draft=s;this.draftFuel=fuel;this.render()
    })}
    B.append(editor)
    const D = this.draft, up = () => this.footer()
    const control=(key:Adjuster)=>{
      const a=adjustments.find(v=>v.key===key)!
      return ctl(a.name, stepper(displayValue(D,a), a,
        v=>String(+v.toFixed(2)).replace('.',',')+' '+a.unit, v=>{adjust(D,a,v);up()}))
    }
    B.append(header('Aérodynamique'), group(control('wingF'),control('wingR')))
    B.append(header('Suspension'), group(control('rideF'),control('rideR')))
    B.append(header('Transmission · freins'), group(control('diffOff'),control('diffOn'),control('brakeBias')))
    const locked = this.G.wk.startCompound(this.G.weather)
    const wet = this.G.weather === 'rain' || this.G.weather === 'wet' || this.G.weather === 'deluge'
    B.append(header('Pneus · Pirelli 2020'), group(
      locked ? row({title:'Départ sur le train de Q2',sub:locked}) :
      ctlCol('Composé', seg<Compound>([['C1','C1'],['C2','C2'],['C3','C3'],['C4','C4'],['C5','C5'],['I','Inter'],['W','Pluie']], D.compound, v => { D.compound = v; up() }), wet ? 'piste mouillée' : 'piste sèche'),
      control('pressF'),control('pressR')))
    B.append(header('Carburant'), group(ctl('Essence à bord', stepper(this.draftFuel, { min: 1, max: 110, step: .5 },
      v => String(v).replace('.',',')+' kg', v => { this.draftFuel = v;up() }))))
    B.append(footnote('Valide la préparation pour monter les pièces. Les équipes travaillent en parallèle sur les deux essieux.'))
  }
  private lapsTab(B: HTMLElement) {
    const L = this.G.laps(), best = this.G.best()
    if (!L.length) { B.append(footnote('Aucun tour chronométré dans cette séance.')); return }
    const tb = h('table', 'rs-table'); tb.innerHTML = '<tr><th>Tour</th><th>Temps</th><th>S1</th><th>S2</th><th>S3</th></tr>'
    L.forEach((l, i) => { const tr = h('tr'); tr.innerHTML = `<td class="p">${i + 1}</td><td class="t ${l.valid && l.time === best ? 'pb' : ''}">${l.valid ? fmtTime(l.time) : '<s>' + fmtTime(l.time) + '</s>'}</td>${l.sectors.map(s => `<td>${s.toFixed(3).replace('.', ',')}</td>`).join('')}`; tb.append(tr) })
    const g = h('div', 'ap-group'); g.style.padding = '4px 8px'; g.append(tb); B.append(header('Tours de la séance'), g)
  }
  /** les mécaniciens travaillent : anneau de progression, voiture sur cales, chrono de séance consommé */
  private prepare(done: () => void) {
    const n = this.pending(); if (!n.length) { done(); return }
    const min = this.workMin(), G = this.G, id = G.wk.cur
    this.busy = true; G.lift(true); G.say('garage_travail')
    const w = h('div', 'gx-work'), R = 36, C = 2 * Math.PI * R
    w.innerHTML = `<svg class="gx-ring" viewBox="0 0 86 86"><circle cx="43" cy="43" r="${R}" stroke="rgba(255,255,255,.18)"/><circle class="p" cx="43" cy="43" r="${R}" stroke="var(--a-tint)" stroke-dasharray="${C}" stroke-dashoffset="${C}" transform="rotate(-90 43 43)"/></svg><div class="lbl"></div>`
    this.root.append(w)
    const lbl = w.querySelector('.lbl')!, pc = w.querySelector('circle.p') as SVGCircleElement
    const steps = n.map(k => adjustments.find(a=>a.key===k)?.name ?? (k==='fuel'?'Carburant':'Train de pneus'))
    const T = Math.min(4200, 1400 + min * 120), t0 = performance.now()
    const anim = () => {
      const f = Math.min(1, (performance.now() - t0) / T); pc.style.strokeDashoffset = String(C * (1 - f)); lbl.textContent = f < 1 ? `${steps[Math.min(steps.length - 1, Math.floor(f * steps.length))]}… ${Math.round(f * min)} / ${min} min` : 'Voiture prête'
      if (f < 1) requestAnimationFrame(anim)
      else setTimeout(() => {
        w.remove(); G.lift(false)
        const fuel = this.draftFuel; Object.assign(G.setup, this.draft); G.setFuel(fuel)
        if (id !== 'RACE') G.spend(min * 60)
        G.save(); this.busy = false; this.tick(); done()
      }, 450)
    }
    requestAnimationFrame(anim)
  }
}

/** écran de résultats (séance du week-end ou course rapide) */
export interface ResultsOpt { performance?:string; table?: { pos: number | string; code: string; name: string; team: string; time: string; laps: number | string; me: boolean; pen?: number }[]; title: string; eyebrow: string; r: SessionResult; driver: string; race: boolean; note?: string; actions: { label: string; sec?: boolean; on: () => void }[]; summary?: SessionResult[] }
export function showResults(root: HTMLElement, o: ResultsOpt) {
  root.className = 'ap'; root.innerHTML = ''
  const d = driverById(o.driver), tc = teamAccent(d.team); root.style.setProperty('--tc', tc)
  root.append(h('div', 'ap-drag'))
  const panel = h('div', 'ap-panel'), nav = h('div', 'ap-nav'), st = h('div', 'ap-stack'), B = h('div', 'ap-page'), F = h('div', 'ap-foot')
  st.append(B); panel.append(st, F); F.classList.add('row'); B.style.paddingTop = '14px'; void nav
  B.append(h('div', 'ap-eyebrow', emblem(d.team)+o.eyebrow)); const t = h('div', 'ap-large'); t.textContent = o.title; B.append(t)
  if(o.performance)B.append(footnote(o.performance))
  const r = o.r, big = h('div', 'rs-big')
  const cell = (k: string, v: string) => { const c = h('div'); c.innerHTML = `<small>${k}</small><b>${v}</b>`; return c }
  if (o.race) big.append(cell('Temps', r.total != null ? fmtTime(r.total) : '—'), cell('Meilleur', fmtTime(r.best)), cell('Vmax', Math.round(r.vmax * 3.6) + ' km/h'))
  else big.append(cell('Meilleur', fmtTime(r.best)), cell('Tours', `${r.valid}/${r.laps}`), cell('Vmax', Math.round(r.vmax * 3.6) + ' km/h'))
  B.append(big)
  const tb = h('table', 'rs-table')
  tb.innerHTML = `<tr><th>Pos</th><th>Pilote</th><th>${o.race ? 'Temps' : 'Meilleur'}</th><th>Tours</th></tr>`
  if (o.table?.length) for (const x of o.table) { const tr = h('tr'); tr.innerHTML = `<td class="p">${x.pos}</td><td>${emblem(x.team)}<b></b> <small style="opacity:.6">${TEAMS[x.team]?.short ?? ''}</small></td><td class="t">${x.time}${x.pen ? ` <small style="color:#ff6b60">(+${x.pen} s)</small>` : ''}</td><td>${x.laps}</td>`
    tr.querySelector('b')!.textContent = x.name; if (x.me) tr.style.background = 'rgba(127,127,127,.18)'; tb.append(tr) }
  else { const tr = h('tr'); tr.innerHTML = `<td class="p">${r.dnf ? 'AB' : r.pos}</td><td>${emblem(d.team)}<b></b> <small style="opacity:.6">${TEAMS[d.team].short ?? ''}</small></td><td class="t">${o.race ? (r.total != null ? fmtTime(r.total) : '—') : fmtTime(r.best)}</td><td>${r.laps}</td>`
  tr.querySelector('b')!.textContent = d.last.toUpperCase(); tb.append(tr) }
  const g = h('div', 'ap-group'); g.style.padding = '4px 8px'; g.append(tb)
  B.append(header('Classement'), g, footnote(o.note ?? ''))
  if (r.penalties) B.append(footnote(`Pénalités : +${r.penalties} s (incluses).`))
  if (r.bestSectors.some(isFinite)) B.append(header('Meilleurs secteurs'), group(...r.bestSectors.map((s, i) => row({ title: 'Secteur ' + (i + 1), value: isFinite(s) ? s.toFixed(3).replace('.', ',') + ' s' : '—' }))))
  if (r.lapTimes.length) B.append(header('Tours'), group(...r.lapTimes.map((x, i) => row({ title: 'Tour ' + (i + 1), value: fmtTime(Math.abs(x)) + (x < 0 ? ' (invalide)' : '') }))))
  if (o.summary?.length) B.append(header('Week-end'), group(...o.summary.map(s => row({ title: WK_LABEL[s.id as WkSessionId], value: s.id === 'RACE' ? (s.total != null ? fmtTime(s.total) : '—') : fmtTime(s.best) }))))
  for (const a of o.actions) { const b = h('button', 'ap-btn' + (a.sec ? ' sec' : '')); b.textContent = a.label; b.addEventListener('click', () => { haptic(); a.on() }); F.append(b) }
  root.append(panel)
}
