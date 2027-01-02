import * as THREE from 'three'
import type { Game } from '../core/game.ts'
import { W11 } from '../physics/params.ts'
import { effTemp } from '../physics/tyre.ts'
import { fmt } from '../timing/timing.ts'

type Panel = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
type Canvas = CanvasRenderingContext2D
const white = '#edf5ff', amber = '#ffcb28', green = '#52ed99', red = '#ff463b', dim = '#9bafc1'
function text(g: Canvas, value: string, x: number, y: number, size: number, width: number, color = white) {
  g.font = 'bold ' + size + 'px Arial,sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = color
  g.fillText(value, x, y, width)
}

// Four corners of each lens on Object_50, measured in metres in gt296_hi.glb.
// The instruments are fixed to the dashboard, independently of steering.
function panel(root: THREE.Object3D, name: string, map: THREE.Texture, corners: number[], start = 0, end = 1): Panel {
  const geo = new THREE.PlaneGeometry(1, 1)
  geo.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([start,1,end,1,start,0,end,0], 2))
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, toneMapped: false }))
  mesh.name = name
  mesh.visible = false
  root.add(mesh)
  return mesh
}

export class GtDash {
  readonly panels: Panel[]
  private aux: THREE.Texture
  private elapsed = 1
  constructor(root: THREE.Object3D, primary: THREE.Texture, aux: THREE.Texture) {
    this.aux = aux
    this.panels = [
      panel(root, 'GT_INSTRUMENTS', primary, [
        -.415,.770,-.781, -.237,.770,-.781, -.410,.661,-.761, -.242,.661,-.761]),
      panel(root, 'GT_REAR', aux, [
        -.592,.780,-.726, -.501,.780,-.759, -.586,.727,-.712, -.496,.727,-.745], 0, .5),
      panel(root, 'GT_LAP', aux, [
        -.135,.774,-.763, -.051,.775,-.732, -.140,.721,-.749, -.056,.722,-.718], .5, 1),
    ]
  }

  // With the mirror option off the left display remains a brake monitor.
  rearCamera(texture: THREE.Texture | null) {
    const screen = this.panels[1], mat = screen.material, map = texture ?? this.aux
    if (mat.map === map) return
    const uv = screen.geometry.getAttribute('uv')
    uv.setX(1, texture ? 1 : .5); uv.setX(3, texture ? 1 : .5)
    uv.needsUpdate = true
    mat.map = map
    mat.toneMapped = !!texture
    mat.needsUpdate = true
  }

  draw(game: Game, page: number, message: string, g: Canvas, aux: Canvas, dt: number) {
    const c = game.car, tm = game.session.timing
    const rpm = Math.round(c.rpmVis)
    const gear = c.gear < 0 ? 'R' : c.gear === 0 ? 'N' : String(c.gear)
    const speed = Math.round(Math.abs(c.forwardSpeed()) * 3.6)
    const shift = rpm >= W11.upshiftRpm && c.gear > 0 && c.gear < 6
    g.fillStyle = '#050a0f'; g.fillRect(0,0,512,320)
    const steps = Math.round(16 * (rpm - 4900) / (W11.upshiftRpm - 4900))
    for (let i=0; i<16; i++) {
      g.fillStyle = shift ? '#80ddff' : i >= steps ? '#233037' : i < 8 ? green : i < 12 ? amber : red
      g.fillRect(9 + i * 31, 8, 28, 27)
    }
    if (!page) {
      g.fillStyle = shift ? '#7a100d' : '#101c26'; g.fillRect(164,45,184,204)
      text(g, gear, 256, 158, 211, 176, shift ? white : amber)
      text(g, String(speed), 82, 102, 79, 156)
      text(g, 'KM/H', 82, 157, 30, 144, dim)
      text(g, String(rpm), 430, 98, 64, 154)
      text(g, 'RPM', 430, 157, 30, 150, dim)
      text(g, c.fuel.toFixed(1), 82, 219, 47, 150)
      text(g, Math.round(c.waterT)+'°', 430, 219, 47, 150, c.waterT>110 ? red : white)
      text(g, 'FUEL KG', 82, 272, 25, 144, dim)
      text(g, 'WATER', 430, 272, 25, 144, dim)
      text(g, 'BOOST '+Math.round(c.mechanics.boost*100)+'%', 256, 275, 26, 192, green)
      g.fillStyle = green; g.fillRect(10,300,492*c.mechanics.boost,11)
    } else {
      for (let i=0; i<4; i++) {
        const w=c.wheels[i], x=128+(i%2)*256, y=57+Math.floor(i/2)*126
        const temp = Math.round(effTemp(w.tyre))
        text(g, ['AVG','AVD','ARG','ARD'][i]+'   '+Math.round(w.tyre.wear*100)+'%',x,y,29,220,dim)
        text(g, temp+'°',x,y+62,78,214,temp>110?red:temp<70?'#76caff':green)
      }
    }
    const alert = c.pitLim ? 'PIT LIMITER' : c.limiter ? 'LIMIT' : message
    if (alert) {
      g.fillStyle = c.pitLim ? '#184fcc' : '#a51f19'; g.fillRect(0,250,512,70)
      text(g, alert, 256, 285, 47, 488)
    }
    this.panels[0].visible = true
    this.panels[0].material.map!.needsUpdate = true
    this.elapsed += dt
    if (this.elapsed < .1) return
    this.elapsed = 0
    aux.fillStyle = '#070c13'; aux.fillRect(0,0,512,144)
    text(aux,'BRAKE  °C',128,23,29,234,amber)
    for (let i=0; i<4; i++) {
      const t = Math.round(c.wheels[i].brakeT)
      text(aux,String(t),64+(i%2)*128,67+Math.floor(i/2)*51,48,115,t>W11.brakeFadeT?red:white)
    }
    text(aux,'LAP '+(tm.laps.length+1),384,21,31,236,amber)
    text(aux,tm.lapStart>=0 ? fmt(tm.current).slice(0,-1) : '–:––.––',384,70,53,246)
    const delta = Number.isFinite(tm.delta)
    text(aux, delta ? (tm.delta>0?'+':'')+tm.delta.toFixed(2) : '–.––',384,120,42,234,delta ? tm.delta<=0?green:red : dim)
    this.aux.needsUpdate = true
    this.panels[1].visible = this.panels[2].visible = true
  }
}
