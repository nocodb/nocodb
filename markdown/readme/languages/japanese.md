<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=japanese">
    <img src="../assets/banner.png" alt="NocoDB：ビジネスを支えるソフトウェアを自分たちの手で。データベース、社内アプリ、自動化、AI エージェント。">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
データベース、社内アプリ、自動化、AI エージェントのためのノーコードプラットフォーム。<br>
クラウドでも、自社サーバーでも利用できます。
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=japanese"><b>ウェブサイト</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=japanese"><b>コミュニティ</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=japanese"><b>ドキュメント</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>他の言語 »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="NocoDB の営業 CRM ベース。商談をグリッドビューで表示している">
</picture>

# NocoDB とは？

社内ツールの多くは、手狭になったスプレッドシートから始まります。NocoDB は、その代わりとなる仕組みをチームが一層ずつ積み上げていける場所です。

- **データベース。** まずはテーブルを 1 つ作り、他のテーブルとリンクさせ、同じレコードをグリッド、カンバン、カレンダー、ギャラリー、フォームで表示できます。変わるのはビューだけで、データはそのままです。
- **社内アプリ。** テーブルの上に、実際に使う人のためのページやダッシュボードを構築できます。チャートはレコードをリアルタイムに反映します。
- **自動化。** レコードごとに何が起こるかを決めるだけ。Webhook、ワークフロー、スクリプトが面倒な定型作業を引き受けます。
- **AI。** やりたいことを普段の言葉で伝えれば、NocoAI がテーブル、ワークフロー、ダッシュボードを作成します。元に戻せない操作の前には必ず確認します。お使いのエージェントも、組み込みの MCP サーバー経由で同じデータにアクセスできます。

すでに PostgreSQL や MySQL を運用していますか？インポートは不要です。データベースを接続し、実際のテーブルの上にそのまま構築できます。信頼できる唯一の情報源であることは変わりません。

GitHub で 65k スター。40,000+ 社に信頼されています。

# コミュニティに参加する

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# インストール

何もインストールせずに NocoDB を試すなら、[NocoDB Cloud で無料で始められます](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=japanese)。

## コマンド 1 つで、自社サーバーに

Auto-upstall は、Linux サーバー上に本番運用向けの NocoDB をセットアップします。Docker がなければインストールし、PostgreSQL と Redis を含む Docker Compose スタックを生成します。

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

これだけで、何も質問されることなくポート 8080 で NocoDB が起動します。独自ドメインで HTTPS を有効にし、自動更新される Let's Encrypt 証明書を使う場合は次のとおりです。

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

`--quick` を外すと、インストーラーがドメインと、同梱の PostgreSQL と Redis を使うか既存のものを使うかを尋ねます。アップグレードするときは、同じコマンドをもう一度実行してください。スクリプトとすべてのフラグは [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall) に、マネージドデータベース、カスタム証明書、プライベート CA 向けのすぐに使える Compose ファイルは [docker-compose/examples](../../../docker-compose/examples) にあります。

## Docker と SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker と PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## その他の方法

その他のインストール方法については、[ドキュメント](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=japanese)をご覧ください

> ローカルで実行している場合は、次の URL から NocoDB にアクセスできます：[http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# スクリーンショット

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="カンバン"></picture><br><b>カンバン</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="カレンダー"></picture><br><b>カレンダー</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="ギャラリー"></picture><br><b>ギャラリー</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="フォーム"></picture><br><b>フォーム</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="ダッシュボード"></picture><br><b>ダッシュボード</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="ガントチャート"></picture><br><b>ガントチャート</b></td>
  </tr>
</table>

# 機能

### データベース

- **ビュー。** グリッド、ギャラリー、フォーム、カンバン、カレンダー、マップ、リスト、タイムライン、ガントチャート。ビューごとにフィルター、並べ替え、グループ化、非表示フィールドを設定できます。ビューをロックしたり、必要に応じてパスワードを付けて一般公開したりできます。
- **フィールドタイプ。** テキスト、ロングテキストとリッチテキスト、数値、通貨、パーセント、所要時間、評価、日付、単一選択と複数選択、添付ファイル、ユーザー、チェックボックス、メール、電話番号、URL、JSON、バーコード、QR コード。
- **リレーション。** テーブルをまたいでレコードをリンクし、ルックアップで値を参照し、ロールアップや数式で集計できます。
- **計算フィールド。** 豊富な関数を備えた数式、URL を開いたり Webhook を実行したりするボタン、すべてのレコードに付く作成日時と最終更新日時。
- **スプレッドシート感覚の編集。** 範囲のコピー＆ペースト、ドラッグでのフィル、複数レコードの一括更新、元に戻す・やり直しに対応し、各列の下部には集計が表示されます。
- **フォーム。** フォームを共有してレコードを集めたり、リンクから回答を事前入力したり、質問を 1 つずつ表示するアンケートモードに切り替えたりできます。
- **ロール。** オーナー、作成者、編集者、コメント投稿者、閲覧者をベースごとに設定できます。
- **コラボレーション。** レコードへのコメント、誰が何を変更したかの履歴、通知。
- **共有。** ベース全体や 1 つのビューを公開リンクで共有でき、どのビューも CSV や Excel としてダウンロードできます。
- **インポート。** Airtable、CSV、Excel、JSON からデータを取り込めます。
- **スキーマツール。** すべてのテーブルのリレーション図と、テーブルやベースのワンクリック複製。
- **毎日の使いやすさ。** ビュー内の検索、コマンドパレットでのすばやい移動、ライトモードとダークモード、40 言語に対応しています。

### 社内アプリ

- **インターフェース。** テーブルの上に、それを使うチームごとのページを構築し、誰に何を見せるかを決められます。
- **ダッシュボード。** 数値タイルと、棒・折れ線・円・ドーナツの各チャートが、レコードをリアルタイムに反映します。
- **ドキュメント。** テーブルと並べて、そのテーブルを説明するドキュメントを書けます。

### お手持ちのデータベース

- PostgreSQL、MySQL、SQL Server、Oracle をデータソースとして接続し、NocoDB が管理するテーブルと並べて、稼働中のテーブルをそのまま扱えます。

### 自動化と連携

- **ワークフローとスクリプト。** トリガーとアクションをコードなしでつなげられ、より細かく制御したいときはスクリプトを書けます。
- **Webhook**：レコードの追加、更新、削除時に実行されます。
- **チャット：** Slack、Discord、Mattermost、Microsoft Teams、Twilio、WhatsApp。
- **メール：** SMTP、AWS SES、MailerSend。
- **ストレージ：** AWS S3、Google Cloud Storage、MinIO、Cloudflare R2、Backblaze B2、その他の S3 互換サービス。

### API と AI エージェント

- **NocoAI。** やりたいことを普段の言葉で伝えれば、テーブル、ワークフロー、ダッシュボードを作成します。元に戻せない操作の前には必ず確認します。
- **MCP サーバー**：Claude、Cursor などの AI エージェントがベースを読み書きできます。
- **REST API**：すべてのテーブルで利用でき、自動生成される Swagger ドキュメントと API トークンが付属します。
- **NocoDB SDK**：JavaScript と TypeScript に対応。

### セキュリティと管理

- **権限。** ロールに加えて、テーブル・フィールド・行レベルの権限を設定できます。
- **SSO と監査ログ。** シングルサインオンと、誰が何をしたかの記録。

### モバイルアプリ

NocoDB は [iOS](https://apps.apple.com/app/nocodb/id6845404260) と [Android](https://play.google.com/store/apps/details?id=com.nocodb.app) で利用できます。すべてのビューとすべてのレコードをポケットの中に。NocoDB Cloud でも自社サーバーでも使えます。

<img src="../assets/mobile.png" alt="5 台のスマートフォンに表示された NocoDB。カレンダー、カンバンボード、ダッシュボード、レコード、ギャラリーが映っている。iOS と Android で利用可能。" width="720">

# コントリビュート

[コントリビューションガイド](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md)をご覧ください。

# なぜこれを作っているのか？

インターネットビジネスの多くは、業務上の課題を解決するためにスプレッドシートかデータベースを使っています。スプレッドシートは、毎日 10 億人を超える人々が共同作業に使っています。ところが、計算という点ではるかに強力なツールであるデータベースでは、同じスピードで作業することにまだほど遠いのが現状です。これを SaaS で解決しようとする試みは、ひどいアクセス制御、ベンダーロックイン、データロックイン、突然の価格変更、そして何より、将来できることに対する見えない天井をもたらしてきました。

# 私たちのミッション

私たちのミッションは、データベースのための最も強力なノーコードインターフェースを、世界中のあらゆるインターネットビジネスに届けることです。公正で持続可能なモデルのもとでこの力を広く使えるようにすることで、強力なコンピューティングツールを誰もが手にできるようにし、10 億人を超える人々がインターネット上で大胆に試し、作り上げる力を身につけられるようにしたいと考えています。

# ライセンス

<p>
このプロジェクトは <a href="../../../LICENSE.md">Sustainable Use License</a> のもとで提供されています。
</p>

# コントリビューター

ご貢献ありがとうございます！コミュニティの皆さまからのあらゆる貢献に感謝します。

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
