import assert from 'node:assert/strict'
import { assessLap, assessSector, punctureGuidance, redFlagGuidance, wheelLocation } from '../src/audio/radio-intelligence.ts'

assert.equal(assessSector(1, 30.8, 31.2, 'qualifying')?.grade, 'improved')
assert.match(assessSector(1, 30.8, 31.2, 'qualifying').text, /secteur 1.*−0\.40 s/)
assert.equal(assessSector(2, 31.1, 31.0, 'practice')?.grade, 'on-target')
assert.equal(assessSector(3, 31.6, 31.0, 'race')?.grade, 'lost')
assert.equal(assessSector(0, 30, 31, 'race'), null)
assert.equal(assessSector(2, 30, Infinity, 'race'), null, 'no baseline means no fake judgement')
assert.equal(assessSector(2, NaN, 31, 'race'), null)

assert.equal(assessLap(99, 100, false, 'qualifying')?.grade, 'improved')
assert.equal(assessLap(101, 100, false, 'race')?.grade, 'lost')
assert.equal(assessLap(100.2, 100, false, 'practice')?.grade, 'steady')
assert.equal(assessLap(99, 100, true, 'qualifying')?.grade, 'personal-best')
assert.equal(assessLap(NaN, 100, false, 'race'), null)

assert.equal(wheelLocation(0), 'avant gauche')
assert.equal(wheelLocation(3), 'arrière droite')
assert.equal(wheelLocation(4), null)
assert.match(punctureGuidance('avant gauche'), /Crevaison à l’avant gauche/)
assert.match(punctureGuidance('avant gauche', true), /Roue manquante à l’avant gauche/)
assert.doesNotMatch(redFlagGuidance(true), /rentre au stand/i)
assert.doesNotMatch(redFlagGuidance(false), /rentre au stand/i)
console.log('radio intelligence OK: sectors, laps, safe red-flag and wheel guidance')
