import { useCallback, useEffect, useRef, useState } from "react";
import {
  PRESETS,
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
import { PulseAudioEngine, type AudioEngineMode } from "../engine/audioEngine";
import {
  downloadPresetJson,
  parseImportedPresetJson,
} from "../engine/presetIo";
import {
  DEFAULT_VTWIN_BUILD,
  isHarleyVtwinPreset,
  resolveVtwinPreset,
  resolveVtwinProfile,
  type VtwinBuildConfig,
} from "../engine/vtwinBuild";

export interface DiscreteEngineUI {
  state: EngineState;
  gear: number;
  audioReady: boolean;
  isMuted: boolean;
  autoBlip: boolean;
  quickshifter: boolean;
  engineMode: AudioEngineMode;
}

const THROTTLE_FALL_RATE = 3.2;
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
  const baseInitial = getPresetById(initialPresetId);
  const initialPreset = resolveVtwinPreset(baseInitial, DEFAULT_VTWIN_BUILD);
  const initialTuning: TuningParams = {
    ...baseInitial.defaultTuning,
    ...(isHarleyVtwinPreset(baseInitial.id)
      ? {
          headerDelayMs:
            resolveVtwinProfile(DEFAULT_VTWIN_BUILD).exhaust.headerDelayMs,
        }
      : {}),
  };

  const [preset, setPresetState] = useState<EnginePreset>(initialPreset);
  const [vtwinBuild, setVtwinBuildState] = useState<VtwinBuildConfig>(() => ({
    ...DEFAULT_VTWIN_BUILD,
  }));
  const [tuning, setTuningState] = useState<TuningParams>(initialTuning);
  const [ui, setUi] = useState<DiscreteEngineUI>({
    state: "off",
    gear: 0,
    audioReady: false,
    isMuted: false,
    autoBlip: true,
    quickshifter: false,
    engineMode: "pending",
  });

  const physicsRef = useRef<EnginePhysics | null>(null);
  const audioRef = useRef<PulseAudioEngine | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  const snapshotRef = useRef<EngineSnapshot>(
    new EnginePhysics(initialPreset).getSnapshot(),
  );
  const crankAngleRef = useRef(0);

  const presetRef = useRef(preset);
  const vtwinBuildRef = useRef(vtwinBuild);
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
    throttleWasHeld: false,
    throttleReleasing: false,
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
    const mode = audio.getEngineMode();
    setUi((prev) =>
      prev.audioReady === ready && prev.engineMode === mode
        ? prev
        : { ...prev, audioReady: ready, engineMode: mode },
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

  const applyPresetWithTuning = useCallback(
    (
      nextBasePreset: EnginePreset,
      nextTuning: TuningParams,
      nextBuild?: VtwinBuildConfig,
    ) => {
      manualInputRef.current.throttle = 0;
      manualInputRef.current.clutch = 0;
      manualInputRef.current.brake = 0;
      kbSmoothRef.current.throttle = 0;
      kbSmoothRef.current.clutch = 0;
      kbSmoothRef.current.throttleWasHeld = false;
      kbSmoothRef.current.throttleReleasing = false;

      const isHarley = isHarleyVtwinPreset(nextBasePreset.id);
      const activeBuild = isHarley
        ? (nextBuild ?? vtwinBuildRef.current)
        : vtwinBuildRef.current;
      if (isHarley && nextBuild) {
        vtwinBuildRef.current = nextBuild;
        setVtwinBuildState(nextBuild);
      }

      const resolvedPreset = isHarley
        ? resolveVtwinPreset(nextBasePreset, activeBuild)
        : nextBasePreset;
      const profile = isHarley ? resolveVtwinProfile(activeBuild) : null;

      presetRef.current = resolvedPreset;
      tuningRef.current = nextTuning;
      setPresetState(resolvedPreset);
      setTuningState(nextTuning);

      const physics = physicsRef.current;
      const audio = audioRef.current;
      if (physics) {
        physics.setPreset(resolvedPreset);
        if (profile) {
          physics.setBuildModifiers(profile.physics);
        }
        physics.setIdleRpmScale(nextTuning.idleRpmScale);
        snapshotRef.current = physics.getSnapshot();
      }
      if (audio) {
        audio.setPreset(resolvedPreset);
        audio.setVtwinProfile(profile);
        audio.setTuning(nextTuning);
      }
      setUi((prev) => ({
        ...prev,
        state: "off",
        gear: 0,
      }));
    },
    [],
  );

  const selectPreset = useCallback(
    (presetId: string) => {
      const nextPreset = getPresetById(presetId);
      const nextTuning: TuningParams = {
        ...nextPreset.defaultTuning,
        ...(isHarleyVtwinPreset(nextPreset.id)
          ? {
              headerDelayMs: resolveVtwinProfile(vtwinBuildRef.current).exhaust
                .headerDelayMs,
            }
          : {}),
      };
      applyPresetWithTuning(nextPreset, nextTuning);
    },
    [applyPresetWithTuning],
  );

  const updateVtwinBuild = useCallback((patch: Partial<VtwinBuildConfig>) => {
    const nextBuild: VtwinBuildConfig = {
      ...vtwinBuildRef.current,
      ...patch,
    };
    vtwinBuildRef.current = nextBuild;
    setVtwinBuildState(nextBuild);

    if (!isHarleyVtwinPreset(presetRef.current.id)) return;

    const basePreset = getPresetById(presetRef.current.id);
    const resolved = resolveVtwinPreset(basePreset, nextBuild);
    const profile = resolveVtwinProfile(nextBuild);

    presetRef.current = resolved;
    setPresetState(resolved);

    const physics = physicsRef.current;
    if (physics) {
      physics.updatePresetSpecs(resolved);
      physics.setBuildModifiers(profile.physics);
      snapshotRef.current = physics.getSnapshot();
    }

    const audio = audioRef.current;
    if (patch.exhaust !== undefined) {
      const nextTuning = {
        ...tuningRef.current,
        headerDelayMs: profile.exhaust.headerDelayMs,
      };
      tuningRef.current = nextTuning;
      setTuningState(nextTuning);
      audio?.setTuning(nextTuning);
    }

    audio?.setVtwinProfile(profile);
  }, []);

  const updateTuning = useCallback((patch: Partial<TuningParams>) => {
    const next = { ...tuningRef.current, ...patch };
    tuningRef.current = next;
    setTuningState(next);
    audioRef.current?.setTuning(next);
    physicsRef.current?.setIdleRpmScale(next.idleRpmScale);
  }, []);

  const resetTuning = useCallback(() => {
    const basePreset = getPresetById(presetRef.current.id);
    const next: TuningParams = {
      ...basePreset.defaultTuning,
      ...(isHarleyVtwinPreset(basePreset.id)
        ? {
            headerDelayMs: resolveVtwinProfile(vtwinBuildRef.current).exhaust
              .headerDelayMs,
          }
        : {}),
    };
    tuningRef.current = next;
    setTuningState(next);
    audioRef.current?.setTuning(next);
    physicsRef.current?.setIdleRpmScale(next.idleRpmScale);
  }, []);

  const exportPreset = useCallback(() => {
    downloadPresetJson(
      presetRef.current,
      tuningRef.current,
      vtwinBuildRef.current,
    );
  }, []);

  const importPreset = useCallback(
    (rawText: string): { ok: boolean; message: string } => {
      const result = parseImportedPresetJson(rawText, PRESETS);
      if (!result.ok) {
        return { ok: false, message: result.error };
      }
      const nextPreset = getPresetById(result.presetId);
      applyPresetWithTuning(nextPreset, result.tuning, result.vtwinBuild);
      return { ok: true, message: `Preset ${result.presetName} dimuat.` };
    },
    [applyPresetWithTuning],
  );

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
    kbSmoothRef.current.throttleWasHeld = false;
    kbSmoothRef.current.throttleReleasing = false;
    physicsRef.current?.reset();
    audioRef.current?.resetCycle();
    if (physicsRef.current) {
      snapshotRef.current = physicsRef.current.getSnapshot();
    }
    setUi((prev) => ({ ...prev, state: "off", gear: 0 }));
  }, []);

  // Main physics + audio loop (created inside effect for clean React StrictMode teardown)
  useEffect(() => {
    const physics = new EnginePhysics(presetRef.current);
    physics.setQuickshifter(quickshifterRef.current);
    physics.setIdleRpmScale(tuningRef.current.idleRpmScale);
    const audio = new PulseAudioEngine(physics, tuningRef.current);
    audio.setMuted(mutedRef.current);
    if (isHarleyVtwinPreset(presetRef.current.id)) {
      const profile = resolveVtwinProfile(vtwinBuildRef.current);
      physics.setBuildModifiers(profile.physics);
      audio.setVtwinProfile(profile);
    }
    audio.setOnModeChange((mode) => {
      setUi((prev) =>
        prev.engineMode === mode ? prev : { ...prev, engineMode: mode },
      );
    });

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

      if (held.throttle) {
        if (!kb.throttleWasHeld) {
          kb.throttle = Math.max(kb.throttle, manual.throttle);
          kb.throttleWasHeld = true;
        }
        kb.throttleReleasing = false;
        // Progressive ramp prevents instant launch while allowing quick taps
        const riseRate = 0.52 + kb.throttle * 0.95;
        kb.throttle = moveTowards(kb.throttle, 1, riseRate * dt);
      } else {
        if (kb.throttleWasHeld) {
          kb.throttleWasHeld = false;
          kb.throttleReleasing = kb.throttle > manual.throttle;
        }
        if (kb.throttleReleasing) {
          kb.throttle = moveTowards(
            kb.throttle,
            manual.throttle,
            THROTTLE_FALL_RATE * dt,
          );
          if (kb.throttle <= manual.throttle) {
            kb.throttleReleasing = false;
          }
        } else {
          kb.throttle = manual.throttle;
        }
      }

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
  };
}
