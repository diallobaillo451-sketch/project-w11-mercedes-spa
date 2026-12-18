import { leger } from '../diag.ts'
import * as THREE from 'three'

export function dropTopMip(t: THREE.Texture, keep = 256, all = true) {
  const ct = t as THREE.CompressedTexture
  if (!ct.isCompressedTexture || !ct.mipmaps || ct.mipmaps.length < 2 || t.userData.cpuFreed) return   // copie CPU libérée (déjà sur le GPU) : on n'y touche plus
  const m0 = ct.mipmaps[0] as { width: number; height: number }; if (Math.max(m0.width, m0.height) <= keep) return
  // v38 : retire TOUS les niveaux au-dessus de keep (avant : un seul → livrées 2048 restaient à 1024 sur téléphone)
  if (all && !leger()) { ct.mipmaps = ct.mipmaps.slice(1) }   // v42 : option désactivée → un seul niveau retiré, comme v40
  else { let k = all ? 0 : 1; if (all) while (k < ct.mipmaps.length - 1 && Math.max((ct.mipmaps[k] as { width: number }).width, (ct.mipmaps[k] as { height: number }).height) > keep) k++
  ct.mipmaps = ct.mipmaps.slice(k) } const m1 = ct.mipmaps[0] as { width: number; height: number }
  ;(ct.image as { width: number; height: number }) = { width: m1.width, height: m1.height } as never; ct.needsUpdate = true
}

/** v43 : plafonne une texture COMPRESSÉE (KTX2) : retire les niveaux de mip du haut jusqu'à ce que la plus grande dimension
 *  (ou, avec byArea, la surface) tienne dans `keep`. Sans effet sur une texture déjà envoyée au GPU (copie CPU libérée). */
export function capMips(t: THREE.Texture, keep: number, byArea = false): boolean {
  const ct = t as THREE.CompressedTexture
  if (!ct.isCompressedTexture || !ct.mipmaps || ct.mipmaps.length < 2 || t.userData.cpuFreed) return false
  const over = (m: { width: number; height: number }) => byArea ? m.width * m.height > keep * keep : Math.max(m.width, m.height) > keep
  let k = 0; while (k < ct.mipmaps.length - 1 && over(ct.mipmaps[k] as { width: number; height: number })) k++
  if (!k) return false
  ct.mipmaps = ct.mipmaps.slice(k); const m1 = ct.mipmaps[0] as { width: number; height: number }
  ;(ct.image as { width: number; height: number }) = { width: m1.width, height: m1.height } as never; ct.needsUpdate = true
  return true
}

/** v41 : texture NON compressée (PNG/WebP décodé → ImageBitmap RGBA, ex. W11 haute définition 4096² = 22 Mo) ramenée à `keep` px ; remplace l'image avant l'envoi au GPU */
export async function shrinkUncompressed(t: THREE.Texture, keep: number) {
  const im = t.image as (ImageBitmap & { close?: () => void }) | undefined
  if ((t as THREE.CompressedTexture).isCompressedTexture || (t as THREE.DataTexture).isDataTexture || !im || !im.width || t.userData.cpuFreed || t.userData.shrunk) return
  const w = im.width, h = im.height, k = Math.max(w, h); if (k <= keep) return
  const f = keep / k, nw = Math.max(1, Math.round(w * f)), nh = Math.max(1, Math.round(h * f))
  try {
    // v43 : les options de redimensionnement de createImageBitmap sont ignorées par certains Safari → on vérifie la taille obtenue
    // et on retombe sur un canvas 2D (partout disponible) si l'image n'a pas été réduite
    let out: ImageBitmap | HTMLCanvasElement | null = null
    if (typeof createImageBitmap !== 'undefined') {
      try { const nb = await createImageBitmap(im as ImageBitmapSource, { resizeWidth: nw, resizeHeight: nh, resizeQuality: 'high' }); if (nb.width <= keep && nb.height <= keep) out = nb; else nb.close?.() } catch { /* canvas ci-dessous */ } }
    if (!out) { const cv = document.createElement('canvas'); cv.width = nw; cv.height = nh; const g = cv.getContext('2d'); if (!g) return
      g.imageSmoothingQuality = 'high'; g.drawImage(im as unknown as CanvasImageSource, 0, 0, nw, nh); out = cv }
    t.image = out; t.userData.shrunk = true; t.needsUpdate = true; im.close?.()
  } catch { /* texture gardée telle quelle */ }
}
/** applique le plafond de résolution à toutes les textures d'un modèle (compressées : niveaux de mip retirés ; sinon : réduction d'image) */
export async function capModelTextures(root: THREE.Object3D, keep: number) {
  const seen = new Set<THREE.Texture>(), jobs: Promise<void>[] = []
  root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || !m.material) return
    for (const mt of [m.material].flat() as unknown as Record<string, unknown>[]) for (const v of Object.values(mt)) {
      const t = v as THREE.Texture; if (!t || !t.isTexture || seen.has(t)) continue; seen.add(t)
      dropTopMip(t, keep, true); jobs.push(shrinkUncompressed(t, keep)) } })
  await Promise.all(jobs)
}

/** Texture.clone() copies the mip array, but each mip record is still shared.
 * Release only this uploaded view. Another UV transform may still need the data. */
export function releaseMipData(t: THREE.CompressedTexture) {
  let bytes = 0
  t.mipmaps = t.mipmaps.map(level => {
    const mip = level as { data?: ArrayBufferView }
    bytes += mip.data?.byteLength ?? 0
    return { ...level, data:new Uint8Array(0) }
  })
  return bytes
}
