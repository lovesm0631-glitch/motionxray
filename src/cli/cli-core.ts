// CLI-only helpers (Node): browser discovery and version.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const VERSION = '0.1.0';

export function findChromeExecutable(): string | null {
  const env = process.env;
  const explicit = env.MOTIONXRAY_CHROME || env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || env.CHROME_PATH;
  if (explicit && fs.existsSync(explicit)) return explicit;
  const candidates: string[] = [];
  const cacheDirs = [
    path.join(env.HOME || os.homedir(), '.cache/ms-playwright'),
    path.join(env.LOCALAPPDATA || '', 'ms-playwright'),
    path.join(env.HOME || os.homedir(), 'Library/Caches/ms-playwright'),
  ];
  for (const dir of cacheDirs) {
    try {
      if (!dir || !fs.existsSync(dir)) continue;
      for (const entry of fs.readdirSync(dir)) {
        if (!/^chromium-\d+$/.test(entry)) continue;
        candidates.push(path.join(dir, entry, 'chrome-linux64/chrome'));
        candidates.push(path.join(dir, entry, 'chrome-linux/chrome'));
        candidates.push(path.join(dir, entry, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'));
        candidates.push(path.join(dir, entry, 'chrome-win/chrome.exe'));
      }
    } catch {
      /* ignore */
    }
  }
  candidates.push('/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable');
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(c)) return c;
    } catch {
      /* ignore */
    }
  }
  return null;
}
