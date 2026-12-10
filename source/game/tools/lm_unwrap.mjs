import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { unwrap } from '@gltf-transform/functions'
import * as watlas from 'watlas'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
await MeshoptDecoder.ready; await MeshoptEncoder.ready
const [src, out] = process.argv.slice(2)
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(src)
await watlas.Initialize(); const xatlas = watlas
let v0 = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) v0 += p.getAttribute('POSITION').getCount()
console.time('unwrap')
await doc.transform(unwrap({ watlas, texcoord: 1, overwrite: true, groupBy: 'scene' }))
console.timeEnd('unwrap')
let v1 = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) v1 += p.getAttribute('POSITION').getCount()
console.log('verts', v0, '→', v1)
{ const bs = doc.getRoot().listBuffers(); bs.forEach((b, i) => b.setURI(out.split('/').pop().replace('.gltf', i ? '_' + i + '.bin' : '.bin'))) }
await io.write(out, doc)
// copie non compressée pour Blender (pas de EXT_meshopt_compression)
for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose()
doc.getRoot().listBuffers().forEach((b, i) => b.setURI(out.split('/').pop().replace('.gltf', '_blend' + (i ? i : '') + '.bin')))
await io.write(out.replace('.gltf', '_blend.gltf'), doc)
