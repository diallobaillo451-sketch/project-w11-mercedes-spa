import { releaseMipData } from '../src/render/texCap.ts'
import assert from 'node:assert/strict'
import { CompressedTexture } from 'three'
import { dropTopMip } from '../src/render/texCap.ts'

for (const [width, height] of [[256, 4096], [4096, 256], [2048, 2048], [512, 512]]) {
  const t = new CompressedTexture([0, 1, 2].map(n => ({
    data: new Uint8Array(4), width: width >> n, height: height >> n
  })), width, height)
  dropTopMip(t, 1024, false)
  const reduced = Math.max(width, height) > 1024
  assert.equal(t.mipmaps.length, reduced ? 2 : 3)
  assert.equal(t.image.width, reduced ? width / 2 : width)
  assert.equal(t.image.height, reduced ? height / 2 : height)
  t.dispose()
}

const atlas = new CompressedTexture([{data:new Uint8Array(16).fill(91),width:4,height:4}],4,4)
const view = atlas.clone()
assert.equal(releaseMipData(view),16)
assert.equal(view.mipmaps[0].data.byteLength,0)
assert.equal(atlas.mipmaps[0].data.byteLength,16)
assert.equal(releaseMipData(view),0)
atlas.dispose()
view.dispose()
