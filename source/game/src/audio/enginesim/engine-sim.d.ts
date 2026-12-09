// Types minimaux de l'API d'Engine_Sim utilisée par le jeu (voir engine-sim.js)
export interface EngineSimOptions { engine?: string; vehicle?: string; turbo?: boolean; gearing?: string; destination?: AudioNode | null; [k: string]: unknown }
export interface EngineSimState { rpm: number; gear: number; throttle: number; boost: number; [k: string]: unknown }
export class EngineSim {
  constructor(ctx: BaseAudioContext, opts?: EngineSimOptions)
  profile: { idleRpm: number; redlineRpm: number; [k: string]: unknown }
  start(): Promise<void>
  stop(): void
  dispose(): void
  connect(node: AudioNode): void
  setTurbo(on: boolean): void
  setVehicleProfile(v: unknown): void
  setThrottle(v: number): void
  setBrake(v: number): void
  setClutch(v: number): void
  setAutoShift(on: boolean): void
  setGear(n: number): boolean
  setExternalWheelSpeed(w: number | null): void
  update(dt: number): EngineSim
  getState(): EngineSimState
}
