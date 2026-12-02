/** Panneau Diagnostic (Options → Diagnostic) : i/s, mémoire estimée, préréglage actif, dernière erreur, journal. */
import { diag } from '../diag.ts'
import type { Renderer } from '../render/renderer.ts'
import type { AdaptiveResolution } from '../quality/quality.ts'
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))
const mb = (b: number) => (b / 1048576).toFixed(0) + ' Mo'
export function diagPanel(body: HTMLElement, ren: () => Renderer | undefined, adapt: () => AdaptiveResolution, reloadSafe: (on: boolean) => void) {
  body.innerHTML = '<div class="diag"><table id="dT"></table><div class="frow" style="display:flex;gap:8px;margin:8px 0;flex-wrap:wrap">' +
    `<button class="btn small" id="dSafe">${diag.safe ? 'Quitter le mode sans échec' : 'Relancer en mode sans échec'}</button>` +
    '<button class="btn small" id="dCopy">Copier le rapport</button></div><pre id="dReport" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre><details><summary>Journal détaillé</summary><pre id="dLog"></pre></details></div>'
  body.querySelector<HTMLElement>('#dSafe')!.onclick = () => reloadSafe(!diag.safe)
  body.querySelector<HTMLButtonElement>('#dCopy')!.onclick = async e => {
    const button = e.currentTarget as HTMLButtonElement, text = body.querySelector('#dReport')!.textContent || ''
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
      else throw new Error('Clipboard API unavailable')
      button.textContent = 'Rapport copié'
    } catch {
      const area = document.createElement('textarea'); area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'; document.body.appendChild(area); area.select()
      const copied = document.execCommand('copy'); area.remove(); button.textContent = copied ? 'Rapport copié' : 'Sélectionnez le rapport ci-dessous'
    }
    setTimeout(() => { if (button.isConnected) button.textContent = 'Copier le rapport' }, 2200)
  }
  const tick = () => {
    if (!body.isConnected || !body.querySelector('#dT') || (body.closest('[hidden]'))) { clearInterval(id); return }
    const r = ren(), a = adapt(), info = r?.r.info
    const c = r?.canvas, px = c ? c.width * c.height : 0
    // estimation GPU : textures piste + cibles de rendu (couleur HalfFloat ×MSAA + profondeur) + carte d'ombre
    const rt = px * (8 * (r?.q.msaa && (r.q.bloom || r.q.gtao) ? (r.mobile ? 3 : 5) : 1) + 4) + (r?.q.gtao ? px * 12 : 0)
    const sh = r ? r.sun.shadow.mapSize.x ** 2 * 4 : 0
    const jsMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
    const f = diag.frame, context = diag.context
    const frameSummary = f ? `${f.targetFps} i/s visés · moyenne ${f.meanMs.toFixed(1)} ms (${f.fps.toFixed(1)} i/s) · p50 ${f.p50Ms.toFixed(1)} · p95 ${f.p95Ms.toFixed(1)} · p99 ${f.p99Ms.toFixed(1)} · max ${f.maxMs.toFixed(1)} ms · > budget ×${f.overBudget}/${f.samples}` : 'mesure en cours — conduire au moins quelques secondes'
    const rows: [string, string][] = [
      ['Images / s', diag.fps ? diag.fps.toFixed(0) : '—'],
      ['Temps d’image', frameSummary],
      ['Écran / pause', `${diag.screen} / ${diag.paused ? 'oui' : 'non'}`],
      ['WebGL', `${context.state} · pertes ${context.lost} · restaurations ${context.restored}${context.lastEvent ? ' · ' + context.lastEvent : ''}`],
      ['Préréglage', diag.preset + (diag.safe ? ' — ' + diag.safeReason : '')],
      ['Résolution', c ? `${c.width}×${c.height} (échelle ${a.scale.toFixed(2)}, effets ${a.fx})` : '—'],
      ['Mémoire GPU estimée', (() => { const e = r?.gpuEstimate(); return e ? `${mb(e.total)} (textures ${mb(e.tex)}, géométrie ${mb(e.geo)}, cibles ${mb(e.rt)}, ombre/sonde ${mb(e.sh)})` : `${mb(diag.texBytes + rt + sh)}` })()],
      ['Tuiles dans la scène', r ? `${r.tilesInScene} (dernière : ${r.lastTile})${r.mobile ? (r.upgraded ? ' · qualité montée' : ' · démarrage léger') : ''}` : '—'],
      ['Mémoire JS', jsMem ? mb(jsMem) : 'non exposée par Safari'],
      ['Appels de dessin', info ? `${info.render.calls} · ${(info.render.triangles / 1e3).toFixed(0)} k triangles · ${info.memory.textures} textures` : '—'],
      ['Piste', r?.tiles ? `${r.tiles.loaded.size}/${r.tiles.total} tuiles` : '—'],
      ['Démarrage', diag.bootMs ? (diag.bootMs / 1000).toFixed(1) + ' s' : '—'],
      ['Dernière erreur', diag.lastError || 'aucune'],
    ]
    body.querySelector('#dT')!.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('')
    body.querySelector('#dReport')!.textContent = [
      'W11 — rapport de diagnostic', new Date().toISOString(),
      `Appareil/navigateur: ${navigator.userAgent}`,
      `Écran: ${innerWidth}×${innerHeight}, DPR ${devicePixelRatio}; état ${document.visibilityState}`,
      `Jeu: ${diag.screen}; pause ${diag.paused ? 'oui' : 'non'}`,
      `FPS affichés: ${diag.fps ? diag.fps.toFixed(1) : 'mesure en cours'}`,
      `Frame-time: ${frameSummary}`,
      `WebGL: ${context.state}; pertes ${context.lost}; restaurations ${context.restored}; dernier événement ${context.lastEvent || 'aucun'}`,
      `Qualité: ${diag.preset}${diag.safe ? ' · mode sans échec (' + diag.safeReason + ')' : ''}; résolution ${c ? `${c.width}×${c.height}` : 'indisponible'}; échelle ${a.scale.toFixed(2)}; effets ${a.fx}`,
      `Mémoire GPU estimée: ${mb(diag.gpu?.total ?? diag.texBytes + rt + sh)}; mémoire JS: ${jsMem ? mb(jsMem) : 'non exposée par Safari'}`,
      `Tuiles: ${r?.tiles ? `${r.tiles.loaded.size}/${r.tiles.total}` : '—'}; durée de démarrage ${diag.bootMs ? (diag.bootMs / 1000).toFixed(1) + ' s' : '—'}`,
      `Dernière erreur: ${diag.lastError || 'aucune'}`,
      '', 'Journal récent:', ...diag.log.slice(-40),
    ].join('\n')
    body.querySelector('#dLog')!.textContent = diag.log.slice(-40).join('\n')
  }
  const id = setInterval(tick, 500); tick()
}
