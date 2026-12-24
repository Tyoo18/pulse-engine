import type { EnginePreset } from "./presets";

export const HARLEY_VTWIN_PRESET_ID = "harley-45-vtwin";

export type VtwinEngineGenId =
  | "evo-carb"
  | "twincam-carb"
  | "twincam-efi"
  | "m8-efi";
export type VtwinExhaustId = "kerker-dual" | "sns-2in1" | "bassani-2in1";
export type VtwinCamId = "stock" | "torque" | "choppy";

export interface VtwinBuildConfig {
  engineGen: VtwinEngineGenId;
  exhaust: VtwinExhaustId;
  cam: VtwinCamId;
}

export interface VtwinEngineGenSpec {
  id: VtwinEngineGenId;
  label: string;
  fueling: "carb" | "efi";
  note: string;
  idleRpm: number;
  redlineRpm: number;
  maxRpm: number;
  stallRpm: number;
  starterRpm: number;
  flywheelScale: number;
  lopeBase: number;
  carbChop: number;
  valvetrainGain: number;
  toneShift: number;
  bassShift: number;
  roughnessShift: number;
  roarBias: number;
}

export interface VtwinExhaustSpec {
  id: VtwinExhaustId;
  label: string;
  note: string;
  headerDelayMs: number;
  collectorBlend: number;
  toneShift: number;
  bassShift: number;
  roughnessShift: number;
  barkBoost: number;
  barkFreqHz: number;
  droneLevel: number;
  roarLevel: number;
  pipeLengthMs: number;
  combWet: number;
  irWet: number;
}

export interface VtwinCamSpec {
  id: VtwinCamId;
  label: string;
  note: string;
  overlap: number;
  blowdownSharpness: number;
  torqueShift: number;
  idleRpmAdd: number;
  lopeMult: number;
  misfireRate: number;
  valvetrainMult: number;
  roarMult: number;
}

export interface WorkletBuildPayload {
  carbChop: number;
  misfireRate: number;
  overlap: number;
  blowdownSharpness: number;
  valvetrainMult: number;
  toneShift: number;
  bassShift: number;
  roughnessShift: number;
  roarLevel: number;
  collectorBlend: number;
  barkBoost: number;
}

export interface ResolvedVtwinProfile {
  config: VtwinBuildConfig;
  engine: VtwinEngineGenSpec;
  exhaust: VtwinExhaustSpec;
  cam: VtwinCamSpec;
  physics: {
    torqueShift: number;
    idleInstability: number;
    flywheelScale: number;
  };
  worklet: WorkletBuildPayload;
  exhaustBus: {
    collectorBlend: number;
    barkBoost: number;
    barkFreqHz: number;
    droneLevel: number;
    pipeLengthMs: number;
    combWet: number;
    irWet: number;
    bassShift: number;
    toneShift: number;
    roughnessShift: number;
  };
}

export const VTWIN_ENGINE_GENS: VtwinEngineGenSpec[] = [
  {
    id: "evo-carb",
    label: "Evo Carb",
    fueling: "carb",
    note: "2-katup tanpa balancer, cam gir mentah, gampang langsam rendah.",
    idleRpm: 760,
    redlineRpm: 5500,
    maxRpm: 6000,
    stallRpm: 380,
    starterRpm: 300,
    flywheelScale: 1.08,
    lopeBase: 0.96,
    carbChop: 0.86,
    valvetrainGain: 1.18,
    toneShift: -0.06,
    bassShift: 0.06,
    roughnessShift: 0.08,
    roarBias: 0.95,
  },
  {
    id: "twincam-carb",
    label: "Twin Cam Carb",
    fueling: "carb",
    note: "2-katup rantai ganda, vakum karbu bikin idle bawah masih choppy.",
    idleRpm: 820,
    redlineRpm: 5600,
    maxRpm: 6100,
    stallRpm: 400,
    starterRpm: 320,
    flywheelScale: 0.98,
    lopeBase: 0.84,
    carbChop: 0.66,
    valvetrainGain: 1.0,
    toneShift: 0.0,
    bassShift: 0.02,
    roughnessShift: 0.04,
    roarBias: 1.0,
  },
  {
    id: "twincam-efi",
    label: "Twin Cam EFI",
    fueling: "efi",
    note: "Mekanis sama dengan Twin Cam Carb tapi injektor lebih stabil & idle tinggi.",
    idleRpm: 980,
    redlineRpm: 5600,
    maxRpm: 6100,
    stallRpm: 440,
    starterRpm: 340,
    flywheelScale: 0.96,
    lopeBase: 0.68,
    carbChop: 0.08,
    valvetrainGain: 0.95,
    toneShift: 0.02,
    bassShift: 0.0,
    roughnessShift: 0.0,
    roarBias: 1.02,
  },
  {
    id: "m8-efi",
    label: "M8 EFI",
    fueling: "efi",
    note: "4-katup dengan counterbalancer, halus dan rapi di bawah lalu penuh di atas.",
    idleRpm: 920,
    redlineRpm: 5800,
    maxRpm: 6300,
    stallRpm: 430,
    starterRpm: 360,
    flywheelScale: 0.88,
    lopeBase: 0.48,
    carbChop: 0.03,
    valvetrainGain: 0.42,
    toneShift: 0.06,
    bassShift: 0.04,
    roughnessShift: -0.1,
    roarBias: 1.12,
  },
];

export const VTWIN_EXHAUSTS: VtwinExhaustSpec[] = [
  {
    id: "kerker-dual",
    label: "Kerker True Dual",
    note: "Dua pipa terpisah penuh, thunder kiri–kanan kering dan dalam.",
    headerDelayMs: 3.8,
    collectorBlend: 0.08,
    toneShift: -0.04,
    bassShift: 0.06,
    roughnessShift: 0.06,
    barkBoost: 0.94,
    barkFreqHz: 980,
    droneLevel: 0.12,
    roarLevel: 0.92,
    pipeLengthMs: 11.5,
    combWet: 0.28,
    irWet: 0.3,
  },
  {
    id: "sns-2in1",
    label: "S&S 2-into-1",
    note: "Collector menyatu, suara dalam, padat, dan ada drone cruising tipis.",
    headerDelayMs: 1.2,
    collectorBlend: 0.78,
    toneShift: -0.08,
    bassShift: 0.12,
    roughnessShift: -0.02,
    barkBoost: 0.88,
    barkFreqHz: 760,
    droneLevel: 0.62,
    roarLevel: 1.26,
    pipeLengthMs: 9.8,
    combWet: 0.34,
    irWet: 0.32,
  },
  {
    id: "bassani-2in1",
    label: "Bassani 2-into-1",
    note: "Stepped megaphone pendek, lebih garang, snappy, dan barky di mid atas.",
    headerDelayMs: 1.0,
    collectorBlend: 0.72,
    toneShift: 0.14,
    bassShift: 0.02,
    roughnessShift: 0.14,
    barkBoost: 1.38,
    barkFreqHz: 1480,
    droneLevel: 0.34,
    roarLevel: 1.2,
    pipeLengthMs: 7.4,
    combWet: 0.3,
    irWet: 0.28,
  },
];

export const VTWIN_CAMS: VtwinCamSpec[] = [
  {
    id: "stock",
    label: "Stock",
    note: "Overlap kecil, bawah enteng dan rata.",
    overlap: 0.25,
    blowdownSharpness: 0.35,
    torqueShift: -0.04,
    idleRpmAdd: 0,
    lopeMult: 0.8,
    misfireRate: 0.02,
    valvetrainMult: 0.85,
    roarMult: 0.92,
  },
  {
    id: "torque",
    label: "Torque",
    note: "Overlap menengah, hentakan brap bawah–tengah lebih padat.",
    overlap: 0.58,
    blowdownSharpness: 0.68,
    torqueShift: 0.02,
    idleRpmAdd: 25,
    lopeMult: 1.12,
    misfireRate: 0.07,
    valvetrainMult: 1.08,
    roarMult: 1.1,
  },
  {
    id: "choppy",
    label: "Choppy",
    note: "Overlap besar, bawah berat/pincang lalu nge-roar kencang di atas.",
    overlap: 0.95,
    blowdownSharpness: 0.95,
    torqueShift: 0.11,
    idleRpmAdd: 60,
    lopeMult: 1.45,
    misfireRate: 0.17,
    valvetrainMult: 1.3,
    roarMult: 1.22,
  },
];

export const DEFAULT_VTWIN_BUILD: VtwinBuildConfig = {
  engineGen: "twincam-carb",
  exhaust: "sns-2in1",
  cam: "torque",
};

export function isHarleyVtwinPreset(presetId: string): boolean {
  return presetId === HARLEY_VTWIN_PRESET_ID;
}

export function getVtwinEngineSpec(id: VtwinEngineGenId): VtwinEngineGenSpec {
  return (
    VTWIN_ENGINE_GENS.find((item) => item.id === id) ?? VTWIN_ENGINE_GENS[1]
  );
}

export function getVtwinExhaustSpec(id: VtwinExhaustId): VtwinExhaustSpec {
  return VTWIN_EXHAUSTS.find((item) => item.id === id) ?? VTWIN_EXHAUSTS[1];
}

export function getVtwinCamSpec(id: VtwinCamId): VtwinCamSpec {
  return VTWIN_CAMS.find((item) => item.id === id) ?? VTWIN_CAMS[1];
}

export function sanitizeVtwinBuild(
  raw: unknown,
  fallback: VtwinBuildConfig = DEFAULT_VTWIN_BUILD,
): VtwinBuildConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...fallback };
  }
  const rec = raw as Record<string, unknown>;
  const engineGen = VTWIN_ENGINE_GENS.some((item) => item.id === rec.engineGen)
    ? (rec.engineGen as VtwinEngineGenId)
    : fallback.engineGen;
  const exhaust = VTWIN_EXHAUSTS.some((item) => item.id === rec.exhaust)
    ? (rec.exhaust as VtwinExhaustId)
    : fallback.exhaust;
  const cam = VTWIN_CAMS.some((item) => item.id === rec.cam)
    ? (rec.cam as VtwinCamId)
    : fallback.cam;

  return { engineGen, exhaust, cam };
}

export function resolveVtwinPreset(
  basePreset: EnginePreset,
  config: VtwinBuildConfig,
): EnginePreset {
  if (!isHarleyVtwinPreset(basePreset.id)) return basePreset;
  const engine = getVtwinEngineSpec(config.engineGen);
  const cam = getVtwinCamSpec(config.cam);

  return {
    ...basePreset,
    idleRpm: engine.idleRpm + cam.idleRpmAdd,
    redlineRpm: engine.redlineRpm,
    maxRpm: engine.maxRpm,
    stallRpm: engine.stallRpm,
    starterRpm: engine.starterRpm,
  };
}

export function resolveVtwinProfile(
  config: VtwinBuildConfig,
): ResolvedVtwinProfile {
  const engine = getVtwinEngineSpec(config.engineGen);
  const exhaust = getVtwinExhaustSpec(config.exhaust);
  const cam = getVtwinCamSpec(config.cam);

  const toneShift = engine.toneShift + exhaust.toneShift;
  const bassShift = engine.bassShift + exhaust.bassShift;
  const roughnessShift = engine.roughnessShift + exhaust.roughnessShift;
  const effectiveMisfire =
    engine.fueling === "carb"
      ? cam.misfireRate * (0.65 + engine.carbChop * 0.65)
      : cam.misfireRate * 0.12;

  return {
    config: { ...config },
    engine,
    exhaust,
    cam,
    physics: {
      torqueShift: cam.torqueShift,
      idleInstability:
        engine.lopeBase *
        cam.lopeMult *
        (engine.fueling === "carb" ? 1.18 : 0.78),
      flywheelScale: engine.flywheelScale,
    },
    worklet: {
      carbChop: engine.carbChop,
      misfireRate: effectiveMisfire,
      overlap: cam.overlap,
      blowdownSharpness: cam.blowdownSharpness,
      valvetrainMult: engine.valvetrainGain * cam.valvetrainMult,
      toneShift,
      bassShift,
      roughnessShift,
      roarLevel: exhaust.roarLevel * engine.roarBias * cam.roarMult,
      collectorBlend: exhaust.collectorBlend,
      barkBoost: exhaust.barkBoost,
    },
    exhaustBus: {
      collectorBlend: exhaust.collectorBlend,
      barkBoost: exhaust.barkBoost,
      barkFreqHz: exhaust.barkFreqHz,
      droneLevel: exhaust.droneLevel,
      pipeLengthMs: exhaust.pipeLengthMs,
      combWet: exhaust.combWet,
      irWet: exhaust.irWet,
      bassShift,
      toneShift,
      roughnessShift,
    },
  };
}
