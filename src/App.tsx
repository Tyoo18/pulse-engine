import { useEffect, useRef, useState } from "react";
import { PRESETS } from "./engine/presets";
import { isHarleyVtwinPreset } from "./engine/vtwinBuild";
import { useEngineLoop } from "./hooks/useEngineLoop";
import { PresetBar } from "./components/PresetBar";
import { Tachometer } from "./components/Tachometer";
import { FiringWheel } from "./components/FiringWheel";
import { Pedals } from "./components/Pedals";
import { TuningPanel } from "./components/TuningPanel";
import { VtwinBuildPanel } from "./components/VtwinBuildPanel";

export function App() {
  const {
    preset,
    tuning,
    vtwinBuild,
    ui,
    snapshotRef,
    crankAngleRef,
    analyserRef,
    selectPreset,
    updateVtwinBuild,
    updateTuning,
    resetTuning,
    toggleIgnition,
    triggerBlip,
    shiftUp,
    shiftDown,
    setThrottleInput,
    setClutchInput,
    setBrakeInput,
    toggleMute,
    toggleAutoBlip,
    toggleQuickshifter,
    exportPreset,
    importPreset,
    resetEngine,
  } = useEngineLoop();

  const [resetSignal, setResetSignal] = useState(0);
  const scopeWrapRef = useRef<HTMLDivElement>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = scopeWrapRef.current;
    const canvas = scopeCanvasRef.current;
    if (!wrap || !canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let data = new Uint8Array(1024);
    let rafId = 0;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(200, Math.round(rect.width));
      height = Math.max(56, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const draw = () => {
      ctx.clearRect(0, 0, width, height);

      const midY = height * 0.5;
      ctx.strokeStyle = "#E3DDD2";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      const analyser = analyserRef.current;
      const snap = snapshotRef.current;

      if (
        analyser &&
        (snap.state === "running" || snap.state === "starting" || snap.rpm > 30)
      ) {
        if (data.length !== analyser.fftSize) {
          data = new Uint8Array(analyser.fftSize);
        }
        analyser.getByteTimeDomainData(data);

        ctx.strokeStyle = snap.ignitionCut ? "#C44D27" : "#26231F";
        ctx.lineWidth = 1.6;
        ctx.beginPath();

        const slice = width / (data.length - 1);
        for (let i = 0; i < data.length; i++) {
          const sample = (data[i] - 128) / 128;
          const x = i * slice;
          const y = midY + sample * (height * 0.42);
          if (i === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [analyserRef, snapshotRef]);

  const handleReset = () => {
    resetEngine();
    setResetSignal((count) => count + 1);
  };

  const ignitionLabel =
    ui.state === "running"
      ? "Matikan"
      : ui.state === "starting"
        ? "Starter..."
        : ui.state === "stalled"
          ? "Starter Ulang"
          : "Nyalakan";

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-block">
          <h1 className="brand-title">PulseEngine</h1>
          <p className="brand-sub">
            Sintesis suara mesin 4-tak & simulasi drivetrain
          </p>
        </div>

        <div className="top-actions">
          <button
            type="button"
            className={`btn btn-primary${ui.state === "running" ? " is-running" : ""}`}
            onClick={toggleIgnition}
          >
            {ignitionLabel}
            <kbd>S</kbd>
          </button>
          <button
            type="button"
            className={`btn${ui.isMuted ? " is-toggled" : ""}`}
            aria-pressed={ui.isMuted}
            onClick={toggleMute}
          >
            {ui.isMuted ? "Unmute" : "Mute"}
          </button>
          <button type="button" className="btn" onClick={handleReset}>
            Reset
          </button>
        </div>
      </header>

      <main className="main-stack">
        <PresetBar
          presets={PRESETS}
          activeId={preset.id}
          onSelect={selectPreset}
        />

        {isHarleyVtwinPreset(preset.id) && (
          <VtwinBuildPanel config={vtwinBuild} onChange={updateVtwinBuild} />
        )}

        <div className="instruments-grid">
          <Tachometer
            preset={preset}
            snapshotRef={snapshotRef}
            state={ui.state}
            gear={ui.gear}
            idleRpmScale={tuning.idleRpmScale}
          />
          <FiringWheel
            preset={preset}
            snapshotRef={snapshotRef}
            crankAngleRef={crankAngleRef}
          />
        </div>

        <section className="panel scope-panel" aria-label="Gelombang audio">
          <div className="scope-meta">
            <div className="scope-meta-left">
              <span className="scope-title">Waveform Output</span>
              {ui.engineMode !== "pending" && (
                <span className="engine-mode-tag">
                  {ui.engineMode === "worklet"
                    ? "AudioWorklet"
                    : "Fallback Scheduler"}
                </span>
              )}
            </div>
            <span className="scope-status">
              {ui.state === "stalled"
                ? "Mesin mati (stall) — tekan S atau Starter Ulang"
                : ui.audioReady
                  ? ui.isMuted
                    ? "Audio dibisukan"
                    : "Audio aktif"
                  : "Tekan Nyalakan (S) untuk mulai simulasi audio"}
            </span>
          </div>
          <div className="scope-canvas-wrap" ref={scopeWrapRef}>
            <canvas ref={scopeCanvasRef} className="scope-canvas" />
          </div>
        </section>

        <div className="controls-grid">
          <Pedals
            presetId={preset.id}
            resetSignal={resetSignal}
            snapshotRef={snapshotRef}
            state={ui.state}
            gear={ui.gear}
            maxGear={preset.gearRatios.length - 1}
            autoBlip={ui.autoBlip}
            quickshifter={ui.quickshifter}
            onThrottleChange={setThrottleInput}
            onClutchChange={setClutchInput}
            onBrakeChange={setBrakeInput}
            onBlip={triggerBlip}
            onShiftUp={shiftUp}
            onShiftDown={shiftDown}
            onToggleAutoBlip={toggleAutoBlip}
            onToggleQuickshifter={toggleQuickshifter}
          />
          <TuningPanel
            tuning={tuning}
            onChange={updateTuning}
            onReset={resetTuning}
            onExportPreset={exportPreset}
            onImportPreset={importPreset}
            idleRpm={preset.idleRpm}
          />
        </div>
      </main>
    </div>
  );
}

export default App;
