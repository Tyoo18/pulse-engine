import type { EnginePreset, LimiterType } from "./presets";

export type EngineState = "off" | "starting" | "running" | "stalled";
export type ShiftDirection = "up" | "down";

export interface EngineSnapshot {
  state: EngineState;
  rpm: number;
  rpmNorm: number;
  speedKmh: number;
  gear: number;
  throttle: number;
  effectiveThrottle: number;
  clutch: number;
  clutchEngagement: number;
  inBiteZone: boolean;
  brake: number;
  load: number;
  ignitionCut: boolean;
  limiterActive: boolean;
  overrunActive: boolean;
  blipActive: boolean;
  quickshiftActive: boolean;
}

const BITE_START = 0.25;
const BITE_END = 0.65;
const SUBSTEPS = 4;
const MAX_CLUTCH_TORQUE = 6800;
const BASE_PEAK_TORQUE = 5200;
const BASE_ENGINE_BRAKE = 2600;
const ROLLING_DRAG = 520;
const BRAKE_TORQUE = 28000;
const AERO_DRAG_COEFF = 0.0056;
const BLIP_DURATION_S = 0.14;
const BLIP_THROTTLE_TARGET = 0.78;
const STARTER_CRANK_TIME_S = 0.52;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function torqueCurveFactor(rpmNorm: number): number {
  const peak = 0.62;
  const dist = rpmNorm - peak;
  const curve = 1 - 0.58 * dist * dist;
  const topTaper = rpmNorm > 0.92 ? 1 - (rpmNorm - 0.92) * 1.6 : 1;
  return clamp(curve * topTaper, 0.35, 1.0);
}

function computeClutchEngagement(clutchInput: number): number {
  if (clutchInput <= BITE_START) return 1;
  if (clutchInput >= BITE_END) return 0;
  const t = (clutchInput - BITE_START) / (BITE_END - BITE_START);
  return 1 - t * t * (3 - 2 * t);
}

export class EnginePhysics {
  preset: EnginePreset;
  limiterType: LimiterType;
  quickshifter = false;

  state: EngineState = "off";
  rpm = 0;
  wheelRpm = 0;
  gear = 0;

  throttle = 0;
  clutch = 0;
  brake = 0;

  effectiveThrottle = 0;
  clutchEngagement = 1;
  load = 0;
  ignitionCut = false;
  limiterActive = false;
  overrunActive = false;

  private starterElapsed = 0;
  private limiterCutTimer = 0;
  private quickshiftCutTimer = 0;
  private blipTimer = 0;
  private idleNoisePhase = 0;
  private recentThrottlePeak = 0;
  private overrunTimer = 0;
  private onShiftCallback:
    | ((dir: ShiftDirection, gear: number) => void)
    | null = null;
  private onStallCallback: (() => void) | null = null;

  constructor(preset: EnginePreset) {
    this.preset = preset;
    this.limiterType = preset.defaultTuning.limiterType;
  }

  setOnShift(cb: ((dir: ShiftDirection, gear: number) => void) | null): void {
    this.onShiftCallback = cb;
  }

  setOnStall(cb: (() => void) | null): void {
    this.onStallCallback = cb;
  }

  setPreset(preset: EnginePreset): void {
    this.preset = preset;
    this.limiterType = preset.defaultTuning.limiterType;
    this.reset();
  }

  setLimiterType(type: LimiterType): void {
    this.limiterType = type;
  }

  setQuickshifter(enabled: boolean): void {
    this.quickshifter = enabled;
  }

  setThrottle(value: number): void {
    this.throttle = clamp(value, 0, 1);
  }

  setClutch(value: number): void {
    this.clutch = clamp(value, 0, 1);
  }

  setBrake(value: number): void {
    this.brake = clamp(value, 0, 1);
  }

  toggleIgnition(): void {
    if (this.state === "off" || this.state === "stalled") {
      this.startCranking();
    } else {
      this.state = "off";
      this.starterElapsed = 0;
      this.limiterCutTimer = 0;
      this.quickshiftCutTimer = 0;
      this.ignitionCut = false;
      this.limiterActive = false;
    }
  }

  startCranking(): void {
    if (this.state === "running") return;
    this.state = "starting";
    this.starterElapsed = 0;
    this.limiterCutTimer = 0;
    this.quickshiftCutTimer = 0;
    this.ignitionCut = false;
    this.limiterActive = false;
  }

  triggerBlip(): void {
    if (this.state !== "running") return;
    this.blipTimer = BLIP_DURATION_S;
  }

  shiftUp(): void {
    const maxGear = this.preset.gearRatios.length - 1;
    if (this.gear >= maxGear) return;
    const prevGear = this.gear;
    this.gear += 1;

    // Trigger clutchless upshift ignition cut only between forward gears under throttle
    if (
      this.quickshifter &&
      this.state === "running" &&
      prevGear >= 1 &&
      this.clutch < 0.25 &&
      this.effectiveThrottle > 0.12
    ) {
      this.quickshiftCutTimer = this.preset.quickshiftCutMs / 1000;
    }

    this.onShiftCallback?.("up", this.gear);
  }

  shiftDown(): void {
    if (this.gear <= 0) return;
    this.gear -= 1;
    this.onShiftCallback?.("down", this.gear);
  }

  reset(): void {
    this.state = "off";
    this.rpm = 0;
    this.wheelRpm = 0;
    this.gear = 0;
    this.throttle = 0;
    this.clutch = 0;
    this.brake = 0;
    this.effectiveThrottle = 0;
    this.clutchEngagement = 1;
    this.load = 0;
    this.ignitionCut = false;
    this.limiterActive = false;
    this.overrunActive = false;
    this.starterElapsed = 0;
    this.limiterCutTimer = 0;
    this.quickshiftCutTimer = 0;
    this.blipTimer = 0;
    this.recentThrottlePeak = 0;
    this.overrunTimer = 0;
  }

  getSpeedKmh(): number {
    return (this.wheelRpm * this.preset.wheelCircumferenceM * 60) / 1000;
  }

  getSnapshot(): EngineSnapshot {
    const rpmNorm = this.rpm / this.preset.redlineRpm;
    return {
      state: this.state,
      rpm: this.rpm,
      rpmNorm,
      speedKmh: this.getSpeedKmh(),
      gear: this.gear,
      throttle: this.throttle,
      effectiveThrottle: this.effectiveThrottle,
      clutch: this.clutch,
      clutchEngagement: this.clutchEngagement,
      inBiteZone: this.clutch > BITE_START && this.clutch < BITE_END,
      brake: this.brake,
      load: this.load,
      ignitionCut: this.ignitionCut,
      limiterActive: this.limiterActive,
      overrunActive: this.overrunActive,
      blipActive: this.blipTimer > 0,
      quickshiftActive: this.quickshiftCutTimer > 0,
    };
  }

  step(rawDt: number): void {
    const dt = clamp(rawDt, 0, 0.05);
    if (dt <= 0) return;

    const subDt = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) {
      this.stepOnce(subDt);
    }
  }

  private stepOnce(dt: number): void {
    const p = this.preset;
    const inertia = p.flywheelInertia;
    const vehicleInertia = p.vehicleMassFactor;
    const gearRatio = p.gearRatios[this.gear] ?? 0;
    const totalRatio = gearRatio > 0 ? gearRatio * p.finalDrive : 0;

    this.clutchEngagement = computeClutchEngagement(this.clutch);
    this.idleNoisePhase += dt * 4.2;

    if (this.blipTimer > 0) {
      this.blipTimer = Math.max(0, this.blipTimer - dt);
    }

    const blipAmount =
      this.blipTimer > 0
        ? Math.sin((this.blipTimer / BLIP_DURATION_S) * Math.PI) *
          BLIP_THROTTLE_TARGET
        : 0;
    this.effectiveThrottle = Math.max(this.throttle, blipAmount);

    // Track quick throttle closure for overrun / decel pops
    this.recentThrottlePeak = Math.max(
      this.effectiveThrottle,
      this.recentThrottlePeak - dt * 1.15,
    );
    const rpmNorm = this.rpm / p.redlineRpm;
    if (
      this.state === "running" &&
      this.effectiveThrottle < 0.06 &&
      this.recentThrottlePeak > 0.45 &&
      rpmNorm > 0.4
    ) {
      this.overrunTimer = 0.65;
    } else if (this.effectiveThrottle > 0.14 || rpmNorm < 0.3) {
      this.overrunTimer = Math.max(0, this.overrunTimer - dt * 3);
    } else {
      this.overrunTimer = Math.max(0, this.overrunTimer - dt);
    }
    this.overrunActive =
      this.state === "running" &&
      this.overrunTimer > 0 &&
      this.effectiveThrottle < 0.08;

    let engineTorque = 0;
    this.ignitionCut = false;

    if (this.state === "starting") {
      this.starterElapsed += dt;
      const compressionPulse =
        1 - 0.32 * Math.abs(Math.sin(this.starterElapsed * 14));
      engineTorque = ((p.starterRpm - this.rpm) * 9.5 + 420) * compressionPulse;

      if (this.starterElapsed >= STARTER_CRANK_TIME_S) {
        const drivetrainLoaded =
          totalRatio > 0 &&
          this.clutchEngagement > 0.45 &&
          this.getSpeedKmh() < 5;
        if (drivetrainLoaded && this.rpm < p.starterRpm * 0.6) {
          this.state = "stalled";
          this.starterElapsed = 0;
          this.onStallCallback?.();
        } else {
          this.state = "running";
          this.rpm = Math.max(this.rpm, p.idleRpm * 1.28);
        }
      }
    } else if (this.state === "running") {
      // Handle clutchless upshift quickshifter ignition cut
      if (this.quickshiftCutTimer > 0) {
        this.quickshiftCutTimer = Math.max(0, this.quickshiftCutTimer - dt);
        this.ignitionCut = true;
      }

      // Handle rev limiter ignition cut
      if (this.limiterCutTimer > 0) {
        this.limiterCutTimer = Math.max(0, this.limiterCutTimer - dt);
        this.ignitionCut = true;
        this.limiterActive = true;
      } else if (this.rpm >= p.redlineRpm) {
        const cutScale = this.limiterType === "hard" ? 1.0 : 0.55;
        this.limiterCutTimer = (p.limiterCutMs / 1000) * cutScale;
        this.ignitionCut = true;
        this.limiterActive = true;
      } else if (this.rpm < p.redlineRpm * 0.965) {
        this.limiterActive = false;
      }

      // Idle air control: holds idle smoothly when free, intentionally modest so clutch dump stalls
      const lopeWobble =
        Math.sin(this.idleNoisePhase) * 28 +
        Math.sin(this.idleNoisePhase * 2.3) * 14;
      const idleTarget = p.idleRpm + lopeWobble;
      const idleError = idleTarget - this.rpm;
      const idleControl =
        idleError > 0 && this.rpm < p.idleRpm * 1.3
          ? clamp((idleError / p.idleRpm) * 1.15, 0, 0.24)
          : 0;

      const fuelInput = Math.max(this.effectiveThrottle, idleControl);

      if (!this.ignitionCut) {
        const curve = torqueCurveFactor(rpmNorm);
        const softLimiterDamp =
          this.limiterType === "soft" && this.rpm > p.redlineRpm * 0.96
            ? 0.55
            : 1;
        engineTorque = BASE_PEAK_TORQUE * fuelInput * curve * softLimiterDamp;
      }

      const frictionDrag = 240 + BASE_ENGINE_BRAKE * clamp(rpmNorm, 0, 1.35);
      engineTorque -= frictionDrag;
    } else {
      // Off or stalled: internal friction brings crank to rest
      engineTorque = -(180 + this.rpm * 2.1);
    }

    // Apply free engine torque
    this.rpm += (engineTorque * dt) / inertia;

    // Apply wheel resistance and brakes
    let wheelResist = 0;
    if (this.wheelRpm > 0.01) {
      wheelResist =
        ROLLING_DRAG +
        AERO_DRAG_COEFF * this.wheelRpm * this.wheelRpm +
        BRAKE_TORQUE * this.brake;
      this.wheelRpm = Math.max(
        0,
        this.wheelRpm - (wheelResist * dt) / vehicleInertia,
      );
    } else {
      this.wheelRpm = 0;
    }

    // Drivetrain coupling (dry clutch impulse clamped to torque capacity)
    if (totalRatio > 0 && this.clutchEngagement > 0) {
      const wheelEngineRpm = this.wheelRpm * totalRatio;
      const slipRpm = this.rpm - wheelEngineRpm;
      const invCombinedInertia =
        1 / inertia + (totalRatio * totalRatio) / vehicleInertia;
      const impulseToLock = slipRpm / invCombinedInertia;
      const maxImpulse = MAX_CLUTCH_TORQUE * this.clutchEngagement * dt;
      const impulse = clamp(impulseToLock, -maxImpulse, maxImpulse);

      this.rpm -= impulse / inertia;
      this.wheelRpm = Math.max(
        0,
        this.wheelRpm + (impulse * totalRatio) / vehicleInertia,
      );
    }

    this.rpm = clamp(this.rpm, 0, p.maxRpm);

    // Stall check when engine drops below stall threshold while running
    if (this.state === "running" && this.rpm < p.stallRpm) {
      this.state = "stalled";
      this.ignitionCut = false;
      this.limiterActive = false;
      this.onStallCallback?.();
    }

    // Compute acoustic load (0 = coast/overrun, 1 = heavy throttle under gear load)
    const inGearLoad = totalRatio > 0 ? this.clutchEngagement : 0.35;
    const targetLoad =
      this.state === "running" && !this.ignitionCut
        ? clamp(this.effectiveThrottle * (0.55 + 0.45 * inGearLoad), 0, 1)
        : 0;
    this.load += (targetLoad - this.load) * Math.min(1, dt * 14);
  }
}
