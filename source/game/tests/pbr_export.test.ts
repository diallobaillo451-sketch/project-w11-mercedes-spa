// Inspect the exported transfer function, not just the material assigned
// by Three. Relabelling an sRGB compressed image at runtime is too late.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { read, KHR_DF_TRANSFER_LINEAR, KHR_DF_TRANSFER_SRGB } from 'ktx-parse'

const root=resolve(process.env.W11_ASSETS ?? 'public')
const roles=new Map([
  ['baseColorTexture',KHR_DF_TRANSFER_SRGB], ['emissiveTexture',KHR_DF_TRANSFER_SRGB],
  ['normalTexture',KHR_DF_TRANSFER_LINEAR], ['occlusionTexture',KHR_DF_TRANSFER_LINEAR],
  ['metallicRoughnessTexture',KHR_DF_TRANSFER_LINEAR], ['clearcoatTexture',KHR_DF_TRANSFER_LINEAR],
  ['clearcoatNormalTexture',KHR_DF_TRANSFER_LINEAR], ['clearcoatRoughnessTexture',KHR_DF_TRANSFER_LINEAR],
])
let models=0,colour=0,data=0
for(const path of readdirSync(root,{recursive:true,encoding:'utf8'})){
  if(!path.endsWith('.glb'))continue
  const file=readFileSync(resolve(root,path))
  const bytes=file.toString('ascii',0,4)==='glTF' ? file : Buffer.from(file.toString('ascii'),'base64')
  assert.equal(bytes.toString('ascii',0,4),'glTF',path)
  const end=20+bytes.readUInt32LE(12)
  const doc=JSON.parse(bytes.toString('utf8',20,end))
  models++
  for(const material of doc.materials ?? []){
    const slots={...material,...material.pbrMetallicRoughness,...material.extensions?.KHR_materials_clearcoat}
    for(const [role,expected] of roles){
      if(!slots[role])continue
      const sampler=doc.textures[slots[role].index]
      const img=doc.images[sampler.extensions?.KHR_texture_basisu?.source ?? sampler.source ?? sampler.extensions?.EXT_texture_webp?.source]
      if(img?.mimeType!=='image/ktx2' || img.bufferView==null)continue
      const view=doc.bufferViews[img.bufferView]
      const offset=end+8+(view.byteOffset ?? 0)
      const ktx=read(bytes.subarray(offset,offset+view.byteLength))
      assert.equal(ktx.dataFormatDescriptor[0].transferFunction,expected,path+' '+material.name+' '+role)
      if(expected===KHR_DF_TRANSFER_SRGB)colour++
      else data++
    }
  }
}
assert.ok(colour>0 && data>0,'Missing packed PBR materials')
console.log({models,colour,data})
