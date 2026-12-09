import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
await MeshoptDecoder.ready; await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
for (const n of process.argv.slice(2)) { const doc = await io.read('/workspace/w11-site/assets/monza/' + n + '.gltf')
  for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose()
  doc.getRoot().listBuffers().forEach((b, i) => b.setURI(n + '_occ' + (i || '') + '.bin')); await io.write('out/' + n + '_occ.gltf', doc) }
