export type LimiterType = "hard" | "soft";
export type ExhaustBank = "left" | "right" | "center";
export type CylinderCount = 1 | 2 | 3 | 4;

export interface TuningParams {
  /** Normalized pipe length/resonance (0 = deep long pipe, 1 = sharp short pipe). */
  exhaustTone: number;
  /** Low-end bass body boost/cut (0..1). */
  exhaustBass: number;
  /** Waveshaper grit/raspy texture (0..1). */
  exhaustRoughness: number;
  /** Subtle idle unevenness/breathing (0..1). */
  idleLope: number;
  /** Multiplier for base idle RPM (0.65..1.5) for adjustable langsam speed. */
  idleRpmScale: number;
  /** Exhaust bank arrival offset in ms (0..12) for unequal-length header rumble. */
  headerDelayMs: number;
  /** Airbox intake noise level (0..1). */
  intakeVolume: number;
  /** Enable exhaust pops/backfire on sharp throttle closure. */
  decelPop: boolean;
  limiterType: LimiterType;
  masterVolume: number;
}

export interface EnginePreset {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  cylinders: CylinderCount;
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
  /** Ignition cut duration in ms for clutchless upshift quickshifter. */
  quickshiftCutMs: number;
  defaultTuning: TuningParams;
}

type PresetInput = Omit<EnginePreset, "cylinderAngles" | "defaultTuning"> & {
  defaultTuning: Omit<TuningParams, "idleRpmScale"> & {
    idleRpmScale?: number;
  };
};

function computeCylinderAngles(intervals: number[]): number[] {
  const angles: number[] = [];
  let current = 0;
  for (let i = 0; i < intervals.length; i++) {
    angles.push(current % 720);
    current += intervals[i];
  }
  return angles;
}

function definePreset(input: PresetInput): EnginePreset {
  return {
    ...input,
    cylinderAngles: computeCylinderAngles(input.firingIntervals),
    defaultTuning: {
      ...input.defaultTuning,
      idleRpmScale: input.defaultTuning.idleRpmScale ?? 1,
    },
  };
}

export const CYLINDER_COUNTS: CylinderCount[] = [1, 2, 3, 4];

export const PRESETS: EnginePreset[] = [
  // 1 Cylinder
  definePreset({
    id: "single-720",
    name: "Single 720°",
    shortLabel: "1C 720°",
    description:
      "Satu ledakan tiap 720°, karakter brap-brap terpisah khas Duke 390 / Classic 350.",
    cylinders: 1,
    firingIntervals: [720],
    cylinderBanks: ["center"],
    idleRpm: 1350,
    redlineRpm: 9500,
    maxRpm: 10200,
    stallRpm: 580,
    starterRpm: 420,
    flywheelInertia: 0.78,
    vehicleMassFactor: 210,
    gearRatios: [0, 2.88, 2.0, 1.5, 1.2, 1.0, 0.88],
    finalDrive: 3.1,
    wheelCircumferenceM: 1.95,
    limiterCutMs: 92,
    quickshiftCutMs: 75,
    defaultTuning: {
      exhaustTone: 0.36,
      exhaustBass: 0.68,
      exhaustRoughness: 0.56,
      idleLope: 0.52,
      headerDelayMs: 0,
      intakeVolume: 0.42,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.74,
    },
  }),

  // 2 Cylinders
  definePreset({
    id: "harley-45-vtwin",
    name: "45° V-Twin",
    shortLabel: "V2 45°",
    description:
      "Single-pin crank, ritme timpang 315° / 405° khas cruiser klasik.",
    cylinders: 2,
    firingIntervals: [315, 405],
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
    quickshiftCutMs: 80,
    defaultTuning: {
      exhaustTone: 0.34,
      exhaustBass: 0.86,
      exhaustRoughness: 0.68,
      idleLope: 0.82,
      headerDelayMs: 2.6,
      intakeVolume: 0.34,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.78,
    },
  }),
  definePreset({
    id: "aprilia-60-vtwin",
    name: "60° V-Twin",
    shortLabel: "V2 60°",
    description:
      "Interval 300° / 420°, sedikit lebih rapat dengan hentakan tengah tajam.",
    cylinders: 2,
    firingIntervals: [300, 420],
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
    quickshiftCutMs: 68,
    defaultTuning: {
      exhaustTone: 0.48,
      exhaustBass: 0.66,
      exhaustRoughness: 0.62,
      idleLope: 0.42,
      headerDelayMs: 1.6,
      intakeVolume: 0.45,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "ducati-90-vtwin",
    name: "90° V-Twin",
    shortLabel: "L2 90°",
    description:
      "Interval 270° / 450°, balance mekanis baik dengan raungan rendah padat.",
    cylinders: 2,
    firingIntervals: [270, 450],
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
    quickshiftCutMs: 64,
    defaultTuning: {
      exhaustTone: 0.52,
      exhaustBass: 0.68,
      exhaustRoughness: 0.66,
      idleLope: 0.36,
      headerDelayMs: 2.0,
      intakeVolume: 0.5,
      decelPop: true,
      limiterType: "soft",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "inline2-180",
    name: "Inline-2 180°",
    shortLabel: "I2 180°",
    description:
      "Interval 180° / 540°, pincang khas sport 250–500cc seperti Ninja 250 / CBR500R.",
    cylinders: 2,
    firingIntervals: [180, 540],
    cylinderBanks: ["left", "right"],
    idleRpm: 1350,
    redlineRpm: 12000,
    maxRpm: 12800,
    stallRpm: 580,
    starterRpm: 440,
    flywheelInertia: 0.72,
    vehicleMassFactor: 205,
    gearRatios: [0, 2.93, 2.06, 1.59, 1.31, 1.13, 1.0],
    finalDrive: 4.4,
    wheelCircumferenceM: 1.93,
    limiterCutMs: 55,
    quickshiftCutMs: 62,
    defaultTuning: {
      exhaustTone: 0.58,
      exhaustBass: 0.48,
      exhaustRoughness: 0.52,
      idleLope: 0.3,
      headerDelayMs: 0.5,
      intakeVolume: 0.46,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "inline2-270",
    name: "Inline-2 270°",
    shortLabel: "I2 270°",
    description:
      "Ritme 270° / 450° setara 90° V-Twin dengan pipa paralel khas MT-07 / Interceptor 650.",
    cylinders: 2,
    firingIntervals: [270, 450],
    cylinderBanks: ["left", "right"],
    idleRpm: 1200,
    redlineRpm: 9000,
    maxRpm: 9600,
    stallRpm: 510,
    starterRpm: 400,
    flywheelInertia: 0.92,
    vehicleMassFactor: 235,
    gearRatios: [0, 2.84, 2.06, 1.62, 1.34, 1.15, 1.0],
    finalDrive: 3.7,
    wheelCircumferenceM: 1.98,
    limiterCutMs: 64,
    quickshiftCutMs: 68,
    defaultTuning: {
      exhaustTone: 0.44,
      exhaustBass: 0.65,
      exhaustRoughness: 0.55,
      idleLope: 0.34,
      headerDelayMs: 0.8,
      intakeVolume: 0.42,
      decelPop: true,
      limiterType: "soft",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "inline2-360",
    name: "Inline-2 360°",
    shortLabel: "I2 360°",
    description:
      "Interval rata 360° / 360°, lembut dan teratur khas Kawasaki W800 / Bonneville.",
    cylinders: 2,
    firingIntervals: [360, 360],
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
    quickshiftCutMs: 74,
    defaultTuning: {
      exhaustTone: 0.4,
      exhaustBass: 0.62,
      exhaustRoughness: 0.4,
      idleLope: 0.2,
      headerDelayMs: 0.8,
      intakeVolume: 0.3,
      decelPop: false,
      limiterType: "soft",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "boxer2-180",
    name: "Boxer-2 180°",
    shortLabel: "B2 180°",
    description:
      "Flat-twin rata 360° / 360° dengan nada dalam khas BMW R1250GS / R nineT.",
    cylinders: 2,
    firingIntervals: [360, 360],
    cylinderBanks: ["left", "right"],
    idleRpm: 1050,
    redlineRpm: 8500,
    maxRpm: 9000,
    stallRpm: 470,
    starterRpm: 370,
    flywheelInertia: 1.12,
    vehicleMassFactor: 270,
    gearRatios: [0, 2.44, 1.71, 1.3, 1.06, 0.94, 0.85],
    finalDrive: 2.91,
    wheelCircumferenceM: 2.04,
    limiterCutMs: 68,
    quickshiftCutMs: 66,
    defaultTuning: {
      exhaustTone: 0.26,
      exhaustBass: 0.78,
      exhaustRoughness: 0.44,
      idleLope: 0.26,
      headerDelayMs: 2.8,
      intakeVolume: 0.36,
      decelPop: true,
      limiterType: "soft",
      masterVolume: 0.74,
    },
  }),

  // 3 Cylinders
  definePreset({
    id: "inline3-120",
    name: "Inline-3 120°",
    shortLabel: "I3 120°",
    description:
      "Even 240° / 240° / 240°, geraman parau sekaligus melengking khas MT-09 / Street Triple.",
    cylinders: 3,
    firingIntervals: [240, 240, 240],
    cylinderBanks: ["left", "center", "right"],
    idleRpm: 1250,
    redlineRpm: 11500,
    maxRpm: 12200,
    stallRpm: 560,
    starterRpm: 440,
    flywheelInertia: 0.8,
    vehicleMassFactor: 230,
    gearRatios: [0, 2.67, 2.0, 1.62, 1.35, 1.15, 1.02],
    finalDrive: 3.9,
    wheelCircumferenceM: 1.98,
    limiterCutMs: 54,
    quickshiftCutMs: 60,
    defaultTuning: {
      exhaustTone: 0.6,
      exhaustBass: 0.56,
      exhaustRoughness: 0.62,
      idleLope: 0.22,
      headerDelayMs: 0.9,
      intakeVolume: 0.56,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "inline3-tplane",
    name: "Inline-3 T-Plane",
    shortLabel: "I3 T-Pl",
    description:
      "Interval 180° / 270° / 270°, kasar di putaran bawah lalu teriak di atas khas Tiger 900.",
    cylinders: 3,
    firingIntervals: [180, 270, 270],
    cylinderBanks: ["left", "center", "right"],
    idleRpm: 1180,
    redlineRpm: 9500,
    maxRpm: 10100,
    stallRpm: 520,
    starterRpm: 410,
    flywheelInertia: 0.94,
    vehicleMassFactor: 255,
    gearRatios: [0, 2.69, 1.9, 1.48, 1.24, 1.06, 0.93],
    finalDrive: 3.6,
    wheelCircumferenceM: 2.02,
    limiterCutMs: 62,
    quickshiftCutMs: 65,
    defaultTuning: {
      exhaustTone: 0.46,
      exhaustBass: 0.66,
      exhaustRoughness: 0.64,
      idleLope: 0.42,
      headerDelayMs: 1.2,
      intakeVolume: 0.5,
      decelPop: true,
      limiterType: "soft",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "inline3-180",
    name: "Inline-3 180°",
    shortLabel: "I3 180°",
    description:
      "Interval 180° / 180° / 360°, berdenyut berat ala motor Eropa klasik Laverda Jota.",
    cylinders: 3,
    firingIntervals: [180, 180, 360],
    cylinderBanks: ["left", "center", "right"],
    idleRpm: 1100,
    redlineRpm: 8000,
    maxRpm: 8600,
    stallRpm: 490,
    starterRpm: 390,
    flywheelInertia: 1.08,
    vehicleMassFactor: 265,
    gearRatios: [0, 2.75, 1.94, 1.5, 1.22, 1.02, 0.9],
    finalDrive: 3.45,
    wheelCircumferenceM: 2.0,
    limiterCutMs: 68,
    quickshiftCutMs: 74,
    defaultTuning: {
      exhaustTone: 0.38,
      exhaustBass: 0.7,
      exhaustRoughness: 0.6,
      idleLope: 0.48,
      headerDelayMs: 1.4,
      intakeVolume: 0.4,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.72,
    },
  }),

  // 4 Cylinders
  definePreset({
    id: "inline4-flatplane",
    name: "Inline-4 Flat-Plane",
    shortLabel: "I4 180°",
    description:
      "Even 180° / 180° / 180° / 180°, halus lalu screamer di redline khas ZX-6R / CBR600RR.",
    cylinders: 4,
    firingIntervals: [180, 180, 180, 180],
    cylinderBanks: ["left", "center", "right", "center"],
    idleRpm: 1400,
    redlineRpm: 14500,
    maxRpm: 15500,
    stallRpm: 620,
    starterRpm: 480,
    flywheelInertia: 0.65,
    vehicleMassFactor: 215,
    gearRatios: [0, 2.75, 2.05, 1.66, 1.4, 1.22, 1.1],
    finalDrive: 4.5,
    wheelCircumferenceM: 1.95,
    limiterCutMs: 46,
    quickshiftCutMs: 55,
    defaultTuning: {
      exhaustTone: 0.76,
      exhaustBass: 0.36,
      exhaustRoughness: 0.46,
      idleLope: 0.12,
      headerDelayMs: 0.5,
      intakeVolume: 0.58,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.7,
    },
  }),
  definePreset({
    id: "inline4-crossplane",
    name: "Inline-4 Crossplane",
    shortLabel: "I4 CP4",
    description:
      "Interval 270° / 180° / 90° / 180°, nggreng dalam ala V4 khas Yamaha R1 / MT-10.",
    cylinders: 4,
    firingIntervals: [270, 180, 90, 180],
    cylinderBanks: ["left", "center", "right", "center"],
    idleRpm: 1300,
    redlineRpm: 13500,
    maxRpm: 14300,
    stallRpm: 580,
    starterRpm: 450,
    flywheelInertia: 0.76,
    vehicleMassFactor: 230,
    gearRatios: [0, 2.58, 1.94, 1.55, 1.31, 1.15, 1.04],
    finalDrive: 4.1,
    wheelCircumferenceM: 1.98,
    limiterCutMs: 48,
    quickshiftCutMs: 56,
    defaultTuning: {
      exhaustTone: 0.58,
      exhaustBass: 0.64,
      exhaustRoughness: 0.66,
      idleLope: 0.34,
      headerDelayMs: 1.2,
      intakeVolume: 0.54,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "v4-90-180",
    name: "90° V4 (180° Crank)",
    shortLabel: "V4 180°",
    description:
      "Interval 180° / 90° / 180° / 270° dengan bank kiri-kanan khas Honda VFR800.",
    cylinders: 4,
    firingIntervals: [180, 90, 180, 270],
    cylinderBanks: ["left", "right", "left", "right"],
    idleRpm: 1250,
    redlineRpm: 11800,
    maxRpm: 12500,
    stallRpm: 560,
    starterRpm: 440,
    flywheelInertia: 0.84,
    vehicleMassFactor: 245,
    gearRatios: [0, 2.75, 1.94, 1.52, 1.26, 1.08, 0.96],
    finalDrive: 3.85,
    wheelCircumferenceM: 1.98,
    limiterCutMs: 52,
    quickshiftCutMs: 60,
    defaultTuning: {
      exhaustTone: 0.52,
      exhaustBass: 0.62,
      exhaustRoughness: 0.58,
      idleLope: 0.28,
      headerDelayMs: 2.2,
      intakeVolume: 0.5,
      decelPop: true,
      limiterType: "soft",
      masterVolume: 0.72,
    },
  }),
  definePreset({
    id: "v4-twin-pulse",
    name: "90° V4 Twin-Pulse",
    shortLabel: "V4 TP",
    description:
      "Interval 90° / 200° / 90° / 340°, ledakan berpasangan ala Ducati Panigale V4.",
    cylinders: 4,
    firingIntervals: [90, 200, 90, 340],
    cylinderBanks: ["left", "right", "left", "right"],
    idleRpm: 1450,
    redlineRpm: 15000,
    maxRpm: 15800,
    stallRpm: 620,
    starterRpm: 480,
    flywheelInertia: 0.68,
    vehicleMassFactor: 220,
    gearRatios: [0, 2.59, 1.94, 1.55, 1.32, 1.15, 1.04],
    finalDrive: 4.2,
    wheelCircumferenceM: 1.98,
    limiterCutMs: 44,
    quickshiftCutMs: 52,
    defaultTuning: {
      exhaustTone: 0.62,
      exhaustBass: 0.66,
      exhaustRoughness: 0.74,
      idleLope: 0.44,
      headerDelayMs: 2.6,
      intakeVolume: 0.6,
      decelPop: true,
      limiterType: "hard",
      masterVolume: 0.7,
    },
  }),
  definePreset({
    id: "boxer4-180",
    name: "Boxer-4 (EJ Rumble)",
    shortLabel: "B4 UEL",
    description:
      "Flat-4 rata 180° dengan bank kiri/kanan berkelompok untuk rumble Subaru unequal header.",
    cylinders: 4,
    firingIntervals: [180, 180, 180, 180],
    cylinderBanks: ["left", "left", "right", "right"],
    idleRpm: 900,
    redlineRpm: 7200,
    maxRpm: 7800,
    stallRpm: 440,
    starterRpm: 350,
    flywheelInertia: 1.35,
    vehicleMassFactor: 340,
    gearRatios: [0, 3.45, 2.06, 1.45, 1.09, 0.87, 0.71],
    finalDrive: 3.9,
    wheelCircumferenceM: 2.02,
    limiterCutMs: 60,
    quickshiftCutMs: 68,
    defaultTuning: {
      exhaustTone: 0.34,
      exhaustBass: 0.82,
      exhaustRoughness: 0.6,
      idleLope: 0.3,
      headerDelayMs: 6.5,
      intakeVolume: 0.38,
      decelPop: true,
      limiterType: "soft",
      masterVolume: 0.74,
    },
  }),
];

export const DEFAULT_PRESET_ID = "harley-45-vtwin";

export function getPresetById(id: string): EnginePreset {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS[0];
}

export function getPresetsByCylinder(cylinders: CylinderCount): EnginePreset[] {
  return PRESETS.filter((preset) => preset.cylinders === cylinders);
}
