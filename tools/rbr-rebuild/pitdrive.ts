// circuits-fix : la voiture du JOUEUR (physique du jeu, 240 Hz) entre aux stands, roule à 80 km/h sur la voie rapide,
// se range dans SA case (voie de travail), s'arrête 3 s (changement de pneus), repart et rejoint la piste par la sortie.
// Rapporte : arrivée en sortie, chocs barrière (où), roues hors sol (vide / mur), accélération verticale max.
import { existsSync, readFileSync } from 'node:fs'
const R = '/workspace/f1-game/wt_rbr/source/game/src/'
const { Vehicle } = await import(R + 'physics/vehicle.ts')
const { TrackSurface } = await import(R + 'track/surface.ts')
const { Barriers } = await import(R + 'track/barriers.ts')
const { Pitlane, pitBoxP } = await import(R + 'track/pitlane.ts')
const { CIRCUITS } = await import(R + 'core/circuit.ts')
const { W11 } = await import(R + 'physics/params.ts')
const { Tunnel } = await import(R + 'track/tunnel.ts')
import { DIRS } from './pitaudit_dirs.ts'
const G = process.env.SITE ?? '/workspace/f1-game/rbr9/site/', O = G
const f = (d: string, n: string) => existsSync(O + d + '/' + n) ? O + d + '/' + n : G + d + '/' + n
const only = process.argv[2]?.split(','), TEAM = process.env.TEAM ?? 'mercedes'
for (const [c, d] of Object.entries(DIRS)) {
  if (only && !only.includes(c)) continue
  const meta = JSON.parse(readFileSync(f(d, 'surface.json'), 'utf8')), buf = readFileSync(f(d, 'surface.bin'))
  const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
  if (existsSync(f(d, 'barriers.bin'))) { const bb = readFileSync(f(d, 'barriers.bin')); track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength)) }
  if (existsSync(f(d, 'tunnel.json'))) (track as any).tunnel = new Tunnel(JSON.parse(readFileSync(f(d, 'tunnel.json'), 'utf8')))
  if (!existsSync(f(d, 'pitlane.json'))) { console.log(c.padEnd(12), 'PAS DE VOIE'); continue }
  const PD = JSON.parse(readFileSync(f(d, 'pitlane.json'), 'utf8')), circ = (CIRCUITS as any)[c]
  const P = new Pitlane(PD, circ.pit), n = P.n, box = pitBoxP(P, TEAM)
  // cible : prolongement piste avant/après, puis chemin ; décalage vers la case (côté opposé au centre de piste)
  const tgt: { x: number; z: number; p: number; v: number }[] = []
  const s0 = P.s[0], s1 = P.s[n - 1]
  for (let k = 120; k > 0; k -= 2) { const cc = track.centre((s0 - k + track.length) % track.length); const dd0 = P.d[0] * Math.max(0, 1 - k / 80); tgt.push({ x: cc.x - cc.tz * dd0, z: cc.z + cc.tx * dd0, p: -k, v: 40 }) }
  for (let i = 0; i < n; i++) {
    let x = P.x[i], z = P.z[i]; const p = P.cum[i]
    const u = (p - (box - 22)) / 14, w = Math.max(0, Math.min(1, u)) * Math.max(0, Math.min(1, (box + 16 - p) / 10))
    if (w > 0) { const cc = track.centre(P.s[i]); let gx = x - cc.x, gz = z - cc.z; const gl = Math.hypot(gx, gz) || 1; x += gx / gl * 2.7 * w; z += gz / gl * 2.7 * w }
    const inLim = i >= P.iIn && i <= P.iOut
    tgt.push({ x, z, p, v: inLim ? 21.5 : 26 })
  }
  for (let k = 2; k < 140; k += 2) { const cc = track.centre((s1 + k) % track.length); const dd = P.d[n - 1] * Math.max(0, 1 - k / 80); tgt.push({ x: cc.x - cc.tz * dd, z: cc.z + cc.tx * dd, p: P.cum[n - 1] + k, v: 45 }) }
  // profil de vitesse « pilote prudent » : courbure du chemin (rayon sur ±4 m) → v ≤ √(11·R), freinage à 7 m/s² en amont
  for (let k = 2; k < tgt.length - 2; k++) { const a = tgt[k - 2], b = tgt[k], e = tgt[k + 2]
    const abx = b.x - a.x, abz = b.z - a.z, bcx = e.x - b.x, bcz = e.z - b.z, cr = Math.abs(abx * bcz - abz * bcx), la = Math.hypot(abx, abz), lb = Math.hypot(bcx, bcz), lc = Math.hypot(e.x - a.x, e.z - a.z)
    const kap = 2 * cr / Math.max(1e-6, la * lb * lc); if (kap > 1e-4) b.v = Math.min(b.v, Math.sqrt(11 / kap)) }
  for (let k = tgt.length - 2; k >= 0; k--) { const L = Math.hypot(tgt[k + 1].x - tgt[k].x, tgt[k + 1].z - tgt[k].z); tgt[k].v = Math.min(tgt[k].v, Math.sqrt(tgt[k + 1].v ** 2 + 2 * 7 * L)) }
  const car = new Vehicle(track); car.setup.steerAssist = 2; car.setup.stability = 1
  car.placeAt((s0 - 120 + track.length) % track.length, P.d[0], Math.min(35, tgt[0].v))
  const DT = 1 / 240; let t = 0, j = 0, stopT = 0, stopped = false, hits: string[] = [], lastHit = -1e9, pvy = car.vel[1], amax = 0, offT = 0, ok = false, stuck = 0
  const near = () => { let best = 1e18, bi = j; for (let q = Math.max(0, j - 5); q < Math.min(tgt.length, j + 40); q++) { const e = (tgt[q].x - car.pos[0]) ** 2 + (tgt[q].z - car.pos[2]) ** 2; if (e < best) { best = e; bi = q } } j = bi; return Math.sqrt(best) }
  let maxErr = 0
  for (let it = 0; it < 240 * 150; it++) {
    const err = near(); if (j > 60) maxErr = Math.max(maxErr, err)
    const v = Math.max(0, car.forwardSpeed()), look = 4 + v * 0.35
    let q = j; while (q < tgt.length - 1 && Math.hypot(tgt[q].x - tgt[j].x, tgt[q].z - tgt[j].z) < look) q++
    const tx = tgt[q].x - car.pos[0], tz = tgt[q].z - car.pos[2], Rm = car.R
    const lx = tx * Rm[0] + tz * Rm[2], lz = tx * Rm[6] + tz * Rm[8], alpha = Math.atan2(lx, -lz), dist = Math.hypot(lx, lz)
    const delta = Math.atan(2 * W11.wheelbase * Math.sin(alpha) / Math.max(dist, 3)), lock = W11.steerLock * Math.max(0.11, 1 / (1 + v * v / (26 * 26)))
    let vt = tgt[q].v; const pc = tgt[j].p
    // arrêt à la case
    if (!stopped) { const dBox = box - pc; if (dBox < 40 && dBox > -3) vt = Math.min(vt, Math.max(0, Math.sqrt(Math.max(0, 2 * 6 * (dBox - 0.5))))) }
    if (!stopped && Math.abs(box - pc) < 2.5 && v < 0.6) { stopT += DT; vt = 0; if (stopT > 3) stopped = true }
    // virage serré devant : vitesse de courbe
    const ctl = { throttle: 0, brake: 0, steer: Math.max(-1, Math.min(1, delta / lock)), noReverse: true, limiter: vt < 22.3 && pc > 0 }
    const e2 = vt - v; if (e2 > 0.3) ctl.throttle = Math.min(1, 0.4 + e2 * 0.3); else if (e2 < -0.8) ctl.brake = Math.min(1, -e2 * 0.2); else ctl.throttle = Math.max(0, 0.15 + e2 * 0.2)
    if (vt === 0) { ctl.throttle = 0; ctl.brake = 1 }
    car.step(DT, ctl as any); t += DT
    const ay = (car.vel[1] - pvy) / DT; pvy = car.vel[1]; if (t > 1 && Math.abs(ay) > amax) { amax = Math.abs(ay); (globalThis as any).amaxAt = `p${pc.toFixed(0)} s${car.s?.toFixed?.(0)} d${car.d?.toFixed?.(1)}` }
    if (car.wheels.some((w: any) => w.type === 0 || w.type === 7)) { offT += DT; if (!(globalThis as any).offAt) (globalThis as any).offAt = []; if ((globalThis as any).offAt.length < 400 && it % 24 === 0) (globalThis as any).offAt.push(`p${pc.toFixed(0)}/s${car.s?.toFixed?.(0)}/d${car.d?.toFixed?.(1)}`) }
    if (car.hitKind && car.hitKind < 5 && t - lastHit > 0.5) { lastHit = t; hits.push(`p${pc.toFixed(0)}`); if (process.env.DBG && hits.length < 3) { const sm = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }; track.sample(tgt[j].x, tgt[j].z, -1, sm); console.log("  choc voiture s", car.s.toFixed(0), "d", car.d.toFixed(1), "v", v.toFixed(1), "· cible s", sm.s.toFixed(0), "d", sm.d.toFixed(1), "écart", err.toFixed(1)) } }
    if (car.flipped > 0.1) { hits.push('RETOURNÉE'); break }
    if (v < 0.3 && !(Math.abs(box - pc) < 3 && !stopped)) { stuck += DT; if (stuck > 6) { hits.push('BLOQUÉE@p' + pc.toFixed(0)); break } } else stuck = 0
    if (j >= tgt.length - 3) { ok = true; break }
  }
  console.log(c.padEnd(12), ok ? 'SORTIE ✓' : 'ÉCHEC ✗', `case ${TEAM} p=${box.toFixed(0)} arrêt ${stopped ? '✓' : '✗'} · ${t.toFixed(1)} s · écart max ${maxErr.toFixed(1)} m · chocs ${hits.length} ${hits.slice(0, 6).join(' ')} · roues sur vide/mur ${offT.toFixed(1)} s · a_vert max ${amax.toFixed(0)} m/s² @${(globalThis as any).amaxAt}`); if (process.env.DBG) console.log('  hors sol', ((globalThis as any).offAt ?? []).join(' ')); (globalThis as any).offAt = []
}
