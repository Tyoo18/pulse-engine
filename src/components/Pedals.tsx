import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { EngineSnapshot, EngineState } from "../engine/physics";

interface PedalsProps {
  presetId: string;
  resetSignal: number;
  snapshotRef: { current: EngineSnapshot };
  state: EngineState;
  gear: number;
  maxGear: number;
  autoBlip: boolean;
  quickshifter: boolean;
  onThrottleChange: (value: number) => void;
  onClutchChange: (value: number) => void;
  onBrakeChange: (value: number) => void;
  onBlip: () => void;
  onShiftUp: () => void;
  onShiftDown: () => void;
  onToggleAutoBlip: () => void;
  onToggleQuickshifter: () => void;
}

type GasMode = "hold" | "spring";

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function horizontalRatioFromPointer(
  event: PointerEvent<HTMLDivElement>,
): number {
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width <= 0) return 0;
  return clamp01((event.clientX - rect.left) / rect.width);
}

function verticalRatioFromPointer(event: PointerEvent<HTMLDivElement>): number {
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.height <= 0) return 0;
  return clamp01((rect.bottom - event.clientY) / rect.height);
}

export function Pedals({
  presetId,
  resetSignal,
  snapshotRef,
  state,
  gear,
  maxGear,
  autoBlip,
  quickshifter,
  onThrottleChange,
  onClutchChange,
  onBrakeChange,
  onBlip,
  onShiftUp,
  onShiftDown,
  onToggleAutoBlip,
  onToggleQuickshifter,
}: PedalsProps) {
  const [gasMode, setGasMode] = useState<GasMode>("hold");
  const [throttleHold, setThrottleHold] = useState(0);
  const [clutchHold, setClutchHold] = useState(0);

  const gasTrackRef = useRef<HTMLDivElement>(null);
  const throttleHoldRef = useRef(0);
  const gasModeRef = useRef<GasMode>("hold");

  const throttleFillRef = useRef<HTMLDivElement>(null);
  const throttlePctRef = useRef<HTMLSpanElement>(null);
  const clutchFillRef = useRef<HTMLDivElement>(null);
  const clutchPctRef = useRef<HTMLSpanElement>(null);
  const clutchStateRef = useRef<HTMLSpanElement>(null);
  const brakeFillRef = useRef<HTMLDivElement>(null);
  const brakePctRef = useRef<HTMLSpanElement>(null);
  const loadFillRef = useRef<HTMLDivElement>(null);
  const loadPctRef = useRef<HTMLSpanElement>(null);

  const draggingThrottleRef = useRef(false);
  const draggingBrakeRef = useRef(false);

  useEffect(() => {
    throttleHoldRef.current = throttleHold;
  }, [throttleHold]);

  useEffect(() => {
    gasModeRef.current = gasMode;
  }, [gasMode]);

  // Reset held throttle and clutch when switching presets or resetting engine
  useEffect(() => {
    setThrottleHold(0);
    setClutchHold(0);
    onThrottleChange(0);
    onClutchChange(0);
  }, [presetId, resetSignal, onThrottleChange, onClutchChange]);

  // Non-passive wheel listener lets mouse scroll fine-tune throttle cleanly
  useEffect(() => {
    const track = gasTrackRef.current;
    if (!track) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY < 0 ? 3 : -3;
      const next = Math.max(0, Math.min(100, throttleHoldRef.current + delta));
      if (gasModeRef.current !== "hold") {
        setGasMode("hold");
      }
      setThrottleHold(next);
      onThrottleChange(next / 100);
    };

    track.addEventListener("wheel", onWheel, { passive: false });
    return () => track.removeEventListener("wheel", onWheel);
  }, [onThrottleChange]);

  useEffect(() => {
    let rafId = 0;
    let lastThrottle = -1;
    let lastClutch = -1;
    let lastBrake = -1;
    let lastLoad = -1;
    let lastClutchZone = "";

    const updateBars = () => {
      const snap = snapshotRef.current;

      const thrPct = Math.round(snap.effectiveThrottle * 100);
      if (thrPct !== lastThrottle) {
        lastThrottle = thrPct;
        if (throttleFillRef.current) {
          throttleFillRef.current.style.height = `${thrPct}%`;
        }
        if (throttlePctRef.current) {
          throttlePctRef.current.textContent = `${thrPct}%`;
        }
      }

      const cluPct = Math.round(snap.clutch * 100);
      const cluZone = snap.inBiteZone
        ? "bite"
        : snap.clutch <= 0.25
          ? "engaged"
          : "open";
      if (cluPct !== lastClutch || cluZone !== lastClutchZone) {
        lastClutch = cluPct;
        lastClutchZone = cluZone;
        if (clutchFillRef.current) {
          clutchFillRef.current.style.width = `${cluPct}%`;
          clutchFillRef.current.dataset.zone = cluZone;
        }
        if (clutchPctRef.current) {
          clutchPctRef.current.textContent = `${cluPct}%`;
        }
        if (clutchStateRef.current) {
          clutchStateRef.current.textContent =
            cluZone === "bite"
              ? "Bite point"
              : cluZone === "engaged"
                ? "Terhubung"
                : "Terlepas";
          clutchStateRef.current.dataset.zone = cluZone;
        }
      }

      const brkPct = Math.round(snap.brake * 100);
      if (brkPct !== lastBrake) {
        lastBrake = brkPct;
        if (brakeFillRef.current) {
          brakeFillRef.current.style.width = `${brkPct}%`;
        }
        if (brakePctRef.current) {
          brakePctRef.current.textContent = `${brkPct}%`;
        }
      }

      const loadPct = Math.round(snap.load * 100);
      if (loadPct !== lastLoad) {
        lastLoad = loadPct;
        if (loadFillRef.current) {
          loadFillRef.current.style.width = `${loadPct}%`;
        }
        if (loadPctRef.current) {
          loadPctRef.current.textContent = `${loadPct}%`;
        }
      }

      rafId = window.requestAnimationFrame(updateBars);
    };

    rafId = window.requestAnimationFrame(updateBars);
    return () => window.cancelAnimationFrame(rafId);
  }, [snapshotRef]);

  const applyGasRatio = (ratio: number) => {
    setThrottleHold(Math.round(ratio * 100));
    onThrottleChange(ratio);
  };

  const handleGasDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    draggingThrottleRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    applyGasRatio(verticalRatioFromPointer(event));
  };

  const handleGasMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingThrottleRef.current) return;
    applyGasRatio(verticalRatioFromPointer(event));
  };

  const handleGasUp = () => {
    if (!draggingThrottleRef.current) return;
    draggingThrottleRef.current = false;
    if (gasModeRef.current === "spring") {
      setThrottleHold(0);
      onThrottleChange(0);
    }
  };

  const switchGasMode = (nextMode: GasMode) => {
    setGasMode(nextMode);
    if (nextMode === "spring" && !draggingThrottleRef.current) {
      setThrottleHold(0);
      onThrottleChange(0);
    }
  };

  const closeThrottle = () => {
    setThrottleHold(0);
    onThrottleChange(0);
  };

  const handleBrakeDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    draggingBrakeRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    onBrakeChange(horizontalRatioFromPointer(event));
  };

  const handleBrakeMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingBrakeRef.current) return;
    onBrakeChange(horizontalRatioFromPointer(event));
  };

  const handleBrakeUp = () => {
    if (!draggingBrakeRef.current) return;
    draggingBrakeRef.current = false;
    onBrakeChange(0);
  };

  const handleClutchSlider = (raw: string) => {
    const next = Number(raw);
    setClutchHold(next);
    onClutchChange(next / 100);
  };

  const releaseClutch = () => {
    setClutchHold(0);
    onClutchChange(0);
  };

  const gearLabel = gear === 0 ? "N" : String(gear);

  return (
    <section
      className="panel pedals-panel"
      aria-label="Kontrol drivetrain dan transmisi"
    >
      <header className="panel-head">
        <div>
          <h2 className="panel-title">Drivetrain & Transmisi</h2>
          <p className="panel-sub">
            Tarik fader gas atas–bawah, scroll, atau tahan W / Spasi
          </p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className={`btn btn-sm${quickshifter ? " is-toggled" : ""}`}
            aria-pressed={quickshifter}
            onClick={onToggleQuickshifter}
          >
            Quickshifter {quickshifter ? "On" : "Off"}
          </button>
          <button
            type="button"
            className={`btn btn-sm${autoBlip ? " is-toggled" : ""}`}
            aria-pressed={autoBlip}
            onClick={onToggleAutoBlip}
          >
            Auto-Blip {autoBlip ? "On" : "Off"}
          </button>
        </div>
      </header>

      <div className="pedal-top-grid">
        {/* Vertical Throttle Fader */}
        <div className="gas-fader-card">
          <div className="gas-fader-head">
            <span className="pedal-label">Gas</span>
            <span className="pedal-value" ref={throttlePctRef}>
              0%
            </span>
          </div>

          <div className="gas-fader-body">
            <div className="gas-fader-scale" aria-hidden="true">
              <span>100</span>
              <span>75</span>
              <span>50</span>
              <span>25</span>
              <span>0</span>
            </div>
            <div
              ref={gasTrackRef}
              className="gas-fader-track"
              role="slider"
              aria-label="Fader gas vertikal"
              aria-orientation="vertical"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={throttleHold}
              onPointerDown={handleGasDown}
              onPointerMove={handleGasMove}
              onPointerUp={handleGasUp}
              onPointerCancel={handleGasUp}
              onLostPointerCapture={handleGasUp}
            >
              <div className="gas-fader-ticks" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div className="gas-fader-fill" ref={throttleFillRef} />
              <div
                className="gas-fader-hold-mark"
                style={{ bottom: `${throttleHold}%` }}
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="gas-fader-actions">
            <div
              className="gas-mode-toggle"
              role="group"
              aria-label="Mode fader gas"
            >
              <button
                type="button"
                className={`btn btn-xs${gasMode === "hold" ? " is-toggled" : ""}`}
                aria-pressed={gasMode === "hold"}
                onClick={() => switchGasMode("hold")}
              >
                Tahan
              </button>
              <button
                type="button"
                className={`btn btn-xs${gasMode === "spring" ? " is-toggled" : ""}`}
                aria-pressed={gasMode === "spring"}
                onClick={() => switchGasMode("spring")}
              >
                Balik
              </button>
            </div>
            <button
              type="button"
              className="btn btn-xs"
              onClick={closeThrottle}
              disabled={throttleHold === 0}
            >
              0%
            </button>
          </div>
        </div>

        {/* Clutch, Brake, and Engine Load */}
        <div className="pedal-list">
          <div className="pedal-row">
            <div className="pedal-meta">
              <span className="pedal-label">Kopling</span>
              <span
                className="pedal-clutch-status"
                ref={clutchStateRef}
                data-zone="engaged"
              >
                Terhubung
              </span>
              <span className="pedal-value" ref={clutchPctRef}>
                0%
              </span>
            </div>
            <div className="pedal-track">
              <div className="bite-zone-marker" aria-hidden="true" />
              <div
                className="pedal-fill fill-clutch"
                ref={clutchFillRef}
                data-zone="engaged"
              />
            </div>
            <div className="clutch-hold-row">
              <label htmlFor="clutch-hold-range" className="clutch-hold-label">
                Tahan posisi
              </label>
              <input
                id="clutch-hold-range"
                type="range"
                min={0}
                max={100}
                step={1}
                value={clutchHold}
                onChange={(e) => handleClutchSlider(e.target.value)}
                className="range-input"
                aria-label="Tahan posisi kopling"
              />
              <button
                type="button"
                className="btn btn-xs"
                onClick={releaseClutch}
                disabled={clutchHold === 0}
              >
                Lepas
              </button>
            </div>
          </div>

          <div className="pedal-row">
            <div className="pedal-meta">
              <span className="pedal-label">Rem</span>
              <span className="pedal-hint">Tahan di bar</span>
              <span className="pedal-value" ref={brakePctRef}>
                0%
              </span>
            </div>
            <div
              className="pedal-track is-interactive"
              role="presentation"
              onPointerDown={handleBrakeDown}
              onPointerMove={handleBrakeMove}
              onPointerUp={handleBrakeUp}
              onPointerCancel={handleBrakeUp}
              onLostPointerCapture={handleBrakeUp}
            >
              <div className="pedal-fill fill-dark" ref={brakeFillRef} />
            </div>
          </div>

          <div className="pedal-row load-row">
            <div className="pedal-meta">
              <span className="pedal-label">Beban Mesin</span>
              <span className="pedal-value" ref={loadPctRef}>
                0%
              </span>
            </div>
            <div className="pedal-track is-slim">
              <div className="pedal-fill fill-muted" ref={loadFillRef} />
            </div>
          </div>
        </div>
      </div>

      <div className="shifter-bar">
        <div className="gear-control-group">
          <button
            type="button"
            className="btn"
            onClick={onShiftDown}
            disabled={gear <= 0}
          >
            Turun Gigi
            <kbd>Q</kbd>
          </button>
          <div className="shifter-gear-box" aria-live="polite">
            <span className="shifter-gear-caption">Gigi</span>
            <span className="shifter-gear-value">{gearLabel}</span>
          </div>
          <button
            type="button"
            className="btn"
            onClick={onShiftUp}
            disabled={gear >= maxGear}
          >
            Naik Gigi
            <kbd>E</kbd>
          </button>
        </div>

        <button
          type="button"
          className="btn btn-accent"
          onClick={onBlip}
          disabled={state !== "running"}
        >
          Blayer / Blip
          <kbd>B</kbd>
        </button>
      </div>

      <footer className="shortcut-strip" aria-label="Pintasan keyboard">
        <span>
          <kbd>S</kbd> Starter / Mati
        </span>
        <span>
          <kbd>W</kbd> / <kbd>Spasi</kbd> Gas halus
        </span>
        <span>
          <kbd>Shift</kbd> Kopling
        </span>
        <span>
          <kbd>Q</kbd> / <kbd>E</kbd> Gigi
        </span>
        <span>
          <kbd>B</kbd> Blip
        </span>
        <span>
          <kbd>R</kbd> Auto-Blip
        </span>
      </footer>
    </section>
  );
}
