/** Point d'entrée : chargement, menus, boucle de jeu (physique 240 Hz → rendu interpolé → audio). */
import { PitBoard } from './render/pitBoard.ts'
import type { StartState } from './race/launch.ts'
import './ui/style.css'
import './ui/apple.css'
import './ui/apple8.css'
import './ui/visor.css'
import './ui/noblur.css'
import './ui/studio.css'
import './ui/setupStudio.css'
import './ui/race.css'
import './ui/recorder.css'
import { recorder } from './quality/recorder.ts'
import { startMonitor } from './quality/monitor.ts'
import { setupStudio } from './ui/setupStudio.ts'
import { SetupView } from './render/setupView.ts'
import { applyCockpitSettings } from './physics/setupBook.ts'
import type { Setup } from './physics/vehicle.ts'
import { championshipBoard, glyph } from './ui/paddock.ts'
import * as THREE from 'three'
import { TrackSurface } from './track/surface.ts'
import { circuitStations } from './track/stations.ts'
import { TrackOperations } from './render/trackOperations.ts'
import { cleanTrackBarriers, drivableBlockers, Barriers } from './track/barriers.ts'
import { Tunnel } from './track/tunnel.ts'
import { Pitlane, type PitlaneData } from './track/pitlane.ts'
import { Game } from './core/game.ts'
import { CIRCUIT, CIRCUITS, CIRCUIT_GP_CODE, isCircuitEnabled, rememberCircuit, trackForGrandPrix, type Circuit, type CircuitId } from './core/circuit.ts'
import { Renderer, loadGLB, disposeTree } from './render/renderer.ts'
import { CAM_LABEL, CAM_ORDER, REPLAY_CAMS, type CamMode } from './render/cameras.ts'
import { ReplayRec } from './replay/recorder.ts'
import { titleCard, finishClassification, replayBar, type ReplayUi } from './ui/broadcast.ts'
import { Input } from './controls/input.ts'
import { haptics } from './controls/haptics.ts'
import { W11 } from './physics/params.ts'
import { CrowdAudio } from './audio/crowdAudio.ts'
import { AudioEngine, type AudioFrame } from './audio/audio.ts'
import { raceFuel, type RaceSim } from './race/sim.ts'
import { TvOverlay } from './ui/tvOverlay.ts'
const tvOverlay = new TvOverlay()
import { MenuMusic } from './audio/menuMusic.ts'
import { hybridBudget, AdaptiveResolution, detectDevice, type QualityName } from './quality/quality.ts'
import { FramePacer } from './quality/pacer.ts'
import { loadSettings, saveSettings, type Settings } from './ui/settings.ts'
import { aboutPanel, optionsPanel, setupPanel } from './ui/panels.ts'
import { Hud } from './ui/hud.ts'
import { WheelDisplay } from './ui/wheel.ts'
import { TyreLife } from './race/tyreLife.ts'
import { FLAG_LABEL } from './core/session.ts'
import { fmt } from './timing/timing.ts'
import { Radio } from './audio/radio.ts'
import { assessLap, assessSector, punctureGuidance, redFlagGuidance, wheelLocation } from './audio/radio-intelligence.ts'
import { diag, dlog, derr, decideSafe, watchdog, bootDone, fatal, reloadSafe, gpuLost, gpuRestored, crumb, markSession } from './diag.ts'
import { showAiDebug } from './ui/aiDebug.ts'
import { settleField } from './race/settle.ts'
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
import { loadPitDress, pitDressTile, resetPitDress, probePitWall } from './render/pitDress.ts'
import { TyrePick } from './ui/tyrePick.ts'
import { wxParams } from './physics/weatherDyn.ts'
let tyrePick: TyrePick | null = null
import { readPitAnchors } from './render/anchors.ts'
import { PitScreens } from './render/pitScreens.ts'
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
document.title = 'Grand Prix 2020 · ' + CIRCUIT.name
const brandSub = document.getElementById('brandSub'); if (brandSub) brandSub.textContent = 'Formule 1 · ' + CIRCUIT.name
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
const fieldSafety = new AdaptiveResolution()
let requestedCadence: Settings['frameRate'] = 'auto'
let shadowTick = 0
let hud: Hud
/** lot 8 C : plateau IA (rendu), tour de chronométrage, postes des commissaires (marshals.json de New Bot) */
const idlePosts: never[] = []
let ops: TrackOperations | null = null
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
function applyMirrors() {
  const override = params.get('mirrors')
  const normal = ren.q.name === 'ultra' ? 'low' : 'off'
  const gt = settings.mirrors === 'high' || settings.mirrors === 'low' ? settings.mirrors : 'off'
  ren.mirrors.setQuality(override === '0' ? 'off' : override === '1' ? 'low' : wheel?.gt ? gt : normal)
}
function makeWheel() {
  wheel?.dispose()
  wheel = ren.rig ? new WheelDisplay(ren.rig.root) : null
  document.body.classList.toggle('gt296', !!wheel?.gt)
  ren.mirrors.monitor = wheel?.gt
  applyMirrors()
  if (!wheel) return
  wheel.life = tyreLife
  wheel.mountMirror($('hud'), () => { if (!wheel) return; wheel.page = (wheel.page + 1) % wheel.pages; wheel.say(['COURSE', 'PNEUS', 'ÉNERGIE', 'CHÂSSIS'][wheel.page], 0.8); audio.beep(1100) })
  wheel.setMirror(wheel.gt ? !!settings.gtMagnifier : settings.wheelMirror)
}
const ws = { pitLim: false, ot: false, otT: 0 }
type Screen = 'boot' | 'menu' | 'drive' | 'pause' | 'garage' | 'results'
let screen: Screen = 'boot'
let transitioning = false, rendererKtx = false
let mode: SessionKind | 'demo' = 'demo'
decideSafe(params)
let sessionStart=0
startMonitor(activeCircuit.id,()=>{
  const info=ren.r.info,m=diag.gpu,c=game.car
  const heap=(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory
  const mib=(bytes:number)=>Math.round(bytes/1048576)
  return {
    ...audio.health,
    metres:Math.round(c.s),offset:Math.round(c.d*10)/10,kph:Math.round(c.speed*3.6),
    lap:game.field?.player.laps??lapsDone,camera:ren.cams.mode,car:ren.carId,
    weather:game.env.weather,rain:Math.round(game.env.rainRate*10)/10,wet:Math.round(game.env.wetness*100)/100,
    opponents:game.field?fview?.views.length??0:0,phase:game.field?.ctrl.phase??'solo',
    quality:ren.q.name,hdr:!!ren.composer,adaptive:settings.adaptive,scale:Math.round(ren.scale*100)/100,
    effects:adapt.fx,width:ren.canvas.width,height:ren.canvas.height,shadow:ren.sun.shadow.mapSize.x,
    calls:info.render.calls,triangles:info.render.triangles,textures:info.memory.textures,
    playerTraceSegments:ren.skid?.playerSegments??0,rivalTraceSegments:ren.skid?.rivalSegments??0,
    reflection:ren.compactReflections?'compact':ren.tprobes?'track':ren.probe?'cube':ren.routeLight?'route':'sky',
    culledTriangles:ren.trackVisibility.triangles,
    parkedMiB:mib(ren.parked.bytes),tileEvictions:ren.parked.evictions,
    geometries:info.memory.geometries,programs:info.programs?.length??null,
    tiles:ren.tilesInScene,tile:ren.lastTile,limit:diag.limit,refresh:Math.round(diag.hz),
    gpuEstimateMiB:m?mib(m.total):null,texturesMiB:m?mib(m.tex):null,heapMiB:heap?mib(heap.usedJSHeapSize):null
  }
})
Object.assign(recorder.current.device,{safe:diag.safe,recovery:diag.drop})

let lastLabel = ''
let bootProgressValue = 0
let bootMapTrack: TrackSurface | null = null
function setBootMessage(text: string) {
  const msg = document.getElementById('bootMsg') ?? document.getElementById('bootText')
  if (msg) msg.textContent = text
}
function setBootMap(track: TrackSurface | null,circuit=activeCircuit) {
  bootMapTrack = transitioning ? track : null
  const canvas = document.getElementById('bootMap') as HTMLCanvasElement | null
  if (!canvas) return
  if (bootMapTrack) drawTrackLoadingMap(canvas, bootMapTrack)
  if (track) bootStats(circuit, track)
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
  const km = r?.km ?? (track ? track.length / 1000 : undefined)
  $('bsLen').textContent = km ? km.toFixed(3).replace('.', ',') + ' km' : '—'
  $('bsLaps').textContent = r ? String(r.laps) : '—'
  $('bsGp').textContent = r ? r.gp : '—'
  $('bootStats').hidden = !km && !r
}
function resetBootScreen(circuit: Circuit) {
  bootProgressValue = 0; lastLabel = ''
  $('bootCircuitName').textContent = circuit.name
  $('bootCircuitCode').textContent = circuit.id.replace(/-/g, ' ').toUpperCase()
  $('boot').dataset.intro=String(!transitioning)
  const im=$('bootShot') as HTMLImageElement
  if(transitioning){
    im.classList.remove('on')
    im.onload=()=>im.classList.add('on')
    im.onerror=()=>{ im.onerror=null; im.src='./race78/start.webp' }
    im.src='./race78/'+circuit.id+'.webp'
  }
  $('bootLoadingZone').setAttribute('aria-busy', 'true')
  const progress = $('bootBar') as HTMLProgressElement
  progress.value = 0; progress.setAttribute('aria-valuenow', '0')
  $('bootPercent').textContent = '0%'
  setBootMessage('Chargement du circuit…')
  setBootMap(null)
  bootStats(circuit, null)
  if (!transitioning) return
  if (!bootTipT) bootTipT = window.setInterval(() => { if ($('boot').hidden) { clearInterval(bootTipT); bootTipT = 0 } else bootTipCycle() }, 500)
  bootTipCycle()
}
window.addEventListener('resize', () => { if (bootMapTrack) drawTrackLoadingMap($('bootMap') as HTMLCanvasElement, bootMapTrack) }, { passive: true })
function bootProgress(label: string, f: number) {
  if(label!==lastLabel)recorder.event('loading',{step:label,percent:Math.round(f*100)},true)
  diag.lastProgress = performance.now(); if (label !== lastLabel) { lastLabel = label; dlog(label) }
  setBootMessage(label + (diag.safe ? ' · mode sans échec' : ''))
  const next = Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 0
  bootProgressValue = Math.max(bootProgressValue, next)
  const percent = bootProgressValue===1 ? 100 : Math.min(99,Math.floor(bootProgressValue*100+1e-6))
  const bar = $('bootBar') as HTMLProgressElement
  bar.value = percent; bar.setAttribute('aria-valuenow', String(percent))
  $('bootPercent').textContent = percent + '%'
  $('bootLoadingZone').setAttribute('aria-busy', percent >= 100 ? 'false' : 'true')
}

let pitData: PitlaneData | null = null
// Decode once per renderer, in the background. A full grid must be present
// before the formation clock or the start lights are allowed to advance.
let gridStream:(()=>void)|null=null
function releaseGrid(){
  // Textures can drop their CPU copy after upload. Never bind a previous
  // WebGLRenderer's empty mip buffers to the new renderer on a track switch.
  gridStream=null
  fview?.dispose(); fview=null
  gridReady=null;gridDone=0;gridTotal=10
}
let gridReady:Promise<void>|null=null, waitingField=false, gridDone=0, gridTotal=10
// Keep the cover until a frame has actually drawn, even in solo practice.
let sessionCover=false
function gridProgress(withField:boolean){
  const bar=$('gridBar') as HTMLProgressElement
  if(withField && gridDone<gridTotal){
    $('gridCount').textContent=`${gridDone} / ${gridTotal} écuries`
    bar.max=gridTotal; bar.value=gridDone
  }else{
    $('gridCount').textContent=withField?'Mise en place des voitures…':'Préparation de la piste…'
    bar.removeAttribute('value')
  }
}
function prepareSessionPhoto(){
  const photo=$('gridPhoto') as HTMLImageElement
  const path='./race78/'+activeCircuit.id+'.webp'
  if(photo.getAttribute('src')!==path){
    photo.onerror=()=>{ photo.onerror=null; photo.src='./race78/start.webp' }
    photo.src=path
  }
}
// On a phone, start decoding opponents only after the circuit choice.
// Solo practice and time trials never need the ten team prototypes.
function prepareFieldMenu(){
  if(transitioning || screen!=='menu')return
  prepareSessionPhoto()
  if(!diag.safe)void prepareGrid()
}
function showSessionCover(kind: SessionKind) {
  prepareSessionPhoto()
  $('gridSession').textContent=kind==='race'?'Grand Prix':kind==='practice'?'Essais libres':kind==='qualifying'?'Qualifications':'Contre-la-montre'
  $('gridVenue').textContent=activeCircuit.name
  gridProgress(waitingField)
  sessionCover=true; $('gridWait').hidden=false
}
function prepareGrid() {
  const view=fview
  if(!view)return Promise.resolve()
  return gridReady??=view.preload((n,total)=>{
    if(view!==fview)return
    gridDone=n;gridTotal=total
    if(n===total || n===1)recorder.event('teams',{count:n,total},true)
    if(sessionCover && waitingField)gridProgress(true)
  }).catch(err=>dlog('Préparation du plateau · '+String(err)))
}
async function loadTrack(circuit: Circuit = activeCircuit): Promise<TrackSurface> {
  audio.setCrowdTrack(circuit.trackDir)
  bootProgress('Surface de piste…', 0.02)
  async function required(file: string) {
    const response = await fetch(circuit.trackDir + file)
    if (!response.ok) throw new Error(`${circuit.name} · ${file} (HTTP ${response.status})`)
    return response
  }
  const [meta, bin, bar] = await Promise.all([
    required('surface.json').then(r => r.json()), required('surface.bin').then(r => r.arrayBuffer()),
    circuit.optionalAssets.barriers ? fetch(circuit.trackDir + 'barriers.bin').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null) : Promise.resolve(null)])
  const t = new TrackSurface(meta, new Uint16Array(bin), params.get('ride') !== '0', circuit.id); if (bar) t.barriers = new Barriers(bar)
  if (circuit.id === 'yas' && params.get('tunnel') !== '0') { const td = await fetch(circuit.trackDir + 'tunnel.json').then(r => r.ok ? r.json() : null).catch(() => null); if (td) t.tunnel = new Tunnel(td) }
  setBootMap(t,circuit)
  pitData = circuit.optionalAssets.pitlane ? await fetch(circuit.trackDir + (circuit.id === 'yas' && params.get('pittun') === '0' ? 'pitlane_t1.json' : 'pitlane.json'))  // Yas : sortie des stands par le tunnel (phase 14) ; ?pittun=0 = ancien chemin
    .then(r => r.ok ? r.json() : null).catch(() => null) : null
  if (params.get('ride') !== '0') t.fitPit(pitData)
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
  ops?.adopt(root)
  if (!game.pit) return
  const a = readPitAnchors(root)
  if (game.adoptPitAnchors(a)) dlog('voie des stands : ancres du circuit (' + (game.pit.anchored ? 'chemin ' + game.pit.n + ' pts' : '') + ')')
  fview?.adoptScene(root); pitDressTile(root)
}
let appliedTyres = '', lastPunct = '00000000'
function applySettings(install=false) {
  const driving=!install && (screen==='drive'||screen==='pause')
  const prevC = game.car.setup.compound
  if(driving) applyCockpitSettings(game.car.setup,settings.setup)
  else Object.assign(game.car.setup, settings.setup)
  wheel?.setMirror(wheel.gt ? !!settings.gtMagnifier : settings.wheelMirror)
  // météo : la piste se mouille / s'assèche ; pneus : un changement de composé ou de couvertures monte un train neuf
  if (!driving && game.env.weather !== settings.weather) game.setWeather(settings.weather)
  const tk = [settings.setup.compound,settings.blanketF,settings.blanketR,settings.setup.pressF,settings.setup.pressR].join('/')
  if (!driving && (tk !== appliedTyres || prevC !== settings.setup.compound)) { appliedTyres = tk; game.car.fitTyres(settings.setup.compound, settings.blanketF, settings.blanketR) }
  game.car.damageMode = settings.damage
  game.car.ers.mode = ws.ot ? 'overtake' : settings.ersMode
  input.set = settings.input
  document.body.classList.toggle('gyro', settings.input.steerMode === 'gyro' && input.gyroOK)
  haptics.configure(settings.haptics, settings.hapticGain, settings.hapticMotor)
  document.body.classList.toggle('autogear', settings.setup.autoGear)
  show('bDas', settings.profile.car === 'w11' && settings.setup.dasEnabled)
  show('perf', settings.perf)
  fieldSafety.enabled = adapt.enabled = settings.adaptive
  if (requestedCadence !== settings.frameRate || (!settings.adaptive && (adapt.step !== 0 || adapt.lock30 || adapt.lock40))) {
    requestedCadence = settings.frameRate
    adapt.reset(); fieldSafety.reset(); ren.setScale(1); ren.setFx(0)
    if (fview) fview.perf = 0
  }
  audio.setVolume(settings.volume)
  if(screen==='drive')audio.setMuted(settings.muted)
  applyMirrors()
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
function setCam(m: CamMode) { ren.cams.setMode(m); backLatched = false; backDown = 0; setBack(false); $('bBack').hidden = !BACK_MODES.includes(m); $('bCam').innerHTML = glyph('camera') + CAM_SHORT[m]; $('bCam').title = CAM_LABEL[m] }
/** lot 8 C : plateau de 19 IA + direction de course pour la séance (course rapide, séances du week-end) */
/** résumé mémoire bon marché (pas de parcours de scène) pour la boîte noire */
function memBrief() { try { const m = ren.r.info.memory, g = diag.gpu; return `géo ${m.geometries} tex ${m.textures}` + (g ? ` · GPU≈${Math.round(g.total / 1048576)} Mo` : '') } catch { return '' } }
let sessFrames = 0
function setupField(k: SessionKind | 'demo') {
  waitingField=false; gridStream=null
  game.field = null; tower?.bind(null); show('bSkipF', false)
  if (!run || k === 'demo' || k === 'timetrial') { if (fview) fview.root.visible = false; return }
  const kind = k as SessionKind, player = settings.profile.driver
  let grid: string[] | undefined, exclude: string[] | undefined
  if (run.kind === 'weekend' && wk) {
    if (kind === 'race') { const g = startingGrid(wk, player); if (g.length) grid = g }
    if (run.id === 'Q2' || run.id === 'Q3') exclude = excludedFor(wk, run.id)
  }
  const tf0 = performance.now()
  crumb('plateau : startField', memBrief())
  const F = game.startField({ kind, laps: run.laps, player, grid, exclude, seed:run.testRace?7:undefined, sessionLen: kind === 'race' ? undefined : run.remaining, posts: marshals })
  dlog(`plateau : startField ${Math.round(performance.now() - tf0)} ms`)
  F.difficulty = settings.profile.difficulty
  F.hullCollisions = new URLSearchParams(location.search).get('hull') !== '0' // SAT actif par défaut pour le test ; ?hull=0 pour le désactiver
  F.hybridOn = new URLSearchParams(location.search).get('hybrid') !== '0' // ?hybrid=0 : IA en 1D seule (comparer la fluidité)
  if (kind === 'race') F.planRace()
  if (kind === 'race') {
    F.ctrl.startFormation()
    // règle 2020 : le top 10 part avec les pneus du meilleur tour de Q2
    const q2t = run.kind === 'weekend' ? wk?.startCompound(settings.weather) : undefined
    if (q2t) { settings.setup.compound = q2t; hud.toast('Top 10 : départ avec les pneus de Q2 (' + q2t + ')', 2600) }
  }
  tower?.bind(F)
  fview ??= new FieldView(ren); fview.root.visible = true
  const fv = fview
  const pu = CARS2020[settings.profile.car]?.pu ?? 'mercedes'
  crumb('plateau : audio + chargement des voitures IA', memBrief())
  void audio.usePU(pu).catch(e => dlog('audio PU : ' + (e as Error).message))
  waitingField=true
  void prepareGrid().then(()=>{
    if(fview===fv && game.field===F)return fv.load(F)
  }).finally(()=>{
    if(fview!==fv || game.field!==F)return
    waitingField=false
    last=performance.now();pacer.reset()
    markSession()
    const begin=gridStream;gridStream=null
    if(begin)window.setTimeout(begin,350)
  }).then(async () => {
    if(fview!==fv || game.field!==F)return
    if (game.circuit.spaPits && !fv.lamps.size) await fv.loadLamps('./assets/spa_pits/marshal_lamps.glb', F)
    screens?.bind(fv.anchors)
    ren.memLog('plateau IA chargé'); crumb('plateau IA chargé', memBrief())
  }).catch(e => { dlog('plateau IA : ' + (e as Error).message); crumb('plateau IA : ERREUR ' + (e as Error).message) })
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
let loadingGT = false
function startSession(k: SessionKind | 'demo', keepRun = false) {
  if (isGT(settings.profile.car) && k !== 'timetrial' && k !== 'practice' && k !== 'demo') { dlog('mode indisponible pour la GT : pas de plateau GT'); return }
  // A direct launch can beat the asynchronous showroom switch. Join its
  // existing request before advancing the simulation or rendering the grid.
  const id = settings.profile.car
  if (loadingGT) return
  if (id !== ren.carId && (isGT(id) || isGT(ren.carId))) {
    const renderer = ren, origin = screen
    loadingGT = true
    showSessionCover(k === 'demo' ? 'timetrial' : k)
    $('gridCount').textContent = 'Préparation de la voiture…'
    void renderer.setCar(id).then(() => {
      if (renderer === ren && id === settings.profile.car && renderer.carId !== id)
        throw new Error('Modèle indisponible')
    }).catch(e => dlog('voiture ' + id + ' : ' + String(e))).finally(() => {
      loadingGT = false
      sessionCover = false
      $('gridWait').hidden = true
      if (renderer !== ren || id !== settings.profile.car || screen !== origin || transitioning) return
      if (ren.carId === id) startSession(k, keepRun)
      else window.alert('Chargement de la voiture impossible. Réessaie ou choisis une autre voiture.')
    })
    return
  }
  if (!keepRun) run = null
  sessionStart=performance.now()
  recorder.stage('session',activeCircuit.id,k)
  markSession(); sessFrames = 0; ren.fastFreeUntil = performance.now() + 25000
  crumb('séance ' + k + ' : début', memBrief())
  audio.wantGT(isGT(settings.profile.car))
  mode = k
  game.autopilot = k === 'demo'
  const T0 = performance.now()
  game.start(k === 'demo' ? 'timetrial' : k)
  const T1 = performance.now()
  ren.releaseCarCache()
  setupField(k)
  if(k!=='demo')showSessionCover(k)
  const T2 = performance.now()
  crumb('séance : plateau lancé, météo')
  setupWeather(k)
  appliedTyres = ''
  // A slow grid download must never overlap the next wave of track
  // decodes. Keep the start sector available while the grid is built.
  if(diag.mobile){
    const owner=ren,session=game,field=game.field
    const start=()=>{
      if(owner===ren && session===game && game.field===field && !transitioning)
        void owner.streamTiles(session).catch(e=>derr(e,'piste'))
    }
    if(!waitingField)void owner.streamTiles(session).catch(e=>derr(e,'piste'))
    else gridStream=start
  }
  game.paused = false
  ws.ot = ws.pitLim = false
  ws.otT = 0
  applySettings(true)
  if(run?.testRace)game.car.setup.autoGear=true
  syncWheelPad()
  const T3 = performance.now()
  crumb('séance : écran de conduite')
  setScreen('drive')
  setCam(k === 'demo' ? 'tv' : settings.camera)
  dlog(`séance ${k} : game.start ${Math.round(T1 - T0)} ms · plateau ${Math.round(T2 - T1)} ms · météo+réglages ${Math.round(T3 - T2)} ms · écran ${Math.round(performance.now() - T3)} ms`)
  // essais et qualifs : la voiture attend à sa case dans la voie des stands, le joueur sort en accélérant (pas d'animation de sortie)
  if ((k === 'practice' || k === 'qualifying') && game.field) { game.placeAtBox(game.field.player.team) }
  $('hSess').hidden = !run
  if (run) { game.car.fuel = run.fuel; run.started = true; run.goT = game.time; run.pen0 = game.penalties; run.tel = newTelemetry() }
  radio.clearPrompt(); radioRedFlagActive = false; radioSectorBest = [...game.session.timing.bestSectors]
  lapsDone = 0; if (k === 'timetrial') radio.say('script_timetrial_start', 0)
  else if (k === 'practice') radio.say('script_practice_start', 0)
  if (k === 'race') { radio.say('script_race_start', 0); hud.toast('En grille · place aux feux', 2200); if (game.field) { rec.reset(game.field); game.field.ctrl.skipFormation() } } // v31 : plus d'intro (ni survol, ni carton titre, ni tour de formation) → directement en grille, feux
  else if (k === 'qualifying') { radio.say('script_qualifying_start', 0); hud.toast((run?.id ? WK_LABEL[run.id] : 'Qualifications') + ' · départ des stands') }
  else hud.toast(k === 'timetrial' ? 'Contre-la-montre · tour lancé' : k === 'practice' ? (run?.id ? WK_LABEL[run.id] : 'Essais libres') + ' · départ des stands' : 'Démo : pilote automatique')
}
let lastBite: StartState = 'off'
function setScreen(s: Screen) {
  if(rebuilding && s!=='pause')return
  if(s!==screen)recorder.stage(s,activeCircuit.id)
  if(s==='menu'||s==='results'||s==='garage')audio.leaveField()
  screen = s
  if (s !== 'drive') {
    showAiDebug(null)
    haptics.stop()
    sessionCover=false; $('gridWait').hidden=true
  }
  // écran Garage : le vrai garage 3D du joueur (voiture à sa place, caméra à l'intérieur) ; sans garage 3D, la vitrine studio
  const g3d = s === 'garage' && !!game?.garage
  const studio = s === 'menu' || s === 'results' || (s === 'garage' && !g3d)
  if (studio && !ren.show.active) ren.enterShowroom(); else if (!studio && s !== 'boot' && ren.show.active) ren.exitShowroom()
  if (g3d) { game.parkInGarage(); setCam('garage') }
  else if (s === 'drive' && ren.cams.mode === 'garage' && !game.garageExit) setCam(settings.camera)
  if (s !== 'boot') audio.setMuted(studio || g3d || s === 'pause' || settings.muted)
  document.body.dataset.screen=s
  menuMusic.setInMenu(s === 'menu') // musique : menu principal uniquement (ni garage, ni résultats, ni course)
  show('boot', s === 'boot'); show('menu', s === 'menu'); show('pause', s === 'pause'); show('garage', s === 'garage'); show('results', s === 'results')
  show('lights', s === 'drive' && !!run && run.kind !== 'legacy' && sessionKindOf(run) === 'race' && !run.lightsDone && (!game.field || game.field.ctrl.phase === 'lights'))
  const wkDrive = !!run && run.kind === 'weekend' && run.id !== 'RACE'
  show('pGarage', wkDrive); show('pRestart', !run || run.kind === 'quick'); $('pMenu').textContent = run?.kind === 'weekend' ? 'Quitter' : 'Menu'
  show('hud', s === 'drive' || s === 'pause')
  if (s !== 'drive') showGridBite('off')
  show('controls', s === 'drive' && !game?.autopilot && !run?.testRace)
  show('panel', false)
  if (s === 'menu') {
    menu?.refresh()
    prepareSessionPhoto()
    if(!diag.mobile && !gridReady && !diag.safe)window.setTimeout(()=>{
      if(screen==='menu' && !transitioning && !gridReady)void prepareGrid()
    },600)
  }
  if (game) game.paused = s !== 'drive'
}
let gyroRequest = 0
let gyroHint = 'Tiens le téléphone comme un volant'
async function setGyro(enabled: boolean) {
  const request = ++gyroRequest
  if (!enabled) input.disableGyro()
  const ok = enabled && await input.enableGyro()
  if (request !== gyroRequest) return false
  settings.input.steerMode = ok ? 'gyro' : 'touch'
  gyroHint = !enabled ? 'Tiens le téléphone comme un volant' : ok ? 'Gyroscope actif · position droite calibrée'
    : input.gyroDenied ? 'Accès aux mouvements refusé par le navigateur' : 'Aucune donnée de mouvement reçue'
  applySettings()
  return ok
}
let panelBack: Screen = 'menu', panelQ = '', panelR = ''
let finishStudio:((apply:boolean)=>void)|null=null
const fuelKey=()=>[settings.profile.car,activeCircuit.id,settings.profile.laps].join('/')
function quickFuel() {
  const choice=settings.gridFuel
  return choice?.key===fuelKey() && Number.isFinite(choice.kg) ? Math.min(110,Math.max(1,choice.kg)) : raceFuel(settings.profile.laps,game.track.length)
}
function openStudio(initial:Setup,fuel:number,save:(draft:Setup,kg:number)=>void) {
  if(finishStudio || !ren.rig || (screen!=='menu' && screen!=='garage'))return
  const origin=screen, mounted=ren.show.active, shot=ren.show.shot
  const inGarage=origin==='garage', car=settings.profile.car
  if (!CARS2020[car]) return
  if(!mounted)ren.enterShowroom()
  ren.show.setShot('side')
  show(origin,false);show('panel',true)
  const cleanup=setupStudio($('panel'),{
    car,initial,fuel,garage:inGarage,options:settings,track:activeCircuit.id,trackName:activeCircuit.name,
    fuelAdvice:inGarage?run!.fuel:raceFuel(settings.profile.laps,game.track.length),
    lockedCompound:inGarage ? wk?.startCompound(settings.weather) : undefined,
    preview:stage=>{
      if(ren.carId!==car)stage.classList.add('carPending')
      return ren.show.workshop=new SetupView(stage,ren.rig!,{...game.car.setup})
    },
    cancel:()=>finishStudio?.(false),
    commit(draft,kg,opt) {
      if(!inGarage) {
        settings.blanketF=opt.blanketF;settings.blanketR=opt.blanketR;settings.autoDrs=opt.autoDrs
        settings.weather=opt.weather;settings.ersMode=opt.ersMode
      }
      save(draft,kg)
    },
  })
  finishStudio=apply=>{
    finishStudio=null
    ren.show.workshop?.dispose();ren.show.workshop=null
    ren.show.setShot(shot)
    if(!mounted)ren.exitShowroom()
    show('panel',false);show(origin,true)
    cleanup(apply)
    if(!inGarage)menu.refresh()
  }
}
function openPanel(which: 'setup' | 'options' | 'about' | 'diag') {
  if(which==='setup' && screen==='menu' && !isGT(settings.profile.car)) {
    openStudio(settings.setup,quickFuel(),(s,kg)=>{
      Object.assign(settings.setup,s)
      settings.gridFuel={key:fuelKey(),kg}
      applySettings()
      ren.rig?.showCompound(s.compound)
    })
    return
  }
  panelBack = screen; panelQ = settings.quality; panelR = settings.res ?? 'auto'
  $('panelTitle').textContent = which === 'setup' ? 'Réglages voiture' : which === 'options' ? 'Options' : which === 'diag' ? 'Diagnostic' : 'À propos'
  const body = $('panelBody')
  const prevQ = settings.quality
  if (which === 'setup') {
    const cockpit=screen!=='menu'
    if(cockpit)$('panelTitle').textContent='Réglages au volant'
    setupPanel(body,settings,()=>{applySettings();syncWheelPad()},cockpit)
  }
  else if (which === 'options') optionsPanel(body, settings, () => {
    applySettings()
    if (settings.quality !== prevQ || (settings.res ?? 'auto') !== panelR) hud.toast('Qualité appliquée au prochain chargement', 2600)
  }, {
    calibrate: () => input.calibrate(),
    direction: setGyro,
    gyroReady: () => input.gyroOK && settings.input.steerMode === 'gyro',
    gyroState: () => gyroHint,
    diag: () => openPanel('diag'),
  })
  else if (which === 'diag') diagPanel(body, () => ren, () => adapt, reloadSafe,
    screen==='menu' && !isGT(settings.profile.car)?startRaceTest:undefined)
  else aboutPanel(body)
  show('menu', false); show('pause', false); show('panel', true)
  if (game) game.paused = true
}
function closePanel() {
  if(finishStudio){finishStudio(true);return}
  show('panel', false)
  if (panelBack === 'menu') setScreen('menu'); else setScreen('pause')
  // rechargement seulement si la qualité a été CHANGÉE dans ce panneau (?q= de l'URL peut différer du réglage enregistré)
  if ((panelQ && settings.quality !== panelQ) || (panelR && (settings.res ?? 'auto') !== panelR)) { saveSettings(settings); location.reload() }
}

function syncWheelPad() {
  const S = settings.setup, c = game.car
  $('wBB').textContent = String(+(S.brakeBias * 100).toFixed(2)).replace('.', ','); $('wDin').textContent = String(Math.round(S.diffOff * 100)); $('wDout').textContent = String(Math.round(S.diffOn * 100)); $('wTC').textContent = String(S.tc)
  $('wStrat').textContent = S.engineMode === 'quali' ? 'STRAT 1' : S.engineMode === 'race' ? 'STRAT 5' : 'STRAT 9'; $('wErs').textContent = 'ERS ' + ({ hotlap: 'HOT', balanced: 'BAL', charge: 'CHG', overtake: 'OT' } as Record<string, string>)[c.ers.mode]
  for (const [id, on] of [['wPit', ws.pitLim], ['wOt', ws.ot], ['bPit', ws.pitLim], ['bOt', ws.ot]] as [string, boolean][]) $(id).classList.toggle('on', on)
  $('bPit').classList.add('pit'); $('bOt').classList.add('ot')
}
function wireUi() {
  document.querySelectorAll<HTMLElement>('[data-act]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.act!
    if (a === 'timetrial' || a === 'practice' || a === 'demo') startSession(a)
    else if (a === 'garage') openGarage()
    else if (a === 'setup' || a === 'options' || a === 'about' || a === 'diag') openPanel(a)
    else if (a === 'resume') setScreen('drive')
    else if (a === 'skipSafety') {
      const F = game.field
      if (F?.ctrl.skipSafety()) { hud.toast('Neutralisation passée · la course reprend', 2200); setScreen('drive') }
    }
    else if (a === 'restart') { if(run?.testRace)startRaceTest();else if (run?.kind === 'quick') startQuick(); else startSession(mode) }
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
      case 'bb-': S.brakeBias = cl(+(S.brakeBias - 0.0025).toFixed(4), 0.5, 0.65); wheel?.say('BBAL ' + String(+(S.brakeBias * 100).toFixed(2))); break
      case 'bb+': S.brakeBias = cl(+(S.brakeBias + 0.0025).toFixed(4), 0.5, 0.65); wheel?.say('BBAL ' + String(+(S.brakeBias * 100).toFixed(2))); break
      case 'din-': S.diffOff = cl(+(S.diffOff - 0.05).toFixed(2), 0, 1); wheel?.say('DIFF ENTRÉE ' + Math.round(S.diffOff * 100) + ' %'); break
      case 'din+': S.diffOff = cl(+(S.diffOff + 0.05).toFixed(2), 0, 1); wheel?.say('DIFF ENTRÉE ' + Math.round(S.diffOff * 100) + ' %'); break
      case 'dout-': S.diffOn = cl(+(S.diffOn - 0.05).toFixed(2), 0, 1); wheel?.say('DIFF SORTIE ' + Math.round(S.diffOn * 100) + ' %'); break
      case 'dout+': S.diffOn = cl(+(S.diffOn + 0.05).toFixed(2), 0, 1); wheel?.say('DIFF SORTIE ' + Math.round(S.diffOn * 100) + ' %'); break
      case 'tc-': S.tc = cl(S.tc - 1, 0, 2); wheel?.say('TC ' + S.tc); break
      case 'tc+': S.tc = cl(S.tc + 1, 0, 2); wheel?.say('TC ' + S.tc); break
      case 'strat': { const M = ['quali', 'race', 'save'] as const; S.engineMode = M[(M.indexOf(S.engineMode as typeof M[number]) + 1) % 3]; wheel?.say(S.engineMode === 'quali' ? 'STRAT 1 QUALI' : S.engineMode === 'race' ? 'STRAT 5 COURSE' : 'STRAT 9 ÉCO'); break }
      case 'ers': { const E = ['hotlap', 'balanced', 'charge'] as const; settings.ersMode = E[(E.indexOf(settings.ersMode as typeof E[number]) + 1) % 3]; wheel?.say('ERS ' + settings.ersMode.toUpperCase()); break }
      case 'page': if (wheel) { wheel.page = (wheel.page + 1) % wheel.pages; wheel.say(['COURSE', 'PNEUS', 'ÉNERGIE', 'CHÂSSIS'][wheel.page], 1) } break
      case 'drs': input.st.drs = true; break
      case 'pit': ws.pitLim = !ws.pitLim; wheel?.say(ws.pitLim ? 'LIMITEUR 80 km/h' : 'LIMITEUR OFF'); audio.beep(ws.pitLim ? 1320 : 880); break
      case 'ot':
        ws.ot = !ws.ot && c.ers.soc >= .3e6 && !isGT(settings.profile.car)
        ws.otT = ws.ot ? 8 : 0
        wheel?.say(ws.ot ? 'OVERTAKE' : 'OT OFF')
        break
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
    if (finishStudio) { if(e.code==='Escape')finishStudio(false);return }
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
  function watchDensity() {
    const media = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
    media.addEventListener('change', () => { ren.resize(); watchDensity() }, { once:true })
  }
  watchDensity()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { haptics.stop(); audio.suspend(); if (screen === 'drive') setScreen('pause') } else { audio.resume(); pacer.reset(); adapt.resetWindow(); fieldSafety.resetWindow(); fpsN = fpsAcc = cpuSum = 0 }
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
let last = performance.now(), fpsAcc = 0, fpsN = 0, cpuSum = 0, prevDist = 0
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
const pacer = new FramePacer()
let skipAcc = 0
function frame(now: number) {
  if(rebuilding || (classifying && classifying===run)){last=now;requestAnimationFrame(frame);return}
  // Leave the recovery screen and diagnostic export responsive. Never submit
  // a half-restored set of lightmaps to Three or keep simulating unseen.
  if (ren?.contextLost) {
    haptics.stop()
    audio.suspend()
    return
  }
  requestAnimationFrame(frame)
  if (document.hidden || transitioning || waitingField || loadingGT || screen==='boot' || document.getElementById('championship')) { last = now; return }
  // tests : pas d'image imposé (rendu logiciel lent → simulation en temps « image par image »)
  const fixed = (window as unknown as { __w11?: { fixedDt?: number } }).__w11?.fixedDt
  const menuScr = screen === 'menu' || screen === 'garage' || screen === 'results'
  const preset = ren.q.fps
  const raceHz = pacer.raceTarget(settings.frameRate, preset, diag.safe)
  fieldSafety.cadence(raceHz, pacer.refreshHz)
  const cadence = adapt.cadence(raceHz, pacer.refreshHz)
  pacer.target = screen === 'pause' ? 20 : menuScr ? 30 : cadence
  if (!fixed && !pacer.tick(now)) return
  const workStart = performance.now()
  const dtMs = fixed ? now - last : pacer.dtMs; last = now
  diag.pace = pacer.target; diag.hz = pacer.refreshHz
  diag.request = settings.frameRate
  diag.limit = diag.safe ? 'sécurité' : screen === 'pause' ? 'pause' : menuScr ? 'menu' :
    cadence < raceHz ? 'charge soutenue' : settings.frameRate === 120 && raceHz < 120 ? 'écran' :
    settings.frameRate === 'auto' ? 'profil' : 'manuel'
  const dt = fixed ?? Math.min(0.1, dtMs / 1000)
  if (screen === 'drive' && sessFrames < 400) { sessFrames++; if (sessFrames === 1 || sessFrames === 10 || sessFrames === 60 || sessFrames === 300) crumb('image ' + sessFrames, memBrief()) }
  menuMusic.update(dt)
  if (rp) { replayFrame(dt); return }
  // The circuit page covers the entire 3D viewport. Leave music and
  // background work alive but skip drawing an invisible car at 30 Hz.
  if (screen==='menu' && !ren.show.workshop && ($('menu').dataset.page==='circuit' || !$('panel').hidden)) return
  if (ren.show.active && (screen === 'menu' || screen === 'garage' || screen === 'results')) { ren.showroomFrame(Math.min(dt, 0.05)); garageTick(); if (screen === 'garage' && game.field && run?.started && !run.ended && game.field.kind !== 'race') game.field.update(dt); return }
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
  if (ws.ot && screen === 'drive' && !game.paused) {
    ws.otT -= dt
    if (ws.otT <= 0 || c.ers.soc < .3e6) { ws.ot = false; c.ers.mode = settings.ersMode; syncWheelPad() }
  }
  if (run && screen === 'drive') runPre(dt)
  const measuring=screen==='drive' && recorder.enabled && !sessionCover
  const simStart=measuring?performance.now():0
  game.advance(screen === 'drive' ? dt : 0)
  if (screen === 'drive' && !run?.testRace) showGridBite(game.launch.prompt)
  const simMs=measuring?performance.now()-simStart:0
  const ev = game.events
  // tours sur le train : chrono de la séance, ou compteur de tours de la course (le chrono ne tourne pas en course)
  { const fl = game.field?.kind === 'race' ? game.field.player.laps : -1, lapDone = fl >= 0 ? fl !== lifeLapSeen && lifeLapSeen >= 0 : !!ev.lap
    lifeLapSeen = fl; tyreLife.update(c, lapDone) }
  if (ev.garageOut && !game.autopilot) setCam(settings.camera)
  if (run && screen === 'drive') runPost(dt)
  if (ev.lap) hud.toast((ev.lap.best ? 'Meilleur tour ! ' : 'Tour ') + fmt(ev.lap.time) + (ev.lap.valid ? '' : ' (invalide)'), 3200)
  else if (ev.invalid && !game.autopilot) hud.toast('Tour invalidé · limites de piste', 2000)
  else if (ev.reset) {
    recorder.event('track-recovery',{auto:game.autopilot,metres:Math.round(c.s)},true)
    hud.toast('Remise en piste')
  }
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
  ren.cams.tcamFx = params.get('tcamfx') !== null ? +params.get('tcamfx')! : settings.tcamFx ?? 0.6
  ren.pitOpen.value=(game.field?.ctrl.pitExitGreen()??true)?1:0
  ops?.update(dt,ren.cams.cam.position)
  const gpuMs=measuring?ren.gpuSample.begin(now):null
  const renderStart=measuring?performance.now():0
  try { ren.frame(game, dt, shake) }
  finally { if(measuring)ren.gpuSample.end() }
  const renderMs=measuring?performance.now()-renderStart:0
  if(screen==='drive')showAiDebug(game.field,ren.cams.cam)
  if(sessionCover){
    recorder.event('first-frame',{ms:Math.round(performance.now()-sessionStart),teams:game.field?gridDone:0,
      triangles:ren.r.info.render.triangles,probeTriangles:ren.probeTriangles,calls:ren.r.info.render.calls},true)
    sessionCover=false; $('gridWait').hidden=true
    last=performance.now(); pacer.reset()
  }
  tvChrome()
  { const ce = ren.cams.cineEnded; if (ce) { ren.cams.cineEnded = null; setCam(ce) } } // fin de cinématique : le bouton caméra retrouve son libellé
  if (crew) crew.update(game.field?.ctrl.posts ?? idlePosts, dt, ren.cams.cam.position, ren.surf?.length ?? 6998.256)
  if (pitBoard) { if (pitBoard.group.parent !== ren.scene) ren.scene.add(pitBoard.group); pitBoard.update(game.field ?? null, dt) }
  setCarWetness(Math.min(1, Math.max(0, (wetU.uWet.value - 0.1) / 0.6)))
  if (fview) { fview.wet = wetU.uWet.value; fview.nightK = ren.circuit.night ? 1 : 0 }
  if (ren.rig) ren.rig.nightK = ren.circuit.night ? 1 : 0
  if (fview && game.field) fview.update(game.field, dt, ren.cams.cam)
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
  const inside = ren.cams.mode === 'helmet' || ren.cams.mode === 'cockpit' || ren.cams.mode === 'tcam' || ren.cams.mode === 'nose' || ren.cams.mode === 'wheel' || ren.cams.mode === 'rear'
  let grassA = 0, gravelA = 0
  for (const w of c.wheels) { if (!w.contact) continue; if (w.type === 4) grassA += 0.25; else if (w.type === 5) gravelA += 0.25 }
  camF.set(0, 0, -1).applyQuaternion(cam.quaternion); camU.set(0, 1, 0).applyQuaternion(cam.quaternion); carF.set(0, 0, -1).applyQuaternion(ren.car.quaternion)
  aFrame.rpm = c.rpmVis; aFrame.throttle = c.throttleApplied ?? st.throttle; aFrame.speed = spd; aFrame.slip = slip; aFrame.kerb = kerb; aFrame.gravel = gravelA; aFrame.grass = grassA
  aFrame.boost = c.mechanics.boost; aFrame.turboSpeed = c.mechanics.turboSpeed; aFrame.bypass = c.mechanics.bypass
  aFrame.scrape = game.maxScrape; aFrame.impact = game.impactEvent; aFrame.hitKind = game.impactKind; aFrame.shift = game.shifts ? c.lastShiftDir : 0; aFrame.gear = c.gear; aFrame.limiter = c.limiter; aFrame.brake = c.brakeApplied; aFrame.wheelW = (c.wheels[2].omega + c.wheels[3].omega) / 2; aFrame.ers = (c.ers.kPower ?? 0) / 120_000
  aFrame.inside = inside; aFrame.pan = inside ? 0 : THREE.MathUtils.clamp(tmp.dot(right), -1, 1); aFrame.dist = inside ? 1 : dist; aFrame.radialV = inside ? 0 : radialV; aFrame.cam = ren.cams.mode === 'garage' ? 'chase' : ren.cams.mode === 'helmet' ? 'cockpit' : ren.cams.mode === 'heli' || ren.cams.mode === 'trackside' ? 'tv' : ren.cams.mode
  aFrame.src![0] = carW.x; aFrame.src![1] = carW.y + 0.5; aFrame.src![2] = carW.z; aFrame.fwd![0] = carF.x; aFrame.fwd![1] = carF.y; aFrame.fwd![2] = carF.z
  aFrame.lis![0] = cam.position.x; aFrame.lis![1] = cam.position.y; aFrame.lis![2] = cam.position.z
  aFrame.lisF![0] = camF.x; aFrame.lisF![1] = camF.y; aFrame.lisF![2] = camF.z; aFrame.lisU![0] = camU.x; aFrame.lisU![1] = camU.y; aFrame.lisU![2] = camU.z
  { const e = game.env, cw = game.car.wheels; aFrame.rain = e.rainRate; aFrame.wet = e.water[e.idx(game.car.s, game.car.d)]; aFrame.aqua = game.car.aqua
    let lk = 0; if (game.car.brakeApplied > 0.1 && game.car.speed > 6) for (const w of cw) if (w.contact && Math.abs(w.omega * w.r) < game.car.speed * 0.5) lk = 1
    aFrame.lock = lk }
  audio.update(aFrame, dt)
  if (screen === 'drive' && !game.paused && !game.autopilot && !game.spectate && !document.hidden && !waitingField)
    haptics.update(aFrame, W11.rpmIdle, W11.upshiftRpm, performance.now())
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
      game.field.hybridMax = hybridBudget(ren.mobile, fieldSafety)   // v31 : mobile ≤ 10 voitures en physique complète (6 si l'iPhone sature) — gros gain CPU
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
  wheel?.update(game, dt, ckMode || ren.cams.mode === 'free' || ren.cams.mode === 'helmet')
  const fl = game.session.flag, fe = $('hFlag')
  if (fe.dataset.f !== fl) { fe.dataset.f = fl; fe.hidden = fl === 'none' || fl === 'green' && game.autopilot; fe.className = 'flagban ' + fl; fe.textContent = FLAG_LABEL[fl]; document.body.classList.toggle('flagOn', !fe.hidden) }
  const dl = game.session.timing.delta, de = $('hDelta'), dtxt = isNaN(dl) || game.autopilot ? '' : (dl >= 0 ? '+' : '−') + Math.abs(dl).toFixed(2)
  if (de.textContent !== dtxt) { de.textContent = dtxt; de.hidden = !dtxt || !fe.hidden; de.className = 'deltachip ' + (dl <= 0 ? 'neg' : 'pos') }
  if (settings.adaptive && screen === 'drive') fieldSafety.sample(dtMs)
  if (settings.adaptive && screen === 'drive' && adapt.sample(dtMs)) { if (ren.scale !== adapt.scale) ren.setScale(adapt.scale); ren.setFx(adapt.fx); if (fview) fview.perf = Math.max(0, adapt.fx - 3) }
  // v37 : plancher 30 i/s — au dernier palier, la carte d'ombre n'est recalculée qu'une image sur deux
  { const half = settings.adaptive && adapt.fx >= 5; ren.r.shadowMap.autoUpdate = !half; if (half) ren.r.shadowMap.needsUpdate = (++shadowTick & 1) === 0 }
  fpsAcc += dtMs; fpsN++; adapt.track(dtMs)
  if (settings.perf) cpuSum += performance.now() - workStart
  if (fpsN >= 30) {
    diag.fps = 1000 * fpsN / fpsAcc
    if (settings.perf) {
      const ft = adapt.stats()!, info = ren.r.info
      const request = settings.frameRate === 'auto' ? 'auto' : settings.frameRate + ' i/s'
      $('perf').textContent = `${diag.fps.toFixed(1)} i/s · demandé ${request} · cible ${pacer.target} · rAF ≈ ${pacer.refreshHz} Hz · 1 % bas ${ft.low1Fps.toFixed(1)} · min ${ft.minFps.toFixed(1)} · p95 ${ft.p95Ms.toFixed(1)} ms · JS ${(cpuSum / fpsN).toFixed(1)} ms · ${info.render.calls} appels · ${(info.render.triangles / 1e6).toFixed(2)} M tri. · ${info.memory.textures} textures · éch. ${adapt.scale.toFixed(2)} · piste ${ren.tiles?.loaded.size ?? 0}/${ren.tiles?.total ?? 0}`
    }
    fpsAcc = 0; fpsN = 0; cpuSum = 0
  }
  const ka = $('steerKnob'); ka.style.setProperty('--s', String(st.steer))
  if(measuring && screen==='drive')recorder.frame(now,pacer.target,performance.now()-workStart,simMs,renderMs,gpuMs,
    ren.r.info.render.triangles,ren.probeTriangles)
}


// ---------- lot 7 : menu Apple, course rapide, week-end de GP (séances chronométrées, garage, résultats)
/** séance en cours : course rapide, séance d'un week-end, ou mode historique (contre-la-montre / essais / démo) */
interface Run { kind: 'quick' | 'weekend' | 'legacy'; testRace?:boolean; id?: WkSessionId; laps: number; remaining: number; chequered: boolean; tel: Telemetry; lockPrev: boolean
  raceT: number; lightsT: number; lightsN: number; lightsHold: number; lightsDone: boolean; started: boolean; ended: boolean; ending?: boolean; lapsSeen?: number; lineSeen?: number; goT?: number; pen0: number; fuel: number }
let run: Run | null = null, menu!: Menu, garage: Garage | null = null, wk: Weekend | null = null
const sessionKindOf = (r: Run): SessionKind => r.kind === 'quick' ? 'race' : r.id ? sessionKind(r.id) : mode === 'demo' ? 'timetrial' : mode
const newRun = (kind: Run['kind'], laps: number, minutes: number, fuel: number): Run => ({ kind, laps, remaining: minutes * 60, chequered: false, tel: newTelemetry(), lockPrev: false,
  raceT: 0, lightsT: 0, lightsN: 0, lightsHold: 0.4 + Math.random() * 2.4, lightsDone: false, started: false, ended: false, pen0: 0, fuel })
function applyDriver(id: string) { const d = driverById(id); void ren.setDriver(id, d.team !== 'mercedes'); radio.driver = id }
function startRaceTest(){
  if((screen!=='menu' && !run?.testRace) || transitioning || isGT(settings.profile.car))return
  run=newRun('quick',3,0,raceFuel(3,game.track.length))
  run.testRace=true
  startSession('race',true)
  recorder.event('race-test',{laps:3,circuit:activeCircuit.id,driver:settings.profile.driver},true)
  hud.toast('Test de stabilité · 3 tours en pilotage automatique',3500)
}
function startQuick() {
  if (isGT(settings.profile.car)) { menu?.refresh(); return }
  const P = settings.profile; run = newRun('quick', P.laps, 0, quickFuel())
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
  document.title = 'Grand Prix 2020 · ' + circuit.name
  const sub = document.getElementById('brandSub'); if (sub) sub.textContent = 'Formule 1 · ' + circuit.name
}
/** À Spa, garder uniquement les stands du circuit pendant la refonte du garage 3D.
 * La voie des stands et la signalisation sont installées indépendamment. */
function installPitVisuals() {
  if (activeCircuit.spaPits) {
    screens?.setDom(false)
    screens?.tex.forEach(texture => texture.dispose())
    screens = null
    return
  }
  screens ??= new PitScreens()
  const d = driverById(settings.profile.driver)
  void loadPitDress(game, ren, game.field?.player.team ?? d.team, String(d.num)).catch(e => dlog('stands : ' + (e as Error).message))
}
function installOperations(){
  const network=circuitStations(game.track,activeCircuit.id)
  const file=marshals as {posts?:unknown[],booths?:unknown[]}|null
  if(!file?.posts?.length)marshals=network
  const current=ops=new TrackOperations(ren.scene,game,network.native)
  // Spa ships its own 58 KiB lamp independently of the garage pack.
  if(activeCircuit.id==='spa')void loadGLB('./assets/spa_pits/pit_exit_lights.glb',null,ren.ktxAny())
    .then(({scene})=>{
      if(ops!==current || ren.contextLost){disposeTree(scene);return}
      current.attachSpaHead(scene)
    }).catch(e=>dlog('Signal de sortie Spa '+String(e)))
  if(ren.track)ops.adopt(ren.track)
  fview?.setMarshalBoardFallback(false)
  if(params.get('marshals')==='0')return
  const actual=file?.booths?.length && activeCircuit.marshals
  crew=new MarshalCrew(ren.scene)
  const range=ren.q.name==='low'?100:ren.q.name==='medium'?155:225
  void crew.load(actual?file:network,actual||'./assets/spa_pits/marshals.json',ren.ktxAny(),range)
    .catch(e=>dlog('commissaires : '+(e as Error).message))
}
async function loadCircuitAccessories() {
  marshals = activeCircuit.marshals ? await fetch(activeCircuit.marshals).then(r => r.ok ? r.json() : null).catch(() => null) : null
  installPitVisuals()
  installOperations()
  screens?.bind(fview?.anchors ?? new Map())
}
let rebuilding=false,lastRecovery=-Infinity
let pendingFinish:Run|null=null
function graphicsLost(){
  if(rebuilding)return
  if(transitioning || !ren?.cams || (screen!=='drive' && screen!=='pause')){
    gpuLost()
    return
  }
  const old=ren, camera=old.cams.mode
  const repeat=performance.now()-lastRecovery<90000
  gpuLost(true)
  game.paused=true
  haptics.stop();audio.suspend()
  setScreen('pause')
  if(repeat){
    fatal('Rendu interrompu','Deux pertes graphiques rapprochées. Le diagnostic a été conservé.')
    return
  }
  rebuilding=transitioning=true
  resetBootScreen(activeCircuit);show('boot',true);show('pause',false);$('bootGo').hidden=true
  setBootMessage('Course en pause · rétablissement du rendu…')
  const canvas=old.canvas
  const fail=(e:unknown)=>{
    rebuilding=transitioning=false
    ren.contextLost=true
    recorder.event('gpu-recovery-failed',{},true)
    fatal('Restauration impossible',String(e))
  }
  // Release handles while the context is lost. After restoration even
  // deleting a handle from the previous generation is INVALID_OPERATION.
  async function retire(){
    releaseGrid();waitingField=false
    ops?.dispose();ops=null;crew?.dispose();crew=null
    resetPitDress();resetTimeTowers();screens?.bind(new Map())
    wheel?.dispose();wheel=null
    await old.dispose()
  }
  const timer=window.setTimeout(()=>{
    canvas.removeEventListener('webglcontextrestored',restore)
    fail('Le navigateur n’a pas rendu le contexte graphique à temps.')
  },45000)
  async function restore(){
    clearTimeout(timer)
    try{
      // The discarded CPU mip levels cannot be uploaded a second time.
      // Rebuild only the graphics. Retain the live Game, field and race clock.
      if(!await retired)return
      await installCircuitRuntime(activeCircuit,game.track,game,
        {quality:'low',safe:true,mobile:diag.mobile,ktx:rendererKtx},false,true)
      if(ren.contextLost || ren.r.getContext().isContextLost())throw new Error('Contexte graphique indisponible')
      setCam(camera==='cine'?settings.camera:camera)
      adapt.afterContextLoss()
      ren.setFx(adapt.fx)
      ren.setScale(adapt.scale)
      pacer.reset()
      last=lastRecovery=performance.now()
      setScreen('pause')
      if(!document.hidden)audio.resume()
      gpuRestored()
      rebuilding=transitioning=false
      // The finish camera timer or the last classification step can fire
      // while the renderer is being replaced. Present that result once.
      if(pendingFinish && pendingFinish===run){
        pendingFinish=null
        if(run.ended)presentResults()
        else endSession()
        return
      }
      hud.toast('Rendu rétabli · séance conservée',4500)
    }catch(e){fail(e)}
  }
  canvas.addEventListener('webglcontextrestored',restore,{once:true})
  const retired=retire().then(()=>true,e=>{
    clearTimeout(timer)
    canvas.removeEventListener('webglcontextrestored',restore)
    fail(e)
    return false
  })
}
async function installCircuitRuntime(circuit: Circuit, track: TrackSurface, g: Game, graphics: RuntimeGraphics, rewireBus: boolean, resume=false) {
  activeCircuit = circuit; game = g
  if(!resume)game.pit = pitData ? new Pitlane(pitData, circuit.pit) : null
  if(!resume)game.garage = null
  const canvas = document.getElementById('c') ?? document.getElementById('gl')
  if (!canvas) throw new Error('Canvas de rendu introuvable')
  ren = new Renderer(canvas as HTMLCanvasElement, graphics.quality, { ...graphics, onLost: graphicsLost,
    memTier: resume?Math.max(2,diag.drop):diag.drop, res: (params.get('res') as Settings['res'] | null) ?? settings.res }, circuit)
  fieldSafety.reset(); fieldSafety.setNoPost(!ren.q.gtao && !ren.q.bloom); pacer.reset()
  ren.onTile = bindPit
  ren.onCarChanged = makeWheel
  fview=new FieldView(ren)
  await ren.load(game, track, (label, f) => bootProgress(label, 0.05 + 0.80 * f))
  bootProgress('Tuiles de départ prêtes', 0.86)
  if(!resume && (!diag.mobile || game.field))void ren.streamTiles(game)
  if (ren.track) { bindPit(ren.track); fview?.adoptScene(ren.track) }
  tower?.bind(game.field)
  applyCarPhysics(settings.profile.car)
  bootProgress('Préparation de la voiture…', 0.88)
  if (settings.profile.car !== 'w11') await ren.setCar(settings.profile.car).catch(e => dlog('voiture ' + settings.profile.car + ' : ' + (e as Error).message))
  const driver = settings.profile.driver, d = driverById(driver)
  bootProgress('Préparation du pilote…', 0.91)
  if (driver === 'ham') void ren.setDriver(driver,false).catch(e=>dlog('casque '+String(e)))
  else await ren.setDriver(driver, d.team !== 'mercedes').catch(e => dlog('pilote ' + driver + ' : ' + (e as Error).message))
  radio.driver = driver
  if(!wheel)makeWheel()
  bootProgress('Éléments du week-end…', 0.94)
  if (game.field && fview) await fview.load(game.field)
  await loadCircuitAccessories()
  if(resume)void ren.streamTiles(game).catch(e=>derr(e,'piste'))
  if (rewireBus) wireRadio()
  adapt.configureEffects(!!ren.gtao, !!ren.bloom)
  adapt.baseMs = adapt.targetMs = 1000 / ren.q.fps
  if(!resume)applySettings()
  bootProgress('Circuit prêt', 1)
}
async function transitionRuntimeCircuit(id: CircuitId, inCareer: boolean): Promise<boolean> {
  const target = CIRCUITS[id]
  if (!target || !isCircuitEnabled(id)) return false
  if (transitioning) return false
  if (id === activeCircuit.id) { updateRuntimeCircuitRoute(target, inCareer); return true }
  transitioning = true
  const oldCircuit = activeCircuit, oldGame = game, oldRenderer = ren, oldPitData = pitData, oldScreen = screen
  recorder.stage('switch',target.id)
  const graphics: RuntimeGraphics = { quality: ren.q.name, safe: diag.safe, mobile: ren.mobile, ktx: rendererKtx }
  const oldCareerRoute = wk?.st.plan.careerRound != null || params.has('careerCircuit')
  let oldDisposed = false
  resetBootScreen(target); show('boot', true); $('bootGo').hidden = true; setBootMessage('Changement de circuit…')
  try {
    await Promise.all([oldRenderer.stopStreaming(),gridReady])
    const track = await loadTrack(target), targetPitData = pitData
    pitData = oldPitData
    releaseGrid()
    ops?.dispose(); ops=null; crew?.dispose(); crew = null; resetPitDress(); resetTimeTowers(); tower?.bind(null); screens?.bind(new Map()); garage = null; marshals = null
    oldDisposed = true
    wheel?.dispose();wheel=null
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
        resetBootScreen(oldCircuit); setBootMap(oldGame.track,oldCircuit)
        releaseGrid()
        ops?.dispose(); ops=null; crew?.dispose(); crew = null; resetPitDress()
        if (ren !== oldRenderer) await ren.dispose().catch(() => {})
        activeCircuit = oldCircuit; pitData = oldPitData; game = oldGame
        applyCarPhysics(settings.profile.car)
        await installCircuitRuntime(oldCircuit, oldGame.track, oldGame, graphics, false)
        updateRuntimeCircuitRoute(oldCircuit, oldCareerRoute)
      } else {
        resetBootScreen(oldCircuit); setBootMap(oldGame.track,oldCircuit)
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
    recorder.stage(screen,activeCircuit.id)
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
function startCareer(fresh = false,confirmed=false): boolean {
  const P = settings.profile
  if (isGT(P.car)) { menu?.refresh(); return false }
  const saved = fresh ? null : career ?? loadCareer()
  if(!confirmed && !params.has('careerAuto') && (!saved || saved.round<careerCalendar().length)) {
    championshipBoard(saved??newCareer(P.driver,P.difficulty),()=>startCareer(fresh,true),'Continuer vers le Grand Prix')
    return false
  }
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
      if (ok) { if (startCareer(false,true)) clearCareerRoute() }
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
  run = newRun('weekend', laps, sessionMinutes(wk!.st.plan, id), id === 'RACE' ? raceFuel(laps, game.track.length) : id.startsWith('Q') ? 8 : wk!.st.fuel)
  run.id = id; if (prevTel) run.tel = prevTel // l'ingénieur s'appuie sur la séance précédente tant qu'on n'est pas ressorti
}
function saveRun() { if (wk && run?.kind === 'weekend') { wk.st.rem = run.remaining; wk.st.fuel = run.id && run.id.startsWith('FP') ? run.fuel : wk.st.fuel; wk.save() } }
function openGarage() {
  if (!wk || !run) return
  if (run.id==='RACE' && run.started) return
  if (run.id === 'RACE') { // pas de garage pendant la course : préparation sur la grille puis départ
    if (!run.started) { garage = makeGarage(); setScreen('garage'); garage.open(); return }
  }
  game.paused = true; garage = makeGarage(); setScreen('garage'); garage.open(); saveRun()
}
function makeGarage() {
  return new Garage($('garage'), {
    wk: wk!, setup: settings.setup, weather: settings.weather,
    edit:openStudio,
    fuel: () => run!.fuel, setFuel: kg => { run!.fuel = kg; if (run!.id?.startsWith('FP')) wk!.st.fuel = kg; if (run!.started) game.car.fuel = kg },
    telemetry: () => run!.tel, laps: () => run!.started ? game.session.timing.laps : [], best: () => run!.started ? game.session.timing.best?.time ?? null : null,
    remaining: () => run!.remaining, spend: sec => { run!.remaining = Math.max(0, run!.remaining - sec); if (run!.started) ffPending += sec }, started: () => run!.started,
    goOut: () => {
      if(run?.id==='RACE' && !run.started && wk?.st.plan.careerRound!=null && career) {
        championshipBoard(career,()=>{
          startSession('race',true)
          run!.tel=newTelemetry()
          saveRun()
        },'Rejoindre la grille')
        return
      }
      if (run!.id !== 'RACE' && run!.remaining <= 0) { endSession(); return }
      if (!run!.started) { startSession(sessionKind(run!.id!), true) } else { applySettings(); game.car.fitTyres(settings.setup.compound, settings.blanketF, settings.blanketR); setScreen('drive'); if (game.field) game.placeAtBox(game.field.player.team); setCam(settings.camera) }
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
  finishClassification(ord.map((x, i) => ({ pos: x.out ? 'NC' : i + 1, code: x.code, time: gapTxt(x, ld, i), me: x.player, team:x.team, color: teamAccent(x.team) })), 'Arrivée · classement', 7000)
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
    toggle: () => { if (!rp) return; rp.playing = !rp.playing; rp.ui.play.innerHTML=glyph(rp.playing?'pause':'play');rp.ui.play.setAttribute('aria-label',rp.playing?'Pause':'Lecture') },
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
  if (rp.playing) { rp.t += dt * RP_SPEEDS[rp.sp]; if (rp.t >= rec.t1) { rp.t = rec.t1; rp.playing = false; rp.ui.play.innerHTML=glyph('play');rp.ui.play.setAttribute('aria-label','Lecture') } }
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
let classifying:Run|null=null
function endSession() {
  if (!run || run.ended) return
  if(rebuilding){pendingFinish=run;return}
  run.ended = true
  const owner=run,field=game.field
  if(field && (field.kind==='qualifying' || (field.kind==='race' && field.ctrl.phase==='chequered' &&
      (!!field.player.out || (owner.kind==='weekend' && wk?.st.plan.careerRound!=null))))){
    classifying=owner
    game.paused=true;haptics.stop();audio.setMuted(true)
    hud.toast('Classement en cours…',3000)
    const current=()=>run===owner && game.field===field
    void settleField(field,current).then(active=>{
      if(active)presentResults()
    }).catch(e=>{
      derr(e,'classement')
      if(current())fatal('Classement interrompu',String(e))
    }).finally(()=>{if(classifying===owner)classifying=null})
    return
  }
  presentResults()
}
function presentResults() {
  if(!run)return
  if(rebuilding){pendingFinish=run;return}
  const T = game.session.timing, laps = run.started ? T.laps : [], best = laps.filter(l => l.valid).reduce<number | null>((a, l) => a == null || l.time < a ? l.time : a, null)
  const pen = game.penalties - run.pen0
  const r: SessionResult = { id: run.id ?? 'RACE', best, sectors: T.best?.sectors ?? null, bestSectors: run.started ? [...T.bestSectors] : [Infinity, Infinity, Infinity], laps: laps.length, valid: laps.filter(l => l.valid).length,
    vmax: run.tel.vmax, lapTimes: laps.map(l => l.valid ? l.time : -l.time), penalties: pen, pos: 1 }
  if (sessionKindOf(run) === 'race') { r.total = laps.length >= run.laps ? T.lapStart - (run.goT ?? 0) + pen : undefined; r.dnf = laps.length < run.laps }
  let table: ReturnType<typeof fieldTable> | undefined
  const F = game.field
  if (F) {
    const race = F.kind === 'race'
    table = fieldTable(race)
    const me = table.find(x => x.me)!; r.pos = typeof me.pos === 'number' ? me.pos : table.length
    if (race) {
      const p=F.player
      r.dnf=!!p.out || !p.finished
      r.total=r.dnf?undefined:p.finishT-F.ctrl.goT+p.pen+pen
      recorder.event('race-result',{...recorder.raceStats(),auto:!!run.testRace,laps:p.laps,planned:run.laps,
        ...F.intelligence.stats,
        finished:!r.dnf,reason:p.out??null,seconds:r.total??null},true)
    }
    const order = F.kind === 'qualifying' && run.kind === 'weekend' && run.id?.startsWith('Q') ? rankByLapTime(F.cars) : F.ordered()
    r.cls = order.map(x => ({ id: x.id, best: isFinite(x.best) ? x.best : null, laps: x.laps, out: x.out === 'Éliminé' ? null : x.out, pen: x.pen }))
    if (run.id === 'Q2' || run.id === 'Q3' || run.id === 'Q1') r.cls = r.cls.filter(x => !(excludedFor(wk!, run!.id!).includes(x.id)))
    const gp: Record<string, number> = {}; for (const x of F.cars) if (x.gridPen) gp[x.id] = x.gridPen; r.gridPen = gp
    if (run.id === 'Q2') r.q2tyre = settings.setup.compound
  }
  game.paused = true; haptics.stop(); audio.setMuted(true)
  if (run.kind === 'quick') {
    const perf=run.testRace?recorder.raceStats():null
    showResults($('results'), { title: run.testRace?'Test de stabilité':'Course rapide', eyebrow: `${activeCircuit.name} · ${run.laps} tour${run.laps > 1 ? 's' : ''}`, r, driver: settings.profile.driver, race: true, table,
      performance:perf?`${perf.fps} i/s en moyenne · 1 % bas ≈ ${perf.low1} i/s · Image la plus lente ${Math.round(perf.worst)} ms`:undefined,
      actions: [...replayAction(), { label: run.testRace?'Relancer le test':'Rejouer', on: run.testRace?startRaceTest:startQuick }, { label: 'Menu', sec: true, on: () => { run = null; menu.reset(); setScreen('menu') } }] })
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
    showResults($('results'), { title: WK_LABEL[id], eyebrow: `${wk.st.plan.careerRound!=null?'Championnat':'Résultats'} · ${careerCalendar().find(c=>c.id===wk!.st.plan.circuit)?.gp ?? activeCircuit.name}`, r, driver: wk.st.plan.driver, race: id === 'RACE', note: resultNote, table,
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
function showGridBite(state: StartState) {
  if (state === lastBite) return
  lastBite = state
  const el = $('gridBite')
  el.hidden = state === 'off'
  if (el.hidden) return
  const [title, hint] = {
    waiting: ['Départ', 'Maintiens frein + gaz ou attends l’extinction'],
    early: ['Gaz seuls', 'Ajoute le frein ou relâche les gaz'],
    staged: ['Embrayage prêt', 'À l’extinction, relâche le frein et garde les gaz'],
    release: ['Départ', 'Relâche le frein'],
    lift: ['Départ anticipé', 'Relâche les gaz puis réaccélère'],
    go: ['Départ', 'Lâche le frein et accélère'],
    driving: [`Réaction · ${game.launch.reactionMs} ms`, ''],
    off: ['', ''],
  }[state]
  el.dataset.stage = state
  el.firstElementChild!.textContent = title
  el.lastElementChild!.textContent = hint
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
      if(r.testRace)game.autopilot=true
      r.lightsDone = true; document.querySelectorAll('#lights i').forEach(e => e.classList.remove('on')); $('lights').hidden = true; show('bSkipF', false)
      if (game.autopilot || game.launch.state === 'off') hud.toast('Extinction des feux !', 1600)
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
  // Laisser la voiture finir sur son élan, y compris au-delà de la ligne.
  if (k === 'race' && !r.chequered && !game.field?.player.finished && c.fuel <= 0 && c.speed < 1) {
    if (game.field) game.field.retire(game.field.player, 'Panne d’essence')
    hud.toast('Abandon · panne d’essence', 3000)
    endSession()
    return
  }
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
    if (p.laps !== r.lapsSeen) {
      r.lapsSeen=p.laps
      if(p.laps>0)recorder.event('race-lap',{auto:!!r.testRace,lap:p.laps,
        ...F.intelligence.stats,
        seconds:Number.isFinite(p.last)?p.last:null,damage:c.damage.total},true)
      if (p.laps === r.laps - 1 && r.laps > 1 && !F.chequered) hud.toast('Dernier tour !', 2000)
    }
    // A retired driver watching the remaining cars cannot cross the line.
    // Finalise once the winner has taken the flag, preserving the retirement.
    if(F.chequered && p.out && !r.chequered){
      r.chequered=true
      endSession()
      return
    }
    if (F.chequered && !r.chequered && (p.finished || p.laps >= r.laps)) { r.chequered = true; game.session.setFlag('chequered', 999); hud.toast(`Drapeau à damier · P${p.pos}`, 3000); setCam('cine'); ren.cams.startCine('finish', 7, settings.camera); finishOverlay(); setTimeout(()=>{if(run===r)endSession()}, 7000) }
  } else if (k === 'race') {
    if (r.lightsDone) r.raceT += dt
    const done = game.session.timing.laps.length
    const txt = `Tour ${Math.min(done + 1, r.laps)}/${r.laps}`; if (sc.textContent !== txt) sc.textContent = txt; sc.hidden = false
    if (done !== r.lapsSeen) { r.lapsSeen = done; if (done === r.laps - 1 && r.laps > 1) hud.toast('Dernier tour !', 2000) }
    if (done >= r.laps && !r.chequered) { game.session.setFlag('chequered', 999); r.chequered = true; hud.toast('Drapeau à damier · P1', 3000); setCam('cine'); ren.cams.startCine('finish', 7, settings.camera); setTimeout(()=>{if(run===r)endSession()}, 7000) }
  } else if (r.kind === 'weekend') {
    r.remaining = Math.max(0, r.remaining - dt)
    const txt = `${WK_SHORT[r.id!]} · ${fmtClock(r.remaining)}`; if (sc.textContent !== txt) sc.textContent = txt; sc.hidden = false
    if (r.remaining <= 0 && !r.chequered) { r.chequered = true; game.session.setFlag('chequered', 999); radio.say('script_finish', 0); hud.toast('Drapeau à damier · termine ton tour', 3200) }
    // franchissement de la ligne (tour bouclé ou tour de sortie) après le damier, ou entrée aux stands → fin de séance
    const line = game.session.timing.laps.length + (game.session.timing.lapStart >= 0 ? 1 : 0)
    if (r.lineSeen == null || !r.chequered) r.lineSeen = line
    if (r.chequered && !r.ending && (line !== r.lineSeen || ev.pitEntry || game.inPit)) { r.ending = true; setTimeout(()=>{if(run===r)endSession()}, 1500) }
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
    bootProgress('Simulation et adhérence…', .08)
    game = new Game(track, 'timetrial', activeCircuit)
    if (pitData) game.pit = new Pitlane(pitData, activeCircuit.pit)
    game.autopilot = true
    const QL = ['low', 'medium', 'high', 'ultra'] as const, q0 = (params.get('q') as typeof settings.quality) || settings.quality
    // un plantage précédent ne baisse PLUS la qualité d'image (résolution, textures, préréglage) : il réduit seulement la mémoire
    // résidente (fenêtre de tuiles, ombre) via memTier — avant, haute → moyenne → basse → sans échec rendait le jeu flou (9 déc.)
    const qn = QL.includes(q0) ? q0 : 'low'
    // KTX2 (textures compressées GPU) sur mobile, ou forcé par ?ktx=1 ; ?ktx=0 pour le désactiver
    const ktx = params.has('ktx') ? params.get('ktx') !== '0' : diag.mobile
    rendererKtx = ktx
    const canvas = document.getElementById('c') ?? document.getElementById('gl')
    if (!canvas) throw new Error('Canvas de rendu introuvable')
    ren = new Renderer(canvas as HTMLCanvasElement, qn, { safe: diag.safe, mobile: diag.mobile, ktx, onLost: graphicsLost, memTier: diag.drop, res: (params.get('res') as typeof settings.res | null) ?? settings.res }, activeCircuit)
    ren.onTile = root => bindPit(root)
    fieldSafety.setNoPost(!ren.q.gtao && !ren.q.bloom)
    diag.preset = (diag.safe ? 'sans échec (' + ren.q.name + ')' : ren.q.label) + ' · ' + detectDevice().model + ' · DPR max ' + ren.q.dprMax + (ktx ? ' · KTX2' : ' · WebP')
    dlog('préréglage ' + diag.preset)
    crumb('démarrage : rendu créé', memBrief())
    bootProgress('Éclairage et environnement…',.13)
    await ren.load(game, track, (label, f) => bootProgress(label, 0.13 + 0.72 * f))
    crumb('démarrage : piste chargée', memBrief())
    // v42b : téléphone → le reste de la piste n'est chargé qu'au lancement d'une séance (démarrage = menu/vitrine seulement)
    if (!diag.mobile) void ren.streamTiles(game)
    fview = new FieldView(ren)
    if (ren.track) { bindPit(ren.track); fview.adoptScene(ren.track) }
    installPitVisuals()
    engineer = new Engineer()
    career = loadCareer()
    bootProgress('Préparation du poste de pilotage…', 0.9)
    bootProgress('Direction de course…',.93)
    hud = new Hud(); hud.life = tyreLife; hud.buildTyreCard($('hud'))
    tower = new Tower()
    marshals = activeCircuit.marshals ? await fetch(activeCircuit.marshals).then(r => r.ok ? r.json() : null).catch(() => null) : null
    installOperations()
    wireSkipButton(() => game.field, skipFormation, (message, duration) => hud.toast(message, duration), () => setScreen('drive'))
    void radio.load().then(() => dlog('radio : banque chargée')).catch(e => dlog('radio indisponible : ' + (e as Error).message))
    wireRadio()
    makeWheel()
    applySettings()
    wireUi(); syncWheelPad()
    bootProgress('Vitrine et commandes…',.97)
    // menu Apple (vitrine 3D) : pilote choisi appliqué dès le démarrage
    applyDriver(settings.profile.driver)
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
        if(transitioning)return true
        const previous=S.profile.circuit
        S.profile.circuit=id
        if(circuit===activeCircuit.id){saveSettings(S);menu.refresh();return false}
        void transitionRuntimeCircuit(circuit,false).then(ok=>{
          if(!ok)S.profile.circuit=previous
          saveSettings(S);menu.refresh()
        })
        return true
      },
      prepareField: prepareFieldMenu,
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
    adapt.configureEffects(!!ren.gtao, !!ren.bloom)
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
    for(const [id,icon,label] of [['bRadioAsk','radio','Radio'],['bPause','pause','Pause'],['bCam','camera','Caméra'],['bWheel','tune','Volant']]) {
      const b=$(id)
      if(!b)continue
      b.innerHTML=glyph(icon); b.setAttribute('aria-label',label)
    }
    bootProgress('Prêt', 1)
    crumb('démarrage : prêt', memBrief())
    bootDone()
    recorder.current.bootMs=diag.bootMs
    recorder.event('ready',{ms:diag.bootMs,quality:ren.q.name,ktx:diag.ktx},true)
    $('bootGo').hidden = false
    setBootMessage('Prêt')
    if(!diag.mobile)window.setTimeout(()=>{if(!transitioning && screen!=='drive' && !diag.safe)void prepareGrid()},450)
    const go = async (automatic = false) => {
      $('bootGo').removeEventListener('click', bootClick)
      // dans le geste, SANS attendre : déverrouillage audio iOS puis autorisation gyroscope (les deux appels partent
      // synchrones dans le toucher). Le menu s'affiche tout de suite ; le son arrive quand il est décodé.
      dlog('toucher pour démarrer')
      void audio.init().then(() => { audio.setVolume(settings.volume); dlog('audio prêt'); if (audio.ctx && audio.radioIn) { radio.attach(audio.ctx, audio.radioIn); radio.setVolume(settings.radioVol) } }).catch(e => derr(e, 'audio'))
      menuMusic.arm()
      const gp = !automatic && settings.input.steerMode === 'gyro' ? setGyro(true) : null
      setScreen('menu')
      if (gp) await gp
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
    ;(window as unknown as { __w11: unknown }).__w11 = { get game() { return game }, get ren() { return ren }, diag, input, audio, settings, setCam, startSession, setScreen, openPanel, AudioEngine, CrowdAudio, get wheel() { return wheel }, tyreLife, pacer, menu, startQuick, startWeekend, endSession, openGarage, get run() { return run }, get wk() { return wk }, get fview() { return fview }, get pitBoard() { return pitBoard }, probePitWall: (x: number, z: number) => probePitWall(game, ren, x, z), probeGround: (x: number, z: number) => { const rc = new THREE.Raycaster(new THREE.Vector3(x, 400, z), new THREE.Vector3(0, -1, 0), 0, 900); const h = rc.intersectObjects(ren.scene.children, true).find(q => (q.object as THREE.Mesh).isMesh && !(q.object as THREE.InstancedMesh).isInstancedMesh && q.object.visible); if (!h) return null; const m = (q => Array.isArray(q.material) ? q.material[h.face?.materialIndex ?? 0] : q.material)(h.object as THREE.Mesh) as THREE.MeshStandardMaterial; return m?.name ?? '?' }, probeRay: (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far = 30) => { const rc = new THREE.Raycaster(new THREE.Vector3(ox, oy, oz), new THREE.Vector3(dx, dy, dz).normalize(), 0, far); return rc.intersectObjects(ren.scene.children, true).filter(q => (q.object as THREE.Mesh).isMesh && !(q.object as THREE.InstancedMesh).isInstancedMesh && q.object.visible).slice(0, 3).map(h => { const mm = (h.object as THREE.Mesh).material, m = (Array.isArray(mm) ? mm[h.face?.materialIndex ?? 0] : mm) as THREE.Material; return [+h.distance.toFixed(2), m?.name ?? '?', h.object.name] }) }, probeLayers: (x: number, z: number) => { const rc = new THREE.Raycaster(new THREE.Vector3(x, 400, z), new THREE.Vector3(0, -1, 0), 0, 900); return rc.intersectObjects(ren.scene.children, true).filter(q => (q.object as THREE.Mesh).isMesh && !(q.object as THREE.InstancedMesh).isInstancedMesh && q.object.visible).map(h => { const mm = (h.object as THREE.Mesh).material, m = (Array.isArray(mm) ? mm[h.face?.materialIndex ?? 0] : mm) as THREE.Material; return [+h.point.y.toFixed(2), m?.name ?? '?', h.object.name, h.face ? +h.face.normal.clone().transformDirection(h.object.matrixWorld).y.toFixed(2) : 0] }) }, get tower() { return tower }, skipFormation, get screen() { return screen }, get rec() { return rec }, openReplay, closeReplay, finishOverlay, tvIntro, get rp() { return rp }, tyrePick: () => (tyrePick ??= new TyrePick()), pitTyreTick, wAct: (a: string) => document.querySelector<HTMLElement>(`[data-w="${a}"]`)?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) }
    ;(window as unknown as { __w11diag: unknown }).__w11diag = diag
  } catch (e) {
    console.error(e)
    setBootMessage('Erreur de chargement : ' + (e as Error).message)
    fatal('Le jeu n’a pas pu démarrer', (e as Error).message)
  }
  if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {})
}
void main()
