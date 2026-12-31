<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=spanish">
    <img src="../assets/banner.png" alt="NocoDB: crea el software con el que funciona tu empresa. Bases de datos, aplicaciones internas, automatizaciones y agentes de IA.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
La plataforma no-code para bases de datos, aplicaciones internas, automatizaciones y agentes de IA.<br>
En nuestra nube o en tus propios servidores.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=spanish"><b>Sitio web</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=spanish"><b>Comunidad</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=spanish"><b>Documentación</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Otros idiomas »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="Una base de CRM de ventas en NocoDB, abierta en una vista de cuadrícula de oportunidades">
</picture>

# ¿Qué es NocoDB?

La mayoría de las herramientas internas nacen como una hoja de cálculo que a alguien se le quedó pequeña. NocoDB es donde los equipos construyen lo que la sustituye, capa a capa:

- **Una base de datos.** Empieza con una tabla, enlázala con otras y consulta los mismos registros como cuadrícula, tablero kanban, calendario, galería o formulario. Cambia la vista, no los datos.
- **Aplicaciones internas.** Añade sobre las tablas páginas y dashboards pensados para quienes las usan, con gráficos que se alimentan en tiempo real de los registros.
- **Automatizaciones.** Decide qué ocurre con cada registro: los webhooks, los flujos de trabajo y los scripts se encargan de las tareas tediosas.
- **IA.** Describe lo que necesitas con tus propias palabras y NocoAI crea las tablas, los flujos de trabajo y los dashboards, y te pregunta antes de hacer nada destructivo. Tus propios agentes acceden a los mismos datos a través del servidor MCP integrado.

¿Ya usas PostgreSQL o MySQL? Ahórrate la importación: conecta la base de datos y trabaja sobre las tablas reales. Sigue siendo la fuente de verdad.

65k estrellas en GitHub. Más de 40.000 empresas confían en nosotros.

# Únete a nuestra comunidad

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Instalación

Para probar NocoDB sin instalar nada, [empieza gratis en NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=spanish).

## Un comando, tus servidores

Auto-upstall deja NocoDB listo para producción en un servidor Linux. Instala Docker si no está presente y genera un stack de Docker Compose con PostgreSQL y Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Con esto NocoDB arranca en el puerto 8080 sin hacerte ninguna pregunta. Para tener HTTPS en tu propio dominio, con un certificado de Let's Encrypt que se renueva solo:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Si omites `--quick`, el instalador te pide un dominio y te pregunta si quieres usar las instancias de PostgreSQL y Redis incluidas o las que ya tienes en marcha. Vuelve a ejecutar el comando más adelante para actualizar. El script y todas sus opciones están en [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), y en [docker-compose/examples](../../../docker-compose/examples) encontrarás archivos Compose listos para usar con bases de datos gestionadas, certificados personalizados y CA privadas.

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

## Otros métodos

Para conocer más métodos de instalación, consulta [nuestra documentación](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=spanish)

> Si lo ejecutas en local, accede a NocoDB en: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Capturas de pantalla

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Calendario"></picture><br><b>Calendario</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Galería"></picture><br><b>Galería</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Formulario"></picture><br><b>Formulario</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Dashboard"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Funcionalidades

### Base de datos

- **Vistas.** Cuadrícula, galería, formulario, kanban, calendario, mapa, lista, cronología y Gantt, cada una con sus propios filtros, ordenaciones, agrupaciones y campos ocultos. Bloquea una vista o compártela públicamente, con contraseña si quieres.
- **Tipos de campo.** Texto, texto largo y texto enriquecido, números, moneda, porcentaje, duración, valoración, fechas, selección única y múltiple, archivos adjuntos, usuarios, casilla de verificación, correo electrónico, teléfono, URL, JSON, código de barras y código QR.
- **Relaciones.** Enlaza registros entre tablas, trae sus valores con lookups y resúmelos con rollups y fórmulas.
- **Campos calculados.** Fórmulas con una biblioteca de funciones, botones que abren una URL o lanzan un webhook, y marcas de creación y de última modificación en cada registro.
- **Edición como en una hoja de cálculo.** Copia y pega rangos, arrastra para rellenar, actualiza muchos registros a la vez, deshaz y rehaz, y consulta los totales al pie de cada columna.
- **Formularios.** Comparte un formulario para recoger registros, rellénalo de antemano desde un enlace o cambia al modo encuesta para hacer las preguntas de una en una.
- **Roles.** Propietario, creador, editor, comentarista y lector, definidos por base.
- **Colaboración.** Comentarios en los registros, un historial de quién cambió qué, y notificaciones.
- **Compartir.** Comparte una base entera o una sola vista con un enlace público, y descarga cualquier vista en CSV o Excel.
- **Importación.** Trae tus datos desde Airtable, CSV, Excel o JSON.
- **Herramientas de esquema.** Un diagrama de relaciones de todas las tablas, y duplicación de tablas y bases con un clic.
- **Comodidad en el día a día.** Busca dentro de una vista, ve a cualquier parte con la paleta de comandos y trabaja en modo claro u oscuro, en 40 idiomas.

### Aplicaciones internas

- **Interfaces.** Crea páginas sobre tus tablas para cada equipo que las usa, y elige quién ve qué.
- **Dashboards.** Tarjetas de cifras y gráficos de barras, de líneas, circulares y de anillo que se alimentan en tiempo real de tus registros.
- **Documentos.** Escribe documentos junto a las tablas que describen.

### Tu propia base de datos

- Conecta PostgreSQL, MySQL, SQL Server u Oracle como fuente de datos y trabaja sobre las tablas reales junto a las que gestiona NocoDB.

### Automatizaciones e integraciones

- **Flujos de trabajo y scripts.** Encadena disparadores y acciones sin código, o escribe un script cuando necesites más control.
- **Webhooks** al insertar, actualizar y eliminar registros.
- **Chat:** Slack, Discord, Mattermost, Microsoft Teams, Twilio y WhatsApp.
- **Correo electrónico:** SMTP, AWS SES y MailerSend.
- **Almacenamiento:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 y otros servicios compatibles con S3.

### API y agentes de IA

- **NocoAI.** Describe lo que necesitas con tus propias palabras y crea las tablas, los flujos de trabajo y los dashboards, y te pregunta antes de hacer nada destructivo.
- **Servidor MCP** para que Claude, Cursor y otros agentes de IA puedan leer y escribir en tus bases.
- **API REST** para cada tabla, con documentación Swagger generada automáticamente y tokens de API.
- **NocoDB SDK** para JavaScript y TypeScript.

### Seguridad y administración

- **Permisos.** Permisos a nivel de tabla, campo y fila, además de los roles.
- **SSO y registros de auditoría.** Inicio de sesión único, y un registro de quién hizo qué.

### Aplicaciones móviles

NocoDB está disponible en [iOS](https://apps.apple.com/app/nocodb/id6845404260) y [Android](https://play.google.com/store/apps/details?id=com.nocodb.app): todas las vistas y todos los registros en tu bolsillo, en NocoDB Cloud o en tu propio servidor.

<img src="../assets/mobile.png" alt="NocoDB en cinco teléfonos, con un calendario, un tablero kanban, una cuadrícula, un panel y una galería. Disponible en iOS y Android." width="720">

# Cómo contribuir

Consulta la [guía de contribución](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# ¿Por qué estamos construyendo esto?

La mayoría de los negocios de internet recurren a una hoja de cálculo o a una base de datos para resolver sus necesidades de negocio. Más de mil millones de personas colaboran a diario en hojas de cálculo. Sin embargo, estamos muy lejos de trabajar a una velocidad parecida con las bases de datos, que son herramientas mucho más potentes en cuanto a capacidad de cómputo. Los intentos de resolverlo con productos SaaS han traído controles de acceso pésimos, dependencia del proveedor, datos cautivos, cambios bruscos de precio y, sobre todo, un techo de cristal para lo que será posible en el futuro.

# Nuestra misión

Nuestra misión es ofrecer la interfaz no-code más potente para bases de datos, al alcance de cualquier negocio de internet en todo el mundo. Al poner esta capacidad a disposición de todos bajo un modelo justo y sostenible, queremos democratizar el acceso a herramientas informáticas potentes y hacer posible que más de mil millones de personas desarrollen una capacidad radicalmente nueva para experimentar y crear en internet.

# Licencia

<p>
Este proyecto se distribuye bajo la <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Colaboradores

¡Gracias por vuestras contribuciones! Agradecemos todas las aportaciones de la comunidad.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
