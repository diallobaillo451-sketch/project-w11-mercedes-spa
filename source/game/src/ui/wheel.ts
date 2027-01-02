/** Volant W11 « vivant » : écran LCD du volant (CanvasTexture sur un quad devant l'écran du modèle), rangée de 15 LEDs de
 *  régime + 3 LEDs de drapeaux de chaque côté, et panneau tactile des réglages (rotatifs et boutons du vrai volant).
 *  Lisibilité (refonte) : écran 1024 × 600 (2× l'ancien), mipmaps + anisotropie 8 (net de près, pas de scintillement de
 *  loin), chiffres en police à chasse fixe (pas de « danse » des valeurs), corps 2 à 3× plus grands, 3 à 6 informations par
 *  page au lieu de 12, contraste maximal (blanc / couleurs pleines sur noir), libellés courts façon Mercedes 2020.
 *  Le même canevas peut s'afficher en 2D (loupe tactile en cockpit, cf. mountMirror) : zéro coût de rendu en plus.
 *  Pages : 0 COURSE (rapport, delta, chrono, position, mini-pneus), 1 PNEUS (usure, températures 3 zones, pression, état,
 *  tours sur le train, falaise prévue), 2 ÉNERGIE / RÉGLAGES. Mise à jour 20 Hz, seulement si le volant est visible. */
import { GtDash } from './gtDash.ts'
import * as THREE from 'three'
import type { Game } from '../core/game.ts'
import { FLAG_LABEL, type Flag } from '../core/session.ts'
import { fmt } from '../timing/timing.ts'
import { tyreCompoundColor } from '../render/tyreColor.ts'
import { W11 } from '../physics/params.ts'
import { effTemp } from '../physics/tyre.ts'
import { CLIFF, type TyreLife } from '../race/tyreLife.ts'

const FLAG_COL: Record<Flag, string> = { none: '#000', green: '#18d24a', yellow: '#ffd400', double: '#ffd400', red: '#ff2a1f', blue: '#2f7bff', chequered: '#ffffff', blackwhite: '#ffffff', sc: '#ffd400', vsc: '#ffd400' }
const ERS_L: Record<string, string> = { hotlap: 'HOTLAP', overtake: 'OVERTAKE', balanced: 'BALANCED', charge: 'CHARGE' }
const ENG_L: Record<string, string> = { quali: 'STRAT 1', race: 'STRAT 5', save: 'STRAT 9' }
const SANS = '-apple-system,"SF Pro Display","Helvetica Neue",Arial,sans-serif'
const MONO = 'ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace'
const W = 1024, H = 600
const WN = ['AVG', 'AVD', 'ARG', 'ARD']
/** température de surface → couleur (fenêtre Pirelli du composé : bleu froid, vert dans la fenêtre, jaune / rouge trop chaud) */
export function tyreTempColour(T: number, lo = 90, hi = 120) { return T < lo - 15 ? '#2f7bff' : T < lo ? '#4fc3ff' : T <= hi ? '#19e04f' : T < hi + 15 ? '#ffd23f' : '#ff3b30' }
/** usure → couleur (vert neuf, jaune à mi-vie, orange avant la falaise, rouge au-delà) */
export function tyreWearColour(w: number) { return w < 0.35 ? '#19e04f' : w < 0.55 ? '#ffd23f' : w < CLIFF ? '#ff9f0a' : '#ff3b30' }
/** fenêtre de température du composé (source unique : params.ts ; GT ≈ 22 °C plus bas) */
export function tyreWin(cmp: string): [number, number] { const w = (W11.tyre.window as Record<string, [number, number]>)[cmp] ?? [90, 112], o = W11.isGT ? 22 : 0; return [w[0] - o, w[1] - o] }
import { layouts } from '../render/steering.ts'

export class WheelDisplay {
  readonly gt?: GtDash
  page = 0; pages = 4
  private cv = document.createElement('canvas'); private g: CanvasRenderingContext2D; tex: THREE.CanvasTexture
  private lcv = document.createElement('canvas'); private lg: CanvasRenderingContext2D; ltex: THREE.CanvasTexture
  private acc = 0; ok = false; msg = ''; msgT = 0
  /** suivi du train de pneus (tours, usure par tour, falaise) fourni par main.ts */
  life: TyreLife | null = null
  private mirrorOn = false
  private panels: THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>[]=[]
  dispose(){
    this.cv.onpointerdown=null
    this.cv.remove()
    for(const p of this.panels){
      p.removeFromParent()
      p.geometry.dispose()
      p.material.dispose()
    }
    this.panels.length=0
    this.tex.dispose()
    this.ltex.dispose()
    this.ok=false
  }
  constructor(root: THREE.Object3D) {
    const gt = !!root.getObjectByName('gt296_body')
    this.cv.width = gt ? 512 : W; this.cv.height = gt ? 320 : H
    // Both displays paint the entire background. Keep the compositor's
    // alpha channel: an opaque canvas uploaded with UNPACK_FLIP_Y can
    // leave a reflected black rectangle above the cockpit in Chromium.
    this.g = this.cv.getContext('2d', { alpha: true })!
    this.lcv.width = 512; this.lcv.height = gt ? 144 : 48; this.lg = this.lcv.getContext('2d')!
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8
    this.tex.generateMipmaps = true; this.tex.minFilter = THREE.LinearMipmapLinearFilter; this.tex.magFilter = THREE.LinearFilter
    this.ltex = new THREE.CanvasTexture(this.lcv); this.ltex.colorSpace = THREE.SRGBColorSpace
    this.cv.className = 'swmirror'
    if (gt) {
      this.gt = new GtDash(root, this.tex, this.ltex)
      this.panels.push(...this.gt.panels)
      this.pages = 2; this.ok = true
      return
    }
    const sw = root.getObjectByName('STEERING_WHEEL'); if (!sw || W11.isGT) return
    const layout=layouts[sw.userData.team]
    if(layout&&!layout.lcd){this.ok=true;return}
    const [x,y,z,width,height,lights]=layout?.lcd??[0,0,47.8,100,58.6,36.7]
    // écran : quad 0,10 × 0,0586 m face au pilote (z +0,0478 dans le repère du volant), proportions 1024 × 600
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(width*.001,height*.001), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }))
    scr.position.set(x*.001,y*.001,z*.001); scr.name = 'SW_LIVE_LCD'; sw.add(scr)
    const led = new THREE.Mesh(new THREE.PlaneGeometry(width*.00118,layout?.007:.011), new THREE.MeshBasicMaterial({ map: this.ltex, toneMapped: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }))
    led.position.set(x*.001,lights*.001,z*.001+.0004); led.name = 'SW_LIVE_LED'; sw.add(led)
    this.panels.push(scr,led)
    // Never draw an uninitialised black CanvasTexture in the cockpit.
    scr.visible=led.visible=false
    sw.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || o === scr || o === led) return
      const mn = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? ''
      if (/gp21_LCD|W11_DISPLAY|kers_/i.test(mn)) o.visible = false })
    this.ok = true
  }
  /** loupe 2D : le canevas de l'écran affiché tel quel dans la page (net, même image que le volant 3D) */
  mountMirror(parent: HTMLElement, onTap: () => void) {
    if (this.cv.parentElement !== parent) parent.appendChild(this.cv)
    this.cv.onpointerdown = e => { e.stopPropagation(); onTap() }
  }
  setMirror(on: boolean) { this.mirrorOn = on; this.cv.classList.toggle('on', on); document.body.classList.toggle('swm', on) }
  say(m: string, sec = 2.5) { this.msg = m; this.msgT = sec }
  private font(w: number, px: number, mono = false) { this.g.font = `${w} ${px}px ${mono ? MONO : SANS}` }
  /** police réduite jusqu'à ce que le texte tienne dans maxW (jamais sous 60 % de la taille demandée) */
  private fit(text: string, w: number, px: number, maxW: number, mono = false) {
    let p = px; this.font(w, p, mono)
    while (p > px * 0.6 && this.g.measureText(text).width > maxW) { p -= 2; this.font(w, p, mono) }
  }
  private box(x: number, y: number, w: number, h: number, lbl: string, val: string, col = '#fff', size = 58, lblCol = '#9fb3c2') {
    const g = this.g
    g.fillStyle = '#0c1217'; g.fillRect(x, y, w, h)
    g.strokeStyle = '#26343e'; g.lineWidth = 3; g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3)
    g.fillStyle = lblCol; this.font(700, 26); g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(lbl, x + 14, y + 10)
    g.fillStyle = col; this.font(800, size, true); g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillText(val, x + w - 14, y + h - 14)
  }
  update(gm: Game, dt: number, visible: boolean) {
    if (!this.ok) return
    this.acc += dt; this.msgT = Math.max(0, this.msgT - dt)
    const initialGT = this.gt && !this.panels[0].visible
    if ((!visible && !this.mirrorOn && !initialGT) || this.acc < 1 / 20) return
    if (this.gt) {
      this.gt.draw(gm,this.page,this.msgT > 0 ? this.msg : '',this.g,this.lg,this.acc)
      this.acc = 0
      return
    }
    this.acc = 0
    for(const panel of this.panels)panel.visible=true
    const c = gm.car, se = gm.session, tm = se.timing, g = this.g
    const flag = se.flag
    // Two venue exports have no separate exit lenses. Mirror race control
    // in the existing wheel displays only during a committed pit visit.
    const pitLight=gm.pitCommit && gm.field && (gm.circuit.id==='monza' || gm.circuit.id==='silverstone')
      ? gm.field.ctrl.pitExitGreen() : null
    const pitColor=pitLight===null?'#141414':pitLight?'#19e04f':'#ff2a1f'
    // ---- LEDs
    const L = this.lg; L.clearRect(0, 0, 512, 48)
    const r = c.rpmVis, n = Math.max(0, Math.min(15, Math.round((r - 10500) / 1500 * 15))), flash = c.limiter && (performance.now() % 160 < 80)
    for (let i = 0; i < 15; i++) {
      L.fillStyle = flash ? '#3a8bff' : i < n ? (i < 5 ? '#19e04f' : i < 10 ? '#ff2a1f' : '#6a3cff') : '#141414'
      L.beginPath(); L.arc(96 + i * 22.5, 24, 8.5, 0, Math.PI * 2); L.fill()
    }
    const fc = FLAG_COL[flag], blink = flag !== 'none' && (performance.now() % 500 < 330)
    for (let k = 0; k < 3; k++) for (const x of [16 + k * 22, 496 - k * 22]) {
      L.fillStyle = flag==='none' ? pitColor : blink ? fc : '#141414'
      L.beginPath(); L.arc(x, 24, 8.5, 0, Math.PI * 2); L.fill()
    }
    this.ltex.needsUpdate = true
    // ---- écran
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H)
    let top = 12
    if (flag !== 'none' && flag !== 'green') {
      if (flag === 'chequered') { for (let i = 0; i < 32; i++) for (let j = 0; j < 3; j++) { g.fillStyle = (i + j) % 2 ? '#fff' : '#000'; g.fillRect(i * 32, j * 22, 32, 22) } g.fillStyle = '#000'; g.fillRect(300, 6, 424, 54) }
      else { g.fillStyle = fc; g.fillRect(0, 0, W, 66) }
      g.fillStyle = flag === 'chequered' ? '#fff' : '#000'; this.fit(FLAG_LABEL[flag].toUpperCase(), 900, 46, flag === 'chequered' ? 400 : W - 40); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(FLAG_LABEL[flag].toUpperCase(), W / 2, 34)
      top = 76
    }
    const kmh = Math.max(0, Math.round(c.forwardSpeed() * 3.6)), gear = c.gear === -1 ? 'R' : c.gear === 0 ? 'N' : String(c.gear)
    const d = tm.delta, dS = isNaN(d) ? '±-.--' : (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(2), dC = isNaN(d) ? '#8a9aa6' : d <= 0 ? '#19e04f' : '#ff3b30'
    const cmp = c.setup.compound, win = tyreWin(cmp)
    const life = this.life, F = gm.field
    if (this.page === 0) {
      // COURSE : rapport géant, vitesse ; gauche : delta, chrono, meilleur ; droite : position, mini-pneus
      const cw = 340, cx = W / 2
      g.fillStyle = c.limiter ? '#3a8bff' : '#fff'; this.font(900, 300, true); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(gear, cx, top + 300)
      this.font(800, 64, true); g.fillStyle = '#d7f3ff'; g.fillText(String(kmh), cx, top + 384); this.font(700, 26); g.fillStyle = '#8a9aa6'; g.fillText('KM/H', cx, top + 418)
      const bh = Math.floor((H - top - 92) / 3) - 8
      this.box(8, top, cw, bh, 'DELTA', dS, dC, 70)
      this.box(8, top + bh + 8, cw, bh, 'TOUR ' + (tm.laps.length + 1), tm.lapStart >= 0 ? fmt(tm.current).slice(0, -1) : '-:--.--', '#fff', 56)
      this.box(8, top + (bh + 8) * 2, cw, bh, 'MEILLEUR', tm.best ? fmt(tm.best.time).slice(0, -1) : '—', '#c78bff', 56)
      const x2 = W - cw - 8
      const pos = F ? 'P' + F.player.pos : '—', of = F ? '/' + F.cars.filter(o => !o.out).length : ''
      this.box(x2, top, cw, bh, F && F.kind === 'race' ? 'POSITION · TOUR ' + Math.min(F.laps, F.player.laps + 1) + '/' + F.laps : 'POSITION', pos + of, '#fff', 70)
      // mini-pneus : 2 × 2, fond = température, chiffre = usure
      const ty = top + bh + 8, th = bh * 2 + 8
      g.fillStyle = '#0c1217'; g.fillRect(x2, ty, cw, th); g.strokeStyle = '#26343e'; g.lineWidth = 3; g.strokeRect(x2 + 1.5, ty + 1.5, cw - 3, th - 3)
      g.fillStyle = tyreCompoundColor(cmp); this.font(800, 26); g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText('PNEUS ' + cmp + (life ? ' · ' + life.laps + ' T' : ''), x2 + 14, ty + 10)
      const tw = (cw - 42) / 2, tH = (th - 66) / 2
      for (let i = 0; i < 4; i++) {
        const t = c.wheels[i].tyre, xx = x2 + 14 + (i % 2) * (tw + 14), yy = ty + 50 + Math.floor(i / 2) * (tH + 8)
        g.fillStyle = tyreTempColour(effTemp(t), win[0], win[1]); g.fillRect(xx, yy, tw, tH)
        g.fillStyle = '#000'; this.font(900, Math.min(56, tH * 0.72), true); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(Math.min(100, Math.round(t.wear * 100)) + "%", xx + tw / 2, yy + tH / 2 + 2)
        if (t.flatSpot > 0.05 || t.puncture > 0) { g.strokeStyle = '#ff3b30'; g.lineWidth = 6; g.strokeRect(xx + 3, yy + 3, tw - 6, tH - 6) }
      }
      // bas : ERS (jauge pleine largeur), mode, DRS
      const soc = Math.max(0, Math.min(1, c.ers.soc / 4e6)), by = H - 76
      g.fillStyle = '#12202a'; g.fillRect(8, by, W - 16, 68); g.fillStyle = c.ers.mode === 'overtake' ? '#ff9f0a' : '#ffd23f'; g.fillRect(8, by, (W - 16) * soc, 68)
      g.fillStyle = soc > 0.18 ? '#000' : '#fff'; this.font(800, 34); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('ERS ' + (ERS_L[c.ers.mode] ?? '') + '  ' + Math.round(soc * 100) + '%', 22, by + 35)
      const tag = c.drsOpen ? 'DRS OUVERT' : c.drsAvailable ? 'DRS DISPO' : c.pitLim ? 'PIT LIM' : ''
      if(pitLight!==null){
        const status=(c.pitLim?'LIM 80 · ':'')+(pitLight?'SORTIE VERTE':'SORTIE ROUGE')
        g.fillStyle='#0c1217';g.fillRect(W-452,by+5,438,58)
        this.fit(status,800,34,410)
        g.textAlign='right';g.fillStyle=pitColor;g.fillText(status,W-28,by+35)
      }else if (tag) { g.textAlign = 'right'; g.fillStyle = c.drsOpen ? '#19e04f' : '#fff'; g.fillText(tag, W - 22, by + 35) }
    } else if (this.page === 1) {
      // PNEUS : 4 cases ; usure en très grand, température 3 zones (int / mil / ext), carcasse, pression, état
      const hh = Math.floor((H - top - 70) / 2) - 6, ww = W / 2 - 12
      for (let i = 0; i < 4; i++) {
        const w = c.wheels[i], t = w.tyre, x = (i % 2) * (ww + 8) + 8, y = top + Math.floor(i / 2) * (hh + 8)
        g.fillStyle = '#0c1217'; g.fillRect(x, y, ww, hh); g.strokeStyle = '#26343e'; g.lineWidth = 3; g.strokeRect(x + 1.5, y + 1.5, ww - 3, hh - 3)
        // 3 zones (intérieur côté châssis) en bandes verticales sur le bord extérieur de la case
        const z = w.left ? [t.zones[2], t.zones[1], t.zones[0]] : t.zones, zx = w.left ? x + 10 : x + ww - 70
        for (let k = 0; k < 3; k++) { g.fillStyle = tyreTempColour(z[k], win[0], win[1]); g.fillRect(zx + k * 20, y + 12, 17, hh - 24) }
        const tx = w.left ? x + 86 : x + 16
        g.fillStyle = tyreCompoundColor(cmp); this.font(800, 28); g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(WN[i] + ' · ' + cmp, tx, y + 12)
        g.fillStyle = tyreWearColour(t.wear); this.font(900, 92, true); g.textBaseline = 'alphabetic'; g.fillText(Math.min(100, Math.round(t.wear * 100)) + "%", tx, y + 128)
        g.fillStyle = '#fff'; this.font(800, 40, true); g.fillText(Math.round(t.temp) + '°', tx + 250, y + 120)
        g.fillStyle = '#b8cad6'; this.font(700, 26, true); g.fillText(Math.round(t.core) + '° ' + t.pressure.toFixed(1) + 'psi', tx, y + 168)
        const st: string[] = []
        if (t.puncture > 0) st.push('CREVÉ'); if (t.flatSpot > 0.03) st.push('PLAT ' + Math.round(t.flatSpot * 100)); if (t.graining > 0.04) st.push('GRAIN'); if (t.blister > 0.04) st.push('CLOQUES')
        if (t.pickup > 0.15) st.push('PICK-UP'); if (t.dirt > 0.15) st.push('SALE'); if (t.thermalDeg > 0.04) st.push('SURCHAUFFE')
        g.fillStyle = t.puncture > 0 ? '#ff3b30' : st.length ? '#ff9f0a' : '#5f7482'; this.font(800, 26); g.fillText(st.length ? st.slice(0, 2).join(' · ') : 'OK', tx, y + hh - 14)
      }
      // bas : tours sur le train, usure au dernier tour, falaise prévue
      const by = H - 60
      const ltc = life ? life.lapsToCliff(c) : NaN, worst = life?.worstWear ?? 0
      const cliffS = worst >= CLIFF ? 'FALAISE ATTEINTE' : isNaN(ltc) ? 'FALAISE : MESURE AU 1er TOUR' : 'FALAISE ≈ ' + Math.max(0, ltc).toFixed(ltc < 3 ? 1 : 0) + ' T'
      const dl = life ? Math.max(...life.lastDelta) * 100 : 0
      const line = `${life ? life.laps : 0} T SUR LE TRAIN · ${life && life.laps ? '−' + dl.toFixed(1) + '%/T · ' : ''}${cliffS}`
      g.fillStyle = worst >= CLIFF ? '#ff3b30' : ltc < 3 ? '#ff9f0a' : '#d7f3ff'; this.fit(line, 800, 34, W - 32); g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillText(line, W / 2, by + 26)
    } else if (this.page === 3) {
      // CHÂSSIS • mesures instantanées de la plate-forme et des 4 roues.
      const p=c.platform, bw=W/2-12, bh=Math.floor((H-top-80)/3)-8
      const mm=(x:number)=>(x*1000).toFixed(1)
      const load=(x:number)=>(x/1000).toFixed(2)
      this.box(8, top, bw, bh, 'HAUTEUR AV · MM', mm(p.front),p.front<.003?'#ff9f0a':'#fff')
      this.box(W/2+4, top, bw, bh, 'HAUTEUR AR · MM', mm(p.rear),p.rear<.03?'#ff9f0a':'#fff')
      this.box(8, top+bh+8, bw, bh, 'CHARGE AV · %', (p.frontShare*100).toFixed(1))
      this.box(W/2+4, top+bh+8, bw, bh, 'APPUI · kN', load(c.downforce),'#00f0d8')
      this.box(8, top+2*(bh+8), bw, bh, 'TRANSFERT AV · kN', load(p.transferF))
      this.box(W/2+4, top+2*(bh+8), bw, bh, 'TRANSFERT AR · kN', load(p.transferR))
      g.fillStyle=p.separation>.2?'#ff9f0a':'#b8cad6'; this.font(800, 28);g.textAlign='center';g.textBaseline='middle'
      g.fillText('− GAUCHE   /   + DROITE      ·      DÉCROCHAGE FOND '+Math.round(p.separation*100)+' %',W/2,H-34)
    } else {
      // ÉNERGIE / RÉGLAGES
      const bw = W / 2 - 12, bh = Math.floor((H - top - 80) / 3) - 8
      this.box(8, top, bw, bh, 'BBAL %', (c.setup.brakeBias * 100).toFixed(2)); this.box(W / 2 + 4, top, bw, bh, 'MOTEUR', ENG_L[c.setup.engineMode] ?? c.setup.engineMode, '#fff', 50)
      this.box(8, top + bh + 8, bw, bh, 'DIFF IN / OUT · %', Math.round(c.setup.diffOff * 100) + ' / ' + Math.round(c.setup.diffOn * 100)); this.box(W / 2 + 4, top + bh + 8, bw, bh, 'ERS', ERS_L[c.ers.mode] ?? '', '#ffd23f', 50)
      this.box(8, top + (bh + 8) * 2, bw, bh, 'FUEL KG', c.fuel.toFixed(1)); this.box(W / 2 + 4, top + (bh + 8) * 2, bw, bh, 'SOC MJ', (c.ers.soc / 1e6).toFixed(2), '#ffd23f')
      const dm = c.damage; g.fillStyle = dm.total > 0.05 ? '#ff9f0a' : '#5f7482'; this.font(800, 30); g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillText(dm.total > 0.05 ? `DÉGÂTS AV ${Math.round(dm.frontWing * 100)}% · AR ${Math.round(dm.rearWing * 100)}% · FOND ${Math.round(dm.floor * 100)}%` : `TC ${c.setup.tc} · PATIN ${c.plankWear.toFixed(1)} MM · EAU ${Math.round(c.waterT)}°`, W / 2, H - 34)
    }
    if (this.msgT > 0) { g.fillStyle = 'rgba(0,0,0,.88)'; g.fillRect(60, H / 2 - 70, W - 120, 140); g.strokeStyle = '#00d2be'; g.lineWidth = 6; g.strokeRect(60, H / 2 - 70, W - 120, 140)
      g.fillStyle = '#00f0d8'; this.fit(this.msg, 900, 64, W - 160); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(this.msg, W / 2, H / 2 + 4) }
    this.tex.needsUpdate = true
  }
}
