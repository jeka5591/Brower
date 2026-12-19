const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const manifest = require('../package.json');

async function build() {
  const { packager } = await import('@electron/packager');
  const root = path.resolve(__dirname, '..');
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), 'kivox-package-'));
  const out = path.join(root, 'out');
  const platform = process.platform;
  for (const file of [
    'package.json',
    'main.js',
    'navigation.js',
    'library.js',
    'updates.js',
    'shield.js',
    'preload.js',
    'passwords.js',
    'login-preload.js',
    'page-tools.js',
    'translation.js',
    'site-content.js',
    'languages.json',
    'release.json',
    'ui',
    'assets',
  ]) {
    await fs.cp(path.join(root, file), path.join(staging, file), { recursive: true });
  }
  for (const name of ['@browsermt/bergamot-translator', '@langle/mt-en-ru', '@langle/mt-ru-en']) {
    await fs.cp(path.join(root, 'node_modules', name), path.join(staging, 'vendor', name), {
      recursive: true,
    });
  }
  const icon = path.join(staging, 'assets', 'icon');
  if (platform === 'darwin') {
    const png = await fs.readFile(icon + '.png');
    const header = Buffer.alloc(16);
    header.write('icns');
    header.writeUInt32BE(16 + png.length, 4);
    header.write('ic09', 8);
    header.writeUInt32BE(8 + png.length, 12);
    await fs.writeFile(icon + '.icns', Buffer.concat([header, png]));
  }
  const [dir] = await packager({
    dir: staging,
    name: 'Kivox',
    out,
    overwrite: true,
    asar: true,
    prune: false,
    icon: platform === 'win32' ? icon + '.ico' : icon,
    appBundleId: 'dev.kivox.browser',
    electronVersion: manifest.devDependencies.electron,
  });
  if (platform === 'win32') {
    await fs.copyFile(icon + '.ico', path.join(dir, 'resources', 'Kivox.ico'));
    for (const name of ['orbit', 'ice', 'prism']) {
      await fs.copyFile(
        path.join(staging, 'assets', name + '.ico'),
        path.join(dir, 'resources', name + '.ico'),
      );
    }
  }
  const label = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[platform];
  const dest = path.join(out, 'Kivox-' + label + '-' + process.arch);
  if (platform === 'darwin') {
    execFileSync('ditto', ['-c', '-k', '--keepParent', path.join(dir, 'Kivox.app'), dest + '.zip']);
  } else {
    const windows = platform === 'win32';
    execFileSync('tar', [
      windows ? '-acf' : '-czf',
      dest + (windows ? '.zip' : '.tar.gz'),
      '-C',
      out,
      path.basename(dir),
    ]);
  }
}
build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
