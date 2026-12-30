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
  /** multiplicateur des distances de LOD des voitures IA */
  lodScale: number
}
/** Préréglages « cadence d'abord » (refonte iPhone 13) : le nom interne reste low / medium / high / ultra (réglages
 *  enregistrés compatibles), le libellé dit ce que l'on obtient. Budgets mesurés en pixels rendus : iPhone 13 en paysage
 *  = 844 × 390 points × DPR 3 = 2,96 MP natifs ; Performance rend ≈ 1,0 MP (DPR ≈ 1,74), Qualité HD ≈ 3,0 MP (natif).
 *  lodScale : distances de bascule des niveaux de détail des voitures IA (× 55 m / 170 m). */
export const QUALITY: Record<QualityName, QualityPreset> = {
  low:    { name: 'low', label: 'Performance', dprMax: 2.0, car: 'high', shadowMap: 1024, shadowRange: 24, softShadows: false, bloom: false, gtao: false, gtaoScale: 0.5, msaa: true, anisotropy: 4, envIntensity: 0.95, particles: 160, drawDistance: 2200, probe: 64, probeEvery: 3, pxBudget: 1.0e6, fps: 60, lodScale: 0.8 },
  // ultra-réalisme : « Moyenne » = la cible iPhone 720p à 30 i/s régulières, avec les effets qui comptent (ombres douces 2048, reflets 128, décor complet)
  medium: { name: 'medium', label: 'Équilibré · 720p', dprMax: 3.0, car: 'high', shadowMap: 2048, shadowRange: 32, softShadows: true, bloom: false, gtao: false, gtaoScale: 0.5, msaa: true, anisotropy: 8, envIntensity: 1.0, particles: 500, drawDistance: 3800, probe: 128, probeEvery: 2, pxBudget: 1280 * 720, fps: 30, lodScale: 1.1 },
  high:   { name: 'high', label: 'Qualité', dprMax: 3.0, car: 'high', shadowMap: 2048, shadowRange: 34, softShadows: true, bloom: false, gtao: true, gtaoScale: 0.5, msaa: true, anisotropy: 16, envIntensity: 1.0, particles: 600, drawDistance: 3800, probe: 128, probeEvery: 1, pxBudget: 2.08e6, fps: 40, lodScale: 1.0 },
  ultra:  { name: 'ultra', label: 'Ultra', dprMax: 3.0, car: 'high', shadowMap: 4096, shadowRange: 40, softShadows: true, bloom: false, gtao: true, gtaoScale: 1.0, msaa: true, anisotropy: 16, envIntensity: 1.05, particles: 1000, drawDistance: 5000, probe: 256, probeEvery: 1, pxBudget: 3.0e6, fps: 30, lodScale: 1.3 },
}
/** résolution de rendu imposée (réglage « Résolution ») : budget de pixels remplaçant celui du préréglage, plafonné à la définition native */
export type ResName = 'auto' | '720' | '1080' | '1440'
export const RES_PX: Record<Exclude<ResName, 'auto'>, number> = { '720': 1280 * 720, '1080': 1920 * 1080, '1440': 2560 * 1440 }
export interface DeviceInfo { kind: 'iphone' | 'ipad' | 'android' | 'desktop'; model: string; dpr: number; cssW: number; cssH: number; mem: number; cores: number; gpu: string }
/** Détection de l'appareil. iOS masque le modèle (« Apple GPU ») : on recoupe taille d'écran en points + densité.
 *  390 × 844 @3 = iPhone 12 / 13 / 13 Pro / 14 (A14–A15, 4–6 Go) — la cible ; 375 × 812 @3 = X / XS / 11 Pro / 12-13 mini ;
 *  428 × 926 @3 = Pro Max / Plus ; 414 × 896 @2 = XR / 11. Bureau : chaîne GPU WebGL si disponible. */
export function detectDevice(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & { deviceMemory?: number; hardwareConcurrency?: number } = navigator,
  scr: { width: number; height: number } = typeof screen !== 'undefined' ? screen : { width: 1920, height: 1080 }, dpr = typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, gpu = ''): DeviceInfo {
  const ua = nav.userAgent, w = Math.min(scr.width, scr.height), h = Math.max(scr.width, scr.height)
  const base = { dpr, cssW: w, cssH: h, mem: nav.deviceMemory ?? 0, cores: nav.hardwareConcurrency ?? 0, gpu }
  if (/iPhone|iPod/.test(ua)) {
    const model = w === 390 && h === 844 && dpr === 3 ? 'iPhone 12/13/14' : w === 375 && h === 812 ? 'iPhone X–13 mini' : w === 428 || w === 430 ? 'iPhone Pro Max/Plus' : w === 393 ? 'iPhone 14 Pro/15/16' : w === 414 && dpr === 2 ? 'iPhone XR/11' : w <= 375 ? 'iPhone ancien' : 'iPhone'
    return { kind: 'iphone', model, ...base }
  }
  if (/iPad/.test(ua) || (ua.includes('Mac') && nav.maxTouchPoints > 1)) return { kind: 'ipad', model: 'iPad', ...base }
  if (/Android/.test(ua)) return { kind: 'android', model: 'Android', ...base }
  return { kind: 'desktop', model: 'Ordinateur', ...base }
}
/** Préréglage initial selon l'appareil : iPhone → Performance 60 (+ adaptation), iPhone ancien → Performance aussi,
 *  iPad → Équilibré 50, Android → Performance, ordinateur → Qualité 40 (GPU intégré « Intel » → Équilibré). */
export function defaultQuality(d: DeviceInfo = detectDevice()): QualityName {
  if (d.kind === 'iphone' || d.kind === 'android') return 'low'
  if (d.kind === 'ipad') return 'medium'
  return /intel|swiftshader|llvmpipe|mali|adreno/i.test(d.gpu) ? 'medium' : 'high'
}
/** échelle de résolution × niveau d'effets (0 tout, 1 sans GTAO, 2 sans bloom, 3 ombre ÷ 2) — du meilleur au plus léger */
// Netteté d'abord : on retire les effets coûteux AVANT de toucher à la résolution, qui ne descend jamais sous 0,85.
// Si 60 i/s restent hors d'atteinte, la cadence passe à 30 i/s régulières en pleine résolution (lock30) plutôt que de flouter.
export const ADAPT_LADDER: [number, number][] = [[1, 0], [1, 1], [1, 2], [1, 3], [0.92, 3], [0.85, 3], [0.85, 4], [0.75, 4], [0.7, 5], [0.62, 5]]
// v37 — plancher 30 i/s : au-delà de 0,85 (déjà à 30 i/s verrouillées), fx 4 = plateau délesté (budgets HD/LOD1 réduits),
// fx 5 = plateau minimal (aucune HD, LOD2 coupé à 260 m) + ombre mise à jour une image sur deux ; la résolution descend jusqu'à 0,62.
/** sans GTAO ni bloom (iPhone en Haute) : les paliers 1 et 2 coupent des effets absents et ne changent rien → on les saute, la réaction à une surcharge est 2 à 3× plus rapide */
export const ADAPT_LADDER_NOPOST: [number, number][] = [[1, 0], [1, 3], [0.92, 3], [0.85, 3], [0.85, 4], [0.75, 4], [0.7, 5], [0.62, 5]]
export class AdaptiveResolution {
  private visual = false
  private recovery = 0
  configureEffects(ao: boolean, bloom: boolean) {
    this.visual = true
    this.ladder = ADAPT_LADDER.filter(([,fx]) => (fx !== 1 || ao) && (fx !== 2 || bloom))
    this.reset()
  }
  /** Rejoin at a real ladder step. A slow first sample must not increase
   * buffer size immediately after a memory-related context loss. */
  afterContextLoss(){
    this.reset()
    this.lock30=true
    this.step=Math.max(0,this.ladder.findIndex(([scale])=>scale<=.8))
    this.targetMs=Math.max(this.baseMs,1000/30)
  }
  resetWindow() {
    this.fti = 0
    this.acc = this.n = this.stable = this.recovery = 0
  }
  step = 0; private acc = 0; private n = 0; private hold = 0
  private ladder = ADAPT_LADDER
  private ft = new Float32Array(120); private fti = 0
  /** 60 i/s intenables même sans effets → 30 i/s régulières, résolution pleine */
  lock30 = false
  lock40 = false
  private stable = 0
  private probes = 0
  private uniform40 = false
  cadence(request: number, refreshHz = 60) {
    this.uniform40 = refreshHz >= 80 && refreshHz % 40 === 0
    if (this.lock40 && !this.uniform40) { this.lock40 = false; this.lock30 = true }
    this.baseMs = 1000 / request
    const hz = Math.min(request, this.lock30 ? 30 : this.lock40 ? 40 : request)
    this.targetMs = 1000 / hz
    return hz
  }
  enabled = true
  get scale() { return this.ladder[this.step][0] }
  get fx() { return this.ladder[this.step][1] }
  /** dernier palier à pleine résolution : au-delà on baisse la résolution, c'est donc ici qu'on bascule à 30 i/s */
  private get lastFx() { let k = 0; for (let i = 0; i < this.ladder.length; i++) if (this.ladder[i][0] === 1) k = i; return k }
  /** à appeler une fois le moteur de rendu créé : échelle sans paliers inutiles (n'agit que tant que rien n'a été dégradé) */
  setNoPost(on: boolean) { const want = on ? ADAPT_LADDER_NOPOST : ADAPT_LADDER; if (want !== this.ladder && this.step === 0 && !this.lock30) this.ladder = want }
  /** enregistre la durée d'une image (anneau de 120) pour l'overlay de performances */
  track(ms: number) { this.ft[this.fti++ % 120] = ms }
  stats() {
    const n = Math.min(this.fti, this.ft.length)
    if (!n) return null
    const sorted = Array.from(this.ft.subarray(0, n)).sort((a, b) => a - b)
    const tail = sorted.slice(n - Math.ceil(n / 100))
    const mean = (v: number[]) => v.reduce((sum, t) => sum + t, 0) / v.length
    return { frames: n, meanMs: mean(sorted), p95Ms: sorted[Math.ceil(n * 0.95) - 1],
      minFps: 1000 / sorted[n - 1], low1Fps: 1000 / mean(tail) }
  }
  reset() { this.resetWindow(); this.step = 0; this.acc = 0; this.n = 0; this.hold = 0; this.lock30 = this.lock40 = false; this.stable = this.probes = 0; this.targetMs = this.baseMs }
  baseMs = 1000 / 60
  /** Retourne true si le palier a changé (descend au-delà de 19,5 ms/image, remonte sous 14,5 ms). */
  /** cadence visée (60 ou 30 i/s) : seuils de descente / remontée relatifs au budget d'image */
  targetMs = 1000 / 60
  sample(frameMs: number): boolean {
    if (!this.enabled) return false
    if (this.visual && this.hold > 0) {
      this.hold -= Math.min(frameMs,100)
      return false
    }
    this.acc += Math.min(frameMs, 100); this.n++
    if (this.hold > 0) { this.hold--; if (this.n >= 30) { this.acc = 0; this.n = 0 } return false }
    if (this.visual ? this.acc < 1990 : this.n < 60) return false
    const elapsed = this.acc
    const avg = this.acc / this.n; this.acc = 0; this.n = 0
    const old = this.step
    if (this.visual) {
      this.recovery = avg <= this.targetMs * 1.035 ? this.recovery + elapsed : 0
    }
    if (avg > this.targetMs * 1.17) {
      this.stable = 0
      // Spend one small resolution step before dropping the cadence. On a
      // 60 Hz display 40 is necessarily uneven, so only try it with headroom.
      if (this.step >= this.lastFx + 1 && !this.lock30 && this.targetMs < 32) {
        this.lock40 = this.uniform40 && this.targetMs < 24 && avg < 27
        this.lock30 = !this.lock40
        this.targetMs = this.lock40 ? 25 : 1000 / 30
        this.step = this.lastFx
        this.hold = this.visual ? 1200 : 60
        return true
      }
      this.step = Math.min(this.ladder.length - 1, this.step + 1)
    } else if (avg <= this.targetMs * 1.035) {
      // A capped loop cannot average 87% of its target. Probe after sustained
      // stable windows, with exponential backoff if the higher tier fails.
      this.stable++
      if ((this.visual ? this.recovery >= 7960 : this.stable >= 4) && this.step > 0) { this.step--; this.stable = this.recovery = 0 }
      else if ((this.lock30 || this.lock40) && (this.visual ? this.recovery >= 9950 * (1 << this.probes) : this.stable >= 8 * (1 << this.probes))) {
        this.stable = 0
        this.recovery = 0
        this.probes = Math.min(3,this.probes + 1)
        this.lock40 = this.uniform40 && this.lock30 && this.baseMs < 24
        this.lock30 = false
        this.targetMs = this.lock40 ? 25 : this.baseMs
        this.hold = this.visual ? 1200 : 30
        return true
      }
    } else this.stable = 0
    if (old !== this.step) { this.hold = this.visual ? 1000 : 90; return true }
    return false
  }
}

/** Persisted presets retain their historical defaults. This is the runtime
 * policy used by the game and by the settings panel. */
export const profileLabels: Record<QualityName,string> = {
  low:'iPhone Fluide', medium:'iPhone Qualité', high:'Mac M2 Course', ultra:'Mac M2 Ultra',
}
interface ProfileOptions {
  safe?: boolean
  mobile?: boolean
  res?: ResName
  memTier?: number
  light?: boolean
  direct?: boolean
}
export function resolveProfile(request: QualityName, opt: ProfileOptions) {
  const name = opt.safe ? 'low' : request
  const q = { ...QUALITY[name], label:profileLabels[name] }
  if (opt.safe) return { ...q, fps:30, dprMax:1, probe:0 }
  if (name === 'high') { q.fps = 60; q.pxBudget = RES_PX['1080'] }
  if (name === 'medium') q.pxBudget = 1_300_000
  if (opt.res && opt.res !== 'auto' && RES_PX[opt.res]) q.pxBudget = RES_PX[opt.res]
  if (opt.mobile && opt.light) q.pxBudget = Math.min(q.pxBudget, 1_500_000)
  if (opt.direct || (opt.mobile && name !== 'ultra')) q.gtao = q.bloom = false
  if ((opt.memTier ?? 0) >= 2 || (opt.mobile && opt.light)) q.shadowMap = Math.min(1024,q.shadowMap)
  return q
}

export function renderRatio(q: QualityPreset, width: number, height: number, dpr: number, limit: number) {
  const w = Math.max(1,width), h = Math.max(1,height)
  return Math.min(dpr || 1, q.dprMax, Math.sqrt(q.pxBudget/(w*h)), limit/Math.max(w,h))
}

/** Keep the legacy field safety decision independent of the visual ladder. */
export function hybridBudget(mobile: boolean, safety: AdaptiveResolution) {
  const saturated = safety.lock30 || safety.fx >= 3
  return mobile ? (saturated ? 6 : 10) : (saturated ? 10 : 19)
}
