import { useEffect, useRef } from "react";
import type { EnginePreset } from "../engine/presets";
import type { EngineSnapshot, EngineState } from "../engine/physics";

interface TachometerProps {
  preset: EnginePreset;
  snapshotRef: { current: EngineSnapshot };
  state: EngineState;
  gear: number;
  idleRpmScale?: number;
}

const START_ANGLE = Math.PI * 0.78;
const END_ANGLE = Math.PI * 2.22;
const SWEEP_ANGLE = END_ANGLE - START_ANGLE;

const STATE_LABEL: Record<EngineState, string> = {
  off: "Mati",
  starting: "Starter",
  running: "Aktif",
  stalled: "Stall",
};

const PALETTE = {
  track: "#E3DDD2",
  progress: "#26231F",
  redline: "#C44D27",
  tickMajor: "#2F2B26",
  tickMinor: "#9E968B",
  label: "#6B645B",
  needle: "#1E1C19",
  hubOuter: "#D8D1C5",
  hubInner: "#1E1C19",
};

export function Tachometer({
  preset,
  snapshotRef,
  state,
  gear,
  idleRpmScale = 1,
}: TachometerProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rpmTextRef = useRef<HTMLSpanElement>(null);
  const speedTextRef = useRef<HTMLSpanElement>(null);
  const flagTextRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let lastRpmShown = -1;
    let lastSpeedShown = -1;
    let lastFlagShown = "";
    let rafId = 0;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(220, Math.round(rect.width));
      height = Math.max(210, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const draw = () => {
      const snap = snapshotRef.current;
      const maxRpm = preset.maxRpm;
      const redlineRatio = Math.min(1, preset.redlineRpm / maxRpm);
      const rpmRatio = Math.max(0, Math.min(1, snap.rpm / maxRpm));

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.53;
      const radius = Math.min(width, height) * 0.41;
      const redlineStart = START_ANGLE + redlineRatio * SWEEP_ANGLE;
      const activeAngle = START_ANGLE + rpmRatio * SWEEP_ANGLE;

      // Base arc track
      ctx.lineWidth = 8;
      ctx.lineCap = "butt";
      ctx.strokeStyle = PALETTE.track;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, START_ANGLE, END_ANGLE);
      ctx.stroke();

      // Redline arc band
      ctx.strokeStyle = PALETTE.redline;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, redlineStart, END_ANGLE);
      ctx.stroke();

      // Active RPM fill arc just inside the main track
      if (rpmRatio > 0.005) {
        ctx.strokeStyle =
          snap.rpm >= preset.redlineRpm * 0.94
            ? PALETTE.redline
            : PALETTE.progress;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, radius - 9, START_ANGLE, activeAngle);
        ctx.stroke();
      }

      // Tick marks & RPM numbers (in thousands)
      const majorStep = maxRpm <= 8500 ? 1000 : 2000;
      const minorStep = majorStep / 2;

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font =
        "600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

      for (let rpm = 0; rpm <= maxRpm; rpm += minorStep) {
        const ratio = rpm / maxRpm;
        const angle = START_ANGLE + ratio * SWEEP_ANGLE;
        const isMajor = rpm % majorStep === 0;
        const isRed = rpm >= preset.redlineRpm;
        const outer = radius - 16;
        const inner = isMajor ? outer - 11 : outer - 6;

        ctx.strokeStyle = isRed
          ? PALETTE.redline
          : isMajor
            ? PALETTE.tickMajor
            : PALETTE.tickMinor;
        ctx.lineWidth = isMajor ? 1.8 : 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
        ctx.lineTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
        ctx.stroke();

        if (isMajor) {
          const labelR = inner - 14;
          ctx.fillStyle = isRed ? PALETTE.redline : PALETTE.label;
          ctx.fillText(
            String(rpm / 1000),
            cx + Math.cos(angle) * labelR,
            cy + Math.sin(angle) * labelR,
          );
        }
      }

      // Tapered mechanical needle
      const tipX = cx + Math.cos(activeAngle) * (radius - 20);
      const tipY = cy + Math.sin(activeAngle) * (radius - 20);
      const tailX = cx - Math.cos(activeAngle) * 18;
      const tailY = cy - Math.sin(activeAngle) * 18;
      const perpX = -Math.sin(activeAngle);
      const perpY = Math.cos(activeAngle);

      ctx.fillStyle = snap.ignitionCut ? PALETTE.redline : PALETTE.needle;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tailX + perpX * 3.2, tailY + perpY * 3.2);
      ctx.lineTo(tailX - perpX * 3.2, tailY - perpY * 3.2);
      ctx.closePath();
      ctx.fill();

      // Center pivot cap
      ctx.fillStyle = PALETTE.hubOuter;
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = PALETTE.hubInner;
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fill();

      // Update DOM numeric readouts only when rounded values change
      const rpmRounded = Math.round(snap.rpm);
      if (rpmRounded !== lastRpmShown && rpmTextRef.current) {
        lastRpmShown = rpmRounded;
        rpmTextRef.current.textContent = rpmRounded.toLocaleString("id-ID");
      }

      const speedRounded = Math.round(snap.speedKmh);
      if (speedRounded !== lastSpeedShown && speedTextRef.current) {
        lastSpeedShown = speedRounded;
        speedTextRef.current.textContent = String(speedRounded);
      }

      let flag = "";
      if (snap.quickshiftActive) {
        flag = "QS Cut";
      } else if (snap.ignitionCut) {
        flag = "Cut";
      } else if (snap.limiterActive) {
        flag = "Limiter";
      } else if (snap.overrunActive) {
        flag = "Overrun";
      } else if (snap.blipActive) {
        flag = "Blip";
      }
      if (flag !== lastFlagShown && flagTextRef.current) {
        lastFlagShown = flag;
        flagTextRef.current.textContent = flag;
        flagTextRef.current.dataset.active = flag ? "true" : "false";
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [preset, snapshotRef]);

  const gearLabel = gear === 0 ? "N" : String(gear);

  return (
    <section className="panel tach-panel" aria-label="Tachometer">
      <header className="panel-head">
        <div>
          <h2 className="panel-title">Tachometer</h2>
          <p className="panel-sub">
            Idle{" "}
            {Math.round(preset.idleRpm * idleRpmScale).toLocaleString("id-ID")}{" "}
            / Redline {preset.redlineRpm.toLocaleString("id-ID")} rpm
          </p>
        </div>
        <span className={`state-tag state-${state}`}>{STATE_LABEL[state]}</span>
      </header>

      <div className="tach-canvas-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} className="tach-canvas" />
        <div className="tach-readout-overlay">
          <div
            className={`gear-display${gear === 0 ? " is-neutral" : ""}`}
            aria-live="polite"
          >
            {gearLabel}
          </div>
          <div className="tach-metrics">
            <div className="metric-block">
              <span className="metric-value" ref={rpmTextRef}>
                0
              </span>
              <span className="metric-unit">rpm</span>
            </div>
            <div className="metric-block">
              <span className="metric-value" ref={speedTextRef}>
                0
              </span>
              <span className="metric-unit">km/j</span>
            </div>
          </div>
        </div>
      </div>

      <footer className="tach-foot">
        <span className="tach-desc">{preset.description}</span>
        <span className="tach-flag" ref={flagTextRef} data-active="false" />
      </footer>
    </section>
  );
}
