// Essai de conduite (physique du jeu, sans rendu) : le joueur suit la voie des stands de Yas par le tunnel de sortie (pitlane.json),
// de la voie des stands jusqu'au retour en piste après le virage 2. Échec si contact barrière, impact, dégât, retournement ou voiture perdue.
// Usage : node tests/yas_pit_tunnel_drive.ts [fichier=pitlane_tunnel.json]   (V=<m/s> vitesse dans la voie, défaut 22 ≈ 80 km/h)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vehicle } from '../src/physics/vehicle.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Tunnel } from '../src/track/tunnel.ts'
import { Pitlane } from '../src/track/pitlane.ts'
import { CIRCUITS } from '../src/core/circuit.ts'
const dir = 'public/track_yas/', file = process.argv[2] ?? 'pitlane.json'
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
const track = new TrackSurface(meta, new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
const bb = readFileSync(dir + 'barriers.bin'); track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
track.tunnel = new Tunnel(JSON.parse(readFileSync(dir + 'tunnel.json', 'utf8')))
const P = new Pitlane(JSON.parse(readFileSync(dir + file, 'utf8')), CIRCUITS.yas.pit)
const car = new Vehicle(track); car.setup.steerAssist = 0; car.setup.stability = 0
const k0 = Math.min(P.n - 1, Math.max(P.iIn + 5, 140)), V = +(process.env.V || 22)
car.placeAt(P.s[k0], P.d[k0], V)
// recale le cap sur le chemin
{ const fx = P.x[k0 + 2] - P.x[k0], fz = P.z[k0 + 2] - P.z[k0], c = track.centre(P.s[k0]); const yaw = Math.atan2(fx * -c.tz + fz * c.tx, fx * c.tx + fz * c.tz); car.placeAt(P.s[k0], P.d[k0], V, yaw) }
const dt = 1 / 240; let k = k0, contacts = 0, impacts = 0, minY = 1e9, maxErr = 0, t = 0
for (; t < 120; t += dt) {
  const px = car.pos[0], pz = car.pos[2]
  let bi = k, bd = 1e9; for (let j = Math.max(0, k - 5); j < Math.min(P.n, k + 25); j++) { const d = (P.x[j] - px) ** 2 + (P.z[j] - pz) ** 2; if (d < bd) { bd = d; bi = j } }
  k = bi; maxErr = Math.max(maxErr, Math.sqrt(bd)); if (k >= P.n - 3) break
  const v = car.forwardSpeed(), la = Math.min(P.n - 1, k + Math.max(3, Math.round(v * 0.45 / 2)))
  const R = (car as unknown as { R: number[] }).R, fx = -R[6], fz = -R[8], rx = R[0], rz = R[2]
  const tx = P.x[la] - px, tz = P.z[la] - pz, ang = Math.atan2(tx * rx + tz * rz, tx * fx + tz * fz)
  const vt = k > P.iOut ? 32 : V
  car.step(dt, { steer: Math.max(-1, Math.min(1, ang * 2.2)), throttle: v < vt ? Math.min(1, (vt - v) * 0.3) : 0, brake: v > vt + 1.5 ? 0.4 : 0, pitLim: k <= P.iOut })
  if (process.env.LOG && ((car.hitKind !== 0 || car.impact > 0.01) || Math.round(t * 240) % 240 === 0)) console.log(k, P.s[k], P.d[k], Math.sqrt(bd).toFixed(2), v.toFixed(1), car.pos[1].toFixed(2), car.hitKind, car.impact.toFixed(2))
  if (car.hitKind !== 0) contacts++; if (car.impact > 0.01) impacts++; minY = Math.min(minY, car.pos[1])
  if (car.flipped > 0.1 || maxErr > 6) break
}
const res = { file, start: k0, reached: k, of: P.n, time: +t.toFixed(1), contacts, impacts, damage: +car.damage.total.toFixed(3), flipped: car.flipped > 0.1, maxPathErrorM: +maxErr.toFixed(2), minY: +minY.toFixed(2) }
console.log(JSON.stringify(res))
assert.ok(k >= P.n - 3, 'la voiture doit aller au bout du chemin'); assert.equal(contacts, 0, 'aucun contact barrière'); assert.equal(impacts, 0, 'aucun impact')
assert.ok(!res.flipped && res.damage === 0, 'ni retournement ni dégât'); assert.ok(minY < -3, 'la voiture doit passer par le fond du tunnel')
