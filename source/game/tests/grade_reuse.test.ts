// Circuit changes replace the renderer, but shared materials and some
// userland clones keep their onBeforeCompile callbacks.
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { DirectWeatherGrade } from '../src/render/grade.ts'

function compile(m:THREE.Material){
  const shader={uniforms:{},fragmentShader:'#include <colorspace_fragment>'} as Parameters<typeof m.onBeforeCompile>[0]
  m.onBeforeCompile(shader,{} as THREE.WebGLRenderer)
  for(const name of ['#define W11_WEATHER58','uniform vec2 uLevels56','uniform vec4 uTones56']){
    assert.equal(shader.fragmentShader.split(name).length,2)
  }
  return shader.uniforms.uLevels56.value as THREE.Vector2
}

const paint=new THREE.MeshStandardMaterial()
const first=new DirectWeatherGrade(false)
first.patch(paint)
const levels=compile(paint)
const key=paint.customProgramCacheKey()
for(let i=0;i<18;i++){
  const next=new DirectWeatherGrade(true)
  next.patch(paint)
  next.patch(paint)
  assert.equal(paint.customProgramCacheKey(),key)
  const updated=compile(paint)
  assert.notEqual(updated,levels)
  assert(Math.abs(updated.x-1.014)<.001)
  next.update({sun:0,cloud:0,rain:1,night:0})
  assert(Math.abs(updated.x-.945)<.001)
  const clone=paint.clone()
  clone.onBeforeCompile=paint.onBeforeCompile
  const sunny=new DirectWeatherGrade(false)
  sunny.patch(clone)
  assert(Math.abs(compile(clone).x-1.046)<.001)
}
console.log('OK · single weather declaration across renderer changes and material copies')
