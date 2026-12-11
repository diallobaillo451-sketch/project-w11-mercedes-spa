// circuits-fix : collisions = murs VISIBLES. Raster 0,5 m des faces verticales de la géométrie rendue (tuiles du circuit) ;
// un segment de barrière sans face verticale visible (hauteur ≥ 0,25 m, pied à moins de 1,5 m du sol) à ≤ 0,75 m de ses
// points (extrémités + milieu) est un MUR INVISIBLE → neutralisé (WRITE=1 : barriers.bin dans l'overlay).
// À l'inverse : faces visibles de mur sans barrière à ≤ 1,2 m, dans la bande atteignable → rapportées (et ajoutées, ADD=1).
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/surface.ts'
import { Barriers } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/barriers.ts'
import { DIRS } from './pitaudit_dirs.ts'
const G = '/workspace/f1-game/ghp/', O = '/workspace/f1-game/cf/overlay/', GEO = '/workspace/f1-game/cf/geo/'
const f = (d: string, n: string) => existsSync(O + d + '/' + n) ? O + d + '/' + n : G + d + '/' + n
const only = process.argv[2]?.split(',')
const CELL = 0.5
for (const [c, d] of Object.entries(DIRS)) {
  if (only && !only.includes(c)) continue
  if (!existsSync(GEO + c + '.json')) { console.log(c, 'géométrie non exportée'); continue }
  const meta = JSON.parse(readFileSync(f(d, 'surface.json'), 'utf8')), buf = readFileSync(f(d, 'surface.bin'))
  const t = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9
  for (let i = 0; i < t.N; i++) { x0 = Math.min(x0, t.cx[i]); x1 = Math.max(x1, t.cx[i]); z0 = Math.min(z0, t.cz[i]); z1 = Math.max(z1, t.cz[i]) }
  x0 -= 80; z0 -= 80; x1 += 80; z1 += 80
  const W = Math.ceil((x1 - x0) / CELL), H = Math.ceil((z1 - z0) / CELL)
  const top = new Float32Array(W * H).fill(-1e9), bot = new Float32Array(W * H).fill(1e9), dirx = new Float32Array(W * H), dirz = new Float32Array(W * H), fpx = new Float32Array(W * H), fpz = new Float32Array(W * H)
  const parts = JSON.parse(readFileSync(GEO + c + '.json', 'utf8')), bin = readFileSync(GEO + c + '.bin')
  let ntri = 0
  for (const p of parts) {
    const pos = new Float32Array(bin.buffer, bin.byteOffset + p.off, p.nv * 3), idx = new Uint32Array(bin.buffer.slice(bin.byteOffset + p.off + p.nv * 12, bin.byteOffset + p.off + p.nv * 12 + p.ni * 4))
    for (let k = 0; k < p.ni; k += 3) {
      const a = idx[k] * 3, b = idx[k + 1] * 3, e = idx[k + 2] * 3
      const ax = pos[a], ay = pos[a + 1], az = pos[a + 2], bx = pos[b], by = pos[b + 1], bz = pos[b + 2], cx = pos[e], cy = pos[e + 1], cz = pos[e + 2]
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz)
      if (nl < 1e-9 || Math.abs(ny) / nl > 0.5) continue
      const ymin = Math.min(ay, by, cy), ymax = Math.max(ay, by, cy); if (ymax - ymin < 0.05) continue
      if (Math.min(ax, bx, cx) > x1 || Math.max(ax, bx, cx) < x0 || Math.min(az, bz, cz) > z1 || Math.max(az, bz, cz) < z0) continue
      ntri++
      const L = Math.max(Math.hypot(ux, uz), Math.hypot(vx, vz), Math.hypot(bx - cx, bz - cz)), m = Math.min(400, Math.ceil(L / 0.25) + 1)
      for (let i = 0; i <= m; i++) for (let j = 0; i + j <= m; j++) {
        const u = i / m, v = j / m, px = ax + ux * u + vx * v, pz = az + uz * u + vz * v
        const gx = Math.floor((px - x0) / CELL), gz = Math.floor((pz - z0) / CELL); if (gx < 0 || gz < 0 || gx >= W || gz >= H) continue
        const q = gz * W + gx; if (ymax > top[q]) top[q] = ymax; if (ymin < bot[q]) bot[q] = ymin; const hl = Math.hypot(nx, nz); if (hl > 1e-9) { dirx[q] = -nz / hl; dirz[q] = nx / hl; fpx[q] = px; fpz[q] = pz }
      }
    }
  }
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
  const ground = (x: number, z: number) => { t.sample(x, z, -1, smp); return smp.h }
  const vis = (x: number, z: number, gh: number) => {
    const gx = Math.floor((x - x0) / CELL), gz = Math.floor((z - z0) / CELL)
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dz * dz > 5) continue
      const X = gx + dx, Z = gz + dz; if (X < 0 || Z < 0 || X >= W || Z >= H) continue
      const q = Z * W + X; if (top[q] - bot[q] >= 0.25 && bot[q] < gh + 1.5) return true }
    return false }
  let ab: ArrayBuffer
  if (!existsSync(f(d, 'barriers.bin'))) { console.log(c.padEnd(12), 'pas de barriers.bin · faces verticales', ntri); if (!process.env.ADD) continue; ab = build([], []) }
  else { const bb = readFileSync(f(d, 'barriers.bin')); ab = bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength) }
  const B = new Barriers(ab), S = B.S
  let inv = 0, live = 0; const byK: Record<number, [number, number]> = {}; const zones = new Map<number, number>(); const kill: number[] = []
  let hint = -1
  for (let k = 0; k < B.n; k++) {
    const ax = S[k * 4], az = S[k * 4 + 1], bx = S[k * 4 + 2], bz = S[k * 4 + 3]; if (ax > 1e6) continue
    live++; const kk = B.K[k]; byK[kk] ??= [0, 0]; byK[kk][1]++
    const mx = (ax + bx) / 2, mz = (az + bz) / 2
    t.sample(mx, mz, hint, smp); hint = smp.i; const gh = smp.h, ss = smp.s, sd = smp.d
    if (vis(ax, az, gh) || vis(bx, bz, gh) || vis(mx, mz, gh)) continue
    inv++; byK[kk][0]++; kill.push(k)
    const z = Math.round(ss / 100) * 100; zones.set(z, (zones.get(z) ?? 0) + 1)
  }
  const top8 = [...zones.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}:${v}`).join(' ')
  console.log(c.padEnd(12), `faces ${ntri} · barrières ${live} · INVISIBLES ${inv} (${(inv / live * 100).toFixed(1)} %) · par type ${Object.entries(byK).map(([k, v]) => `k${k} ${v[0]}/${v[1]}`).join(' ')} · zones ${top8}`)
  if (process.env.ADD) {
    // murs visibles sans collision : faces de ≥ 0,4 m, pied au sol, dans la bande atteignable (jusqu'au premier mur + 1 m,
    // ou à moins de 8 m de la voie des stands), hors piste roulable et hors couloir des stands → segments béton de 0,6 m
    const segd = (x: number, z: number) => { const [a, b] = B.cell(x, z); let m = 1e9
      for (let q = a; q < b; q++) { const k = B.idx[q], ax = S[k * 4], az = S[k * 4 + 1], bx = S[k * 4 + 2], bz = S[k * 4 + 3]; if (ax > 1e6) continue
        const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1e-9, u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)); m = Math.min(m, Math.hypot(ax + vx * u - x, az + vz * u - z)) }
      return m }
    const pitP = existsSync(f(d, 'pitlane.json')) ? JSON.parse(readFileSync(f(d, 'pitlane.json'), 'utf8')) as { x: number[]; z: number[]; d: number[] } : null
    const pitInfo = (x: number, z: number) => { if (!pitP) return { dist: 1e9, lat: 0 }; let best = 1e18, bi = 0
      for (let i = 0; i < pitP.x.length; i++) { const dx = x - pitP.x[i], dz = z - pitP.z[i], e = dx * dx + dz * dz; if (e < best) { best = e; bi = i } }
      const i1 = Math.min(pitP.x.length - 1, bi + 1), i0 = i1 - 1, tx = pitP.x[i1] - pitP.x[i0], tz = pitP.z[i1] - pitP.z[i0], tl = Math.hypot(tx, tz) || 1
      const ws = Math.sign(pitP.d[pitP.d.length >> 1] || 1), lat = ((x - pitP.x[bi]) * -tz / tl + (z - pitP.z[bi]) * tx / tl) * ws
      return { dist: Math.sqrt(best), lat } }
    const add: number[] = []; let hint2 = -1
    for (let Z = 0; Z < H; Z++) for (let X = 0; X < W; X++) { const q = Z * W + X; if (top[q] - bot[q] < 0.4) continue
      const x = fpx[q] || x0 + (X + .5) * CELL, z = fpz[q] || z0 + (Z + .5) * CELL   // point réel de la face (pas le centre de cellule)
      t.sample(x, z, hint2, smp); if (Math.abs(smp.d) > 44) continue; hint2 = smp.i
      if (bot[q] > smp.h + 0.6) continue
      const i = smp.i, edge = smp.d < 0 ? t.wl[i] : t.wr[i], wall = smp.d < 0 ? t.WL[i] : t.WR[i]
      if (smp.type === 1 || smp.type === 2 || smp.type === 3) continue   // jamais sur la surface roulable (piste, vibreurs, peinture)
      const P = pitInfo(x, z), nearPit = P.dist < 8
      if (nearPit && P.lat > -2.4 && P.lat < 4.6) continue
      if (!nearPit && (Math.abs(smp.d) > wall + 1.0 || Math.abs(smp.d) < wall - 0.3)) continue   // autour du premier mur de la grille (pas plus près de la piste)
      if (segd(x, z) < 1.0) continue
      add.push(x - dirx[q] * 0.3, z - dirz[q] * 0.3, x + dirx[q] * 0.3, z + dirz[q] * 0.3) }
    const old: number[] = [], oldK: number[] = []
    for (let k = 0; k < B.n; k++) { if (S[k * 4] > 1e6) continue; for (let j = 0; j < 4; j++) old.push(S[k * 4 + j]); oldK.push(B.K[k]) }
    for (let k = 0; k < add.length / 4; k++) oldK.push(3)
    ab = build(old.concat(add), oldK); console.log('  murs visibles ajoutés', add.length / 4, '· total', oldK.length)
    mkdirSync(O + d, { recursive: true }); writeFileSync(O + d + '/barriers.bin', Buffer.from(ab))
    continue
  }
  if (process.env.PLOT) { // PLOT=s1,s2,... : vue de dessus 160 m autour de chaque abscisse → /workspace/f1-game-shots/cf/visbar/<c>_<s>.ppm
    mkdirSync('/workspace/f1-game-shots/cf/visbar', { recursive: true }); const ks = new Set(kill)
    for (const s0 of process.env.PLOT.split(',').map(Number)) { const cc = t.centre(s0), R0 = 80, P = 0.25, n = Math.round(2 * R0 / P), img = Buffer.alloc(n * n * 3, 25)
      const px = (x: number, z: number, r: number, g: number, b: number) => { const X = Math.floor((x - cc.x + R0) / P), Z = Math.floor((z - cc.z + R0) / P); if (X >= 0 && Z >= 0 && X < n && Z < n) { const o = ((n - 1 - Z) * n + X) * 3; img[o] = r; img[o + 1] = g; img[o + 2] = b } }
      for (let Z = 0; Z < n; Z++) for (let X = 0; X < n; X++) { const x = cc.x - R0 + (X + .5) * P, z = cc.z - R0 + (Z + .5) * P
        t.sample(x, z, cc.i, smp); const ty = smp.type, o = ((n - 1 - Z) * n + X) * 3
        if (ty === 1) img.fill(80, o, o + 3); else if (ty === 2) { img[o] = 140; img[o + 1] = 60; img[o + 2] = 60 } else if (ty === 4) { img[o] = 30; img[o + 1] = 70; img[o + 2] = 30 } else if (ty === 5) { img[o] = 90; img[o + 1] = 80; img[o + 2] = 50 }
        const gx = Math.floor((x - x0) / CELL), gz = Math.floor((z - z0) / CELL), q = gz * W + gx
        if (top[q] - bot[q] >= 0.25 && bot[q] < smp.h + 1.5) { img[o] = 230; img[o + 1] = 230; img[o + 2] = 230 } }
      for (let k = 0; k < B.n; k++) { const ax = S[k * 4], az = S[k * 4 + 1], bx = S[k * 4 + 2], bz = S[k * 4 + 3]; if (ax > 1e6 || Math.abs(ax - cc.x) > R0 + 5 || Math.abs(az - cc.z) > R0 + 5) continue
        const L = Math.hypot(bx - ax, bz - az), m = Math.ceil(L / 0.1) + 1, inv = ks.has(k)
        for (let i = 0; i <= m; i++) px(ax + (bx - ax) * i / m, az + (bz - az) * i / m, inv ? 255 : 0, inv ? 0 : 220, inv ? 0 : 255) }
      writeFileSync(`/workspace/f1-game-shots/cf/visbar/${c}_${s0}.ppm`, Buffer.concat([Buffer.from(`P6 ${n} ${n} 255\n`), img])) } }
  if (process.env.WRITE) { for (const k of kill) { S[k * 4] = S[k * 4 + 2] = 1e7; S[k * 4 + 1] = S[k * 4 + 3] = 1e7 }
    mkdirSync(O + d, { recursive: true }); writeFileSync(O + d + '/barriers.bin', Buffer.from(ab)); console.log('  → écrit', O + d + '/barriers.bin') }
}

/** barriers.bin : en-tête (n, nc, x0, z0, C, gw, 0), S (n×4 f32), K (u8, bourrage 4), keys (cellules triées), off, idx — cellule 8 m, marge 1,6 m */
function build(seg: number[], K: number[]): ArrayBuffer {
  const n = K.length, C = 8, M = 1.6
  let x0 = 1e9, z0 = 1e9, x1 = -1e9
  for (let k = 0; k < n; k++) { x0 = Math.min(x0, seg[k * 4], seg[k * 4 + 2]); z0 = Math.min(z0, seg[k * 4 + 1], seg[k * 4 + 3]); x1 = Math.max(x1, seg[k * 4], seg[k * 4 + 2]) }
  if (!n) { x0 = 0; z0 = 0; x1 = 8 }
  x0 -= 16; z0 -= 16; const gw = Math.ceil((x1 + 16 - x0) / C) + 1
  const map = new Map<number, number[]>()
  for (let k = 0; k < n; k++) { const ax = seg[k * 4], az = seg[k * 4 + 1], bx = seg[k * 4 + 2], bz = seg[k * 4 + 3]
    const gx0 = Math.floor((Math.min(ax, bx) - M - x0) / C), gx1 = Math.floor((Math.max(ax, bx) + M - x0) / C), gz0 = Math.floor((Math.min(az, bz) - M - z0) / C), gz1 = Math.floor((Math.max(az, bz) + M - z0) / C)
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) { const key = gz * gw + gx; let l = map.get(key); if (!l) map.set(key, l = []); l.push(k) } }
  const keys = [...map.keys()].sort((a, b) => a - b), nc = keys.length
  let ni = 0; for (const k of keys) ni += map.get(k)!.length
  const pad = (4 - n % 4) % 4, size = 28 + n * 16 + n + pad + nc * 4 + (nc + 1) * 4 + ni * 4
  const ab = new ArrayBuffer(size), dv = new DataView(ab)
  dv.setUint32(0, n, true); dv.setUint32(4, nc, true); dv.setFloat32(8, x0, true); dv.setFloat32(12, z0, true); dv.setFloat32(16, C, true); dv.setUint32(20, gw, true)
  let o = 28; new Float32Array(ab, o, n * 4).set(seg); o += n * 16
  new Uint8Array(ab, o, n).set(K); o += n + pad
  new Uint32Array(ab, o, nc).set(keys); o += nc * 4
  const off = new Uint32Array(ab, o, nc + 1); o += (nc + 1) * 4
  const idx = new Uint32Array(ab, o, ni); let p = 0
  keys.forEach((k, i) => { off[i] = p; for (const s of map.get(k)!) idx[p++] = s }); off[nc] = p
  return ab
}
