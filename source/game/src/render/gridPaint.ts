import * as T from 'three'
import { gridSlot,noseOffset } from '../race/grid.ts'
import { newSample, type TrackSurface } from '../track/surface.ts'

// These layouts have no separately identifiable row of 20 box fronts.
// Project one paint batch onto the actual crossfall, including on the bends.
export function gridPaint(track:TrackSurface,gp:'emi'|'bra') {
  const pos:number[]=[], indices:number[]=[], sample=newSample()
  function vertex(s:number,d:number) {
    const p=track.centre(s), x=p.x-p.tz*d, z=p.z+p.tx*d
    track.sample(x,z,p.i,sample)
    pos.push(x,sample.h+.012,z)
  }
  function stripe(s:number,d:number,length:number,width:number) {
    const i=pos.length/3
    vertex(s,d);vertex(s,d+width);vertex(s-length,d+width);vertex(s-length,d)
    indices.push(i,i+1,i+2,i,i+2,i+3)
  }
  for(let k=0;k<20;k++){
    const slot=gridSlot(gp,k),s=slot.s+noseOffset,d=slot.d
    stripe(s,d-1.09,.12,2.18)
    for (const edge of [d-1.09,d+.99]) {
      stripe(s-.12,edge,1.3,.1)
      stripe(s-1.42,edge,1.3,.1)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const mat=new T.MeshStandardMaterial({color:0xcac9be,roughness:.79,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})
  const paint=new T.Mesh(geo,mat)
  paint.name='grid_paint'
  paint.receiveShadow=true
  return paint
}
