import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const game = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(game, 'src/audio/radio-scripts.json'), 'utf8'))
const index = JSON.parse(fs.readFileSync(path.join(game, 'public/radio/scriptbank.json'), 'utf8'))
const audio = fs.readFileSync(path.join(game, 'public/radio/scriptbank.bin'))
const authored = manifest.categories.flatMap(c => c.lines)
const lines = authored.map(entry => typeof entry === 'string' ? entry : entry.text)
const generated = authored.filter(entry => typeof entry !== 'string')
assert.equal(manifest.categories.length, 94, '94 radio situations expected')
assert.equal(lines.length, 720, '350 original, 20 published, and 350 new radio lines expected')
assert.equal(authored.filter(entry => typeof entry === 'string').length, 350, 'the 350 original lines remain legacy entries')
assert.equal(generated.length, 370, '20 published plus 350 new generated clips expected')
assert.equal(new Set(lines).size, lines.length, 'every radio line should be unique')
for (const entry of generated) {
  assert.ok(entry.clip, `generated clip path missing for ${entry.text}`)
  assert.ok(fs.existsSync(path.resolve(game, entry.clip)), `missing generated source clip ${entry.clip}`)
}
assert.equal(Object.keys(index.messages).length, manifest.categories.length, 'all categories need a packed message')
for (let points = 0; points <= 26; points++) assert.ok(index.messages[`script_career_points_${points}`], `missing exact career-points clip for ${points}`)
for (const id of ['aut','hun','gbr','esp','bel','ita','eif','emi','bhr','mel','chn','bra','sgp','mys']) assert.ok(index.messages[`script_next_round_${id}`], `missing next-round clip for ${id}`)
let nextOffset = 0, count = 0
for (const category of manifest.categories) {
  const id = `script_${category.id}`, msg = index.messages[id]
  assert.ok(msg, `missing message ${id}`)
  assert.equal(msg.cat, category.id)
  assert.equal(msg.role, category.role)
  assert.equal(msg.p, category.priority)
  assert.equal(msg.v.length, category.lines.length)
  msg.v.forEach((v, i) => {
    const entry = category.lines[i], text = typeof entry === 'string' ? entry : entry.text
    assert.equal(v.t, text, `${id} variant ${i} text mismatch`)
    assert.equal(v.r[0], nextOffset, `${id} variant ${i} offset mismatch`)
    assert.ok(v.r[1] > 1024, `${id} variant ${i} audio is unexpectedly small`)
    assert.ok(v.r[0] + v.r[1] <= audio.length, `${id} variant ${i} audio range out of bounds`)
    assert.equal(audio.toString('ascii', v.r[0] + 4, v.r[0] + 8), 'ftyp', `${id} variant ${i} is not a self-contained M4A clip`)
    nextOffset += v.r[1]
    count++
  })
}
assert.equal(count, 720)
assert.equal(nextOffset, audio.length, 'all bytes in the script bank must be referenced')
console.log(`radio scripts OK: ${manifest.categories.length} situations, ${count} voice clips, ${audio.length} bytes`)
