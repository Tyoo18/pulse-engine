import type { EnginePreset } from "../engine/presets";

interface PresetBarProps {
  presets: EnginePreset[];
  activeId: string;
  onSelect: (id: string) => void;
}

export function PresetBar({ presets, activeId, onSelect }: PresetBarProps) {
  return (
    <div
      className="preset-bar"
      role="group"
      aria-label="Pilih konfigurasi mesin"
    >
      {presets.map((preset) => {
        const isActive = preset.id === activeId;
        const intervalText = preset.firingIntervals
          .map((deg) => `${deg}°`)
          .join(" / ");

        return (
          <button
            key={preset.id}
            type="button"
            className={`preset-item${isActive ? " is-active" : ""}`}
            aria-pressed={isActive}
            onClick={() => onSelect(preset.id)}
          >
            <span className="preset-code">{preset.shortLabel}</span>
            <span className="preset-name">{preset.name}</span>
            <span className="preset-meta">{intervalText}</span>
          </button>
        );
      })}
    </div>
  );
}
