/** Cadenceur d'images : rend à 60 / 50 / 40 / 30 i/s sur n'importe quel écran (60 Hz iPhone 13, 120 Hz ProMotion,
 *  144 Hz bureau) en sautant des rafraîchissements requestAnimationFrame.
 *  Accumulateur à phase conservée : une image est rendue dès que le temps accumulé atteint l'intervalle visé, moins une
 *  demi-période d'écran de tolérance (sinon la gigue de rAF ferait sauter une image sur deux de trop). Le reste est gardé
 *  (pas remis à zéro) : la cadence moyenne est exacte — 40 i/s sur 60 Hz = 2 images rendues sur 3, 50 i/s = 5 sur 6.
 *  Limite physique, dite honnêtement : sur un écran 60 Hz, 50 et 40 i/s ne peuvent pas être parfaitement réguliers
 *  (intervalles 16,7 / 33,3 ms mélangés) ; 60 et 30 i/s le sont. Sur 120 Hz, 40 i/s est régulier (une image sur 3).
 *  Aucune allocation par image. */
export type FrameRate = 'auto' | 30 | 60 | 120

export class FramePacer {
  /** cadence visée (i/s) ; ≥ fréquence de l'écran = toutes les images */
  target = 60
  /** période d'écran estimée (ms), médiane glissante des intervalles rAF */
  refreshMs = 1000 / 60
  private fastSamples = 0
  private slowSamples = 0
  private highRefresh = false
  raceTarget(request: FrameRate, preset: number, safe: boolean) {
    if (safe) return Math.min(30, preset)
    if (request === 120) return this.highRefresh ? 120 : 60
    return request === 30 || request === 60 ? request : preset
  }
  private acc = 0
  private last = -1
  private hist = new Float32Array(31); private hi = 0; private hn = 0
  private sorted = new Float32Array(31)
  /** temps écoulé depuis la dernière image RENDUE (ms), valable quand tick() vient de renvoyer true */
  dtMs = 1000 / 60
  private sinceRender = 0
  /** à appeler à chaque rappel requestAnimationFrame ; true = rendre cette image */
  tick(now: number): boolean {
    if (this.last < 0) { this.last = now; this.dtMs = 1000 / 60; return true }
    const d = Math.max(0, now - this.last); this.last = now
    this.observe(d)
    this.sinceRender += d
    const interval = 1000 / this.target
    if (interval <= this.refreshMs * 1.05) { this.acc = 0; this.dtMs = this.sinceRender; this.sinceRender = 0; return true }
    this.acc += Math.min(d, 250)
    if (this.acc + this.refreshMs * 0.5 < interval) return false
    this.acc -= interval
    // retard énorme (onglet en arrière-plan, longue image) : on ne cherche pas à rattraper
    if (this.acc > interval) this.acc = 0
    if (this.acc < -interval) this.acc = -interval
    this.dtMs = this.sinceRender; this.sinceRender = 0
    return true
  }
  /** médiane des 31 derniers intervalles : robuste aux images longues et aux images sautées par le navigateur */
  private observe(d: number) {
    if (d > 0) {
      this.fastSamples = d <= 9 ? Math.min(48, this.fastSamples + 1) : 0
      this.slowSamples = d > 11 ? Math.min(16, this.slowSamples + 1) : 0
      if (this.fastSamples === 48) this.highRefresh = true
      if (this.slowSamples === 16) this.highRefresh = false
    }
    if (d < 3 || d > 60) return
    this.hist[this.hi] = d; this.hi = (this.hi + 1) % 31; if (this.hn < 31) this.hn++
    if (this.hn < 9 || (this.hi & 7) !== 0) return
    const n = this.hn, s = this.sorted
    for (let i = 0; i < n; i++) s[i] = this.hist[i]
    // tri par insertion sur ≤ 31 valeurs, sans allocation
    for (let i = 1; i < n; i++) { const v = s[i]; let j = i - 1; while (j >= 0 && s[j] > v) { s[j + 1] = s[j]; j-- } s[j + 1] = v }
    this.refreshMs = s[n >> 1]
  }
  /** fréquence d'écran estimée (Hz), arrondie aux valeurs usuelles */
  get refreshHz() { const h = 1000 / this.refreshMs; for (const k of [30, 48, 50, 60, 75, 90, 100, 120, 144, 165, 240]) if (Math.abs(h - k) < k * 0.06) return k; return Math.round(h) }
  reset() { this.acc = 0; this.last = -1; this.sinceRender = 0; this.fastSamples = this.slowSamples = 0; this.highRefresh = false; this.hn = this.hi = 0; this.refreshMs = 1000 / 60 }
}
