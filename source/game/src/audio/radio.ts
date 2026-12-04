/** Radio de l'ingénieur : la banque scénarisée v2 porte les répliques ; la banque historique ne sert qu'aux clips de chronos. */
type Rng = [number, number]
type Source = 'primary' | 'scripts'
type Role = 'engineer' | 'driver'
export interface RadioChoice { label: string; onSelect: () => void }
interface Variant { r: Rng; t: string; ms: number }
interface Message { p: number; cat: string; role?: Role; v: Variant[] }
interface Bank { messages: Record<string, Message>; clips?: Record<string, Variant>; sfx?: Record<string, Rng> }
interface Part { r: Rng; t: string; source?: Source }
interface Item { parts: Part[]; text: string; p: number; key: string; role?: Role; choices?: RadioChoice[] }

export class Radio {
  enabled = true; volume = 0.9
  private bank: Bank | null = null; private bin: ArrayBuffer | null = null
  private scriptBank: Bank | null = null; private scriptBin: ArrayBuffer | null = null
  private ctx: BaseAudioContext | null = null; private out: GainNode | null = null; private dest: AudioNode | null = null
  private cache = new Map<string, Promise<AudioBuffer>>()
  private q: Item[] = []; private busy = false; private cur: { srcs: AudioBufferSourceNode[]; p: number } | null = null
  private lastAt = new Map<string, number>(); private lastVar = new Map<string, number>(); private lastEnd = 0
  private el: HTMLElement | null = null
  async load(base = './radio/') {
    const [j, b] = await Promise.all([fetch(base + 'bank.json').then(r => r.json()), fetch(base + 'bank.bin').then(r => r.arrayBuffer())])
    this.bank = j as Bank; this.bin = b
    // La banque complémentaire est la version radio active ; elle reste facultative sur les anciennes copies.
    try {
      const [sj, sb] = await Promise.all([
        fetch(base + 'scriptbank.json').then(r => r.ok ? r.json() : null),
        fetch(base + 'scriptbank.bin').then(r => r.ok ? r.arrayBuffer() : null),
      ])
      if (sj && sb) { this.scriptBank = sj as Bank; this.scriptBin = sb }
    } catch { this.scriptBank = null; this.scriptBin = null }
  }
  /** branche la radio sur le contexte audio du jeu (après le geste iOS) */
  attach(ctx: BaseAudioContext, dest: AudioNode) {
    if (this.ctx) return
    this.ctx = ctx; this.dest = dest
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300; hp.Q.value = 0.8
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400; lp.Q.value = 0.9
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1800; pk.gain.value = 5; pk.Q.value = 1
    const sh = ctx.createWaveShaper(); const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(x * 1.8) / Math.tanh(1.8) } sh.curve = c
    const cp = ctx.createDynamicsCompressor(); cp.threshold.value = -20; cp.ratio.value = 4; cp.attack.value = 0.003; cp.release.value = 0.15
    this.out = ctx.createGain(); this.out.gain.value = this.volume * 1.4
    hp.connect(lp); lp.connect(pk); pk.connect(sh); sh.connect(cp); cp.connect(this.out); this.out.connect(dest)
    ;(this as unknown as { inp: AudioNode }).inp = hp
    void this.pump()
  }
  setVolume(v: number) { this.volume = v; if (this.out) this.out.gain.value = v * 1.4 }
  private buf(r: Rng, source: Source = 'primary'): Promise<AudioBuffer> {
    const data = source === 'scripts' ? this.scriptBin : this.bin
    if (!data || !this.ctx) return Promise.reject(new Error('radio bank unavailable'))
    const k = source + ':' + r[0] + ':' + r[1]; let p = this.cache.get(k)
    if (!p) { p = this.ctx.decodeAudioData(data.slice(r[0], r[0] + r[1])); this.cache.set(k, p) }
    return p
  }
  /** Réplique enregistrée de la version v2 uniquement ; le texte dynamique peut compléter sans falsifier l'audio. */
  driver = 'ham'
  say(id: string, cool = 20, displayText?: string, choices?: RadioChoice[]) {
    const m = this.scriptBank?.messages[id]
    if (!m || !this.enabled) return
    const now = performance.now() / 1000; if (now - (this.lastAt.get(id) ?? -1e9) < cool) return
    const ok = m.v.map((v, j) => this.driver !== 'ham' && /Lewis/.test(v.t) || /\bmenu\b/i.test(v.t) ? -1 : j).filter(j => j >= 0); if (!ok.length) return
    let i = ok[Math.floor(Math.random() * ok.length)]; if (ok.length > 1 && i === this.lastVar.get(id)) i = ok[(ok.indexOf(i) + 1) % ok.length]
    this.lastAt.set(id, now); this.lastVar.set(id, i)
    const v = m.v[i]
    this.push({ parts: [{ r: v.r, t: v.t, source: 'scripts' }], text: displayText ?? v.t, p: m.p, key: id, role: m.role, choices })
  }
  /** Message contextuel calculé sur la télémétrie. Il garde le son radio mais ne prétend pas être une voix enregistrée. */
  sayText(text: string, p = 1, key = 'dynamic', choices?: RadioChoice[], cool = 2) {
    if (!this.enabled || !text.trim()) return
    const now = performance.now() / 1000; if (now - (this.lastAt.get(key) ?? -1e9) < cool) return
    this.lastAt.set(key, now)
    this.push({ parts: [], text, p, key, role: 'engineer', choices })
  }
  clearPrompt() {
    if (!this.el) return
    const actions = this.el.querySelector('.rchoices'); actions?.replaceChildren()
    this.el.classList.remove('has-choice')
    if (this.el._hideTimer) clearTimeout(this.el._hideTimer)
  }
  /** suite de clips assemblés (ex. ['seg_temps_au_tour','seg_une_minute','num_41','dixieme_7','seg_secondes']) */
  sayClips(ids: string[], p = 1, key = ids.join(',')) {
    if (!this.bank || !this.enabled || !this.bank.clips) return
    const parts = ids.map(i => this.bank!.clips![i]).filter(Boolean).map(c => ({ r: c.r, t: c.t, source: 'primary' as Source }))
    if (parts.length !== ids.length) return
    this.push({ parts, text: parts.map(x => x.t.replace(/[.:]$/, '')).join(' ').replace(/ virgule /g, ',') + '.', p, key })
  }
  /** temps (s) → clips : « une minute quarante et un virgule sept secondes » */
  timeClips(t: number): string[] {
    const m = Math.floor(t / 60), s = Math.floor(t - m * 60), d = Math.min(9, Math.floor((t - m * 60 - s) * 10))
    const out: string[] = []; if (m === 1) out.push('seg_une_minute'); else if (m === 2) out.push('seg_deux_minutes')
    out.push('num_' + s, 'dixieme_' + d, 'seg_secondes'); return out
  }
  private push(it: Item) {
    if (this.q.some(x => x.key === it.key)) return
    if (it.p >= 3 && this.cur && this.cur.p < 3) this.cur.srcs.forEach(s => { try { s.stop() } catch { /* */ } })
    this.q.push(it); this.q.sort((a, b) => b.p - a.p); if (this.q.length > 4) this.q.length = 4
    void this.pump()
  }
  private async pump() {
    if (this.busy || !this.ctx || !this.out || !this.bank || !this.bank.sfx) return
    const it = this.q.shift(); if (!it) return
    this.busy = true
    try {
      const ctx = this.ctx, sfx = this.bank.sfx
      const [op, cl, hs, ...bs] = await Promise.all([this.buf(sfx.open), this.buf(sfx.close), this.buf(sfx.hiss), ...it.parts.map(p => this.buf(p.r, p.source))])
      const inp = (this as unknown as { inp: AudioNode }).inp
      let t = Math.max(ctx.currentTime + 0.05, this.lastEnd + 0.6)
      const srcs: AudioBufferSourceNode[] = [], play = (b: AudioBuffer, at: number, to: AudioNode, g = 1) => { const s = ctx.createBufferSource(); s.buffer = b; const gn = ctx.createGain(); gn.gain.value = g; s.connect(gn); gn.connect(to); s.start(at); srcs.push(s); return s }
      play(op, t, this.out, 0.55); t += op.duration * 0.85
      const t0 = t
      for (let i = 0; i < bs.length; i++) { play(bs[i], t, inp); t += bs[i].duration + (i < bs.length - 1 ? 0.04 + Math.random() * 0.04 : 0) }
      const hiss = play(hs, t0 - 0.05, this.out, 0.5); hiss.loop = true; hiss.stop(t + 0.1)
      play(cl, t + 0.05, this.out, 0.55); t += 0.05 + cl.duration
      this.cur = { srcs, p: it.p }; this.lastEnd = t
      this.bubble(it.text, (t0 - ctx.currentTime) * 1000, (t - ctx.currentTime) * 1000, it.role, it.choices)
      await new Promise<void>(r => { const last = srcs[srcs.length - 1]; last.onended = () => r(); setTimeout(r, (t - ctx.currentTime) * 1000 + 400) })
    } catch (e) { console.warn('radio', e) }
    this.cur = null; this.busy = false
    if (this.q.length) void this.pump()
  }
  private ensureBubble() {
    if (!this.el) {
      this.el = document.createElement('div'); this.el.className = 'radiob'
      this.el.innerHTML = '<img src="./radio/engineer.webp" alt=""><div class="rcontent"><b></b><span></span><div class="rchoices"></div></div><i class="rwave"></i>'
      document.body.appendChild(this.el)
    }
    return this.el
  }
  /** Bulle audio, avec sélecteur tactile facultatif (les choix restent ouverts jusqu’à réponse). */
  private bubble(text: string, inMs: number, endMs: number, role: Role = 'engineer', choices?: RadioChoice[]) {
    const el = this.ensureBubble()
    el.querySelector('b')!.textContent = role === 'driver' ? 'Pilote · Radio' : 'Ingénieur · Radio'
    const img = el.querySelector('img')!; img.hidden = role === 'driver'
    const span = el.querySelector('span')!
    clearTimeout(el._hideTimer)
    window.setTimeout(() => { span.textContent = text; el.classList.add('on') }, Math.max(0, inMs - 150))
    const actions = el.querySelector('.rchoices')!
    actions.replaceChildren()
    if (choices?.length) {
      el.classList.add('has-choice')
      for (const choice of choices.slice(0, 4)) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = choice.label
        b.addEventListener('click', () => { this.clearPrompt(); el._hideTimer = window.setTimeout(() => el.classList.remove('on'), 3600); choice.onSelect() }, { once: true })
        actions.appendChild(b)
      }
    } else {
      el.classList.remove('has-choice')
      el._hideTimer = window.setTimeout(() => el.classList.remove('on'), endMs + 600)
    }
  }
}

declare global { interface HTMLElement { _hideTimer?: number } }
