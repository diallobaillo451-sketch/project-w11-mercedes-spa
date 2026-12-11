/** Point d'entrée : chargement, menus, boucle de jeu (physique 240 Hz → rendu interpolé → audio). */
import { PitBoard } from './render/pitBoard.ts'
import './ui/style.css'
import './ui/apple.css'
import './ui/apple8.css'
import './ui/visor.css'
import * as THREE from 'three'
import { TrackSurface } from './track/surface.ts'
import { cleanTrackBarriers, drivableBlockers, Barriers } from './track/barriers.ts'
import { Tunnel } from './track/tunnel.ts'
import { Pitlane, type PitlaneData } from './track/pitlane.ts'
import { Game } from './core/game.ts'
import { CIRCUIT, CIRCUITS, CIRCUIT_GP_CODE, isCircuitEnabled, rememberCircuit, switchCircuit, trackForGrandPrix, type Circuit, type CircuitId } from './core/circuit.ts'
import { Renderer } from './render/renderer.ts'
import { CAM_LABEL, CAM_ORDER, REPLAY_CAMS, type CamMode } from './render/cameras.ts'
import { ReplayRec } from './replay/recorder.ts'
import { titleCard, finishClassification, replayBar, type ReplayUi } from './ui/broadcast.ts'
import { Input } from './controls/input.ts'
import { CrowdAudio } from './audio/crowdAudio.ts'
import { AudioEngine, type AudioFrame } from './audio/audio.ts'
import type { RaceSim } from './race/sim.ts'
import { TvOverlay } from './ui/tvOverlay.ts'
const tvOverlay = new TvOverlay()
import { MenuMusic } from './audio/menuMusic.ts'
import { AdaptiveResolution, detectDevice, type QualityName } from './quality/quality.ts'
import { FramePacer } from './quality/pacer.ts'
import { loadSettings, saveSettings } from './ui/settings.ts'
import { aboutPanel, optionsPanel, setupPanel } from './ui/panels.ts'
import { Hud } from './ui/hud.ts'
import { WheelDisplay } from './ui/wheel.ts'
import { TyreLife } from './race/tyreLife.ts'
import { FLAG_LABEL } from './core/session.ts'
import { fmt } from './timing/timing.ts'
import { Radio } from './audio/radio.ts'
import { assessLap, assessSector, punctureGuidance, redFlagGuidance, wheelLocation } from './audio/radio-intelligence.ts'
import { diag, dlog, derr, decideSafe, watchdog, bootDone, fatal, reloadSafe, gpuLost } from './diag.ts'
import { diagPanel } from './ui/diagPanel.ts'
import type { SessionKind } from './core/session.ts'
import { Menu } from './ui/menu.ts'
import { Garage, showResults } from './ui/garage.ts'
import { driverById, carOfTeam, TEAMS, teamAccent } from './data/drivers.ts'
import { applyCarPhysics, CARS2020, isGT } from './physics/cars2020.ts'
import { aiEngineState } from './race/aiEngineState.ts'
import { Weekend, WK_LABEL, WK_SHORT, WK_ORDER, newTelemetry, sampleTelemetry, sessionKind, sessionMinutes, type SessionResult, type Telemetry, type WkSessionId, type WeekendPlan } from './core/weekend.ts'
import { fmtClock } from './ui/kit.ts'
import { FieldView } from './render/fieldView.ts'
import type { CarSpray } from './render/carSpray.ts'
import { wetU } from './render/weatherfx.ts'
import { setCarWetness } from './render/livery.ts'
import { MarshalCrew } from './render/marshalCrew.ts'
import { loadSpaPits, openGarageDoors, openDoorList, resetSpaPits, updateGarageAnims } from './render/pitYard.ts'
import { loadPitDress, pitDressTile, resetPitDress, probePitWall } from './render/pitDress.ts'
import { TyrePick } from './ui/tyrePick.ts'
import { wxParams } from './physics/weatherDyn.ts'
let tyrePick: TyrePick | null = null
import { readPitAnchors } from './render/anchors.ts'
import { PitScreens } from './render/pitScreens.ts'
import { PitCrews, computeFrames, crewLift, crewWheelsOff, type GFrame } from './render/pitCrew.ts'
import { GarageDress, garageShells, setGarageCuts, cutGarageFronts, resetGarageCuts } from './render/garageDress.ts'
import { PIT_CREW } from './race/data.ts'
import { collectWheels } from './render/wheelRig.ts'
import { syncRaceSkipButton, wireSkipButton } from './ui/skip.ts'
import { Engineer } from './race/engineer.ts'
import { award, careerCalendar, careerTrack, leaders, loadCareer, newCareer, playerPos, resolveCareerConditions, rollEvents, rollWeather, saveCareer, Rng as CareerRng, type CareerState } from './core/career.ts'
import { Tower } from './ui/tower.ts'
import { updateTimeTowers, resetTimeTowers } from './render/timeTower.ts'
import { Session } from './core/session.ts'
import { excludedFor, approxSession, rankByLapTime, startingGrid } from './core/quali.ts'
import { fmtT } from './race/control.ts'
import { clearTrackLoadingMap, drawTrackLoadingMap } from './ui/trackLoadingMap.ts'

const $ = (id: string) => document.getElementById(id)!
const show = (id: string, on: boolean) => { $(id).hidden = !on }
const params = new URLSearchParams(location.search)
const preserveProfileCircuit = params.has('careerAuto') || params.has('careerReturn') || params.has('careerCircuit')
const settings = loadSettings()
let activeCircuit: Circuit = CIRCUIT
if (!preserveProfileCircuit && trackForGrandPrix(settings.profile.circuit) !== CIRCUIT.id) settings.profile.circuit = CIRCUIT_GP_CODE[CIRCUIT.id]
document.title = 'PROJECT W11 — ' + CIRCUIT.name
const brandSub = document.getElementById('brandSub'); if (brandSub) brandSub.textContent = 'Mercedes-AMG F1 W11 EQ Performance · ' + CIRCUIT.name
let game: Game, ren: Renderer
const input = new Input(settings.input)
const audio = new AudioEngine()
// public des tribunes : réactions seulement pour les moments qui le méritent, et seulement près d'une tribune (crowdAudio.ts)
/** temps fort : son (audio) + public qui se lève et agite les bras (crowd.ts) */
function fansCheer(k: number, dur: number) { audio.cheer(k, dur); ren?.crowd?.cheer(k, dur) }
const crowdSt = { phase: '', leader: '', ppos: 99, goT: -1 }
function crowdTick(inside: boolean, dt: number) {
  const C = audio.crowd!, F = game.field, lis = aFrame.lis!
  const ph = F ? F.ctrl.phase : 'session'
  C.update(lis, inside, ph, dt)
  if (!F || !C.count) { crowdSt.phase = ph; return }
  const ord = F.ordered(), ld = ord[0], me = F.player
  if (ph === 'racing' && (crowdSt.phase === 'lights' || crowdSt.phase === 'resume')) { C.react('start', me.wx, me.wz, lis); crowdSt.goT = F.t }
  if (ph === 'racing' && crowdSt.goT >= 0 && F.t - crowdSt.goT > 8) {
    if (ld && crowdSt.leader && ld.id !== crowdSt.leader && C.nearestStand(ld.wx, ld.wz) < 160) C.react('overtake', ld.wx, ld.wz, lis, 160, 1)
    if (me.pos < crowdSt.ppos && me.pos <= 3 && C.nearestStand(me.wx, me.wz) < 160) C.react('overtake', me.wx, me.wz, lis, 160, 0.8)
  }
  if (ph === 'chequered' && crowdSt.phase !== 'chequered' && ld) { C.react('finish', ld.wx, ld.wz, lis, 450); setTimeout(() => audio.crowd?.react('applause', ld.wx, ld.wz, aFrame.lis!, 450, 0.8), 2600) }
  crowdSt.phase = ph; crowdSt.leader = ld?.id ?? ''; crowdSt.ppos = me.pos
}
const menuMusic = new MenuMusic()
const adapt = new AdaptiveResolution()
let hud: Hud
/** lot 8 C : plateau IA (rendu), tour de chronométrage, postes des commissaires (marshals.json de New Bot) */
/** DOK-7 : mécaniciens des arrêts (render/pitCrew.ts) */
let pitCrews: PitCrews | null = null, crewSim: unknown = null, crewFrameT = 0, spaGarages: { team: string; frame?: { pos: number[]; yaw: number } }[] | null = null
let playerWheels: THREE.Object3D[] = [], playerWheelsOf: THREE.Object3D | null = null
function ensureCrews() {
  if (pitCrews || !fview || !PitCrews.enabled()) return
  const pc = new PitCrews(ren); pitCrews = pc; crewSim = null; ren.scene.add(pc.group)
  spaGarages = null
  if (activeCircuit.spaPits) void fetch('./assets/spa_pits/pits.json').then(r => r.ok ? r.json() : null).then(j => { spaGarages = j?.garages ?? null; crewSim = null }).catch(() => {})
  pc.load().catch(e => { dlog('mécaniciens : ' + (e as Error).message); if (pitCrews === pc) { pc.dispose(); pitCrews = null } })
}
function resetCrews() { pitCrews?.dispose(); pitCrews = null; crewSim = null; playerWheels = []; playerWheelsOf = null }
let fview: FieldView | null = null, tower: Tower | null = null, marshals: unknown = null, ffPending = 0, crew: MarshalCrew | null = null
const pushAiSpray = (s: CarSpray) => { fview?.pushSpray(s, game.env) } // callback stable : pas d’allocation par image
let screens: PitScreens | null = null
let engineer: Engineer | null = null
let career: CareerState | null = null
let careerEvents: string[] = []
let careerFired = ''
const specTarget = new THREE.Object3D()
let wheel: WheelDisplay | null = null
/** suivi du train de pneus du joueur, partagé HUD / volant / ingénieur */
const tyreLife = new TyreLife()
let lifeLapSeen = -1
function makeWheel() {
  wheel = ren.rig ? new WheelDisplay(ren.rig.root) : null
  if (!wheel) return
  wheel.life = tyreLife
  wheel.mountMirror($('hud'), () => { if (!wheel) return; wheel.page = (wheel.page + 1) % wheel.pages; wheel.say(['COURSE', 'PNEUS', 'ÉNERGIE'][wheel.page], 0.8); audio.beep(1100) })
  wheel.setMirror(settings.wheelMirror)
}
const ws = { pitLim: false, ot: false, otT: 0, prevErs: 'hotlap' as string }
type Screen = 'boot' | 'menu' | 'drive' | 'pause' | 'garage' | 'results'
let screen: Screen = 'boot'
let transitioning = false, rendererKtx = false
let mode: SessionKind | 'demo' = 'demo'
decideSafe(params)

let lastLabel = ''
let bootProgressValue = 0
let bootMapTrack: TrackSurface | null = null
function setBootMessage(text: string) {
  const msg = document.getElementById('bootMsg') ?? document.getElementById('bootText')
  if (msg) msg.textContent = text
}
function setBootMap(track: TrackSurface | null) {
  bootMapTrack = track
  const canvas = document.getElementById('bootMap') as HTMLCanvasElement | null
  if (!canvas) return
  if (track) drawTrackLoadingMap(canvas, track)
  if (track) bootStats(activeCircuit, track)
  else clearTrackLoadingMap(canvas)
}
const BOOT_TIPS = [
  'Astuce · sous la pluie, change de pneus en passant aux stands',
  'Astuce · après la course, revois-la sous six angles, dont la vue casque',
  'Astuce · avec « DRS auto », l’aileron s’ouvre tout seul en ligne droite',
  'Astuce · freine droit, relâche en entrant dans le virage : l’arrière reste en place',
]
let bootTipT = 0
function bootTipCycle() { const e = document.getElementById('bootTip'); if (!e) return; const i = Math.floor(performance.now() / 4500) % BOOT_TIPS.length; if (e.dataset.i !== String(i)) { e.dataset.i = String(i); e.classList.remove('on'); void e.offsetWidth; e.textContent = BOOT_TIPS[i]; e.classList.add('on') } }
function bootStats(circuit: Circuit, track: TrackSurface | null) {
  const r = careerCalendar().find(c => c.trackId === circuit.id)
  const km = track ? track.length / 1000 : r?.km
  $('bsLen').textContent = km ? km.toFixed(3).replace('.', ',') + ' km' : '—'
  $('bsLaps').textContent = r ? String(r.laps) : '—'
  $('bsGp').textContent = r ? r.gp : '—'
  $('bootStats').hidden = !km && !r
}
function resetBootScreen(circuit: Circuit) {
  bootProgressValue = 0; lastLabel = ''
  $('bootCircuitName').textContent = circuit.name
  $('bootCircuitCode').textContent = circuit.id.replace(/-/g, ' ').toUpperCase()
  $('bootCircuitSub').textContent = 'Le circuit arrive'
  { const im = $('bootShot') as HTMLImageElement; im.classList.remove('on'); im.onload = () => im.classList.add('on'); im.onerror = () => im.classList.remove('on'); im.src = './shots/' + circuit.id + '.webp' }
  $('bootLoadingZone').setAttribute('aria-busy', 'true')
  const progress = $('bootBar') as HTMLProgressElement
  progress.value = 0; progress.setAttribute('aria-valuenow', '0')
  $('bootPercent').textContent = '0%'
  setBootMessage('Chargement du circuit…')
  setBootMap(null)
  bootStats(circuit, null)
  if (!bootTipT) bootTipT = window.setInterval(() => { if ($('boot').hidden) { clearInterval(bootTipT); bootTipT = 0 } else bootTipCycle() }, 500)
  bootTipCycle()
}
window.addEventListener('resize', () => { if (bootMapTrack) drawTrackLoadingMap($('bootMap') as HTMLCanvasElement, bootMapTrack) }, { passive: true })
function bootProgress(label: string, f: number) {
  diag.lastProgress = performance.now(); if (label !== lastLabel) { lastLabel = label; dlog(label) }
  setBootMessage(label + (diag.safe ? ' · mode sans échec' : ''))
  const next = Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 0
  bootProgressValue = Math.max(bootProgressValue, next)
  const percent = Math.round(bootProgressValue * 100)
  const bar = $('bootBar') as HTMLProgressElement
  bar.value = percent; bar.setAttribute('aria-valuenow', String(percent))
  $('bootPercent').textContent = percent + '%'
  $('bootLoadingZone').setAttribute('aria-busy', percent >= 100 ? 'false' : 'true')
}

let pitData: PitlaneData | null = null
/** bouton Circuit (menu) : Spa → Monza → Barcelone, recharge la page */
function mountCircuitButton() {
  const b = document.createElement('button'); b.id = 'bCircuit'; b.type = 'button'; b.hidden = true
  b.textContent = 'Circuit : ' + CIRCUIT.name + ' ⇄'
  b.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top,0px) + 10px);right:12px;z-index:60;padding:7px 12px;border:0;border-radius:999px;background:rgba(20,20,24,.62);color:#fff;font:600 12px -apple-system,system-ui,sans-serif;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)'
  b.addEventListener('click', () => switchCircuit())
  document.body.appendChild(b)
}
async function loadTrack(circuit: Circuit = activeCircuit): Promise<TrackSurface> {
  audio.setCrowdTrack(circuit.trackDir)
  bootProgress('Surface de piste…', 0.02)
  const [meta, bin, bar] = await Promise.all([fetch(circuit.trackDir + 'surface.json').then(r => r.json()), fetch(circuit.trackDir + 'surface.bin').then(r => r.arrayBuffer()),
    circuit.optionalAssets.barriers ? fetch(circuit.trackDir + 'barriers.bin').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null) : Promise.resolve(null)])
  const t = new TrackSurface(meta, new Uint16Array(bin)); if (bar) t.barriers = new Barriers(bar)
  if (circuit.id === 'yas' && params.get('tunnel') !== '0') { const td = await fetch(circuit.trackDir + 'tunnel.json').then(r => r.ok ? r.json() : null).catch(() => null); if (td) t.tunnel = new Tunnel(td) }
  setBootMap(t)
  pitData = circuit.optionalAssets.pitlane ? await fetch(circuit.trackDir + (circuit.id === 'yas' && params.get('pittun') === '0' ? 'pitlane_t1.json' : 'pitlane.json'))  // Yas : sortie des stands par le tunnel (phase 14) ; ?pittun=0 = ancien chemin
    .then(r => r.ok ? r.json() : null).catch(() => null) : null
  // murs invisibles : Barcelone garde son nettoyage signalé (par défaut). EN TEST (?bclean=1) : segments coupés par une trajectoire
  // sur la piste ou les vibreurs, tous circuits (muret des stands et murs réels gardés, voir drivableBlockers) — pas encore validé en conduite
  const bdrive = params.get('bclean') === '1' || params.get('bclean') === 'all'
  if (t.barriers && params.get('bclean') !== '0' && (bdrive || circuit.id === 'barcelona')) { const B = t.barriers, blk = bdrive ? drivableBlockers(B, t, pitData as { s: number[]; d: number[] } | null) : new Set<number>()
    for (const k of blk) { B.S[k * 4] = B.S[k * 4 + 2] = 1e7; B.S[k * 4 + 1] = B.S[k * 4 + 3] = 1e7 }
    const nb = blk.size + (circuit.id === 'barcelona' || params.get('bclean') === 'all' ? cleanTrackBarriers(B, t) : 0)
    ;(window as unknown as { __bclean: number }).__bclean = nb; if (nb) console.info('barrières sur la piste neutralisées : ' + nb) }
  return t
}
function bindPit(root: THREE.Object3D) {
  if (!game.pit) return
  const a = readPitAnchors(root)
  if (game.adoptPitAnchors(a)) dlog('voie des stands : ancres du circuit (' + (game.pit.anchored ? 'chemin ' + game.pit.n + ' pts' : '') + ')')
  fview?.adoptScene(root); openGarageDoors(root, game.garage); openDoorList(root); cutGarageFronts(root); pitDressTile(root)
}
let appliedTyres = '', lastPunct = '00000000'
function applySettings() {
  const prevC = game.car.setup.compound
  Object.assign(game.car.setup, settings.setup)
  wheel?.setMirror(settings.wheelMirror)
  // météo : la piste se mouille / s'assèche ; pneus : un changement de composé ou de couvertures monte un train neuf
  if (game.env.weather !== settings.weather) game.setWeather(settings.weather)
  const tk = settings.setup.compound + settings.blanketF + '/' + settings.blanketR
  if (tk !== appliedTyres || prevC !== settings.setup.compound) { appliedTyres = tk; game.car.fitTyres(settings.setup.compound, settings.blanketF, settings.blanketR) }
  game.car.damageMode = settings.damage
  game.car.ers.mode = settings.ersMode
  input.set = settings.input
  document.body.classList.toggle('gyro', settings.input.steerMode === 'gyro')
  document.body.classList.toggle('autogear', settings.setup.autoGear)
  show('bDas', settings.setup.dasEnabled)
  show('perf', settings.perf)
  adapt.enabled = settings.adaptive
  if (!settings.adaptive && adapt.step !== 0) { adapt.reset(); ren.setScale(1); ren.setFx(0) }
  audio.setVolume(settings.volume)
  // rétroviseurs rendus en direct retirés (phase 8) : deux rendus de scène en plus par image, trop chers sur iPhone ; ?mirrors=1 pour les essais
  // plan PBR 18 : rétroviseurs réels 256 × 112, un miroir par image (30 Hz chacun), en Haute qualité 30 seulement (vue cockpit) ; ?mirrors=0/1
  ren?.mirrors?.setQuality(params.get('mirrors') === '1' || (ren?.q.name === 'ultra' && params.get('mirrors') !== '0') ? 'low' : 'off')
  radio.enabled = settings.radio; radio.setVolume(settings.radioVol)
  menuMusic.setEnabled(settings.music)
  menuMusic.setVolume(settings.musicVol)
  saveSettings(settings)
}
// (portique des feux de départ ajouté en phase 9 retiré : chaque circuit a déjà le sien ; feux virtuels à l'écran conservés)
const pitBoard = new URLSearchParams(location.search).get('pitboard') === '1' ? new PitBoard() : null   // panneau des stands (§ 8.2 n° 7) : retiré le 9 déc. (stands « comme avant »), ?pitboard=1 pour l'essayer
const CAM_SHORT: Record<CamMode, string> = { chase: 'Poursuite', close: 'Proche', tcam: 'T-cam', cockpit: 'Cockpit', nose: 'Aileron', wheel: 'Roue', rear: 'Arrière', tv: 'TV', free: 'Libre', garage: 'Garage', cine: 'Cinéma', helmet: 'Casque', heli: 'Hélico', trackside: 'Bord de piste' }
const BACK_MODES: CamMode[] = ['cockpit', 'tcam', 'close', 'chase']
let backLatched = false, backDown = 0
function setBack(on: boolean) { if (ren) ren.cams.lookBack = on; $('bBack').classList.toggle('on', on) }
function setCam(m: CamMode) { ren.cams.setMode(m); backLatched = false; backDown = 0; setBack(false); $('bBack').hidden = !BACK_MODES.includes(m); $('bCam').textContent = CAM_SHORT[m]; $('bCam').title = CAM_LABEL[m] }
/** lot 8 C : plateau de 19 IA + direction de course pour la séance (course rapide, séances du week-end) */
function setupField(k: SessionKind | 'demo') {
  game.field = null; tower?.bind(null); show('bSkipF', false)
  if (!run || k === 'demo' || k === 'timetrial') { if (fview) fview.root.visible = false; return }
  const kind = k as SessionKind, player = settings.profile.driver
  let grid: string[] | undefined, exclude: string[] | undefined
  if (run.kind === 'weekend' && wk) {
    if (kind === 'race') { const g = startingGrid(wk, player); if (g.length) grid = g }
    if (run.id === 'Q2' || run.id === 'Q3') exclude = excludedFor(wk, run.id)
  }
  const F = game.startField({ kind, laps: run.laps, player, grid, exclude, sessionLen: kind === 'race' ? undefined : run.remaining, posts: marshals })
  F.difficulty = settings.profile.difficulty
  F.hullCollisions = new URLSearchParams(location.search).get('hull') !== '0' // SAT actif par défaut pour le test ; ?hull=0 pour le désactiver
  F.hybridOn = new URLSearchParams(location.search).get('hybrid') !== '0' // ?hybrid=0 : IA en 1D seule (comparer la fluidité)
  if (kind === 'race') F.planRace()
  if (kind === 'race') {
    F.ctrl.startFormation()
    // règle 2020 : le top 10 part avec les pneus du meilleur tour de Q2
    const q2t = wk?.result('Q2')?.q2tyre
    if (q2t && run.kind === 'weekend' && F.player.slot < 10) { settings.setup.compound = q2t as typeof settings.setup.compound; hud.toast('Top 10 : départ avec les pneus de Q2 (' + q2t + ')', 2600) }
  }
  tower?.bind(F)
  fview ??= new FieldView(ren); fview.root.visible = true
  const fv = fview
  const pu = CARS2020[settings.profile.car]?.pu ?? 'mercedes'
  void audio.usePU(pu).catch(e => dlog('audio PU : ' + (e as Error).message))
  ren.releaseCarCache()
  void fv.load(F).then(async () => {
    if (game.circuit.spaPits && !fv.lamps.size) await fv.loadLamps('./assets/spa_pits/marshal_lamps.glb', F)
    screens?.bind(fv.anchors)
    ren.memLog('plateau IA chargé')
  }).catch(e => dlog('plateau IA : ' + (e as Error).message))
}
let rumbleT = 0
function rumble(k: number, impact: number) {
  const now = performance.now(); if (now - rumbleT < 90) return; rumbleT = now
  const pads = navigator.getGamepads ? navigator.getGamepads() : []
  for (const gp of pads) { const a = (gp as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | null)?.vibrationActuator
    a?.playEffect?.('dual-rumble', { duration: 100, strongMagnitude: Math.min(1, impact * 0.6 + k * 0.3), weakMagnitude: Math.min(1, k) })?.catch?.(() => {}) }
}
function skipFormation() { const F = game.field; if (!F) return; F.ctrl.skipFormation(); hud.toast('Tour de formation passé · tout le monde en grille', 2000) }
/** classement complet (plateau IA) pour l'écran de résultats */
function fieldTable(race: boolean) {
  const F = game.field!, C = F.ctrl, A = F.ordered()
  const extra = run ? game.penalties - run.pen0 : 0
  const tot = (x: typeof A[number]) => x.finished ? x.finishT - C.goT + x.pen + (x.player ? extra : 0) : null
  let rows = A.slice()
  if (!race && F.kind === 'qualifying' && run?.kind === 'weekend' && run.id?.startsWith('Q')) rows = rankByLapTime(rows)
  if (race) { // temps de pénalité ajoutés au temps de course (art. 38.3) : reclassement des voitures dans le même tour
    rows.sort((a, b) => (a.out ? 1 : 0) - (b.out ? 1 : 0) || b.laps - a.laps || ((tot(a) ?? 1e9) - (tot(b) ?? 1e9)) || b.dist - a.dist) }
  const t0 = race ? tot(rows[0]) : null
  return rows.map((x, k) => {
    const d = driverById(x.id), tt = tot(x)
    const time = x.out ? (x.out === 'Éliminé' ? '—' : x.out) : race ? (k === 0 && tt != null ? fmtT(tt) : x.laps < rows[0].laps ? `+${rows[0].laps - x.laps} tour${rows[0].laps - x.laps > 1 ? 's' : ''}` : tt != null && t0 != null ? '+' + (tt - t0).toFixed(3) + ' s' : '—') : fmtT(x.best)
    return { pos: x.out ? (x.out === 'Éliminé' ? x.pos : 'AB') : k + 1, code: x.code, name: d.last.toUpperCase(), team: x.team, time, laps: x.laps, me: x.player, pen: x.pen + x.penServed + (x.player ? extra : 0) }
  })
}
/** météo dynamique (phase 16) : réglage « Évolution météo » (dynamique par défaut, fixe possible) ; l'URL a le dernier mot (?wx= ?wxspeed= ?wxseed=) */
function setupWeather(k: SessionKind | 'demo') {
  const W = wxParams(new URLSearchParams(location.search))
  // événement de carrière « averse » (weatherTarget posé au départ du week-end) → scénario averse
  const mode = W.mode ?? (k === 'demo' ? 'fixed' : settings.weatherMode ?? 'dynamic')
  const F = game.field, lapRef = Math.max(70, game.track.length / 52)
  const dur = F ? (F.kind === 'race' ? Math.max(1, F.laps) * lapRef : F.sessionLen || 1800) : 1800
  game.setDynamicWeather(mode === 'dynamic', dur, { scenario: W.scenario ?? (game.weatherTarget ? 'shower' : settings.weather !== 'dry' ? 'drying' : null), seed: W.seed, speed: W.speed, dbg: W.dbg, t0: W.t0 })
  if (game.wx) dlog(`météo dynamique : ${game.wx.scenario} (${game.wx.phases.map(p => p.name).join(' → ')}), ${Math.round(dur)} s, ×${game.wx.speed}`)
}
function startSession(k: SessionKind | 'demo', keepRun = false) {
  if (isGT(settings.profile.car) && k !== 'timetrial' && k !== 'practice' && k !== 'demo') { dlog('mode indisponible pour la GT : pas de plateau GT'); return }
  if (!keepRun) run = null
  audio.wantGT(isGT(settings.profile.car))
  mode = k
  game.autopilot = k === 'demo'
  game.start(k === 'demo' ? 'timetrial' : k)
  setupField(k)
  setupWeather(k)
  appliedTyres = ''
  game.paused = false
  applySettings()
  setScreen('drive')
  setCam(k === 'demo' ? 'tv' : settings.camera)
  // essais et qualifs : la voiture sort de son garage (caméra à l'intérieur), puis le joueur reprend la main dans la voie des stands
  if ((k === 'practice' || k === 'qualifying') && game.beginGarageExit()) setCam('garage')
  $('hSess').hidden = !run
  if (run) { game.car.fuel = run.fuel; run.started = true; run.goT = game.time; run.pen0 = game.penalties; run.tel = newTelemetry() }
  radio.clearPrompt(); radioRedFlagActive = false; radioSectorBest = [...game.session.timing.bestSectors]
  lapsDone = 0; if (k === 'timetrial') radio.say('script_timetrial_start', 0)
  else if (k === 'practice') radio.say('script_practice_start', 0)
  if (k === 'race') { radio.say('script_race_start', 0); hud.toast('En grille · place aux feux', 2200); if (game.field) { rec.reset(game.field); game.field.ctrl.skipFormation() } } // v31 : plus d'intro (ni survol, ni carton titre, ni tour de formation) → directement en grille, feux
  else if (k === 'qualifying') { radio.say('script_qualifying_start', 0); hud.toast((run?.id ? WK_LABEL[run.id] : 'Qualifications') + ' · départ des stands') }
  else hud.toast(k === 'timetrial' ? 'Contre-la-montre · tour lancé' : k === 'practice' ? (run?.id ? WK_LABEL[run.id] : 'Essais libres') + ' · départ des stands' : 'Démo : pilote automatique')
}
function setScreen(s: Screen) {
  screen = s
  // écran Garage : le vrai garage 3D du joueur (voiture à sa place, caméra à l'intérieur) ; sans garage 3D, la vitrine studio
  const g3d = s === 'garage' && !!game?.garage
  const studio = s === 'menu' || s === 'results' || (s === 'garage' && !g3d)
  if (studio && !ren.show.active) ren.enterShowroom(); else if (!studio && s !== 'boot' && ren.show.active) ren.exitShowroom()
  if (g3d) { if (!(game.field && game.field.kind !== 'race' && run?.started && pitCrews && game.beginGarageEntry())) game.parkInGarage(); setCam('garage') }   // DOK-7 : poussée au garage
  else if (s === 'drive' && ren.cams.mode === 'garage' && !game.garageExit) setCam(settings.camera)
  if (s !== 'boot') audio.setMuted(studio || g3d || settings.muted)
  const bc = document.getElementById('bCircuit'); if (bc) bc.hidden = s !== 'menu'
  menuMusic.setInMenu(s === 'menu') // musique : menu principal uniquement (ni garage, ni résultats, ni course)
  show('boot', s === 'boot'); show('menu', s === 'menu'); show('pause', s === 'pause'); show('garage', s === 'garage'); show('results', s === 'results')
  show('lights', s === 'drive' && !!run && run.kind !== 'legacy' && sessionKindOf(run) === 'race' && !run.lightsDone && (!game.field || game.field.ctrl.phase === 'lights'))
  const wkDrive = !!run && run.kind === 'weekend' && run.id !== 'RACE'
  show('pGarage', wkDrive); show('pRestart', !run || run.kind === 'quick'); $('pMenu').textContent = run?.kind === 'weekend' ? 'Quitter' : 'Menu'
  show('hud', s === 'drive' || s === 'pause')
  show('controls', s === 'drive' && !game?.autopilot)
  show('panel', false)
  if (s === 'menu') menu?.refresh()
  if (game) game.paused = s !== 'drive'
}
let panelBack: Screen = 'menu', panelQ = '', panelR = ''
function openPanel(which: 'setup' | 'options' | 'about' | 'diag') {
  panelBack = screen; panelQ = settings.quality; panelR = settings.res ?? 'auto'
  $('panelTitle').textContent = which === 'setup' ? 'Réglages voiture' : which === 'options' ? 'Options' : which === 'diag' ? 'Diagnostic' : 'À propos'
  const body = $('panelBody')
  const prevQ = settings.quality
  if (which === 'setup') setupPanel(body, settings, applySettings)
  else if (which === 'options') optionsPanel(body, settings, () => {
    applySettings()
    if (settings.quality !== prevQ || (settings.res ?? 'auto') !== panelR) hud.toast('Qualité appliquée au prochain chargement', 2600)
  }, {
    calibrate: () => { input.calibrate(); hud.toast('Gyroscope calibré') },
    enableGyro: async () => { const ok = await input.enableGyro(); if (!ok) hud.toast('Gyroscope refusé ou indisponible', 2600); return ok },
    diag: () => openPanel('diag'),
    gyroState: () => input.gyroOK ? 'Gyroscope autorisé' : input.gyroDenied ? 'Gyroscope refusé (Réglages Safari)' : 'Le gyroscope demandera une autorisation',
  })
  else if (which === 'diag') diagPanel(body, () => ren, () => adapt, reloadSafe)
  else aboutPanel(body)
  show('menu', false); show('pause', false); show('panel', true)
  const bcp = document.getElementById('bCircuit'); if (bcp) bcp.hidden = true // la puce « Circuit » chevauchait le bouton OK
  if (game) game.paused = true
}
function closePanel() {
  show('panel', false)
  if (panelBack === 'menu') setScreen('menu'); else setScreen('pause')
  // rechargement seulement si la qualité a été CHANGÉE dans ce panneau (?q= de l'URL peut différer du réglage enregistré)
  if ((panelQ && settings.quality !== panelQ) || (panelR && (settings.res ?? 'auto') !== panelR)) { saveSettings(settings); location.reload() }
}

function syncWheelPad() {
  const S = settings.setup, c = game.car
  $('wBB').textContent = (S.brakeBias * 100).toFixed(1).replace('.', ','); $('wDin').textContent = String(Math.round(S.diffOff * 10)); $('wDout').textContent = String(Math.round(S.diffOn * 10)); $('wTC').textContent = String(S.tc)
  $('wStrat').textContent = S.engineMode === 'quali' ? 'STRAT 1' : S.engineMode === 'race' ? 'STRAT 5' : 'STRAT 9'; $('wErs').textContent = 'ERS ' + ({ hotlap: 'HOT', balanced: 'BAL', charge: 'CHG', overtake: 'OT' } as Record<string, string>)[c.ers.mode]
  for (const [id, on] of [['wPit', ws.pitLim], ['wOt', ws.ot], ['bPit', ws.pitLim], ['bOt', ws.ot]] as [string, boolean][]) $(id).classList.toggle('on', on)
  $('bPit').classList.add('pit'); $('bOt').classList.add('ot')
}
function wireUi() {
  document.querySelectorAll<HTMLElement>('[data-act]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.act!
    if (a === 'timetrial' || a === 'practice' || a === 'demo') startSession(a)
    else if (a === 'garage') openGarage()
    else if (a === 'setup' || a === 'options' || a === 'about') openPanel(a)
    else if (a === 'resume') setScreen('drive')
    else if (a === 'skipSafety') {
      const F = game.field
      if (F?.ctrl.skipSafety()) { hud.toast('Neutralisation passée · la course reprend', 2200); setScreen('drive') }
    }
    else if (a === 'restart') { if (run?.kind === 'quick') startQuick(); else startSession(mode) }
    else if (a === 'reset') { game.resetCar(); setScreen('drive') }
    else if (a === 'menu') menuFromSession()
  }))
  $('panelClose').addEventListener('click', closePanel)
  $('bPause').addEventListener('click', () => setScreen(screen === 'pause' ? 'drive' : 'pause'))
  const bBack = $('bBack')
  bBack.addEventListener('pointerdown', e => { e.preventDefault(); bBack.setPointerCapture?.(e.pointerId); if (backLatched) { backLatched = false; backDown = 0; setBack(false) } else { backDown = performance.now(); setBack(true) } })
  bBack.addEventListener('pointerup', () => { if (!backDown) return; const short = performance.now() - backDown < 260; backDown = 0; if (short) backLatched = true; else setBack(false) })
  bBack.addEventListener('pointercancel', () => { backDown = 0; backLatched = false; setBack(false) })
  $('bRadioAsk').addEventListener('click', askRadio)
  $('bCam').addEventListener('click', () => { const i = CAM_ORDER.indexOf(ren.cams.mode); const m = CAM_ORDER[(i + 1) % CAM_ORDER.length]; setCam(m); if (!game.autopilot) { settings.camera = m; saveSettings(settings) } })
  input.bindPedal($('pThrottle'), 'throttle'); input.bindPedal($('pBrake'), 'brake')
  input.bindSteerZone($('steerZone'), $('steerKnob'))
  input.bindTap($('bUp'), () => { input.st.shiftUp = true }); input.bindTap($('bDown'), () => { input.st.shiftDown = true })
  input.bindTap($('bDrs'), () => { input.st.drs = true })
  input.bindHold($('bDas'), v => { input.st.das = v })
  // ---- volant : boutons et rotatifs (reliés à la physique)
  const wAct = (a: string) => {
    const c = game.car, S = settings.setup, cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
    switch (a) {
      case 'bb-': S.brakeBias = cl(+(S.brakeBias - 0.005).toFixed(3), 0.5, 0.65); wheel?.say('BBAL ' + (S.brakeBias * 100).toFixed(1)); break
      case 'bb+': S.brakeBias = cl(+(S.brakeBias + 0.005).toFixed(3), 0.5, 0.65); wheel?.say('BBAL ' + (S.brakeBias * 100).toFixed(1)); break
      case 'din-': S.diffOff = cl(+(S.diffOff - 0.1).toFixed(2), 0, 1); wheel?.say('DIFF ENTRÉE ' + Math.round(S.diffOff * 10)); break
      case 'din+': S.diffOff = cl(+(S.diffOff + 0.1).toFixed(2), 0, 1); wheel?.say('DIFF ENTRÉE ' + Math.round(S.diffOff * 10)); break
      case 'dout-': S.diffOn = cl(+(S.diffOn - 0.1).toFixed(2), 0, 1); wheel?.say('DIFF SORTIE ' + Math.round(S.diffOn * 10)); break
      case 'dout+': S.diffOn = cl(+(S.diffOn + 0.1).toFixed(2), 0, 1); wheel?.say('DIFF SORTIE ' + Math.round(S.diffOn * 10)); break
      case 'tc-': S.tc = cl(S.tc - 1, 0, 2); wheel?.say('TC ' + S.tc); break
      case 'tc+': S.tc = cl(S.tc + 1, 0, 2); wheel?.say('TC ' + S.tc); break
      case 'strat': { const M = ['quali', 'race', 'save'] as const; S.engineMode = M[(M.indexOf(S.engineMode as typeof M[number]) + 1) % 3]; wheel?.say(S.engineMode === 'quali' ? 'STRAT 1 QUALI' : S.engineMode === 'race' ? 'STRAT 5 COURSE' : 'STRAT 9 ÉCO'); break }
      case 'ers': { const E = ['hotlap', 'balanced', 'charge'] as const; settings.ersMode = E[(E.indexOf(settings.ersMode as typeof E[number]) + 1) % 3]; if (!ws.ot) c.ers.mode = settings.ersMode; wheel?.say('ERS ' + settings.ersMode.toUpperCase()); break }
      case 'page': if (wheel) { wheel.page = (wheel.page + 1) % wheel.pages; wheel.say(['COURSE', 'PNEUS', 'ÉNERGIE'][wheel.page], 1) } break
      case 'drs': input.st.drs = true; break
      case 'pit': ws.pitLim = !ws.pitLim; wheel?.say(ws.pitLim ? 'LIMITEUR 80 km/h' : 'LIMITEUR OFF'); audio.beep(ws.pitLim ? 1320 : 880); break
      case 'ot': ws.ot = !ws.ot; if (ws.ot) { ws.prevErs = settings.ersMode; c.ers.mode = 'overtake'; ws.otT = 8 } else c.ers.mode = settings.ersMode; wheel?.say(ws.ot ? 'OVERTAKE' : 'OT OFF'); break
      case 'n': if (c.speed < 2) { c.gear = 0; wheel?.say('NEUTRE') } else wheel?.say('N : à l’arrêt seulement'); break
      case 'radio': askRadio(); wheel?.say('RADIO'); break
      case 'ack': game.session.setFlag('none', 0); radio.say('script_driver_ack', 0); wheel?.say('OK'); break
    }
    applySettings(); syncWheelPad()
  }
  document.querySelectorAll<HTMLElement>('[data-w]').forEach(b => input.bindTap(b, () => wAct(b.dataset.w!)))
  input.bindTap($('bPit'), () => wAct('pit')); input.bindTap($('bOt'), () => wAct('ot'))
  $('bWheel').addEventListener('click', () => { const p = $('wheelPad'); p.hidden = !p.hidden; $('bWheel').classList.toggle('on', !p.hidden); syncWheelPad() })
  addEventListener('keydown', e => {
    if (screen === 'boot') return
    if (e.code === 'Escape' || e.code === 'KeyP') setScreen(screen === 'pause' ? 'drive' : screen === 'drive' ? 'pause' : screen)
    if (e.code === 'KeyC' && screen === 'drive') $('bCam').click()
    if (e.code === 'KeyB' && screen === 'drive' && !e.repeat && !$('bBack').hidden) setBack(true)
    if (e.code === 'KeyR' && screen === 'drive') game.resetCar()
    if (e.code === 'KeyX') input.st.das = true
  })
  addEventListener('keyup', e => { if (e.code === 'KeyX') input.st.das = false; if (e.code === 'KeyB' && !backLatched) setBack(false) })
  // caméra libre : glisser au centre de l'écran
  const cv = ren.canvas; let drag: { x: number; y: number } | null = null
  cv.addEventListener('pointerdown', e => { if (ren.cams.mode === 'free') drag = { x: e.clientX, y: e.clientY } })
  addEventListener('pointermove', e => { if (!drag) return; ren.cams.orbitYaw -= (e.clientX - drag.x) * 0.008; ren.cams.orbitPitch = THREE.MathUtils.clamp(ren.cams.orbitPitch + (e.clientY - drag.y) * 0.006, -0.05, 1.3); drag = { x: e.clientX, y: e.clientY } })
  addEventListener('pointerup', () => { drag = null })
  cv.addEventListener('wheel', e => { ren.cams.orbitDist = THREE.MathUtils.clamp(ren.cams.orbitDist * (1 + e.deltaY * 0.001), 3.5, 30) }, { passive: true })
  addEventListener('resize', () => ren.resize())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { audio.suspend(); if (screen === 'drive') setScreen('pause') } else { audio.resume(); pacer.reset() }
  })
  // iOS : empêcher le zoom / défilement par geste
  document.addEventListener('gesturestart', e => e.preventDefault())
  document.addEventListener('touchmove', e => { if (!(e.target as HTMLElement).closest('#panelBody, .ap-page')) e.preventDefault() }, { passive: false })
  // vitrine 3D : glisser pour tourner autour de la voiture
  let sd: { x: number; y: number } | null = null
  document.addEventListener('pointerdown', e => { if ((e.target as HTMLElement).closest?.('.ap-drag')) sd = { x: e.clientX, y: e.clientY } })
  addEventListener('pointermove', e => { if (!sd) return; ren.show.drag(e.clientX - sd.x, e.clientY - sd.y); sd = { x: e.clientX, y: e.clientY } })
  addEventListener('pointerup', () => { if (sd) ren.show.release(); sd = null }); addEventListener('pointercancel', () => { if (sd) ren.show.release(); sd = null })
  matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', e => ren.show.setTheme(e.matches))
}

// ---------- boucle
const camF = new THREE.Vector3(), camU = new THREE.Vector3(), carF = new THREE.Vector3()
const aFrame: AudioFrame = { rpm: 0, throttle: 0, speed: 0, slip: 0, kerb: 0, gravel: 0, scrape: 0, impact: 0, shift: 0, gear: 0, limiter: false, ers: 0, inside: false, pan: 0, dist: 1, radialV: 0,
  grass: 0, cam: 'chase', src: [0, 0, 0], fwd: [0, 0, -1], lis: [0, 0, 0], lisF: [0, 0, -1], lisU: [0, 1, 0] }
const rightV = new THREE.Vector3(), camPrev = new THREE.Vector3(), carW = new THREE.Vector3(), tmp = new THREE.Vector3()
let last = performance.now(), fpsAcc = 0, fpsN = 0, prevDist = 0
const frameTimes = new Float32Array(120)
let frameTimeN = 0
function trackFrame(ms: number) { frameTimes[frameTimeN++ % frameTimes.length] = Math.min(ms, 1000) }
function frameStats() {
  const n = Math.min(frameTimeN, frameTimes.length)
  if (n < 10) return ''
  const a = Array.from(frameTimes.subarray(0, n)).sort((x, y) => x - y)
  let spikes = 0; for (const v of a) if (v > 25) spikes++
  return `p95 ${a[Math.floor(n * 0.95)].toFixed(0)} ms · pire ${a[n - 1].toFixed(0)} · >25 ms ×${spikes}`
}
let gridRev = false, aiClock = 0
/** réactions d'ambiance : clameur au départ, aux dépassements du joueur, au safety car et à l'arrivée */
const imm = { phase: '', pos: 0, posT: 0, sc: false, chq: false }
function immersion(F: RaceSim, dt: number) {
  const C = F.ctrl
  if (imm.phase !== 'racing' && C.phase === 'racing' && imm.phase === 'lights') fansCheer(1.0, 4.5)
  imm.phase = C.phase
  if (C.sc.active && !imm.sc) fansCheer(0.55, 3)
  imm.sc = C.sc.active
  if (F.chequered && !imm.chq) fansCheer(1.0, 6)
  imm.chq = F.chequered
  imm.posT += dt
  if (imm.posT > 0.5 && C.phase === 'racing') {
    imm.posT = 0; const p = F.ordered().indexOf(F.player) + 1
    if (imm.pos && p !== imm.pos && Math.abs(p - imm.pos) <= 2) fansCheer(p < imm.pos ? 0.6 : 0.3, 2.2)
    imm.pos = p
  }
}
/** cadence 60 / 50 / 40 / 30 i/s du préréglage (cf. quality/pacer.ts) ; menu et garage plafonnés à 30 i/s, pause à 20 i/s
 *  (batterie et chauffe : un iPhone qui chauffe baisse sa fréquence GPU, mieux vaut ne pas brûler le budget dans les menus) */
/** DOK-7 : garages ouverts et aménagés sur les circuits sans pits.json (façade découpée, coque, kit, ingénieurs) */
let circGarRen: unknown = null, circDress: GarageDress | null = null, circGarGrp: THREE.Group | null = null
async function installCircuitGarages(frames: GFrame[]) {
  if (activeCircuit.spaPits || circGarRen === ren || !GarageDress.enabled()) return
  const R = ren; circGarRen = R
  const open = frames.filter(f => f.open)
  if (open.length < 3) { dlog('garages ouverts : façades introuvables (' + open.length + ')'); return }
  const slots = open.map(f => ({ team: f.team, pos: [f.o.x, f.y, f.o.z], yaw: Math.atan2(f.ez.x, f.ez.z) }))
  try {
    const sh = await garageShells(R, slots)
    if (ren !== R) return
    const b = sh.size
    setGarageCuts(slots.map(q => ({ o: { x: q.pos[0], z: q.pos[2] }, y: q.pos[1], yaw: q.yaw })), b ? Math.min(9.1, b.max.x - 0.12) : 9.0, b ? b.max.y - 0.05 : 4.4, b ? -b.min.z - 0.2 : 13.8)
    if (ren.track) cutGarageFronts(ren.track)
    circGarGrp = sh.grp; ren.scene.add(sh.grp)
    const d = new GarageDress(); circDress = d; ren.scene.add(d.group)
    await d.build(R, slots, () => ren === R)
    void ren.applyNight(sh.grp); void ren.applyNight(d.group)
    // garage du joueur : sortie du garage en début d'essais / qualifs, caméra intérieure, retour poussé
    const pf = open.find(f => f.team === F_team()), pl = slots.find(q => q.team === F_team())
    if (pf && pl && !game.garage && pf.park) {
      const sn = Math.sin(pl.yaw), cs = Math.cos(pl.yaw), o = pl.pos
      game.garage = { x: o[0], y: o[1], z: o[2], yaw: pl.yaw, park: [pf.park[0].x, o[1], pf.park[0].z], stop: [pf.stop.x, pf.stopY, pf.stop.z], lane: [pf.stop.fx, pf.stop.fz],
        cam: [o[0] + 3.0 * cs - 11.6 * sn, o[1] + 1.7, o[2] - 3.0 * sn - 11.6 * cs] }
      ren.cams.gPos.set(game.garage.cam[0], game.garage.cam[1], game.garage.cam[2])
    }
    dlog(`garages ouverts : ${open.length} équipes (${activeCircuit.id})`)
  } catch (e) { dlog('garages ouverts : ' + (e as Error).message) }
}
const F_team = () => carOfTeam(driverById(settings.profile.driver).team)
/** DOK-7 : mécaniciens (après la simulation et le plateau IA) */
function crewFrame(dt: number) {
  if (!pitCrews || !game.field || !game.pit || !fview) return
  const F = game.field
  if (F !== crewSim) { crewSim = F; crewFrameT = 0; pitCrews.setFrames(computeFrames(F, game.pit, ren.track, spaGarages)) }
  else if (crewFrameT >= 0 && (crewFrameT += dt) > 8) { crewFrameT = -1; const fr = computeFrames(F, game.pit, ren.track, spaGarages); pitCrews.setFrames(fr); void installCircuitGarages(fr) }   // tuiles des stands arrivées entre-temps
  pitCrews.setViews(fview.views)
  pitCrews.update(F, dt, ren.cams.cam, { playerCar: ren.car, views: fview.views, player: { stopT: game.pitStopT, total: (PIT_CREW[F.player.team] ?? 2.6) + Math.max(0, game.holdT), committed: game.pitCommit, served: game.pitServed, lift: game.pitShow }, entry: game.garageEntry })
}
const pacer = new FramePacer()
let skipAcc = 0
function frame(now: number) {
  requestAnimationFrame(frame)
  if (transitioning) { last = now; return }
  // tests : pas d'image imposé (rendu logiciel lent → simulation en temps « image par image »)
  const fixed = (window as unknown as { __w11?: { fixedDt?: number } }).__w11?.fixedDt
  const menuScr = screen === 'menu' || screen === 'garage' || screen === 'results'
  pacer.target = screen === 'pause' ? 20 : menuScr ? 30 : adapt.lock30 ? Math.min(30, ren.q.fps) : ren.q.fps
  if (!fixed && !pacer.tick(now)) return
  const dtMs = fixed ? now - last : pacer.dtMs; last = now
  diag.pace = pacer.target; diag.hz = pacer.refreshHz
  const dt = fixed ?? Math.min(0.1, dtMs / 1000)
  menuMusic.update(dt)
  if (rp) { replayFrame(dt); return }
  if (ren.show.active && (screen === 'menu' || screen === 'garage' || screen === 'results')) { ren.showroomFrame(Math.min(dt, 0.05)); garageTick(); if (screen === 'garage' && game.field && run?.started && !run.ended && game.field.kind !== 'race') game.field.update(dt); return }
  updateGarageAnims(dt, ren.cams.cam.position); circDress?.update(dt, ren.cams.cam.position)
  if (screen === 'garage') { garageTick(); if (game.field && run?.started && !run.ended && game.field.kind !== 'race') game.field.update(dt) }
  const st = input.poll(dt, settings.setup.autoGear)
  const c = game.car
  game.ctl.throttle = st.throttle; game.ctl.brake = st.brake; game.ctl.steer = st.steer
  if (st.shiftUp) game.ctl.shiftUp = true
  if (st.shiftDown) game.ctl.shiftDown = true
  input.consumeShifts()
  if (st.drs || (settings.autoDrs && c.drsAvailable && st.brake < 0.05)) game.ctl.drs = true
  else game.ctl.drs = c.drsOpen // reste ouvert jusqu'au freinage (logique dans la physique)
  st.drs = false
  game.ctl.das = settings.setup.dasEnabled && st.das
  game.ctl.pitLim = ws.pitLim
  if (ws.ot) { ws.otT -= dt; if (ws.otT <= 0 || c.ers.soc < 0.3e6) { ws.ot = false; c.ers.mode = settings.ersMode; syncWheelPad() } }
  if (run && screen === 'drive') runPre(dt)
  game.advance(screen === 'drive' ? dt : 0)
  const ev = game.events
  // tours sur le train : chrono de la séance, ou compteur de tours de la course (le chrono ne tourne pas en course)
  { const fl = game.field?.kind === 'race' ? game.field.player.laps : -1, lapDone = fl >= 0 ? fl !== lifeLapSeen && lifeLapSeen >= 0 : !!ev.lap
    lifeLapSeen = fl; tyreLife.update(c, lapDone) }
  if (ev.garageOut && !game.autopilot) setCam(settings.camera)
  if (run && screen === 'drive') runPost(dt)
  if (ev.lap) hud.toast((ev.lap.best ? 'Meilleur tour ! ' : 'Tour ') + fmt(ev.lap.time) + (ev.lap.valid ? '' : ' (invalide)'), 3200)
  else if (ev.invalid && !game.autopilot) hud.toast('Tour invalidé · limites de piste', 2000)
  else if (ev.reset) hud.toast('Remise en piste')
  if (ev.pitEntry && !game.autopilot) { hud.toast('Voie des stands · limiteur 80 km/h', 2400); wheel?.say('PIT LIMITER'); audio.beep(1320) }
  pitTyreTick(ev)
  if (ev.pitExit && !game.autopilot) { hud.toast('Sortie des stands', 1800); wheel?.say('PIT EXIT'); audio.beep(880) }
  if (ev.pitStop && !game.autopilot) radio.say('script_pit_stop', 30)
  if (ev.repair) { hud.toast('Réparations effectuées au stand', 2400); wheel?.say('REPARE') }
  if (ev.pitSpeeding) { hud.toast(`Excès de vitesse dans les stands (${ev.pitSpeeding} km/h) · pénalité +5 s`, 3600); wheel?.say('PENALITE +5 s') }
  // tremblement caméra : vibreurs, herbe, gravier, chocs
  let kerb = 0, gravel = 0, slip = 0
  for (const w of c.wheels) { if (!w.contact) continue; if (w.type === 2) kerb += 0.25; if (w.type >= 4) gravel += 0.25; slip = Math.max(slip, Math.abs(w.slipVel ?? 0)) }
  const spd = c.speed
  const shake = Math.min(1, kerb * Math.min(1, spd / 30) * 0.8 + gravel * Math.min(1, spd / 20) + game.maxImpact * 0.3)
  // § 8.2 n° 10 : retour haptique des manettes compatibles (Gamepad API, vibrationActuator) : vibreurs, gravier, chocs. iPhone : Safari n'expose pas le moteur Taptic
  if (settings.haptics !== false && shake > 0.05) rumble(shake, game.maxImpact)
  ren.cams.tcamFx = params.get('tcamfx') !== null ? +params.get('tcamfx')! : settings.tcamFx ?? 0.6
  if (pitCrews && game.field) {   // DOK-7 : levage et roues du joueur pilotés par ses mécaniciens
    const pl = game.field.player, lf = crewLift(pl), wo = crewWheelsOff(pl)
    if (lf !== undefined) game.pitShow.lift = lf
    if (playerWheelsOf !== ren.car.children[0]) { playerWheelsOf = ren.car.children[0] ?? null; playerWheels = collectWheels(ren.car).map(w => w.spin) }
    for (let i = 0; i < playerWheels.length; i++) playerWheels[i].visible = !(wo !== undefined && (wo >> i) & 1)
  }
  game.tickGarageEntry(dt)
  ren.pitMode = params.get('pitstream') !== '0' && (screen === 'garage' || !!game.garageExit || !!game.garageEntry || (game.inPit && game.car.speed < 25))
  ren.frame(game, dt, shake)
  tvChrome()
  { const ce = ren.cams.cineEnded; if (ce) { ren.cams.cineEnded = null; setCam(ce) } } // fin de cinématique : le bouton caméra retrouve son libellé
  if (crew) crew.update(game.field?.ctrl.posts ?? [], dt, ren.cams.cam.position, ren.surf?.length ?? 6998.256)
  if (pitBoard) { if (pitBoard.group.parent !== ren.scene) ren.scene.add(pitBoard.group); pitBoard.update(game.field ?? null, dt) }
  setCarWetness(Math.min(1, Math.max(0, (wetU.uWet.value - 0.1) / 0.6)))
  if (fview) { fview.wet = wetU.uWet.value; fview.nightK = ren.circuit.night ? 1 : 0 }
  if (ren.rig) ren.rig.nightK = ren.circuit.night ? 1 : 0
  if (fview && game.field) { fview.update(game.field, dt, ren.cams.cam); if (ren.rearGlow && ren.rearGlow.group.visible) fview.glows(ren.rearGlow, ren.cams.cam.position, THREE.MathUtils.smoothstep(wetU.uWet.value, 0.25, 0.7)) }
  crewFrame(dt)
  ren.sprayFrame(game, dt, fview && game.field ? pushAiSpray : null)
  if (game.field && game.field.kind === 'race' && screen === 'drive' && run && !run.ended) rec.record(game.field, ren.car, dt, game.car.wheels[0]?.steer ?? 0)
  tower?.update(dt); updateTimeTowers(tower?.sim ?? game.field ?? null, dt)
  // audio : position de la voiture relative à la caméra
  const cam = ren.cams.cam
  carW.copy(ren.car.position)
  const dist = cam.position.distanceTo(carW)
  const radialV = dt > 0 ? -(dist - prevDist) / dt : 0; prevDist = dist
  tmp.copy(carW).sub(cam.position).normalize()
  const right = rightV.set(1, 0, 0).applyQuaternion(cam.quaternion)
  const inside = ren.cams.mode === 'cockpit' || ren.cams.mode === 'tcam' || ren.cams.mode === 'nose' || ren.cams.mode === 'wheel' || ren.cams.mode === 'rear'
  let grassA = 0, gravelA = 0
  for (const w of c.wheels) { if (!w.contact) continue; if (w.type === 4) grassA += 0.25; else if (w.type === 5) gravelA += 0.25 }
  camF.set(0, 0, -1).applyQuaternion(cam.quaternion); camU.set(0, 1, 0).applyQuaternion(cam.quaternion); carF.set(0, 0, -1).applyQuaternion(ren.car.quaternion)
  aFrame.rpm = c.rpmVis; aFrame.throttle = c.throttleApplied ?? st.throttle; aFrame.speed = spd; aFrame.slip = slip; aFrame.kerb = kerb; aFrame.gravel = gravelA; aFrame.grass = grassA
  aFrame.scrape = game.maxScrape; aFrame.impact = game.maxImpact; if (c.hitKind) aFrame.hitKind = c.hitKind; aFrame.shift = game.shifts; aFrame.gear = c.gear; aFrame.limiter = c.limiter; aFrame.brake = c.brakeApplied; aFrame.wheelW = (c.wheels[2].omega + c.wheels[3].omega) / 2; aFrame.ers = (c.ers.kPower ?? 0) / 120_000
  aFrame.inside = inside; aFrame.pan = inside ? 0 : THREE.MathUtils.clamp(tmp.dot(right), -1, 1); aFrame.dist = inside ? 1 : dist; aFrame.radialV = inside ? 0 : radialV; aFrame.cam = ren.cams.mode === 'garage' ? 'chase' : ren.cams.mode === 'helmet' ? 'cockpit' : ren.cams.mode === 'heli' || ren.cams.mode === 'trackside' ? 'tv' : ren.cams.mode
  aFrame.src![0] = carW.x; aFrame.src![1] = carW.y + 0.5; aFrame.src![2] = carW.z; aFrame.fwd![0] = carF.x; aFrame.fwd![1] = carF.y; aFrame.fwd![2] = carF.z
  aFrame.lis![0] = cam.position.x; aFrame.lis![1] = cam.position.y; aFrame.lis![2] = cam.position.z
  aFrame.lisF![0] = camF.x; aFrame.lisF![1] = camF.y; aFrame.lisF![2] = camF.z; aFrame.lisU![0] = camU.x; aFrame.lisU![1] = camU.y; aFrame.lisU![2] = camU.z
  { const e = game.env, cw = game.car.wheels; aFrame.rain = e.rainRate; aFrame.wet = e.water[e.idx(game.car.s, game.car.d)]; aFrame.aqua = game.car.aqua
    let lk = 0; if (game.car.brakeApplied > 0.1 && game.car.speed > 6) for (const w of cw) if (w.contact && Math.abs(w.omega * w.r) < game.car.speed * 0.5) lk = 1
    aFrame.lock = lk }
  audio.update(aFrame, dt)
  if (audio.crowd && screen === 'drive') crowdTick(inside, dt)
  if (game.field && screen === 'drive') {
    gridRev = game.field.ctrl.phase === 'lights' || game.field.ctrl.phase === 'gridding'; aiClock += Math.min(0.1, dt)
    immersion(game.field, dt)
    // moteurs des IA : les plus proches de la caméra (pas du joueur), régime réel ou boîte émulée, PU de LEUR équipe
    const cx = cam.position.x, cz = cam.position.z, F = game.field
    const near = F.cars.filter(r => !r.player && F.onTrack(r) && r.mode !== 'garage' && r.mode !== 'dnf')
      .map(r => ({ r, d: (r.wx - cx) ** 2 + (r.wz - cz) ** 2 })).filter(o => o.d < 400 * 400).sort((a, b) => a.d - b.d).slice(0, 6)
      .map(({ r }) => { const e = aiEngineState(r, dt, F.near.has(r.i) && !!r.q); return { id: r.id, pu: CARS2020[r.car]?.pu ?? 'mercedes', rpm: e.rpm, x: r.wx, y: r.wy + 0.4, z: r.wz, throttle: e.thr } })
    // safety car audible (V8 de route : banque Mercedes, régime de voiture de série → timbre plus grave)
    const SC = F.ctrl.sc
    if (SC.active && SC.mode !== 'park' && (SC.wx - cx) ** 2 + (SC.wz - cz) ** 2 < 260 * 260) {
      const top = [16, 28, 39, 50, 61, 72, 89], sv = Math.max(0, SC.v); let g = 0; while (g < 6 && sv > top[g] * 0.98) g++
      near.push({ id: 'safety-car', pu: 'mercedes', rpm: 4600 + 4200 * Math.min(1, Math.max(sv, 4) / top[g]), x: SC.wx, y: SC.wy + 0.5, z: SC.wz, throttle: 0.7 })
    }
    void audio.updateNearby(near, [cam.position.x, cam.position.y, cam.position.z])
    const note = engineer?.tick(game.field, dt, game.autopilot ? null : { life: tyreLife, car: c })
    if (game.field.ctrl.red && !radioRedFlagActive) {
      radioRedFlagActive = true
      radio.sayText(redFlagGuidance(game.car.damage.total >= 0.85), 4, `race-red-${Math.floor(game.field.t)}`, 0)
    } else if (!game.field.ctrl.red && game.session.flag !== 'red' && radioRedFlagActive) {
      radioRedFlagActive = false; radio.clearPrompt()
    }
    if (note?.text) radio.sayText(note.text, note.critical ? 4 : 2, `engineer-note-${note.say ?? note.text.slice(0, 20)}-${lapsDone}`, 0)
    else if (note?.say) radio.say(note.say, note.critical ? 4 : 12)
    screens?.update(game.field, c, game.env.weather)
    screens?.setDom((game.inPit || screen === 'drive' && c.speed < 1 && game.inPit) && (screens?.bound ?? 0) === 0)
    if (fview && game.field) {
      // TV / spectateur : tous les modèles au détail maximal ; la physique complète se concentre sur la voiture regardée (pas sur le joueur arrêté)
      const tv = ren.cams?.mode === 'tv' || !!game.spectate
      fview.tvBoost = tv
      game.field.focus = game.spectate === 'tv' ? game.field.leader() : game.spectate ? (fview.views.find(x => x.r.id === game.spectate)?.r ?? null) : null
      game.field.hybridMax = ren.mobile ? (adapt.lock30 || adapt.fx >= 3 ? 6 : 10) : adapt.lock30 || adapt.fx >= 3 ? 10 : 19   // v31 : mobile ≤ 10 voitures en physique complète (6 si l'iPhone sature) — gros gain CPU
    }
    if (game.spectate && game.spectate !== 'tv' && fview) {
      const step = Math.floor(game.spectateT / 8)
      if (step !== Math.floor((game.spectateT - dt) / 8)) {
        const ids = game.field.ordered().filter(r => !r.player && !r.out).map(r => r.id)
        const i = Math.max(0, ids.indexOf(game.spectate))
        game.spectate = ids[(i + 1) % Math.max(1, ids.length)] ?? game.spectate
      }
      const v = fview.views.find(x => x.r.id === game.spectate)
      if (v) {
        specTarget.position.set(v.r.wx, v.r.wy, v.r.wz)
        if (v.r.q) specTarget.quaternion.set(v.r.q[0], v.r.q[1], v.r.q[2], v.r.q[3])
        else specTarget.rotation.set(0, Math.atan2(v.r.hx, -v.r.hz), 0)
        specTarget.updateMatrixWorld()
        ren.camFollow = specTarget
      }
      ren.car.visible = !game.spectateHide
    } else { ren.camFollow = null; if (!game.spectateHide) ren.car.visible = true }
    if (!careerFired && careerEvents.length && game.field.ctrl.phase === 'racing' && game.field.t > 55) {
      careerFired = '1'
      if (careerEvents.includes('safety car')) game.field.ctrl.scDeploy('débris en piste')
      else if (careerEvents.includes('virtual safety car')) game.field.ctrl.vscDeploy('voiture arrêtée')
      if (careerEvents.includes('averse') && !game.weatherTarget) game.weatherTarget = game.env.weather === 'dry' ? 'wet' : 'rain'
    }
  }
  radioTelemetry(dt)
  camPrev.copy(cam.position)
  hud.update(game)
  tvOverlay.update(ren.cams.mode, game.car.speed, game.field ?? null, screen === 'drive', dt)
  audio.heli(screen === 'drive' && ren.cams.mode === 'tv')
  const ckMode = ren.cams.mode === 'cockpit'
  if (ckMode !== document.body.classList.contains('ck')) document.body.classList.toggle('ck', ckMode)
  const tcMode = ren.cams.mode === 'tcam'
  if (tcMode !== document.body.classList.contains('tc')) document.body.classList.toggle('tc', tcMode)
  wheel?.update(game, dt, ckMode || ren.cams.mode === 'free')
  const fl = game.session.flag, fe = $('hFlag')
  if (fe.dataset.f !== fl) { fe.dataset.f = fl; fe.hidden = fl === 'none' || fl === 'green' && game.autopilot; fe.className = 'flagban ' + fl; fe.textContent = FLAG_LABEL[fl]; document.body.classList.toggle('flagOn', !fe.hidden) }
  const dl = game.session.timing.delta, de = $('hDelta'), dtxt = isNaN(dl) || game.autopilot ? '' : (dl >= 0 ? '+' : '−') + Math.abs(dl).toFixed(2)
  if (de.textContent !== dtxt) { de.textContent = dtxt; de.hidden = !dtxt || !fe.hidden; de.className = 'deltachip ' + (dl <= 0 ? 'neg' : 'pos') }
  if (settings.adaptive && screen === 'drive' && adapt.sample(dtMs)) { if (ren.scale !== adapt.scale) ren.setScale(adapt.scale); ren.setFx(adapt.fx) }
  fpsAcc += dtMs; fpsN++; adapt.track(dtMs); trackFrame(dtMs)
  if (fpsN >= 30) { diag.fps = 1000 * fpsN / fpsAcc; if (settings.perf) $('perf').textContent = `${(1000 * fpsN / fpsAcc).toFixed(0)}/${pacer.target} i/s (écran ${pacer.refreshHz} Hz) · ${ren.q.label} · ${ren.r.info.render.calls} appels · ${(ren.r.info.render.triangles / 1e6).toFixed(2)} M tri. · éch. ${adapt.scale.toFixed(2)} · fx ${adapt.fx} · piste ${ren.tiles?.loaded.size ?? 0}/${ren.tiles?.total ?? 0} · ${adapt.stats()} · ${frameStats()}`; fpsAcc = 0; fpsN = 0 }
  const ka = $('steerKnob'); ka.style.setProperty('--s', String(st.steer))
}


// ---------- lot 7 : menu Apple, course rapide, week-end de GP (séances chronométrées, garage, résultats)
/** séance en cours : course rapide, séance d'un week-end, ou mode historique (contre-la-montre / essais / démo) */
interface Run { kind: 'quick' | 'weekend' | 'legacy'; id?: WkSessionId; laps: number; remaining: number; chequered: boolean; tel: Telemetry; lockPrev: boolean
  raceT: number; lightsT: number; lightsN: number; lightsHold: number; lightsDone: boolean; started: boolean; ended: boolean; ending?: boolean; lapsSeen?: number; lineSeen?: number; goT?: number; pen0: number; fuel: number }
let run: Run | null = null, menu!: Menu, garage: Garage | null = null, wk: Weekend | null = null
const sessionKindOf = (r: Run): SessionKind => r.kind === 'quick' ? 'race' : r.id ? sessionKind(r.id) : mode === 'demo' ? 'timetrial' : mode
const newRun = (kind: Run['kind'], laps: number, minutes: number, fuel: number): Run => ({ kind, laps, remaining: minutes * 60, chequered: false, tel: newTelemetry(), lockPrev: false,
  raceT: 0, lightsT: 0, lightsN: 0, lightsHold: 0.4 + Math.random() * 2.4, lightsDone: false, started: false, ended: false, pen0: 0, fuel })
const raceFuel = (laps: number) => Math.min(110, 2.45 * laps + 2) // E : ≈ 2,45 kg/tour à Spa (110 kg pour 44 tours)
function applyDriver(id: string) { const d = driverById(id); void ren.setDriver(id, d.team !== 'mercedes'); radio.driver = id }
function startQuick() {
  if (isGT(settings.profile.car)) { menu?.refresh(); return }
  const P = settings.profile; run = newRun('quick', P.laps, 0, raceFuel(P.laps))
  settings.damage = settings.damage ?? 'real'; startSession('race', true); setScreen('drive')
}
interface RuntimeGraphics { quality: QualityName; safe: boolean; mobile: boolean; ktx: boolean }
function updateRuntimeCircuitRoute(circuit: Circuit, inCareer: boolean) {
  rememberCircuit(circuit.id)
  const u = new URL(location.href)
  u.searchParams.set('circuit', circuit.id)
  for (const k of ['auto', 'careerAuto', 'careerReturn', 'careerCircuit']) u.searchParams.delete(k)
  if (inCareer) u.searchParams.set('careerCircuit', '1')
  history.replaceState(history.state, '', u.toString())
  document.title = 'PROJECT W11 — ' + circuit.name
  const sub = document.getElementById('brandSub'); if (sub) sub.textContent = 'Mercedes-AMG F1 W11 EQ Performance · ' + circuit.name
}
/** stands des autres circuits : perchoirs du muret, bandeaux d'équipe, emplacements peints (render/pitDress.ts) */
function dressPits() {
  const d = driverById(settings.profile.driver)
  return loadPitDress(game, ren, game.field?.player.team ?? d.team, String(d.num)).catch(e => dlog('stands : ' + (e as Error).message))
}
async function loadCircuitAccessories() {
  marshals = activeCircuit.marshals ? await fetch(activeCircuit.marshals).then(r => r.ok ? r.json() : null).catch(() => null) : null
  if (activeCircuit.spaPits && fview) {
    try { await loadSpaPits(game, ren, fview, carOfTeam(driverById(settings.profile.driver).team)) }
    catch (e) { dlog('stands : ' + (e as Error).message) }
  }
  else void dressPits()
  if (marshals && activeCircuit.marshals && ren.q.name !== 'low' && new URLSearchParams(location.search).get('marshals') !== '0') {
    crew = new MarshalCrew(ren.scene)
    try { await crew.load(marshals, activeCircuit.marshals, ren.ktxAny(), 260) }
    catch (e) { dlog('commissaires : ' + (e as Error).message); crew.dispose(); crew = null }
  } else crew = null
  screens?.bind(fview?.anchors ?? new Map())
  ensureCrews()
}
async function installCircuitRuntime(circuit: Circuit, track: TrackSurface, g: Game, graphics: RuntimeGraphics, rewireBus: boolean) {
  activeCircuit = circuit; game = g
  resetGarageCuts(); circGarRen = null; circDress = null; if (circGarGrp) { circGarGrp.removeFromParent(); circGarGrp = null }
  game.pit = pitData ? new Pitlane(pitData, circuit.pit) : null
  game.garage = null
  const canvas = document.getElementById('c') ?? document.getElementById('gl')
  if (!canvas) throw new Error('Canvas de rendu introuvable')
  ren = new Renderer(canvas as HTMLCanvasElement, graphics.quality, graphics, circuit)
  ren.onTile = bindPit
  ren.onCarChanged = () => { wheel = ren.rig ? new WheelDisplay(ren.rig.root) : null }
  fview?.rebindRenderer(ren)
  await ren.load(game, track, (label, f) => bootProgress(label, 0.05 + 0.80 * f))
  bootProgress('Tuiles de départ prêtes', 0.86)
  void ren.streamTiles(game)
  if (ren.track) { bindPit(ren.track); fview?.adoptScene(ren.track) }
  tower?.bind(game.field)
  applyCarPhysics(settings.profile.car)
  bootProgress('Préparation de la voiture…', 0.88)
  if (settings.profile.car !== 'w11') await ren.setCar(settings.profile.car).catch(e => dlog('voiture ' + settings.profile.car + ' : ' + (e as Error).message))
  const driver = settings.profile.driver, d = driverById(driver)
  bootProgress('Préparation du pilote…', 0.91)
  if (driver !== 'ham') await ren.setDriver(driver, d.team !== 'mercedes').catch(e => dlog('pilote ' + driver + ' : ' + (e as Error).message))
  radio.driver = driver
  wheel = ren.rig ? new WheelDisplay(ren.rig.root) : null
  bootProgress('Éléments du week-end…', 0.94)
  if (game.field && fview) await fview.load(game.field)
  await loadCircuitAccessories()
  if (rewireBus) wireRadio()
  adapt.baseMs = adapt.targetMs = 1000 / ren.q.fps
  applySettings()
  bootProgress('Circuit prêt', 1)
}
async function transitionRuntimeCircuit(id: CircuitId, inCareer: boolean): Promise<boolean> {
  const target = CIRCUITS[id]
  if (!target || !isCircuitEnabled(id)) return false
  if (transitioning) return false
  if (id === activeCircuit.id) { updateRuntimeCircuitRoute(target, inCareer); return true }
  transitioning = true
  const oldCircuit = activeCircuit, oldGame = game, oldRenderer = ren, oldPitData = pitData, oldScreen = screen
  const graphics: RuntimeGraphics = { quality: ren.q.name, safe: diag.safe, mobile: ren.mobile, ktx: rendererKtx }
  const oldCareerRoute = wk?.st.plan.careerRound != null || params.has('careerCircuit')
  let oldDisposed = false
  resetBootScreen(target); show('boot', true); $('bootGo').hidden = true; setBootMessage('Changement de circuit…')
  try {
    await oldRenderer.stopStreaming()
    const track = await loadTrack(target), targetPitData = pitData
    pitData = oldPitData
    fview?.root.removeFromParent(); fview?.resetCircuit()
    crew?.dispose(); crew = null; resetCrews(); resetSpaPits(); resetPitDress(); resetTimeTowers(); tower?.bind(null); screens?.bind(new Map()); garage = null; marshals = null
    oldDisposed = true
    await oldRenderer.dispose()
    activeCircuit = target; pitData = targetPitData
    applyCarPhysics(settings.profile.car)
    const nextGame = new Game(track, 'timetrial', target); nextGame.autopilot = true
    await installCircuitRuntime(target, track, nextGame, graphics, true)
    updateRuntimeCircuitRoute(target, inCareer)
    setScreen(oldScreen)
    dlog('transition runtime terminée : ' + oldCircuit.id + ' → ' + target.id)
    return true
  } catch (e) {
    dlog('transition runtime échouée : ' + (e as Error).message)
    try {
      if (oldDisposed) {
        resetBootScreen(oldCircuit); setBootMap(oldGame.track)
        fview?.root.removeFromParent(); fview?.resetCircuit()
        crew?.dispose(); crew = null; resetCrews(); resetSpaPits(); resetPitDress()
        if (ren !== oldRenderer) await ren.dispose().catch(() => {})
        activeCircuit = oldCircuit; pitData = oldPitData; game = oldGame
        applyCarPhysics(settings.profile.car)
        await installCircuitRuntime(oldCircuit, oldGame.track, oldGame, graphics, false)
        updateRuntimeCircuitRoute(oldCircuit, oldCareerRoute)
      } else {
        resetBootScreen(oldCircuit); setBootMap(oldGame.track)
        activeCircuit = oldCircuit; pitData = oldPitData; game = oldGame; ren = oldRenderer
        void oldRenderer.streamTiles(oldGame)
        bootProgress('Piste précédente conservée', 1)
      }
      setScreen(oldScreen)
    } catch (restoreError) {
      show('boot', true)
      fatal('Changement de piste interrompu', 'La piste précédente n’a pas pu être restaurée : ' + (restoreError as Error).message)
    }
    return false
  } finally {
    transitioning = false; last = performance.now(); skipAcc = 0
  }
}
function clearCareerRoute() {
  const u = new URL(location.href); u.searchParams.delete('careerAuto'); u.searchParams.delete('careerReturn')
  history.replaceState(history.state, '', u.toString())
}
function finishCareerMenu() { run = null; game.autopilot = true; setCam('tv'); menu.reset(); setScreen('menu') }
function returnCareerToMenu(clearWeekend = false) {
  if (clearWeekend) { Weekend.clear(); wk = null; run = null }
  const selected = trackForGrandPrix(settings.profile.circuit)
  if (clearWeekend && selected && isCircuitEnabled(selected) && selected !== activeCircuit.id) {
    void transitionRuntimeCircuit(selected, false).then(() => finishCareerMenu()); return
  }
  if (clearWeekend) updateRuntimeCircuitRoute(activeCircuit, false)
  finishCareerMenu()
}
function menuFromSession() {
  if (run?.kind === 'weekend') saveRun()
  const careerWeekend = wk?.st.plan.careerRound != null
  run = null; game.autopilot = true
  if (careerWeekend) { returnCareerToMenu(); return }
  setCam('tv'); menu.reset(); setScreen('menu')
}
function startCareer(fresh = false): boolean {
  const P = settings.profile
  if (isGT(P.car)) { menu?.refresh(); return false }
  const saved = fresh ? null : career ?? loadCareer()
  career = saved ?? newCareer(P.driver, P.difficulty)
  const driver = driverById(career.driver)
  P.driver = driver.id; P.car = carOfTeam(driver.team); P.difficulty = career.difficulty
  saveSettings(settings); applyDriver(P.driver); applyCarPhysics(P.car)
  void ren.setCar(P.car).catch(e => dlog('voiture ' + P.car + ' : ' + (e as Error).message))
  saveCareer(career)
  const cal = careerCalendar()
  if (career.round >= cal.length) {
    const driverChampions = leaders(career.points).map(([id]) => { const d = driverById(id); return `${d.first} ${d.last}` }).join(' / ')
    const teamChampions = leaders(career.constructors).map(([id]) => TEAMS[id]?.name ?? id).join(' / ')
    hud.toast(`Saison terminée · champion pilote : ${driverChampions} · champion constructeur : ${teamChampions}`, 7000); menu.refresh()
    if (screen === 'results') returnCareerToMenu(true)
    return true
  }
  const c = cal[career.round]
  const track = careerTrack(c.id)
  if (!track) { menu.refresh(); return true }
  if (track !== activeCircuit.id) {
    saveCareer(career); run = null
    void transitionRuntimeCircuit(track, true).then(ok => {
      if (ok) { if (startCareer()) clearCareerRoute() }
      else menu.refresh()
    })
    return false
  }
  updateRuntimeCircuitRoute(activeCircuit, true)
  const rng = new CareerRng((career.seed + career.round * 17) >>> 0)
  const weatherChoice = P.careerWeather ?? 'dynamic'
  const conditions = resolveCareerConditions(weatherChoice, rollWeather(c, rng), rollEvents(c, rng))
  const weather = conditions.weather
  careerEvents = conditions.events
  careerFired = ''
  const resume = wk?.st.plan.careerRound === career.round && wk.st.plan.circuit === c.id && wk.st.plan.driver === P.driver
  settings.weather = resume && weatherChoice === 'dynamic' ? wk!.st.plan.weather : weather
  if (resume && wk!.st.plan.weather !== settings.weather) { wk!.st.plan.weather = settings.weather; wk!.save() }
  settings.damage = 'real'
  game.setWeather(settings.weather)
  game.weatherTarget = careerEvents.includes('averse') ? (settings.weather === 'dry' || settings.weather === 'damp' ? 'wet' : 'rain') : null
  if (!resume) {
    const plan: WeekendPlan = {
      circuit: c.id, car: P.car, driver: P.driver, fpMin: [...P.fpMin] as [number, number, number], qMin: [...P.qMin] as [number, number, number],
      raceLaps: Math.min(c.laps, P.raceLaps), weather: settings.weather, damage: 'real', careerRound: career.round, skip: P.shortWeekend ? ['FP1', 'FP2'] : [],
    }
    wk = Weekend.create(plan)
  }
  hud.toast(`${c.gp} · ${settings.weather}${c.night ? ' · nuit' : ''} · ${careerEvents.join(', ') || 'rien à signaler'}`, 5200)
  startWeekend(false)
  return true
}
function startWeekend(fresh: boolean) {
  const P = settings.profile
  if (isGT(P.car)) { menu?.refresh(); return }
  if (fresh || !wk) {
    const plan: WeekendPlan = { circuit: P.circuit, car: P.car, driver: P.driver, fpMin: [...P.fpMin] as [number, number, number], qMin: [...P.qMin] as [number, number, number], raceLaps: P.raceLaps,
      weather: settings.weather, damage: settings.damage, skip: P.shortWeekend ? ['FP1', 'FP2'] : [] }
    wk = Weekend.create(plan); wk.st.fuel = 30
  }
  if (wk.st.plan.driver !== P.driver) { P.driver = wk.st.plan.driver; applyDriver(P.driver); saveSettings(settings) }
  settings.weather = wk.st.plan.weather as typeof settings.weather; settings.damage = wk.st.plan.damage
  newSessionRun(); if (wk.st.rem != null) run!.remaining = wk.st.rem
  openGarage()
}
/** joueur éliminé en Q1 / Q2 : les séances suivantes sont simulées (résultats approchés), on passe directement à la suite */
function skipEliminated(): boolean {
  if (!wk) return false
  let skipped = false
  while (!wk.done && (wk.cur === 'Q2' || wk.cur === 'Q3') && excludedFor(wk, wk.cur).includes(wk.st.plan.driver)) {
    const id = wk.cur, cls = approxSession(excludedFor(wk, id), Date.now() & 0xffff)
    wk.finish({ id, best: null, sectors: null, bestSectors: [Infinity, Infinity, Infinity], laps: 0, valid: 0, vmax: 0, lapTimes: [], penalties: 0, pos: 0, cls, simulated: true }); skipped = true
  }
  return skipped
}
function newSessionRun() {
  if (skipEliminated()) hud.toast('Éliminé : la suite des qualifications est simulée', 2600)
  const id = wk!.cur, laps = id === 'RACE' ? wk!.st.plan.raceLaps : 0
  const prevTel = run?.tel
  run = newRun('weekend', laps, sessionMinutes(wk!.st.plan, id), id === 'RACE' ? raceFuel(laps) : id.startsWith('Q') ? 8 : wk!.st.fuel)
  run.id = id; if (prevTel) run.tel = prevTel // l'ingénieur s'appuie sur la séance précédente tant qu'on n'est pas ressorti
}
function saveRun() { if (wk && run?.kind === 'weekend') { wk.st.rem = run.remaining; wk.st.fuel = run.id && run.id.startsWith('FP') ? run.fuel : wk.st.fuel; wk.save() } }
function openGarage() {
  if (!wk || !run) return
  if (run.id === 'RACE') { // pas de garage pendant la course : préparation sur la grille puis départ
    if (!run.started) { garage = makeGarage(); setScreen('garage'); garage.open(); return }
  }
  game.paused = true; garage = makeGarage(); setScreen('garage'); garage.open(); saveRun()
}
function makeGarage() {
  return new Garage($('garage'), {
    wk: wk!, setup: settings.setup, weather: settings.weather,
    fuel: () => run!.fuel, setFuel: kg => { run!.fuel = kg; if (run!.id?.startsWith('FP')) wk!.st.fuel = kg; if (run!.started) game.car.fuel = kg },
    telemetry: () => run!.tel, laps: () => run!.started ? game.session.timing.laps : [], best: () => run!.started ? game.session.timing.best?.time ?? null : null,
    remaining: () => run!.remaining, spend: sec => { run!.remaining = Math.max(0, run!.remaining - sec); if (run!.started) ffPending += sec }, started: () => run!.started,
    goOut: () => {
      if (run!.id !== 'RACE' && run!.remaining <= 0) { endSession(); return }
      if (!run!.started) { startSession(sessionKind(run!.id!), true) } else { applySettings(); game.car.fitTyres(settings.setup.compound, settings.blanketF, settings.blanketR); setScreen('drive'); if (game.beginGarageExit()) setCam('garage') }
      run!.tel = newTelemetry(); saveRun()
    },
    endSession: () => endSession(), menu: () => menuFromSession(), save: () => { applySettings(); saveRun() },
    shot: s => ren.show.setShot(s), lift: on => { ren.show.lift = on ? 1 : 0 }, say: () => {},
  })
}
function garageTick() { if (screen === 'garage' && garage && Math.random() < 0.1) garage.tick()
  // travail des mécaniciens : le reste du plateau continue de rouler pendant ce temps (avance rapide par tranches de 10 s)
  if (ffPending > 0 && game.field) { const k = Math.min(10, ffPending); ffPending -= k; game.field.advance(k) } }
/** fin de séance : résultat enregistré, écran de résultats */
// ── Phase 7 : habillage TV, classement d'arrivée, replay ─────────────────────────────────────────────
const rec = new ReplayRec()
let introCard: HTMLElement | null = null, tvMode = false
/** habillage TV : HUD et commandes masqués pendant les cinématiques ; le carton titre suit la durée de l'intro */
function tvChrome() {
  const on = ren.cams.mode === 'cine'
  if (on !== tvMode) { tvMode = on; document.body.classList.toggle('bc-tv', on) }
  if (introCard && !on) { const c = introCard; introCard = null; c.classList.remove('on'); setTimeout(() => c.remove(), 700) }
}
/** carton d'ouverture façon retransmission pendant le plan hélico / travelling de grille */
function tvIntro() {
  if (game.field) rec.reset(game.field)
  const laps = run?.laps ?? 0, e = game.env
  const wx = e.rainRate > 0.2 ? 'Pluie' : e.wetness > 0.25 ? 'Piste humide' : 'Sec'
  introCard?.remove()
  introCard = titleCard('Grand Prix', activeCircuit.name, `${laps} tour${laps > 1 ? 's' : ''} · ${wx} · ${game.field?.cars.length ?? 20} voitures`, 60000)
}
function gapTxt(x: { finished: boolean; finishT: number; laps: number; out: string | null }, ld: { finishT: number; laps: number }, i: number) {
  if (x.out) return x.out === 'Éliminé' ? '—' : 'ABANDON'
  if (i === 0) return fmt(x.finishT)
  if (x.laps < ld.laps) { const n = ld.laps - x.laps; return `+${n} tour${n > 1 ? 's' : ''}` }
  return x.finished && isFinite(x.finishT) && isFinite(ld.finishT) ? `+${(x.finishT - ld.finishT).toFixed(3)}` : ''
}
/** classement d'arrivée animé pendant l'orbite du damier */
function finishOverlay() {
  const F = game.field; if (!F) return
  const ord = F.ordered(), ld = ord[0]
  finishClassification(ord.map((x, i) => ({ pos: x.out ? 'NC' : i + 1, code: x.code, time: gapTxt(x, ld, i), me: x.player, color: teamAccent(x.team) })), 'Arrivée · classement', 7000)
}
const RP_SPEEDS = [1, 0.5, 0.25, 2, 4]
const rpP = new THREE.Vector3(), rpQ = new THREE.Quaternion(), rpFocus = new THREE.Vector3()
let rp: { t: number; playing: boolean; sp: number; cam: number; car: number; ui: ReplayUi; scrubbing?: boolean } | null = null
function replayAction() { return rec.length > 20 && game.field ? [{ label: 'Replay de la course', on: () => openReplay() }] : [] }
function rpCarName(k: number) { const F = game.field!; const r = F.cars[k]; if (!r) return ''; const d = driverById(r.id); return `${r.code} · ${d?.last ?? ''}`.trim() }
function rpSetCam() {
  if (!rp) return
  const m = REPLAY_CAMS[rp.cam]; ren.cams.setMode(m); rp.ui.camL.textContent = CAM_LABEL[m] ?? m
}
function openReplay() {
  const F = game.field; if (!F || rec.length < 2) return
  const me = F.cars.findIndex(r => r.player)
  const ui = replayBar({
    toggle: () => { if (!rp) return; rp.playing = !rp.playing; rp.ui.play.textContent = rp.playing ? '❚❚' : '▶︎' },
    seek: d => { if (rp) rp.t = THREE.MathUtils.clamp(rp.t + d, rec.t0, rec.t1) },
    scrub: u => { if (rp) rp.t = rec.t0 + (rec.t1 - rec.t0) * u },
    speed: () => { if (!rp) return; rp.sp = (rp.sp + 1) % RP_SPEEDS.length; rp.ui.spd.textContent = '×' + RP_SPEEDS[rp.sp] },
    cam: () => { if (!rp) return; rp.cam = (rp.cam + 1) % REPLAY_CAMS.length; rpSetCam() },
    car: d => { if (!rp) return; const F2 = game.field!; const ord = F2.ordered().map(r => F2.cars.indexOf(r)); const i = ord.indexOf(rp.car); rp.car = ord[(i + d + ord.length) % ord.length]; rp.ui.name.textContent = rpCarName(rp.car); ren.cams.setMode(REPLAY_CAMS[rp.cam]) },
    exit: () => closeReplay(),
  })
  // la course commence au départ (feux) : on démarre 3 s avant l'extinction si elle est encore dans l'anneau
  rp = { t: Math.max(rec.t0, (run?.goT != null ? rec.t0 : rec.t0)), playing: true, sp: 0, cam: 0, car: me < 0 ? 0 : me, ui }
  ui.name.textContent = rpCarName(rp.car)
  show('results', false); if (ren.show.active) ren.exitShowroom()
  ren.poseHook = car => { if (!rp || !game.field) return; rec.pose(rp.t, game.field.cars.length, car.position, car.quaternion) }
  // roues du joueur : rotation intégrée depuis la vitesse enregistrée (rayon ≈ 0,33 m), braquage enregistré
  const wAng = [0, 0, 0, 0]
  ren.wheelHook = (w, dt) => { if (!rp || !game.field) return
    const st = rec.pose(rp.t, game.field.cars.length, rpP, rpQ), sp = rp.playing ? RP_SPEEDS[rp.sp] : 0
    for (let i = 0; i < w.length; i++) { wAng[i] = (wAng[i] + st.v * dt * sp / 0.33) % (Math.PI * 2); w[i].angle = wAng[i]; w[i].steer = i < 2 ? st.steer : 0 } }
  ren.car.visible = true
  rpSetCam()
}
function closeReplay() {
  if (!rp) return
  rp.ui.dispose(); rp = null; ren.poseHook = null; ren.wheelHook = null; ren.camFollow = null; ren.streamFocus = null
  ren.enterShowroom(); ren.show.setShot('hero'); show('results', true)
}
function replayFrame(dt: number) {
  const F = game.field; if (!rp || !F) { closeReplay(); return }
  if (rp.playing) { rp.t += dt * RP_SPEEDS[rp.sp]; if (rp.t >= rec.t1) { rp.t = rec.t1; rp.playing = false; rp.ui.play.textContent = '▶︎' } }
  rec.apply(F, specTarget, rp.t) // positions du plateau (l'objet joueur est réécrit par poseHook)
  const k = rp.car, R = F.cars[k]
  if (R && !R.player) { rec.pose(rp.t, k, specTarget.position, specTarget.quaternion); specTarget.updateMatrixWorld(); ren.camFollow = specTarget }
  else ren.camFollow = null
  rpFocus.copy(R && !R.player ? specTarget.position : ren.car.position); ren.streamFocus = rpFocus
  const u = (rp.t - rec.t0) / Math.max(1e-3, rec.t1 - rec.t0); rp.ui.scrub.value = String(Math.round(u * 1000))
  game.advance(0)
  ren.frame(game, dt, 0)
  if (fview) fview.update(F, dt, ren.cams.cam)
}
function endSession() {
  if (!run || run.ended) return
  run.ended = true
  const T = game.session.timing, laps = run.started ? T.laps : [], best = laps.filter(l => l.valid).reduce<number | null>((a, l) => a == null || l.time < a ? l.time : a, null)
  const pen = game.penalties - run.pen0
  const r: SessionResult = { id: run.id ?? 'RACE', best, sectors: T.best?.sectors ?? null, bestSectors: run.started ? [...T.bestSectors] : [Infinity, Infinity, Infinity], laps: laps.length, valid: laps.filter(l => l.valid).length,
    vmax: run.tel.vmax, lapTimes: laps.map(l => l.valid ? l.time : -l.time), penalties: pen, pos: 1 }
  if (sessionKindOf(run) === 'race') { r.total = laps.length >= run.laps ? T.lapStart - (run.goT ?? 0) + pen : undefined; r.dnf = laps.length < run.laps }
  let table: ReturnType<typeof fieldTable> | undefined
  const F = game.field
  if (F) {
    // En championnat, laisse le plateau finir après le damier avant de figer les points.
    if (run.kind === 'weekend' && wk?.st.plan.careerRound != null && F.kind === 'race' && F.ctrl.phase === 'chequered') {
      let guard = 0
      while (F.ctrl.phase === 'chequered' && guard++ < 600) F.advance(1)
    }
    // qualif : on laisse le plateau finir ses tours lancés (avance rapide jusqu'au drapeau + 100 s)
    if (F.kind === 'qualifying') { let guard = 0; while (F.t < F.sessionLen + 100 && guard++ < 2000) F.advance(1) }
    const race = F.kind === 'race'
    table = fieldTable(race)
    const me = table.find(x => x.me)!; r.pos = typeof me.pos === 'number' ? me.pos : table.length
    if (race) { const p = F.player; r.dnf = !p.finished; r.total = p.finished ? p.finishT - F.ctrl.goT + p.pen + pen : undefined }
    const order = F.kind === 'qualifying' && run.kind === 'weekend' && run.id?.startsWith('Q') ? rankByLapTime(F.cars) : F.ordered()
    r.cls = order.map(x => ({ id: x.id, best: isFinite(x.best) ? x.best : null, laps: x.laps, out: x.out === 'Éliminé' ? null : x.out, pen: x.pen }))
    if (run.id === 'Q2' || run.id === 'Q3' || run.id === 'Q1') r.cls = r.cls.filter(x => !(excludedFor(wk!, run!.id!).includes(x.id)))
    const gp: Record<string, number> = {}; for (const x of F.cars) if (x.gridPen) gp[x.id] = x.gridPen; r.gridPen = gp
    if (run.id === 'Q2') r.q2tyre = settings.setup.compound
  }
  game.paused = true; audio.setMuted(true)
  if (run.kind === 'quick') {
    showResults($('results'), { title: 'Course rapide', eyebrow: `Spa-Francorchamps · ${run.laps} tour${run.laps > 1 ? 's' : ''}`, r, driver: settings.profile.driver, race: true, table,
      actions: [...replayAction(), { label: 'Rejouer', on: () => startQuick() }, { label: 'Menu', sec: true, on: () => { run = null; menu.reset(); setScreen('menu') } }] })
  } else if (run.kind === 'weekend' && wk) {
    const id = run.id!; wk.finish(r); wk.st.rem = undefined; wk.save()
    const nx = wk.done ? null : wk.cur
    const out = id === 'Q1' ? r.pos > 15 : id === 'Q2' ? r.pos > 10 : false
    const note = id === 'Q1' || id === 'Q2' ? (out ? `Éliminé en ${id} (P${r.pos}) — tu pars ${r.pos}e sur la grille (hors pénalités).` : `Qualifié pour ${id === 'Q1' ? 'Q2 (15 premiers)' : 'Q3 (10 premiers)'} · P${r.pos}.`) + (id === 'Q2' && !out ? ' Règle 2020 : départ avec les pneus de ton meilleur tour de Q2.' : '')
      : id === 'Q3' ? (r.pos === 1 ? 'POLE POSITION !' : `P${r.pos} sur la grille (hors pénalités).`) : undefined
    let careerFinished = false, careerPoints = 0
    let nextCareer: ReturnType<typeof careerCalendar>[number] | null = null
    if (id === 'RACE' && career && wk.st.plan.careerRound === career.round) {
      const round = careerCalendar()[career.round]
      if (round) {
        const finishTable = table ?? []
        const fastest = F?.cars.filter(x => Number.isFinite(x.best) && x.best > 0 && !x.out).sort((a, b) => a.best - b.best)[0]?.id
        const rows = finishTable.map((row, i) => {
          const racer = F?.cars.find(x => x.code === row.code)
          return { id: racer?.id ?? row.code.toLowerCase(), pos: i + 1, dnf: !racer || !!racer.out || !racer.finished || row.pos === 'AB', fl: racer?.id === fastest }
        })
        if (!rows.length) rows.push({ id: career.driver, pos: r.pos, dnf: !!r.dnf, fl: false })
        const before = career.points[career.driver] ?? 0
        award(career, round.id, rows, { weather: wk.st.plan.weather, simulated: false })
        careerPoints = (career.points[career.driver] ?? 0) - before
        careerFinished = true
        nextCareer = careerCalendar()[career.round] ?? null
        menu.refresh()
      }
    }
    const seasonChampions = careerFinished && !nextCareer && career ? ` · champion pilote : ${leaders(career.points).map(([id]) => { const d = driverById(id); return `${d.first} ${d.last}` }).join(' / ')} · champion constructeur : ${leaders(career.constructors).map(([id]) => TEAMS[id]?.name ?? id).join(' / ')}` : ''
    const careerNote = careerFinished
      ? `Championnat · ${careerPoints} pt${careerPoints === 1 ? '' : 's'} cette manche · ${career!.points[career!.driver] ?? 0} au total · classement pilote P${playerPos(career!)}${nextCareer ? ` · prochaine manche : ${nextCareer.gp}` : ' · saison terminée'}${seasonChampions}`
      : undefined
    const resultNote = [note, careerNote].filter(Boolean).join(' ') || undefined
    const careerActions = careerFinished ? [
      nextCareer ? { label: `Manche suivante · ${nextCareer.gp}`, on: () => { startCareer() } } : { label: 'Terminer le championnat', on: () => returnCareerToMenu(true) },
      { label: 'Menu', sec: true, on: () => returnCareerToMenu(true) },
    ] : null
    showResults($('results'), { title: WK_LABEL[id], eyebrow: careerFinished ? `Championnat · ${careerCalendar().find(c => c.id === wk!.st.plan.circuit)?.gp ?? wk.st.plan.circuit}` : `Résultats · Grand Prix de Belgique`, r, driver: wk.st.plan.driver, race: id === 'RACE', note: resultNote, table,
      summary: nx ? undefined : wk.st.results,
      actions: [...(id === 'RACE' ? replayAction() : []), ...(careerActions ?? (nx ? [{ label: `Continuer · ${WK_LABEL[nx]}`, on: () => { newSessionRun(); openGarage() } }, { label: 'Menu', sec: true, on: () => menuFromSession() }]
        : [{ label: 'Terminer le week-end', on: () => { Weekend.clear(); wk = null; run = null; menu.reset(); setScreen('menu') } }]))] })
    if (careerFinished) {
      radio.say(`script_career_points_${careerPoints}`, 0)
      if (nextCareer) radio.say(`script_next_round_${nextCareer.id}`, 0)
    }
  }
  setScreen('results'); ren.show.setShot('hero')
}
/** avant la physique : feux de départ (frein tenu jusqu'à l'extinction) */
function runPre(dt: number) {
  const r = run!
  const F = game.field
  if (sessionKindOf(r) === 'race' && !r.lightsDone && F) {
    const C = F.ctrl
    // joueur immobile au départ du tour de formation : le plateau ne peut pas le doubler → formation passée (E)
    if (C.phase === 'formation' && F.t > 12 && F.player.dist < (F.player as unknown as { _f0?: number })._f0! + 5) skipFormation()
    if (C.placePlayerRequest) { C.placePlayerRequest = false; const g = F.gridPos(F.player.slot); game.car.placeAt(g.s, g.d, 0); game.snapshot(); F.syncPlayer(game.car); C.jumpRef = { s: game.car.s, ok: C.phase === 'lights' } }
    syncRaceSkipButton(F, show)
    $('lights').hidden = C.phase !== 'lights'
    if (C.phase === 'lights' && C.lightsN !== r.lightsN) { r.lightsN = C.lightsN; document.querySelectorAll('#lights i').forEach((e, i) => e.classList.toggle('on', i < C.lightsN)); if (C.lightsN > 0) audio.beep(660); if (C.lightsN === 1 && ren.cams.mode === 'cine') setCam(settings.camera) }
    if (C.phase === 'racing') {
      r.lightsDone = true; document.querySelectorAll('#lights i').forEach(e => e.classList.remove('on')); $('lights').hidden = true; show('bSkipF', false); hud.toast('Extinction des feux !', 1600)
      r.raceT = 0; r.goT = game.time
      // chronométrage du joueur remis à zéro à l'extinction des feux (le tour de formation ne compte pas)
      const fl = game.session.flag; game.session = new Session(game.track.length, 'race', game.circuit); game.session.setFlag(fl === 'none' ? 'green' : fl, 2)
    }
    return
  }
  if (sessionKindOf(r) === 'race' && !r.lightsDone) {
    r.lightsT += dt; const n = Math.min(5, Math.floor(r.lightsT))
    if (n !== r.lightsN) { r.lightsN = n; document.querySelectorAll('#lights i').forEach((e, i) => e.classList.toggle('on', i < n)); if (n > 0) audio.beep(660) }
    game.ctl.brake = 1
    if (r.lightsT >= 5 + r.lightsHold) { r.lightsDone = true; document.querySelectorAll('#lights i').forEach(e => e.classList.remove('on')); setTimeout(() => show('lights', false), 900); hud.toast('Extinction des feux !', 1600); r.raceT = 0; r.goT = game.time }
  }
}
/** après la physique : chrono de séance, drapeau à damier, télémétrie, arrêt au stand → garage */
function runPost(dt: number) {
  const r = run!, ev = game.events, c = game.car, k = sessionKindOf(r)
  if (r.ended) return
  const w = c.wheels
  const locking = c.brakeApplied > 0.1 && c.speed > 12 && w.some(x => x.contact && Math.abs(x.omega * x.r) < c.speed * 0.5)
  sampleTelemetry(r.tel, { speed: c.speed, tyreT: [w[0].tyre.temp, w[1].tyre.temp, w[2].tyre.temp, w[3].tyre.temp], brakeT: Math.max(...w.map(x => x.brakeT)), locking, scrape: game.maxScrape,
    alphaF: (w[0].alpha + w[1].alpha) / 2, alphaR: (w[2].alpha + w[3].alpha) / 2, steer: game.ctl.steer, dt }, r.lockPrev)
  r.lockPrev = locking
  const sc = $('hSess')
  if (k === 'race' && game.field) {
    const F = game.field, p = F.player
    syncRaceSkipButton(F, show)
    if (r.lightsDone) r.raceT += dt
    const txt = !r.lightsDone ? 'Départ · feux' : `P${p.pos} · Tour ${Math.min(p.laps + 1, r.laps)}/${r.laps}`; if (sc.textContent !== txt) sc.textContent = txt; sc.hidden = false
    if (p.laps !== r.lapsSeen) { r.lapsSeen = p.laps; if (p.laps === r.laps - 1 && r.laps > 1 && !F.chequered) hud.toast('Dernier tour !', 2000) }
    if (F.chequered && !r.chequered && (p.finished || p.laps >= r.laps)) { r.chequered = true; game.session.setFlag('chequered', 999); hud.toast(`Drapeau à damier · P${p.pos}`, 3000); setCam('cine'); ren.cams.startCine('finish', 7, settings.camera); finishOverlay(); setTimeout(endSession, 7000) }
  } else if (k === 'race') {
    if (r.lightsDone) r.raceT += dt
    const done = game.session.timing.laps.length
    const txt = `Tour ${Math.min(done + 1, r.laps)}/${r.laps}`; if (sc.textContent !== txt) sc.textContent = txt; sc.hidden = false
    if (done !== r.lapsSeen) { r.lapsSeen = done; if (done === r.laps - 1 && r.laps > 1) hud.toast('Dernier tour !', 2000) }
    if (done >= r.laps && !r.chequered) { game.session.setFlag('chequered', 999); r.chequered = true; hud.toast('Drapeau à damier · P1', 3000); setCam('cine'); ren.cams.startCine('finish', 7, settings.camera); setTimeout(endSession, 7000) }
  } else if (r.kind === 'weekend') {
    r.remaining = Math.max(0, r.remaining - dt)
    const txt = `${WK_SHORT[r.id!]} · ${fmtClock(r.remaining)}`; if (sc.textContent !== txt) sc.textContent = txt; sc.hidden = false
    if (r.remaining <= 0 && !r.chequered) { r.chequered = true; game.session.setFlag('chequered', 999); radio.say('script_finish', 0); hud.toast('Drapeau à damier · termine ton tour', 3200) }
    // franchissement de la ligne (tour bouclé ou tour de sortie) après le damier, ou entrée aux stands → fin de séance
    const line = game.session.timing.laps.length + (game.session.timing.lapStart >= 0 ? 1 : 0)
    if (r.lineSeen == null || !r.chequered) r.lineSeen = line
    if (r.chequered && !r.ending && (line !== r.lineSeen || ev.pitEntry || game.inPit)) { r.ending = true; setTimeout(endSession, 1500) }
    if (ev.pitEntry && !r.chequered) hud.toast('Arrête-toi devant ton garage (2 s) pour voir l’ingénieur', 3000)
    if (ev.pitStop && !r.chequered && !r.ending) setTimeout(() => { if (screen === 'drive' && run === r) openGarage() }, 400)
  }
}
/** choix des pneus à l'arrêt : ouvert à l'entrée de la voie (sauf essais/qualif du week-end, où l'ingénieur ouvre le garage) */
function pitTyreTick(ev: typeof game.events) {
  if (ev.pitEntry && !game.autopilot && !(run?.kind === 'weekend' && game.session.kind !== 'race')) {
    tyrePick ??= new TyrePick()
    const F = game.field, c = game.car, laps = F ? F.laps : 0, left = F ? Math.max(0, F.laps - F.player.laps) : 0
    tyrePick.show(c.setup.compound, TyrePick.advise(game.env.wetness, left, laps, c.setup.compound, game.wx ? game.wx.forecastRain(110 * game.wx.speed) : 0))
  }
  if (tyrePick?.open) {
    game.pitTyre = tyrePick.choice
    if (ev.pitStop) { const n = ({ C4: 'tendres', C3: 'mediums', C2: 'durs', I: 'intermédiaires', W: 'pluie' } as Record<string, string>)[game.car.setup.compound] ?? game.car.setup.compound; hud.toast('Pneus ' + n + ' montés', 2200); tyrePick.hide() }
    else if (ev.pitExit || (!game.inPit && !game.pitCommit) || game.autopilot || screen !== 'drive') { tyrePick.hide(); game.pitTyre = null }
  }
}
// ---------- radio de l'ingénieur : branchée sur le bus d'événements (src/core/events.ts) + télémétrie
const radio = new Radio()
let radioPoll = 0, lapsDone = 0
let radioSectorBest = [Infinity, Infinity, Infinity]
let radioRedFlagActive = false
const radioModeName = (kind: SessionKind) => kind === 'practice' ? 'Essais' : kind === 'qualifying' ? 'Qualification' : kind === 'race' ? 'Course' : 'Contre-la-montre'
const radioDriverName = (id: string) => { const d = driverById(id); return `${d.first} ${d.last}` }
function radioPositionReport(): string {
  const F = game.field
  if (!F) return `${radioModeName(game.session.kind)} · pas de plateau IA dans cette séance. Je peux te donner tes temps et l’état de la voiture.`
  const A = F.ordered().filter(r => !r.out), p = F.player, i = A.indexOf(p)
  if (i < 0) return `${radioModeName(F.kind)} · classement momentanément indisponible; je n’ai pas de position fiable.`
  if (F.kind === 'race') {
    const ahead = A[i - 1], behind = A[i + 1]
    if (ahead) return `Course · P${p.pos}. ${radioDriverName(ahead.id)} est devant${Number.isFinite(p.int) ? ` à ${Math.max(0, p.int).toFixed(1)} s` : ''}. Garde ta trajectoire et choisis toi-même si tu veux attaquer.`
    if (behind) return `Course · tu es P${p.pos}, en tête. ${radioDriverName(behind.id)} est derrière${Number.isFinite(behind.int) ? ` à ${Math.max(0, behind.int).toFixed(1)} s` : ''}.`
    return `Course · tu es P${p.pos}; aucun écart fiable disponible pour le moment.`
  }
  const ahead = A[i - 1]
  if (ahead) return `${radioModeName(F.kind)} · P${p.pos}. ${radioDriverName(ahead.id)} est devant${Number.isFinite(p.int) ? ` à ${Math.max(0, p.int).toFixed(3)} s` : ', mais son écart chronométré n’est pas encore disponible'}.`
  return `${radioModeName(F.kind)} · P${p.pos}${Number.isFinite(p.best) ? `, meilleur tour ${fmt(p.best)}` : ', pas encore de tour chronométré'}.`
}
function radioUpcomingCareerRound() {
  if (!career) return null
  const currentCareerRace = run?.kind === 'weekend' && run.id === 'RACE' && wk?.st.plan.careerRound === career.round
  return careerCalendar()[career.round + (currentCareerRace ? 1 : 0)] ?? null
}
function radioCareerReport(): string {
  if (!career) return 'Aucun championnat actif dans cette session. Je peux te donner ta position en course et tes temps.'
  const driverPts = career.points[career.driver] ?? 0
  const driverOrder = Object.entries(career.points).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const driverPos = Math.max(1, driverOrder.findIndex(([id]) => id === career!.driver) + 1)
  const leaderPts = driverOrder[0]?.[1] ?? driverPts
  const gap = Math.max(0, leaderPts - driverPts)
  const leaderName = driverOrder[0] ? radioDriverName(driverOrder[0][0]) : 'le leader'
  const teamId = driverById(career.driver).team
  const teamPts = career.constructors[teamId] ?? 0
  const teamOrder = Object.entries(career.constructors).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const teamPos = Math.max(1, teamOrder.findIndex(([id]) => id === teamId) + 1)
  const teamName = TEAMS[teamId]?.name ?? teamId
  const next = radioUpcomingCareerRound()
  const inRace = run?.kind === 'weekend' && run.id === 'RACE' && wk?.st.plan.careerRound === career.round
  const leadText = gap === 0 ? 'à égalité en tête' : `${gap} pt${gap === 1 ? '' : 's'} derrière ${leaderName}`
  return `${inRace ? 'Avant le résultat de cette manche, ' : ''}championnat pilotes : ${driverPts} pt${driverPts === 1 ? '' : 's'}, P${driverPos}, ${leadText}. Constructeurs : ${teamName}, ${teamPts} pt${teamPts === 1 ? '' : 's'}, P${teamPos}.${next ? ` Prochaine manche : ${next.gp}.` : ' Saison terminée.'}`
}
function radioNextRoundReport(): string {
  if (!career) return 'Aucun championnat actif; le calendrier de la saison n’est pas chargé.'
  const next = radioUpcomingCareerRound()
  return next ? `Prochaine manche confirmée : ${next.gp}. On garde le résultat de cette séance pour préparer la suite.` : 'Le championnat est terminé. Il n’y a pas de prochaine manche.'
}
function radioTimingReport(): string {
  const T = game.session.timing, valid = T.laps.filter(x => x.valid), last = valid[valid.length - 1]
  const sectors = radioSectorBest.map((s, i) => Number.isFinite(s) ? `S${i + 1} ${s.toFixed(3)} s` : `S${i + 1} —`).join(' · ')
  return `${radioModeName(game.session.kind)} · ${last ? `dernier tour valide ${fmt(last.time)}` : 'aucun tour valide terminé'}; ${T.best ? `meilleur ${fmt(T.best.time)}` : 'pas encore de meilleur tour'}. ${sectors}.`
}
function radioCarReport(): string {
  const c = game.car, temp = c.wheels.reduce((a, w) => a + w.tyre.temp, 0) / Math.max(1, c.wheels.length)
  const off = c.damage.wheelOff.some(Boolean), punct = c.wheels.some(w => w.tyre.puncture > 0)
  const damage = c.damage.total > 0.01 ? `${Math.round(c.damage.total * 100)} % de dégâts détectés` : 'aucun dégât détecté'
  const tyre = off ? 'roue manquante' : punct ? 'crevaison détectée' : 'quatre roues présentes'
  return `Voiture · ${tyre}; ${damage}; pneus ${c.setup.compound}, ${Math.round(temp)} °C en moyenne; carburant ${c.fuel.toFixed(1)} kg; ERS ${Math.round(c.ers.soc / 4e6 * 100)} %.`
}
function radioStrategyReport(): string {
  const F = game.field, wet = game.env.wetness, c = game.car
  const surface = wet > 0.75 ? 'très mouillée' : wet > 0.3 ? 'mouillée' : wet > 0.08 ? 'humide' : 'sèche'
  const slick = c.setup.compound !== 'I' && c.setup.compound !== 'W'
  if (game.session.kind === 'race') {
    const lap = F ? Math.min(F.player.laps + 1, F.laps) : game.session.timing.laps.length + 1
    const advice = wet > 0.35 && slick ? 'La piste est mouillée avec des slicks; évalue l’adhérence avant de décider.' : wet < 0.18 && !slick ? 'La piste sèche; vérifie si les pneus pluie restent adaptés.' : 'Surveille l’usure et l’adhérence au fil du relais.'
    return `Course · tour ${lap}${F ? ` sur ${F.laps}` : ''}; piste ${surface} (${Math.round(wet * 100)} %); pneus ${c.setup.compound}. ${advice} Aucun arrêt ne sera lancé par la radio : c’est toi qui pilotes et décides.`
  }
  return `${radioModeName(game.session.kind)} · piste ${surface} (${Math.round(wet * 100)} %); pneus ${c.setup.compound}. ${slick ? 'Construis le rythme progressivement et compare tes secteurs.' : 'Les pneus pluie sont montés; surveille l’évolution de la piste.'}`
}
function askRadio() {
  if (!game || screen !== 'drive') return
  if (game.autopilot) { hud.toast('La radio est disponible quand tu as repris le contrôle', 2200); return }
  const answer = (question: string, key: string, report: () => string) => () => {
    radio.say(question, 0)
    radio.sayText(report(), 2, `radio-answer-${key}-${Math.floor(performance.now())}`, 0)
  }
  const choices = career ? [
    { label: 'Championnat', onSelect: answer('script_questions_championnat_pilote', 'career', radioCareerReport) },
    { label: 'Manche suivante', onSelect: answer('script_questions_prochaine_manche_pilote', 'next', radioNextRoundReport) },
    { label: 'Position / écart', onSelect: answer('script_questions_championnat_pilote', 'position', () => `${radioPositionReport()} ${radioCareerReport()}`) },
    { label: 'Voiture / pneus', onSelect: answer('script_questions_pneus_reglages_plan_pilote', 'car', () => `${radioCarReport()} ${radioStrategyReport()}`) },
  ]
    : [
      { label: 'Position / pilotes', onSelect: answer('script_driver_call', 'position', radioPositionReport) },
      { label: 'Temps / secteurs', onSelect: answer('script_driver_call', 'times', radioTimingReport) },
      { label: 'État voiture', onSelect: answer('script_questions_pneus_reglages_plan_pilote', 'car', radioCarReport) },
      { label: 'Pneus / météo', onSelect: answer('script_questions_pneus_reglages_plan_pilote', 'strategy', radioStrategyReport) },
    ]
  radio.say('script_driver_call', 0, 'Pose ta question à l’ingénieur.', choices)
}
function wireRadio() {
  const b = game.bus, live = () => screen === 'drive' && !game.autopilot
  b.on('lap', e => {
    if (e.t !== 'lap' || !live()) return
    lapsDone++
    if (!e.valid) { radio.say('script_lap_invalid', 5); return }
    const T = game.session.timing, valid = T.laps.filter(x => x.valid)
    const previous = valid.length > 1 ? valid[valid.length - 2].time : null
    const report = assessLap(e.time, previous, e.best, game.session.kind)
    if (report) radio.say(report.script, 0, report.text)
    radio.sayClips(['seg_temps_au_tour', ...radio.timeClips(e.time)], 1, `laptime-${lapsDone}`)
    const third = T.lastLap?.sectors[2]
    const sector = assessSector(3, third ?? NaN, radioSectorBest[2], game.session.kind)
    radioSectorBest = [...T.bestSectors]
    if (sector) {
      if (sector.script) radio.say(sector.script, 0, sector.text)
      else radio.sayText(sector.text, 1, `sector-3-${lapsDone}`, 0)
    }
  })
  b.on('sector', e => {
    if (e.t !== 'sector' || !live() || e.n < 0 || e.n > 1) return
    const T = game.session.timing, sector = assessSector(e.n + 1, T.sectors[e.n] ?? NaN, radioSectorBest[e.n], game.session.kind)
    if (!sector) return
    if (sector.script) radio.say(sector.script, 0, sector.text)
    else radio.sayText(sector.text, 1, `sector-${e.n + 1}-${lapsDone}`, 0)
  })
  b.on('invalid', e => { if (e.t === 'invalid' && live()) radio.say('script_track_limits', 15) })
  b.on('flag', e => {
    if (e.t !== 'flag' || !live()) return
    const f = e.flag
    if (f === 'red') {
      if (radioRedFlagActive) return
      radioRedFlagActive = true
      radio.sayText(redFlagGuidance(game.car.damage.total >= 0.85), 4, `red-flag-${lapsDone}`, 0)
      return
    }
    if (radioRedFlagActive && !game.field?.ctrl.red && game.session.flag !== 'red') { radioRedFlagActive = false; radio.clearPrompt() }
    const id = f === 'yellow' ? 'script_flag_yellow' : f === 'double' ? 'script_flag_double' : f === 'green' ? 'script_flag_green' : ''
    if (id) radio.say(id, f === 'double' ? 0 : 8)
    else if (f === 'blackwhite') radio.sayText('Avertissement pour limites de piste. Reste dans les lignes blanches et garde une marge.', 3, `limits-warning-${lapsDone}`, 3)
    else if (f === 'blue') radio.sayText('Drapeau bleu : garde une trajectoire prévisible et laisse passer la voiture plus rapide sans manœuvre brusque.', 3, `blue-flag-${lapsDone}`, 3)
    else if (f === 'sc' || f === 'vsc') radio.sayText(f === 'sc' ? 'Safety Car : respecte les consignes et conserve une distance régulière. La radio ne pilote pas la voiture.' : 'VSC : respecte le delta affiché et évite d’accélérer au-delà. La radio ne commande aucune action.', 3, `${f}-flag-${lapsDone}`, 3)
  })
  b.on('impact', e => { if (e.t === 'impact' && live() && e.k > 0.6) radio.say('script_contact', 30, 'Impact détecté. Garde le contrôle; on vérifie les dégâts.') })
  b.on('damage', e => {
    if (e.t !== 'damage' || !live() || settings.damage === 'off' || radioRedFlagActive) return
    const d = game.car.damage
    const id = d.frontWing > 0.4 ? 'script_damage_front' : d.floor > 0.4 ? 'script_damage_floor' : 'script_damage_minor'
    const location = d.frontWing > 0.4 ? 'à l’aileron avant' : d.floor > 0.4 ? 'au fond plat' : 'sur la voiture'
    const text = `Dégâts détectés ${location} (${Math.round(d.total * 100)} % au total). Ralentis si la voiture est instable; choisis toi-même si tu veux continuer prudemment ou t’arrêter dans un endroit sûr.`
    radio.say(id, 18, text)
  })
  b.on('pitEntry', () => { if (live()) radio.say('script_pit_entry', 30) })
  b.on('pitExit', () => { if (live()) radio.say('script_pit_exit', 30) })
  b.on('pitSpeeding', () => { if (live()) radio.say('script_pit_speed', 30) })
  b.on('reset', () => { if (live()) radio.say('script_reset', 120) })
}
/** télémétrie lue toutes les 2 s : pneus hors fenêtre, freins, ERS vide, blocage de roue */
function radioTelemetry(dt: number) {
  { const c = game.car, k = c.wheels.map(w => w.tyre.puncture > 0 ? 1 : 0).join('') + c.damage.wheelOff.map(o => o ? 1 : 0).join('')
    if (k !== lastPunct) { const n = ['avant gauche', 'avant droite', 'arrière gauche', 'arrière droite']
      const i = c.wheels.findIndex((w, j) => w.tyre.puncture > 0 && lastPunct[j] !== '1'), j = c.damage.wheelOff.findIndex((o, q) => o && lastPunct[4 + q] !== '1')
      if (j >= 0) { const where = wheelLocation(j) ?? n[j], text = punctureGuidance(where, true); hud.toast(text, 4200); radio.sayText(text, 4, `wheel-off-${j}-${lapsDone}`, 0) }
      else if (i >= 0) { const where = wheelLocation(i) ?? n[i], text = punctureGuidance(where); hud.toast(text, 4200); radio.sayText(text, 4, `puncture-${i}-${lapsDone}`, 0) }
      lastPunct = k } }
  radioPoll += dt; if (radioPoll < 2 || screen !== 'drive' || game.autopilot) return; radioPoll = 0
  const c = game.car, w = c.wheels, T = w.reduce((a, x) => a + x.tyre.temp, 0) / 4
  if (T > 118) radio.say('script_tyre_hot', 120, `Pneus chauds : ${Math.round(T)} °C en moyenne. Évite les glissades et protège-les.`)
  else if (T < 62 && c.speed > 40 && lapsDone >= 1) radio.say('script_tyre_cold', 120, `Pneus froids : ${Math.round(T)} °C en moyenne. Monte progressivement en rythme.`)
  const brakeT = Math.max(...w.map(x => x.brakeT))
  if (brakeT > 1050) radio.say('script_brake_hot', 120, `Freins très chauds : ${Math.round(brakeT)} °C au plus haut. Laisse-les refroidir sans freinages inutiles.`)
  if (c.ers.soc < 0.4e6 && c.speed > 50) radio.say('script_ers_low', 150)
  if (w.some(x => x.contact && x.omega * x.r < c.speed * 0.4 && c.speed > 25 && game.ctl.brake > 0.5)) radio.say('script_wheel_lock', 45)
}

async function main() {
  watchdog(60, 300)
  dlog(`démarrage · ${navigator.userAgent} · écran ${innerWidth}×${innerHeight} @${devicePixelRatio}`)
  try {
    resetBootScreen(activeCircuit)
    const track = await loadTrack()
    bootProgress('Trajectoire…', 0.05)
    await new Promise(r => setTimeout(r, 0))
    game = new Game(track, 'timetrial', activeCircuit)
    if (pitData) game.pit = new Pitlane(pitData, activeCircuit.pit)
    game.autopilot = true
    const QL = ['low', 'medium', 'high', 'ultra'] as const, q0 = (params.get('q') as typeof settings.quality) || settings.quality
    // un plantage précédent ne baisse PLUS la qualité d'image (résolution, textures, préréglage) : il réduit seulement la mémoire
    // résidente (fenêtre de tuiles, ombre) via memTier — avant, haute → moyenne → basse → sans échec rendait le jeu flou (9 déc.)
    void QL; const qn = q0 as typeof settings.quality
    // KTX2 (textures compressées GPU) sur mobile, ou forcé par ?ktx=1 ; ?ktx=0 pour le désactiver
    const ktx = params.has('ktx') ? params.get('ktx') !== '0' : diag.mobile
    rendererKtx = ktx
    const canvas = document.getElementById('c') ?? document.getElementById('gl')
    if (!canvas) throw new Error('Canvas de rendu introuvable')
    ren = new Renderer(canvas as HTMLCanvasElement, qn, { safe: diag.safe, mobile: diag.mobile, ktx, onLost: () => gpuLost(), memTier: diag.drop, res: (params.get('res') as typeof settings.res | null) ?? settings.res }, activeCircuit)
    ren.onTile = root => bindPit(root)
    adapt.setNoPost(!ren.q.gtao && !ren.q.bloom)
    diag.preset = (diag.safe ? 'sans échec (' + ren.q.name + ')' : ren.q.label) + ' · ' + detectDevice().model + ' · DPR max ' + ren.q.dprMax + (ktx ? ' · KTX2' : ' · WebP')
    dlog('préréglage ' + diag.preset)
    await ren.load(game, track, (label, f) => bootProgress(label, 0.05 + 0.80 * f))
    void ren.streamTiles(game) // reste de la piste en arrière-plan (tuiles proches d'abord)
    fview = new FieldView(ren)
    if (ren.track) { bindPit(ren.track); fview.adoptScene(ren.track) }
    if (activeCircuit.spaPits) void loadSpaPits(game, ren, fview, carOfTeam(driverById(settings.profile.driver).team)).catch(e => dlog('stands : ' + (e as Error).message))
    else void dressPits()
    screens = new PitScreens()
    ensureCrews()
    engineer = new Engineer()
    career = loadCareer()
    bootProgress('Plateau 2020…', 0.9)
    await fview.preload((done, total, team) => bootProgress('Voitures · ' + team, 0.9 + 0.08 * done / Math.max(1, total)))
    hud = new Hud(); hud.life = tyreLife; hud.buildTyreCard($('hud'))
    tower = new Tower()
    marshals = activeCircuit.marshals ? await fetch(activeCircuit.marshals).then(r => r.ok ? r.json() : null).catch(() => null) : null
    // commissaires animés : uniquement si les assets du circuit existent déjà ; aucune donnée de circuit ajoutée ici
    if (marshals && activeCircuit.marshals && ren.q.name !== 'low' && new URLSearchParams(location.search).get('marshals') !== '0') { crew = new MarshalCrew(ren.scene); void crew.load(marshals, activeCircuit.marshals, ren.ktxAny(), ren.q.name === 'medium' ? 160 : 260).catch(e => dlog('commissaires : ' + (e as Error).message)) }
    wireSkipButton(() => game.field, skipFormation, (message, duration) => hud.toast(message, duration), () => setScreen('drive'))
    void radio.load().then(() => dlog('radio : banque chargée')).catch(e => dlog('radio indisponible : ' + (e as Error).message))
    wireRadio()
    makeWheel()
    applySettings()
    wireUi(); syncWheelPad()
    // menu Apple (vitrine 3D) : pilote choisi appliqué dès le démarrage
    if (settings.profile.driver !== 'ham') applyDriver(settings.profile.driver); else radio.driver = 'ham'
    // lot 8 : la voiture suit l'équipe du pilote ; le volant affiché (écran) est recréé à chaque changement de voiture
    ren.onCarChanged = () => { makeWheel() }
    if (!isGT(settings.profile.car)) settings.profile.car = carOfTeam(driverById(settings.profile.driver).team)
    saveSettings(settings)
    applyCarPhysics(settings.profile.car)
    if (isGT(settings.profile.car)) { game.car.reconfigure(); game.rebuildLine() }
    audio.wantGT(isGT(settings.profile.car))
    if (settings.profile.car !== 'w11') void ren.setCar(settings.profile.car).then(() => applyDriver(settings.profile.driver)).catch(e => dlog('voiture ' + settings.profile.car + ' : ' + (e as Error).message))
    wk = Weekend.load()
    const S = settings
    menu = new Menu($('menu'), {
      profile: S.profile, get weather() { return S.weather }, set weather(v) { S.weather = v }, get weatherMode() { return S.weatherMode ?? 'dynamic' }, set weatherMode(v) { S.weatherMode = v }, get damage() { return S.damage }, set damage(v) { S.damage = v },
      save: () => saveSettings(S), setDriver: id => applyDriver(id), setCar: id => {
        applyCarPhysics(id); game.car.reconfigure(); game.rebuildLine(); audio.wantGT(isGT(id))
        void ren.setCar(id).then(() => applyDriver(settings.profile.driver)).catch(e => dlog('voiture ' + id + ' : ' + (e as Error).message))
      }, shot: sh => ren.show.setShot(sh),
      selectCircuit: id => {
        const circuit = trackForGrandPrix(id)
        if (!circuit || !isCircuitEnabled(circuit)) return false
        S.profile.circuit = id; saveSettings(S)
        if (circuit === CIRCUIT.id) return false
        const u = new URL(location.href); u.searchParams.set('circuit', circuit); u.searchParams.delete('auto'); location.href = u.toString()
        return true
      },
      startQuick: () => startQuick(), startWeekend: fresh => startWeekend(fresh),
      weekendInProgress: () => wk && !wk.done ? `${WK_SHORT[wk.cur]} · ${WK_LABEL[wk.cur]}` : null,
      startLegacy: k => startSession(k), openPanel: w => openPanel(w), bestLap: () => game.storedBest,
      careerLabel: () => {
        const c = career ?? loadCareer(); if (!c) return null
        const cal = careerCalendar(); const gp = cal[Math.min(c.round, cal.length - 1)]
        if (c.round >= cal.length) {
          const dc = leaders(c.points).map(([id]) => { const d = driverById(id); return `${d.first} ${d.last}` }).join(' / ')
          const tc = leaders(c.constructors).map(([id]) => TEAMS[id]?.short ?? id).join(' / ')
          return `Terminé · ${dc} / ${tc}`
        }
        return `P${playerPos(c)} · ${gp?.gp ?? ''} (${c.round + 1}/${cal.length})`
      },
      startCareer: fresh => startCareer(fresh),
    })
    setCam('tv')
    // mobile : départ sans GTAO et à 90 % de résolution ; l'adaptation remonte si l'iPhone tient 60 i/s
    adapt.baseMs = adapt.targetMs = 1000 / ren.q.fps
    // qualité réduite (mode sans échec / plantage antérieur) : TOUJOURS visible à l'écran, avec la raison
    if (diag.safe) {
      // bandeau discret : raison + bouton « Rétablir » (recharge en qualité normale) ; disparaît seul après 12 s
      const b = document.createElement('div'); b.className = 'qwarn'
      b.textContent = 'Qualité réduite : ' + (diag.safeReason || 'plantage GPU précédent') + ' '
      const k = document.createElement('button'); k.textContent = 'Rétablir'; k.style.cssText = 'margin-left:8px;pointer-events:auto;border:0;border-radius:8px;padding:2px 10px;font:inherit;background:#fff;color:#000'
      k.onclick = () => reloadSafe(false); b.appendChild(k); b.style.pointerEvents = 'auto'; document.body.appendChild(b)
      setTimeout(() => { b.style.transition = 'opacity .6s'; b.style.opacity = '0'; setTimeout(() => b.remove(), 700) }, 12000)
    }
    mountCircuitButton()
    bootProgress('Prêt', 1)
    bootDone()
    $('bootGo').hidden = false
    setBootMessage('Prêt · tourne l’iPhone en paysage')
    const go = async (automatic = false) => {
      $('bootGo').removeEventListener('click', bootClick)
      // dans le geste, SANS attendre : déverrouillage audio iOS puis autorisation gyroscope (les deux appels partent
      // synchrones dans le toucher). Le menu s'affiche tout de suite ; le son arrive quand il est décodé.
      dlog('toucher pour démarrer')
      void audio.init().then(() => { audio.setVolume(settings.volume); dlog('audio prêt'); if (audio.ctx && audio.radioIn) { radio.attach(audio.ctx, audio.radioIn); radio.setVolume(settings.radioVol) } }).catch(e => derr(e, 'audio'))
      menuMusic.arm()
      const gp = !automatic && settings.input.steerMode === 'gyro' ? input.enableGyro() : null
      setScreen('menu')
      // iPhone : démarrage léger, puis montée en qualité si aucune perte de contexte après 12 s
      if (gp && !(await gp)) { settings.input.steerMode = 'touch'; applySettings() }
    }
    const bootClick = () => { void go() }
    $('bootGo').addEventListener('click', bootClick)
    last = performance.now(); requestAnimationFrame(frame)
    if (params.has('auto')) { await go(); const k = params.get('auto') as SessionKind | 'demo'; if (k) startSession(k) }
    else if (params.has('careerAuto') || params.has('careerReturn')) {
      await go(true)
      if (params.has('careerAuto')) { if (startCareer()) clearCareerRoute() }
      else clearCareerRoute()
    }
    ;(window as unknown as { __w11: unknown }).__w11 = { get game() { return game }, get ren() { return ren }, diag, input, audio, settings, setCam, startSession, setScreen, openPanel, AudioEngine, CrowdAudio, get wheel() { return wheel }, tyreLife, pacer, menu, startQuick, startWeekend, endSession, openGarage, get run() { return run }, get wk() { return wk }, get fview() { return fview }, get pitBoard() { return pitBoard }, probePitWall: (x: number, z: number) => probePitWall(game, ren, x, z), probeGround: (x: number, z: number) => { const rc = new THREE.Raycaster(new THREE.Vector3(x, 400, z), new THREE.Vector3(0, -1, 0), 0, 900); const h = rc.intersectObjects(ren.scene.children, true).find(q => (q.object as THREE.Mesh).isMesh && !(q.object as THREE.InstancedMesh).isInstancedMesh && q.object.visible); if (!h) return null; const m = (q => Array.isArray(q.material) ? q.material[h.face?.materialIndex ?? 0] : q.material)(h.object as THREE.Mesh) as THREE.MeshStandardMaterial; return m?.name ?? '?' }, probeRay: (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far = 30) => { const rc = new THREE.Raycaster(new THREE.Vector3(ox, oy, oz), new THREE.Vector3(dx, dy, dz).normalize(), 0, far); return rc.intersectObjects(ren.scene.children, true).filter(q => (q.object as THREE.Mesh).isMesh && !(q.object as THREE.InstancedMesh).isInstancedMesh && q.object.visible).slice(0, 3).map(h => { const mm = (h.object as THREE.Mesh).material, m = (Array.isArray(mm) ? mm[h.face?.materialIndex ?? 0] : mm) as THREE.Material; return [+h.distance.toFixed(2), m?.name ?? '?', h.object.name] }) }, probeLayers: (x: number, z: number) => { const rc = new THREE.Raycaster(new THREE.Vector3(x, 400, z), new THREE.Vector3(0, -1, 0), 0, 900); return rc.intersectObjects(ren.scene.children, true).filter(q => (q.object as THREE.Mesh).isMesh && !(q.object as THREE.InstancedMesh).isInstancedMesh && q.object.visible).map(h => { const mm = (h.object as THREE.Mesh).material, m = (Array.isArray(mm) ? mm[h.face?.materialIndex ?? 0] : mm) as THREE.Material; return [+h.point.y.toFixed(2), m?.name ?? '?', h.object.name, h.face ? +h.face.normal.clone().transformDirection(h.object.matrixWorld).y.toFixed(2) : 0] }) }, get tower() { return tower }, skipFormation, get screen() { return screen }, get rec() { return rec }, openReplay, closeReplay, finishOverlay, tvIntro, get rp() { return rp }, tyrePick: () => (tyrePick ??= new TyrePick()), pitTyreTick, get pitCrews() { return pitCrews }, crewFrame, probeGarage: (team: string) => { const f = pitCrews?.frameOf(team); if (!f) return null; const out: unknown[] = []
      for (const hy of [0.5, 1.0, 2.3, 3.5]) { const rc = new THREE.Raycaster(new THREE.Vector3(f.stop.x, f.stopY + hy, f.stop.z), new THREE.Vector3(-f.ez.x, 0, -f.ez.z), 0, 30)
        out.push(hy + ': ' + rc.intersectObjects(ren.scene.children, true).filter(q => (q.object as THREE.Mesh).isMesh && q.object.visible).slice(0, 4).map(h => `${h.distance.toFixed(2)} ${h.object.name}${(h.object as THREE.InstancedMesh).isInstancedMesh ? '[I' + h.instanceId + ']' : ''} ${((h.object as THREE.Mesh).geometry.getAttribute('position').count)}v`).join(' | ')) }
      const o = { x: f.o.x - f.stop.x, z: f.o.z - f.stop.z }; out.push('façade à ' + Math.hypot(o.x, o.z).toFixed(2) + ' m')
      { const rc = new THREE.Raycaster(new THREE.Vector3(f.stop.x, f.stopY + 1.5, f.stop.z), new THREE.Vector3(-f.ez.x, 0, -f.ez.z), 0, 30)
        const h = rc.intersectObjects(ren.scene.children, true).find(q => (q.object as THREE.Mesh).isMesh && q.object.visible)
        if (h && h.face) { const m = h.object as THREE.Mesh, pa = m.geometry.getAttribute('position'), yaw = Math.atan2(f.ez.x, f.ez.z), c = Math.cos(yaw), sn = Math.sin(yaw)
          const L = [h.face.a, h.face.b, h.face.c].map(i => { const v = new THREE.Vector3().fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); const dx = v.x - f.o.x, dz = v.z - f.o.z; return [+(dx * c - dz * sn).toFixed(2), +(v.y - f.y).toFixed(2), +(dx * sn + dz * c).toFixed(2)] })
          out.push('tri ' + JSON.stringify(L) + ' parent ' + m.parent?.name + ' idx ' + !!m.geometry.index + ' grp ' + m.geometry.groups.length) } }
      return out }, wAct: (a: string) => document.querySelector<HTMLElement>(`[data-w="${a}"]`)?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) }
    ;(window as unknown as { __w11diag: unknown }).__w11diag = diag
  } catch (e) {
    console.error(e)
    setBootMessage('Erreur de chargement : ' + (e as Error).message)
    fatal('Le jeu n’a pas pu démarrer', (e as Error).message)
  }
  if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {})
}
void main()
