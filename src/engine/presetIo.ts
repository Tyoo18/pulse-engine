import type {
  EnginePreset,
  ExhaustBank,
  LimiterType,
  TuningParams,
} from "./presets";
import {
  DEFAULT_VTWIN_BUILD,
  isHarleyVtwinPreset,
  sanitizeVtwinBuild,
  type VtwinBuildConfig,
} from "./vtwinBuild";

export const EXPORT_FORMAT_VERSION = 1;

export interface ExportedEngineMeta {
  cylinders: number;
  firingIntervals: number[];
  cylinderAngles: number[];
  cylinderBanks: ExhaustBank[];
  idleRpm: number;
  redlineRpm: number;
  maxRpm: number;
  flywheelInertia: number;
  gearRatios: number[];
  finalDrive: number;
  wheelCircumferenceM: number;
  limiterCutMs: number;
  quickshiftCutMs: number;
}

export interface PulseEnginePresetFile {
  app: "PulseEngine";
  version: number;
  exportedAt: string;
  presetId: string;
  presetName: string;
  tuning: TuningParams;
  vtwinBuild?: VtwinBuildConfig;
  engine: ExportedEngineMeta;
}

export type ImportPresetResult =
  | {
      ok: true;
      presetId: string;
      presetName: string;
      tuning: TuningParams;
      vtwinBuild?: VtwinBuildConfig;
    }
  | { ok: false; error: string };

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function readFinite(
  obj: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  const val = obj[key];
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function sanitizeTuning(
  raw: Record<string, unknown>,
  base: TuningParams,
): TuningParams {
  const limiterRaw = raw.limiterType;
  const limiterType: LimiterType =
    limiterRaw === "hard" || limiterRaw === "soft"
      ? limiterRaw
      : base.limiterType;

  return {
    exhaustTone: clamp(readFinite(raw, "exhaustTone", base.exhaustTone), 0, 1),
    exhaustBass: clamp(readFinite(raw, "exhaustBass", base.exhaustBass), 0, 1),
    exhaustRoughness: clamp(
      readFinite(raw, "exhaustRoughness", base.exhaustRoughness),
      0,
      1,
    ),
    idleLope: clamp(readFinite(raw, "idleLope", base.idleLope), 0, 1),
    idleRpmScale: clamp(
      readFinite(raw, "idleRpmScale", base.idleRpmScale),
      0.65,
      1.5,
    ),
    headerDelayMs: clamp(
      readFinite(raw, "headerDelayMs", base.headerDelayMs),
      0,
      12,
    ),
    intakeVolume: clamp(
      readFinite(raw, "intakeVolume", base.intakeVolume),
      0,
      1,
    ),
    decelPop: typeof raw.decelPop === "boolean" ? raw.decelPop : base.decelPop,
    limiterType,
    masterVolume: clamp(
      readFinite(raw, "masterVolume", base.masterVolume),
      0,
      1,
    ),
  };
}

export function buildPresetExportPayload(
  preset: EnginePreset,
  tuning: TuningParams,
  vtwinBuild?: VtwinBuildConfig,
): PulseEnginePresetFile {
  const payload: PulseEnginePresetFile = {
    app: "PulseEngine",
    version: EXPORT_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    presetId: preset.id,
    presetName: preset.name,
    tuning: { ...tuning },
    engine: {
      cylinders: preset.cylinders,
      firingIntervals: [...preset.firingIntervals],
      cylinderAngles: [...preset.cylinderAngles],
      cylinderBanks: [...preset.cylinderBanks],
      idleRpm: preset.idleRpm,
      redlineRpm: preset.redlineRpm,
      maxRpm: preset.maxRpm,
      flywheelInertia: preset.flywheelInertia,
      gearRatios: [...preset.gearRatios],
      finalDrive: preset.finalDrive,
      wheelCircumferenceM: preset.wheelCircumferenceM,
      limiterCutMs: preset.limiterCutMs,
      quickshiftCutMs: preset.quickshiftCutMs,
    },
  };

  if (isHarleyVtwinPreset(preset.id) && vtwinBuild) {
    payload.vtwinBuild = { ...vtwinBuild };
  }

  return payload;
}

export function downloadPresetJson(
  preset: EnginePreset,
  tuning: TuningParams,
  vtwinBuild?: VtwinBuildConfig,
): void {
  const payload = buildPresetExportPayload(preset, tuning, vtwinBuild);
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = `pulse-engine-${preset.id}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseImportedPresetJson(
  rawText: string,
  presets: EnginePreset[],
): ImportPresetResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "File JSON tidak valid atau rusak." };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Format file preset harus berupa objek JSON." };
  }

  const record = parsed as Record<string, unknown>;
  if (record.app !== "PulseEngine") {
    return { ok: false, error: "File ini bukan ekspor preset PulseEngine." };
  }

  const presetId = typeof record.presetId === "string" ? record.presetId : "";
  const matched = presets.find((p) => p.id === presetId);
  if (!matched) {
    return {
      ok: false,
      error: `Preset "${presetId || "kosong"}" tidak ditemukan di versi ini.`,
    };
  }

  if (
    !record.tuning ||
    typeof record.tuning !== "object" ||
    Array.isArray(record.tuning)
  ) {
    return { ok: false, error: "Data tuning di dalam JSON tidak ditemukan." };
  }

  const tuning = sanitizeTuning(
    record.tuning as Record<string, unknown>,
    matched.defaultTuning,
  );
  const vtwinBuild =
    isHarleyVtwinPreset(matched.id) && record.vtwinBuild !== undefined
      ? sanitizeVtwinBuild(record.vtwinBuild, DEFAULT_VTWIN_BUILD)
      : undefined;

  return {
    ok: true,
    presetId: matched.id,
    presetName: matched.name,
    tuning,
    ...(vtwinBuild ? { vtwinBuild } : {}),
  };
}
