<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=ukrainian">
    <img src="../assets/banner.png" alt="NocoDB: створюйте софт, на якому працює ваш бізнес. Бази даних, внутрішні застосунки, автоматизації та ШІ-агенти.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
No-code-платформа для баз даних, внутрішніх застосунків, автоматизацій та ШІ-агентів.<br>
Працюйте в нашій хмарі або на власних серверах.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=ukrainian"><b>Сайт</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=ukrainian"><b>Спільнота</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=ukrainian"><b>Документація</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Інші мови »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="База CRM для відділу продажів у NocoDB, відкрита в табличному поданні з угодами">
</picture>

# Що таке NocoDB?

Більшість внутрішніх інструментів починається з електронної таблиці, з якої команда давно виросла. У NocoDB команди створюють їй заміну, шар за шаром:

- **База даних.** Почніть з однієї таблиці, зв'яжіть її з іншими та переглядайте ті самі записи як таблицю, канбан-дошку, календар, галерею чи форму. Змінюється подання, а не дані.
- **Внутрішні застосунки.** Додайте поверх таблиць сторінки й дашборди для тих, хто з ними працює, з графіками, що будуються за актуальними записами.
- **Автоматизації.** Визначте, що відбувається з кожним записом: вебхуки, робочі процеси та скрипти візьмуть рутину на себе.
- **ШІ.** Опишіть завдання простими словами, і NocoAI створить таблиці, робочі процеси й дашборди, запитуючи підтвердження перед будь-якою незворотною дією. Ваші власні агенти отримують доступ до тих самих даних через вбудований MCP-сервер.

Уже використовуєте PostgreSQL чи MySQL? Імпорт не потрібен: під'єднайте базу даних і працюйте зі справжніми таблицями. Вона залишається єдиним джерелом істини.

65k зірок на GitHub. Нам довіряють 40 000+ компаній.

# Приєднуйтеся до спільноти

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Встановлення

Щоб спробувати NocoDB, нічого не встановлюючи, [почніть безплатно в NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=ukrainian).

## Одна команда, ваші сервери

Auto-upstall розгортає NocoDB на Linux-сервері для роботи в продакшені. Він встановлює Docker, якщо його ще немає, і генерує стек Docker Compose з PostgreSQL та Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Ця команда запускає NocoDB на порту 8080 без жодних запитань. Для HTTPS на власному домені із сертифікатом Let's Encrypt, який поновлюється автоматично:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Приберіть `--quick`, і інсталятор запитає домен та уточнить, чи використовувати PostgreSQL і Redis із комплекту, чи ті, що у вас уже розгорнуті. Щоб оновитися, згодом запустіть команду ще раз. Скрипт і всі його прапорці містяться в [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), а готові Compose-файли для керованих баз даних, власних сертифікатів і приватних центрів сертифікації лежать у [docker-compose/examples](../../../docker-compose/examples).

## Docker із SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker із PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Інші способи

Інші способи встановлення описано в [нашій документації](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=ukrainian)

> Під час локального запуску NocoDB доступний за адресою: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Скриншоти

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Канбан"></picture><br><b>Канбан</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Календар"></picture><br><b>Календар</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Галерея"></picture><br><b>Галерея</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Форма"></picture><br><b>Форма</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Дашборд"></picture><br><b>Дашборд</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Діаграма Ганта"></picture><br><b>Діаграма Ганта</b></td>
  </tr>
</table>

# Можливості

### База даних

- **Подання.** Таблиця, галерея, форма, канбан, календар, карта, список, таймлайн і Gantt, кожне з власними фільтрами, сортуванням, групуванням і прихованими полями. Подання можна заблокувати або відкрити за публічним посиланням, за бажання захистивши паролем.
- **Типи полів.** Текст, довгий і форматований текст, числа, валюта, відсотки, тривалість, рейтинг, дати, одиничний і множинний вибір, вкладення, користувачі, прапорець, email, телефон, URL, JSON, штрихкод і QR-код.
- **Зв'язки.** Зв'язуйте записи з різних таблиць, підтягуйте значення за допомогою lookup-полів і підсумовуйте їх за допомогою rollup-полів та формул.
- **Обчислювані поля.** Формули з бібліотекою функцій, кнопки, що відкривають URL або викликають вебхук, і позначки часу створення та останньої зміни в кожному записі.
- **Редагування як в електронній таблиці.** Копіюйте та вставляйте діапазони, заповнюйте клітинки протягуванням, оновлюйте багато записів одразу, скасовуйте й повторюйте дії та переглядайте підсумки внизу кожного стовпця.
- **Форми.** Поділіться формою, щоб збирати записи, заповнюйте її заздалегідь через посилання або ввімкніть режим опитування, щоб ставити по одному запитанню за раз.
- **Ролі.** Власник, автор, редактор, коментатор і глядач, призначаються окремо для кожної бази.
- **Спільна робота.** Коментарі до записів, історія змін із зазначенням авторів і сповіщення.
- **Спільний доступ.** Відкрийте за публічним посиланням усю базу або окреме подання та завантажуйте будь-яке подання у форматі CSV чи Excel.
- **Імпорт.** Переносьте дані з Airtable, CSV, Excel або JSON.
- **Робота зі схемою.** Діаграма зв'язків між усіма таблицями та дублювання таблиць і баз одним кліком.
- **Зручність на щодень.** Шукайте всередині подання, переходьте куди завгодно через палітру команд і працюйте у світлій або темній темі 40 мовами.

### Внутрішні застосунки

- **Інтерфейси.** Створюйте поверх таблиць сторінки для кожної команди, яка з ними працює, і обирайте, хто що бачить.
- **Дашборди.** Плитки з числами, а також стовпчасті, лінійні, кругові та кільцеві діаграми, що будуються за актуальними записами.
- **Документи.** Пишіть документи поруч із таблицями, які вони описують.

### Ваша власна база даних

- Під'єднайте PostgreSQL, MySQL, SQL Server або Oracle як джерело даних і працюйте з реальними таблицями поряд із тими, якими керує NocoDB.

### Автоматизації та інтеграції

- **Робочі процеси та скрипти.** Вибудовуйте ланцюжки з тригерів і дій без коду або напишіть скрипт, коли потрібно більше контролю.
- **Вебхуки** на створення, оновлення та видалення записів.
- **Месенджери:** Slack, Discord, Mattermost, Microsoft Teams, Twilio та WhatsApp.
- **Пошта:** SMTP, AWS SES та MailerSend.
- **Сховища:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 та інші S3-сумісні сервіси.

### API та ШІ-агенти

- **NocoAI.** Опишіть завдання простими словами, і він створить таблиці, робочі процеси й дашборди, запитуючи підтвердження перед будь-якою незворотною дією.
- **MCP-сервер**, щоб Claude, Cursor та інші ШІ-агенти могли читати й змінювати ваші бази.
- **REST API** для кожної таблиці, з автоматично згенерованою документацією Swagger та API-токенами.
- **NocoDB SDK** для JavaScript і TypeScript.

### Безпека та адміністрування

- **Права доступу.** Права доступу на рівні таблиць, полів і рядків на додачу до ролей.
- **SSO та журнали аудиту.** Єдиний вхід і журнал того, хто що зробив.

### Мобільні застосунки

NocoDB доступний на [iOS](https://apps.apple.com/app/nocodb/id6845404260) та [Android](https://play.google.com/store/apps/details?id=com.nocodb.app): усі подання та всі записи у вашій кишені, у NocoDB Cloud або на вашому власному сервері.

<img src="../assets/mobile.png" alt="NocoDB на п'яти телефонах: календар, канбан-дошка, таблиця, дашборд і галерея. Доступно на iOS та Android." width="720">

# Участь у розробці

Ознайомтеся з [настановами для контриб'юторів](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Навіщо ми це створюємо?

Більшість інтернет-компаній розв'язують свої бізнес-завдання за допомогою електронних таблиць або баз даних. З електронними таблицями щодня спільно працює понад мільярд людей. Проте з базами даних, значно потужнішим обчислювальним інструментом, нам поки що дуже далеко до такої самої швидкості роботи. Спроби розв'язати цю проблему за допомогою SaaS-сервісів обернулися жахливим керуванням доступом, прив'язкою до постачальника, замкненими в нього даними, раптовими змінами цін і, що найважливіше, скляною стелею для того, що стане можливим у майбутньому.

# Наша місія

Наша місія — дати кожній інтернет-компанії у світі найпотужніший no-code-інтерфейс для баз даних. Роблячи цю можливість широко доступною в межах чесної та сталої моделі, ми прагнемо демократизувати доступ до потужних обчислювальних інструментів і дати понад мільярду людей змогу сміливо експериментувати та створювати в інтернеті.

# Ліцензія

<p>
Проєкт поширюється за ліцензією <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Контриб'ютори

Дякуємо за ваш внесок! Ми цінуємо будь-яку допомогу спільноти.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
