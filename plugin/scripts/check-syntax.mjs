import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [];

function collect(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full);
    else if (/\.(?:js|mjs)$/.test(entry.name)) files.push(full);
  }
}

for (const sub of ['lib', 'scripts', 'src', 'test']) collect(path.join(pluginDir, sub));
files.sort();

const srcDir = path.join(pluginDir, 'src') + path.sep;

for (const file of files) {
  if (file.startsWith(srcDir)) {
    try {
      new Function(fs.readFileSync(file, 'utf8'));
      continue;
    } catch (err) {
      process.stderr.write(`语法检查失败：${path.relative(pluginDir, file)}\n${err.stack || err.message}\n`);
      process.exit(1);
    }
  }
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    process.stderr.write(`语法检查失败：${path.relative(pluginDir, file)}\n${result.stderr || result.stdout}`);
    process.exit(1);
  }
}
console.log(`语法检查通过：${files.length} 个 JS/MJS 文件`);
