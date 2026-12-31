<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=portuguese">
    <img src="../assets/banner.png" alt="NocoDB: crie o software que move o seu negócio. Bancos de dados, apps internos, automações e agentes de IA.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
A plataforma no-code para bancos de dados, apps internos, automações e agentes de IA.<br>
Use na nossa nuvem ou nos seus próprios servidores.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=portuguese"><b>Site</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=portuguese"><b>Comunidade</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=portuguese"><b>Documentação</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Outros idiomas »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="Uma base de CRM de vendas no NocoDB, aberta em uma visualização em grade de negócios">
</picture>

# O que é o NocoDB?

A maioria das ferramentas internas começa como uma planilha que ficou pequena demais. O NocoDB é onde as equipes constroem a substituta, uma camada de cada vez:

- **Um banco de dados.** Comece com uma tabela, vincule-a a outras e veja os mesmos registros como grade, quadro kanban, calendário, galeria ou formulário. Mude a visualização, não os dados.
- **Apps internos.** Coloque páginas e dashboards sobre as tabelas para as pessoas que as usam, com gráficos que leem os registros em tempo real.
- **Automações.** Defina o que acontece com cada registro: webhooks, workflows e scripts cuidam do trabalho repetitivo.
- **IA.** Descreva o que você precisa em linguagem simples e o NocoAI cria as tabelas, os workflows e os dashboards, pedindo confirmação antes de qualquer ação destrutiva. Seus próprios agentes acessam os mesmos dados pelo servidor MCP integrado.

Já usa PostgreSQL ou MySQL? Pule a importação: conecte o banco de dados e construa sobre as tabelas reais. Ele continua sendo a fonte da verdade.

65k estrelas no GitHub. A escolha de 40.000+ empresas.

# Junte-se à nossa comunidade

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Instalação

Para experimentar o NocoDB sem instalar nada, [comece grátis no NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=portuguese).

## Um comando, nos seus servidores

O Auto-upstall configura o NocoDB em um servidor Linux para uso em produção. Ele instala o Docker, se ainda não estiver presente, e gera uma stack Docker Compose com PostgreSQL e Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Isso inicia o NocoDB na porta 8080, sem fazer nenhuma pergunta. Para HTTPS no seu próprio domínio, com um certificado Let's Encrypt que se renova sozinho:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Sem o `--quick`, o instalador pergunta o domínio e se você quer usar o PostgreSQL e o Redis incluídos ou os que você já tem. Para atualizar, basta executar o comando de novo. O script e todas as suas flags estão em [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), e arquivos Compose prontos para bancos de dados gerenciados, certificados personalizados e CAs privadas estão em [docker-compose/examples](../../../docker-compose/examples).

## Docker com SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker com PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Outros métodos

Para conhecer outros métodos de instalação, consulte a [nossa documentação](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=portuguese)

> Ao executar localmente, acesse o NocoDB em: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Capturas de tela

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Calendário"></picture><br><b>Calendário</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Galeria"></picture><br><b>Galeria</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Formulário"></picture><br><b>Formulário</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Dashboard"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Recursos

### Banco de dados

- **Visualizações.** Grade, galeria, formulário, kanban, calendário, mapa, lista, linha do tempo e Gantt, cada uma com seus próprios filtros, ordenações, agrupamentos e campos ocultos. Bloqueie uma visualização ou compartilhe-a publicamente, com senha opcional.
- **Tipos de campo.** Texto, texto longo e texto formatado, números, moeda, porcentagem, duração, avaliação, datas, seleção única e múltipla, anexos, usuários, caixa de seleção, e-mail, telefone, URL, JSON, código de barras e QR code.
- **Relacionamentos.** Vincule registros entre tabelas, traga valores com lookups e resuma-os com rollups e fórmulas.
- **Campos calculados.** Fórmulas com uma biblioteca de funções, botões que abrem uma URL ou disparam um webhook, e data e hora de criação e de última modificação em cada registro.
- **Edição como em planilha.** Copie e cole intervalos, arraste para preencher, atualize vários registros de uma vez, desfaça e refaça, e veja os totais no rodapé de cada coluna.
- **Formulários.** Compartilhe um formulário para coletar registros, preencha-o previamente a partir de um link ou mude para o modo pesquisa para fazer uma pergunta de cada vez.
- **Papéis.** Proprietário, criador, editor, comentarista e leitor, definidos por base.
- **Colaboração.** Comentários nos registros, histórico de quem alterou o quê e notificações.
- **Compartilhamento.** Compartilhe uma base inteira ou uma única visualização com um link público, e baixe qualquer visualização em CSV ou Excel.
- **Importação.** Traga dados do Airtable, de CSV, Excel ou JSON.
- **Ferramentas de esquema.** Um diagrama de relacionamentos de todas as tabelas, e duplicação de tabelas e bases com um clique.
- **Conforto no dia a dia.** Pesquise dentro de uma visualização, vá a qualquer lugar com a paleta de comandos e trabalhe no modo claro ou escuro, em 40 idiomas.

### Apps internos

- **Interfaces.** Crie páginas sobre as suas tabelas para cada equipe que as usa, e escolha quem vê o quê.
- **Dashboards.** Cartões de números e gráficos de barras, de linhas, de pizza e de rosca que leem os seus registros em tempo real.
- **Documentos.** Escreva documentos lado a lado com as tabelas que eles descrevem.

### Seu próprio banco de dados

- Conecte o PostgreSQL, o MySQL, o SQL Server ou o Oracle como fonte de dados e trabalhe nas tabelas reais, lado a lado com as que o NocoDB gerencia.

### Automações e integrações

- **Workflows e scripts.** Encadeie gatilhos e ações sem código, ou escreva um script quando precisar de mais controle.
- **Webhooks** na criação, atualização e exclusão de registros.
- **Chat:** Slack, Discord, Mattermost, Microsoft Teams, Twilio e WhatsApp.
- **E-mail:** SMTP, AWS SES e MailerSend.
- **Armazenamento:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2 e outros serviços compatíveis com S3.

### APIs e agentes de IA

- **NocoAI.** Descreva o que você precisa em linguagem simples e ele cria as tabelas, os workflows e os dashboards, pedindo confirmação antes de qualquer ação destrutiva.
- **Servidor MCP** para que o Claude, o Cursor e outros agentes de IA possam ler e escrever nas suas bases.
- **APIs REST** para todas as tabelas, com documentação Swagger gerada automaticamente e tokens de API.
- **NocoDB SDK** para JavaScript e TypeScript.

### Segurança e administração

- **Permissões.** Permissões por tabela, campo e linha, além dos papéis.
- **SSO e logs de auditoria.** Login único, e um registro de quem fez o quê.

### Apps para celular

O NocoDB está disponível para [iOS](https://apps.apple.com/app/nocodb/id6845404260) e [Android](https://play.google.com/store/apps/details?id=com.nocodb.app): todas as visualizações e todos os registros no seu bolso, no NocoDB Cloud ou no seu próprio servidor.

<img src="../assets/mobile.png" alt="NocoDB em cinco celulares, mostrando um calendário, um quadro kanban, um dashboard, um registro e uma galeria. Disponível para iOS e Android." width="720">

# Como contribuir

Consulte o [Guia de contribuição](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Por que estamos construindo isso?

A maioria dos negócios na internet recorre a uma planilha ou a um banco de dados para resolver as necessidades do dia a dia. Planilhas são usadas de forma colaborativa por mais de um bilhão de pessoas todos os dias. No entanto, estamos muito longe de trabalhar com a mesma agilidade em bancos de dados, que são ferramentas muito mais poderosas quando o assunto é computação. As tentativas de resolver isso com ofertas de SaaS resultaram em controles de acesso péssimos, dependência do fornecedor, dados aprisionados, mudanças bruscas de preço e, o mais importante, um teto de vidro para o que será possível no futuro.

# Nossa missão

Nossa missão é oferecer a interface no-code mais poderosa para bancos de dados, acessível a todos os negócios na internet, no mundo inteiro. Ao tornar essa capacidade amplamente disponível em um modelo justo e sustentável, queremos democratizar o acesso a ferramentas poderosas de computação e permitir que mais de um bilhão de pessoas desenvolvam habilidades radicais de experimentar e construir na internet.

# Licença

<p>
Este projeto é licenciado sob a <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Contribuidores

Obrigado pelas suas contribuições! Somos gratos por todas as contribuições da comunidade.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
