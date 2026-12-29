import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { runFlow7Generate } from '../../lib/flow7.js';

const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package-lock.json'), 'utf8'));

// Same rule as DSH dsh-app-boot/src/plugin-compatibility.ts and dsh-market discovery:
// semver.satisfies(runtimeVersion, range, { includePrerelease: true }).
function dshAccepts(runtimeVersion) {
  return semver.satisfies(runtimeVersion, pkg.engines.dsh, { includePrerelease: true });
}

// Some marketplace listings / third-party checks call semver.satisfies without
// includePrerelease (strict default). Prerelease versions only match when a comparator
// in the same OR-branch carries a prerelease tag with the same [major, minor, patch]
// tuple — hence the explicit 0.4.0-alpha.1 branch. When DSH ships a 0.4.1-alpha/rc series
// and default-mode checks matter, extend with `|| >=0.4.1-alpha.1 <0.5.0-0`.
function dshAcceptsStrictDefault(runtimeVersion) {
  return semver.satisfies(runtimeVersion, pkg.engines.dsh);
}

test('manifest version, lockfile and publishConfig stay consistent for market release', () => {
  assert.equal(pkg.version, '0.2.1');
  assert.ok(semver.valid(pkg.version), 'version is valid semver');
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(lock.packages[''].name, pkg.name);
  assert.equal(lock.packages[''].engines.dsh, pkg.engines.dsh);
  assert.ok(fs.existsSync(path.join(pluginDir, 'README.md')), 'README.md exists so npm package page has docs');
  assert.equal(pkg.publishConfig.access, 'public');
  assert.equal(pkg.publishConfig.registry, 'https://registry.npmjs.org');
  assert.equal(pkg.dependencies, undefined, 'no runtime dependencies that could shadow host packages');
});

test('engines.dsh admits DSH 0.3.0-rc.2+ and 0.4.x prereleases, rejects older and 0.5+ hosts', () => {
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.2 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0');
  for (const version of ['0.3.0-rc.2', '0.3.0-rc.4', '0.3.0', '0.4.0-alpha.3', '0.4.0-rc.1', '0.4.0', '0.4.2']) {
    assert.equal(dshAccepts(version), true, 'expected compatible: ' + version);
  }
  for (const version of ['0.2.0', '0.3.0-rc.1', '0.5.0-0', '0.5.0-rc.1', '0.5.0', '1.0.0']) {
    assert.equal(dshAccepts(version), false, 'expected incompatible: ' + version);
  }
});

test('engines.dsh 0.4.0 prereleases are also visible to strict default semver checks (no includePrerelease)', () => {
  for (const version of ['0.3.0-rc.2', '0.3.0', '0.4.0-alpha.1', '0.4.0-beta.2', '0.4.0-rc.1', '0.4.0', '0.4.5']) {
    assert.equal(dshAcceptsStrictDefault(version), true, 'strict semver should accept: ' + version);
  }
  for (const version of ['0.2.9', '0.3.0-rc.1', '0.4.0-0', '0.5.0-0', '0.5.0-rc.1', '0.5.0']) {
    assert.equal(dshAcceptsStrictDefault(version), false, 'strict semver should reject: ' + version);
  }
});

test('llm.stream receives identity-free RequestUserInput and handles 0.4 max-tokens metadata', async () => {
  const seen = [];
  const llm = {
    stream(options) {
      seen.push(options);
      return (async function* () {
        yield { type: 'text-delta', text: JSON.stringify({ scriptText: '角色A推开门，看见桌上的红色礼盒。', globalStyle: '暖色胶片', aspect: '16:9' }) };
        yield { type: 'finish', reason: { kind: 'max-tokens', maxTokens: options.maxTokens }, requestId: 'req-test' };
      })();
    }
  };
  const out = await runFlow7Generate({ llm, selection: { provider: 'mock', model: 'm' }, stage: 'script', data: { idea: '礼盒惊喜', duration: 5 } });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].provider, 'mock');
  assert.equal(seen[0].model, 'm');
  assert.equal(typeof seen[0].system, 'string');
  assert.ok(Array.isArray(seen[0].messages) && seen[0].messages.length === 1);
  const msg = seen[0].messages[0];
  assert.equal(msg.role, 'user');
  assert.equal('id' in msg, false, 'RequestUserInput forbids id');
  assert.equal('source' in msg, false, 'RequestUserInput forbids source');
  assert.ok(Array.isArray(msg.content) && msg.content[0].type === 'text' && msg.content[0].text.length > 0);
  assert.equal(out.truncated, true, '0.4 max-tokens finish still surfaces truncated flag');
});

test('llm.stream finish error reason.failure is surfaced as clean 502 without retry storm', async () => {
  let calls = 0;
  const llm = {
    stream() {
      calls += 1;
      return (async function* () {
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'provider busy' } } };
      })();
    }
  };
  await assert.rejects(
    () => runFlow7Generate({ llm, selection: { provider: 'mock', model: 'm' }, stage: 'script', data: { idea: 'x' } }),
    (err) => {
      assert.equal(err.status, 502);
      assert.match(err.message, /provider busy/);
      return true;
    }
  );
  assert.equal(calls, 1);
});
