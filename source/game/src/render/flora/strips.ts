import {BufferGeometry,Float32BufferAttribute} from 'three'

// Spielberg uses the SAME atlas material for individual cards and the
// continuous forest strips. The latter occupy the first and last UV bands.
// Classify a triangle, not a vertex. Adjacent bands share atlas boundaries.
export function selectAlpineFaces(g:BufferGeometry,keepForest:boolean){
  const uv=g.getAttribute('uv'),ix=g.index
  if(!uv||!ix)throw Error('Missing Alpine atlas coordinates')
  const indices:number[]=[]
  for(let i=0;i<ix.count;i+=3){
    const a=ix.getX(i),b=ix.getX(i+1),c=ix.getX(i+2)
    const v=(uv.getY(a)+uv.getY(b)+uv.getY(c))/3
    const strip=v>-.124||(v>=-1.001&&v<-.863)
    if(strip===keepForest)indices.push(a,b,c)
  }
  g.setIndex(indices)
  return indices.length
}

// Positions are in track space, packed with the same precision as roots.
// The canopy has upwards-facing diffuse normals on either side of the strip.
export function alpineGeometry(bytes:ArrayBuffer){
  const view=new DataView(bytes)
  const count=bytes.byteLength>=8?view.getUint32(4,true):0
  if(!count||count%3||count>24000||8+10*count!==bytes.byteLength||view.getUint32(0)!==0x52363631)
    throw Error('Invalid alpine geometry')
  const points=new Float32Array(count*3),normals=new Float32Array(count*3),uv=new Float32Array(count*2)
  for(let i=0;i<count;i++){
    const b=8+10*i,x=view.getInt16(b,true)/10,z=view.getInt16(b+4,true)/10
    points[3*i]=x;points[3*i+1]=view.getInt16(b+2,true)/40;points[3*i+2]=z
    uv[2*i]=view.getInt16(b+6,true)/1024;uv[2*i+1]=view.getUint16(b+8,true)/65535
    normals[3*i]=.26*Math.sin(x*.022+z*.016)
    normals[3*i+1]=.9
    normals[3*i+2]=.34*Math.cos(z*.035-x*.012)
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(points,3))
  geometry.setAttribute('normal',new Float32BufferAttribute(normals,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.normalizeNormals()
  return geometry
}
