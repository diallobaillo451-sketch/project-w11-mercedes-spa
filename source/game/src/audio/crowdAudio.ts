/** Public des tribunes : ambiance spatialisée et réactions, seulement là où il y a vraiment des tribunes.
 *
 *  Données : <piste>/crowd_audio.json = { n, p: [x, y, z, places, …] } (tools/crowd_audio_sources.mjs : places de crowd.bin ou
 *  matériaux de tribune du modèle). Sons : public/audio/crowd (CREDITS.txt : enregistrements réels, dont un GP de Silverstone).
 *
 *  Règles de réalisme (ce qui fait « faux » quand on les oublie) :
 *   - le public est une SOURCE PLACÉE : 3 voix d'ambiance au plus, sur les 3 tribunes les plus proches, PannerNode (HRTF si dispo),
 *     atténuation en distance + absorption de l'air (passe-bas qui descend avec la distance) ; rien au-delà de ~450 m ;
 *   - on n'entend presque rien à bord (casque + bouchons, moteur à 130 dB) : −12 dB et passe-bas à 1,8 kHz en vue cockpit/T-cam ;
 *   - une réaction part de la tribune, avec le retard du son (distance / 343 m/s) et une petite dispersion entre tribunes (vague) ;
 *   - réactions rares et méritées : départ (toutes les tribunes à < 600 m), dépassement pour la 1re place (ou du joueur pour un podium)
 *     À MOINS DE 160 m D'UNE TRIBUNE, drapeau à damier ; une tribune ne réagit pas deux fois en 12 s, 3 réactions simultanées au plus ;
 *   - chaque réaction varie (vitesse de lecture ±6 %, départ dans l'échantillon, gain) : jamais deux fois exactement le même son.
 *  ?crowdA=0 coupe tout ; ?crowdG=1.0 gain global. */
export interface CrowdSrc { x: number; y: number; z: number; w: number; g: number; cool: number }
type Kind = 'start' | 'overtake' | 'finish' | 'applause'

const P = () => new URLSearchParams(location.search)

export class CrowdAudio {
  private ctx: BaseAudioContext; private out: GainNode
  private src: CrowdSrc[] = []
  private buf: Partial<Record<'bed' | 'cheer' | 'roar' | 'applause', AudioBuffer>> = {}
  private voices: { s: AudioBufferSourceNode; g: GainNode; lp: BiquadFilterNode; p: PannerNode; at: number }[] = []
  private live = 0; private tAcc = 0; private excite = 0.5; private inside = false
  enabled = P().get('crowdA') !== '0'
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    this.ctx = ctx; this.out = ctx.createGain(); this.out.gain.value = Number(P().get('crowdG') ?? 1); this.out.connect(dest)
  }
  /** charge les tribunes du circuit et les sons (une fois) ; sans fichier de tribunes : silence (pas de public inventé) */
  async load(trackDir: string) {
    this.src = []; for (const v of this.voices) v.g.gain.value = 0
    if (!this.enabled) return
    const j = await fetch(trackDir + 'crowd_audio.json').then(r => r.ok ? r.json() : null).catch(() => null) as { n: number; p: number[] } | null
    if (!j?.n) return
    for (let i = 0; i < j.n; i++) { const w = j.p[i * 4 + 3]; this.src.push({ x: j.p[i * 4], y: j.p[i * 4 + 1], z: j.p[i * 4 + 2], w, g: Math.min(1.15, Math.max(0.3, Math.sqrt(w / 3500))), cool: 0 }) }
    const get = async (k: 'bed' | 'cheer' | 'roar' | 'applause', f: string) => {
      if (this.buf[k]) return
      try { const ab = await (await fetch('./audio/crowd/' + f)).arrayBuffer(); this.buf[k] = await this.ctx.decodeAudioData(ab) } catch { /* son manquant : on se passe de cette couche */ }
    }
    await Promise.all([get('bed', 'crowd_bed.mp3'), get('cheer', 'crowd_cheer_f1.mp3'), get('roar', 'crowd_roar.mp3'), get('applause', 'crowd_applause.mp3')])
  }
  private panner(x: number, y: number, z: number) {
    const p = this.ctx.createPanner()
    try { p.panningModel = 'HRTF' } catch { p.panningModel = 'equalpower' }
    // une tribune est une source étendue : distance de référence large, décroissance douce
    p.distanceModel = 'inverse'; p.refDistance = 35; p.rolloffFactor = 1.1; p.maxDistance = 2000
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z } else (p as unknown as { setPosition(a: number, b: number, c: number): void }).setPosition(x, y, z)
    return p
  }
  private ensureVoices() {
    if (this.voices.length || !this.buf.bed) return
    for (let i = 0; i < 3; i++) {
      const s = this.ctx.createBufferSource(); s.buffer = this.buf.bed; s.loop = true; s.playbackRate.value = 0.96 + i * 0.04
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6000; lp.Q.value = 0.5
      const g = this.ctx.createGain(); g.gain.value = 0; const p = this.panner(0, -1000, 0)
      s.connect(lp); lp.connect(g); g.connect(p); p.connect(this.out); s.start(0, Math.random() * this.buf.bed.duration)
      this.voices.push({ s, g, lp, p, at: -1 })
    }
  }
  private setPos(p: PannerNode, x: number, y: number, z: number, t: number) {
    if (p.positionX) { p.positionX.setTargetAtTime(x, t, 0.4); p.positionY.setTargetAtTime(y, t, 0.4); p.positionZ.setTargetAtTime(z, t, 0.4) }
    else (p as unknown as { setPosition(a: number, b: number, c: number): void }).setPosition(x, y, z)
  }
  /** chaque image (le travail réel est fait 5×/s) : lis = position de l'auditeur (caméra), inside = vue à bord, phase = phase de course */
  update(lis: ArrayLike<number>, inside: boolean, phase: string, dt: number) {
    if (!this.enabled || !this.src.length) return
    this.ensureVoices(); if (!this.voices.length) return
    for (const s of this.src) s.cool = Math.max(0, s.cool - dt)
    this.tAcc += dt; if (this.tAcc < 0.2) return; this.tAcc = 0
    const t = this.ctx.currentTime
    // excitation de fond : attente sous les feux > course > fin
    const target = phase === 'lights' ? 0.7 : phase === 'gridding' ? 0.85 : phase === 'racing' ? 0.55 : phase === 'chequered' || phase === 'done' ? 0.75 : 0.45
    this.excite += (target - this.excite) * 0.15; this.inside = inside
    const near = this.src.map((s, i) => ({ i, d: Math.hypot(s.x - lis[0], s.z - lis[2]) })).filter(o => o.d < 450).sort((a, b) => a.d - b.d).slice(0, 3)
    // voix collantes : une voix garde sa tribune tant qu'elle reste parmi les 3 plus proches (pas de saut de position audible)
    const free = this.voices.filter(v => !near.some(n => n.i === v.at))
    for (const n of near) {
      let v = this.voices.find(v => v.at === n.i)
      if (!v) { v = free.shift(); if (!v) continue; v.at = n.i; const s = this.src[n.i]; v.g.gain.setTargetAtTime(0, t, 0.05); if (v.p.positionX) { v.p.positionX.setValueAtTime(s.x, t + 0.25); v.p.positionY.setValueAtTime(s.y, t + 0.25); v.p.positionZ.setValueAtTime(s.z, t + 0.25) } }
      const s = this.src[n.i]
      this.setPos(v.p, s.x, s.y, s.z, t)
      const air = Math.max(900, 7000 / (1 + n.d / 120))
      v.lp.frequency.setTargetAtTime(inside ? Math.min(air, 1800) : air, t, 0.3)
      v.g.gain.setTargetAtTime(0.32 * s.g * this.excite * (inside ? 0.25 : 1) * (n.d > 350 ? (450 - n.d) / 100 : 1), t + 0.25, 0.8)
    }
    for (const v of free) { v.g.gain.setTargetAtTime(0, t, 0.6); v.at = -1 }
  }
  /** réaction des tribunes proches d'un évènement (x, z) ; radius : distance max évènement → tribune */
  react(kind: Kind, x: number, z: number, lis: ArrayLike<number>, radius = kind === 'start' ? 600 : kind === 'overtake' ? 160 : 400, power = 1) {
    if (!this.enabled || !this.src.length) return 0
    const buf = kind === 'overtake' ? this.buf.roar : kind === 'applause' ? this.buf.applause : this.buf.cheer
    if (!buf) return 0
    const t0 = this.ctx.currentTime
    const cand = this.src.map((s, i) => ({ s, i, de: Math.hypot(s.x - x, s.z - z), dl: Math.hypot(s.x - lis[0], s.y - lis[1], s.z - lis[2]) }))
      .filter(o => o.de < radius && o.s.cool <= 0 && o.dl < 700).sort((a, b) => a.dl - b.dl).slice(0, 3)
    let n = 0
    for (const o of cand) {
      if (this.live >= 3) break
      o.s.cool = 12
      const s = this.ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = 0.94 + Math.random() * 0.12
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(1000, 9000 / (1 + o.dl / 120)) * (this.inside ? 0.3 : 1)
      const g = this.ctx.createGain(); const p = this.panner(o.s.x, o.s.y, o.s.z)
      const delay = o.dl / 343 + n * (0.12 + Math.random() * 0.2)          // le son met du temps à arriver ; la vague se propage de tribune en tribune
      const peak = (kind === 'start' ? 0.9 : kind === 'overtake' ? 0.75 : 0.8) * power * o.s.g * (this.inside ? 0.3 : 1)
      g.gain.setValueAtTime(0, t0); g.gain.setValueAtTime(0, t0 + delay); g.gain.linearRampToValueAtTime(peak, t0 + delay + 0.35)
      s.connect(lp); lp.connect(g); g.connect(p); p.connect(this.out)
      const off = kind === 'overtake' ? Math.random() * 0.8 : 0
      s.start(t0 + delay, off); this.live++; n++
      s.onended = () => { this.live--; s.disconnect(); lp.disconnect(); g.disconnect(); p.disconnect() }
    }
    return n
  }
  /** tribune la plus proche d'un point (m) : sert à décider si un dépassement « mérite » une réaction */
  nearestStand(x: number, z: number) { let d = 1e9; for (const s of this.src) d = Math.min(d, Math.hypot(s.x - x, s.z - z)); return d }
  get count() { return this.src.length }
}
