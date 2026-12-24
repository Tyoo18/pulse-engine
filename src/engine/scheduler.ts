import type { EnginePreset, ExhaustBank } from "./presets";
import type { EnginePhysics } from "./physics";

export interface CombustionEvent {
  time: number;
  cylinderIndex: number;
  crankAngle: number;
  bank: ExhaustBank;
  rpm: number;
  throttle: number;
  load: number;
  isCranking: boolean;
}

const LOOKAHEAD_INTERVAL_MS = 20;
const SCHEDULE_AHEAD_SEC = 0.07;
const MAX_EVENTS_PER_TICK = 48;
const TIMING_JITTER_RATIO = 0.015;

export class FiringScheduler {
  private ctx: AudioContext;
  private physics: EnginePhysics;
  private preset: EnginePreset;
  private onCombustion: (event: CombustionEvent) => void;

  private intervalId: number | null = null;
  private nextFireTime = 0;
  private cylinderIndex = 0;
  private crankAngleDeg = 0;

  private lastScheduledTime = 0;
  private lastScheduledAngle = 0;
  private lastScheduledRpm = 0;

  constructor(
    ctx: AudioContext,
    physics: EnginePhysics,
    onCombustion: (event: CombustionEvent) => void,
  ) {
    this.ctx = ctx;
    this.physics = physics;
    this.preset = physics.preset;
    this.onCombustion = onCombustion;
  }

  setPreset(preset: EnginePreset): void {
    this.preset = preset;
    this.cylinderIndex = 0;
    this.crankAngleDeg = 0;
    this.lastScheduledAngle = 0;
  }

  start(): void {
    if (this.intervalId !== null) return;
    this.nextFireTime = this.ctx.currentTime + 0.02;
    this.lastScheduledTime = this.ctx.currentTime;
    this.intervalId = window.setInterval(
      () => this.tick(),
      LOOKAHEAD_INTERVAL_MS,
    );
  }

  stop(): void {
    if (this.intervalId === null) return;
    window.clearInterval(this.intervalId);
    this.intervalId = null;
  }

  /** Interpolated 720-degree crank angle synced to the AudioContext clock. */
  getCrankAngle(): number {
    if (this.physics.rpm < 30) return this.lastScheduledAngle;
    const elapsed = Math.max(0, this.ctx.currentTime - this.lastScheduledTime);
    const degPerSec = this.lastScheduledRpm * 6;
    return (this.lastScheduledAngle + elapsed * degPerSec) % 720;
  }

  private tick(): void {
    const now = this.ctx.currentTime;

    // Prevent event burst after background tab suspension
    if (this.nextFireTime < now - 0.05) {
      this.nextFireTime = now + 0.005;
    }

    const state = this.physics.state;
    const isActive = state === "running" || state === "starting";

    if (!isActive || this.physics.rpm < 90) {
      this.nextFireTime = now + 0.02;
      this.lastScheduledTime = now;
      this.lastScheduledRpm = 0;
      return;
    }

    let firedCount = 0;
    while (
      this.nextFireTime < now + SCHEDULE_AHEAD_SEC &&
      firedCount < MAX_EVENTS_PER_TICK
    ) {
      const rpm = Math.max(this.physics.rpm, 90);
      const intervals = this.preset.firingIntervals;
      const cylIdx = this.cylinderIndex % intervals.length;
      const intervalDeg = intervals[cylIdx];
      const bank = this.preset.cylinderBanks[cylIdx] ?? "center";
      const angle = this.preset.cylinderAngles[cylIdx] ?? this.crankAngleDeg;

      const degPerSec = rpm * 6;
      const intervalSec = intervalDeg / degPerSec;

      if (!this.physics.ignitionCut) {
        const rpmScale = Math.min(rpm / this.preset.redlineRpm, 1);
        const jitterSec =
          intervalSec *
          (Math.random() * 2 - 1) *
          TIMING_JITTER_RATIO *
          (1 - rpmScale * 0.45);
        const eventTime = Math.max(now, this.nextFireTime + jitterSec);

        this.onCombustion({
          time: eventTime,
          cylinderIndex: cylIdx,
          crankAngle: angle,
          bank,
          rpm,
          throttle: this.physics.effectiveThrottle,
          load: this.physics.load,
          isCranking: state === "starting",
        });
      }

      this.lastScheduledTime = this.nextFireTime;
      this.lastScheduledAngle = angle;
      this.lastScheduledRpm = rpm;

      this.nextFireTime += Math.max(intervalSec, 0.0012);

      this.crankAngleDeg = (this.crankAngleDeg + intervalDeg) % 720;
      this.cylinderIndex = (cylIdx + 1) % intervals.length;
      firedCount += 1;
    }
  }
}
