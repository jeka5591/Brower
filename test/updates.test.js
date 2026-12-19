const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { Updater, newer, target } = require('../updates');

test('only newer stable versions and the matching platform are eligible', () => {
  assert.ok(newer('0.10.1', '0.9.9'));
  for (const version of ['0.4.0', '0.3.8', '0.5.0-beta', '../1.0.0', 'v2.1.0', '1.2']) {
    assert.ok(!newer(version, '0.4.0'));
  }
  assert.equal(target('win32', 'x64').asset, 'Kivox-Windows-x64.zip');
  assert.equal(target('darwin', 'arm64').executable, 'Kivox.app/Contents/MacOS/Kivox');
  assert.equal(target('linux', 'x64').asset, 'Kivox-Linux-x64.tar.gz');
});

function fixture(t) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kivox-update-test-'));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  const { asset: name, executable } = target();
  const program = path.join(profile, executable);
  fs.mkdirSync(path.dirname(program), { recursive: true });
  fs.writeFileSync(program, 'test bundle', { mode: 0o755 });
  const archive = path.join(profile, name);
  const dir = executable.split('/')[0];
  if (process.platform === 'darwin')
    execFileSync('ditto', ['-c', '-k', '--keepParent', path.join(profile, dir), archive]);
  else
    execFileSync('tar', [
      process.platform === 'win32' ? '-acf' : '-czf',
      archive,
      '-C',
      profile,
      dir,
    ]);
  const file = fs.readFileSync(archive);
  const asset = {
    name,
    state: 'uploaded',
    size: file.length,
    browser_download_url: 'https://github.com/jeka5591/Brower/releases/download/v0.4.0/' + name,
    digest: 'sha256:' + createHash('sha256').update(file).digest('hex'),
  };
  const release = { tag_name: 'v0.4.0', assets: [asset] };
  const requests = [];
  const updater = new Updater(profile, '0.3.1', async (url) => {
    requests.push(url);
    if (url === 'https://api.github.com/repos/jeka5591/Brower/releases/latest')
      return Response.json(release);
    assert.equal(url, asset.browser_download_url);
    return new Response(file);
  });
  return { profile, release, asset, updater, requests };
}
test('verified bundle is selected on the next launch without a second download', async (t) => {
  const { profile, updater, requests } = fixture(t);
  const changes = [];
  assert.deepEqual(await updater.check(), {
    version: '0.4.0',
    size: fs.statSync(path.join(profile, target().asset)).size,
  });
  assert.equal(requests.length, 1);
  assert.equal(fs.existsSync(updater.root), false);
  const result = await updater.download('0.4.0', (version, progress) =>
    changes.push([version, progress]),
  );
  assert.deepEqual(changes[0], ['0.4.0', 0]);
  assert.deepEqual(changes.at(-1), ['0.4.0', 100]);
  assert.equal(result.version, '0.4.0');
  assert.equal(fs.readFileSync(result.exe, 'utf8'), 'test bundle');
  assert.deepEqual(new Updater(profile, '0.3.1').ready(), result);
  assert.deepEqual(await updater.check(), result);
  assert.equal(requests.length, 3);
  assert.equal(new Updater(profile, '0.4.0').ready(), null);
  fs.unlinkSync(path.join(updater.root, result.version, '.ready'));
  assert.equal(updater.ready(), null);
});
test('rejects damaged downloads and removes staging files', async (t) => {
  const { asset, updater } = fixture(t);
  asset.digest = 'sha256:' + '0'.repeat(64);
  await assert.rejects(updater.download('0.4.0'), /Invalid checksum/);
  assert.equal(updater.ready(), null);
  assert.deepEqual(fs.readdirSync(updater.root), []);
});
test('no download for a preview, older release or redirected asset URL', async (t) => {
  const { release, asset, updater, requests } = fixture(t);
  release.prerelease = true;
  assert.equal(await updater.check(), null);
  release.prerelease = false;
  release.tag_name = 'v0.3.0';
  assert.equal(await updater.check(), null);
  release.tag_name = 'v0.4.0';
  asset.browser_download_url = 'https://example.org/' + asset.name;
  await assert.rejects(updater.check(), /unavailable/);
  assert.equal(requests.length, 3);
});

test('cleanup retains rollback, active, launcher, newer versions and profile data', async (t) => {
  const { profile, asset } = fixture(t);
  const updater = new Updater(profile, '0.5.2');
  const folder = (version) => path.join(updater.root, version);
  const create = (version) => {
    const file = path.join(folder(version), target().executable);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'bundle', { mode: 0o755 });
    fs.writeFileSync(path.join(folder(version), '.ready'), asset.digest);
    return file;
  };
  const launcher = create('0.2.0');
  for (const version of ['0.4.9', '0.4.10', '0.5.0', '0.5.1', '0.5.2', '0.5.3']) create(version);
  fs.writeFileSync(path.join(folder('0.5.1'), '.ready'), 'not managed');
  for (const name of ['library.sqlite', 'Local Storage', 'Preferences', 'languages']) {
    fs.writeFileSync(path.join(profile, name), 'untouched');
  }
  fs.mkdirSync(folder('.stage-ABC123'));
  fs.mkdirSync(folder('unknown'));
  // Neither a version-shaped link nor a link inside a bundle may lead cleanup outside.
  fs.symlinkSync(profile, folder('0.1.0'), 'junction');
  fs.symlinkSync(profile, path.join(folder('0.4.9'), 'outside'), 'junction');
  const size = asset.digest.length + 6;
  const before = await updater.manageVersions(false, [launcher]);
  assert.equal(before.bytes, size * 2);
  assert.deepEqual(before.previous, { version: '0.5.0', bytes: size });
  const result = await updater.manageVersions(true, [launcher]);
  assert.equal(result.removed, size * 2);
  assert.equal(result.bytes, 0);
  assert.equal(result.failed, false);
  assert.deepEqual(fs.readdirSync(updater.root).sort(), [
    '.stage-ABC123',
    '0.1.0',
    '0.2.0',
    '0.5.0',
    '0.5.1',
    '0.5.2',
    '0.5.3',
    'unknown',
  ]);
  assert.equal(fs.readFileSync(launcher, 'utf8'), 'bundle');
  for (const name of ['library.sqlite', 'Local Storage', 'Preferences', 'languages']) {
    assert.equal(fs.readFileSync(path.join(profile, name), 'utf8'), 'untouched');
  }
  assert.equal((await updater.manageVersions(true, [launcher])).removed, 0);
});

test('cleanup does not follow a redirected updates directory', async (t) => {
  const { profile, updater } = fixture(t);
  fs.symlinkSync(profile, path.join(profile, 'updates'), 'junction');
  await assert.rejects(updater.manageVersions(true), /Unexpected updates path/);
});

test('rollback preserves the running files but prevents a bounce back from a legacy launcher', async (t) => {
  const { profile, updater, asset } = fixture(t);
  const result = await updater.download('0.4.0');
  const current = new Updater(profile, '0.4.0');
  const prev = path.join(current.root, '0.3.1');
  fs.cpSync(path.join(current.root, '0.4.0'), prev, { recursive: true });
  await assert.rejects(current.rollback('../other'), /Invalid rollback/);
  const exe = await current.rollback('0.3.1');
  assert.equal(exe, path.join(prev, target().executable));
  assert.equal(fs.readFileSync(result.exe, 'utf8'), 'test bundle');
  assert.equal(updater.ready(), null);
  assert.equal(fs.readFileSync(path.join(current.root, '0.4.0', '.held'), 'utf8'), asset.digest);
  await current.reactivate('0.4.0');
  assert.deepEqual(updater.ready(), result);
});

test('changed release cannot be downloaded by a stale button', async (t) => {
  const { updater, requests } = fixture(t);
  await assert.rejects(updater.download('0.5.1'), /Release changed/);
  assert.equal(requests.length, 1);
});

test('fallback rollback downloads only the named stable release after confirmation', async (t) => {
  const { profile, release, asset } = fixture(t);
  const calls = [];
  const updater = new Updater(profile, '0.6.0', async (url) => {
    calls.push(url);
    if (url === 'https://api.github.com/repos/jeka5591/Brower/releases/tags/v0.4.0')
      return Response.json(release);
    assert.equal(url, asset.browser_download_url);
    return new Response(fs.readFileSync(path.join(profile, asset.name)));
  });
  await assert.rejects(updater.rollback('0.2.0', '0.4.0'), /Unknown rollback/);
  assert.equal(calls.length, 0);
  const exe = await updater.rollback('0.4.0', '0.4.0');
  assert.equal(fs.readFileSync(exe, 'utf8'), 'test bundle');
  assert.equal(calls.length, 2);
});
