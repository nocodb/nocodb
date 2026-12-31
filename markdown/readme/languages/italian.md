<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=italian">
    <img src="../assets/banner.png" alt="NocoDB: crea il software su cui si regge la tua azienda. Database, app interne, automazioni e agenti AI.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
La piattaforma no-code per database, app interne, automazioni e agenti AI.<br>
Nel nostro cloud o sui tuoi server.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=italian"><b>Sito web</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=italian"><b>Community</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=italian"><b>Documentazione</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Altre lingue »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="Una base CRM per le vendite in NocoDB, aperta su una vista griglia delle trattative">
</picture>

# Che cos'è NocoDB?

La maggior parte degli strumenti interni nasce da un foglio di calcolo diventato troppo stretto. NocoDB è il posto in cui i team costruiscono ciò che lo sostituisce, uno strato alla volta:

- **Un database.** Parti da una tabella, collegala alle altre e guarda gli stessi record come griglia, bacheca kanban, calendario, galleria o modulo. Cambi la vista, non i dati.
- **App interne.** Aggiungi sopra le tabelle pagine e dashboard pensate per chi le usa, con grafici che leggono i record in tempo reale.
- **Automazioni.** Decidi cosa succede a ogni record: webhook, workflow e script si occupano del lavoro ripetitivo.
- **AI.** Descrivi a parole tue ciò che ti serve e NocoAI crea tabelle, workflow e dashboard, chiedendoti conferma prima di qualsiasi operazione distruttiva. I tuoi agenti accedono agli stessi dati tramite il server MCP integrato.

Usi già PostgreSQL o MySQL? Salta l'importazione: collega il database e lavora sulle tabelle reali. Resta lui la fonte di verità.

65k stelle su GitHub. Scelto da oltre 40.000 aziende.

# Unisciti alla nostra community

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Installazione

Per provare NocoDB senza installare nulla, [inizia gratis su NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=italian).

## Un comando, i tuoi server

Auto-upstall configura NocoDB su un server Linux per l'uso in produzione. Installa Docker se manca e genera uno stack Docker Compose con PostgreSQL e Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Così NocoDB parte sulla porta 8080 senza farti alcuna domanda. Per avere HTTPS sul tuo dominio, con un certificato Let's Encrypt che si rinnova da solo:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Senza `--quick`, l'installer ti chiede un dominio e se preferisci usare le istanze di PostgreSQL e Redis incluse oppure quelle che gestisci già. Riesegui il comando in un secondo momento per aggiornare. Lo script e tutte le sue opzioni si trovano in [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), mentre in [docker-compose/examples](../../../docker-compose/examples) trovi file Compose pronti all'uso per database gestiti, certificati personalizzati e CA private.

## Docker con SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker con PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Altri metodi

Per altri metodi di installazione, consulta [la nostra documentazione](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=italian)

> In locale, accedi a NocoDB all'indirizzo: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Screenshot

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Calendario"></picture><br><b>Calendario</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Galleria"></picture><br><b>Galleria</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Modulo"></picture><br><b>Modulo</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Dashboard"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Funzionalità

### Database

- **Viste.** Griglia, galleria, modulo, kanban, calendario, mappa, elenco, timeline e Gantt, ognuna con i propri filtri, ordinamenti, raggruppamenti e campi nascosti. Blocca una vista o condividila pubblicamente, se vuoi con una password.
- **Tipi di campo.** Testo, testo lungo e rich text, numeri, valuta, percentuale, durata, valutazione, date, selezione singola e multipla, allegati, utenti, casella di controllo, email, telefono, URL, JSON, codice a barre e codice QR.
- **Relazioni.** Collega i record tra le tabelle, poi recuperane i valori con i lookup e riepilogali con rollup e formule.
- **Campi calcolati.** Formule con una libreria di funzioni, pulsanti che aprono un URL o attivano un webhook, e data e ora di creazione e di ultima modifica su ogni record.
- **Modifica come in un foglio di calcolo.** Copia e incolla intervalli, trascina per riempire, aggiorna molti record in una volta, annulla e ripristina, e guarda i totali in fondo a ogni colonna.
- **Moduli.** Condividi un modulo per raccogliere record, precompilalo da un link oppure passa alla modalità sondaggio per fare una domanda alla volta.
- **Ruoli.** Proprietario, creatore, editor, commentatore e visualizzatore, impostati per ogni base.
- **Collaborazione.** Commenti sui record, una cronologia di chi ha modificato cosa e notifiche.
- **Condivisione.** Condividi un'intera base o una singola vista con un link pubblico, e scarica qualsiasi vista in formato CSV o Excel.
- **Importazione.** Porta dentro i tuoi dati da Airtable, CSV, Excel o JSON.
- **Strumenti per lo schema.** Un diagramma delle relazioni tra tutte le tabelle, e la duplicazione di tabelle e basi con un clic.
- **Comodità di ogni giorno.** Cerca all'interno di una vista, raggiungi qualsiasi punto con la palette dei comandi e lavora in modalità chiara o scura, in 40 lingue.

### App interne

- **Interfacce.** Crea sopra le tue tabelle pagine per ogni team che le usa, e scegli chi vede cosa.
- **Dashboard.** Riquadri numerici e grafici a barre, a linee, a torta e ad anello che leggono i tuoi record in tempo reale.
- **Documenti.** Scrivi documenti accanto alle tabelle che descrivono.

### Il tuo database

- Collega PostgreSQL, MySQL, SQL Server o Oracle come origine dati e lavora sulle tabelle reali accanto a quelle gestite da NocoDB.

### Automazioni e integrazioni

- **Workflow e script.** Concatena trigger e azioni senza codice, oppure scrivi uno script quando ti serve più controllo.
- **Webhook** all'inserimento, alla modifica e all'eliminazione dei record.
- **Chat:** Slack, Discord, Mattermost, Microsoft Teams, Twilio e WhatsApp.
- **Email:** SMTP, AWS SES e MailerSend.
- **Storage:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 e altri servizi compatibili con S3.

### API e agenti AI

- **NocoAI.** Descrivi a parole tue ciò che ti serve e lui crea tabelle, workflow e dashboard, chiedendoti conferma prima di qualsiasi operazione distruttiva.
- **Server MCP** per permettere a Claude, Cursor e altri agenti AI di leggere e scrivere nelle tue basi.
- **API REST** per ogni tabella, con documentazione Swagger generata automaticamente e token API.
- **NocoDB SDK** per JavaScript e TypeScript.

### Sicurezza e amministrazione

- **Permessi.** Permessi a livello di tabella, campo e riga, in aggiunta ai ruoli.
- **SSO e log di audit.** Single sign-on, e un registro di chi ha fatto cosa.

### App mobile

NocoDB è disponibile su [iOS](https://apps.apple.com/app/nocodb/id6845404260) e [Android](https://play.google.com/store/apps/details?id=com.nocodb.app): ogni vista e ogni record sempre in tasca, su NocoDB Cloud o sul tuo server.

<img src="../assets/mobile.png" alt="NocoDB su cinque smartphone, con un calendario, una bacheca kanban, una griglia, una dashboard e una galleria. Disponibile su iOS e Android." width="720">

# Come contribuire

Consulta la [guida per i contributi](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Perché stiamo costruendo tutto questo?

La maggior parte delle aziende che operano su internet si affida a un foglio di calcolo o a un database per rispondere alle proprie esigenze di business. Più di un miliardo di persone collabora ogni giorno sui fogli di calcolo. Eppure siamo ben lontani dal lavorare con la stessa rapidità sui database, che sono strumenti di gran lunga più potenti in termini di capacità di calcolo. I tentativi di risolvere il problema con soluzioni SaaS hanno portato controlli di accesso pessimi, vendor lock-in, dati in ostaggio, bruschi cambi di prezzo e, soprattutto, un soffitto di cristallo su ciò che sarà possibile in futuro.

# La nostra missione

La nostra missione è offrire la più potente interfaccia no-code per i database, accessibile a ogni azienda che opera su internet, in tutto il mondo. Rendendo questa capacità ampiamente disponibile con un modello equo e sostenibile, vogliamo democratizzare l'accesso a strumenti informatici potenti e permettere a più di un miliardo di persone di sviluppare una capacità radicalmente nuova di sperimentare e costruire su internet.

# Licenza

<p>
Questo progetto è distribuito con licenza <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Contributori

Grazie per i vostri contributi! Apprezziamo ogni contributo della community.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
