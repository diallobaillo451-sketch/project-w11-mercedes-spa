import { haptics } from '../controls/haptics.ts'
import { profileLabels } from '../quality/quality.ts'
/** Panneaux « Réglages voiture », « Options », « À propos » : construits à partir de descripteurs. */
import type { Settings } from './settings.ts'
import { leger, setLeger } from '../diag.ts'
import { QUALITY, detectDevice, defaultQuality, type QualityName } from '../quality/quality.ts'
import { CAM_LABEL, CAM_ORDER } from '../render/cameras.ts'

type Field =
  | { kind: 'seg'; label: string; hint?: string; opts: [string, string][]; get: () => string; set: (v: string) => void; full?: boolean }
  | { kind: 'range'; label: string; hint?: string; min: number; max: number; step: number; fmt: (v: number) => string; get: () => number; set: (v: number) => void }
  | { kind: 'button'; label: string; hint?: string; text: string; act: () => void }
  | { kind: 'html'; html: string }

function render(body: HTMLElement, fields: Field[], onChange: () => void) {
  body.innerHTML = ''
  for (const f of fields) {
    const el = document.createElement('div')
    if (f.kind === 'html') { el.className = 'about'; el.innerHTML = f.html; body.appendChild(el); continue }
    el.className = 'f' + ((f.kind === 'seg' && f.full) ? ' full' : '')
    const lab = document.createElement('label'); lab.textContent = f.label; el.appendChild(lab)
    if (f.kind === 'seg') {
      const seg = document.createElement('div'); seg.className = 'seg'
      for (const [v, t] of f.opts) {
        const b = document.createElement('button'); b.textContent = t; b.dataset.v = v
        if (f.get() === v) b.classList.add('on')
        b.addEventListener('click', () => { f.set(v); seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); onChange() })
        seg.appendChild(b)
      }
      el.appendChild(seg)
    } else if (f.kind === 'range') {
      const val = document.createElement('b'); val.textContent = f.fmt(f.get()); lab.appendChild(val)
      const r = document.createElement('input'); r.type = 'range'; r.min = String(f.min); r.max = String(f.max); r.step = String(f.step); r.value = String(f.get())
      const fill = () => r.style.setProperty('--p', ((Number(r.value) - f.min) / (f.max - f.min) * 100).toFixed(1) + '%')
      fill()
      r.addEventListener('input', () => { f.set(Number(r.value)); val.textContent = f.fmt(Number(r.value)); fill(); onChange() })
      el.appendChild(r)
    } else if (f.kind === 'button') {
      const b = document.createElement('button'); b.className = 'btn small'; b.textContent = f.text
      b.addEventListener('click', () => f.act()); el.appendChild(b)
    }
    if ('hint' in f && f.hint) { const s = document.createElement('small'); s.textContent = f.hint; el.appendChild(s) }
    body.appendChild(el)
  }
}
const pct = (v: number) => String(+(v * 100).toFixed(2)).replace('.', ',') + ' %'
const yesNo: [string, string][] = [['1', 'Oui'], ['0', 'Non']]

export function setupPanel(body: HTMLElement, s: Settings, onChange: () => void, cockpit=false) {
  const S = s.setup
  const controls:Field[] = [
    { kind: 'range', label: 'Répartition de freinage (AV)', hint: 'Vers l’avant : plus stable, mais tourne moins au freinage', min: 0.50, max: 0.65, step: 0.0025, fmt: pct, get: () => S.brakeBias, set: v => { S.brakeBias = v } },
    { kind: 'range', label: 'Différentiel à l’accélération', hint: 'Plus haut : plus de motricité, tourne moins', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + ' %', get: () => S.diffOn, set: v => { S.diffOn = v } },
    { kind: 'range', label: 'Différentiel au freinage', hint: 'Plus haut : plus stable au freinage', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + ' %', get: () => S.diffOff, set: v => { S.diffOff = v } },
    { kind: 'seg', label: 'Mode moteur', opts: [['quali', 'Qualif'], ['race', 'Course'], ['save', 'Économie']], get: () => S.engineMode, set: v => { S.engineMode = v as typeof S.engineMode } },
    { kind: 'seg', label: 'Mode ERS', opts: [['hotlap', 'Hotlap'], ['overtake', 'Dépass.'], ['balanced', 'Équilibré'], ['charge', 'Recharge']], get: () => s.ersMode, set: v => { s.ersMode = v as typeof s.ersMode } },
  ]
  if(cockpit) {
    controls.push({kind:'html',html:'<small>Les réglages mécaniques sont verrouillés en piste. Pour changer de pneus, rentre aux stands.</small>'})
  } else controls.push(
    { kind: 'seg', label: 'Météo', hint: 'Du sec au déluge. La piste sèche ou se mouille petit à petit.', opts: [['dry', 'Sec'], ['damp', 'Humide'], ['wet', 'Pluie'], ['rain', 'Forte pluie'], ['deluge', 'Déluge']], get: () => s.weather, set: v => { s.weather = v as typeof s.weather } },
    { kind: 'seg', label: 'Pneus Pirelli 2020', hint: 'C1 le plus dur, C5 le plus tendre. I : intermédiaire, W : pluie. Changer = pneus neufs.', opts: [['C1', 'C1'], ['C2', 'C2'], ['C3', 'C3'], ['C4', 'C4'], ['C5', 'C5'], ['I', 'Inter'], ['W', 'Pluie']], get: () => S.compound, set: v => { S.compound = v as typeof S.compound } },
    { kind: 'range', label: 'Chauffe-pneus avant', hint: 'Maximum : 100 °C à l’avant, 80 °C à l’arrière', min: 50, max: 100, step: 5, fmt: v => v + ' °C', get: () => s.blanketF, set: v => { s.blanketF = v } },
    { kind: 'range', label: 'Chauffe-pneus arrière', min: 50, max: 80, step: 5, fmt: v => v + ' °C', get: () => s.blanketR, set: v => { s.blanketR = v } },
    ...s.profile.car === 'w11' ? [{ kind: 'seg', label: 'DAS · Mercedes W11', hint: 'Tirer le volant en ligne droite réduit l’ouverture des roues avant.', opts: yesNo, get: () => S.dasEnabled ? '1' : '0', set: v => { S.dasEnabled = v === '1' } } satisfies Field] : [],
    { kind: 'seg', label: 'DRS', hint: 'S’ouvre seulement dans les zones prévues', opts: [['manual', 'Manuel'], ['auto', 'Auto'], ['off', 'Désactivé']], get: () => !S.drsAllowed ? 'off' : s.autoDrs ? 'auto' : 'manual', set: v => { S.drsAllowed = v !== 'off'; s.autoDrs = v === 'auto' } },
  )
  render(body,controls,onChange)
}
type ControlActions = {
  direction: (gyro: boolean) => Promise<boolean>
  calibrate: () => void
  gyroState: () => string
  gyroReady: () => boolean
  diag: () => void
}

function drivingControls(body: HTMLElement, s: Settings, onChange: () => void, h: ControlActions) {
  function card(title: string, id: string, a: string, b: string, action: string) {
    const box = document.createElement('div')
    box.className = 'f driving'
    box.innerHTML = `<label>${title}<button class="btn small" id="${id}">${action}</button></label>
      <div class="seg"><button>${a}</button><button>${b}</button></div><small role="status"></small>`
    const [button, left, right] = box.querySelectorAll('button')
    const hint = box.querySelector('small')!
    function sync(active: boolean, text: string) {
      left.classList.toggle('on', !active)
      right.classList.toggle('on', active)
      left.setAttribute('aria-pressed', String(!active))
      right.setAttribute('aria-pressed', String(active))
      button.disabled = !active
      hint.textContent = text
    }
    return { box, button, left, right, sync }
  }
  const gyro = card('Direction', 'gyroCenter', 'Tactile', 'Gyroscope', 'Recentrer')
  gyro.left.dataset.v = 'touch'
  gyro.right.dataset.v = 'gyro'
  const syncGyro = () => gyro.sync(h.gyroReady(), h.gyroState())
  gyro.left.onclick = () => { void h.direction(false); syncGyro() }
  gyro.right.onclick = async () => {
    gyro.sync(false, 'Tiens le téléphone droit pendant la détection…')
    const ok = await h.direction(true)
    gyro.sync(h.gyroReady(), ok ? h.gyroState() : h.gyroState() + ' · Direction tactile')
  }
  gyro.button.onclick = () => {
    h.calibrate()
    gyro.sync(true, 'Position droite enregistrée')
    haptics.menuTap()
  }
  syncGyro()
  const feel = card('Vibrations', 'hapticTest', 'Non', 'Oui', 'Tester')
  const syncFeel = () => feel.sync(s.haptics, haptics.device)
  feel.left.onclick = () => { s.haptics = false; onChange(); syncFeel() }
  feel.right.onclick = () => { s.haptics = true; onChange(); haptics.menuTap(); syncFeel() }
  feel.button.onclick = () => { haptics.test(); syncFeel() }
  syncFeel()
  body.prepend(gyro.box, feel.box)
}

export function optionsPanel(body: HTMLElement, s: Settings, onChange: () => void, h: ControlActions) {
  const S = s.setup, I = s.input
  render(body, [
    { kind: 'range', label: 'Force des vibrations', min: .1, max: 1, step: .05, fmt: v => Math.round(v * 100) + ' %', get: () => s.hapticGain, set: v => { s.hapticGain = v } },
    { kind: 'range', label: 'Vibrations du moteur', hint: 'À zéro, tu gardes la boîte, la piste et les chocs.', min: 0, max: 1, step: .05, fmt: v => Math.round(v * 100) + ' %', get: () => s.hapticMotor, set: v => { s.hapticMotor = v } },
    { kind: 'range', label: 'Inclinaison maximale', min: 15, max: 60, step: 1, fmt: v => v + '°', get: () => I.gyroRange, set: v => { I.gyroRange = v } },
    { kind: 'range', label: 'Zone neutre', min: 0, max: 0.15, step: 0.01, fmt: v => Math.round(v * 100) + ' %', get: () => I.deadzone, set: v => { I.deadzone = v } },
    { kind: 'range', label: 'Douceur de direction', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + ' %', get: () => I.smoothing, set: v => { I.smoothing = v } },
    { kind: 'range', label: 'Sensibilité au centre', min: 1, max: 2.2, step: 0.05, fmt: v => v.toFixed(2), get: () => I.linearity, set: v => { I.linearity = v } },
    { kind: 'seg', label: 'Inverser la direction', opts: yesNo, get: () => I.invert ? '1' : '0', set: v => { I.invert = v === '1' } },
    { kind: 'seg', label: 'Graphismes (le jeu redémarre)', hint: `Appareil : ${detectDevice().model} · conseillé : ${profileLabels[defaultQuality()]}. Cibles de 60 i/s en Fluide et Course, 30 en Qualité et Ultra.`, full: true, opts: (Object.keys(QUALITY) as QualityName[]).map(k => [k, profileLabels[k]] as [string, string]), get: () => s.quality, set: v => { s.quality = v as QualityName } },
    { kind: 'seg', label: 'Cadence cible', hint: '120 i/s devient disponible lorsque le navigateur fournit durablement 120 rafraîchissements par seconde.', opts: [['auto', 'Auto'], ['30', '30'], ['60', '60'], ['120', '120']], get: () => String(s.frameRate), set: v => { s.frameRate = v === 'auto' ? 'auto' : Number(v) as 30 | 60 | 120 } },
    { kind: 'seg', label: 'Résolution (le jeu redémarre)', hint: 'Auto adapte la définition au profil et à l’écran.', full: true, opts: [['auto', 'Auto'], ['720', '720p'], ['1080', '1080p'], ['1440', '2K · 1440p']], get: () => s.res ?? 'auto', set: v => { s.res = v as Settings['res'] } },
    { kind: 'seg', label: 'Mode allégé (v41)', hint: 'Recommandé si la course plante sur iPhone : moins de mémoire graphique (voitures IA simplifiées, textures réduites). Le jeu redémarre.', opts: yesNo, get: () => leger() ? '1' : '0', set: v => { if ((v === '1') !== leger()) { setLeger(v === '1'); setTimeout(() => location.reload(), 300) } } },
    { kind: 'seg', label: 'Qualité automatique', hint: 'Si le jeu ralentit, les effets baissent un peu pour rester fluide.', opts: yesNo, get: () => s.adaptive ? '1' : '0', set: v => { s.adaptive = v === '1' } },
    { kind: 'seg', label: 'Afficher les i/s', opts: yesNo, get: () => s.perf ? '1' : '0', set: v => { s.perf = v === '1' } },
    s.profile.car === 'gt296'
      ? { kind: 'seg', label: 'Loupe des instruments GT3', hint: 'Ajoute une copie lisible sous le tableau de bord. Pour afficher les pneus, touche la loupe ou utilise Volant → PAGE.', opts: yesNo, get: () => s.gtMagnifier ? '1' : '0', set: v => { s.gtMagnifier = v === '1' } }
      : { kind: 'seg', label: 'Grand écran du volant', hint: 'L’écran du volant en grand, en bas. Touche-le pour changer de page.', opts: yesNo, get: () => s.wheelMirror ? '1' : '0', set: v => { s.wheelMirror = v === '1' } },
    ...(s.profile.car === 'gt296' ? [{
      kind: 'seg', label: 'Écran gauche GT3', full: true,
      hint: 'En cockpit, choisis les températures de frein ou la caméra arrière. La caméra + actualise l’image à chaque trame et demande davantage de puissance.',
      opts: [['off', 'Freins'], ['low', 'Caméra'], ['high', 'Caméra +']],
      get: () => s.mirrors, set: v => { s.mirrors = v as Settings['mirrors'] },
    } satisfies Field] : []),
    { kind: 'seg', label: 'Boîte', opts: [['1', 'Automatique'], ['0', 'Manuelle']], get: () => S.autoGear ? '1' : '0', set: v => { S.autoGear = v === '1' } },
    { kind: 'seg', label: 'Antipatinage', opts: [['0', 'Off'], ['1', 'Moyen'], ['2', 'Fort']], get: () => String(S.tc), set: v => { S.tc = Number(v) } },
    { kind: 'seg', label: 'ABS', opts: [['1', 'Oui'], ['0', 'Non']], get: () => S.abs ? '1' : '0', set: v => { S.abs = v === '1' } },
    { kind: 'seg', label: 'Aide direction', opts: [['0', 'Off'], ['1', 'Moyenne'], ['2', 'Forte']], get: () => String(S.steerAssist), set: v => { S.steerAssist = Number(v) } },
    { kind: 'range', label: 'Aide stabilité', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + ' %', get: () => S.stability, set: v => { S.stability = v } },
    { kind: 'seg', label: 'Caméra par défaut', opts: CAM_ORDER.map(c => [c, CAM_LABEL[c]] as [string, string]), get: () => s.camera, set: v => { s.camera = v as typeof s.camera }, full: true },
    { kind: 'seg', label: 'Dégâts', hint: 'Une voiture abîmée le reste jusqu’aux stands.', opts: [['off', 'Désactivés'], ['visual', 'Visuels'], ['real', 'Réalistes']], get: () => s.damage, set: v => { s.damage = v as typeof s.damage } },
    { kind: 'seg', label: 'Radio de l’ingénieur', opts: yesNo, get: () => s.radio ? '1' : '0', set: v => { s.radio = v === '1' } },
    { kind: 'range', label: 'Volume radio', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + ' %', get: () => s.radioVol, set: v => { s.radioVol = v } },
    { kind: 'range', label: 'Volume moteur', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + ' %', get: () => s.volume, set: v => { s.volume = v } },
    { kind: 'seg', label: 'Musique du menu', opts: yesNo, get: () => s.music ? '1' : '0', set: v => { s.music = v === '1' } },
    { kind: 'range', label: 'Volume musique', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + ' %', get: () => s.musicVol, set: v => { s.musicVol = v } },
    { kind: 'range', label: 'Effet de vitesse', hint: 'Tremblements et flou à haute vitesse (0 = aucun)', min: 0, max: 1, step: 0.1, fmt: v => Math.round(v * 100) + ' %', get: () => s.tcamFx ?? 0.6, set: v => { s.tcamFx = v } },
    { kind: 'button', label: 'Diagnostic', hint: 'Performances, incidents et export du relevé', text: 'Ouvrir', act: () => h.diag() },
  ], onChange)
  drivingControls(body, s, onChange, h)
}
export function aboutPanel(body: HTMLElement) {
  render(body, [{ kind: 'html', html: `
<b>Grand Prix 2020</b> · Jeu de fan indépendant, sans affiliation avec la FIA, la Formule 1, les écuries ou les circuits.<br>
<a href="./race78/credits.html" target="_blank" rel="noopener">Photographies des circuits et licences</a><br>
<b>Commandes</b> : pédale droite = gaz, pédale gauche = frein (plus le doigt est haut, plus l’appui est fort). Direction : glisser à gauche de l’écran, ou gyroscope (Options). DRS dans les zones (voyant vert), DAS = maintenir. Ordinateur : flèches/WASD, Espace frein, E/Q rapports, F DRS, C caméra, R remise en piste, Échap pause.<br>
<b>Physique</b> : maison, calculée 240 fois par seconde (pneus, suspension, aéro, hybride). Les chiffres exacts de la W11 ne sont pas publics : certains sont estimés.<br>
<b>Éclairage</b> : lumière en temps réel et lumière précalculée.<br>
<b>Son</b> : boucles moteur et musique de menu dérivées d’enregistrements fournis par l’utilisateur — <u>droits d’auteur à confirmer</u>. Les autres sons sont synthétisés. La musique ne se lance qu’après le premier toucher, et se tait en piste.<br>
<b>GT3</b> : Ferrari 296 GT3 (essais libres, contre-la-montre, démonstration). Modèle 3D « Ferrari 296 GT3 | www.vecarz.com » par vecarz (Sketchfab), licence <u>CC BY-NC 4.0</u> — attribution obligatoire, <u>usage non commercial uniquement</u> ; livrée et marques appartiennent à leurs propriétaires. Physique : classe GT du même modèle (moteur V6 twin-turbo à courbe de couple, boîte séquentielle 6 rapports, sans DRS ni ERS) — valeurs estimées (E), dimensions mesurées sur le modèle.<br>
<b>Son GT</b> : synthèse Web Audio du V6 biturbo, pilotée par la simulation. Ancien moteur « Engine_Sim » de YigitSalihEmecen, licence MIT — github.com/YigitSalihEmecen/Engine_Sim.<br>
<b>iPhone</b> : Safari ne permet pas de verrouiller l’orientation ; pour le plein écran, « Partager → Sur l’écran d’accueil ». Le bouton silencieux de l’iPhone coupe le son Web Audio. Le gyroscope demande une autorisation.` }], () => {})
}
