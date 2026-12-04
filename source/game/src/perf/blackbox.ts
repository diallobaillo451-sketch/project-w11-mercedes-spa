/** Boîte noire : enregistre en continu (dans localStorage, toutes les 2 s) ce qu'il faut pour comprendre une saccade ou un
 *  plantage SUR LE VRAI iPhone : images/s, pire image, niveau de qualité, appels de dessin, mémoire GPU estimée, écran
 *  (course / pause / menu), visibilité, derniers évènements (tuiles, perte du contexte WebGL, erreurs…).
 *
 *  Après un plantage (Safari tue l'onglet ou le contexte WebGL est perdu), la page se recharge : la session précédente est
 *  retrouvée, et si elle ne s'est PAS terminée proprement (pas de « pagehide » ni de passage en arrière-plan), elle est
 *  conservée comme « arrêt brutal » avec ses dernières mesures. Options → Diagnostic → « Copier le rapport » le met dans le
 *  presse-papiers (à coller dans la conversation).
 *
 *  Aucune dépendance (ni three ni le jeu) : le module ne fait que stocker et mettre en forme. */
const CUR = 'w11.bb.cur', PREV = 'w11.bb.prev', CRASH = 'w11.bb.crash'
const MAX_SAMPLES = 150, MAX_EVENTS = 80, MAX_CRASHES = 2
export const BUILD = 'perf-2026-12-02'

export interface BbSample {
  /** secondes depuis le démarrage de la page */ t: number
  fps: number; p95: number; worst: number; late: number
  /** cadence visée (30 / 60), échelle de résolution, niveau d'effets */ fp: number; sc: number; fx: number
  calls: number; tri: number; geo: number; tex: number
  /** mémoire GPU estimée (Mo) */ gpu: number
  /** écran : drive / pause / menu… */ scr: string
}
interface Rec { id: number; boot: number; last: number; end: string; /** rechargement déclenché par le jeu après une panne (GPU perdu, démarrage bloqué) */ crash?: string; env: string[]; s: BbSample[]; ev: [number, string][] }

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* stockage plein / privé */ } },
}
const parse = <T>(s: string | null): T | null => { try { return s ? JSON.parse(s) as T : null } catch { return null } }
const T0 = performance.now()
const sec = () => Math.round((performance.now() - T0) / 100) / 10

let cur: Rec | null = null, prev: Rec | null = null, crashes: Rec[] = [], lastWrite = 0, dirty = false
const win = new Float32Array(256); let wn = 0, wAcc = 0

function compact(r: Rec): Rec { return { ...r, s: r.s.slice(-30), ev: r.ev.slice(-30) } }
function flush(force = false) {
  if (!cur || (!force && !dirty)) return
  const t = performance.now()
  if (!force && t - lastWrite < 2000) return
  lastWrite = t; dirty = false; cur.last = Date.now()
  ls.set(CUR, JSON.stringify(cur))
}

export const blackbox = {
  /** à appeler au tout début : retrouve la session précédente, détecte un arrêt brutal, ouvre la session courante */
  begin(env: string[]) {
    const old = parse<Rec>(ls.get(CUR))
    prev = old ?? parse<Rec>(ls.get(PREV))
    crashes = parse<Rec[]>(ls.get(CRASH)) ?? []
    if (old) {
      ls.set(PREV, JSON.stringify(old))
      // fin vide = ni « pagehide » ni arrière-plan : la page est morte en plein usage (onglet tué, GPU perdu, plantage)
      if (old.end === '' || old.crash) { crashes.unshift(compact(old)); crashes.length = Math.min(MAX_CRASHES, crashes.length); ls.set(CRASH, JSON.stringify(crashes)) }
    }
    cur = { id: Date.now(), boot: Date.now(), last: Date.now(), end: '', env, s: [], ev: [] }
    flush(true)
  },
  /** évènement horodaté (écran, perte du GPU, tuile, erreur…) ; `now` = écrit tout de suite (avant un plantage probable) */
  event(msg: string, now = false) {
    if (!cur) return
    cur.ev.push([sec(), msg.length > 150 ? msg.slice(0, 150) + '…' : msg])
    if (cur.ev.length > MAX_EVENTS) cur.ev.shift()
    dirty = true; flush(now)
  },
  /** durée d'une image (ms), à appeler à chaque image dessinée ; renvoie une mesure d'1 s quand elle est complète */
  frame(ms: number): { fps: number; p95: number; worst: number; late: number } | null {
    if (wn < win.length) win[wn++] = ms
    wAcc += ms
    if (wAcc < 1000) return null
    const n = wn, a = Array.from(win.subarray(0, n)).sort((x, y) => x - y)
    let late = 0; for (const v of a) if (v > 40) late++
    const r = { fps: 1000 * n / wAcc, p95: a[Math.min(n - 1, Math.floor(n * 0.95))], worst: a[n - 1], late }
    wn = 0; wAcc = 0
    return r
  },
  /** enregistre une mesure d'1 s */
  tick(s: Omit<BbSample, 't'>) {
    if (!cur) return
    cur.s.push({ t: Math.round(sec()), ...s })
    if (cur.s.length > MAX_SAMPLES) cur.s.shift()
    dirty = true; flush()
  },
  /** la page se ferme ou passe en arrière-plan : fin propre (≠ plantage) */
  end(reason: string) { if (cur && !cur.crash) { cur.end = reason; flush(true) } },
  /** le jeu va recharger la page APRÈS une panne (contexte WebGL perdu, démarrage bloqué) : la session reste comptée comme plantage malgré le « pagehide » du rechargement */
  markCrash(reason: string) { if (cur) { cur.crash = reason; cur.end = ''; flush(true) } },
  /** retour au premier plan : la session continue (pas terminée) */
  resumed() { if (cur) { cur.end = ''; flush(true) } },
  get crashCount() { return crashes.length },
  /** la session précédente s'est-elle terminée brutalement ? (null = pas de session précédente) */
  get prevCrashed(): boolean | null { return prev ? prev.end === '' || !!prev.crash : null },
  /** résumé d'une session sur les mesures en course (écran « drive ») */
  summary(r: Rec | null = cur) {
    const d = (r?.s ?? []).filter(x => x.scr === 'drive')
    if (!d.length) return null
    const f = d.map(x => x.fps).sort((a, b) => a - b), n = d.length
    const med = (a: number[]) => a[Math.floor(a.length / 2)]
    return {
      secondes: n, moyenne: f.reduce((a, b) => a + b, 0) / n, pire: f[0], p10: f[Math.floor(n * 0.1)],
      sous30: d.filter(x => x.fps < 29.5).length / n, a60: d.filter(x => x.fps >= 55).length / n,
      p95: med(d.map(x => x.p95).sort((a, b) => a - b)), pireImage: Math.max(...d.map(x => x.worst)),
      retard: d.reduce((a, x) => a + x.late, 0), appels: Math.max(...d.map(x => x.calls)), tri: Math.max(...d.map(x => x.tri)),
      gpu: Math.max(...d.map(x => x.gpu)),
    }
  },
  /** rapport complet, lisible par une personne comme par une IA */
  report(extra: string[] = []): string {
    flush(true)
    const L: string[] = []
    const row = (x: BbSample) => `${String(x.t).padStart(5)} s  ${x.fps.toFixed(0).padStart(3)} i/s  p95 ${x.p95.toFixed(0).padStart(3)}  pire ${x.worst.toFixed(0).padStart(3)}  >40ms ×${x.late}  cible ${x.fp}  éch ${x.sc.toFixed(2)}  fx ${x.fx}  ${x.calls} appels  ${(x.tri / 1e3).toFixed(0)}k tri  GPU≈${x.gpu} Mo  [${x.scr}]`
    const sum = (title: string, r: Rec | null) => {
      const s = this.summary(r)
      if (!s) { L.push(`${title} : pas de mesure en course`); return }
      L.push(`${title} : ${s.secondes} s en course · moyenne ${s.moyenne.toFixed(1)} i/s · pire seconde ${s.pire.toFixed(0)} · 10 % les plus lentes ≤ ${s.p10.toFixed(0)} i/s · ${(s.sous30 * 100).toFixed(0)} % des secondes < 30 i/s · ${(s.a60 * 100).toFixed(0)} % ≥ 55 i/s`)
      L.push(`   image p95 médiane ${s.p95.toFixed(0)} ms · pire image ${s.pireImage.toFixed(0)} ms · ${s.retard} images > 40 ms · max ${s.appels} appels / ${(s.tri / 1e3).toFixed(0)}k triangles · GPU estimé max ${s.gpu} Mo`)
    }
    const dump = (r: Rec, ns: number, ne: number) => {
      for (const x of r.s.slice(-ns)) L.push('   ' + row(x))
      L.push('   — évènements —')
      for (const [t, m] of r.ev.slice(-ne)) L.push(`   ${String(t).padStart(6)} s  ${m}`)
    }
    L.push(`=== RAPPORT W11 · ${new Date().toISOString()} · build ${BUILD} ===`)
    for (const e of cur?.env ?? []) L.push(e)
    for (const e of extra) L.push(e)
    L.push('', '--- SESSION EN COURS ---', `ouverte depuis ${sec().toFixed(0)} s`)
    sum('Résumé', cur)
    if (cur) dump(cur, 25, 30)
    if (prev) {
      const ago = Math.round((cur!.boot - prev.last) / 1000)
      L.push('', '--- SESSION PRÉCÉDENTE ---', `fin : ${prev.crash ? 'ARRÊT DÉCLENCHÉ PAR LE JEU — ' + prev.crash : prev.end === '' ? 'BRUTALE (ni arrière-plan ni fermeture)' : prev.end} · dernière mesure ${ago} s avant ce démarrage · durée ${Math.round((prev.last - prev.boot) / 1000)} s`)
      sum('Résumé', prev)
    }
    if (crashes.length) {
      L.push('', `--- ARRÊTS BRUTAUX ENREGISTRÉS (${crashes.length}) ---`)
      crashes.forEach((c, i) => {
        L.push(`#${i + 1} · ${new Date(c.last).toISOString()} · durée ${Math.round((c.last - c.boot) / 1000)} s · dernier écran ${c.s[c.s.length - 1]?.scr ?? '?'}${c.crash ? ' · ' + c.crash : ''}`)
        for (const e of c.env.slice(0, 3)) L.push('   ' + e)
        dump(c, 12, 18)
      })
    }
    return L.join('\n')
  },
}
