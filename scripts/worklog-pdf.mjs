// Prints docs/worklog/worklog.html to docs/worklog/worklog.pdf with headless Chrome or Edge.
// Usage: npm run worklog   (set BROWSER=path if neither is at the default Windows path)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CANDIDATES = [
  process.env.BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

const browser = CANDIDATES.find((p) => existsSync(p));
if (!browser) {
  console.error('[worklog] no Chrome or Edge found; set BROWSER=path');
  process.exit(1);
}

const src = resolve('docs/worklog/worklog.html');
const out = resolve('docs/worklog/worklog.pdf');
execFileSync(browser, [
  '--headless=new',
  '--disable-gpu',
  '--no-pdf-header-footer',
  '--allow-file-access-from-files',
  `--print-to-pdf=${out}`,
  pathToFileURL(src).href,
], { stdio: 'ignore' });
console.log(`[worklog] wrote ${out}`);
