import type { LimiterType, TuningParams } from "../engine/presets";

interface TuningPanelProps {
  tuning: TuningParams;
  onChange: (patch: Partial<TuningParams>) => void;
  onReset: () => void;
}

interface SliderSpec {
  key:
    | "exhaustTone"
    | "exhaustBass"
    | "exhaustRoughness"
    | "idleLope"
    | "headerDelayMs"
    | "intakeVolume"
    | "masterVolume";
  label: string;
  min: number;
  max: number;
  step: number;
  lowHint: string;
  highHint: string;
  format: (value: number) => string;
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

export function TuningPanel({ tuning, onChange, onReset }: TuningPanelProps) {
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
                <span className="tuning-value">{spec.format(value)}</span>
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
    </section>
  );
}
