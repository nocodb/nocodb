<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=chinese">
    <img src="../assets/banner.png" alt="NocoDB：构建支撑业务运转的软件。数据库、内部应用、自动化与 AI 智能体。">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
集数据库、内部应用、自动化与 AI 智能体于一体的无代码平台。<br>
既可使用我们的云服务，也可部署在你自己的服务器上。
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=chinese"><b>官网</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=chinese"><b>社区</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=chinese"><b>文档</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>其他语言 »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="NocoDB 中的销售 CRM Base，正以网格视图展示商机">
</picture>

# NocoDB 是什么？

大多数内部工具最初都只是一张电子表格，用着用着就不够用了。NocoDB 让团队一层一层地搭建出它的替代品：

- **数据库。** 从一张表开始，与其他表建立关联，再用网格、看板、日历、画廊或表单等视图查看同一批记录。变的是视图，数据始终如一。
- **内部应用。** 在数据表之上为实际使用者搭建页面和仪表盘，图表直接读取实时记录。
- **自动化。** 由你决定每条记录该如何流转：Webhook、工作流和脚本替你处理繁琐的重复劳动。
- **AI。** 用自然语言描述需求，NocoAI 就会为你创建数据表、工作流和仪表盘，执行任何破坏性操作前都会先征得你的同意。你自己的智能体也能通过内置的 MCP 服务器访问同一份数据。

已经在用 PostgreSQL 或 MySQL？无需导入：直接连接数据库，在真实的表上构建。它依然是唯一的数据源。

GitHub 上 65k Star，深受 40,000+ 家企业信赖。

# 加入我们的社区

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# 安装

想免安装体验 NocoDB，可以[在 NocoDB Cloud 上免费开始使用](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=chinese)。

## 一条命令，部署到你的服务器

Auto-upstall 可在 Linux 服务器上完成面向生产环境的 NocoDB 部署。如果尚未安装 Docker，它会自动安装，并生成一套包含 PostgreSQL 和 Redis 的 Docker Compose 配置。

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

这条命令无需任何交互，直接在 8080 端口启动 NocoDB。如需在自己的域名上启用 HTTPS，并使用可自动续期的 Let's Encrypt 证书：

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

去掉 `--quick`，安装程序会询问域名，以及是使用内置的 PostgreSQL 和 Redis 还是你已有的实例。之后再次运行同一条命令即可升级。脚本及其全部参数见 [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall)，适用于托管数据库、自定义证书和私有 CA 的现成 Compose 文件见 [docker-compose/examples](../../../docker-compose/examples)。

## 使用 Docker 和 SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## 使用 Docker 和 PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## 其他方式

更多安装方式请参阅[我们的文档](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=chinese)

> 在本地运行时，可通过以下地址访问 NocoDB：[http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# 截图

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="看板"></picture><br><b>看板</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="日历"></picture><br><b>日历</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="画廊"></picture><br><b>画廊</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="表单"></picture><br><b>表单</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="仪表盘"></picture><br><b>仪表盘</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="甘特图"></picture><br><b>甘特图</b></td>
  </tr>
</table>

# 功能特性

### 数据库

- **视图。** 网格、画廊、表单、看板、日历、地图、列表、时间线和甘特图，每个视图都有独立的筛选、排序、分组和隐藏字段设置。可以锁定视图，也可以公开分享并按需设置密码。
- **字段类型。** 文本、长文本与富文本、数字、货币、百分比、时长、评分、日期、单选与多选、附件、用户、复选框、邮箱、电话、URL、JSON、条形码和二维码。
- **关联。** 跨表关联记录，再通过查找（Lookup）引用字段值，并用汇总（Rollup）和公式进行统计。
- **计算字段。** 配有丰富函数库的公式、可打开 URL 或触发 Webhook 的按钮，以及每条记录的创建时间和最后修改时间。
- **表格式编辑。** 复制粘贴单元格区域、拖拽填充、批量更新多条记录、撤销与重做，每一列底部还能查看汇总。
- **表单。** 分享表单来收集记录，通过链接预填内容，或切换到问卷模式，一次只问一个问题。
- **角色。** 所有者、创建者、编辑者、评论者和查看者，可按 Base 分别设置。
- **协作。** 记录评论、可追溯谁改了什么的变更历史，以及通知。
- **分享。** 通过公开链接分享整个 Base 或单个视图，任何视图都可以下载为 CSV 或 Excel。
- **导入。** 从 Airtable、CSV、Excel 或 JSON 导入数据。
- **结构工具。** 涵盖所有数据表的关系图，以及数据表和 Base 的一键复制。
- **日常体验。** 在视图内搜索，用命令面板快速跳转到任何位置，支持浅色与深色模式和 40 种语言。

### 内部应用

- **界面。** 在数据表之上为每个使用它们的团队搭建页面，并决定谁能看到什么。
- **仪表盘。** 数字卡片以及柱状图、折线图、饼图和环形图，直接读取实时记录。
- **文档。** 文档就写在它所描述的数据表旁边。

### 你自己的数据库

- 将 PostgreSQL、MySQL、SQL Server 或 Oracle 作为数据源接入，直接操作其中的实时数据表，与 NocoDB 托管的表并肩使用。

### 自动化与集成

- **工作流和脚本。** 无需写代码即可串联触发器与动作，需要更多掌控时再编写脚本。
- **Webhook**：在记录新增、更新和删除时触发。
- **聊天：** Slack、Discord、Mattermost、Microsoft Teams、Twilio 和 WhatsApp。
- **邮件：** SMTP、AWS SES 和 MailerSend。
- **存储：** AWS S3、Google Cloud Storage、MinIO、Cloudflare R2、Backblaze B2 以及其他兼容 S3 的服务。

### API 与 AI 智能体

- **NocoAI。** 用自然语言描述需求，它就会为你创建数据表、工作流和仪表盘，执行任何破坏性操作前都会先征得你的同意。
- **MCP 服务器**：让 Claude、Cursor 等 AI 智能体可以读写你的 Base。
- **REST API**：每张表都有，并附带自动生成的 Swagger 文档和 API 令牌。
- **NocoDB SDK**：支持 JavaScript 和 TypeScript。

### 安全与管理

- **权限。** 在角色之上提供表级、字段级和行级权限。
- **SSO 和审计日志。** 单点登录，以及记录谁做了什么的日志。

### 移动应用

NocoDB 现已登陆 [iOS](https://apps.apple.com/app/nocodb/id6845404260) 和 [Android](https://play.google.com/store/apps/details?id=com.nocodb.app)：所有视图和所有记录尽在掌中，NocoDB Cloud 和自有服务器均可使用。

<img src="../assets/mobile.png" alt="五部手机上的 NocoDB，分别显示日历、看板、仪表盘、记录和画廊。现已登陆 iOS 和 Android。" width="720">

# 参与贡献

请参阅[贡献指南](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md)。

# 我们为什么要做这件事？

大多数互联网企业都会借助电子表格或数据库来满足业务需求。每天有超过十亿人在电子表格上协作。然而，数据库在计算方面远比电子表格强大，我们在数据库上的协作效率却远远达不到同样的水平。用 SaaS 产品来解决这个问题的种种尝试，换来的却是糟糕的访问控制、厂商锁定、数据锁定、突如其来的价格调整，以及最要命的一点：为未来的可能性设下了一层看不见的天花板。

# 我们的使命

我们的使命是为数据库提供最强大的无代码界面，让全世界每一家互联网企业都能用上。我们希望以公平且可持续的模式让这一能力得到广泛普及，从而让强大的计算工具不再是少数人的专利，并帮助超过十亿人在互联网上获得大胆探索与动手创造的能力。

# 许可证

<p>
本项目基于 <a href="../../../LICENSE.md">Sustainable Use License</a> 授权。
</p>

# 贡献者

感谢你们的贡献！我们由衷感谢社区的每一份付出。

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
