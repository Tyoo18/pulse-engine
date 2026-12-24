import { useEffect, useState } from "react";
import {
  CYLINDER_COUNTS,
  type CylinderCount,
  type EnginePreset,
} from "../engine/presets";

interface PresetBarProps {
  presets: EnginePreset[];
  activeId: string;
  onSelect: (id: string) => void;
}

export function PresetBar({ presets, activeId, onSelect }: PresetBarProps) {
  const activeCylinders: CylinderCount =
    presets.find((preset) => preset.id === activeId)?.cylinders ?? 2;
  const [selectedCyl, setSelectedCyl] =
    useState<CylinderCount>(activeCylinders);

  useEffect(() => {
    setSelectedCyl(activeCylinders);
  }, [activeCylinders]);

  const visiblePresets = presets.filter(
    (preset) => preset.cylinders === selectedCyl,
  );

  return (
    <section className="preset-section" aria-label="Konfigurasi mesin">
      <div
        className="cyl-tabs"
        role="tablist"
        aria-label="Filter jumlah silinder"
      >
        {CYLINDER_COUNTS.map((count) => {
          const isSelected = count === selectedCyl;
          const total = presets.filter(
            (preset) => preset.cylinders === count,
          ).length;

          return (
            <button
              key={count}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`cyl-tab${isSelected ? " is-active" : ""}`}
              onClick={() => setSelectedCyl(count)}
            >
              <span>{count} Silinder</span>
              <span className="cyl-count">{total}</span>
            </button>
          );
        })}
      </div>

      <div
        className="preset-bar"
        role="group"
        aria-label={`Preset ${selectedCyl} silinder`}
      >
        {visiblePresets.map((preset) => {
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
    </section>
  );
}
