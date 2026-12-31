<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=french">
    <img src="../assets/banner.png" alt="NocoDB : créez les logiciels qui font tourner votre entreprise. Bases de données, applications internes, automatisations et agents IA.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
La plateforme no-code pour vos bases de données, applications internes, automatisations et agents IA.<br>
Dans notre cloud ou sur vos propres serveurs.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=french"><b>Site web</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=french"><b>Communauté</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=french"><b>Documentation</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Autres langues »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="Une base CRM commerciale dans NocoDB, ouverte sur une vue grille des opportunités">
</picture>

# Qu'est-ce que NocoDB ?

La plupart des outils internes naissent d'un tableur devenu trop étroit. NocoDB est l'endroit où les équipes construisent ce qui le remplace, une couche à la fois :

- **Une base de données.** Commencez par une table, reliez-la à d'autres et affichez les mêmes enregistrements sous forme de grille, de tableau kanban, de calendrier, de galerie ou de formulaire. Changez de vue, pas de données.
- **Des applications internes.** Ajoutez au-dessus des tables des pages et des tableaux de bord pensés pour ceux qui s'en servent, avec des graphiques alimentés en direct par les enregistrements.
- **Des automatisations.** Décidez de ce qui arrive à chaque enregistrement : webhooks, workflows et scripts se chargent des tâches répétitives.
- **L'IA.** Décrivez votre besoin en langage courant et NocoAI crée les tables, les workflows et les tableaux de bord, en vous demandant confirmation avant toute action destructive. Vos propres agents accèdent aux mêmes données grâce au serveur MCP intégré.

Vous utilisez déjà PostgreSQL ou MySQL ? Inutile d'importer quoi que ce soit : connectez votre base de données et travaillez directement sur les vraies tables. Elle reste la source de vérité.

65k étoiles sur GitHub. Plus de 40 000 entreprises nous font confiance.

# Rejoignez notre communauté

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Installation

Pour essayer NocoDB sans rien installer, [commencez gratuitement sur NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=french).

## Une commande, vos serveurs

Auto-upstall installe NocoDB sur un serveur Linux pour un usage en production. Il installe Docker s'il est absent et génère une stack Docker Compose avec PostgreSQL et Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

NocoDB démarre alors sur le port 8080, sans vous poser la moindre question. Pour du HTTPS sur votre propre domaine, avec un certificat Let's Encrypt qui se renouvelle tout seul :

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Sans `--quick`, l'installateur vous demande un domaine et si vous souhaitez utiliser les instances PostgreSQL et Redis fournies ou celles que vous exploitez déjà. Relancez la commande plus tard pour effectuer une mise à jour. Le script et toutes ses options se trouvent dans [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), et des fichiers Compose prêts à l'emploi pour les bases de données managées, les certificats personnalisés et les autorités de certification privées dans [docker-compose/examples](../../../docker-compose/examples).

## Docker avec SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker avec PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Autres méthodes

Pour découvrir d'autres méthodes d'installation, consultez [notre documentation](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=french)

> En local, accédez à NocoDB à l'adresse : [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Captures d'écran

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Calendrier"></picture><br><b>Calendrier</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Galerie"></picture><br><b>Galerie</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Formulaire"></picture><br><b>Formulaire</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Tableau de bord"></picture><br><b>Tableau de bord</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Fonctionnalités

### Base de données

- **Vues.** Grille, galerie, formulaire, kanban, calendrier, carte, liste, chronologie et Gantt, chacune avec ses propres filtres, tris, regroupements et champs masqués. Verrouillez une vue ou partagez-la publiquement, avec un mot de passe si besoin.
- **Types de champs.** Texte, texte long et texte enrichi, nombres, devise, pourcentage, durée, note, dates, sélection simple et multiple, pièces jointes, utilisateurs, case à cocher, e-mail, téléphone, URL, JSON, code-barres et QR code.
- **Relations.** Reliez des enregistrements d'une table à l'autre, puis récupérez leurs valeurs avec les lookups et synthétisez-les avec les rollups et les formules.
- **Champs calculés.** Des formules avec une bibliothèque de fonctions, des boutons qui ouvrent une URL ou déclenchent un webhook, et l'horodatage de création et de dernière modification sur chaque enregistrement.
- **Édition façon tableur.** Copiez-collez des plages, étirez pour recopier, modifiez de nombreux enregistrements d'un coup, annulez et rétablissez, et retrouvez les totaux au pied de chaque colonne.
- **Formulaires.** Partagez un formulaire pour collecter des enregistrements, préremplissez-le depuis un lien ou passez en mode enquête pour poser une question à la fois.
- **Rôles.** Propriétaire, créateur, éditeur, commentateur et lecteur, définis pour chaque base.
- **Collaboration.** Commentaires sur les enregistrements, historique de qui a modifié quoi, et notifications.
- **Partage.** Partagez une base entière ou une seule vue par lien public, et téléchargez n'importe quelle vue au format CSV ou Excel.
- **Import.** Importez vos données depuis Airtable, CSV, Excel ou JSON.
- **Outils de schéma.** Un diagramme des relations entre toutes les tables, et la duplication des tables et des bases en un clic.
- **Confort au quotidien.** Recherchez dans une vue, allez où vous voulez grâce à la palette de commandes, et travaillez en mode clair ou sombre, dans 40 langues.

### Applications internes

- **Interfaces.** Créez au-dessus de vos tables des pages pour chaque équipe qui s'en sert, et choisissez qui voit quoi.
- **Tableaux de bord.** Des indicateurs chiffrés et des graphiques en barres, en courbes, en secteurs et en anneau, alimentés en direct par vos enregistrements.
- **Documents.** Rédigez des documents aux côtés des tables qu'ils décrivent.

### Votre propre base de données

- Connectez PostgreSQL, MySQL, SQL Server ou Oracle comme source de données et travaillez sur les tables en production, aux côtés de celles que gère NocoDB.

### Automatisations et intégrations

- **Workflows et scripts.** Enchaînez déclencheurs et actions sans écrire de code, ou écrivez un script quand il vous faut plus de contrôle.
- **Webhooks** à la création, à la modification et à la suppression d'un enregistrement.
- **Messagerie :** Slack, Discord, Mattermost, Microsoft Teams, Twilio et WhatsApp.
- **E-mail :** SMTP, AWS SES et MailerSend.
- **Stockage :** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 et d'autres services compatibles S3.

### API et agents IA

- **NocoAI.** Décrivez votre besoin en langage courant et il crée les tables, les workflows et les tableaux de bord, en vous demandant confirmation avant toute action destructive.
- **Serveur MCP** pour que Claude, Cursor et d'autres agents IA puissent lire et modifier vos bases.
- **API REST** pour chaque table, avec une documentation Swagger générée automatiquement et des jetons d'API.
- **NocoDB SDK** pour JavaScript et TypeScript.

### Sécurité et administration

- **Permissions.** Des permissions au niveau des tables, des champs et des lignes, en complément des rôles.
- **SSO et journaux d'audit.** L'authentification unique, et un journal de qui a fait quoi.

### Applications mobiles

NocoDB est disponible sur [iOS](https://apps.apple.com/app/nocodb/id6845404260) et [Android](https://play.google.com/store/apps/details?id=com.nocodb.app) : toutes vos vues et tous vos enregistrements dans votre poche, sur NocoDB Cloud ou sur votre propre serveur.

<img src="../assets/mobile.png" alt="NocoDB sur cinq téléphones, affichant un calendrier, un tableau kanban, un tableau de bord, un enregistrement et une galerie. Disponible sur iOS et Android." width="720">

# Contribuer

Veuillez consulter le [guide de contribution](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Pourquoi construisons-nous NocoDB ?

La plupart des entreprises du web s'équipent d'un tableur ou d'une base de données pour répondre à leurs besoins métier. Plus d'un milliard de personnes collaborent chaque jour dans des tableurs. Pourtant, nous sommes encore très loin de travailler à la même vitesse sur les bases de données, des outils autrement plus puissants en matière de calcul. Les tentatives pour y remédier avec des offres SaaS se sont soldées par des contrôles d'accès déplorables, une dépendance vis-à-vis du fournisseur, des données captives, des changements de prix brutaux et, surtout, un plafond de verre sur ce qu'il sera possible de faire demain.

# Notre mission

Notre mission est de proposer l'interface no-code la plus puissante pour les bases de données, accessible à toutes les entreprises du web à travers le monde. En rendant cette capacité largement disponible dans le cadre d'un modèle équitable et durable, nous voulons démocratiser l'accès à des outils informatiques puissants et permettre à plus d'un milliard de personnes de développer une capacité radicalement nouvelle à expérimenter et à créer sur Internet.

# Licence

<p>
Ce projet est distribué sous la licence <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Contributeurs

Merci pour vos contributions ! Nous sommes reconnaissants de toutes les contributions de la communauté.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
