import {glyph,emblem} from './paddock.ts'
/** Habillage TV (phase 7) : carton d'ouverture façon retransmission, classement final animé, barre du replay.
 *  DOM pur, CSS injectée une fois ; aucune dépendance au rendu 3D. */
const CSS = `
body.bc-tv #hud,body.bc-tv #controls,body.bc-tv #hSess,body.bc-tv .radiob{visibility:hidden}
.bc-card{position:fixed;left:4vw;bottom:14vh;z-index:40;pointer-events:none;font-family:-apple-system,'SF Pro Display',system-ui,sans-serif;color:#fff;opacity:0;transform:translateX(-30px);transition:opacity .6s,transform .6s}
.bc-card.on{opacity:1;transform:none}
.bc-card .bc-ey{display:inline-block;background:#e10600;font-weight:800;font-size:13px;letter-spacing:.14em;padding:5px 10px;text-transform:uppercase}
.bc-card .bc-t{background:rgba(10,12,18,.86);backdrop-filter:blur(8px);padding:12px 16px 10px;font-size:28px;font-weight:800;letter-spacing:-.01em;border-left:4px solid #00d2be}
.bc-card .bc-s{background:rgba(10,12,18,.72);padding:7px 16px;font-size:13px;letter-spacing:.06em;color:#cfd6de;text-transform:uppercase}
.bc-cls{position:fixed;right:3vw;top:8vh;z-index:40;pointer-events:none;font-family:-apple-system,system-ui,sans-serif;color:#fff;width:min(320px,40vw)}
.bc-cls .bc-h{background:#e10600;font-weight:800;font-size:12px;letter-spacing:.16em;padding:6px 10px;text-transform:uppercase;opacity:0;transition:opacity .4s}
.bc-cls.on .bc-h{opacity:1}
.bc-row{display:flex;gap:8px;align-items:center;background:rgba(10,12,18,.84);margin-top:2px;padding:4px 10px;font-size:13px;opacity:0;transform:translateX(40px);transition:opacity .35s,transform .35s}
.bc-row.on{opacity:1;transform:none}
.bc-row b{width:22px;text-align:right;color:#9aa4ae}.bc-row i{font-style:normal;flex:1;font-weight:700;letter-spacing:.04em}.bc-row span{color:#cfd6de;font-variant-numeric:tabular-nums}
.bc-row.me{background:rgba(0,160,145,.9)}.bc-row.me b{color:#fff}
.bc-row .tm{width:4px;height:16px;border-radius:2px}
.rp-bar{position:fixed;left:0;right:0;bottom:0;z-index:45;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center;padding:10px max(12px,env(safe-area-inset-right)) max(10px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));background:linear-gradient(transparent,rgba(0,0,0,.75));font-family:-apple-system,system-ui,sans-serif;color:#fff}
.rp-bar button{background:rgba(255,255,255,.14);color:#fff;border:0;border-radius:10px;padding:9px 12px;font-size:14px;font-weight:600;min-width:44px}
.rp-bar button.x{background:#e10600}
.rp-bar input[type=range]{flex:1 1 100%;order:-1;accent-color:#00d2be}
.rp-tag{position:fixed;left:max(14px,env(safe-area-inset-left));top:12px;z-index:45;font-family:-apple-system,system-ui,sans-serif;color:#fff;pointer-events:none}
.rp-tag .r{display:inline-block;background:#e10600;font-weight:800;font-size:12px;letter-spacing:.16em;padding:4px 8px}
.rp-tag .n{display:inline-block;background:rgba(10,12,18,.84);font-size:14px;font-weight:700;padding:4px 10px;letter-spacing:.04em}
.rp-tag .c{display:block;margin-top:3px;font-size:12px;color:#cfd6de;letter-spacing:.08em;text-transform:uppercase;text-shadow:0 1px 3px #000}
`
let css = false
function sheet() { if (css) return; css = true; const s = document.createElement('style'); s.textContent = CSS; document.head.append(s) }
function el(tag: string, cls: string, txt?: string) { const e = document.createElement(tag); e.className = cls; if (txt != null) e.textContent = txt; return e }

/** carton d'ouverture : « GRAND PRIX » / nom du circuit / tours · météo · heure */
export function titleCard(eyebrow: string, title: string, sub: string, ms = 7000) {
  sheet()
  const c = el('div', 'bc-card'); c.append(el('div', 'bc-ey', eyebrow), el('div', 'bc-t', title), el('div', 'bc-s', sub))
  document.body.append(c)
  setTimeout(() => c.classList.add('on'), 700)
  setTimeout(() => c.classList.remove('on'), ms - 700)
  setTimeout(() => c.remove(), ms)
  return c
}

export interface ClsRow { pos: number | string; code: string; time: string; me: boolean; team?:string; color?: string }
/** classement de fin de course : les lignes entrent une à une (cascade façon TV) pendant le tour d'honneur */
export function finishClassification(rows: ClsRow[], title = 'Classement · arrivée', ms = 7000) {
  sheet()
  const c = el('div', 'bc-cls'), h = el('div', 'bc-h', title); c.append(h)
  const R = rows.slice(0, 10)
  const mine = rows.find(r => r.me); if (mine && !R.includes(mine)) R.push(mine)
  const nodes = R.map(r => { const d = el('div', 'bc-row' + (r.me ? ' me' : '')); const t = el('div', r.team?'badge61':'tm'); if(r.team)t.innerHTML=emblem(r.team);else t.style.background = r.color ?? '#888'; d.append(el('b', '', String(r.pos)), t, el('i', '', r.code), el('span', '', r.time)); c.append(d); return d })
  document.body.append(c)
  setTimeout(() => c.classList.add('on'), 300)
  nodes.forEach((n, i) => setTimeout(() => n.classList.add('on'), 600 + i * 160))
  setTimeout(() => c.remove(), ms)
  return c
}

export interface ReplayUi { root: HTMLElement; tag: HTMLElement; scrub: HTMLInputElement; play: HTMLButtonElement; spd: HTMLButtonElement; cam: HTMLButtonElement; name: HTMLElement; camL: HTMLElement; dispose(): void }
export function replayBar(h: { toggle(): void; seek(dt: number): void; scrub(u: number): void; speed(): void; cam(): void; car(d: number): void; exit(): void }): ReplayUi {
  sheet()
  const root = el('div', 'rp-bar'), tag = el('div', 'rp-tag')
  const name = el('span', 'n'), camL = el('span', 'c'); tag.append(el('span', 'r', 'REPLAY'), name, camL)
  const scrub = document.createElement('input'); scrub.type = 'range'; scrub.min = '0'; scrub.max = '1000'; scrub.value = '0'
  scrub.addEventListener('input', () => h.scrub(+scrub.value / 1000))
  const b = (t: string, f: () => void, cls = '') => { const x = el('button', cls, t) as HTMLButtonElement; x.addEventListener('click', e => { e.stopPropagation(); f() }); root.append(x); return x }
  root.append(scrub)
  scrub.setAttribute('aria-label','Position de lecture')
  const icon=(name:string,label:string,fn:()=>void)=>{
    const button=b('',fn)
    button.innerHTML=glyph(name)
    button.setAttribute('aria-label',label)
    return button
  }
  b('−10 s', () => h.seek(-10))
  const play=icon('pause','Pause',h.toggle)
  b('+10 s', () => h.seek(10))
  const spd = b('×1', () => h.speed())
  icon('prev','Voiture précédente',()=>h.car(-1)); icon('next','Voiture suivante',()=>h.car(1))
  const cam = b('Caméra', () => h.cam())
  b('Quitter', () => h.exit(), 'x')
  document.body.append(root, tag)
  return { root, tag, scrub, play, spd, cam, name, camL, dispose() { root.remove(); tag.remove() } }
}
