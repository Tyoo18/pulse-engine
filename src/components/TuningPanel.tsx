import { useRef, useState, type ChangeEvent } from "react";
import type { LimiterType, TuningParams } from "../engine/presets";

interface TuningPanelProps {
  tuning: TuningParams;
  onChange: (patch: Partial<TuningParams>) => void;
  onReset: () => void;
  onExportPreset: () => void;
  onImportPreset: (rawText: string) => { ok: boolean; message: string };
  idleRpm: number;
}

interface SliderSpec {
  key:
    | "exhaustTone"
    | "exhaustBass"
    | "exhaustRoughness"
    | "idleLope"
    | "headerDelayMs"
    | "intakeVolume"
    | "masterVolume"
    | "idleRpmScale";
  label: string;
  min: number;
  max: number;
  step: number;
  lowHint: string;
  highHint: string;
  format: (value: number, baseIdleRpm: number) => string;
}

const SLIDERS: SliderSpec[] = [
  {
    key: "exhaustTone",
    label: "Resonansi Knalpot",
    min: 0,
    max: 1,
    step: 0.01,
    lowHint: "Panjang / dalam",
    highHint: "Pendek / tajam",
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: "exhaustBass",
    label: "Bass Knalpot",
    min: 0,
    max: 1,
    step: 0.01,
    lowHint: "Tipis",
    highHint: "Tebal / dalam",
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: "exhaustRoughness",
    label: "Kekasaran / Serak",
    min: 0,
    max: 1,
    step: 0.01,
    lowHint: "Halus",
    highHint: "Kasar",
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: "idleLope",
    label: "Idle Lope",
    min: 0,
    max: 1,
    step: 0.01,
    lowHint: "Stabil",
    highHint: "Timpang",
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: "idleRpmScale",
    label: "Langsam (Idle RPM)",
    min: 0.65,
    max: 1.5,
    step: 0.01,
    lowHint: "Rendah / pelan",
    highHint: "Tinggi / dingin",
    format: (v, baseIdleRpm) =>
      `${Math.round(baseIdleRpm * v).toLocaleString("id-ID")} rpm`,
  },
  {
    key: "headerDelayMs",
    label: "Header Bank Delay",
    min: 0,
    max: 12,
    step: 0.1,
    lowHint: "Sama panjang",
    highHint: "Unequal header",
    format: (v) => `${v.toFixed(1)} ms`,
  },
  {
    key: "intakeVolume",
    label: "Suara Intake / Airbox",
    min: 0,
    max: 1,
    step: 0.01,
    lowHint: "Kecil",
    highHint: "Tebal",
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: "masterVolume",
    label: "Volume Utama",
    min: 0,
    max: 1,
    step: 0.01,
    lowHint: "0%",
    highHint: "100%",
    format: (v) => `${Math.round(v * 100)}%`,
  },
];

const LIMITER_OPTIONS: Array<{ value: LimiterType; label: string }> = [
  { value: "hard", label: "Hard Cut" },
  { value: "soft", label: "Soft Cut" },
];

export function TuningPanel({
  tuning,
  onChange,
  onReset,
  onExportPreset,
  onImportPreset,
  idleRpm,
}: TuningPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ioFeedback, setIoFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const handleExport = () => {
    onExportPreset();
    setIoFeedback({ kind: "ok", text: "File preset JSON diekspor." });
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const result = onImportPreset(text);
      setIoFeedback({
        kind: result.ok ? "ok" : "error",
        text: result.message,
      });
    } catch {
      setIoFeedback({ kind: "error", text: "Gagal membaca file preset." });
    }
  };

  return (
    <section
      className="panel tuning-panel"
      aria-label="Tuning knalpot dan limiter"
    >
      <header className="panel-head">
        <div>
          <h2 className="panel-title">Tuning Knalpot</h2>
          <p className="panel-sub">
            Sesuaikan warna pipa, header delay, dan karakter limiter
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={onReset}>
          Reset Preset
        </button>
      </header>

      <div className="tuning-list">
        {SLIDERS.map((spec) => {
          const value = tuning[spec.key];
          const id = `tuning-${spec.key}`;

          return (
            <div key={spec.key} className="tuning-item">
              <div className="tuning-row-head">
                <label htmlFor={id} className="tuning-label">
                  {spec.label}
                </label>
                <span className="tuning-value">
                  {spec.format(value, idleRpm)}
                </span>
              </div>
              <input
                id={id}
                type="range"
                min={spec.min}
                max={spec.max}
                step={spec.step}
                value={value}
                onChange={(e) =>
                  onChange({ [spec.key]: Number(e.target.value) })
                }
                className="range-input"
              />
              <div className="tuning-hints" aria-hidden="true">
                <span>{spec.lowHint}</span>
                <span>{spec.highHint}</span>
              </div>
            </div>
          );
        })}

        <div className="tuning-item limiter-item">
          <div className="tuning-row-head">
            <span className="tuning-label">Decel Pop / Backfire</span>
            <span className="tuning-value">
              {tuning.decelPop ? "Aktif" : "Mati"}
            </span>
          </div>
          <div
            className="segmented-control"
            role="group"
            aria-label="Decel pop knalpot"
          >
            <button
              type="button"
              className={`segment-btn${tuning.decelPop ? " is-active" : ""}`}
              aria-pressed={tuning.decelPop}
              onClick={() => onChange({ decelPop: true })}
            >
              Aktif
            </button>
            <button
              type="button"
              className={`segment-btn${!tuning.decelPop ? " is-active" : ""}`}
              aria-pressed={!tuning.decelPop}
              onClick={() => onChange({ decelPop: false })}
            >
              Mati
            </button>
          </div>
        </div>

        <div className="tuning-item limiter-item">
          <div className="tuning-row-head">
            <span className="tuning-label">Karakter Rev Limiter</span>
            <span className="tuning-value">
              {tuning.limiterType === "hard" ? "Hard Cut" : "Soft Cut"}
            </span>
          </div>
          <div
            className="segmented-control"
            role="group"
            aria-label="Karakter rev limiter"
          >
            {LIMITER_OPTIONS.map((option) => {
              const isActive = tuning.limiterType === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`segment-btn${isActive ? " is-active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => onChange({ limiterType: option.value })}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <footer
        className="preset-io-bar"
        aria-label="Ekspor dan impor preset JSON"
      >
        <div className="preset-io-actions">
          <button type="button" className="btn btn-sm" onClick={handleExport}>
            Export JSON
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleImportClick}
          >
            Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            hidden
          />
        </div>
        {ioFeedback && (
          <p
            className={`io-status${ioFeedback.kind === "error" ? " is-error" : ""}`}
            role="status"
          >
            {ioFeedback.text}
          </p>
        )}
      </footer>
    </section>
  );
}
