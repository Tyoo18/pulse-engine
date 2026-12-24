const MAX_VOICES = 20;
const BANK_LEFT = 0;
const BANK_RIGHT = 1;
const BANK_CENTER = 2;
const DEFAULT_INTERVALS = [315, 405];
const DEFAULT_ANGLES = [0, 315];
const DEFAULT_BANKS = [BANK_LEFT, BANK_RIGHT];
const TELEMETRY_INTERVAL_FRAMES = 512;

function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function bankNameToIndex(bank) {
  if (bank === "right") return BANK_RIGHT;
  if (bank === "center") return BANK_CENTER;
  return BANK_LEFT;
}

class PulseCombustionProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "rpm",
        defaultValue: 0,
        minValue: 0,
        maxValue: 22000,
        automationRate: "k-rate",
      },
      {
        name: "throttle",
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "load",
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "tone",
        defaultValue: 0.35,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "roughness",
        defaultValue: 0.55,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "idleLope",
        defaultValue: 0.4,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "active",
        defaultValue: 0,
        minValue: 0,
        maxValue: 2,
        automationRate: "k-rate",
      },
      {
        name: "cut",
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
    ];
  }

  constructor() {
    super();

    this.invSampleRate = 1 / sampleRate;
    this.rng = 0x9e3779b9;

    // Preset configuration updated via MessagePort
    this.cylinders = 2;
    this.firingIntervals = DEFAULT_INTERVALS.slice();
    this.cylinderAngles = DEFAULT_ANGLES.slice();
    this.cylinderBanks = DEFAULT_BANKS.slice();
    this.cylinderTrim = [0.97, 1.03];
    this.cylinderPitchTrim = [0.985, 1.015];
    this.idleRpm = 920;
    this.redlineRpm = 5500;

    // Crankshaft cycle tracking
    this.cylinderIndex = 0;
    this.degToNextFire = 0;
    this.currentIntervalDeg = DEFAULT_INTERVALS[0];
    this.crankAngleDeg = 0;
    this.telemetrySamples = 0;
    this.wasActive = false;

    // Modular V-Twin build modifiers (disabled for non-Harley presets)
    this.buildActive = false;
    this.build = {
      carbChop: 0,
      misfireRate: 0,
      overlap: 0.35,
      blowdownSharpness: 0.45,
      valvetrainMult: 1,
      toneShift: 0,
      bassShift: 0,
      roughnessShift: 0,
      roarLevel: 0,
      collectorBlend: 0,
      barkBoost: 1,
    };
    this.roarPhase = 0;
    this.roarNoiseLp = 0;

    // DC blocker memory per bank (left, right, center)
    this.dcIn = new Float32Array(3);
    this.dcOut = new Float32Array(3);

    // Pre-allocated voice pool avoids per-firing allocations in the audio thread
    this.voices = [];
    for (let i = 0; i < MAX_VOICES; i++) {
      this.voices.push({
        active: false,
        bank: BANK_LEFT,
        age: 0,
        duration: 0.08,
        tau: 0.02,
        peakT: 0.004,
        barkTau: 0.015,
        phase: 0,
        freqStart: 90,
        freqEnd: 40,
        gain: 0,
        barkGain: 0,
        svfF: 0.1,
        svfQ: 0.48,
        barkLp: 0,
        barkBp: 0,
        tickGain: 0,
        tickPrevNoise: 0,
        tone: 0.35,
        rough: 0.55,
      });
    }
    this.nextVoiceSlot = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "preset") {
        this.applyPreset(msg);
      } else if (msg.type === "idle") {
        if (typeof msg.idleRpm === "number" && Number.isFinite(msg.idleRpm)) {
          this.idleRpm = Math.max(250, msg.idleRpm);
        }
      } else if (msg.type === "build") {
        this.applyBuild(msg.build);
      } else if (msg.type === "reset") {
        this.resetCycle();
      }
    };
  }

  applyPreset(msg) {
    const intervals =
      Array.isArray(msg.firingIntervals) && msg.firingIntervals.length > 0
        ? msg.firingIntervals
        : DEFAULT_INTERVALS;
    const angles =
      Array.isArray(msg.cylinderAngles) &&
      msg.cylinderAngles.length === intervals.length
        ? msg.cylinderAngles
        : DEFAULT_ANGLES;
    const banks =
      Array.isArray(msg.cylinderBanks) &&
      msg.cylinderBanks.length === intervals.length
        ? msg.cylinderBanks.map(bankNameToIndex)
        : DEFAULT_BANKS;

    this.cylinders = Math.max(1, Number(msg.cylinders) || intervals.length);
    this.firingIntervals = intervals.slice();
    this.cylinderAngles = angles.slice();
    this.cylinderBanks = banks.slice();
    this.idleRpm = Math.max(300, Number(msg.idleRpm) || 1000);
    this.redlineRpm = Math.max(
      this.idleRpm + 500,
      Number(msg.redlineRpm) || 6000,
    );

    this.cylinderTrim = Array.from(
      { length: this.cylinders },
      (_, i) => 0.95 + ((i * 37) % 11) * 0.01,
    );
    this.cylinderPitchTrim = Array.from(
      { length: this.cylinders },
      (_, i) => 0.982 + ((i * 19) % 7) * 0.006,
    );

    this.resetCycle();
  }

  applyBuild(build) {
    if (!build || typeof build !== "object") {
      this.buildActive = false;
      this.build = {
        carbChop: 0,
        misfireRate: 0,
        overlap: 0.35,
        blowdownSharpness: 0.45,
        valvetrainMult: 1,
        toneShift: 0,
        bassShift: 0,
        roughnessShift: 0,
        roarLevel: 0,
        collectorBlend: 0,
        barkBoost: 1,
      };
      return;
    }

    this.buildActive = true;
    this.build = {
      carbChop: clamp(Number(build.carbChop) || 0, 0, 1),
      misfireRate: clamp(Number(build.misfireRate) || 0, 0, 0.35),
      overlap: clamp(Number(build.overlap) || 0.35, 0, 1),
      blowdownSharpness: clamp(Number(build.blowdownSharpness) || 0.45, 0, 1),
      valvetrainMult: clamp(Number(build.valvetrainMult) || 1, 0.2, 2),
      toneShift: clamp(Number(build.toneShift) || 0, -0.3, 0.3),
      bassShift: clamp(Number(build.bassShift) || 0, -0.3, 0.3),
      roughnessShift: clamp(Number(build.roughnessShift) || 0, -0.3, 0.3),
      roarLevel: clamp(Number(build.roarLevel) || 0, 0, 2),
      collectorBlend: clamp(Number(build.collectorBlend) || 0, 0, 1),
      barkBoost: clamp(Number(build.barkBoost) || 1, 0.4, 2),
    };
  }

  resetCycle() {
    this.cylinderIndex = 0;
    this.degToNextFire = 0;
    this.currentIntervalDeg = this.firingIntervals[0] || 360;
    this.crankAngleDeg = 0;
    this.roarPhase = 0;
    this.roarNoiseLp = 0;
    this.dcIn.fill(0);
    this.dcOut.fill(0);
    for (let i = 0; i < MAX_VOICES; i++) {
      this.voices[i].active = false;
      this.voices[i].barkLp = 0;
      this.voices[i].barkBp = 0;
    }
  }

  nextNoise() {
    let s = this.rng;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.rng = s >>> 0;
    return this.rng / 2147483648 - 1;
  }

  allocateVoice() {
    for (let i = 0; i < MAX_VOICES; i++) {
      const idx = (this.nextVoiceSlot + i) % MAX_VOICES;
      if (!this.voices[idx].active) {
        this.nextVoiceSlot = (idx + 1) % MAX_VOICES;
        return this.voices[idx];
      }
    }
    const oldest = this.voices[this.nextVoiceSlot];
    this.nextVoiceSlot = (this.nextVoiceSlot + 1) % MAX_VOICES;
    return oldest;
  }

  spawnCombustion(
    cylIdx,
    rpm,
    throttle,
    load,
    tone,
    roughness,
    idleLope,
    isCranking,
  ) {
    const v = this.allocateVoice();
    const b = this.build;
    const effTone = clamp(tone + (this.buildActive ? b.toneShift : 0), 0, 1);
    const effRough = clamp(
      roughness + (this.buildActive ? b.roughnessShift : 0),
      0,
      1,
    );
    const effBass = this.buildActive
      ? clamp(0.8 + b.bassShift, 0.4, 1.15)
      : 0.85;
    const rpmNorm = clamp(rpm / this.redlineRpm, 0.05, 1.2);
    const cylGainTrim = this.cylinderTrim[cylIdx] || 1;
    const cylPitchTrim = this.cylinderPitchTrim[cylIdx] || 1;

    // Keep idle lope audible during light takeoff instead of dying right above idle
    const rpmAboveIdle = Math.max(0, rpm - this.idleRpm);
    const lopeBand = Math.max(1200, this.redlineRpm * 0.3);
    const nearIdle = clamp(1 - rpmAboveIdle / lopeBand, 0, 1);
    const overlapBoost = this.buildActive ? 0.65 + b.overlap * 0.75 : 1;
    const lopeStrength =
      nearIdle * idleLope * overlapBoost * (1.12 - throttle * 0.42);

    const cylAsymmetry =
      this.cylinders === 2 &&
      this.firingIntervals[0] !== this.firingIntervals[1]
        ? cylIdx === 0
          ? 0.17
          : -0.11
        : cylIdx === 0
          ? 0.12
          : cylIdx % 2 === 1
            ? -0.09
            : 0.04;
    const cylPitchAsym =
      this.cylinders === 2 &&
      this.firingIntervals[0] !== this.firingIntervals[1]
        ? 1 + lopeStrength * (cylIdx === 0 ? -0.058 : 0.042)
        : 1;

    const carbJitter = this.buildActive ? 0.08 + b.carbChop * 0.16 : 0.14;
    const lopeJitter =
      lopeStrength * cylAsymmetry +
      nearIdle * idleLope * this.nextNoise() * carbJitter;

    // Occasional weak combustion cycle near idle on carb + high-overlap cams
    let misfireScale = 1;
    if (
      this.buildActive &&
      !isCranking &&
      b.misfireRate > 0.01 &&
      rpm < this.idleRpm * 1.7 &&
      throttle < 0.25
    ) {
      const chance = b.misfireRate * nearIdle;
      if ((this.nextNoise() + 1) * 0.5 < chance) {
        misfireScale = 0.36 + (this.nextNoise() + 1) * 0.5 * 0.18;
      }
    }

    const crankScale = isCranking ? 0.42 : 1.0;
    const lugHeavy =
      this.cylinders <= 2 && rpmNorm < 0.42 ? 1 + load * 0.16 : 1;
    const loadScale = (0.48 + load * 0.68 + throttle * 0.14) * lugHeavy;
    const cylCountScale = 1 / Math.sqrt(this.cylinders);
    const hitGain = clamp(
      (0.56 + lopeJitter) *
        cylGainTrim *
        loadScale *
        crankScale *
        cylCountScale *
        misfireScale *
        effBass,
      0.08,
      1.02,
    );

    // Keep uneven twin idle pulses distinct while letting loaded strokes punch heavier
    const degPerSec = Math.max(rpm * 6, 600);
    const avgIntervalSec = 720 / this.cylinders / degPerSec;
    const spacingRatio =
      this.cylinders <= 2 ? 0.62 + load * 0.34 : 0.95 + load * 0.35;
    const duration = clamp(
      Math.min(0.092 - rpmNorm * 0.056, avgIntervalSec * spacingRatio),
      0.019,
      0.09,
    );

    const fStart =
      (66 + effTone * 92 + rpmNorm * 98 + throttle * 32 + load * 22) *
      cylPitchTrim *
      cylPitchAsym;
    const fEnd = clamp(fStart * 0.42, 32, 185);
    const barkCenter = clamp(
      (280 + effTone * 780 + rpmNorm * 960 + throttle * 460 + load * 340) *
        cylPitchTrim,
      200,
      Math.min(3800, sampleRate * 0.2),
    );
    const sharpness = this.buildActive ? b.blowdownSharpness : 0.45;
    const barkBoost = this.buildActive ? b.barkBoost : 1;

    v.active = true;
    v.bank = this.cylinderBanks[cylIdx] ?? BANK_LEFT;
    v.age = 0;
    v.duration = duration;
    v.tau = duration * (0.26 - sharpness * 0.04);
    v.peakT = clamp(
      0.0034 - sharpness * 0.0014 - load * 0.0007 - rpmNorm * 0.0006,
      0.001,
      0.0036,
    );
    v.barkTau = duration * 0.24;
    v.phase = 0;
    v.freqStart = fStart;
    v.freqEnd = fEnd;
    v.gain = hitGain;
    v.barkGain =
      hitGain * (0.52 + effRough * 0.68 + throttle * 0.34) * barkBoost;
    v.svfF = clamp(
      2 * Math.sin(Math.PI * barkCenter * this.invSampleRate),
      0.015,
      0.56,
    );
    v.svfQ = 0.46;
    v.barkLp = 0;
    v.barkBp = 0;
    v.tone = effTone;
    v.rough = effRough;

    // Subtle mechanical valvetrain click scales with engine generation and cam aggressiveness
    if (!isCranking && rpm < this.idleRpm * 2.25 && load < 0.48) {
      const idleFade = clamp(
        1 - (rpm - this.idleRpm) / (this.idleRpm * 1.25),
        0.15,
        1,
      );
      const mechMult = this.buildActive ? b.valvetrainMult : 1;
      v.tickGain = 0.048 * idleFade * cylCountScale * mechMult;
    } else {
      v.tickGain = 0;
    }
    v.tickPrevNoise = 0;
  }

  process(_inputs, outputs, parameters) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;

    const outL = out[0];
    const outR = out[1] || null;
    const outC = out[2] || null;
    const frames = outL.length;

    const rpm = parameters.rpm[0];
    const throttle = parameters.throttle[0];
    const load = parameters.load[0];
    const tone = parameters.tone[0];
    const roughness = parameters.roughness[0];
    const idleLope = parameters.idleLope[0];
    const activeState = parameters.active[0];
    const isCut = parameters.cut[0] >= 0.5;

    const isActive = activeState >= 0.5 && rpm >= 90;
    const isCranking = activeState >= 0.5 && activeState < 1.5;

    if (isActive && !this.wasActive) {
      this.degToNextFire = 0;
    }
    this.wasActive = isActive;

    const dt = this.invSampleRate;
    const baseDegPerSample = rpm * 6 * dt;
    const wobbleBand = Math.max(this.idleRpm * 1.9, 1400);
    const nearIdleWobble = isActive
      ? clamp(1 - Math.max(0, rpm - this.idleRpm) / wobbleBand, 0, 1)
      : 0;
    const avgDeg = 720 / this.cylinders;
    const gapBias = clamp(this.currentIntervalDeg / avgDeg, 0.75, 1.35);
    const wobbleAmp = nearIdleWobble * idleLope * 0.32 * gapBias;
    const rpmScale = clamp(rpm / this.redlineRpm, 0, 1);
    const jitterSpan = 0.015 * (1 - rpmScale * 0.45);
    const twoPi = Math.PI * 2;
    const intervalsLen = this.firingIntervals.length;
    const b = this.build;
    const effToneGlobal = clamp(
      tone + (this.buildActive ? b.toneShift : 0),
      0,
      1,
    );
    const effRoughGlobal = clamp(
      roughness + (this.buildActive ? b.roughnessShift : 0),
      0,
      1,
    );
    const roarStartRpm = Math.max(1500, this.idleRpm * 1.65);
    const roarRpmNorm = clamp(
      (rpm - roarStartRpm) / Math.max(1800, this.redlineRpm * 0.44),
      0,
      1,
    );
    const roarCurve = roarRpmNorm * roarRpmNorm * (3 - 2 * roarRpmNorm);
    const roarDrive =
      this.buildActive && isActive && !isCut && !isCranking
        ? roarCurve *
          (0.28 + 0.72 * Math.max(load, throttle * 0.85)) *
          b.roarLevel
        : 0;
    const roarSatDrive =
      1.2 + effRoughGlobal * 0.85 + b.blowdownSharpness * 0.35;
    const roarSatBias = 0.1;
    const roarSatBiasOut = Math.tanh(roarSatBias * roarSatDrive);

    for (let i = 0; i < frames; i++) {
      // Advance crank angle with torsional slowdown during compression near idle
      let stepDeg = 0;
      if (isActive) {
        let wobble = 1;
        if (wobbleAmp > 0.001 && this.currentIntervalDeg > 0) {
          const progress = clamp(
            1 - this.degToNextFire / this.currentIntervalDeg,
            0,
            1,
          );
          wobble = clamp(
            1 + wobbleAmp * Math.cos(progress * twoPi),
            0.72,
            1.28,
          );
        }

        stepDeg = baseDegPerSample * wobble;
        this.degToNextFire -= stepDeg;
        this.crankAngleDeg = (this.crankAngleDeg + stepDeg) % 720;
        this.roarPhase += (stepDeg / 720) * twoPi;
        if (this.roarPhase >= twoPi) this.roarPhase -= twoPi;

        if (this.degToNextFire <= 0) {
          const cylIdx = this.cylinderIndex % intervalsLen;
          const intervalDeg = this.firingIntervals[cylIdx] || 360;
          const angle = this.cylinderAngles[cylIdx] ?? this.crankAngleDeg;

          if (!isCut) {
            this.spawnCombustion(
              cylIdx,
              rpm,
              throttle,
              load,
              tone,
              roughness,
              idleLope,
              isCranking,
            );
          }

          if (cylIdx === 0) {
            this.crankAngleDeg = angle;
          }

          const jitterFactor = 1 + this.nextNoise() * jitterSpan;
          const nextDeg = Math.max(intervalDeg * jitterFactor, 24);
          this.currentIntervalDeg = nextDeg;
          this.degToNextFire += nextDeg;
          this.cylinderIndex = (cylIdx + 1) % intervalsLen;
        }
      }

      // Render active combustion voices into 3 exhaust banks
      let sumL = 0;
      let sumR = 0;
      let sumC = 0;

      for (let vIdx = 0; vIdx < MAX_VOICES; vIdx++) {
        const v = this.voices[vIdx];
        if (!v.active) continue;

        const age = v.age;
        if (age >= v.duration) {
          v.active = false;
          continue;
        }

        const normAge = age / v.duration;
        const expDecay = Math.exp(-age / v.tau);
        const attackEnv = 1 - Math.exp(-age / (v.peakT * 0.45));
        const bodyEnv = attackEnv * expDecay;

        // Instantaneous pitch drop as hot exhaust gas expands along the runner
        const instFreq =
          v.freqEnd + (v.freqStart - v.freqEnd) * Math.exp(-normAge * 3.8);
        v.phase += twoPi * instFreq * dt;
        if (v.phase > twoPi) v.phase -= twoPi;

        const h1 = Math.sin(v.phase);
        const h2 = Math.sin(v.phase * 2 + 0.35) * (0.36 + v.tone * 0.18);
        const h3 = Math.sin(v.phase * 3 + 0.7) * (0.18 + v.tone * 0.18);
        const h4 = Math.sin(v.phase * 4 + 1.1) * (0.08 + v.rough * 0.12);

        // Asymmetric blowdown pressure impulse shape
        const pRatio = age / v.peakT;
        const pressurePuff =
          pRatio * Math.exp(1 - pRatio) * (0.58 + (1 - v.tone) * 0.24);

        // Exhaust turbulence bark through lightweight 2-pole SVF bandpass
        const white = this.nextNoise();
        v.barkLp += v.svfF * v.barkBp;
        const hp = white - v.barkLp - v.svfQ * v.barkBp;
        v.barkBp += v.svfF * hp;
        const barkEnv = Math.exp(-age / v.barkTau) * attackEnv;
        const bark = v.barkBp * barkEnv * v.barkGain;

        let sample =
          (h1 * 0.82 + h2 + h3 + h4 + pressurePuff) * bodyEnv * v.gain + bark;

        // Short high-passed mechanical valvetrain tick at low RPM
        if (v.tickGain > 0 && age < 0.008) {
          const tickEnv = Math.exp(-age / 0.0018);
          const tickHp = white - v.tickPrevNoise;
          v.tickPrevNoise = white;
          sample += tickHp * tickEnv * v.tickGain;
        }

        v.age = age + dt;

        if (v.bank === BANK_RIGHT) {
          sumR += sample;
        } else if (v.bank === BANK_CENTER) {
          sumC += sample;
        } else {
          sumL += sample;
        }
      }

      // Continuous phase-locked exhaust column roar bridges brap pulses into high-RPM nguungggg
      if (roarDrive > 0.005) {
        const pL = this.roarPhase;
        const pR = pL - (315 / 720) * twoPi;

        const rawL =
          Math.sin(pL) * 0.55 +
          Math.sin(pL * 2 + 0.2) * 0.52 +
          Math.sin(pL * 3 + 0.5) * (0.28 + effToneGlobal * 0.16) +
          Math.sin(pL * 4 + 0.8) * (0.16 + effRoughGlobal * 0.14) +
          Math.sin(pL * 6 + 1.1) * (0.08 + effToneGlobal * 0.12);

        const rawR =
          Math.sin(pR) * 0.55 +
          Math.sin(pR * 2 + 0.2) * 0.52 +
          Math.sin(pR * 3 + 0.5) * (0.28 + effToneGlobal * 0.16) +
          Math.sin(pR * 4 + 0.8) * (0.16 + effRoughGlobal * 0.14) +
          Math.sin(pR * 6 + 1.1) * (0.08 + effToneGlobal * 0.12);

        const rushNoise = this.nextNoise();
        this.roarNoiseLp +=
          (0.08 + effToneGlobal * 0.16) * (rushNoise - this.roarNoiseLp);
        const rush = this.roarNoiseLp * (0.12 + effRoughGlobal * 0.14);

        const colL =
          Math.tanh((rawL * 0.55 + rush + roarSatBias) * roarSatDrive) -
          roarSatBiasOut;
        const colR =
          Math.tanh((rawR * 0.55 - rush * 0.6 + roarSatBias) * roarSatDrive) -
          roarSatBiasOut;
        const amp = roarDrive * 0.28;
        const blend = b.collectorBlend;

        sumL += colL * (1 - blend * 0.82) * amp;
        sumR += colR * (1 - blend * 0.82) * amp;
        sumC += (colL + colR) * 0.6 * blend * amp;
      }

      // DC blocker at ~19 Hz (48 kHz) keeps low-end thump clean without drift
      const yL = sumL - this.dcIn[0] + 0.9975 * this.dcOut[0];
      this.dcIn[0] = sumL;
      this.dcOut[0] = yL;

      const yR = sumR - this.dcIn[1] + 0.9975 * this.dcOut[1];
      this.dcIn[1] = sumR;
      this.dcOut[1] = yR;

      const yC = sumC - this.dcIn[2] + 0.9975 * this.dcOut[2];
      this.dcIn[2] = sumC;
      this.dcOut[2] = yC;

      // Mild safety ceiling before feeding the downstream exhaust waveshaper
      const finalL = Math.tanh(yL * 1.15);
      const finalR = Math.tanh(yR * 1.15);
      const finalC = Math.tanh(yC * 1.15);

      if (outR && outC) {
        outL[i] = finalL;
        outR[i] = finalR;
        outC[i] = finalC;
      } else if (outR) {
        outL[i] = finalL + finalC * 0.707;
        outR[i] = finalR + finalC * 0.707;
      } else {
        outL[i] = (finalL + finalR + finalC) * 0.65;
      }
    }

    this.telemetrySamples += frames;
    if (this.telemetrySamples >= TELEMETRY_INTERVAL_FRAMES) {
      this.telemetrySamples = 0;
      this.port.postMessage({
        type: "telemetry",
        angle: this.crankAngleDeg,
        rpm,
        time: currentTime,
      });
    }

    return true;
  }
}

registerProcessor("pulse-combustion-processor", PulseCombustionProcessor);
