/** Habillage « diffusion » et sensation de vitesse, sans coût GPU (calques DOM composités) :
 *  - vignette cinéma qui se resserre avec la vitesse (poursuite / T-cam / cockpit), absente en TV et dans les menus ;
 *  - bandeau TV (lower third) en caméra TV : position, code pilote, liseré équipe, écart avec la voiture devant ;
 *    mis à jour 4 fois par seconde, écritures DOM seulement quand le texte change. */
import type { RaceSim, Racer } from '../race/sim.ts'
import { teamAccent } from '../data/drivers.ts'

export class Broadcast {
  private vig: HTMLDivElement
  private tag: HTMLDivElement
  private tPos: HTMLSpanElement; private tName: HTMLSpanElement; private tGap: HTMLSpanElement; private tBar: HTMLSpanElement
  private op = -1; private acc = 0; private txt = ''
  constructor(root: HTMLElement = document.body) {
    this.vig = document.createElement('div'); this.vig.id = 'speedVig'
    this.vig.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4;opacity:0;transition:opacity .25s linear;background:radial-gradient(ellipse 72% 70% at 50% 52%,rgba(0,0,0,0) 58%,rgba(0,0,0,.38) 86%,rgba(0,0,0,.62) 100%)'
    this.tag = document.createElement('div'); this.tag.id = 'tvTag'; this.tag.hidden = true
    this.tag.style.cssText = 'position:fixed;left:calc(env(safe-area-inset-left) + 18px);bottom:22px;z-index:6;pointer-events:none;display:flex;align-items:stretch;height:30px;font:700 15px/30px -apple-system,system-ui,sans-serif;color:#fff;letter-spacing:.04em;filter:drop-shadow(0 2px 6px rgba(0,0,0,.45))'
    const mk = (css: string) => { const e = document.createElement('span'); e.style.cssText = css; this.tag.append(e); return e }
    this.tPos = mk('background:#e10600;padding:0 9px;min-width:34px;text-align:center;border-radius:4px 0 0 4px')
    this.tBar = mk('width:5px;background:#00d2be')
    this.tName = mk('background:rgba(18,20,26,.88);padding:0 12px;min-width:64px')
    this.tGap = mk('background:rgba(18,20,26,.72);padding:0 10px;font-weight:600;font-variant-numeric:tabular-nums;border-radius:0 4px 4px 0;color:#d9dde4')
    root.append(this.vig, this.tag)
  }
  update(mode: string, speed: number, sim: RaceSim | null, driving: boolean, dt: number) {
    // vignette : 0 sous 140 km/h, maximum vers 300 km/h ; jamais en TV / spectateur / menus
    const k = driving && (mode === 'chase' || mode === 'close' || mode === 'tcam' || mode === 'cockpit') ? Math.max(0, Math.min(1, (speed - 39) / 44)) : 0
    const op = Math.round(k * (mode === 'cockpit' ? 0.7 : 1) * 20) / 20
    if (op !== this.op) { this.op = op; this.vig.style.opacity = String(op) }
    const show = driving && mode === 'tv' && !!sim
    if (this.tag.hidden === show) this.tag.hidden = !show
    if (!show || !sim) return
    this.acc += dt; if (this.acc < 0.25) return; this.acc = 0
    const order = sim.ordered(), p = sim.player, i = order.indexOf(p)
    let gap = ''
    if (i > 0) { const a: Racer = order[i - 1]; const g = sim.road(p.s, a.s) / Math.max(10, p.v); gap = g > 0 && g < 60 ? `+${g.toFixed(1)}` : '' }
    else if (i === 0) gap = 'LEADER'
    const txt = `${i + 1}|${p.code}|${gap}|${p.team}`
    if (txt === this.txt) return
    this.txt = txt; this.tPos.textContent = String(i + 1); this.tName.textContent = p.code; this.tGap.textContent = gap; this.tGap.hidden = !gap
    this.tBar.style.background = teamAccent(p.team)
  }
}
