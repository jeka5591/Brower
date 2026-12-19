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

// Count the archive itself, not Electron's virtual app.asar directory.
const disk = process.versions.electron ? require('original-fs').promises : fsp;

async function directoryBytes(dir) {
  let total = 0;
  for (const entry of await disk.readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await directoryBytes(file);
    else if (entry.isFile()) total += (await disk.lstat(file)).size;
  }
  return total;
}

function contains(dir, file) {
  const relative = path.relative(dir, file);
  return !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
}

class Updater {
  constructor(profile, version, fetcher) {
    this.root = path.join(profile, 'updates', process.platform + '-' + process.arch);
    this.version = version;
    this.fetch = fetcher;
    this.target = target();
  }
  installed(version, flag = '.ready') {
    if (!versionPattern.test(version)) return false;
    const dir = path.join(this.root, version);
    const exe = path.join(dir, this.target.executable);
    const marker = path.join(dir, flag);
    try {
      fs.accessSync(exe, fs.constants.X_OK);
      return (
        fs.lstatSync(dir).isDirectory() &&
        fs.lstatSync(exe).isFile() &&
        fs.lstatSync(marker).isFile() &&
        /^sha256:[a-f0-9]{64}$/.test(fs.readFileSync(marker, 'utf8'))
      );
    } catch {
      return false;
    }
  }
  ready() {
    let entries;
    try {
      entries = fs.readdirSync(this.root, { withFileTypes: true });
    } catch {
      return null;
    }
    let selected = null;
    for (const { name } of entries) {
      if (newer(name, selected?.version || this.version) && this.installed(name))
        selected = { version: name, exe: path.join(this.root, name, this.target.executable) };
    }
    return selected;
  }
  async updateDirectories() {
    try {
      for (const dir of [path.dirname(this.root), this.root]) {
        if (!(await disk.lstat(dir)).isDirectory()) throw Error('Unexpected updates path');
      }
      return await disk.readdir(this.root, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
  async manageVersions(clean, launchPaths = []) {
    const info = { bytes: 0, removed: 0, failed: false };
    const entries = await this.updateDirectories();
    const managed = (version) => this.installed(version) || this.installed(version, '.held');
    const older = entries
      .filter((e) => e.isDirectory() && newer(this.version, e.name) && managed(e.name))
      .map((e) => e.name)
      .sort((a, b) => (newer(a, b) ? -1 : newer(b, a) ? 1 : 0));
    // On Windows a launcher may use an 8.3 alias. Compare both the supplied
    // paths and their canonical forms using the same native resolver.
    const launchers = [process.execPath, ...launchPaths];
    const resolved = await Promise.all(launchers.map((file) => disk.realpath(file)));
    for (const version of older) {
      const dir = path.join(this.root, version);
      const real = await disk.realpath(dir);
      if (
        info.previous &&
        (launchers.some((file) => contains(dir, file)) ||
          resolved.some((file) => contains(real, file)))
      )
        continue;
      if (!contains(real, await disk.realpath(path.join(dir, this.target.executable)))) continue;
      const bytes = await directoryBytes(dir);
      if (!info.previous) {
        info.previous = { version, bytes };
        continue;
      }
      if (clean && managed(version)) {
        try {
          await disk.rm(dir, { recursive: true, maxRetries: 2 });
          info.removed += bytes;
          continue;
        } catch {
          info.failed = true;
        }
      }
      info.bytes += bytes;
    }
    return info;
  }
  async removeInterruptedDownloads() {
    const dirs = await this.updateDirectories();
    for (const dir of dirs) {
      if (dir.isDirectory() && /^\.stage-[A-Za-z0-9]{6}$/.test(dir.name)) {
        await fsp.rm(path.join(this.root, dir.name), { recursive: true, force: true });
      }
    }
  }
  async lookup(previous) {
    if (previous && !newer(this.version, previous)) throw Error('Invalid rollback version');
    const endpoint = previous ? 'tags/v' + previous : 'latest';
    const response = await this.fetch(
      'https://api.github.com/repos/' + repository + '/releases/' + endpoint,
      {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Kivox/' + this.version },
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!response.ok) throw Error('Release lookup failed: ' + response.status);
    const release = await response.json();
    if (release.draft || release.prerelease || !release.tag_name?.startsWith('v')) return null;
    const version = release.tag_name.slice(1);
    if (previous ? previous !== version : !newer(version, this.version)) return null;
    const asset = release.assets.find(
      (item) => item.name === this.target.asset && item.state === 'uploaded',
    );
    const url =
      'https://github.com/' +
      repository +
      '/releases/download/v' +
      version +
      '/' +
      this.target.asset;
    if (
      !asset ||
      asset.browser_download_url !== url ||
      !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
      !Number.isSafeInteger(asset.size) ||
      asset.size < 1 ||
      asset.size > 536870912
    )
      throw Error('Release asset unavailable');
    return { version, asset, url };
  }
  async check() {
    const ready = this.ready();
    if (ready) return ready;
    const candidate = await this.lookup();
    if (!candidate) return null;
    return { version: candidate.version, size: candidate.asset.size };
  }
  async download(expected, progress) {
    const existing = this.ready();
    if (existing) return existing;
    const candidate = await this.lookup();
    if (!candidate || candidate.version !== expected) throw Error('Release changed');
    await this.install(candidate, progress);
    return this.ready();
  }
  async reactivate(version) {
    if (!this.installed(version, '.held')) return;
    const dir = path.join(this.root, version);
    await disk.rename(path.join(dir, '.held'), path.join(dir, '.ready'));
  }
  async rollback(version, fallback, progress) {
    if (this.ready() || !newer(this.version, version)) throw Error('Invalid rollback');
    const { previous } = await this.manageVersions(false);
    if (previous) {
      if (previous.version !== version) throw Error('Rollback version changed');
      await this.reactivate(version);
    } else {
      if (version !== fallback) throw Error('Unknown rollback');
      const candidate = await this.lookup(version);
      if (!candidate) throw Error('Previous release unavailable');
      await this.install(candidate, progress);
    }
    const dir = path.join(this.root, version);
    const exe = path.join(dir, this.target.executable);
    if (!this.installed(version) || !contains(await disk.realpath(dir), await disk.realpath(exe)))
      throw Error('Invalid previous installation');
    // Older launchers select the highest .ready version. Retain the current
    // files but withdraw its marker so the older process stays on that build.
    if (this.installed(this.version)) {
      const current = path.join(this.root, this.version);
      await disk.rename(path.join(current, '.ready'), path.join(current, '.held'));
    }
    return exe;
  }
  async install({ version, asset, url }, progress) {
    await this.updateDirectories();
    if (this.installed(version, '.held')) {
      const held = await disk.readFile(path.join(this.root, version, '.held'), 'utf8');
      if (held !== asset.digest) throw Error('Release changed');
      await this.reactivate(version);
      return;
    }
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
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  }
}
module.exports = { Updater, newer, target };
