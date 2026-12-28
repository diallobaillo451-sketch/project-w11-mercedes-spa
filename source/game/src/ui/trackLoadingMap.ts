import type { TrackSurface } from '../track/surface.ts'

/** Carte décorative fidèle aux coordonnées physiques déjà chargées; ne modifie jamais la surface. */
export function drawTrackLoadingMap(canvas: HTMLCanvasElement, track: TrackSurface) {
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 1 || rect.height < 1) return

  const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1))
  const width = Math.max(1, Math.round(rect.width * dpr))
  const height = Math.max(1, Math.round(rect.height * dpr))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, rect.width, rect.height)

  const n = Math.min(track.N, track.cx.length, track.cz.length, track.tx.length, track.tz.length, track.wl.length, track.wr.length)
  if (n < 3) return

  const left: [number, number][] = [], right: [number, number][] = []
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
  for (let i = 0; i < n; i++) {
    const x = track.cx[i], z = track.cz[i], tx = track.tx[i], tz = track.tz[i]
    const lx = x - tz * track.wl[i], lz = z + tx * track.wl[i]
    const rx = x + tz * track.wr[i], rz = z - tx * track.wr[i]
    left.push([lx, lz]); right.push([rx, rz])
    minX = Math.min(minX, lx, rx); maxX = Math.max(maxX, lx, rx)
    minZ = Math.min(minZ, lz, rz); maxZ = Math.max(maxZ, lz, rz)
  }

  const w = rect.width, h = rect.height
  const boxLeft = w * (w < 720 ? 0.30 : 0.40), boxRight = w * 0.985
  const boxTop = h * 0.105, boxBottom = h * 0.88
  const spanX = Math.max(1, maxX - minX), spanZ = Math.max(1, maxZ - minZ)
  const scale = Math.min((boxRight - boxLeft) / spanX, (boxBottom - boxTop) / spanZ)
  const worldX = (minX + maxX) * 0.5, worldZ = (minZ + maxZ) * 0.5
  const screenX = (boxLeft + boxRight) * 0.5, screenY = (boxTop + boxBottom) * 0.5
  const project = (x: number, z: number): [number, number] => [screenX + (x - worldX) * scale, screenY - (z - worldZ) * scale]

  const path = new Path2D()
  left.forEach(([x, z], i) => { const p = project(x, z); if (i === 0) path.moveTo(p[0], p[1]); else path.lineTo(p[0], p[1]) })
  for (let i = right.length - 1; i >= 0; i--) { const p = project(right[i][0], right[i][1]); path.lineTo(p[0], p[1]) }
  path.closePath()

  ctx.save()
  ctx.shadowColor = 'rgba(255, 54, 42, .72)'
  ctx.shadowBlur = Math.min(34, Math.max(16, w * 0.022))
  ctx.fillStyle = 'rgba(255, 49, 41, .14)'
  ctx.fill(path)
  ctx.restore()

  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = 'rgba(255, 129, 112, .8)'
  ctx.lineWidth = Math.max(1.3, Math.min(2.2, w * 0.0015))
  ctx.shadowColor = 'rgba(255, 49, 41, .5)'
  ctx.shadowBlur = 9
  ctx.stroke(path)
  ctx.restore()

  const center = new Path2D()
  for (let i = 0; i < n; i++) {
    const p = project(track.cx[i], track.cz[i])
    if (i === 0) center.moveTo(p[0], p[1]); else center.lineTo(p[0], p[1])
  }
  center.closePath()
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.setLineDash([2.2, 7])
  ctx.strokeStyle = 'rgba(255, 247, 244, .66)'
  ctx.lineWidth = Math.max(1, Math.min(1.6, w * 0.0011))
  ctx.stroke(center)
  ctx.restore()

  // Repère graphique au premier échantillon, sans prétendre modifier ni redéfinir la ligne physique.
  const p0 = project(track.cx[0], track.cz[0])
  ctx.save()
  ctx.beginPath()
  ctx.arc(p0[0], p0[1], Math.max(3, Math.min(5, w * 0.003)), 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.shadowColor = '#ff392f'
  ctx.shadowBlur = 15
  ctx.fill()
  ctx.restore()
}

export function clearTrackLoadingMap(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
}
