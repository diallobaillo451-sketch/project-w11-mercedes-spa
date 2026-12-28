// Circuit changes replace the renderer, but shared materials and some
// userland clones keep their onBeforeCompile callbacks.
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { DirectWeatherGrade, stormToe } from '../src/render/grade.ts'

for(const rain of [0,.5,1]){
  let last=-1
  for(let i=0;i<=1024;i++){
    const l=i/1024, value=stormToe(l,rain)
    assert(value>last && value>=0 && value<=1)
    if(i===0 || i===1024 || rain===0)assert.equal(value,l)
    last=value
  }
}

function compile(m:THREE.Material){
  const shader={uniforms:{},fragmentShader:'#include <colorspace_fragment>'} as Parameters<typeof m.onBeforeCompile>[0]
  m.onBeforeCompile(shader,{} as THREE.WebGLRenderer)
  for(const name of ['#define W11_WEATHER58','uniform vec2 uLevels56','uniform vec4 uTones56','uniform float uRainToe79']){
    assert.equal(shader.fragmentShader.split(name).length,2)
  }
  assert(shader.uniforms.uRainToe79)
  return shader.uniforms.uLevels56.value as THREE.Vector2
}

const paint=new THREE.MeshStandardMaterial()
const first=new DirectWeatherGrade(false)
first.patch(paint)
const levels=compile(paint)
function toeUniform(m:THREE.Material){
  const shader={uniforms:{},fragmentShader:'#include <colorspace_fragment>'} as Parameters<typeof m.onBeforeCompile>[0]
  m.onBeforeCompile(shader,{} as THREE.WebGLRenderer)
  return shader.uniforms.uRainToe79
}
const rain=toeUniform(paint)
assert.equal(rain.value,0)
first.update({sun:0,cloud:0,rain:1,night:0})
assert.equal(rain.value,1)
const key=paint.customProgramCacheKey()
for(let i=0;i<18;i++){
  const next=new DirectWeatherGrade(true)
  next.patch(paint)
  next.patch(paint)
  assert.equal(paint.customProgramCacheKey(),key)
  const updated=compile(paint)
  const rebound=toeUniform(paint)
  assert.notEqual(rebound,rain)
  next.update({sun:0,cloud:0,rain:.5,night:1})
  assert.equal(rebound.value,0)
  next.update({sun:0,cloud:0,rain:0,night:1})
  assert.notEqual(updated,levels)
  assert(Math.abs(updated.x-1.014)<.001)
  next.update({sun:0,cloud:0,rain:1,night:0})
  assert.equal(rebound.value,1)
  assert(Math.abs(updated.x-.945)<.001)
  const clone=paint.clone()
  clone.onBeforeCompile=paint.onBeforeCompile
  const sunny=new DirectWeatherGrade(false)
  sunny.patch(clone)
  assert(Math.abs(compile(clone).x-1.046)<.001)
}
console.log('OK · single weather declaration across renderer changes and material copies')
