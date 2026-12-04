/** Niveaux de qualité + adaptation dynamique (vise 60 i/s). Tous les niveaux chargent la MÊME piste pleine qualité et la
 *  voiture haute définition : l'adaptation ne touche que la résolution, le GTAO, le bloom et la carte d'ombre. */
export type QualityName = 'low' | 'medium' | 'high' | 'ultra'
export interface QualityPreset {
  name: QualityName; label: string
  dprMax: number; car: 'high'
  shadowMap: number; shadowRange: number; softShadows: boolean
  bloom: boolean; gtao: boolean; gtaoScale: number; msaa: boolean
  anisotropy: number; envIntensity: number; particles: number; drawDistance: number
  /** sonde de réflexion voiture : taille du cube (0 = ciel seul), 1 face toutes les probeEvery images */
  probe: number; probeEvery: number
  /** budget de pixels rendus (1080p = 2,07 MP, 1440p « 2K » = 3,69 MP) et cadence visée */
  pxBudget: number; fps: number
}
export const QUALITY: Record<QualityName, QualityPreset> = {
  low:    { name: 'low', label: 'Basse', dprMax: 1.5, car: 'high', shadowMap: 1024, shadowRange: 22, softShadows: false, bloom: false, gtao: false, gtaoScale: 0.5, msaa: false, anisotropy: 2, envIntensity: 0.9, particles: 120, drawDistance: 1400, probe: 0, probeEvery: 1, pxBudget: 0.9e6, fps: 60 },
  medium: { name: 'medium', label: 'Moyenne', dprMax: 1.5, car: 'high', shadowMap: 2048, shadowRange: 30, softShadows: true, bloom: false, gtao: false, gtaoScale: 0.5, msaa: true, anisotropy: 4, envIntensity: 1.0, particles: 300, drawDistance: 2200, probe: 64, probeEvery: 2, pxBudget: 1.4e6, fps: 60 },
  high:   { name: 'high', label: '1080p · 60 i/s', dprMax: 3.0, car: 'high', shadowMap: 2048, shadowRange: 34, softShadows: true, bloom: false, gtao: true, gtaoScale: 0.5, msaa: true, anisotropy: 16, envIntensity: 1.0, particles: 600, drawDistance: 3500, probe: 128, probeEvery: 1, pxBudget: 2.08e6, fps: 60 },
  ultra:  { name: 'ultra', label: '2K · 30 i/s', dprMax: 3.0, car: 'high', shadowMap: 4096, shadowRange: 40, softShadows: true, bloom: true, gtao: true, gtaoScale: 1.0, msaa: true, anisotropy: 16, envIntensity: 1.05, particles: 1000, drawDistance: 5000, probe: 256, probeEvery: 1, pxBudget: 3.7e6, fps: 30 },
}
/** Choix initial : Haute partout (piste pleine qualité) ; l'adaptation dynamique réduit les effets si besoin. */
export function defaultQuality(): QualityName {
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1)
  void ios; return 'high'
}
/** Cadence visée. Auto : 60 i/s si l'appareil suit, sinon 30 i/s STABLES (jamais entre les deux) · 30 · 60. */
export type FpsMode = 'auto' | '30' | '60'
/** Un palier de qualité : cadence visée, échelle de résolution, niveau d'effets
 *  (0 tout · 1 sans GTAO · 2 + sans bloom · 3 + ombre ÷ 2 et sonde de reflets plus rare). La géométrie et les textures de la piste ne bougent jamais. */
export interface Level { fps: 30 | 60; scale: number; fx: number }
const lv = (fps: 30 | 60, scale: number, fx: number): Level => ({ fps, scale, fx })
/** Paliers du meilleur au plus léger. Sur iPhone (sans GTAO ni bloom) les niveaux d'effets 1 et 2 ne changent rien : sautés.
 *  La résolution descend jusqu'à 0,6 sur mobile (≈ 0,5 Mpx) : mieux vaut une image un peu floue qu'une image saccadée. */
export function buildLevels(mobile: boolean, post: { gtao: boolean; bloom: boolean }, mode: FpsMode, presetFps: number): Level[] {
  const fxs = [0, ...(post.gtao ? [1] : []), ...(post.bloom ? [2] : []), 3] // seuls les niveaux qui changent vraiment quelque chose
  const l60 = [...fxs.map(f => lv(60, 1, f)), ...(mobile ? [0.85] : [0.92, 0.85]).map(s => lv(60, s, 3))]
  const l30 = [...fxs.map(f => lv(30, 1, f)), ...(mobile ? [0.9, 0.8, 0.7, 0.6] : [0.92, 0.85, 0.7]).map(s => lv(30, s, 3))]
  if (mode === '30') return l30
  if (mode === '60') return [...l60, lv(60, 0.7, 3), lv(60, 0.6, 3), ...l30]
  if (presetFps <= 30) return l30
  return [...l60, ...l30]
}
export interface AdaptCfg { mobile: boolean; gtao: boolean; bloom: boolean; mode: FpsMode; presetFps: number; /** empreinte appareil + préréglage : le dernier palier stable est retrouvé à la session suivante */ sig: string }
const LVL_KEY = 'w11.lvl'

/** Résolution / effets adaptatifs, pensés pour une cadence RÉGULIÈRE plutôt que pour une moyenne :
 *  - une fenêtre d'1 s est « lente » si la MÉDIANE (ou la moyenne sans les 10 % d'images les plus longues) dépasse 112-115 % du budget
 *    d'image : il en faut 2 de suite pour descendre ; ou si plus de 8 % des images sont en retard (≈ moins de 29 i/s) : il en faut 3 de suite
 *    (une rafale isolée, p. ex. une tuile de piste qui arrive, ne baisse pas la résolution) ;
 *    sauf si la moyenne dépasse 160 % du budget : on descend tout de suite, de deux paliers ;
 *  - saute directement à 30 i/s si on est loin de tenir 60 ;
 *  - remonte d'UN palier après un moment calme (15 s au départ) : en cadence verrouillée à 30 i/s on ne peut pas mesurer la marge,
 *    on essaie donc, et si l'essai échoue (retard dans les 6 s) l'attente suivante double (30, 60, 120, 240 s) : pas de va-et-vient ;
 *  - le dernier palier stable (30 s sans retard) est mémorisé : la session suivante démarre directement dessus. */
export class AdaptiveResolution {
  enabled = true
  idx = 0
  /** appelé à chaque changement de palier (journal / boîte noire) */
  onChange: ((l: Level, why: string) => void) | null = null
  private levels: Level[] = buildLevels(false, { gtao: true, bloom: false }, 'auto', 60)
  private cfg: AdaptCfg = { mobile: false, gtao: true, bloom: false, mode: 'auto', presetFps: 60, sig: '' }
  private acc = 0; private n = 0; private late = 0; private span = 0; private streak = 0
  private win = new Float32Array(256)
  private hold = 0; private calm = 0; private ok = 0; private probation = 0; private upDelay = 15000; private savedKey = ''
  private ft = new Float32Array(120); private fti = 0
  get level() { return this.levels[this.idx] }
  /** compatibilité : numéro du palier (0 = meilleur) */
  get step() { return this.idx }
  get scale() { return this.level.scale }
  get fx() { return this.level.fx }
  /** vrai quand la cadence visée est 30 i/s (une image sur deux sur un écran 60 Hz) */
  get lock30() { return this.level.fps === 30 }
  get targetMs() { return 1000 / this.level.fps }
  get mode() { return this.cfg.mode }
  /** à appeler une fois le moteur de rendu créé (et quand le réglage de cadence change) */
  configure(o: Partial<AdaptCfg>) {
    Object.assign(this.cfg, o)
    this.levels = buildLevels(this.cfg.mobile, this.cfg, this.cfg.mode, this.cfg.presetFps)
    this.idx = this.pick(); this.savedKey = ''
    this.upDelay = 15000; this.probation = 0; this.hold = 0; this.calm = 0; this.resetAll()
  }
  private keyOf(l: Level) { return `${this.cfg.mode}/${l.fps}/${l.scale}/${l.fx}` }
  private pick(): number {
    let base = -1
    try {
      const s = JSON.parse(localStorage.getItem(LVL_KEY) || 'null') as { sig: string; k: string } | null
      if (s && s.sig === this.cfg.sig) base = this.levels.findIndex(l => this.keyOf(l) === s.k)
    } catch { /* pas de stockage */ }
    if (base < 0) {
      // mobile en Auto : on démarre à 30 i/s (régulier) et on monte ensuite si l'appareil suit
      const f = this.levels.findIndex(l => l.fps === 30)
      base = this.cfg.mobile && this.cfg.mode === 'auto' && this.cfg.presetFps > 30 && f >= 0 ? f : 0
    }
    // contexte WebGL perdu il y a moins de 10 min (voir diag.gpuLost) : on repart deux paliers plus bas, la montée automatique fera le reste
    try { if (Date.now() - Number(localStorage.getItem('w11.lost') || 0) < 600000) base = Math.min(this.levels.length - 1, base + 2) } catch { /* */ }
    return base
  }
  private persist() {
    const k = this.keyOf(this.level); if (k === this.savedKey) return
    this.savedKey = k
    try { localStorage.setItem(LVL_KEY, JSON.stringify({ sig: this.cfg.sig, k })) } catch { /* privé */ }
  }
  private clearWin() { this.acc = 0; this.n = 0; this.late = 0; this.span = 0 }
  private resetAll() { this.clearWin(); this.streak = 0 }
  /** pause, menu, changement d'écran : les mesures qui suivent ne comptent pas */
  interrupt(ms = 1500) { this.hold = Math.max(this.hold, ms); this.resetAll() }
  /** enregistre la durée d'une image (anneau de 120) pour l'overlay de performances */
  track(ms: number) { this.ft[this.fti++ % 120] = Math.min(ms, 1000) }
  /** p95 / pire image / images > 25 ms sur les ~2 dernières secondes : la moyenne cache les saccades */
  stats() {
    const n = Math.min(this.fti, 120); if (n < 10) return ''
    const a = Array.from(this.ft.subarray(0, n)).sort((x, y) => x - y)
    let spikes = 0; for (const v of a) if (v > 25) spikes++
    return `p95 ${a[Math.floor(n * 0.95)].toFixed(0)} ms · pire ${a[n - 1].toFixed(0)} · >25 ms ×${spikes}`
  }
  /** retour au meilleur palier (résolution adaptative coupée) */
  reset() { this.idx = 0; this.calm = 0; this.ok = 0; this.probation = 0; this.hold = 0; this.resetAll() }
  private go(to: number, why: string) {
    const a = this.level; this.idx = to; const b = this.level
    this.hold = 1200; this.calm = 0; this.ok = 0; this.resetAll()
    this.onChange?.(b, `${why} → ${a.fps}→${b.fps} i/s · éch ${a.scale}→${b.scale} · fx ${a.fx}→${b.fx}`)
    return true
  }
  /** durée de l'image (ms) ; renvoie true si le palier a changé (appliquer `scale`, `fx` et `lock30`) */
  sample(frameMs: number): boolean {
    if (!this.enabled) return false
    const ms = Math.min(frameMs, 100), target = this.targetMs
    if (this.hold > 0) { this.hold -= ms; this.clearWin(); return false }
    if (this.n < this.win.length) this.win[this.n] = ms
    this.acc += ms; this.span += ms; this.n++
    if (ms > target * 1.3) this.late++
    // fenêtre d'1 s (≥ 15 images) ; si l'appareil est très lent (quelques images par seconde) on décide dès 2,5 s plutôt que d'attendre 15 images
    if ((this.span < 1000 || this.n < 15) && !(this.span >= 2500 && this.n >= 3)) return false
    const n = Math.min(this.n, this.win.length), avg = this.acc / this.n, lateFrac = this.late / this.n, span = this.span
    const s = Array.from(this.win.subarray(0, n)).sort((x, y) => x - y), med = s[n >> 1]
    let trim = 0; const k = Math.max(1, Math.ceil(n * 0.9)); for (let i = 0; i < k; i++) trim += s[i]; trim /= k
    this.clearWin()
    // lenteur franche (médiane / moyenne rognée) : 2 fenêtres de suite ; simple « à-coups » (plus de 8 % des images en retard) : 3 de suite
    const sustained = med > target * 1.12 || trim > target * 1.15, judder = lateFrac > 0.08, severe = avg > target * 1.6
    if (sustained || judder) {
      this.calm = Math.max(0, this.calm - 2 * span); this.streak++
      if (!severe && this.streak < (sustained ? 2 : 3)) return false
      let to = this.idx + (severe ? 2 : 1)
      // loin de tenir 60 i/s (moins de ~40) : directement au premier palier à 30 i/s
      if (this.level.fps === 60 && avg > target * 1.45) { const f = this.levels.findIndex(l => l.fps === 30); if (f > this.idx) to = f }
      to = Math.min(this.levels.length - 1, to)
      if (to === this.idx) return false
      if (this.probation > 0) this.upDelay = Math.min(240000, this.upDelay * 2) // essai de montée raté : on attend plus longtemps
      this.probation = 0
      return this.go(to, `trop lent (médiane ${med.toFixed(1)} ms, moyenne ${avg.toFixed(1)} ms, ${(lateFrac * 100).toFixed(0)} % d'images en retard)`)
    }
    this.streak = 0
    if (this.probation > 0) { this.probation -= span; if (this.probation <= 0) this.upDelay = Math.max(15000, this.upDelay / 2) }
    this.ok += span
    // jauge de calme : une rafale isolée la vide un peu mais ne la remet pas à zéro
    if (lateFrac <= 0.03 && trim <= target * 1.08 && med <= target * 1.05) this.calm += span; else this.calm = Math.max(0, this.calm - span)
    if (this.ok >= 30000) this.persist()
    if (this.idx > 0 && this.calm >= this.upDelay) { this.probation = 6000; return this.go(this.idx - 1, 'stable : essai d\'un palier plus haut') }
    return false
  }
}
