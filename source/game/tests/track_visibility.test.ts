import {readFileSync as read,existsSync} from 'node:fs'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import {CIRCUITS} from '../src/core/circuit.ts'
import {TrackSurface} from '../src/track/surface.ts'
globalThis.ProgressEvent ??= class {}
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{parser.assignTexture=async()=>null;return {name:'geometry-only'}})
const json=p=>JSON.parse(read(p,'utf8'))
for(const c of Object.values(CIRCUITS).sort((a,b)=>+['sepang','nurburgring'].includes(b.id)-+['sepang','nurburgring'].includes(a.id))){
  const dir=(process.env.W11_ASSETS??'public')+"/"+c.sceneDir,tr=(process.env.W11_ASSETS??'public')+"/"+c.trackDir
 const surf=new TrackSurface(json(tr+'surface.json'),new Uint16Array(Uint8Array.from(read(tr+'surface.bin')).buffer))
 const track = new T.Group(), visibility = new TrackVisibility()
 const tiles=json(dir+'tiles.json').tiles
 const cam = new T.PerspectiveCamera(64,2.1,.12,1300)
 const frustum = new T.Frustum(), clip = new T.Matrix4()
 const manifest=existsSync(dir+'tex/ktx2.json')?json(dir+'tex/ktx2.json'):{}
 let calls=0,tris=0,saved=0,rejected=0
 for(const tile of tiles) {
  const file=existsSync(dir+tile.file)?tile.file:tile.file.replace('.gltf','_lm.gltf')
  const j=json(dir+file)
  for(const b of j.buffers)if(b.uri)b.uri='data:application/octet-stream;base64,'+read(dir+b.uri).toString('base64')
  const {scene}=await loader.parseAsync(JSON.stringify(j),'')
  scene.traverse(m=>{if(m.isMesh){m.updateMatrix();m.matrixAutoUpdate=false}})
  track.add(scene)
  visibility.register(scene)
  visibility.prepare(track, Infinity) // steady-state geometry counters
  for(let i=0;i<32;i++){
   const s=i*surf.length/32,p=surf.centre(s),end=surf.centre(s+18)
   if(tile.id!=='base'&&Math.hypot(tile.cx-p.x,tile.cz-p.z)>tile.r+600)continue
   cam.position.set(p.x,p.y+1.15,p.z)
   cam.lookAt(end.x,end.y+.45,end.z)
   cam.updateMatrixWorld()
   frustum.setFromProjectionMatrix(clip.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
   scene.traverseVisible(m=>{if(m.isMesh&&frustum.intersectsObject(m)){calls++;tris+=(m.geometry.index?.count??m.geometry.attributes.position.count)/3}})
   visibility.begin(track,cam)
   saved+=visibility.triangles
   rejected+=visibility.skipped
   visibility.end()
   scene.traverse(m=>{if(!m.visible)throw Error('visibility leaked')})
  }
  track.remove(scene)
 }
 if(!(tris>0&&saved>=0&&saved<=tris&&rejected<=calls))throw Error(c.id)
 console.log(c.id,tiles.length,Object.keys(manifest).length,calls,rejected,tris,saved)
}
import * as T from 'three'
import {TrackVisibility} from '../src/render/trackVisibility.ts'
