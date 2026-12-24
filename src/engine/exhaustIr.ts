const IR_DURATION_SEC = 0.088;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Deterministic PRNG keeps IR regeneration consistent across browsers. */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2147483648 - 1;
  };
}

/**
 * Generates a short stereo impulse response modeling exhaust tube micro-reflections
 * plus early ground/asphalt reflections without requiring external audio assets.
 */
export function createExhaustConvolverBuffer(
  ctx: AudioContext,
  tone: number,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const clampedTone = clamp(tone, 0, 1);
  const length = Math.max(256, Math.floor(sr * IR_DURATION_SEC));
  const buffer = ctx.createBuffer(2, length, sr);

  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  // Subtle direct impulse preserves transient punch
  left[0] = 0.45;
  right[0] = 0.45;

  // Discrete early pipe reflections: tighter spacing for short sharp pipes
  const spacingMs = 3.6 - clampedTone * 1.9;
  const taps = 7;
  for (let i = 1; i <= taps; i++) {
    const delaySec = (i * spacingMs + (i % 2) * 0.45) / 1000;
    const idxL = Math.floor(delaySec * sr);
    const idxR = Math.floor((delaySec + 0.00055) * sr);
    const polarity = i % 2 === 0 ? 1 : -1;
    const amp = 0.28 * Math.pow(0.68, i) * polarity;

    if (idxL < length) left[idxL] += amp;
    if (idxR < length) right[idxR] += amp * 0.94;
  }

  // Diffuse ground/asphalt early reflection tail with air-absorption lowpass
  const randL = createSeededRandom(0x41a7e1);
  const randR = createSeededRandom(0x7c3b29);
  const tailStart = Math.floor(0.01 * sr);
  const lpAlpha = 0.24 + clampedTone * 0.2;
  let lpL = 0;
  let lpR = 0;

  for (let i = tailStart; i < length; i++) {
    const t = (i - tailStart) / (length - tailStart);
    const env =
      Math.sin(Math.min(1, t * 5) * Math.PI * 0.5) * Math.pow(1 - t, 2.2);

    lpL += lpAlpha * (randL() - lpL);
    lpR += lpAlpha * (randR() - lpR);

    left[i] += lpL * env * 0.14;
    right[i] += lpR * env * 0.14;
  }

  // Normalize peak safely so tone changes do not cause loudness spikes
  let peak = 0;
  for (let i = 0; i < length; i++) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const scale = peak > 0.001 ? 0.55 / peak : 1;
  for (let i = 0; i < length; i++) {
    left[i] *= scale;
    right[i] *= scale;
  }

  return buffer;
}
