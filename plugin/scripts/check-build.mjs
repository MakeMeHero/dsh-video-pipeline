import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeClient } from './build.mjs';

const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(pluginDir, 'lib', 'client.js');
const committed = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
const expected = composeClient();
if (committed !== expected) {
  console.error('lib/client.js 与 plugin/src 不一致；请先运行 npm run build 并提交生成产物。');
  process.exit(1);
}
console.log('生成产物与正式源码一致：lib/client.js');
