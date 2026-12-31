<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=dutch">
    <img src="../assets/banner.png" alt="NocoDB: bouw de software waar je bedrijf op draait. Databases, interne apps, automatiseringen en AI-agents.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
Het no-code platform voor databases, interne apps, automatiseringen en AI-agents.<br>
Gebruik het in onze cloud of op je eigen servers.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=dutch"><b>Website</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=dutch"><b>Community</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=dutch"><b>Documentatie</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Andere talen »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="Een sales-CRM-base in NocoDB, geopend in een rasterweergave met deals">
</picture>

# Wat is NocoDB?

De meeste interne tools beginnen als een spreadsheet waar iemand uit is gegroeid. In NocoDB bouwen teams de opvolger, laag voor laag:

- **Een database.** Begin met één tabel, koppel die aan andere en bekijk dezelfde records als raster, kanbanbord, kalender, galerij of formulier. Je verandert de weergave, niet de data.
- **Interne apps.** Zet pagina's en dashboards boven op de tabellen voor de mensen die ermee werken, met grafieken die live uit de records lezen.
- **Automatiseringen.** Bepaal wat er met elk record gebeurt: webhooks, workflows en scripts nemen het routinewerk over.
- **AI.** Beschrijf in gewone taal wat je nodig hebt en NocoAI bouwt de tabellen, workflows en dashboards, en vraagt eerst om bevestiging bij alles wat onomkeerbaar is. Je eigen agents bereiken dezelfde data via de ingebouwde MCP-server.

Draai je al PostgreSQL of MySQL? Sla de import over: verbind de database en bouw verder op de echte tabellen. De database blijft de bron van waarheid.

65k sterren op GitHub. 40.000+ bedrijven vertrouwen erop.

# Word lid van onze community

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Installatie

Wil je NocoDB proberen zonder iets te installeren? [Begin gratis op NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=dutch).

## Eén commando, je eigen servers

Auto-upstall zet NocoDB klaar voor productiegebruik op een Linux-server. Het installeert Docker als dat nog ontbreekt en genereert een Docker Compose-stack met PostgreSQL en Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Daarmee start NocoDB op poort 8080, zonder verdere vragen. Voor HTTPS op je eigen domein, met een Let's Encrypt-certificaat dat zichzelf verlengt:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Laat `--quick` weg en de installer vraagt naar een domein en of je de meegeleverde PostgreSQL en Redis wilt gebruiken of je eigen bestaande instanties. Voer het commando later opnieuw uit om te upgraden. Het script en alle bijbehorende flags staan in [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), en kant-en-klare Compose-bestanden voor managed databases, eigen certificaten en private CA's vind je in [docker-compose/examples](../../../docker-compose/examples).

## Docker met SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker met PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Andere methoden

Meer installatiemethoden vind je in [onze documentatie](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=dutch)

> Draai je NocoDB lokaal, dan open je het via: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Screenshots

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Kalender"></picture><br><b>Kalender</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Galerij"></picture><br><b>Galerij</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Formulier"></picture><br><b>Formulier</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Dashboard"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Functies

### Database

- **Weergaven.** Raster, galerij, formulier, kanban, kalender, kaart, lijst, tijdlijn en Gantt, elk met eigen filters, sorteringen, groeperingen en verborgen velden. Vergrendel een weergave of deel hem openbaar, eventueel met een wachtwoord.
- **Veldtypen.** Tekst, lange tekst en opgemaakte tekst, getallen, valuta, percentage, duur, beoordeling, datums, enkele en meervoudige selectie, bijlagen, gebruikers, selectievakje, e-mail, telefoon, URL, JSON, barcode en QR-code.
- **Relaties.** Koppel records tussen tabellen, haal waarden op met lookups en vat ze samen met rollups en formules.
- **Berekende velden.** Formules met een bibliotheek aan functies, knoppen die een URL openen of een webhook afvuren, en een tijdstempel voor aanmaak en laatste wijziging op elk record.
- **Bewerken zoals in een spreadsheet.** Kopieer en plak bereiken, sleep om door te voeren, werk veel records tegelijk bij, maak ongedaan en voer opnieuw uit, en zie totalen onder aan elke kolom.
- **Formulieren.** Deel een formulier om records te verzamelen, vul het vooraf in via een link of schakel over naar de enquêtemodus om één vraag tegelijk te stellen.
- **Rollen.** Eigenaar, maker, bewerker, commentator en kijker, in te stellen per base.
- **Samenwerking.** Opmerkingen bij records, een geschiedenis van wie wat heeft gewijzigd, en meldingen.
- **Delen.** Deel een hele base of één weergave via een openbare link, en download elke weergave als CSV of Excel.
- **Import.** Haal data binnen uit Airtable, CSV, Excel of JSON.
- **Schematools.** Een relatiediagram van alle tabellen, en tabellen en bases dupliceren met één klik.
- **Dagelijks gemak.** Zoek binnen een weergave, spring overal naartoe met het opdrachtenpalet en werk in de lichte of donkere modus, in 40 talen.

### Interne apps

- **Interfaces.** Bouw boven op je tabellen pagina's voor elk team dat ermee werkt, en bepaal wie wat ziet.
- **Dashboards.** Cijfertegels en staaf-, lijn-, cirkel- en ringdiagrammen die live uit je records lezen.
- **Documenten.** Schrijf documenten naast de tabellen die ze beschrijven.

### Je eigen database

- Verbind PostgreSQL, MySQL, SQL Server of Oracle als databron en werk op de live tabellen, naast de tabellen die NocoDB beheert.

### Automatiseringen en integraties

- **Workflows en scripts.** Schakel triggers en acties aan elkaar zonder code, of schrijf een script als je meer controle nodig hebt.
- **Webhooks** bij het aanmaken, bijwerken en verwijderen van records.
- **Chat:** Slack, Discord, Mattermost, Microsoft Teams, Twilio en WhatsApp.
- **E-mail:** SMTP, AWS SES en MailerSend.
- **Opslag:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 en andere S3-compatibele diensten.

### API's en AI-agents

- **NocoAI.** Beschrijf in gewone taal wat je nodig hebt en NocoAI bouwt de tabellen, workflows en dashboards, en vraagt eerst om bevestiging bij alles wat onomkeerbaar is.
- **MCP-server** waarmee Claude, Cursor en andere AI-agents je bases kunnen lezen en bewerken.
- **REST API's** voor elke tabel, met gegenereerde Swagger-documentatie en API-tokens.
- **NocoDB SDK** voor JavaScript en TypeScript.

### Beveiliging en beheer

- **Rechten.** Rechten op tabel-, veld- en rijniveau, boven op de rollen.
- **SSO en auditlogs.** Single sign-on, en een logboek van wie wat heeft gedaan.

### Mobiele apps

NocoDB is beschikbaar voor [iOS](https://apps.apple.com/app/nocodb/id6845404260) en [Android](https://play.google.com/store/apps/details?id=com.nocodb.app): elke weergave en elk record op zak, op NocoDB Cloud of op je eigen server.

<img src="../assets/mobile.png" alt="NocoDB op vijf telefoons, met een kalender, een kanbanbord, een raster, een dashboard en een galerij. Beschikbaar voor iOS en Android." width="720">

# Bijdragen

Lees hiervoor de [handleiding voor bijdragers](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Waarom bouwen we dit?

De meeste internetbedrijven gebruiken een spreadsheet of een database om in hun zakelijke behoeften te voorzien. Meer dan een miljard mensen werken elke dag samen in spreadsheets. Toch zijn we nog lang niet zover dat we even snel werken met databases, terwijl dat veel krachtigere tools zijn als het op rekenkracht aankomt. Pogingen om dit met SaaS-oplossingen op te lossen leidden tot belabberd toegangsbeheer, vendor lock-in, data lock-in, abrupte prijswijzigingen en, het belangrijkste, een glazen plafond voor wat er in de toekomst mogelijk is.

# Onze missie

Onze missie is om de krachtigste no-code interface voor databases te bieden, toegankelijk voor elk internetbedrijf ter wereld. Door deze mogelijkheid breed beschikbaar te maken onder een eerlijk en duurzaam model, willen we de toegang tot krachtige rekentools democratiseren en meer dan een miljard mensen in staat stellen om op internet radicaal te experimenteren en te bouwen.

# Licentie

<p>
Dit project valt onder de <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Bijdragers

Bedankt voor jullie bijdragen! We waarderen alle bijdragen uit de community.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
