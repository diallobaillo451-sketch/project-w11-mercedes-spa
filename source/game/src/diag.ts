/** Journal de démarrage, écran d'erreur lisible, mode sans échec automatique (plantage / démarrage trop long). */
import { recorder } from './quality/recorder.ts'
import { fault } from './quality/monitor.ts'
import { downloadTrace } from './ui/shareTrace.ts'
const T0 = performance.now()
export const diag = {
  request: 'auto' as number | string, limit: 'profil',
  log: [] as string[], lastError: '', safe: false, pace: 60, hz: 60, safeReason: '', preset: '', fps: 0, bootMs: 0,
  drop: 0, ktx: false, texBytes: 0, mobile: false, lastProgress: T0, ready: false,
  gpu: null as null | { tex: number; geo: number; rt: number; sh: number; total: number },
}
export function dlog(msg: string) {
  const line = `${((performance.now() - T0) / 1000).toFixed(2)} s · ${msg}`
  diag.log.push(line); if (diag.log.length > 80) diag.log.shift()
  console.info('[w11]', line)
}
export function derr(e: unknown, where = '') {
  fault(e,where)
  const m = (where ? where + ' : ' : '') + (e instanceof Error ? e.message : String(e))
  diag.lastError = m; dlog('ERREUR ' + m)
}
/** Mode allégé (réductions mémoire fortes). Réglage explicite (?leger=1/0 ou option « Mode allégé ») prioritaire ;
 *  sinon, sur téléphone, il s'active TOUT SEUL et reste actif après un plantage mémoire détecté (v43). */
export function leger(): boolean {
  try { const q = new URLSearchParams(location.search).get('leger'); if (q === '1') { try { localStorage.setItem('w11.leger', '1') } catch {} return true }
    if (q === '0') { try { localStorage.setItem('w11.leger', '0'); localStorage.removeItem('w11.leger.auto') } catch {} return false }
    const v = localStorage.getItem('w11.leger'); if (v === '1') return true; if (v === '0') return false
    return isMobile() && localStorage.getItem('w11.leger.auto') === '1' } catch { return false }
}
/** v43 : profil « téléphone » toujours actif sur mobile (économies invisibles à l'écran : Mercedes IA compressée, IA sans modèle HD,
 *  plafond de surface des textures de piste, plateau révélé progressivement). ?lite=0 pour comparer. */
export function lite(): boolean {
  try { if (new URLSearchParams(location.search).get('lite') === '0') return false } catch { /* */ }
  return isMobile()
}
export function setLeger(on: boolean) { try { localStorage.setItem('w11.leger', on ? '1' : '0') } catch { /* privé */ } }
const ALIVE = 'w11.alive', SAFE = 'w11.safe', DROP = 'w11.drop', BB = 'w11.bb', BBP = 'w11.bb.prev', SESS = 'w11.sess'
const ls = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* privé */ } },
  del: (k: string) => { try { localStorage.removeItem(k) } catch { /* privé */ } } }
/** Boîte noire : dernières étapes importantes, écrites TOUT DE SUITE dans localStorage (survivent à un onglet tué par iOS).
 *  Au démarrage suivant, elles sont recopiées dans le journal (« étapes avant plantage ») et dans le panneau Diagnostic. */
const bb: string[] = []
export function crumb(msg: string, mem?: string) {
  const line = `${((performance.now() - T0) / 1000).toFixed(1)}s ${msg}${mem ? ' · ' + mem : ''}`
  bb.push(line); if (bb.length > 28) bb.shift()
  ls.set(BB, bb.join('\n')); dlog('◆ ' + msg + (mem ? ' · ' + mem : ''))
}
export function prevCrumbs(): string[] { const v = ls.get(BBP); return v ? v.split('\n') : [] }
export const isMobile = () => /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1)
/** Décide du mode sans échec AVANT de créer le rendu : ?safe=1 forcé, ?safe=0 désactivé, sinon session précédente
 *  morte alors que la page était visible (onglet tué par manque de mémoire iOS) ou choix enregistré. */
/** version des heuristiques : une nouvelle version efface les baisses de qualité mémorisées par les anciennes
 *  (qui comptaient la simple fermeture de Safari comme un plantage → qualité réduite à tort, de façon permanente). */
const VER = 'w11.ver', CUR = '2026-12-09'   // phase 3 : textures KTX2 sur tous les circuits + détection corrigée → anciennes baisses effacées
function crashedEarly() {
  // v43 : un plantage au LANCEMENT D'UNE COURSE (plus de 30 s après le démarrage de la page) était invisible : la phase « run » était déjà posée
  const ss = ls.get(STAGE)
  if (ss === 'sess') { const a = Number(ls.get(ALIVE) || 0), hb = Number(ls.get(HB) || 0), s0 = Number(ls.get(SESS) || 0); return a > 1 && s0 > 1 && hb >= s0 && hb - s0 < 45000 }
  // fermer l'onglet / tuer Safari ne déclenche pas toujours « pagehide » sur iOS : seule une mort PEU après le
  // démarrage (dernier battement < 45 s après le boot) est comptée comme un plantage mémoire.
  // et seulement si la page était encore en CHARGEMENT (téléchargement + envoi des textures au GPU = pic de mémoire) :
  // quitter Safari depuis le menu, une fois tout chargé, n'est plus pris pour un plantage (faux positif du bandeau).
  const a = Number(ls.get(ALIVE) || 0), hb = Number(ls.get(HB) || 0), st = ls.get(STAGE)
  return a > 1 && hb >= a && hb - a < 45000 && st !== 'run'
}
const HB = 'w11.hb', STAGE = 'w11.stage'
let crashedFlag = false
export function decideSafe(params: URLSearchParams) {
  diag.mobile = isMobile()
  if (ls.get(VER) !== CUR) { for (const k of [SAFE, DROP, DROP + '.why', ALIVE, HB]) ls.del(k); ls.set(VER, CUR); dlog('nouvelle version : baisses de qualité mémorisées effacées') }
  if (params.get('safe') === '0') { ls.del(SAFE); diag.safe = false }
  else if (params.get('safe') === '1') { diag.safe = true; diag.safeReason = 'demandé (?safe=1)' }
  else if (ls.get(ALIVE) && crashedEarly()) { crashedFlag = true; bumpDrop('la session précédente s’est arrêtée brutalement < 45 s après le démarrage (mémoire ?)') }
  else if (ls.get(SAFE) === '1') { diag.safe = true; diag.safeReason = 'mode sans échec conservé (plantage antérieur)' }
  diag.drop = Math.min(3, Number(ls.get(DROP) || 0) | 0)
  { const old = ls.get(BB); if (old) { ls.set(BBP, old); ls.del(BB) } }
  { const pv = prevCrumbs(); if (pv.length && (diag.drop || crashedFlag)) dlog('étapes avant le plantage : ' + pv.slice(-8).join(' ▸ ')) }
  // plus de bascule automatique en mode sans échec (basse qualité, DPR 1) : les plantages répétés réduisent la mémoire, pas l'image
  if (diag.drop) dlog('économie mémoire ' + diag.drop + ' cran(s) après plantage (image inchangée) · ' + (ls.get(DROP + '.why') || ''))
  let stableSince=Date.now()
  const boot = Date.now(); ls.set(ALIVE, String(boot)); ls.set(HB, String(boot)); ls.set(STAGE, 'load')
  const off = () => ls.del(ALIVE), on = () => { stableSince=Date.now(); ls.set(ALIVE, String(boot)); ls.set(HB, String(Date.now())) }
  // battement de cœur + récupération : 2 min stables → la baisse mémorisée diminue d'un cran (retour à la qualité max)
  setInterval(() => { if (document.hidden) return; ls.set(HB, String(Date.now()))
    if (Date.now() - stableSince > 120000 && Number(ls.get(DROP) || 0) > 0 && !diag.safe && ls.get(STAGE)==='run') { stableSince=Date.now(); const n = Number(ls.get(DROP)) - 1; if (n > 0) ls.set(DROP, String(n)); else ls.del(DROP); dlog('session stable : baisse mémorisée → ' + n) } }, 5000)
  addEventListener('pagehide', off)
  document.addEventListener('visibilitychange', () => document.hidden ? off() : on())
  addEventListener('error', e => derr(e.error ?? e.message, 'erreur'))
  addEventListener('unhandledrejection', e => derr(e.reason, 'promesse'))
  if (diag.safe) dlog('MODE SANS ÉCHEC : ' + diag.safeReason)
}
export function setSafe(on: boolean) { if (on) ls.set(SAFE, '1'); else { ls.del(SAFE); ls.del(DROP) } }
/** plantage GPU : on baisse d'UN cran seulement (haute → moyenne → basse → sans échec) */
function bumpDrop(why: string) { if (isMobile()) { ls.set('w11.leger.auto', '1'); dlog('mode allégé activé automatiquement (téléphone après plantage)') }; const n = Math.min(3, (Number(ls.get(DROP) || 0) | 0) + 1); ls.set(DROP, String(n)); ls.set(DROP + '.why', why + ' · ' + new Date().toISOString()); dlog('plantage → qualité −1 cran (' + n + ') : ' + why) }
/** En piste, conserver la séance en mémoire pendant la restauration WebGL. */
let lostOnce = false
export function gpuLost(rebuild=false) {
  if (lostOnce) return   // v38 : l'événement arrive parfois 2× (journal iPhone v37) → une seule réaction, sinon 2 crans perdus d'un coup
  lostOnce = true
  recorder.flush()
  recorder.event('gpu-lost',{},true)
  // Reduce the next peak on phones from the first confirmed context loss.
  const prev = Number(ls.get('w11.lost') || 0), now = Date.now(); ls.set('w11.lost', String(now))
  if (isMobile() || now - prev < 600000) { dlog('contexte WebGL perdu → protection mémoire'); bumpDrop('contexte WebGL perdu · ' + diag.log.slice(-3).join(' | ')) }
  else if(!rebuild)dlog('contexte WebGL perdu → rechargement à la même qualité')
  if(rebuild){
    diag.drop=Math.min(3,Number(ls.get(DROP) || 0)|0)
    dlog('Séance suspendue · restauration du rendu')
    return
  }
  ls.del(ALIVE)
  if (now-prev<600000 && (diag.drop>=2 || diag.safe)) {
    fatal('Rendu interrompu', 'Le contexte graphique a été perdu plusieurs fois. Relance le jeu en mode sans échec.')
    return
  }
  setTimeout(() => location.reload(), 600)
}
export function gpuRestored(){
  lostOnce=false
  recorder.event('gpu-restored',{drop:diag.drop},true)
  markSession()
}
export function reloadSafe(on: boolean) {
  setSafe(on); ls.del(ALIVE)
  const u = new URL(location.href); u.searchParams.delete('safe'); if (on) u.searchParams.set('safe', '1'); else u.searchParams.set('safe', '0')
  location.replace(u.toString())
}
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))
/** écran d'erreur plein écran, lisible, avec journal et boutons de relance */
export function fatal(title: string, detail = '') {
  recorder.flush()
  recorder.event('fatal',{},true)
  derr(detail || title, 'fatal')
  let el = document.getElementById('fatal')
  if (!el) { el = document.createElement('div'); el.id = 'fatal'; document.body.appendChild(el) }
  el.innerHTML = `<div class="fbox"><h2>${esc(title)}</h2><p>${esc(detail)}</p>
<div class="frow"><button class="btn primary" id="fSafe">Relancer en mode sans échec</button><button class="btn" id="fRe">Réessayer</button></div>
<pre>${esc(diag.log.slice(-25).join('\n'))}</pre></div>`
  document.getElementById('fSafe')!.onclick = () => reloadSafe(true)
  if(recorder.enabled){
    const exportButton=document.createElement('button')
    exportButton.className='btn';exportButton.textContent='Exporter le diagnostic'
    exportButton.onclick=()=>downloadTrace(recorder.current)
    el.querySelector('.frow')!.append(exportButton)
  }
  document.getElementById('fRe')!.onclick = () => { ls.del(ALIVE); location.reload() }
}
/** chien de garde : aucun progrès pendant stallS secondes (ou plus de maxS au total) → relance automatique allégée,
 *  ou écran d'erreur si on est déjà en mode sans échec. */
export function watchdog(stallS = 30, maxS = 120) {
  const id = setInterval(() => {
    if (diag.ready) { clearInterval(id); return }
    const now = performance.now()
    if (now - diag.lastProgress > stallS * 1000 || now - T0 > maxS * 1000) {
      clearInterval(id)
      dlog('chien de garde : démarrage bloqué')
      recorder.event('timeout',{progressAge:Math.round(now-diag.lastProgress)},true)
      // réseau lent ≠ plantage : on réessaie UNE fois à la même qualité (le cache garde ce qui est arrivé), puis écran d'erreur
      if (!sessionStorage.getItem('w11.wd')) { sessionStorage.setItem('w11.wd', '1'); ls.del(ALIVE); location.reload() }
      else fatal('Le démarrage est bloqué', 'Aucun progrès depuis ' + stallS + ' s. Vérifie la connexion puis réessaie.')
    }
  }, 2000)
}
/** chargement terminé et textures différées envoyées (≈ 20 s après « Prêt ») : une mort de la page n'est plus comptée comme plantage mémoire */
export function markRunning() { ls.set(STAGE, 'run') }
/** v43 : début d'une séance (course, essais…) = nouvelle phase de chargement lourde ; 30 s sans mort → « run » */
let sessTimer = 0
export function markSession() { ls.set(SESS, String(Date.now())); ls.set(STAGE, 'sess'); clearTimeout(sessTimer); sessTimer = window.setTimeout(markRunning, 30000) }
export function bootDone() { diag.ready = true; sessTimer=window.setTimeout(markRunning, 20000); try { sessionStorage.removeItem('w11.wd') } catch { /* */ } diag.bootMs = Math.round(performance.now() - T0); dlog('prêt en ' + (diag.bootMs / 1000).toFixed(1) + ' s') }
