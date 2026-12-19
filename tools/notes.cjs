const release = require('../release.json');
const { version } = require('../package.json');
if (version !== release.version || (process.argv[2] && process.argv[2] !== 'v' + version))
  throw Error('Update release.json and package.json before tagging this release');
for (const [heading, items] of [
  ['Что нового в ' + version, release.changes],
  ['В планах на ' + release.next, release.plans],
]) {
  console.log('## ' + heading + '\n');
  for (const item of items) console.log('- ' + item);
  console.log();
}
console.log('Для обновления откройте «Настройки → Обновления». Для новой установки распакуйте архив целиком и запустите Kivox. Сборки не подписаны цифровым сертификатом.');
