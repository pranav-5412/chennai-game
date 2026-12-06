// Smoke test: load the production build in Chromium, skip the opening, play a few seconds.
// Usage: npm run build && npm run smoke
// Fails (exit 1) on any page error, console error, frame error, or if no frames run.
// CHROME_PATH=<chrome.exe> uses an installed Chrome instead of Playwright's Chromium.
// SMOKE_URL=<url> tests a running server instead of starting `vite preview`.
// Writes smoke.png (the last frame) for the CI artifact.
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = 4173;
/** Loading the world under a software GPU (CI has none) takes minutes. */
const LOAD_TIMEOUT = 300_000;
/** Play time after the skip: long enough for traffic, crowds and the HUD to tick through their updates. */
const PLAY_MS = 8000;
const SKIP_HOLD_MS = 1600; // the opening skips after holding Space 1.1 s
/** Errors from outside the game: CI has no network for the live weather. */
const IGNORE = [/Failed to load resource/, /api\.open-meteo\.com/, /net::ERR_/];

const url = process.env.SMOKE_URL ?? `http://localhost:${PORT}`;
let server = null;
if (!process.env.SMOKE_URL) {
  // Node runs vite directly (no shell), so kill() stops the server on every OS.
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await waitForServer(url);
}

const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !IGNORE.some((re) => re.test(m.text()))) errors.push(`console: ${m.text()}`);
  });
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => window.__autoAnna?.frames > 0, null, { timeout: LOAD_TIMEOUT, polling: 1000 });
  console.log(`[smoke] first frame after ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  await page.mouse.click(640, 360); // "Click to begin" starts the opening
  await page.waitForTimeout(2000);
  await page.keyboard.down('Space');
  await page.waitForTimeout(SKIP_HOLD_MS);
  await page.keyboard.up('Space');

  const before = await page.evaluate(() => window.__autoAnna.frames);
  await page.waitForTimeout(PLAY_MS);
  const stats = await page.evaluate(() => ({ ...window.__autoAnna }));
  const fps = ((stats.frames - before) * 1000) / PLAY_MS;
  console.log(`[smoke] ${stats.frames} frames, ${fps.toFixed(1)} fps, ${stats.errors} frame errors`);
  await page.screenshot({ path: 'smoke.png' });

  if (!(fps > 0)) { failed = true; console.error('[smoke] FAIL: no frames while playing'); }
  if (stats.errors > 0) { failed = true; console.error(`[smoke] FAIL: ${stats.errors} frames threw`); }
} catch (err) {
  failed = true;
  console.error('[smoke] FAIL:', err.message);
} finally {
  await browser.close();
  server?.kill();
}
if (errors.length) {
  failed = true;
  console.error(`[smoke] FAIL: ${errors.length} errors\n  ${errors.slice(0, 20).join('\n  ')}`);
}
console.log(failed ? '[smoke] failed' : '[smoke] passed');
process.exit(failed ? 1 : 0);

/** Polls the preview server for up to 30 s: vite preview takes a moment to bind its port. */
async function waitForServer(target) {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(target)).ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no server at ${target}`);
}
