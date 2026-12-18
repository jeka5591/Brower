const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const run = promisify(execFile);
const repository = 'jeka5591/Brower';
const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

function newer(candidate, current) {
  if (!versionPattern.test(candidate) || !versionPattern.test(current)) return false;
  const a = candidate.split('.').map(Number),
    b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function target(platform = process.platform, arch = process.arch) {
  const label = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' }[platform];
  const extension = platform === 'linux' ? '.tar.gz' : '.zip';
  return {
    asset: 'Kivox-' + label + '-' + arch + extension,
    executable:
      platform === 'darwin'
        ? 'Kivox.app/Contents/MacOS/Kivox'
        : 'Kivox-' + platform + '-' + arch + '/Kivox' + (platform === 'win32' ? '.exe' : ''),
  };
}

class Updater {
  constructor(profile, version, fetcher) {
    this.root = path.join(profile, 'updates', process.platform + '-' + process.arch);
    this.version = version;
    this.fetch = fetcher;
    this.target = target();
  }
  ready() {
    let entries;
    try {
      entries = fs.readdirSync(this.root, { withFileTypes: true });
    } catch {
      return null;
    }
    let selected = null;
    for (const dir of entries) {
      if (!dir.isDirectory()) continue;
      const name = dir.name;
      if (!newer(name, selected?.version || this.version)) continue;
      const exe = path.join(this.root, name, this.target.executable);
      try {
        fs.accessSync(exe, fs.constants.X_OK);
        if (
          fs.lstatSync(exe).isFile() &&
          /^sha256:[a-f0-9]{64}$/.test(fs.readFileSync(path.join(this.root, name, '.ready'), 'utf8'))
        )
          selected = { version: name, exe };
      } catch {
        continue;
      }
    }
    return selected;
  }
  async removeInterruptedDownloads() {
    const dirs = await fsp.readdir(this.root, { withFileTypes: true });
    for (const dir of dirs) {
      if (dir.isDirectory() && /^\.stage-[A-Za-z0-9]{6}$/.test(dir.name)) {
        await fsp.rm(path.join(this.root, dir.name), { recursive: true, force: true });
      }
    }
  }
  async check(progress) {
    const existing = this.ready();
    if (existing) return existing;
    const response = await this.fetch(
      'https://api.github.com/repos/' + repository + '/releases/latest',
      {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Kivox/' + this.version },
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!response.ok) throw Error('Release lookup failed: ' + response.status);
    const release = await response.json();
    if (release.draft || release.prerelease || !release.tag_name?.startsWith('v')) return null;
    const version = release.tag_name.slice(1);
    if (!newer(version, this.version)) return null;
    const asset = release.assets.find(
      (item) => item.name === this.target.asset && item.state === 'uploaded',
    );
    const url =
      'https://github.com/' + repository + '/releases/download/v' + version + '/' + this.target.asset;
    if (
      !asset ||
      asset.browser_download_url !== url ||
      !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
      !Number.isSafeInteger(asset.size) ||
      asset.size < 1 ||
      asset.size > 536870912
    )
      throw Error('Release asset unavailable');
    progress?.(version, 0);
    await fsp.mkdir(this.root, { recursive: true });
    const work = await fsp.mkdtemp(path.join(this.root, '.stage-'));
    try {
      const archive = path.join(work, this.target.asset);
      const bundle = path.join(work, 'bundle');
      const download = await this.fetch(url, { signal: AbortSignal.timeout(900000) });
      if (!download.ok || !download.body) throw Error('Download failed');
      const hash = createHash('sha256');
      let bytes = 0,
        percent = 0;
      await pipeline(
        download.body,
        async function* (source) {
          for await (const chunk of source) {
            bytes += chunk.length;
            if (bytes > asset.size) throw Error('Excess data');
            const next = Math.floor((bytes * 100) / asset.size);
            if (next !== percent) progress?.(version, (percent = next));
            hash.update(chunk);
            yield chunk;
          }
        },
        fs.createWriteStream(archive, { flags: 'wx' }),
      );
      if (bytes !== asset.size || 'sha256:' + hash.digest('hex') !== asset.digest)
        throw Error('Invalid checksum');
      await fsp.mkdir(bundle);
      if (process.platform === 'darwin') await run('/usr/bin/ditto', ['-x', '-k', archive, bundle]);
      else {
        const tar =
          process.platform === 'win32'
            ? path.join(process.env.SystemRoot, 'System32', 'tar.exe')
            : '/usr/bin/tar';
        await run(tar, ['-xf', archive, '-C', bundle]);
      }
      const exe = path.join(bundle, this.target.executable);
      if (!(await fsp.lstat(exe)).isFile()) throw Error('Missing executable');
      await fsp.access(exe, fs.constants.X_OK);
      await fsp.writeFile(path.join(bundle, '.ready'), asset.digest);
      await fsp.rename(bundle, path.join(this.root, version));
      return this.ready();
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  }
}
module.exports = { Updater, newer, target };
