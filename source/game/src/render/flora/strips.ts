import type {BufferGeometry} from 'three'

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
