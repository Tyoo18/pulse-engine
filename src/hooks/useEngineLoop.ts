import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_PRESET_ID,
  getPresetById,
  type EnginePreset,
  type TuningParams,
} from "../engine/presets";
import {
  EnginePhysics,
  type EngineSnapshot,
  type EngineState,
} from "../engine/physics";
import { PulseAudioEngine } from "../engine/audioEngine";

export interface DiscreteEngineUI {
  state: EngineState;
  gear: number;
  audioReady: boolean;
  isMuted: boolean;
  autoBlip: boolean;
  quickshifter: boolean;
}

const THROTTLE_RISE_RATE = 5.5;
const THROTTLE_FALL_RATE = 7.5;
const CLUTCH_PULL_RATE = 7.0;
const CLUTCH_RELEASE_RATE = 4.2;

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function moveTowards(
  current: number,
  target: number,
  maxDelta: number,
): number {
  if (current < target) return Math.min(target, current + maxDelta);
  if (current > target) return Math.max(target, current - maxDelta);
  return target;
}

export function useEngineLoop(initialPresetId: string = DEFAULT_PRESET_ID) {
  const initialPreset = getPresetById(initialPresetId);

  const [preset, setPresetState] = useState<EnginePreset>(initialPreset);
  const [tuning, setTuningState] = useState<TuningParams>(() => ({
    ...initialPreset.defaultTuning,
  }));
  const [ui, setUi] = useState<DiscreteEngineUI>({
    state: "off",
    gear: 0,
    audioReady: false,
    isMuted: false,
    autoBlip: true,
    quickshifter: false,
  });

  const physicsRef = useRef<EnginePhysics | null>(null);
  const audioRef = useRef<PulseAudioEngine | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  const snapshotRef = useRef<EngineSnapshot>(
    new EnginePhysics(initialPreset).getSnapshot(),
  );
  const crankAngleRef = useRef(0);

  const presetRef = useRef(preset);
  const tuningRef = useRef(tuning);
  const autoBlipRef = useRef(ui.autoBlip);
  const quickshifterRef = useRef(ui.quickshifter);
  const mutedRef = useRef(ui.isMuted);

  const keysRef = useRef({
    throttle: false,
    clutch: false,
  });
  const kbSmoothRef = useRef({
    throttle: 0,
    clutch: 0,
  });
  const manualInputRef = useRef({
    throttle: 0,
    clutch: 0,
    brake: 0,
  });

  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  useEffect(() => {
    tuningRef.current = tuning;
  }, [tuning]);

  useEffect(() => {
    autoBlipRef.current = ui.autoBlip;
  }, [ui.autoBlip]);

  useEffect(() => {
    quickshifterRef.current = ui.quickshifter;
    physicsRef.current?.setQuickshifter(ui.quickshifter);
  }, [ui.quickshifter]);

  useEffect(() => {
    mutedRef.current = ui.isMuted;
  }, [ui.isMuted]);

  const unlockAudio = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    const ready = await audio.ensureStarted();
    analyserRef.current = audio.getAnalyser();
    setUi((prev) =>
      prev.audioReady === ready ? prev : { ...prev, audioReady: ready },
    );
  }, []);

  const toggleIgnition = useCallback(() => {
    void unlockAudio();
    physicsRef.current?.toggleIgnition();
  }, [unlockAudio]);

  const triggerBlip = useCallback(() => {
    void unlockAudio();
    physicsRef.current?.triggerBlip();
  }, [unlockAudio]);

  const shiftUp = useCallback(() => {
    void unlockAudio();
    physicsRef.current?.shiftUp();
  }, [unlockAudio]);

  const shiftDown = useCallback(() => {
    void unlockAudio();
    const physics = physicsRef.current;
    if (!physics) return;
    const prevGear = physics.gear;
    physics.shiftDown();
    // Auto-blip only when rev-matching into a forward gear while running
    if (
      autoBlipRef.current &&
      physics.state === "running" &&
      prevGear > 1 &&
      physics.gear >= 1
    ) {
      physics.triggerBlip();
    }
  }, [unlockAudio]);

  const selectPreset = useCallback((presetId: string) => {
    const nextPreset = getPresetById(presetId);
    const nextTuning = { ...nextPreset.defaultTuning };

    manualInputRef.current.throttle = 0;
    manualInputRef.current.clutch = 0;
    manualInputRef.current.brake = 0;
    kbSmoothRef.current.throttle = 0;
    kbSmoothRef.current.clutch = 0;

    setPresetState(nextPreset);
    setTuningState(nextTuning);

    const physics = physicsRef.current;
    const audio = audioRef.current;
    if (physics) {
      physics.setPreset(nextPreset);
      snapshotRef.current = physics.getSnapshot();
    }
    if (audio) {
      audio.setPreset(nextPreset);
      audio.setTuning(nextTuning);
    }
    setUi((prev) => ({
      ...prev,
      state: "off",
      gear: 0,
    }));
  }, []);

  const updateTuning = useCallback((patch: Partial<TuningParams>) => {
    setTuningState((prev) => {
      const next = { ...prev, ...patch };
      audioRef.current?.setTuning(next);
      return next;
    });
  }, []);

  const resetTuning = useCallback(() => {
    const next = { ...presetRef.current.defaultTuning };
    setTuningState(next);
    audioRef.current?.setTuning(next);
  }, []);

  const setThrottleInput = useCallback((value: number) => {
    manualInputRef.current.throttle = Math.max(0, Math.min(1, value));
  }, []);

  const setClutchInput = useCallback((value: number) => {
    manualInputRef.current.clutch = Math.max(0, Math.min(1, value));
  }, []);

  const setBrakeInput = useCallback((value: number) => {
    manualInputRef.current.brake = Math.max(0, Math.min(1, value));
  }, []);

  const toggleMute = useCallback(() => {
    setUi((prev) => {
      const nextMuted = !prev.isMuted;
      audioRef.current?.setMuted(nextMuted);
      return { ...prev, isMuted: nextMuted };
    });
  }, []);

  const toggleAutoBlip = useCallback(() => {
    setUi((prev) => ({ ...prev, autoBlip: !prev.autoBlip }));
  }, []);

  const toggleQuickshifter = useCallback(() => {
    setUi((prev) => ({ ...prev, quickshifter: !prev.quickshifter }));
  }, []);

  const resetEngine = useCallback(() => {
    manualInputRef.current.throttle = 0;
    manualInputRef.current.clutch = 0;
    manualInputRef.current.brake = 0;
    kbSmoothRef.current.throttle = 0;
    kbSmoothRef.current.clutch = 0;
    physicsRef.current?.reset();
    if (physicsRef.current) {
      snapshotRef.current = physicsRef.current.getSnapshot();
    }
    setUi((prev) => ({ ...prev, state: "off", gear: 0 }));
  }, []);

  // Main physics + audio loop (created inside effect for clean React StrictMode teardown)
  useEffect(() => {
    const physics = new EnginePhysics(presetRef.current);
    physics.setQuickshifter(quickshifterRef.current);
    const audio = new PulseAudioEngine(physics, tuningRef.current);
    audio.setMuted(mutedRef.current);

    physics.setOnShift((dir, gear) => {
      audio.playShiftClack(dir, gear);
    });
    physics.setOnStall(() => {
      audio.playStallThud();
    });

    physicsRef.current = physics;
    audioRef.current = audio;

    let rafId = 0;
    let lastTime = performance.now();
    let prevState: EngineState = physics.state;
    let prevGear = physics.gear;

    const frame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const kb = kbSmoothRef.current;
      const held = keysRef.current;
      const manual = manualInputRef.current;

      kb.throttle = moveTowards(
        kb.throttle,
        held.throttle ? 1 : 0,
        (held.throttle ? THROTTLE_RISE_RATE : THROTTLE_FALL_RATE) * dt,
      );
      kb.clutch = moveTowards(
        kb.clutch,
        held.clutch ? 1 : 0,
        (held.clutch ? CLUTCH_PULL_RATE : CLUTCH_RELEASE_RATE) * dt,
      );

      physics.setThrottle(Math.max(kb.throttle, manual.throttle));
      physics.setClutch(Math.max(kb.clutch, manual.clutch));
      physics.setBrake(manual.brake);
      physics.step(dt);

      const snapshot = physics.getSnapshot();
      snapshotRef.current = snapshot;
      crankAngleRef.current = audio.getCrankAngle();
      audio.update(snapshot);

      if (snapshot.state !== prevState || snapshot.gear !== prevGear) {
        prevState = snapshot.state;
        prevGear = snapshot.gear;
        setUi((prev) => ({
          ...prev,
          state: snapshot.state,
          gear: snapshot.gear,
        }));
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      physics.setOnShift(null);
      physics.setOnStall(null);
      audio.dispose();
      physicsRef.current = null;
      audioRef.current = null;
      analyserRef.current = null;
    };
  }, []);

  // Keyboard bindings aligned with the documented layout
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;

      const code = event.code;

      if (code === "Space" || code === "ArrowUp" || code === "ArrowDown") {
        event.preventDefault();
      }

      if (code === "KeyW" || code === "Space") {
        keysRef.current.throttle = true;
        return;
      }
      if (code === "ShiftLeft" || code === "ShiftRight") {
        keysRef.current.clutch = true;
        return;
      }

      if (event.repeat) return;

      if (code === "KeyE" || code === "ArrowUp") {
        shiftUp();
      } else if (code === "KeyQ" || code === "ArrowDown") {
        shiftDown();
      } else if (code === "KeyB") {
        triggerBlip();
      } else if (code === "KeyS") {
        toggleIgnition();
      } else if (code === "KeyR") {
        toggleAutoBlip();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const code = event.code;
      if (code === "KeyW" || code === "Space") {
        keysRef.current.throttle = false;
      } else if (code === "ShiftLeft" || code === "ShiftRight") {
        keysRef.current.clutch = false;
      }
    };

    const releaseHeldKeys = () => {
      keysRef.current.throttle = false;
      keysRef.current.clutch = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseHeldKeys);
    document.addEventListener("visibilitychange", releaseHeldKeys);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseHeldKeys);
      document.removeEventListener("visibilitychange", releaseHeldKeys);
    };
  }, [shiftDown, shiftUp, toggleAutoBlip, toggleIgnition, triggerBlip]);

  return {
    preset,
    tuning,
    ui,
    snapshotRef,
    crankAngleRef,
    analyserRef,
    selectPreset,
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
    resetEngine,
  };
}
