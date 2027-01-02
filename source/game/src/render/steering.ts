import type {Mesh, MeshStandardMaterial, Object3D} from 'three'

// Millimetres in the original GLB's column frame. Window centre x/y, face z,
// width, height and shift-light height measured on the exported subassemblies.
// Williams FW42 has an open top and no display on the rotating wheel.
type Layout={half:number; depth:number; x?:number; lcd?:[number,number,number,number,number,number]}
export const layouts:Record<string,Layout>={
  ferrari:     {half:109,depth:11,lcd:[0,34,30,74,41,59]},
  redbull:     {half:112,depth:10,x:-4,lcd:[-4,39,28,76,45,69]},
  mclaren:     {half:113,depth:9,x:1,lcd:[0,27,31,81,48,57]},
  haas:        {half:118,depth:12,lcd:[0,37,36,77,46,67]},
  renault:     {half:141,depth:15,lcd:[0,53,41,95,54,86]},
  racingpoint: {half:109,depth:12,lcd:[0,35,34,72,41,62]},
  alfaromeo:   {half:109,depth:8,lcd:[0,33,26,75,44,61]},
  alphatauri:  {half:134,depth:44,lcd:[0,45,74,92,53,78]},
  williams:    {half:111,depth:5,x:-3}
}

// Never transplant steering from another team. Earlier car exports omitted
// this subtree. Load only the matching original assembly for those cars.
export function attachSteering(root:Object3D,id:string,part:Object3D,seat:number[]){
  const pivot=part.getObjectByName('STEERING_WHEEL')
  if(!pivot || pivot.userData.team!==id || !Object.hasOwn(layouts,id))
    throw new Error('Invalid steering assembly for '+id)
  const p=pivot.position
  if(Math.hypot(p.x-seat[0],p.y-.6468-seat[1],p.z+.7269-seat[2])>.004)
    throw new Error('Steering column not aligned with '+id)
  pivot.traverse(o=>{
    if(!(o as Mesh).isMesh)return
    const m=(o as Mesh).material as MeshStandardMaterial
    if(!m.isMeshStandardMaterial)return
    // The AT01's source has untextured, almost white placeholders and
    // duplicated decal shells. Keep the textured LCD and buttons intact.
    if(id==='alphatauri' && !m.map){
      if(/_DECAL$/i.test(m.name)){o.visible=false;return}
      if(/STEERINGWHEEL|CARBON/i.test(m.name))m.color.setHex(0x282b30)
    }
    m.metalness=.045
    m.roughness=/CARBON/i.test(m.name)?.44:.61
  })
  root.add(pivot)
}
