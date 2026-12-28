/** Moteurs des IA (phase 6) : même méthode que la Mercedes du joueur, pour CHAQUE unité de puissance (Mercedes, Ferrari,
 *  Honda, Renault) :
 *   · boucles multi-régimes de la PU (charge + lever de pied), fondu à puissance constante entre les deux boucles qui
 *     encadrent le régime, varispeed pour suivre le régime RÉEL (boîte 8 rapports, physique de la voiture) ;
 *   · charge / décharge selon l'accélérateur réel ;
 *   · spatialisation stéréo (PannerNode « equalpower », moins coûteux que HRTF) : la voiture passe de gauche à droite ;
 *   · Doppler par la vitesse radiale voiture ↔ caméra (le « nyaaoww » du passage) ;
 *   · absorption de l'air (passe-bas selon la distance) et envoi vers la réverbération (tribunes, murs).
 *  Budget iPhone : VOICES voix (voitures les plus proches de la caméra), au plus 6 boucles par voix ; banques partagées. */
interface Sample { id: string; load: 'on' | 'off'; rpm_measured: number; file: string }
interface Bank { on: { rpm: number; buf: AudioBuffer }[]; off: { rpm: number; buf: AudioBuffer }[] }
interface Layer { rpm: number; load: 'on' | 'off'; src: AudioBufferSourceNode; g: GainNode }
interface Voice { id: string | null; pu: string; layers: Layer[]; bus: GainNode; lp: BiquadFilterNode; pan: PannerNode | StereoPannerNode; dist: number; dop: number; load: number; age: number }
export interface AiEngineCar { id: string; pu: string; rpm: number; throttle: number; x: number; y: number; z: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const VOICES = 4
const MAX_ON = 5

export class AiEngines {
  private banks = new Map<string, Bank | null | 'loading'>()
  private voices: Voice[] = []
  private ctx: BaseAudioContext; private out: AudioNode; private send: AudioNode | null; private base: string
  constructor(ctx: BaseAudioContext, out: AudioNode, send: AudioNode | null, base = './audio/engine/') { this.ctx = ctx; this.out = out; this.send = send; this.base = base }
  /** banque d'une PU (chargée une fois, partagée par toutes les voix) */
  private bank(pu: string): Bank | null {
    const b = this.banks.get(pu)
    if (b === 'loading') return null
    if (b !== undefined) return b
    this.banks.set(pu, 'loading')
    const dir = pu === 'mercedes' ? this.base : `${this.base}${pu}/`
    void (async () => {
      try {
        const map = await (await fetch(dir + 'engine-map.json')).json() as { samples: Sample[] }
        // Select the six audible layers before downloading and decoding.
        const byRpm = (a:Sample,b:Sample)=>a.rpm_measured-b.rpm_measured
        const on = map.samples.filter(s=>s.load==='on').sort(byRpm)
        const off = map.samples.filter(s=>s.load==='off').sort(byRpm)
        const pick = on.length <= MAX_ON ? on : Array.from({length:MAX_ON},(_,k)=>on[Math.round(k*(on.length-1)/(MAX_ON-1))])
        const bufs = await Promise.all([...pick,...off.slice(-1)].map(async s => {
          const ab = await (await fetch(dir + s.file)).arrayBuffer()
          return { rpm:s.rpm_measured, buf: await new Promise<AudioBuffer>((res, rej) => this.ctx.decodeAudioData(ab, res, rej)) }
        }))
        this.banks.set(pu, {on:bufs.slice(0,pick.length),off:bufs.slice(pick.length)})
      } catch { this.banks.set(pu, null) }
    })()
    return null
  }
  private mkVoice(): Voice {
    const c = this.ctx
    const bus = c.createGain(); bus.gain.value = 0
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 12000; lp.Q.value = 0.5
    let pan: PannerNode | StereoPannerNode
    try { const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 8; p.rolloffFactor = 1.15; p.maxDistance = 2000; pan = p }
    catch { pan = c.createStereoPanner() }
    bus.connect(lp); lp.connect(pan); pan.connect(this.out); if (this.send) pan.connect(this.send)
    return { id: null, pu: '', layers: [], bus, lp, pan, dist: 0, dop: 1, load: 0, age: 0 }
  }
  private release(v:Voice){
    const t=this.ctx.currentTime
    for (const l of v.layers) {
      l.g.gain.setTargetAtTime(0,t,.007)
      l.src.onended=()=>{l.src.disconnect();l.g.disconnect()}
      l.src.stop(t+.045)
    }
    v.layers = []
    v.id=null;v.load=0
  }
  silence(){
    for(const v of this.voices)if(v.id!==null)this.release(v)
  }
  private bind(v: Voice, c: AiEngineCar, b: Bank) {
    this.release(v)
    for (const [set, load] of [[b.on, 'on'], [b.off, 'off']] as const) for (const s of set) {
      const src = this.ctx.createBufferSource(); src.buffer = s.buf; src.loop = true
      const g = this.ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(v.bus)
      src.start(this.ctx.currentTime + 0.01, Math.random() * s.buf.duration * 0.9)   // départs décalés : pas d'effet de phase entre voitures
      v.layers.push({ rpm: s.rpm, load, src, g })
    }
    v.id = c.id; v.pu = c.pu; v.dist = -1; v.dop = 1; v.age = 0
  }
  /** cars : voitures triées de la plus proche à la plus lointaine ; lis : position de la caméra (auditeur) */
  update(cars: AiEngineCar[], lis: [number, number, number], dt: number) {
    const ctx = this.ctx, t = ctx.currentTime
    while (this.voices.length < VOICES) this.voices.push(this.mkVoice())
    const want = cars.slice(0, VOICES)
    // voix stables : une voiture garde sa voix tant qu'elle reste dans les plus proches (pas de coupure en plein passage)
    const free = this.voices.filter(v => !want.some(c => c.id === v.id))
    for (const v of free) {
      if(v.id===null)continue
      v.bus.gain.setTargetAtTime(0, t, 0.06); v.age += dt
      if(v.age>.32)this.release(v)
    }
    for (const c of want) {
      const b = this.bank(c.pu); if (!b || !b.on.length) continue
      let v = this.voices.find(x => x.id === c.id)
      if (!v) { v = free.sort((a, b2) => b2.age - a.age).find(x => x.age > 0.15 || x.id === null); if (!v) continue; free.splice(free.indexOf(v), 1); this.bind(v, c, b) }
      else if (v.pu !== c.pu) this.bind(v, c, b)
      if(v.age>0){v.dist=-1;v.age=0}
      const dx = c.x - lis[0], dy = c.y - lis[1], dz = c.z - lis[2], d = Math.hypot(dx, dy, dz)
      // Doppler : vitesse radiale (m/s, > 0 = s'approche), lissée ; facteur borné
      const vr = v.dist < 0 ? 0 : (v.dist - d) / Math.max(1e-3, dt)
      v.dist = d
      const dTarget = clamp(343 / (343 - clamp(vr, -110, 110)), 0.72, 1.45)
      v.dop += (dTarget - v.dop) * Math.min(1, dt * 8)
      // placement (le PannerNode atténue avec la distance)
      const P = v.pan as PannerNode
      if ('positionX' in P && P.positionX) { P.positionX.setTargetAtTime(c.x, t, 0.03); P.positionY.setTargetAtTime(c.y, t, 0.03); P.positionZ.setTargetAtTime(c.z, t, 0.03) }
      else if ('setPosition' in P) (P as unknown as { setPosition(a: number, b: number, c: number): void }).setPosition(c.x, c.y, c.z)
      else (v.pan as StereoPannerNode).pan.setTargetAtTime(clamp(dx / Math.max(6, d), -0.9, 0.9), t, 0.05)
      v.lp.frequency.setTargetAtTime(clamp(15000 / (1 + d / 55), 1500, 15000), t, 0.08)
      v.bus.gain.setTargetAtTime(.55/Math.sqrt(1+.26*(want.length-1)), t, 0.06)
      // charge : accélérateur lissé (le passage charge → décharge n'est pas instantané)
      v.load += (clamp(c.throttle, 0, 1) - v.load) * Math.min(1, dt * 10)
      const rpm = clamp(c.rpm, 4000, 13500)
      this.xfade(v, 'on', rpm, 0.25 + 0.75 * v.load, t)
      this.xfade(v, 'off', rpm, (1 - v.load) * 0.8, t)
    }
  }
  private xfade(v: Voice, load: 'on' | 'off', rpm: number, level: number, t: number) {
    const set = v.layers.filter(l => l.load === load); if (!set.length) return
    let i = set.findIndex(l => l.rpm > rpm); if (i < 0) i = set.length
    const lo = set[Math.max(0, i - 1)], hi = set[Math.min(set.length - 1, i)]
    const f = lo === hi ? 0 : clamp(Math.log(rpm / lo.rpm) / Math.log(hi.rpm / lo.rpm), 0, 1)
    for (const l of set) {
      const g = l === lo ? Math.cos(f * Math.PI / 2) : l === hi ? Math.sin(f * Math.PI / 2) : 0
      l.g.gain.setTargetAtTime(g * level, t, 0.03)
      if (g > 0 || l.g.gain.value > 1e-3) l.src.playbackRate.setTargetAtTime(clamp(rpm / l.rpm, 0.5, 1.7) * v.dop, t, 0.025)
    }
  }
  /** voix actives (diagnostic / tests) */
  get active() { return this.voices.filter(v => v.id).map(v => ({ id: v.id, pu: v.pu, layers: v.layers.length, dop: +v.dop.toFixed(3), dist: +v.dist.toFixed(1) })) }
  dispose() { for (const v of this.voices) { for (const l of v.layers) { try { l.src.stop() } catch { /* */ } } v.bus.disconnect(); v.pan.disconnect() } this.voices = [] }
}
