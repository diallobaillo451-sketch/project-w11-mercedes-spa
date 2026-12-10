/** Moteur audio dynamique (Web Audio) — v2 « 3D ».
 *  - Moteur : boucles par régime (charge / décharge) issues des enregistrements fournis (droits inconnus), fondu à
 *    puissance constante + varispeed. CORRIGÉ : sous 6 200 tr/min les boucles étaient coupées et seule une onde
 *    synthétique restait (son « cassé » à très bas régime) → la boucle la plus basse descend maintenant jusqu'au
 *    ralenti (varispeed ≥ 0,5), complétée par une couche d'harmoniques d'allumage V6 qui reste discrète.
 *  - Spatialisation : PannerNode HRTF (moteur à l'arrière de la voiture, pneus/sol au centre), auditeur = caméra,
 *    atténuation par distance, absorption de l'air (passe-bas selon la distance), Doppler, réverbération légère
 *    (tribunes, murs) selon la caméra.
 *  - Profils caméra : cockpit (casque : graves, admission, transmission, vent fort, aigus filtrés), T-cam (admission
 *    au-dessus de la boîte à air), onboard/poursuite (échappement), TV (distance, réverbération, Doppler).
 *  - Sol : asphalte (roulement), vibreurs (battement selon l'espacement des bandes), herbe (frottement sourd),
 *    gravier (crépitement granulaire + cailloux sur la coque), frottement du plancher, chocs (sourd + métal + débris),
 *    passage de rapport, vent. Déverrouillage iOS au premier geste, reprise auto après interruption (appel, Siri). */
interface Sample { id: string; load: 'on' | 'off'; rpm_measured: number; file: string }
interface Loop { rpm: number; src: AudioBufferSourceNode; g: GainNode }
/** voiture IA entendue : id stable, unité de puissance, régime, charge, position monde, vitesse (facultative) */
export interface AiCarAudio { id: number; pu: string; rpm: number; throttle: number; x: number; y: number; z: number; vx?: number; vz?: number }
interface AiBank { on: { rpm: number; buf: AudioBuffer }[]; off: { rpm: number; buf: AudioBuffer } | null }
interface AiVoice { id: number; pu: string; srcs: AudioBufferSourceNode[]; gs: GainNode[]; rpms: number[]; offRpm: number
  lp: BiquadFilterNode; out: GainNode; pan: PannerNode | StereoPannerNode; dop: number; px: number; py: number; pz: number; has: boolean; seen: number
  lastRpm: number; lastD: number; whT: number; shT: number }
/** nombre de moteurs IA audibles simultanément (4 voix × 4 boucles = 16 sources : raisonnable sur iPhone 13) */
export const AI_VOICES = 4
export type AudioCam = 'cockpit' | 'tcam' | 'close' | 'chase' | 'tv' | 'free'
export interface AudioFrame {
  rpm: number; throttle: number; speed: number; slip: number; kerb: number; gravel: number; scrape: number; impact: number
  /** type de barrière touchée (1 pneus, 2 rail, 3 béton, 4 objet) */
  hitKind?: number
  /** ers : puissance MGU-K normalisée −1…1 (fraction des 120 kW ; − = récupération). */
  shift: number; gear: number; limiter: boolean; ers: number; inside: boolean; pan: number; dist: number; radialV: number
  /** v2 (facultatifs) : herbe séparée du gravier, caméra, positions monde (spatialisation HRTF) */
  grass?: number; cam?: AudioCam
  /** pluie (mm/h), film d'eau sous les roues (mm), blocage de roue 0..1 */
  rain?: number; wet?: number; lock?: number
  src?: [number, number, number]; fwd?: [number, number, number]
  lis?: [number, number, number]; lisF?: [number, number, number]; lisU?: [number, number, number]
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const live = (c: BaseAudioContext): c is AudioContext => typeof OfflineAudioContext === 'undefined' || !(c instanceof OfflineAudioContext)
/** profil de mixage par caméra : passe-bas moteur, graves, admission, vent, réverbération, transmission */
const PROFILE: Record<AudioCam, { lp: number; low: number; intake: number; wind: number; wet: number; trans: number; gain: number }> = {
  cockpit: { lp: 4200, low: 6, intake: 0.55, wind: 1.0, wet: 0.04, trans: 0.9, gain: 0.95 },
  tcam:    { lp: 9000, low: 3, intake: 1.0, wind: 0.6, wet: 0.05, trans: 0.5, gain: 1.0 },
  close:   { lp: 12000, low: 2, intake: 0.25, wind: 0.35, wet: 0.1, trans: 0.2, gain: 1.0 },
  chase:   { lp: 12000, low: 1, intake: 0.15, wind: 0.25, wet: 0.14, trans: 0.12, gain: 1.0 },
  free:    { lp: 12000, low: 1, intake: 0.2, wind: 0.2, wet: 0.18, trans: 0.15, gain: 1.0 },
  tv:      { lp: 14000, low: 0, intake: 0.1, wind: 0.1, wet: 0.32, trans: 0.05, gain: 1.15 },
}
export class AudioEngine {
  radioIn: GainNode | null = null
  ctx: BaseAudioContext | null = null; ready = false; volume = 0.8; muted = false
  /** ralenti : facteur de hauteur appliqué à tous les moteurs (joueur, IA, safety car) */
  rateK = 1; private slowLP: BiquadFilterNode | null = null; private rpPaused = false
  /** synchronise le son avec la vitesse du ralenti : k = vitesse (0 = pause → contexte suspendu).
   *  Ralenti « TV » : hauteur ∝ √k (×0,25 → ×0,5, ×0,5 → ×0,71), aigus filtrés pour l'effet ralenti ; accéléré : k^0,3. */
  setReplayRate(k: number, paused: boolean) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    if (paused !== this.rpPaused) { this.rpPaused = paused; if (live(this.ctx)) { if (paused) void this.ctx.suspend(); else void this.ctx.resume() } }
    this.rateK = k <= 0 ? 1 : k < 1 ? Math.sqrt(k) : Math.min(1.3, k ** 0.3)
    this.slowLP?.frequency.setTargetAtTime(k > 0 && k < 0.99 ? 900 + 9000 * k * k : 20000, t, 0.08)
  }
  private master!: GainNode; private engBus!: GainNode; private engLP!: BiquadFilterNode; private engLow!: BiquadFilterNode
  private engP!: PannerNode | StereoPannerNode; private wheelP!: PannerNode | StereoPannerNode; private air!: BiquadFilterNode
  private wet!: GainNode; private spatial = false
  private on: Loop[] = []; private off: Loop[] = []
  private idle!: OscillatorNode; private idle2!: OscillatorNode; private idleG!: GainNode; private idleLP!: BiquadFilterNode
  private intakeG!: GainNode; private intakeF!: BiquadFilterNode; private transO!: OscillatorNode; private transG!: GainNode
  private mguhF!: BiquadFilterNode
  private turbo!: OscillatorNode; private turboG!: GainNode; private mguk!: OscillatorNode; private mgukG!: GainNode
  private windG!: GainNode; private windF!: BiquadFilterNode
  private tyreG!: GainNode; private tyreF!: BiquadFilterNode; private squealG!: GainNode
  private kerbO!: OscillatorNode; private kerbG!: GainNode; private gravelG!: GainNode; private gravelF!: BiquadFilterNode
  private grassG!: GainNode; private scrapeG!: GainNode
  private ambG!: GainNode; private noise!: AudioBuffer
  private rainG!: GainNode; private rainLowG!: GainNode; private hissG!: GainNode; private mguh!: OscillatorNode; private mguhG!: GainNode; private lockG!: GainNode
  private spool = 0; private crackT = 0
  private cut = 0; private dop = 1; private lastThr = 0; private pebT = 0; private popT = 0
  pu: 'mercedes' | 'ferrari' | 'honda' | 'renault' = 'mercedes'
  private bankBase = './audio/engine/'
  async init(base?: string, offline?: BaseAudioContext) {
    if (base) this.bankBase = base
    if (this.ctx) { if (live(this.ctx)) await this.ctx.resume(); return }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = this.ctx = offline ?? new AC({ latencyHint: 'interactive' })
    const sil = ctx.createBufferSource(); sil.buffer = ctx.createBuffer(1, 1, 22050); sil.connect(ctx.destination); sil.start()
    if (live(ctx)) {
      await ctx.resume()
      // iOS : contexte « interrupted » (appel, Siri, autre app) → reprise au prochain toucher / retour
      const kick = () => { if (ctx.state !== 'running' && !this.muted && !this.rpPaused) void ctx.resume() }
      ctx.addEventListener('statechange', () => { if (ctx.state !== 'running') setTimeout(kick, 300) })
      addEventListener('touchend', kick, { passive: true }); addEventListener('pointerup', kick, { passive: true })
    }
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3.5; comp.attack.value = 0.005; comp.release.value = 0.2
    this.master = ctx.createGain(); this.master.gain.value = this.volume
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08
    const makeup = ctx.createGain(); makeup.gain.value = 1.6
    this.slowLP = ctx.createBiquadFilter(); this.slowLP.type = 'lowpass'; this.slowLP.frequency.value = 20000; this.slowLP.Q.value = 0.5
    this.master.connect(this.slowLP); this.slowLP.connect(comp); comp.connect(makeup); makeup.connect(lim); lim.connect(ctx.destination)
    this.radioIn = ctx.createGain(); this.radioIn.connect(lim) // radio de l'ingénieur : hors bus moteur, même limiteur
    // bruit partagé (blanc + rose léger)
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = this.noise.getChannelData(0); let b = 0
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.6 + b * 2 }
    // réverbération courte synthétique (réponse impulsionnelle stéréo décroissante 1,1 s) : murs, tribunes
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.1), ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < x.length; i++) { const t = i / ctx.sampleRate; x[i] = (Math.random() * 2 - 1) * Math.exp(-t * 4.2) * (t < 0.012 ? 0 : 1) * 0.5 } }
    const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = ir
    this.wet = ctx.createGain(); this.wet.gain.value = 0.1; conv.connect(this.wet); this.wet.connect(this.master)
    // spatialisation : HRTF si disponible (Safari iOS ≥ 14), sinon panoramique stéréo
    const mkPanner = (): PannerNode | StereoPannerNode => {
      try {
        const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 7; p.rolloffFactor = 1; p.maxDistance = 3000
        this.spatial = true; return p
      } catch { return ctx.createStereoPanner() }
    }
    this.air = ctx.createBiquadFilter(); this.air.type = 'lowpass'; this.air.frequency.value = 16000; this.air.Q.value = 0.4
    const bus = ctx.createGain(); this.air.connect(bus); bus.connect(this.master); bus.connect(conv)
    this.engP = mkPanner(); this.engP.connect(this.air)
    this.wheelP = mkPanner(); this.wheelP.connect(this.air)
    this.engLP = ctx.createBiquadFilter(); this.engLP.type = 'lowpass'; this.engLP.frequency.value = 9000; this.engLP.Q.value = 0.5
    this.engLow = ctx.createBiquadFilter(); this.engLow.type = 'lowshelf'; this.engLow.frequency.value = 220; this.engLow.gain.value = 0
    this.engLow.connect(this.engLP); this.engLP.connect(this.engP)
    this.engBus = ctx.createGain(); this.engBus.gain.value = 0.9; this.engBus.connect(this.engLow)
    await this.loadBank(this.bankBase)
    // corps du moteur à bas régime : harmoniques d'allumage V6 (sous la boucle, jamais seules)
    this.idleLP = ctx.createBiquadFilter(); this.idleLP.type = 'lowpass'; this.idleLP.frequency.value = 700; this.idleLP.Q.value = 0.8
    this.idleG = ctx.createGain(); this.idleG.gain.value = 0; this.idleLP.connect(this.idleG); this.idleG.connect(this.engBus)
    this.idle = ctx.createOscillator(); this.idle.type = 'sawtooth'; this.idle.connect(this.idleLP); this.idle.start()
    this.idle2 = ctx.createOscillator(); this.idle2.type = 'triangle'; const g2 = ctx.createGain(); g2.gain.value = 0.5; this.idle2.connect(g2); g2.connect(this.idleLP); this.idle2.start()
    const noiseNode = (type: BiquadFilterType, f: number, q: number, dest: AudioNode) => {
      const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true
      const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q
      const g = ctx.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(dest); s.start(0, Math.random() * 2)
      return { g, fl }
    }
    // admission (au-dessus de la tête du pilote) : souffle filtré à la fréquence d'allumage
    ;({ g: this.intakeG, fl: this.intakeF } = noiseNode('bandpass', 900, 2.5, this.engLP))
    // transmission (pignons droits) : gémissement proportionnel à la vitesse
    this.transO = ctx.createOscillator(); this.transO.type = 'triangle'; this.transG = ctx.createGain(); this.transG.gain.value = 0
    this.transO.connect(this.transG); this.transG.connect(this.engLP); this.transO.start()
    this.turbo = ctx.createOscillator(); this.turbo.type = 'sine'; this.turboG = ctx.createGain(); this.turboG.gain.value = 0
    this.turbo.connect(this.turboG); this.turboG.connect(this.engLP); this.turbo.start()
    this.mguk = ctx.createOscillator(); this.mguk.type = 'triangle'; this.mgukG = ctx.createGain(); this.mgukG.gain.value = 0
    this.mguk.connect(this.mgukG); this.mgukG.connect(this.engLP); this.mguk.start()
    ;({ g: this.windG, fl: this.windF } = noiseNode('bandpass', 700, 0.6, this.master))
    ;({ g: this.tyreG, fl: this.tyreF } = noiseNode('bandpass', 1100, 3, this.wheelP))
    this.squealG = noiseNode('bandpass', 1350, 14, this.wheelP).g
    ;({ g: this.gravelG, fl: this.gravelF } = noiseNode('bandpass', 2600, 0.9, this.wheelP))
    this.grassG = noiseNode('lowpass', 380, 0.7, this.wheelP).g
    this.scrapeG = noiseNode('highpass', 3200, 0.7, this.wheelP).g
    this.ambG = noiseNode('lowpass', 650, 0.5, this.master).g; this.ambG.gain.value = 0.02
    // pluie : crépitement aigu (gouttes) + grondement sourd (sur le casque / la coque) ; chuintement des pneus dans l'eau
    this.rainG = noiseNode('bandpass', 5200, 0.5, this.master).g; this.rainLowG = noiseNode('lowpass', 260, 0.6, this.master).g
    this.hissG = noiseNode('highpass', 2400, 0.6, this.wheelP).g
    // blocage : crissement aigu et serré (gomme qui frotte en un point)
    this.lockG = noiseNode('bandpass', 2300, 18, this.wheelP).g
    // MGU-H : moteur-générateur sur l'arbre du turbo (sifflement électrique qui suit la vitesse du turbo)
    this.mguh = ctx.createOscillator(); this.mguh.type = 'sawtooth'; const mf = ctx.createBiquadFilter(); mf.type = 'bandpass'; mf.Q.value = 6
    this.mguhG = ctx.createGain(); this.mguhG.gain.value = 0; this.mguh.connect(mf); mf.connect(this.mguhG); this.mguhG.connect(this.engLP); this.mguh.start(); this.mguhF = mf
    const kl = ctx.createBiquadFilter(); kl.type = 'lowpass'; kl.frequency.value = 240
    this.kerbO = ctx.createOscillator(); this.kerbO.type = 'sawtooth'; this.kerbG = ctx.createGain(); this.kerbG.gain.value = 0
    this.kerbO.connect(kl); kl.connect(this.kerbG); this.kerbG.connect(this.wheelP); this.kerbO.start()
    this.ready = true
  }
  private ref: AudioBuffer | null = null
  private async loadBank(base: string) {
    const ctx = this.ctx!
    for (const l of [...this.on, ...this.off]) { try { l.src.stop() } catch { /* déjà arrêté */ } l.g.disconnect() }
    this.on = []; this.off = []
    const map = await (await fetch(base + 'engine-map.json')).json() as { samples: Sample[] }
    const bufs = await Promise.all(map.samples.map(async s => {
      const ab = await (await fetch(base + s.file)).arrayBuffer()
      return await new Promise<AudioBuffer>((res, rej) => ctx.decodeAudioData(ab.slice(0), res, rej))
    }))
    let best = 1e9
    map.samples.forEach((s, i) => {
      const src = ctx.createBufferSource(); src.buffer = bufs[i]; src.loop = true
      const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(this.engBus)
      src.start(ctx.currentTime + 0.02, Math.random() * Math.max(0.01, bufs[i].duration * 0.5))
      ;(s.load === 'on' ? this.on : this.off).push({ rpm: s.rpm_measured, src, g })
      if (s.load === 'on' && Math.abs(s.rpm_measured - 10500) < best) { best = Math.abs(s.rpm_measured - 10500); this.ref = bufs[i] }
    })
    this.on.sort((a, b) => a.rpm - b.rpm); this.off.sort((a, b) => a.rpm - b.rpm)
    this.bankBase = base
  }
  /** Bank de l'unité de puissance du joueur. Une autre PU ne retombe pas sur Mercedes. */
  async usePU(pu: AudioEngine['pu']) {
    if (pu === this.pu && this.on.length) return
    const base = pu === 'mercedes' ? './audio/engine/' : `./audio/engine/${pu}/`
    this.pu = pu
    if (pu !== 'mercedes') {
      const ok = await fetch(base + 'engine-map.json').then(r => r.ok).catch(() => false)
      if (!ok) { for (const l of [...this.on, ...this.off]) l.g.gain.value = 0; this.on = []; this.off = []; return }
    }
    this.bankBase = base
    if (!this.ctx || !this.ready) return
    await this.loadBank(base)
  }
  // ——— moteurs des voitures IA : banque complète de LEUR unité de puissance (Mercedes, Ferrari, Honda, Renault) ———
  // Chaque voix = 3 boucles « charge » (bas / milieu / haut régime, fondu à puissance constante + varispeed) + 1 boucle
  // « décharge » (lever de pied), passe-bas d'absorption de l'air selon la distance, PannerNode (spatialisation 3D),
  // Doppler calculé sur la vitesse radiale relative voiture ↔ caméra. Attribution stable des voix (pas de clics quand
  // l'ordre de proximité change) ; aucune allocation par image.
  private aiBanks = new Map<string, AiBank | null>()
  private aiVoices: AiVoice[] = []
  private aiBus: GainNode | null = null
  private aiBank(pu: string): AiBank | null {
    if (this.aiBanks.has(pu)) return this.aiBanks.get(pu) ?? null
    this.aiBanks.set(pu, null)
    const ctx = this.ctx!, base = pu === 'mercedes' ? './audio/engine/' : `./audio/engine/${pu}/`
    void fetch(base + 'engine-map.json').then(r => r.ok ? r.json() : null).then(async (map: { samples: Sample[] } | null) => {
      if (!map?.samples?.length) return
      const on = map.samples.filter(x => x.load === 'on').sort((x, y) => x.rpm_measured - y.rpm_measured)
      const off = map.samples.filter(x => x.load === 'off').sort((x, y) => x.rpm_measured - y.rpm_measured)
      if (!on.length) return
      // 3 ancres : ~9 000, ~10 500, ~12 000 tr/min (les plus proches disponibles) ; décharge ~9 500
      const pick = (set: Sample[], r: number) => set.reduce((m, x) => Math.abs(x.rpm_measured - r) < Math.abs(m.rpm_measured - r) ? x : m)
      const want = [pick(on, 9000), pick(on, 10500), pick(on, 12000)], wo = off.length ? pick(off, 9500) : null
      const dec = async (smp: Sample) => { const ab = await (await fetch(base + smp.file)).arrayBuffer(); return await ctx.decodeAudioData(ab.slice(0)) }
      const bufs = await Promise.all(want.map(dec)), ob = wo ? await dec(wo) : null
      this.aiBanks.set(pu, { on: want.map((x, i) => ({ rpm: x.rpm_measured, buf: bufs[i] })), off: ob && wo ? { rpm: wo.rpm_measured, buf: ob } : null })
    }).catch(() => {})
    return null
  }
  private aiVoice(): AiVoice {
    const ctx = this.ctx!
    if (!this.aiBus) { this.aiBus = ctx.createGain(); this.aiBus.gain.value = 0.85; this.aiBus.connect(this.master); this.aiBus.connect(this.wet) }
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000; lp.Q.value = 0.5
    const out = ctx.createGain(); out.gain.value = 0
    let pan: PannerNode | StereoPannerNode
    if (typeof ctx.createPanner === 'function') {
      const P = ctx.createPanner(); P.panningModel = 'equalpower'; P.distanceModel = 'inverse'; P.refDistance = 7; P.rolloffFactor = 1.1; P.maxDistance = 4000
      pan = P
    } else pan = ctx.createStereoPanner()
    lp.connect(out); out.connect(pan); pan.connect(this.aiBus)
    return { id: -1, pu: '', srcs: [], gs: [], rpms: [], offRpm: 0, lp, out, pan, dop: 1, px: 0, py: 0, pz: 0, has: false, seen: 0, lastRpm: 0, lastD: 1e9, whT: 0, shT: 0 }
  }
  private aiArm(v: AiVoice, bank: AiBank) {
    const ctx = this.ctx!
    for (const s of v.srcs) { try { s.stop() } catch { /* */ } s.disconnect() }
    v.srcs = []; v.gs = []; v.rpms = []
    const add = (buf: AudioBuffer, rpm: number) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const g = ctx.createGain(); g.gain.value = 0
      s.connect(g); g.connect(v.lp); s.start(ctx.currentTime + 0.01, Math.random() * buf.duration * 0.9); v.srcs.push(s); v.gs.push(g); v.rpms.push(rpm)
    }
    for (const l of bank.on) add(l.buf, l.rpm)
    if (bank.off) { add(bank.off.buf, bank.off.rpm); v.offRpm = bank.off.rpm } else v.offRpm = 0
  }
  /** voitures proches (les plus proches de la caméra, tri fait par l'appelant) ; cam = position caméra, camV = sa vitesse */
  updateNearby(cars: AiCarAudio[], cam: [number, number, number], camV?: [number, number, number], dt = 1 / 60) {
    if (!this.ready || !this.ctx) return
    const ctx = this.ctx, t = ctx.currentTime
    while (this.aiVoices.length < AI_VOICES) this.aiVoices.push(this.aiVoice())
    // attribution stable : une voiture garde sa voix tant qu'elle reste dans la liste
    for (const v of this.aiVoices) v.seen = 0
    for (const c of cars) { const v = this.aiVoices.find(x => x.id === c.id); if (v) v.seen = 1 }
    for (const c of cars) {
      if (this.aiVoices.some(x => x.id === c.id)) continue
      const v = this.aiVoices.find(x => !x.seen); if (!v) break
      v.id = c.id; v.seen = 1; v.has = false; v.dop = 1; v.lastRpm = 0; v.lastD = 1e9
    }
    for (const v of this.aiVoices) {
      const c = v.seen ? cars.find(x => x.id === v.id) : undefined
      if (!c) { v.out.gain.setTargetAtTime(0, t, 0.12); v.id = v.seen ? v.id : -1; continue }
      const bank = this.aiBank(c.pu)
      if (!bank) { v.out.gain.setTargetAtTime(0, t, 0.05); continue }
      if (v.pu !== c.pu || !v.srcs.length) { v.pu = c.pu; this.aiArm(v, bank) }
      // Doppler : vitesse radiale relative (source − auditeur) le long de l'axe auditeur → source
      const dx = c.x - cam[0], dy = c.y - cam[1], dz = c.z - cam[2], dist = Math.max(0.5, Math.hypot(dx, dy, dz))
      let vx = c.vx ?? 0, vz = c.vz ?? 0
      if (c.vx === undefined && v.has) { vx = (c.x - v.px) / Math.max(1e-3, dt); vz = (c.z - v.pz) / Math.max(1e-3, dt) }
      const lx = camV?.[0] ?? 0, lz = camV?.[2] ?? 0
      const vr = ((vx - lx) * dx + (vz - lz) * dz) / dist   // > 0 : la voiture s'éloigne
      const dT = clamp(343 / (343 + clamp(vr, -150, 150)), 0.72, 1.35)
      v.dop += (dT - v.dop) * Math.min(1, dt * 5)
      v.px = c.x; v.py = c.y; v.pz = c.z; v.has = true
      const P = v.pan as PannerNode
      if ('positionX' in P && P.positionX) { P.positionX.setTargetAtTime(c.x, t, 0.03); P.positionY.setTargetAtTime(c.y, t, 0.03); P.positionZ.setTargetAtTime(c.z, t, 0.03) }
      else if ('setPosition' in P) (P as unknown as { setPosition(a: number, b: number, c: number): void }).setPosition(c.x, c.y, c.z)
      else (v.pan as StereoPannerNode).pan.setTargetAtTime(0, t, 0.05)
      // absorption de l'air : aigus atténués avec la distance ; lever de pied un peu plus sourd
      v.lp.frequency.setTargetAtTime(clamp(15000 / (1 + dist / 45), 900, 15000) * (0.75 + 0.25 * c.throttle), t, 0.06)
      const rpm = clamp(c.rpm, 4500, 12600), thr = clamp(c.throttle, 0, 1), nOn = v.offRpm ? v.srcs.length - 1 : v.srcs.length
      // fondu à puissance constante entre les deux ancres qui encadrent le régime
      let i = 0; while (i < nOn - 1 && v.rpms[i + 1] < rpm) i++
      const lo = i, hi = Math.min(nOn - 1, i + 1)
      const f = lo === hi ? 0 : clamp(Math.log(rpm / v.rpms[lo]) / Math.log(v.rpms[hi] / v.rpms[lo]), 0, 1)
      const onLvl = v.offRpm ? 0.25 + 0.75 * thr : 0.45 + 0.55 * thr
      for (let k = 0; k < nOn; k++) {
        const g = k === lo ? Math.cos(f * Math.PI / 2) : k === hi ? Math.sin(f * Math.PI / 2) : 0
        v.gs[k].gain.setTargetAtTime(g * onLvl, t, 0.03)
        v.srcs[k].playbackRate.setTargetAtTime(clamp(rpm / v.rpms[k], 0.5, 1.7) * v.dop * this.rateK, t, 0.03)
      }
      if (v.offRpm) {
        v.gs[nOn].gain.setTargetAtTime((1 - thr) * 0.6, t, 0.04)
        v.srcs[nOn].playbackRate.setTargetAtTime(clamp(rpm / v.offRpm, 0.5, 1.7) * v.dop * this.rateK, t, 0.03)
      }
      // passage de rapport : coupure d'allumage ≈ 45 ms à la montée ; crépitement d'échappement au rétrogradage
      v.shT -= dt
      const base = c.id === 999 ? 0.42 : 0.5
      if (v.lastRpm && v.shT <= 0 && rpm < v.lastRpm - 900 && thr > 0.5) {
        v.shT = 0.15; const g = v.out.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(base * 0.18, t + 0.012); g.linearRampToValueAtTime(base, t + 0.06)
      } else {
        if (v.lastRpm && v.shT <= 0 && rpm > v.lastRpm + 700 && thr < 0.35) { v.shT = 0.12; for (let k = 0; k < 2; k++) this.burst(0.022, 600 + Math.random() * 700, 'bandpass', 0.22, v.pan) }
        v.out.gain.setTargetAtTime(base, t, 0.1)
      }
      v.lastRpm = rpm
      // souffle d'air au passage tout proche (point de plus courte distance, vitesse relative élevée)
      v.whT -= dt
      const closing = v.lastD - dist
      if (v.whT <= 0 && dist < 9 && v.lastD < 1e8 && closing <= 0 && v.lastD <= dist && Math.abs(vr) + Math.hypot(vx - lx, vz - lz) > 25) {
        v.whT = 1.2; const k = clamp((Math.hypot(vx - lx, vz - lz) - 20) / 60, 0.15, 1)
        this.burst(0.42, 700 + 500 * k, 'bandpass', 0.35 * k, v.pan); this.burst(0.3, 240, 'lowpass', 0.25 * k, v.pan)
      }
      v.lastD = dist
    }
  }
  /** clameur de la foule (départ, dépassement, safety car, arrivée) : bruit filtré « voix » avec montée/descente lentes */
  crowd(k: number, dur = 2.6) {
    if (!this.ready || !this.ctx) return
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true
    const b1 = ctx.createBiquadFilter(); b1.type = 'bandpass'; b1.frequency.value = 900; b1.Q.value = 0.6
    const b2 = ctx.createBiquadFilter(); b2.type = 'peaking'; b2.frequency.value = 2400; b2.gain.value = 5
    const g = ctx.createGain(); g.gain.setValueAtTime(1e-4, t); g.gain.exponentialRampToValueAtTime(Math.max(2e-4, 0.11 * k), t + 0.45); g.gain.exponentialRampToValueAtTime(1e-4, t + dur)
    // trémolo léger : une foule n'est pas un bruit stationnaire
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 3.3; lg.gain.value = 0.25 * k * 0.11; lfo.connect(lg); lg.connect(g.gain)
    s.connect(b1); b1.connect(b2); b2.connect(g); g.connect(this.master); g.connect(this.wet)
    s.start(t, Math.random()); s.stop(t + dur + 0.05); lfo.start(t); lfo.stop(t + dur + 0.05)
  }
  private heliG: GainNode | null = null
  /** hélicoptère de la réalisation TV : battement de rotor sourd (≈ 5,5 Hz) quand la caméra TV est active */
  heli(on: boolean) {
    if (!this.ready || !this.ctx) return
    const ctx = this.ctx
    if (!this.heliG) {
      const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160
      const am = ctx.createGain(); am.gain.value = 0.5
      const lfo = ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 5.6; const lg = ctx.createGain(); lg.gain.value = 0.5
      lfo.connect(lg); lg.connect(am.gain)
      this.heliG = ctx.createGain(); this.heliG.gain.value = 0
      s.connect(lp); lp.connect(am); am.connect(this.heliG); this.heliG.connect(this.master); s.start(); lfo.start()
    }
    this.heliG.gain.setTargetAtTime(on ? 0.07 : 0, ctx.currentTime, 0.6)
  }
  setVolume(v: number) { this.volume = v; if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.05) }
  setMuted(m: boolean) { this.muted = m; this.setVolume(this.volume) }
  suspend() { if (this.ctx && live(this.ctx)) void this.ctx.suspend() } resume() { if (this.ctx && live(this.ctx) && !this.rpPaused) void this.ctx.resume() }
  private xfade(set: Loop[], rpm: number, level: number, t: number, rate: number) {
    let i = set.findIndex(l => l.rpm > rpm)
    if (i < 0) i = set.length; const lo = set[Math.max(0, i - 1)], hi = set[Math.min(set.length - 1, i)]
    const f = lo === hi ? 0 : clamp(Math.log(rpm / lo.rpm) / Math.log(hi.rpm / lo.rpm), 0, 1)
    for (const l of set) {
      const g = l === lo ? Math.cos(f * Math.PI / 2) : l === hi ? Math.sin(f * Math.PI / 2) : 0
      l.g.gain.setTargetAtTime(g * level, t, 0.025)
      // varispeed : la boucle la plus basse descend jusqu'au ralenti (×0,5) → plus de trou sous 7 000 tr/min
      if (g > 0 || l.g.gain.value > 1e-3) l.src.playbackRate.setTargetAtTime(clamp(rpm / l.rpm, 0.5, 1.6) * rate * this.rateK, t, 0.02)
    }
  }
  private place(p: PannerNode | StereoPannerNode, x: number, y: number, z: number, t: number, pan: number) {
    const P = p as PannerNode
    if ('positionX' in P && P.positionX) { P.positionX.setTargetAtTime(x, t, 0.02); P.positionY.setTargetAtTime(y, t, 0.02); P.positionZ.setTargetAtTime(z, t, 0.02) }
    else if ('setPosition' in P) (P as unknown as { setPosition(a: number, b: number, c: number): void }).setPosition(x, y, z)
    else (p as StereoPannerNode).pan.setTargetAtTime(pan, t, 0.05)
  }
  private listener(f: AudioFrame, t: number) {
    const L = this.ctx!.listener as AudioListener & { setPosition?: (a: number, b: number, c: number) => void; setOrientation?: (a: number, b: number, c: number, d: number, e: number, g: number) => void }
    const p = f.lis!, F = f.lisF ?? [0, 0, -1], U = f.lisU ?? [0, 1, 0]
    if (L.positionX) { L.positionX.setValueAtTime(p[0], t); L.positionY.setValueAtTime(p[1], t); L.positionZ.setValueAtTime(p[2], t)
      L.forwardX.setValueAtTime(F[0], t); L.forwardY.setValueAtTime(F[1], t); L.forwardZ.setValueAtTime(F[2], t); L.upX.setValueAtTime(U[0], t); L.upY.setValueAtTime(U[1], t); L.upZ.setValueAtTime(U[2], t) }
    else { L.setPosition?.(p[0], p[1], p[2]); L.setOrientation?.(F[0], F[1], F[2], U[0], U[1], U[2]) }
  }
  update(a: AudioFrame, dt: number) {
    if (!this.ready || !this.ctx) return
    const t = this.ctx.currentTime
    const cam: AudioCam = a.cam ?? (a.inside ? 'cockpit' : 'chase'), P = PROFILE[cam]
    if (a.shift) this.cut = 0.045
    this.cut = Math.max(0, this.cut - dt)
    const lim = a.limiter ? ((Math.floor(t * 24) & 1) ? 0.08 : 1) : 1
    const load = clamp(a.throttle, 0, 1) * (this.cut > 0 ? 0.15 : 1) * lim
    const dTarget = a.inside ? 1 : clamp(343 / (343 - clamp(a.radialV, -120, 120)), 0.7, 1.4)
    this.dop += (dTarget - this.dop) * Math.min(1, dt * 6)
    const rpm = Math.max(3800, a.rpm)
    // spatialisation : moteur ~1,2 m derrière le CdG, roues/sol au CdG ; sinon distance/pan simplifiés (tests hors ligne)
    const spatial = this.spatial && !!a.src && !!a.lis
    let dist = a.inside ? 1 : clamp(18 / Math.max(6, a.dist), 0.04, 1)
    if (spatial) {
      this.listener(a, t)
      const s = a.src!, fw = a.fwd ?? [0, 0, -1]
      this.place(this.engP, s[0] - fw[0] * 1.2, s[1] + 0.35, s[2] - fw[2] * 1.2, t, 0)
      this.place(this.wheelP, s[0], s[1], s[2], t, 0)
      dist = 1 // l'atténuation est faite par les PannerNode
    } else { this.place(this.engP, 0, 0, -1, t, a.inside ? 0 : clamp(a.pan, -0.9, 0.9)); this.place(this.wheelP, 0, 0, -1, t, a.inside ? 0 : clamp(a.pan, -0.9, 0.9)) }
    // absorption de l'air : aigus atténués avec la distance (≈ −1 octave par 100 m), sauf à bord
    const far = a.inside ? 0 : clamp(a.dist, 0, 800)
    this.air.frequency.setTargetAtTime(clamp(16000 / (1 + far / 60), 1800, 16000), t, 0.08)
    this.wet.gain.setTargetAtTime(P.wet * (1 + clamp(far / 150, 0, 1)), t, 0.2)
    // boucles : à bas régime la décharge (dont la plus basse est 7 500) est remplacée progressivement par la charge
    const lowOff = clamp((7600 - rpm) / 1500, 0, 1)
    this.xfade(this.on, rpm, (0.25 + 0.75 * load + (1 - load) * 0.4 * lowOff) * P.gain, t, this.dop)
    this.xfade(this.off, rpm, (1 - load) * 0.55 * (1 - lowOff) * P.gain, t, this.dop)
    const fire = rpm / 60 * 3 * this.dop // fréquence d'allumage V6
    this.idle.frequency.setTargetAtTime(fire, t, 0.02); this.idle2.frequency.setTargetAtTime(fire * 0.5, t, 0.02)
    const lowR = clamp((8500 - rpm) / 3500, 0, 1)
    this.idleG.gain.setTargetAtTime(lowR * (0.05 + 0.05 * load), t, 0.04)
    this.idleLP.frequency.setTargetAtTime(500 + rpm * 0.08, t, 0.05)
    this.engBus.gain.setTargetAtTime(0.9 * dist, t, 0.05)
    this.engLP.frequency.setTargetAtTime(spatial ? P.lp : (a.inside ? 5200 : 2500 + 9000 * dist), t, 0.08)
    this.engLow.gain.setTargetAtTime(P.low, t, 0.1)
    this.intakeF.frequency.setTargetAtTime(clamp(fire * 2, 300, 4000), t, 0.03)
    this.intakeG.gain.setTargetAtTime(P.intake * 0.05 * (0.3 + load) * clamp(rpm / 12000, 0.3, 1), t, 0.05)
    this.transO.frequency.setTargetAtTime(40 + a.speed * 21, t, 0.05)
    this.transG.gain.setTargetAtTime(P.trans * 0.008 * clamp(a.speed / 40, 0, 1) * (1.2 - load * 0.6), t, 0.08)
    // turbo : inertie de l'arbre (montée ≈ 0,25 s, descente ≈ 0,8 s) ; au lever de pied le MGU-H garde le turbo lancé (anti-lag 2020)
    const spT = clamp(load * rpm / 11500, 0, 1.1) * 0.85 + (load < 0.2 && rpm > 8000 ? 0.35 : 0)
    this.spool += (spT - this.spool) * Math.min(1, dt / (spT > this.spool ? 0.25 : 0.8))
    this.turbo.frequency.setTargetAtTime(2600 + this.spool * 6200, t, 0.03)
    this.turboG.gain.setTargetAtTime(0.014 * this.spool * this.spool * dist * (cam === 'cockpit' || cam === 'tcam' ? 1.4 : 0.8), t, 0.05)
    this.mguh.frequency.setTargetAtTime(700 + this.spool * 2400, t, 0.03); this.mguhF.frequency.setTargetAtTime(1400 + this.spool * 4800, t, 0.03)
    this.mguhG.gain.setTargetAtTime(0.006 * this.spool * (load < 0.2 ? 1.4 : 0.7) * dist, t, 0.08)
    this.mguk.frequency.setTargetAtTime(260 + a.speed * 9, t, 0.05)
    this.mgukG.gain.setTargetAtTime(clamp(Math.abs(a.ers), 0, 1) * 0.012 * dist, t, 0.1)
    const v = a.speed
    this.windG.gain.setTargetAtTime(clamp((v / 90) ** 2, 0, 1.3) * 0.1 * P.wind, t, 0.1)
    this.windF.frequency.setTargetAtTime(400 + v * 9, t, 0.1)
    const sl = clamp(a.slip, 0, 1)
    this.tyreG.gain.setTargetAtTime((sl * 0.12 + 0.012 * clamp(v / 60, 0, 1)) * clamp(v / 15, 0, 1) * dist, t, 0.04)
    this.tyreF.frequency.setTargetAtTime(800 + sl * 900, t, 0.05)
    const wetK = clamp((a.wet ?? 0) / 0.3, 0, 1)
    this.squealG.gain.setTargetAtTime(clamp((a.slip - 0.45) * 2, 0, 1) * 0.16 * dist * (1 - 0.8 * wetK), t, 0.04)
    this.lockG.gain.setTargetAtTime(clamp(a.lock ?? 0, 0, 1) * 0.14 * clamp(v / 15, 0, 1) * dist * (1 - 0.8 * wetK), t, 0.03)
    // eau : chuintement des pneus ∝ vitesse × film ; pluie : plus forte à bord (gouttes sur le casque)
    this.hissG.gain.setTargetAtTime(wetK * clamp(v / 50, 0, 1.4) * 0.12 * dist, t, 0.1)
    const rr = clamp((a.rain ?? 0) / 9, 0, 1)
    this.rainG.gain.setTargetAtTime(rr * (cam === 'cockpit' ? 0.09 : 0.05), t, 0.3); this.rainLowG.gain.setTargetAtTime(rr * (cam === 'cockpit' ? 0.12 : 0.03), t, 0.3)
    // vibreurs de Spa : bandes ≈ 1 m → battement = vitesse / 1 m
    this.kerbO.frequency.setTargetAtTime(clamp(v / 1.0, 8, 110), t, 0.02)
    this.kerbG.gain.setTargetAtTime(clamp(a.kerb, 0, 1) * 0.24 * clamp(v / 20, 0, 1) * dist, t, 0.02)
    // gravier : crépitement granulaire (gain modulé aléatoirement) ; herbe : frottement sourd
    const grass = a.grass ?? 0, gravel = a.grass === undefined ? a.gravel : clamp(a.gravel, 0, 1)
    const gv = clamp(gravel, 0, 1) * clamp(v / 10, 0, 1)
    this.gravelG.gain.setTargetAtTime(gv * (0.18 + 0.14 * Math.random()) * dist, t, 0.01)
    this.gravelF.frequency.setTargetAtTime(1800 + Math.random() * 1800, t, 0.01)
    this.grassG.gain.setTargetAtTime(clamp(grass, 0, 1) * 0.22 * clamp(v / 12, 0, 1) * dist, t, 0.05)
    this.scrapeG.gain.setTargetAtTime(clamp(a.scrape, 0, 1) * 0.12 * dist, t, 0.02)
    // cailloux projetés sur la coque (cockpit / proches)
    this.pebT -= dt
    if (gv > 0.1 && this.pebT <= 0) { this.pebT = 0.03 + Math.random() * 0.12 / gv; this.burst(0.02, 3500 + Math.random() * 3000, 'bandpass', 0.06 * gv * (a.inside ? 1.5 : 0.6) * dist, this.wheelP) }
    // retour de flamme léger au lever de pied à haut régime (rare sur les V6 hybrides 2020)
    this.popT -= dt
    if (this.lastThr > 0.7 && a.throttle < 0.2 && rpm > 10000 && this.popT <= 0) { this.popT = 0.4; for (let k = 0; k < 3; k++) setTimeout(() => this.burst(0.03, 700, 'lowpass', 0.12 * dist, this.engP), k * 55 + Math.random() * 30) }
    // décélération : crépitements d'échappement en frein moteur à haut régime (irréguliers)
    this.crackT -= dt
    if (a.throttle < 0.08 && rpm > 8500 && a.speed > 25 && this.crackT <= 0) { this.crackT = 0.08 + Math.random() * 0.35; this.burst(0.018 + Math.random() * 0.02, 500 + Math.random() * 900, 'bandpass', (0.04 + Math.random() * 0.05) * dist * (cam === 'cockpit' ? 0.6 : 1), this.engP) }
    this.lastThr = a.throttle
    // un seul son par choc (le pic d'impact décroît sur ~0,2 s) ; timbre selon la barrière (pneus sourds, rail métallique, béton sec)
    this.crashT -= dt
    if (a.impact > 0.3 && (a.impact > this.lastImp + 0.15 || this.crashT <= 0) && a.impact >= this.lastImp) { this.crash(Math.min(1, a.impact), dist, a.hitKind ?? 0); this.crashT = 0.35 }
    this.lastImp = a.impact
    if (a.shift) this.click(a.inside)
  }
  private burst(dur: number, f: number, type: BiquadFilterType, gain: number, dest?: AudioNode) {
    const ctx = this.ctx!, s = ctx.createBufferSource(); s.buffer = this.noise
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f
    const g = ctx.createGain(); const t = ctx.currentTime
    g.gain.setValueAtTime(Math.max(1e-4, gain), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    s.connect(fl); fl.connect(g); g.connect(dest ?? this.master); s.start(t, Math.random()); s.stop(t + dur + 0.02)
  }
  /** bip du volant (limiteur, confirmation) */
  beep(f = 1000) { if (!this.ready || !this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime
    o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(1e-4, t + 0.12); o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.14) }
  /** radio équipe : souffle + double bip (pas de voix enregistrée : texte affiché à l'écran) */
  radio() { if (!this.ready) return; this.burst(0.25, 2000, 'bandpass', 0.05); this.beep(1500); setTimeout(() => this.beep(1900), 140) }
  private click(inside: boolean) { this.burst(0.05, 2500, 'bandpass', inside ? 0.2 : 0.1, inside ? this.master : this.engP) }
  /** choc : sourd (masse) + froissement carbone/métal (aigus) + débris */
  private crashT = 0; private lastImp = 0
  private crash(k: number, dist: number, kind: number) {
    const tyre = kind === 1, rail = kind === 2
    this.burst(tyre ? 0.45 : 0.35, tyre ? 110 : 160, 'lowpass', (tyre ? 1.0 : 0.9) * k * dist, this.wheelP)
    this.burst(rail ? 0.5 : 0.22, rail ? 1800 : 2400, rail ? 'bandpass' : 'highpass', (tyre ? 0.12 : rail ? 0.4 : 0.35) * k * dist, this.wheelP)
    for (let i = 0; i < 4; i++) setTimeout(() => this.burst(0.04, 3000 + Math.random() * 4000, 'bandpass', 0.12 * k * dist, this.wheelP), 60 + i * 70 + Math.random() * 60)
  }
}
