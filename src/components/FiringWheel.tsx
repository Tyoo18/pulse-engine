import { useEffect, useRef } from "react";
import type { EnginePreset, ExhaustBank } from "../engine/presets";
import type { EngineSnapshot } from "../engine/physics";

interface FiringWheelProps {
  preset: EnginePreset;
  snapshotRef: { current: EngineSnapshot };
  crankAngleRef: { current: number };
}

const BANK_SHORT: Record<ExhaustBank, string> = {
  left: "L",
  right: "R",
  center: "C",
};

const PALETTE = {
  ring: "#D8D1C5",
  grid: "#E7E2D8",
  hand: "#26231F",
  accent: "#C44D27",
  markerIdle: "#F6F3EE",
  markerStroke: "#2F2B26",
  textMuted: "#6B645B",
  textDark: "#1E1C19",
};

function angleToRad(deg: number): number {
  return (deg / 720) * Math.PI * 2 - Math.PI / 2;
}

function didCrossAngle(prev: number, curr: number, target: number): boolean {
  const norm = ((target % 720) + 720) % 720;
  if (prev === curr) return false;
  if (curr > prev) {
    return norm > prev && norm <= curr;
  }
  return norm > prev || norm <= curr;
}

export function FiringWheel({
  preset,
  snapshotRef,
  crankAngleRef,
}: FiringWheelProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const angleTextRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let lastAngle = crankAngleRef.current;
    let lastTimestamp = performance.now();
    let lastShownAngle = -1;
    let rafId = 0;

    const pulses = new Array<number>(preset.cylinderAngles.length).fill(0);

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(200, Math.round(rect.width));
      height = Math.max(200, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const draw = (now: number) => {
      const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
      lastTimestamp = now;

      const snap = snapshotRef.current;
      const currAngle = ((crankAngleRef.current % 720) + 720) % 720;
      const isFiring =
        (snap.state === "running" || snap.state === "starting") &&
        !snap.ignitionCut;
      const degTravel = dt * snap.rpm * 6;

      for (let i = 0; i < pulses.length; i++) {
        pulses[i] = Math.max(0, pulses[i] - dt * 5.2);
        const cylAngle = preset.cylinderAngles[i] ?? 0;

        if (isFiring && snap.rpm >= 90) {
          if (degTravel >= 700) {
            pulses[i] = Math.max(pulses[i], 0.48);
          } else if (didCrossAngle(lastAngle, currAngle, cylAngle)) {
            pulses[i] = 1;
          }
        }
      }
      lastAngle = currAngle;

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;
      const radius = Math.min(width, height) * 0.36;

      // Crosshair for 0/180/360/540 degree reference
      ctx.strokeStyle = PALETTE.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - radius, cy);
      ctx.lineTo(cx + radius, cy);
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx, cy + radius);
      ctx.stroke();

      // Main 720-degree ring
      ctx.strokeStyle = PALETTE.ring;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Degree labels around the ring
      ctx.font =
        "500 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.fillStyle = PALETTE.textMuted;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const marks = [0, 180, 360, 540];
      for (const deg of marks) {
        const rad = angleToRad(deg);
        const labelR = radius + 17;
        ctx.fillText(
          `${deg}°`,
          cx + Math.cos(rad) * labelR,
          cy + Math.sin(rad) * labelR,
        );
      }

      // Draw interval arc segments alternating subtle contrast for uneven timing visibility
      for (let i = 0; i < preset.cylinderAngles.length; i++) {
        const startDeg = preset.cylinderAngles[i] ?? 0;
        const spanDeg = preset.firingIntervals[i] ?? 0;
        const startRad = angleToRad(startDeg);
        const endRad = angleToRad(startDeg + spanDeg);

        ctx.strokeStyle =
          i % 2 === 0 ? "rgba(38, 35, 31, 0.22)" : "rgba(196, 77, 39, 0.24)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(cx, cy, radius - 8, startRad + 0.04, endRad - 0.04);
        ctx.stroke();
      }

      // Rotating crank position arm
      const handRad = angleToRad(currAngle);
      ctx.strokeStyle = PALETTE.hand;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(
        cx + Math.cos(handRad) * (radius - 2),
        cy + Math.sin(handRad) * (radius - 2),
      );
      ctx.stroke();

      ctx.fillStyle = PALETTE.hand;
      ctx.beginPath();
      ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Cylinder firing markers and transient pulse rings
      for (let i = 0; i < preset.cylinderAngles.length; i++) {
        const deg = preset.cylinderAngles[i] ?? 0;
        const rad = angleToRad(deg);
        const mx = cx + Math.cos(rad) * radius;
        const my = cy + Math.sin(rad) * radius;
        const pulse = pulses[i];

        if (pulse > 0.01) {
          ctx.strokeStyle = `rgba(196, 77, 39, ${pulse * 0.72})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(mx, my, 9 + (1 - pulse) * 14, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.fillStyle = pulse > 0.2 ? PALETTE.accent : PALETTE.markerIdle;
        ctx.strokeStyle = pulse > 0.2 ? PALETTE.accent : PALETTE.markerStroke;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.font =
          "700 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        ctx.fillStyle = pulse > 0.2 ? "#FAF8F4" : PALETTE.textDark;
        ctx.fillText(String(i + 1), mx, my + 0.5);
      }

      const shown = Math.round(currAngle) % 720;
      if (shown !== lastShownAngle && angleTextRef.current) {
        lastShownAngle = shown;
        angleTextRef.current.textContent = `${shown}°`;
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [crankAngleRef, preset, snapshotRef]);

  return (
    <section
      className="panel wheel-panel"
      aria-label="Siklus pengapian 720 derajat"
    >
      <header className="panel-head">
        <div>
          <h2 className="panel-title">Siklus 720°</h2>
          <p className="panel-sub">
            {preset.cylinders} silinder ·{" "}
            {preset.firingIntervals.map((deg) => `${deg}°`).join(" / ")}
          </p>
        </div>
        <span className="wheel-angle" ref={angleTextRef}>
          0°
        </span>
      </header>

      <div className="wheel-canvas-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} className="wheel-canvas" />
      </div>

      <footer className="wheel-legend">
        {preset.cylinderAngles.map((deg, idx) => {
          const bank = preset.cylinderBanks[idx] ?? "center";
          return (
            <div key={`${preset.id}-cyl-${idx}`} className="wheel-cyl-row">
              <span className="wheel-cyl-id">Cyl {idx + 1}</span>
              <span className="wheel-cyl-meta">
                {deg}° · Bank {BANK_SHORT[bank]}
              </span>
            </div>
          );
        })}
      </footer>
    </section>
  );
}
