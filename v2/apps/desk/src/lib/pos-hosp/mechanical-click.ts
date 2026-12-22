/** Web Audio mechanical keycap click — ≤3ms envelope for till feedback. */

export function createMechanicalClick(ctx: AudioContext): number {
  const t0 = performance.now();
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "square";
  osc.frequency.setValueAtTime(1900, now);

  gain.gain.setValueAtTime(0.12, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.002);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.0025);

  return performance.now() - t0;
}

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!sharedCtx) sharedCtx = new AudioCtor();
  if (sharedCtx.state === "suspended") void sharedCtx.resume();
  return sharedCtx;
}

/** Fire-and-forget till click; safe when AudioContext is unavailable. */
export function playMechanicalClick(): number {
  const ctx = getCtx();
  if (!ctx) return 0;
  return createMechanicalClick(ctx);
}
