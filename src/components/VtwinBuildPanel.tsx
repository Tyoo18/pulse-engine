import {
  VTWIN_CAMS,
  VTWIN_ENGINE_GENS,
  VTWIN_EXHAUSTS,
  getVtwinCamSpec,
  getVtwinEngineSpec,
  getVtwinExhaustSpec,
  type VtwinBuildConfig,
} from "../engine/vtwinBuild";

interface VtwinBuildPanelProps {
  config: VtwinBuildConfig;
  onChange: (patch: Partial<VtwinBuildConfig>) => void;
}

export function VtwinBuildPanel({ config, onChange }: VtwinBuildPanelProps) {
  const activeEngine = getVtwinEngineSpec(config.engineGen);
  const activeExhaust = getVtwinExhaustSpec(config.exhaust);
  const activeCam = getVtwinCamSpec(config.cam);

  return (
    <section
      className="panel vtwin-build-panel"
      aria-label="Konfigurasi V-Twin Harley"
    >
      <header className="panel-head">
        <div>
          <h2 className="panel-title">Racikan V-Twin</h2>
          <p className="panel-sub">
            Ubah generasi mesin, knalpot, atau cam kapan saja termasuk saat
            mesin aktif
          </p>
        </div>
        <span className="vtwin-build-summary">
          {activeEngine.label} / {activeExhaust.label} / {activeCam.label}
        </span>
      </header>

      <div className="vtwin-build-grid">
        <div className="vtwin-build-col">
          <span className="vtwin-build-label">Generasi Mesin</span>
          <div
            className="vtwin-option-list"
            role="group"
            aria-label="Generasi mesin V-Twin"
          >
            {VTWIN_ENGINE_GENS.map((item) => {
              const isActive = item.id === config.engineGen;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`vtwin-option-btn${isActive ? " is-active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => onChange({ engineGen: item.id })}
                >
                  <span>{item.label}</span>
                  <span className="vtwin-option-meta">{item.idleRpm} rpm</span>
                </button>
              );
            })}
          </div>
          <p className="vtwin-option-note">{activeEngine.note}</p>
        </div>

        <div className="vtwin-build-col">
          <span className="vtwin-build-label">Knalpot</span>
          <div
            className="vtwin-option-list"
            role="group"
            aria-label="Tipe knalpot V-Twin"
          >
            {VTWIN_EXHAUSTS.map((item) => {
              const isActive = item.id === config.exhaust;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`vtwin-option-btn${isActive ? " is-active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => onChange({ exhaust: item.id })}
                >
                  <span>{item.label}</span>
                  <span className="vtwin-option-meta">
                    {item.headerDelayMs.toFixed(1)} ms
                  </span>
                </button>
              );
            })}
          </div>
          <p className="vtwin-option-note">{activeExhaust.note}</p>
        </div>

        <div className="vtwin-build-col">
          <span className="vtwin-build-label">Profil Cam</span>
          <div
            className="vtwin-option-list"
            role="group"
            aria-label="Profil cam V-Twin"
          >
            {VTWIN_CAMS.map((item) => {
              const isActive = item.id === config.cam;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`vtwin-option-btn${isActive ? " is-active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => onChange({ cam: item.id })}
                >
                  <span>{item.label}</span>
                  <span className="vtwin-option-meta">
                    {Math.round(item.overlap * 100)}%
                  </span>
                </button>
              );
            })}
          </div>
          <p className="vtwin-option-note">{activeCam.note}</p>
        </div>
      </div>
    </section>
  );
}
