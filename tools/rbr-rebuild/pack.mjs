// RBR : tuile dépliée (work/lm/tNN_lm.gltf, flottants) → tuile du jeu : normales int8 normalisées (sans filtre),
// UV2 conservée, EXT_meshopt_compression (QUANTIZE, sans filtre) ; puis expfilter_pack_v3 (EXPONENTIAL sur POSITION/UV flottants).
// usage : node pack.mjs <in.gltf> <out.gltf>
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { quantize, dedup, prune } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
await MeshoptDecoder.ready; await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const [inp, out] = process.argv.slice(2)
const doc = await io.read(inp)
await doc.transform(dedup({ textures: false, materials: false }), quantize({ pattern: /^NORMAL$/, quantizeNormal: 8 }), prune({ keepAttributes: true, keepLeaves: true }))
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(out, doc)
