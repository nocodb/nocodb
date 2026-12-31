<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=german">
    <img src="../assets/banner.png" alt="NocoDB: Bau die Software, auf der dein Unternehmen läuft. Datenbanken, interne Apps, Automatisierungen und KI-Agenten.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
Die No-Code-Plattform für Datenbanken, interne Apps, Automatisierungen und KI-Agenten.<br>
In unserer Cloud oder auf deinen eigenen Servern.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=german"><b>Website</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=german"><b>Community</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=german"><b>Dokumentation</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Weitere Sprachen »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="Eine Vertriebs-CRM-Base in NocoDB, geöffnet in einer Grid-Ansicht der Deals">
</picture>

# Was ist NocoDB?

Die meisten internen Tools beginnen als Tabellenkalkulation, aus der jemand herausgewachsen ist. Mit NocoDB bauen Teams den Nachfolger, Schicht für Schicht:

- **Eine Datenbank.** Starte mit einer Tabelle, verknüpfe sie mit anderen und betrachte dieselben Datensätze als Grid, Kanban-Board, Kalender, Galerie oder Formular. Du wechselst die Ansicht, nicht die Daten.
- **Interne Apps.** Setze Seiten und Dashboards auf die Tabellen, zugeschnitten auf die Menschen, die damit arbeiten, mit Diagrammen, die live aus den Datensätzen gespeist werden.
- **Automatisierungen.** Lege fest, was mit jedem Datensatz passiert: Webhooks, Workflows und Skripte nehmen dir die Fleißarbeit ab.
- **KI.** Beschreibe in einfachen Worten, was du brauchst, und NocoAI erstellt Tabellen, Workflows und Dashboards und fragt nach, bevor etwas unwiderruflich verändert wird. Deine eigenen Agenten greifen über den integrierten MCP-Server auf dieselben Daten zu.

Du betreibst bereits PostgreSQL oder MySQL? Spar dir den Import: Verbinde die Datenbank und baue direkt auf den echten Tabellen auf. Sie bleibt die Single Source of Truth.

65k Sterne auf GitHub. Über 40.000 Unternehmen vertrauen darauf.

# Werde Teil unserer Community

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Installation

Wenn du NocoDB ausprobieren möchtest, ohne etwas zu installieren, [starte kostenlos auf NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=german).

## Ein Befehl, deine Server

Auto-upstall richtet NocoDB auf einem Linux-Server für den Produktivbetrieb ein. Es installiert Docker, falls es fehlt, und erzeugt einen Docker-Compose-Stack mit PostgreSQL und Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Damit startet NocoDB ohne weitere Rückfragen auf Port 8080. Für HTTPS auf deiner eigenen Domain, mit einem Let's Encrypt-Zertifikat, das sich selbst erneuert:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Ohne `--quick` fragt der Installer nach einer Domain und danach, ob die mitgelieferten Instanzen von PostgreSQL und Redis oder bereits von dir betriebene verwendet werden sollen. Führe den Befehl später erneut aus, um ein Upgrade durchzuführen. Das Skript und alle seine Optionen findest du unter [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), fertige Compose-Dateien für Managed-Datenbanken, eigene Zertifikate und private CAs unter [docker-compose/examples](../../../docker-compose/examples).

## Docker mit SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker mit PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Weitere Methoden

Weitere Installationsmethoden findest du in [unserer Dokumentation](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=german)

> Bei lokaler Ausführung erreichst du NocoDB unter: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Screenshots

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Kalender"></picture><br><b>Kalender</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Galerie"></picture><br><b>Galerie</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Formular"></picture><br><b>Formular</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Dashboard"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Funktionen

### Datenbank

- **Ansichten.** Grid, Galerie, Formular, Kanban, Kalender, Karte, Liste, Timeline und Gantt, jeweils mit eigenen Filtern, Sortierungen, Gruppierungen und ausgeblendeten Feldern. Sperre eine Ansicht oder teile sie öffentlich, auf Wunsch mit Passwort.
- **Feldtypen.** Text, langer Text und Rich Text, Zahlen, Währung, Prozent, Dauer, Bewertung, Datumsangaben, Einfach- und Mehrfachauswahl, Anhänge, Benutzer, Checkbox, E-Mail, Telefon, URL, JSON, Barcode und QR-Code.
- **Verknüpfungen.** Verknüpfe Datensätze über Tabellen hinweg, hole dir Werte per Lookup und fasse sie mit Rollups und Formeln zusammen.
- **Berechnete Felder.** Formeln mit einer Bibliothek an Funktionen, Buttons, die eine URL öffnen oder einen Webhook auslösen, sowie Zeitstempel für Erstellung und letzte Änderung an jedem Datensatz.
- **Bearbeiten wie in der Tabellenkalkulation.** Kopiere Bereiche und füge sie ein, fülle Zellen durch Ziehen aus, aktualisiere viele Datensätze auf einmal, mache Schritte rückgängig oder stelle sie wieder her und sieh dir Summen am Fuß jeder Spalte an.
- **Formulare.** Teile ein Formular, um Datensätze zu erfassen, fülle es über einen Link vor oder wechsle in den Umfragemodus, um eine Frage nach der anderen zu stellen.
- **Rollen.** Owner, Creator, Editor, Commenter und Viewer, pro Base festgelegt.
- **Zusammenarbeit.** Kommentare an Datensätzen, ein Verlauf darüber, wer was geändert hat, und Benachrichtigungen.
- **Teilen.** Teile eine ganze Base oder eine einzelne Ansicht per öffentlichem Link und lade jede Ansicht als CSV oder Excel herunter.
- **Import.** Übernimm Daten aus Airtable, CSV, Excel oder JSON.
- **Schema-Werkzeuge.** Ein Beziehungsdiagramm aller Tabellen und das Duplizieren von Tabellen und Bases mit einem Klick.
- **Komfort im Alltag.** Suche innerhalb einer Ansicht, springe mit der Befehlspalette überallhin und arbeite im hellen oder dunklen Modus, in 40 Sprachen.

### Interne Apps

- **Interfaces.** Baue auf deinen Tabellen Seiten für jedes Team, das damit arbeitet, und lege fest, wer was sieht.
- **Dashboards.** Kennzahlen-Kacheln sowie Balken-, Linien-, Kreis- und Ringdiagramme, die live aus deinen Datensätzen gespeist werden.
- **Dokumente.** Schreibe Dokumente direkt neben den Tabellen, die sie beschreiben.

### Deine eigene Datenbank

- Binde PostgreSQL, MySQL, SQL Server oder Oracle als Datenquelle an und arbeite auf den Live-Tabellen, neben denen, die NocoDB verwaltet.

### Automatisierungen und Integrationen

- **Workflows und Skripte.** Verkette Trigger und Aktionen ohne Code oder schreibe ein Skript, wenn du mehr Kontrolle brauchst.
- **Webhooks** beim Anlegen, Ändern und Löschen von Datensätzen.
- **Chat:** Slack, Discord, Mattermost, Microsoft Teams, Twilio und WhatsApp.
- **E-Mail:** SMTP, AWS SES und MailerSend.
- **Speicher:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 und weitere S3-kompatible Dienste.

### APIs und KI-Agenten

- **NocoAI.** Beschreibe in einfachen Worten, was du brauchst, und NocoAI erstellt Tabellen, Workflows und Dashboards und fragt nach, bevor etwas unwiderruflich verändert wird.
- **MCP-Server**, damit Claude, Cursor und andere KI-Agenten deine Bases lesen und beschreiben können.
- **REST-APIs** für jede Tabelle, mit generierter Swagger-Dokumentation und API-Tokens.
- **NocoDB SDK** für JavaScript und TypeScript.

### Sicherheit und Administration

- **Berechtigungen.** Berechtigungen auf Tabellen-, Feld- und Zeilenebene, zusätzlich zu den Rollen.
- **SSO und Audit-Logs.** Single Sign-on und ein Protokoll darüber, wer was getan hat.

### Mobile Apps

NocoDB ist für [iOS](https://apps.apple.com/app/nocodb/id6845404260) und [Android](https://play.google.com/store/apps/details?id=com.nocodb.app) verfügbar: jede Ansicht und jeder Datensatz in deiner Hosentasche, auf NocoDB Cloud oder deinem eigenen Server.

<img src="../assets/mobile.png" alt="NocoDB auf fünf Smartphones mit einem Kalender, einem Kanban-Board, einem Dashboard, einem Datensatz und einer Galerie. Verfügbar für iOS und Android." width="720">

# Mitwirken

Bitte lies dazu den [Leitfaden für Beiträge](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Warum bauen wir das?

Die meisten Internetunternehmen setzen entweder auf Tabellenkalkulationen oder auf eine Datenbank, um ihre geschäftlichen Anforderungen zu lösen. Mehr als eine Milliarde Menschen arbeiten jeden Tag gemeinsam in Tabellenkalkulationen. Mit Datenbanken, die beim Rechnen weitaus leistungsfähigere Werkzeuge sind, arbeiten wir jedoch längst nicht so schnell. Versuche, das mit SaaS-Angeboten zu lösen, brachten miserable Zugriffskontrollen, Vendor-Lock-in, Daten-Lock-in, abrupte Preisänderungen und vor allem eine gläserne Decke für das, was in Zukunft möglich ist.

# Unsere Mission

Unsere Mission ist es, die leistungsfähigste No-Code-Oberfläche für Datenbanken bereitzustellen, zugänglich für jedes Internetunternehmen auf der Welt. Indem wir diese Möglichkeit im Rahmen eines fairen und nachhaltigen Modells breit verfügbar machen, wollen wir den Zugang zu leistungsstarken Computing-Werkzeugen demokratisieren und mehr als einer Milliarde Menschen ermöglichen, im Internet radikal neue Fähigkeiten zum Tüfteln und Bauen zu entwickeln.

# Lizenz

<p>
Dieses Projekt steht unter der <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Mitwirkende

Vielen Dank für eure Beiträge! Wir schätzen jeden Beitrag aus der Community.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
