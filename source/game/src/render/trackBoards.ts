import * as T from 'three'
import survey from './boards.json' with {type:'json'}
import type { CircuitId } from '../core/circuit.ts'

// Typographic boards drawn locally. The source of each surveyed wall is
// documented with the original track assets. See tools/board_survey.py.
type Run = [tile:string, station:number, side:number, points:number[]]
const runs = survey as Partial<Record<CircuitId,Run[]>>
const MSC=0, LENOVO=1, QATAR=2, DHL=3
function sector(id:CircuitId,s:number) {
  switch(id) {
    case 'interlagos':return s<340 || s>=3900 ? MSC : s<1800 ? LENOVO : s<2900 ? DHL : QATAR
    case 'marina':return s<1000 ? DHL : s<2000 ? LENOVO : s<3300 ? MSC : QATAR
    case 'barcelona':return s<1000 ? MSC : LENOVO
    case 'monza':return s<360 || s>5300 ? MSC : s<1900 ? DHL : s<3200 ? LENOVO : QATAR
    case 'yas':return s<1000 || s>5000 ? MSC : DHL
    default:return QATAR
  }
}

// Four wide rows. UV gutters keep adjacent rows out of anisotropic samples.
// Horizontal repeats are continuous over bends and end on whole adverts.
function printAtlas(anisotropy:number) {
  const page=document.createElement('canvas')
  page.width=page.height=512
  const c=page.getContext('2d')!
  const label=(word:string,font:string,x:number,y:number,width:number)=>{
    c.save()
    c.font=font
    c.translate(x,y)
    c.scale(width/c.measureText(word).width,1)
    c.fillText(word,0,0)
    c.restore()
  }
  for(const [i,colour] of ['#121d39','#ca1b21','#661633','#ffd121'].entries()) {
    c.save()
    c.translate(0,i*128)
    c.fillStyle=colour
    c.fillRect(0,0,512,128)
    c.fillStyle='#fffcf4'
    if(i===MSC){
      c.save()
      c.translate(112,64)
      c.strokeStyle=c.fillStyle
      c.lineWidth=2.2
      c.beginPath();c.arc(0,0,25,0,Math.PI*2);c.stroke()
      for(let j=0;j<16;j++){
        c.rotate(Math.PI/8)
        c.beginPath();c.moveTo(-2.6,-21);c.lineTo(0,j%2?-40:-31);c.lineTo(2.6,-21);c.fill()
      }
      c.restore()
      label('MSC','59px Georgia,serif',174,73,239)
      label('C R U I S E S','bold 15px Arial,sans-serif',185,96,214)
    }else if(i===LENOVO){
      label('Lenovo','bold 76px Arial,sans-serif',65,90,382)
    }else if(i===QATAR){
      label('QATAR AIRWAYS','bold 54px Georgia,serif',34,81,444)
    }else{
      c.fillStyle='#bb1828'
      label('DHL','italic 1000 82px Arial,sans-serif',116,91,280)
      for(const x of [0,404])for(const y of [59,69,79])c.fillRect(x,y,108,5)
    }
    const edge=c.createLinearGradient(0,16,0,112)
    edge.addColorStop(0,'rgba(255,255,255,.09)')
    edge.addColorStop(.14,'rgba(255,255,255,0)')
    edge.addColorStop(.72,'rgba(0,0,0,0)')
    edge.addColorStop(1,'rgba(10,9,6,.34)')
    c.fillStyle=edge;c.fillRect(0,0,512,128)
    c.fillStyle='rgba(0,0,0,.26)';c.fillRect(0,0,2,128)
    for(const x of [6,506])for(const y of [21,106])c.fillRect(x,y,3,3)
    c.restore()
  }
  const map=new T.CanvasTexture(page)
  map.colorSpace=T.SRGBColorSpace
  map.wrapS=T.RepeatWrapping
  map.anisotropy=Math.min(8,anisotropy)
  return map
}

export function boardGeometry(id:CircuitId,tile:string){
  const pos:number[]=[],uv:number[]=[],idx:number[]=[]
  for(const [owner,s,side,points] of runs[id]??[]){
    if(owner!==tile)continue
    const row=sector(id,s)
    const length=[0]
    for(let i=3;i<points.length;i+=3){
      length.push(length[length.length-1]+Math.hypot(points[i]-points[i-3],points[i+2]-points[i-1]))
    }
    const total=length[length.length-1]
    if(total<8)continue
    const repeat=Math.max(Math.ceil(total/5.35),Math.round(total/4.45))
    for(let j=0;j<length.length;j++){
      // Viewer looks down the increasing station axis. Reverse right walls,
      // including winding, so that lettering always reads left to right.
      const k=side===1 ? length.length-1-j : j
      const x=points[k*3],y=points[k*3+1],z=points[k*3+2],a=pos.length/3
      const u=(side===1 ? 1-length[k]/total : length[k]/total)*repeat
      pos.push(x,y-.397,z,x,y+.397,z)
      uv.push(u,1-(row+.875)/4,u,1-(row+.125)/4)
      if(j)idx.push(a-2,a,a-1,a-1,a,a+1)
    }
  }
  if(!pos.length)return null
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(idx);g.computeVertexNormals()
  return g
}

export class TrackBoards {
  private material?:T.MeshStandardMaterial
  attach(root:T.Object3D,id:CircuitId,tile:string,an:number,night:boolean){
    const geometry=boardGeometry(id,tile)
    if(!geometry)return
    if(!this.material){
      const map=printAtlas(an)
      this.material=new T.MeshStandardMaterial({
        name:'printed_vinyl',map,roughness:.58,metalness:0,
        emissive:night?0xffffff:0,emissiveMap:night?map:null,emissiveIntensity:.29,
        polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
      })
    }
    const strip=new T.Mesh(geometry,this.material)
    strip.name='circuit_boards'
    strip.receiveShadow=true
    root.add(strip)
  }
  dispose(){
    this.material?.map?.dispose();this.material?.dispose()
    this.material=undefined
  }
}
