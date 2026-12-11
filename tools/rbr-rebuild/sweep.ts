// murs invisibles : la voiture du joueur (physique du jeu, 240 Hz) roule en ligne droite (monde) d'un point (sA,dA) vers (sB,dB)
// à vitesse constante ~vk km/h. Rapporte les chocs barrière, décélérations brutales (> 12 m/s² sans frein) et blocages.
// usage : node sweep.ts s0 s1 pas dA1,dA2,… dB1,dB2,… longueur [vkmh]
import { existsSync, readFileSync } from 'node:fs'
const R = '/workspace/f1-game/wt_rbr/source/game/src/'
const { Vehicle } = await import(R + 'physics/vehicle.ts')
const { TrackSurface } = await import(R + 'track/surface.ts')
const { Barriers } = await import(R + 'track/barriers.ts')
const { W11 } = await import(R + 'physics/params.ts')
const G = (process.env.SITE ?? '/workspace/f1-game/rbr9/site/') + 'track_redbull/'
const [s0, s1, st] = process.argv.slice(2, 5).map(Number), DA = process.argv[5].split(',').map(Number), DB = process.argv[6].split(',').map(Number), LEN = +process.argv[7], VK = +(process.argv[8] ?? 60)
const meta = JSON.parse(readFileSync(G + 'surface.json', 'utf8')), buf = readFileSync(G + 'surface.bin')
const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
const bb = readFileSync(G + 'barriers.bin'); track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
const W = (s: number, d: number) => { const u = ((s / track.ds) % track.N + track.N) % track.N, i = Math.floor(u), f = u - i, i1 = (i + 1) % track.N
  const cx = track.cx[i] + (track.cx[i1] - track.cx[i]) * f, cz = track.cz[i] + (track.cz[i1] - track.cz[i]) * f
  let tx = track.tx[i] + (track.tx[i1] - track.tx[i]) * f, tz = track.tz[i] + (track.tz[i1] - track.tz[i]) * f; const n = Math.hypot(tx, tz); tx /= n; tz /= n
  return [cx - tz * d, cz + tx * d] }
const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
let bad = 0, runs = 0
for (let sA = s0; sA <= s1; sA += st) for (const dA of DA) for (const dB of DB) {
  const [ax, az] = W(sA, dA), [bx, bz] = W(sA + LEN, dB)
  // le départ et l'arrivée doivent être roulables
  track.sample(ax, az, -1, smp); if (smp.type === 0 || smp.type >= 4) continue
  track.sample(bx, bz, -1, smp); if (smp.type === 0 || smp.type >= 4) continue
  // segment : si un point du segment est hors asphalte / vibreur / tapis → pas un passage légitime
  let legit = true; for (let k = 0; k <= 40; k++) { track.sample(ax + (bx - ax) * k / 40, az + (bz - az) * k / 40, -1, smp); if (smp.type === 0 || smp.type >= 4) { legit = false; break } }
  if (!legit) continue
  runs++
  const car = new Vehicle(track); car.setup.steerAssist = 2; car.setup.stability = 1
  const hx = bx - ax, hz = bz - az, hl = Math.hypot(hx, hz)
  { const c = track.centre(sA), yaw = Math.atan2((hx * -c.tz + hz * c.tx) / hl, (hx * c.tx + hz * c.tz) / hl); car.placeAt(sA, dA, VK / 3.6, yaw) }
  let pv = VK / 3.6, ev = '', stuck = 0
  for (let it = 0; it < 240 * 8; it++) {
    const v = Math.max(0, car.forwardSpeed())
    const rx = (car.pos[0] - ax) * hx / hl + (car.pos[2] - az) * hz / hl; if (rx > hl) break
    const look = 6 + v * 0.3, px = ax + hx / hl * Math.min(hl + 10, rx + look), pz = az + hz / hl * Math.min(hl + 10, rx + look)
    const tx = px - car.pos[0], tz = pz - car.pos[2], Rm = car.R, lx = tx * Rm[0] + tz * Rm[2], lz = tx * Rm[6] + tz * Rm[8]
    const alpha = Math.atan2(lx, -lz), delta = Math.atan(2 * W11.wheelbase * Math.sin(alpha) / Math.max(Math.hypot(lx, lz), 3)), lock = W11.steerLock * Math.max(0.11, 1 / (1 + v * v / 676))
    const e2 = VK / 3.6 - v, ctl: any = { throttle: e2 > 0 ? Math.min(1, 0.3 + e2 * 0.3) : 0.1, brake: 0, steer: Math.max(-1, Math.min(1, delta / lock)), noReverse: true }
    car.step(1 / 240, ctl)
    const dec = (pv - v) * 240; pv = v
    if (car.hitKind) { ev = `CHOC k${car.hitKind} @ s${car.s.toFixed(1)} d${car.d.toFixed(1)} xz ${car.impactPos[0].toFixed(2)} ${car.impactPos[2].toFixed(2)}`; break }
    if (process.env.TRACE && it % 12 === 0) console.log('  t', (it / 240).toFixed(2), 's', car.s.toFixed(1), 'd', car.d.toFixed(1), 'v', v.toFixed(1), 'dec', dec.toFixed(0), 'roues', car.wheels.map((w: any) => `${w.type}/${w.contact ? 'c' : '-'}/${(w.fz / 1000).toFixed(1)}`).join(' '), 'y', car.pos[1].toFixed(2), 'pitch', car.R[7].toFixed(3))
    if (it > 120 && dec > 14) { ev = `FREINÉE ${dec.toFixed(0)} m/s² @ s${car.s.toFixed(1)} d${car.d.toFixed(1)}`; break }
    if (v < 1) { stuck++; if (stuck > 120) { ev = `BLOQUÉE @ s${car.s.toFixed(1)} d${car.d.toFixed(1)}`; break } }
  }
  if (ev) { bad++; console.log(`(${sA},${dA})→(${sA + LEN},${dB})`, ev) }
}
console.log('lignes', runs, 'incidents', bad)
