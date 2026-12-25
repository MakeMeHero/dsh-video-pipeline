import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export function loadChromium() {
  const candidates = [
    process.env.PLAYWRIGHT_PACKAGE_DIR,
    'playwright',
    'playwright-core'
  ].filter(Boolean);
  const errors = [];
  for (const candidate of candidates) {
    try {
      const mod = require(candidate);
      if (mod && mod.chromium) return mod.chromium;
      errors.push(candidate + ': module has no chromium export');
    } catch (err) {
      errors.push(candidate + ': ' + (err && err.message || String(err)));
    }
  }
  throw new Error('未找到 Playwright。请先在 plugin 目录执行 npm ci，或通过 PLAYWRIGHT_PACKAGE_DIR 指定包目录。\n' + errors.join('\n'));
}

export async function launchChromium(options = {}) {
  const chromium = loadChromium();
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || options.executablePath;
  const launchOptions = Object.assign({ headless: true }, options);
  if (executablePath) launchOptions.executablePath = executablePath;
  else delete launchOptions.executablePath;
  return chromium.launch(launchOptions);
}
