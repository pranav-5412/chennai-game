/** Longest simulated step; stops physics tunnelling after a hitch or a background tab. */
const MAX_DT = 1 / 20;
/** A bug that throws every frame would flood the console: log the first few only. */
const MAX_LOGGED = 5;

/** Frames run and frames that threw; read by scripts/smoke.mjs through window.__autoAnna.
 *  A plain object, so the hook costs one increment per frame. */
export const loopStats = { frames: 0, errors: 0 };

/**
 * Calls tick once per animation frame.
 * dt = clamped seconds for simulation; frameMs = raw frame time for stats/quality.
 */
export function startLoop(tick: (dt: number, frameMs: number) => void) {
  let last = performance.now();
  let errors = 0;
  const frame = (now: number) => {
    const frameMs = now - last;
    last = now;
    // Schedule first: one bad frame (a NaN, a null in some quest step) must not stop the game.
    requestAnimationFrame(frame);
    loopStats.frames++;
    try {
      tick(Math.min(frameMs / 1000, MAX_DT), frameMs);
    } catch (err) {
      errors++;
      loopStats.errors = errors;
      if (errors <= MAX_LOGGED) console.error('[loop] frame error (game keeps running):', err);
    }
  };
  requestAnimationFrame(frame);
}
