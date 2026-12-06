/** Page-level browser behaviour: block accidental zoom, toggle fullscreen (button beside the minimap, or F2).
 *  Call once at start-up; the listeners live for the page. */
export function guardBrowserChrome() {
  // No accidental page zoom (touchpad pinch = Ctrl+wheel, Ctrl +/-/0): it crops the HUD off the screen edges.
  window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && ['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'Digit0', 'Numpad0'].includes(e.code)) e.preventDefault(); });
  for (const ev of ['gesturestart', 'gesturechange']) window.addEventListener(ev, (e) => e.preventDefault()); // Safari pinch
  // Fullscreen (button beside the minimap, or F2): the whole screen, no browser bars or taskbar over the HUD.
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  };
  const fsButton = document.getElementById('fullscreen')!;
  fsButton.addEventListener('click', (e) => {
    e.stopPropagation(); // not a "click to play"
    toggleFullscreen();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F2') {
      e.preventDefault();
      toggleFullscreen();
    }
  });
  document.addEventListener('fullscreenchange', () => (fsButton.textContent = document.fullscreenElement ? '🗗' : '⛶'));
}
