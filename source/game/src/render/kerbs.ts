/** Vibreurs générés de Marina Bay (source/marina/marina_kerbgen.py → kerbs.json). */
import { urlQ } from '../urlq.ts'
import * as THREE from 'three'
import { newSample, type TrackSurface } from '../track/surface.ts'

export interface KerbSeg { corner: number; kind: string; side: number; i0: number; e: number[]; w: number[] }
export interface KerbData { v: number; N: number; ds: number; seg: KerbSeg[] }

export async function loadKerbs(url: string): Promise<KerbData | null> {
  try {
    if (urlQ().get('kerbs') === '0') return null
    const r = await fetch(url)
    if (!r.ok) return null
    const d = await r.json() as KerbData
    return Number.isInteger(d.N) && d.N > 0 && Number.isFinite(d.ds) && d.ds > 0 && Array.isArray(d.seg) && d.seg.length ? d : null
  } catch { return null }
}

const LIFT = 0.045, SKIN = 0.004

/** Matériau rouge/blanc autonome, avec une légère émission pour rester lisible à Marina de nuit. */
export function kerbMaterial(ke = 0.55): THREE.MeshStandardMaterial {
  const p = urlQ()
  const kc = p.get('kc') ?? (ke < 0.1 ? 'a3121a' : 'c2121c')
  const red = new THREE.Color(`#${/^[0-9a-f]{6}$/i.test(kc) ? kc : ke < 0.1 ? 'a3121a' : 'c2121c'}`)
  const white = new THREE.Color(ke < 0.1 ? '#b9b9b2' : '#e9e9e2')   // de jour (pas d'émission) : blanc cassé, comme les vibreurs du modèle
  const stripe = Number(p.get('kw'))
  const u = {
    uKW: { value: Number.isFinite(stripe) && stripe > 0.1 ? stripe : 0.8 },
    uKA: { value: red }, uKB: { value: white }, uKE: { value: ke },
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0, side: THREE.DoubleSide })
  mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -2
  mat.userData.w11_gen = true
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKS; varying float vKS;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vKS = aKS;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vKS; uniform float uKW, uKE; uniform vec3 uKA, uKB;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n float xK=vKS/uKW; float wK=max(.001,fwidth(xK)); float kb=mix(.5,1.-smoothstep(-wK,wK,sin(xK*3.141593)),1.-smoothstep(.38,1.1,wK)); diffuseColor.rgb = mix(uKA, uKB, kb);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance = diffuseColor.rgb * uKE;')
  }
  mat.customProgramCacheKey = () => 'generated-kerbs-v2'
  return mat
}

export function buildKerbs(kd: KerbData, surf: TrackSurface, ke = 0.55): THREE.Mesh | null {
  if (kd.N !== surf.N || Math.abs(kd.ds - surf.ds) > 1e-3) return null
  const L = surf.length, ds = kd.ds, tmp = newSample()
  const pos: number[] = [], ks: number[] = [], idx: number[] = []

  for (const sg of kd.seg) {
    if ((sg.side !== -1 && sg.side !== 1) || !Number.isInteger(sg.i0)) continue
    const n = Math.min(sg.e.length, sg.w.length); if (n < 2) continue
    if (sg.e.slice(0, n).some(v => !Number.isFinite(v)) || sg.w.slice(0, n).some(v => !Number.isFinite(v) || v <= 0)) continue
    const P: { x: number; y: number; z: number }[][] = []
    for (let k = 0; k < n; k++) {
      const s = (sg.i0 + k) * ds, c = surf.centre(((s % L) + L) % L)
      const rx = -c.tz, rz = c.tx, e = sg.e[k], w = sg.w[k]
      const ch = Math.min(0.1, w * 0.25), hf = Math.min(1, w / 0.6)
      const lat = [e, e + ch, e + w - ch, e + w], dy = [SKIN, LIFT * hf, LIFT * hf, SKIN]
      const row: { x: number; y: number; z: number }[] = []
      for (let r = 0; r < 4; r++) {
        const d = sg.side * lat[r], x = c.x + rx * d, z = c.z + rz * d
        row.push({ x, y: surf.sample(x,z,c.i,tmp).h + dy[r] + .009, z })
      }
      P.push(row)
    }
    for (let r = 0; r < 3; r++) {
      const base = pos.length / 3
      for (let k = 0; k < n; k++) {
        const s = (sg.i0 + k) * ds
        for (const q of [r, r + 1]) { const v = P[k][q]; pos.push(v.x, v.y, v.z); ks.push(s) }
      }
      const a = P[0][r], b = P[0][r + 1], c = P[1][r]
      const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z
      const flip = uz * vx - ux * vz < 0
      for (let k = 0; k < n - 1; k++) {
        const v0 = base + k * 2, v1 = v0 + 1, v2 = v0 + 2, v3 = v0 + 3
        if (flip) idx.push(v0, v2, v1, v1, v2, v3)
        else idx.push(v0, v1, v2, v1, v3, v2)
      }
    }
  }
  if (!idx.length) return null
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aKS', new THREE.Float32BufferAttribute(ks, 1))
  g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere()
  const m = new THREE.Mesh(g, kerbMaterial(ke))
  m.name = 'kerbs_generes'; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.renderOrder = 1
  return m
}
