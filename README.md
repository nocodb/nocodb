<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=root">
    <img src="markdown/readme/assets/banner.png" alt="NocoDB: build the software your business runs on. Databases, internal apps, automations and AI agents.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
The no-code platform for databases, internal apps, automations and AI agents.<br>
Run it in our cloud or on your own servers.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=root"><b>Website</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=root"><b>Community</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=root"><b>Documentation</b></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="markdown/readme/assets/grid-dark.webp">
  <img src="markdown/readme/assets/grid.webp" alt="A sales CRM base in NocoDB, open on a grid view of deals">
</picture>

<div align="center">

[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263434-75fe793d-42af-49e4-b964-d70920e41655.png">](markdown/readme/languages/chinese.md)
[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263474-787d71e7-3a87-42a8-92a8-be1d1f55413d.png">](markdown/readme/languages/french.md)
[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263531-fae58600-6616-4b43-95a0-5891019dd35d.png">](markdown/readme/languages/german.md)
[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263589-3dbeda9a-0d2e-4bbd-b1fc-691404bb74fb.png">](markdown/readme/languages/spanish.md)
[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263669-f567196a-d4e8-4143-a80a-93d3be32ba90.png">](markdown/readme/languages/portuguese.md)
[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263707-ba4e04a4-268a-4626-91b8-048e572fd9f6.png">](markdown/readme/languages/italian.md)
[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263770-38e3e79d-11d4-472e-ac27-ae0f17cf65c4.png">](markdown/readme/languages/japanese.md)
[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263822-28fce9de-915a-44dc-962d-7a61d340e91d.png">](markdown/readme/languages/korean.md)
[<img height="38" src="https://user-images.githubusercontent.com/61551451/135263888-151d4ad1-7084-4943-97c9-56f28cd40b80.png">](markdown/readme/languages/russian.md)
[<img height="38" alt="Bengali translation" src="">](markdown/readme/languages/bengali.md)

</div>

<p align="center"><a href="markdown/readme/languages/README.md"><b>See other languages »</b></a></p>

<img src="https://static.scarf.sh/a.png?x-pxid=c12a77cc-855e-4602-8a0f-614b2d0da56a" />

# What is NocoDB?

Most internal tools start as a spreadsheet somebody outgrew. NocoDB is where teams build the replacement, one layer at a time:

- **A database.** Start with a table, link it to others, and look at the same records as a grid, kanban board, calendar, gallery or form. Change the view, not the data.
- **Internal apps.** Put pages and dashboards on top of the tables for the people who use them, with charts that read live from the records.
- **Automations.** Decide what happens to each record: webhooks, workflows and scripts take care of the busywork.
- **AI.** Describe what you need in plain words and NocoAI builds the tables, workflows and dashboards, asking before anything destructive. Your own agents reach the same data through the built-in MCP server.

Already run PostgreSQL or MySQL? Skip the import: connect the database and build on the real tables. It stays the source of truth.

65k stars on GitHub. Trusted by 40,000+ companies.

# Join Our Community

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Installation

To try NocoDB without installing anything, [start for free on NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=root).

## One command, your servers

Auto-upstall sets up NocoDB on a Linux server for production use. It installs Docker if it is missing and generates a Docker Compose stack with PostgreSQL and Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

That starts NocoDB on port 8080 with no questions asked. For HTTPS on your own domain, with a Let's Encrypt certificate that renews itself:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Leave out `--quick` and the installer asks for a domain and whether to use the bundled PostgreSQL and Redis or ones you already run. Run the command again later to upgrade. The script and all of its flags are in [docker-compose/1_Auto_Upstall](docker-compose/1_Auto_Upstall), and ready-made Compose files for managed databases, custom certificates and private CAs are in [docker-compose/examples](docker-compose/examples).

## Docker with SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker with PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Other Methods

> Prebuilt binaries are no longer published. The `get.nocodb.com` download links have been discontinued; please use one of the Docker based methods above instead.

For more installation methods such as Docker Compose, Kubernetes and Helm, please refer to [our docs](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=root)

> When running locally access nocodb by visiting: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Screenshots

<table>
  <tr>
    <td width="50%"><picture> <source media="(prefers-color-scheme: dark)" srcset="markdown/readme/assets/kanban-dark.webp"> <img src="markdown/readme/assets/kanban.webp" alt="Kanban view of a sales pipeline"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture> <source media="(prefers-color-scheme: dark)" srcset="markdown/readme/assets/calendar-dark.webp"> <img src="markdown/readme/assets/calendar.webp" alt="Calendar view of close dates"></picture><br><b>Calendar</b></td>
  </tr>
  <tr>
    <td width="50%"><picture> <source media="(prefers-color-scheme: dark)" srcset="markdown/readme/assets/gallery-dark.webp"> <img src="markdown/readme/assets/gallery.webp" alt="Gallery view"></picture><br><b>Gallery</b></td>
    <td width="50%"><picture> <source media="(prefers-color-scheme: dark)" srcset="markdown/readme/assets/form-dark.webp"> <img src="markdown/readme/assets/form.webp" alt="Form view for collecting new records"></picture><br><b>Form</b></td>
  </tr>
  <tr>
    <td width="50%"><picture> <source media="(prefers-color-scheme: dark)" srcset="markdown/readme/assets/dashboard-dark.webp"> <img src="markdown/readme/assets/dashboard.webp" alt="Dashboard with number tiles, bar chart and donut chart"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture> <source media="(prefers-color-scheme: dark)" srcset="markdown/readme/assets/gantt-dark.webp"> <img src="markdown/readme/assets/gantt.webp" alt="Gantt view of a project plan"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Features

### Database

- **Views.** Grid, gallery, form, kanban, calendar, map, list, timeline and Gantt, each with its own filters, sorts, grouping and hidden fields. Lock a view, or share it publicly with an optional password.
- **Field types.** Text, long and rich text, numbers, currency, percent, duration, rating, dates, single and multi select, attachments, users, checkbox, email, phone, URL, JSON, barcode and QR code.
- **Relations.** Link records across tables, then pull values through with lookups and summarise them with rollups and formulas.
- **Computed fields.** Formulas with a library of functions, buttons that open a URL or fire a webhook, and created and last-modified stamps on every record.
- **Spreadsheet editing.** Copy and paste ranges, drag to fill, update many records at once, undo and redo, and see totals at the foot of every column.
- **Forms.** Share a form to collect records, prefill it from a link, or switch to survey mode to ask one question at a time.
- **Roles.** Owner, creator, editor, commenter and viewer, set per base.
- **Collaboration.** Comments on records, a history of who changed what, and notifications.
- **Sharing.** Share a whole base or a single view with a public link, and download any view as CSV or Excel.
- **Import.** Bring data in from Airtable, CSV, Excel or JSON.
- **Schema tools.** A relationship diagram of every table, and one-click duplication of tables and bases.
- **Everyday comfort.** Search within a view, jump anywhere with the command palette, and work in light or dark mode in 40 languages.

### Internal apps

- **Interfaces.** Build pages on top of your tables for each team that uses them, and choose who sees what.
- **Dashboards.** Number tiles and bar, line, pie and donut charts that read live from your records.
- **Docs.** Write documents alongside the tables they describe.

### Your own database

- Connect PostgreSQL, MySQL, SQL Server or Oracle as a data source and work on the live tables alongside the ones NocoDB manages.

### Automations and integrations

- **Workflows and scripts.** Chain triggers and actions without code, or write a script when you need more control.
- **Webhooks** on record insert, update and delete.
- **Chat:** Slack, Discord, Mattermost, Microsoft Teams, Twilio and WhatsApp.
- **Email:** SMTP, AWS SES and MailerSend.
- **Storage:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 and other S3-compatible services.

### APIs and AI agents

- **NocoAI.** Describe what you need in plain words and it builds the tables, workflows and dashboards, asking before anything destructive.
- **MCP server** so Claude, Cursor and other AI agents can read and write your bases.
- **REST APIs** for every table, with generated Swagger documentation and API tokens.
- **NocoDB SDK** for JavaScript and TypeScript.

### Security and administration

- **Permissions.** Table, field and row-level permissions on top of roles.
- **SSO and audit logs.** Single sign-on, and a log of who did what.

### Mobile apps

NocoDB is available on [iOS](https://apps.apple.com/app/nocodb/id6845404260) and [Android](https://play.google.com/store/apps/details?id=com.nocodb.app): every view and every record in your pocket, on NocoDB Cloud or your own server.

<img src="markdown/readme/assets/mobile.png" alt="NocoDB on five phones, showing a calendar, a kanban board, a dashboard, a record and a gallery. Available on iOS and Android." width="720">

# Contributing

Please refer to [Contribution Guide](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Why are we building this?

Most internet businesses equip themselves with either spreadsheet or a database to solve their business needs. Spreadsheets are used by Billion+ humans collaboratively every single day. However, we are way off working at similar speeds on databases which are way more powerful tools when it comes to computing. Attempts to solve this with SaaS offerings have meant horrible access controls, vendor lock-in, data lock-in, abrupt price changes & most importantly a glass ceiling on what's possible in the future.

# Our Mission

Our mission is to provide the most powerful no-code interface for databases, accessible to every internet business across the world. By making this capability broadly available under a fair and sustainable model, we aim to democratise access to powerful computing tools and enable a billion-plus people to develop radical tinkering and building abilities on the internet.

# License

<p>
This project is licensed under <a href="./LICENSE.md">Sustainable Use License</a>.
</p>

# Contributors

Thank you for your contributions! We appreciate all the contributions from the community.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
