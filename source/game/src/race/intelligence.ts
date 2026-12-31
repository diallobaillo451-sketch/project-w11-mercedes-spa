import type { Racer, RaceSim } from './sim.ts'
import type { Comp } from './data.ts'
import { aiDifficultyTuning } from './ai-difficulty.ts'
import weights from './raceWeights.json' with { type: 'json' }

// Two logistic regressions fitted offline by tools/train_race.py. A change of
// order at consecutive crossings is a proxy for an opportunity, not a command
// to move across another car. The scores are not calibrated for game physics.
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))
const bound = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

export function duelScore(venue: string | undefined, gap: number, gain: number, fresher: number,
                          train: boolean, opening: boolean) {
  const w = weights.duel
  const offset = venue && Object.hasOwn(w.venues, venue) ? w.venues[venue as keyof typeof w.venues] : 0
  return sigmoid(w.bias + offset +
    w.gap * gap + w.close * Math.max(0, 1 - gap) + w.pace * (opening ? 0 : bound(gain, -2, 2)) +
    w.fresher * bound(fresher / 10, -2, 2) + w.train * Number(train) + w.opening * Number(opening))
}

export function serviceScore(compound: Comp, tyreLaps: number, first: boolean, lap: number, total: number) {
  const w = weights.service, age = bound(tyreLaps / total, 0, 1), progress = lap / total
  return sigmoid(w.bias + age * (w.age + w.age2 * age) + progress * (w.progress + w.progress2 * progress) +
    (first ? w.first + progress * w.firstProgress : 0) +
    (compound === 'S' ? w.soft + age * w.softAge : compound === 'H' ? w.hard + age * w.hardAge : 0))
}

function green(sim: RaceSim) {
  const c = sim.ctrl
  return sim.kind === 'race' && c.phase === 'racing' && !c.restartHold && !c.sc.active &&
    !c.vsc && !c.red && sim.wetness() <= .04
}

function clear(sim: RaceSim, r: Racer) {
  return r.mode === 'race' && !r.finished && !r.out && !r.inPit && !r.err && !r.wantPit &&
    r.tyre.c !== 'I' && r.tyre.c !== 'W' && !r.tyre.punct && !sim.ctrl.yellowAt(r.s)
}

interface Duel {
  lap: number
  front: number
  score: number
  intent: number
  acted: boolean
}

export class RaceIntelligence {
  enabled = true
  readonly stats = { duels: 0, adjusted: 0, windows: 0, earlier: 0 }
  readonly duels: (Duel | undefined)[] = []
  readonly windows: (number | undefined)[] = []
  private readonly crossings: { lap: number; stops: number; age: number; valid: boolean }[] = []

  // Called at the timing line, never during rendering. Keep only the latest
  // observation per entrant. Do not mix in cars a lap behind on the road.
  atLine(sim: RaceSim, r: Racer) {
    this.duels[r.i] = undefined
    this.windows[r.i] = undefined
    if (!this.enabled || sim.kind !== 'race' || r.laps < 1 || r.laps >= sim.laps) return
    const previous = this.crossings[r.i]
    const age = previous && previous.stops === r.stops ? previous.age + 1 : r.stops ? 1 : r.laps
    const valid = green(sim) && clear(sim, r) && (age > 1 || r.laps === 1) &&
      Number.isFinite(r.last) && r.last > 0
    this.crossings[r.i] = { lap: r.laps, stops: r.stops, age, valid }
    const skill = aiDifficultyTuning(sim.difficulty).racecraft
    if (r.player || !valid || !skill) return
    let front: Racer | undefined, gap = Infinity, nextGap = Infinity
    for (const other of sim.cars) {
      if (other === r || other.laps !== r.laps || other.dist <= r.dist) continue
      const dt = r.lapT0 - other.lapT0
      if (dt < gap) { nextGap = gap; gap = dt; front = other }
      else if (dt < nextGap) nextGap = dt
    }
    if (!front || gap < .03 || gap > 2.5 || !clear(sim, front)) return
    const leader = this.crossings[front.i]
    if (!leader?.valid || leader.lap !== r.laps || leader.stops !== front.stops) return
    const score = duelScore(sim.line.venue, gap, front.last - r.last,
      leader.age - age, nextGap - gap <= 1, r.laps === 1)
    if (!Number.isFinite(score)) return
    // Low score: stay in the tow longer. High score: prepare a pass sooner.
    // These are gameplay limits on commitment, not fitted physical constants.
    const intent = skill * bound((score - .12) / .20, -.6, 1)
    this.duels[r.i] = { lap: r.laps, front: front.i, score, intent, acted: false }
    this.stats.duels++
  }

  intent(sim: RaceSim, r: Racer, front: Racer) {
    const d = this.duels[r.i]
    if (!this.enabled || !d || d.front !== front.i) return 0
    if (d.lap !== r.laps || front.laps !== r.laps || r.dist >= front.dist ||
        !green(sim) || !clear(sim, r) || !clear(sim, front) ||
        r.stops !== this.crossings[r.i]?.stops || front.stops !== this.crossings[front.i]?.stops) {
      this.duels[r.i] = undefined
      return 0
    }
    return d.intent
  }

  applied(r: Racer) {
    const d = this.duels[r.i]
    if (d && !d.acted) { d.acted = true; this.stats.adjusted++ }
  }

  // Break near-ties against waiting a lap. The original no-stop cost,
  // compulsory compounds and safety/weather overrides remain authoritative.
  pitAllowance(sim: RaceSim, r: Racer) {
    if (!this.enabled || !sim.pit || sim.shortRace || r.player || r.laps < 1 ||
        sim.laps - r.laps < 3 || !green(sim) || !clear(sim, r) ||
        !this.crossings[r.i]?.valid || this.crossings[r.i]?.lap !== r.laps) return 0
    const skill = aiDifficultyTuning(sim.difficulty).racecraft
    if (!skill) return 0
    const p = serviceScore(r.tyre.c, this.crossings[r.i].age, r.stops === 0, r.laps, sim.laps)
    this.windows[r.i] = p
    this.stats.windows++
    return skill * bound((p - .035) * 7, 0, .55)
  }
}
