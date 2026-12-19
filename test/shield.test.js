const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { scanDownload, quarantined, guardHttp } = require('../shield');

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kivox-scan-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'untrusted & name.bin');
  await fs.writeFile(file, 'dummy file');
  return { file, quarantine: path.join(dir, 'quarantine') };
}
const clam = { name: 'ClamAV', file: 'clamscan' };
const defender = { name: 'Microsoft Defender', file: 'MpCmdRun.exe' };

test('only an explicit scan result marks an unchanged download as checked', async (t) => {
  const { file, quarantine } = await fixture(t);
  assert.equal(await scanDownload(file, quarantine, null), 'unavailable');
  assert.equal(
    await scanDownload(file, quarantine, clam, async () => ({ stdout: '', stderr: '' })),
    'failed',
  );
  const ok = async (exe, args, options) => {
    assert.equal(exe, clam.file);
    assert.deepEqual(args.slice(-2), ['--', file]);
    assert.ok(!options.shell);
    return { stdout: file + ': OK\n', stderr: '' };
  };
  assert.equal(await scanDownload(file, quarantine, clam, ok), 'clean');
  assert.equal(
    await scanDownload(file, quarantine, clam, async (...args) => {
      await fs.appendFile(file, 'changed');
      return ok(...args);
    }),
    'failed',
  );
});

test('confirmed detection isolates only that download and scanner errors keep files intact', async (t) => {
  const { file, quarantine } = await fixture(t);
  const simulate = (code, stdout) => async () => {
    throw Object.assign(Error(), { code, stdout });
  };
  assert.equal(await scanDownload(file, quarantine, defender, simulate(2, '')), 'suspect');
  assert.equal(
    await scanDownload(file, quarantine, clam, simulate(1, 'Heuristics.Limits.Exceeded FOUND')),
    'failed',
  );
  assert.deepEqual(await quarantined(quarantine), []);
  assert.equal(
    await scanDownload(file, quarantine, clam, simulate(1, 'sample: Test FOUND')),
    'isolated',
  );
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
  await fs.writeFile(path.join(quarantine, 'unrelated'), 'keep');
  const blocked = await quarantined(quarantine);
  assert.equal(blocked.length, 1);
  assert.equal(await fs.readFile(blocked[0], 'utf8'), 'dummy file');
});

test('HTTP prompt is scoped to the origin and the session, cancellation does not grant access', async () => {
  let intercept,
    calls = 0;
  const sites = { webRequest: { onBeforeRequest: (_, handler) => (intercept = handler) } };
  const install = () => guardHttp(sites, async () => ++calls > 1);
  const request = (url, resourceType = 'mainFrame') =>
    new Promise((resolve) =>
      intercept({ url, resourceType }, (result) => resolve(!!result.cancel)),
    );
  install();
  assert.equal(await request('http://localhost:9000'), false);
  assert.equal(await request('https://example.test/'), false);
  assert.equal(await request('http://example.test/', 'image'), false);
  assert.equal(calls, 0);
  assert.equal(await request('http://example.test/'), true);
  assert.equal(await request('http://example.test/'), false);
  assert.equal(await request('http://example.test/a'), false);
  assert.equal(calls, 2);
  await request('http://example.test:8080/');
  install();
  await request('http://example.test/');
  assert.equal(calls, 4);
});
