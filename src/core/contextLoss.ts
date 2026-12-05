/**
 * WebGL context loss (GPU driver reset, laptop switching GPUs, too much video memory in use):
 * without a handler the canvas freezes black. Rebuilding every render target, canvas texture and
 * custom shader by hand is fragile, so: save, say what happened, reload the page from the save.
 */

/** Wait this long for the browser to give the context back before reloading anyway. */
const RELOAD_AFTER_MS = 3000;

export function watchContextLoss(canvas: HTMLCanvasElement, save: () => void) {
  let reloading = false;
  const reload = () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  };
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // lets the browser restore the context instead of giving up on it
    console.warn('[gpu] WebGL context lost: saving and reloading');
    try {
      save();
    } catch (err) {
      console.error('[gpu] save before reload failed:', err);
    }
    const note = document.createElement('div');
    note.textContent = 'Graphics reset. Reloading from your autosave…';
    note.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000c;color:#fff;font:600 20px system-ui,sans-serif;z-index:99999';
    document.body.appendChild(note);
    window.setTimeout(reload, RELOAD_AFTER_MS);
  });
  canvas.addEventListener('webglcontextrestored', reload);
}
