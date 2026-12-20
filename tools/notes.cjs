const { version } = require('../package.json');
if (process.argv[2] && process.argv[2] !== 'v' + version) throw Error('Version mismatch');
console.log('Kivox ' + version + '\n');
console.log(
  'При первом открытии раздела «Пароли» задайте PIN-код из 6–12 цифр. Восстановление кода не предусмотрено.\n',
);
console.log(
  'Для проверки загрузок требуется работающий Microsoft Defender или ClamAV с актуальными базами. Проверка выполняется после сохранения файла.\n',
);
console.log(
  'Для обновления откройте «Настройки → Обновления». Для новой установки распакуйте архив целиком и запустите Kivox. Сборки не подписаны цифровым сертификатом.',
);
