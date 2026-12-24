import type { EnginePreset, ExhaustBank, TuningParams } from "./presets";
import type { EnginePhysics, EngineSnapshot, ShiftDirection } from "./physics";
import { FiringScheduler, type CombustionEvent } from "./scheduler";
import { createExhaustConvolverBuffer } from "./exhaustIr";
import { isHarleyVtwinPreset, type ResolvedVtwinProfile } from "./vtwinBuild";
import combustionProcessorCode from "./worklet/combustionProcessor.js?raw";

export type AudioEngineMode = "pending" | "worklet" | "fallback";

const MAX_HEADER_DELAY_SEC = 0.025;
const NOISE_BUFFER_SEC = 2.0;
const WAVE_SHAPER_SAMPLES = 1024;
const COMB_MAX_DELAY_SEC = 0.03;
const COMB_MIN_DELAY_SEC = 0.004;
const COMB_MAX_EFFECTIVE_SEC = 0.014;
const WORKLET_PROCESSOR_NAME = "pulse-combustion-processor";
const IR_REBUILD_MIN_DELTA = 0.08;
const IR_REBUILD_DEBOUNCE_MS = 120;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function createNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  // Mild pink-weighted white noise keeps exhaust rasp and airbox roar natural
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    const pink = (b0 + b1 + b2 + white * 0.18) * 1.6;
    data[i] = clamp(white * 0.45 + pink * 0.55, -1, 1);
  }
  return buffer;
}

function buildExhaustShaperCurve(roughness: number) {
  const curve = new Float32Array(WAVE_SHAPER_SAMPLES);
  const drive = 1.2 + clamp(roughness, 0, 1) * 5.8;
  // Slight asymmetric bias adds even harmonics for throatier exhaust grit
  const bias = 0.08 + clamp(roughness, 0, 1) * 0.18;
  const biasOut = Math.tanh(bias * drive);
  const norm = Math.max(
    Math.abs(Math.tanh((1 + bias) * drive) - biasOut),
    0.25,
  );

  for (let i = 0; i < WAVE_SHAPER_SAMPLES; i++) {
    const x = (i * 2) / (WAVE_SHAPER_SAMPLES - 1) - 1;
    curve[i] = (Math.tanh((x + bias) * drive) - biasOut) / norm;
  }
  return curve;
}

export class PulseAudioEngine {
  private physics: EnginePhysics;
  private tuning: TuningParams;
  private muted = false;

  private ctx: AudioContext | null = null;
  private scheduler: FiringScheduler | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private bankGains: Record<ExhaustBank, GainNode> | null = null;
  private rightDelay: DelayNode | null = null;
  private centerDelay: DelayNode | null = null;

  private exhaustLowpass: BiquadFilterNode | null = null;
  private exhaustBodyPeak: BiquadFilterNode | null = null;
  private exhaustShaper: WaveShaperNode | null = null;
  private exhaustPostFilter: BiquadFilterNode | null = null;

  private masterLimiter: DynamicsCompressorNode | null = null;
  private exhaustBassShelf: BiquadFilterNode | null = null;
  private combDelay: DelayNode | null = null;
  private combFeedback: GainNode | null = null;
  private combWetGain: GainNode | null = null;

  private whineOsc: OscillatorNode | null = null;
  private whineFilter: BiquadFilterNode | null = null;
  private whineGain: GainNode | null = null;

  private intakeSource: AudioBufferSourceNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;

  private mechanicalSource: AudioBufferSourceNode | null = null;
  private mechanicalFilter: BiquadFilterNode | null = null;
  private mechanicalGain: GainNode | null = null;

  private starterOsc: OscillatorNode | null = null;
  private starterFilter: BiquadFilterNode | null = null;
  private starterGain: GainNode | null = null;

  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private cylinderTrim: number[] = [0.97, 1.03, 0.99, 1.02];
  private cylinderPitchTrim: number[] = [0.985, 1.015, 0.992, 1.008];
  private overrunCooldown = 0;
  private wasQuickshifting = false;
  private lastUpdateCtxTime = 0;
  private disposed = false;

  private engineMode: AudioEngineMode = "pending";
  private useWorklet = false;
  private workletNode: AudioWorkletNode | null = null;
  private bankSplitter: ChannelSplitterNode | null = null;
  private workletInitPromise: Promise<void> | null = null;
  private workletAngle = 0;
  private workletRpm = 0;
  private workletTelemetryTime = 0;
  private lastPostedIdleRpm = -1;
  private onModeChange: ((mode: AudioEngineMode) => void) | null = null;

  private exhaustConvolver: ConvolverNode | null = null;
  private lastIrTone = -1;
  private irRebuildTimer: number | null = null;

  private vtwinProfile: ResolvedVtwinProfile | null = null;
  private leftPan: StereoPannerNode | null = null;
  private rightPan: StereoPannerNode | null = null;
  private exhaustBarkPeak: BiquadFilterNode | null = null;
  private exhaustIrWetGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneGain: GainNode | null = null;

  constructor(physics: EnginePhysics, initialTuning: TuningParams) {
    this.physics = physics;
    this.tuning = { ...initialTuning };
  }

  get isReady(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  getEngineMode(): AudioEngineMode {
    return this.engineMode;
  }

  setOnModeChange(cb: ((mode: AudioEngineMode) => void) | null): void {
    this.onModeChange = cb;
  }

  getCrankAngle(): number {
    if (this.useWorklet && this.ctx) {
      if (this.physics.rpm < 30) return this.workletAngle;
      const elapsed = Math.max(
        0,
        this.ctx.currentTime - this.workletTelemetryTime,
      );
      return (this.workletAngle + elapsed * this.workletRpm * 6) % 720;
    }
    return this.scheduler ? this.scheduler.getCrankAngle() : 0;
  }

  resetCycle(): void {
    this.workletAngle = 0;
    this.workletRpm = 0;
    this.wasQuickshifting = false;
    this.workletNode?.port.postMessage({ type: "reset" });
    this.scheduler?.setPreset(this.physics.preset);
  }

  async ensureStarted(): Promise<boolean> {
    if (this.disposed) return false;
    if (!this.ctx) {
      this.initGraph();
    }
    const ctx = this.ctx;
    if (!ctx || this.disposed) return false;

    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    if (this.disposed) return false;

    await this.initWorklet();
    if (this.disposed) return false;

    if (!this.useWorklet) {
      this.scheduler?.start();
    }

    this.lastUpdateCtxTime = ctx.currentTime;
    return ctx.state === "running";
  }

  setPreset(preset: EnginePreset): void {
    this.scheduler?.setPreset(preset);
    this.postPresetToWorklet(preset);
    if (!isHarleyVtwinPreset(preset.id)) {
      this.vtwinProfile = null;
    }
    this.postBuildToWorklet();
    this.workletAngle = 0;
    this.workletRpm = 0;
    this.physics.setLimiterType(this.tuning.limiterType);
    // Subtle deterministic per-cylinder offset so hits do not sound identical
    this.cylinderTrim = Array.from(
      { length: preset.cylinders },
      (_, i) => 0.95 + ((i * 37) % 11) * 0.01,
    );
    this.cylinderPitchTrim = Array.from(
      { length: preset.cylinders },
      (_, i) => 0.982 + ((i * 19) % 7) * 0.006,
    );
    this.applyTuningNodes();
  }

  setVtwinProfile(profile: ResolvedVtwinProfile | null): void {
    this.vtwinProfile = profile;
    this.postBuildToWorklet();
    this.applyTuningNodes();
  }

  setTuning(next: TuningParams): void {
    this.tuning = { ...next };
    this.physics.setLimiterType(this.tuning.limiterType);
    this.applyTuningNodes();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const target = this.muted ? 0 : this.tuning.masterVolume * 0.85;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.025);
    }
  }

  playShiftClack(_direction: ShiftDirection, gear: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted)
      return;
    if (this.ctx.state !== "running") return;

    const now = this.ctx.currentTime;
    const isIntoFirst = gear === 1;

    // Metallic clunk body
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "triangle";
    const startFreq = isIntoFirst ? 170 : 210;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.045);
    oscGain.gain.setValueAtTime(isIntoFirst ? 0.24 : 0.14, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    // Mechanical latch snap
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = isIntoFirst ? 1350 : 1850;
    filter.Q.value = 3.2;
    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(isIntoFirst ? 0.16 : 0.09, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(oscGain).connect(this.masterGain);
    noise.connect(filter).connect(noiseGain).connect(this.masterGain);

    const offset = Math.random() * (NOISE_BUFFER_SEC - 0.1);
    osc.start(now);
    osc.stop(now + 0.065);
    noise.start(now, offset, 0.04);
  }

  playStallThud(): void {
    if (!this.ctx || !this.exhaustLowpass || this.muted) return;
    if (this.ctx.state !== "running") return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(76, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.16);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(gain).connect(this.exhaustLowpass);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  update(snapshot: EngineSnapshot): void {
    if (!this.ctx || this.ctx.state !== "running") return;

    const now = this.ctx.currentTime;
    const dt = clamp(now - this.lastUpdateCtxTime, 0, 0.05);
    this.lastUpdateCtxTime = now;

    const rpmNorm = clamp(snapshot.rpmNorm, 0, 1.15);
    const tone = this.tuning.exhaustTone;
    const bus = this.getExhaustBusTuning();
    const isRunning = snapshot.state === "running";
    const isStarting = snapshot.state === "starting";

    if (this.useWorklet && this.workletNode) {
      const params = this.workletNode.parameters;
      const activeCode = isRunning ? 2 : isStarting ? 1 : 0;
      params.get("rpm")?.setValueAtTime(snapshot.rpm, now);
      params.get("throttle")?.setValueAtTime(snapshot.effectiveThrottle, now);
      params.get("load")?.setValueAtTime(snapshot.load, now);
      params.get("tone")?.setTargetAtTime(tone, now, 0.02);
      params
        .get("roughness")
        ?.setTargetAtTime(this.tuning.exhaustRoughness, now, 0.02);
      params.get("idleLope")?.setTargetAtTime(this.tuning.idleLope, now, 0.02);
      params.get("active")?.setValueAtTime(activeCode, now);
      params.get("cut")?.setValueAtTime(snapshot.ignitionCut ? 1 : 0, now);
    }

    // Dynamic exhaust filtering follows load and RPM so high-throttle sounds open and bright
    if (this.exhaustLowpass && this.exhaustBodyPeak && this.exhaustPostFilter) {
      const lpBase = 420 + bus.tone * 780;
      const lpFreq = clamp(
        lpBase +
          rpmNorm * 2100 +
          snapshot.load * 1400 +
          snapshot.effectiveThrottle * 900,
        360,
        6200,
      );
      this.exhaustLowpass.frequency.setTargetAtTime(lpFreq, now, 0.025);

      const bodyFreq = clamp(82 + bus.tone * 115 + rpmNorm * 145, 76, 560);
      this.exhaustBodyPeak.frequency.setTargetAtTime(bodyFreq, now, 0.04);
      this.exhaustBodyPeak.gain.setTargetAtTime(
        4.5 + (1 - bus.tone) * 4.5,
        now,
        0.04,
      );

      const postFreq = clamp(
        2600 +
          bus.tone * 2200 +
          rpmNorm * 1600 +
          snapshot.effectiveThrottle * 900,
        2200,
        7200,
      );
      this.exhaustPostFilter.frequency.setTargetAtTime(postFreq, now, 0.03);
    }

    if (this.exhaustBarkPeak) {
      const eb = this.vtwinProfile?.exhaustBus;
      if (eb) {
        this.exhaustBarkPeak.frequency.setTargetAtTime(
          eb.barkFreqHz,
          now,
          0.035,
        );
        const barkDb =
          (eb.barkBoost - 0.8) *
          11 *
          (0.55 + 0.45 * Math.max(snapshot.effectiveThrottle, snapshot.load));
        this.exhaustBarkPeak.gain.setTargetAtTime(
          clamp(barkDb, -2, 7.5),
          now,
          0.03,
        );
      } else {
        this.exhaustBarkPeak.gain.setTargetAtTime(0, now, 0.04);
      }
    }

    if (this.exhaustBassShelf) {
      const bassDb = -5 + bus.bass * 14;
      this.exhaustBassShelf.gain.setTargetAtTime(bassDb, now, 0.035);
    }

    if (this.combDelay && this.combFeedback && this.combWetGain) {
      const basePipeSec = this.vtwinProfile
        ? this.vtwinProfile.exhaustBus.pipeLengthMs / 1000
        : 0.0125 - bus.tone * 0.0072;
      const delayTarget = clamp(
        basePipeSec - rpmNorm * 0.0014,
        COMB_MIN_DELAY_SEC,
        COMB_MAX_EFFECTIVE_SEC,
      );
      this.combDelay.delayTime.setTargetAtTime(delayTarget, now, 0.06);
      const fbTarget = 0.22 + (1 - bus.tone) * 0.14 + bus.roughness * 0.08;
      this.combFeedback.gain.setTargetAtTime(
        clamp(fbTarget, 0.15, 0.46),
        now,
        0.05,
      );
      const wetBase = this.vtwinProfile
        ? this.vtwinProfile.exhaustBus.combWet
        : 0.14 + (1 - bus.tone) * 0.08;
      const wetTarget = wetBase + snapshot.load * 0.06;
      this.combWetGain.gain.setTargetAtTime(
        clamp(wetTarget, 0.08, 0.42),
        now,
        0.05,
      );
    }

    if (this.exhaustIrWetGain) {
      const irWet = this.vtwinProfile
        ? this.vtwinProfile.exhaustBus.irWet
        : 0.22;
      this.exhaustIrWetGain.gain.setTargetAtTime(irWet, now, 0.05);
    }

    if (this.leftPan && this.rightPan) {
      const spread = this.vtwinProfile
        ? 0.46 * (1 - this.vtwinProfile.exhaustBus.collectorBlend)
        : 0.14;
      this.leftPan.pan.setTargetAtTime(-spread, now, 0.05);
      this.rightPan.pan.setTargetAtTime(spread, now, 0.05);
    }

    if (this.droneOsc && this.droneFilter && this.droneGain) {
      const droneFactor = this.vtwinProfile?.exhaustBus.droneLevel ?? 0;
      const droneFreq = clamp((snapshot.rpm / 60) * 1.95, 36, 220);
      this.droneOsc.frequency.setTargetAtTime(droneFreq, now, 0.04);
      this.droneFilter.frequency.setTargetAtTime(
        clamp(droneFreq * 1.8, 95, 360),
        now,
        0.04,
      );

      const droneStart = this.physics.getEffectiveIdleRpm() * 1.2;
      const droneBand = Math.max(900, this.physics.preset.redlineRpm * 0.25);
      const rpmLift = clamp((snapshot.rpm - droneStart) / droneBand, 0, 1);
      const droneTarget =
        isRunning && !snapshot.ignitionCut && droneFactor > 0.01
          ? droneFactor * rpmLift * (0.045 + snapshot.load * 0.075)
          : 0;
      this.droneGain.gain.setTargetAtTime(droneTarget, now, 0.05);
    }

    // Airbox intake roar scales mainly with throttle opening and RPM
    if (this.intakeFilter && this.intakeGain) {
      const intakeFreq = clamp(
        320 + rpmNorm * 1150 + snapshot.effectiveThrottle * 480,
        260,
        2400,
      );
      this.intakeFilter.frequency.setTargetAtTime(intakeFreq, now, 0.035);

      const intakeLevel =
        isRunning && !snapshot.ignitionCut
          ? this.tuning.intakeVolume *
            (0.015 + snapshot.effectiveThrottle * 0.24) *
            (0.35 + rpmNorm * 0.75)
          : 0;
      this.intakeGain.gain.setTargetAtTime(intakeLevel, now, 0.03);
    }

    // Subtle mechanical/exhaust wind bed so engine never drops into dead silence
    if (this.mechanicalFilter && this.mechanicalGain) {
      const mechFreq = clamp(650 + rpmNorm * 1900, 500, 3200);
      this.mechanicalFilter.frequency.setTargetAtTime(mechFreq, now, 0.05);
      const mechLevel = isRunning || isStarting ? 0.01 + rpmNorm * 0.055 : 0;
      this.mechanicalGain.gain.setTargetAtTime(mechLevel, now, 0.04);
    }

    // Electric starter motor whine during cranking
    if (this.starterOsc && this.starterFilter && this.starterGain) {
      const wobble = Math.sin(now * 28) * 18;
      this.starterOsc.frequency.setTargetAtTime(
        195 + snapshot.rpm * 0.22 + wobble,
        now,
        0.02,
      );
      this.starterFilter.frequency.setTargetAtTime(
        520 + snapshot.rpm * 0.5,
        now,
        0.03,
      );
      this.starterGain.gain.setTargetAtTime(isStarting ? 0.065 : 0, now, 0.02);
    }

    // Transmission whine scales with wheel speed when moving in gear
    if (this.whineOsc && this.whineFilter && this.whineGain) {
      const speed = snapshot.speedKmh;
      const engaged =
        snapshot.gear > 0 && snapshot.clutchEngagement > 0.15 && speed > 2;
      const gearRatio = this.physics.preset.gearRatios[snapshot.gear] ?? 0;
      const whineFreq = clamp(240 + speed * 6.8 + gearRatio * 36, 220, 2200);
      this.whineOsc.frequency.setTargetAtTime(whineFreq, now, 0.04);
      this.whineFilter.frequency.setTargetAtTime(whineFreq * 1.05, now, 0.04);
      const speedScale = clamp((speed - 2) / 95, 0, 1);
      const whineTarget = engaged
        ? speedScale *
          (0.008 + snapshot.load * 0.018) *
          (0.45 + 0.55 * snapshot.clutchEngagement)
        : 0;
      this.whineGain.gain.setTargetAtTime(whineTarget, now, 0.04);
    }

    // Brief exhaust pop right as spark returns from a quickshift cut
    if (
      this.wasQuickshifting &&
      !snapshot.quickshiftActive &&
      isRunning &&
      !this.muted
    ) {
      this.triggerOverrunPop(now, Math.max(rpmNorm, 0.55));
    }
    this.wasQuickshifting = snapshot.quickshiftActive;

    // Randomized exhaust overrun pops after sharp throttle closure
    if (
      this.tuning.decelPop &&
      snapshot.overrunActive &&
      !snapshot.ignitionCut &&
      !this.muted
    ) {
      this.overrunCooldown -= dt;
      if (this.overrunCooldown <= 0) {
        this.triggerOverrunPop(now, rpmNorm);
        this.overrunCooldown = 0.065 + Math.random() * 0.14;
      }
    } else {
      this.overrunCooldown = 0.03;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.scheduler?.stop();
    this.scheduler = null;

    if (this.irRebuildTimer !== null) {
      window.clearTimeout(this.irRebuildTimer);
      this.irRebuildTimer = null;
    }

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    this.bankSplitter?.disconnect();
    this.bankSplitter = null;
    this.leftPan?.disconnect();
    this.leftPan = null;
    this.rightPan?.disconnect();
    this.rightPan = null;
    this.exhaustBarkPeak = null;
    this.exhaustIrWetGain = null;
    this.droneFilter = null;
    this.droneGain = null;
    this.vtwinProfile = null;

    this.exhaustConvolver?.disconnect();
    this.exhaustConvolver = null;
    this.onModeChange = null;
    this.workletInitPromise = null;
    this.useWorklet = false;

    try {
      this.intakeSource?.stop();
      this.mechanicalSource?.stop();
      this.starterOsc?.stop();
      this.whineOsc?.stop();
      this.droneOsc?.stop();
    } catch {
      // Ignore already-stopped nodes during teardown
    }

    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }

    this.bankGains = null;
    this.rightDelay = null;
    this.centerDelay = null;
    this.exhaustLowpass = null;
    this.exhaustBodyPeak = null;
    this.exhaustShaper = null;
    this.exhaustPostFilter = null;
    this.masterLimiter = null;
    this.exhaustBassShelf = null;
    this.combDelay = null;
    this.combFeedback = null;
    this.combWetGain = null;
    this.whineOsc = null;
    this.whineFilter = null;
    this.whineGain = null;
    this.intakeSource = null;
    this.intakeFilter = null;
    this.intakeGain = null;
    this.mechanicalSource = null;
    this.mechanicalFilter = null;
    this.mechanicalGain = null;
    this.starterOsc = null;
    this.starterFilter = null;
    this.starterGain = null;
    this.masterGain = null;
    this.analyser = null;
  }

  private initGraph(): void {
    const AudioCtor = window.AudioContext;
    if (!AudioCtor) return;

    const ctx = new AudioCtor({ latencyHint: "interactive" });
    this.ctx = ctx;
    this.noiseBuffer = createNoiseBuffer(ctx, NOISE_BUFFER_SEC);

    // Master bus: brickwall limiter -> volume -> analyser -> destination
    const masterLimiter = ctx.createDynamicsCompressor();
    masterLimiter.threshold.value = -3;
    masterLimiter.knee.value = 6;
    masterLimiter.ratio.value = 16;
    masterLimiter.attack.value = 0.002;
    masterLimiter.release.value = 0.09;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.tuning.masterVolume * 0.85;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;

    masterLimiter.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    this.masterGain = masterGain;
    this.analyser = analyser;
    this.masterLimiter = masterLimiter;

    // Exhaust chain
    const exhaustLowpass = ctx.createBiquadFilter();
    exhaustLowpass.type = "lowpass";
    exhaustLowpass.Q.value = 1.4;
    exhaustLowpass.frequency.value = 950;

    const exhaustBodyPeak = ctx.createBiquadFilter();
    exhaustBodyPeak.type = "peaking";
    exhaustBodyPeak.Q.value = 1.6;
    exhaustBodyPeak.frequency.value = 160;
    exhaustBodyPeak.gain.value = 4.5;

    const exhaustBarkPeak = ctx.createBiquadFilter();
    exhaustBarkPeak.type = "peaking";
    exhaustBarkPeak.Q.value = 1.4;
    exhaustBarkPeak.frequency.value = 1000;
    exhaustBarkPeak.gain.value = 0;

    const exhaustShaper = ctx.createWaveShaper();
    exhaustShaper.curve = buildExhaustShaperCurve(this.tuning.exhaustRoughness);
    exhaustShaper.oversample = "2x";

    const exhaustPostFilter = ctx.createBiquadFilter();
    exhaustPostFilter.type = "lowpass";
    exhaustPostFilter.Q.value = 0.8;
    exhaustPostFilter.frequency.value = 3400;

    const exhaustGain = ctx.createGain();
    exhaustGain.gain.value = 0.78;

    const exhaustBassShelf = ctx.createBiquadFilter();
    exhaustBassShelf.type = "lowshelf";
    exhaustBassShelf.frequency.value = 110;
    exhaustBassShelf.gain.value =
      -5 + clamp(this.tuning.exhaustBass, 0, 1) * 14;

    exhaustLowpass.connect(exhaustBassShelf);
    exhaustBassShelf.connect(exhaustBodyPeak);
    exhaustBodyPeak.connect(exhaustBarkPeak);
    exhaustBarkPeak.connect(exhaustShaper);
    exhaustShaper.connect(exhaustPostFilter);
    exhaustPostFilter.connect(exhaustGain);
    exhaustGain.connect(masterLimiter);

    this.exhaustBarkPeak = exhaustBarkPeak;

    // Subtle damped comb resonator for tubular exhaust pipe character
    const combDelay = ctx.createDelay(COMB_MAX_DELAY_SEC);
    combDelay.delayTime.value = 0.008;
    const combDampFilter = ctx.createBiquadFilter();
    combDampFilter.type = "lowpass";
    combDampFilter.frequency.value = 2400;
    const combFeedback = ctx.createGain();
    combFeedback.gain.value = 0.28;
    const combWetGain = ctx.createGain();
    combWetGain.gain.value = 0.18;

    exhaustPostFilter.connect(combDelay);
    combDelay.connect(combDampFilter);
    combDampFilter.connect(combFeedback);
    combFeedback.connect(combDelay);
    combDampFilter.connect(combWetGain);
    combWetGain.connect(exhaustGain);

    // Procedural stereo IR for exhaust tube and early asphalt reflections
    const exhaustConvolver = ctx.createConvolver();
    exhaustConvolver.normalize = false;
    exhaustConvolver.buffer = createExhaustConvolverBuffer(
      ctx,
      this.tuning.exhaustTone,
    );
    const exhaustIrWetGain = ctx.createGain();
    exhaustIrWetGain.gain.value = 0.22;

    exhaustPostFilter.connect(exhaustConvolver);
    exhaustConvolver.connect(exhaustIrWetGain);
    exhaustIrWetGain.connect(exhaustGain);

    this.exhaustConvolver = exhaustConvolver;
    this.exhaustIrWetGain = exhaustIrWetGain;
    this.lastIrTone = this.tuning.exhaustTone;

    this.exhaustLowpass = exhaustLowpass;
    this.exhaustBassShelf = exhaustBassShelf;
    this.exhaustBodyPeak = exhaustBodyPeak;
    this.exhaustShaper = exhaustShaper;
    this.exhaustPostFilter = exhaustPostFilter;
    this.combDelay = combDelay;
    this.combFeedback = combFeedback;
    this.combWetGain = combWetGain;

    // Separate bank gains + unequal header delay nodes
    const leftBankGain = ctx.createGain();
    const rightBankGain = ctx.createGain();
    const centerBankGain = ctx.createGain();

    const rightDelay = ctx.createDelay(MAX_HEADER_DELAY_SEC);
    const centerDelay = ctx.createDelay(MAX_HEADER_DELAY_SEC);

    const leftPan = ctx.createStereoPanner();
    const rightPan = ctx.createStereoPanner();
    const initialSpread = this.vtwinProfile
      ? 0.46 * (1 - this.vtwinProfile.exhaustBus.collectorBlend)
      : 0.14;
    leftPan.pan.value = -initialSpread;
    rightPan.pan.value = initialSpread;

    leftBankGain.connect(leftPan).connect(exhaustLowpass);
    rightBankGain.connect(rightDelay).connect(rightPan).connect(exhaustLowpass);
    centerBankGain.connect(centerDelay).connect(exhaustLowpass);

    this.leftPan = leftPan;
    this.rightPan = rightPan;

    this.bankGains = {
      left: leftBankGain,
      right: rightBankGain,
      center: centerBankGain,
    };
    this.rightDelay = rightDelay;
    this.centerDelay = centerDelay;

    // Continuous intake noise
    const intakeSource = ctx.createBufferSource();
    intakeSource.buffer = this.noiseBuffer;
    intakeSource.loop = true;
    const intakeFilter = ctx.createBiquadFilter();
    intakeFilter.type = "bandpass";
    intakeFilter.Q.value = 1.1;
    intakeFilter.frequency.value = 600;
    const intakeGain = ctx.createGain();
    intakeGain.gain.value = 0;
    intakeSource
      .connect(intakeFilter)
      .connect(intakeGain)
      .connect(masterLimiter);
    intakeSource.start();

    this.intakeSource = intakeSource;
    this.intakeFilter = intakeFilter;
    this.intakeGain = intakeGain;

    // Subtle mechanical/valvetrain bed
    const mechanicalSource = ctx.createBufferSource();
    mechanicalSource.buffer = this.noiseBuffer;
    mechanicalSource.loop = true;
    const mechanicalFilter = ctx.createBiquadFilter();
    mechanicalFilter.type = "bandpass";
    mechanicalFilter.Q.value = 2.6;
    mechanicalFilter.frequency.value = 1100;
    const mechanicalGain = ctx.createGain();
    mechanicalGain.gain.value = 0;
    mechanicalSource
      .connect(mechanicalFilter)
      .connect(mechanicalGain)
      .connect(masterLimiter);
    mechanicalSource.start();

    this.mechanicalSource = mechanicalSource;
    this.mechanicalFilter = mechanicalFilter;
    this.mechanicalGain = mechanicalGain;

    // Starter motor voice
    const starterOsc = ctx.createOscillator();
    starterOsc.type = "sawtooth";
    starterOsc.frequency.value = 220;
    const starterFilter = ctx.createBiquadFilter();
    starterFilter.type = "bandpass";
    starterFilter.Q.value = 1.8;
    starterFilter.frequency.value = 620;
    const starterGain = ctx.createGain();
    starterGain.gain.value = 0;
    starterOsc
      .connect(starterFilter)
      .connect(starterGain)
      .connect(masterLimiter);
    starterOsc.start();

    this.starterOsc = starterOsc;
    this.starterFilter = starterFilter;
    this.starterGain = starterGain;

    // Subtle straight-cut transmission gear whine
    const whineOsc = ctx.createOscillator();
    whineOsc.type = "triangle";
    whineOsc.frequency.value = 320;
    const whineFilter = ctx.createBiquadFilter();
    whineFilter.type = "bandpass";
    whineFilter.Q.value = 2.8;
    whineFilter.frequency.value = 340;
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0;
    whineOsc.connect(whineFilter).connect(whineGain).connect(masterLimiter);
    whineOsc.start();

    this.whineOsc = whineOsc;
    this.whineFilter = whineFilter;
    this.whineGain = whineGain;

    // Low-end cruising drone (prominent on 2-into-1 collectors like S&S)
    const droneOsc = ctx.createOscillator();
    droneOsc.type = "sawtooth";
    droneOsc.frequency.value = 72;
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.Q.value = 2.6;
    droneFilter.frequency.value = 150;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0;
    droneOsc.connect(droneFilter).connect(droneGain).connect(masterLimiter);
    droneOsc.start();

    this.droneOsc = droneOsc;
    this.droneFilter = droneFilter;
    this.droneGain = droneGain;

    this.setPreset(this.physics.preset);
  }

  private applyTuningNodes(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getExhaustBusTuning();

    if (this.exhaustShaper) {
      this.exhaustShaper.curve = buildExhaustShaperCurve(bus.roughness);
    }
    if (this.exhaustBassShelf) {
      const bassDb = -5 + bus.bass * 14;
      this.exhaustBassShelf.gain.setTargetAtTime(bassDb, now, 0.03);
    }
    if (this.leftPan && this.rightPan) {
      const spread = this.vtwinProfile
        ? 0.46 * (1 - this.vtwinProfile.exhaustBus.collectorBlend)
        : 0.14;
      this.leftPan.pan.setTargetAtTime(-spread, now, 0.04);
      this.rightPan.pan.setTargetAtTime(spread, now, 0.04);
    }
    if (this.rightDelay && this.centerDelay) {
      const delaySec = clamp(
        this.tuning.headerDelayMs / 1000,
        0,
        MAX_HEADER_DELAY_SEC,
      );
      this.rightDelay.delayTime.setTargetAtTime(delaySec, now, 0.025);
      this.centerDelay.delayTime.setTargetAtTime(delaySec * 0.5, now, 0.025);
    }
    if (this.masterGain) {
      const target = this.muted ? 0 : this.tuning.masterVolume * 0.85;
      this.masterGain.gain.setTargetAtTime(target, now, 0.025);
    }

    this.scheduleIrRebuild(bus.tone);
    this.postIdleRpmToWorklet(
      this.physics.preset.idleRpm * this.tuning.idleRpmScale,
    );
  }

  private triggerCombustion(event: CombustionEvent): void {
    if (!this.ctx || !this.bankGains || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const targetBank = this.bankGains[event.bank];
    const preset = this.physics.preset;
    const t = event.time;
    const rpmNorm = clamp(event.rpm / preset.redlineRpm, 0.05, 1.2);
    const bus = this.getExhaustBusTuning();
    const tone = bus.tone;

    const cylGainTrim = this.cylinderTrim[event.cylinderIndex] ?? 1;
    const cylPitchTrim = this.cylinderPitchTrim[event.cylinderIndex] ?? 1;

    const effectiveIdleRpm = preset.idleRpm * this.tuning.idleRpmScale;
    const nearIdle = clamp(
      1 -
        Math.max(0, event.rpm - effectiveIdleRpm) /
          Math.max(1150, preset.redlineRpm * 0.28),
      0,
      1,
    );
    const lopeJitter =
      nearIdle *
        this.tuning.idleLope *
        (event.cylinderIndex === 0 ? 0.16 : -0.14) +
      nearIdle * this.tuning.idleLope * (Math.random() - 0.5) * 0.22;

    const crankScale = event.isCranking ? 0.42 : 1.0;
    const loadScale = 0.48 + event.load * 0.62;
    const cylCountScale = 1 / Math.sqrt(preset.cylinders);
    const hitGain = clamp(
      (0.52 + lopeJitter) *
        cylGainTrim *
        loadScale *
        crankScale *
        cylCountScale,
      0.08,
      0.95,
    );

    // Keep stroke decay tighter at high RPM so pulses stay articulate
    const avgIntervalSec =
      720 / preset.cylinders / Math.max(event.rpm * 6, 600);
    const spacingRatio =
      preset.cylinders <= 2
        ? 0.68 + event.load * 0.24
        : 0.95 + event.load * 0.35;
    const strokeDuration = clamp(
      Math.min(0.092 - rpmNorm * 0.056, avgIntervalSec * spacingRatio),
      0.019,
      0.088,
    );

    // Low-end exhaust pressure pulse
    const bodyOsc = ctx.createOscillator();
    const bodyEnv = ctx.createGain();
    bodyOsc.type = tone > 0.55 ? "sawtooth" : "triangle";

    const baseStartFreq =
      (74 + tone * 88 + rpmNorm * 92 + event.throttle * 26) * cylPitchTrim;
    const endFreq = clamp(baseStartFreq * 0.44, 34, 190);

    bodyOsc.frequency.setValueAtTime(baseStartFreq, t);
    bodyOsc.frequency.exponentialRampToValueAtTime(endFreq, t + strokeDuration);

    bodyEnv.gain.setValueAtTime(0.0001, t);
    bodyEnv.gain.linearRampToValueAtTime(
      hitGain * (0.95 + (1 - tone) * 0.28),
      t + 0.0028,
    );
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, t + strokeDuration);

    bodyOsc.connect(bodyEnv).connect(targetBank);
    bodyOsc.start(t);
    bodyOsc.stop(t + strokeDuration + 0.008);

    // Exhaust gas burst / crack noise
    const barkSrc = ctx.createBufferSource();
    barkSrc.buffer = this.noiseBuffer;

    const barkFilter = ctx.createBiquadFilter();
    barkFilter.type = "bandpass";
    barkFilter.Q.value = 1.9 + (1 - tone) * 1.4;
    barkFilter.frequency.setValueAtTime(
      clamp(
        (230 + tone * 580 + rpmNorm * 760 + event.load * 280) * cylPitchTrim,
        180,
        3200,
      ),
      t,
    );

    const barkDur = clamp(strokeDuration * 0.72, 0.016, 0.1);
    const barkEnv = ctx.createGain();
    barkEnv.gain.setValueAtTime(0.0001, t);
    barkEnv.gain.linearRampToValueAtTime(
      hitGain * (0.45 + bus.roughness * 0.5),
      t + 0.0022,
    );
    barkEnv.gain.exponentialRampToValueAtTime(0.0001, t + barkDur);

    barkSrc.connect(barkFilter).connect(barkEnv).connect(targetBank);
    const offset = Math.random() * (NOISE_BUFFER_SEC - barkDur - 0.05);
    barkSrc.start(t, offset, barkDur + 0.01);

    // Subtle valvetrain / timing chain tick only at low RPM to avoid high-RPM node pressure
    if (
      !event.isCranking &&
      event.rpm < effectiveIdleRpm * 2.1 &&
      event.load < 0.45 &&
      this.masterLimiter
    ) {
      const tickDur = 0.008;
      const tickSrc = ctx.createBufferSource();
      tickSrc.buffer = this.noiseBuffer;

      const tickFilter = ctx.createBiquadFilter();
      tickFilter.type = "bandpass";
      tickFilter.frequency.setValueAtTime(3400 + Math.random() * 900, t);
      tickFilter.Q.value = 4.2;

      const idleFade = clamp(
        1 - (event.rpm - effectiveIdleRpm) / (effectiveIdleRpm * 1.1),
        0.15,
        1,
      );
      const tickGain = ctx.createGain();
      tickGain.gain.setValueAtTime(0.0001, t);
      tickGain.gain.linearRampToValueAtTime(
        0.05 * idleFade * cylCountScale,
        t + 0.001,
      );
      tickGain.gain.exponentialRampToValueAtTime(0.0001, t + tickDur);

      tickSrc.connect(tickFilter).connect(tickGain).connect(this.masterLimiter);
      const tickOffset = Math.random() * (NOISE_BUFFER_SEC - 0.05);
      tickSrc.start(t, tickOffset, tickDur + 0.004);
    }
  }

  private triggerOverrunPop(time: number, rpmNorm: number): void {
    if (!this.ctx || !this.exhaustLowpass || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const dur = 0.032 + Math.random() * 0.048;
    const intensity = (0.28 + Math.random() * 0.42) * clamp(rpmNorm, 0.35, 1.0);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(260 + Math.random() * 440, time);
    filter.Q.value = 2.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(intensity, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    noise.connect(filter).connect(gain).connect(this.exhaustLowpass);
    const offset = Math.random() * (NOISE_BUFFER_SEC - dur - 0.05);
    noise.start(time, offset, dur + 0.01);

    // Small low-end cough behind the pop
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = "triangle";
    thump.frequency.setValueAtTime(105 + Math.random() * 35, time);
    thump.frequency.exponentialRampToValueAtTime(38, time + dur);
    thumpGain.gain.setValueAtTime(intensity * 0.55, time);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    thump.connect(thumpGain).connect(this.exhaustLowpass);
    thump.start(time);
    thump.stop(time + dur + 0.01);
  }

  private initWorklet(): Promise<void> {
    if (this.workletInitPromise) return this.workletInitPromise;

    this.workletInitPromise = (async () => {
      const ctx = this.ctx;
      if (!ctx || this.disposed || !this.bankGains || !ctx.audioWorklet) {
        this.activateFallback();
        return;
      }

      const blob = new Blob([combustionProcessorCode], {
        type: "application/javascript",
      });
      const moduleUrl = URL.createObjectURL(blob);

      try {
        await ctx.audioWorklet.addModule(moduleUrl);
      } catch {
        this.activateFallback();
        return;
      } finally {
        URL.revokeObjectURL(moduleUrl);
      }

      if (this.disposed || !this.ctx || !this.bankGains) return;

      try {
        const node = new AudioWorkletNode(ctx, WORKLET_PROCESSOR_NAME, {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [3],
        });

        node.port.onmessage = (event: MessageEvent<unknown>) => {
          const msg = event.data;
          if (!msg || typeof msg !== "object") return;
          const record = msg as Record<string, unknown>;
          if (record.type === "telemetry") {
            if (typeof record.angle === "number")
              this.workletAngle = record.angle;
            if (typeof record.rpm === "number") this.workletRpm = record.rpm;
            if (typeof record.time === "number")
              this.workletTelemetryTime = record.time;
          }
        };

        const splitter = ctx.createChannelSplitter(3);
        node.connect(splitter);
        splitter.connect(this.bankGains.left, 0);
        splitter.connect(this.bankGains.right, 1);
        splitter.connect(this.bankGains.center, 2);

        this.workletNode = node;
        this.bankSplitter = splitter;
        this.useWorklet = true;
        this.engineMode = "worklet";
        this.postPresetToWorklet(this.physics.preset);
        this.postBuildToWorklet();
        this.onModeChange?.("worklet");
      } catch {
        this.activateFallback();
      }
    })();

    return this.workletInitPromise;
  }

  private activateFallback(): void {
    if (this.disposed || !this.ctx) return;
    this.useWorklet = false;
    this.engineMode = "fallback";
    if (!this.scheduler) {
      this.scheduler = new FiringScheduler(this.ctx, this.physics, (event) =>
        this.triggerCombustion(event),
      );
      this.scheduler.setPreset(this.physics.preset);
    }
    this.scheduler.start();
    this.onModeChange?.("fallback");
  }

  private postPresetToWorklet(preset: EnginePreset): void {
    if (!this.workletNode) return;
    this.lastPostedIdleRpm = -1;
    this.workletNode.port.postMessage({
      type: "preset",
      cylinders: preset.cylinders,
      firingIntervals: preset.firingIntervals,
      cylinderAngles: preset.cylinderAngles,
      cylinderBanks: preset.cylinderBanks,
      idleRpm: preset.idleRpm,
      redlineRpm: preset.redlineRpm,
    });
    this.postIdleRpmToWorklet(preset.idleRpm * this.tuning.idleRpmScale);
  }

  private postIdleRpmToWorklet(idleRpm: number): void {
    if (!this.workletNode) return;
    const rounded = Math.round(idleRpm);
    if (rounded === this.lastPostedIdleRpm) return;
    this.lastPostedIdleRpm = rounded;
    this.workletNode.port.postMessage({ type: "idle", idleRpm: rounded });
  }

  private getExhaustBusTuning(): {
    tone: number;
    bass: number;
    roughness: number;
  } {
    const eb = this.vtwinProfile?.exhaustBus;
    return {
      tone: clamp(this.tuning.exhaustTone + (eb?.toneShift ?? 0), 0, 1),
      bass: clamp(this.tuning.exhaustBass + (eb?.bassShift ?? 0), 0, 1),
      roughness: clamp(
        this.tuning.exhaustRoughness + (eb?.roughnessShift ?? 0),
        0,
        1,
      ),
    };
  }

  private postBuildToWorklet(): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({
      type: "build",
      build: this.vtwinProfile ? this.vtwinProfile.worklet : null,
    });
  }

  private scheduleIrRebuild(tone: number): void {
    if (!this.ctx || !this.exhaustConvolver) return;
    if (Math.abs(tone - this.lastIrTone) < IR_REBUILD_MIN_DELTA) return;

    if (this.irRebuildTimer !== null) {
      window.clearTimeout(this.irRebuildTimer);
    }
    this.irRebuildTimer = window.setTimeout(() => {
      this.irRebuildTimer = null;
      if (this.disposed || !this.ctx || !this.exhaustConvolver) return;
      this.exhaustConvolver.buffer = createExhaustConvolverBuffer(
        this.ctx,
        this.tuning.exhaustTone,
      );
      this.lastIrTone = this.tuning.exhaustTone;
    }, IR_REBUILD_DEBOUNCE_MS);
  }
}
