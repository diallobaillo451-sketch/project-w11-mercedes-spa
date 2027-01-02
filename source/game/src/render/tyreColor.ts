/** Couleurs de composés et recoloration de la bande Pirelli (peinture colorée) déjà présente sur les textures des voitures. */
import * as THREE from 'three'
import type { Compound } from '../physics/params.ts'
import { PHYSICS_TO_RACE, COMP_COLOR, type Comp } from '../race/data.ts'
import { matRole } from './livery.ts'

type TyreCompound = Compound | Comp
interface ShaderState { color: THREE.Color; uniform: THREE.IUniform<THREE.Color> | null }

export { PHYSICS_TO_RACE } from '../race/data.ts'
const TYRE_NAME = /tyre|tire|pneu/i
const shaderStates = new WeakMap<THREE.MeshStandardMaterial, ShaderState>()

/** Même palette que les indications de composé du plateau et des écrans des stands. */
export function tyreCompoundColor(compound: TyreCompound): string {
  const code = compound in COMP_COLOR ? compound as Comp : PHYSICS_TO_RACE[compound as Compound]
  return COMP_COLOR[code]
}

function isTyreMaterial(mesh: THREE.Mesh, material: THREE.Material) {
  const role = matRole(material.name || '')
  return role === 'tyre' || (role === 'other' && TYRE_NAME.test(mesh.name))
}

/** Clone uniquement les matériaux de pneus concernés, en les isolant par voiture. */
export function cloneTyreMaterials(roots: readonly THREE.Object3D[]): THREE.MeshStandardMaterial[] {
  const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>()
  const result = new Set<THREE.MeshStandardMaterial>()
  for (const root of roots) root.traverse(o => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const source = mesh.material, materials = Array.isArray(source) ? source : [source]
    let changed = false
    const next = materials.map(original => {
      const material = original as THREE.MeshStandardMaterial
      if (!material.isMeshStandardMaterial || !isTyreMaterial(mesh, material)) return original
      let copy = copies.get(original)
      if (!copy) { copy = material.clone(); copies.set(original, copy) }
      changed = true; result.add(copy)
      return copy
    })
    if (changed) mesh.material = Array.isArray(source) ? next : next[0]
  })
  return [...result]
}

function installStripeShader(material: THREE.MeshStandardMaterial): ShaderState {
  const state: ShaderState = { color: new THREE.Color(), uniform: null }
  const previousCompile = material.onBeforeCompile
  const previousKey = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer)
    const common = '#include <common>'
    if (shader.fragmentShader.includes(common)) {
      shader.fragmentShader = shader.fragmentShader.replace(common, `${common}\nuniform vec3 uTyreCompoundColor;`)
    }
    // Apply the compound once to the complete exposure. Tinting only the
    // centre sample would let the yellow source ink leak through in motion.
    const mapFragment = shader.fragmentShader.includes('/*tyreInk87*/') ? '/*tyreInk87*/' : '#include <map_fragment>'
    // Bande Pirelli : « peinture » = tout pixel coloré posé sur le caoutchouc neutre (jaune d'origine ; bleu chez AlphaTauri).
    // On pose la couleur du composé à la place de la peinture, sans mélange avec la couleur d'origine : l'ancien mélange laissait du jaune
    // (rouge orangé, blanc sale, vert citron, bleu gris) et ne voyait pas du tout la bande bleue d'AlphaTauri.
    const stripe = `
vec3 tyreBase = diffuseColor.rgb;
float tyreMax = max(tyreBase.r, max(tyreBase.g, tyreBase.b)), tyreMin = min(tyreBase.r, min(tyreBase.g, tyreBase.b));
float tyrePaint = clamp((tyreMax - tyreMin - 0.03) / 0.30, 0.0, 1.0);
vec3 tyrePainted = mix(vec3(tyreMin), uTyreCompoundColor, tyrePaint);
diffuseColor.rgb = mix(tyreBase, tyrePainted, smoothstep(0.0, 0.05, tyrePaint));
`
    if (shader.fragmentShader.includes(mapFragment)) {
      shader.fragmentShader = shader.fragmentShader.replace(mapFragment, mapFragment + stripe)
      const uniform = { value: state.color }
      shader.uniforms.uTyreCompoundColor = uniform
      state.uniform = uniform
    }
  }
  material.customProgramCacheKey = () => `${previousKey}|tyre-compound-paint-v2`
  material.needsUpdate = true
  shaderStates.set(material, state)
  return state
}

/** Met à jour les pneus sans remplacer leur texture ni recolorer la gomme noire. */
export function setTyreCompoundColor(materials: readonly THREE.MeshStandardMaterial[], compound: TyreCompound) {
  const hex = tyreCompoundColor(compound)
  for (const material of materials) {
    if (!material.map) { material.color.set(0x222225); continue }
    const state = shaderStates.get(material) ?? installStripeShader(material)
    state.color.set(hex)
    if (state.uniform) state.uniform.value = state.color
  }
}
