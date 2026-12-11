/** Gomme « marbles » hors trajectoire, générée depuis la grille physique (s, d) du circuit : granulés sombres sur les 2,4 m d'asphalte
 *  au bord, plus denses en virage (côté extérieur), fondus en voile au loin (pas de moiré). 1 appel de rendu, motif procédural.
 *  (Astroturf et « saucisses » essayés puis retirés : ils recouvraient les zones peintes réelles des circuits.) ?edge=0 pour comparer. */
import * as THREE from 'three'
import type { TrackSurface } from '../track/surface.ts'

const NOISE = /* glsl */`
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`

/** matériau standard + motif procédural (aspect éclairé par la scène : soleil, IBL, nuit) */
function patternMat(kind: 'marbles' | 'turf'): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: kind === 'marbles' ? 0.95 : 0.85, metalness: 0, transparent: kind === 'marbles', depthWrite: kind !== 'marbles', side: THREE.DoubleSide })
  m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -3
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aE; varying vec3 vE;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vE = aE;')
    const marbles = `
      // vE.x = s (m), vE.y = distance au bord (0 bord … 1 intérieur), vE.z = densité (courbure)
      vec2 gp = vec2(vE.x, vE.y * 2.4) * 55.0;
      float g = h21(floor(gp)), fw = clamp(length(fwidth(gp)) * 0.7, 0.0, 1.0);   // au loin : les granulés se fondent en voile (pas de moiré)
      float dens = vE.z * (1.0 - smoothstep(0.15, 1.0, vE.y)) * (0.55 + 0.45 * vn(vec2(vE.x * 0.15, 3.0)));
      float dot_ = step(1.0 - dens * 0.4, g) * smoothstep(0.5, 0.15, length(fract(gp) - 0.5)) * (1.0 - fw);
      float film = dens * (0.22 + 0.25 * fw) * vn(vec2(vE.x * 1.7, vE.y * 9.0));
      diffuseColor.rgb = vec3(0.035, 0.032, 0.03);
      diffuseColor.a = clamp(dot_ * 0.8 + film, 0.0, 0.85);`
    const turf = `
      // vE.x = s (m), vE.y = d dans la bande (0 côté piste … 1 extérieur), vE.z = côté (−1/+1) + nuance de circuit
      float tone = step(0.5, fract(vE.x / 6.0));                       // bandes de tonte (6 m)
      float fib = vn(vec2(vE.x * 60.0, vE.y * 70.0)) * 0.5 + vn(vec2(vE.x * 9.0, vE.y * 12.0)) * 0.5;
      vec3 turfC = mix(vec3(0.07, 0.25, 0.09), vec3(0.09, 0.3, 0.12), tone) * (0.75 + 0.5 * fib);
      if (vE.z > 1.5) turfC = mix(vec3(0.06, 0.16, 0.34), vec3(0.08, 0.19, 0.4), tone) * (0.75 + 0.5 * fib);   // zones peintes bleues (Yas, Bahreïn…)
      // traces de pneus : bandes sombres usées qui coupent l'astroturf aux sorties de virage
      float tr = smoothstep(0.75, 0.95, vn(vec2(vE.x * 0.08, vE.y * 3.0))) * smoothstep(0.55, 0.0, vE.y);
      turfC *= 1.0 - 0.45 * tr;
      // ligne blanche peinte (35 cm) côté piste, écaillée et salie par les roues
      float lw = 0.35 / max(0.5, vE.y > -1.0 ? 1.0 : 1.0);
      float line = 1.0 - step(0.08, vE.y);
      float chip = step(0.38, vn(vec2(vE.x * 3.0, vE.y * 40.0))) * (1.0 - 0.6 * smoothstep(0.6, 0.9, vn(vec2(vE.x * 0.5, 1.0))));
      diffuseColor.rgb = mix(turfC, vec3(0.82, 0.82, 0.78) * (0.8 + 0.2 * fib), line * chip);`
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vE;' + NOISE)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (kind === 'marbles' ? marbles : turf))
  }
  m.customProgramCacheKey = () => 'w11-edge-' + kind
  return m
}

export function buildTrackEdge(S: TrackSurface, circuitId: string): THREE.Group | null {
  if (new URLSearchParams(location.search).get('edge') === '0') return null
  const N = S.N, ND = S.ND, jc = (ND - 1) >> 1
  const g = new THREE.Group(); g.name = 'track_edge'
  const tAt = (i: number, j: number) => S.T[i * ND + j]
  const hAt = (i: number, d: number) => { const j = Math.max(0, Math.min(ND - 1, Math.round((d - S.D0) / S.DS))); return S.cy[i] + S.H[i * ND + j] }
  const P = (i: number, d: number, lift: number, out: number[]) => { const tn = Math.hypot(S.tx[i], S.tz[i]) || 1, Rx = -S.tz[i] / tn, Rz = S.tx[i] / tn
    out.push(S.cx[i] + Rx * d, hAt(i, d) + lift, S.cz[i] + Rz * d) }
  // courbure signée lissée (1/m) : > 0 = virage à droite
  const kap = new Float32Array(N)
  for (let i = 0; i < N; i++) { const a = (i - 8 + N) % N, b = (i + 8) % N; const ya = Math.atan2(S.tx[a], S.tz[a]), yb = Math.atan2(S.tx[b], S.tz[b]); let dy = yb - ya; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); kap[i] = -dy / (16 * S.ds) }
  // bords : par rangée et par côté, fin de l'asphalte/vibreur et bande de type 3 qui suit
  type Row = { edge: number; kerb0: number; kerb1: number; t0: number; t1: number }
  const rows: Row[][] = [[], []]
  for (let i = 0; i < N; i++) for (const [si, sg] of [[0, -1], [1, 1]] as const) {
    let j = jc, k0 = NaN, k1 = NaN
    while (j + sg >= 0 && j + sg < ND) { const t = tAt(i, j + sg); if (t === 2) { if (isNaN(k0)) k0 = j + sg; k1 = j + sg } else if (t !== 1) break; j += sg }
    const edge = Math.abs(j - jc) * S.DS
    let t0 = NaN, t1 = NaN, jj = j + sg
    while (jj >= 0 && jj < ND && tAt(i, jj) === 3) { if (isNaN(t0)) t0 = Math.abs(jj - jc) * S.DS; t1 = Math.abs(jj - jc) * S.DS; jj += sg }
    rows[si][i] = { edge: Math.min(edge, sg < 0 ? S.WL[i] : S.WR[i]), kerb0: isNaN(k0) ? NaN : Math.abs(k0 - jc) * S.DS, kerb1: isNaN(k1) ? NaN : Math.abs(k1 - jc) * S.DS + S.DS, t0, t1: isNaN(t1) ? NaN : t1 + S.DS }
  }
  // 1) marbles : bande de 2,4 m à l'intérieur de l'asphalte (avant le vibreur), densité selon la courbure, côté extérieur du virage
  { const pos: number[] = [], e: number[] = [], idx: number[] = []
    for (const [si, sg] of [[0, -1], [1, 1]] as const) {
      let run = -1
      for (let i = 0; i <= N; i++) {
        const ii = i % N, r = rows[si][ii], asphEdge = isNaN(r.kerb0) ? r.edge : r.kerb0
        const outside = Math.sign(kap[ii]) === -sg ? 1 : 0.35   // virage à droite → extérieur à gauche
        const dens = Math.min(1, Math.abs(kap[ii]) * 55) * outside
        const ok = asphEdge > 3 && asphEdge < 12 && dens > 0.05 && i < N
        if (ok) {
          const v = pos.length / 3
          P(ii, sg * (asphEdge - 0.05), 0.012, pos); P(ii, sg * (asphEdge - 2.4), 0.012, pos)
          e.push(i * S.ds, 0, dens, i * S.ds, 1, dens)
          if (run >= 0) idx.push(run, run + 1, v, run + 1, v + 1, v)
          run = v
        } else run = -1
      }
    }
    if (idx.length) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('aE', new THREE.Float32BufferAttribute(e, 3)); geo.setIndex(idx); geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, patternMat('marbles')); m.name = 'marbles'; m.receiveShadow = true; m.renderOrder = 1; g.add(m) } }
  return g.children.length ? g : null
}
