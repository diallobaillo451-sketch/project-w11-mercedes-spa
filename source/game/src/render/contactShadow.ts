import * as THREE from 'three'

/** amélioration F1 24 n°3 · ombre de contact / occlusion sous la voiture (toutes les voitures) : fond plat sombre et net
 *  (forme du plancher), quatre taches plus denses sous les pneus, pénombre douce autour — ce qui « pose » les voitures sur la piste
 *  à toute heure, y compris sous ciel couvert où l'ombre du soleil disparaît. Exportée pour la voiture du joueur. */
export function blobTex() {
  const W = 64, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!
  const rr = (x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath() }
  g.filter = 'blur(7px)'; g.fillStyle = 'rgba(0,0,0,0.42)'; rr(8, 10, 48, 108, 20); g.fill()
  g.filter = 'blur(3px)'; g.fillStyle = 'rgba(0,0,0,0.5)'; rr(20, 22, 24, 84, 10); g.fill()
  g.filter = 'blur(2px)'; g.fillStyle = 'rgba(0,0,0,0.62)'
  for (const [x, y] of [[9, 26], [47, 26], [9, 92], [47, 92]]) { g.beginPath(); g.ellipse(x + 4, y + 6, 6, 9, 0, 0, Math.PI * 2); g.fill() }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}
