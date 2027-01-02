// Roues des IA : les pivots « W_FL.L1 » (9 équipes) doivent être retrouvés après le nettoyage des noms par three.js, et le braquage visuel
// doit tourner dans le sens du virage (sim : + = droite ; rotation.y : + = gauche).   node tests/wheel_rig.test.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { collectWheels, wheelSteerAngle } from '../src/render/wheelRig.ts'
import { W11 } from '../src/physics/params.ts'

// ── 1. noms construits comme GLTFLoader : name nettoyé (« . » retiré) + userData.name d'origine
function node(name: string, parent?: THREE.Object3D) {
  const o = new THREE.Group(); o.name = THREE.PropertyBinding.sanitizeNodeName(name); o.userData.name = name; parent?.add(o); return o
}
for (const suffix of ['', '.L1']) {
  const root = new THREE.Group()
  for (const w of ['FL', 'FR', 'RL', 'RR']) { const st = node('W_' + w + suffix, root); node('W_' + w + '_spin' + suffix, st) }
  const wh = collectWheels(root)
  assert.equal(wh.length, 4, `4 roues retrouvées (suffixe « ${suffix} »)`)
  assert.equal(wh.filter(w => w.front && w.steer).length, 2, 'pivots de braquage avant retrouvés')
  assert.equal(wh.filter(w => !w.front && w.steer).length, 0, 'pas de braquage arrière')
}
assert.equal(THREE.PropertyBinding.sanitizeNodeName('W_FL.L1'), 'W_FLL1', 'three.js retire bien le point (cause du défaut)')
{ // nom déjà nettoyé, sans userData (autre chargeur)
  const root = new THREE.Group()
  for (const w of ['FL', 'FR', 'RL', 'RR']) { const st = new THREE.Group(); st.name = 'W_' + w + 'L1'; const sp = new THREE.Group(); sp.name = 'W_' + w + '_spinL1'; st.add(sp); root.add(st) }
  assert.equal(collectWheels(root).length, 4, 'nom nettoyé sans userData.name aussi retrouvé')
}
{ const root = new THREE.Group(); node('FL_spin_wheel_hub.L1', root); node('W_FLOW', root); assert.equal(collectWheels(root).length, 0, 'aucun faux positif') }

// ── 2. vrais fichiers de voitures (GLB base64 du dépôt) : 10 équipes, LOD proche
const dir = resolve(process.env.W11_ASSETS ?? fileURLToPath(new URL('../public/', import.meta.url)), 'cars')
const teams = ['alfaromeo', 'alphatauri', 'ferrari', 'haas', 'mclaren', 'mercedes', 'racingpoint', 'redbull', 'renault', 'williams']
let checked = 0
for (const t of teams) {
  const f = resolve(dir,t+'_lod1.glb')
  if (!existsSync(f)) continue
  const raw = readFileSync(f)
  const buf = raw.subarray(0,4).toString() === 'glTF' ? raw : Buffer.from(raw.toString('latin1'), 'base64')
  const js = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8')) as { nodes: { name?: string; children?: number[] }[]; scenes: { nodes: number[] }[] }
  const objs = js.nodes.map(n => { const o = new THREE.Group(); if (n.name) { o.name = THREE.PropertyBinding.sanitizeNodeName(n.name); o.userData.name = n.name } return o })
  js.nodes.forEach((n, i) => n.children?.forEach(c => objs[i].add(objs[c])))
  const root = new THREE.Group(); for (const i of js.scenes[0].nodes) root.add(objs[i])
  const wh = collectWheels(root)
  assert.equal(wh.length, 4, `${t} : 4 roues`)
  assert.equal(wh.filter(w => w.front && w.steer).length, 2, `${t} : 2 pivots de braquage avant`)
  checked++
}
if (process.env.W11_ASSETS) assert.equal(checked,teams.length,'Jeu de modèles incomplet')
console.log(checked ? `GLB : ${checked}/10 équipes, 4 roues + 2 pivots de braquage chacune` : 'GLB absents (public/cars) : test des fichiers ignoré')

// ── 3. sens du braquage visuel
const lock = W11.steerLock
assert.ok(wheelSteerAngle({ steer: 1 }) < 0, 'braquage à droite (sim +) → rotation.y négative (roues à droite)')
assert.ok(wheelSteerAngle({ steer: -1 }) > 0, 'braquage à gauche (sim −) → rotation.y positive (roues à gauche)')
assert.ok(Math.abs(wheelSteerAngle({ steer: 1 }) + lock) < 1e-9, 'pleine butée = steerLock')
assert.ok(Math.abs(wheelSteerAngle({ steer: 5 })) <= lock * 1.1 + 1e-9, 'borné')
assert.equal(wheelSteerAngle({ steer: 0.5, steerRad: 0.1 }), -0.1, "l'angle physique réel prime")
assert.equal(wheelSteerAngle({ steer: NaN }), -0, 'NaN → 0')
// symétrie : plus de « blocage » dans un seul sens
for (const s of [0.1, 0.3, 0.7, 1]) assert.ok(Math.abs(wheelSteerAngle({ steer: s }) + wheelSteerAngle({ steer: -s })) < 1e-12, `symétrique à ${s}`)
console.log('ok : roues des IA')
