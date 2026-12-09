/** Choix des pneus à l'arrêt (phase 4) : s'ouvre à l'entrée de la voie des stands, se ferme au départ du box.
 *  Cinq trains Pirelli 2020 (Tendre C4, Medium C3, Dur C2, Intermédiaire, Pluie), conseil de l'ingénieur pré-sélectionné
 *  selon l'état de la piste et les tours restants. Tactile (gros boutons), touches 1 à 5 au clavier. */
import type { Compound } from '../physics/params.ts'

const OPTS: { c: Compound; name: string; tag: string; col: string }[] = [
  { c: 'C4', name: 'Tendre', tag: 'S', col: '#e8202a' },
  { c: 'C3', name: 'Medium', tag: 'M', col: '#ffd12e' },
  { c: 'C2', name: 'Dur', tag: 'H', col: '#f2f2f2' },
  { c: 'I', name: 'Inter', tag: 'I', col: '#39b54a' },
  { c: 'W', name: 'Pluie', tag: 'W', col: '#1e7fd8' },
]
const CSS = `
#tyrePick{position:fixed;left:50%;top:13%;transform:translate(-50%,-8px);z-index:40;opacity:0;pointer-events:none;transition:opacity .25s,transform .25s;
  font:600 13px/1.2 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Arial,sans-serif;color:#fff;text-align:center;
  background:rgba(18,18,22,.62);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);
  border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:10px 12px 12px;box-shadow:0 8px 30px rgba(0,0,0,.35)}
#tyrePick.show{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
#tyrePick .tp-h{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.7);margin-bottom:8px}
#tyrePick .tp-r{display:flex;gap:8px}
#tyrePick button{all:unset;cursor:pointer;width:58px;padding:7px 0 6px;border-radius:12px;background:rgba(255,255,255,.06);border:1.5px solid transparent;
  display:flex;flex-direction:column;align-items:center;gap:4px;-webkit-tap-highlight-color:transparent}
#tyrePick button.on{background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.85)}
#tyrePick .tp-t{width:30px;height:30px;border-radius:50%;box-sizing:border-box;border:5px solid var(--c);background:#151515;
  display:flex;align-items:center;justify-content:center;font:800 12px/1 -apple-system,Arial,sans-serif;color:var(--c)}
#tyrePick .tp-n{font-size:11px;color:rgba(255,255,255,.9)}
#tyrePick .tp-a{font-size:9px;height:10px;color:#7fe0d4;letter-spacing:.04em}
#tyrePick .tp-f{margin-top:7px;font-size:11px;color:rgba(255,255,255,.65)}
@media (max-height:430px){#tyrePick{top:9%}#tyrePick button{width:52px}}
`

export class TyrePick {
  private el: HTMLDivElement
  private btns: HTMLButtonElement[] = []
  private foot: HTMLDivElement
  choice: Compound | null = null
  private advice: Compound = 'C3'
  open = false
  constructor() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st)
    const el = this.el = document.createElement('div'); el.id = 'tyrePick'
    el.innerHTML = '<div class="tp-h">Pneus au prochain arrêt</div><div class="tp-r"></div><div class="tp-f"></div>'
    const row = el.querySelector('.tp-r') as HTMLDivElement
    OPTS.forEach((o, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', o.col)
      b.innerHTML = `<span class="tp-t">${o.tag}</span><span class="tp-n">${o.name}</span><span class="tp-a"></span>`
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.pick(OPTS[i].c) })
      row.appendChild(b); this.btns.push(b)
    })
    this.foot = el.querySelector('.tp-f') as HTMLDivElement
    document.body.appendChild(el)
    addEventListener('keydown', e => { if (!this.open) return; const k = Number(e.key); if (k >= 1 && k <= 5) this.pick(OPTS[k - 1].c) })
  }
  /** conseil : piste mouillée → Inter / Pluie ; sèche → le plus tendre qui tient jusqu'au drapeau */
  static advise(wet: number, lapsLeft: number, lapsTotal: number, current: Compound): Compound {
    if (wet > 0.6) return 'W'
    if (wet > 0.22) return 'I'
    if (!(lapsTotal > 0)) return current === 'I' || current === 'W' ? 'C3' : current
    const f = lapsLeft / lapsTotal
    return f > 0.45 ? 'C2' : f > 0.2 ? 'C3' : 'C4'
  }
  show(current: Compound, advice: Compound) {
    this.advice = advice; this.choice = advice; this.open = true
    OPTS.forEach((o, i) => { (this.btns[i].querySelector('.tp-a') as HTMLElement).textContent = o.c === advice ? 'CONSEIL' : o.c === current ? 'MONTÉS' : '' })
    this.refresh(); this.el.classList.add('show')
  }
  pick(c: Compound) { this.choice = c; this.refresh() }
  private refresh() {
    OPTS.forEach((o, i) => this.btns[i].classList.toggle('on', o.c === this.choice))
    const o = OPTS.find(x => x.c === this.choice)
    this.foot.textContent = o ? `${o.name} monté à l'arrêt${o.c === this.advice ? ' · conseil de l’ingénieur' : ''}` : ''
  }
  hide() { this.open = false; this.el.classList.remove('show') }
}
