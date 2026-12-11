/** HUD : chrono, secteurs (violet = meilleur, vert = meilleur perso du tour précédent… ici : violet/jaune), vitesse,
 *  rapport, LEDs de régime, températures pneus (couleur selon la fenêtre Pirelli), ERS, DRS, répartition, mode. */
import type { Game } from '../core/game.ts'
import { fmt } from '../timing/timing.ts'
import { W11 } from '../physics/params.ts'
import { CLIFF, type TyreLife } from '../race/tyreLife.ts'
import { tyreTempColour, tyreWearColour } from './wheel.ts'
import { tyreCompoundColor, PHYSICS_TO_RACE } from '../render/tyreColor.ts'
const $ = (id: string) => document.getElementById(id)!
const cache = new Map<string, string>()
function txt(id: string, v: string) { if (cache.get(id) !== v) { cache.set(id, v); $(id).textContent = v } }
function cls(id: string, v: string) { const k = id + '.c'; if (cache.get(k) !== v) { cache.set(k, v); $(id).className = v } }
const WIN: Record<string, [number, number]> = { C1: [110, 140], C2: [110, 135], C3: [105, 135], C4: [90, 120], C5: [85, 115], I: [55, 90], W: [45, 80] }
const MODE: Record<string, string> = { quali: 'QUALI', race: 'COURSE', save: 'ÉCO' }
const ERS: Record<string, string> = { hotlap: 'ERS HOTLAP', overtake: 'ERS DÉPASS.', balanced: 'ERS ÉQUIL.', charge: 'ERS RECHARGE' }
export class Hud {
  leds: HTMLElement[] = []; private toastT = 0; private gt = false
  constructor() {
    const L = $('leds'); for (let i = 0; i < 15; i++) { const e = document.createElement('i'); L.appendChild(e); this.leds.push(e) }
  }
  /** carte pneus (haut droite) : 4 pneus disposés comme sur la voiture, 3 bandes de température (int / mil / ext),
   *  usure en % (chiffres à chasse fixe), jauge de vie restante, composé, tours sur le train, falaise prévue */
  life: TyreLife | null = null
  private tc: { z: HTMLElement[]; b: HTMLElement; f: HTMLElement; box: HTMLElement }[] = []
  private tAcc = 0
  buildTyreCard(parent: HTMLElement) {
    const root = document.createElement('div'); root.id = 'tyreCard'; root.className = 'tcard'
    root.innerHTML = '<div class="tch"><i id="tcCmp">C3</i><span id="tcLaps">0 T</span><em id="tcCliff"></em></div><div class="tgrid"></div>'
    const grid = root.querySelector('.tgrid')!
    for (let i = 0; i < 4; i++) {
      const box = document.createElement('div'); box.className = 'ty'
      box.innerHTML = '<div class="tz"><i></i><i></i><i></i></div><b>0</b><s><u></u></s>'
      grid.appendChild(box)
      this.tc.push({ z: Array.from(box.querySelectorAll('.tz i')) as HTMLElement[], b: box.querySelector('b')!, f: box.querySelector('u')!, box })
    }
    parent.appendChild(root)
  }
  private tyreCard(g: Game) {
    const c = g.car, cmp = c.setup.compound, L = this.life
    const win = WIN[cmp] ?? [90, 120]
    txt('tcCmp', PHYSICS_TO_RACE[cmp] ?? cmp); const ce = $('tcCmp'), cc = tyreCompoundColor(cmp); if (ce.style.borderColor !== cc) ce.style.borderColor = cc
    txt('tcLaps', (L ? L.laps : 0) + (L && L.laps === 1 ? ' tour' : ' tours'))
    const ltc = L ? L.lapsToCliff(c) : NaN, worst = L?.worstWear ?? 0
    txt('tcCliff', worst >= CLIFF ? 'FALAISE' : isNaN(ltc) ? '' : '≈' + Math.max(0, ltc).toFixed(ltc < 3 ? 1 : 0) + ' T')
    cls('tcCliff', worst >= CLIFF || ltc < 2 ? 'hot' : '')
    for (let i = 0; i < 4; i++) {
      const w = c.wheels[i], t = w.tyre, e = this.tc[i]
      // bandes vues de derrière : extérieur à gauche pour la roue gauche
      for (let k = 0; k < 3; k++) { const T = t.zones[w.left ? 2 - k : k], col = tyreTempColour(T, win[0], win[1]); if (e.z[k].style.background !== col) e.z[k].style.background = col }
      const pct = Math.min(100, Math.round(t.wear * 100))
      if (e.b.textContent !== String(pct)) e.b.textContent = String(pct)
      const life = Math.max(0, 1 - t.wear) * 100, wh = life.toFixed(0) + '%'
      if (e.f.style.width !== wh) { e.f.style.width = wh; e.f.style.background = tyreWearColour(t.wear) }
      const st = t.puncture > 0 ? 'ty punct' : t.flatSpot > 0.05 ? 'ty flat' : 'ty'
      if (e.box.className !== st) e.box.className = st
    }
  }
  toast(msg: string, ms = 1800) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); this.toastT = performance.now() + ms }
  update(g: Game) {
    const c = g.car, tm = g.session.timing
    txt('hSpd', String(Math.max(0, Math.round(c.forwardSpeed() * 3.6))))
    txt('hGear', c.gear === -1 ? 'R' : c.gear === 0 ? 'N' : String(c.gear))
    // LEDs : 10 500 → 12 000 tr/min en F1 (GT : 6 900 → 8 200), vert, rouge, bleu, clignotent au limiteur
    const lo = W11.isGT ? W11.upshiftRpm - 800 : 10500, sp = W11.isGT ? 1300 : 1500
    const r = c.rpmVis ?? c.rpm, n = Math.max(0, Math.min(15, Math.round((r - lo) / sp * 15)))
    const flash = c.limiter && (performance.now() % 160 < 80)
    for (let i = 0; i < 15; i++) { const v = flash ? 'b' : i < n ? (i < 5 ? 'g' : i < 10 ? 'r' : 'b') : ''; if (this.leds[i].className !== v) this.leds[i].className = v }
    txt('hTime', tm.lapStart >= 0 ? fmt(tm.current) : '--:--.---')
    txt('hLap', tm.lapStart >= 0 ? `Tour ${tm.laps.length + 1}${tm.valid ? '' : ' · invalide'}` : g.autopilot ? 'Démo' : g.session.kind === 'race' ? 'En grille' : 'Tour de lancement')
    cls('hLap', 'pill' + (tm.valid ? '' : ' inv'))
    txt('hLast', 'Dernier ' + (tm.lastLap ? fmt(tm.lastLap.time) + (tm.lastLap.valid ? '' : ' ✕') : '—'))
    const best = g.storedBest
    txt('hBest', 'Meilleur ' + (best ? fmt(best) : '—'))
    for (let k = 0; k < 3; k++) {
      let v = ''
      if (k < tm.sectors.length) v = tm.sectors[k] <= tm.bestSectors[k] + 1e-6 ? 'p' : 'y'
      else if (k === tm.sector && tm.lapStart >= 0 && tm.lastLap) v = ''
      cls('s' + k, v)
    }
    // pneus : bleu froid < 90 °C, vert 90–115, jaune 115–130, rouge > 130 (fenêtre Pirelli C3 ≈ 105–135 °C, P/E)
    c.wheels.forEach((w, i) => {
      const T = w.tyre.temp + (W11.isGT ? 22 : 0) /* fenêtre slick GT ≈ 76–106 °C (≈ 22 °C sous celle du F1) */, col = T < 75 ? '#3a8bff' : T < 95 ? '#4fc3ff' : T < 120 ? '#2fd45a' : T < 135 ? '#ffd23f' : '#ff453a'
      const el = $('t' + i); if (el.style.background !== col) el.style.background = col
    })
    this.tAcc += 1; if (this.tc.length && this.tAcc >= 6) { this.tAcc = 0; this.tyreCard(g) }
    const soc = c.ers.soc / 4e6
    const e = $('hErs'); const w = Math.round(soc * 100) + '%'; if (e.style.width !== w) e.style.width = w
    txt('hErsMode', ERS[c.ers.mode] ?? 'ERS')
    if (W11.isGT || this.gt) { // GT : ni DRS, ni DAS, ni ERS (réaffiché au retour sur une F1)
      const hide = [$('bDrs'), $('bDas'), $('wErs'), $('hDrs'), $('hErs')?.closest<HTMLElement>('.ers')]
      for (const e of hide) { if (!e) continue; const v = W11.isGT ? 'none' : ''; if (e.style.display !== v) e.style.display = v }
      this.gt = W11.isGT
    }
    cls('hDrs', 'tag' + (c.drsOpen ? ' open' : c.drsAvailable ? ' avail' : ''))
    cls('bDrs', 'abtn' + (c.drsOpen ? ' on' : c.drsAvailable ? ' avail' : ''))
    txt('hBias', 'BB ' + (c.setup.brakeBias * 100).toFixed(1).replace('.', ','))
    txt('hMode', MODE[c.setup.engineMode] ?? '')
    if (this.toastT && performance.now() > this.toastT) { $('toast').classList.remove('show'); this.toastT = 0 }
  }
}
