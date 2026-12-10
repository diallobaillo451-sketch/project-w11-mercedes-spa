/** Barre de contrôle du ralenti : lecture/pause, vitesses, ±10 s, barre de temps, réalisation automatique ou choix
 *  manuel de la caméra, sortie. DOM créé une fois ; mise à jour à ~10 Hz seulement (aucun coût de mise en page à 30 i/s). */
import type { Shot } from '../race/replay.ts'

export interface ReplayBarHooks {
  play(): void; speed(k: number): void; seek(dt: number): void; scrub(f: number): void
  auto(): void; shot(s: Shot): void; exit(): void
}
const SHOTS: [Shot, string][] = [['tv', 'TV'], ['heli', 'Hélico'], ['tcam', 'T-cam'], ['chase', 'Poursuite'], ['kerb', 'Vibreur'], ['wing', 'Aileron']]
const CSS = `
#replayBar{position:fixed;left:50%;bottom:calc(10px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:60;display:flex;flex-direction:column;gap:6px;
 width:min(94vw,760px);padding:8px 10px;border-radius:16px;background:rgba(12,14,18,.62);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:#fff;font:600 12px/1.2 -apple-system,system-ui,sans-serif}
#replayBar .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:center}
#replayBar button{appearance:none;border:0;border-radius:10px;padding:7px 10px;min-height:32px;background:rgba(255,255,255,.12);color:#fff;font:inherit}
#replayBar button.on{background:#00d2be;color:#002b27}
#replayBar input[type=range]{flex:1;accent-color:#00d2be;min-width:120px}
#replayBar .t{font-variant-numeric:tabular-nums;opacity:.85;min-width:84px;text-align:center}
#replayTag{position:fixed;top:calc(10px + env(safe-area-inset-top));left:calc(12px + env(safe-area-inset-left));z-index:60;display:flex;gap:8px;align-items:center;
 color:#fff;font:700 13px/1 -apple-system,system-ui,sans-serif;letter-spacing:.04em;text-shadow:0 1px 3px #000}
#replayTag b{background:#e10600;padding:5px 8px;border-radius:6px;letter-spacing:.12em}
#replayTag span{background:rgba(0,0,0,.45);padding:5px 8px;border-radius:6px;font-weight:600;letter-spacing:0}
body.replay #hud,body.replay #controls,body.replay #wheelPad,body.replay #tvTag,body.replay #speedVig{display:none!important}
`
export class ReplayBar {
  el: HTMLDivElement; tag: HTMLDivElement
  private bPlay: HTMLButtonElement; private range: HTMLInputElement; private time: HTMLSpanElement; private lab: HTMLSpanElement
  private sp = new Map<number, HTMLButtonElement>(); private sh = new Map<Shot, HTMLButtonElement>(); private bAuto: HTMLButtonElement
  private acc = 0; private drag = false
  constructor(h: ReplayBarHooks) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st)
    const el = this.el = document.createElement('div'); el.id = 'replayBar'; el.hidden = true
    const btn = (txt: string, fn: () => void, title = '') => { const b = document.createElement('button'); b.textContent = txt; b.title = title; b.addEventListener('click', e => { e.stopPropagation(); fn() }); return b }
    const r1 = document.createElement('div'); r1.className = 'row'
    r1.append(btn('−10 s', () => h.seek(-10)))
    this.bPlay = btn('⏸', () => h.play(), 'Lecture / pause'); r1.append(this.bPlay)
    r1.append(btn('+10 s', () => h.seek(10)))
    for (const k of [0.25, 0.5, 1, 2]) { const b = btn('×' + String(k).replace('.', ','), () => h.speed(k)); this.sp.set(k, b); r1.append(b) }
    r1.append(btn('Quitter', () => h.exit(), 'Retour à la pause'))
    const r2 = document.createElement('div'); r2.className = 'row'
    this.range = document.createElement('input'); this.range.type = 'range'; this.range.min = '0'; this.range.max = '1000'; this.range.value = '1000'
    this.range.addEventListener('input', () => { this.drag = true; h.scrub(+this.range.value / 1000) }); this.range.addEventListener('change', () => { this.drag = false })
    this.time = document.createElement('span'); this.time.className = 't'
    r2.append(this.range, this.time)
    const r3 = document.createElement('div'); r3.className = 'row'
    this.bAuto = btn('Réalisation auto', () => h.auto()); r3.append(this.bAuto)
    for (const [s, l] of SHOTS) { const b = btn(l, () => h.shot(s)); this.sh.set(s, b); r3.append(b) }
    el.append(r1, r2, r3)
    const tag = this.tag = document.createElement('div'); tag.id = 'replayTag'; tag.hidden = true
    const b = document.createElement('b'); b.textContent = 'REPLAY'; this.lab = document.createElement('span'); tag.append(b, this.lab)
    el.addEventListener('pointerdown', e => e.stopPropagation())
    document.body.append(el, tag)
  }
  show(on: boolean) { this.el.hidden = !on; this.tag.hidden = !on; this.acc = 1 }
  update(dt: number, t: number, dur: number, paused: boolean, speed: number, auto: boolean, shot: Shot, label: string) {
    this.acc += dt; if (this.acc < 0.1) return; this.acc = 0
    this.bPlay.textContent = paused ? '▶' : '⏸'
    for (const [k, b] of this.sp) b.classList.toggle('on', k === speed)
    this.bAuto.classList.toggle('on', auto)
    for (const [s, b] of this.sh) b.classList.toggle('on', !auto && s === shot)
    if (!this.drag) this.range.value = String(Math.round(1000 * t / Math.max(0.01, dur)))
    const f = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`
    this.time.textContent = `−${f(Math.max(0, dur - t))}`
    if (this.lab.textContent !== label) this.lab.textContent = label
  }
}
