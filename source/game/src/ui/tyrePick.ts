/** Choix des pneus à l'arrêt (phase 4) : s'ouvre à l'entrée de la voie des stands, se ferme au départ du box.
 *  Cinq trains Pirelli 2020 (Tendre C4, Medium C3, Dur C2, Intermédiaire, Pluie), conseil de l'ingénieur pré-sélectionné
 *  selon l'état de la piste et les tours restants. Phase 15 : capsule épurée (verre flouté, 1 ligne, cibles 44 px) ; un seul geste = un appui sur le composé ; touches 1 à 5 au clavier. */
import type { Compound } from '../physics/params.ts'

const OPTS: { c: Compound; name: string; tag: string; col: string }[] = [
  { c: 'C4', name: 'Tendre', tag: 'S', col: '#e8202a' },
  { c: 'C3', name: 'Medium', tag: 'M', col: '#ffd12e' },
  { c: 'C2', name: 'Dur', tag: 'H', col: '#f2f2f2' },
  { c: 'I', name: 'Inter', tag: 'I', col: '#39b54a' },
  { c: 'W', name: 'Pluie', tag: 'W', col: '#1e7fd8' },
]
const CSS = `
/* phase 15 : choix des pneus épuré (capsule de verre flouté, une seule ligne, cibles de 44 px, style iOS). Rien d'autre à l'écran :
   le compose choisi déplie son nom, le conseil de l'ingénieur est un point discret + une ligne de légende. */
#tyrePick{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 74px);transform:translate(-50%,-6px);z-index:40;opacity:0;pointer-events:none;
  transition:opacity .28s,transform .28s;text-align:center;-webkit-user-select:none;user-select:none;touch-action:manipulation;
  font:500 13px/1.2 -apple-system,BlinkMacSystemFont,"SF Pro Text","SF Pro Display","Helvetica Neue",Arial,sans-serif;color:#fff}
#tyrePick.show{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
#tyrePick.show.dim{opacity:.8}
#tyrePick .tp-r{display:inline-flex;gap:2px;padding:4px;border-radius:28px;
  background:rgba(30,30,34,.56);-webkit-backdrop-filter:blur(24px) saturate(1.8);backdrop-filter:blur(24px) saturate(1.8);
  border:.5px solid rgba(255,255,255,.22);box-shadow:0 6px 22px rgba(0,0,0,.28)}
#tyrePick button{all:unset;cursor:pointer;box-sizing:border-box;min-width:44px;height:44px;border-radius:22px;padding:0 9px;position:relative;
  display:flex;align-items:center;justify-content:center;gap:0;-webkit-tap-highlight-color:transparent;transition:background .2s,padding .2s}
#tyrePick button.on{background:rgba(255,255,255,.22);padding:0 14px 0 9px;gap:7px}
#tyrePick .tp-t{width:26px;height:26px;border-radius:50%;box-sizing:border-box;border:4px solid var(--c);background:rgba(10,10,12,.85);flex:none;
  display:flex;align-items:center;justify-content:center;font:700 10px/1 -apple-system,"SF Pro Text",Arial,sans-serif;color:#fff}
#tyrePick .tp-n{font-size:14px;font-weight:600;letter-spacing:-.01em;max-width:0;overflow:hidden;white-space:nowrap;opacity:0;transition:max-width .22s,opacity .2s}
#tyrePick button.on .tp-n{max-width:72px;opacity:1}
#tyrePick button.adv::after{content:"";position:absolute;top:5px;right:6px;width:6px;height:6px;border-radius:50%;background:#5ee0cf;box-shadow:0 0 6px rgba(94,224,207,.8)}
#tyrePick button.on.adv::after{right:5px}
#tyrePick .tp-f{margin-top:6px;font-size:11px;font-weight:500;letter-spacing:.01em;color:rgba(255,255,255,.88);text-shadow:0 1px 4px rgba(0,0,0,.9)}
@media (max-height:430px){#tyrePick{top:calc(env(safe-area-inset-top,0px) + 74px)}}
`

export class TyrePick {
  private el: HTMLDivElement
  private btns: HTMLButtonElement[] = []
  private foot: HTMLDivElement
  choice: Compound | null = null
  private advice: Compound = 'C3'
  open = false
  private idle = 0
  constructor() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st)
    const el = this.el = document.createElement('div'); el.id = 'tyrePick'
    el.innerHTML = '<div class="tp-r" role="radiogroup" aria-label="Pneus au prochain arrêt"></div><div class="tp-f"></div>'
    const row = el.querySelector('.tp-r') as HTMLDivElement
    OPTS.forEach((o, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', o.col)
      b.setAttribute('role', 'radio'); b.setAttribute('aria-label', o.name)
      b.innerHTML = `<span class="tp-t">${o.tag}</span><span class="tp-n">${o.name}</span>`
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.pick(OPTS[i].c); this.wake() })
      row.appendChild(b); this.btns.push(b)
    })
    this.foot = el.querySelector('.tp-f') as HTMLDivElement
    document.body.appendChild(el)
    addEventListener('keydown', e => { if (!this.open) return; const k = Number(e.key); if (k >= 1 && k <= 5) this.pick(OPTS[k - 1].c) })
  }
  /** conseil : piste mouillée → Inter / Pluie ; sèche → le plus tendre qui tient jusqu'au drapeau */
  static advise(wet: number, lapsLeft: number, lapsTotal: number, current: Compound, forecast = 0): Compound {
    // forecast : pluie attendue (mm/h) d'ici ~1 tour (météo dynamique) ; 0 en météo fixe
    if (wet > 0.6 || wet > 0.4 && forecast > 16) return 'W'
    if (wet > 0.22 || wet > 0.12 && forecast > 3 || forecast > 6 && lapsLeft > 1) return 'I'
    if ((current === 'I' || current === 'W') && wet > 0.08 && forecast > 1.5) return 'I' // la pluie revient : on garde des intermédiaires
    if (!(lapsTotal > 0)) return current === 'I' || current === 'W' ? 'C3' : current
    const f = lapsLeft / lapsTotal
    return f > 0.45 ? 'C2' : f > 0.2 ? 'C3' : 'C4'
  }
  show(current: Compound, advice: Compound) {
    this.advice = advice; this.choice = advice; this.open = true
    OPTS.forEach((o, i) => this.btns[i].classList.toggle('adv', o.c === advice))
    this.current = current
    this.refresh(); this.el.classList.add('show'); this.wake()
  }
  private current: Compound = 'C3'
  /** touché → pleine opacité ; sans geste pendant 4 s la capsule s'estompe (la piste reste lisible) */
  private wake() { this.el.classList.remove('dim'); clearTimeout(this.idle); this.idle = window.setTimeout(() => this.el.classList.add('dim'), 4000) }
  pick(c: Compound) { this.choice = c; this.refresh() }
  private refresh() {
    OPTS.forEach((o, i) => { const on = o.c === this.choice; this.btns[i].classList.toggle('on', on); this.btns[i].setAttribute('aria-checked', String(on)) })
    const a = OPTS.find(x => x.c === this.advice)
    this.foot.textContent = a ? `Conseil de l’ingénieur · ${a.name}${this.choice === this.advice ? ' ✓' : ''}` : ''
  }
  hide() { this.open = false; clearTimeout(this.idle); this.el.classList.remove('show', 'dim') }
}
