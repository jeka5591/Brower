const release = require('../release.json');
const { version } = require('../package.json');
if (version !== release.version || (process.argv[2] && process.argv[2] !== 'v' + version))
  throw Error('Update release.json and package.json before tagging this release');
console.log('## Что нового в ' + version + '\n');
for (const item of release.changes) console.log('- ' + item);
console.log();
console.log(
  'Для проверки загрузок требуется работающий Microsoft Defender или ClamAV с актуальными базами. Проверка выполняется после сохранения файла.\n',
);
console.log(
  'Для обновления откройте «Настройки → Обновления». Для новой установки распакуйте архив целиком и запустите Kivox. Сборки не подписаны цифровым сертификатом.',
);
