// copies non compressées (occulteurs pour Blender) : node decomp2.mjs <dossier assets du circuit> <sortie> <tuiles…>
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
await MeshoptDecoder.ready; await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const [src, out, ...tiles] = process.argv.slice(2)
for (const n of tiles) { const doc = await io.read(src + '/' + n + '.gltf')
  for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose()
  doc.getRoot().listBuffers().forEach((b, i) => b.setURI(n + '_occ' + (i || '') + '.bin')); await io.write(out + '/' + n + '_occ.gltf', doc) }
