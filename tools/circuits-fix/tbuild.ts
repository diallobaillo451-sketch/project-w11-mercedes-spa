import { readFileSync } from 'node:fs'
import { Barriers } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/barriers.ts'
const src = readFileSync('/workspace/f1-game/cf/audit/visbar.ts', 'utf8'); const fn = src.slice(src.indexOf('function build('))
const build = new Function('return ' + fn.replace(/: number\[\]/g, '').replace(/: ArrayBuffer/g, '').replace(/new Map<number, number\[\]>\(\)/, 'new Map()').replace(/!\./g, '.').replace(/!\)/g, ')').replace(/\(a, b\) => a - b/, '(a,b)=>a-b'))()
const bb = readFileSync('/workspace/f1-game/ghp/track_monza/barriers.bin'), B = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
console.log('orig C', B.C, 'gw', B.gw, 'x0', B.x0, 'n', B.n)
const B2 = new Barriers(build(Array.from(B.S), Array.from(B.K)))
let miss = 0, tot = 0
for (let k = 0; k < 3000; k++) { const s = Math.floor(Math.random() * B.n), x = B.S[s * 4] + (Math.random() - .5) * 2.6, z = B.S[s * 4 + 1] + (Math.random() - .5) * 2.6
  const [a, b] = B2.cell(x, z); const set = new Set(Array.from(B2.idx.slice(a, b))); tot++; if (!set.has(s) && Math.hypot(x - B.S[s * 4], z - B.S[s * 4 + 1]) < 1.5) miss++ }
console.log('miss', miss, '/', tot)
