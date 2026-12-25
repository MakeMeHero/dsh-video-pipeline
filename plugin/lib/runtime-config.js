import fs from 'node:fs';
import path from 'node:path';

export const SCAN_DIRS_ENV = 'DSH_VIDEO_WORKBENCH_SCAN_DIRS';
export const ORIGINAL_DIRS_ENV = 'DSH_VIDEO_WORKBENCH_ORIGINAL_DIRS';

export function defaultScanRoots(env = process.env, delimiter = path.delimiter) {
  const raw = env && typeof env[SCAN_DIRS_ENV] === 'string' ? env[SCAN_DIRS_ENV] : '';
  if (!raw.trim()) return [];
  const seen = new Set();
  const out = [];
  for (const part of raw.split(delimiter)) {
    const cleaned = part.trim().replace(/^["']+|["']+$/g, '');
    if (!cleaned) continue;
    let real;
    try {
      real = fs.realpathSync(cleaned);
      if (!fs.statSync(real).isDirectory()) continue;
    } catch { continue; }
    const key = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export function builtinOriginalDirs(env = process.env) {
  const raw = env && typeof env[ORIGINAL_DIRS_ENV] === 'string' ? env[ORIGINAL_DIRS_ENV].trim() : '';
  if (!raw) return {};
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return {}; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out = {};
  for (const key of Object.keys(parsed)) {
    if (Object.keys(out).length >= 20) break;
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(key) || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const value = parsed[key];
    if (typeof value === 'string' && value.trim()) out[key] = value.trim();
  }
  return out;
}
