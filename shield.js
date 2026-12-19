const fs = process.versions.electron ? require('original-fs') : require('node:fs');
const disk = fs.promises;
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);

// Never search PATH, the page's directory or the downloads folder for executables.
function detectScanner() {
  const defender = process.platform === 'win32';
  const candidates = defender
    ? [
        path.join(
          process.env.ProgramFiles || 'C:\\Program Files',
          'Windows Defender',
          'MpCmdRun.exe',
        ),
      ]
    : [
        '/usr/bin/clamscan',
        '/usr/local/bin/clamscan',
        '/opt/homebrew/bin/clamscan',
        '/opt/local/bin/clamscan',
      ];
  for (const file of candidates) {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile())
        return { file, name: defender ? 'Microsoft Defender' : 'ClamAV' };
    } catch {}
  }
  return null;
}

function unchanged(before, after) {
  return (
    after.isFile() &&
    ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].every((key) => before[key] === after[key])
  );
}

async function scanDownload(file, quarantine, scanner, run = execute) {
  if (!scanner) return 'unavailable';
  if (!file || !path.isAbsolute(file)) return 'failed';
  const clam = scanner.name === 'ClamAV';
  try {
    const before = await disk.lstat(file);
    if (!before.isFile() || before.nlink !== 1) return 'failed';
    const args = clam
      ? ['--no-summary', '--alert-exceeds-max=yes', '--', file]
      : ['-Scan', '-ScanType', '3', '-File', file, '-DisableRemediation'];
    let detected = false;
    try {
      const { stdout, stderr } = await run(scanner.file, args, {
        windowsHide: true,
        timeout: 180000,
        maxBuffer: 256 * 1024,
      });
      if (stderr.trim() || (clam && !stdout.trimEnd().endsWith(': OK'))) return 'failed';
    } catch (error) {
      // Defender's exit code 2 can also mean a scan error. Do not remove
      // anything based on that ambiguous code, or a ClamAV resource limit.
      if (!clam) return error.code === 2 ? 'suspect' : 'failed';
      detected = error.code === 1 && / FOUND\s*$/.test(error.stdout || '');
      if (!detected || /Heuristics\.Limits\.Exceeded/i.test(error.stdout)) return 'failed';
    }
    const after = await disk.lstat(file);
    if (!unchanged(before, after)) return 'failed';
    if (!detected) return 'clean';
    try {
      await disk.mkdir(quarantine, { recursive: true, mode: 0o700 });
      if (!(await disk.lstat(quarantine)).isDirectory()) return 'suspect';
      const target = path.join(quarantine, randomUUID() + '.blocked');
      if (!unchanged(before, await disk.lstat(file))) return 'failed';
      // Atomic on one volume. A failed move never deletes the original.
      await disk.rename(file, target);
      await disk.chmod(target, 0o600).catch(() => {});
      return 'isolated';
    } catch {
      return 'suspect';
    }
  } catch {
    return 'failed';
  }
}

async function quarantined(dir) {
  try {
    if (!(await disk.lstat(dir)).isDirectory()) return [];
    return (await disk.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isFile() && /^[a-f0-9-]{36}\.blocked$/.test(e.name))
      .map((e) => path.join(dir, e.name));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function needsHttpWarning(url) {
  const parsed = URL.parse(url);
  return (
    parsed?.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  );
}

function guardHttp(sites, confirm) {
  const allowed = new Set(),
    pending = new Map();
  sites.webRequest.onBeforeRequest({ urls: ['http://*/*'] }, (details, callback) => {
    if (details.resourceType !== 'mainFrame' || !needsHttpWarning(details.url)) return callback({});
    const origin = new URL(details.url).origin;
    if (allowed.has(origin)) return callback({});
    if (!pending.has(origin)) {
      const result = Promise.resolve()
        .then(() => confirm(origin))
        .catch(() => false)
        .then((ok) => {
          pending.delete(origin);
          if (ok) allowed.add(origin);
          return ok;
        });
      pending.set(origin, result);
    }
    pending.get(origin).then((ok) => callback({ cancel: !ok }));
  });
}
module.exports = { detectScanner, scanDownload, quarantined, guardHttp, needsHttpWarning };
