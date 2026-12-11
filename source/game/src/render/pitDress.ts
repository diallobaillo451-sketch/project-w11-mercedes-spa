/** Stands des circuits autres que Spa. Depuis le 9 déc. (demande du propriétaire) : SEUL l'emplacement du joueur est peint (là où il
 *  s'arrête, change de pneus et répare) ; perchoirs, bandeaux et box des autres équipes de la phase 4 sont retirés (stands « comme avant »).
 *  `?pitdress=full` remet l'habillage complet de la phase 4 pour comparaison. Ancienne description :
 *  - les 10 perchoirs du muret (`assets/spa_pits/pitwall_stands.glb`, auvent aux couleurs de chaque équipe), posés sur le muret de chaque circuit
 *    en face du box de l'équipe (même rapport qu'à Spa : 1,4 m derrière le mur côté voie des stands, face à la piste) ;
 *  - les bandeaux d'équipe (bandeau haut des textures `team_<id>` du dépôt, en atlas `assets/team_panels/headers.webp`) au-dessus des garages,
 *    seulement si une façade est trouvée par lancer de rayon (jamais de panneau qui flotte dans le vide) ;
 *  - les emplacements peints au sol devant chaque garage (cadre blanc, repères de roues, ligne d'arrêt, nom de l'équipe),
 *    celui du joueur en couleurs de son équipe avec son numéro.
 *  La position de chaque box suit `RaceSim.boxOf` (là où les voitures s'arrêtent vraiment). Sans voie des stands : rien. */
import { urlQ } from '../urlq.ts'
import * as THREE from 'three'
import type { Game } from '../core/game.ts'
import { pitBoxP, type Pitlane } from '../track/pitlane.ts'
import { disposeTree, loadGLB, type Renderer } from './renderer.ts'
import { GARAGE_ORDER } from '../race/data.ts'
import { TEAMS, teamAccent } from '../data/drivers.ts'
import { dlog } from '../diag.ts'

/** point de la voie à l'abscisse p : position, tangente, direction « vers les garages » (opposée à la piste) */
function pitFrame(game: Game, pit: Pitlane, p: number) {
  const c = pit.cum; let lo = 0, hi = c.length - 1
  while (lo < hi - 1) { const m = (lo + hi) >> 1; if (c[m] <= p) lo = m; else hi = m }
  const k1 = Math.min(pit.n - 1, lo + 1), f = Math.max(0, Math.min(1, (p - c[lo]) / Math.max(0.01, c[k1] - c[lo])))
  const x = pit.x[lo] + (pit.x[k1] - pit.x[lo]) * f, z = pit.z[lo] + (pit.z[k1] - pit.z[lo]) * f
  let tx = pit.x[k1] - pit.x[lo], tz = pit.z[k1] - pit.z[lo]; const tn = Math.hypot(tx, tz) || 1; tx /= tn; tz /= tn
  const c0 = game.track.centre(pit.s[lo]); let ox = x - c0.x, oz = z - c0.z; const on = Math.hypot(ox, oz) || 1; ox /= on; oz /= on
  // composante perpendiculaire à la voie seulement
  const sd = Math.sign(-tz * ox + tx * oz) || 1
  return { x, z, tx, tz, ox: -tz * sd, oz: tx * sd, s: pit.s[lo] }
}

/** cap des perchoirs dans le fichier (Spa, pits.json → garages[].pitwall.yaw) */
const SPA_STAND_YAW = 2.13103
/** centre du perchoir, depuis la face côté stands du muret (vers la voie) : calé sur Spa ; et distance minimale au chemin (voie rapide libre) */
const PERCH_IN = 0.55, PERCH_MIN = 3.4

interface Ctx { game: Game; ren: Renderer; myTeam: string; myNum: string; off: boolean; full: boolean; stands: THREE.Object3D | null; headers: THREE.Texture | null; area: THREE.Box3 | null }
let ctx: Ctx | null = null, root: THREE.Group | null = null, generation = 0, rebuildT: ReturnType<typeof setTimeout> | null = null
/** géométries et matériaux propres à la construction en cours (les perchoirs clonés partagent ceux du fichier, gardé en cache) */
const owned: { dispose(): void }[] = []
function clearBuild() {
  if (root) { root.removeFromParent(); root = null }
  for (const o of owned) o.dispose()
  owned.length = 0
}
export function resetPitDress() {
  generation++
  if (rebuildT) { clearTimeout(rebuildT); rebuildT = null }
  clearBuild()
  if (ctx?.stands) disposeTree(ctx.stands)
  ctx?.headers?.dispose()
  ctx = null
}

const ray = new THREE.Raycaster()
function castAll(targets: THREE.Object3D[], o: THREE.Vector3, d: THREE.Vector3, far: number) {
  ray.set(o, d); ray.far = far; ray.near = 0
  return ray.intersectObjects(targets, true).filter(h => (h.object as THREE.Mesh).isMesh && h.object.visible)
}
let groundMiss = 0
/** sol sous (x, z) : premier impact en descendant depuis `y0 + 3` (le toit d'une voie couverte est plus haut) */
function groundAt(targets: THREE.Object3D[], x: number, z: number, y0: number) {
  const h = castAll(targets, new THREE.Vector3(x, y0 + 3, z), new THREE.Vector3(0, -1, 0), 9)
  if (!h.length) groundMiss++
  return h.length ? h[0].point.y : y0
}

/** muret des stands RÉEL (géométrie des tuiles) : rayon horizontal tiré du chemin de la voie des stands vers la piste, à 0,5 m puis 0,9 m
 *  du sol ; première face verticale entre 1,5 m et la bordure de piste = face côté stands du muret. Renvoie la distance depuis le chemin
 *  (m) ou null. (x, z) : point du chemin ; (ox, oz) : direction vers les garages ; maxD : distance chemin → bord de piste. */
export function pitWallFace(targets: THREE.Object3D[], x: number, z: number, y: number, ox: number, oz: number, maxD: number): number | null {
  const nrm = new THREE.Vector3(), dir = new THREE.Vector3(-ox, 0, -oz)
  let best: number | null = null
  // dernière face verticale AVANT la bordure (la plus proche de la piste) : bornes, clôtures ou bâtiments côté voie des stands sont ignorés ;
  // c'est bien le muret qui borde la piste (Spa 3,7 m, Monza 2,1 m, Silverstone 2,2 m de la bordure, mesures du 9 déc.)
  for (const h of [0.5, 0.9]) {
    const hits = castAll(targets, new THREE.Vector3(x, y + h, z), dir, maxD).filter(q => q.distance > 1.5 && q.distance < maxD - 0.8 && (!q.face || Math.abs(nrm.copy(q.face.normal).transformDirection(q.object.matrixWorld).y) < 0.5))
    // face côté stands du même muret : on recule tant que la face précédente est à moins de 0,8 m (épaisseur du mur, faces doubles)
    let k = hits.length - 1; while (k > 0 && hits[k].distance - hits[k - 1].distance < 0.8) k--
    const hit = k >= 0 ? hits[k] : null
    if (hit && (best === null || hit.distance > best)) best = hit.distance
  }
  return best
}
/** sonde de mise au point (harnais tests/_pit_shot.mjs) : mur trouvé depuis le point du chemin le plus proche de (x, z) */
export function probePitWall(game: Game, ren: Renderer, x: number, z: number) {
  const pit = game.pit; if (!pit || !ren.track) return null
  const pr = pit.probe(x, z), F = pitFrame(game, pit, pr.p), c = game.track.centre(F.s)
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: 0 }, sp = game.track.sample(F.x, F.z, 0, smp)
  const edge = Math.abs(sp.d) - (sp.d > 0 ? game.track.wr[sp.i] : game.track.wl[sp.i])
  const y = groundAt([ren.track], F.x, F.z, c.y)
  return { pathD: +sp.d.toFixed(2), edgeFromPath: +edge.toFixed(2), wall: pitWallFace([ren.track], F.x, F.z, y, F.ox, F.oz, edge + 0.5), perchFromPath: +pr.dist.toFixed(2) }
}
/** peinture d'un box : 6,4 m (le long de la voie) × 4 m ; u → sens de marche, v → vers le garage */
/** `flip` : repère monde de l'autre main (voie à l'opposé) → la toile est dessinée en miroir vertical et l'UV aussi, le texte reste à l'endroit.
 *  Le texte se lit toujours depuis la voie rapide (haut des lettres vers le garage). */
function paintBox(cv: HTMLCanvasElement, ox: number, oy: number, w: number, h: number, team: string, mine: boolean, num: string, flip: boolean) {
  const g = cv.getContext('2d')!, ppm = w / 6.4
  g.save(); g.translate(ox, oy); g.clearRect(0, 0, w, h)
  const acc = teamAccent(team), X = (m: number) => (m + 3.2) * ppm, Y = (m: number) => (flip ? 2 - m : m + 2) * ppm
  if (mine) { g.fillStyle = acc; g.globalAlpha = 0.22; g.fillRect(X(-2.9), Y(0) - 1.3 * ppm, 5.8 * ppm, 2.6 * ppm); g.globalAlpha = 1 }
  // cadre (lignes de 10 cm), repères de roues (empattement 3,6 m, voie 1,6 m), ligne d'arrêt du cric avant
  g.strokeStyle = mine ? acc : 'rgba(255,255,255,0.92)'; g.lineWidth = Math.max(2, 0.1 * ppm)
  g.strokeRect(X(-2.9), Y(0) - 1.3 * ppm, 5.8 * ppm, 2.6 * ppm)
  g.fillStyle = mine ? '#ffd400' : 'rgba(255,255,255,0.9)'
  for (const a of [-1.8, 1.8]) for (const b of [-0.8, 0.8]) g.fillRect(X(a - 0.36), Y(b) - 0.16 * ppm, 0.72 * ppm, 0.32 * ppm)
  g.fillStyle = '#ffd400'; g.fillRect(X(2.75), Y(0) - 1.0 * ppm, 0.12 * ppm, 2.0 * ppm); g.fillRect(X(2.75) - 0.25 * ppm, Y(0) - 0.06 * ppm, 0.62 * ppm, 0.12 * ppm)
  // nom de l'équipe côté garage, lisible depuis la voie ; numéro du joueur au centre
  const T = TEAMS[team]
  g.fillStyle = mine ? '#ffffff' : 'rgba(255,255,255,0.85)'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.font = `800 ${Math.round(0.42 * ppm)}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`
  const txt = (x: number, y: number, t: string, maxW: number) => { g.save(); g.translate(x, y); if (!flip) g.rotate(Math.PI); g.fillText(t, 0, 0, maxW); g.restore() }
  txt(X(0), Y(1.62), (T?.short || T?.name || team).toUpperCase(), 5.6 * ppm)
  if (mine && num) { g.globalAlpha = 0.85; g.font = `900 ${Math.round(1.25 * ppm)}px "Barlow Condensed", Arial, sans-serif`; txt(X(0), Y(0), num, 3 * ppm); g.globalAlpha = 1 }
  g.restore()
}

export async function loadPitDress(game: Game, ren: Renderer, myTeam: string, myNum: string) {
  resetPitDress()
  if (!game.pit || !ren.track || game.circuit.spaPits) return
  const gen = generation
  const qp = urlQ().get('pitdress')
  const c: Ctx = { game, ren, myTeam, myNum, off: qp === '0', full: qp !== 'mine', stands: null, headers: null, area: null }
  if (!c.off && c.full) {
    const [st, hd] = await Promise.all([
      loadGLB('./assets/spa_pits/pitwall_stands.glb', () => {}, ren.ktxAny()).then(g => g.scene).catch(e => { dlog('muret : ' + (e as Error).message); return null }),
      new THREE.TextureLoader().loadAsync('./assets/team_panels/headers.webp').catch(e => { dlog('bandeaux équipes : ' + (e as Error).message); return null }),
    ])
    if (gen !== generation) { if (st) disposeTree(st); hd?.dispose(); return }
    c.stands = st; c.headers = hd
    if (st) st.updateMatrixWorld(true)
    if (hd) { hd.colorSpace = THREE.SRGBColorSpace; hd.anisotropy = 8 }
  }
  ctx = c
  await build()
}

/** une tuile vient d'entrer dans la scène : si elle touche les stands, on recale tout (sol, façades) un peu plus tard */
export function pitDressTile(tile: THREE.Object3D) {
  if (!ctx?.area || !root) return
  const b = new THREE.Box3().setFromObject(tile)
  if (!b.intersectsBox(ctx.area)) return
  if (rebuildT) clearTimeout(rebuildT)
  rebuildT = setTimeout(() => { rebuildT = null; void build() }, 1200)
}

async function build() {
  const c = ctx; if (!c) return
  const { game, ren, myTeam, myNum } = c, pit = game.pit, gen = generation
  if (!pit || !ren.track) return
  clearBuild(); groundMiss = 0
  const grp = new THREE.Group(); grp.name = 'pit_dress'
  const targets = [ren.track]
  const teams = GARAGE_ORDER.filter(t => TEAMS[t])
  const night = !!game.circuit.night
  const tagMat = (m: THREE.MeshStandardMaterial, cls: string) => { m.userData.w11_class = cls; if (night) { m.emissive.setHex(0xffffff); m.emissiveMap = m.map } owned.push(m) }

  // ── emplacements au sol (atlas 1024×640 : cases de 256×160 ; le box du joueur dans sa propre toile 512×320)
  const atlas = document.createElement('canvas'); atlas.width = 1024; atlas.height = 640
  const mineCv = document.createElement('canvas'); mineCv.width = 512; mineCv.height = 320
  const geoms: Record<string, THREE.BufferGeometry[]> = { atlas: [], mine: [] }
  const frames = new Map<string, ReturnType<typeof pitFrame> & { y: number; bx: number; bz: number }>()
  const area = new THREE.Box3()
  teams.forEach((t, i) => {
    const mine = t === myTeam
    const F = pitFrame(game, pit, pitBoxP(pit, t))
    // sens des triangles selon la main du repère (voie à gauche ou à droite de la piste) : face toujours vers le haut
    const up = F.oz * F.tx - F.ox * F.tz > 0
    if (mine) paintBox(mineCv, 0, 0, 512, 320, t, true, myNum, !up)
    else if (c.full) paintBox(atlas, (i % 4) * 256, Math.floor(i / 4) * 160, 256, 160, t, false, '', !up)
    // la voiture s'arrête en voie de travail : 2,7 m du chemin vers les garages (RaceSim.pose)
    const bx = F.x + F.ox * 2.7, bz = F.z + F.oz * 2.7
    const y = groundAt(targets, bx, bz, game.track.centre(F.s).y)
    frames.set(t, { ...F, y, bx, bz })
    area.expandByPoint(new THREE.Vector3(bx, y, bz))
    if (c.off || (!mine && !c.full)) return
    // quad 6,4 × 4 m découpé en 4 × 2 pour épouser le sol ; u le long de la voie, v vers le garage
    const pos: number[] = [], uv: number[] = [], idx: number[] = []
    const u0 = mine ? 0 : (i % 4) * 256 / 1024, v0 = mine ? 0 : Math.floor(i / 4) * 160 / 640, du = mine ? 1 : 0.25, dv = mine ? 1 : 0.25
    for (let b = 0; b <= 2; b++) for (let a = 0; a <= 4; a++) {
      const lu = -3.2 + a * 1.6, lv = -2 + b * 2
      const x = bx + F.tx * lu + F.ox * lv, z = bz + F.tz * lu + F.oz * lv
      pos.push(x, groundAt(targets, x, z, y) + 0.012, z)
      uv.push(u0 + (a / 4) * du, 1 - (v0 + (up ? b / 2 : 1 - b / 2) * dv))
    }
    for (let b = 0; b < 2; b++) for (let a = 0; a < 4; a++) { const k = b * 5 + a; if (up) idx.push(k, k + 5, k + 1, k + 1, k + 5, k + 6); else idx.push(k, k + 1, k + 5, k + 1, k + 6, k + 5) }
    const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gm.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gm.setIndex(idx)
    geoms[mine ? 'mine' : 'atlas'].push(gm)
  })
  c.area = area.expandByScalar(40)
  grp.userData.boxes = [...frames].map(([t, f]) => ({ team: t, x: f.bx, y: f.y, z: f.bz, tx: f.tx, tz: f.tz, ox: f.ox, oz: f.oz }))
  if (c.off) { root = grp; ren.scene.add(grp); return }   // essais : positions des box seules (captures « avant »)
  const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js')
  if (gen !== generation || ctx !== c) return
  for (const [k, cv] of [['atlas', atlas], ['mine', mineCv]] as const) {
    if (!geoms[k].length) continue
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; owned.push(tex)
    const mt = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    tagMat(mt, 'paint')
    const g = mergeGeometries(geoms[k]); g.computeVertexNormals(); for (const x of geoms[k]) x.dispose(); owned.push(g)
    const m = new THREE.Mesh(g, mt); m.name = 'pitbox_' + k; m.renderOrder = 2; m.receiveShadow = true
    grp.add(m)
  }

  // ── bandeaux d'équipe au-dessus des garages (façade trouvée par rayon horizontal à 2,2 m puis 4,4 m ; sinon pas de bandeau)
  let banners = 0
  if (c.headers) {
    const mt = new THREE.MeshStandardMaterial({ map: c.headers, roughness: 0.55, metalness: 0.0 }); tagMat(mt, 'banner')
    const parts: THREE.BufferGeometry[] = []
    const nrm = new THREE.Vector3()
    teams.forEach(t => {
      const F = frames.get(t)!, row = GARAGE_ORDER.indexOf(t), dir = new THREE.Vector3(F.ox, 0, F.oz)
      const wallHit = (h: number) => castAll(targets, new THREE.Vector3(F.bx, F.y + h, F.bz), dir, 16).find(x => !x.face || Math.abs(nrm.copy(x.face.normal).transformDirection(x.object.matrixWorld).y) < 0.5)
      const lo = wallHit(2.2)
      if (!lo || lo.distance < 1.2) return
      const hiH = wallHit(4.4)
      const tall = hiH && Math.abs(hiH.distance - lo.distance) < 1.5
      const d = (tall ? Math.min(lo.distance, hiH.distance) : lo.distance) - 0.1, cy = F.y + (tall ? 4.0 : 2.9)
      const W = 15.5, H = W / 16, cx = F.bx + F.ox * d, cz = F.bz + F.oz * d
      const g = new THREE.PlaneGeometry(W, H)
      const uv = g.getAttribute('uv') as THREE.BufferAttribute
      for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (row + (1 - uv.getY(k))) / 10)
      // face vers la voie (−dir) ; +X local = droite de qui regarde le garage : le texte se lit de face
      g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(-F.oz, 0, F.ox), new THREE.Vector3(0, 1, 0), dir.clone().negate()).setPosition(cx, cy, cz))
      parts.push(g); banners++
    })
    if (parts.length) { const g = mergeGeometries(parts); for (const x of parts) x.dispose(); owned.push(g); const m = new THREE.Mesh(g, mt); m.name = 'team_banners'; grp.add(m) }
  }

  // ── perchoirs du muret (un par équipe, en face de son box, dans l'ordre des garages) : comme à Spa, contre le muret RÉEL côté stands,
  // face à la piste. Le muret est cherché dans la géométrie (pitWallFace) ; un point aberrant (trou, autre objet) est ramené à la médiane
  // pour garder une rangée alignée ; sans muret trouvé, milieu de l'espace entre la voie rapide et la piste. Jamais sur la voie rapide.
  let stands = 0
  if (c.stands) {
    const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: 0 }
    const probe = teams.map(t => { const F = frames.get(t); if (!F) return null
      const sp = game.track.sample(F.x, F.z, 0, smp), edge = Math.abs(sp.d) - (sp.d > 0 ? game.track.wr[sp.i] : game.track.wl[sp.i])
      return { t, F, edge, wf: pitWallFace(targets, F.x, F.z, F.y, F.ox, F.oz, edge + 0.5) } })
    const found = probe.filter(q => q && q.wf !== null).map(q => q!.wf!).sort((a, b) => a - b), gmed = found.length ? found[found.length >> 1] : null
    // le muret suit la bordure de piste (Spa 3,7 m, Barcelone 3,2 m, Silverstone 2,2 m) : on raisonne sur l'écart muret↔bordure,
    // une valeur isolée (borne, objet bas côté voie des stands) est ramenée sur l'écart médian du circuit
    const gaps = probe.filter(q => q && q.wf !== null).map(q => q!.edge - q!.wf!).sort((x, y) => x - y), gGap = gaps.length ? gaps[gaps.length >> 1] : null
    let nWall = 0
    for (const q of probe) {
      if (!q) continue
      const med = gGap === null ? null : q.edge - gGap
      const node = c.stands.getObjectByName('pitwall_' + q.t); if (!node) continue
      const { F, edge } = q
      let back: number
      if (q.wf !== null && (med === null || Math.abs(q.wf - med) < 0.8)) { back = q.wf - PERCH_IN; nWall++ }
      else if (med !== null) back = med - PERCH_IN
      else back = Math.max(3.6, Math.min(edge - 1.5, edge * 0.5))
      back = Math.max(PERCH_MIN, Math.min(edge - 0.8, back))
      const px = F.x - F.ox * back, pz = F.z - F.oz * back
      const box = new THREE.Box3().setFromObject(node), ctr = box.getCenter(new THREE.Vector3())
      const inst = node.clone(true)
      inst.position.sub(new THREE.Vector3(ctr.x, box.min.y, ctr.z))   // pied au sol, centre en 0, puis rotation de l'écart de cap
      const pivot = new THREE.Group(); pivot.name = 'pitwall_' + q.t
      pivot.add(inst)
      pivot.rotation.y = Math.atan2(F.ox, F.oz) + Math.PI - SPA_STAND_YAW
      pivot.position.set(px, groundAt(targets, px, pz, F.y) + 0.02, pz)
      grp.add(pivot); stands++
    }
    grp.userData.pitWall = { found: found.length, med: gmed, aligned: nWall, wf: probe.map(q => q?.wf == null ? null : +q.wf.toFixed(2)) }
  }

  if (gen !== generation || ctx !== c) { for (const o of owned) o.dispose(); owned.length = 0; return }
  root = grp
  ren.scene.add(grp)
  await ren.applyNight(grp)
  dlog(`stands ${game.circuit.id} : ${frames.size} emplacements, ${banners} bandeaux, ${stands} perchoirs${groundMiss ? ' · sol introuvable en ' + groundMiss + ' points' : ''}`)
}
