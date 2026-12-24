export type LimiterType = "hard" | "soft";
export type ExhaustBank = "left" | "right" | "center";

export interface TuningParams {
  /** Normalized pipe length/resonance (0 = deep long pipe, 1 = sharp short pipe). */
  exhaustTone: number;
  /** Waveshaper grit/raspy texture (0..1). */
  exhaustRoughness: number;
  /** Subtle idle unevenness/breathing (0..1). */
  idleLope: number;
  /** Exhaust bank arrival offset in ms (0..12) for unequal-length header rumble. */
  headerDelayMs: number;
  /** Airbox intake noise level (0..1). */
  intakeVolume: number;
  limiterType: LimiterType;
  masterVolume: number;
}

export interface EnginePreset {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  cylinders: 1 | 2 | 3 | 4;
  /** Angles between consecutive firings in a 720-degree 4-stroke cycle; sum must be 720. */
  firingIntervals: number[];
  /** Cumulative firing angle (0..719) for each cylinder index. */
  cylinderAngles: number[];
  cylinderBanks: ExhaustBank[];
  idleRpm: number;
  redlineRpm: number;
  maxRpm: number;
  stallRpm: number;
  starterRpm: number;
  /** Higher value = heavier crank inertia and slower rev response. */
  flywheelInertia: number;
  /** Reflected vehicle mass factor for drivetrain coupling. */
  vehicleMassFactor: number;
  /** Index 0 is Neutral (0); indices 1..N are forward gear ratios. */
  gearRatios: number[];
  finalDrive: number;
  wheelCircumferenceM: number;
  /** Ignition cut duration in ms when hitting rev limiter. */
  limiterCutMs: number;
  defaultTuning: TuningParams;
}

export const PRESETS: EnginePreset[] = [
  {
    id: "harley-45-vtwin",
    name: "45° V-Twin",
    shortLabel: "V2 45°",
    description:
      "Single-pin crank, ritme timpang 315° / 405° khas cruiser klasik.",
    cylinders: 2,
    firingIntervals: [315, 405],
    cylinderAngles: [0, 315],
    cylinderBanks: ["left", "right"],
    idleRpm: 920,
    redlineRpm: 5500,
    maxRpm: 6000,
    stallRpm: 420,
    starterRpm: 340,
    flywheelInertia: 1.25,
    vehicleMassFactor: 290,
    gearRatios: [0, 3.34, 2.3, 1.72, 1.38, 1.16, 1.0],
    finalDrive: 3.15,
    wheelCircumferenceM: 2.05,
    limiterCutMs: 85,
    defaultTuning: {
      exhaustTone: 0.28,
      exhaustRoughness: 0.58,
      idleLope: 0.72,
      headerDelayMs: 2.4,
      intakeVolume: 0.32,
      limiterType: "hard",
      masterVolume: 0.75,
    },
  },
  {
    id: "aprilia-60-vtwin",
    name: "60° V-Twin",
    shortLabel: "V2 60°",
    description:
      "Interval 300° / 420°, sedikit lebih rapat dengan hentakan tengah tajam.",
    cylinders: 2,
    firingIntervals: [300, 420],
    cylinderAngles: [0, 300],
    cylinderBanks: ["left", "right"],
    idleRpm: 1250,
    redlineRpm: 9500,
    maxRpm: 10100,
    stallRpm: 520,
    starterRpm: 420,
    flywheelInertia: 0.9,
    vehicleMassFactor: 230,
    gearRatios: [0, 2.95, 2.08, 1.6, 1.32, 1.14, 1.02],
    finalDrive: 3.9,
    wheelCircumferenceM: 1.98,
    limiterCutMs: 65,
    defaultTuning: {
      exhaustTone: 0.48,
      exhaustRoughness: 0.62,
      idleLope: 0.42,
      headerDelayMs: 1.6,
      intakeVolume: 0.45,
      limiterType: "hard",
      masterVolume: 0.72,
    },
  },
  {
    id: "ducati-90-vtwin",
    name: "90° V-Twin",
    shortLabel: "L2 90°",
    description:
      "Interval 270° / 450°, balance mekanis baik dengan raungan rendah padat.",
    cylinders: 2,
    firingIntervals: [270, 450],
    cylinderAngles: [0, 270],
    cylinderBanks: ["left", "right"],
    idleRpm: 1300,
    redlineRpm: 10500,
    maxRpm: 11100,
    stallRpm: 540,
    starterRpm: 430,
    flywheelInertia: 0.85,
    vehicleMassFactor: 225,
    gearRatios: [0, 2.86, 2.05, 1.58, 1.3, 1.12, 1.0],
    finalDrive: 4.1,
    wheelCircumferenceM: 1.98,
    limiterCutMs: 58,
    defaultTuning: {
      exhaustTone: 0.52,
      exhaustRoughness: 0.66,
      idleLope: 0.36,
      headerDelayMs: 2.0,
      intakeVolume: 0.5,
      limiterType: "soft",
      masterVolume: 0.72,
    },
  },
  {
    id: "inline2-360",
    name: "Twin Rata 360°",
    shortLabel: "P2 360°",
    description: "Interval rata 360° / 360°, lembut dan berirama teratur.",
    cylinders: 2,
    firingIntervals: [360, 360],
    cylinderAngles: [0, 360],
    cylinderBanks: ["left", "right"],
    idleRpm: 1100,
    redlineRpm: 7500,
    maxRpm: 8000,
    stallRpm: 480,
    starterRpm: 380,
    flywheelInertia: 1.05,
    vehicleMassFactor: 255,
    gearRatios: [0, 2.82, 2.0, 1.54, 1.27, 1.08, 0.94],
    finalDrive: 3.45,
    wheelCircumferenceM: 2.0,
    limiterCutMs: 70,
    defaultTuning: {
      exhaustTone: 0.4,
      exhaustRoughness: 0.4,
      idleLope: 0.2,
      headerDelayMs: 0.8,
      intakeVolume: 0.3,
      limiterType: "soft",
      masterVolume: 0.72,
    },
  },
];

export const DEFAULT_PRESET_ID = PRESETS[0].id;

export function getPresetById(id: string): EnginePreset {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS[0];
}
