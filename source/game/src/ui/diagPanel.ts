/** Panneau Diagnostic (Options → Diagnostic) : i/s, mémoire estimée, préréglage actif, dernière erreur, journal. */
import { diag } from '../diag.ts'
import type { Renderer } from '../render/renderer.ts'
import type { AdaptiveResolution } from '../quality/quality.ts'
import { blackbox } from '../perf/blackbox.ts'
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))
const mb = (b: number) => (b / 1048576).toFixed(0) + ' Mo'
export function diagPanel(body: HTMLElement, ren: () => Renderer | undefined, adapt: () => AdaptiveResolution, reloadSafe: (on: boolean) => void, extraInfo: () => string[] = () => []) {
  body.innerHTML = '<div class="diag"><table id="dT"></table><div class="frow" style="display:flex;gap:8px;margin:8px 0;flex-wrap:wrap">' +
    `<button class="btn small" id="dSafe">${diag.safe ? 'Quitter le mode sans échec' : 'Relancer en mode sans échec'}</button>` +
    '<button class="btn small primary" id="dRep">Copier le rapport</button>' +
    '<button class="btn small" id="dCopy">Copier le journal</button></div>' +
    '<textarea id="dTxt" hidden readonly rows="8" style="width:100%;box-sizing:border-box;font:10px ui-monospace,Menlo,monospace;margin:6px 0"></textarea><pre id="dLog"></pre></div>'
  body.querySelector<HTMLElement>('#dSafe')!.onclick = () => reloadSafe(!diag.safe)
  body.querySelector<HTMLElement>('#dRep')!.onclick = async () => {
    const txt = blackbox.report(extraInfo()), b = body.querySelector<HTMLElement>('#dRep')!, ta = body.querySelector<HTMLTextAreaElement>('#dTxt')!
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Presse-papiers indisponible')
      await navigator.clipboard.writeText(txt); b.textContent = 'Rapport copié ✓'; setTimeout(() => { b.textContent = 'Copier le rapport' }, 2500)
    } catch { ta.hidden = false; ta.value = txt; ta.focus(); ta.select(); b.textContent = 'Sélectionne tout le texte et copie-le' }
  }
  body.querySelector<HTMLElement>('#dCopy')!.onclick = () => { void navigator.clipboard?.writeText(diag.log.join('\n') + '\n' + diag.lastError).catch(() => {}) }
  const tick = () => {
    if (!body.isConnected || !body.querySelector('#dT') || (body.closest('[hidden]'))) { clearInterval(id); return }
    const r = ren(), a = adapt(), info = r?.r.info
    const c = r?.canvas, px = c ? c.width * c.height : 0
    // estimation GPU : textures piste + cibles de rendu (couleur HalfFloat ×MSAA + profondeur) + carte d'ombre
    const rt = px * (8 * (r?.q.msaa && (r.q.bloom || r.q.gtao) ? (r.mobile ? 3 : 5) : 1) + 4) + (r?.q.gtao ? px * 12 : 0)
    const sh = r ? r.sun.shadow.mapSize.x ** 2 * 4 : 0
    const jsMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
    const rows: [string, string][] = [
      ['Images / s', diag.fps ? diag.fps.toFixed(0) : '—'],
      ['Préréglage', diag.preset + (diag.safe ? ' — ' + diag.safeReason : '')],
      ['Résolution', c ? `${c.width}×${c.height} (échelle ${a.scale.toFixed(2)}, effets ${a.fx})` : '—'],
      ['Cadence visée', `${a.level.fps} i/s · réglage ${a.mode}${a.enabled ? '' : ' · adaptation coupée'}`],
      ['Mémoire GPU estimée', (() => { const e = r?.gpuEstimate(); return e ? `${mb(e.total)} (textures ${mb(e.tex)}, géométrie ${mb(e.geo)}, cibles ${mb(e.rt)}, ombre/sonde ${mb(e.sh)})` : `${mb(diag.texBytes + rt + sh)}` })()],
      ['Tuiles dans la scène', r ? `${r.tilesInScene} (dernière : ${r.lastTile})${r.mobile ? (r.upgraded ? ' · qualité montée' : ' · démarrage léger') : ''}` : '—'],
      ['Mémoire JS', jsMem ? mb(jsMem) : 'non exposée par Safari'],
      ['Appels de dessin', info ? `${info.render.calls} · ${(info.render.triangles / 1e3).toFixed(0)} k triangles · ${info.memory.textures} textures` : '—'],
      ['Piste', r?.tiles ? `${r.tiles.loaded.size}/${r.tiles.total} tuiles` : '—'],
      ['Démarrage', diag.bootMs ? (diag.bootMs / 1000).toFixed(1) + ' s' : '—'],
      ['Dernière erreur', diag.lastError || 'aucune'],
      ['Session précédente', blackbox.prevCrashed === null ? '—' : blackbox.prevCrashed ? 'ARRÊT BRUSQUE (voir le rapport)' : 'terminée normalement'],
      ['Arrêts brusques enregistrés', String(blackbox.crashCount)],
      ['En course (cette session)', (() => { const m = blackbox.summary(); return m ? `${m.moyenne.toFixed(0)} i/s en moyenne · pire seconde ${m.pire.toFixed(0)} · ${(m.sous30 * 100).toFixed(0)} % des secondes < 30 i/s` : 'pas encore de mesure' })()],
    ]
    body.querySelector('#dT')!.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('')
    body.querySelector('#dLog')!.textContent = diag.log.slice(-40).join('\n')
  }
  const id = setInterval(tick, 500); tick()
}
