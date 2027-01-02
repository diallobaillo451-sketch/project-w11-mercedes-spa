import * as T from 'three'

// helmets82/*.ktx2: original W11 and drivers2020 liveries, names and
// numbers from the roster, and the six team marks from ui/marks.ts.
// Additional team marks used for the side decals (Williams wordmark only):
// https://upload.wikimedia.org/wikipedia/commons/5/54/Haas_F1_Team_Logo.svg
// https://upload.wikimedia.org/wikipedia/en/0/09/Scuderia_Alpha-Tauri.svg
// https://upload.wikimedia.org/wikipedia/commons/4/48/BWT_Racing_Point_Logo.svg
// https://upload.wikimedia.org/wikipedia/commons/1/12/Atlassian_Williams_F1_Team_logo.svg
// Team marks remain the property of their respective owners.

// Blender decimation of the same three helmet surfaces as the detailed
// cockpit. One draw including the visor. Positions in 10 µm units. Keep
// the second UV repeat (the shell and visor strip were unwrapped there).
export function gridHelmet(buffer:ArrayBuffer){
  if(!buffer.byteLength || buffer.byteLength%42)throw Error('Invalid helmet triangle buffer')
  const n=buffer.byteLength/14,data=new DataView(buffer)
  const position=new Float32Array(3*n),uv=new Float32Array(2*n),normal=new Int8Array(3*n)
  for(let i=0;i<n;i++){
    const p=i*14
    for(let k=0;k<3;k++){
      position[3*i+k]=data.getInt16(p+k*2,true)*.00001
      normal[3*i+k]=data.getInt8(p+6+k)
    }
    uv[2*i]=data.getInt16(p+10,true)*.0001
    uv[2*i+1]=data.getInt16(p+12,true)*.0001
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(position,3))
  g.setAttribute('normal',new T.BufferAttribute(normal,3,true))
  g.setAttribute('uv',new T.BufferAttribute(uv,2))
  g.computeBoundingSphere()
  return g
}
